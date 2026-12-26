import type { CurrencyCode } from './types';

const eurFormatter = new Intl.NumberFormat('en-IE', {
  style: 'currency',
  currency: 'EUR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const eurCompactFormatter = new Intl.NumberFormat('en-IE', {
  style: 'currency',
  currency: 'EUR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

/**
 * Formats integer EUR cents using exact integer division so floating-point
 * rounding errors never leak into displayed figures.
 */
export function formatCents(
  cents: number,
  options?: { signed?: boolean; compact?: boolean; currency?: CurrencyCode },
): string {
  if (!Number.isSafeInteger(cents)) {
    throw new Error(`Expected safe integer cents, received ${cents}`);
  }
  const absCents = Math.abs(cents);
  const whole = Math.floor(absCents / 100);
  const frac = absCents % 100;
  const numericValue = whole + frac / 100;

  const formatted =
    options?.compact && frac === 0
      ? eurCompactFormatter.format(whole)
      : eurFormatter.format(numericValue);

  if (cents < 0) {
    return `−${formatted}`;
  }
  if (cents > 0 && options?.signed) {
    return `+${formatted}`;
  }
  return formatted;
}

/**
 * Splits a formatted EUR string into whole-euro lead and quiet fractional cents
 * (e.g. "+€1,119" and ".61") for calm hero KPI typography.
 */
export function splitCentsDisplay(
  cents: number,
  options?: { signed?: boolean },
): { major: string; minor: string } {
  const full = formatCents(cents, { signed: options?.signed });
  const dotIdx = full.lastIndexOf('.');
  if (dotIdx === -1) return { major: full, minor: '' };
  return {
    major: full.slice(0, dotIdx),
    minor: full.slice(dotIdx),
  };
}

export function formatDeltaPercent(currentCents: number, previousCents: number): string | null {
  if (previousCents === 0) return null;
  const pct = Math.round(((currentCents - previousCents) / Math.abs(previousCents)) * 100);
  if (pct === 0) return '0%';
  return pct > 0 ? `+${pct}%` : `−${Math.abs(pct)}%`;
}
