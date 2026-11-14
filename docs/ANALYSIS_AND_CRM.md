# Legendin — Project Analysis & CRM Design

_Review date: 1405/08/22 (2026-11-13)_

## 1. What the project is

**Legendin** is a Persian (RTL) professional network and marketplace for the beauty/salon industry: "LinkedIn for salons".
There are four roles:

| Role | Main features |
|---|---|
| Client | Discover salons and artists, book appointments, claim discounted (cancelled) slots, community feed, VIP upgrade |
| Artist | Booking inbox, earnings (commission / chair-rent / salary), portfolio, skill radar, job offers |
| Manager (salon) | Staff management and contracts, finance ledger, hiring marketplace, leave approvals, discounts, **CRM (new)** |
| Service staff | Exists in the schema; barely used in the UI |

**Stack:** React 19 + Vite + Tailwind 4 SPA, served by an Express server (`server.ts`) that uses SQLite (`better-sqlite3`), multer uploads and Google Gemini for the AI assistant.
`src/lib/firebase.ts` is leftover, unused Firebase code.
The project is partway through the migration in `TODO/Fair_Firebase_to_SQLite_Migration_TODO.md`: read APIs exist, but before this change almost every write lived only in the browser's `localStorage`.

```
Browser (App.tsx holds all state)
  ├─ localStorage cache (legendin_* keys)
  └─ /api/* ──► server.ts ──► SQLite (data/legendin.db)
                   ├─ /api/upload ──► uploads/
                   ├─ /api/chat ──► Gemini
                   └─ /api/crm/* ──► CRM engine (src/server/crm.ts)
```

## 2. Issues found

Severity: 🔴 critical · 🟠 high · 🟡 medium · ⚪ low.
Every "Fixed" item was reproduced before the fix and checked after it, with curl, unit tests or a Playwright run.

### 2.1 Fixed in this change

| # | Sev | Issue | Where | Fix |
|---|---|---|---|---|
| 1 | 🔴 | **All data written in the UI was lost on reload.** Writes went only to `localStorage`, and on load `App.tsx` replaced state with the server's copy. New registrations, bookings, posts and ledger entries disappeared. | `App.tsx` | Write-through sync (`useServerSync` in `src/utils/api.ts`). It diffs state against what the server last acknowledged and upserts only what changed. Writes go through one ordered queue, so a new user is saved before their first booking. Reloads re-baseline the diff, so they never cause deletes. |
| 2 | 🔴 | **Every POST inserted rows with `id = NULL`.** In SQLite, `TEXT PRIMARY KEY` accepts NULL, and no id was ever generated. Those rows could not be updated or deleted. | `server.ts` | Server-generated UUIDs. A startup migration repairs existing NULL ids. |
| 3 | 🔴 | **Stored XSS through uploads.** The file extension came from the client's filename, so `evil.html` sent as `image/png` was saved as `.html` and served from the app's origin. | `server.ts` upload | Extension comes from the allow-listed MIME type. `nosniff` and a strict CSP on `/uploads`. |
| 4 | 🔴 | **`GET /api/users` dropped most profile fields** (`managerId`, `isVip`, `isLoyalClient`, `jobOpenings`, `rating`...). Because of #1 they were wiped on every reload, which broke staff↔salon links and VIP status. | `server.ts`, schema | New `profile_json` column, merged on read (`src/server/mappers.ts`). The seed stores the full objects. |
| 5 | 🟠 | **Cross-salon data leaks.** Every manager saw one hard-coded `"salon-1"` ledger, every salon's artists in Finance, and the inbox badge counted every salon's requests. `"salon-1"` also violated the `users` foreign key, so those rows could never be saved. | `FinanceDashboard`, `StaffManagement`, `UserProfile`, `App.tsx` | Salon id = the manager's id, taken from the caller on the server. Finance filters by salon and its own staff. The badge is scoped to the manager's salon. |
| 6 | 🟠 | **`/api/chat` did not exist**, so the AI assistant always failed. The client was also about to send every user's phone number and the whole ledger with each message. | `server.ts`, `AIAssistant.tsx` | Endpoint implemented. It is grounded on server-side data (a CRM snapshot for managers, the service catalogue for others) and the client sends only the messages. |
| 7 | 🟠 | Stack traces leaked in 500 responses. No input validation: negative amounts were accepted. Unknown `/api/*` routes returned the SPA's HTML. | `server.ts` | Central error handler, validation on every write, JSON 404 for unknown API routes. |
| 8 | 🟡 | A `localStorage` quota error (base64 images) thrown inside an effect could unmount the whole app. | `App.tsx` | `safeSetItem` never throws. |
| 9 | 🟡 | **Cancellation fees were never charged** when the date used Persian digits: `parseInt("۱۴۰۵")` is `NaN`, and `NaN < 24` is false. | `cancellationPolicy.ts` | Normalise digits and guard against invalid dates. |
| 10 | 🟡 | Hard-coded `"1405/04/12"` dates: payouts, new posts, contracts and certificates were all stamped with the same day. | 5 components | Current Shamsi date. |
| 11 | ⚪ | N+1 queries (`/api/users` ran 1 + 2N queries, `/api/posts` similar). | `server.ts` | Batch loading: 3 queries. |
| 12 | ⚪ | The top navigation overflowed horizontally on desktop. | `App.tsx` | The row wraps instead of overflowing. |

### 2.2 Still open (recommended next steps, by priority)

| # | Sev | Issue | Recommendation |
|---|---|---|---|
| A | 🟠 | **Authentication: built, SMS not connected yet.** Phone OTP login with an httpOnly session cookie now replaces the any-password login and the forgeable `x-user-id` header (rate limits, hashed codes and tokens, server-side registration). Until an SMS provider is connected it runs in dev mode, where the fixed code `12345` works outside production. | Connect the SMS service by following `docs/SMS_SETUP.md` (search the code for `TODO(SMS)`). |
| B | 🔴 | **The Firebase project `central-set-xrmnt` is publicly readable and writable** (its rules were `allow read, write: if true`). Its config stays in git history. **Code side done:** the unused Firebase files and the `firebase` dependency were removed (DB-TASK-12). | Delete the project in the Firebase console, or deploy deny-all rules (`allow read, write: if false`). Removing the files from the repo does not close the open database. |
| C | ✅ | **Done.** Profiles are filtered per viewer, and only the account itself and its own salon manager see phones, e-mail, contracts and documents. A manager's phone stays public unless `contactAllowed` is off. Bookings, offers, leave requests and job applications go only to the people involved, and the booking form gets anonymous taken slots from `/api/booked-slots`. Profile edits are whitelisted per relationship, and status changes follow role rules. See `src/server/access.ts`. | — |
| D | 🟠 | **VIP upgrade is free.** The button just sets `isVip: true`; there is no payment. | Use a payment-provider interface (Zarinpal adapter now, others later), verify payments server-side, and set VIP only from a verified webhook. |
| E | 🟠 | Money is stored as untyped integers, with no currency. Contract amounts are free text, and `parseContractAmount("۱۰ میلیون + ۴۰٪")` returns **1040** (it concatenates all digits). Fixed-salary balances are not pro-rated by month. | Structured contract fields (`type`, `percent`, `amount` + `currency`). Money as integer minor units plus a currency code. Payroll tests. |
| F | 🟡 | Images are stored as base64 inside user records and `localStorage`; the `uploadFile()` helper is never used. | Switch the image inputs to `uploadFile()`. |
| G | 🟡 | Any signed-in user can rewrite a post's `likedBy` list. Leave-request endpoints are unauthenticated. Job applications and colleague messages are still `localStorage`-only. | Dedicated like/unlike endpoints; `resolveActor` on leave routes; finish TODO task DB-TASK-10. |
| H | 🟡 | Maintainability: `App.tsx` (1.5k lines) holds all state; components run to 1–2k lines; there is no router (tabs aren't linkable); `alert()` is mixed with custom modals; the JS bundle is 1.3 MB (350 KB gzipped; Vite warns). | React Router; split features into folders; code-split heavy pieces (recharts, d3); replace `alert()` with the existing confirm modal. |
| I | ⚪ | `app/applet/test-download.js` is a stray script that downloads another repository's zip. The README is AI Studio boilerplate. `db.ts` reads `schema.sql` from `process.cwd()`, so the server must be started from the repo root. | Remove the script, write a real README, resolve the schema path relative to the module (or embed it in the build). |
| J | ⚪ | No CI. | Run `npm run lint` and `npm test` on every push. |

## 3. CRM: the method and why

### 3.1 Why this method

A salon earns most of its revenue from **repeat visits**: hair colour, nails and skincare all run on 4–8-week cycles.
Winning a new client costs much more than keeping an existing one, so the CRM's job is to **retain**: notice who is drifting away early, act at the right moment, and reward loyalty.
The most proven approach for this kind of business is:

1. **RFM lifecycle segmentation:** Recency, Frequency, Monetary.
2. **Visit-cycle prediction:** each client's own average interval between visits, flagged when they are overdue.
3. **A points-based loyalty programme with tiers.**
4. **A 360° customer profile and follow-up tasks**, so every interaction is remembered.
5. **Consent-based, segment-targeted campaigns**, each segment with its own "next best action".

The alternatives were weaker.
A generic contact list does not tell staff *who to call today*.
ML churn models need far more data than one salon has.
Mass broadcast messaging annoys clients and ignores consent.

### 3.2 What was built

**Engine:** `src/server/crm.ts`. Pure functions, unit-tested.

- **Scores** use fixed thresholds, because quintiles are unstable for a salon with tens to a few hundred clients.
  - R (days since last visit): ≤30 → 5, ≤60 → 4, ≤90 → 3, ≤180 → 2, otherwise 1.
  - F (visits in the last 12 months): ≥8 → 5, ≥5 → 4, ≥3 → 3, 2 → 2, 1 → 1.
  - M (spend in the last 12 months): ≥20M → 5, ≥10M → 4, ≥5M → 3, ≥2M → 2 Toman.
- **Segments**, each with a Persian next-best-action and a message template:

| Segment | Rule | Action |
|---|---|---|
| مشتریان طلایی (Champions) | R≥4, F≥4 | VIP treatment, early access, referral programme |
| مشتریان وفادار (Loyal) | R≥3, F≥3 | Cross-sell, remind them of their points |
| مشتریان جدید (New) | 1 visit, R≥4 | Welcome message, feedback, second-visit offer |
| امیدوارکننده (Promising) | R≥3, F≤2 | Touch-up reminder, multi-session packages |
| در معرض ریزش (At risk) | R≤2, F≥3 | Personal call from the manager, win-back offer |
| کم‌فعال (Hibernating) | R=2 | New services, discounted empty slots |
| ازدست‌رفته (Lost) | R=1 | One strong win-back message, then fewer contacts |
| بالقوه (Prospect) | Requests but no visits yet | Convert the first booking |

- **Rebooking overdue:** more than 20% past the client's own average visit interval, with no upcoming booking.
- **Loyalty:** 1 point per 100,000 Toman spent, plus manual bonuses and redemptions (in a ledger).
  Tiers: برنزی < 50 ≤ نقره‌ای < 150 ≤ طلایی < 400 ≤ الماس.
  A redemption can never exceed the balance, and each change carries an idempotency key, so a retried request never credits twice.

**Data:** new salon-scoped tables `crm_customer_profiles`, `crm_interactions`, `crm_loyalty_ledger` and `crm_campaigns`.
Spend and visits are computed from bookings rather than copied, so they cannot drift out of sync.

**API** (`src/server/crmRoutes.ts`). Manager routes take the salon from the caller and never from the request input:

| Route | Purpose |
|---|---|
| `GET /api/crm/summary` | KPIs: customers, active, repeat rate, average lifetime value (CLV), revenue at risk, overdue rebookings, birthdays, follow-ups, segment counts |
| `GET /api/crm/customers?segment=` | Customer list with metrics |
| `GET /api/crm/customers/:id` | 360° view: history, interactions, loyalty ledger, suggested message |
| `PUT /api/crm/customers/:id/profile` | Tags, notes, birthday, preferred artist, marketing consent |
| `POST /api/crm/customers/:id/interactions`, `PATCH`/`DELETE /api/crm/interactions/:id` | Notes, calls, SMS, follow-ups with due dates |
| `POST /api/crm/customers/:id/loyalty` | Award or redeem points |
| `GET /api/crm/campaigns/preview?segment=`, `POST /api/crm/campaigns` | Segment campaigns; **only clients who opted in** are contacted |
| `GET /api/crm/my-loyalty` | A client's own points and tier at each salon |

**SMS** goes through a provider-agnostic `SmsProvider` interface (`src/server/sms.ts`), because Iranian and global providers never overlap.
Only a log-only adapter ships today: campaigns are recorded on each client's timeline and in the server log, and the UI says that no SMS was actually sent.

**UI:** the manager tab «باشگاه مشتریان (CRM)», on desktop and mobile (`src/components/CRMDashboard.tsx`).
It has KPI tiles, segment chips (each explains its recommended action), a «نیازمند اقدام امروز» (needs action today) filter, search, a 360° customer drawer, and a campaign composer.

**AI assistant:** for managers, it now receives the CRM snapshot, so it can answer questions such as «کدام مشتری‌ها را این هفته پیگیری کنم؟» ("Which clients should I follow up with this week?") from real data.

**Tests:** run them with `npm test`.
- 8 engine tests: date parsing with Persian digits, scoring, segmentation, rebooking, birthdays.
- 6 tenant-isolation tests: salon B can't list, read or change salon A's customers, interactions or profiles; anonymous users and non-managers are rejected; loyalty redemption is capped and idempotent.

### 3.3 CRM roadmap (to grow the community commercially)

1. **Automatic triggers.** A daily job sends the birthday message and gift points, the rebooking reminder when a client's cycle is due, and a review request 24 hours after a visit, turning good reviews into public profile ratings.
2. **Referral programme across the community.** A client invites a friend and both get points when the friend makes a first visit. Leaderboards for top referrers.
3. **Client-facing loyalty wallet.** Show `/api/crm/my-loyalty` in the client profile, and let clients redeem points when booking.
4. **Use discounted slots for retention.** Offer cancelled slots first to *at-risk* and *hibernating* clients who live nearby.
5. **NPS and satisfaction per artist**, fed into the artist leaderboard and the manager's staff reviews.
6. **A real SMS adapter** (e.g. Kavenegar or SMS.ir) behind `SmsProvider`, with send-time limits and an opt-out link to comply with Iranian SMS rules.
7. **At scale:** move to Postgres with row-level security on every `salon_id` table, and replace the fixed thresholds with per-salon calibration.

## 4. How to run

```bash
npm install
npm run dev        # http://localhost:3000. The DB is created and seeded automatically.
npm test           # CRM engine + tenant-isolation tests
npm run lint       # type check
```

To see the CRM, log in with the demo manager **مریم رادمنش** (`09121111111`). While no SMS service is connected, the login code is `12345` (dev mode, see `docs/SMS_SETUP.md`). Then open «باشگاه مشتریان (CRM)».
The seed includes visit history, so all the main segments are populated.
An existing `data/legendin.db` keeps its old data. Delete it, or run `npm run db:seed -- --force`, to load the CRM demo history.
