/**
 * Service catalogue: one tree, no duplicates, old ids kept, medical services
 * labelled, and the start-up sync updates an old database without breaking
 * bookings that point at old rows.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'legendin-catalog-'));
process.env.DB_PATH = path.join(dir, 'test.db');

const catalog = await import('../serviceCatalog');
const { db } = await import('./db');
const { syncServiceCatalog } = await import('./serviceCatalogSync');

test('catalogue: unique ids and names, every service priced and timed', () => {
  const ids = catalog.CATALOG_SERVICES.map(s => s.id);
  assert.equal(new Set(ids).size, ids.length, 'duplicate id');
  const names = catalog.BOOKABLE_SERVICES.map(s => s.name);
  assert.equal(new Set(names).size, names.length, 'a service appears twice');
  for (const s of catalog.BOOKABLE_SERVICES) {
    assert.ok(s.price > 0 && s.durationMinutes > 0, `${s.name} needs a default price and duration`);
    assert.ok(s.parentServiceId, `${s.name} needs a group`);
  }
  assert.equal(catalog.SERVICE_CATALOG.length, 9);
});

test('catalogue: the 8 earlier services keep their ids and prices', () => {
  const old: Record<string, number> = { s1: 2500000, s2: 1800000, s3: 800000, s4: 400000, s5: 700000, s6: 5000000, s7: 1500000, s8: 1200000 };
  for (const [id, price] of Object.entries(old)) {
    const s = catalog.BOOKABLE_SERVICES.find(x => x.id === id);
    assert.ok(s, `${id} missing`);
    assert.equal(s!.price, price, `${id} price changed`);
  }
});

test('catalogue: injectable and surgical services are labelled clinic-only', () => {
  const medical = catalog.SERVICE_CATALOG.flatMap(c => c.groups).find(g => g.id === 'skin-medical')!;
  assert.ok(medical.services.every(s => s.clinicOnly));
  const byName = (n: string) => catalog.BOOKABLE_SERVICES.find(s => s.name === n)!;
  assert.equal(byName('کاشت مو و ابرو').clinicOnly, true);
  assert.equal(byName('هیدرافیشیال').clinicOnly, undefined);
});

test('older artist profiles still match the new categories', () => {
  const nails = catalog.SERVICE_CATALOG.find(c => c.id === 'c-nails')!;
  const hair = catalog.SERVICE_CATALOG.find(c => c.id === 'c-hair')!;
  assert.ok(catalog.artistInCategory({ skills: [{ name: 'کاشت ژل', category: 'ناخن' }] }, nails));
  assert.ok(catalog.artistInCategory({ skills: [{ name: 'بالیاژ', category: 'رنگ مو' }] }, hair));
  assert.ok(!catalog.artistInCategory({ skills: [{ name: 'کاشت ژل', category: 'ناخن' }] }, hair));
});

test('sync: an old database gets the new catalogue; unused old rows go, used ones stay', () => {
  // An older catalogue: two category lines, one still used by a booking.
  db.exec(`DELETE FROM client_requests; DELETE FROM services;`);
  db.prepare(`INSERT INTO services (id, parent_service_id, name, duration_minutes, price) VALUES ('s_nails', NULL, 'لاین ناخن', 0, 0)`).run();
  db.prepare(`INSERT INTO services (id, parent_service_id, name, duration_minutes, price) VALUES ('old_used', NULL, 'خدمت قدیمی', 30, 100000)`).run();
  db.prepare(`INSERT INTO services (id, parent_service_id, name, duration_minutes, price) VALUES ('s3', 's_nails', 'کاشت ناخن ژل', 90, 800000)`).run();
  db.prepare(`INSERT INTO users (id, name, role, phone) VALUES ('cat-c', 'c', 'client', '09120009001'), ('cat-a', 'a', 'artist', '09120009002')`).run();
  db.prepare(`INSERT INTO client_requests (id, client_id, target_id, target_type, service_type, service_id, status, created_at)
              VALUES ('r-old', 'cat-c', 'cat-a', 'artist', 'خدمت قدیمی', 'old_used', 'accepted', '2026-01-01')`).run();

  const { removed } = syncServiceCatalog();
  const ids = new Set((db.prepare('SELECT id FROM services').all() as { id: string }[]).map(r => r.id));
  assert.ok(!ids.has('s_nails'), 'unused old category line removed');
  assert.ok(ids.has('old_used'), 'a service a booking points at is kept');
  assert.equal(removed, 1);
  const s3 = db.prepare('SELECT parent_service_id, name FROM services WHERE id = ?').get('s3') as any;
  assert.equal(s3.parent_service_id, 'nail-ext');
  assert.equal(s3.name, 'کاشت ژل');
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM services WHERE duration_minutes > 0').get() as any).n, catalog.BOOKABLE_SERVICES.length + 1);

  // Running it again changes nothing.
  assert.equal(syncServiceCatalog().removed, 0);
});
