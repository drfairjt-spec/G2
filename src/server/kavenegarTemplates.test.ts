import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setupKavenegarTemplates, OTP_TEXT } from './kavenegarTemplates';

const reply = (body: unknown, status = 200) => ({ ok: status === 200, status, json: async () => body });
const ENV = { SMS_API_KEY: 'SECRETKEY', KAVENEGAR_OTP_TEMPLATE: 'legendinOtp', KAVENEGAR_REMINDER_TEMPLATE: 'legendinReminder' };

test('creates missing templates, reports existing ones, never leaks the key', async () => {
  const urls: string[] = [];
  const fetch = async (url: string) => {
    urls.push(url);
    if (url.includes('templatelist')) return reply({ return: { status: 200 }, entries: [{ id: 7, name: 'legendinReminder', status: 'Approved' }] });
    return reply({ return: { status: 200 }, entries: { id: 8 } });
  };
  const out = await setupKavenegarTemplates(ENV, fetch);
  assert.equal(urls.filter(u => u.includes('addtemplate')).length, 1);
  const q = new URL(urls[1]).searchParams;
  assert.equal(q.get('name'), 'legendinOtp');
  assert.equal(q.get('textMessage'), OTP_TEXT);
  assert.equal(q.get('sendMethod'), '1');
  assert.deepEqual(out.map(l => l.ok), [null, true]);
  assert.ok(!JSON.stringify(out).includes('SECRETKEY'));
});

test('bad settings fail before any network call', async () => {
  const never = async () => { throw new Error('no network expected'); };
  assert.match((await setupKavenegarTemplates({}, never))[0].detail, /empty/);
  const out = await setupKavenegarTemplates({ ...ENV, KAVENEGAR_OTP_TEMPLATE: 'legendin_otp' }, never);
  assert.equal(out[0].ok, false);
});

test('template API not enabled points to the panel', async () => {
  const out = await setupKavenegarTemplates(ENV, async () => reply({ return: { status: 407, message: 'x' } }, 407));
  assert.match(out[0].detail, /panel/);
});

test('rejected template fails, pending is a note', async () => {
  const fetch = async () => reply({ return: { status: 200 }, entries: [
    { name: 'legendinOtp', approvalstatus: 'Rejected' }, { name: 'legendinReminder', approvalstatus: 'PendingReview' }] });
  assert.deepEqual((await setupKavenegarTemplates(ENV, fetch)).map(l => l.ok), [false, null]);
});
