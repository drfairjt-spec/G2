import './env';
import express from 'express';
import { randomUUID } from 'crypto';
import { db } from './db';
import { resolveActor } from './auth';
import { HttpError } from './access';
import { loadUser, saveUser } from './mappers';

/**
 * VIP subscription through Zarinpal (payment gateway API v4).
 *
 *   client --POST /api/payments/vip--> server --request--> Zarinpal
 *          <-- { url: StartPay/<authority> } <-- authority --'
 *   client --pays on Zarinpal--> GET /api/payments/zarinpal/callback?Authority&Status
 *                                 server --verify(amount from DB)--> Zarinpal
 *                                 code 100/101 -> payment paid, isVip + vipUntil set
 *                                 redirect to /?payment=success|failed#/profile/<id>
 *
 * ZARINPAL_MERCHANT_ID   live merchant id. Without it the sandbox gateway is used
 *                        outside production; in production payments are off (503).
 * ZARINPAL_SANDBOX=true  force the sandbox (staging).
 * VIP_PRICE_TOMAN        monthly price, default 199000.
 */
export const VIP_DAYS = 30;
const DAY_MS = 24 * 60 * 60_000;
const SANDBOX_MERCHANT = '00000000-0000-0000-0000-000000000000';

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) =>
  Promise<{ ok: boolean; status: number; json(): Promise<any> }>;
let fetchImpl: FetchLike | null = null;
/** Replace the HTTP client (tests). */
export function setZarinpalFetch(f: FetchLike | null) { fetchImpl = f; }

export function vipPriceToman(): number {
  const n = Number(process.env.VIP_PRICE_TOMAN);
  return Number.isInteger(n) && n >= 1000 ? n : 199_000;
}

export function gatewayConfig(): { enabled: boolean; sandbox: boolean; merchantId: string; host: string } {
  const merchant = process.env.ZARINPAL_MERCHANT_ID || '';
  const forceSandbox = process.env.ZARINPAL_SANDBOX === 'true';
  const sandbox = forceSandbox || !merchant;
  const enabled = Boolean(merchant) || forceSandbox || process.env.NODE_ENV !== 'production';
  return {
    enabled,
    sandbox,
    merchantId: merchant || SANDBOX_MERCHANT,
    // ZARINPAL_TEST_HOST points development at a local fake gateway (browser
    // tests in e2e/); it is ignored in production.
    host: (process.env.NODE_ENV !== 'production' && process.env.ZARINPAL_TEST_HOST)
      || (sandbox ? 'https://sandbox.zarinpal.com' : 'https://payment.zarinpal.com'),
  };
}

async function zarinpal(path: string, body: Record<string, unknown>): Promise<any> {
  const { host } = gatewayConfig();
  const doFetch = fetchImpl ?? (globalThis.fetch as unknown as FetchLike);
  const res = await doFetch(`${host}/pg/v4/payment/${path}.json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  return res.json().catch(() => ({}));
}

/** Starts a VIP payment for a client and returns the gateway URL to send them to. */
export async function createVipPayment(userId: string, callbackUrl: string): Promise<{ url: string; sandbox: boolean }> {
  const cfg = gatewayConfig();
  if (!cfg.enabled) throw new HttpError(503, 'پرداخت آنلاین به‌زودی فعال می‌شود');
  const user = loadUser(userId);
  if (!user) throw new HttpError(404, 'کاربر پیدا نشد');
  if (user.role !== 'client') throw new HttpError(400, 'اشتراک VIP مخصوص مشتریان است');

  const amountRial = vipPriceToman() * 10;
  let reply: any;
  try {
    reply = await zarinpal('request', {
      merchant_id: cfg.merchantId,
      amount: amountRial,
      description: `اشتراک ${VIP_DAYS} روزه VIP لجندین`,
      callback_url: callbackUrl,
      metadata: { mobile: user.phone },
    });
  } catch (err) {
    console.error('[payments] zarinpal request error', err);
  }
  const authority = reply?.data?.authority;
  if (reply?.data?.code !== 100 || typeof authority !== 'string') {
    if (reply) console.error('[payments] zarinpal request rejected', reply?.errors ?? reply);
    throw new HttpError(502, 'اتصال به درگاه پرداخت ناموفق بود؛ کمی بعد دوباره تلاش کنید');
  }
  db.prepare(`INSERT INTO payments (id, user_id, product, amount_rial, authority, status, sandbox, created_at)
              VALUES (?, ?, 'vip-monthly', ?, ?, 'pending', ?, ?)`)
    .run(randomUUID(), userId, amountRial, authority, cfg.sandbox ? 1 : 0, Date.now());
  return { url: `${cfg.host}/pg/StartPay/${encodeURIComponent(authority)}`, sandbox: cfg.sandbox };
}

/** Extends VIP by VIP_DAYS from the later of now and the current end date. */
function grantVip(userId: string, now: number) {
  const user = loadUser(userId) as (ReturnType<typeof loadUser> & { vipUntil?: number }) | null;
  if (!user) return;
  const current = typeof user.vipUntil === 'number' && user.vipUntil > now ? user.vipUntil : now;
  saveUser({ ...user, isVip: true, vipUntil: current + VIP_DAYS * DAY_MS });
}

/**
 * Handles the gateway callback. The amount is taken from our own row, never the
 * query string. Safe to call twice: only a pending row is processed.
 */
export async function verifyVipPayment(authority: string, status: string): Promise<{ ok: boolean; userId?: string; refId?: string }> {
  const row = db.prepare('SELECT * FROM payments WHERE authority = ?').get(authority) as any;
  if (!row) return { ok: false };
  if (row.status === 'paid') return { ok: true, userId: row.user_id, refId: row.ref_id };
  if (row.status !== 'pending') return { ok: false, userId: row.user_id };
  const markFailed = () =>
    db.prepare(`UPDATE payments SET status = 'failed', verified_at = ? WHERE id = ? AND status = 'pending'`).run(Date.now(), row.id);
  if (status !== 'OK') {
    markFailed();
    return { ok: false, userId: row.user_id };
  }
  // A network error leaves the row pending, so a retry of the callback can still verify it.
  const reply = await zarinpal('verify', { merchant_id: gatewayConfig().merchantId, amount: row.amount_rial, authority });
  const code = reply?.data?.code;
  if (code === 100 || code === 101) {
    const refId = String(reply.data.ref_id ?? '');
    const now = Date.now();
    db.transaction(() => {
      const changed = db.prepare(`UPDATE payments SET status = 'paid', ref_id = ?, verified_at = ? WHERE id = ? AND status = 'pending'`)
        .run(refId, now, row.id).changes;
      if (changed === 1) grantVip(row.user_id, now);
    })();
    return { ok: true, userId: row.user_id, refId };
  }
  console.error('[payments] zarinpal verify rejected', reply?.errors ?? reply);
  markFailed();
  return { ok: false, userId: row.user_id };
}

export const paymentsRouter = express.Router();

paymentsRouter.get('/api/payments/vip', (_req, res) => {
  const cfg = gatewayConfig();
  res.json({ enabled: cfg.enabled, sandbox: cfg.sandbox, priceToman: vipPriceToman(), days: VIP_DAYS });
});

paymentsRouter.post('/api/payments/vip', async (req, res, next) => {
  try {
    const actor = resolveActor(req);
    if (!actor) throw new HttpError(401, 'ابتدا وارد حساب کاربری شوید');
    const base = process.env.APP_URL?.replace(/\/$/, '') || `${req.protocol}://${req.get('host')}`;
    res.json(await createVipPayment(actor.id, `${base}/api/payments/zarinpal/callback`));
  } catch (err) {
    next(err);
  }
});

paymentsRouter.get('/api/payments/zarinpal/callback', async (req, res, next) => {
  try {
    const authority = typeof req.query.Authority === 'string' ? req.query.Authority : '';
    const status = typeof req.query.Status === 'string' ? req.query.Status : '';
    const result = authority ? await verifyVipPayment(authority, status) : { ok: false as const, userId: undefined };
    const hash = result.userId ? `#/profile/${encodeURIComponent(result.userId)}` : '';
    res.redirect(303, `/?payment=${result.ok ? 'success' : 'failed'}${hash}`);
  } catch (err) {
    next(err);
  }
});
