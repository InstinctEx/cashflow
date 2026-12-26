import type { LedgerSnapshot } from '../domain/types';
import type { LedgerProvider } from './provider';

export interface LocalAdapterHealth {
  ok: boolean;
  readOnly: true;
  loaded: boolean;
  sourceLabel: string;
  loadedAt: string | null;
}

/**
 * Checks if the optional localhost-only Actual read-only adapter is running.
 * Returns null quietly when only the synthetic fixture prototype is running.
 */
export async function checkLocalActualHealth(): Promise<LocalAdapterHealth | null> {
  try {
    const res = await fetch('/api/health', {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<LocalAdapterHealth>;
    if (data.ok === true && data.readOnly === true) {
      return {
        ok: true,
        readOnly: true,
        loaded: Boolean(data.loaded),
        sourceLabel: data.sourceLabel ?? 'Actual Local Copy',
        loadedAt: data.loadedAt ?? null,
      };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Read-only provider backed by Cashflow's localhost-only `@actual-app/api` server
 * (`http://127.0.0.1:5174/api/snapshot`, proxied via `/api/snapshot`).
 *
 * Strictly GET-only: zero writes, zero sync calls, zero external requests.
 */
export class LocalActualApiProvider implements LedgerProvider {
  readonly id = 'actual-local-api';
  readonly displayName = 'Actual Local Copy';
  readonly isReadOnly = true as const;

  async getSnapshot(options?: { refresh?: boolean }): Promise<LedgerSnapshot> {
    const query = options?.refresh ? '?refresh=1' : '';
    const res = await fetch(`/api/snapshot${query}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      let message = `Local Actual adapter returned HTTP ${res.status}`;
      try {
        const body = (await res.json()) as { error?: string };
        if (body.error) message = body.error;
      } catch {
        // Use HTTP status message
      }
      throw new Error(message);
    }
    return (await res.json()) as LedgerSnapshot;
  }
}
