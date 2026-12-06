import { INTL_TAGS, type Locale } from './locales';

export type DateFormatOptions = {
  readonly dateStyle?: 'full' | 'long' | 'medium' | 'short';
  readonly timeStyle?: 'full' | 'long' | 'medium' | 'short';
  /** IANA time zone. Defaults to the device zone. */
  readonly timeZone?: string;
};

/** Locale-aware date/time. Invalid dates return an empty string, not "Invalid Date". */
export function formatDateTime(
  value: Date | string | number,
  locale: Locale,
  options: DateFormatOptions = { dateStyle: 'medium', timeStyle: 'short' },
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(INTL_TAGS[locale], options).format(date);
}

export function formatNumber(
  value: number,
  locale: Locale,
  options?: Intl.NumberFormatOptions,
): string {
  if (!Number.isFinite(value)) return '';
  return new Intl.NumberFormat(INTL_TAGS[locale], options).format(value);
}
