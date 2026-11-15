# CEO review — Legendin (2026-11-14)

Source: gstack `/plan-ceo-review`, mode **SELECTIVE EXPANSION**, strategy depth, condensed to **P0 only** (user asked "p0").
Input: code at `c352ea2` (main after PR #1), `/health` (10/10 partial: typecheck + 57 tests), graphify code graph (678 nodes).

## Premise
Legendin is a Persian beauty marketplace: clients find and book salons and artists; salons run staff, bookings, finance and CRM.
The product works end to end in development. **It cannot launch yet**: real users can't log in, a "purchase" button misleads people, and there is no safety net for the data.

```
CURRENT                         THIS REVIEW (P0)                  12-MONTH IDEAL
dev-only app, OTP in log,  -->  real SMS login, honest VIP,  -->  live in Tehran: salons pay a
fake VIP, no CI/backups         CI + backups, security pass       subscription, clients book in
                                                                  under 60s, VIP via real payment
```

## P0 findings

| # | Finding | Evidence | Impact | Proposed fix | Effort |
|---|---|---|---|---|---|
| P0-1 | **No one can log in in production.** Only the log-only SMS provider exists; production never shows the code, so OTPs go nowhere. | `src/server/sms.ts:34` (Kavenegar adapter commented out), `src/server/auth.ts:42` | Launch blocker: zero sign-ups | Implement one Iranian provider adapter (Kavenegar or SMS.ir) behind the existing `SmsProvider` interface, with a test using the provider stub; document keys in `docs/SMS_SETUP.md` | S |
| P0-2 | **"Buy VIP" buttons are fake.** Three buttons set `isVip` locally and show a success toast; the server refuses `isVip` (system field), so VIP silently disappears on refresh. | `src/App.tsx:834`, `src/App.tsx:891`, `src/components/UserProfile.tsx:922`, `src/server/access.ts:60` | Misleads users about a purchase; support and trust risk | Short term: replace with an honest "به‌زودی" (coming soon) state. Real fix: a payment flow (e.g. Zarinpal) that sets `isVip` server-side after verification | S (honest state) / L (payment) |
| P0-3 | **No safety net for data or releases.** No CI workflow, no deploy target, no SQLite backup. | no `.github/workflows/`; no backup code in `src/server` | One bad deploy or disk loss = all salons' ledgers gone | GitHub Actions running `tsc` + `npm test` on PRs; nightly SQLite `.backup()` to a second location with retention | S–M |
| P0-4 | **Security not independently assessed.** gstack `/cso` could not run (its launcher isn't in this install). Auth, payments and multi-tenant ledgers are high-value targets. | `~/.claude/skills/gstack/bin` has no `gstack-cso-launcher` | Unknown exposure before real money flows | Reinstall/repair gstack CSO, run `/cso` before launch | S |

## Not P0 (recorded, not acted on)
- No linter or dead-code tool configured (`/health` skipped those categories).
- No frontend/component tests; only server and util tests.
- App still caches users in `localStorage` alongside the server (`src/App.tsx:49`); fine for now, revisit when offline support is decided.

## Decisions (2026-11-14, user answers)
| Row | Decision | Scope |
|---|---|---|
| P0-1 | **Approved: Kavenegar** | Adapter behind `SmsProvider`, stub test, setup doc; API key added by the owner |
| P0-2 | **Approved: build Zarinpal payment** | VIP purchase verified server-side; needs a merchant ID from the owner (sandbox until then) |
| P0-3 | **Approved: CI + nightly backup** | GitHub Actions typecheck + tests on PRs; nightly SQLite backup, 14-day retention |
| P0-4 | Pending | Repair gstack CSO install, then run `/cso` |

## GSTACK REVIEW REPORT
| Runs | Status | Findings |
|---|---|---|
| plan-ceo-review (condensed, P0) | DONE_WITH_CONCERNS | 4 P0; 3 approved, 1 pending (CSO tooling) |

VERDICT: not launch-ready until P0-1..P0-3 ship and P0-4 runs.

**UNRESOLVED DECISIONS:**
- P0-4: repair gstack `/cso` tooling before launch
