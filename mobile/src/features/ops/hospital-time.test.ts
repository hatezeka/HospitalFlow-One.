/**
 * Hospital-local time (P16.06.01, MOB-OPS-04, scenario E, SD-P16.06-03).
 * Real IANA rules from the runtime; no device zone involved.
 */
import type { Instant, LocalDate, LocalTime } from '@/design-system/components/forms/date-time-values';

import {
  addLocalDays,
  formatOffset,
  hospitalDayStart,
  hospitalDayWindow,
  hospitalToday,
  isApiTimeInput,
  isoWeekday,
  isRepeatedWallTime,
  isUsableZone,
  localTimeToMinutes,
  minutesToLocalTime,
  offsetLabel,
  offsetMinutesAt,
  resolveHospitalLocal,
  toHospitalLocal,
  toOffsetDateTime,
} from './hospital-time';

const D = (s: string) => s as LocalDate;
const T = (s: string) => s as LocalTime;
const I = (s: string) => s as Instant;
const BERLIN = 'Europe/Berlin';

describe('offsets', () => {
  it('reads the zone offset at an instant from the IANA rules', () => {
    expect(offsetMinutesAt(Date.parse('2027-07-01T12:00:00Z'), BERLIN)).toBe(120);
    expect(offsetMinutesAt(Date.parse('2027-01-15T12:00:00Z'), BERLIN)).toBe(60);
    expect(offsetMinutesAt(Date.parse('2027-01-15T12:00:00Z'), 'Asia/Kolkata')).toBe(330);
    expect(offsetMinutesAt(Date.parse('2027-01-15T12:00:00Z'), 'America/New_York')).toBe(-300);
    expect(offsetMinutesAt(Date.parse('2027-01-15T12:00:00Z'), 'UTC')).toBe(0);
  });

  it('formats offsets as the API expects and never as -00:00', () => {
    expect(formatOffset(120)).toBe('+02:00');
    expect(formatOffset(-300)).toBe('-05:00');
    expect(formatOffset(330)).toBe('+05:30');
    expect(formatOffset(0)).toBe('+00:00');
    expect(offsetLabel(-210)).toBe('UTC-03:30');
  });

  it('rejects zones the runtime cannot apply', () => {
    expect(isUsableZone(BERLIN)).toBe(true);
    expect(isUsableZone('Mars/Olympus')).toBe(false);
  });
});

describe('instant → hospital-local presentation', () => {
  it('uses the hospital zone, not UTC and not the device zone', () => {
    expect(toHospitalLocal(I('2027-07-01T07:30:00.000Z'), BERLIN)).toEqual({ date: '2027-07-01', time: '09:30', offsetMinutes: 120 });
    expect(toHospitalLocal(I('2027-07-01T22:30:00.000Z'), BERLIN)).toEqual({ date: '2027-07-02', time: '00:30', offsetMinutes: 120 });
    expect(toHospitalLocal(I('2027-07-01T22:30:00.000Z'), 'America/New_York')).toEqual({ date: '2027-07-01', time: '18:30', offsetMinutes: -240 });
  });
});

describe('local date and time → instant (DST)', () => {
  it('resolves an ordinary wall time to exactly one instant', () => {
    expect(resolveHospitalLocal(D('2027-07-01'), T('09:30'), BERLIN)).toEqual({ kind: 'unique', instant: '2027-07-01T07:30:00.000Z', offsetMinutes: 120 });
  });

  it('reports a NONEXISTENT time in the spring-forward gap (never silently moved)', () => {
    // 2027-03-28 02:00 CET → 03:00 CEST in Europe/Berlin.
    expect(resolveHospitalLocal(D('2027-03-28'), T('02:30'), BERLIN)).toEqual({ kind: 'nonexistent' });
    expect(resolveHospitalLocal(D('2027-03-28'), T('01:59'), BERLIN)).toMatchObject({ kind: 'unique', offsetMinutes: 60 });
    expect(resolveHospitalLocal(D('2027-03-28'), T('03:00'), BERLIN)).toMatchObject({ kind: 'unique', offsetMinutes: 120 });
  });

  it('reports a REPEATED time when clocks fall back, earlier occurrence first, told apart by offset', () => {
    // 2027-10-31 03:00 CEST → 02:00 CET: 02:00–02:59 happens twice.
    const r = resolveHospitalLocal(D('2027-10-31'), T('02:30'), BERLIN);
    expect(r).toEqual({
      kind: 'repeated',
      options: [
        { instant: '2027-10-31T00:30:00.000Z', offsetMinutes: 120 },
        { instant: '2027-10-31T01:30:00.000Z', offsetMinutes: 60 },
      ],
    });
    // The two API inputs differ only by their offset (INT-01 example).
    expect(toOffsetDateTime(D('2027-10-31'), T('02:00'), 120)).toBe('2027-10-31T02:00:00+02:00');
    expect(toOffsetDateTime(D('2027-10-31'), T('02:00'), 60)).toBe('2027-10-31T02:00:00+01:00');
    expect(isRepeatedWallTime(I('2027-10-31T00:30:00.000Z'), BERLIN)).toBe(true);
    expect(isRepeatedWallTime(I('2027-10-31T01:30:00.000Z'), BERLIN)).toBe(true);
    expect(isRepeatedWallTime(I('2027-10-31T03:30:00.000Z'), BERLIN)).toBe(false);
  });

  it('handles the southern hemisphere and half-hour zones', () => {
    // Australia/Adelaide (+10:30 DST / +09:30 standard) falls back on 2027-04-04 03:00 → 02:00.
    const r = resolveHospitalLocal(D('2027-04-04'), T('02:30'), 'Australia/Adelaide');
    expect(r.kind).toBe('repeated');
    if (r.kind === 'repeated') expect(r.options.map((o) => o.offsetMinutes)).toEqual([630, 570]);
  });
});

describe('hospital day windows for availability search', () => {
  it('spans one hospital-local day as UTC instants', () => {
    expect(hospitalDayWindow(D('2027-07-01'), BERLIN)).toEqual({ from: '2027-06-30T22:00:00.000Z', until: '2027-07-01T22:00:00.000Z' });
  });

  it('is 23 hours on the spring-forward day and 25 hours on the fall-back day', () => {
    const spring = hospitalDayWindow(D('2027-03-28'), BERLIN);
    expect((Date.parse(spring.until) - Date.parse(spring.from)) / 3_600_000).toBe(23);
    const fall = hospitalDayWindow(D('2027-10-31'), BERLIN);
    expect((Date.parse(fall.until) - Date.parse(fall.from)) / 3_600_000).toBe(25);
  });

  it('starts the day at the transition when local midnight does not exist', () => {
    // America/Havana springs forward at 00:00 → 01:00 on 2027-03-14.
    const start = hospitalDayStart(D('2027-03-14'), 'America/Havana');
    expect(toHospitalLocal(start, 'America/Havana')).toMatchObject({ date: '2027-03-14', time: '01:00' });
  });

  it('respects the 31-day P09 search limit', () => {
    expect(() => hospitalDayWindow(D('2027-07-01'), BERLIN, 32)).toThrow(RangeError);
    expect(() => hospitalDayWindow(D('2027-07-01'), BERLIN, 0)).toThrow(RangeError);
    const w = hospitalDayWindow(D('2027-07-01'), BERLIN, 31);
    expect(w.until).toBe('2027-07-31T22:00:00.000Z');
  });

  it('produces values that match the published request pattern', () => {
    const w = hospitalDayWindow(D('2027-10-31'), BERLIN);
    expect(isApiTimeInput(w.from)).toBe(true);
    expect(isApiTimeInput(toOffsetDateTime(D('2027-10-31'), T('02:00'), 60))).toBe(true);
    expect(isApiTimeInput('2027-10-31T02:00:00-00:00')).toBe(false);
    expect(isApiTimeInput('2027-10-31T02:00')).toBe(false);
  });
});

describe('local calendar arithmetic', () => {
  it('adds days and computes ISO weekdays without any zone', () => {
    expect(addLocalDays(D('2027-12-31'), 1)).toBe('2028-01-01');
    expect(addLocalDays(D('2028-03-01'), -1)).toBe('2028-02-29');
    expect(isoWeekday(D('2027-07-05'))).toBe(1);
    expect(isoWeekday(D('2027-07-11'))).toBe(7);
  });

  it('converts schedule minutes to wall-clock text', () => {
    expect(minutesToLocalTime(0)).toBe('00:00');
    expect(minutesToLocalTime(570)).toBe('09:30');
    expect(minutesToLocalTime(1440)).toBe('24:00');
    expect(() => minutesToLocalTime(1441)).toThrow(RangeError);
    expect(localTimeToMinutes(T('09:30'))).toBe(570);
  });

  it("computes 'today' in the hospital zone", () => {
    // 2027-07-01T23:30Z is already 2 July in Berlin but still 1 July in New York.
    const now = Date.parse('2027-07-01T23:30:00Z');
    expect(hospitalToday(BERLIN, now)).toBe('2027-07-02');
    expect(hospitalToday('America/New_York', now)).toBe('2027-07-01');
  });
});
