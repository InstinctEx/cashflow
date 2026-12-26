import { describe, expect, it } from 'vitest';
import { createSyntheticSnapshot } from '../data/fixtureProvider';
import { buildMonthDashboardView, processLedger } from './ledger';
import type { Account, Category, LedgerSnapshot, Transaction } from './types';

const BASE_ACCOUNTS: Account[] = [
  {
    id: 'checking',
    name: 'Checking',
    type: 'checking',
    inScope: true,
    lastSyncedAt: '2026-12-20T09:00:00+02:00',
  },
  {
    id: 'savings',
    name: 'On-Budget Savings',
    type: 'savings',
    inScope: true,
    lastSyncedAt: '2026-12-20T09:00:00+02:00',
  },
  {
    id: 'card',
    name: 'Visa Credit Card',
    type: 'credit_card',
    inScope: true,
    lastSyncedAt: '2026-12-20T09:00:00+02:00',
  },
  {
    id: 'brokerage',
    name: 'Off-Budget Brokerage',
    type: 'investment',
    inScope: false,
    lastSyncedAt: '2026-12-20T09:00:00+02:00',
  },
];

const BASE_CATEGORIES: Category[] = [
  { id: 'income-salary', name: 'Salary', group: 'Income', kind: 'income' },
  { id: 'exp-groceries', name: 'Groceries', group: 'Essentials', kind: 'expense' },
  { id: 'exp-shopping', name: 'Shopping', group: 'Lifestyle', kind: 'expense' },
  { id: 'exp-dining', name: 'Dining', group: 'Lifestyle', kind: 'expense' },
];

function makeSnapshot(
  transactions: Transaction[],
  overrides?: Partial<LedgerSnapshot>,
): LedgerSnapshot {
  return {
    sourceLabel: 'Unit Test Snapshot',
    isSynthetic: true,
    currency: 'EUR',
    timezone: 'UTC',
    generatedAt: '2026-12-20T10:00:00+02:00',
    asOfIso: '2026-12-20T12:00:00+02:00',
    accounts: BASE_ACCOUNTS,
    categories: BASE_CATEGORIES,
    transactions,
    ...overrides,
  };
}

describe('Cashflow deterministic integer-cent accounting rules', () => {
  it('excludes opening balances from income and expenses', () => {
    const snapshot = makeSnapshot([
      {
        id: 'open-1',
        accountId: 'checking',
        date: '2026-12-01',
        amountCents: 500000,
        payee: 'Starting Balance',
        categoryId: null,
        kind: 'opening_balance',
      },
      {
        id: 'open-2',
        accountId: 'savings',
        date: '2026-12-01',
        amountCents: 200000,
        payee: 'Starting Balance',
        categoryId: null,
      },
      {
        id: 'sal-1',
        accountId: 'checking',
        date: '2026-12-02',
        amountCents: 300000,
        payee: 'Employer',
        categoryId: 'income-salary',
      },
    ]);

    const view = buildMonthDashboardView(snapshot, '2026-12');
    expect(view.comparison.current.moneyInCents).toBe(300000);
    expect(view.comparison.current.moneyOutCents).toBe(0);
    expect(view.comparison.current.netCashflowCents).toBe(300000);
    expect(view.comparison.current.openingBalanceExcludedCents).toBe(700000);
  });

  it('nets refunds against Money Out without inflating Money In', () => {
    const snapshot = makeSnapshot([
      {
        id: 'sal',
        accountId: 'checking',
        date: '2026-12-02',
        amountCents: 250000,
        payee: 'Employer',
        categoryId: 'income-salary',
      },
      {
        id: 'buy',
        accountId: 'card',
        date: '2026-12-05',
        amountCents: -12000,
        payee: 'Zara',
        categoryId: 'exp-shopping',
      },
      {
        id: 'refund',
        accountId: 'card',
        date: '2026-12-09',
        amountCents: 4500,
        payee: 'Zara',
        categoryId: 'exp-shopping',
        kind: 'refund',
      },
    ]);

    const view = buildMonthDashboardView(snapshot, '2026-12');
    const cur = view.comparison.current;
    expect(cur.moneyInCents).toBe(250000);
    expect(cur.moneyOutCents).toBe(7500);
    expect(cur.refundsCents).toBe(4500);
    expect(cur.netCashflowCents).toBe(cur.moneyInCents - cur.moneyOutCents);
    expect(cur.categoryTotalsCents['exp-shopping']).toBe(7500);
  });

  it('counts split child transactions once without double-counting the parent, and flags mismatches', () => {
    const snapshot = makeSnapshot([
      {
        id: 'split-ok',
        accountId: 'card',
        date: '2026-12-04',
        amountCents: -10000,
        payee: 'Supermarket',
        categoryId: null,
        isParent: true,
        subtransactions: [
          { id: 'split-ok-1', amountCents: -7000, categoryId: 'exp-groceries' },
          { id: 'split-ok-2', amountCents: -3000, categoryId: 'exp-shopping' },
        ],
      },
      {
        id: 'split-bad',
        accountId: 'card',
        date: '2026-12-08',
        amountCents: -5000,
        payee: 'Broken Split Shop',
        categoryId: null,
        isParent: true,
        subtransactions: [
          { id: 'split-bad-1', amountCents: -2000, categoryId: 'exp-groceries' },
          { id: 'split-bad-2', amountCents: -2500, categoryId: 'exp-shopping' },
        ],
      },
    ]);

    const view = buildMonthDashboardView(snapshot, '2026-12');
    const cur = view.comparison.current;
    // 7000 + 3000 + 2000 + 2500 = 14500 (parents NEVER added!)
    expect(cur.moneyOutCents).toBe(14500);
    expect(cur.categoryTotalsCents['exp-groceries']).toBe(9000);
    expect(cur.categoryTotalsCents['exp-shopping']).toBe(5500);
    expect(view.flags.some((f) => f.code === 'SPLIT_MISMATCH')).toBe(true);
  });

  it('excludes in-scope transfers and credit-card repayments while reporting cross-scope transfers separately', () => {
    const snapshot = makeSnapshot([
      {
        id: 'sal',
        accountId: 'checking',
        date: '2026-12-01',
        amountCents: 300000,
        payee: 'Employer',
        categoryId: 'income-salary',
      },
      {
        id: 'cc-spend',
        accountId: 'card',
        date: '2026-12-04',
        amountCents: -40000,
        payee: 'Groceries Store',
        categoryId: 'exp-groceries',
      },
      // Credit card repayment (Checking -> in-scope Visa): MUST NOT count as expense or income
      {
        id: 'cc-pay-out',
        accountId: 'checking',
        date: '2026-12-15',
        amountCents: -40000,
        payee: 'Visa Repayment',
        categoryId: null,
        kind: 'credit_card_repayment',
        transferAccountId: 'card',
        transferPairId: 'cc-pay-in',
      },
      {
        id: 'cc-pay-in',
        accountId: 'card',
        date: '2026-12-15',
        amountCents: 40000,
        payee: 'Visa Repayment',
        categoryId: null,
        kind: 'credit_card_repayment',
        transferAccountId: 'checking',
        transferPairId: 'cc-pay-out',
      },
      // Internal transfer (Checking -> on-budget Savings): MUST NOT count
      {
        id: 'int-out',
        accountId: 'checking',
        date: '2026-12-10',
        amountCents: -50000,
        payee: 'Transfer to Savings',
        categoryId: null,
        kind: 'transfer',
        transferAccountId: 'savings',
        transferPairId: 'int-in',
      },
      {
        id: 'int-in',
        accountId: 'savings',
        date: '2026-12-10',
        amountCents: 50000,
        payee: 'Transfer from Checking',
        categoryId: null,
        kind: 'transfer',
        transferAccountId: 'checking',
        transferPairId: 'int-out',
      },
      // Cross-scope transfer (Checking -> off-budget Brokerage): excluded from in/out, reported separately!
      {
        id: 'cross-out',
        accountId: 'checking',
        date: '2026-12-12',
        amountCents: -60000,
        payee: 'Interactive Brokers',
        categoryId: null,
        kind: 'transfer',
        transferAccountId: 'brokerage',
      },
      // Out-of-scope brokerage dividend: ignored completely
      {
        id: 'oos-div',
        accountId: 'brokerage',
        date: '2026-12-14',
        amountCents: 15000,
        payee: 'ETF Dividend',
        categoryId: 'income-salary',
      },
    ]);

    const view = buildMonthDashboardView(snapshot, '2026-12');
    const cur = view.comparison.current;

    expect(cur.moneyInCents).toBe(300000);
    expect(cur.moneyOutCents).toBe(40000);
    expect(cur.netCashflowCents).toBe(260000);
    expect(cur.crossScopeOutCents).toBe(60000);
    expect(cur.crossScopeInCents).toBe(0);
    expect(cur.crossScopeNetCents).toBe(-60000);
    expect(cur.internalTransferVolumeCents).toBe(90000);
    expect(view.flags).toHaveLength(0);
  });

  it('compares month-to-date against the exact same elapsed period last month (and clamps Feb)', () => {
    const snapshot = makeSnapshot(
      [
        {
          id: 'nov-early',
          accountId: 'checking',
          date: '2026-11-10',
          amountCents: -10000,
          payee: 'Early Nov',
          categoryId: 'exp-groceries',
        },
        {
          id: 'nov-late',
          accountId: 'checking',
          date: '2026-11-25',
          amountCents: -90000,
          payee: 'Late Nov (after day 20)',
          categoryId: 'exp-groceries',
        },
        {
          id: 'dec-early',
          accountId: 'checking',
          date: '2026-12-10',
          amountCents: -15000,
          payee: 'Early Dec',
          categoryId: 'exp-groceries',
        },
      ],
      { asOfIso: '2026-12-20T12:00:00+02:00' },
    );

    // Viewing current month (Dec 2026, day 20): compares Dec 1..20 vs Nov 1..20 (excludes Nov 25!)
    const decView = buildMonthDashboardView(snapshot, '2026-12');
    expect(decView.comparison.current.elapsedDays).toBe(20);
    expect(decView.comparison.previous.elapsedDays).toBe(20);
    expect(decView.comparison.current.moneyOutCents).toBe(15000);
    expect(decView.comparison.previous.moneyOutCents).toBe(10000);
    expect(decView.comparison.moneyOutDeltaCents).toBe(5000);

    // Viewing completed past month (Nov 2026): includes Nov 25 full month!
    const novView = buildMonthDashboardView(snapshot, '2026-11');
    expect(novView.comparison.current.isPartialMtd).toBe(false);
    expect(novView.comparison.current.moneyOutCents).toBe(100000);

    // March 31 clamps February comparison cleanly to Feb 28 (non-leap 2026)
    const marSnapshot = makeSnapshot([], {
      generatedAt: '2026-03-31T10:00:00+03:00',
      asOfIso: '2026-03-31T12:00:00+03:00',
    });
    const marView = buildMonthDashboardView(marSnapshot, '2026-03');
    expect(marView.comparison.current.elapsedDays).toBe(31);
    expect(marView.comparison.previous.elapsedDays).toBe(28);
  });

  it('flags stale data, uncategorized entries, unmatched transfers, and non-integer amounts', () => {
    const snapshot = makeSnapshot(
      [
        {
          id: 'uncat',
          accountId: 'checking',
          date: '2026-12-12',
          amountCents: -2500,
          payee: 'Mystery POS',
          categoryId: null,
        },
        {
          id: 'orphan-xfer',
          accountId: 'checking',
          date: '2026-12-14',
          amountCents: -10000,
          payee: 'Broken Transfer',
          categoryId: null,
          kind: 'transfer',
          transferAccountId: 'savings',
          transferPairId: 'missing-id',
        },
        {
          id: 'bad-float',
          accountId: 'checking',
          date: '2026-12-15',
          amountCents: -12.5,
          payee: 'Corrupt Import',
          categoryId: 'exp-dining',
        },
      ],
      {
        generatedAt: '2026-12-01T10:00:00+02:00', // 19 days stale
        asOfIso: '2026-12-20T12:00:00+02:00',
      },
    );

    const view = buildMonthDashboardView(snapshot, '2026-12');
    const codes = new Set(view.flags.map((f) => f.code));
    expect(codes.has('STALE_SNAPSHOT')).toBe(true);
    expect(codes.has('UNCATEGORIZED_TX')).toBe(true);
    expect(codes.has('UNMATCHED_TRANSFER')).toBe(true);
    expect(codes.has('INVALID_AMOUNT')).toBe(true);
    // Corrupt float and orphan transfer are never added to totals
    expect(view.comparison.current.moneyOutCents).toBe(2500);
  });
});

describe('Synthetic EUR fixture end-to-end invariants', () => {
  it('maintains net = in - out across all months and caps insights at 2 clickable items', () => {
    const snapshot = createSyntheticSnapshot();
    const processed = processLedger(snapshot);
    expect(processed.currentLocalDate).toBe('2026-12-26');

    const decView = buildMonthDashboardView(snapshot, '2026-12');

    for (const point of decView.sixMonthSeries) {
      expect(point.netCashflowCents).toBe(point.moneyInCents - point.moneyOutCents);
      expect(Number.isSafeInteger(point.moneyInCents)).toBe(true);
      expect(Number.isSafeInteger(point.moneyOutCents)).toBe(true);
    }

    // December fixture checks:
    // - Salary (2950.00) + Freelance (280.00) = 3230.00 EUR
    expect(decView.comparison.current.moneyInCents).toBe(323000);
    // - Apparel €64 refund netted against Money Out (not inflating Money In)
    expect(decView.comparison.current.refundsCents).toBe(6400);
    // - Cross-scope transfer to Index Brokerage (€500) reported separately
    expect(decView.comparison.current.crossScopeOutCents).toBe(50000);
    // - Max 2 actionable insights, each with resolvable supporting transactions
    expect(decView.insights.length).toBeGreaterThan(0);
    expect(decView.insights.length).toBeLessThanOrEqual(2);
    for (const insight of decView.insights) {
      expect(insight.supportingEntryIds.length).toBeGreaterThan(0);
      for (const id of insight.supportingEntryIds) {
        expect(decView.allEntriesById[id]).toBeDefined();
      }
    }
    // - Stale account (Daily Card) + uncategorized tx flagged cleanly
    const flagCodes = new Set(decView.flags.map((f) => f.code));
    expect(flagCodes.has('STALE_ACCOUNT')).toBe(true);
    expect(flagCodes.has('UNCATEGORIZED_TX')).toBe(true);

    // - Smart modules: Account balances, Cumulative pace, Weekday rhythm, Recurring radar
    expect(decView.accountBalances.length).toBe(4);
    expect(decView.spendingPace.points.length).toBe(31);
    expect(decView.spendingPace.elapsedDays).toBe(26);
    expect(decView.spendingPace.dailyAverageCents).toBeGreaterThan(0);
    expect(decView.weekdayRhythm.rows).toHaveLength(7);
    expect(decView.weekdayRhythm.peakDay).not.toBeNull();
    expect(decView.recurring.items.length).toBeGreaterThanOrEqual(4);
    expect(decView.recurring.items.some((i) => i.payee === 'Home Fiber' && i.status === 'increased')).toBe(true);
    expect(decView.recurring.annualizedTotalCents).toBe(decView.recurring.monthlyTotalCents * 12);

    // - Daily Pulse, Safe-to-Spend, EOM Projection, and Year-in-Review invariants
    expect(decView.dailyPulse.isCurrentMonth).toBe(true);
    expect(decView.dailyPulse.liquidCashCents).toBeGreaterThan(0);
    expect(decView.dailyPulse.remainingDaysInMonth).toBe(6); // Dec 26..31 inclusive
    expect(decView.dailyPulse.safeTodayCents).toBeGreaterThan(0);
    expect(decView.dailyPulse.safeThisWeekCents).toBeGreaterThanOrEqual(decView.dailyPulse.safeTodayCents);
    expect(decView.dailyPulse.projectedMonthOutCents).toBeGreaterThanOrEqual(decView.comparison.current.moneyOutCents);
    expect(decView.yearReview.year).toBe(2026);
    expect(decView.yearReview.monthsActive).toBe(7); // Jun..Dec 2026
    expect(decView.yearReview.netCashflowCents).toBe(
      decView.yearReview.moneyInCents - decView.yearReview.moneyOutCents,
    );

    // - Protected savings goal reduces Safe-to-Spend deterministically in exact integer cents
    const withSavings = buildMonthDashboardView(snapshot, '2026-12', {
      protectedSavingsCents: 30000, // €300 protected
    });
    expect(withSavings.dailyPulse.protectedSavingsCents).toBe(30000);
    expect(withSavings.dailyPulse.safeRestOfMonthCents).toBe(
      decView.dailyPulse.safeRestOfMonthCents - 30000,
    );
    expect(withSavings.dailyPulse.safeTodayCents).toBe(
      Math.floor(withSavings.dailyPulse.safeRestOfMonthCents / withSavings.dailyPulse.remainingDaysInMonth),
    );
  });
});
