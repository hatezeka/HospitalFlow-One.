import {
  Catch,
  HttpException,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  databaseFailureKind,
  isRetryableDatabaseConflict,
} from '../modules/database/database-error.js';
import { isVersionedApiPath } from './api-routes.js';
import {
  ApplicationHttpError,
  errorBody,
  isApplicationErrorCode,
  type ApiErrorResponse,
  type ApplicationErrorCode,
} from './application-errors.js';
import { requestId, REQUEST_ID_HEADER } from './request-context.js';

const statusCodes: Readonly<Partial<Record<number, ApplicationErrorCode>>> = {
  401: 'AUTH_TOKEN_INVALID',
  403: 'PERMISSION_DENIED',
  404: 'RESOURCE_NOT_FOUND',
  409: 'BUSINESS_STATE_CONFLICT',
  413: 'REQUEST_BODY_TOO_LARGE',
  415: 'REQUEST_CONTENT_UNSUPPORTED',
  500: 'INTERNAL_ERROR',
  503: 'HTTP_SERVICE_FAILURE',
};

function normalizeError(exception: unknown) {
  if (!(exception instanceof HttpException)) {
    switch (databaseFailureKind(exception)) {
      case 'unavailable':
      case 'database-access':
      case 'authorization-denied':
        return errorBody('DATABASE_UNAVAILABLE');
      case 'transaction-conflict':
        return {
          ...errorBody('DATABASE_TRANSACTION_CONFLICT'),
          ...(isRetryableDatabaseConflict(exception) && {
            retryable: true as const,
          }),
        };
      default:
        return errorBody('INTERNAL_ERROR');
    }
  }

  const status = exception.getStatus();
  const supplied = exception.getResponse();
  if (!Number.isInteger(status) || status < 400 || status > 599)
    return errorBody('INTERNAL_ERROR');

  const code =
    supplied && typeof supplied === 'object' && 'code' in supplied
      ? supplied.code
      : undefined;
  if (isApplicationErrorCode(code)) {
    const declared = errorBody(code);
    if (declared.statusCode === status) return declared;
  }

  return {
    ...errorBody(
      statusCodes[status] ??
        (status < 500 ? 'HTTP_REQUEST_REJECTED' : 'HTTP_SERVICE_FAILURE'),
    ),
    statusCode: status,
  };
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const id = requestId(request);
    // Express strips the mount prefix while dispatching router-level 404s.
    const path = request.baseUrl + request.path;
    const normalized = normalizeError(exception);
    const { statusCode, code, message } = normalized;

    if (statusCode >= 500) {
      const diagnostic = { requestId: id, statusCode, code };
      if (statusCode === 503) this.logger.warn(diagnostic);
      else this.logger.error(diagnostic);
    }
    if (response.headersSent) {
      response.end();
      return;
    }

    response.setHeader(REQUEST_ID_HEADER, id);
    response.setHeader('Cache-Control', 'no-store');
    if (statusCode === 401 && !response.hasHeader('WWW-Authenticate')) {
      response.setHeader('WWW-Authenticate', 'Bearer');
    }

    if (isVersionedApiPath(path)) {
      const options =
        exception instanceof ApplicationHttpError
          ? exception.publicInfo
          : undefined;
      const retryable =
        options?.retryable ||
        ('retryable' in normalized && normalized.retryable === true);
      const body: ApiErrorResponse = {
        error: {
          code,
          message,
          ...(code === 'REQUEST_VALIDATION_FAILED' &&
            options?.details?.length && { details: options.details }),
          ...(retryable && { retryable: true }),
        },
        meta: { requestId: id },
      };
      response.status(statusCode).json(body);
      return;
    }

    // The existing readiness endpoint deliberately has a smaller legacy payload.
    if (statusCode === 503 && /^\/health\/ready\/?$/i.test(path)) {
      response
        .status(503)
        .json({ status: 'unavailable', database: 'unavailable' });
      return;
    }
    const legacyLabel = 'error' in normalized ? normalized.error : undefined;
    response
      .status(statusCode)
      .json({
        statusCode,
        code,
        message,
        ...(legacyLabel && { error: legacyLabel }),
      });
  }
}
