/**
 * Mandatory tenant-isolation test: a manager of salon B must never read or
 * mutate salon A's CRM data, and transactions are scoped per salon.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { AddressInfo } from 'net';
import type { Server } from 'http';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'legendin-crm-'));
process.env.DB_PATH = path.join(dir, 'test.db');

let server: Server;
let base = '';
const cookies: Record<string, string> = {};

before(async () => {
  // Import after DB_PATH is set so the module opens the temp database.
  const express = (await import('express')).default;
  const { db } = await import('./db');
  const { crmRouter } = await import('./crmRoutes');
  const { saveUser } = await import('./mappers');
  const { createSession, SESSION_COOKIE } = await import('./auth');

  for (const u of [
    { id: 'mA', name: 'Manager A', role: 'manager', phone: '0911', salonName: 'Salon A' },
    { id: 'mB', name: 'Manager B', role: 'manager', phone: '0912', salonName: 'Salon B' },
    { id: 'aA', name: 'Artist A', role: 'artist', phone: '0913', managerId: 'mA' },
    { id: 'cA', name: 'Client A', role: 'client', phone: '0914' },
  ]) {
    saveUser(u);
    cookies[u.id] = `${SESSION_COOKIE}=${createSession(u.id)}`;
  }
  db.prepare(`INSERT INTO client_requests (id, client_id, target_id, target_type, service_type, preferred_date, status, price)
              VALUES ('r1', 'cA', 'aA', 'artist', 'x', '1400/01/01', 'accepted', 1000000)`).run();

  const app = express();
  app.use(express.json());
  app.use(crmRouter);
  await new Promise<void>(resolve => {
    server = app.listen(0, () => resolve());
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  server?.close();
  // Windows cannot delete an open SQLite file, so close it first.
  (await import("./db")).db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const call = (method: string, url: string, user: string | null, body?: unknown) =>
  fetch(base + url, {
    method,
    headers: { 'content-type': 'application/json', ...(user ? { cookie: cookies[user] } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });

test('salon A sees its own customer', async () => {
  const res = await call('GET', '/api/crm/customers', 'mA');
  assert.equal(res.status, 200);
  const list = (await res.json()) as any[];
  assert.deepEqual(list.map(c => c.id), ['cA']);
});

test('salon B cannot list or read salon A customers', async () => {
  const list = (await (await call('GET', '/api/crm/customers', 'mB')).json()) as any[];
  assert.equal(list.length, 0);
  assert.equal((await call('GET', '/api/crm/customers/cA', 'mB')).status, 404);
});

test('salon B cannot mutate salon A interactions', async () => {
  const created = await call('POST', '/api/crm/customers/cA/interactions', 'mA', { type: 'note', content: 'secret' });
  assert.equal(created.status, 201);
  const { id } = (await created.json()) as any;
  assert.equal((await call('PATCH', `/api/crm/interactions/${id}`, 'mB', { completed: true })).status, 404);
  assert.equal((await call('DELETE', `/api/crm/interactions/${id}`, 'mB')).status, 404);
  const detail = (await (await call('GET', '/api/crm/customers/cA', 'mA')).json()) as any;
  assert.equal(detail.interactions.length, 1);
  assert.equal(detail.interactions[0].completed_at, null);
});

test('profiles written by B for the same client stay in B', async () => {
  await call('PUT', '/api/crm/customers/cA/profile', 'mB', { notes: 'B note', tags: ['b'] });
  const a = (await (await call('GET', '/api/crm/customers/cA', 'mA')).json()) as any;
  assert.equal(a.notes, '');
  assert.deepEqual(a.tags, []);
});

test('a forged x-user-id header is not an identity', async () => {
  const res = await fetch(base + '/api/crm/summary', { headers: { 'x-user-id': 'mA' } });
  assert.equal(res.status, 401);
});

test('non-managers and anonymous callers are rejected', async () => {
  assert.equal((await call('GET', '/api/crm/summary', null)).status, 401);
  assert.equal((await call('GET', '/api/crm/summary', 'cA')).status, 403);
  assert.equal((await call('GET', '/api/crm/summary', 'aA')).status, 403);
});

test('loyalty redemption cannot exceed the balance and is idempotent', async () => {
  const over = await call('POST', '/api/crm/customers/cA/loyalty', 'mA', { points: -999, reason: 'redeem' });
  assert.equal(over.status, 400);
  const first = await call('POST', '/api/crm/customers/cA/loyalty', 'mA', { points: 5, reason: 'bonus', idempotencyKey: 'k' });
  const retry = await call('POST', '/api/crm/customers/cA/loyalty', 'mA', { points: 5, reason: 'bonus', idempotencyKey: 'k' });
  assert.equal(first.status, 201);
  assert.equal(((await retry.json()) as any).duplicate, true);
  const detail = (await (await call('GET', '/api/crm/customers/cA', 'mA')).json()) as any;
  assert.equal(detail.points, 10 + 5); // 1,000,000 Toman = 10 earned + 5 bonus
});
