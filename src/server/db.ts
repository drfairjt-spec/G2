import './env';
import Database from 'better-sqlite3';
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { localizeStockImages } from '../stockImages';

// Define DB_PATH
const DB_PATH: string = process.env.DB_PATH || path.join(process.cwd(), 'data', 'legendin.db');

// Ensure the database directory exists
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

// Initialize database. With TURSO_DATABASE_URL (Vercel: every serverless
// instance needs the same data) the file at DB_PATH is an embedded replica of a
// hosted libSQL database: writes go to the primary, reads stay local after a
// sync. Without it, a plain local SQLite file (better-sqlite3).
// DB_DRIVER=libsql runs libSQL on a local file (tests of the driver swap).
const TURSO_URL = process.env.TURSO_DATABASE_URL;
const useLibsql = Boolean(TURSO_URL) || process.env.DB_DRIVER === 'libsql';
// Each process gets its own replica file: a process that died while setting
// one up leaves a file libSQL refuses to reopen ("metadata file does not exist").
const REPLICA_PATH = TURSO_URL
  ? DB_PATH.replace(/(\.db)?$/, `-replica-${process.pid}-${Date.now().toString(36)}.db`)
  : DB_PATH;
// libSQL is loaded only when used, so a plain-SQLite server (Liara) never
// depends on its native binary. require() exists in the CJS bundle; the ESM
// dev server (tsx) builds one.
const loadLibsql = (): any =>
  (typeof require !== 'undefined' ? require : createRequire(import.meta.url))('libsql');
const db: Database.Database = useLibsql
  ? new (loadLibsql())(REPLICA_PATH, TURSO_URL ? { syncUrl: TURSO_URL, authToken: process.env.TURSO_AUTH_TOKEN } : {})
  : new Database(DB_PATH);
if (useLibsql) {
  // Named parameters ("@name" bound from { name }) do not bind over the
  // network (Turso: every value arrived as NULL). Rewrite them to positional
  // "?" and pass the values in order; local libSQL files take that too.
  const prepare = db.prepare.bind(db);
  (db as any).prepare = (sql: string) => {
    const order: string[] = [];
    const positional = sql.replace(/[@:$]([A-Za-z_]\w*)/g, (_m, name: string) => { order.push(name); return '?'; });
    const stmt: any = prepare(order.length ? positional : sql);
    if (!order.length) return stmt;
    const fix = (args: any[]) => {
      const [first] = args;
      if (args.length !== 1 || !first || typeof first !== 'object' || Array.isArray(first) || Buffer.isBuffer(first)) return args;
      return order.map(name => first[name]);
    };
    for (const fn of ['run', 'get', 'all', 'iterate']) {
      const orig = stmt[fn]?.bind(stmt);
      if (orig) stmt[fn] = (...args: any[]) => orig(...fix(args));
    }
    return stmt;
  };
  // libSQL's transaction() cannot nest; better-sqlite3 nests with savepoints
  // and the services rely on that (e.g. a hire inside a larger write).
  let depth = 0;
  (db as any).transaction = (fn: (...a: any[]) => any) => (...args: any[]) => {
    const sp = `sp_${depth}`;
    db.exec(depth === 0 ? 'BEGIN' : `SAVEPOINT ${sp}`);
    depth++;
    try {
      const result = fn(...args);
      depth--;
      db.exec(depth === 0 ? 'COMMIT' : `RELEASE ${sp}`);
      return result;
    } catch (err) {
      depth--;
      db.exec(depth === 0 ? 'ROLLBACK' : `ROLLBACK TO ${sp}; RELEASE ${sp}`);
      throw err;
    }
  };
}
if (TURSO_URL) syncWithRetry();
else db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

/** First sync: Turso's free plan answers 429 when many instances start at once. */
function syncWithRetry() {
  for (let attempt = 1; ; attempt++) {
    try { (db as any).sync(); return; } catch (err) {
      if (attempt >= 6) throw err;
      console.warn(`[db] sync failed (attempt ${attempt}), retrying:`, (err as Error).message);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250 * 2 ** attempt);
    }
  }
}

let lastSync = 0;
/**
 * Pulls other instances' writes into the local replica (no-op without Turso).
 * At most once a second per instance, and a failed sync only means slightly
 * stale reads (writes always go to the primary), so it never fails a request.
 */
export function syncFromPrimary() {
  if (!TURSO_URL || Date.now() - lastSync < 1000) return;
  try {
    (db as any).sync();
    lastSync = Date.now();
  } catch (err) {
    console.warn('[db] sync failed, serving the local replica:', (err as Error).message);
  }
}

// Read and execute schema. The production bundle (build/server.cjs) has
// schema.sql copied next to it by `npm run build`; in development (tsx, ESM,
// no __dirname) it is read from the source tree. A missing schema is fatal:
// starting without tables only fails later, on the first request.
const schemaCandidates = [
  ...(typeof __dirname !== 'undefined' ? [path.join(__dirname, 'schema.sql')] : []),
  path.join(process.cwd(), 'src', 'server', 'schema.sql'),
];
const schemaPath = schemaCandidates.find(p => fs.existsSync(p));
if (!schemaPath) {
  throw new Error(`Database schema not found. Looked in:\n  ${schemaCandidates.join('\n  ')}`);
}
db.exec(fs.readFileSync(schemaPath, 'utf-8'));

// Lightweight migrations for databases created before a column existed
// (CREATE TABLE IF NOT EXISTS never alters an existing table).
function ensureColumn(table: string, column: string, ddl: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some(c => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
  }
}
ensureColumn('users', 'profile_json', 'TEXT');
ensureColumn('client_requests', 'extra_json', 'TEXT');
ensureColumn('job_applications', 'extra_json', 'TEXT');
ensureColumn('colleague_messages', 'subject', 'TEXT');
ensureColumn('colleague_messages', 'read_at', 'TEXT');
ensureColumn('reviews', 'booking_id', 'TEXT');
ensureColumn('reviews', 'reviewer_id', 'TEXT');
ensureColumn('client_requests', 'reminder_sent_at', 'INTEGER');
// One review per booking (after ensureColumn, so older databases get the column first).
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_reviews_booking ON reviews(booking_id) WHERE booking_id IS NOT NULL');

// One live booking per artist/salon and time. Created separately (not in
// schema.sql) because an older database may already hold duplicates; then the
// server still starts and the application-level check keeps guarding.
try {
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_requests_live_slot ON client_requests(target_id, preferred_date, preferred_time)
           WHERE status IN ('pending', 'accepted') AND preferred_date IS NOT NULL AND preferred_time IS NOT NULL`);
} catch (err) {
  console.warn('Could not create the unique booking-slot index (existing duplicate bookings?):', (err as Error).message);
}

// Earlier versions inserted rows without an id (TEXT PRIMARY KEY accepts NULL
// in SQLite), which made them impossible to update or delete. Repair them.
for (const table of ['transactions', 'client_requests', 'hiring_offers', 'discounted_slots', 'posts']) {
  db.exec(`UPDATE ${table} SET id = lower(hex(randomblob(16))) WHERE id IS NULL`);
}

// Demo pictures used to come from images.unsplash.com (blocked in Iran without
// a VPN). Point every stored link at the copy we now serve ourselves. Runs on
// each start but only touches rows that still hold an Unsplash link.
localizeStoredStockImages();

function localizeStoredStockImages() {
  const tables = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`).all() as { name: string }[];
  let changed = 0;
  for (const { name: table } of tables) {
    const cols = (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string; type: string }[])
      .filter(c => /TEXT/i.test(c.type));
    for (const { name: col } of cols) {
      const rows = db.prepare(`SELECT rowid AS rid, ${col} AS v FROM ${table} WHERE ${col} LIKE '%images.unsplash.com%'`).all() as { rid: number; v: string }[];
      const update = db.prepare(`UPDATE ${table} SET ${col} = ? WHERE rowid = ?`);
      for (const r of rows) {
        update.run(localizeStockImages(r.v), r.rid);
        changed++;
      }
    }
  }
  if (changed) console.log(`[db] moved ${changed} stored image link(s) from Unsplash to local copies`);
}

// Export database instance
export { db };

// Export entity queries
function getAllUsers(): any[] {
  return db.prepare('SELECT * FROM users').all().map((user: any) => ({
    ...user,
    skills: JSON.parse(user.skills_json || '[]'),
    certifications: JSON.parse(user.certifications_json || '[]')
  }));
}

function getUserById(id: string): any | null {
  const user: any = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return user ? {
    ...user,
    skills: JSON.parse(user.skills_json || '[]'),
    certifications: JSON.parse(user.certifications_json || '[]')
  } : null;
}

function getAllPosts(): any[] {
  return db.prepare('SELECT * FROM posts').all().map((post: any) => ({
    ...post,
    liked_by: JSON.parse(post.liked_by_json || '[]')
  }));
}

function getPostById(id: string): any | null {
  const post: any = db.prepare('SELECT * FROM posts WHERE id = ?').get(id);
  return post ? {
    ...post,
    liked_by: JSON.parse(post.liked_by_json || '[]')
  } : null;
}

export { getAllUsers, getUserById, getAllPosts, getPostById };