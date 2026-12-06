import { ApplicationHttpError } from '../../http/application-errors.js';
import {
  databaseErrorCode,
  databaseErrorMessage,
  isNativeIdempotencyConflict,
} from '../database/database-error.js';

const scheduleConflicts = new Set([
  'Provider is ineligible for this department.',
  'Schedule is retired or has active reservations.',
  'Exception requires a valid interval ending in the future.',
  'The exception conflicts with an active reservation.',
  'Exception is retired or has active reservations.',
  'Provider is ineligible for this appointment.',
  'Appointment type is inactive.',
  'Appointment interval is unavailable.',
  'Confirmation requires a live request and active type.',
  'Requested interval is unavailable.',
  'Rejection requires a live request.',
  'Appointment is past the cancellation boundary.',
  'Appointment is outside the check-in window.',
  'Consultation requires check-in and the scheduled start.',
  'Consultation has not started.',
  'No-show requires an elapsed confirmed appointment.',
  'Hold has not expired.',
  'Appointment cannot be rescheduled without a live reservation and reason.',
  'Rescheduling requires a different interval or provider.',
]);

export function rethrowAppointmentFailure(error: unknown): never {
  const code = databaseErrorCode(error);
  const message = databaseErrorMessage(error);
  if (isNativeIdempotencyConflict(error)) {
    throw new ApplicationHttpError('IDEMPOTENCY_CONFLICT');
  }
  if (
    code === '40001' &&
    (message === 'Appointment version conflict.' ||
      message === 'Appointment calendar revision conflict.')
  ) {
    throw new ApplicationHttpError('EXPECTED_VERSION_CONFLICT');
  }
  if (
    code === '22007' ||
    code === '22008' ||
    code === '22023' ||
    message === 'Availability requires a positive interval of at most 31 days.'
  ) {
    throw new ApplicationHttpError('REQUEST_VALIDATION_FAILED');
  }
  if (
    code === '23P01' ||
    (code === '23514' && message && scheduleConflicts.has(message)) ||
    (code === '23505' &&
      message?.includes('appointments_one_consultation_per_provider'))
  ) {
    throw new ApplicationHttpError('BUSINESS_STATE_CONFLICT');
  }
  throw error;
}
