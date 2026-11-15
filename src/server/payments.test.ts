/**
 * VIP payments: VIP is granted only after Zarinpal verifies the payment, with
 * the amount taken from our own row; callbacks are idempotent.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { AddressInfo } from 'net';
import type { Server } from 'http';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'legendin-pay-'));
process.env.DB_PATH = path.join(dir, 'test.db');
delete process.env.ZARINPAL_MERCHANT_ID;

let server: Server;
let base = '';
let payments: typeof import('./payments');
let loadUser: (id: string) => any;
const cookies: Record<string, string> = {};
const gateway: { url: string; body: any }[] = [];
let verifyCode = 100;

async function call(as: string | null, method: string, url: string) {
  const res = await fetch(base + url, { method, redirect: 'manual', headers: as ? { Cookie: cookies[as] } : {} });
  return { status: res.status, location: res.headers.get('location'), body: (await res.json().catch(() => ({}))) as any };
}

before(async () => {
  const express = (await import('express')).default;
  const mappers = await import('./mappers');
  const auth = await import('./auth');
  const access = await import('./access');
  payments = await import('./payments');
  loadUser = mappers.loadUser;
  for (const u of [
    { id: 'c1', name: 'Client', role: 'client', phone: '09110000011' },
    { id: 'm1', name: 'Manager', role: 'manager', phone: '09110000012' },
  ]) {
    mappers.saveUser(u);
    cookies[u.id] = `${auth.SESSION_COOKIE}=${auth.createSession(u.id)}`;
  }
  let n = 0;
  payments.setZarinpalFetch(async (url, init) => {
    const body = JSON.parse(init.body);
    gateway.push({ url, body });
    const data = url.endsWith('/request.json')
      ? { code: 100, authority: `A${String(++n).padStart(35, '0')}` }
      : { code: verifyCode, ref_id: 778899 };
    return { ok: true, status: 200, json: async () => ({ data, errors: [] }) };
  });
  const app = express();
  app.use(express.json());
  app.use(payments.paymentsRouter);
  app.use((err: any, _req: any, res: any, _next: any) => {
    if (err instanceof access.HttpError) return res.status(err.status).json({ error: err.message });
    res.status(500).json({ error: String(err) });
  });
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => server.close());

test('starting a payment needs a signed-in client and uses the sandbox without a merchant id', async () => {
  assert.equal((await call(null, 'POST', '/api/payments/vip')).status, 401);
  assert.equal((await call('m1', 'POST', '/api/payments/vip')).status, 400);
  const r = await call('c1', 'POST', '/api/payments/vip');
  assert.equal(r.status, 200);
  assert.equal(r.body.sandbox, true);
  assert.match(r.body.url, /^https:\/\/sandbox\.zarinpal\.com\/pg\/StartPay\/A0+1$/);
  const req = gateway.at(-1)!;
  assert.match(req.url, /sandbox\.zarinpal\.com\/pg\/v4\/payment\/request\.json$/);
  assert.equal(req.body.amount, payments.vipPriceToman() * 10);
  assert.match(req.body.callback_url, /\/api\/payments\/zarinpal\/callback$/);
});

test('a cancelled payment does not grant VIP', async () => {
  const r = await call('c1', 'POST', '/api/payments/vip');
  const authority = r.body.url.split('/').pop();
  const cb = await call(null, 'GET', `/api/payments/zarinpal/callback?Authority=${authority}&Status=NOK`);
  assert.equal(cb.status, 303);
  assert.equal(cb.location, '/?payment=failed#/profile/c1');
  assert.ok(!loadUser('c1')!.isVip);
});

test('a verified payment grants 30 days of VIP once, with the stored amount', async () => {
  const r = await call('c1', 'POST', '/api/payments/vip');
  const authority = r.body.url.split('/').pop();
  const cb = await call(null, 'GET', `/api/payments/zarinpal/callback?Authority=${authority}&Status=OK`);
  assert.equal(cb.location, '/?payment=success#/profile/c1');
  const verify = gateway.at(-1)!;
  assert.match(verify.url, /verify\.json$/);
  assert.equal(verify.body.amount, payments.vipPriceToman() * 10);
  const user = loadUser('c1')!;
  assert.equal(user.isVip, true);
  const until = user.vipUntil as number;
  assert.ok(Math.abs(until - (Date.now() + 30 * 86_400_000)) < 60_000);

  // Replaying the callback neither re-verifies nor extends VIP.
  const calls = gateway.length;
  const again = await call(null, 'GET', `/api/payments/zarinpal/callback?Authority=${authority}&Status=OK`);
  assert.equal(again.location, '/?payment=success#/profile/c1');
  assert.equal(gateway.length, calls);
  assert.equal(loadUser('c1')!.vipUntil, until);
});

test('a rejected verification does not grant VIP', async () => {
  const mappers = await import('./mappers');
  mappers.saveUser({ ...loadUser('c1')!, isVip: false, vipUntil: undefined });
  verifyCode = -51;
  const r = await call('c1', 'POST', '/api/payments/vip');
  const authority = r.body.url.split('/').pop();
  const cb = await call(null, 'GET', `/api/payments/zarinpal/callback?Authority=${authority}&Status=OK`);
  assert.equal(cb.location, '/?payment=failed#/profile/c1');
  assert.ok(!loadUser('c1')!.isVip);
  verifyCode = 100;
});

test('unknown authority fails without touching any account', async () => {
  const cb = await call(null, 'GET', '/api/payments/zarinpal/callback?Authority=nope&Status=OK');
  assert.equal(cb.location, '/?payment=failed');
});

test('an expired VIP month reads as not VIP', async () => {
  const mappers = await import('./mappers');
  mappers.saveUser({ ...loadUser('c1')!, isVip: true, vipUntil: Date.now() - 1000 });
  assert.equal(loadUser('c1')!.isVip, false);
});

test('production without a merchant id turns payments off', () => {
  const env = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    assert.equal(payments.gatewayConfig().enabled, false);
  } finally {
    process.env.NODE_ENV = env;
  }
});

test('the fake-gateway host used by browser tests is ignored in production', () => {
  const env = process.env.NODE_ENV;
  process.env.ZARINPAL_TEST_HOST = 'http://127.0.0.1:3980';
  try {
    process.env.NODE_ENV = 'development';
    assert.equal(payments.gatewayConfig().host, 'http://127.0.0.1:3980');
    process.env.NODE_ENV = 'production';
    assert.match(payments.gatewayConfig().host, /^https:\/\/(sandbox|payment)\.zarinpal\.com$/);
  } finally {
    process.env.NODE_ENV = env;
    delete process.env.ZARINPAL_TEST_HOST;
  }
});
