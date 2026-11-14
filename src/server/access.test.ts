/**
 * Access rules: what each viewer is sent from a profile, which profile fields
 * each editor may change, which bookings each actor sees, and which booking
 * status changes each side may make.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'legendin-access-'));
process.env.DB_PATH = path.join(dir, 'test.db');

let access: typeof import('./access');
let loadUser: typeof import('./mappers').loadUser;

const mA = { id: 'mA', role: 'manager' as const };
const mB = { id: 'mB', role: 'manager' as const };
const aA = { id: 'aA', role: 'artist' as const, managerId: 'mA' };
const aFree = { id: 'aFree', role: 'artist' as const };
const cA = { id: 'cA', role: 'client' as const };
const cB = { id: 'cB', role: 'client' as const };

before(async () => {
  const { db } = await import('./db');
  const mappers = await import('./mappers');
  access = await import('./access');
  loadUser = mappers.loadUser;
  for (const u of [
    { id: 'mA', name: 'Manager A', role: 'manager', phone: '0911', salonName: 'Salon A' },
    { id: 'mB', name: 'Manager B', role: 'manager', phone: '0912', salonName: 'Salon B', contactAllowed: false },
    {
      id: 'aA', name: 'Artist A', role: 'artist', phone: '0913', email: 'a@example.com', managerId: 'mA',
      contract: { contractType: 'درصدی', amount: '40%' }, uploadedCertificates: [{ id: 'c1', title: 'x', documentUrl: '/u/x.pdf', status: 'approved' }],
    },
    { id: 'aFree', name: 'Free Artist', role: 'artist', phone: '0915' },
    { id: 'cA', name: 'Client A', role: 'client', phone: '0914' },
    { id: 'cB', name: 'Client B', role: 'client', phone: '0916' },
  ]) mappers.saveUser(u);
  const ins = db.prepare(`INSERT INTO client_requests (id, client_id, target_id, target_type, service_type, preferred_date, preferred_time, status)
                          VALUES (?, ?, ?, ?, 'x', '1405/05/01', ?, ?)`);
  ins.run('r1', 'cA', 'aA', 'artist', '10:00', 'pending');
  ins.run('r2', 'cB', 'mB', 'salon', '11:00', 'accepted');
  ins.run('r3', 'cB', 'aFree', 'artist', '12:00', 'declined');
});

after(async () => {
  (await import('./db')).db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('anonymous viewers get no phone, e-mail, contract or documents', () => {
  const view = access.viewUser(loadUser('aA')!, null) as any;
  assert.equal(view.name, 'Artist A');
  assert.equal(view.managerId, 'mA');
  for (const k of ['phone', 'email', 'contract', 'uploadedCertificates']) assert.equal(view[k], undefined, k);
});

test('the account itself and its own salon manager see the full profile', () => {
  assert.equal((access.viewUser(loadUser('aA')!, aA) as any).email, 'a@example.com');
  assert.equal((access.viewUser(loadUser('aA')!, mA) as any).contract.amount, '40%');
  assert.equal((access.viewUser(loadUser('aA')!, mB) as any).contract, undefined);
  assert.equal((access.viewUser(loadUser('cA')!, mA) as any).phone, undefined);
});

test("a manager's phone is public unless they turned contact off", () => {
  assert.equal((access.viewUser(loadUser('mA')!, null) as any).phone, '0911');
  assert.equal((access.viewUser(loadUser('mB')!, null) as any).phone, undefined);
});

test('users cannot set their own managerId, VIP, verification, rating or contract', () => {
  const stored = loadUser('cA')!;
  const out = access.applyProfileEdit(stored, {
    ...stored, bio: 'hi', managerId: 'mA', isVip: true, isVerified: true, rating: 5, contract: { amount: '1' },
  }, cA);
  assert.equal(out.bio, 'hi');
  for (const k of ['managerId', 'isVip', 'isVerified', 'rating', 'contract']) assert.equal(out[k], undefined, k);
});

test('a profile edit never changes managerId; new certificates start pending and approvals stick', () => {
  const stored = loadUser('aA')!;
  const out = access.applyProfileEdit(stored, {
    ...stored,
    managerId: undefined,
    uploadedCertificates: [
      { id: 'c1', title: 'x', documentUrl: '/u/x.pdf', status: 'rejected' },
      { id: 'c2', title: 'y', documentUrl: '/u/y.pdf', status: 'approved' },
    ],
  }, aA);
  assert.equal(out.managerId, 'mA', 'leaving goes through POST /api/staff/:id/terminate');
  assert.deepEqual(out.uploadedCertificates.map((c: any) => c.status), ['approved', 'pending']);
  assert.equal(out.contract.amount, '40%', 'contract is the manager\'s to change');
});

test('a manager edits only allowed fields, and keeps private fields they were not sent', () => {
  const client = loadUser('cA')!;
  const publicCopy = access.viewUser(client, mA) as any;
  const out = access.applyProfileEdit(client, { ...publicCopy, isLoyalClient: true, name: 'Renamed' }, mA);
  assert.equal(out.isLoyalClient, true);
  assert.equal(out.name, 'Client A');
  assert.equal(out.phone, '0914');
});

test('a manager cannot take over an artist through a profile edit, even with an accepted offer', async () => {
  const { db } = await import('./db');
  const stored = loadUser('aFree')!;
  assert.throws(() => access.applyProfileEdit(stored, { ...stored, managerId: 'mA' }, mA), { status: 403 });
  db.prepare(`INSERT INTO hiring_offers (id, manager_id, artist_id, status) VALUES ('o1', 'mA', 'aFree', 'accepted')`).run();
  assert.throws(() => access.applyProfileEdit(stored, { ...stored, managerId: 'mA' }, mA), { status: 403 });
});

test("a manager cannot move or release their staff by profile edit, or edit another salon's staff", () => {
  const stored = loadUser('aA')!;
  assert.equal(access.applyProfileEdit(stored, { ...stored, managerId: 'mB' }, mA).managerId, 'mA');
  assert.equal(access.applyProfileEdit(stored, { ...stored, managerId: undefined }, mA).managerId, 'mA');
  assert.throws(() => access.applyProfileEdit(stored, stored, mB), { status: 403 });
  assert.throws(() => access.applyProfileEdit(stored, stored, cA), { status: 403 });
});

test('bookings are visible only to their parties', () => {
  const ids = (actor: any) => access.visibleClientRequests(actor).map((r: any) => r.id).sort();
  assert.deepEqual(ids(cA), ['r1']);
  assert.deepEqual(ids(aA), ['r1']);
  assert.deepEqual(ids(mA), ['r1'], 'manager sees bookings of their staff');
  assert.deepEqual(ids(mB), ['r2']);
  assert.deepEqual(ids(cB), ['r2', 'r3']);
});

test('booked slots carry no client details and skip declined bookings', () => {
  const slots = access.bookedSlots();
  assert.deepEqual(slots.map(s => s.preferredTime).sort(), ['10:00', '11:00']);
  assert.deepEqual(Object.keys(slots[0]).sort(), ['preferredDate', 'preferredTime', 'targetId']);
});

test('a client can only cancel; the provider accepts or declines', () => {
  assert.equal(access.bookingSide(cA, 'cA', 'aA'), 'client');
  assert.equal(access.bookingSide(mA, 'cA', 'aA'), 'provider');
  assert.throws(() => access.bookingSide(mB, 'cA', 'aA'), { status: 403 });
  assert.throws(() => access.assertBookingTransition('client', 'pending', 'accepted'), { status: 403 });
  access.assertBookingTransition('client', 'accepted', 'cancelled');
  access.assertBookingTransition('provider', 'pending', 'accepted');
  assert.throws(() => access.assertBookingTransition('provider', 'declined', 'accepted'), { status: 403 });
});
