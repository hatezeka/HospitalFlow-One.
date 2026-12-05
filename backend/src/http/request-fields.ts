import * as z from 'zod';
import { nonNilUuidPattern, UUID_LENGTH } from '../shared/identifier.js';

export const uuidInput = z
  .string()
  .length(UUID_LENGTH)
  .regex(nonNilUuidPattern)
  .toLowerCase()
  .meta({ format: 'uuid' });

export function boundedInteger(minimum: number, maximum: number) {
  return z.int().min(minimum).max(maximum);
}

export function integerQuery(minimum: number, maximum: number) {
  return z
    .string()
    .max(17)
    .regex(/^(?:0|-?[1-9]\d*)$/)
    .transform(Number)
    .pipe(boundedInteger(minimum, maximum))
    .meta({
      description: 'Canonical integer text. The parsed value must be within the indicated bounds.',
      'x-integer-range': { minimum, maximum },
    });
}

export const booleanQuery = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true');

const decimalPattern = /^-?(0|[1-9]\d*)(?:\.(\d+))?$/;

export function decimalText(precision: number, scale: number) {
  if (
    !Number.isSafeInteger(precision) ||
    !Number.isInteger(scale) ||
    precision < 1 ||
    scale < 0 ||
    scale > precision
  ) {
    throw new RangeError('Invalid decimal precision or scale.');
  }

  return z
    .string()
    .max(precision + 3)
    .refine((value) => {
      const parts = decimalPattern.exec(value);
      if (!parts) return false;
      const [, whole, fraction = ''] = parts;
      const integerDigits = whole === '0' ? 0 : whole.length;
      return integerDigits <= precision - scale && fraction.length <= scale;
    })
    .meta({
      pattern: decimalPattern.source,
      description: 'Exact base-ten text. The precision and scale are checked after parsing.',
      'x-decimal': { precision, scale },
    });
}
