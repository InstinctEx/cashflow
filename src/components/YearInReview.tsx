import { formatCents, splitCentsDisplay } from '../domain/format';
import type {
  CategorySpendingRow,
  MerchantSpendingRow,
  YearMonth,
  YearReviewSummary,
} from '../domain/types';
import { ChevronRightIcon } from './Icons';

interface YearInReviewProps {
  yearReview: YearReviewSummary;
  onJumpToMonth: (month: YearMonth) => void;
  onInspectCategory: (row: CategorySpendingRow) => void;
  onInspectMerchant: (row: MerchantSpendingRow) => void;
}

export function YearInReview({
  yearReview,
  onJumpToMonth,
  onInspectCategory,
  onInspectMerchant,
}: YearInReviewProps) {
  const netDisplay = splitCentsDisplay(yearReview.netCashflowCents, { signed: true });
  const inDisplay = splitCentsDisplay(yearReview.moneyInCents);
  const outDisplay = splitCentsDisplay(yearReview.moneyOutCents);
  const netTone = yearReview.netCashflowCents >= 0 ? 'positive' : 'negative';

  const maxMonthly = Math.max(
    100000,
    ...yearReview.monthlySeries.flatMap((p) => [
      Math.max(0, p.moneyInCents),
      Math.max(0, p.moneyOutCents),
    ]),
  );
  const ceiling = Math.ceil(maxMonthly / 100000) * 100000;
  const maxCatCents = yearReview.topCategories[0]?.currentCents ?? 1;

  const barScale = (cents: number) => {
    if (cents <= 0) return 0;
    return Math.max(0.03, Math.min(1, cents / ceiling));
  };

  return (
    <div className="year-review-stack">
      {/* Annual Hero Trio */}
      <section className="metrics-grid" aria-label={`${yearReview.year} annual summary`}>
        <div className="metric-card metric-card-hero glass-card" data-tone={netTone}>
          <div className="metric-card-header">
            <span className="metric-label">{yearReview.year} net saved</span>
            <span className="delta-pill tabular" data-tone={yearReview.savingsRatePct >= 0 ? 'good' : 'warn'}>
              {yearReview.savingsRatePct}% savings rate
            </span>
          </div>
          <p className="metric-value tabular sensitive-amount" data-tone={netTone}>
            {netDisplay.major}
            <span className="metric-cents">{netDisplay.minor}</span>
          </p>
          <span className="metric-subnote">
            Across {yearReview.monthsActive} active {yearReview.monthsActive === 1 ? 'month' : 'months'} in {yearReview.year}
          </span>
        </div>

        <div className="metric-card glass-card">
          <div className="metric-card-header">
            <span className="metric-label">Annual money in</span>
          </div>
          <p className="metric-value tabular sensitive-amount">
            {inDisplay.major}
            <span className="metric-cents">{inDisplay.minor}</span>
          </p>
          {yearReview.bestNetMonth && (
            <span className="metric-subnote sensitive-amount">
              Best month: {yearReview.bestNetMonth.shortLabel} ({formatCents(yearReview.bestNetMonth.netCashflowCents, { signed: true, compact: true })})
            </span>
          )}
        </div>

        <div className="metric-card glass-card">
          <div className="metric-card-header">
            <span className="metric-label">Annual money out</span>
          </div>
          <p className="metric-value tabular sensitive-amount">
            {outDisplay.major}
            <span className="metric-cents">{outDisplay.minor}</span>
          </p>
          <span className="metric-subnote tabular sensitive-amount">
            Avg {formatCents(yearReview.avgMonthlyOutCents)}/mo
            {yearReview.heaviestSpendMonth
              ? ` · Peak ${yearReview.heaviestSpendMonth.shortLabel}`
              : ''}
          </span>
        </div>
      </section>

      {/* Full 12-Month Chart */}
      <section className="panel glass-card" aria-labelledby="year-chart-heading">
        <div className="panel-header">
          <h2 id="year-chart-heading" className="panel-title">
            {yearReview.year} month by month
          </h2>
          <div className="chart-legend">
            <span className="legend-item">
              <span className="legend-swatch legend-swatch-in" />
              Money in
            </span>
            <span className="legend-item">
              <span className="legend-swatch legend-swatch-out" />
              Money out
            </span>
          </div>
        </div>

        <div className="year-chart-grid" role="group" aria-label={`12-month cash flow for ${yearReview.year}`}>
          {yearReview.monthlySeries.map((pt) => (
            <button
              key={pt.month}
              type="button"
              className="year-col-btn"
              disabled={!pt.hasActivity}
              aria-label={`${pt.fullLabel}: In ${formatCents(pt.moneyInCents)}, Out ${formatCents(pt.moneyOutCents)}`}
              onClick={() => onJumpToMonth(pt.month)}
            >
              <span className="year-bar-pair" aria-hidden="true">
                <span
                  className="chart-bar chart-bar-in year-bar"
                  style={{ transform: `scaleY(${barScale(pt.moneyInCents)})` }}
                />
                <span
                  className="chart-bar chart-bar-out year-bar"
                  style={{ transform: `scaleY(${barScale(pt.moneyOutCents)})` }}
                />
              </span>
              <span className="year-col-label">{pt.shortLabel}</span>
            </button>
          ))}
        </div>
      </section>

      {/* Annual Top Categories & Top Merchants */}
      <div className="breakdown-grid">
        <section className="panel glass-card" aria-labelledby="year-cats-heading">
          <div className="panel-header">
            <h2 id="year-cats-heading" className="panel-title">
              Biggest categories in {yearReview.year}
            </h2>
          </div>
          <div className="breakdown-list">
            {yearReview.topCategories.map((row) => {
              const fillRatio = Math.max(0.04, Math.min(1, row.currentCents / maxCatCents));
              return (
                <button
                  key={row.categoryId}
                  type="button"
                  className="breakdown-row"
                  onClick={() => onInspectCategory(row)}
                >
                  <div className="breakdown-top">
                    <div className="breakdown-name-wrap">
                      <span className="breakdown-name">{row.categoryName}</span>
                      <span className="breakdown-meta">{row.txCount} entries</span>
                    </div>
                    <div className="breakdown-right tabular">
                      <span className="breakdown-amount sensitive-amount">
                        {formatCents(row.currentCents)}
                      </span>
                      <span className="breakdown-share">{row.sharePct}%</span>
                      <ChevronRightIcon size={14} />
                    </div>
                  </div>
                  <div className="breakdown-bar-row">
                    <span className="breakdown-track" aria-hidden="true">
                      <span
                        className="breakdown-fill"
                        style={{ transform: `scaleX(${fillRatio})` }}
                      />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <section className="panel glass-card" aria-labelledby="year-merchants-heading">
          <div className="panel-header">
            <h2 id="year-merchants-heading" className="panel-title">
              Top spots in {yearReview.year}
            </h2>
          </div>
          <div className="merchant-list">
            {yearReview.topMerchants.map((m) => (
              <button
                key={m.merchantKey}
                type="button"
                className="merchant-row"
                onClick={() => onInspectMerchant(m)}
              >
                <div className="merchant-main">
                  <span className="merchant-name">{m.merchantName}</span>
                  <span className="merchant-sub">
                    <span>{m.primaryCategory}</span>
                    <span className="sensitive-amount tabular">
                      {m.visitCount}× (avg {formatCents(m.avgCents)})
                    </span>
                  </span>
                </div>
                <div className="merchant-right tabular">
                  <span className="merchant-amount sensitive-amount">
                    {formatCents(m.totalCents)}
                  </span>
                  <ChevronRightIcon size={14} />
                </div>
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
