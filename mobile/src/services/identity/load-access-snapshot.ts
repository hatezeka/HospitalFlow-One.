import { parseEffectivePermissions } from '@/access/permissions';
import type { AccessSnapshot, HospitalMembership } from '@/access/access-snapshot';

import { isBackendUuid } from '../api/contracts';
import type { IdentityGateway } from './identity-gateway';

/**
 * Build a presentation snapshot through a gateway. If exactly one membership
 * exists it is selected; with several, the user must choose (no silent
 * default hospital). Any failure yields an `error` snapshot, which presents
 * nothing.
 */
export async function loadAccessSnapshot(
  gateway: IdentityGateway,
  options: { preferredHospitalId?: string; hospitalNames?: Readonly<Record<string, string>> } = {},
): Promise<AccessSnapshot> {
  try {
    const [{ profile }, { hospitals }] = await Promise.all([gateway.getProfile(), gateway.listHospitals()]);
    const memberships: HospitalMembership[] = hospitals
      .filter((h) => isBackendUuid(h.hospitalId) && isBackendUuid(h.membershipId))
      .map((h) => ({ ...h, displayName: options.hospitalNames?.[h.hospitalId] }));

    const preferred = memberships.find((m) => m.hospitalId === options.preferredHospitalId);
    const selected = preferred ?? (memberships.length === 1 ? memberships[0] : undefined);
    if (!selected) {
      return { status: 'resolved', source: gateway.kind, profile, memberships, selectedHospitalId: null, permissions: null };
    }

    const { context } = await gateway.getContext(selected.hospitalId);
    if (context.hospitalId !== selected.hospitalId) {
      return { status: 'error', reason: 'HOSPITAL_CONTEXT_MISMATCH' };
    }
    const raw = await gateway.listPermissions(selected.hospitalId);
    return {
      status: 'resolved',
      source: gateway.kind,
      profile,
      memberships,
      selectedHospitalId: selected.hospitalId,
      permissions: parseEffectivePermissions(selected.hospitalId, raw),
    };
  } catch {
    return { status: 'error', reason: 'IDENTITY_UNAVAILABLE' };
  }
}
