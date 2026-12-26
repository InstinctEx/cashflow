import { useEffect, useRef, useState } from 'react';
import { formatCents } from '../domain/format';
import type { SixMonthPoint, YearMonth } from '../domain/types';

interface SixMonthChartProps {
  points: SixMonthPoint[];
  selectedMonth: YearMonth;
  onSelectMonth: (month: YearMonth) => void;
}

export function SixMonthChart({ points, selectedMonth, onSelectMonth }: SixMonthChartProps) {
  const [hoveredMonth, setHoveredMonth] = useState<YearMonth | null>(null);
  const colRefs = useRef<Array<HTMLButtonElement | null>>([]);

  // Clear any pointer hover preview whenever the active month changes
  useEffect(() => {
    setHoveredMonth(null);
  }, [selectedMonth]);

  const maxRaw = Math.max(
    100000,
    ...points.flatMap((p) => [Math.max(0, p.moneyInCents), Math.max(0, p.moneyOutCents)]),
  );

  // Clean €1,000 axis ceiling (or €500 when totals are smaller) for effortless scanning
  const stepCents = maxRaw > 200000 ? 100000 : 50000;
  const maxAxisCents = Math.ceil(maxRaw / stepCents) * stepCents;
  const yTicks = [maxAxisCents, Math.round(maxAxisCents / 2), 0];

  const hoveredPoint = hoveredMonth
    ? points.find((p) => p.month === hoveredMonth && p.month !== selectedMonth) ?? null
    : null;

  const barScale = (cents: number): number => {
    if (cents <= 0) return 0;
    const ratio = Math.min(1, cents / maxAxisCents);
    return Math.max(0.025, Math.round(ratio * 1000) / 1000);
  };

  const handleColKeyDown = (index: number, e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const delta = e.key === 'ArrowRight' ? 1 : -1;
      const nextIdx = Math.max(0, Math.min(points.length - 1, index + delta));
      colRefs.current[nextIdx]?.focus();
    }
  };

  return (
    <section className="panel glass-card" aria-labelledby="chart-heading">
      <div className="panel-header">
        <h2 id="chart-heading" className="panel-title">
          Six-month cash flow
        </h2>
        <div className="chart-legend" aria-label="Chart legend">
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

      {/* Show compact month peek only when inspecting another month; stay calm at rest */}
      <div className="chart-peek-bar">
        {hoveredPoint ? (
          <>
            <span className="chart-peek-month">
              {hoveredPoint.fullLabel}
              {hoveredPoint.isCurrentMonth ? ' (MTD)' : ''}
            </span>
            <div className="chart-peek-values tabular sensitive-amount">
              <span>
                In <strong>{formatCents(hoveredPoint.moneyInCents)}</strong>
              </span>
              <span>
                Out <strong>{formatCents(hoveredPoint.moneyOutCents)}</strong>
              </span>
              <span>
                Net <strong>{formatCents(hoveredPoint.netCashflowCents, { signed: true })}</strong>
              </span>
            </div>
          </>
        ) : (
          <span>Select any month to inspect its cash flow</span>
        )}
      </div>

      <div
        className="chart-stage"
        role="group"
        aria-roledescription="interactive bar chart"
        aria-label="Six-month income versus expenses. Select a month to inspect its totals."
        onPointerLeave={() => setHoveredMonth(null)}
      >
        {/* Crisp HTML Y-axis ticks (never shrink on mobile) */}
        <div className="chart-y-axis tabular" aria-hidden="true">
          {yTicks.map((tick) => (
            <span key={tick}>{formatCents(tick, { compact: true })}</span>
          ))}
        </div>

        {/* Plot grid + planted top-rounded bars */}
        <div className="chart-plot-area">
          <div className="chart-grid-lines" aria-hidden="true">
            <div className="chart-grid-line" />
            <div className="chart-grid-line" />
            <div className="chart-grid-line" />
          </div>

          <div className="chart-columns">
            {points.map((point, index) => {
              const isActive =
                hoveredMonth === point.month || (hoveredMonth === null && point.isSelected);
              return (
                <button
                  key={point.month}
                  ref={(el) => {
                    colRefs.current[index] = el;
                  }}
                  type="button"
                  className="chart-col-btn"
                  data-selected={point.isSelected ? 'true' : 'false'}
                  data-active={isActive ? 'true' : 'false'}
                  aria-pressed={point.isSelected}
                  aria-label={`${point.fullLabel}${point.isCurrentMonth ? ' (month to date)' : ''}: Money in ${formatCents(point.moneyInCents)}, Money out ${formatCents(point.moneyOutCents)}, Net ${formatCents(point.netCashflowCents, { signed: true })}`}
                  onPointerEnter={(e) => {
                    if (e.pointerType === 'mouse') setHoveredMonth(point.month);
                  }}
                  onFocus={() => setHoveredMonth(point.month)}
                  onBlur={() => setHoveredMonth(null)}
                  onClick={() => onSelectMonth(point.month)}
                  onKeyDown={(e) => handleColKeyDown(index, e)}
                >
                  <span className="chart-bar-pair" aria-hidden="true">
                    <span
                      className="chart-bar chart-bar-in"
                      style={{ transform: `scaleY(${barScale(point.moneyInCents)})` }}
                    />
                    <span
                      className="chart-bar chart-bar-out"
                      style={{ transform: `scaleY(${barScale(point.moneyOutCents)})` }}
                    />
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Crisp HTML X-axis month buttons */}
        <div className="chart-x-labels">
          {points.map((point) => (
            <button
              key={`${point.month}-label`}
              type="button"
              className="chart-x-btn"
              tabIndex={-1}
              data-selected={point.isSelected ? 'true' : 'false'}
              onClick={() => onSelectMonth(point.month)}
              aria-hidden="true"
            >
              <span>{point.shortLabel}</span>
              {point.isCurrentMonth && <span className="chart-mtd-badge">MTD</span>}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
