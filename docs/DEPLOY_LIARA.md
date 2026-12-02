# Deploy on Liara

Liara (Iranian PaaS) runs the app as-is: `npm run build`, then `npm start`.
Iranian IP, so Zarinpal and Kavenegar work. SQLite and uploads live on a
persistent disk mounted at `storage/` (see `liara.json`).

## First deploy

```sh
npm install -g @liara/cli
liara login
liara create --app legendin --platform node --plan <plan>   # or create it in the panel
liara disk:create -a legendin -n storage -s 2
liara env:set -a legendin \
  NODE_ENV=production PORT=3000 TRUST_PROXY_HOPS=1 \
  DB_PATH=storage/legendin.db UPLOAD_ROOT=storage/uploads BACKUP_DIR=storage/backups \
  AUTH_SECRET=<long random string> APP_URL=https://legendin.liara.run \
  SEED_DEMO_DATA=true
liara deploy --app legendin
```

Add `SMS_PROVIDER`, `SMS_API_KEY`, `KAVENEGAR_*`, `GEMINI_API_KEY`,
`ZARINPAL_MERCHANT_ID` (or `ZARINPAL_SANDBOX=true`) the same way. See
`.env.example` for every variable.

## Later deploys

```sh
liara deploy --app legendin
```

## Notes

- Backups on the same disk do not survive losing the disk. Copy them off
  (P0-3) or use Liara disk backups.
- Drop `SEED_DEMO_DATA` once real salons are onboarded.
- Custom domain: add it in the panel, then set `APP_URL` to it.

## Before real users (checklist)

- Do NOT set `DEMO_MODE` or `TURSO_*` here (those are for the Vercel demo).
  Without `DEMO_MODE` the fixed code 12345 is refused in production.
- SMS: `SMS_PROVIDER=kavenegar`, `SMS_API_KEY`, `KAVENEGAR_OTP_TEMPLATE`,
  `KAVENEGAR_REMINDER_TEMPLATE` (approved templates), then
  `npm run check:integrations -- --send <your phone>`.
- Payments: `ZARINPAL_MERCHANT_ID` and `APP_URL` (the real domain).
- `AUTH_SECRET`: long random string, set once and keep it.
- Backups: point `BACKUP_DIR` at a second disk and rehearse a restore
  (docs/RESTORE.md).
- Checked 2026-12-03: `npm run build` + `npm start` with these settings serves
  the site, seeds an empty DB, refuses the demo code, writes the nightly backup.
