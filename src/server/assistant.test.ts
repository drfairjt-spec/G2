/**
 * AI assistant admission (security finding 6a8253b3): clients need active
 * VIP, and every account is capped per hour.
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'legendin-ai-'));
process.env.DB_PATH = path.join(dir, 'test.db');
process.env.CHAT_HOURLY_LIMIT = '3';

let admit: typeof import('./assistant').admitChatRequest;
let HttpError: typeof import('./access').HttpError;

const status = (fn: () => void): number | 'ok' => {
  try { fn(); return 'ok'; } catch (e) { if (e instanceof HttpError) return e.status; throw e; }
};

before(async () => {
  const mappers = await import('./mappers');
  ({ admitChatRequest: admit } = await import('./assistant'));
  ({ HttpError } = await import('./access'));
  for (const u of [
    { id: 'c-free', name: 'Free', role: 'client', phone: '09110000021' },
    { id: 'c-vip', name: 'Vip', role: 'client', phone: '09110000022', isVip: true, vipUntil: Date.now() + 86_400_000 },
    { id: 'c-expired', name: 'Expired', role: 'client', phone: '09110000023', isVip: true, vipUntil: Date.now() - 1000 },
    { id: 'm1', name: 'Manager', role: 'manager', phone: '09110000024' },
  ]) mappers.saveUser(u);
});

test('a client without VIP, or with expired VIP, is refused', () => {
  assert.equal(status(() => admit({ id: 'c-free', role: 'client' })), 403);
  assert.equal(status(() => admit({ id: 'c-expired', role: 'client' })), 403);
});

test('a VIP client and a manager are admitted', () => {
  assert.equal(status(() => admit({ id: 'c-vip', role: 'client' })), 'ok');
  assert.equal(status(() => admit({ id: 'm1', role: 'manager' })), 'ok');
});

test('the hourly cap applies per account and frees up after an hour', () => {
  const t0 = Date.now() + 10 * 60 * 60_000; // clear of the uses above
  for (let i = 0; i < 3; i++) assert.equal(status(() => admit({ id: 'm1', role: 'manager' }, t0 + i)), 'ok');
  assert.equal(status(() => admit({ id: 'm1', role: 'manager' }, t0 + 10)), 429);
  // Another account is not affected.
  assert.equal(status(() => admit({ id: 'c-vip', role: 'client' }, t0 + 10)), 'ok');
  // An hour later the window has moved on.
  assert.equal(status(() => admit({ id: 'm1', role: 'manager' }, t0 + 60 * 60_000 + 5)), 'ok');
});

test('a refused client does not use up the hourly allowance', () => {
  const t0 = Date.now() + 20 * 60 * 60_000;
  for (let i = 0; i < 5; i++) assert.equal(status(() => admit({ id: 'c-free', role: 'client' }, t0 + i)), 403);
});

test('status: not configured without a key; down for ten minutes after a failure', async () => {
  const a = await import('./assistant');
  const key = process.env.GEMINI_API_KEY;
  try {
    delete process.env.GEMINI_API_KEY;
    assert.deepEqual(a.assistantStatus(), { available: false, reason: 'not-configured' });
    assert.equal(status(() => a.assertAssistantAvailable()), 503);
    process.env.GEMINI_API_KEY = 'test-key';
    const t = Date.now();
    assert.deepEqual(a.assistantStatus(t), { available: true });
    a.markAssistantDown(t);
    assert.deepEqual(a.assistantStatus(t + 60_000), { available: false, reason: 'unreachable' });
    assert.deepEqual(a.assistantStatus(t + 10 * 60_000 + 1), { available: true });
    a.markAssistantDown(t);
    a.markAssistantUp();
    assert.deepEqual(a.assistantStatus(t + 1), { available: true });
  } finally {
    if (key === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = key;
  }
});

test('a failed Gemini call gives the hourly allowance back', async () => {
  const a = await import('./assistant');
  const t0 = Date.now() + 40 * 60 * 60_000;
  const ids = [0, 1, 2].map(i => admit({ id: 'm1', role: 'manager' }, t0 + i) as unknown as string);
  assert.equal(status(() => admit({ id: 'm1', role: 'manager' }, t0 + 5)), 429);
  a.refundChatRequest(ids[2]);
  assert.equal(status(() => admit({ id: 'm1', role: 'manager' }, t0 + 6)), 'ok');
});

test('only service-wide Gemini failures pause the assistant', async () => {
  const { isServiceFailure } = await import('./assistant');
  assert.equal(isServiceFailure(new TypeError('fetch failed')), true);
  assert.equal(isServiceFailure(Object.assign(new Error('timeout'), { status: 0 })), true);
  assert.equal(isServiceFailure({ status: 403 }), true);
  assert.equal(isServiceFailure({ status: 429 }), true);
  assert.equal(isServiceFailure({ status: 503 }), true);
  assert.equal(isServiceFailure({ status: 400 }), false);
  assert.equal(isServiceFailure({ status: 404 }), false);
});
