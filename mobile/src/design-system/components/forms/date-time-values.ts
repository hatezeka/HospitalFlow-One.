import { INTL_TAGS, type Locale } from '@/localization/locales';

/**
 * Date and time VALUE TYPES used by form and display components (P16.02).
 *
 * Three different things are never mixed:
 *  - `LocalDate`  — a calendar date with no time zone (`YYYY-MM-DD`), e.g. an
 *                   appointment day. It must never shift when the device zone
 *                   changes, so it is never converted through `Date` in the
 *                   device zone.
 *  - `LocalTime`  — a wall-clock time with no date and no zone (`HH:mm`).
 *  - `Instant`    — a timezone-aware moment (ISO 8601 with `Z` or an offset),
 *                   e.g. a backend `createdAt`. It is displayed in an explicit
 *                   IANA zone (the hospital's) or the device zone.
 *
 * Combining a LocalDate + LocalTime into an Instant needs the hospital's
 * zone and is the feature/API layer's job, not a form component's.
 */

declare const localDateBrand: unique symbol;
declare const localTimeBrand: unique symbol;
declare const instantBrand: unique symbol;

export type LocalDate = string & { readonly [localDateBrand]: true };
export type LocalTime = string & { readonly [localTimeBrand]: true };
export type Instant = string & { readonly [instantBrand]: true };

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function makeLocalDate(year: number, month: number, day: number): LocalDate | null {
  if (!Number.isInteger(year) || year < 1000 || year > 9999) return null;
  if (!Number.isInteger(month) || month < 1 || month > 12) return null;
  if (!Number.isInteger(day) || day < 1 || day > daysInMonth(year, month)) return null;
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}` as LocalDate;
}

export function isLocalDate(value: unknown): value is LocalDate {
  if (typeof value !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return m !== null && makeLocalDate(Number(m[1]), Number(m[2]), Number(m[3])) === value;
}

export function isLocalTime(value: unknown): value is LocalTime {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

/** Timezone-aware ISO 8601 instant. A string without `Z`/offset is NOT an instant. */
export function isInstant(value: unknown): value is Instant {
  if (typeof value !== 'string') return false;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/.test(value)) return false;
  return !Number.isNaN(new Date(value).getTime());
}

/** Locale input pattern for dates (day-month-year for both approved locales). */
export const DATE_INPUT_PATTERN: Readonly<Record<Locale, { readonly separator: string; readonly hint: string }>> = {
  sq: { separator: '.', hint: 'DD.MM.YYYY' },
  en: { separator: '/', hint: 'DD/MM/YYYY' },
};

export type ParseResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: 'format' | 'invalid' };

/** Accepts `DD.MM.YYYY`, `DD/MM/YYYY`, `DD-MM-YYYY` or ISO `YYYY-MM-DD`. */
export function parseLocalDateInput(text: string): ParseResult<LocalDate> {
  const trimmed = text.trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed);
  const dmy = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(trimmed);
  if (!iso && !dmy) return { ok: false, error: 'format' };
  const [year, month, day] = iso
    ? [Number(iso[1]), Number(iso[2]), Number(iso[3])]
    : [Number(dmy![3]), Number(dmy![2]), Number(dmy![1])];
  const value = makeLocalDate(year, month, day);
  return value ? { ok: true, value } : { ok: false, error: 'invalid' };
}

/** Accepts `H:MM`, `HH:MM`, `HH.MM` or `HHMM` (24-hour clock). */
export function parseLocalTimeInput(text: string): ParseResult<LocalTime> {
  const m = /^(\d{1,2})[:.]?(\d{2})$/.exec(text.trim());
  if (!m) return { ok: false, error: 'format' };
  const value = `${pad(Number(m[1]))}:${m[2]}`;
  return isLocalTime(value) ? { ok: true, value } : { ok: false, error: 'invalid' };
}

export function formatLocalDateInput(value: LocalDate, locale: Locale): string {
  const [y, m, d] = value.split('-');
  const sep = DATE_INPUT_PATTERN[locale].separator;
  return `${d}${sep}${m}${sep}${y}`;
}

/** Display a calendar date. Formatted in UTC so the day can never shift. */
export function formatLocalDate(
  value: LocalDate,
  locale: Locale,
  dateStyle: 'full' | 'long' | 'medium' | 'short' = 'medium',
): string {
  const [y, m, d] = value.split('-').map(Number);
  return new Intl.DateTimeFormat(INTL_TAGS[locale], { dateStyle, timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
}

/** Display a wall-clock time without any zone conversion. */
export function formatLocalTime(value: LocalTime, locale: Locale): string {
  const [h, min] = value.split(':').map(Number);
  return new Intl.DateTimeFormat(INTL_TAGS[locale], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC' }).format(
    new Date(Date.UTC(2000, 0, 1, h, min)),
  );
}

/** Display an instant in an explicit IANA zone (or the device zone when omitted). */
export function formatInstant(
  value: Instant,
  locale: Locale,
  options: { readonly timeZone?: string; readonly dateStyle?: 'medium' | 'short'; readonly timeStyle?: 'short' } = {},
): string {
  const { timeZone, dateStyle = 'medium', timeStyle = 'short' } = options;
  return new Intl.DateTimeFormat(INTL_TAGS[locale], { dateStyle, timeStyle, timeZone }).format(new Date(value));
}

/** Lexicographic order equals chronological order for `YYYY-MM-DD` / `HH:mm`. */
export function compareLocal<T extends LocalDate | LocalTime>(a: T, b: T): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
