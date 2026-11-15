# Restoring the database from a backup

The server writes one copy of the SQLite database per day to `BACKUP_DIR`
(`legendin-<UTC time>.db`, kept `BACKUP_RETENTION_DAYS` days; see
`src/server/backup.ts`). This is how to put one back. Rehearse it once on a
staging machine before you need it.

## 1. Pick and check the copy
```bash
ls -lt "$BACKUP_DIR"                       # newest first
npm run db:check-backup -- "$BACKUP_DIR/legendin-2026-11-15T00-00-00-000Z.db"
```
It opens the file read-only and prints the SQLite integrity result and row
counts (users, bookings, transactions, payments, reviews, CRM customers).
Restore only a file that ends with `OK: safe to restore`, and whose counts look
right for that date.

## 2. Stop the server
Stop the process (systemd, pm2, Docker, …). Restoring under a running server
corrupts data.

## 3. Keep the current database, then swap
`DB_PATH` defaults to `data/legendin.db`. Move all three files aside; the
`-wal` file holds recent writes and must not be mixed with another copy.
```bash
mkdir -p data/before-restore
mv data/legendin.db data/legendin.db-wal data/legendin.db-shm data/before-restore/ 2>/dev/null
cp "$BACKUP_DIR/legendin-2026-11-15T00-00-00-000Z.db" data/legendin.db
```

## 4. Start and verify
Start the server. Schema changes added since the copy are applied on start
(`src/server/db.ts`). Then:
- sign in as a manager and open the finance and bookings screens;
- open `/api/payments/vip` (returns JSON) to confirm the server answers.

## What a restore loses
- **Everything written after the copy** (up to 24 hours): bookings, ledger
  entries, reviews, sign-ups. Tell affected salons.
- **VIP payments after the copy:** compare the Zarinpal panel with the
  `payments` table and re-grant VIP for verified payments that are missing.
- **Sessions:** users signed in after the copy must sign in again.
- **Uploaded images are not in the backup.** They live in `UPLOAD_ROOT`
  (default `uploads/`); back that folder up separately (e.g. with the host's
  disk snapshots).

## Undo
Stop the server and move the files from `data/before-restore/` back.
