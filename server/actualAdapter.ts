import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import * as actualApi from '@actual-app/api';
import type { LedgerSnapshot } from '../src/domain/types';
import {
  mapActualDataToSnapshot,
  type ActualAccountRaw,
  type ActualCategoryGroupRaw,
  type ActualCategoryRaw,
  type ActualPayeeRaw,
  type ActualTransactionRaw,
} from './actualMapper';

export interface ActualLocalReadOptions {
  /**
   * Path to a local Actual budget directory (containing db.sqlite + metadata.json),
   * a parent directory containing one Actual budget directory, OR a `.zip` Actual export/backup.
   *
   * Cashflow ALWAYS clones into an isolated ephemeral temp directory before calling
   * `@actual-app/api` so your live Actual files are never opened, locked, or modified.
   */
  sourcePath: string;
  /** Optional explicit budget folder/id when sourcePath is a parent directory with multiple budgets */
  budgetId?: string;
  /** Inclusive YYYY-MM-DD lower bound for transactions (defaults to 2010-01-01 to capture full history) */
  startDate?: string;
  /** Inclusive YYYY-MM-DD upper bound for transactions (defaults to 2099-12-31) */
  endDate?: string;
  /** Optional explicit in-scope account IDs */
  inScopeAccountIds?: string[];
  /** Include off-budget accounts in cashflow totals (defaults to false, matching Actual on-budget scope) */
  includeOffBudget?: boolean;
  /** Optional deterministic "now" ISO override */
  asOfIso?: string;
}

interface ResolvedLocalSource {
  kind: 'directory' | 'zip';
  targetPath: string;
  sourceModifiedAt: string;
}

async function fileExists(target: string): Promise<boolean> {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

async function resolveLocalSource(
  sourcePath: string,
  budgetId?: string,
): Promise<ResolvedLocalSource> {
  const expanded = sourcePath.startsWith('~/')
    ? path.join(os.homedir(), sourcePath.slice(2))
    : path.resolve(sourcePath);

  const stat = await fs.stat(expanded);

  if (stat.isFile()) {
    if (!expanded.toLowerCase().endsWith('.zip')) {
      throw new Error(
        `Unsupported file "${expanded}". Provide an Actual budget directory or a .zip export/backup.`,
      );
    }
    return {
      kind: 'zip',
      targetPath: expanded,
      sourceModifiedAt: stat.mtime.toISOString(),
    };
  }

  if (!stat.isDirectory()) {
    throw new Error(`Actual source path "${expanded}" is neither a directory nor a .zip export.`);
  }

  // Case 1: sourcePath itself contains db.sqlite + metadata.json
  const directDb = path.join(expanded, 'db.sqlite');
  const directMeta = path.join(expanded, 'metadata.json');
  if ((await fileExists(directDb)) && (await fileExists(directMeta))) {
    const dbStat = await fs.stat(directDb);
    return {
      kind: 'directory',
      targetPath: expanded,
      sourceModifiedAt: dbStat.mtime.toISOString(),
    };
  }

  // Case 2: sourcePath is a parent directory containing one or more budget folders
  const entries = await fs.readdir(expanded, { withFileTypes: true });
  const candidates: Array<{ name: string; fullPath: string; mtime: string }> = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const subPath = path.join(expanded, entry.name);
    const dbFile = path.join(subPath, 'db.sqlite');
    const metaFile = path.join(subPath, 'metadata.json');
    if ((await fileExists(dbFile)) && (await fileExists(metaFile))) {
      const dbStat = await fs.stat(dbFile);
      candidates.push({
        name: entry.name,
        fullPath: subPath,
        mtime: dbStat.mtime.toISOString(),
      });
    }
  }

  if (candidates.length === 0) {
    throw new Error(
      `No Actual budget (db.sqlite + metadata.json) found inside "${expanded}".`,
    );
  }

  if (budgetId) {
    const match = candidates.find((c) => c.name === budgetId);
    if (!match) {
      throw new Error(
        `Budget "${budgetId}" not found in "${expanded}". Available: ${candidates.map((c) => c.name).join(', ')}`,
      );
    }
    return { kind: 'directory', targetPath: match.fullPath, sourceModifiedAt: match.mtime };
  }

  if (candidates.length > 1) {
    throw new Error(
      `Multiple Actual budgets found in "${expanded}": ${candidates.map((c) => c.name).join(', ')}. Pass --budget <id> or CASHFLOW_BUDGET_ID.`,
    );
  }

  const only = candidates[0]!;
  return { kind: 'directory', targetPath: only.fullPath, sourceModifiedAt: only.mtime };
}

export interface DiscoveredActualSource {
  sourcePath: string;
  budgetName: string;
}

/**
 * Discovers a local Actual budget directory from CASHFLOW_ACTUAL_SOURCE or ~/Documents/Actual
 * without opening or reading db.sqlite.
 */
export async function discoverDefaultActualSource(): Promise<DiscoveredActualSource | null> {
  const candidates = [
    process.env.CASHFLOW_ACTUAL_SOURCE,
    path.join(os.homedir(), 'Documents', 'Actual'),
  ].filter((p): p is string => Boolean(p));

  for (const candidate of candidates) {
    try {
      const resolved = await resolveLocalSource(candidate, process.env.CASHFLOW_BUDGET_ID);
      if (resolved.kind === 'zip') {
        return {
          sourcePath: resolved.targetPath,
          budgetName: path.basename(resolved.targetPath, '.zip'),
        };
      }
      const metaRaw = await fs.readFile(path.join(resolved.targetPath, 'metadata.json'), 'utf8');
      const metaParsed = JSON.parse(metaRaw) as { budgetName?: string };
      return {
        sourcePath: resolved.targetPath,
        budgetName: metaParsed.budgetName ?? path.basename(resolved.targetPath),
      };
    } catch {
      // Try next candidate
    }
  }
  return null;
}

/**
 * Strictly read-only, offline loader using `@actual-app/api`.
 *
 * Security & Integrity Guarantees:
 * - Always clones into an ephemeral temp dir; NEVER opens or modifies your live Actual folder.
 * - Initializes `@actual-app/api` WITHOUT `serverURL` or `password` (zero sync, zero network).
 * - Invokes ONLY read methods (`getAccounts`, `getCategoryGroups`, `getCategories`, `getPayees`, `getTransactions`).
 */
export async function loadActualLocalSnapshot(
  options: ActualLocalReadOptions,
): Promise<LedgerSnapshot> {
  const resolved = await resolveLocalSource(options.sourcePath, options.budgetId);
  const tmpDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cashflow-actual-ro-'));

  let budgetName = 'Local Copy';
  let initialized = false;

  try {
    // Strictly offline init — no serverURL, no password, no sync
    await actualApi.init({ dataDir: tmpDataDir });
    initialized = true;

    if (resolved.kind === 'zip') {
      const imported = await actualApi.importBudget(resolved.targetPath, {
        type: 'actual',
        filename: path.basename(resolved.targetPath),
      });
      budgetName = path.basename(resolved.targetPath, '.zip');
      const budgets = await actualApi.getBudgets();
      const matched = budgets.find((b) => b.id === imported.id);
      if (matched?.name) {
        budgetName = matched.name;
      }
    } else {
      // Clone ONLY db.sqlite and metadata.json into isolated temp budget directory
      const metaRaw = await fs.readFile(path.join(resolved.targetPath, 'metadata.json'), 'utf8');
      const metaParsed = JSON.parse(metaRaw) as { id?: string; budgetName?: string };
      const rawBudgetId = metaParsed.id ?? path.basename(resolved.targetPath);
      const localBudgetId = path.basename(rawBudgetId);
      if (!localBudgetId || localBudgetId === '.' || localBudgetId === '..') {
        throw new Error('Invalid Actual budget identifier in metadata.json.');
      }
      budgetName = metaParsed.budgetName ?? path.basename(resolved.targetPath);

      const stagedBudgetDir = path.resolve(tmpDataDir, localBudgetId);
      if (!stagedBudgetDir.startsWith(`${path.resolve(tmpDataDir)}${path.sep}`)) {
        throw new Error('Refusing to stage Actual budget outside isolated temp directory.');
      }
      await fs.mkdir(stagedBudgetDir, { recursive: true });
      await fs.copyFile(
        path.join(resolved.targetPath, 'db.sqlite'),
        path.join(stagedBudgetDir, 'db.sqlite'),
      );
      await fs.copyFile(
        path.join(resolved.targetPath, 'metadata.json'),
        path.join(stagedBudgetDir, 'metadata.json'),
      );

      await actualApi.loadBudget(localBudgetId);
    }

    // Read-only queries ONLY
    const [accountsRaw, categoryGroupsRaw, categoriesRaw, payeesRaw] = await Promise.all([
      actualApi.getAccounts(),
      actualApi.getCategoryGroups(),
      actualApi.getCategories(),
      actualApi.getPayees(),
    ]);

    const accounts = accountsRaw as unknown as ActualAccountRaw[];
    const categoryGroups = categoryGroupsRaw as unknown as ActualCategoryGroupRaw[];
    const categories = categoriesRaw as unknown as ActualCategoryRaw[];
    const payees = payeesRaw as unknown as ActualPayeeRaw[];

    const startDate = options.startDate ?? '2010-01-01';
    const endDate = options.endDate ?? '2099-12-31';

    const allTransactions: ActualTransactionRaw[] = [];
    for (const acc of accounts) {
      const accountTxs = (await actualApi.getTransactions(
        acc.id,
        startDate,
        endDate,
      )) as unknown as ActualTransactionRaw[];
      allTransactions.push(...accountTxs);
    }

    return mapActualDataToSnapshot({
      budgetName,
      generatedAt: resolved.sourceModifiedAt,
      asOfIso: options.asOfIso ?? new Date().toISOString(),
      accounts,
      categoryGroups,
      categories,
      payees,
      transactions: allTransactions,
      inScopeAccountIds: options.inScopeAccountIds,
      includeOffBudget: options.includeOffBudget,
    });
  } finally {
    if (initialized) {
      try {
        await actualApi.shutdown();
      } catch {
        // Best-effort clean shutdown
      }
    }
    await fs.rm(tmpDataDir, { recursive: true, force: true });
  }
}
