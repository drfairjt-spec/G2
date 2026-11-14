/**
 * Staff membership: adding staff, hiring from an application or an offer,
 * and ending a contract. managerId is the only definition of "works here".
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { AddressInfo } from 'net';
import type { Server } from 'http';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'legendin-staff-'));
process.env.DB_PATH = path.join(dir, 'test.db');

let server: Server;
let base = '';
let loadUser: typeof import('./mappers').loadUser;
let staff: typeof import('./staff');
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
  const { db } = await import('./db');
  const mappers = await import('./mappers');
  const auth = await import('./auth');
  const access = await import('./access');
  staff = await import('./staff');
  loadUser = mappers.loadUser;
  for (const u of [
    { id: 'mA', name: 'Manager A', role: 'manager', phone: '09110000001', salonName: 'Salon A', city: 'تهران' },
    { id: 'mB', name: 'Manager B', role: 'manager', phone: '09110000002', salonName: 'Salon B' },
    { id: 'aA', name: 'Artist A', role: 'artist', phone: '09110000003', managerId: 'mA', salonName: 'Salon A', contract: { contractType: 'درصدی', amount: '40%' } },
    { id: 'aFree', name: 'Free Artist', role: 'artist', phone: '09110000004', openForHiring: true },
    { id: 'aFree2', name: 'Free Artist 2', role: 'artist', phone: '09110000005' },
    { id: 'cA', name: 'Client A', role: 'client', phone: '09110000006' },
  ]) {
    mappers.saveUser(u);
    cookies[u.id] = `${auth.SESSION_COOKIE}=${auth.createSession(u.id)}`;
  }
  db.prepare(`INSERT INTO services (id, name) VALUES ('s1', 'Cut')`).run();

  const app = express();
  app.use(express.json());
  app.use(staff.staffRouter);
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

test('a manager adds a staff member who is stored with managerId and a contract', async () => {
  const r = await call('mA', 'POST', '/api/staff', {
    name: 'New Staff', phone: '۰۹۱۲ ۰۰۰ ۱۱۱۱', role: 'service-staff', title: 'Reception',
    assignedServiceIds: ['s1', 'nope'], contract: { contractType: 'حقوق ثابت', amount: '10,000,000' },
    managerId: 'mB',
  });
  assert.equal(r.status, 201, r.body.error);
  const saved = loadUser(r.body.user.id) as any;
  assert.equal(saved.phone, '09120001111');
  assert.equal(saved.managerId, 'mA', 'managerId always comes from the caller');
  assert.equal(saved.salonName, 'Salon A');
  assert.equal(saved.contract.contractType, 'حقوق ثابت');
  assert.deepEqual(saved.assignedServiceIds, ['s1']);
  assert.equal(r.body.user.phone, '09120001111', 'the manager sees their new staff in full');
});

test('adding staff: only managers, valid input, no taken phone', async () => {
  const ok = { name: 'X', phone: '09120002222', role: 'artist', contract: { contractType: 'درصدی', amount: '40%' } };
  assert.equal((await call('aA', 'POST', '/api/staff', ok)).status, 403);
  assert.equal((await call(null, 'POST', '/api/staff', ok)).status, 401);
  assert.equal((await call('mA', 'POST', '/api/staff', { ...ok, phone: '123' })).status, 400);
  assert.equal((await call('mA', 'POST', '/api/staff', { ...ok, role: 'manager' })).status, 400);
  assert.equal((await call('mA', 'POST', '/api/staff', { ...ok, contract: { contractType: 'x', amount: '1' } })).status, 400);
  assert.equal((await call('mA', 'POST', '/api/staff', { ...ok, phone: '09110000004' })).status, 409);
});

test('only the own manager (or the person) can end a contract; it clears membership', async () => {
  assert.equal((await call('mB', 'POST', '/api/staff/aA/terminate')).status, 403);
  assert.equal((await call('cA', 'POST', '/api/staff/aA/terminate')).status, 403);
  const r = await call('mA', 'POST', '/api/staff/aA/terminate');
  assert.equal(r.status, 200, r.body.error);
  const u = loadUser('aA') as any;
  assert.equal(u.managerId, undefined);
  assert.equal(u.contract, undefined);
  assert.equal(u.salonName ?? undefined, undefined);
  assert.equal(u.openForHiring, true);
  assert.equal((await call('mA', 'POST', '/api/staff/aA/terminate')).status, 403, 'no longer their staff');
  assert.equal((await call('aA', 'POST', '/api/staff/aA/terminate')).status, 409, 'not in a salon any more');
});

test('staff can leave their salon themselves', async () => {
  const add = await call('mB', 'POST', '/api/staff', { name: 'Leaver', phone: '09120003333', role: 'artist', contract: { contractType: 'درصدی', amount: '30%' } });
  const id = add.body.user.id;
  const auth = await import('./auth');
  cookies.leaver = `${auth.SESSION_COOKIE}=${auth.createSession(id)}`;
  assert.equal((await call('leaver', 'POST', `/api/staff/${id}/terminate`)).status, 200);
  assert.equal((loadUser(id) as any).managerId, undefined);
});

test('job application: artist applies, manager hires with a contract, atomically', async () => {
  assert.equal((await call('cA', 'POST', '/api/job-applications', { salonId: 'mA', message: 'hi' })).status, 403, 'clients cannot apply');
  assert.equal((await call('aFree', 'POST', '/api/job-applications', { salonId: 'cA', message: 'hi' })).status, 400);
  const sent = await call('aFree', 'POST', '/api/job-applications', {
    salonId: 'mA', message: 'Please hire me', positionTitle: 'Colorist', resumeFileUrl: 'blob:http://x/1',
  });
  assert.equal(sent.status, 201, sent.body.error);
  assert.equal(sent.body.resumeFileUrl, undefined, 'blob: URLs are dropped');
  assert.equal((await call('aFree', 'POST', '/api/job-applications', { salonId: 'mA', message: 'again' })).status, 409);

  const listMgr = await call('mA', 'GET', '/api/job-applications');
  assert.deepEqual(listMgr.body.map((a: any) => a.id), [sent.body.id]);
  assert.equal(listMgr.body[0].applicantName, 'Free Artist');
  assert.deepEqual((await call('mB', 'GET', '/api/job-applications')).body, []);

  const id = sent.body.id;
  assert.equal((await call('mB', 'POST', `/api/job-applications/${id}/accept`, { contract: { contractType: 'درصدی', amount: '45%' } })).status, 404);
  assert.equal((await call('mA', 'POST', `/api/job-applications/${id}/accept`, {})).status, 400, 'contract required');
  const hired = await call('mA', 'POST', `/api/job-applications/${id}/accept`, { contract: { contractType: 'درصدی', amount: '45%' } });
  assert.equal(hired.status, 200, hired.body.error);
  assert.equal(hired.body.application.status, 'accepted');
  const u = loadUser('aFree') as any;
  assert.equal(u.managerId, 'mA');
  assert.equal(u.contract.amount, '45%');
  assert.equal(u.openForHiring, false);
  assert.equal((await call('mA', 'POST', `/api/job-applications/${id}/decline`)).status, 409, 'already answered');
});

test('hiring someone who works at another salon fails and leaves the application pending', async () => {
  const sent = await call('aFree', 'POST', '/api/job-applications', { salonId: 'mB', message: 'switch' });
  assert.equal(sent.status, 201);
  const r = await call('mB', 'POST', `/api/job-applications/${sent.body.id}/accept`, { contract: { contractType: 'درصدی', amount: '50%' } });
  assert.equal(r.status, 409);
  assert.equal((loadUser('aFree') as any).managerId, 'mA');
  const { db } = await import('./db');
  assert.equal((db.prepare('SELECT status FROM job_applications WHERE id = ?').get(sent.body.id) as any).status, 'pending');
  assert.equal((await call('mB', 'POST', `/api/job-applications/${sent.body.id}/decline`)).status, 200);
});

test('accepting a hiring offer links the artist with a contract read from the offer', () => {
  assert.deepEqual(
    { ...staff.contractFromOffer('۳۵,۰۰۰,۰۰۰ تومان حقوق ثابت + ۴۰٪'), startDate: '' },
    { contractType: 'حقوق ثابت', amount: '۳۵,۰۰۰,۰۰۰ تومان حقوق ثابت + ۴۰٪', startDate: '' },
  );
  assert.equal(staff.contractFromOffer('اجاره صندلی ماهانه').contractType, 'اجاره‌ای');
  assert.equal(staff.contractFromOffer('۴۰٪').contractType, 'درصدی');
  assert.equal(staff.contractFromOffer(null).amount, 'طبق توافق');

  staff.linkToSalon('aFree2', 'mB', staff.contractFromOffer('۴۰٪'));
  assert.equal((loadUser('aFree2') as any).managerId, 'mB');
  assert.throws(() => staff.linkToSalon('aFree2', 'mA', staff.contractFromOffer('x')), { status: 409 });
  assert.throws(() => staff.linkToSalon('cA', 'mA', staff.contractFromOffer('x')), { status: 400 });
});
