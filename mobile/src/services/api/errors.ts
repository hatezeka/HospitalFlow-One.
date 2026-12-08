import type { TranslationKey } from '@/localization/translator';

import { apiErrorCodes, type ApiErrorCode } from './error-codes.generated';

/**
 * Presentation categories for backend error codes. The code itself stays a
 * machine value; only the category decides which translated message and
 * recovery action the UI offers.
 */
export type ApiErrorCategory =
  | 'authentication'
  | 'permission'
  | 'hospitalContext'
  | 'validation'
  | 'conflict'
  | 'notFound'
  | 'unavailable'
  | 'outcomeUnknown'
  | 'unknown';

const CATEGORY: Readonly<Record<ApiErrorCode, ApiErrorCategory>> = {
  AUTH_CONTEXT_MISSING: 'authentication',
  AUTH_CREDENTIALS_MALFORMED: 'authentication',
  AUTH_CREDENTIALS_MISSING: 'authentication',
  AUTH_TOKEN_EXPIRED: 'authentication',
  AUTH_TOKEN_INVALID: 'authentication',
  AUTH_TOKEN_NOT_YET_VALID: 'authentication',
  AUTH_TOKEN_UNTRUSTED: 'authentication',
  APPLICATION_PROFILE_DISABLED: 'permission',
  APPLICATION_PROFILE_MISSING: 'permission',
  HOSPITAL_ACCESS_DENIED: 'permission',
  PERMISSION_DENIED: 'permission',
  HOSPITAL_CONTEXT_AMBIGUOUS: 'hospitalContext',
  HOSPITAL_CONTEXT_INVALID: 'hospitalContext',
  HOSPITAL_CONTEXT_MISMATCH: 'hospitalContext',
  HOSPITAL_CONTEXT_REQUIRED: 'hospitalContext',
  CURSOR_INVALID: 'validation',
  IDEMPOTENCY_KEY_INVALID: 'validation',
  IDEMPOTENCY_KEY_REQUIRED: 'validation',
  REQUEST_BODY_INVALID: 'validation',
  REQUEST_BODY_TOO_LARGE: 'validation',
  REQUEST_CONTENT_UNSUPPORTED: 'validation',
  REQUEST_PATH_INVALID: 'validation',
  REQUEST_VALIDATION_FAILED: 'validation',
  RESOURCE_ID_INVALID: 'validation',
  RESOURCE_VERSION_INVALID: 'validation',
  BUSINESS_STATE_CONFLICT: 'conflict',
  DATABASE_TRANSACTION_CONFLICT: 'conflict',
  EXPECTED_VERSION_CONFLICT: 'conflict',
  HOSPITAL_TRANSACTION_CONFLICT: 'conflict',
  IDEMPOTENCY_CONFLICT: 'conflict',
  PROFILE_MAPPING_CONFLICT: 'conflict',
  RESOURCE_NOT_FOUND: 'notFound',
  AUTHORIZATION_CONFIGURATION_INVALID: 'unavailable',
  AUTHORIZATION_UNAVAILABLE: 'unavailable',
  AUTH_PROVIDER_INVALID_RESPONSE: 'unavailable',
  AUTH_PROVIDER_TIMEOUT: 'unavailable',
  AUTH_PROVIDER_UNAVAILABLE: 'unavailable',
  AUTH_VERIFICATION_FAILED: 'unavailable',
  DATABASE_UNAVAILABLE: 'unavailable',
  HOSPITAL_CONTEXT_UNAVAILABLE: 'unavailable',
  HOSPITAL_TRANSACTION_FAILED: 'unavailable',
  HTTP_REQUEST_REJECTED: 'validation',
  HTTP_SERVICE_FAILURE: 'unavailable',
  INTERNAL_ERROR: 'unknown',
  PROFILE_INFRASTRUCTURE_UNAVAILABLE: 'unavailable',
  // P15 realtime (SSE) codes: 429 capacity reached and 503 unavailable (ERROR_CODES.json).
  REALTIME_CAPACITY_REACHED: 'unavailable',
  REALTIME_UNAVAILABLE: 'unavailable',
  TRANSACTION_OUTCOME_UNKNOWN: 'outcomeUnknown',
};

export const ERROR_MESSAGE_KEY: Readonly<Record<ApiErrorCategory, TranslationKey>> = {
  authentication: 'apiError.authentication',
  permission: 'apiError.permission',
  hospitalContext: 'apiError.hospitalContext',
  validation: 'apiError.validation',
  conflict: 'apiError.conflict',
  notFound: 'apiError.notFound',
  unavailable: 'apiError.unavailable',
  outcomeUnknown: 'apiError.outcomeUnknown',
  unknown: 'apiError.unknown',
};

const KNOWN = new Set<string>(apiErrorCodes);

export function isApiErrorCode(value: unknown): value is ApiErrorCode {
  return typeof value === 'string' && KNOWN.has(value);
}

export type PresentableError = {
  /** Machine code if the backend sent a recognised one; never translated. */
  readonly code: ApiErrorCode | null;
  readonly category: ApiErrorCategory;
  readonly messageKey: TranslationKey;
  /** Server-confirmed correlation id, safe to show for support. */
  readonly requestId: string | null;
  /** Whether simply repeating the request is reasonable. */
  readonly retryable: boolean;
};

/**
 * Turn an unknown error body (Legacy or Versioned envelope, or anything else)
 * into a presentable, translated-by-key error. Server `message` text is not
 * shown to users: it is English, may change, and is not localized.
 */
export function toPresentableError(body: unknown, requestIdHeader?: string | null): PresentableError {
  let code: ApiErrorCode | null = null;
  let requestId: string | null = requestIdHeader ?? null;
  let retryableFlag = false;

  if (body && typeof body === 'object') {
    const legacy = body as { code?: unknown };
    const versioned = body as { error?: { code?: unknown; retryable?: unknown }; meta?: { requestId?: unknown } };
    if (isApiErrorCode(legacy.code)) code = legacy.code;
    else if (versioned.error && isApiErrorCode(versioned.error.code)) code = versioned.error.code;
    if (versioned.error?.retryable === true) retryableFlag = true;
    if (typeof versioned.meta?.requestId === 'string') requestId = versioned.meta.requestId;
  }

  const category: ApiErrorCategory = code ? CATEGORY[code] : 'unknown';
  // An unknown outcome is never blindly retryable: the first attempt may have succeeded.
  const retryable = category === 'outcomeUnknown' ? false : retryableFlag || category === 'unavailable';
  return { code, category, messageKey: ERROR_MESSAGE_KEY[category], requestId, retryable };
}
