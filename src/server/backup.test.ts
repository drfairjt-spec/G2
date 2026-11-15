import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'legendin-backup-'));
process.env.DB_PATH = path.join(dir, 'test.db');

const DAY = 24 * 60 * 60_000;

test('prunes only backup files older than the retention window', async () => {
  const { backupsToPrune } = await import('./backup');
  const now = Date.UTC(2026, 10, 15);
  const files = [
    { name: 'legendin-old.db', mtimeMs: now - 15 * DAY },
    { name: 'legendin-edge.db', mtimeMs: now - 13 * DAY },
    { name: 'notes.txt', mtimeMs: now - 100 * DAY },
    { name: 'legendin-x.db.partial', mtimeMs: now - 100 * DAY },
  ];
  assert.deepEqual(backupsToPrune(files, now, 14), ['legendin-old.db']);
});

test('runBackup writes a readable copy and removes expired ones', async () => {
  const { runBackup, backupFileName } = await import('./backup');
  const { db } = await import('./db');
  const Database = (await import('better-sqlite3')).default;
  const out = path.join(dir, 'backups');
  fs.mkdirSync(out);
  const stale = path.join(out, backupFileName(new Date(Date.now() - 20 * DAY)));
  fs.writeFileSync(stale, '');
  fs.utimesSync(stale, new Date(Date.now() - 20 * DAY), new Date(Date.now() - 20 * DAY));

  const file = await runBackup(out, 14);
  assert.ok(fs.existsSync(file));
  assert.ok(!fs.existsSync(stale));
  const copy = new Database(file, { readonly: true });
  const live = (db.prepare('SELECT count(*) AS n FROM users').get() as { n: number }).n;
  assert.equal((copy.prepare('SELECT count(*) AS n FROM users').get() as { n: number }).n, live);
  copy.close();
});

test('checkBackup passes a real backup and fails a damaged or foreign file', async () => {
  const { runBackup, checkBackup } = await import('./backup');
  const good = await runBackup(path.join(dir, 'check'), 14, new Date());
  const r = await checkBackup(good);
  assert.equal(r.ok, true);
  assert.equal(r.integrity, 'ok');
  assert.equal(typeof r.counts.users, 'number');

  const junk = path.join(dir, 'junk.db');
  fs.writeFileSync(junk, 'not a database at all, just text '.repeat(200));
  await assert.rejects(checkBackup(junk));

  const Database = (await import('better-sqlite3')).default;
  const other = path.join(dir, 'other.db');
  new Database(other).exec('CREATE TABLE notes (x)').close();
  const o = await checkBackup(other);
  assert.equal(o.ok, false);
  assert.equal(o.counts.users, null);
});
