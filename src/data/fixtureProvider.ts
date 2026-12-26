import type { Account, Category, LedgerSnapshot, Transaction } from '../domain/types';
import type { LedgerProvider } from './provider';

const ACCOUNTS: Account[] = [
  {
    id: 'acc-checking',
    name: 'Main Checking',
    type: 'checking',
    inScope: true,
    lastSyncedAt: '2026-12-26T08:15:00Z',
  },
  {
    id: 'acc-daily',
    name: 'Daily Card',
    type: 'checking',
    inScope: true,
    // Intentionally 9 days old to demonstrate stale-account flagging cleanly
    lastSyncedAt: '2026-12-17T11:20:00Z',
  },
  {
    id: 'acc-visa',
    name: 'Rewards Visa',
    type: 'credit_card',
    inScope: true,
    lastSyncedAt: '2026-12-25T20:10:00Z',
  },
  {
    id: 'acc-brokerage',
    name: 'Index Brokerage',
    type: 'investment',
    inScope: false,
    lastSyncedAt: '2026-12-26T08:00:00Z',
  },
];

const CATEGORIES: Category[] = [
  { id: 'cat-salary', name: 'Salary', group: 'Income', kind: 'income' },
  { id: 'cat-freelance', name: 'Consulting', group: 'Income', kind: 'income' },
  { id: 'cat-housing', name: 'Rent & Utilities', group: 'Essentials', kind: 'expense' },
  { id: 'cat-groceries', name: 'Groceries', group: 'Essentials', kind: 'expense' },
  { id: 'cat-dining', name: 'Dining & Coffee', group: 'Lifestyle', kind: 'expense' },
  { id: 'cat-transport', name: 'Transport', group: 'Essentials', kind: 'expense' },
  { id: 'cat-subscriptions', name: 'Subscriptions', group: 'Recurring', kind: 'expense' },
  { id: 'cat-shopping', name: 'Shopping & Home', group: 'Lifestyle', kind: 'expense' },
  { id: 'cat-health', name: 'Health & Gym', group: 'Wellness', kind: 'expense' },
  { id: 'cat-travel', name: 'Travel', group: 'Lifestyle', kind: 'expense' },
];

interface MonthSpec {
  ym: string;
  salary: number;
  freelance?: number;
  rent: number;
  electricity: number;
  groceries: [number, number, number];
  dining: Array<{ day: number; payee: string; cents: number }>;
  transport: number;
  icloud: number;
  fiber: number;
  gym: number;
  shopping?: Array<{ day: number; payee: string; cents: number; memo?: string }>;
  travel?: { day: number; payee: string; cents: number; memo?: string };
  brokerageTransfer: number;
  ccRepay: number;
}

const MONTH_SPECS: MonthSpec[] = [
  {
    ym: '2026-06',
    salary: 285000,
    rent: 76000,
    electricity: 8400,
    groceries: [11850, 12400, 10200],
    dining: [
      { day: 5, payee: 'Daily Roast Coffee', cents: 1450 },
      { day: 12, payee: 'Bistro Verde', cents: 6200 },
      { day: 19, payee: 'Noodle House', cents: 5400 },
      { day: 27, payee: 'Food Delivery', cents: 3150 },
    ],
    transport: 6800,
    icloud: 999,
    fiber: 3200,
    gym: 4900,
    shopping: [{ day: 14, payee: 'Tech Store', cents: 7900, memo: 'USB-C dock' }],
    brokerageTransfer: 40000,
    ccRepay: 24500,
  },
  {
    ym: '2026-07',
    salary: 285000,
    freelance: 42000,
    rent: 76000,
    electricity: 11200,
    groceries: [12600, 10900, 11500],
    dining: [
      { day: 4, payee: 'Corner Espresso', cents: 1600 },
      { day: 11, payee: 'Harbor Grill', cents: 6800 },
      { day: 18, payee: 'Food Delivery', cents: 3900 },
      { day: 25, payee: 'Oak Kitchen', cents: 5900 },
    ],
    transport: 7200,
    icloud: 999,
    fiber: 3200,
    gym: 4900,
    travel: { day: 21, payee: 'Coastal Ferries', cents: 16400, memo: 'Summer weekend trip' },
    brokerageTransfer: 45000,
    ccRepay: 31000,
  },
  {
    ym: '2026-08',
    salary: 285000,
    rent: 76000,
    electricity: 13400,
    groceries: [10400, 9800, 11200],
    dining: [
      { day: 6, payee: 'Roastery Bar', cents: 1550 },
      { day: 15, payee: 'Seaside Kitchen', cents: 8900 },
      { day: 22, payee: 'Marina Terrace', cents: 7400 },
      { day: 29, payee: 'Food Delivery', cents: 2800 },
    ],
    transport: 5600,
    icloud: 999,
    fiber: 3200,
    gym: 4900,
    travel: { day: 12, payee: 'Euro Airways', cents: 24800, memo: 'Summer flight' },
    brokerageTransfer: 35000,
    ccRepay: 38000,
  },
  {
    ym: '2026-09',
    salary: 295000,
    rent: 76000,
    electricity: 9800,
    groceries: [13100, 11800, 12200],
    dining: [
      { day: 5, payee: 'Daily Roast Coffee', cents: 1800 },
      { day: 13, payee: 'Hearth Bistro', cents: 6400 },
      { day: 20, payee: 'Food Delivery', cents: 3400 },
      { day: 26, payee: 'Linen & Wine', cents: 5200 },
    ],
    transport: 7400,
    icloud: 999,
    fiber: 3200,
    gym: 4900,
    shopping: [{ day: 17, payee: 'Nordic Home', cents: 11400, memo: 'Desk lamp & shelving' }],
    brokerageTransfer: 45000,
    ccRepay: 29000,
  },
  {
    ym: '2026-10',
    salary: 295000,
    freelance: 36000,
    rent: 76000,
    electricity: 8900,
    groceries: [12900, 12100, 11600],
    dining: [
      { day: 3, payee: 'Roastery Bar', cents: 1650 },
      { day: 10, payee: 'Market Table', cents: 6100 },
      { day: 18, payee: 'Food Delivery', cents: 3650 },
      { day: 24, payee: 'Bakery & Kitchen', cents: 5800 },
    ],
    transport: 7100,
    icloud: 999,
    fiber: 3200,
    gym: 4900,
    shopping: [{ day: 11, payee: 'Studio Apparel', cents: 12900, memo: 'Autumn jacket' }],
    brokerageTransfer: 45000,
    ccRepay: 32000,
  },
  {
    ym: '2026-11',
    salary: 295000,
    rent: 76000,
    electricity: 9200,
    groceries: [13200, 11900, 12400],
    dining: [
      { day: 4, payee: 'Daily Roast Coffee', cents: 1700 },
      { day: 11, payee: 'Street Flatbread', cents: 2450 },
      { day: 16, payee: 'Noodle House', cents: 6300 },
      { day: 22, payee: 'Food Delivery', cents: 3350 },
      // Day 28 is intentionally AFTER day 26 so MTD Dec 1-26 comparison excludes it!
      { day: 28, payee: 'Late Nov Dinner', cents: 7800 },
    ],
    transport: 6900,
    icloud: 999,
    fiber: 3200,
    gym: 4900,
    shopping: [{ day: 19, payee: 'City Apparel', cents: 9600, memo: 'Winter knitwear' }],
    brokerageTransfer: 45000,
    ccRepay: 29500,
  },
  {
    ym: '2026-12',
    salary: 295000,
    freelance: 28000,
    rent: 76000,
    electricity: 10600,
    groceries: [13800, 12450, 11900],
    dining: [
      { day: 2, payee: 'Daily Roast Coffee', cents: 2150 },
      { day: 6, payee: 'Hearth Bistro', cents: 7600 },
      { day: 11, payee: 'Food Delivery', cents: 4250 },
      { day: 14, payee: 'Oak Kitchen', cents: 6900 },
      { day: 19, payee: 'Bakery & Kitchen', cents: 8200 },
      { day: 23, payee: 'Holiday Lunch', cents: 7100 },
    ],
    transport: 7400,
    icloud: 999,
    // Recurring bill step-up: Home Fiber stepped up from €32.00 to €41.90
    fiber: 4190,
    gym: 4900,
    shopping: [
      { day: 8, payee: 'City Apparel', cents: 12800, memo: 'Winter coat & gifts' },
      { day: 16, payee: 'Tech Store', cents: 18900, memo: 'Mechanical keyboard' },
    ],
    brokerageTransfer: 50000,
    ccRepay: 36000,
  },
];

function buildFixtureTransactions(): Transaction[] {
  const txs: Transaction[] = [];

  // Opening balances (excluded from income & expenses)
  txs.push(
    {
      id: 'tx-open-checking',
      accountId: 'acc-checking',
      date: '2026-06-01',
      amountCents: 642000,
      payee: 'Starting Balance',
      categoryId: null,
      kind: 'opening_balance',
      cleared: true,
    },
    {
      id: 'tx-open-daily',
      accountId: 'acc-daily',
      date: '2026-06-01',
      amountCents: 84500,
      payee: 'Starting Balance',
      categoryId: null,
      kind: 'opening_balance',
      cleared: true,
    },
    {
      id: 'tx-open-visa',
      accountId: 'acc-visa',
      date: '2026-06-01',
      amountCents: -22000,
      payee: 'Starting Balance',
      categoryId: null,
      kind: 'opening_balance',
      cleared: true,
    },
  );

  for (const spec of MONTH_SPECS) {
    const { ym } = spec;

    // Salary on day 2 (using a UTC ISO timestamp in Dec to verify TZ parsing)
    const salaryDate = ym === '2026-12' ? '2026-12-02T00:30:00Z' : `${ym}-02`;
    txs.push({
      id: `tx-${ym}-salary`,
      accountId: 'acc-checking',
      date: salaryDate,
      amountCents: spec.salary,
      payee: 'Northstar Systems',
      categoryId: 'cat-salary',
      memo: 'Monthly payroll',
      cleared: true,
    });

    if (spec.freelance) {
      txs.push({
        id: `tx-${ym}-freelance`,
        accountId: 'acc-checking',
        date: `${ym}-18`,
        amountCents: spec.freelance,
        payee: 'Studio Advisory',
        categoryId: 'cat-freelance',
        memo: 'Design sprint retainer',
        cleared: true,
      });
    }

    // Rent & Utilities
    txs.push(
      {
        id: `tx-${ym}-rent`,
        accountId: 'acc-checking',
        date: `${ym}-03`,
        amountCents: -spec.rent,
        payee: 'City Apartment Rent',
        categoryId: 'cat-housing',
        recurringKey: 'rent-apartment',
        cleared: true,
      },
      {
        id: `tx-${ym}-elec`,
        accountId: 'acc-checking',
        date: `${ym}-12`,
        amountCents: -spec.electricity,
        payee: 'Metro Power',
        categoryId: 'cat-housing',
        recurringKey: 'metro-power',
        cleared: true,
      },
    );

    // Groceries (3 runs; Dec mid-month run is a Split Transaction across Groceries + Shopping/Home!)
    txs.push({
      id: `tx-${ym}-groc-1`,
      accountId: 'acc-visa',
      date: `${ym}-05`,
      amountCents: -spec.groceries[0],
      payee: 'Fresh Market',
      categoryId: 'cat-groceries',
      cleared: true,
    });

    if (ym === '2026-12') {
      txs.push({
        id: 'tx-2026-12-groc-split',
        accountId: 'acc-visa',
        date: '2026-12-13',
        amountCents: -(spec.groceries[1] + 3450),
        payee: 'Green Grocer',
        categoryId: null,
        memo: 'Weekly food + household supplies',
        isParent: true,
        subtransactions: [
          {
            id: 'tx-2026-12-groc-split-a',
            amountCents: -spec.groceries[1],
            categoryId: 'cat-groceries',
            memo: 'Weekly groceries',
          },
          {
            id: 'tx-2026-12-groc-split-b',
            amountCents: -3450,
            categoryId: 'cat-shopping',
            memo: 'Cleaning & kitchen items',
          },
        ],
        cleared: true,
      });
    } else {
      txs.push({
        id: `tx-${ym}-groc-2`,
        accountId: 'acc-visa',
        date: `${ym}-14`,
        amountCents: -spec.groceries[1],
        payee: 'Green Grocer',
        categoryId: 'cat-groceries',
        cleared: true,
      });
    }

    txs.push({
      id: `tx-${ym}-groc-3`,
      accountId: 'acc-daily',
      date: `${ym}-21`,
      amountCents: -spec.groceries[2],
      payee: 'Corner Market',
      categoryId: 'cat-groceries',
      cleared: true,
    });

    // Dining & Coffee
    spec.dining.forEach((d, idx) => {
      txs.push({
        id: `tx-${ym}-dining-${idx + 1}`,
        accountId: idx % 2 === 0 ? 'acc-daily' : 'acc-visa',
        date: `${ym}-${String(d.day).padStart(2, '0')}`,
        amountCents: -d.cents,
        payee: d.payee,
        categoryId: 'cat-dining',
        cleared: true,
      });
    });

    // Transport, Subscriptions, Gym
    txs.push(
      {
        id: `tx-${ym}-transport`,
        accountId: 'acc-daily',
        date: `${ym}-07`,
        amountCents: -spec.transport,
        payee: 'Metro Transit & Fuel',
        categoryId: 'cat-transport',
        cleared: true,
      },
      {
        id: `tx-${ym}-icloud`,
        accountId: 'acc-visa',
        date: `${ym}-09`,
        amountCents: -spec.icloud,
        payee: 'Apple iCloud+',
        categoryId: 'cat-subscriptions',
        recurringKey: 'apple-icloud',
        cleared: true,
      },
      {
        id: `tx-${ym}-fiber`,
        accountId: 'acc-checking',
        date: `${ym}-15`,
        amountCents: -spec.fiber,
        payee: 'Home Fiber',
        categoryId: 'cat-subscriptions',
        recurringKey: 'home-fiber',
        memo: ym === '2026-12' ? 'Post-promo tariff adjustment' : '100 Mbps Fiber',
        cleared: true,
      },
      {
        id: `tx-${ym}-gym`,
        accountId: 'acc-visa',
        date: `${ym}-04`,
        amountCents: -spec.gym,
        payee: 'City Fitness',
        categoryId: 'cat-health',
        recurringKey: 'city-fitness',
        cleared: true,
      },
    );

    // Shopping
    spec.shopping?.forEach((s, idx) => {
      txs.push({
        id: `tx-${ym}-shop-${idx + 1}`,
        accountId: 'acc-visa',
        date: `${ym}-${String(s.day).padStart(2, '0')}`,
        amountCents: -s.cents,
        payee: s.payee,
        categoryId: 'cat-shopping',
        memo: s.memo,
        cleared: true,
      });
    });

    // Travel
    if (spec.travel) {
      txs.push({
        id: `tx-${ym}-travel`,
        accountId: 'acc-visa',
        date: `${ym}-${String(spec.travel.day).padStart(2, '0')}`,
        amountCents: -spec.travel.cents,
        payee: spec.travel.payee,
        categoryId: 'cat-travel',
        memo: spec.travel.memo,
        cleared: true,
      });
    }

    // Internal transfer: Checking -> Daily Card (excluded from income & expenses)
    txs.push(
      {
        id: `tx-${ym}-xfer-daily-out`,
        accountId: 'acc-checking',
        date: `${ym}-05`,
        amountCents: -35000,
        payee: 'Transfer: Daily Card',
        categoryId: null,
        kind: 'transfer',
        transferAccountId: 'acc-daily',
        transferPairId: `tx-${ym}-xfer-daily-in`,
        cleared: true,
      },
      {
        id: `tx-${ym}-xfer-daily-in`,
        accountId: 'acc-daily',
        date: `${ym}-05`,
        amountCents: 35000,
        payee: 'Transfer: Main Checking',
        categoryId: null,
        kind: 'transfer',
        transferAccountId: 'acc-checking',
        transferPairId: `tx-${ym}-xfer-daily-out`,
        cleared: true,
      },
    );

    // Credit-card repayment: Checking -> Rewards Visa (excluded from income & expenses)
    txs.push(
      {
        id: `tx-${ym}-cc-repay-out`,
        accountId: 'acc-checking',
        date: `${ym}-24`,
        amountCents: -spec.ccRepay,
        payee: 'Rewards Visa Autopay',
        categoryId: null,
        kind: 'credit_card_repayment',
        transferAccountId: 'acc-visa',
        transferPairId: `tx-${ym}-cc-repay-in`,
        cleared: true,
      },
      {
        id: `tx-${ym}-cc-repay-in`,
        accountId: 'acc-visa',
        date: `${ym}-24`,
        amountCents: spec.ccRepay,
        payee: 'Payment from Main Checking',
        categoryId: null,
        kind: 'credit_card_repayment',
        transferAccountId: 'acc-checking',
        transferPairId: `tx-${ym}-cc-repay-out`,
        cleared: true,
      },
    );

    // Cross-scope transfer: Checking -> Off-budget Index Brokerage (reported separately)
    txs.push({
      id: `tx-${ym}-brokerage-out`,
      accountId: 'acc-checking',
      date: `${ym}-10`,
      amountCents: -spec.brokerageTransfer,
      payee: 'Index Brokerage ETF',
      categoryId: null,
      kind: 'transfer',
      transferAccountId: 'acc-brokerage',
      memo: 'Monthly ETF allocation',
      cleared: true,
    });
  }

  // Refund in December 2026: returned item (+€64.00 nets against Shopping, NOT Money In)
  txs.push({
    id: 'tx-2026-12-apparel-refund',
    accountId: 'acc-visa',
    date: '2026-12-15',
    amountCents: 6400,
    payee: 'City Apparel',
    categoryId: 'cat-shopping',
    kind: 'refund',
    memo: 'Returned gift sweater',
    cleared: true,
  });

  // Uncategorized card charge in December 2026 (demonstrates gentle data-quality flagging)
  txs.push({
    id: 'tx-2026-12-uncat',
    accountId: 'acc-daily',
    date: '2026-12-22',
    amountCents: -3850,
    payee: 'Central Pharmacy',
    categoryId: null,
    memo: 'Pending category in Actual',
    cleared: false,
  });

  return txs;
}

export function createSyntheticSnapshot(): LedgerSnapshot {
  return {
    sourceLabel: 'Synthetic EUR Fixture',
    isSynthetic: true,
    currency: 'EUR',
    timezone: 'UTC',
    generatedAt: '2026-12-26T18:45:00Z',
    asOfIso: '2026-12-26T19:30:00Z',
    accounts: ACCOUNTS,
    categories: CATEGORIES,
    transactions: buildFixtureTransactions(),
  };
}

export class FixtureLedgerProvider implements LedgerProvider {
  readonly id = 'fixture-eur';
  readonly displayName = 'Synthetic EUR Fixture';
  readonly isReadOnly = true as const;

  async getSnapshot(): Promise<LedgerSnapshot> {
    return createSyntheticSnapshot();
  }
}
