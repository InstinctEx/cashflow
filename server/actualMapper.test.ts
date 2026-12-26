import { describe, expect, it } from 'vitest';
import { buildMonthDashboardView } from '../src/domain/ledger';
import { mapActualDataToSnapshot, type ActualRawExport } from './actualMapper';
import { buildReconciliationSummary, formatReconciliationReport } from './reconcile';

function makeActualExport(): ActualRawExport {
  return {
    budgetName: 'Synthetic Actual Export',
    generatedAt: '2026-12-26T18:00:00Z',
    asOfIso: '2026-12-26T19:30:00Z',
    accounts: [
      { id: 'a-chk', name: 'Main Checking', offbudget: false, closed: false },
      { id: 'a-visa', name: 'Rewards Visa', offbudget: false, closed: false },
      { id: 'a-ibkr', name: 'Index Brokerage', offbudget: true, closed: false },
    ],
    categoryGroups: [
      { id: 'g-inc', name: 'Income', is_income: true },
      { id: 'g-exp', name: 'Living', is_income: false },
    ],
    categories: [
      { id: 'c-sal', name: 'Salary', group_id: 'g-inc', is_income: true },
      { id: 'c-groc', name: 'Groceries', group_id: 'g-exp', is_income: false },
      { id: 'c-shop', name: 'Shopping', group_id: 'g-exp', is_income: false },
      { id: 'c-sub', name: 'Subscriptions', group_id: 'g-exp', is_income: false },
    ],
    payees: [
      { id: 'p-start', name: 'Starting Balance' },
      { id: 'p-emp', name: 'Northstar Corp' },
      { id: 'p-groc', name: 'Green Grocer' },
      { id: 'p-shop', name: 'City Apparel' },
      { id: 'p-fiber', name: 'Home Fiber' },
      { id: 'p-xfer-visa', name: 'Rewards Visa', transfer_acct: 'a-visa' },
      { id: 'p-xfer-chk', name: 'Main Checking', transfer_acct: 'a-chk' },
      { id: 'p-xfer-ibkr', name: 'Index Brokerage', transfer_acct: 'a-ibkr' },
    ],
    transactions: [
      // Starting balance (must be excluded)
      {
        id: 't-open',
        account: 'a-chk',
        date: '2026-11-01',
        amount: 500000,
        payee: 'p-start',
        starting_balance_flag: 1,
        cleared: true,
      },
      // Salary in Nov
      {
        id: 't-sal-nov',
        account: 'a-chk',
        date: '2026-11-02',
        amount: 300000,
        payee: 'p-emp',
        category: 'c-sal',
        cleared: true,
      },
      // Split transaction in Nov (parent + children, PLUS duplicate top-level child row to verify dedup!)
      {
        id: 't-split-nov',
        account: 'a-visa',
        date: '2026-11-05',
        amount: -12000,
        payee: 'p-groc',
        is_parent: true,
        cleared: true,
        subtransactions: [
          {
            id: 't-split-nov-1',
            account: 'a-visa',
            date: '2026-11-05',
            amount: -9000,
            category: 'c-groc',
            notes: 'Food',
            is_child: true,
            parent_id: 't-split-nov',
          },
          {
            id: 't-split-nov-2',
            account: 'a-visa',
            date: '2026-11-05',
            amount: -3000,
            category: 'c-shop',
            notes: 'Household',
            is_child: true,
            parent_id: 't-split-nov',
          },
        ],
      },
      // Duplicate child leaked at top level -> MUST be deduplicated, never double counted
      {
        id: 't-split-nov-1',
        account: 'a-visa',
        date: '2026-11-05',
        amount: -9000,
        category: 'c-groc',
        is_child: true,
        parent_id: 't-split-nov',
      },
      // Shopping + Refund in Nov (refund nets against Money Out)
      {
        id: 't-shop-nov',
        account: 'a-visa',
        date: '2026-11-10',
        amount: -10000,
        payee: 'p-shop',
        category: 'c-shop',
        cleared: true,
      },
      {
        id: 't-refund-nov',
        account: 'a-visa',
        date: '2026-11-14',
        amount: 4000,
        payee: 'p-shop',
        category: 'c-shop',
        notes: 'Returned shirt',
        cleared: true,
      },
      // Credit card repayment (Checking -> Visa): MUST be excluded from income & expenses
      {
        id: 't-cc-out-nov',
        account: 'a-chk',
        date: '2026-11-25',
        amount: -18000,
        payee: 'p-xfer-visa',
        transfer_id: 't-cc-in-nov',
        cleared: true,
      },
      {
        id: 't-cc-in-nov',
        account: 'a-visa',
        date: '2026-11-25',
        amount: 18000,
        payee: 'p-xfer-chk',
        transfer_id: 't-cc-out-nov',
        cleared: true,
      },
      // Cross-scope transfer (Checking -> off-budget IBKR): excluded from in/out, reported separately
      {
        id: 't-ibkr-nov',
        account: 'a-chk',
        date: '2026-11-12',
        amount: -50000,
        payee: 'p-xfer-ibkr',
        transfer_id: 't-ibkr-nov-in',
        cleared: true,
      },
      {
        id: 't-ibkr-nov-in',
        account: 'a-ibkr',
        date: '2026-11-12',
        amount: 50000,
        payee: 'p-xfer-chk',
        transfer_id: 't-ibkr-nov',
        cleared: true,
      },
      // Deleted tombstone transaction -> MUST be ignored
      {
        id: 't-deleted-nov',
        account: 'a-chk',
        date: '2026-11-15',
        amount: -99999,
        payee: 'p-shop',
        category: 'c-shop',
        tombstone: 1,
      },
      // Recurring Home Fiber across 3 months (Sep, Oct, Nov)
      {
        id: 't-fiber-sep',
        account: 'a-chk',
        date: '2026-09-15',
        amount: -3200,
        payee: 'p-fiber',
        category: 'c-sub',
      },
      {
        id: 't-fiber-oct',
        account: 'a-chk',
        date: '2026-10-15',
        amount: -3200,
        payee: 'p-fiber',
        category: 'c-sub',
      },
      {
        id: 't-fiber-nov',
        account: 'a-chk',
        date: '2026-11-15',
        amount: -4200,
        payee: 'p-fiber',
        category: 'c-sub',
      },
    ],
  };
}

describe('Actual Budget read-only mapper & reconciliation', () => {
  it('maps splits, refunds, starting balances, CC repayments, cross-scope transfers, and tombstones cleanly', () => {
    const snapshot = mapActualDataToSnapshot(makeActualExport());
    expect(snapshot.isSynthetic).toBe(false);
    expect(snapshot.accounts.find((a) => a.id === 'a-visa')?.type).toBe('credit_card');
    expect(snapshot.accounts.find((a) => a.id === 'a-ibkr')?.inScope).toBe(false);

    const view = buildMonthDashboardView(snapshot, '2026-11');
    const nov = view.comparison.current;

    // Money in: Salary 3000.00 ONLY (no starting balance, no refund, no CC transfer leg)
    expect(nov.moneyInCents).toBe(300000);
    // Money out: Split (90 + 30) + Shopping (100) - Refund (40) + Fiber (42) = 222.00
    expect(nov.moneyOutCents).toBe(22200);
    expect(nov.refundsCents).toBe(4000);
    expect(nov.netCashflowCents).toBe(300000 - 22200);
    // Cross-scope transfer to IBKR reported separately
    expect(nov.crossScopeOutCents).toBe(50000);
    expect(nov.crossScopeNetCents).toBe(-50000);
    // Internal CC repayment excluded from income/expense
    expect(nov.internalTransferVolumeCents).toBe(18000);
    // Starting balance excluded
    expect(nov.openingBalanceExcludedCents).toBe(500000);
    // Recurring bill step-up detected cleanly on Home Fiber (€42 vs €32 avg)
    expect(view.insights.some((i) => i.title.includes('Home Fiber'))).toBe(true);
  });

  it('produces a readable completed-month reconciliation report with identical Actual filter details', () => {
    const snapshot = mapActualDataToSnapshot(makeActualExport());
    const summary = buildReconciliationSummary(snapshot, '2026-11');
    const report = formatReconciliationReport(summary);

    expect(summary.isPartialMtd).toBe(false);
    expect(summary.inScopeAccounts).toEqual(['Main Checking', 'Rewards Visa']);
    expect(summary.outOfScopeAccounts).toEqual(['Index Brokerage']);
    expect(report).toContain('November 2026 (2026-11-01 to 2026-11-30)');
    expect(report).toContain('€3,000.00');
    expect(report).toContain('€222.00');
    expect(report).toContain('Groceries');
    expect(report).toContain('Shopping');
  });

  it('resolves missing payees cleanly via imported_payee -> notes -> category name without Unknown payee', () => {
    const raw = makeActualExport();
    raw.transactions.push(
      {
        id: 't-imp',
        account: 'a-chk',
        date: '2026-11-18',
        amount: -1200,
        payee: null,
        imported_payee: 'Food Delivery',
        category: 'c-groc',
      },
      {
        id: 't-cat-only',
        account: 'a-chk',
        date: '2026-11-19',
        amount: -850,
        payee: null,
        imported_payee: null,
        notes: null,
        category: 'c-groc',
      },
    );

    const snapshot = mapActualDataToSnapshot(raw);
    const impTx = snapshot.transactions.find((t) => t.id === 't-imp');
    const catOnlyTx = snapshot.transactions.find((t) => t.id === 't-cat-only');

    expect(impTx?.payee).toBe('Food Delivery');
    expect(impTx?.payeeMissing).toBe(false);
    expect(catOnlyTx?.payee).toBe('Groceries');
    expect(catOnlyTx?.payeeMissing).toBe(true);

    const view = buildMonthDashboardView(snapshot, '2026-11');
    // Small leaks <= €20 catches both €12.00 and €8.50 (= €20.50 across 2 buys)
    expect(view.smallLeaks.count).toBe(2);
    expect(view.smallLeaks.totalCents).toBe(2050);
    // Category breakdown includes Groceries, Shopping, Subscriptions sorted largest first
    expect(view.categoryBreakdown.length).toBeGreaterThanOrEqual(3);
    // Top merchants skips payeeMissing entries so "Groceries" doesn't fake a merchant
    expect(view.topMerchants.some((m) => m.merchantName === 'Food Delivery')).toBe(true);
    expect(view.topMerchants.some((m) => m.merchantName === 'Groceries')).toBe(false);
  });
});
