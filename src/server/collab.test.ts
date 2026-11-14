/**
 * Features that used to live only in the browser: salon-to-salon messages
 * and training courses. Also the relative time shown on posts.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { AddressInfo } from 'net';
import type { Server } from 'http';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'legendin-collab-'));
process.env.DB_PATH = path.join(dir, 'test.db');

let server: Server;
let base = '';
let loadUser: typeof import('./mappers').loadUser;
const cookies: Record<string, string> = {};

async function call(as: string | null, method: string, url: string, body?: unknown) {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(as ? { Cookie: cookies[as] } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as any };
}

before(async () => {
  const express = (await import('express')).default;
  const mappers = await import('./mappers');
  const auth = await import('./auth');
  const access = await import('./access');
  const { messagesRouter } = await import('./messages');
  const { coursesRouter } = await import('./courses');
  loadUser = mappers.loadUser;
  for (const u of [
    { id: 'mA', name: 'Manager A', role: 'manager', phone: '09110000001', salonName: 'Salon A' },
    { id: 'mB', name: 'Manager B', role: 'manager', phone: '09110000002', salonName: 'Salon B' },
    { id: 'mC', name: 'Manager C', role: 'manager', phone: '09110000003', salonName: 'Salon C' },
    { id: 'aA', name: 'Artist A', role: 'artist', phone: '09110000004', managerId: 'mA', certifications: [] },
    { id: 'aA2', name: 'Artist A2', role: 'artist', phone: '09110000005', managerId: 'mA' },
    { id: 'aB', name: 'Artist B', role: 'artist', phone: '09110000006', managerId: 'mB' },
  ]) {
    mappers.saveUser(u);
    cookies[u.id] = `${auth.SESSION_COOKIE}=${auth.createSession(u.id)}`;
  }
  const app = express();
  app.use(express.json());
  app.use(messagesRouter);
  app.use(coursesRouter);
  app.use((err: any, _req: any, res: any, _next: any) => {
    if (err instanceof access.HttpError) return res.status(err.status).json({ error: err.message });
    res.status(500).json({ error: String(err) });
  });
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  server?.close();
  (await import('./db')).db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a message reaches the other salon, and only the two salons see it', async () => {
  const sent = await call('mA', 'POST', '/api/colleague-messages', { receiverId: 'mB', subject: 'Hi', body: 'Shall we share tools?' });
  assert.equal(sent.status, 201, sent.body.error);
  assert.equal(sent.body.senderSalonName, 'Salon A');
  assert.equal(sent.body.receiverSalonName, 'Salon B');
  assert.equal(sent.body.isRead, false);

  const inbox = await call('mB', 'GET', '/api/colleague-messages');
  assert.deepEqual(inbox.body.map((m: any) => m.id), [sent.body.id]);
  assert.deepEqual((await call('mC', 'GET', '/api/colleague-messages')).body, []);
  assert.deepEqual((await call(null, 'GET', '/api/colleague-messages')).body, []);

  assert.equal((await call('mC', 'POST', `/api/colleague-messages/${sent.body.id}/replies`, { body: 'x' })).status, 404);
  const reply = await call('mB', 'POST', `/api/colleague-messages/${sent.body.id}/replies`, { body: 'Yes!' });
  assert.equal(reply.status, 201);
  assert.equal(reply.body.replies.length, 1);
  assert.equal(reply.body.isRead, true, 'answering marks it read');
});

test('only managers write to other managers; the sender cannot mark read', async () => {
  assert.equal((await call('aA', 'POST', '/api/colleague-messages', { receiverId: 'mB', subject: 's', body: 'b' })).status, 403);
  assert.equal((await call('mA', 'POST', '/api/colleague-messages', { receiverId: 'aB', subject: 's', body: 'b' })).status, 400);
  assert.equal((await call('mA', 'POST', '/api/colleague-messages', { receiverId: 'mA', subject: 's', body: 'b' })).status, 400);
  assert.equal((await call('mA', 'POST', '/api/colleague-messages', { receiverId: 'mC', subject: '', body: 'b' })).status, 400);
  const sent = await call('mA', 'POST', '/api/colleague-messages', { receiverId: 'mC', subject: 's', body: 'b' });
  await call('mA', 'POST', `/api/colleague-messages/${sent.body.id}/read`);
  assert.equal((await call('mC', 'GET', '/api/colleague-messages')).body[0].isRead, false);
  await call('mC', 'POST', `/api/colleague-messages/${sent.body.id}/read`);
  assert.equal((await call('mC', 'GET', '/api/colleague-messages')).body[0].isRead, true);
});

test('courses: a manager enrols only their own staff; staff see only courses they are in', async () => {
  assert.equal((await call('aA', 'POST', '/api/training-courses', { title: 'x' })).status, 403);
  assert.equal((await call('mA', 'POST', '/api/training-courses', { title: 'x', enrolledArtistIds: ['aB'] })).status, 400);
  assert.equal((await call('mA', 'POST', '/api/training-courses', { title: 'x', isOnline: true, googleMeetUrl: 'javascript:alert(1)' })).status, 400);
  const created = await call('mA', 'POST', '/api/training-courses', { title: 'Balayage', enrolledArtistIds: ['aA'] });
  assert.equal(created.status, 201, created.body.error);
  assert.equal(created.body.salonName, 'Salon A');
  assert.equal(created.body.status, 'active');

  assert.equal((await call('mA', 'GET', '/api/training-courses')).body.length, 1);
  assert.equal((await call('mB', 'GET', '/api/training-courses')).body.length, 0);
  assert.equal((await call('aA', 'GET', '/api/training-courses')).body.length, 1);
  assert.equal((await call('aA2', 'GET', '/api/training-courses')).body.length, 0, 'not enrolled');
});

test('completing a course issues certificates to enrolled staff only, once', async () => {
  const course = (await call('mA', 'POST', '/api/training-courses', { title: 'Nails', enrolledArtistIds: ['aA'] })).body;
  const url = `/api/training-courses/${course.id}/complete`;
  assert.equal((await call('mB', 'POST', url, { artistIds: ['aA'], signature: 'B' })).status, 404);
  assert.equal((await call('mA', 'POST', url, { artistIds: ['aA2'], signature: 'A' })).status, 400, 'not enrolled');
  assert.equal((await call('mA', 'POST', url, { artistIds: [], signature: 'A' })).status, 400);
  const done = await call('mA', 'POST', url, { artistIds: ['aA'], signature: 'Signed A' });
  assert.equal(done.status, 200, done.body.error);
  assert.equal(done.body.status, 'completed');
  assert.deepEqual(done.body.graduatedArtistIds, ['aA']);
  const u = loadUser('aA') as any;
  assert.equal(u.uploadedCertificates.length, 1);
  assert.equal(u.uploadedCertificates[0].status, 'approved');
  assert.ok(u.certifications.includes('گواهی‌نامه دوره تخصصی: Nails'));
  assert.equal(u.isVerified, true);
  assert.equal((await call('mA', 'POST', url, { artistIds: ['aA'], signature: 'again' })).status, 409);
  assert.equal((loadUser('aA') as any).uploadedCertificates.length, 1);
});

test('post times are relative to now and fall back to the stored text', async () => {
  const { formatRelativeTime } = await import('../utils/shamsi');
  const now = new Date('2026-11-14T12:00:00Z');
  assert.equal(formatRelativeTime('2026-11-14T11:59:40Z', now), 'همین الان');
  assert.equal(formatRelativeTime('2026-11-14T11:55:00Z', now), '۵ دقیقه پیش');
  assert.equal(formatRelativeTime('2026-11-14 09:00:00', now), '۳ ساعت پیش', 'SQLite UTC format');
  assert.equal(formatRelativeTime('2026-11-13T10:00:00Z', now), 'دیروز');
  assert.equal(formatRelativeTime('2026-11-10T10:00:00Z', now), '۴ روز پیش');
  assert.match(formatRelativeTime('2026-10-01T10:00:00Z', now), /^۱۴۰۵\/۰۷\/۰۹$/);
  assert.equal(formatRelativeTime('امروز، ۱۲:۳۰', now), 'امروز، ۱۲:۳۰');
  assert.equal(formatRelativeTime(undefined, now), '');
});
