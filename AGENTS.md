# Cashflow — Shared Agent Instructions (Antigravity & Codex)

Cashflow is a local-first, strictly read-only personal finance dashboard that sits on top of **Actual Budget** for macOS and iPhone. This repository is structured so **Antigravity** and **Codex** can work on it interchangeably with identical standards.

## Non-Negotiable Architecture & Privacy Rules

1. **Actual Budget remains the only ledger.** Never add transaction editing, budgeting, bank-import logic, or `@actual-app/api` write/sync calls.
2. **Strict read-only isolation:** `server/actualAdapter.ts` must always clone `db.sqlite` + `metadata.json` (or import a `.zip` backup) into an ephemeral temp folder (`os.tmpdir()`) and call `api.init({ dataDir })` strictly offline with **no `serverURL` and no `password`**. Never open, lock, or mutate `~/Documents/Actual` directly.
3. **No financial data in git, telemetry, or external AI:** Never commit `.sqlite`, `.zip`, `.env`, or real transaction exports. For automated browser checks or screenshots, always navigate to `http://127.0.0.1:5173/?source=fixture` (or `?source=fixture&view=simple`) so real financial records stay private.
4. **Localhost by default:** Keep Vite (`127.0.0.1:5173`) and `server/localServer.ts` (`127.0.0.1:5174`) bound to loopback only unless the user explicitly asks to bind for LAN/Tailscale.
5. **Exact integer-cent EUR accounting (local IANA timezone):**
   - All money math lives in `src/domain/` (`calendar.ts`, `ledger.ts`, `analytics.ts`, `pulse.ts`, `insights.ts`, `format.ts`) using `Number.isSafeInteger`.
   - Preserve `netCashflowCents === moneyInCents - moneyOutCents`.
   - Exclude opening balances (`starting_balance_flag` / `Starting Balance`) from income and expenses.
   - Sum split child subtransactions once (never double-counting the parent; deduplicate leaked top-level child rows in `server/actualMapper.ts`).
   - Net refunds directly against Money Out (never inflate Money In).
   - Exclude in-scope transfers and credit-card repayments from income/expenses; report cross-scope (off-budget) transfers separately.
   - Resolve missing payees via `payee` → `imported_payee` → `notes` → category name with `payeeMissing: true` (never `"Unknown payee"`, and exclude `payeeMissing` entries from top-merchant rankings).
   - Safe-to-Spend (`computeDailyPulse`) reserves unpaid expected recurring bills + local `protectedSavingsCents`, capped conservatively by real liquid cash minus reserves.

## Repository Map

- `src/domain/` — Pure TypeScript accounting & analytics engine (`types.ts`, `calendar.ts`, `format.ts`, `ledger.ts`, `analytics.ts`, `pulse.ts`, `insights.ts`) + Vitest unit tests (`*.test.ts`).
- `src/data/` — Read-only `LedgerProvider` interface (`provider.ts`), synthetic EUR fixture (`fixtureProvider.ts`), localhost API client (`localApiProvider.ts`).
- `src/components/` — `SimpleView`, `DailyPulseCard`, `RollingAmount`, `AccountsStrip`, `SixMonthChart`, `SpendingPaceChart` (with day scrubbing), `WeekdayRhythm`, `SpendingBreakdown`, `SpendingLeaks`, `RecurringRadar`, `YearInReview`, `DetailSheet` (searchable + swipe-to-dismiss), `Icons`.
- `src/styles/` — `tokens.css` (all colors, glass materials, typography, motion curves) and `app.css` (zero literal colors outside `tokens.css`). See `DESIGN.md` before modifying visual styles or animations.
- `server/` — `actualMapper.ts` (pure mapper + `actualMapper.test.ts`), `actualAdapter.ts` (isolated `@actual-app/api` reader + `discoverDefaultActualSource`), `reconcile.ts` (completed-month CLI), `localServer.ts` (standalone `127.0.0.1:5174` GET-only server).
- `vite.config.ts` — Hosts the UI on `127.0.0.1:5173` and embeds the read-only `/api/health` and `/api/snapshot` middleware directly so no second server is required during daily use.

## Verification Checklist

Run after every code change:

```bash
npm test        # Vitest suites across src/domain and server/
npm run typecheck
npm run build
```
