/**
 * Checks the Kavenegar and Zarinpal settings in .env against the real services
 * without charging anyone (npm run check:integrations).
 *
 *   Kavenegar  account/info        free; proves the API key, shows credit
 *              verify/lookup       only with --send <phone>: one real login SMS
 *   Zarinpal   payment/request     creates an unpaid authority; proves the
 *                                  merchant id and the callback domain
 *
 * Secrets are never printed: the Kavenegar key sits in the URL, so errors
 * report only status codes and messages.
 */
type Fetch = (url: string, init?: any) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>;
export type CheckLine = { name: string; ok: boolean | null; detail: string };

export async function checkKavenegar(env: NodeJS.ProcessEnv, fetch: Fetch, sendTo?: string): Promise<CheckLine[]> {
  const out: CheckLine[] = [];
  if (env.SMS_PROVIDER !== 'kavenegar') {
    out.push({ name: 'SMS_PROVIDER', ok: false, detail: 'set SMS_PROVIDER="kavenegar" (now: login runs in dev mode)' });
  }
  const key = env.SMS_API_KEY || '';
  if (!key) {
    out.push({ name: 'SMS_API_KEY', ok: false, detail: 'empty' });
    return out;
  }
  const base = `https://api.kavenegar.com/v1/${encodeURIComponent(key)}`;
  try {
    const res = await fetch(`${base}/account/info.json`, { signal: AbortSignal.timeout(10_000) });
    const body = await res.json().catch(() => null);
    const status = body?.return?.status ?? res.status;
    if (status === 200) {
      const e = body?.entries ?? {};
      const credit = Number(e.remaincredit);
      out.push({
        name: 'Kavenegar API key', ok: true,
        detail: `valid; credit ${Number.isFinite(credit) ? credit.toLocaleString('en') + ' rial' : 'unknown'}`
          + (Number.isFinite(credit) && credit < 50_000 ? ' (LOW: top up before launch)' : ''),
      });
    } else {
      out.push({ name: 'Kavenegar API key', ok: false, detail: `rejected: ${status} ${body?.return?.message ?? ''}`.trim() });
      return out;
    }
  } catch (err) {
    out.push({ name: 'Kavenegar API key', ok: false, detail: `unreachable: ${(err as Error).name}` });
    return out;
  }
  out.push(env.KAVENEGAR_OTP_TEMPLATE
    ? { name: 'KAVENEGAR_OTP_TEMPLATE', ok: null, detail: `"${env.KAVENEGAR_OTP_TEMPLATE}" (only --send proves it exists)` }
    : { name: 'KAVENEGAR_OTP_TEMPLATE', ok: false, detail: 'empty: codes go as plain SMS, slower and often filtered' });
  out.push(env.KAVENEGAR_REMINDER_TEMPLATE
    ? { name: 'KAVENEGAR_REMINDER_TEMPLATE', ok: null, detail: `"${env.KAVENEGAR_REMINDER_TEMPLATE}"` }
    : { name: 'KAVENEGAR_REMINDER_TEMPLATE', ok: null, detail: 'empty: reminders go as plain SMS (needs KAVENEGAR_SENDER)' });

  if (sendTo) {
    if (!/^09\d{9}$/.test(sendTo)) {
      out.push({ name: 'Test SMS', ok: false, detail: 'phone must look like 09xxxxxxxxx' });
    } else if (!env.KAVENEGAR_OTP_TEMPLATE) {
      out.push({ name: 'Test SMS', ok: false, detail: 'set KAVENEGAR_OTP_TEMPLATE first' });
    } else {
      const res = await fetch(`${base}/verify/lookup.json`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8' },
        body: new URLSearchParams({ receptor: sendTo, token: '12345', template: env.KAVENEGAR_OTP_TEMPLATE }).toString(),
        signal: AbortSignal.timeout(10_000),
      }).catch(err => ({ ok: false, status: 0, json: async () => ({ return: { message: (err as Error).name } }) }));
      const body = await res.json().catch(() => null);
      const status = body?.return?.status ?? res.status;
      out.push(status === 200
        ? { name: 'Test SMS', ok: true, detail: `sent code 12345 to ${sendTo.slice(0, 4)}***${sendTo.slice(-2)}; check the phone` }
        : { name: 'Test SMS', ok: false, detail: `${status} ${body?.return?.message ?? ''} (424 = template not found or not approved)`.trim() });
    }
  }
  return out;
}

export async function checkZarinpal(env: NodeJS.ProcessEnv, fetch: Fetch): Promise<CheckLine[]> {
  const out: CheckLine[] = [];
  const merchant = env.ZARINPAL_MERCHANT_ID || '';
  const appUrl = (env.APP_URL || '').replace(/\/+$/, '');
  if (!merchant) {
    out.push({ name: 'ZARINPAL_MERCHANT_ID', ok: false, detail: 'empty: production shows "payments coming soon"' });
    return out;
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(merchant)) {
    out.push({ name: 'ZARINPAL_MERCHANT_ID', ok: false, detail: 'not a 36-character merchant id (xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx)' });
    return out;
  }
  if (!/^https:\/\//.test(appUrl)) {
    out.push({ name: 'APP_URL', ok: false, detail: 'must be the public https:// address registered in the Zarinpal panel' });
    return out;
  }
  if (env.ZARINPAL_SANDBOX === 'true') {
    out.push({ name: 'ZARINPAL_SANDBOX', ok: false, detail: '"true" forces the test gateway; clear it for real payments' });
  }
  try {
    const res = await fetch('https://payment.zarinpal.com/pg/v4/payment/request.json', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        merchant_id: merchant,
        amount: 10_000,
        description: 'Legendin connection check (not paid)',
        callback_url: `${appUrl}/api/payments/zarinpal/callback`,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const body = await res.json().catch(() => ({}));
    if (body?.data?.code === 100) {
      out.push({ name: 'Zarinpal merchant', ok: true, detail: 'accepted; callback domain matches (test authority left unpaid)' });
    } else {
      const code = body?.errors?.code ?? res.status;
      const hint: Record<string, string> = {
        '-9': 'validation error (merchant id or callback URL format)',
        '-10': 'merchant id or this server IP is not allowed',
        '-11': 'merchant is not active yet (finish verification in the panel)',
        '-12': 'too many attempts; wait and retry',
        '-15': 'merchant is suspended',
        '-16': 'merchant level too low',
      };
      out.push({ name: 'Zarinpal merchant', ok: false, detail: `${code} ${hint[String(code)] ?? body?.errors?.message ?? ''}`.trim() });
    }
  } catch (err) {
    out.push({ name: 'Zarinpal merchant', ok: false, detail: `unreachable: ${(err as Error).name}` });
  }
  return out;
}
