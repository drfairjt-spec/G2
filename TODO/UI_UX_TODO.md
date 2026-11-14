# UI/UX todo list

Source: frontend audit of 2026-11-14 (desktop 1280px and mobile 390px, as guest, client, manager and artist).
Status key: [ ] open, [x] done, [~] partly done (see note).

## P1 — do first
- [x] 1. Fix horizontal overflow on mobile (client home 752px wide in a 390px viewport; finance 443px; `.no-scrollbar` used but never defined)
- [x] 2. Every role can reach its bookings: manager inbox in the mobile nav; non-VIP clients get "نوبت‌های من" (messaging stays VIP); pending-requests row in the sidebar is clickable
- [x] 3. Navigation: one config per role, at most 5 primary items plus "بیشتر", no English in labels, separate icons for home and forum, 11px labels, 48px touch targets, safe-area padding, manager lands on their business
- [x] 4. Replace 72 `alert()`, 2 `confirm()` and 1 `prompt()` with toasts and one confirm dialog
- [x] 5. Inline form validation and bound labels (BookingForm first; past days disabled in the date picker)
- [x] 6. Type scale: nothing under 11px; lighter weights for body text
- [x] 7. Rebrand leftovers ("Aura" title, template README, job-network tagline shown to clients); self-host Vazirmatn; favicon and meta tags
- [x] 8. Keyboard and focus: visible focus ring, one accessible Modal (Escape, focus trap, scroll lock), aria-labels on icon-only buttons

## P2
- [x] 9. (primitives used by rewritten screens; older screens migrate as they are touched) Design tokens and shared primitives (Button, Card, Badge, Tabs); fix invalid Tailwind shades (`slate-150`, `rose-150`, ...)
- [x] 10. (indigo/blue folded into primary, purple into violet for leave, gray into slate) One colour story (remove olive accents; amber only for VIP and ratings, emerald only for success and money)
- [x] 11. One light calendar component (weekday headers, only Friday in red, today ring, disabled past days); the inbox calendar opens on the current month and has a legend
- [x] 12. Persian digits and currency everywhere through one formatter; no `font-mono` on Persian text; phones and URLs in `<bdi dir="ltr">`
- [x] 13. Hide content irrelevant to the role (hiring badges for clients, résumé widgets on client profiles, VIP card code names)
- [x] 14. Work screens use the full width (sidebar only on feed and discovery); one container width for header, nav and main
- [x] 15. Inbox: status filter chips, expired bookings without actions, reject behind a confirm, short tab labels
- [x] 16. Empty, loading and error states; image fallbacks with lazy loading
- [x] 17. Split the 1.3 MB bundle (lazy screens, vendor chunks)
- [x] 18. Staff, finance and discount card polish (action overflow menu, chart axes in RTL, discount card shows artist and salon)

## P3
- [x] 19. Artist profile: read-only by default with an edit toggle; one radar chart; chips that wrap
- [x] 20. Browsing flow: back to salons, URL hash routing so refresh and back work, sticky book button on mobile
- [x] 21. Discovery page: smaller hero, city filter and sort, cleaner cards
- [x] 22. Community feed: comments collapsed until opened, labelled send button
- [x] 23. Auth modal: one header, one scroll area, clear sign-up path, numeric keyboards, demo logins only in development
- [x] 24. Header: logout in an avatar menu with a confirm; reset-database button only in development

## Found during the audit (not UI)
- [x] Staff balances: "۳۵,۰۰۰,۰۰۰ تومان + ۴۰٪" is parsed as 3,500,000,040 (every digit joined)
