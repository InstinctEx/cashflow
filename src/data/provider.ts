import type { LedgerSnapshot } from '../domain/types';

/**
 * Read-only ledger data provider interface.
 *
 * Cashflow intentionally exposes zero write, sync, or mutation methods:
 * Actual Budget remains the single source of truth and ledger editor.
 */
export interface LedgerProvider {
  readonly id: string;
  readonly displayName: string;
  readonly isReadOnly: true;
  getSnapshot(): Promise<LedgerSnapshot>;
}
