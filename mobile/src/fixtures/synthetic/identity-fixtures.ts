/**
 * ⚠️ SYNTHETIC DEVELOPMENT FIXTURES — NOT REAL DATA, NOT AUTHORIZATION.
 *
 * Used only by the development showcase and automated tests to exercise
 * presentation logic. Identifiers use the reserved-looking prefix
 * `5e000000-…` so they are recognisable in logs. Names are fictional.
 * Nothing here is sent to, or derived from, a real backend, Supabase project,
 * hospital or patient.
 */
import type { IdentityGateway } from '@/services/identity/identity-gateway';

export const SYNTHETIC_HOSPITALS = {
  north: { hospitalId: '5e000000-0000-4000-8000-0000000000a1', membershipId: '5e000000-0000-4000-8000-0000000000b1' },
  south: { hospitalId: '5e000000-0000-4000-8000-0000000000a2', membershipId: '5e000000-0000-4000-8000-0000000000b2' },
} as const;

export const SYNTHETIC_HOSPITAL_NAMES: Readonly<Record<string, string>> = {
  [SYNTHETIC_HOSPITALS.north.hospitalId]: 'Spitali Demo Veri (sintetik)',
  [SYNTHETIC_HOSPITALS.south.hospitalId]: 'Spitali Demo Jug (sintetik)',
};

export type SyntheticProfileId = 'nurseAndCleaningLead' | 'patient' | 'hospitalAdmin';

type Fixture = {
  readonly displayName: string;
  readonly hospitals: readonly (typeof SYNTHETIC_HOSPITALS)[keyof typeof SYNTHETIC_HOSPITALS][];
  /** Raw strings on purpose: includes a deliberately unknown code. */
  readonly permissions: readonly string[];
};

export const SYNTHETIC_PROFILES: Readonly<Record<SyntheticProfileId, Fixture>> = {
  /** One identity holding two kinds of duties (multi-role presentation). */
  nurseAndCleaningLead: {
    displayName: 'Demo Infermiere (sintetike)',
    hospitals: [SYNTHETIC_HOSPITALS.north],
    permissions: [
      'identity.profile.read.self',
      'nursing.response.acknowledge',
      'nursing.clarification.respond',
      'cleaning.task.read.department',
      'cleaning.task.verify',
      'workflow.task.read.assigned',
      'notification.inbox.read',
      'future.module.unreleased', // unknown to this build → denied
    ],
  },
  patient: {
    displayName: 'Demo Pacient (sintetik)',
    hospitals: [SYNTHETIC_HOSPITALS.north],
    permissions: ['identity.profile.read.self', 'patient.contact.manage.self', 'encounter.history.read.self'],
  },
  /** Administrative authority only — must not reveal clinical modules. */
  hospitalAdmin: {
    displayName: 'Demo Administrator (sintetik)',
    hospitals: [SYNTHETIC_HOSPITALS.north, SYNTHETIC_HOSPITALS.south],
    permissions: ['identity.role.assign', 'identity.role.revoke', 'organization.department.manage', 'staff.record.manage'],
  },
};

const profileIds: Readonly<Record<SyntheticProfileId, string>> = {
  nurseAndCleaningLead: '5e000000-0000-4000-8000-0000000000c1',
  patient: '5e000000-0000-4000-8000-0000000000c2',
  hospitalAdmin: '5e000000-0000-4000-8000-0000000000c3',
};

/** In-memory gateway over the fixtures. Never use outside showcase/tests. */
export function createSyntheticIdentityGateway(profileId: SyntheticProfileId): IdentityGateway {
  const fixture = SYNTHETIC_PROFILES[profileId];
  const member = (hospitalId: string) => fixture.hospitals.find((h) => h.hospitalId === hospitalId);
  return {
    kind: 'synthetic-fixture',
    getProfile: async () => ({
      profile: { id: profileIds[profileId], displayName: fixture.displayName, status: 'ACTIVE' },
    }),
    listHospitals: async () => ({ hospitals: fixture.hospitals.map((h) => ({ ...h })) }),
    getContext: async (hospitalId) => {
      const m = member(hospitalId);
      if (!m) throw new Error('HOSPITAL_ACCESS_DENIED (synthetic)');
      return { context: { ...m } };
    },
    listPermissions: async (hospitalId) => {
      if (!member(hospitalId)) throw new Error('HOSPITAL_ACCESS_DENIED (synthetic)');
      return { permissions: [...fixture.permissions] };
    },
  };
}
