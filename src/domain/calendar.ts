import type { LocalDateString, YearMonth } from './types';

export const DEFAULT_TIMEZONE = 'UTC' as const;

const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

const dateFormatterCache = new Map<string, Intl.DateTimeFormat>();

function getDateFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = dateFormatterCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    dateFormatterCache.set(timeZone, formatter);
  }
  return formatter;
}

const monthShortFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  month: 'short',
});

const monthFullFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  month: 'long',
  year: 'numeric',
});

const monthDayFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  month: 'short',
  day: 'numeric',
});

/**
 * Converts either a YYYY-MM-DD local date string or an ISO-8601 timestamp
 * into a canonical YYYY-MM-DD local calendar date in the given IANA timezone.
 */
export function toLocalDate(
  input: string,
  timeZone: string = DEFAULT_TIMEZONE,
): LocalDateString {
  const trimmed = input.trim();
  const dateOnlyMatch = DATE_ONLY_REGEX.exec(trimmed);
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    validateCalendarDate(year, month, day, input);
    return trimmed as LocalDateString;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Invalid date value: "${input}"`);
  }

  const formatted = getDateFormatter(timeZone).format(parsed);
  if (!DATE_ONLY_REGEX.test(formatted)) {
    throw new Error(`Failed to format local date in "${timeZone}" for "${input}"`);
  }
  return formatted as LocalDateString;
}

function validateCalendarDate(year: number, month: number, day: number, raw: string): void {
  if (month < 1 || month > 12) {
    throw new Error(`Invalid month in date "${raw}"`);
  }
  const maxDay = getDaysInMonth(`${year}-${String(month).padStart(2, '0')}` as YearMonth);
  if (day < 1 || day > maxDay) {
    throw new Error(`Invalid day in date "${raw}"`);
  }
}

export function getYearMonth(date: LocalDateString): YearMonth {
  return date.slice(0, 7) as YearMonth;
}

export function getDayOfMonth(date: LocalDateString): number {
  return Number(date.slice(8, 10));
}

export function parseYearMonth(ym: YearMonth): { year: number; month: number } {
  const [yStr, mStr] = ym.split('-');
  return { year: Number(yStr), month: Number(mStr) };
}

export function formatYearMonth(year: number, month: number): YearMonth {
  return `${year}-${String(month).padStart(2, '0')}` as YearMonth;
}

export function getDaysInMonth(ym: YearMonth): number {
  const { year, month } = parseYearMonth(ym);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function shiftYearMonth(ym: YearMonth, deltaMonths: number): YearMonth {
  const { year, month } = parseYearMonth(ym);
  const totalMonths = year * 12 + (month - 1) + deltaMonths;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = ((totalMonths % 12) + 12) % 12 + 1;
  return formatYearMonth(targetYear, targetMonth);
}

export function makeLocalDate(ym: YearMonth, day: number): LocalDateString {
  const clamped = Math.max(1, Math.min(day, getDaysInMonth(ym)));
  return `${ym}-${String(clamped).padStart(2, '0')}` as LocalDateString;
}

export function getSixMonthWindow(endMonth: YearMonth): YearMonth[] {
  const result: YearMonth[] = [];
  for (let offset = -5; offset <= 0; offset += 1) {
    result.push(shiftYearMonth(endMonth, offset));
  }
  return result;
}

export function formatMonthShort(ym: YearMonth): string {
  const { year, month } = parseYearMonth(ym);
  return monthShortFormatter.format(new Date(Date.UTC(year, month - 1, 1)));
}

export function formatMonthFull(ym: YearMonth): string {
  const { year, month } = parseYearMonth(ym);
  return monthFullFormatter.format(new Date(Date.UTC(year, month - 1, 1)));
}

export function formatLocalDateShort(date: LocalDateString): string {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const day = Number(date.slice(8, 10));
  return monthDayFormatter.format(new Date(Date.UTC(year, month - 1, day)));
}

export function daysBetweenIso(earlierIso: string, laterIso: string): number {
  const a = new Date(earlierIso).getTime();
  const b = new Date(laterIso).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.floor((b - a) / (24 * 60 * 60 * 1000));
}
