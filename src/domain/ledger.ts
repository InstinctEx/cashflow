import { computeSpendingAnalytics } from './analytics';
import { computeDailyPulse, computeYearReview } from './pulse';
import {
  daysBetweenIso,
  formatLocalDateShort,
  formatMonthFull,
  formatMonthShort,
  getDayOfMonth,
  getDaysInMonth,
  getSixMonthWindow,
  getYearMonth,
  makeLocalDate,
  shiftYearMonth,
  toLocalDate,
} from './calendar';
import { generateInsights } from './insights';
import type {
  Account,
  Category,
  ClassifiedEntry,
  DataQualityFlag,
  LedgerSnapshot,
  MonthComparison,
  MonthDashboardView,
  NormalizedEntry,
  PeriodTotals,
  SixMonthPoint,
  Transaction,
  TransactionKind,
  YearMonth,
} from './types';

const STALE_THRESHOLD_DAYS = 7;

export interface ProcessedLedger {
  entries: ClassifiedEntry[];
  flags: DataQualityFlag[];
  currentLocalDate: ReturnType<typeof toLocalDate>;
  currentLocalMonth: YearMonth;
}

function assertSafeInt(value: number): boolean {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

/**
 * Expands parent split transactions into normalized child entries,
 * converts all dates into the snapshot's IANA calendar boundaries,
 * classifies every entry deterministically in integer cents,
 * and collects data-quality / staleness flags.
 */
export function processLedger(snapshot: LedgerSnapshot): ProcessedLedger {
  const timeZone = snapshot.timezone || 'UTC';
  const currentLocalDate = toLocalDate(snapshot.asOfIso, timeZone);
  const currentLocalMonth = getYearMonth(currentLocalDate);

  const accountsById = new Map<string, Account>(snapshot.accounts.map((a) => [a.id, a]));
  const categoriesById = new Map<string, Category>(snapshot.categories.map((c) => [c.id, c]));
  const flags: DataQualityFlag[] = [];

  // 1. Check snapshot staleness
  const snapshotAgeDays = daysBetweenIso(snapshot.generatedAt, snapshot.asOfIso);
  if (snapshotAgeDays > STALE_THRESHOLD_DAYS) {
    flags.push({
      id: 'flag-stale-snapshot',
      code: 'STALE_SNAPSHOT',
      severity: 'warning',
      title: `Ledger snapshot is ${snapshotAgeDays} days old`,
      detail: `Last refreshed on ${formatLocalDateShort(toLocalDate(snapshot.generatedAt, timeZone))}. Totals may miss recent transactions.`,
      supportingEntryIds: [],
    });
  }

  // 2. Check per-account sync staleness for active in-scope accounts
  for (const account of snapshot.accounts) {
    if (!account.inScope || account.closed || !account.lastSyncedAt) continue;
    const ageDays = daysBetweenIso(account.lastSyncedAt, snapshot.asOfIso);
    if (ageDays > STALE_THRESHOLD_DAYS) {
      flags.push({
        id: `flag-stale-account-${account.id}`,
        code: 'STALE_ACCOUNT',
        severity: 'warning',
        title: `${account.name} hasn’t updated in ${ageDays} days`,
        detail: `Last imported activity was ${formatLocalDateShort(toLocalDate(account.lastSyncedAt, timeZone))}. Verify bank sync in Actual Budget.`,
        supportingEntryIds: [],
      });
    }
  }

  // 3. Expand transactions (splits -> child entries only; never double-count parent)
  const normalized: NormalizedEntry[] = [];
  const invalidAmountIds: string[] = [];

  for (const tx of snapshot.transactions) {
    const account = accountsById.get(tx.accountId);
    const localDate = toLocalDate(tx.date, timeZone);
    const month = getYearMonth(localDate);
    const dayOfMonth = getDayOfMonth(localDate);

    if (!assertSafeInt(tx.amountCents)) {
      invalidAmountIds.push(tx.id);
      continue;
    }

    if (tx.isParent && tx.subtransactions && tx.subtransactions.length > 0) {
      let subSum = 0;
      let hasInvalidSub = false;

      for (const sub of tx.subtransactions) {
        if (!assertSafeInt(sub.amountCents)) {
          hasInvalidSub = true;
          invalidAmountIds.push(sub.id);
          continue;
        }
        subSum += sub.amountCents;
        const category = sub.categoryId ? categoriesById.get(sub.categoryId) ?? null : null;
        const inferredKind = inferKind(tx, sub.kind, sub.transferAccountId ?? tx.transferAccountId ?? null);

        normalized.push({
          id: sub.id,
          parentId: tx.id,
          accountId: tx.accountId,
          accountName: account?.name ?? 'Unknown account',
          localDate,
          month,
          dayOfMonth,
          amountCents: sub.amountCents,
          payee: tx.payee,
          payeeMissing: Boolean(tx.payeeMissing),
          categoryId: sub.categoryId,
          categoryName: category?.name ?? 'Uncategorized',
          categoryGroup: category?.group ?? 'Other',
          categoryKind: category?.kind ?? null,
          memo: sub.memo ?? tx.memo,
          kind: inferredKind,
          transferAccountId: sub.transferAccountId ?? tx.transferAccountId ?? null,
          transferPairId: sub.transferPairId ?? tx.transferPairId ?? null,
          recurringKey: tx.recurringKey,
          isSplitChild: true,
        });
      }

      if (!hasInvalidSub && subSum !== tx.amountCents) {
        flags.push({
          id: `flag-split-mismatch-${tx.id}`,
          code: 'SPLIT_MISMATCH',
          severity: 'warning',
          title: `Split total mismatch on ${tx.payee}`,
          detail: `Parent amount (${tx.amountCents}c) does not equal the sum of its split lines (${subSum}c). Using split lines only.`,
          supportingEntryIds: tx.subtransactions.map((s) => s.id),
        });
      }
      continue;
    }

    const category = tx.categoryId ? categoriesById.get(tx.categoryId) ?? null : null;
    const kind = inferKind(tx, tx.kind, tx.transferAccountId ?? null);

    normalized.push({
      id: tx.id,
      accountId: tx.accountId,
      accountName: account?.name ?? 'Unknown account',
      localDate,
      month,
      dayOfMonth,
      amountCents: tx.amountCents,
      payee: tx.payee,
      payeeMissing: Boolean(tx.payeeMissing),
      categoryId: tx.categoryId,
      categoryName: category?.name ?? 'Uncategorized',
      categoryGroup: category?.group ?? 'Other',
      categoryKind: category?.kind ?? null,
      memo: tx.memo,
      kind,
      transferAccountId: tx.transferAccountId ?? null,
      transferPairId: tx.transferPairId ?? null,
      recurringKey: tx.recurringKey,
      isSplitChild: false,
    });
  }

  if (invalidAmountIds.length > 0) {
    flags.push({
      id: 'flag-invalid-amount',
      code: 'INVALID_AMOUNT',
      severity: 'warning',
      title: `${invalidAmountIds.length} transaction(s) had non-integer cent amounts`,
      detail: 'Skipped entries with malformed amounts to preserve exact integer accounting.',
      supportingEntryIds: invalidAmountIds,
    });
  }

  const normalizedById = new Map<string, NormalizedEntry>(normalized.map((e) => [e.id, e]));

  // 4. Classify each normalized entry deterministically
  const classified: ClassifiedEntry[] = [];
  const unmatchedTransferIds: string[] = [];

  for (const entry of normalized) {
    const account = accountsById.get(entry.accountId);
    if (!account || !account.inScope) {
      classified.push({
        entry,
        bucket: 'out_of_scope',
        moneyInDeltaCents: 0,
        moneyOutDeltaCents: 0,
        crossScopeDeltaCents: 0,
      });
      continue;
    }

    if (entry.kind === 'opening_balance') {
      classified.push({
        entry,
        bucket: 'opening_balance',
        moneyInDeltaCents: 0,
        moneyOutDeltaCents: 0,
        crossScopeDeltaCents: 0,
      });
      continue;
    }

    if (entry.kind === 'transfer' || entry.kind === 'credit_card_repayment') {
      const counterparty = entry.transferAccountId ? accountsById.get(entry.transferAccountId) : undefined;
      if (counterparty && counterparty.inScope) {
        // Transfer between two in-scope accounts (including credit card repayments):
        // Keep completely out of income and expenses to prevent double counting.
        const pair = entry.transferPairId ? normalizedById.get(entry.transferPairId) : undefined;
        if (!pair || pair.amountCents !== -entry.amountCents) {
          unmatchedTransferIds.push(entry.id);
        }
        classified.push({
          entry,
          bucket: 'internal_transfer',
          moneyInDeltaCents: 0,
          moneyOutDeltaCents: 0,
          crossScopeDeltaCents: 0,
        });
        continue;
      }

      if (counterparty && !counterparty.inScope) {
        // Transfer across the reporting scope (e.g. Checking -> Off-budget Brokerage):
        // Excluded from income/expenses, reported separately.
        classified.push({
          entry,
          bucket: 'cross_scope_transfer',
          moneyInDeltaCents: 0,
          moneyOutDeltaCents: 0,
          crossScopeDeltaCents: entry.amountCents,
        });
        continue;
      }

      // Transfer missing a known counterparty account -> flag as ambiguous
      unmatchedTransferIds.push(entry.id);
      classified.push({
        entry,
        bucket: 'ambiguous',
        moneyInDeltaCents: 0,
        moneyOutDeltaCents: 0,
        crossScopeDeltaCents: 0,
      });
      continue;
    }

    // Refund: explicit refund kind OR positive inflow assigned to an expense category.
    // Nets against Money Out rather than inflating Money In.
    if (entry.kind === 'refund' || (entry.amountCents > 0 && entry.categoryKind === 'expense')) {
      classified.push({
        entry,
        bucket: 'refund',
        moneyInDeltaCents: 0,
        moneyOutDeltaCents: -Math.abs(entry.amountCents),
        crossScopeDeltaCents: 0,
      });
      continue;
    }

    // Negative entry assigned to an income category (e.g., income reversal/clawback)
    if (entry.amountCents < 0 && entry.categoryKind === 'income') {
      classified.push({
        entry,
        bucket: 'income',
        moneyInDeltaCents: entry.amountCents,
        moneyOutDeltaCents: 0,
        crossScopeDeltaCents: 0,
      });
      continue;
    }

    if (entry.amountCents > 0) {
      classified.push({
        entry,
        bucket: 'income',
        moneyInDeltaCents: entry.amountCents,
        moneyOutDeltaCents: 0,
        crossScopeDeltaCents: 0,
      });
      continue;
    }

    if (entry.amountCents < 0) {
      classified.push({
        entry,
        bucket: 'expense',
        moneyInDeltaCents: 0,
        moneyOutDeltaCents: -entry.amountCents,
        crossScopeDeltaCents: 0,
      });
      continue;
    }

    // Zero-cent standard entry
    classified.push({
      entry,
      bucket: 'expense',
      moneyInDeltaCents: 0,
      moneyOutDeltaCents: 0,
      crossScopeDeltaCents: 0,
    });
  }

  if (unmatchedTransferIds.length > 0) {
    flags.push({
      id: 'flag-unmatched-transfers',
      code: 'UNMATCHED_TRANSFER',
      severity: 'warning',
      title: `${unmatchedTransferIds.length} transfer${unmatchedTransferIds.length === 1 ? '' : 's'} missing a matching pair`,
      detail: 'Excluded from income and expenses to prevent double counting. Check the counterparty account in Actual.',
      supportingEntryIds: unmatchedTransferIds,
    });
  }

  return {
    entries: classified,
    flags,
    currentLocalDate,
    currentLocalMonth,
  };
}

function inferKind(
  tx: Transaction,
  explicitKind: TransactionKind | undefined,
  transferAccountId: string | null,
): TransactionKind {
  if (explicitKind) return explicitKind;
  if (transferAccountId) return 'transfer';
  if (/^starting balance$/i.test(tx.payee.trim())) return 'opening_balance';
  return 'standard';
}

/**
 * Computes exact integer-cent cashflow totals for a single calendar month
 * up to `maxDayOfMonth` (inclusive) in local calendar boundaries.
 */
export function computePeriodTotals(
  entries: ClassifiedEntry[],
  month: YearMonth,
  maxDayOfMonth?: number,
): PeriodTotals {
  const daysInMonth = getDaysInMonth(month);
  const elapsedDays = maxDayOfMonth ? Math.min(Math.max(1, maxDayOfMonth), daysInMonth) : daysInMonth;
  const isPartialMtd = elapsedDays < daysInMonth;

  const startDate = makeLocalDate(month, 1);
  const endDate = makeLocalDate(month, elapsedDays);

  let moneyInCents = 0;
  let moneyOutCents = 0;
  let refundsCents = 0;
  let crossScopeInCents = 0;
  let crossScopeOutCents = 0;
  let internalTransferVolumeCents = 0;
  let openingBalanceExcludedCents = 0;

  const categoryTotalsCents: Record<string, number> = {};
  const matchedEntries: ClassifiedEntry[] = [];

  for (const item of entries) {
    if (item.entry.month !== month) continue;
    if (item.entry.dayOfMonth > elapsedDays) continue;

    matchedEntries.push(item);

    moneyInCents += item.moneyInDeltaCents;
    moneyOutCents += item.moneyOutDeltaCents;

    if (item.bucket === 'refund') {
      refundsCents += Math.abs(item.entry.amountCents);
    }

    if (item.bucket === 'cross_scope_transfer') {
      if (item.crossScopeDeltaCents > 0) {
        crossScopeInCents += item.crossScopeDeltaCents;
      } else {
        crossScopeOutCents += Math.abs(item.crossScopeDeltaCents);
      }
    }

    if (item.bucket === 'internal_transfer' && item.entry.amountCents > 0) {
      // Count only the positive leg of matched internal transfers to avoid doubling volume
      internalTransferVolumeCents += item.entry.amountCents;
    }

    if (item.bucket === 'opening_balance') {
      openingBalanceExcludedCents += item.entry.amountCents;
    }

    if (item.bucket === 'expense' || item.bucket === 'refund') {
      const catKey = item.entry.categoryId ?? 'uncategorized';
      categoryTotalsCents[catKey] = (categoryTotalsCents[catKey] ?? 0) + item.moneyOutDeltaCents;
    }
  }

  return {
    month,
    startDate,
    endDate,
    isPartialMtd,
    elapsedDays,
    daysInMonth,
    moneyInCents,
    moneyOutCents,
    netCashflowCents: moneyInCents - moneyOutCents,
    refundsCents,
    crossScopeInCents,
    crossScopeOutCents,
    crossScopeNetCents: crossScopeInCents - crossScopeOutCents,
    internalTransferVolumeCents,
    openingBalanceExcludedCents,
    categoryTotalsCents,
    entries: matchedEntries,
  };
}

export interface DashboardViewOptions {
  protectedSavingsCents?: number;
}

export function buildMonthDashboardView(
  snapshot: LedgerSnapshot,
  requestedMonth?: YearMonth,
  options?: DashboardViewOptions,
): MonthDashboardView {
  const processed = processLedger(snapshot);
  const { entries, flags: globalFlags, currentLocalDate, currentLocalMonth } = processed;

  // Determine available months sorted descending (newest first)
  const monthSet = new Set<YearMonth>([currentLocalMonth]);
  for (const item of entries) {
    if (item.bucket !== 'out_of_scope') {
      monthSet.add(item.entry.month);
    }
  }
  const availableMonths = Array.from(monthSet).sort((a, b) => (a < b ? 1 : -1));
  const selectedMonth = requestedMonth && monthSet.has(requestedMonth)
    ? requestedMonth
    : currentLocalMonth;

  // Month-to-date parity: if viewing the current local month, compare elapsed days 1..D
  // against previous month 1..min(D, daysIn(prevMonth)).
  // For completed past months, compare full month vs. full previous month.
  const isViewingCurrentMonth = selectedMonth === currentLocalMonth;
  const elapsedCutoff = isViewingCurrentMonth ? getDayOfMonth(currentLocalDate) : undefined;
  const previousMonth = shiftYearMonth(selectedMonth, -1);

  const currentTotals = computePeriodTotals(entries, selectedMonth, elapsedCutoff);
  const previousTotals = computePeriodTotals(entries, previousMonth, elapsedCutoff);

  const comparisonLabel = isViewingCurrentMonth
    ? `Through ${formatLocalDateShort(currentTotals.endDate)} vs. ${formatMonthShort(previousMonth)} 1–${previousTotals.elapsedDays}`
    : `Full month vs. ${formatMonthFull(previousMonth)}`;

  const comparison: MonthComparison = {
    current: currentTotals,
    previous: previousTotals,
    moneyInDeltaCents: currentTotals.moneyInCents - previousTotals.moneyInCents,
    moneyOutDeltaCents: currentTotals.moneyOutCents - previousTotals.moneyOutCents,
    netDeltaCents: currentTotals.netCashflowCents - previousTotals.netCashflowCents,
    comparisonLabel,
  };

  // Six-month income vs. expenses series ending at the selected month
  const windowMonths = getSixMonthWindow(selectedMonth);
  const sixMonthSeries: SixMonthPoint[] = windowMonths.map((ym) => {
    const cutoff = ym === currentLocalMonth ? getDayOfMonth(currentLocalDate) : undefined;
    const totals = computePeriodTotals(entries, ym, cutoff);
    return {
      month: ym,
      shortLabel: formatMonthShort(ym),
      fullLabel: formatMonthFull(ym),
      moneyInCents: totals.moneyInCents,
      moneyOutCents: totals.moneyOutCents,
      netCashflowCents: totals.netCashflowCents,
      isCurrentMonth: ym === currentLocalMonth,
      isSelected: ym === selectedMonth,
    };
  });

  // Collect month-specific flags (uncategorized, ambiguous) alongside global staleness/integrity flags
  const monthFlags: DataQualityFlag[] = [...globalFlags];

  const uncategorizedInMonth = currentTotals.entries.filter(
    (item) =>
      (item.bucket === 'expense' || item.bucket === 'income') &&
      item.entry.categoryId === null,
  );
  if (uncategorizedInMonth.length > 0) {
    monthFlags.push({
      id: `flag-uncategorized-${selectedMonth}`,
      code: 'UNCATEGORIZED_TX',
      severity: 'info',
      title: `${uncategorizedInMonth.length} uncategorized transaction${uncategorizedInMonth.length === 1 ? '' : 's'} in ${formatMonthShort(selectedMonth)}`,
      detail: 'Still counted in totals, but excluded from category comparisons until categorized in Actual.',
      supportingEntryIds: uncategorizedInMonth.map((item) => item.entry.id),
    });
  }

  const ambiguousInMonth = currentTotals.entries.filter((item) => item.bucket === 'ambiguous');
  if (ambiguousInMonth.length > 0) {
    monthFlags.push({
      id: `flag-ambiguous-${selectedMonth}`,
      code: 'AMBIGUOUS_CLASSIFICATION',
      severity: 'warning',
      title: `${ambiguousInMonth.length} ambiguous entry excluded from ${formatMonthShort(selectedMonth)}`,
      detail: 'Transfer counterparty account could not be resolved; inspect in Actual before trusting net cash flow.',
      supportingEntryIds: ambiguousInMonth.map((item) => item.entry.id),
    });
  }

  // Generate actionable "Worth a look" insights + spending breakdowns & smart modules
  const analytics = computeSpendingAnalytics(
    currentTotals,
    previousTotals,
    snapshot.categories,
    snapshot.accounts,
    entries,
  );

  const insights = generateInsights({
    current: currentTotals,
    previous: previousTotals,
    allEntries: entries,
    categories: snapshot.categories,
    isPartialMtd: isViewingCurrentMonth,
    topMerchants: analytics.topMerchants,
    smallLeaks: analytics.smallLeaks,
  });

  const dailyPulse = computeDailyPulse({
    current: currentTotals,
    allEntries: entries,
    accountBalances: analytics.accountBalances,
    recurring: analytics.recurring,
    paceDeltaCents: analytics.spendingPace.paceDeltaCents,
    protectedSavingsCents: options?.protectedSavingsCents ?? 0,
    isCurrentMonth: isViewingCurrentMonth,
  });

  const yearReview = computeYearReview(
    entries,
    snapshot.categories,
    selectedMonth,
    currentLocalDate,
  );

  const allEntriesById: Record<string, ClassifiedEntry> = {};
  for (const item of entries) {
    allEntriesById[item.entry.id] = item;
  }

  return {
    selectedMonth,
    availableMonths,
    currentLocalMonth,
    currentLocalDate,
    comparison,
    sixMonthSeries,
    insights,
    flags: monthFlags,
    categoryBreakdown: analytics.categoryBreakdown,
    groupBreakdown: analytics.groupBreakdown,
    topMerchants: analytics.topMerchants,
    smallLeaks: analytics.smallLeaks,
    accountBalances: analytics.accountBalances,
    spendingPace: analytics.spendingPace,
    weekdayRhythm: analytics.weekdayRhythm,
    recurring: analytics.recurring,
    dailyPulse,
    yearReview,
    allEntriesById,
  };
}
