import { formatLocalDateShort, formatMonthFull } from '../domain/calendar';
import { formatCents } from '../domain/format';
import type { DailyPulseSummary, YearMonth } from '../domain/types';
import { ChevronRightIcon } from './Icons';
import { RollingAmount } from './RollingAmount';

interface SimpleViewProps {
  selectedMonth: YearMonth;
  pulse: DailyPulseSummary;
  monthOutCents: number;
  monthInCents: number;
  protectedSavingsCents: number;
  onChangeProtectedSavings: (cents: number) => void;
  onInspectToday: () => void;
  onInspectWeek: () => void;
  onInspectMonth: () => void;
  onOpenDashboard: () => void;
}

const SAVINGS_PRESETS = [0, 10000, 25000, 50000] as const;

export function SimpleView({
  selectedMonth,
  pulse,
  monthOutCents,
  monthInCents,
  protectedSavingsCents,
  onChangeProtectedSavings,
  onInspectToday,
  onInspectWeek,
  onInspectMonth,
  onOpenDashboard,
}: SimpleViewProps) {
  const safeTone = (cents: number) => (cents > 0 ? 'positive' : 'negative');

  // Subtle progress meters showing spent vs. total window budget (spent + remaining safe)
  const ratioFor = (spent: number, safe: number): number => {
    const total = spent + Math.max(0, safe);
    if (total <= 0) return spent > 0 ? 1 : 0;
    return Math.max(0, Math.min(1, spent / total));
  };

  const todayFill = ratioFor(pulse.spentTodayCents, pulse.safeTodayCents);
  const weekFill = ratioFor(pulse.spentThisWeekCents, pulse.safeThisWeekCents);
  const monthFill = ratioFor(monthOutCents, pulse.safeRestOfMonthCents);

  const stepSavings = (delta: number) => {
    const next = Math.max(0, Math.min(500000, protectedSavingsCents + delta));
    onChangeProtectedSavings(next);
  };

  return (
    <div className="simple-stage">
      {/* Calm Status & Liquid Cash Header */}
      <div className="simple-hero-bar">
        <div className="simple-liquid-wrap">
          <span className="simple-kicker">Liquid cash available</span>
          <div className="simple-liquid-row">
            <RollingAmount cents={pulse.liquidCashCents} className="simple-liquid-num" />
            <span className="pace-badge" data-status={pulse.paceStatus}>
              {pulse.paceStatusLabel}
            </span>
          </div>
          <p className="simple-meta-line">
            {pulse.isCurrentMonth ? (
              <>
                {pulse.upcomingBillsCount > 0 ? (
                  <span className="sensitive-amount">
                    Reserves {formatCents(pulse.upcomingBillsCents)} in {pulse.upcomingBillsCount}{' '}
                    expected {pulse.upcomingBillsCount === 1 ? 'bill' : 'bills'}
                  </span>
                ) : (
                  <span>No unpaid recurring bills expected</span>
                )}
                {protectedSavingsCents > 0 && (
                  <span className="sensitive-amount">
                    {' '}and {formatCents(protectedSavingsCents, { compact: true })} protected savings
                  </span>
                )}
              </>
            ) : (
              <span>
                Completed month summary for {formatMonthFull(selectedMonth)} (in{' '}
                <span className="sensitive-amount">{formatCents(monthInCents)}</span>)
              </span>
            )}
          </p>
        </div>
      </div>

      {/* Three Animated Safe-to-Spend Hero Cards */}
      <section className="simple-cards-grid" aria-label="How much you can spend">
        <button
          type="button"
          className="simple-card simple-card-primary glass-card"
          data-tone={safeTone(pulse.safeTodayCents)}
          onClick={onInspectToday}
          disabled={pulse.todayEntryIds.length === 0}
        >
          <div className="simple-card-top">
            <span className="simple-card-label">
              {pulse.isCurrentMonth ? 'Safe to spend today' : 'Final day'}
            </span>
            {pulse.todayEntryIds.length > 0 && (
              <span className="metric-chevron" aria-hidden="true">
                <ChevronRightIcon size={15} />
              </span>
            )}
          </div>

          <div className="simple-card-value">
            <RollingAmount
              cents={pulse.isCurrentMonth ? pulse.safeTodayCents : pulse.spentTodayCents}
              tone={pulse.isCurrentMonth ? safeTone(pulse.safeTodayCents) : undefined}
              className="simple-big-amount"
            />
          </div>

          <div className="simple-card-meter">
            <span className="simple-meter-track" aria-hidden="true">
              <span
                className="simple-meter-fill"
                style={{ transform: `scaleX(${todayFill})` }}
              />
            </span>
            <div className="simple-meter-labels tabular">
              <span className="sensitive-amount">
                Spent today {formatCents(pulse.spentTodayCents)}
              </span>
              <span>
                {pulse.todayEntryIds.length === 0
                  ? 'No-spend day'
                  : `${pulse.todayEntryIds.length} ${pulse.todayEntryIds.length === 1 ? 'buy' : 'buys'}`}
              </span>
            </div>
          </div>
        </button>

        <button
          type="button"
          className="simple-card glass-card"
          onClick={onInspectWeek}
          disabled={pulse.weekEntryIds.length === 0}
        >
          <div className="simple-card-top">
            <span className="simple-card-label">
              {pulse.isCurrentMonth ? 'Safe this week' : 'Final week spent'}
            </span>
            {pulse.weekEntryIds.length > 0 && (
              <span className="metric-chevron" aria-hidden="true">
                <ChevronRightIcon size={15} />
              </span>
            )}
          </div>

          <div className="simple-card-value">
            <RollingAmount
              cents={pulse.isCurrentMonth ? pulse.safeThisWeekCents : pulse.spentThisWeekCents}
              className="simple-big-amount"
            />
          </div>

          <div className="simple-card-meter">
            <span className="simple-meter-track" aria-hidden="true">
              <span
                className="simple-meter-fill"
                style={{ transform: `scaleX(${weekFill})` }}
              />
            </span>
            <div className="simple-meter-labels tabular">
              <span className="sensitive-amount">
                Spent {formatCents(pulse.spentThisWeekCents)}
              </span>
              <span>
                {formatLocalDateShort(pulse.weekStartDate)} – {formatLocalDateShort(pulse.weekEndDate)}
              </span>
            </div>
          </div>
        </button>

        <button
          type="button"
          className="simple-card glass-card"
          onClick={onInspectMonth}
        >
          <div className="simple-card-top">
            <span className="simple-card-label">
              {pulse.isCurrentMonth ? 'Safe rest of month' : 'Month net cash flow'}
            </span>
            <span className="metric-chevron" aria-hidden="true">
              <ChevronRightIcon size={15} />
            </span>
          </div>

          <div className="simple-card-value">
            <RollingAmount
              cents={pulse.safeRestOfMonthCents}
              signed={!pulse.isCurrentMonth}
              tone={!pulse.isCurrentMonth ? safeTone(pulse.safeRestOfMonthCents) : undefined}
              className="simple-big-amount"
            />
          </div>

          <div className="simple-card-meter">
            <span className="simple-meter-track" aria-hidden="true">
              <span
                className="simple-meter-fill"
                style={{ transform: `scaleX(${monthFill})` }}
              />
            </span>
            <div className="simple-meter-labels tabular">
              <span className="sensitive-amount">
                Spent {formatCents(monthOutCents)}
              </span>
              <span className="sensitive-amount">
                {pulse.isCurrentMonth
                  ? `EOM net ${formatCents(pulse.projectedMonthNetCents, { signed: true, compact: true })}`
                  : `${formatMonthFull(selectedMonth)}`}
              </span>
            </div>
          </div>
        </button>
      </section>

      {/* Protected Monthly Savings Target (Live Rolling Recalculation) */}
      {pulse.isCurrentMonth && (
        <section className="savings-goal-bar glass-card" aria-label="Protected monthly savings goal">
          <div className="savings-goal-text">
            <span className="savings-goal-title">Protect monthly savings</span>
            <span className="savings-goal-sub">
              Set aside before calculating safe-to-spend (stored locally)
            </span>
          </div>

          <div className="savings-goal-controls">
            <div className="savings-presets" role="group" aria-label="Savings presets">
              {SAVINGS_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className="savings-preset-btn tabular"
                  data-active={protectedSavingsCents === preset ? 'true' : 'false'}
                  onClick={() => onChangeProtectedSavings(preset)}
                >
                  {formatCents(preset, { compact: true })}
                </button>
              ))}
            </div>

            <div className="savings-stepper" role="group" aria-label="Adjust savings by €50">
              <button
                type="button"
                className="stepper-btn"
                aria-label="Decrease protected savings by €50"
                disabled={protectedSavingsCents <= 0}
                onClick={() => stepSavings(-5000)}
              >
                −
              </button>
              <span className="stepper-val tabular sensitive-amount">
                {formatCents(protectedSavingsCents, { compact: true })}
              </span>
              <button
                type="button"
                className="stepper-btn"
                aria-label="Increase protected savings by €50"
                onClick={() => stepSavings(5000)}
              >
                +
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Expand CTA */}
      <div className="simple-expand-wrap">
        <button
          type="button"
          className="expand-dashboard-btn glass-capsule"
          onClick={onOpenDashboard}
        >
          <span>Open full dashboard</span>
          <ChevronRightIcon size={15} />
        </button>
      </div>
    </div>
  );
}
