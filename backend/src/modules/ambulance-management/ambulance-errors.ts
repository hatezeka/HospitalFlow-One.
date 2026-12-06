import { ApplicationHttpError } from '../../http/application-errors.js';
import {
  databaseErrorCode,
  databaseErrorMessage,
  isNativeIdempotencyConflict,
} from '../database/database-error.js';

export function rethrowAmbulanceFailure(error: unknown): never {
  const code = databaseErrorCode(error);
  if (isNativeIdempotencyConflict(error)) {
    throw new ApplicationHttpError('IDEMPOTENCY_CONFLICT');
  }
  if (
    code === '40001' &&
    databaseErrorMessage(error) === 'Ambulance version conflict.'
  ) {
    throw new ApplicationHttpError('EXPECTED_VERSION_CONFLICT');
  }
  if (code === '23514' || code === '23505') {
    throw new ApplicationHttpError('BUSINESS_STATE_CONFLICT');
  }
  throw error;
}
