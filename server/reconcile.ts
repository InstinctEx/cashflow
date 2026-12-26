import { formatMonthFull } from '../src/domain/calendar';
import { formatCents } from '../src/domain/format';
import { buildMonthDashboardView } from '../src/domain/ledger';
import type { LedgerSnapshot, YearMonth } from '../src/domain/types';
import { loadActualLocalSnapshot } from './actualAdapter';

export interface ReconciliationSummary {
  month: YearMonth;
  sourceLabel: string;
  inScopeAccounts: string[];
  outOfScopeAccounts: string[];
  startDate: string;
  endDate: string;
  isPartialMtd: boolean;
  moneyInCents: number;
  moneyOutCents: number;
  netCashflowCents: number;
  refundsCents: number;
  crossScopeInCents: number;
  crossScopeOutCents: number;
  crossScopeNetCents: number;
  internalTransferVolumeCents: number;
  openingBalanceExcludedCents: number;
  categoryBreakdown: Array<{ name: string; amountCents: number }>;
  flagTitles: string[];
}

export function buildReconciliationSummary(
  snapshot: LedgerSnapshot,
  month: YearMonth,
): ReconciliationSummary {
  const view = buildMonthDashboardView(snapshot, month);
  const { current } = view.comparison;

  const categoryNameById = new Map(snapshot.categories.map((c) => [c.id, c.name]));
  const categoryBreakdown = Object.entries(current.categoryTotalsCents)
    .map(([catId, amountCents]) => ({
      name: catId === 'uncategorized' ? 'Uncategorized' : (categoryNameById.get(catId) ?? catId),
      amountCents,
    }))
    .filter((row) => row.amountCents !== 0)
    .sort((a, b) => Math.abs(b.amountCents) - Math.abs(a.amountCents));

  return {
    month,
    sourceLabel: snapshot.sourceLabel,
    inScopeAccounts: snapshot.accounts.filter((a) => a.inScope).map((a) => a.name),
    outOfScopeAccounts: snapshot.accounts.filter((a) => !a.inScope).map((a) => a.name),
    startDate: current.startDate,
    endDate: current.endDate,
    isPartialMtd: current.isPartialMtd,
    moneyInCents: current.moneyInCents,
    moneyOutCents: current.moneyOutCents,
    netCashflowCents: current.netCashflowCents,
    refundsCents: current.refundsCents,
    crossScopeInCents: current.crossScopeInCents,
    crossScopeOutCents: current.crossScopeOutCents,
    crossScopeNetCents: current.crossScopeNetCents,
    internalTransferVolumeCents: current.internalTransferVolumeCents,
    openingBalanceExcludedCents: current.openingBalanceExcludedCents,
    categoryBreakdown,
    flagTitles: view.flags.map((f) => `[${f.severity.toUpperCase()}] ${f.title}`),
  };
}

export function formatReconciliationReport(summary: ReconciliationSummary): string {
  const lines: string[] = [];
  lines.push('================================================================');
  lines.push(`Cashflow vs. Actual Budget — Completed-Month Reconciliation`);
  lines.push('================================================================');
  lines.push(`Source:           ${summary.sourceLabel}`);
  lines.push(`Month:            ${formatMonthFull(summary.month)} (${summary.startDate} to ${summary.endDate})`);
  if (summary.isPartialMtd) {
    lines.push('WARNING:          Selected month is in-progress (MTD). Reconcile a COMPLETED past month!');
  }
  lines.push(`In-scope (On):    ${summary.inScopeAccounts.join(', ') || '(none)'}`);
  lines.push(`Out-of-scope:     ${summary.outOfScopeAccounts.join(', ') || '(none)'}`);
  lines.push('');
  lines.push('--- Headline Totals (Compare against Actual -> Reports -> Cash Flow / Income & Expense) ---');
  lines.push(`Money in:                   ${formatCents(summary.moneyInCents).padStart(14)}`);
  lines.push(`Money out (net of refunds): ${formatCents(summary.moneyOutCents).padStart(14)}`);
  lines.push(`Net cash flow (In - Out):   ${formatCents(summary.netCashflowCents, { signed: true }).padStart(14)}`);
  lines.push('');
  lines.push('--- Accounting Adjustments & Exclusions ---');
  lines.push(`Refunds netted vs expenses: ${formatCents(summary.refundsCents).padStart(14)}`);
  lines.push(`Cross-scope transfers net:  ${formatCents(summary.crossScopeNetCents, { signed: true }).padStart(14)}  (in ${formatCents(summary.crossScopeInCents)}, out ${formatCents(summary.crossScopeOutCents)})`);
  lines.push(`Internal transfers excl.:   ${formatCents(summary.internalTransferVolumeCents).padStart(14)}`);
  lines.push(`Opening balances excl.:     ${formatCents(summary.openingBalanceExcludedCents).padStart(14)}`);
  lines.push('');
  lines.push('--- Expense Categories (Net of Refunds) ---');
  if (summary.categoryBreakdown.length === 0) {
    lines.push('  (No expense entries in this month)');
  } else {
    for (const row of summary.categoryBreakdown) {
      lines.push(`  ${row.name.padEnd(28)} ${formatCents(row.amountCents).padStart(12)}`);
    }
  }
  lines.push('');
  lines.push('--- Data Quality Flags ---');
  if (summary.flagTitles.length === 0) {
    lines.push('  None — splits, transfer pairs, and categories look clean.');
  } else {
    for (const flag of summary.flagTitles) {
      lines.push(`  • ${flag}`);
    }
  }
  lines.push('================================================================');
  lines.push('Checklist: In Actual Budget -> Reports -> Cash Flow (or Income & Expense),');
  lines.push('filter to the exact In-scope accounts and date range above and confirm');
  lines.push('Money in, Money out, and Net cash flow match cent-for-cent.');
  return lines.join('\n');
}

function parseArgs(argv: string[]) {
  const args: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]!;
    if (token === '--include-offbudget') {
      args.includeOffBudget = true;
    } else if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        args[key] = next;
        i += 1;
      } else {
        args[key] = true;
      }
    }
  }
  return args;
}

async function runCli() {
  const args = parseArgs(process.argv.slice(2));
  const sourcePath = (typeof args.source === 'string' ? args.source : undefined) ??
    process.env.CASHFLOW_ACTUAL_SOURCE;
  const month = typeof args.month === 'string' ? (args.month as YearMonth) : undefined;
  const budgetId = typeof args.budget === 'string' ? args.budget : process.env.CASHFLOW_BUDGET_ID;
  const includeOffBudget = Boolean(args.includeOffBudget);
  const accountsArg = typeof args.accounts === 'string' ? args.accounts : undefined;
  const inScopeAccountIds = accountsArg
    ? accountsArg.split(',').map((s) => s.trim()).filter(Boolean)
    : undefined;

  if (!sourcePath || !month || !/^\d{4}-\d{2}$/.test(month)) {
    console.error(
      'Usage: npm run reconcile -- --source <path-to-local-copy-or-zip> --month YYYY-MM [--budget <id>] [--include-offbudget] [--accounts id1,id2]',
    );
    process.exit(1);
  }

  const snapshot = await loadActualLocalSnapshot({
    sourcePath,
    budgetId,
    inScopeAccountIds,
    includeOffBudget,
  });

  const summary = buildReconciliationSummary(snapshot, month);
  console.log(formatReconciliationReport(summary));
}

// Execute CLI only when invoked directly via tsx/node
const invokedDirectly =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  process.argv[1].endsWith('reconcile.ts');

if (invokedDirectly) {
  runCli().catch((err: unknown) => {
    console.error('Reconciliation failed:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
