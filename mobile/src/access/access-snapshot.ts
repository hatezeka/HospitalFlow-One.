import { satisfies, type EffectivePermissions, type PermissionRequirement } from './permissions';

/** Shape of `GET /identity/profile` → `profile`. */
export type IdentityProfile = {
  readonly id: string;
  readonly displayName: string;
  readonly status: 'ACTIVE';
};

/** One entry of `GET /identity/hospitals` → `hospitals[]` (display name is UI-supplied). */
export type HospitalMembership = {
  readonly hospitalId: string;
  readonly membershipId: string;
  readonly displayName?: string;
};

/** Where a snapshot came from. Only `api` may ever back a production screen. */
export type AccessSource = 'synthetic-fixture' | 'api';

export type AccessSnapshot =
  | { readonly status: 'unresolved' }
  | { readonly status: 'error'; readonly reason: string }
  | {
      readonly status: 'resolved';
      readonly source: AccessSource;
      readonly profile: IdentityProfile;
      readonly memberships: readonly HospitalMembership[];
      /** Hospital sent as `X-Hospital-Id`; `null` until the user picks one. */
      readonly selectedHospitalId: string | null;
      /** Permissions fetched for `permissions.hospitalId`. */
      readonly permissions: EffectivePermissions | null;
    };

export const UNRESOLVED_ACCESS: AccessSnapshot = { status: 'unresolved' };

/**
 * Can the UI PRESENT something guarded by `requirement`?
 *
 * Returns false unless identity is resolved, a hospital is selected, that
 * hospital is one of the caller's memberships, and the permissions were
 * loaded for that same hospital (stale permissions from another hospital
 * never leak into the new context).
 *
 * This is NOT authorization. The backend re-checks every request.
 */
export function canPresent(snapshot: AccessSnapshot, requirement: PermissionRequirement): boolean {
  if (snapshot.status !== 'resolved') return false;
  const { selectedHospitalId, memberships, permissions } = snapshot;
  if (!selectedHospitalId || !permissions) return false;
  if (!memberships.some((m) => m.hospitalId === selectedHospitalId)) return false;
  if (permissions.hospitalId !== selectedHospitalId) return false;
  return satisfies(permissions, requirement);
}

/** Switch hospital context. Unknown hospitals are refused; permissions are dropped. */
export function selectHospital(snapshot: AccessSnapshot, hospitalId: string): AccessSnapshot {
  if (snapshot.status !== 'resolved') return snapshot;
  if (!snapshot.memberships.some((m) => m.hospitalId === hospitalId)) return snapshot;
  if (snapshot.selectedHospitalId === hospitalId) return snapshot;
  return { ...snapshot, selectedHospitalId: hospitalId, permissions: null };
}
