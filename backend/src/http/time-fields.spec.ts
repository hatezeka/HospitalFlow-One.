import {
  hospitalTimeZoneInput,
  instantInput,
  instantRangeInput,
  localDateInput,
} from './time-fields.js';

describe('Operational date and time input', () => {
  it('validates a calendar date independently of an instant', () => {
    expect(localDateInput.parse('2024-02-29')).toBe('2024-02-29');
    for (const input of [
      '2025-02-29',
      '1900-02-29',
      '2026-04-31',
      '2026-1-03',
      '0000-01-01',
      '2026-01-03T00:00:00Z',
    ]) {
      expect(localDateInput.safeParse(input).success).toBe(false);
    }
  });

  it.each([
    '2026-10-25T02:30:00',
    '2026-03-29',
    '2026-02-30T12:01:00Z',
    '2026-03-29T24:00:00Z',
    '2026-03-29T12:00:60Z',
    '2026-03-29T12:00Z',
    '2026-03-29T12:00:00.1234Z',
    '2026-03-29T12:00:00+0130',
    '2026-03-29T12:00:00-00:00',
    '2026-03-29T12:00:00+14:01',
    '2026-03-29T12:00:00+99:00',
    '0001-01-01T00:00:00+01:00',
    '9999-12-31T23:59:59-01:00',
  ])('rejects invalid or ambiguous instant %s', (input) => {
    expect(instantInput.safeParse(input).success).toBe(false);
  });

  it('compares instants across a DST fold using their explicit offsets', () => {
    const earlier = '2026-10-25T02:30:00+02:00';
    const later = '2026-10-25T02:30:00+01:00';
    expect(
      instantRangeInput.parse({ startsAt: earlier, endsAt: later }),
    ).toEqual({
      startsAt: '2026-10-25T00:30:00.000Z',
      endsAt: '2026-10-25T01:30:00.000Z',
    });
    expect(instantInput.parse('2026-03-29T03:00:00.12+02:00')).toBe(
      '2026-03-29T01:00:00.120Z',
    );
    expect(
      instantRangeInput.safeParse({ startsAt: later, endsAt: earlier }).success,
    ).toBe(false);
    expect(
      instantRangeInput.safeParse({
        startsAt: earlier,
        endsAt: '2026-10-25T00:30:00Z',
      }).success,
    ).toBe(false);
  });

  it('keeps supported database-shaped timezone IDs separate from offsets', () => {
    for (const zone of ['UTC', 'Europe/Berlin', 'US/Eastern', 'Etc/GMT+3']) {
      expect(hospitalTimeZoneInput.parse(zone)).toBe(zone);
    }
    for (const zone of [
      'GMT',
      '+01:00',
      'Europe/Unknown',
      'right/Europe/Berlin',
      ' Europe/Berlin',
    ]) {
      expect(hospitalTimeZoneInput.safeParse(zone).success).toBe(false);
    }
  });
});
