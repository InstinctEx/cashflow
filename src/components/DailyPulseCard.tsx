import { useState } from 'react';
import { formatLocalDateShort } from '../domain/calendar';
import { formatCents } from '../domain/format';
import type { DailyPulseSummary } from '../domain/types';
import { ChevronRightIcon } from './Icons';
import { RollingAmount } from './RollingAmount';

interface DailyPulseCardProps {
  pulse: DailyPulseSummary;
  monthOutCents: number;
  onInspectToday: () => void;
  onInspectWeek: () => void;
  onInspectMonth: () => void;
}

type SafeHorizon = 'today' | 'week' | 'month';

export function DailyPulseCard({
  pulse,
  monthOutCents,
  onInspectToday,
  onInspectWeek,
  onInspectMonth,
}: DailyPulseCardProps) {
  const [horizon, setHorizon] = useState<SafeHorizon>('today');

  const safeCents =
    horizon === 'today'
      ? pulse.safeTodayCents
      : horizon === 'week'
        ? pulse.safeThisWeekCents
        : pulse.safeRestOfMonthCents;

  const horizonNote =
    horizon === 'today'
      ? `Across ${pulse.remainingDaysInMonth} remaining ${pulse.remainingDaysInMonth === 1 ? 'day' : 'days'} this month`
      : horizon === 'week'
        ? `For the ${pulse.remainingDaysInWeek} remaining ${pulse.remainingDaysInWeek === 1 ? 'day' : 'days'} this week`
        : pulse.upcomingBillsCount > 0
          ? `After reserving ${formatCents(pulse.upcomingBillsCents)} in ${pulse.upcomingBillsCount} expected ${pulse.upcomingBillsCount === 1 ? 'bill' : 'bills'}`
          : 'No unpaid recurring bills expected this month';

  return (
    <section className="pulse-card glass-card" aria-label="Daily financial pulse">
      <div className="pulse-left">
        <div className="pulse-block">
          <span className="pulse-label">Liquid cash</span>
          <p className="pulse-big-num">
            <RollingAmount cents={pulse.liquidCashCents} />
          </p>
          {pulse.offBudgetCashCents !== 0 && (
            <span className="pulse-sub tabular sensitive-amount">
              Plus {formatCents(pulse.offBudgetCashCents)} off-budget
            </span>
          )}
        </div>

        {pulse.isCurrentMonth && (
          <div className="pulse-safe-block">
            <div className="pulse-safe-top">
              <span className="pulse-label">Safe to spend</span>
              <div className="horizon-pills" role="group" aria-label="Safe to spend timeframe">
                {(['today', 'week', 'month'] as const).map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    className="horizon-pill"
                    data-active={horizon === opt ? 'true' : 'false'}
                    onClick={() => setHorizon(opt)}
                  >
                    {opt === 'today' ? 'Today' : opt === 'week' ? 'Week' : 'Month'}
                  </button>
                ))}
              </div>
            </div>

            <p className="pulse-safe-num">
              <RollingAmount
                cents={safeCents}
                tone={safeCents > 0 ? 'positive' : 'negative'}
              />
            </p>
            <span className="pulse-sub sensitive-amount">
              {horizonNote}
              {pulse.projectedMonthNetCents !== 0
                ? ` — projected month-end net ${formatCents(pulse.projectedMonthNetCents, { signed: true, compact: true })}`
                : ''}
            </span>
          </div>
        )}
      </div>

      <div className="pulse-spent-grid" aria-label="Spending by timeframe">
        <button
          type="button"
          className="pulse-spent-tile"
          disabled={pulse.todayEntryIds.length === 0}
          onClick={onInspectToday}
        >
          <div className="pulse-spent-top">
            <span className="pulse-spent-label">
              {pulse.isCurrentMonth ? 'Spent today' : formatLocalDateShort(pulse.weekEndDate)}
            </span>
            {pulse.todayEntryIds.length > 0 && <ChevronRightIcon size={13} />}
          </div>
          <strong className="pulse-spent-val tabular sensitive-amount">
            {formatCents(pulse.spentTodayCents)}
          </strong>
          <span className="pulse-spent-meta">
            {pulse.todayEntryIds.length === 0
              ? 'No-spend day'
              : `${pulse.todayEntryIds.length} ${pulse.todayEntryIds.length === 1 ? 'entry' : 'entries'}`}
          </span>
        </button>

        <button
          type="button"
          className="pulse-spent-tile"
          disabled={pulse.weekEntryIds.length === 0}
          onClick={onInspectWeek}
        >
          <div className="pulse-spent-top">
            <span className="pulse-spent-label">
              {pulse.isCurrentMonth ? 'This week' : 'Final week'}
            </span>
            {pulse.weekEntryIds.length > 0 && <ChevronRightIcon size={13} />}
          </div>
          <strong className="pulse-spent-val tabular sensitive-amount">
            {formatCents(pulse.spentThisWeekCents)}
          </strong>
          <span className="pulse-spent-meta">
            {formatLocalDateShort(pulse.weekStartDate)} – {formatLocalDateShort(pulse.weekEndDate)}
          </span>
        </button>

        <button
          type="button"
          className="pulse-spent-tile"
          onClick={onInspectMonth}
        >
          <div className="pulse-spent-top">
            <span className="pulse-spent-label">This month</span>
            <ChevronRightIcon size={13} />
          </div>
          <strong className="pulse-spent-val tabular sensitive-amount">
            {formatCents(monthOutCents)}
          </strong>
          <span className="pulse-spent-meta sensitive-amount">
            {pulse.isCurrentMonth
              ? `Proj. ${formatCents(pulse.projectedMonthOutCents, { compact: true })}`
              : 'Completed month'}
          </span>
        </button>
      </div>
    </section>
  );
}
