# Legendin (لجندین)

A Persian (RTL) web app for the beauty industry:

- **Clients** find salons and artists, see portfolios, book appointments and claim discounted slots.
- **Salon managers** run their staff (contracts, hiring, leave, training courses), bookings, finance ledger and customer CRM.
- **Artists** keep a public résumé and portfolio, receive bookings and hiring offers, and see their earnings.

Stack: React 19 + Vite + Tailwind CSS v4 on the client; Express 4 + SQLite (better-sqlite3) on the server, in one Node process. Login is by phone number and SMS one-time code (OTP), with an httpOnly session cookie.

## Run locally

Requires Node.js 22–26 (see `.nvmrc`).

```sh
npm install
cp .env.example .env    # then fill in what you need (all optional in development)
npm run dev             # http://localhost:3000
```

On first start the database (`data/legendin.db`) is created and filled with demo data. In development, without an SMS provider, login codes are printed to the server log and the fixed code `12345` is accepted. Demo accounts include manager `09121111111`, artist `09126666666` and client `09120000003`.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Server with Vite middleware and hot reload |
| `npm run build` | Client into `dist/`, server bundle into `build/` |
| `npm start` | Runs the production build (`NODE_ENV=production`) |
| `npm run lint` | Type-check (`tsc --noEmit`) |
| `npm test` | Server tests (Node test runner) |
| `npm run db:seed -- --force` | Reset the database to the demo data |

## Configuration

See `.env.example`. The important settings for production:

- `AUTH_SECRET`: a long random string.
- `SMS_PROVIDER` / `SMS_API_KEY`: real SMS delivery (see `docs/SMS_SETUP.md`). Without a provider, production refuses dev login codes.
- `DB_PATH`, `UPLOAD_ROOT`: where the database and uploaded files live.
- `TRUST_PROXY_HOPS`: number of reverse proxies in front of the server (0 when exposed directly).
- `GEMINI_API_KEY`: optional, for the AI assistant.

## Layout

- `server.ts`: Express app and most API routes.
- `src/server/`: auth, access rules, staff, bookings, messages, courses, CRM, database, seed, and tests.
- `src/components/`: screens; `src/components/ui/`: shared UI (toasts, confirm dialog, modal, buttons, fields).
- `src/utils/`: client helpers (API sync, Shamsi dates, formatting).
- `docs/`: analysis and setup notes; `TODO/`: open work lists.
