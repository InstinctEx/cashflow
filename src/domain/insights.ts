import { formatMonthShort, shiftYearMonth } from './calendar';
import { formatCents } from './format';
import type {
  Category,
  ClassifiedEntry,
  InsightItem,
  MerchantSpendingRow,
  PeriodTotals,
  SmallLeaksSummary,
} from './types';

interface InsightInput {
  current: PeriodTotals;
  previous: PeriodTotals;
  allEntries: ClassifiedEntry[];
  categories: Category[];
  isPartialMtd: boolean;
  topMerchants?: MerchantSpendingRow[];
  smallLeaks?: SmallLeaksSummary;
}

const MAX_INSIGHTS = 2;

/**
 * Deterministic, integer-cent insight generator.
 * Produces at most two actionable "Worth a look" cards, each backed by
 * concrete supporting transaction IDs for instant drill-down.
 */
export function generateInsights(input: InsightInput): InsightItem[] {
  const { current, previous, allEntries, categories, isPartialMtd, topMerchants, smallLeaks } = input;
  const categoryById = new Map(categories.map((c) => [c.id, c]));
  const candidates: InsightItem[] = [];

  const prevLabel = isPartialMtd
    ? `${formatMonthShort(previous.month)} 1–${previous.elapsedDays}`
    : formatMonthShort(previous.month);

  // 1. Category spend jump (MTD-aligned)
  const categoryDeltas: Array<{
    catId: string;
    catName: string;
    currentCents: number;
    prevCents: number;
    deltaCents: number;
    pctIncrease: number;
  }> = [];

  for (const [catId, currentCents] of Object.entries(current.categoryTotalsCents)) {
    if (catId === 'uncategorized') continue;
    if (currentCents <= 0) continue;
    const prevCents = previous.categoryTotalsCents[catId] ?? 0;
    const deltaCents = currentCents - prevCents;

    // Require material absolute increase (>= €40) and meaningful relative jump (>= 20%)
    if (deltaCents >= 4000 && prevCents > 0) {
      const pctIncrease = Math.round((deltaCents / prevCents) * 100);
      if (pctIncrease >= 20) {
        categoryDeltas.push({
          catId,
          catName: categoryById.get(catId)?.name ?? 'Other',
          currentCents,
          prevCents,
          deltaCents,
          pctIncrease,
        });
      }
    }
  }

  categoryDeltas.sort((a, b) => b.deltaCents - a.deltaCents);
  const topJump = categoryDeltas[0];

  if (topJump) {
    const supporting = current.entries
      .filter(
        (item) =>
          (item.bucket === 'expense' || item.bucket === 'refund') &&
          item.entry.categoryId === topJump.catId,
      )
      .map((item) => item.entry.id);

    candidates.push({
      id: `insight-cat-jump-${current.month}-${topJump.catId}`,
      title: `${topJump.catName} is running higher`,
      reason: `${formatCents(topJump.deltaCents)} more than ${prevLabel} (${formatCents(topJump.currentCents)} vs. ${formatCents(topJump.prevCents)}).`,
      detailSummary: `All ${supporting.length} ${topJump.catName.toLowerCase()} transactions in ${formatMonthShort(current.month)} contributing to this ${topJump.pctIncrease}% increase.`,
      metricBadge: `+${topJump.pctIncrease}%`,
      tone: 'attention',
      supportingEntryIds: supporting,
      score: topJump.deltaCents + topJump.pctIncrease * 100,
    });
  }

  // 2. Recurring charge increase or annual renewal spike
  const priorMonths = new Set([
    shiftYearMonth(current.month, -1),
    shiftYearMonth(current.month, -2),
    shiftYearMonth(current.month, -3),
  ]);

  const recurringCurrent = current.entries.filter(
    (item) => item.bucket === 'expense' && Boolean(item.entry.recurringKey),
  );

  for (const item of recurringCurrent) {
    const key = item.entry.recurringKey!;
    const priorAmounts = allEntries
      .filter(
        (other) =>
          other.bucket === 'expense' &&
          other.entry.recurringKey === key &&
          priorMonths.has(other.entry.month),
      )
      .map((other) => other.moneyOutDeltaCents);

    if (priorAmounts.length >= 2) {
      const avgPrior = Math.round(priorAmounts.reduce((sum, v) => sum + v, 0) / priorAmounts.length);
      const diff = item.moneyOutDeltaCents - avgPrior;
      if (diff >= 500 && diff / avgPrior >= 0.15) {
        const priorSupporting = allEntries
          .filter(
            (other) =>
              other.bucket === 'expense' &&
              other.entry.recurringKey === key &&
              priorMonths.has(other.entry.month),
          )
          .slice(0, 2)
          .map((other) => other.entry.id);

        candidates.push({
          id: `insight-recurring-${current.month}-${key}`,
          title: `${item.entry.payee} bill stepped up`,
          reason: `Charged ${formatCents(item.moneyOutDeltaCents)} vs. your ${formatCents(avgPrior)} prior average, up ${formatCents(diff)}.`,
          detailSummary: `Current bill and recent history for ${item.entry.payee}.`,
          metricBadge: `+${formatCents(diff, { compact: true })}`,
          tone: 'attention',
          supportingEntryIds: [item.entry.id, ...priorSupporting],
          score: diff * 4 + 6000,
        });
      }
    }
  }

  // 3. Large one-off expense (>= €150 and >= 18% of non-housing spending)
  const nonHousingOut = current.entries
    .filter(
      (item) =>
        item.bucket === 'expense' &&
        item.entry.categoryId !== 'cat-housing',
    )
    .reduce((sum, item) => sum + item.moneyOutDeltaCents, 0);

  if (nonHousingOut > 0) {
    const largestNonHousing = current.entries
      .filter(
        (item) =>
          item.bucket === 'expense' &&
          item.entry.categoryId !== 'cat-housing' &&
          !item.entry.recurringKey,
      )
      .sort((a, b) => b.moneyOutDeltaCents - a.moneyOutDeltaCents)[0];

    if (
      largestNonHousing &&
      largestNonHousing.moneyOutDeltaCents >= 15000 &&
      largestNonHousing.moneyOutDeltaCents / nonHousingOut >= 0.18
    ) {
      const sharePct = Math.round((largestNonHousing.moneyOutDeltaCents / nonHousingOut) * 100);
      const alreadyCoveredByTopJump =
        topJump && largestNonHousing.entry.categoryId === topJump.catId;

      if (!alreadyCoveredByTopJump) {
        candidates.push({
          id: `insight-oneoff-${largestNonHousing.entry.id}`,
          title: `Large one-off at ${largestNonHousing.entry.payee}`,
          reason: `${formatCents(largestNonHousing.moneyOutDeltaCents)} makes up ${sharePct}% of your non-housing outflow this month.`,
          detailSummary: `Single transaction in ${largestNonHousing.entry.categoryName} accounting for ${sharePct}% of discretionary spending.`,
          metricBadge: `${sharePct}% share`,
          tone: 'neutral',
          supportingEntryIds: [largestNonHousing.entry.id],
          score: largestNonHousing.moneyOutDeltaCents,
        });
      }
    }
  }

  // 4. Repeat spending habit / frequent merchant leak (>= 4 visits and >= €40)
  const frequentMerchant = (topMerchants ?? []).find(
    (m) => m.visitCount >= 4 && m.totalCents >= 4000,
  );
  if (frequentMerchant) {
    candidates.push({
      id: `insight-repeat-${current.month}-${frequentMerchant.merchantKey}`,
      title: `Frequent visits at ${frequentMerchant.merchantName}`,
      reason: `${frequentMerchant.visitCount} charges averaging ${formatCents(frequentMerchant.avgCents)} added up to ${formatCents(frequentMerchant.totalCents)}.`,
      detailSummary: `All ${frequentMerchant.visitCount} transactions at ${frequentMerchant.merchantName} in ${formatMonthShort(current.month)}.`,
      metricBadge: `${frequentMerchant.visitCount}× visits`,
      tone: 'attention',
      supportingEntryIds: frequentMerchant.entryIds,
      score: frequentMerchant.totalCents + frequentMerchant.visitCount * 400,
    });
  }

  // 5. Small-purchase leaks quietly adding up (>= 6 small buys under €20 totaling >= €60 and >= 15% of spend)
  if (
    smallLeaks &&
    smallLeaks.count >= 6 &&
    smallLeaks.totalCents >= 6000 &&
    smallLeaks.sharePct >= 15
  ) {
    candidates.push({
      id: `insight-small-leaks-${current.month}`,
      title: `Small buys under €20 added up`,
      reason: `${smallLeaks.count} purchases under €20 totaled ${formatCents(smallLeaks.totalCents)} (${smallLeaks.sharePct}% of Money out).`,
      detailSummary: `All ${smallLeaks.count} individual expenses of €20 or less in ${formatMonthShort(current.month)}.`,
      metricBadge: `${smallLeaks.sharePct}% share`,
      tone: 'neutral',
      supportingEntryIds: smallLeaks.entryIds,
      score: smallLeaks.totalCents + 2000,
    });
  }

  // 6. Meaningful refund netted against spending
  if (current.refundsCents >= 3000) {
    const refundEntries = current.entries.filter((item) => item.bucket === 'refund');
    candidates.push({
      id: `insight-refunds-${current.month}`,
      title: `Refunds trimmed spending by ${formatCents(current.refundsCents)}`,
      reason: `Netted directly against Money Out so your income total isn’t artificially inflated.`,
      detailSummary: `Refund credits applied against expense categories in ${formatMonthShort(current.month)}.`,
      metricBadge: `−${formatCents(current.refundsCents, { compact: true })}`,
      tone: 'positive',
      supportingEntryIds: refundEntries.map((r) => r.entry.id),
      score: current.refundsCents + 2500,
    });
  }

  // 5. Net cash flow pace ahead of last month (constructive fallback)
  const netImprovement = current.netCashflowCents - previous.netCashflowCents;
  if (netImprovement >= 15000) {
    const incomeEntries = current.entries
      .filter((item) => item.bucket === 'income')
      .map((item) => item.entry.id);

    candidates.push({
      id: `insight-net-ahead-${current.month}`,
      title: `Net cash flow is ahead of ${prevLabel}`,
      reason: `You’ve retained ${formatCents(netImprovement)} more than at the same point last month.`,
      detailSummary: `Income inflows helping keep net cash flow ahead of ${prevLabel}.`,
      metricBadge: `+${formatCents(netImprovement, { compact: true })}`,
      tone: 'positive',
      supportingEntryIds: incomeEntries,
      score: Math.round(netImprovement * 0.4),
    });
  }

  // Sort deterministically by score desc, then id asc, and return at most 2
  return candidates
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.id.localeCompare(b.id)))
    .slice(0, MAX_INSIGHTS);
}
