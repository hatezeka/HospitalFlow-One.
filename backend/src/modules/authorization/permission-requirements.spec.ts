import { readFileSync } from 'node:fs';
import {
  permissionCodes,
  type PermissionCode,
} from './permission-codes.generated.js';
import {
  RequireAllPermissions,
  RequireAnyPermission,
  routePermissionRequirements,
  validatePermissionRequirements,
} from './permission-requirements.js';

describe('versioned permission identifiers', () => {
  it('matches the installed-catalog manifest exactly, with unique sorted identifiers', () => {
    const file = new URL(
      '../../../../docs/architecture/database-operation-manifest.json',
      import.meta.url,
    );
    const catalog = JSON.parse(readFileSync(file, 'utf8')) as {
      permissions: string[];
      counts: { permissions: number };
    };
    expect(permissionCodes).toEqual([...catalog.permissions].sort());
    expect(new Set(permissionCodes).size).toBe(catalog.counts.permissions);
  });
});

describe('authorization declarations', () => {
  const patient = 'patient.record.create';
  const workflow = 'workflow.request.create';
  const hospital = 'organization.hospital.read';

  it('normalizes known identifiers and combines every declaration from the class and method', () => {
    @RequireAllPermissions(hospital, hospital)
    class Hospital {
      @RequireAnyPermission(patient, workflow, patient)
      @RequireAllPermissions(workflow)
      execute(this: void) {}
    }
    expect(
      routePermissionRequirements(Hospital, Hospital.prototype.execute)
        .requirements,
    ).toEqual([
      { mode: 'ALL', codes: [hospital] },
      { mode: 'ALL', codes: [workflow] },
      { mode: 'ANY', codes: [patient, workflow] },
    ]);
  });

  it('preserves controller requirements when a derived controller declares its own', () => {
    @RequireAllPermissions(hospital)
    class Base {}

    @RequireAnyPermission(patient, workflow)
    class Derived extends Base {
      execute(this: void) {}
    }
    expect(
      routePermissionRequirements(Derived, Derived.prototype.execute)
        .requirements,
    ).toEqual([
      { mode: 'ALL', codes: [hospital] },
      { mode: 'ANY', codes: [patient, workflow] },
    ]);
  });

  it.each(
    [
      [],
      [{ mode: 'ALL', codes: [] }],
      [{ mode: 'ANY', codes: [patient, 'unknown.permission'] }],
      [{ codes: [patient] }],
      [{ mode: 'INVALID', codes: [patient] }],
      [null],
    ].map((value) => ({ value })),
  )('rejects invalid or absent requirement groups (%#)', ({ value }) => {
    expect(() => validatePermissionRequirements(value)).toThrow();
  });

  it('rejects unknown decorator configuration and accepts absent metadata only for route classification', () => {
    class Controller {
      execute(this: void) {}
    }
    expect(
      routePermissionRequirements(Controller, Controller.prototype.execute),
    ).toEqual({ requirements: [], hasMethodRequirements: false });
    expect(() =>
      RequireAnyPermission(
        patient,
        'unknown.permission' as PermissionCode,
      )(Controller),
    ).toThrow();
    expect(
      routePermissionRequirements(Controller, Controller.prototype.execute),
    ).toEqual({ requirements: [], hasMethodRequirements: false });
  });
});
