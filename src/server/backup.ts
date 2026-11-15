import './env';
import fs from 'fs';
import path from 'path';
import { db } from './db';

/**
 * Nightly SQLite backup. Uses better-sqlite3's online backup API, which takes a
 * consistent copy while the server keeps writing (WAL mode). Copies older than
 * the retention window are deleted after a successful backup.
 *
 * BACKUP_DIR        where copies go (default: data/backups). Point it at a
 *                   second disk or a mounted bucket in production.
 * BACKUP_RETENTION_DAYS  default 14.
 * BACKUP_DISABLED=true   turns the schedule off (e.g. when the host snapshots).
 */
export const BACKUP_PREFIX = 'legendin-';
export const BACKUP_SUFFIX = '.db';
const DAY_MS = 24 * 60 * 60_000;

export function backupDir(): string {
  return process.env.BACKUP_DIR || path.join(process.cwd(), 'data', 'backups');
}

export function retentionDays(): number {
  const n = Number(process.env.BACKUP_RETENTION_DAYS);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 14;
}

/** File name for a backup taken at `now`, sortable by time. */
export function backupFileName(now: Date): string {
  return `${BACKUP_PREFIX}${now.toISOString().replace(/[:.]/g, '-')}${BACKUP_SUFFIX}`;
}

/** Backup files (by name) older than the retention window. Other files are never touched. */
export function backupsToPrune(files: { name: string; mtimeMs: number }[], nowMs: number, days: number): string[] {
  const cutoff = nowMs - days * DAY_MS;
  return files
    .filter(f => f.name.startsWith(BACKUP_PREFIX) && f.name.endsWith(BACKUP_SUFFIX) && f.mtimeMs < cutoff)
    .map(f => f.name);
}

function listBackups(dir: string) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter(n => n.startsWith(BACKUP_PREFIX) && n.endsWith(BACKUP_SUFFIX))
    .map(name => ({ name, mtimeMs: fs.statSync(path.join(dir, name)).mtimeMs }));
}

/** Takes one backup and prunes old ones. Returns the new file path. */
export async function runBackup(dir = backupDir(), days = retentionDays(), now = new Date()): Promise<string> {
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, backupFileName(now));
  const tmp = `${target}.partial`;
  await db.backup(tmp);
  fs.renameSync(tmp, target); // a half-written copy never looks like a backup
  for (const name of backupsToPrune(listBackups(dir), now.getTime(), days)) {
    fs.rmSync(path.join(dir, name), { force: true });
  }
  return target;
}

/** Backs up now if the newest copy is over a day old, then every 24h. */
export function scheduleNightlyBackup(): NodeJS.Timeout | null {
  if (process.env.BACKUP_DISABLED === 'true') return null;
  const tick = async () => {
    try {
      const newest = Math.max(0, ...listBackups(backupDir()).map(f => f.mtimeMs));
      if (Date.now() - newest < DAY_MS - 60_000) return;
      const file = await runBackup();
      console.log(`[backup] wrote ${file}`);
    } catch (err) {
      console.error('[backup] FAILED:', err);
    }
  };
  void tick();
  const timer = setInterval(tick, 60 * 60_000); // hourly check, one copy per day
  timer.unref();
  return timer;
}

/** Tables whose row counts the restore check prints, so a copy can be compared with what you expect. */
export const KEY_TABLES = ['users', 'client_requests', 'transactions', 'payments', 'reviews', 'crm_customer_profiles'] as const;

export interface BackupCheck { ok: boolean; integrity: string; counts: Record<string, number | null> }

/**
 * Opens a backup read-only and checks it before a restore: SQLite integrity
 * check plus row counts of the key tables (null when a table is missing).
 * Never writes to the file. See docs/RESTORE.md.
 */
export async function checkBackup(file: string): Promise<BackupCheck> {
  const Database = (await import('better-sqlite3')).default;
  const copy = new Database(file, { readonly: true, fileMustExist: true });
  try {
    const integrity = String((copy.pragma('integrity_check', { simple: true }) as unknown) ?? '');
    const counts: Record<string, number | null> = {};
    for (const t of KEY_TABLES) {
      const exists = copy.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
      counts[t] = exists ? (copy.prepare(`SELECT COUNT(*) AS n FROM "${t}"`).get() as { n: number }).n : null;
    }
    return { ok: integrity === 'ok' && counts.users !== null, integrity, counts };
  } finally {
    copy.close();
  }
}
