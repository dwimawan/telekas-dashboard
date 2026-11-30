# 📋 TeleKas — Project Tracking

Living log of what has been **added** and what has been **performed**.
Newest phase on top. Update this file with every meaningful change (feature, refactor, removal, ops task).

**Legend:** ✅ done · 🚧 in progress · 📌 planned · ❌ dropped

---

## Phase 8 — AI input by voice and text (December 1, 2026)

**Status:** ✅ Released to `main` December 1, 2026; `app_settings` migration applied the same day

### Added

| Item | Location | Status |
|---|---|---|
| Text → transaction drafts: DeepSeek (`deepseek-flash`) primary, Gemini (`gemini-3.5-flash-lite`) backup | `lib/ai.js`, `app/api/ai/route.js` | ✅ |
| Voice → text by the same provider: DeepSeek `/v1/tools/asr` (paid per audio hour) or Gemini inline audio | `lib/ai.js`, `app/api/ai/route.js` | ✅ |
| Recorder (max 60 s, re-encoded to 16 kHz mono WAV) | `components/use-recorder.js` | ✅ |
| "Input AI" sheet: record or type, correct the transcript, editable preview, then save | `components/ai-input.jsx` | ✅ |
| Provider switch in Pengaturan (`aiProvider` inside `app_settings.data`, no new migration) | `app/(app)/settings/page.js`, `lib/settings-schema.js` | ✅ |
| Shared transaction fields reused by the manual form and the AI preview | `components/transaction-form.jsx` | ✅ |

### Decisions

- DeepSeek is primary; Gemini free tier is only for when the DeepSeek balance runs out. Switching is manual (no automatic fallback).
- Nothing is saved without the user confirming the preview.
- Keyword rules from Pengaturan override the model's category (whole-word match, applied on the server).
- Free-tier Gemini content may be used by Google to improve its products.

### Verified

- `npm run build` and `npm run test:migration` green (provider APIs mocked).
- Real DeepSeek and Gemini called with sample text and synthesized recordings against a mock database; browser flows (incl. recording with a fake microphone) checked on desktop and mobile widths.
- Not tested: a real microphone with spoken Indonesian, iOS Safari / installed PWA.

### To release

1. ✅ `app_settings` migration applied (Phase 7). No provider is stored yet, so DeepSeek is used until switched in Pengaturan.
2. ✅ `DEEPSEEK_API_KEY` and `GEMINI_API_KEY` set on the Vercel project (Production). Add them to `.env.local` for local use.

---

## Phase 7 — Shared settings (December 1, 2026)

**Status:** ✅ Released to `main` December 1, 2026; Supabase migration applied

### Added

| Item | Location | Status |
|---|---|---|
| `app_settings` table (single JSON row, seeded with the bot's previous values) | `telekas-bot/supabase/migrations/20261130232352_telekas_settings.sql` | ✅ applied |
| `GET` / `PUT /api/settings` with validation and stale-write protection (409) | `app/api/settings/`, `lib/settings.js`, `lib/settings-schema.js` | ✅ |
| Pengaturan page: period start day, week start, sources, categories, keywords | `app/(app)/settings/page.js` | ✅ |
| Bot parser and reports read the same settings | `telekas-bot/lib/settings.js`, `parser.js`, `reports.js` | ✅ |

### Behaviour changes

- Default period is now the cycle that contains today (from the start day onwards, the previous default showed the cycle that had just ended).
- Weekly chart follows calendar weeks from the configured first day, not 7-day chunks from the cycle start.
- Sunday as week start now works.

### To release

1. ✅ Migration applied through Supabase MCP December 1, 2026 (UTC version `20261130232352`): seed identical to the bot defaults, RLS on, no `anon`/`authenticated` access, read with the bot's own code.
2. ✅ Bot and dashboard deployed (both fall back to old behaviour without the table).
3. 📌 Not tested yet: saving from the Pengaturan page on production.

---

## Phase 6 — Transaction CRUD (December 1, 2026)

**Status:** ✅ Released to `main` December 1, 2026

### Added

| Item | Location | Status |
|---|---|---|
| Create / update / soft-delete (`deleted_at`) on Supabase, server-side validation | `lib/transactions.js` | ✅ |
| `POST /api/transactions`, `PATCH` + `DELETE /api/transactions/[id]` | `app/api/transactions/` | ✅ |
| Add / edit / delete sheet; desktop "Tambah" + action column; mobile + button and tap-to-edit | `components/transaction-form.jsx`, `app/(app)/transactions/page.js` | ✅ |
| `reload()` — refetch after a write without skeleton or pagination reset | `components/dashboard-provider.jsx` | ✅ |

### Decisions

- Any logged-in user may edit/delete any transaction (shared household book).
- New rows: `created_by` = login username, `sumber_data` = `Dashboard`. Editing never changes either.
- Writes require `TRANSACTION_STORE=supabase` (503 otherwise). No schema migration.
- Bot `/undo` also sees dashboard-created rows of the mapped user.

---

## Phase 5 — Post-Redesign Fixes (July 16, 2026)

**Status:** ✅ Complete (not yet committed)
**Trigger:** User feedback on Phase 4 redesign

### Added

| Item | Location | Status |
|---|---|---|
| Mobile transactions load-more (20/step, "Muat lebih banyak (N tersisa)") | `app/(app)/transactions/page.js` | ✅ |
| Desktop transactions pagination + column sort — v1 spec (tanggal/nominal toggle asc-desc, page size 10/50/100/1000, "Halaman X dari Y", Sebelumnya/Berikutnya, total count) | `app/(app)/transactions/page.js` | ✅ |
| Expense-by-source-of-fund donut — mobile dashboard, desktop dashboard, insights | `lib/aggregate.js` (`byField`/`bySource`), pages | ✅ |
| Category emoji system — keyword map + deterministic fallback, pop-in + hover-wiggle animation | `lib/utils.js` (`categoryEmoji`), `app/globals.css` | ✅ |
| `CreatedByPill` dropdown (replaces `SourcePill` on dashboard; defaults to logged-in user per v1 rules) | `components/widgets.jsx` | ❌ removed in mobile-layout round (superseded by filter sheet) |
| `MobileHeaderBar` — search toggle (left) · period pill (center) · filter sheet (right), shared by dashboard + transactions mobile | `components/widgets.jsx` | ✅ |
| Mobile fixed period total — centered "Total pengeluaran" + cycle amount on dashboard & transactions | `app/(app)/page.js`, `app/(app)/transactions/page.js` | ✅ |
| Per-day expense total next to day label in mobile transaction list (`Hari ini · -Rp110.000` style) | `app/(app)/transactions/page.js` | ✅ |
| Shared `FilterFields` (dibuat oleh / sumber dana / kategori) reused by transactions **and** dashboard desktop | `components/widgets.jsx` | ✅ |

### Performed

| Task | Detail | Status |
|---|---|---|
| Desktop: Insights menu removed | Redundant with dashboard; hidden from sidebar, page shows redirect note on ≥lg (mobile keeps it) | ✅ |
| Desktop: D/W/M/6M/Y segment control removed | Dashboard desktop always shows daily chart; mobile keeps segment control | ✅ |
| Desktop dashboard: filter aside added | Same filter card as transactions — filters already live in shared provider | ✅ |
| TxAvatar restyle | Initials → category emoji on tinted category-color background | ✅ |
| Skeleton on refresh | All pages show skeleton while `refreshing` (v1 behavior preserved) | ✅ |
| Emoji on category chips + donut legend | `ChipRow emojiFor`, `CategoryDonut emojiFor` | ✅ |
| SW cache bump | `telekas-v1` → `telekas-v2` (breaking UI changes) | ✅ |
| Filter section moved to desktop sidebar | `FilterFields` card now lives in `app-shell.jsx` (all pages, scrollable, sidebar 232→260px); per-page filter asides removed from dashboard + transactions | ✅ |
| Unused code removed | Deleted `components/ui/badge.jsx` (zero usage); pruned dead `FilterFields`/`resetFilters` imports from pages | ✅ |
| Sidebar filter scoped to routes | Filter card only on `/` and `/transactions` (not profile/insights) | ✅ |
| Category filter lazy load | Chips ranked by cycle spend, top 5 shown + active selections; "Muat lainnya (+N)" / "Tampilkan lebih sedikit" toggle | ✅ |
| Sidebar sticky + profile pinned | `sticky top-0 h-dvh` aside; profile card `mt-auto` bottom; filter area scrolls independently | ✅ |
| Dashboard right column aligned | Donut cards `flex-1` + centered content — column bottoms match left column | ✅ |
| Mobile: D/W/M/6M/Y segment control removed | `SegmentControl` + provider `period` state deleted (desktop already dropped it); dashboard mobile always shows daily chart + cycle total | ✅ |
| Mobile header unified | Dashboard & transactions mobile now share `MobileHeaderBar`; page titles + inline `SearchBox`/filter button rows removed; `SearchBox` moved to `components/widgets.jsx` | ✅ |
| SW cache bump | `telekas-v2` → `telekas-v3` (mobile layout changes) | ✅ |
| Verification | `npm run build` green (11 routes) | ✅ |

---

## Phase 4 — Dark Redesign + PWA (July 16, 2026)

**Status:** ✅ Complete (not yet committed)
**Source of truth:** Claude Design project "Budget tracker redesign" (`TeleKas.dc.html`)

### Added

| Item | Location | Status |
|---|---|---|
| Design tokens (dark-only: #000 bg, #141416 card, #B6F53E accent, Manrope) | `app/globals.css`, `tailwind.config.js` | ✅ |
| shadcn-style UI primitives (button, card, input, badge, skeleton, sheet, dropdown-menu, separator) | `components/ui/` | ✅ |
| shadcn CLI config | `components.json` | ✅ |
| Shared dashboard state — filters, D/W/M/6M/Y period, month-cycle nav, cycle + wide fetch | `components/dashboard-provider.jsx` | ✅ |
| App shell — desktop sidebar (≥lg) + floating mobile bottom nav (<lg) | `components/app-shell.jsx` | ✅ |
| Pure-CSS charts (daily bars, labeled bars, conic-gradient donut, top-5 list) | `components/charts.jsx` | ✅ |
| Shared widgets (period pill, segment control, source dropdown, chips, tx avatar/amount) | `components/widgets.jsx` | ✅ |
| Aggregation helpers (daily/weekly/monthly series, category share, top spending, day grouping) | `lib/aggregate.js` | ✅ |
| Utility helpers (`cn`, rupiah formatters, category palette) | `lib/utils.js` | ✅ |
| Route group with per-page mobile + desktop layouts | `app/(app)/{page,transactions,insights,profile}` | ✅ |
| PWA manifest + icons (SVG source, PNGs via sharp) | `public/manifest.webmanifest`, `public/icons/` | ✅ |
| Service worker — network-first pages, cache-first static, `/api` never cached, prod-only registration | `public/sw.js`, `components/sw-register.jsx` | ✅ |

### Performed

| Task | Detail | Status |
|---|---|---|
| Imported design from claude.ai/design | 7 screens (2 desktop, 5 mobile) mapped to pages | ✅ |
| Root layout rewrite | Manrope via `next/font`, PWA metadata, dark html class | ✅ |
| Login page restyle | Dark card, ui primitives, same `/api/login` flow | ✅ |
| Middleware update | `PUBLIC_ASSETS` allowlist → manifest/sw/icons reachable pre-auth | ✅ |
| Dependency changes | + radix (dialog, dropdown), cva, clsx, tailwind-merge, lucide-react, tailwindcss-animate, sharp (dev) · − recharts | ✅ |
| Legacy cleanup | Deleted old `app/page.js` + 11 flat components (ChartsGrid, TransactionTable, MonthNavigator, filters, DarkModeToggle, UserMenu, …) | ✅ |
| Verification | `npm run build` green (11 routes); prod smoke test: auth redirects intact, PWA assets 200 | ✅ |

### Decisions

- **Dark-only.** Design has no light variant → dark-mode toggle removed.
- **Charts hand-rolled** (divs + conic-gradient) to match design pixel-for-pixel; recharts dropped.
- **Two views = responsive breakpoint (`lg`)**, not separate routes — one URL works installed (mobile PWA) and on desktop web.
- Bump `CACHE` name in `public/sw.js` when shipping breaking asset changes.

### Follow-ups

- 📌 Commit Phase 4 work
- 📌 Real-device PWA install test (Android/iOS)
- 📌 Editable preferences (monthly start day, week start) — currently read-only from env
- 📌 Pagination / virtualization for large transaction tables

---

## Phase 3 — Dashboard MVP + UX Polish (June 30 – July 5, 2026)

**Status:** ✅ Complete — see [PHASE_3_SUMMARY.md](PHASE_3_SUMMARY.md)

Highlights: date-range engine (bulanan/mingguan/kustom), monthly cycle via env, Google Sheets API integration, JWT auth + middleware, charts (recharts, since replaced), skeleton loading, monthly chart filter fix (`a319d6f`).
