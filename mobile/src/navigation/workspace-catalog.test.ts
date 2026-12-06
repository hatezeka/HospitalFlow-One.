import { permissionCodes } from '@/access/permission-codes.generated';
import { parseEffectivePermissions } from '@/access/permissions';
import { OPERATIONS, type OperationId } from '@/services/api/generated/openapi.generated';

import { failureFeedback } from './api-feedback';
import { canPresentOperation, satisfiesRequirements } from './operation-access';
import { isResumablePath, routeGroupFor } from './route-targets';
import {
  canEnterWorkspace,
  deferredFeatures,
  isWorkspaceId,
  PATIENT_SELF_SERVICE_CODES,
  presentableOperations,
  visibleWorkspaces,
  WORKSPACES,
  workspaceById,
} from './workspace-catalog';
import { failure } from '@/test-utils/session-doubles';

const H = '5e000000-0000-4000-8000-0000000000a1';
const perms = (...codes: string[]) => parseEffectivePermissions(H, { permissions: codes });
const ids = (list: { id: string }[]) => list.map((w) => w.id);

describe('workspace catalog is derived from the published contract', () => {
  it('assigns every permission-protected operation to exactly one workspace and invents none', () => {
    const assigned = WORKSPACES.flatMap((w) => w.operations);
    expect(new Set(assigned).size).toBe(assigned.length);
    const protectedOps = (Object.keys(OPERATIONS) as OperationId[]).filter(
      (id) => OPERATIONS[id].authorization?.boundary === 'permission-protected',
    );
    expect([...assigned].sort()).toEqual([...protectedOps].sort());
    for (const id of assigned) expect(OPERATIONS[id]).toBeDefined();
    expect(workspaceById('patient').operations.every((id) => OPERATIONS[id].path.includes('/patients/me'))).toBe(true);
    expect(workspaceById('careRecords').operations.some((id) => OPERATIONS[id].path.includes('/patients/me'))).toBe(false);
  });

  it('every requirement code in the contract is a known catalog code', () => {
    const known = new Set<string>(permissionCodes);
    for (const meta of Object.values(OPERATIONS)) {
      for (const r of meta.authorization?.requirements ?? []) for (const code of r.codes) expect(known.has(code)).toBe(true);
    }
  });
});

describe('presentation authorization', () => {
  it('denies by default: no permissions, empty requirements, unknown codes', () => {
    expect(visibleWorkspaces(null)).toEqual([]);
    expect(visibleWorkspaces(perms())).toEqual([]);
    expect(satisfiesRequirements(perms('workflow.task.verify'), [])).toBe(false);
    expect(satisfiesRequirements(perms('x.y'), [{ mode: 'ANY', codes: ['x.y'] }])).toBe(false);
    expect(satisfiesRequirements(perms('workflow.task.verify'), [{ mode: 'ALL', codes: [] }])).toBe(false);
    expect(visibleWorkspaces(perms('future.unknown.code', 'nursing.everything'))).toEqual([]);
  });

  it('evaluates ALL and ANY exactly as x-authorization states', () => {
    // readWorkflowTaskEscalation: ANY(escalate, escalation.resolve) AND ALL(read.assigned)
    expect(canPresentOperation(perms('workflow.task.escalate'), 'readWorkflowTaskEscalation')).toBe(false);
    expect(canPresentOperation(perms('workflow.task.escalate', 'workflow.task.read.assigned'), 'readWorkflowTaskEscalation')).toBe(true);
    expect(canPresentOperation(perms('workflow.task.escalation.resolve', 'workflow.task.read.assigned'), 'readWorkflowTaskEscalation')).toBe(true);
    // Identity operations are never offered as workspace entry points.
    expect(canPresentOperation(perms(...permissionCodes), 'getOwnProfile')).toBe(false);
  });

  it('shows only the workspaces the permissions unlock', () => {
    expect(ids(visibleWorkspaces(perms('identity.membership.read.self')))).toEqual(['patient']);
    expect(ids(visibleWorkspaces(perms('workflow.task.read.assigned')))).toEqual(['workflow']);
    expect(ids(visibleWorkspaces(perms('encounter.read.assigned')))).toEqual(['nursing', 'careRecords']);
    expect(ids(visibleWorkspaces(perms('patient.record.create')))).toEqual(['careRecords']);
    expect(presentableOperations(perms('patient.record.create'), workspaceById('careRecords'))).toEqual(['registerPatient']);
  });

  it('administrative permissions never unlock clinical or patient workspaces', () => {
    const admin = perms(
      'organization.hospital.manage',
      'organization.department.manage',
      'identity.role.assign',
      'identity.membership.manage',
      'identity.permission.read',
      'staff.record.manage',
      'audit.clinical.read',
      'audit.security.read',
    );
    expect(visibleWorkspaces(admin)).toEqual([]);
    expect(canEnterWorkspace(admin, 'careRecords')).toBe(false);
    expect(canEnterWorkspace(admin, 'nursing')).toBe(false);
  });

  describe('F-01 correction (P16.05, MOB-CARE-03)', () => {
    const PATIENT = ['identity.membership.read.self', 'patient.contact.manage.self', 'encounter.history.read.self', 'workflow.request.read.self', 'workflow.request.create'];

    it('derives the patient self-service codes from the contract, not from role names', () => {
      expect([...PATIENT_SELF_SERVICE_CODES].sort()).toEqual([...PATIENT].sort());
    });

    it('a patient-only identity sees the patient workspace and no professional workspace', () => {
      expect(ids(visibleWorkspaces(perms(...PATIENT)))).toEqual(['patient']);
      expect(canEnterWorkspace(perms(...PATIENT), 'workflow')).toBe(false);
      // The underlying operation remains presentable (backend permission untouched); only the workspace is hidden.
      expect(canPresentOperation(perms(...PATIENT), 'createWorkflowRequest')).toBe(true);
    });

    it('professionals keep the Workflow workspace', () => {
      expect(canEnterWorkspace(perms('workflow.task.read.assigned'), 'workflow')).toBe(true);
      expect(canEnterWorkspace(perms('workflow.task.read.assigned', 'workflow.request.create'), 'workflow')).toBe(true);
    });

    it('multi-context members (patient and professional) see both kinds of workspace', () => {
      expect(ids(visibleWorkspaces(perms(...PATIENT, 'encounter.read.assigned', 'workflow.task.read.assigned')))).toEqual(['patient', 'nursing', 'careRecords', 'workflow']);
    });

    it('fails closed for a professional whose only codes are shared with patient self-service (no audience metadata)', () => {
      expect(visibleWorkspaces(perms('workflow.request.create'))).toEqual([]);
      expect(visibleWorkspaces(perms('workflow.request.read.self'))).toEqual([]);
    });

    it('administrative and unknown codes never imply a clinical workspace', () => {
      expect(visibleWorkspaces(perms('organization.hospital.manage', 'identity.role.assign'))).toEqual([]);
      expect(canEnterWorkspace(null, 'nursing')).toBe(false);
      expect(canEnterWorkspace(null, 'patient')).toBe(false);
    });
  });

  it('lists deferred areas only for related published codes and never as navigable workspaces', () => {
    expect(deferredFeatures(perms())).toEqual([]);
    const deferred = deferredFeatures(perms('cleaning.request.create.operational', 'encounter.read.assigned'));
    expect(deferred.map((f) => f.id)).toEqual(['cleaning']);
    expect(deferred.every((f) => !isWorkspaceId(f.id))).toBe(true);
    expect(deferredFeatures(perms('nursing.response.acknowledge')).map((f) => f.id)).not.toContain('nurse');
  });

  it('rejects unknown workspace ids', () => {
    expect(isWorkspaceId('nursing')).toBe(true);
    expect(isWorkspaceId('admin')).toBe(false);
    expect(isWorkspaceId(undefined)).toBe(false);
  });
});

describe('route targets', () => {
  it('maps every session state to exactly one route group', () => {
    expect(routeGroupFor('signedOut')).toBe('sign-in');
    expect(routeGroupFor('selectingHospital')).toBe('select-hospital');
    expect(routeGroupFor('ready')).toBe('(app)');
    for (const s of ['configUnavailable', 'restoring', 'loadingIdentity', 'profileUnavailable', 'identityError', 'noHospitalAccess', 'loadingContext', 'contextError'] as const) {
      expect(routeGroupFor(s)).toBe('session');
    }
  });

  it('resumes only allow-listed in-app paths', () => {
    expect(isResumablePath('/workspace/nursing')).toBe(true);
    expect(isResumablePath('/account')).toBe(true);
    expect(isResumablePath('/workspace/../../etc')).toBe(false);
    expect(isResumablePath('https://evil.example/workspace/x')).toBe(false);
    expect(isResumablePath('/dev/design-system')).toBe(false);
  });
});

describe('API failure feedback', () => {
  it('distinguishes conflicts, unknown outcomes and session-handled failures; stays silent when superseded', () => {
    expect(failureFeedback(failure(409, 'EXPECTED_VERSION_CONFLICT'))).toMatchObject({ tone: 'warning', messageKey: 'apiError.versionConflict' });
    expect(failureFeedback(failure(409, 'IDEMPOTENCY_CONFLICT'))).toMatchObject({ messageKey: 'apiError.idempotencyConflict' });
    expect(failureFeedback({ ...failure(503, 'TRANSACTION_OUTCOME_UNKNOWN'), outcomeUnknown: true })).toMatchObject({ tone: 'warning', messageKey: 'apiError.outcomeUnknown' });
    expect(failureFeedback(failure(403, 'HOSPITAL_ACCESS_DENIED'))).toMatchObject({ handledBySession: true });
    expect(failureFeedback(failure(401, 'AUTH_TOKEN_EXPIRED'))).toMatchObject({ messageKey: 'apiError.authentication', handledBySession: true });
    expect(failureFeedback(failure(400, 'REQUEST_VALIDATION_FAILED'))).toMatchObject({ tone: 'warning', messageKey: 'apiError.validation' });
    expect(failureFeedback(failure(404, 'RESOURCE_NOT_FOUND'))).toMatchObject({ tone: 'error', messageKey: 'apiError.notFound' });
    expect(failureFeedback(failure(0, null, 'timeout'))).toMatchObject({ messageKey: 'apiError.unavailable' });
    expect(failureFeedback(failure(200, null, 'invalidResponse'))).toMatchObject({ messageKey: 'apiError.invalidResponse' });
    expect(failureFeedback(failure(0, null, 'aborted'))).toBeNull();
    expect(failureFeedback({ ...failure(0, null, 'aborted'), outcomeUnknown: true })).toMatchObject({ messageKey: 'apiError.outcomeUnknown' });
  });
});
