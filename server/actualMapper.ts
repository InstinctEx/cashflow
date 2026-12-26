import type {
  Account,
  AccountType,
  Category,
  LedgerSnapshot,
  Subtransaction,
  Transaction,
  TransactionKind,
} from '../src/domain/types';

export interface ActualAccountRaw {
  id: string;
  name: string;
  offbudget?: boolean | number | null;
  closed?: boolean | number | null;
  type?: string | null;
}

export interface ActualCategoryGroupRaw {
  id: string;
  name: string;
  is_income?: boolean | number | null;
  hidden?: boolean | number | null;
}

export interface ActualCategoryRaw {
  id: string;
  name: string;
  group_id?: string | null;
  is_income?: boolean | number | null;
  hidden?: boolean | number | null;
}

export interface ActualPayeeRaw {
  id: string;
  name: string;
  transfer_acct?: string | null;
}

export interface ActualTransactionRaw {
  id: string;
  account: string;
  date: string;
  amount: number;
  payee?: string | null;
  payee_name?: string | null;
  imported_payee?: string | null;
  category?: string | null;
  notes?: string | null;
  cleared?: boolean | number | null;
  transfer_id?: string | null;
  starting_balance_flag?: boolean | number | null;
  is_parent?: boolean | number | null;
  is_child?: boolean | number | null;
  parent_id?: string | null;
  subtransactions?: ActualTransactionRaw[] | null;
  tombstone?: boolean | number | null;
}

export interface ActualRawExport {
  budgetName: string;
  generatedAt: string;
  asOfIso: string;
  accounts: ActualAccountRaw[];
  categoryGroups: ActualCategoryGroupRaw[];
  categories: ActualCategoryRaw[];
  payees: ActualPayeeRaw[];
  transactions: ActualTransactionRaw[];
  /** Optional explicit override of in-scope account IDs (defaults to on-budget accounts) */
  inScopeAccountIds?: string[];
  /** When true, include off-budget accounts in cashflow scope */
  includeOffBudget?: boolean;
}

function isTruthy(val: boolean | number | null | undefined): boolean {
  return val === true || val === 1;
}

function inferAccountType(raw: ActualAccountRaw): AccountType {
  const lowerType = (raw.type ?? '').toLowerCase();
  const lowerName = raw.name.toLowerCase();

  if (lowerType.includes('credit') || /\b(visa|mastercard|amex|credit|card)\b/i.test(lowerName)) {
    return 'credit_card';
  }
  if (
    lowerType.includes('investment') ||
    lowerType.includes('broker') ||
    /\b(ibkr|broker|invest|etf|stock|crypto|pension|portfolio)\b/i.test(lowerName)
  ) {
    return 'investment';
  }
  if (lowerType.includes('saving') || /\b(saving|vault|reserve|emergency)\b/i.test(lowerName)) {
    return 'savings';
  }
  if (lowerType.includes('cash') || /\b(cash|wallet)\b/i.test(lowerName)) {
    return 'cash';
  }
  return isTruthy(raw.offbudget) ? 'investment' : 'checking';
}

function detectRecurringPayeeKeys(
  txs: ActualTransactionRaw[],
  categoryKindById: Map<string, 'income' | 'expense'>,
): Set<string> {
  // Identify payees that charge an expense category in >= 3 distinct months (max 2/mo)
  const monthsByPayee = new Map<string, Map<string, number>>();

  for (const tx of txs) {
    if (isTruthy(tx.tombstone) || isTruthy(tx.is_parent) || !tx.payee) continue;
    if (tx.amount >= 0) continue;
    if (tx.category && categoryKindById.get(tx.category) !== 'expense') continue;
    const ym = tx.date.slice(0, 7);
    if (!monthsByPayee.has(tx.payee)) {
      monthsByPayee.set(tx.payee, new Map());
    }
    const counts = monthsByPayee.get(tx.payee)!;
    counts.set(ym, (counts.get(ym) ?? 0) + 1);
  }

  const recurring = new Set<string>();
  for (const [payeeId, monthCounts] of monthsByPayee.entries()) {
    if (monthCounts.size < 3) continue;
    const maxPerMonth = Math.max(...monthCounts.values());
    if (maxPerMonth <= 1) {
      recurring.add(payeeId);
    }
  }
  return recurring;
}

/**
 * Pure, deterministic mapper from raw `@actual-app/api` read-only data
 * into Cashflow's integer-cent `LedgerSnapshot`.
 */
export function mapActualDataToSnapshot(raw: ActualRawExport): LedgerSnapshot {
  const explicitScope = raw.inScopeAccountIds ? new Set(raw.inScopeAccountIds) : null;

  // Map category groups & categories
  const groupById = new Map<string, ActualCategoryGroupRaw>(
    raw.categoryGroups.map((g) => [g.id, g]),
  );

  const categories: Category[] = raw.categories.map((cat) => {
    const group = cat.group_id ? groupById.get(cat.group_id) : undefined;
    const isIncome = isTruthy(cat.is_income) || isTruthy(group?.is_income);
    return {
      id: cat.id,
      name: cat.name,
      group: group?.name ?? (isIncome ? 'Income' : 'Expenses'),
      kind: isIncome ? 'income' : 'expense',
    };
  });

  const categoryById = new Map<string, Category>(categories.map((c) => [c.id, c]));
  const categoryKindById = new Map<string, 'income' | 'expense'>(
    categories.map((c) => [c.id, c.kind]),
  );

  const payeeById = new Map<string, ActualPayeeRaw>(raw.payees.map((p) => [p.id, p]));

  // Filter deleted transactions & collect all child IDs embedded inside parent splits
  const activeRaw = raw.transactions.filter((tx) => !isTruthy(tx.tombstone));
  const embeddedChildIds = new Set<string>();
  for (const tx of activeRaw) {
    if (isTruthy(tx.is_parent) && tx.subtransactions && tx.subtransactions.length > 0) {
      for (const sub of tx.subtransactions) {
        if (!isTruthy(sub.tombstone)) {
          embeddedChildIds.add(sub.id);
        }
      }
    }
  }

  // Deduplicate top-level list so split children are never double-counted
  const topLevelRaw = activeRaw.filter((tx) => !embeddedChildIds.has(tx.id));

  // Build quick lookup of all active transaction IDs -> account ID (fallback for transfer resolution)
  const txAccountById = new Map<string, string>();
  for (const tx of activeRaw) {
    txAccountById.set(tx.id, tx.account);
    if (tx.subtransactions) {
      for (const sub of tx.subtransactions) {
        if (!isTruthy(sub.tombstone)) {
          txAccountById.set(sub.id, sub.account || tx.account);
        }
      }
    }
  }

  // Track latest transaction date per account for staleness visibility
  const latestDateByAccount = new Map<string, string>();
  for (const tx of topLevelRaw) {
    const prev = latestDateByAccount.get(tx.account);
    if (!prev || tx.date > prev) {
      latestDateByAccount.set(tx.account, tx.date);
    }
  }

  // Map accounts
  const accounts: Account[] = raw.accounts.map((acc) => {
    const type = inferAccountType(acc);
    const inScope = explicitScope
      ? explicitScope.has(acc.id)
      : raw.includeOffBudget
        ? true
        : !isTruthy(acc.offbudget);

    const latestDate = latestDateByAccount.get(acc.id);
    const lastSyncedAt = latestDate ? `${latestDate}T12:00:00+02:00` : raw.generatedAt;

    return {
      id: acc.id,
      name: acc.name,
      type,
      inScope,
      closed: isTruthy(acc.closed),
      lastSyncedAt,
    };
  });

  const accountById = new Map<string, Account>(accounts.map((a) => [a.id, a]));
  const recurringPayees = detectRecurringPayeeKeys(topLevelRaw, categoryKindById);

  const classifyRawKind = (
    tx: ActualTransactionRaw,
    accountId: string,
    parentPayeeFallback?: { name: string; missing: boolean },
  ): {
    kind: TransactionKind;
    transferAccountId: string | null;
    transferPairId: string | null;
    payeeName: string;
    payeeMissing: boolean;
  } => {
    const payee = tx.payee ? payeeById.get(tx.payee) : undefined;
    const catName = tx.category ? categoryById.get(tx.category)?.name?.trim() ?? '' : '';
    const explicitPayee =
      payee?.name?.trim() ||
      tx.payee_name?.trim() ||
      tx.imported_payee?.trim() ||
      '';
    const noteFallback = tx.notes?.trim() ?? '';

    let payeeName: string;
    let payeeMissing = false;
    if (explicitPayee) {
      payeeName = explicitPayee;
    } else if (parentPayeeFallback && !parentPayeeFallback.missing) {
      payeeName = parentPayeeFallback.name;
    } else if (noteFallback) {
      payeeName = noteFallback.length > 48 ? `${noteFallback.slice(0, 47)}…` : noteFallback;
      payeeMissing = true;
    } else if (catName) {
      payeeName = catName;
      payeeMissing = true;
    } else {
      payeeName = 'Uncategorized entry';
      payeeMissing = true;
    }

    if (
      isTruthy(tx.starting_balance_flag) ||
      /^starting balance$/i.test(payeeName.trim()) ||
      /^starting balances?$/i.test(catName.trim())
    ) {
      return {
        kind: 'opening_balance',
        transferAccountId: null,
        transferPairId: null,
        payeeName: explicitPayee || 'Starting Balance',
        payeeMissing: false,
      };
    }

    const transferAccountId =
      payee?.transfer_acct ??
      (tx.transfer_id ? txAccountById.get(tx.transfer_id) ?? null : null);

    if (transferAccountId || tx.transfer_id) {
      const sourceAccount = accountById.get(accountId);
      const targetAccount = transferAccountId ? accountById.get(transferAccountId) : undefined;
      const isCreditCardPair =
        sourceAccount?.type === 'credit_card' || targetAccount?.type === 'credit_card';

      return {
        kind: isCreditCardPair ? 'credit_card_repayment' : 'transfer',
        transferAccountId,
        transferPairId: tx.transfer_id ?? null,
        payeeName: targetAccount ? `Transfer: ${targetAccount.name}` : payeeName,
        payeeMissing: false,
      };
    }

    const catKind = tx.category ? categoryKindById.get(tx.category) : undefined;
    if (tx.amount > 0 && catKind === 'expense') {
      return {
        kind: 'refund',
        transferAccountId: null,
        transferPairId: null,
        payeeName,
        payeeMissing,
      };
    }

    return {
      kind: 'standard',
      transferAccountId: null,
      transferPairId: null,
      payeeName,
      payeeMissing,
    };
  };

  const transactions: Transaction[] = topLevelRaw.map((tx) => {
    const meta = classifyRawKind(tx, tx.account);
    const hasSubs =
      isTruthy(tx.is_parent) && Array.isArray(tx.subtransactions) && tx.subtransactions.length > 0;

    let subtransactions: Subtransaction[] | undefined;
    if (hasSubs) {
      subtransactions = tx.subtransactions!
        .filter((sub) => !isTruthy(sub.tombstone))
        .map((sub) => {
          const subMeta = classifyRawKind(sub, tx.account, {
            name: meta.payeeName,
            missing: meta.payeeMissing,
          });
          return {
            id: sub.id,
            amountCents: sub.amount,
            categoryId: sub.category ?? null,
            memo: sub.notes ?? undefined,
            kind: subMeta.kind,
            transferAccountId: subMeta.transferAccountId,
            transferPairId: subMeta.transferPairId,
          };
        });
    }

    return {
      id: tx.id,
      accountId: tx.account,
      date: tx.date,
      amountCents: tx.amount,
      payee: meta.payeeName,
      payeeMissing: meta.payeeMissing,
      categoryId: hasSubs ? null : (tx.category ?? null),
      memo: tx.notes ?? undefined,
      kind: hasSubs ? 'standard' : meta.kind,
      transferAccountId: hasSubs ? null : meta.transferAccountId,
      transferPairId: hasSubs ? null : meta.transferPairId,
      isParent: hasSubs,
      subtransactions,
      cleared: isTruthy(tx.cleared),
      recurringKey: tx.payee && recurringPayees.has(tx.payee) ? `actual-${tx.payee}` : undefined,
    };
  });

  const resolvedTimeZone =
    process.env.CASHFLOW_TIMEZONE?.trim() ||
    Intl.DateTimeFormat().resolvedOptions().timeZone ||
    'UTC';

  return {
    sourceLabel: `Actual Budget (${raw.budgetName})`,
    isSynthetic: false,
    currency: 'EUR',
    timezone: resolvedTimeZone,
    generatedAt: raw.generatedAt,
    asOfIso: raw.asOfIso,
    accounts,
    categories,
    transactions,
  };
}
