/**
 * Bookings: which new bookings are accepted, and the salon income an accepted
 * booking creates (and removes again when it is cancelled or declined).
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'legendin-bookings-'));
process.env.DB_PATH = path.join(dir, 'test.db');

let bookings: typeof import('./bookings');
let db: typeof import('./db').db;
let today = '';
let tomorrow = '';

function addRequest(id: string, targetId: string, status: string, price: number | null, date = tomorrow, time = '10:00') {
  db.prepare(`INSERT INTO client_requests (id, client_id, target_id, target_type, service_type, preferred_date, preferred_time, status, price)
              VALUES (?, 'cA', ?, 'artist', 'Cut', ?, ?, ?, ?)`).run(id, targetId, date, time, status, price);
}
const setStatus = (id: string, status: string) => db.prepare('UPDATE client_requests SET status = ? WHERE id = ?').run(status, id);
const incomeOf = (id: string) => db.prepare('SELECT * FROM transactions WHERE id = ?').get(bookings.BOOKING_INCOME_PREFIX + id) as any;

before(async () => {
  db = (await import('./db')).db;
  const mappers = await import('./mappers');
  const shamsi = await import('../utils/shamsi');
  bookings = await import('./bookings');
  today = shamsi.getCurrentJalaliDateString();
  const [y, m, d] = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10).split('-').map(Number);
  const [jy, jm, jd] = shamsi.gregorianToJalali(y, m, d);
  tomorrow = `${jy}/${String(jm).padStart(2, '0')}/${String(jd).padStart(2, '0')}`;
  for (const u of [
    { id: 'mA', name: 'Manager A', role: 'manager', phone: '09110000001', salonName: 'Salon A' },
    { id: 'aA', name: 'Artist A', role: 'artist', phone: '09110000002', managerId: 'mA' },
    { id: 'aSolo', name: 'Solo Artist', role: 'artist', phone: '09110000003' },
    { id: 'aOff', name: 'Off Artist', role: 'artist', phone: '09110000004', acceptingRequests: false },
    { id: 'cA', name: 'Client A', role: 'client', phone: '09110000005' },
  ]) mappers.saveUser(u);
});

after(() => {
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a new booking needs a real, open target, a future date and a free slot', () => {
  const ok = { preferredDate: tomorrow, preferredTime: '12:00' };
  assert.doesNotThrow(() => bookings.assertBookable('aA', 'artist', 'cA', ok));
  assert.doesNotThrow(() => bookings.assertBookable('mA', 'salon', 'cA', ok));
  assert.doesNotThrow(() => bookings.assertBookable('aA', 'artist', 'cA', { ...ok, preferredDate: today }));
  assert.throws(() => bookings.assertBookable('mA', 'artist', 'cA', ok), { status: 400 }, 'type must match role');
  assert.throws(() => bookings.assertBookable('nobody', 'artist', 'cA', ok), { status: 400 });
  assert.throws(() => bookings.assertBookable('aOff', 'artist', 'cA', ok), { status: 409 });
  assert.throws(() => bookings.assertBookable('cA', 'artist', 'cA', ok), { status: 400 });
  assert.throws(() => bookings.assertBookable('aA', 'artist', 'cA', { ...ok, preferredDate: '1400/01/01' }), { status: 400 });
  assert.throws(() => bookings.assertBookable('aA', 'artist', 'cA', { preferredDate: tomorrow }), { status: 400 });
  addRequest('taken', 'aA', 'pending', null, tomorrow, '12:00');
  assert.throws(() => bookings.assertBookable('aA', 'artist', 'cA', ok), { status: 409 });
  setStatus('taken', 'declined');
  assert.doesNotThrow(() => bookings.assertBookable('aA', 'artist', 'cA', ok), 'declined bookings free the slot');
});

test('Shamsi dates compare after normalising digits and padding', () => {
  assert.equal(bookings.normalizeShamsiDate('۱۴۰۵/۴/۹'), '1405/04/09');
  assert.equal(bookings.normalizeShamsiDate('bad'), '');
});

test("accepting a staff member's booking books income into their salon, tagged with the artist", () => {
  addRequest('r1', 'aA', 'pending', 500000);
  bookings.syncBookingIncome('r1');
  assert.equal(incomeOf('r1'), undefined, 'pending: no income yet');
  setStatus('r1', 'accepted');
  bookings.syncBookingIncome('r1');
  const tx = incomeOf('r1');
  assert.equal(tx.salon_id, 'mA');
  assert.equal(tx.direction, 'income');
  assert.equal(tx.category, 'درآمد خدمات');
  assert.equal(tx.amount, 500000);
  assert.equal(tx.related_staff_id, 'aA');
  assert.equal(tx.related_request_id, 'r1');
  bookings.syncBookingIncome('r1');
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM transactions WHERE related_request_id = ?').get('r1') as any).n, 1, 'idempotent');
  setStatus('r1', 'cancelled');
  bookings.syncBookingIncome('r1');
  assert.equal(incomeOf('r1'), undefined, 'cancelling removes the income');
});

test('salon bookings go to the salon itself; no salon or no price means no income', () => {
  db.prepare(`INSERT INTO client_requests (id, client_id, target_id, target_type, service_type, status, price)
              VALUES ('r2', 'cA', 'mA', 'salon', 'Spa', 'accepted', 900000)`).run();
  bookings.syncBookingIncome('r2');
  assert.equal(incomeOf('r2').salon_id, 'mA');
  assert.equal(incomeOf('r2').related_staff_id, null);

  addRequest('r3', 'aSolo', 'accepted', 400000, tomorrow, '15:00');
  bookings.syncBookingIncome('r3');
  assert.equal(incomeOf('r3'), undefined, 'independent artist has no salon ledger');

  addRequest('r4', 'aA', 'accepted', null, tomorrow, '16:30');
  bookings.syncBookingIncome('r4');
  assert.equal(incomeOf('r4'), undefined, 'no price, no income');
});

test('a booking of a claimed discounted slot is priced and categorised from the slot', () => {
  db.prepare(`INSERT INTO discounted_slots (id, artist_id, date, time, original_price, discounted_price, status, claimed_by_client_id)
              VALUES ('s1', 'aA', ?, '18:00', 1000000, 800000, 'claimed', 'cA')`).run(tomorrow);
  assert.equal(bookings.claimedSlotFor('cA', 'aA', tomorrow, '18:00').discounted_price, 800000);
  assert.equal(bookings.claimedSlotFor('cB', 'aA', tomorrow, '18:00'), undefined, 'only the claiming client');
  addRequest('r5', 'aA', 'accepted', 800000, tomorrow, '18:00');
  bookings.syncBookingIncome('r5');
  assert.equal(incomeOf('r5').category, 'درآمد نوبت تخفیف‌دار');
});

test('dates and times are validated strictly', () => {
  assert.equal(bookings.normalizeShamsiDate('1405/13/01'), '');
  assert.equal(bookings.normalizeShamsiDate('1405/9/1'), '1405/09/01');
  assert.equal(bookings.isSlotTime('09:00'), true);
  assert.equal(bookings.isSlotTime('25:99'), false);
  assert.equal(bookings.isSlotTime('9:00'), false);
  assert.throws(() => bookings.assertBookable('aA', 'artist', 'cA', { preferredDate: tomorrow, preferredTime: '25:99' }), { status: 400 });
  addRequest('norm', 'aA', 'pending', null, tomorrow, '19:30');
  const [y, m, d] = tomorrow.split('/');
  const unpadded = `${y}/${Number(m)}/${Number(d)}`;
  assert.throws(() => bookings.assertBookable('aA', 'artist', 'cA', { preferredDate: unpadded, preferredTime: '19:30' }), { status: 409 },
    'an unpadded date still clashes');
});

test('booking income stays with the salon that earned it and cannot be hijacked', () => {
  addRequest('own1', 'aA', 'accepted', 300000, tomorrow, '09:00');
  bookings.syncBookingIncome('own1');
  assert.equal(incomeOf('own1').salon_id, 'mA');
  // The artist leaves the salon; re-syncing the unchanged booking keeps the income in mA.
  db.prepare(`UPDATE users SET profile_json = '{}' WHERE id = 'aA'`).run();
  bookings.syncBookingIncome('own1');
  assert.equal(incomeOf('own1')?.salon_id, 'mA');
  assert.equal(incomeOf('own1').related_staff_id, 'aA');
  // A row that was tampered into a cost is put back to income on the next sync.
  db.prepare(`UPDATE transactions SET direction = 'cost' WHERE id = ?`).run(bookings.BOOKING_INCOME_PREFIX + 'own1');
  bookings.syncBookingIncome('own1');
  assert.equal(incomeOf('own1').direction, 'income');
  db.prepare(`UPDATE users SET profile_json = '{"managerId":"mA"}' WHERE id = 'aA'`).run();
});
