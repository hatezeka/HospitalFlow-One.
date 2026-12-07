import { ApplicationHttpError } from '../../http/application-errors.js';
import {
  databaseErrorCode,
  databaseErrorMessage,
  isNativeIdempotencyConflict,
} from '../database/database-error.js';

export function rethrowRadiologyFailure(error: unknown): never {
  const code = databaseErrorCode(error);
  if (isNativeIdempotencyConflict(error))
    throw new ApplicationHttpError('IDEMPOTENCY_CONFLICT');
  if (
    code === '40001' &&
    databaseErrorMessage(error) === 'Radiology version conflict.'
  )
    throw new ApplicationHttpError('EXPECTED_VERSION_CONFLICT');
  if (code === '22007' || code === '22008')
    throw new ApplicationHttpError('REQUEST_VALIDATION_FAILED');
  if (code === '23505' || code === '23514' || code === '23P01')
    throw new ApplicationHttpError('BUSINESS_STATE_CONFLICT');
  throw error;
}
