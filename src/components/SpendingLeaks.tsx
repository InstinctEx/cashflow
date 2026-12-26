import { formatCents } from '../domain/format';
import type { MerchantSpendingRow, SmallLeaksSummary } from '../domain/types';
import { ChevronRightIcon } from './Icons';

interface SpendingLeaksProps {
  merchants: MerchantSpendingRow[];
  smallLeaks: SmallLeaksSummary;
  onInspectMerchant: (merchant: MerchantSpendingRow) => void;
  onInspectSmallLeaks: () => void;
}

export function SpendingLeaks({
  merchants,
  smallLeaks,
  onInspectMerchant,
  onInspectSmallLeaks,
}: SpendingLeaksProps) {
  return (
    <section className="panel glass-card" aria-labelledby="where-it-adds-up-heading">
      <div className="panel-header">
        <h2 id="where-it-adds-up-heading" className="panel-title">
          Where it adds up
        </h2>
        <span className="panel-meta">Top merchants &amp; leaks</span>
      </div>

      {/* Quiet Small-Purchase Leaks Spotlight (<= €20) */}
      {smallLeaks.count > 0 && (
        <button
          type="button"
          className="leak-spotlight"
          onClick={onInspectSmallLeaks}
        >
          <div className="leak-spotlight-top">
            <span className="leak-spotlight-title">
              Quiet buys under {formatCents(smallLeaks.thresholdCents, { compact: true })}
            </span>
            <span className="insight-badge tabular" data-tone={smallLeaks.sharePct >= 20 ? 'attention' : 'neutral'}>
              {smallLeaks.sharePct}% of spend
            </span>
          </div>
          <div className="leak-spotlight-bottom tabular">
            <strong className="leak-spotlight-amount sensitive-amount">
              {formatCents(smallLeaks.totalCents)}
            </strong>
            <span className="leak-spotlight-sub">
              across {smallLeaks.count} small {smallLeaks.count === 1 ? 'purchase' : 'purchases'}
            </span>
            <ChevronRightIcon size={14} />
          </div>
        </button>
      )}

      {merchants.length > 0 ? (
        <div className="merchant-list">
          {merchants.map((merchant) => (
            <button
              key={merchant.merchantKey}
              type="button"
              className="merchant-row"
              onClick={() => onInspectMerchant(merchant)}
            >
              <div className="merchant-main">
                <span className="merchant-name">{merchant.merchantName}</span>
                <span className="merchant-sub">
                  <span>{merchant.primaryCategory}</span>
                  {merchant.visitCount > 1 && (
                    <span className="sensitive-amount tabular">
                      {merchant.visitCount}× (avg {formatCents(merchant.avgCents)})
                    </span>
                  )}
                </span>
              </div>
              <div className="merchant-right tabular">
                <span className="merchant-amount sensitive-amount">
                  {formatCents(merchant.totalCents)}
                </span>
                <ChevronRightIcon size={14} />
              </div>
            </button>
          ))}
        </div>
      ) : (
        <p className="empty-insights">
          Add payee names in Actual Budget to see your top spending spots here.
        </p>
      )}
    </section>
  );
}
