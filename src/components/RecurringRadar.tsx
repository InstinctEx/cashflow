import { formatCents } from '../domain/format';
import type { RecurringBillItem, RecurringSummary } from '../domain/types';
import { ChevronRightIcon } from './Icons';

interface RecurringRadarProps {
  recurring: RecurringSummary;
  onInspectRecurring: (item: RecurringBillItem) => void;
}

function formatOrdinal(day: number): string {
  const mod100 = day % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${day}th`;
  const mod10 = day % 10;
  if (mod10 === 1) return `${day}st`;
  if (mod10 === 2) return `${day}nd`;
  if (mod10 === 3) return `${day}rd`;
  return `${day}th`;
}

export function RecurringRadar({ recurring, onInspectRecurring }: RecurringRadarProps) {
  if (recurring.items.length === 0) return null;

  return (
    <section className="panel glass-card" aria-labelledby="recurring-heading">
      <div className="panel-header">
        <div>
          <h2 id="recurring-heading" className="panel-title">
            Recurring &amp; subscriptions
          </h2>
          <p className="panel-meta">
            {recurring.paidCount} paid this month
            {recurring.expectedCount > 0 ? `, ${recurring.expectedCount} expected` : ''}
          </p>
        </div>

        <div className="recurring-totals tabular">
          <span className="recurring-monthly sensitive-amount">
            {formatCents(recurring.monthlyTotalCents)}/mo
          </span>
          <span className="recurring-annual sensitive-amount">
            {formatCents(recurring.annualizedTotalCents, { compact: true })}/yr
          </span>
        </div>
      </div>

      <div className="recurring-grid">
        {recurring.items.map((item) => {
          const displayCents = item.currentMonthCents ?? item.typicalAmountCents;
          const badgeTone =
            item.status === 'increased'
              ? 'attention'
              : item.status === 'paid'
                ? 'positive'
                : 'neutral';
          const badgeLabel =
            item.status === 'increased'
              ? `${formatCents(item.deltaFromTypicalCents, { signed: true, compact: true })}`
              : item.status === 'paid'
                ? 'Paid'
                : `~${formatOrdinal(item.typicalDayOfMonth)}`;

          return (
            <button
              key={item.key}
              type="button"
              className="recurring-tile"
              onClick={() => onInspectRecurring(item)}
            >
              <div className="recurring-tile-main">
                <div className="recurring-tile-top">
                  <span className="recurring-payee">{item.payee}</span>
                  <span className="insight-badge tabular" data-tone={badgeTone}>
                    {badgeLabel}
                  </span>
                </div>
                <span className="recurring-sub">
                  <span>{item.categoryName}</span>
                  <span className="sensitive-amount tabular">
                    {formatCents(item.annualizedCents, { compact: true })}/yr
                  </span>
                </span>
              </div>
              <div className="recurring-tile-right tabular">
                <span className="recurring-amount sensitive-amount">
                  {formatCents(displayCents)}
                </span>
                <ChevronRightIcon size={14} />
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
