import * as z from 'zod';

const notYearZero = (value: string) => !value.startsWith('0000-');
const supportedYear = { not: { pattern: '^0000-' } };
export const localDateInput = z.iso.date().refine(notYearZero).meta(supportedYear);
export const utcTimestampText = z.iso
  .datetime({ precision: 3 })
  .refine(notYearZero)
  .meta(supportedYear);

const instantPattern =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/;
const earliestInstant = Date.parse('0001-01-01T00:00:00.000Z');
const latestInstant = Date.parse('9999-12-31T23:59:59.999Z');

export const instantInput = z.iso
  .datetime({ offset: true })
  .refine(
    (value) =>
      instantPattern.test(value) &&
      notYearZero(value) &&
      !value.endsWith('-00:00'),
  )
  .transform((value) => Date.parse(value))
  .pipe(z.number().min(earliestInstant).max(latestInstant))
  .transform((milliseconds) => new Date(milliseconds).toISOString())
  .meta({
    allOf: [
      { pattern: instantPattern.source },
      supportedYear,
      { not: { pattern: '-00:00$' } },
    ],
    description: 'The instant is normalized to UTC. Its UTC year must be between 0001 and 9999.',
  });

export const instantRangeInput = z
  .strictObject({ startsAt: instantInput, endsAt: instantInput })
  .refine(({ startsAt, endsAt }) => startsAt < endsAt)
  .describe('startsAt must be earlier than endsAt after UTC normalization.');

export const hospitalTimeZoneInput = z
  .string()
  .max(64)
  .describe('An IANA time zone recognized by the server or UTC. posix/ and right/ are excluded.')
  .regex(/^(?:UTC|[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+)+)$/)
  .refine((value) => {
    if (/^(?:posix|right)\//i.test(value)) return false;
    try {
      new Intl.DateTimeFormat('en', { timeZone: value });
      return true;
    } catch {
      return false;
    }
  });
