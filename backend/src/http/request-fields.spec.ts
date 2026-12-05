import * as z from 'zod';
import {
  booleanQuery,
  boundedInteger,
  decimalText,
  integerQuery,
  uuidInput,
} from './request-fields.js';
import { serializeResponse, utcTimestampOutput } from './response-dto.js';

describe('Reusable field and response contracts', () => {
  const uuid = 'ad6f62a4-3603-4c1b-804a-1251f3bcdd50';

  it('accepts the repository UUID format and normalizes case', () => {
    expect(uuidInput.parse(uuid.toUpperCase())).toBe(uuid);
    expect(uuidInput.parse('12345678-1234-1234-1234-123456789abc')).toBe(
      '12345678-1234-1234-1234-123456789abc',
    );
  });

  it.each([
    '00000000-0000-0000-0000-000000000000',
    uuid.replaceAll('-', ''),
    '{' + uuid + '}',
    uuid + '\n',
    [uuid],
    null,
  ])('rejects a noncanonical UUID input %j', (value) => {
    expect(uuidInput.safeParse(value).success).toBe(false);
  });

  it('bounds numeric values and parses only declared query representations', () => {
    const input = boundedInteger(-2, 10);
    expect(input.parse(-2)).toBe(-2);
    expect(input.parse(10)).toBe(10);
    expect(integerQuery(-2, 10).parse('-2')).toBe(-2);
    expect(integerQuery(-2, 10).parse('0')).toBe(0);
    expect(booleanQuery.parse('false')).toBe(false);
    expect(booleanQuery.parse('true')).toBe(true);
    for (const value of [NaN, Infinity, -Infinity, -3, 11, 1.5, '1', null]) {
      expect(input.safeParse(value).success).toBe(false);
    }
    for (const value of [
      '01',
      '+1',
      ' 1',
      '1\n',
      '1.0',
      '1e0',
      '-0',
      '0x1',
      '11',
      '',
      ['1', '1'],
      '9007199254740992',
    ]) {
      expect(integerQuery(-2, 10).safeParse(value).success).toBe(false);
    }
    for (const value of ['TRUE', '0', 'yes', '', ['true', 'false'], true]) {
      expect(booleanQuery.safeParse(value).success).toBe(false);
    }
  });

  it('keeps decimal text exact up to the declared precision and scale', () => {
    const quantity = decimalText(24, 6);
    for (const value of [
      '999999999999999999.123456',
      '0.000001',
      '1.200000',
      '-1.2',
      '0',
    ]) {
      expect(quantity.parse(value)).toBe(value);
    }
    for (const value of [
      1.2,
      '1e-6',
      '1.0000001',
      '1000000000000000000',
      '.1',
      '1.',
      '01',
      '+1',
      '1\n',
      'NaN',
      'Infinity',
    ]) {
      expect(quantity.safeParse(value).success).toBe(false);
    }
    expect(decimalText(2, 2).parse('0.12')).toBe('0.12');
    expect(decimalText(2, 2).safeParse('1').success).toBe(false);
    expect(decimalText(2, 0).safeParse('1.0').success).toBe(false);
    expect(() => decimalText(3, 4)).toThrow(RangeError);
  });

  it('projects explicit nested fields and serializes timestamps without exposing internal values', () => {
    const schema = z.object({
      id: uuidInput,
      receivedAt: utcTimestampOutput,
      details: z.object({
        quantity: decimalText(24, 6),
        note: z.string().nullable(),
      }),
    });
    const result = {
      id: uuid.toUpperCase(),
      receivedAt: new Date('2026-10-25T02:30:00+02:00'),
      details: {
        quantity: '999999999999999999.123456',
        note: null,
        internal: 'synthetic-hidden-detail',
      },
      credentials: 'synthetic-hidden-token',
    };
    expect(serializeResponse(schema, result)).toEqual({
      id: uuid,
      receivedAt: '2026-10-25T00:30:00.000Z',
      details: { quantity: '999999999999999999.123456', note: null },
    });
    expect(() =>
      serializeResponse(schema, { ...result, id: 'synthetic-hidden-detail' }),
    ).toThrow('Internal Server Error');
  });
});
