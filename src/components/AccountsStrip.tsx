import { formatCents } from '../domain/format';
import type { AccountBalanceSummary } from '../domain/types';
import { ChevronRightIcon } from './Icons';

interface AccountsStripProps {
  accounts: AccountBalanceSummary[];
  onInspectAccount: (account: AccountBalanceSummary) => void;
}

export function AccountsStrip({ accounts, onInspectAccount }: AccountsStripProps) {
  if (accounts.length === 0) return null;

  return (
    <section className="accounts-strip" aria-label="Account balances">
      {accounts.map((acc) => {
        const hasActivity = acc.monthEntryIds.length > 0;
        const deltaPositive = acc.monthNetDeltaCents >= 0;
        return (
          <button
            key={acc.accountId}
            type="button"
            className="account-tile glass-card"
            onClick={() => onInspectAccount(acc)}
            disabled={!hasActivity}
          >
            <div className="account-tile-top">
              <span className="account-name">{acc.accountName}</span>
              {!acc.inScope ? (
                <span className="account-scope-tag">Off-budget</span>
              ) : hasActivity ? (
                <span className="account-chevron" aria-hidden="true">
                  <ChevronRightIcon size={13} />
                </span>
              ) : null}
            </div>
            <div className="account-balance tabular sensitive-amount">
              {formatCents(acc.balanceCents)}
            </div>
            <div className="account-delta tabular">
              {acc.monthNetDeltaCents !== 0 ? (
                <span
                  className="sensitive-amount"
                  data-tone={deltaPositive ? 'good' : 'muted'}
                >
                  {formatCents(acc.monthNetDeltaCents, { signed: true, compact: true })} this month
                </span>
              ) : (
                <span>No activity this month</span>
              )}
            </div>
          </button>
        );
      })}
    </section>
  );
}
