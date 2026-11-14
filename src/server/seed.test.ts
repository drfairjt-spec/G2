/**
 * Seeding: a fresh database, then a forced re-seed over it (the demo now has
 * booking income rows that reference bookings, so the delete order matters).
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'legendin-seed-'));
process.env.DB_PATH = path.join(dir, 'test.db');

after(async () => {
  (await import('./db')).db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('seeding twice with force works and keeps Finance and CRM in step', async () => {
  const { db } = await import('./db');
  const { seedDatabase } = await import('./seed');
  seedDatabase();
  const count = () => (db.prepare(`SELECT COUNT(*) AS n FROM transactions WHERE id LIKE 'booking-income-%'`).get() as any).n;
  const accepted = () => (db.prepare(`SELECT COUNT(*) AS n FROM client_requests r JOIN users u ON u.id = r.target_id
    WHERE r.status = 'accepted' AND r.price > 0 AND (u.role = 'manager' OR json_extract(u.profile_json, '$.managerId') IS NOT NULL)`).get() as any).n;
  assert.ok(count() > 0);
  assert.equal(count(), accepted(), 'one income row per accepted salon booking');
  assert.doesNotThrow(() => seedDatabase(true));
  assert.equal(count(), accepted());
  const course = db.prepare(`SELECT enrolled_json FROM training_courses WHERE id = 'course-1'`).get() as any;
  assert.deepEqual(JSON.parse(course.enrolled_json), ['a1', 'a2'], 'demo courses have students, so they can be completed');
});
