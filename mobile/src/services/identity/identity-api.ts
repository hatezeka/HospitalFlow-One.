/**
 * Identity and hospital-context operations over the typed API client
 * (P16.03, MOB-NAV-07 / MOB-NAV-08 / MOB-NAV-10).
 *
 * Five published operations, nothing else:
 *   getOwnIdentity              GET /auth/me                (verified token subject)
 *   getOwnProfile               GET /identity/profile       (active application profile)
 *   listOwnHospitalMemberships  GET /identity/hospitals     (memberships)
 *   getHospitalContext          GET /hospitals/context      (X-Hospital-Id)
 *   listOwnEffectivePermissions GET /hospitals/permissions  (X-Hospital-Id)
 *   getHospitalContextMetadata  GET /hospitals/context/metadata (X-Hospital-Id; INT-01, P16.06.01)
 *
 * Each success body is checked at runtime before use. Identity is never
 * derived from client-side auth metadata (Supabase `user_metadata`, roles,
 * `user_roles`): only these server responses count.
 */
import type { ApiClient, ApiFailure, ApiResult } from '../api/client/api-client';
import {
  isBackendUuid,
  type AuthMeResponse,
  type HospitalContextMetadataResponse,
  type HospitalContextResponse,
  type HospitalPermissionsResponse,
  type IdentityHospitalsResponse,
  type IdentityProfileResponse,
} from '../api/contracts';
import type { IdentityGateway } from './identity-gateway';

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const hasOnlyKeys = (v: Record<string, unknown>, keys: readonly string[]) => Object.keys(v).every((k) => keys.includes(k));

export function isAuthMeResponse(body: unknown): body is AuthMeResponse {
  if (!isObject(body) || !isObject(body.user)) return false;
  const { id, email } = body.user;
  return isBackendUuid(id) && (email === null || typeof email === 'string');
}

export function isIdentityProfileResponse(body: unknown): body is IdentityProfileResponse {
  if (!isObject(body) || !isObject(body.profile)) return false;
  const { id, displayName, status } = body.profile;
  return isBackendUuid(id) && typeof displayName === 'string' && displayName.trim().length > 0 && status === 'ACTIVE';
}

export function isIdentityHospitalsResponse(body: unknown): body is IdentityHospitalsResponse {
  if (!isObject(body) || !Array.isArray(body.hospitals)) return false;
  const seen = new Set<string>();
  for (const item of body.hospitals as unknown[]) {
    if (!isObject(item) || !hasOnlyKeys(item, ['hospitalId', 'membershipId'])) return false;
    if (!isBackendUuid(item.hospitalId) || !isBackendUuid(item.membershipId)) return false;
    const key = item.hospitalId.toLowerCase();
    if (seen.has(key)) return false; // one membership per hospital; duplicates are ambiguous
    seen.add(key);
  }
  return true;
}

export function isHospitalContextResponse(body: unknown): body is HospitalContextResponse {
  if (!isObject(body) || !isObject(body.context)) return false;
  return isBackendUuid(body.context.hospitalId) && isBackendUuid(body.context.membershipId);
}

/**
 * `GET /hospitals/context/metadata` (INT-01): exactly
 * `{ hospital: { hospitalId, name, timeZone } }` with no other field
 * (`additionalProperties: false`), name 1..200, timeZone 1..64. The zone is
 * NOT constrained to IANA by the schema; `hospitalTimezoneFromApi` validates
 * it separately and fails closed.
 */
export function isHospitalContextMetadataResponse(body: unknown): body is HospitalContextMetadataResponse {
  if (!isObject(body) || !hasOnlyKeys(body, ['hospital']) || !isObject(body.hospital)) return false;
  const h = body.hospital;
  if (!hasOnlyKeys(h, ['hospitalId', 'name', 'timeZone'])) return false;
  return (
    isBackendUuid(h.hospitalId) &&
    typeof h.name === 'string' &&
    h.name.length >= 1 &&
    h.name.length <= 200 &&
    h.name.trim().length > 0 &&
    typeof h.timeZone === 'string' &&
    h.timeZone.length >= 1 &&
    h.timeZone.length <= 64
  );
}

/** Shape only. Unknown codes are kept and later isolated by `parseEffectivePermissions`. */
export function isHospitalPermissionsResponse(body: unknown): body is HospitalPermissionsResponse {
  return isObject(body) && Array.isArray(body.permissions) && body.permissions.every((p) => typeof p === 'string');
}

export type IdentityApi = {
  getIdentity(signal?: AbortSignal): Promise<ApiResult<AuthMeResponse>>;
  getProfile(signal?: AbortSignal): Promise<ApiResult<IdentityProfileResponse>>;
  listHospitals(signal?: AbortSignal): Promise<ApiResult<IdentityHospitalsResponse>>;
  getContext(hospitalId: string, signal?: AbortSignal): Promise<ApiResult<HospitalContextResponse>>;
  listPermissions(hospitalId: string, signal?: AbortSignal): Promise<ApiResult<HospitalPermissionsResponse>>;
  /**
   * INT-01. Optional so session doubles written before INT-01 stay valid;
   * without it the session reports the metadata as unavailable (never invented).
   */
  getContextMetadata?(hospitalId: string, signal?: AbortSignal): Promise<ApiResult<HospitalContextMetadataResponse>>;
};

export function createIdentityApi(client: ApiClient): IdentityApi {
  return {
    getIdentity: (signal) => client.call('getOwnIdentity', { signal, validate: isAuthMeResponse }),
    getProfile: (signal) => client.call('getOwnProfile', { signal, validate: isIdentityProfileResponse }),
    listHospitals: (signal) => client.call('listOwnHospitalMemberships', { signal, validate: isIdentityHospitalsResponse }),
    getContext: (hospitalId, signal) =>
      client.call('getHospitalContext', { hospitalId, signal, validate: isHospitalContextResponse }),
    listPermissions: (hospitalId, signal) =>
      client.call('listOwnEffectivePermissions', { hospitalId, signal, validate: isHospitalPermissionsResponse }),
    getContextMetadata: (hospitalId, signal) =>
      client.call('getHospitalContextMetadata', { hospitalId, signal, validate: isHospitalContextMetadataResponse }),
  };
}

export class IdentityRequestError extends Error {
  readonly failure: ApiFailure;
  constructor(failure: ApiFailure) {
    super(`Identity request failed (${failure.kind}${failure.error.code ? `: ${failure.error.code}` : ''}).`);
    this.name = 'IdentityRequestError';
    this.failure = failure;
  }
}

async function unwrap<T>(result: Promise<ApiResult<T>>): Promise<T> {
  const r = await result;
  if (!r.ok) throw new IdentityRequestError(r);
  return r.data;
}

/** `IdentityGateway` adapter (the boundary P16.01 defined) backed by the real API. */
export function createApiIdentityGateway(api: IdentityApi): IdentityGateway {
  return {
    kind: 'api',
    getProfile: () => unwrap(api.getProfile()),
    listHospitals: () => unwrap(api.listHospitals()),
    getContext: (hospitalId) => unwrap(api.getContext(hospitalId)),
    listPermissions: (hospitalId) => unwrap(api.listPermissions(hospitalId)),
  };
}
