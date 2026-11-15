/**
 * Client reviews: only for the client's own accepted booking whose date has
 * arrived, once per booking, rating 1-5; the target's rating is recomputed
 * and survives later profile saves.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { AddressInfo } from 'net';
import type { Server } from 'http';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'legendin-rev-'));
process.env.DB_PATH = path.join(dir, 'test.db');

let server: Server;
let base = '';
let mappers: typeof import('./mappers');
const cookies: Record<string, string> = {};

async function post(as: string | null, body: unknown) {
  const res = await fetch(base + '/api/reviews', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(as ? { Cookie: cookies[as] } : {}) },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as any };
}

before(async () => {
  const express = (await import('express')).default;
  mappers = await import('./mappers');
  const auth = await import('./auth');
  const access = await import('./access');
  const { db } = await import('./db');
  const reviews = await import('./reviews');
  for (const u of [
    { id: 'c1', name: 'Client One', role: 'client', phone: '09110000031' },
    { id: 'c2', name: 'Client Two', role: 'client', phone: '09110000032' },
    { id: 'a1', name: 'Artist', role: 'artist', phone: '09110000033', rating: 4.9 },
  ]) {
    mappers.saveUser(u);
    cookies[u.id] = `${auth.SESSION_COOKIE}=${auth.createSession(u.id)}`;
  }
  const ins = db.prepare(`INSERT INTO client_requests (id, client_id, target_id, target_type, service_type, preferred_date, preferred_time, status)
                          VALUES (?, ?, 'a1', 'artist', 'Hair', ?, '10:00', ?)`);
  ins.run('b-done', 'c1', '1405/01/10', 'accepted');
  ins.run('b-done2', 'c1', '1405/01/11', 'accepted');
  ins.run('b-pending', 'c1', '1405/01/12', 'pending');
  ins.run('b-future', 'c1', '1499/01/01', 'accepted');
  ins.run('b-other', 'c2', '1405/01/13', 'accepted');
  const app = express();
  app.use(express.json());
  app.use(reviews.reviewsRouter);
  app.use((err: any, _req: any, res: any, _next: any) => {
    if (err instanceof access.HttpError) return res.status(err.status).json({ error: err.message });
    res.status(500).json({ error: String(err) });
  });
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => server.close());

test('signed-out callers and non-clients are refused', async () => {
  assert.equal((await post(null, { bookingId: 'b-done', rating: 5 })).status, 401);
  assert.equal((await post('a1', { bookingId: 'b-done', rating: 5 })).status, 403);
});

test('rating must be a whole number from 1 to 5', async () => {
  for (const rating of [0, 6, 4.5, '5', undefined]) {
    assert.equal((await post('c1', { bookingId: 'b-done', rating })).status, 400, `rating ${rating}`);
  }
});

test("another client's booking, a pending one and a future one cannot be reviewed", async () => {
  assert.equal((await post('c1', { bookingId: 'b-other', rating: 5 })).status, 404);
  assert.equal((await post('c1', { bookingId: 'nope', rating: 5 })).status, 404);
  assert.equal((await post('c1', { bookingId: 'b-pending', rating: 5 })).status, 400);
  assert.equal((await post('c1', { bookingId: 'b-future', rating: 5 })).status, 400);
});

test('one review per booking; the review lands on the provider and updates the rating', async () => {
  const r = await post('c1', { bookingId: 'b-done', rating: 4, comment: '  عالی بود  ' });
  assert.equal(r.status, 201);
  assert.equal(r.body.comment, 'عالی بود');
  assert.equal((await post('c1', { bookingId: 'b-done', rating: 5 })).status, 409);
  assert.equal((await post('c1', { bookingId: 'b-done2', rating: 2 })).status, 201);
  const artist = mappers.loadUser('a1') as any;
  assert.equal(artist.reviews.length, 2);
  assert.equal(artist.reviews[0].reviewerName, 'Client One');
  assert.equal(artist.rating, 3);
});

test('a later profile save keeps the booking reviews', async () => {
  const artist = mappers.loadUser('a1') as any;
  mappers.saveUser({ ...artist, bio: 'updated', reviews: [] });
  assert.equal((mappers.loadUser('a1') as any).reviews.length, 2);
  // And the one-per-booking rule still holds after the save.
  assert.equal((await post('c1', { bookingId: 'b-done', rating: 5 })).status, 409);
});
