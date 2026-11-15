import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KavenegarSmsProvider } from './sms';

function stubFetch(reply: { ok?: boolean; status?: number; body?: any } = {}) {
  const calls: { url: string; body: URLSearchParams }[] = [];
  const fetch = async (url: string, init: { body: string }) => {
    calls.push({ url, body: new URLSearchParams(init.body) });
    return { ok: reply.ok ?? true, status: reply.status ?? 200, json: async () => reply.body ?? { return: { status: 200, message: 'تایید شد' } } };
  };
  return { fetch, calls };
}

test('kavenegar send posts receptor, message and sender', async () => {
  const s = stubFetch();
  await new KavenegarSmsProvider('KEY', { sender: '1000', fetch: s.fetch }).send('09120000000', 'سلام');
  assert.equal(s.calls[0].url, 'https://api.kavenegar.com/v1/KEY/sms/send.json');
  assert.equal(s.calls[0].body.get('receptor'), '09120000000');
  assert.equal(s.calls[0].body.get('message'), 'سلام');
  assert.equal(s.calls[0].body.get('sender'), '1000');
});

test('kavenegar OTP uses verify/lookup when a template is set', async () => {
  const s = stubFetch();
  await new KavenegarSmsProvider('KEY', { otpTemplate: 'legendin-otp', fetch: s.fetch }).sendOtp('09120000000', '48213', 'text');
  assert.equal(s.calls[0].url, 'https://api.kavenegar.com/v1/KEY/verify/lookup.json');
  assert.equal(s.calls[0].body.get('token'), '48213');
  assert.equal(s.calls[0].body.get('template'), 'legendin-otp');
});

test('kavenegar OTP falls back to a plain message without a template', async () => {
  const s = stubFetch();
  await new KavenegarSmsProvider('KEY', { fetch: s.fetch }).sendOtp('09120000000', '48213', 'code 48213');
  assert.match(s.calls[0].url, /sms\/send\.json$/);
  assert.equal(s.calls[0].body.get('message'), 'code 48213');
});

test('kavenegar errors throw without leaking the API key', async () => {
  const s = stubFetch({ ok: false, status: 403, body: { return: { status: 403, message: 'invalid key' } } });
  await assert.rejects(
    new KavenegarSmsProvider('SECRET', { fetch: s.fetch }).send('09120000000', 'x'),
    (err: Error) => /403/.test(err.message) && !err.message.includes('SECRET'),
  );
});

test('kavenegar requires an API key', () => {
  assert.throws(() => new KavenegarSmsProvider(''), /SMS_API_KEY/);
});
