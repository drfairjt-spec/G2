# gstack audit — 2026-11-14 (P0 only)

| Skill | Result | Detail |
|---|---|---|
| /health | 10/10, partial coverage | `tsc` clean, 57/57 tests. No linter or dead-code tool configured (skipped). |
| /cso | **not assessed** | `gstack-cso-launcher` missing from this gstack install; the skill refuses other tooling. |
| /review | n/a | No diff: branch already merged to `main`. |
| /plan-ceo-review | done | `TODO/CEO_REVIEW_2026-11-14.md`: 4 P0, 3 approved (Kavenegar, Zarinpal, CI + backup). |
| /design-review | C+ design, C AI-slop | 5 P0 findings; report in `~/.gstack/projects/FairJT-G2/designs/design-audit-20261114/`. |
| /benchmark | LCP 1.6 s, CLS 0 | Production build, 390px, Fast 4G, 4x CPU. Lighthouse a11y 95, best practices 96, SEO 92. |
| /qa-only | covered earlier today | Every role × screen checked at 390 and 1280px (overflow, console, flows) during the UI pass; not re-run. |

## P0 to fix
| ID | Source | Finding | Fix |
|---|---|---|---|
| B-1 | benchmark | LCP image (first salon cover) is lazy-loaded: 934 ms load delay | Eager + `fetchpriority="high"` on above-the-fold covers |
| B-2 | lighthouse | Primary `#0284c7` on white = 4.09:1 (AA needs 4.5) on buttons, chips, links | New primary palette (design layer 1) |
| B-3 | lighthouse | `/robots.txt` serves the SPA HTML (22 errors) | Real `public/robots.txt` |
| D-1..5 | design-review | Weak brand, small flat type, stacked cards, competing CTAs, inbox hides pending | Design layers 1–5 |
| P0-1..3 | CEO review | SMS login, honest/real VIP payment, CI + backups | Implement as approved |
