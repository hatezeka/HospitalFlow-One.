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

/** Albanian CLDR date patterns (CLDR 48), so the text never depends on the engine's locale data. */
const SQ_MONTHS_LONG = ['janar', 'shkurt', 'mars', 'prill', 'maj', 'qershor', 'korrik', 'gusht', 'shtator', 'tetor', 'nëntor', 'dhjetor'] as const;
const SQ_MONTHS_SHORT = ['jan', 'shk', 'mar', 'pri', 'maj', 'qer', 'korr', 'gush', 'sht', 'tet', 'nën', 'dhj'] as const;
const SQ_WEEKDAYS = ['e diel', 'e hënë', 'e martë', 'e mërkurë', 'e enjte', 'e premte', 'e shtunë'] as const;

/**
 * Display a calendar date. Formatted in UTC so the day can never shift.
 *
 * Albanian text is built from the tables above, not from `Intl`: browsers and
 * JavaScript engines without Albanian locale data silently fall back to
 * English ("2026 M12 8, Tue"), which P16.06.02 found on web (F-WEB-01). The
 * output equals full ICU `sq-AL` output for every style. English is always
 * shipped by every engine and keeps using `Intl` (`en-GB`).
 */
export function formatLocalDate(
  value: LocalDate,
  locale: Locale,
  dateStyle: 'full' | 'long' | 'medium' | 'short' = 'medium',
): string {
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (locale === 'sq') {
    switch (dateStyle) {
      case 'full':
        return `${SQ_WEEKDAYS[date.getUTCDay()]}, ${d} ${SQ_MONTHS_LONG[m - 1]} ${y}`;
      case 'long':
        return `${d} ${SQ_MONTHS_LONG[m - 1]} ${y}`;
      case 'medium':
        return `${d} ${SQ_MONTHS_SHORT[m - 1]} ${y}`;
      case 'short':
        return `${d}.${m}.${String(y % 100).padStart(2, '0')}`;
    }
  }
  return new Intl.DateTimeFormat(INTL_TAGS[locale], { dateStyle, timeZone: 'UTC' }).format(date);
}

/** Display a wall-clock time without any zone conversion. */
export function formatLocalTime(value: LocalTime, locale: Locale): string {
  const [h, min] = value.split(':').map(Number);
  return new Intl.DateTimeFormat(INTL_TAGS[locale], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC' }).format(
    new Date(Date.UTC(2000, 0, 1, h, min)),
  );
}

/**
 * Display an instant in an explicit IANA zone (or the device zone when omitted),
 * always on a 24-hour clock: "6 dhj 2026, 14:30" / "6.12.26, 14:30" (sq),
 * "6 Dec 2026, 14:30" / "06/12/2026, 14:30" (en, identical to `en-GB`).
 *
 * P16.07 stabilization: the text is built from the zone's wall clock
 * (`wallClockIn`, the established conversion) and this file's month tables
 * instead of `Intl` date styles. With `Intl`, Albanian depended on the
 * engine (English "Dec 6, 2026, 1:30 PM" without Albanian data; "2:30 m.d."
 * with it), and an invalid instant or zone threw a RangeError during render.
 * Now an invalid instant or an unknown zone returns '' (fail-closed): another
 * zone is never substituted.
 */
export function formatInstant(
  value: Instant,
  locale: Locale,
  options: { readonly timeZone?: string; readonly dateStyle?: 'medium' | 'short'; readonly timeStyle?: 'short' } = {},
): string {
  const { timeZone, dateStyle = 'medium' } = options;
  const w = timeZone === undefined ? deviceWallClock(value) : wallClockIn(value, timeZone);
  if (!w) return '';
  const time = `${pad(w.hour)}:${pad(w.minute)}`;
  if (dateStyle === 'short') {
    const date = locale === 'sq' ? `${w.day}.${w.month}.${pad(w.year % 100)}` : `${pad(w.day)}/${pad(w.month)}/${w.year}`;
    return `${date}, ${time}`;
  }
  const month = locale === 'sq' ? SQ_MONTHS_SHORT[w.month - 1] : MONTHS.en[w.month - 1];
  return `${w.day} ${month} ${w.year}, ${time}`;
}

/** Wall-clock fields in the device zone (no zone name needed); null for an invalid instant. */
function deviceWallClock(value: Instant): WallClock | null {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate(), hour: date.getHours(), minute: date.getMinutes() };
}

/** Lexicographic order equals chronological order for `YYYY-MM-DD` / `HH:mm`. */
export function compareLocal<T extends LocalDate | LocalTime>(a: T, b: T): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

// ---------------------------------------------------------------- deterministic instant text (P16.05)

const MONTHS: Readonly<Record<Locale, readonly string[]>> = {
  sq: ['janar', 'shkurt', 'mars', 'prill', 'maj', 'qershor', 'korrik', 'gusht', 'shtator', 'tetor', 'nëntor', 'dhjetor'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
};

type WallClock = { readonly year: number; readonly month: number; readonly day: number; readonly hour: number; readonly minute: number };

/** Wall-clock fields of an instant in an IANA zone; null when the zone cannot be applied. */
export function wallClockIn(value: Instant, timeZone: string): WallClock | null {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  if (timeZone === 'UTC') {
    return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(), hour: date.getUTCHours(), minute: date.getUTCMinutes() };
  }
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      hourCycle: 'h23',
    }).formatToParts(date);
    const n = (type: string) => Number(parts.find((p) => p.type === type)?.value);
    const out = { year: n('year'), month: n('month'), day: n('day'), hour: n('hour') % 24, minute: n('minute') };
    return Object.values(out).every(Number.isFinite) ? out : null;
  } catch {
    return null; // unknown zone: never guessed
  }
}

/**
 * Deterministic, 24-hour instant text: "30 nëntor 2026, 09:15" (sq) or
 * "30 Nov 2026, 09:15" (en). Month names come from this table, not from the
 * runtime's locale data, so the Albanian output never depends on whether the
 * engine ships Albanian CLDR data (and never shows "p.d."/"m.d."). Returns
 * null when the zone cannot be applied.
 */
export function formatInstantInZone(value: Instant, locale: Locale, timeZone: string): string | null {
  const w = wallClockIn(value, timeZone);
  if (!w) return null;
  const pad = (x: number) => String(x).padStart(2, '0');
  return `${w.day} ${MONTHS[locale][w.month - 1]} ${w.year}, ${pad(w.hour)}:${pad(w.minute)}`;
}
