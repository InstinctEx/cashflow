import { useRef, useState } from 'react';
import { formatMonthShort } from '../domain/calendar';
import { formatCents } from '../domain/format';
import type { SpendingPaceSummary, YearMonth } from '../domain/types';

interface SpendingPaceChartProps {
  pace: SpendingPaceSummary;
  selectedMonth: YearMonth;
  previousMonth: YearMonth;
}

const SVG_W = 520;
const SVG_H = 152;
const PAD_Y = 10;

export function SpendingPaceChart({
  pace,
  selectedMonth,
  previousMonth,
}: SpendingPaceChartProps) {
  const [scrubIndex, setScrubIndex] = useState<number | null>(null);
  const svgColRef = useRef<HTMLDivElement>(null);

  const maxVal = Math.max(
    50000,
    ...pace.points.flatMap((p) => [
      p.currentCumulativeCents ?? 0,
      p.previousCumulativeCents,
    ]),
  );
  const step = maxVal > 200000 ? 100000 : 50000;
  const ceiling = Math.ceil(maxVal / step) * step;

  const totalDays = Math.max(2, pace.points.length);
  const xForIndex = (idx: number) => (idx / (totalDays - 1)) * SVG_W;
  const yForCents = (cents: number) => {
    const ratio = Math.max(0, Math.min(1, cents / ceiling));
    return SVG_H - PAD_Y - ratio * (SVG_H - PAD_Y * 2);
  };

  const prevCoords = pace.points.map((p, i) => ({
    x: xForIndex(i),
    y: yForCents(p.previousCumulativeCents),
  }));

  const curPoints = pace.points
    .map((p, i) => ({
      day: p.day,
      val: p.currentCumulativeCents,
      x: xForIndex(i),
      y: p.currentCumulativeCents !== null ? yForCents(p.currentCumulativeCents) : 0,
    }))
    .filter((p): p is { day: number; val: number; x: number; y: number } => p.val !== null);

  const buildPath = (pts: Array<{ x: number; y: number }>) => {
    if (pts.length === 0) return '';
    return pts
      .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
      .join(' ');
  };

  const prevLinePath = buildPath(prevCoords);
  const curLinePath = buildPath(curPoints);
  const lastCur = curPoints[curPoints.length - 1];
  const curAreaPath =
    curPoints.length > 0 && lastCur
      ? `${curLinePath} L ${lastCur.x.toFixed(1)} ${SVG_H} L ${curPoints[0]!.x.toFixed(1)} ${SVG_H} Z`
      : '';

  const isHigherPace = pace.paceDeltaCents > 0;
  const gradId = isHigherPace ? 'pace-grad-warn' : 'pace-grad-good';
  const strokeVar = isHigherPace ? 'var(--accent-expense-bar)' : 'var(--accent-income-bar)';

  const curMonthName = formatMonthShort(selectedMonth);
  const prevMonthName = formatMonthShort(previousMonth);

  const updateScrubFromClientX = (clientX: number) => {
    const el = svgColRef.current;
    if (!el || pace.points.length === 0) return;
    const rect = el.getBoundingClientRect();
    const rel = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const idx = Math.round(rel * (pace.points.length - 1));
    setScrubIndex(idx);
  };

  const scrubbedPoint =
    scrubIndex !== null ? pace.points[scrubIndex] ?? null : null;
  const scrubX = scrubIndex !== null ? xForIndex(scrubIndex) : 0;
  const scrubCurY =
    scrubbedPoint && scrubbedPoint.currentCumulativeCents !== null
      ? yForCents(scrubbedPoint.currentCumulativeCents)
      : null;
  const scrubPrevY = scrubbedPoint ? yForCents(scrubbedPoint.previousCumulativeCents) : null;

  return (
    <section className="panel glass-card" aria-labelledby="pace-heading">
      <div className="panel-header">
        <h2 id="pace-heading" className="panel-title">
          Spending pace
        </h2>
        <div className="chart-legend">
          <span className="legend-item">
            <span className="legend-line" style={{ background: strokeVar }} aria-hidden="true" />
            {curMonthName}
          </span>
          <span className="legend-item">
            <span className="legend-line legend-line-dashed" aria-hidden="true" />
            {prevMonthName}
          </span>
        </div>
      </div>

      {/* Live Day Scrubbing Readout or Default 3-Stat Strip */}
      {scrubbedPoint ? (
        <div className="pace-scrub-readout tabular">
          <span className="pace-scrub-day">Day {scrubbedPoint.day}</span>
          <div className="pace-scrub-vals sensitive-amount">
            {scrubbedPoint.currentCumulativeCents !== null && (
              <span>
                {curMonthName}{' '}
                <strong>{formatCents(scrubbedPoint.currentCumulativeCents)}</strong>
              </span>
            )}
            <span>
              {prevMonthName}{' '}
              <strong>{formatCents(scrubbedPoint.previousCumulativeCents)}</strong>
            </span>
            {scrubbedPoint.currentCumulativeCents !== null && (
              <span
                className="pace-scrub-diff"
                data-tone={
                  scrubbedPoint.currentCumulativeCents > scrubbedPoint.previousCumulativeCents
                    ? 'warn'
                    : 'good'
                }
              >
                {formatCents(
                  scrubbedPoint.currentCumulativeCents - scrubbedPoint.previousCumulativeCents,
                  { signed: true, compact: true },
                )}
              </span>
            )}
          </div>
        </div>
      ) : (
        <div className="pace-stats tabular">
          <div className="pace-stat">
            <span className="pace-stat-label">Daily burn</span>
            <strong className="pace-stat-val sensitive-amount">
              {formatCents(pace.dailyAverageCents)}/day
            </strong>
          </div>
          <div className="pace-stat">
            <span className="pace-stat-label">Vs. {prevMonthName} pace</span>
            <strong
              className="pace-stat-val sensitive-amount"
              data-tone={isHigherPace ? 'warn' : 'good'}
            >
              {formatCents(pace.paceDeltaCents, { signed: true, compact: true })}
            </strong>
          </div>
          <div className="pace-stat">
            <span className="pace-stat-label">No-spend days</span>
            <strong className="pace-stat-val">
              {pace.noSpendDays} of {pace.elapsedDays}
            </strong>
          </div>
        </div>
      )}

      <div className="pace-chart-stage">
        <div className="pace-y-axis tabular" aria-hidden="true">
          <span>{formatCents(ceiling, { compact: true })}</span>
          <span>{formatCents(Math.round(ceiling / 2), { compact: true })}</span>
          <span>{formatCents(0, { compact: true })}</span>
        </div>

        <div
          ref={svgColRef}
          className="pace-svg-col pace-scrub-surface"
          onPointerMove={(e) => {
            if (e.pointerType === 'mouse' || e.buttons > 0) {
              updateScrubFromClientX(e.clientX);
            }
          }}
          onPointerDown={(e) => {
            updateScrubFromClientX(e.clientX);
          }}
          onPointerLeave={() => setScrubIndex(null)}
          onPointerCancel={() => setScrubIndex(null)}
        >
          <svg
            className="pace-svg"
            viewBox={`0 0 ${SVG_W} ${SVG_H}`}
            preserveAspectRatio="none"
            role="img"
            aria-label={`Cumulative spending curve for ${curMonthName} compared to ${prevMonthName}. Move pointer horizontally to inspect any day.`}
          >
            <defs>
              <linearGradient id="pace-grad-warn" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--accent-expense-bar)" stopOpacity="0.28" />
                <stop offset="100%" stopColor="var(--accent-expense-bar)" stopOpacity="0.01" />
              </linearGradient>
              <linearGradient id="pace-grad-good" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--accent-income-bar)" stopOpacity="0.28" />
                <stop offset="100%" stopColor="var(--accent-income-bar)" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            <line x1="0" x2={SVG_W} y1={PAD_Y} y2={PAD_Y} stroke="var(--chart-grid)" strokeDasharray="3 4" />
            <line x1="0" x2={SVG_W} y1={SVG_H / 2} y2={SVG_H / 2} stroke="var(--chart-grid)" strokeDasharray="3 4" />
            <line x1="0" x2={SVG_W} y1={SVG_H - PAD_Y} y2={SVG_H - PAD_Y} stroke="var(--chart-grid)" />

            {prevLinePath && (
              <path
                d={prevLinePath}
                fill="none"
                stroke="var(--ink-tertiary)"
                strokeOpacity="0.55"
                strokeWidth="2"
                strokeDasharray="5 5"
                vectorEffect="non-scaling-stroke"
              />
            )}

            {curAreaPath && <path d={curAreaPath} fill={`url(#${gradId})`} />}
            {curLinePath && (
              <path
                d={curLinePath}
                fill="none"
                stroke={strokeVar}
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            )}

            {/* Interactive Day Scrubber Hairline */}
            {scrubbedPoint && (
              <line
                x1={scrubX}
                x2={scrubX}
                y1={PAD_Y}
                y2={SVG_H - PAD_Y}
                stroke="var(--ink-secondary)"
                strokeOpacity="0.45"
                strokeWidth="1.5"
                vectorEffect="non-scaling-stroke"
              />
            )}
          </svg>

          {/* Crisp non-distorted dot markers positioned via percentage so dots stay circular */}
          {scrubbedPoint && scrubPrevY !== null && (
            <span
              className="pace-dot pace-dot-prev"
              style={{
                left: `${(scrubX / SVG_W) * 100}%`,
                top: `${(scrubPrevY / SVG_H) * 152}px`,
              }}
              aria-hidden="true"
            />
          )}
          {scrubbedPoint && scrubCurY !== null && (
            <span
              className="pace-dot pace-dot-cur"
              style={{
                left: `${(scrubX / SVG_W) * 100}%`,
                top: `${(scrubCurY / SVG_H) * 152}px`,
                background: strokeVar,
              }}
              aria-hidden="true"
            />
          )}

          <div className="pace-x-axis tabular" aria-hidden="true">
            <span>Day 1</span>
            <span>Day {Math.round(pace.daysInMonth / 2)}</span>
            <span>Day {pace.daysInMonth}</span>
          </div>
        </div>
      </div>
    </section>
  );
}
