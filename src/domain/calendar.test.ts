import { describe, expect, it } from 'vitest';
import {
  getDaysInMonth,
  getSixMonthWindow,
  getYearMonth,
  shiftYearMonth,
  toLocalDate,
} from './calendar';
import { formatCents } from './format';

describe('IANA timezone calendar boundaries', () => {
  it('converts late-UTC timestamps across midnight into the next local calendar month (CET UTC+1)', () => {
    // 2026-11-30 23:30 UTC is 2026-12-01 00:30 CET in Europe/Berlin
    const localDate = toLocalDate('2026-11-30T23:30:00Z', 'Europe/Berlin');
    expect(localDate).toBe('2026-12-01');
    expect(getYearMonth(localDate)).toBe('2026-12');
  });

  it('converts late-UTC timestamps across midnight during summer DST (CEST UTC+2)', () => {
    // 2026-07-31 22:15 UTC is 2026-08-01 00:15 CEST in Europe/Berlin
    const localDate = toLocalDate('2026-07-31T22:15:00Z', 'Europe/Berlin');
    expect(localDate).toBe('2026-08-01');
    expect(getYearMonth(localDate)).toBe('2026-08');
  });

  it('preserves canonical YYYY-MM-DD local dates without timezone drift', () => {
    expect(toLocalDate('2026-02-28', 'UTC')).toBe('2026-02-28');
    expect(() => toLocalDate('2026-02-29', 'UTC')).toThrow();
    expect(toLocalDate('2024-02-29', 'UTC')).toBe('2024-02-29');
  });

  it('computes leap years, month shifts, and six-month windows deterministically', () => {
    expect(getDaysInMonth('2024-02')).toBe(29);
    expect(getDaysInMonth('2026-02')).toBe(28);
    expect(shiftYearMonth('2026-01', -1)).toBe('2025-12');
    expect(getSixMonthWindow('2026-12')).toEqual([
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
      '2026-12',
    ]);
  });
});

describe('Integer-cent EUR formatting', () => {
  it('formats positive, negative, zero, and signed cents without floating drift', () => {
    expect(formatCents(0)).toBe('€0.00');
    expect(formatCents(123456)).toBe('€1,234.56');
    expect(formatCents(123456, { signed: true })).toBe('+€1,234.56');
    expect(formatCents(-995)).toBe('−€9.95');
    expect(formatCents(50000, { compact: true })).toBe('€500');
    expect(() => formatCents(12.34)).toThrow();
  });
});
