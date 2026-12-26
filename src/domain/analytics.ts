import { parseYearMonth, shiftYearMonth } from './calendar';
import type {
  Account,
  AccountBalanceSummary,
  Category,
  CategorySpendingRow,
  ClassifiedEntry,
  CumulativePacePoint,
  GroupSpendingRow,
  MerchantSpendingRow,
  PeriodTotals,
  RecurringBillItem,
  RecurringStatus,
  RecurringSummary,
  SmallLeaksSummary,
  SpendingPaceSummary,
  WeekdayRhythmSummary,
  WeekdaySpendingRow,
  YearMonth,
} from './types';

export const SMALL_LEAK_THRESHOLD_CENTS = 2000; // €20.00

export interface SpendingAnalytics {
  categoryBreakdown: CategorySpendingRow[];
  groupBreakdown: GroupSpendingRow[];
  topMerchants: MerchantSpendingRow[];
  smallLeaks: SmallLeaksSummary;
  accountBalances: AccountBalanceSummary[];
  spendingPace: SpendingPaceSummary;
  weekdayRhythm: WeekdayRhythmSummary;
  recurring: RecurringSummary;
}

const WEEKDAY_META: Array<{ short: string; full: string; isWeekend: boolean }> = [
  { short: 'Mon', full: 'Monday', isWeekend: false },
  { short: 'Tue', full: 'Tuesday', isWeekend: false },
  { short: 'Wed', full: 'Wednesday', isWeekend: false },
  { short: 'Thu', full: 'Thursday', isWeekend: false },
  { short: 'Fri', full: 'Friday', isWeekend: false },
  { short: 'Sat', full: 'Saturday', isWeekend: true },
  { short: 'Sun', full: 'Sunday', isWeekend: true },
];

/** Returns 0 (Mon) .. 6 (Sun) for a canonical YYYY-MM-DD local date */
function getMondayBasedWeekday(localDate: string): number {
  const y = Number(localDate.slice(0, 4));
  const m = Number(localDate.slice(5, 7));
  const d = Number(localDate.slice(8, 10));
  const jsDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun..6=Sat
  return (jsDay + 6) % 7;
}

/**
 * Computes running integer-cent balances per account up through `endDate` (inclusive),
 * including opening balances and transfers (since account balance = exact sum of all movements).
 */
export function computeAccountBalances(
  accounts: Account[],
  allEntries: ClassifiedEntry[],
  selectedMonth: YearMonth,
  endDate: string,
): AccountBalanceSummary[] {
  const balanceByAcc = new Map<string, number>();
  const monthDeltaByAcc = new Map<string, number>();
  const monthEntriesByAcc = new Map<string, string[]>();

  for (const item of allEntries) {
    const { entry } = item;
    if (entry.localDate > endDate) continue;

    balanceByAcc.set(entry.accountId, (balanceByAcc.get(entry.accountId) ?? 0) + entry.amountCents);

    if (entry.month === selectedMonth) {
      monthDeltaByAcc.set(
        entry.accountId,
        (monthDeltaByAcc.get(entry.accountId) ?? 0) + entry.amountCents,
      );
      const list = monthEntriesByAcc.get(entry.accountId) ?? [];
      list.push(entry.id);
      monthEntriesByAcc.set(entry.accountId, list);
    }
  }

  return accounts
    .filter((acc) => !acc.closed || (balanceByAcc.get(acc.id) ?? 0) !== 0)
    .map((acc) => ({
      accountId: acc.id,
      accountName: acc.name,
      accountType: acc.type,
      inScope: acc.inScope,
      closed: Boolean(acc.closed),
      balanceCents: balanceByAcc.get(acc.id) ?? 0,
      monthNetDeltaCents: monthDeltaByAcc.get(acc.id) ?? 0,
      monthEntryIds: monthEntriesByAcc.get(acc.id) ?? [],
    }))
    .sort((a, b) => {
      if (a.inScope !== b.inScope) return a.inScope ? -1 : 1;
      return b.balanceCents - a.balanceCents;
    });
}

/**
 * Computes cumulative day-by-day spending velocity for the selected month vs.
 * the full previous month, plus daily burn rate and no-spend day count.
 */
export function computeSpendingPace(
  current: PeriodTotals,
  previousFullMonthEntries: ClassifiedEntry[],
  previousMonth: YearMonth,
): SpendingPaceSummary {
  const { year: prevY, month: prevM } = parseYearMonth(previousMonth);
  const prevDaysInMonth = new Date(Date.UTC(prevY, prevM, 0)).getUTCDate();
  const maxAxisDays = Math.max(current.daysInMonth, prevDaysInMonth);

  const curDaily = new Array<number>(current.daysInMonth + 1).fill(0);
  const curHasExpenseDay = new Array<boolean>(current.daysInMonth + 1).fill(false);

  for (const item of current.entries) {
    if (item.bucket !== 'expense' && item.bucket !== 'refund') continue;
    const d = item.entry.dayOfMonth;
    if (d >= 1 && d <= current.elapsedDays) {
      curDaily[d] = (curDaily[d] ?? 0) + item.moneyOutDeltaCents;
      if (item.bucket === 'expense' && item.moneyOutDeltaCents > 0) {
        curHasExpenseDay[d] = true;
      }
    }
  }

  const prevDaily = new Array<number>(prevDaysInMonth + 1).fill(0);
  for (const item of previousFullMonthEntries) {
    if (item.entry.month !== previousMonth) continue;
    if (item.bucket !== 'expense' && item.bucket !== 'refund') continue;
    const d = item.entry.dayOfMonth;
    if (d >= 1 && d <= prevDaysInMonth) {
      prevDaily[d] = (prevDaily[d] ?? 0) + item.moneyOutDeltaCents;
    }
  }

  const points: CumulativePacePoint[] = [];
  let runningCur = 0;
  let runningPrev = 0;
  let prevAtElapsed = 0;
  let noSpendDays = 0;

  for (let day = 1; day <= maxAxisDays; day += 1) {
    if (day <= prevDaysInMonth) {
      runningPrev += prevDaily[day] ?? 0;
    }
    if (day <= current.elapsedDays) {
      runningCur += curDaily[day] ?? 0;
      if (!curHasExpenseDay[day]) {
        noSpendDays += 1;
      }
      if (day === current.elapsedDays) {
        prevAtElapsed = runningPrev;
      }
    }

    if (day <= current.daysInMonth) {
      points.push({
        day,
        currentCumulativeCents: day <= current.elapsedDays ? Math.max(0, runningCur) : null,
        previousCumulativeCents: Math.max(0, runningPrev),
      });
    }
  }

  const elapsed = Math.max(1, current.elapsedDays);
  const prevElapsed = Math.max(1, Math.min(current.elapsedDays, prevDaysInMonth));

  return {
    daysInMonth: current.daysInMonth,
    elapsedDays: current.elapsedDays,
    dailyAverageCents: Math.round(Math.max(0, current.moneyOutCents) / elapsed),
    previousDailyAverageCents: Math.round(Math.max(0, prevAtElapsed) / prevElapsed),
    noSpendDays,
    paceDeltaCents: runningCur - prevAtElapsed,
    points,
  };
}

/**
 * Computes Monday–Sunday behavioral spending distribution for the selected month.
 */
export function computeWeekdayRhythm(current: PeriodTotals): WeekdayRhythmSummary {
  const buckets = WEEKDAY_META.map((meta, idx) => ({
    weekdayIndex: idx,
    shortLabel: meta.short,
    fullLabel: meta.full,
    totalCents: 0,
    txCount: 0,
    sharePct: 0,
    isWeekend: meta.isWeekend,
    entryIds: [] as string[],
  }));

  for (const item of current.entries) {
    if (item.bucket !== 'expense' && item.bucket !== 'refund') continue;
    const idx = getMondayBasedWeekday(item.entry.localDate);
    const bucket = buckets[idx]!;
    bucket.totalCents += item.moneyOutDeltaCents;
    if (item.bucket === 'expense' && item.moneyOutDeltaCents > 0) {
      bucket.txCount += 1;
    }
    bucket.entryIds.push(item.entry.id);
  }

  const positiveSum = buckets.reduce((sum, b) => sum + Math.max(0, b.totalCents), 0);
  let weekendCents = 0;

  const rows: WeekdaySpendingRow[] = buckets.map((b) => {
    const cleanCents = Math.max(0, b.totalCents);
    if (b.isWeekend) weekendCents += cleanCents;
    return {
      ...b,
      totalCents: cleanCents,
      sharePct: positiveSum > 0 ? Math.round((cleanCents / positiveSum) * 100) : 0,
    };
  });

  const sortedByTotal = [...rows].sort((a, b) => b.totalCents - a.totalCents);
  const peakDay = sortedByTotal[0] && sortedByTotal[0].totalCents > 0 ? sortedByTotal[0] : null;

  return {
    rows,
    peakDay,
    weekendSharePct: positiveSum > 0 ? Math.round((weekendCents / positiveSum) * 100) : 0,
  };
}

/**
 * Automatically detects recurring monthly bills & subscriptions across the last 5 months
 * (merchants with explicit recurringKey OR consistent <= 1-per-month charges in >= 2 of the last 4 months
 * whose amounts stay within ±35% of median).
 */
export function computeRecurringRadar(
  allEntries: ClassifiedEntry[],
  selectedMonth: YearMonth,
): RecurringSummary {
  const lookbackMonths = new Set<YearMonth>([
    selectedMonth,
    shiftYearMonth(selectedMonth, -1),
    shiftYearMonth(selectedMonth, -2),
    shiftYearMonth(selectedMonth, -3),
    shiftYearMonth(selectedMonth, -4),
  ]);
  const recentPriorMonths = new Set<YearMonth>([
    shiftYearMonth(selectedMonth, -1),
    shiftYearMonth(selectedMonth, -2),
    shiftYearMonth(selectedMonth, -3),
  ]);

  interface PayeeHistory {
    key: string;
    payee: string;
    categoryName: string;
    hasExplicitRecurringKey: boolean;
    byMonth: Map<YearMonth, ClassifiedEntry[]>;
  }

  const historyMap = new Map<string, PayeeHistory>();

  for (const item of allEntries) {
    if (item.bucket !== 'expense' || item.moneyOutDeltaCents <= 0) continue;
    if (!lookbackMonths.has(item.entry.month)) continue;
    if (item.entry.payeeMissing) continue;

    const rawPayee = item.entry.payee.trim();
    if (!rawPayee) continue;
    const key = item.entry.recurringKey ?? rawPayee.toLowerCase();

    const existing = historyMap.get(key) ?? {
      key,
      payee: rawPayee,
      categoryName: item.entry.categoryName,
      hasExplicitRecurringKey: Boolean(item.entry.recurringKey),
      byMonth: new Map(),
    };

    if (item.entry.recurringKey) existing.hasExplicitRecurringKey = true;
    const monthList = existing.byMonth.get(item.entry.month) ?? [];
    monthList.push(item);
    existing.byMonth.set(item.entry.month, monthList);
    historyMap.set(key, existing);
  }

  const items: RecurringBillItem[] = [];

  for (const hist of historyMap.values()) {
    const distinctMonths = hist.byMonth.size;
    if (distinctMonths < 2) continue;

    // Filter out high-frequency shopping/grocery spots (> 2 charges in a single month)
    const maxChargesInOneMonth = Math.max(
      ...Array.from(hist.byMonth.values()).map((list) => list.length),
    );
    if (!hist.hasExplicitRecurringKey && maxChargesInOneMonth > 1) continue;

    const monthlyTotals = Array.from(hist.byMonth.entries()).map(([ym, list]) => ({
      ym,
      totalCents: list.reduce((s, e) => s + e.moneyOutDeltaCents, 0),
      day: list[0]!.entry.dayOfMonth,
      ids: list.map((e) => e.entry.id),
    }));

    // Require amount stability unless explicitly flagged as recurring
    const priorTotals = monthlyTotals
      .filter((m) => m.ym !== selectedMonth)
      .map((m) => m.totalCents)
      .sort((a, b) => a - b);

    const allSorted = monthlyTotals.map((m) => m.totalCents).sort((a, b) => a - b);
    const medianCents =
      priorTotals.length > 0
        ? priorTotals[Math.floor(priorTotals.length / 2)]!
        : allSorted[Math.floor(allSorted.length / 2)]!;

    if (medianCents <= 0) continue;

    if (!hist.hasExplicitRecurringKey) {
      // Auto-detected recurring bills must have tight amount stability (±18% of median)
      // so variable groceries/delivery don't crowd out real fixed subscriptions
      const stableMonths = monthlyTotals.filter(
        (m) => Math.abs(m.totalCents - medianCents) / medianCents <= 0.18,
      ).length;
      if (stableMonths < 2) continue;
    }

    // Must have appeared in selectedMonth OR in the most recent 2 prior months to still be active
    const currentRecord = monthlyTotals.find((m) => m.ym === selectedMonth) ?? null;
    const seenRecently = monthlyTotals.some((m) => recentPriorMonths.has(m.ym));
    if (!currentRecord && !seenRecently) continue;

    const currentMonthCents = currentRecord ? currentRecord.totalCents : null;
    const deltaFromTypicalCents =
      currentMonthCents !== null ? currentMonthCents - medianCents : 0;

    let status: RecurringStatus;
    if (currentMonthCents === null) {
      status = 'expected';
    } else if (deltaFromTypicalCents >= 300 && deltaFromTypicalCents / medianCents >= 0.1) {
      status = 'increased';
    } else {
      status = 'paid';
    }

    const avgDay = Math.round(
      monthlyTotals.reduce((s, m) => s + m.day, 0) / monthlyTotals.length,
    );
    const basisCents = currentMonthCents ?? medianCents;

    items.push({
      key: hist.key,
      payee: hist.payee,
      categoryName: hist.categoryName,
      typicalAmountCents: medianCents,
      currentMonthCents,
      deltaFromTypicalCents,
      annualizedCents: basisCents * 12,
      typicalDayOfMonth: avgDay,
      monthsSeen: distinctMonths,
      status,
      historyEntryIds: monthlyTotals
        .sort((a, b) => (a.ym < b.ym ? 1 : -1))
        .flatMap((m) => m.ids),
    });
  }

  items.sort((a, b) => {
    // Surface increased bills near the top alongside largest fixed bills
    if (a.status === 'increased' && b.status !== 'increased') return -1;
    if (b.status === 'increased' && a.status !== 'increased') return 1;
    const aAmt = a.currentMonthCents ?? a.typicalAmountCents;
    const bAmt = b.currentMonthCents ?? b.typicalAmountCents;
    return bAmt - aAmt;
  });

  const visibleItems = items.slice(0, 10);
  const monthlyTotalCents = visibleItems.reduce(
    (sum, item) => sum + (item.currentMonthCents ?? item.typicalAmountCents),
    0,
  );

  return {
    monthlyTotalCents,
    annualizedTotalCents: monthlyTotalCents * 12,
    paidCount: visibleItems.filter((i) => i.status === 'paid' || i.status === 'increased').length,
    expectedCount: visibleItems.filter((i) => i.status === 'expected').length,
    items: visibleItems,
  };
}

/**
 * Computes all deterministic, integer-cent spending breakdowns and smart modules.
 */
export function computeSpendingAnalytics(
  current: PeriodTotals,
  previous: PeriodTotals,
  categories: Category[],
  accounts: Account[],
  allEntries: ClassifiedEntry[],
): SpendingAnalytics {
  const categoryById = new Map(categories.map((c) => [c.id, c]));
  const spendEntries = current.entries.filter(
    (item) => item.bucket === 'expense' || item.bucket === 'refund',
  );

  // 1. Category breakdown
  const catEntryMap = new Map<string, string[]>();
  for (const item of spendEntries) {
    const key = item.entry.categoryId ?? 'uncategorized';
    const list = catEntryMap.get(key) ?? [];
    list.push(item.entry.id);
    catEntryMap.set(key, list);
  }

  const positiveTotalOut = Math.max(0, current.moneyOutCents);
  const categoryBreakdown: CategorySpendingRow[] = [];

  for (const [catId, netCents] of Object.entries(current.categoryTotalsCents)) {
    if (netCents <= 0) continue;
    const cat = catId === 'uncategorized' ? undefined : categoryById.get(catId);
    const prevCents = Math.max(0, previous.categoryTotalsCents[catId] ?? 0);
    const entryIds = catEntryMap.get(catId) ?? [];

    categoryBreakdown.push({
      categoryId: catId,
      categoryName: cat?.name ?? 'Uncategorized',
      groupName: cat?.group ?? 'Other',
      currentCents: netCents,
      previousCents: prevCents,
      deltaCents: netCents - prevCents,
      sharePct: positiveTotalOut > 0 ? Math.round((netCents / positiveTotalOut) * 100) : 0,
      txCount: entryIds.length,
      entryIds,
    });
  }

  categoryBreakdown.sort((a, b) =>
    b.currentCents !== a.currentCents
      ? b.currentCents - a.currentCents
      : a.categoryName.localeCompare(b.categoryName),
  );

  // 2. Category group breakdown
  const groupAcc = new Map<string, { cents: number; entryIds: string[] }>();
  for (const row of categoryBreakdown) {
    const existing = groupAcc.get(row.groupName) ?? { cents: 0, entryIds: [] };
    existing.cents += row.currentCents;
    existing.entryIds.push(...row.entryIds);
    groupAcc.set(row.groupName, existing);
  }

  const groupTotalCents = Array.from(groupAcc.values()).reduce((sum, g) => sum + g.cents, 0);
  const groupBreakdown: GroupSpendingRow[] = Array.from(groupAcc.entries())
    .map(([groupName, data]) => ({
      groupName,
      currentCents: data.cents,
      sharePct: groupTotalCents > 0 ? Math.round((data.cents / groupTotalCents) * 100) : 0,
      entryIds: data.entryIds,
    }))
    .sort((a, b) => b.currentCents - a.currentCents);

  // 3. Top merchants
  const merchantAcc = new Map<
    string,
    {
      name: string;
      netCents: number;
      expenseCount: number;
      entryIds: string[];
      catCounts: Map<string, number>;
    }
  >();

  for (const item of spendEntries) {
    if (item.entry.payeeMissing) continue;

    const rawName = item.entry.payee.trim();
    if (!rawName) continue;
    const key = rawName.toLowerCase();

    const acc = merchantAcc.get(key) ?? {
      name: rawName,
      netCents: 0,
      expenseCount: 0,
      entryIds: [],
      catCounts: new Map<string, number>(),
    };

    acc.netCents += item.moneyOutDeltaCents;
    if (item.bucket === 'expense' && item.moneyOutDeltaCents > 0) {
      acc.expenseCount += 1;
    }
    acc.entryIds.push(item.entry.id);
    acc.catCounts.set(
      item.entry.categoryName,
      (acc.catCounts.get(item.entry.categoryName) ?? 0) + 1,
    );
    merchantAcc.set(key, acc);
  }

  const topMerchants: MerchantSpendingRow[] = Array.from(merchantAcc.entries())
    .filter(([, data]) => data.netCents > 0 && data.expenseCount > 0)
    .map(([merchantKey, data]) => {
      let primaryCategory = 'General';
      let bestCount = -1;
      for (const [catName, count] of data.catCounts.entries()) {
        if (count > bestCount) {
          bestCount = count;
          primaryCategory = catName;
        }
      }

      return {
        merchantKey,
        merchantName: data.name,
        primaryCategory,
        totalCents: data.netCents,
        avgCents: Math.round(data.netCents / data.expenseCount),
        visitCount: data.expenseCount,
        sharePct: positiveTotalOut > 0 ? Math.round((data.netCents / positiveTotalOut) * 100) : 0,
        entryIds: data.entryIds,
      };
    })
    .sort((a, b) =>
      b.totalCents !== a.totalCents
        ? b.totalCents - a.totalCents
        : b.visitCount - a.visitCount,
    )
    .slice(0, 6);

  // 4. Quiet small-purchase leaks (<= €20)
  const smallEntries = current.entries.filter(
    (item) =>
      item.bucket === 'expense' &&
      item.moneyOutDeltaCents > 0 &&
      item.moneyOutDeltaCents <= SMALL_LEAK_THRESHOLD_CENTS,
  );
  const smallTotalCents = smallEntries.reduce((sum, item) => sum + item.moneyOutDeltaCents, 0);

  const smallLeaks: SmallLeaksSummary = {
    thresholdCents: SMALL_LEAK_THRESHOLD_CENTS,
    totalCents: smallTotalCents,
    count: smallEntries.length,
    sharePct: positiveTotalOut > 0 ? Math.round((smallTotalCents / positiveTotalOut) * 100) : 0,
    entryIds: smallEntries.map((e) => e.entry.id),
  };

  // 5. Account balances, Cumulative spending pace, Weekday rhythm, Recurring radar
  const accountBalances = computeAccountBalances(
    accounts,
    allEntries,
    current.month,
    current.endDate,
  );
  const spendingPace = computeSpendingPace(current, allEntries, previous.month);
  const weekdayRhythm = computeWeekdayRhythm(current);
  const recurring = computeRecurringRadar(allEntries, current.month);

  return {
    categoryBreakdown,
    groupBreakdown,
    topMerchants,
    smallLeaks,
    accountBalances,
    spendingPace,
    weekdayRhythm,
    recurring,
  };
}
