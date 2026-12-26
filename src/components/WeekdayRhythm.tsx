import { formatCents } from '../domain/format';
import type { WeekdayRhythmSummary, WeekdaySpendingRow } from '../domain/types';

interface WeekdayRhythmProps {
  rhythm: WeekdayRhythmSummary;
  onInspectWeekday: (row: WeekdaySpendingRow) => void;
}

export function WeekdayRhythm({ rhythm, onInspectWeekday }: WeekdayRhythmProps) {
  const maxCents = Math.max(1, ...rhythm.rows.map((r) => r.totalCents));

  return (
    <section className="panel glass-card" aria-labelledby="rhythm-heading">
      <div className="panel-header">
        <h2 id="rhythm-heading" className="panel-title">
          Spending rhythm
        </h2>
        <span className="panel-meta tabular">
          Weekends {rhythm.weekendSharePct}%
        </span>
      </div>

      {rhythm.peakDay ? (
        <p className="rhythm-summary">
          <strong>{rhythm.peakDay.fullLabel}s</strong> peak at{' '}
          <strong className="tabular sensitive-amount">
            {formatCents(rhythm.peakDay.totalCents)}
          </strong>{' '}
          ({rhythm.peakDay.sharePct}% of monthly spend). Tap any day to inspect.
        </p>
      ) : (
        <p className="rhythm-summary">No weekday spending pattern in this month yet.</p>
      )}

      <div className="rhythm-bars" role="group" aria-label="Spending by day of week">
        {rhythm.rows.map((row) => {
          const isPeak = rhythm.peakDay?.weekdayIndex === row.weekdayIndex;
          const scale =
            row.totalCents <= 0 ? 0 : Math.max(0.06, Math.min(1, row.totalCents / maxCents));

          return (
            <button
              key={row.shortLabel}
              type="button"
              className="rhythm-col"
              data-peak={isPeak ? 'true' : 'false'}
              data-weekend={row.isWeekend ? 'true' : 'false'}
              disabled={row.entryIds.length === 0}
              aria-label={`${row.fullLabel}: ${formatCents(row.totalCents)} across ${row.txCount} ${row.txCount === 1 ? 'purchase' : 'purchases'}`}
              onClick={() => onInspectWeekday(row)}
            >
              <span className="rhythm-bar-slot" aria-hidden="true">
                <span
                  className="rhythm-bar"
                  style={{ transform: `scaleY(${scale})` }}
                />
              </span>
              <span className="rhythm-day">{row.shortLabel}</span>
              <span className="rhythm-pct tabular">
                {row.totalCents > 0 ? `${row.sharePct}%` : '—'}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
