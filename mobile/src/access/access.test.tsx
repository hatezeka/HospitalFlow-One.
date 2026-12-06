import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

import { screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { FEATURE_REGISTRY } from '@/features/feature-registry';
import { SYNTHETIC_HOSPITALS } from '@/fixtures/synthetic/identity-fixtures';
import { sq } from '@/localization/resources/sq';
import { renderWithProviders } from '@/test-utils/render';

import { canPresent, selectHospital, UNRESOLVED_ACCESS, type AccessSnapshot } from './access-snapshot';
import { AccessProvider, PresentWhen } from './AccessProvider';
import { permissionCodes } from './permission-codes.generated';
import { codesInDomain, isPermissionCode, parseEffectivePermissions, satisfies, scopeOf } from './permissions';

const H1 = SYNTHETIC_HOSPITALS.north;
const H2 = SYNTHETIC_HOSPITALS.south;

function snapshot(codes: string[], overrides: Partial<Extract<AccessSnapshot, { status: 'resolved' }>> = {}): AccessSnapshot {
  return {
    status: 'resolved',
    source: 'synthetic-fixture',
    profile: { id: '5e000000-0000-4000-8000-0000000000c9', displayName: 'Synthetic', status: 'ACTIVE' },
    memberships: [H1, H2],
    selectedHospitalId: H1.hospitalId,
    permissions: parseEffectivePermissions(H1.hospitalId, { permissions: codes }),
    ...overrides,
  };
}

describe('permission catalog snapshot', () => {
  it('contains the 340 published permission codes without duplicates', () => {
    expect(permissionCodes).toHaveLength(340);
    expect(new Set(permissionCodes).size).toBe(340);
  });

  it('matches the backend generated catalog when the backend source is present', () => {
    const source = join(__dirname, '../../../backend/src/modules/authorization/permission-codes.generated.ts');
    if (!existsSync(source)) return; // Mobile-only checkout: `npm run contracts:check` covers drift in CI.
    const backendCodes = [...readFileSync(source, 'utf8').matchAll(/^\s*'([a-z0-9_.]+)',\s*$/gm)].map((m) => m[1]);
    expect([...permissionCodes]).toEqual(backendCodes);
  });
});

describe('effective permission parsing', () => {
  it('separates unknown codes and discards non-strings', () => {
    const parsed = parseEffectivePermissions(H1.hospitalId, {
      permissions: ['nursing.response.acknowledge', 'future.module.unreleased', 42, null],
    });
    expect([...parsed.known]).toEqual(['nursing.response.acknowledge']);
    expect(parsed.unknown).toEqual(['future.module.unreleased']);
  });

  it('treats malformed payloads as no permissions', () => {
    for (const raw of [null, undefined, 'x', {}, { permissions: 'nursing.response.acknowledge' }]) {
      expect(parseEffectivePermissions(H1.hospitalId, raw).known.size).toBe(0);
    }
  });

  it('recognises only catalog codes', () => {
    expect(isPermissionCode('workflow.task.verify')).toBe(true);
    expect(isPermissionCode('WORKFLOW.TASK.VERIFY')).toBe(false);
    expect(isPermissionCode('admin')).toBe(false);
  });
});

describe('requirement evaluation (deny by default)', () => {
  const perms = parseEffectivePermissions(H1.hospitalId, { permissions: ['cleaning.task.verify', 'cleaning.task.accept'] });

  it('denies empty requirements, empty any-lists and missing permissions', () => {
    expect(satisfies(perms, {})).toBe(false);
    expect(satisfies(perms, { any: [] })).toBe(false);
    expect(satisfies(null, { any: ['cleaning.task.verify'] })).toBe(false);
  });

  it('applies ALL and ANY semantics like the OpenAPI contract', () => {
    expect(satisfies(perms, { all: ['cleaning.task.verify', 'cleaning.task.accept'] })).toBe(true);
    expect(satisfies(perms, { all: ['cleaning.task.verify', 'cleaning.task.assign'] })).toBe(false);
    expect(satisfies(perms, { any: ['cleaning.task.assign', 'cleaning.task.accept'] })).toBe(true);
    expect(satisfies(perms, { all: ['cleaning.task.verify'], any: ['cleaning.task.assign'] })).toBe(false);
  });

  it('never grants anything for unknown codes', () => {
    const p = parseEffectivePermissions(H1.hospitalId, { permissions: ['future.module.unreleased'] });
    expect(p.known.size).toBe(0);
    expect(satisfies(p, { any: [...permissionCodes] })).toBe(false);
  });
});

describe('presentation snapshot', () => {
  it('presents nothing until identity is resolved', () => {
    expect(canPresent(UNRESOLVED_ACCESS, { any: ['nursing.response.acknowledge'] })).toBe(false);
    expect(canPresent({ status: 'error', reason: 'x' }, { any: ['nursing.response.acknowledge'] })).toBe(false);
  });

  it('requires a selected hospital that is one of the memberships', () => {
    const s = snapshot(['nursing.response.acknowledge']);
    expect(canPresent(s, { any: ['nursing.response.acknowledge'] })).toBe(true);
    expect(canPresent(snapshot(['nursing.response.acknowledge'], { selectedHospitalId: null }), { any: ['nursing.response.acknowledge'] })).toBe(false);
    expect(
      canPresent(snapshot(['nursing.response.acknowledge'], { memberships: [H2] }), { any: ['nursing.response.acknowledge'] }),
    ).toBe(false);
  });

  it('never applies permissions loaded for another hospital', () => {
    const stale = snapshot(['nursing.response.acknowledge'], { selectedHospitalId: H2.hospitalId });
    expect(canPresent(stale, { any: ['nursing.response.acknowledge'] })).toBe(false);
  });

  it('switching hospital drops permissions and refuses unknown hospitals', () => {
    const s = snapshot(['nursing.response.acknowledge']);
    const switched = selectHospital(s, H2.hospitalId);
    expect(switched).toMatchObject({ selectedHospitalId: H2.hospitalId, permissions: null });
    expect(selectHospital(s, '5e000000-0000-4000-8000-0000000000ff')).toBe(s);
  });

  it('administrative permissions do not imply clinical presentation', () => {
    const admin = snapshot(['identity.role.assign', 'identity.role.revoke', 'organization.hospital.manage', 'staff.record.manage']);
    const clinical = FEATURE_REGISTRY.filter((f) => ['nurse', 'doctor', 'laboratory', 'radiology', 'pharmacy', 'patient'].includes(f.id));
    for (const feature of clinical) {
      expect({ id: feature.id, visible: canPresent(admin, feature.entryRequirement) }).toEqual({ id: feature.id, visible: false });
    }
  });

  it('one identity with several duties sees each corresponding module', () => {
    const multi = snapshot(['nursing.response.acknowledge', 'cleaning.task.verify']);
    const visible = FEATURE_REGISTRY.filter((f) => canPresent(multi, f.entryRequirement)).map((f) => f.id);
    expect(visible).toEqual(['nurse', 'cleaning']);
  });

  it('distinguishes own-scope from hospital-scope codes', () => {
    expect(scopeOf('patient.contact.manage.self')).toBe('own');
    expect(scopeOf('patient.record.read.assigned')).toBe('hospital');
    // Own-scope is not "patient": this one belongs to professionals.
    expect(scopeOf('appointment.schedule.manage.self')).toBe('own');
    expect(FEATURE_REGISTRY.find((f) => f.id === 'appointments')?.entryRequirement.any).not.toContain('appointment.schedule.manage.self');
  });
});

describe('feature registry', () => {
  it('declares the 15 future modules with unique ids, translated titles and valid codes', () => {
    expect(FEATURE_REGISTRY).toHaveLength(15);
    expect(new Set(FEATURE_REGISTRY.map((f) => f.id)).size).toBe(15);
    for (const f of FEATURE_REGISTRY) {
      expect(Object.keys(sq)).toContain(f.titleKey);
      expect(f.status).toBe('planned');
      const codes = [...(f.entryRequirement.all ?? []), ...(f.entryRequirement.any ?? [])];
      expect({ id: f.id, count: codes.length > 0 }).toEqual({ id: f.id, count: true });
      for (const c of codes) expect(isPermissionCode(c)).toBe(true);
    }
  });

  it('marks only the patient module as patient self-service', () => {
    expect(FEATURE_REGISTRY.filter((f) => f.audience === 'patient-self-service').map((f) => f.id)).toEqual(['patient']);
  });

  it('domain helper returns only codes of that domain', () => {
    expect(codesInDomain('nursing').every((c) => c.startsWith('nursing.'))).toBe(true);
    expect(codesInDomain('does-not-exist')).toEqual([]);
  });
});

describe('PresentWhen', () => {
  it('renders guarded content only when the requirement is met', async () => {
    await renderWithProviders(
      <AccessProvider snapshot={snapshot(['nursing.response.acknowledge'])}>
        <PresentWhen requirement={{ any: ['nursing.response.acknowledge'] }}>
          <Text>nursing entry</Text>
        </PresentWhen>
        <PresentWhen requirement={{ any: ['doctor.response.create'] }} fallback={<Text>hidden</Text>}>
          <Text>doctor entry</Text>
        </PresentWhen>
      </AccessProvider>,
    );
    expect(screen.getByText('nursing entry')).toBeTruthy();
    expect(screen.queryByText('doctor entry')).toBeNull();
    expect(screen.getByText('hidden')).toBeTruthy();
  });

  it('hides everything without a provider', async () => {
    await renderWithProviders(
      <PresentWhen requirement={{ any: ['nursing.response.acknowledge'] }}>
        <Text>nursing entry</Text>
      </PresentWhen>,
    );
    expect(screen.queryByText('nursing entry')).toBeNull();
  });
});
