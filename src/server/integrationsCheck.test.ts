import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkKavenegar, checkZarinpal } from './integrationsCheck';

const reply = (body: unknown, status = 200) => async () => ({ ok: status === 200, status, json: async () => body });
const MERCHANT = '1344b5d4-0048-11e8-94db-005056a205be';

test('Kavenegar: valid key shows credit and never leaks the key in output', async () => {
  const urls: string[] = [];
  const fetch = async (url: string) => { urls.push(url); return reply({ return: { status: 200 }, entries: { remaincredit: 1200000 } })(); };
  const out = await checkKavenegar({ SMS_PROVIDER: 'kavenegar', SMS_API_KEY: 'SECRETKEY', KAVENEGAR_OTP_TEMPLATE: 'otp' }, fetch);
  assert.match(urls[0], /account\/info\.json$/);
  assert.equal(out[0].ok, true);
  assert.match(out[0].detail, /1,200,000/);
  assert.ok(!JSON.stringify(out).includes('SECRETKEY'));
});

test('Kavenegar: rejected key and missing settings fail', async () => {
  const out = await checkKavenegar({ SMS_API_KEY: 'bad' }, reply({ return: { status: 403, message: 'invalid' } }, 403));
  assert.deepEqual(out.map(l => l.ok), [false, false]);
  assert.equal((await checkKavenegar({}, reply({})))[1].detail, 'empty');
});

test('Kavenegar --send uses the OTP template and reports a missing one', async () => {
  const bodies: string[] = [];
  const fetch = async (_u: string, init?: any) => { if (init?.body) bodies.push(init.body); return reply({ return: { status: 200 }, entries: {} })(); };
  const out = await checkKavenegar({ SMS_PROVIDER: 'kavenegar', SMS_API_KEY: 'k', KAVENEGAR_OTP_TEMPLATE: 'otp' }, fetch, '09120000000');
  assert.equal(out.at(-1)!.ok, true);
  assert.equal(new URLSearchParams(bodies[0]).get('template'), 'otp');
});

test('Zarinpal: format checks run before any network call', async () => {
  const never = async () => { throw new Error('no network expected'); };
  assert.equal((await checkZarinpal({}, never))[0].ok, false);
  assert.match((await checkZarinpal({ ZARINPAL_MERCHANT_ID: 'abc' }, never))[0].detail, /36-character/);
  assert.match((await checkZarinpal({ ZARINPAL_MERCHANT_ID: MERCHANT, APP_URL: 'http://x' }, never))[0].detail, /https/);
});

test('Zarinpal: code 100 passes, gateway errors are explained', async () => {
  const env = { ZARINPAL_MERCHANT_ID: MERCHANT, APP_URL: 'https://legendin.ir/' };
  let sent: any;
  const ok = await checkZarinpal(env, async (_u, init) => { sent = JSON.parse(init.body); return reply({ data: { code: 100, authority: 'A1' } })(); });
  assert.equal(ok[0].ok, true);
  assert.equal(sent.callback_url, 'https://legendin.ir/api/payments/zarinpal/callback');
  const bad = await checkZarinpal(env, reply({ errors: { code: -11 } }));
  assert.match(bad[0].detail, /not active/);
});
