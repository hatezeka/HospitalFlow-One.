import type {
  HospitalContextResponse,
  HospitalPermissionsResponse,
  IdentityHospitalsResponse,
  IdentityProfileResponse,
} from '../api/contracts';

/**
 * Replaceable boundary between presentation and identity data.
 *
 * Implementations:
 *  - `createSyntheticIdentityGateway` (fixtures/synthetic) — development
 *    showcase and tests only. Clearly labelled, never authoritative.
 *  - P16.10: an HTTP adapter for the published operations
 *    GET /identity/profile, GET /identity/hospitals,
 *    GET /hospitals/context and GET /hospitals/permissions (with
 *    `X-Hospital-Id` and a verified Supabase Bearer token).
 *
 * The frontend must not read IAM tables directly (no Supabase `.from()` /
 * `.rpc()` for roles or permissions).
 */
export interface IdentityGateway {
  readonly kind: 'synthetic-fixture' | 'api';
  getProfile(): Promise<IdentityProfileResponse>;
  listHospitals(): Promise<IdentityHospitalsResponse>;
  getContext(hospitalId: string): Promise<HospitalContextResponse>;
  listPermissions(hospitalId: string): Promise<HospitalPermissionsResponse>;
}
