import { permissionCodes } from '@/access/permission-codes.generated';
import { parseEffectivePermissions } from '@/access/permissions';
import { OPERATIONS, type OperationId } from '@/services/api/generated/openapi.generated';

import { failureFeedback } from './api-feedback';
import { canPresentOperation, satisfiesRequirements } from './operation-access';
import { isResumablePath, routeGroupFor } from './route-targets';
import { FEATURE_REGISTRY } from '@/features/feature-registry';

import {
  canEnterWorkspace,
  DEFERRED_CONTRACT_AREAS,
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
  it('assigns every permission-protected operation to exactly one workspace or deferred contract area and invents none', () => {
    const inWorkspaces = WORKSPACES.flatMap((w) => w.operations);
    const deferred = DEFERRED_CONTRACT_AREAS.flatMap((a) => a.operations);
    const assigned = [...inWorkspaces, ...deferred];
    expect(new Set(assigned).size).toBe(assigned.length);
    const protectedOps = (Object.keys(OPERATIONS) as OperationId[]).filter(
      (id) => OPERATIONS[id].authorization?.boundary === 'permission-protected',
    );
    expect([...assigned].sort()).toEqual([...protectedOps].sort());
    for (const id of assigned) expect(OPERATIONS[id]).toBeDefined();
    expect(workspaceById('patient').operations.every((id) => OPERATIONS[id].path.includes('/patients/me'))).toBe(true);
    expect(workspaceById('careRecords').operations.some((id) => OPERATIONS[id].path.includes('/patients/me'))).toBe(false);
    expect(workspaceById('doctor').operations.every((id) => OPERATIONS[id].path.startsWith('/api/v1/hospitals/doctors/'))).toBe(true);
  });

  // P16.06.01 replacement of "defers published P09–P11 contract areas … (P11 sync, P16.05)":
  // Appointments (P09) and Cleaning (P10) are now workspaces; the INT-01 snapshot adds
  // Emergency Dispatch, Emergency Team and Internal Transport to the deferred areas.
  it('defers the published contract areas of later packages and never offers them (INT-01 sync, P16.06.01)', () => {
    expect(workspaceById('doctor').operations).toHaveLength(15);
    expect(workspaceById('appointments').operations).toHaveLength(26);
    expect(workspaceById('cleaning').operations).toHaveLength(36);
    expect(workspaceById('cleaning').operations).toContain('listOwnCleaningSupervisorDepartments');
    for (const area of DEFERRED_CONTRACT_AREAS) {
      expect(area.operations.length).toBeGreaterThan(0);
      const feature = FEATURE_REGISTRY.find((f) => f.id === area.feature)!;
      expect(['P16.06', 'P16.07', 'P16.08', 'P16.09']).toContain(feature.plannedPackage);
      for (const id of area.operations) expect(WORKSPACES.some((w) => w.operations.includes(id))).toBe(false);
    }
    // P16.07-B replacement of the P16.07-A assertions (29 in the workspace, 37 mission
    // operations deferred): the mission and support-request operations joined the Ambulance
    // workspace, so the Ambulance entry left the deferred areas. The 29 / 37 split is still
    // asserted below, now as two parts of ONE workspace, with the same partition invariant.
    // P16.07-C replacement of ['emergencyDispatch', 25] in the deferred list: the 25
    // Emergency Dispatch operations are now the 'dispatch' workspace. Stronger: that
    // workspace is asserted below to equal EXACTLY the 25 published emergency-dispatch paths.
    // P16.07-D replacement of ['emergencyTeam', 39] in the deferred list: the 39 Emergency
    // Team operations are now the 'emergencyTeam' workspace. Stronger: that workspace is
    // asserted below to equal EXACTLY the 39 published emergency-team paths.
    // P16.08-0 replacement of [['internalTransport', 29]]: the P15 contract (9e1367c) adds six
    // published areas (229 operations). Until their screens exist they are deferred, never
    // counted as covered; Communication (25, incl. the SSE stream) is planned for P16.09.
    // P16.08-A replacement of ['internalTransport', 29] in the deferred list: the 29 Internal
    // Transport operations are now the 'transport' workspace. Stronger: that workspace is
    // asserted below to equal EXACTLY the 29 published internal-transport paths, and no
    // deferred area holds an internal-transport operation.
    // P16.08-B replacement of ['equipmentMaintenance', 39] in the deferred list: the 39 Equipment
    // and Maintenance operations are now the 'equipment' workspace. Not weaker: the remaining five
    // areas keep their exact counts, and the equipment workspace is asserted below to equal EXACTLY
    // the 39 published /equipment/ paths, with no deferred area or other workspace holding one.
    // P16.08-C replacement of ['laboratory', 37] in the deferred list: the 37 Laboratory
    // operations are now the 'laboratory' workspace. Not weaker: the remaining four areas keep
    // their exact counts, and the laboratory workspace is asserted below to equal EXACTLY the
    // 37 published /laboratory/ paths, with no deferred area or other workspace holding one.
    // P16.08-D replacement of ['radiology', 38] in the deferred list: the 38 Radiology
    // operations are now the 'radiology' workspace. Not weaker: the remaining three areas keep
    // their exact counts, and the radiology workspace is asserted below to equal EXACTLY the
    // 38 published /radiology/ paths, with no deferred area or other workspace holding one.
    // P16.08-E replacement of ['pharmacy', 45] in the deferred list: the 45 Pharmacy operations
    // are now the 'pharmacy' workspace. Not weaker: the remaining two areas keep their exact
    // counts, and the pharmacy workspace is asserted below to equal EXACTLY the 45 published
    // /pharmacy/ paths, with no deferred area or other workspace holding one.
    expect(DEFERRED_CONTRACT_AREAS).toEqual([]);
    expect(FEATURE_REGISTRY.find((f) => f.id === 'notifications')!.plannedPackage).toBe('P16.09');
    const communication = workspaceById('notifications').operations;
    const communicationPaths = (Object.keys(OPERATIONS) as (keyof typeof OPERATIONS)[]).filter((id) => OPERATIONS[id].path.startsWith('/api/v1/hospitals/communication/'));
    expect(communication).toHaveLength(25);
    expect([...communication].sort()).toEqual(communicationPaths.sort());
    expect(communication).toContain('streamNotificationInvalidations');
    for (const area of DEFERRED_CONTRACT_AREAS) expect(isWorkspaceId(area.feature)).toBe(false);
    const transportWorkspace = workspaceById('transport');
    const transportPaths = (Object.keys(OPERATIONS) as (keyof typeof OPERATIONS)[]).filter((id) => OPERATIONS[id].path.startsWith('/api/v1/hospitals/internal-transport'));
    expect(transportPaths).toHaveLength(29);
    expect(transportWorkspace.operations).toHaveLength(29);
    expect([...transportWorkspace.operations].sort()).toEqual([...transportPaths].sort());
    expect(transportWorkspace).toMatchObject({ plannedPackage: 'P16.08', audience: 'professional' });
    for (const area of DEFERRED_CONTRACT_AREAS) for (const id of area.operations) expect(OPERATIONS[id].path.startsWith('/api/v1/hospitals/internal-transport')).toBe(false);
    for (const w of WORKSPACES) if (w.id !== 'transport') for (const id of w.operations) expect(transportPaths).not.toContain(id);
    const equipmentWorkspace = workspaceById('equipment');
    const equipmentPaths = (Object.keys(OPERATIONS) as (keyof typeof OPERATIONS)[]).filter((id) => OPERATIONS[id].path.startsWith('/api/v1/hospitals/equipment/'));
    expect(equipmentPaths).toHaveLength(39);
    expect(equipmentWorkspace.operations).toHaveLength(39);
    expect([...equipmentWorkspace.operations].sort()).toEqual([...equipmentPaths].sort());
    expect(equipmentWorkspace).toMatchObject({ plannedPackage: 'P16.08', audience: 'professional' });
    for (const area of DEFERRED_CONTRACT_AREAS) for (const id of area.operations) expect(OPERATIONS[id].path.startsWith('/api/v1/hospitals/equipment/')).toBe(false);
    for (const w of WORKSPACES) if (w.id !== 'equipment') for (const id of w.operations) expect(equipmentPaths).not.toContain(id);
    const laboratoryWorkspace = workspaceById('laboratory');
    const laboratoryPaths = (Object.keys(OPERATIONS) as (keyof typeof OPERATIONS)[]).filter((id) => OPERATIONS[id].path.startsWith('/api/v1/hospitals/laboratory/'));
    expect(laboratoryPaths).toHaveLength(37);
    expect(laboratoryWorkspace.operations).toHaveLength(37);
    expect([...laboratoryWorkspace.operations].sort()).toEqual([...laboratoryPaths].sort());
    expect(laboratoryWorkspace).toMatchObject({ plannedPackage: 'P16.08', audience: 'professional', titleKey: 'workspace.laboratory.title', descriptionKey: 'workspace.laboratory.description' });
    for (const area of DEFERRED_CONTRACT_AREAS) for (const id of area.operations) expect(OPERATIONS[id].path.startsWith('/api/v1/hospitals/laboratory/')).toBe(false);
    for (const w of WORKSPACES) if (w.id !== 'laboratory') for (const id of w.operations) expect(laboratoryPaths).not.toContain(id);
    const radiologyWorkspace = workspaceById('radiology');
    const radiologyPaths = (Object.keys(OPERATIONS) as (keyof typeof OPERATIONS)[]).filter((id) => OPERATIONS[id].path.startsWith('/api/v1/hospitals/radiology/'));
    expect(radiologyPaths).toHaveLength(38);
    expect(radiologyWorkspace.operations).toHaveLength(38);
    expect([...radiologyWorkspace.operations].sort()).toEqual([...radiologyPaths].sort());
    expect(radiologyWorkspace).toMatchObject({ plannedPackage: 'P16.08', audience: 'professional', titleKey: 'workspace.radiology.title', descriptionKey: 'workspace.radiology.description' });
    for (const area of DEFERRED_CONTRACT_AREAS) for (const id of area.operations) expect(OPERATIONS[id].path.startsWith('/api/v1/hospitals/radiology/')).toBe(false);
    for (const w of WORKSPACES) if (w.id !== 'radiology') for (const id of w.operations) expect(radiologyPaths).not.toContain(id);
    const pharmacyWorkspace = workspaceById('pharmacy');
    const pharmacyPaths = (Object.keys(OPERATIONS) as (keyof typeof OPERATIONS)[]).filter((id) => OPERATIONS[id].path.startsWith('/api/v1/hospitals/pharmacy/'));
    expect(pharmacyPaths).toHaveLength(45);
    expect(pharmacyWorkspace.operations).toHaveLength(45);
    expect([...pharmacyWorkspace.operations].sort()).toEqual([...pharmacyPaths].sort());
    expect(pharmacyWorkspace).toMatchObject({ plannedPackage: 'P16.08', audience: 'professional', titleKey: 'workspace.pharmacy.title', descriptionKey: 'workspace.pharmacy.description' });
    for (const area of DEFERRED_CONTRACT_AREAS) for (const id of area.operations) expect(OPERATIONS[id].path.startsWith('/api/v1/hospitals/pharmacy/')).toBe(false);
    for (const w of WORKSPACES) if (w.id !== 'pharmacy') for (const id of w.operations) expect(pharmacyPaths).not.toContain(id);
    // P16.08-F assigns the same 45 published operations to the shared Nutrition workspace.
    const nutritionWorkspace = workspaceById('nutrition');
    const nutritionPaths = (Object.keys(OPERATIONS) as (keyof typeof OPERATIONS)[]).filter((id) => OPERATIONS[id].path.startsWith('/api/v1/hospitals/nutrition/'));
    expect(nutritionPaths).toHaveLength(45);
    expect([...nutritionWorkspace.operations].sort()).toEqual([...nutritionPaths].sort());
    expect(nutritionWorkspace).toMatchObject({ plannedPackage: 'P16.08', audience: 'shared', titleKey: 'workspace.nutrition.title', descriptionKey: 'workspace.nutrition.description' });
    expect(FEATURE_REGISTRY.find((f) => f.id === 'nutrition')).toMatchObject({ audience: 'shared', plannedPackage: 'P16.08' });
    for (const area of DEFERRED_CONTRACT_AREAS) for (const id of area.operations) expect(nutritionPaths).not.toContain(id);
    for (const w of WORKSPACES) if (w.id !== 'nutrition') for (const id of w.operations) expect(nutritionPaths).not.toContain(id);
    const dispatchWorkspace = workspaceById('dispatch').operations;
    const dispatchPaths = (Object.keys(OPERATIONS) as (keyof typeof OPERATIONS)[]).filter((id) => OPERATIONS[id].path.startsWith('/api/v1/hospitals/emergency-dispatch'));
    expect(dispatchWorkspace).toHaveLength(25);
    expect([...dispatchWorkspace].sort()).toEqual([...dispatchPaths].sort());
    // The P16.07 handoff: 130 Ambulance and Emergency operations, each in exactly one workspace
    // (Ambulance: P16.07-A + B; Dispatch: P16.07-C; Emergency Team: P16.07-D), never two and
    // never none. P16.07-D replacement of the deferred `team` term: the same sum, now with the
    // workspace, and no Ambulance or Emergency operation is deferred any more.
    const ambulanceWorkspace = workspaceById('ambulances').operations;
    expect(ambulanceWorkspace).toHaveLength(66);
    const team = workspaceById('emergencyTeam').operations;
    const teamPaths = (Object.keys(OPERATIONS) as (keyof typeof OPERATIONS)[]).filter((id) => OPERATIONS[id].path.startsWith('/api/v1/hospitals/emergency-team'));
    expect(team).toHaveLength(39);
    expect([...team].sort()).toEqual([...teamPaths].sort());
    for (const area of DEFERRED_CONTRACT_AREAS) for (const id of area.operations) expect(OPERATIONS[id].path.startsWith('/api/v1/hospitals/emergency')).toBe(false);
    expect(ambulanceWorkspace.length + dispatchWorkspace.length + team.length).toBe(130);
    expect(new Set([...ambulanceWorkspace, ...dispatchWorkspace, ...team]).size).toBe(130);
    const ambulancePaths = (Object.keys(OPERATIONS) as (keyof typeof OPERATIONS)[]).filter((id) => OPERATIONS[id].path.startsWith('/api/v1/hospitals/ambulances'));
    expect([...ambulanceWorkspace].sort()).toEqual([...ambulancePaths].sort());
    const isMissionPath = (id: keyof typeof OPERATIONS) => /^\/api\/v1\/hospitals\/ambulances\/(missions|support-requests)(\/|$)/.test(OPERATIONS[id].path);
    expect(ambulanceWorkspace.filter(isMissionPath)).toHaveLength(37);
    expect(ambulanceWorkspace.filter((id) => !isMissionPath(id))).toHaveLength(29);
    for (const area of DEFERRED_CONTRACT_AREAS) for (const id of area.operations) expect(OPERATIONS[id].path.startsWith('/api/v1/hospitals/ambulances')).toBe(false);
    // Holding only the codes of the former deferred mission operations now opens the workspace
    // and never lists Ambulance as "planned".
    const missionOnly = perms(...new Set(ambulanceWorkspace.filter(isMissionPath).flatMap((id) => OPERATIONS[id].authorization?.requirements?.flatMap((r) => [...r.codes]) ?? [])));
    expect(ids(visibleWorkspaces(missionOnly))).toContain('ambulances');
    expect(deferredFeatures(missionOnly).map((f) => f.id)).not.toContain('ambulance');
    // Holding every code of a still-deferred area offers it only as "planned", never as a workspace.
    // P16.07-D replacement: the still-deferred area is now Internal Transport (Emergency Team left).
    // P16.08-A replacement of the Internal Transport area here: Internal Transport left the deferred
    // list, so the same guarantee is asserted for the still-deferred Equipment and Maintenance area;
    // stronger for Internal Transport: all its codes open the 'transport' workspace and never list it as "planned".
    // P16.08-B replacement of the Equipment and Maintenance area here: Equipment left the deferred list,
    // so the same "planned only" guarantee is asserted for the still-deferred Laboratory area (same two
    // expectations, another area). Stronger for Equipment: all its codes open the 'equipment' workspace,
    // never list it as "planned", and all 39 operations are presentable.
    // P16.08-C replacement of the Laboratory area here: Laboratory left the deferred list, so the
    // same "planned only" guarantee is asserted for the still-deferred Radiology area (same two
    // expectations, another area). Stronger for Laboratory: all its codes open the 'laboratory'
    // workspace, never list it as "planned", and all 37 operations are presentable.
    // P16.08-D replacement of the Radiology area here: Radiology left the deferred list, so the
    // same "planned only" guarantee is asserted for the still-deferred Pharmacy area (same two
    // expectations, another area). Stronger for Radiology: all its codes open the 'radiology'
    // workspace, never list it as "planned", and all 38 operations are presentable.
    // P16.08-E replacement of the Pharmacy area here: Pharmacy left the deferred list, so the
    // same "planned only" guarantee is asserted for the still-deferred Nutrition area (same two
    // expectations, another area). Stronger for Pharmacy: all its codes open the 'pharmacy'
    // workspace, never list it as "planned", and all 45 operations are presentable.
    // P16.08-F replacement of the Nutrition area here: Nutrition left the deferred list, so the
    // same "planned only" guarantee is asserted for the still-deferred Notifications area (same two
    // expectations, another area). Stronger for Nutrition: all its codes open the 'nutrition'
    // workspace, never list it as "planned", and all 45 operations are presentable.
    const notificationsArea = workspaceById('notifications').operations;
    const notificationsCodes = perms(...new Set(notificationsArea.flatMap((id) => OPERATIONS[id].authorization?.requirements?.flatMap((r) => [...r.codes]) ?? [])));
    expect(deferredFeatures(notificationsCodes).map((f) => f.id)).not.toContain('notifications');
    expect(ids(visibleWorkspaces(notificationsCodes))).toContain('notifications');
    expect(presentableOperations(notificationsCodes, workspaceById('notifications'))).toHaveLength(25);
    const nutritionWs = workspaceById('nutrition');
    const nutritionCodes = perms(...new Set(nutritionWs.operations.flatMap((id) => OPERATIONS[id].authorization?.requirements?.flatMap((r) => [...r.codes]) ?? [])));
    expect(ids(visibleWorkspaces(nutritionCodes))).toContain('nutrition');
    expect(deferredFeatures(nutritionCodes).map((f) => f.id)).not.toContain('nutrition');
    expect(presentableOperations(nutritionCodes, nutritionWs)).toHaveLength(45);
    const pharmacyCodes = perms(...new Set(pharmacyWorkspace.operations.flatMap((id) => OPERATIONS[id].authorization?.requirements?.flatMap((r) => [...r.codes]) ?? [])));
    expect(ids(visibleWorkspaces(pharmacyCodes))).toContain('pharmacy');
    expect(deferredFeatures(pharmacyCodes).map((f) => f.id)).not.toContain('pharmacy');
    expect(presentableOperations(pharmacyCodes, pharmacyWorkspace)).toHaveLength(45);
    const radiologyCodes = perms(...new Set(radiologyWorkspace.operations.flatMap((id) => OPERATIONS[id].authorization?.requirements?.flatMap((r) => [...r.codes]) ?? [])));
    expect(ids(visibleWorkspaces(radiologyCodes))).toContain('radiology');
    expect(deferredFeatures(radiologyCodes).map((f) => f.id)).not.toContain('radiology');
    expect(presentableOperations(radiologyCodes, radiologyWorkspace)).toHaveLength(38);
    const laboratoryCodes = perms(...new Set(laboratoryWorkspace.operations.flatMap((id) => OPERATIONS[id].authorization?.requirements?.flatMap((r) => [...r.codes]) ?? [])));
    expect(ids(visibleWorkspaces(laboratoryCodes))).toContain('laboratory');
    expect(deferredFeatures(laboratoryCodes).map((f) => f.id)).not.toContain('laboratory');
    expect(presentableOperations(laboratoryCodes, laboratoryWorkspace)).toHaveLength(37);
    const equipmentCodes = perms(...new Set(equipmentWorkspace.operations.flatMap((id) => OPERATIONS[id].authorization?.requirements?.flatMap((r) => [...r.codes]) ?? [])));
    expect(ids(visibleWorkspaces(equipmentCodes))).toContain('equipment');
    expect(deferredFeatures(equipmentCodes).map((f) => f.id)).not.toContain('equipmentMaintenance');
    expect(presentableOperations(equipmentCodes, equipmentWorkspace)).toHaveLength(39);
    const transportCodes = perms(...new Set(transportWorkspace.operations.flatMap((id) => OPERATIONS[id].authorization?.requirements?.flatMap((r) => [...r.codes]) ?? [])));
    expect(ids(visibleWorkspaces(transportCodes))).toContain('transport');
    expect(deferredFeatures(transportCodes).map((f) => f.id)).not.toContain('internalTransport');
    expect(presentableOperations(transportCodes, transportWorkspace)).toHaveLength(29);
    // Stronger, for the area that left the list: every Emergency Team code opens the
    // 'emergencyTeam' workspace and Emergency Team is then never listed as "planned".
    const teamCodes = perms(...new Set(team.flatMap((id) => OPERATIONS[id].authorization?.requirements?.flatMap((r) => [...r.codes]) ?? [])));
    expect(ids(visibleWorkspaces(teamCodes))).toContain('emergencyTeam');
    expect(deferredFeatures(teamCodes).map((f) => f.id)).not.toContain('emergencyTeam');
    // A single registry entry code of Emergency Team opens the workspace (not "planned").
    expect(ids(visibleWorkspaces(perms('emergency.team.acknowledge')))).toEqual(['emergencyTeam']);
    expect(deferredFeatures(perms('emergency.team.acknowledge')).map((f) => f.id)).toEqual([]);
    for (const area of DEFERRED_CONTRACT_AREAS) expect(isWorkspaceId(area.feature)).toBe(false);
    // Stronger, for the area that left the list: every Dispatch code opens the 'dispatch'
    // workspace and Emergency Dispatch is then never listed as "planned".
    const dispatch = perms(...new Set(dispatchWorkspace.flatMap((id) => OPERATIONS[id].authorization?.requirements?.flatMap((r) => [...r.codes]) ?? [])));
    expect(ids(visibleWorkspaces(dispatch))).toContain('dispatch');
    expect(deferredFeatures(dispatch).map((f) => f.id)).not.toContain('emergencyDispatch');
    // A single registry entry code of Dispatch opens the workspace (not "planned").
    expect(ids(visibleWorkspaces(perms('emergency.case.create')))).toEqual(['dispatch']);
    expect(deferredFeatures(perms('emergency.case.create')).map((f) => f.id)).toEqual([]);
    // Every code of the Ambulance workspace opens it, and the entry is then not "planned".
    const fleet = perms(...new Set(ambulanceWorkspace.flatMap((id) => OPERATIONS[id].authorization?.requirements?.flatMap((r) => [...r.codes]) ?? [])));
    expect(ids(visibleWorkspaces(fleet))).toContain('ambulances');
    expect(deferredFeatures(fleet).map((f) => f.id)).not.toContain('ambulance');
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
    // F-02 (P16.05): the shared own-context code alone no longer implies a nursing or doctor workspace.
    expect(ids(visibleWorkspaces(perms('encounter.read.assigned')))).toEqual(['careRecords']);
    expect(ids(visibleWorkspaces(perms('encounter.read.assigned', 'nursing.review.escalate')))).toEqual(['nursing', 'careRecords']);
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
      expect(ids(visibleWorkspaces(perms(...PATIENT, 'encounter.read.assigned', 'nursing.review.escalate', 'workflow.task.read.assigned')))).toEqual([
        'patient',
        'nursing',
        'careRecords',
        'workflow',
      ]);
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
    // P16.06: Cleaning is a workspace now, so its codes no longer list it as deferred.
    expect(deferredFeatures(perms('cleaning.request.create.operational', 'encounter.read.assigned'))).toEqual([]);
    // P16.07-B: Ambulance is a workspace now (replaces the 'ambulance.assessment.record' -> ['ambulance']
    // check); a code of a still-deferred area keeps the same guarantee.
    expect(deferredFeatures(perms('ambulance.assessment.record', 'encounter.read.assigned'))).toEqual([]);
    // P16.07-C replacement of 'emergency.case.create' -> ['emergencyDispatch']: Dispatch is a
    // workspace now, so that code lists nothing as planned and opens the 'dispatch' workspace;
    // the guarantee is kept with a code of a still-deferred area.
    expect(deferredFeatures(perms('emergency.case.create', 'encounter.read.assigned'))).toEqual([]);
    expect(visibleWorkspaces(perms('emergency.case.create', 'encounter.read.assigned')).map((w) => w.id)).toContain('dispatch');
    // P16.07-D replacement of 'emergency.team.acknowledge' -> ['emergencyTeam']: Emergency Team is
    // a workspace now, so that code lists nothing as planned and opens the 'emergencyTeam'
    // workspace; the guarantee is kept with a code of the still-deferred Internal Transport area.
    expect(deferredFeatures(perms('emergency.team.acknowledge', 'encounter.read.assigned'))).toEqual([]);
    expect(visibleWorkspaces(perms('emergency.team.acknowledge', 'encounter.read.assigned')).map((w) => w.id)).toContain('emergencyTeam');
    // P16.08-A replacement of 'transport.equipment.read' -> ['internalTransport']: Internal Transport
    // is a workspace now, so that code lists nothing as planned and opens the 'transport' workspace;
    // the guarantee is kept with a code of the still-deferred Laboratory area.
    expect(deferredFeatures(perms('transport.equipment.read', 'encounter.read.assigned'))).toEqual([]);
    expect(visibleWorkspaces(perms('transport.equipment.read', 'encounter.read.assigned')).map((w) => w.id)).toContain('transport');
    // P16.08-C replacement of 'laboratory.catalog.read' -> ['laboratory']: Laboratory is a workspace
    // now, so that code lists nothing as planned and opens the 'laboratory' workspace; the guarantee
    // is kept with the corresponding code of the still-deferred Radiology area.
    expect(deferredFeatures(perms('laboratory.catalog.read', 'encounter.read.assigned'))).toEqual([]);
    expect(visibleWorkspaces(perms('laboratory.catalog.read', 'encounter.read.assigned')).map((w) => w.id)).toContain('laboratory');
    // P16.08-D replacement of 'radiology.catalog.read' -> ['radiology']: Radiology is a workspace
    // now, so that code lists nothing as planned and opens the 'radiology' workspace; the guarantee
    // is kept with the corresponding code of the still-deferred Pharmacy area (same exact equality).
    expect(deferredFeatures(perms('radiology.catalog.read', 'encounter.read.assigned'))).toEqual([]);
    expect(visibleWorkspaces(perms('radiology.catalog.read', 'encounter.read.assigned')).map((w) => w.id)).toContain('radiology');
    // P16.08-E replacement of 'pharmacy.catalog.read' -> ['pharmacy']: Pharmacy is a workspace
    // now, so that code lists nothing as planned and opens the 'pharmacy' workspace; the guarantee
    // is kept with the corresponding code of the still-deferred Nutrition area (same exact equality).
    expect(deferredFeatures(perms('pharmacy.catalog.read', 'encounter.read.assigned'))).toEqual([]);
    expect(visibleWorkspaces(perms('pharmacy.catalog.read', 'encounter.read.assigned')).map((w) => w.id)).toContain('pharmacy');
    expect(deferredFeatures(perms('nutrition.catalog.read', 'encounter.read.assigned'))).toEqual([]);
    expect(visibleWorkspaces(perms('nutrition.catalog.read', 'encounter.read.assigned')).map((w) => w.id)).toContain('nutrition');
    expect(visibleWorkspaces(perms('encounter.read.assigned')).map((w) => w.id)).not.toContain('nutrition');
    const deferred = deferredFeatures(perms('notification.inbox.read', 'encounter.read.assigned'));
    expect(deferred).toEqual([]);
    expect(ids(visibleWorkspaces(perms('notification.inbox.read')))).toContain('notifications');
    expect(ids(visibleWorkspaces(perms('encounter.read.assigned')))).not.toContain('notifications');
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

  it('resumes only the fixed Internal Transport screens (P16.08-A), never request screens or query strings', () => {
    for (const p of ['/transport', '/transport/requests', '/transport/inbox', '/transport/create', '/transport/equipment', '/transport/modes']) expect(isResumablePath(p)).toBe(true);
    const id = '5e710000-0000-4000-8000-0000000000a1';
    for (const p of [
      `/transport/requests/${id}`,
      `/transport/requests/${id}/assignment`,
      `/transport/requests/${id}/destination`,
      '/transport?view=ASSIGNED',
      '/transport/requests?cursor=x',
      '/transport/',
      '/transport/unknown',
      '/transportx',
    ])
      expect(isResumablePath(p)).toBe(false);
  });

  it('resumes only the fixed Equipment and Maintenance screens (P16.08-B), never asset or request screens or query strings', () => {
    for (const p of ['/equipment', '/equipment/assets', '/equipment/register', '/equipment/catalog', '/equipment/maintenance']) expect(isResumablePath(p)).toBe(true);
    const id = '5e720000-0000-4000-8000-0000000ab001';
    for (const p of [
      `/equipment/assets/${id}`,
      `/equipment/assets/${id}/reservations`,
      `/equipment/assets/${id}/history`,
      `/equipment/assets/${id}/inspection`,
      `/equipment/assets/${id}/schedule`,
      `/equipment/assets/${id}/new-maintenance`,
      `/equipment/maintenance/${id}`,
      `/equipment/maintenance/${id}/assignment`,
      `/equipment/maintenance/${id}/plans`,
      `/equipment/maintenance/${id}/history`,
      '/equipment?category=WHEELCHAIR',
      '/equipment/assets?cursor=x',
      '/equipment/',
      '/equipment/unknown',
      '/equipmentx',
    ])
      expect(isResumablePath(p)).toBe(false);
  });

  it('resumes only the fixed Laboratory screens (P16.08-C), never order, item or specimen screens or query strings', () => {
    for (const p of ['/laboratory', '/laboratory/catalog', '/laboratory/create']) expect(isResumablePath(p)).toBe(true);
    const id = '5e730000-0000-4000-8000-0000000c0a01';
    for (const p of [
      `/laboratory/orders/${id}`,
      `/laboratory/orders/${id}/history`,
      `/laboratory/orders/${id}/releases`,
      `/laboratory/orders/${id}/register-specimen`,
      `/laboratory/orders/${id}/specimens/${id}`,
      `/laboratory/orders/${id}/items/${id}`,
      `/laboratory/orders/${id}/items/${id}/processing`,
      `/laboratory/orders/${id}/items/${id}/results`,
      '/laboratory/orders',
      '/laboratory?department=x',
      '/laboratory/catalog?cursor=x',
      '/laboratory/',
      '/laboratory/unknown',
      '/laboratoryx',
    ])
      expect(isResumablePath(p)).toBe(false);
  });

  it('resumes only the fixed Radiology screens (P16.08-D), never order, item, schedule, report or revision screens or query strings', () => {
    for (const p of ['/radiology', '/radiology/catalog', '/radiology/create', '/radiology/catalog-admin']) expect(isResumablePath(p)).toBe(true);
    const id = '5e740000-0000-4000-8000-0000000c0a01';
    for (const p of [
      `/radiology/orders/${id}`,
      `/radiology/orders/${id}/history`,
      `/radiology/orders/${id}/releases`,
      `/radiology/orders/${id}/items/${id}`,
      `/radiology/orders/${id}/items/${id}/schedule`,
      `/radiology/orders/${id}/items/${id}/report`,
      `/radiology/orders/${id}/items/${id}/schedules/${id}`,
      `/radiology/revisions/${id}`,
      '/radiology/orders',
      '/radiology?department=x',
      '/radiology/catalog?cursor=x',
      '/radiology/',
      '/radiology/unknown',
      '/radiologyx',
    ])
      expect(isResumablePath(p)).toBe(false);
  });

  it('resumes only the fixed Pharmacy screens (P16.08-E), never request, item, preparation, handover, location, lot or revision screens or query strings', () => {
    for (const p of ['/pharmacy', '/pharmacy/catalog', '/pharmacy/catalog-admin', '/pharmacy/create', '/pharmacy/stock']) expect(isResumablePath(p)).toBe(true);
    const id = '5e740000-0000-4000-8000-0000000c0a01';
    for (const p of [
      `/pharmacy/requests/${id}`,
      `/pharmacy/requests/${id}/history`,
      `/pharmacy/requests/${id}/items/${id}`,
      `/pharmacy/requests/${id}/items/${id}/preparation`,
      `/pharmacy/requests/${id}/handovers/${id}`,
      `/pharmacy/locations/${id}`,
      `/pharmacy/locations/${id}/lots/${id}`,
      `/pharmacy/revisions/${id}`,
      '/pharmacy/requests',
      '/pharmacy?department=x',
      '/pharmacy/catalog?cursor=x',
      '/pharmacy/',
      '/pharmacy/unknown',
      '/pharmacyx',
    ])
      expect(isResumablePath(p)).toBe(false);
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

describe('F-02 correction (P16.05, MOB-CARE-03/09/17): nurse and doctor workspaces are separated by their governed permission domain', () => {
  const NURSE = ['encounter.read.assigned', 'patient.record.read.assigned', 'workflow.task.read.assigned', 'workflow.task.execute', 'nursing.review.escalate', 'nursing.response.acknowledge'];
  const DOCTOR = ['encounter.read.assigned', 'patient.record.read.assigned', 'doctor.review.accept', 'doctor.review.execute', 'doctor.response.create', 'clinical.coordination.history.read'];

  it('the shared own-context reads alone would satisfy both workspaces (the defect being corrected)', () => {
    expect(canPresentOperation(perms('encounter.read.assigned'), 'readOwnDoctorContext')).toBe(true);
    expect(canPresentOperation(perms('encounter.read.assigned'), 'readOwnNursingContext')).toBe(true);
  });

  it('a nurse is never offered the Doctor workspace and a doctor never the Nursing workspace', () => {
    expect(ids(visibleWorkspaces(perms(...NURSE)))).toEqual(['nursing', 'careRecords', 'workflow']);
    expect(ids(visibleWorkspaces(perms(...DOCTOR)))).toEqual(['doctor', 'careRecords']);
  });

  it('derives the entry requirement from the P16.01 registry domains, not from role names', () => {
    expect(workspaceById('doctor').entryFeature).toBe('doctor');
    expect(workspaceById('nursing').entryFeature).toBe('nurse');
    const doctorFeature = FEATURE_REGISTRY.find((f) => f.id === 'doctor')!;
    expect(doctorFeature.entryRequirement.any!.every((c) => c.startsWith('doctor.'))).toBe(true);
    // A doctor-domain code without any presentable doctor operation still opens nothing.
    expect(canEnterWorkspace(perms('doctor.review.accept'), 'doctor')).toBe(false);
  });

  it('a member holding both domains in one hospital sees both workspaces; a patient-only identity sees neither', () => {
    expect(ids(visibleWorkspaces(perms(...NURSE, ...DOCTOR)))).toEqual(['nursing', 'doctor', 'careRecords', 'workflow']);
    expect(ids(visibleWorkspaces(perms('identity.membership.read.self', 'patient.contact.manage.self', 'encounter.history.read.self', 'workflow.request.read.self', 'workflow.request.create')))).toEqual(['patient']);
  });
});
