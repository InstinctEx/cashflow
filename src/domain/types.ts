export type CurrencyCode = 'EUR';

/** YYYY-MM in the ledger snapshot's IANA calendar boundaries */
export type YearMonth = `${number}-${string}`;

/** YYYY-MM-DD in the ledger snapshot's IANA calendar boundaries */
export type LocalDateString = `${number}-${string}-${string}`;

export type AccountType = 'checking' | 'savings' | 'credit_card' | 'investment' | 'cash';

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  /** True when the account is inside the cashflow reporting scope (on-budget). */
  inScope: boolean;
  closed?: boolean;
  /** ISO-8601 timestamp of last confirmed sync/import for staleness checks */
  lastSyncedAt?: string;
}

export type CategoryKind = 'income' | 'expense';

export interface Category {
  id: string;
  name: string;
  group: string;
  kind: CategoryKind;
}

export type TransactionKind =
  | 'standard'
  | 'opening_balance'
  | 'transfer'
  | 'credit_card_repayment'
  | 'refund';

export interface Subtransaction {
  id: string;
  /** Signed integer cents (EUR). Negative = outflow, Positive = inflow. */
  amountCents: number;
  categoryId: string | null;
  memo?: string;
  kind?: TransactionKind;
  transferAccountId?: string | null;
  transferPairId?: string | null;
}

export interface Transaction {
  id: string;
  accountId: string;
  /** Either YYYY-MM-DD (already local calendar date) or full ISO-8601 timestamp */
  date: string;
  /** Signed integer cents (EUR). Negative = outflow, Positive = inflow. */
  amountCents: number;
  payee: string;
  /** True when the underlying ledger entry had no explicit payee name */
  payeeMissing?: boolean;
  categoryId: string | null;
  memo?: string;
  kind?: TransactionKind;
  /** For transfers / credit-card repayments, the counterparty account ID */
  transferAccountId?: string | null;
  /** ID of the matching counterpart transaction on the other account */
  transferPairId?: string | null;
  /** True if this is a parent split transaction */
  isParent?: boolean;
  subtransactions?: Subtransaction[];
  cleared?: boolean;
  /** Hint for recurring merchant detection */
  recurringKey?: string;
}

export interface LedgerSnapshot {
  sourceLabel: string;
  isSynthetic: boolean;
  currency: CurrencyCode;
  /** IANA timezone identifier used for calendar month/day boundaries (e.g. 'UTC', 'Europe/Berlin') */
  timezone: string;
  /** ISO timestamp when the snapshot was exported or fetched */
  generatedAt: string;
  /** Reference "now" ISO timestamp (allows deterministic prototypes & tests) */
  asOfIso: string;
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
}

export interface NormalizedEntry {
  id: string;
  parentId?: string;
  accountId: string;
  accountName: string;
  localDate: LocalDateString;
  month: YearMonth;
  dayOfMonth: number;
  amountCents: number;
  payee: string;
  payeeMissing: boolean;
  categoryId: string | null;
  categoryName: string;
  categoryGroup: string;
  categoryKind: CategoryKind | null;
  memo?: string;
  kind: TransactionKind;
  transferAccountId: string | null;
  transferPairId: string | null;
  recurringKey?: string;
  isSplitChild: boolean;
}

export type CashflowBucket =
  | 'income'
  | 'expense'
  | 'refund'
  | 'internal_transfer'
  | 'cross_scope_transfer'
  | 'opening_balance'
  | 'out_of_scope'
  | 'ambiguous';

export interface ClassifiedEntry {
  entry: NormalizedEntry;
  bucket: CashflowBucket;
  /** Signed cashflow contribution to Money In (positive integer cents) */
  moneyInDeltaCents: number;
  /** Signed contribution to Money Out (positive = expense, negative = refund reduction) */
  moneyOutDeltaCents: number;
  /** Signed transfer across scope (positive = inflow into scope, negative = outflow out of scope) */
  crossScopeDeltaCents: number;
}

export interface PeriodTotals {
  month: YearMonth;
  startDate: LocalDateString;
  endDate: LocalDateString;
  isPartialMtd: boolean;
  elapsedDays: number;
  daysInMonth: number;
  moneyInCents: number;
  moneyOutCents: number;
  netCashflowCents: number;
  refundsCents: number;
  crossScopeInCents: number;
  crossScopeOutCents: number;
  crossScopeNetCents: number;
  internalTransferVolumeCents: number;
  openingBalanceExcludedCents: number;
  categoryTotalsCents: Record<string, number>;
  entries: ClassifiedEntry[];
}

export interface MonthComparison {
  current: PeriodTotals;
  previous: PeriodTotals;
  moneyInDeltaCents: number;
  moneyOutDeltaCents: number;
  netDeltaCents: number;
  comparisonLabel: string;
}

export interface SixMonthPoint {
  month: YearMonth;
  shortLabel: string;
  fullLabel: string;
  moneyInCents: number;
  moneyOutCents: number;
  netCashflowCents: number;
  isCurrentMonth: boolean;
  isSelected: boolean;
}

export type InsightTone = 'attention' | 'positive' | 'neutral';

export interface InsightItem {
  id: string;
  title: string;
  reason: string;
  detailSummary: string;
  metricBadge: string;
  tone: InsightTone;
  supportingEntryIds: string[];
  score: number;
}

export type DataFlagSeverity = 'warning' | 'info';

export interface DataQualityFlag {
  id: string;
  code:
    | 'STALE_SNAPSHOT'
    | 'STALE_ACCOUNT'
    | 'UNCATEGORIZED_TX'
    | 'SPLIT_MISMATCH'
    | 'UNMATCHED_TRANSFER'
    | 'AMBIGUOUS_CLASSIFICATION'
    | 'INVALID_AMOUNT';
  severity: DataFlagSeverity;
  title: string;
  detail: string;
  supportingEntryIds: string[];
}

export interface CategorySpendingRow {
  categoryId: string;
  categoryName: string;
  groupName: string;
  currentCents: number;
  previousCents: number;
  deltaCents: number;
  sharePct: number;
  txCount: number;
  entryIds: string[];
}

export interface GroupSpendingRow {
  groupName: string;
  currentCents: number;
  sharePct: number;
  entryIds: string[];
}

export interface MerchantSpendingRow {
  merchantKey: string;
  merchantName: string;
  primaryCategory: string;
  totalCents: number;
  avgCents: number;
  visitCount: number;
  sharePct: number;
  entryIds: string[];
}

export interface SmallLeaksSummary {
  thresholdCents: number;
  totalCents: number;
  count: number;
  sharePct: number;
  entryIds: string[];
}

export interface AccountBalanceSummary {
  accountId: string;
  accountName: string;
  accountType: AccountType;
  inScope: boolean;
  closed: boolean;
  balanceCents: number;
  monthNetDeltaCents: number;
  monthEntryIds: string[];
}

export interface CumulativePacePoint {
  day: number;
  currentCumulativeCents: number | null;
  previousCumulativeCents: number;
}

export interface SpendingPaceSummary {
  daysInMonth: number;
  elapsedDays: number;
  dailyAverageCents: number;
  previousDailyAverageCents: number;
  noSpendDays: number;
  paceDeltaCents: number;
  points: CumulativePacePoint[];
}

export interface WeekdaySpendingRow {
  /** 0 = Mon .. 6 = Sun */
  weekdayIndex: number;
  shortLabel: string;
  fullLabel: string;
  totalCents: number;
  txCount: number;
  sharePct: number;
  isWeekend: boolean;
  entryIds: string[];
}

export interface WeekdayRhythmSummary {
  rows: WeekdaySpendingRow[];
  peakDay: WeekdaySpendingRow | null;
  weekendSharePct: number;
}

export type RecurringStatus = 'paid' | 'expected' | 'increased';

export interface RecurringBillItem {
  key: string;
  payee: string;
  categoryName: string;
  typicalAmountCents: number;
  currentMonthCents: number | null;
  deltaFromTypicalCents: number;
  annualizedCents: number;
  typicalDayOfMonth: number;
  monthsSeen: number;
  status: RecurringStatus;
  historyEntryIds: string[];
}

export interface RecurringSummary {
  monthlyTotalCents: number;
  annualizedTotalCents: number;
  paidCount: number;
  expectedCount: number;
  items: RecurringBillItem[];
}

export type PaceStatus = 'calm' | 'ahead' | 'tight';

export interface DailyPulseSummary {
  /** Sum of running balances across all in-scope (on-budget) accounts */
  liquidCashCents: number;
  /** Sum of running balances across off-budget accounts */
  offBudgetCashCents: number;
  /** Net spending on the anchor date (today when viewing current month) */
  spentTodayCents: number;
  todayEntryIds: string[];
  /** Net spending from Monday of the anchor week through the anchor date */
  spentThisWeekCents: number;
  weekStartDate: LocalDateString;
  weekEndDate: LocalDateString;
  weekEntryIds: string[];
  /** Unpaid recurring bills still expected this month */
  upcomingBillsCents: number;
  upcomingBillsCount: number;
  /** Optional monthly savings goal protected before calculating safe-to-spend */
  protectedSavingsCents: number;
  /** Conservative remaining cash-flow room for the rest of the month */
  safeRestOfMonthCents: number;
  /** Safe discretionary spend for the remainder of the current Mon–Sun week */
  safeThisWeekCents: number;
  /** Safe discretionary spend per day for the remaining days of the month */
  safeTodayCents: number;
  remainingDaysInMonth: number;
  remainingDaysInWeek: number;
  /** Smart end-of-month projection (actual + unpaid recurring + flexible daily burn * remaining days) */
  projectedMonthOutCents: number;
  projectedMonthNetCents: number;
  /** Calm high-level pacing signal */
  paceStatus: PaceStatus;
  paceStatusLabel: string;
  isCurrentMonth: boolean;
}

export interface YearMonthSummaryPoint {
  month: YearMonth;
  shortLabel: string;
  fullLabel: string;
  moneyInCents: number;
  moneyOutCents: number;
  netCashflowCents: number;
  hasActivity: boolean;
}

export interface YearReviewSummary {
  year: number;
  monthsActive: number;
  moneyInCents: number;
  moneyOutCents: number;
  netCashflowCents: number;
  savingsRatePct: number;
  avgMonthlyOutCents: number;
  crossScopeNetCents: number;
  monthlySeries: YearMonthSummaryPoint[];
  topCategories: CategorySpendingRow[];
  topMerchants: MerchantSpendingRow[];
  bestNetMonth: YearMonthSummaryPoint | null;
  heaviestSpendMonth: YearMonthSummaryPoint | null;
}

export interface MonthDashboardView {
  selectedMonth: YearMonth;
  availableMonths: YearMonth[];
  currentLocalMonth: YearMonth;
  currentLocalDate: LocalDateString;
  comparison: MonthComparison;
  sixMonthSeries: SixMonthPoint[];
  insights: InsightItem[];
  flags: DataQualityFlag[];
  categoryBreakdown: CategorySpendingRow[];
  groupBreakdown: GroupSpendingRow[];
  topMerchants: MerchantSpendingRow[];
  smallLeaks: SmallLeaksSummary;
  accountBalances: AccountBalanceSummary[];
  spendingPace: SpendingPaceSummary;
  weekdayRhythm: WeekdayRhythmSummary;
  recurring: RecurringSummary;
  dailyPulse: DailyPulseSummary;
  yearReview: YearReviewSummary;
  allEntriesById: Record<string, ClassifiedEntry>;
}
