/**
 * Phone OTP login: normalisation, rate limits, wrong/expired/reused codes,
 * sessions, registration hardening, and dev mode switching itself off once a
 * real SMS provider is connected.
 */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { AddressInfo } from 'net';
import type { Server } from 'http';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'legendin-auth-'));
process.env.DB_PATH = path.join(dir, 'test.db');
// Pin the fallback provider so a developer's .env (e.g. SMS_PROVIDER=kavenegar) can't leak in.
process.env.SMS_PROVIDER = 'log-only';

let server: Server;
let base = '';
let auth: typeof import('./auth');
let sms: typeof import('./sms');
let db: typeof import('./db')['db'];
const sent: { phone: string; text: string }[] = [];

/** Simulates a connected SMS provider and captures what it would send. */
const captureProvider = {
  name: 'test-capture',
  async send(phone: string, text: string) {
    sent.push({ phone, text });
  },
};
const lastCode = () => sent[sent.length - 1]?.text.match(/\d{5}/)?.[0] ?? '';

before(async () => {
  const express = (await import('express')).default;
  ({ db } = await import('./db'));
  auth = await import('./auth');
  sms = await import('./sms');
  const { authRouter } = await import('./authRoutes');
  const { crmRouter } = await import('./crmRoutes');
  const { saveUser } = await import('./mappers');
  saveUser({ id: 'm1', name: 'Manager', role: 'manager', phone: '09121111111', salonName: 'S' });

  const app = express();
  app.use(express.json());
  app.use(authRouter);
  app.use(crmRouter);
  await new Promise<void>(resolve => {
    server = app.listen(0, () => resolve());
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

beforeEach(() => {
  sms.setSmsProvider(captureProvider); // "real" provider => dev mode off
  db.exec('DELETE FROM otp_codes');
  sent.length = 0;
});

after(async () => {
  sms.setSmsProvider(null);
  server?.close();
  // Windows cannot delete an open SQLite file, so close it first.
  (await import("./db")).db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const post = (url: string, body: unknown, cookie?: string) =>
  fetch(base + url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });
const cookieOf = (res: Response) => (res.headers.get('set-cookie') || '').split(';')[0];

test('normalizePhone accepts common Iranian formats', () => {
  for (const input of ['09121234567', '+989121234567', '00989121234567', '989121234567', '9121234567', '۰۹۱۲ ۱۲۳ ۴۵۶۷', '0912-123-4567']) {
    assert.equal(auth.normalizePhone(input), '09121234567', input);
  }
  for (const bad of ['12345', '0812123456', '091212345678', '', null]) {
    assert.equal(auth.normalizePhone(bad), null, String(bad));
  }
});

test('login with a code sent by the provider creates a working session', async () => {
  const r = await post('/api/auth/request-otp', { phone: '+98 912 111 1111' });
  assert.equal(r.status, 200);
  const body = (await r.json()) as any;
  assert.equal(body.isRegistered, true);
  assert.equal(body.devCode, undefined, 'never reveal the code once a provider is connected');
  assert.equal(sent.length, 1);

  const v = await post('/api/auth/verify-otp', { phone: '09121111111', code: lastCode() });
  assert.equal(v.status, 200);
  const cookie = cookieOf(v);
  assert.match(cookie, /^legendin_session=/);
  assert.match(v.headers.get('set-cookie') || '', /HttpOnly/);

  const me = await fetch(base + '/api/auth/me', { headers: { cookie } });
  assert.equal(((await me.json()) as any).user.id, 'm1');
  assert.equal((await fetch(base + '/api/crm/summary', { headers: { cookie } })).status, 200);

  await post('/api/auth/logout', {}, cookie);
  assert.equal((await fetch(base + '/api/auth/me', { headers: { cookie } })).status, 401);
});

test('a code cannot be reused', async () => {
  await post('/api/auth/request-otp', { phone: '09121111111' });
  const code = lastCode();
  assert.equal((await post('/api/auth/verify-otp', { phone: '09121111111', code })).status, 200);
  assert.equal((await post('/api/auth/verify-otp', { phone: '09121111111', code })).status, 400);
});

test('wrong codes are limited and the dev code is rejected when a provider is connected', async () => {
  await post('/api/auth/request-otp', { phone: '09121111111' });
  const real = lastCode();
  const wrong = real === '12345' ? '54321' : '12345';
  for (let i = 0; i < auth.OTP_MAX_ATTEMPTS; i++) {
    assert.equal((await post('/api/auth/verify-otp', { phone: '09121111111', code: wrong })).status, 400);
  }
  // Locked: even the right code is refused now.
  const locked = await post('/api/auth/verify-otp', { phone: '09121111111', code: real });
  assert.equal(locked.status, 429);
});

test('expired codes are rejected', async () => {
  await post('/api/auth/request-otp', { phone: '09121111111' });
  const code = lastCode();
  db.prepare('UPDATE otp_codes SET expires_at = ?').run(Date.now() - 1);
  assert.equal((await post('/api/auth/verify-otp', { phone: '09121111111', code })).status, 400);
});

test('resend cooldown and hourly limit', async () => {
  assert.equal((await post('/api/auth/request-otp', { phone: '09121111111' })).status, 200);
  const again = await post('/api/auth/request-otp', { phone: '09121111111' });
  assert.equal(again.status, 429);
  assert.ok(((await again.json()) as any).retryAfterSeconds > 0);

  // Simulate earlier sends within the hour (outside the cooldown).
  db.exec('DELETE FROM otp_codes');
  const ins = db.prepare("INSERT INTO otp_codes (id, phone, code_hash, expires_at, ip, created_at) VALUES (?, '09121111111', 'x', 0, 'other', ?)");
  for (let i = 0; i < auth.OTP_MAX_PER_PHONE_PER_HOUR; i++) ins.run(`old${i}`, Date.now() - 10 * 60_000 - i);
  assert.equal((await post('/api/auth/request-otp', { phone: '09121111111' })).status, 429);
});

test('registration: server decides id, phone and privileged fields', async () => {
  await post('/api/auth/request-otp', { phone: '09350000009' });
  const code = lastCode();
  const noProfile = await post('/api/auth/verify-otp', { phone: '09350000009', code });
  assert.equal(noProfile.status, 409); // code kept for the registration form

  const r = await post('/api/auth/verify-otp', {
    phone: '09350000009',
    code,
    profile: { name: 'آرتیست', role: 'artist', isVip: true, managerId: 'm1', id: 'admin', phone: '09121111111' },
  });
  assert.equal(r.status, 200);
  const { user, isNew } = (await r.json()) as any;
  assert.equal(isNew, true);
  assert.equal(user.phone, '09350000009');
  assert.notEqual(user.id, 'admin');
  assert.equal(user.isVip, undefined);
  assert.equal(user.managerId, undefined);
});

test('dev mode: fixed code works only while no provider is connected', async () => {
  sms.setSmsProvider(null); // back to log-only => dev mode (NODE_ENV is not production here)
  assert.equal(auth.isOtpDevMode(), true);
  const r = await post('/api/auth/verify-otp', { phone: '09121111111', code: auth.devOtpCode() });
  assert.equal(r.status, 200);

  sms.setSmsProvider(captureProvider);
  assert.equal(auth.isOtpDevMode(), false);
  const r2 = await post('/api/auth/verify-otp', { phone: '09121111111', code: auth.devOtpCode() });
  assert.equal(r2.status, 400);
});

test('dev mode is always off in production', () => {
  sms.setSmsProvider(null);
  const prev = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    assert.equal(auth.isOtpDevMode(), false);
  } finally {
    process.env.NODE_ENV = prev;
  }
});

test('DEMO_MODE=true turns dev mode on in production, only without a provider', () => {
  const prev = { env: process.env.NODE_ENV, demo: process.env.DEMO_MODE };
  process.env.NODE_ENV = 'production';
  process.env.DEMO_MODE = 'true';
  try {
    sms.setSmsProvider({ name: 'log-only', send: async () => {} });
    assert.equal(auth.isOtpDevMode(), true);
    sms.setSmsProvider({ name: 'kavenegar', send: async () => {} });
    assert.equal(auth.isOtpDevMode(), false);
  } finally {
    process.env.NODE_ENV = prev.env;
    if (prev.demo === undefined) delete process.env.DEMO_MODE; else process.env.DEMO_MODE = prev.demo;
    sms.setSmsProvider(null);
  }
});
