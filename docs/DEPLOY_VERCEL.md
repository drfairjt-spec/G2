# Demo on Vercel (free)

A public demo, not production. Vercel runs outside Iran, so the parts that
need an Iranian server stay off:

- Zarinpal payments: off (no `ZARINPAL_MERCHANT_ID`, VIP shows "coming soon").
- Kavenegar SMS: off. `DEMO_MODE=true` keeps the fixed login code (12345)
  and shows it on the login page. Anyone can log in as any number.
- Reminders and backups: not scheduled (no long-lived process).

Data lives in `/tmp` and resets on every cold start; the demo data is seeded
again each time. Uploads are lost the same way.

How it runs: `npm run build` makes `dist/` (served by Vercel's CDN) and
`build/server.cjs`; `api/index.js` exposes the Express app; `vercel.json`
routes `/api/*` and `/uploads/*` to it and everything else to `index.html`.

Environment variables (Production):

```
NODE_ENV=production
DEMO_MODE=true
SEED_DEMO_DATA=true
DB_PATH=/tmp/legendin.db
UPLOAD_ROOT=/tmp/uploads
REMINDERS_DISABLED=true
BACKUP_DISABLED=true
AUTH_SECRET=<long random string>
GEMINI_API_KEY=<optional; Gemini works from Vercel>
```

For real users use Liara instead (docs/DEPLOY_LIARA.md).
