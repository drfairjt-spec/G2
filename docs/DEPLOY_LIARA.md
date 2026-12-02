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
