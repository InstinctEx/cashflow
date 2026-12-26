import { useState } from 'react';
import { formatCents } from '../domain/format';
import type { CategorySpendingRow, GroupSpendingRow } from '../domain/types';
import { ChevronRightIcon } from './Icons';

interface SpendingBreakdownProps {
  categories: CategorySpendingRow[];
  groups: GroupSpendingRow[];
  onInspectCategory: (row: CategorySpendingRow) => void;
  onInspectGroup: (group: GroupSpendingRow) => void;
}

const DEFAULT_VISIBLE = 6;

export function SpendingBreakdown({
  categories,
  groups,
  onInspectCategory,
  onInspectGroup,
}: SpendingBreakdownProps) {
  const [expanded, setExpanded] = useState(false);

  const visibleCategories = expanded ? categories : categories.slice(0, DEFAULT_VISIBLE);
  const maxCents = categories[0]?.currentCents ?? 1;

  return (
    <section className="panel glass-card" aria-labelledby="where-money-goes-heading">
      <div className="panel-header">
        <h2 id="where-money-goes-heading" className="panel-title">
          Where your money goes
        </h2>
        {categories.length > 0 && (
          <span className="panel-meta tabular">{categories.length} categories</span>
        )}
      </div>

      {groups.length > 1 && (
        <div className="group-mix" aria-label="Spending by category group">
          <div className="group-bar-track" aria-hidden="true">
            {groups.slice(0, 5).map((group, idx) => (
              <span
                key={group.groupName}
                className="group-bar-seg"
                data-group-idx={idx}
                style={{ flexGrow: Math.max(1, group.currentCents) }}
              />
            ))}
          </div>
          <div className="group-pills">
            {groups.slice(0, 5).map((group, idx) => (
              <button
                key={group.groupName}
                type="button"
                className="group-pill"
                onClick={() => onInspectGroup(group)}
              >
                <span className="group-dot" data-group-idx={idx} aria-hidden="true" />
                <span>{group.groupName}</span>
                <span className="group-pill-pct tabular">{group.sharePct}%</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {visibleCategories.length > 0 ? (
        <div className="breakdown-list">
          {visibleCategories.map((row) => {
            const fillRatio = Math.max(0.04, Math.min(1, row.currentCents / maxCents));
            const hasPrev = row.previousCents > 0;
            const deltaUp = row.deltaCents > 0;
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
                    <span className="breakdown-meta">
                      {row.txCount} {row.txCount === 1 ? 'entry' : 'entries'}
                    </span>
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
                  {hasPrev && row.deltaCents !== 0 && (
                    <span
                      className="breakdown-delta tabular sensitive-amount"
                      data-tone={deltaUp ? 'warn' : 'good'}
                    >
                      {formatCents(row.deltaCents, { signed: true, compact: true })}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <p className="empty-insights">No spending recorded in this month yet.</p>
      )}

      {categories.length > DEFAULT_VISIBLE && (
        <button
          type="button"
          className="expand-list-btn"
          onClick={() => setExpanded((prev) => !prev)}
        >
          {expanded
            ? 'Show fewer categories'
            : `Show all ${categories.length} categories`}
        </button>
      )}
    </section>
  );
}
