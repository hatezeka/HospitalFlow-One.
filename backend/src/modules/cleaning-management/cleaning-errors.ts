import { ApplicationHttpError } from '../../http/application-errors.js';
import {
  databaseErrorCode,
  databaseErrorMessage,
  isNativeIdempotencyConflict,
} from '../database/database-error.js';

export function rethrowCleaningFailure(error: unknown): never {
  const code = databaseErrorCode(error);
  if (isNativeIdempotencyConflict(error)) {
    throw new ApplicationHttpError('IDEMPOTENCY_CONFLICT');
  }
  const message = databaseErrorMessage(error);
  if (
    code === '40001' &&
    (message === 'Cleaning version conflict.' ||
      message === 'Workflow version conflict.')
  ) {
    throw new ApplicationHttpError('EXPECTED_VERSION_CONFLICT');
  }
  if (code === '22023' || code === '22007' || code === '22008') {
    throw new ApplicationHttpError('REQUEST_VALIDATION_FAILED');
  }
  if (code === '23514' || code === '23505') {
    throw new ApplicationHttpError('BUSINESS_STATE_CONFLICT');
  }
  throw error;
}
