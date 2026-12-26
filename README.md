# Cashflow

A calm, local-first, strictly read-only personal finance dashboard built to sit on top of **Actual Budget** for macOS and iPhone.

**Actual Budget remains your only ledger, budgeter, and bank-import tool.** Cashflow gives you an instant, native **iOS 26 Liquid Glass** picture of how much cash you have, how much you spent (today, this week, this month, and this year), how much is safe to spend, and where your money is going.

![Cashflow Simple View](./docs/screenshot-simple.png)

![Cashflow Full Dashboard](./docs/screenshot-desktop.png)

---

## Views & Features

Switch effortlessly between three modes using the gliding **`Simple` | `Dashboard` | `2026`** capsule (persisted in `localStorage`):

### 1. Simple View (Default Everyday Landing Screen)
- **Liquid Cash & Pacing Status:** Total real balance across your in-scope (on-budget) accounts paired with a calm status badge (*Calm pace*, *Calmer than last month*, *Spending faster than last month*, or *Tight headroom*) and reserved bills summary.
- **Three Animated Safe-to-Spend Cards:** **Safe to spend today**, **Safe this week**, and **Safe rest of month** with rolling odometer numerals, spent-so-far progress meters, and click-through to supporting transactions.
- **Protect Monthly Savings (Local-Only):** Tap `€0` / `€100` / `€250` / `€500` or step `±€50` (stored in `localStorage`) to ring-fence monthly savings before Safe-to-Spend is calculated — all three cards roll live.
- **One-Click Expand:** Jump straight into the full analytics view via **Open full dashboard**.

### 2. Full Dashboard
- **Daily Financial Pulse:** Liquid cash, Safe-to-Spend (`Today` / `Week` / `Month`), smart **End-of-Month Projection** (counts fixed bills like rent once, reserves unpaid recurring bills, and extrapolates only flexible daily burn), and clickable **Spent today / This week / This month** tiles.
- **Monthly Cash Flow Trio & Liquid Accounts Strip:** Clickable **Net cash flow** (with retained-income meter), **Money in**, **Money out** (showing refund credits), plus an Apple Wallet–style running balance strip per account (`Off-budget` badged separately).
- **Six-Month Cash Flow & Worth a Look:** Swift Charts–style gradient bars with local-timezone month-to-date elapsed-day parity (`Through D vs. Prior 1–D`) and deterministic, clickable anomaly insights (category jumps, recurring bill step-ups, repeat-merchant habits, small-buy spikes, refunds).
- **Spending Pace & Spending Rhythm:**
  - **Cumulative Spending Pace:** Day-by-day curve vs. last month’s dashed curve with **interactive horizontal day scrubbing** (hover on macOS or drag on iPhone), daily burn rate, and no-spend day count.
  - **Spending Rhythm (Mon–Sun):** Day-of-week behavioral bars highlighting your peak spending day and weekend share, clickable by weekday.
- **Where Your Money Goes & Where It Adds Up:**
  - Segmented Actual category-group bar + clickable group pills and ranked category tiles with vs-prior deltas.
  - **Quiet buys under €20** waste spotlight + ranked **Top merchants** with visit counts and average ticket.
- **Recurring & Subscriptions Radar:** Auto-detects fixed monthly bills (`Paid`, `Expected ~day`, or price step-ups) with monthly burn, **annualized €/yr impact**, and click-through multi-month billing history.

### 3. Year-in-Review (`2026` View)
- Annual net saved + savings rate %, best & heaviest months, clickable **12-month bar chart** (click any month to jump back to its monthly dashboard), top 8 annual categories, and top 8 annual merchants with yearly visit counts and averages.

### Everyday Ergonomics & Shortcuts
- **Privacy Shield (`P` key or eye icon):** Smoothly blurs all EUR figures across the dashboard, charts, and detail sheets when viewing around others.
- **Keyboard Month Stepping:** `[` for previous month, `]` for next month.
- **Searchable Liquid Glass Sheet:** Clicking any card, category, merchant, weekday, account, or **All transactions** opens a read-only detail sheet with live search filtering (and velocity-aware swipe-down-to-dismiss on iPhone).
- **iPhone PWA Support:** Includes standalone `manifest.webmanifest`, Apple Touch Icon (`public/icon.svg`), safe-area insets, and 44px mobile touch targets.

---

## Accounting & Privacy Guarantees

- **Strict integer-cent EUR math (local IANA timezone):** All totals computed with `Number.isSafeInteger` — zero floating-point drift. Uses your system timezone by default (override via `CASHFLOW_TIMEZONE`).
- **Zero double counting:**
  - Opening balances (`starting_balance_flag` / `Starting Balance`) excluded from income & expenses.
  - Split transactions count child subtransactions once (never double-counting the parent) and flag mismatches.
  - Refunds net directly against Money Out rather than inflating Money In.
  - Internal transfers and credit-card repayments between in-scope accounts are excluded from income/expenses; cross-scope (off-budget) transfers are reported separately.
  - Missing Actual payees fall back cleanly (`payee` → `imported_payee` → `notes` → category name with a `No payee` chip) instead of `"Unknown payee"`.
- **Read-only local isolation:** Built-in `@actual-app/api` middleware clones ONLY `db.sqlite` + `metadata.json` (or imports a `.zip` backup) into an ephemeral temp folder and initializes offline with **no `serverURL`, no password, zero `sync()`, and zero write calls**. Your live `~/Documents/Actual` files and Tailscale setup are never modified or locked.
- **Localhost only, zero telemetry:** Binds strictly to `127.0.0.1:5173` (and `127.0.0.1:5174` for the standalone API server). No financial data is sent to any external service.

---

## Running Locally

```bash
npm install
npm run dev
```

Or double-click `Start Cashflow.command` on macOS, then open `http://127.0.0.1:5173/`.

- Cashflow auto-discovers your local Actual budget in `~/Documents/Actual` (or `CASHFLOW_ACTUAL_SOURCE`) and defaults to **Actual** once found (persisted in `localStorage`), with a one-click **Fixture / Actual** toggle and **Reload copy** button in the footer.
- URL query overrides for testing/demos:
  - `?source=fixture` — force the synthetic EUR fixture without touching real data
  - `?view=simple` | `?view=dashboard` | `?view=year` — open directly into a specific view

### Completed-Month Reconciliation CLI

Compare any completed month cent-for-cent against Actual Budget’s built-in **Reports → Cash Flow / Income & Expense**:

```bash
npm run reconcile -- \
  --source ~/Documents/Actual/<Your-Budget-Folder> \
  --month 2026-11
```

*(Also accepts any `.zip` backup file, `--budget <id>`, `--include-offbudget`, or `--accounts id1,id2`.)*

### Standalone Read-Only Local API Server (Optional)

```bash
CASHFLOW_ACTUAL_SOURCE=~/Documents/Actual/<Your-Budget-Folder> \
  npm run actual:serve
```

---

## Project Structure

```text
cashflow/
├── AGENTS.md                  # Shared engineering rules for Antigravity & Codex
├── DESIGN.md                  # Native iOS 26 Liquid Glass & motion specification
├── Start Cashflow.command     # Double-click macOS launcher
├── public/                    # PWA manifest + Apple Touch Icon
├── server/
│   ├── actualAdapter.ts       # Isolated read-only @actual-app/api local-copy loader
│   ├── actualMapper.ts        # Pure Actual -> Cashflow integer-cent mapper
│   ├── actualMapper.test.ts   # Unit tests for mapper, payee fallbacks & reconciliation
│   ├── localServer.ts         # Standalone GET-only 127.0.0.1:5174 server
│   └── reconcile.ts           # Completed-month reconciliation CLI
└── src/
    ├── domain/                # Pure integer-cent accounting, pulse, analytics & tests
    ├── data/                  # Read-only LedgerProvider, Fixture & Local API providers
    ├── components/            # SimpleView, DailyPulseCard, Charts, Radar, DetailSheet
    └── styles/                # tokens.css (light-dark tokens) & app.css
```

## Verification

```bash
npm test        # 15 Vitest unit tests (calendar, ledger, pulse/year, Actual mapper)
npm run typecheck
npm run build
```

---

*Cashflow is an independent open-source project and is not affiliated with or endorsed by Actual Budget.*
