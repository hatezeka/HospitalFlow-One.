import { ApplicationHttpError } from '../../http/application-errors.js';
import {
  databaseErrorCode,
  databaseErrorMessage,
} from '../database/database-error.js';

export function rethrowCareFailure(error: unknown): never {
  const code = databaseErrorCode(error);
  const message = databaseErrorMessage(error);

  if (
    code === '40001' &&
    (message === 'Patient contact version conflict.' ||
      message === 'Current location changed. Read and confirm the intended operation.')
  ) {
    throw new ApplicationHttpError('EXPECTED_VERSION_CONFLICT');
  }
  if (
    code === '23514' &&
    message === 'An active patient in the same hospital is required.'
  ) {
    throw new ApplicationHttpError('RESOURCE_NOT_FOUND');
  }
  if (code === '23514' || code === '23505' || code === '23503') {
    throw new ApplicationHttpError('BUSINESS_STATE_CONFLICT');
  }
  throw error;
}
