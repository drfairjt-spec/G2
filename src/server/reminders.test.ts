/**
 * Appointment reminders: one SMS per accepted booking for tomorrow (Tehran
 * time), only inside the daytime window, retried after a failed send.
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'legendin-rem-'));
process.env.DB_PATH = path.join(dir, 'test.db');

// 08:30 UTC = 12:00 in Tehran (UTC+3:30, no daylight saving since 2022).
const NOON = new Date(Date.UTC(2026, 10, 15, 8, 30));
const NIGHT = new Date(Date.UTC(2026, 10, 15, 22, 30)); // 02:00 next day in Tehran

let reminders: typeof import('./reminders');
let sms: typeof import('./sms');
let db: typeof import('./db').db;
const sent: { phone: string; text: string }[] = [];
let failNext = false;

before(async () => {
  const mappers = await import('./mappers');
  reminders = await import('./reminders');
  sms = await import('./sms');
  ({ db } = await import('./db'));
  sms.setSmsProvider({
    name: 'capture',
    async send(phone, text) {
      if (failNext) { failNext = false; throw new Error('provider down'); }
      sent.push({ phone, text });
    },
  });
  mappers.saveUser({ id: 'rc1', name: 'Client', role: 'client', phone: '09110000041' });
  mappers.saveUser({ id: 'rc2', name: 'Client 2', role: 'client', phone: '09110000042' });
  mappers.saveUser({ id: 'ra1', name: 'سالن آینه', role: 'manager', phone: '09110000043' });
  const { today, tomorrow } = reminders.tehranClock(NOON);
  const ins = db.prepare(`INSERT INTO client_requests (id, client_id, target_id, target_type, service_type, preferred_date, preferred_time, status)
                          VALUES (?, ?, 'ra1', 'salon', 'کوتاهی مو', ?, ?, ?)`);
  ins.run('due', 'rc1', tomorrow, '16:30', 'accepted');
  ins.run('pending', 'rc1', tomorrow, '17:30', 'pending');
  ins.run('today', 'rc1', today, '16:30', 'accepted');
  ins.run('later', 'rc2', '1499/01/01', '16:30', 'accepted');
});

test('tehranClock uses Tehran local date and rolls over the Persian new year', () => {
  const c = reminders.tehranClock(NOON);
  assert.equal(c.hour, 12);
  assert.equal(c.today, '1405/08/24');
  assert.equal(c.tomorrow, '1405/08/25');
  // 2026-03-20 21:00 UTC is 00:30 on 1 Farvardin 1405 in Tehran.
  const nowruz = reminders.tehranClock(new Date(Date.UTC(2026, 2, 20, 21, 0)));
  assert.equal(nowruz.today, '1405/01/01');
  assert.equal(reminders.tehranClock(new Date(Date.UTC(2026, 2, 20, 20, 0))).tomorrow, '1405/01/01');
});

test('nothing is sent outside the daytime window', async () => {
  assert.deepEqual(await reminders.runReminders(NIGHT), { sent: 0, failed: 0 });
  assert.equal(sent.length, 0);
});

test('a failed send is retried on the next run', async () => {
  failNext = true;
  assert.deepEqual(await reminders.runReminders(NOON), { sent: 0, failed: 1 });
  const row = db.prepare('SELECT reminder_sent_at FROM client_requests WHERE id = ?').get('due') as any;
  assert.equal(row.reminder_sent_at, null);
});

test("only tomorrow's accepted booking is reminded, once", async () => {
  assert.deepEqual(await reminders.runReminders(NOON), { sent: 1, failed: 0 });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].phone, '09110000041');
  assert.match(sent[0].text, /سالن آینه/);
  assert.match(sent[0].text, /۱۶:۳۰/);
  assert.deepEqual(await reminders.runReminders(new Date(NOON.getTime() + 3600_000)), { sent: 0, failed: 0 });
  assert.equal(sent.length, 1);
});

test('Kavenegar reminder template sends time, date and place as tokens', async () => {
  const calls: { url: string; body: string }[] = [];
  const k = new sms.KavenegarSmsProvider('KEY', {
    reminderTemplate: 'legendin-reminder',
    fetch: async (url, init) => {
      calls.push({ url, body: init.body });
      return { ok: true, status: 200, json: async () => ({ return: { status: 200 } }) };
    },
  });
  await k.sendReminder('09110000041', { date: '1405/08/25', time: '16:30', place: 'سالن آینه' }, 'text');
  assert.match(calls[0].url, /verify\/lookup\.json$/);
  const p = new URLSearchParams(calls[0].body);
  assert.equal(p.get('template'), 'legendin-reminder');
  assert.equal(p.get('token'), '16:30');
  assert.equal(p.get('token2'), '1405/08/25');
  assert.equal(p.get('token10'), 'سالن آینه');
});
