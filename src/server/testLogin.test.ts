/**
 * Test-login shortcuts (TEST_LOGIN): 111/112/113 log into a manager/artist/
 * client with no code when the flag is on, and are refused when it is off.
 */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { AddressInfo } from 'net';
import type { Server } from 'http';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'legendin-testlogin-'));
process.env.DB_PATH = path.join(dir, 'test.db');
process.env.SMS_PROVIDER = 'log-only';

let server: Server;
let base = '';
let auth: typeof import('./auth');
let saveUser: typeof import('./mappers')['saveUser'];

before(async () => {
  const express = (await import('express')).default;
  auth = await import('./auth');
  ({ saveUser } = await import('./mappers'));
  const { authRouter } = await import('./authRoutes');
  saveUser({ id: 'm1', name: 'Boss', role: 'manager', phone: '09121110001', salonName: 'S' } as any);
  saveUser({ id: 'a1', name: 'Artist', role: 'artist', phone: '09121110002' } as any);
  saveUser({ id: 'c1', name: 'Client', role: 'client', phone: '09121110003' } as any);
  const app = express();
  app.use(express.json());
  app.use(authRouter);
  await new Promise<void>(r => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => { server?.close(); });
beforeEach(() => { delete process.env.TEST_LOGIN; });

const post = (p: string, body: unknown) =>
  fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

test('off by default: 111 is just an invalid phone', async () => {
  assert.equal(auth.isTestLoginEnabled(), false);
  const r = await post('/api/auth/request-otp', { phone: '111' });
  assert.equal(r.status, 400);
  const v = await post('/api/auth/verify-otp', { phone: '111', code: '00000' });
  assert.equal(v.status, 400);
});

test('with TEST_LOGIN on, 111/112/113 log into the right role with no code', async () => {
  process.env.TEST_LOGIN = 'true';
  for (const [phone, id, role] of [['111', 'm1', 'manager'], ['112', 'a1', 'artist'], ['113', 'c1', 'client']] as const) {
    const req = await post('/api/auth/request-otp', { phone });
    assert.equal(req.status, 200);
    assert.equal((await req.json()).testLogin, true);
    const v = await post('/api/auth/verify-otp', { phone, code: '00000' });
    const body = await v.text();
    assert.equal(v.status, 200, body);
    const { user } = JSON.parse(body);
    assert.equal(user.id, id);
    assert.equal(user.role, role);
  }
});

test('with TEST_LOGIN on, a real number still needs a real code', async () => {
  process.env.TEST_LOGIN = 'true';
  const v = await post('/api/auth/verify-otp', { phone: '09121110001', code: '00000' });
  assert.equal(v.status, 400);
});
