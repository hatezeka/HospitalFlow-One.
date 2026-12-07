/**
 * Hospital-local calendar time (P16.06.01, MOB-OPS-04, SD-P16.06-03).
 *
 * Pure functions over the authoritative hospital IANA zone published by
 * `GET /hospitals/context/metadata` (INT-01). They keep four kinds of value
 * apart and never use the device zone:
 *
 *   LocalDate  `YYYY-MM-DD`       a hospital calendar day (no zone)
 *   LocalTime  `HH:mm`            a wall-clock time (no date, no zone)
 *   Instant    ISO with Z/offset  an absolute moment (what the API stores)
 *   offset     minutes east of UTC at one instant in one zone
 *
 * Daylight-saving rules come from the runtime's IANA database (`Intl`).
 * Resolving a local date and time can give:
 *   - `unique`      one instant;
 *   - `repeated`    two instants (clocks fall back), told apart by offset,
 *                   e.g. 2027-10-31T02:30:00+02:00 and …+01:00;
 *   - `nonexistent` no instant (clocks spring forward). It is shown as an
 *                   error and never silently moved.
 * The API's own PostgreSQL checks remain authoritative; this only prepares
 * correct requests and correct presentation.
 */
import { isInstant, isLocalDate, isLocalTime, type Instant, type LocalDate, type LocalTime } from '@/design-system/components/forms/date-time-values';

const MINUTE = 60_000;
const DAY = 86_400_000;
const pad = (n: number, w = 2) => String(Math.abs(n)).padStart(w, '0');

type Wall = { readonly year: number; readonly month: number; readonly day: number; readonly hour: number; readonly minute: number; readonly second: number };

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatterFor(zone: string): Intl.DateTimeFormat {
  let f = formatters.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      hourCycle: 'h23',
    });
    formatters.set(zone, f);
  }
  return f;
}

/** True when the runtime can apply `zone` (an IANA name). */
export function isUsableZone(zone: string): boolean {
  try {
    formatterFor(zone);
    return true;
  } catch {
    return false;
  }
}

function wallAt(ms: number, zone: string): Wall {
  const parts = formatterFor(zone).formatToParts(new Date(ms));
  const n = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value);
  return { year: n('year'), month: n('month'), day: n('day'), hour: n('hour') % 24, minute: n('minute'), second: n('second') };
}

/** Offset of `zone` from UTC at the instant `ms`, in whole minutes (east positive). */
export function offsetMinutesAt(ms: number, zone: string): number {
  const w = wallAt(ms, zone);
  const asUtc = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
  return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / MINUTE);
}

/** `+HH:MM` / `-HH:MM` (never `-00:00`, which the API refuses). */
export function formatOffset(minutes: number): string {
  const sign = minutes < 0 ? '-' : '+';
  return `${sign}${pad(Math.trunc(Math.abs(minutes) / 60))}:${pad(Math.abs(minutes) % 60)}`;
}

/** "UTC+02:00" style label used next to repeated wall-clock times. */
export function offsetLabel(minutes: number): string {
  return `UTC${formatOffset(minutes)}`;
}

export type LocalParts = { readonly date: LocalDate; readonly time: LocalTime; readonly offsetMinutes: number };

/** Hospital-local date, time and offset of an instant. */
export function toHospitalLocal(at: Instant, zone: string): LocalParts {
  const ms = new Date(at).getTime();
  const w = wallAt(ms, zone);
  return {
    date: `${pad(w.year, 4)}-${pad(w.month)}-${pad(w.day)}` as LocalDate,
    time: `${pad(w.hour)}:${pad(w.minute)}` as LocalTime,
    offsetMinutes: offsetMinutesAt(ms, zone),
  };
}

export type LocalResolution =
  | { readonly kind: 'unique'; readonly instant: Instant; readonly offsetMinutes: number }
  | {
      readonly kind: 'repeated';
      /** Earlier occurrence first (the larger offset when clocks fall back). */
      readonly options: readonly [{ readonly instant: Instant; readonly offsetMinutes: number }, { readonly instant: Instant; readonly offsetMinutes: number }];
    }
  | { readonly kind: 'nonexistent' };

const isoUtc = (ms: number) => new Date(ms).toISOString() as Instant;

/**
 * Resolves a hospital-local date and wall-clock time to instant(s) in `zone`.
 * Candidate offsets are those in force a day before, at, and a day after the
 * naive moment; each candidate is accepted only if it maps back to exactly
 * the requested wall clock.
 */
export function resolveHospitalLocal(date: LocalDate, time: LocalTime, zone: string): LocalResolution {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const naive = Date.UTC(y, m - 1, d, hh, mm);
  const offsets = new Set([offsetMinutesAt(naive - DAY, zone), offsetMinutesAt(naive, zone), offsetMinutesAt(naive + DAY, zone)]);
  const found = new Map<number, number>();
  for (const offset of offsets) {
    const ms = naive - offset * MINUTE;
    const w = wallAt(ms, zone);
    if (w.year === y && w.month === m && w.day === d && w.hour === hh && w.minute === mm) found.set(ms, offsetMinutesAt(ms, zone));
  }
  const hits = [...found.entries()].sort((a, b) => a[0] - b[0]);
  if (hits.length === 0) return { kind: 'nonexistent' };
  if (hits.length === 1) return { kind: 'unique', instant: isoUtc(hits[0][0]), offsetMinutes: hits[0][1] };
  return {
    kind: 'repeated',
    options: [
      { instant: isoUtc(hits[0][0]), offsetMinutes: hits[0][1] },
      { instant: isoUtc(hits[1][0]), offsetMinutes: hits[1][1] },
    ],
  };
}

/**
 * API time input for a resolved local moment: `YYYY-MM-DDTHH:mm:00±HH:MM`,
 * i.e. the hospital wall time WITH its offset, which the backend verifies
 * against the hospital zone (two instants of a repeated hour differ only by
 * this offset).
 */
export function toOffsetDateTime(date: LocalDate, time: LocalTime, offsetMinutes: number): string {
  return `${date}T${time}:00${formatOffset(offsetMinutes)}`;
}

/** Published request pattern of P09 time inputs (OpenAPI `from`, `until`, `startsAt`, …). */
const API_TIME_INPUT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/;
export function isApiTimeInput(value: string): boolean {
  return value.length <= 29 && API_TIME_INPUT.test(value) && !value.startsWith('0000-') && !value.endsWith('-00:00');
}

/**
 * First instant of a hospital-local day. When local midnight does not exist
 * (a zone that springs forward at 00:00) the day starts at the transition;
 * when it is repeated, at its first occurrence.
 */
export function hospitalDayStart(date: LocalDate, zone: string): Instant {
  const r = resolveHospitalLocal(date, '00:00' as LocalTime, zone);
  if (r.kind === 'unique') return r.instant;
  if (r.kind === 'repeated') return r.options[0].instant;
  const [y, m, d] = date.split('-').map(Number);
  const naive = Date.UTC(y, m - 1, d);
  return isoUtc(naive - offsetMinutesAt(naive - DAY, zone) * MINUTE);
}

/** Calendar arithmetic on local dates (no zone involved). */
export function addLocalDays(date: LocalDate, days: number): LocalDate {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return `${pad(t.getUTCFullYear(), 4)}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}` as LocalDate;
}

/** ISO weekday of a local date: 1 = Monday … 7 = Sunday (as the API's `weekday`). */
export function isoWeekday(date: LocalDate): number {
  const [y, m, d] = date.split('-').map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return wd === 0 ? 7 : wd;
}

/**
 * Availability search window for `days` hospital-local days starting at
 * `date`: [start of `date`, start of `date + days`) in the hospital zone,
 * as UTC instants. The P09 limit is 31 days.
 */
export const AVAILABILITY_MAX_DAYS = 31;
export function hospitalDayWindow(date: LocalDate, zone: string, days = 1): { readonly from: Instant; readonly until: Instant } {
  if (!Number.isInteger(days) || days < 1 || days > AVAILABILITY_MAX_DAYS) throw new RangeError('days must be 1..31');
  return { from: hospitalDayStart(date, zone), until: hospitalDayStart(addLocalDays(date, days), zone) };
}

/** Today's date in the hospital zone (never the device zone). */
export function hospitalToday(zone: string, now: number = Date.now()): LocalDate {
  return toHospitalLocal(isoUtc(now), zone).date;
}

/** Minutes after local midnight → `HH:mm` (1440 = end of day, shown as 24:00). */
export function minutesToLocalTime(minutes: number): string {
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > 1440) throw new RangeError('minutes must be 0..1440');
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

/** `HH:mm` → minutes after local midnight. */
export function localTimeToMinutes(time: LocalTime): number {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

/**
 * Is the wall-clock time of `at` ambiguous in `zone` (a repeated hour)? Then
 * the presentation must add the offset so the two moments are told apart.
 */
export function isRepeatedWallTime(at: Instant, zone: string): boolean {
  const local = toHospitalLocal(at, zone);
  return resolveHospitalLocal(local.date, local.time, zone).kind === 'repeated';
}

/** Validates the pieces a form produced before resolution. */
export function isResolvableInput(date: unknown, time: unknown): date is LocalDate {
  return isLocalDate(date) && isLocalTime(time);
}

/** A hospital-local moment being typed: date, wall time and (for a repeated hour) the chosen offset. */
export type MomentDraft = { readonly date: LocalDate | null; readonly time: LocalTime | null; readonly offset: string | null };
export const EMPTY_MOMENT: MomentDraft = { date: null, time: null, offset: null };

/**
 * Resolution of a moment draft in `zone`. `value.input` is the API time input
 * WITH the hospital offset (what is sent); `value.instant` the UTC instant
 * (used only for local checks such as start < end). A nonexistent time has
 * no value; a repeated one has a value only after an offset was chosen.
 */
export function resolveMoment(draft: MomentDraft, zone: string): { readonly resolution: LocalResolution | null; readonly value: { readonly input: string; readonly instant: Instant } | null } {
  if (!draft.date || !draft.time) return { resolution: null, value: null };
  const resolution = resolveHospitalLocal(draft.date, draft.time, zone);
  if (resolution.kind === 'unique') return { resolution, value: { input: toOffsetDateTime(draft.date, draft.time, resolution.offsetMinutes), instant: resolution.instant } };
  if (resolution.kind === 'repeated') {
    const chosen = resolution.options.find((o) => String(o.offsetMinutes) === draft.offset);
    return { resolution, value: chosen ? { input: toOffsetDateTime(draft.date, draft.time, chosen.offsetMinutes), instant: chosen.instant } : null };
  }
  return { resolution, value: null };
}

export { isInstant };
