import {
  appointmentInstant,
  bookAppointmentBody,
  bookingScope,
  createScheduleBody,
  reasonBody,
} from './appointment-contracts.js';
import { rethrowAppointmentFailure } from './appointment-errors.js';

describe('Appointment contracts', () => {
  it('preserves valid explicit hospital offsets for PostgreSQL validation', () => {
    const first = '2027-10-31T02:00:00+02:00';
    const second = '2027-10-31T02:00:00+01:00';
    expect(appointmentInstant.parse(first)).toBe(first);
    expect(appointmentInstant.parse(second)).toBe(second);
    expect(appointmentInstant.safeParse('2027-10-31T02:00:00').success).toBe(
      false,
    );
    expect(
      appointmentInstant.safeParse('2027-10-31T02:00:00-00:00').success,
    ).toBe(false);
  });

  it('binds the reception department only to the reception perspective', () => {
    const departmentId = 'd3cf9ff0-7b7b-43ed-9f8e-4d971fc7221c';
    expect(
      bookingScope.safeParse({ perspective: 'reception', departmentId })
        .success,
    ).toBe(true);
    expect(bookingScope.safeParse({ perspective: 'reception' }).success).toBe(
      false,
    );
    expect(
      bookingScope.safeParse({ perspective: 'doctor', departmentId }).success,
    ).toBe(false);
  });

  it('rejects caller-supplied self identity and prohibits a client-selected expired-hold reason', () => {
    const id = 'd3cf9ff0-7b7b-43ed-9f8e-4d971fc7221c';
    expect(
      bookAppointmentBody.safeParse({
        providerId: id,
        appointmentTypeId: id,
        startsAt: '2027-10-31T00:00:00Z',
        patientId: id,
      }).success,
    ).toBe(false);
    expect(
      reasonBody.safeParse({ version: 0, reason: 'HOLD_EXPIRED' }).success,
    ).toBe(false);
  });

  it('preserves exact calendar revision text within PostgreSQL bigint bounds', () => {
    const data = {
      weekday: 1,
      startMinute: 480,
      endMinute: 600,
      validFrom: '2027-01-01',
      validUntil: '2027-03-01',
    };
    const largest = '9223372036854775807';
    expect(
      createScheduleBody.parse({ ...data, calendarRevision: largest })
        .calendarRevision,
    ).toBe(largest);
    expect(
      createScheduleBody.safeParse({
        ...data,
        calendarRevision: '9223372036854775808',
      }).success,
    ).toBe(false);
    expect(
      createScheduleBody.safeParse({ ...data, calendarRevision: '01' }).success,
    ).toBe(false);
  });

  it.each([
    [
      '40001',
      'Appointment calendar revision conflict.',
      'EXPECTED_VERSION_CONFLICT',
    ],
    ['40001', 'Appointment version conflict.', 'EXPECTED_VERSION_CONFLICT'],
    ['23P01', 'Exclusion constraint', 'BUSINESS_STATE_CONFLICT'],
    [
      '23514',
      'Appointment interval is unavailable.',
      'BUSINESS_STATE_CONFLICT',
    ],
    [
      '22007',
      'The wall time and offset do not match the hospital time zone.',
      'REQUEST_VALIDATION_FAILED',
    ],
  ])(
    'maps a known native failure %s to its stable HTTP error',
    (code, message, expected) => {
      expect(() => rethrowAppointmentFailure({ code, message })).toThrow(
        expect.objectContaining({
          response: expect.objectContaining({ code: expected }),
        }),
      );
    },
  );

  it('leaves authorization and unrecognized operational errors to the shared boundary', () => {
    const denied = new Error('Appointment operation denied.');
    expect(() => rethrowAppointmentFailure(denied)).toThrow(denied);
  });
});
