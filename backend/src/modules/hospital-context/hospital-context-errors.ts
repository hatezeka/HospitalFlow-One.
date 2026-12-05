import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  InternalServerErrorException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  ApplicationHttpError,
  errorBody,
} from '../../http/application-errors.js';
import { authorizationUnavailable } from '../authorization/authorization-errors.js';
import {
  databaseFailureKind,
  isRetryableDatabaseConflict,
} from '../database/database-error.js';
import {
  RuntimePrincipalUnavailable,
  RuntimeTransactionReadOnly,
  UnknownTransactionOutcome,
} from '../database/database.service.js';

export function missingHospital() {
  return new BadRequestException(errorBody('HOSPITAL_CONTEXT_REQUIRED'));
}

export function invalidHospital(ambiguous = false) {
  return new BadRequestException(
    errorBody(
      ambiguous ? 'HOSPITAL_CONTEXT_AMBIGUOUS' : 'HOSPITAL_CONTEXT_INVALID',
    ),
  );
}

export function hospitalDenied() {
  return new ForbiddenException(errorBody('HOSPITAL_ACCESS_DENIED'));
}

export function hospitalMismatch() {
  return new ConflictException(errorBody('HOSPITAL_CONTEXT_MISMATCH'));
}

export class RetryableHospitalTransactionConflict extends ApplicationHttpError {
  constructor() {
    super('HOSPITAL_TRANSACTION_CONFLICT', { retryable: true });
  }
}

export function safeHospitalFailure(
  error: unknown,
  operation = false,
): HttpException {
  if (error instanceof HttpException) return error;
  if (error instanceof RuntimeTransactionReadOnly)
    return authorizationUnavailable();
  if (error instanceof UnknownTransactionOutcome)
    return new ApplicationHttpError('TRANSACTION_OUTCOME_UNKNOWN');

  const kind = databaseFailureKind(error);
  if (kind === 'authorization-denied') return hospitalDenied();
  if (kind === 'transaction-conflict') {
    return isRetryableDatabaseConflict(error)
      ? new RetryableHospitalTransactionConflict()
      : new ApplicationHttpError('HOSPITAL_TRANSACTION_CONFLICT');
  }
  if (
    !operation ||
    error instanceof RuntimePrincipalUnavailable ||
    kind === 'database-access' ||
    kind === 'unavailable'
  ) {
    return new ServiceUnavailableException(
      errorBody('HOSPITAL_CONTEXT_UNAVAILABLE'),
    );
  }
  return new InternalServerErrorException(
    errorBody('HOSPITAL_TRANSACTION_FAILED'),
  );
}
