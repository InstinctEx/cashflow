import { formatMonthFull, formatMonthShort, formatYearMonth, parseYearMonth } from './calendar';
import type {
  AccountBalanceSummary,
  Category,
  CategorySpendingRow,
  ClassifiedEntry,
  DailyPulseSummary,
  LocalDateString,
  MerchantSpendingRow,
  PaceStatus,
  PeriodTotals,
  RecurringSummary,
  YearMonth,
  YearMonthSummaryPoint,
  YearReviewSummary,
} from './types';

function shiftLocalDateDays(dateStr: LocalDateString, deltaDays: number): LocalDateString {
  const y = Number(dateStr.slice(0, 4));
  const m = Number(dateStr.slice(5, 7));
  const d = Number(dateStr.slice(8, 10));
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}` as LocalDateString;
}

/** 0 = Mon .. 6 = Sun */
function getMondayOffset(dateStr: LocalDateString): number {
  const y = Number(dateStr.slice(0, 4));
  const m = Number(dateStr.slice(5, 7));
  const d = Number(dateStr.slice(8, 10));
  const jsDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return (jsDay + 6) % 7;
}

/**
 * Computes everyday personal finance pulse:
 * - Total liquid cash across in-scope accounts
 * - Spent today & spent this week (Mon..anchor in local calendar boundaries)
 * - Conservative Safe-to-Spend (today / this week / rest of month) reserving unpaid recurring bills
 * - Smart End-of-Month projection (never double-counting fixed bills like rent)
 */
export function computeDailyPulse(input: {
  current: PeriodTotals;
  allEntries: ClassifiedEntry[];
  accountBalances: AccountBalanceSummary[];
  recurring: RecurringSummary;
  paceDeltaCents: number;
  protectedSavingsCents?: number;
  isCurrentMonth: boolean;
}): DailyPulseSummary {
  const { current, allEntries, accountBalances, recurring, paceDeltaCents, isCurrentMonth } = input;
  const protectedSavingsCents = Math.max(0, Math.round(input.protectedSavingsCents ?? 0));

  const liquidCashCents = accountBalances
    .filter((a) => a.inScope)
    .reduce((sum, a) => sum + a.balanceCents, 0);

  const offBudgetCashCents = accountBalances
    .filter((a) => !a.inScope)
    .reduce((sum, a) => sum + a.balanceCents, 0);

  const anchorDate = current.endDate;
  const mondayOffset = getMondayOffset(anchorDate);
  const weekStartDate = shiftLocalDateDays(anchorDate, -mondayOffset);

  let spentTodayCents = 0;
  const todayEntryIds: string[] = [];
  let spentThisWeekCents = 0;
  const weekEntryIds: string[] = [];

  for (const item of allEntries) {
    if (item.bucket !== 'expense' && item.bucket !== 'refund') continue;
    const d = item.entry.localDate;
    if (d === anchorDate) {
      spentTodayCents += item.moneyOutDeltaCents;
      todayEntryIds.push(item.entry.id);
    }
    if (d >= weekStartDate && d <= anchorDate) {
      spentThisWeekCents += item.moneyOutDeltaCents;
      weekEntryIds.push(item.entry.id);
    }
  }

  const expectedBills = recurring.items.filter((i) => i.status === 'expected');
  const upcomingBillsCents = isCurrentMonth
    ? expectedBills.reduce((sum, i) => sum + i.typicalAmountCents, 0)
    : 0;
  const upcomingBillsCount = isCurrentMonth ? expectedBills.length : 0;

  // Remaining days in month (inclusive of today when in current month)
  const remainingDaysInMonth = isCurrentMonth
    ? Math.max(1, current.daysInMonth - current.elapsedDays + 1)
    : 0;
  const remainingDaysAfterToday = isCurrentMonth
    ? Math.max(0, current.daysInMonth - current.elapsedDays)
    : 0;
  const remainingDaysInWeek = isCurrentMonth ? Math.max(1, 7 - mondayOffset) : 0;

  // Monthly cash-flow headroom after reserving unpaid recurring bills AND protected monthly savings.
  // Also capped by actual liquid cash minus reserves so we never recommend spending unavailable cash.
  const totalReserves = upcomingBillsCents + protectedSavingsCents;
  const cashflowRoom = current.moneyInCents - current.moneyOutCents - totalReserves;
  const liquidAfterReserves = liquidCashCents - totalReserves;
  const rawSafeRestOfMonth =
    current.moneyInCents > 0
      ? Math.min(cashflowRoom, liquidAfterReserves)
      : Math.max(0, liquidAfterReserves);
  const safeRestOfMonthCents = isCurrentMonth ? rawSafeRestOfMonth : current.netCashflowCents;

  const safeTodayCents =
    isCurrentMonth && safeRestOfMonthCents > 0
      ? Math.floor(safeRestOfMonthCents / remainingDaysInMonth)
      : 0;

  const daysLeftThisWeekInMonth = Math.min(remainingDaysInWeek, remainingDaysInMonth);
  const safeThisWeekCents =
    isCurrentMonth && safeRestOfMonthCents > 0
      ? Math.min(safeRestOfMonthCents, safeTodayCents * daysLeftThisWeekInMonth)
      : 0;

  // Smart EOM projection: actual spend + unpaid expected recurring + flexible daily burn * remaining days
  const paidRecurringCents = recurring.items
    .filter((i) => i.currentMonthCents !== null)
    .reduce((sum, i) => sum + (i.currentMonthCents ?? 0), 0);

  const flexibleSpentSoFar = Math.max(0, current.moneyOutCents - paidRecurringCents);
  const flexibleDailyAvg = Math.round(flexibleSpentSoFar / Math.max(1, current.elapsedDays));

  const projectedMonthOutCents = isCurrentMonth
    ? current.moneyOutCents + upcomingBillsCents + flexibleDailyAvg * remainingDaysAfterToday
    : current.moneyOutCents;
  const projectedMonthNetCents = current.moneyInCents - projectedMonthOutCents;

  let paceStatus: PaceStatus = 'calm';
  let paceStatusLabel = 'Calm pace';
  if (!isCurrentMonth) {
    paceStatus = current.netCashflowCents >= 0 ? 'calm' : 'tight';
    paceStatusLabel = current.netCashflowCents >= 0 ? 'Positive month' : 'Over inflows';
  } else if (safeRestOfMonthCents <= 0 || safeTodayCents < 1500) {
    paceStatus = 'tight';
    paceStatusLabel = safeRestOfMonthCents <= 0 ? 'At monthly limit' : 'Tight headroom';
  } else if (paceDeltaCents > 10000) {
    paceStatus = 'ahead';
    paceStatusLabel = 'Spending faster than last month';
  } else if (paceDeltaCents < -5000) {
    paceStatus = 'calm';
    paceStatusLabel = 'Calmer than last month';
  }

  return {
    liquidCashCents,
    offBudgetCashCents,
    spentTodayCents: Math.max(0, spentTodayCents),
    todayEntryIds,
    spentThisWeekCents: Math.max(0, spentThisWeekCents),
    weekStartDate,
    weekEndDate: anchorDate,
    weekEntryIds,
    upcomingBillsCents,
    upcomingBillsCount,
    protectedSavingsCents,
    safeRestOfMonthCents,
    safeThisWeekCents,
    safeTodayCents,
    remainingDaysInMonth,
    remainingDaysInWeek,
    projectedMonthOutCents,
    projectedMonthNetCents,
    paceStatus,
    paceStatusLabel,
    isCurrentMonth,
  };
}

/**
 * Computes a complete 12-month Year-in-Review summary for the selected year
 * strictly in integer EUR cents.
 */
export function computeYearReview(
  allEntries: ClassifiedEntry[],
  categories: Category[],
  selectedMonth: YearMonth,
  currentLocalDate: LocalDateString,
): YearReviewSummary {
  const { year } = parseYearMonth(selectedMonth);
  const yearPrefix = `${year}-`;
  const categoryById = new Map(categories.map((c) => [c.id, c]));

  const monthBuckets = new Map<
    YearMonth,
    { inCents: number; outCents: number; hasActivity: boolean }
  >();
  for (let m = 1; m <= 12; m += 1) {
    monthBuckets.set(formatYearMonth(year, m), { inCents: 0, outCents: 0, hasActivity: false });
  }

  let moneyInCents = 0;
  let moneyOutCents = 0;
  let crossScopeNetCents = 0;

  const catTotals = new Map<string, { cents: number; entryIds: string[] }>();
  const merchTotals = new Map<
    string,
    { name: string; cents: number; visits: number; entryIds: string[]; catCounts: Map<string, number> }
  >();

  for (const item of allEntries) {
    const { entry, bucket } = item;
    if (!entry.month.startsWith(yearPrefix)) continue;
    if (entry.localDate > currentLocalDate) continue;

    const mBucket = monthBuckets.get(entry.month);
    if (mBucket && (bucket === 'income' || bucket === 'expense' || bucket === 'refund')) {
      mBucket.inCents += item.moneyInDeltaCents;
      mBucket.outCents += item.moneyOutDeltaCents;
      mBucket.hasActivity = true;
    }

    moneyInCents += item.moneyInDeltaCents;
    moneyOutCents += item.moneyOutDeltaCents;
    crossScopeNetCents += item.crossScopeDeltaCents;

    if (bucket === 'expense' || bucket === 'refund') {
      const catKey = entry.categoryId ?? 'uncategorized';
      const cAcc = catTotals.get(catKey) ?? { cents: 0, entryIds: [] };
      cAcc.cents += item.moneyOutDeltaCents;
      cAcc.entryIds.push(entry.id);
      catTotals.set(catKey, cAcc);

      if (!entry.payeeMissing && entry.payee.trim()) {
        const mKey = entry.payee.trim().toLowerCase();
        const mAcc = merchTotals.get(mKey) ?? {
          name: entry.payee.trim(),
          cents: 0,
          visits: 0,
          entryIds: [] as string[],
          catCounts: new Map<string, number>(),
        };
        mAcc.cents += item.moneyOutDeltaCents;
        if (bucket === 'expense' && item.moneyOutDeltaCents > 0) mAcc.visits += 1;
        mAcc.entryIds.push(entry.id);
        mAcc.catCounts.set(entry.categoryName, (mAcc.catCounts.get(entry.categoryName) ?? 0) + 1);
        merchTotals.set(mKey, mAcc);
      }
    }
  }

  const monthlySeries: YearMonthSummaryPoint[] = [];
  for (let m = 1; m <= 12; m += 1) {
    const ym = formatYearMonth(year, m);
    const b = monthBuckets.get(ym)!;
    monthlySeries.push({
      month: ym,
      shortLabel: formatMonthShort(ym),
      fullLabel: formatMonthFull(ym),
      moneyInCents: b.inCents,
      moneyOutCents: b.outCents,
      netCashflowCents: b.inCents - b.outCents,
      hasActivity: b.hasActivity,
    });
  }

  const activeMonths = monthlySeries.filter((p) => p.hasActivity);
  const monthsActive = activeMonths.length;
  const netCashflowCents = moneyInCents - moneyOutCents;
  const savingsRatePct =
    moneyInCents > 0 ? Math.round((netCashflowCents / moneyInCents) * 100) : 0;
  const avgMonthlyOutCents =
    monthsActive > 0 ? Math.round(Math.max(0, moneyOutCents) / monthsActive) : 0;

  const positiveOut = Math.max(0, moneyOutCents);
  const topCategories: CategorySpendingRow[] = Array.from(catTotals.entries())
    .filter(([, v]) => v.cents > 0)
    .map(([catId, v]) => {
      const cat = catId === 'uncategorized' ? undefined : categoryById.get(catId);
      return {
        categoryId: catId,
        categoryName: cat?.name ?? 'Uncategorized',
        groupName: cat?.group ?? 'Other',
        currentCents: v.cents,
        previousCents: 0,
        deltaCents: 0,
        sharePct: positiveOut > 0 ? Math.round((v.cents / positiveOut) * 100) : 0,
        txCount: v.entryIds.length,
        entryIds: v.entryIds,
      };
    })
    .sort((a, b) => b.currentCents - a.currentCents)
    .slice(0, 8);

  const topMerchants: MerchantSpendingRow[] = Array.from(merchTotals.entries())
    .filter(([, v]) => v.cents > 0 && v.visits > 0)
    .map(([merchantKey, v]) => {
      let primaryCategory = 'General';
      let best = -1;
      for (const [cName, count] of v.catCounts.entries()) {
        if (count > best) {
          best = count;
          primaryCategory = cName;
        }
      }
      return {
        merchantKey,
        merchantName: v.name,
        primaryCategory,
        totalCents: v.cents,
        avgCents: Math.round(v.cents / v.visits),
        visitCount: v.visits,
        sharePct: positiveOut > 0 ? Math.round((v.cents / positiveOut) * 100) : 0,
        entryIds: v.entryIds,
      };
    })
    .sort((a, b) => b.totalCents - a.totalCents)
    .slice(0, 8);

  const bestNetMonth =
    activeMonths.length > 0
      ? [...activeMonths].sort((a, b) => b.netCashflowCents - a.netCashflowCents)[0] ?? null
      : null;

  const heaviestSpendMonth =
    activeMonths.length > 0
      ? [...activeMonths].sort((a, b) => b.moneyOutCents - a.moneyOutCents)[0] ?? null
      : null;

  return {
    year,
    monthsActive,
    moneyInCents,
    moneyOutCents,
    netCashflowCents,
    savingsRatePct,
    avgMonthlyOutCents,
    crossScopeNetCents,
    monthlySeries,
    topCategories,
    topMerchants,
    bestNetMonth,
    heaviestSpendMonth,
  };
}
