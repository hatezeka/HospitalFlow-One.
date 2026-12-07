/**
 * Hand-transcribed response shapes for the identity/context operations the
 * presentation layer needs. Source: docs/architecture/openapi.json (OpenAPI
 * 3.1.2, P07 checkpoint 974448236df38211f291b32618c1d18f4d2878e2).
 *
 * P16.10 replaces this file with types GENERATED from the OpenAPI document.
 * No other endpoint is described here on purpose: P16.01 does not call the
 * backend.
 */
import type { ApiErrorCode } from './error-codes.generated';

/** Header that selects the hospital transaction context (required on /hospitals/*). */
export const HOSPITAL_CONTEXT_HEADER = 'X-Hospital-Id';
/** Optional client correlation hint; the server echoes the confirmed id. */
export const REQUEST_ID_HEADER = 'X-Request-Id';
/** Required by mutating workflow operations. */
export const IDEMPOTENCY_KEY_HEADER = 'Idempotency-Key';

/** GET /auth/me */
export type AuthMeResponse = { readonly user: { readonly id: string; readonly email: string | null } };
/** GET /identity/profile */
export type IdentityProfileResponse = {
  readonly profile: { readonly id: string; readonly displayName: string; readonly status: 'ACTIVE' };
};
/** GET /identity/hospitals */
export type IdentityHospitalsResponse = {
  readonly hospitals: readonly { readonly hospitalId: string; readonly membershipId: string }[];
};
/** GET /hospitals/context (with X-Hospital-Id) */
export type HospitalContextResponse = {
  readonly context: { readonly hospitalId: string; readonly membershipId: string };
};
/** GET /hospitals/context/metadata (with X-Hospital-Id; INT-01 ea0aa30c). */
export type HospitalContextMetadataResponse = {
  readonly hospital: { readonly hospitalId: string; readonly name: string; readonly timeZone: string };
};
/** GET /hospitals/permissions (with X-Hospital-Id). Items are permission codes. */
export type HospitalPermissionsResponse = { readonly permissions: readonly string[] };

/** components.schemas.LegacyError */
export type LegacyErrorBody = {
  readonly statusCode: number;
  readonly code: ApiErrorCode;
  readonly message: string;
  readonly error?: string;
};
/** components.schemas.VersionedError */
export type VersionedErrorBody = {
  readonly error: {
    readonly code: ApiErrorCode;
    readonly message: string;
    readonly details?: readonly { readonly path: string; readonly code: 'INVALID_FIELD' }[];
    readonly retryable?: true;
  };
  readonly meta: { readonly requestId: string };
};

/** The canonical UUID form the backend accepts (nonzero, 36 chars). */
const UUID = /^(?!00000000-0000-0000-0000-000000000000$)[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$/;

export function isBackendUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}
