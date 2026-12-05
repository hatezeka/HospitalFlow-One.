import type { IncomingMessage } from 'node:http';
import { isNonNilUuid } from '../shared/identifier.js';
import { ApplicationHttpError } from './application-errors.js';

export const IDEMPOTENCY_KEY_HEADER = 'Idempotency-Key';

export function requireIdempotencyKey(
  request: Pick<IncomingMessage, 'headers' | 'headersDistinct'>,
): string {
  const supplied = request.headers['idempotency-key'];
  if ((request.headersDistinct?.['idempotency-key']?.length ?? 0) > 1) {
    throw new ApplicationHttpError('IDEMPOTENCY_KEY_INVALID');
  }
  if (supplied === undefined) {
    throw new ApplicationHttpError('IDEMPOTENCY_KEY_REQUIRED');
  }
  if (!isNonNilUuid(supplied)) {
    throw new ApplicationHttpError('IDEMPOTENCY_KEY_INVALID');
  }
  return supplied.toLowerCase();
}
