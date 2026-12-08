/**
 * Test-only driver of the P16.08-B Equipment and Maintenance flow through the
 * REAL typed client and the REAL equipment API (`createEquipmentApi`) against
 * the labelled MOCK services backend (`services-backend/`). Every step is a
 * published operation made as the actor that operation needs, each with a
 * fresh read of the version it carries. Synthetic identities and
 * identifiers only.
 */
import type { HospitalCall } from '@/features/care/api-helpers';
import { createEquipmentApi, type EquipmentAction, type EquipmentApi } from '@/features/equipment/equipment-api';
import type { Asset, MaintenanceRequest, Outcome } from '@/features/equipment/equipment-contracts';
import type { ApiResult } from '@/services/api/client/api-client';

import { EQ, EQ_ACTORS, type ServiceActor, type ServicesBackend } from './services-backend';

let seq = 0;
/** A fresh synthetic Idempotency-Key (UUID v4 shape). */
export const eqKey = () => `5e72ffff-0000-4000-9200-${String(++seq).padStart(12, '0')}`;

export function ok<T>(r: ApiResult<T>, what = 'step'): T {
  if (!r.ok) throw new Error(`${what}: expected success, got ${r.kind} ${r.status} ${r.error.code}`);
  return r.data;
}

export function equipmentApiAs(backend: ServicesBackend, actor: ServiceActor, hospitalId: string = EQ.h1): EquipmentApi {
  const client = backend.client();
  backend.setActor(actor);
  const call = ((op: never, options: object) => {
    backend.setActor(actor);
    return client.call(op, { ...options, hospitalId } as never);
  }) as unknown as HospitalCall;
  return createEquipmentApi(call);
}

/** The current asset (read as `actor`). */
export async function readAsset(backend: ServicesBackend, assetId: string, actor: ServiceActor = EQ_ACTORS.deptAdminA): Promise<Asset> {
  return ok(await equipmentApiAs(backend, actor).asset(assetId), 'read asset');
}

/** The current maintenance request (read as `actor`). */
export async function readMaintenance(backend: ServicesBackend, requestId: string, actor: ServiceActor = EQ_ACTORS.deptAdminA): Promise<MaintenanceRequest> {
  return ok(await equipmentApiAs(backend, actor).request(requestId), 'read maintenance');
}

/**
 * One versioned asset step: reads the asset (as `reader`, default the actor),
 * builds the action from it and sends it as `actor` with a fresh key.
 */
export async function assetStep(backend: ServicesBackend, actor: ServiceActor, assetId: string, build: (a: Asset) => EquipmentAction, reader: ServiceActor = actor): Promise<string> {
  const a = await readAsset(backend, assetId, reader);
  const action = build(a);
  return ok(await equipmentApiAs(backend, actor).send(action, eqKey()), action.kind).id;
}

/** One versioned maintenance step: reads the request as `actor`, builds the action, sends it with a fresh key. */
export async function requestStep(backend: ServicesBackend, actor: ServiceActor, requestId: string, build: (m: MaintenanceRequest) => EquipmentAction): Promise<string> {
  const api = equipmentApiAs(backend, actor);
  const m = ok(await api.request(requestId), 'read before step');
  const action = build(m);
  return ok(await api.send(action, eqKey()), action.kind).id;
}

/** The item codes of every seeded checklist (revision 1 of each synthetic category). */
export const SEEDED_ITEM_CODES = ['FRAME_INTACT', 'SAFETY_CHECK', 'SURFACE_CLEAN'] as const;

/** Every item of `codes` with `outcome` (an inspection body). */
export const allItems = (outcome: Outcome = 'PASS', codes: readonly string[] = SEEDED_ITEM_CODES): Record<string, Outcome> => Object.fromEntries(codes.map((c) => [c, outcome]));

/** Creates a CORRECTIVE request for an open defect of a department-A asset (as its administrator). */
export async function createCorrective(backend: ServicesBackend, assetId: string, defectId: string, actor: ServiceActor = EQ_ACTORS.deptAdminA): Promise<string> {
  return assetStep(backend, actor, assetId, (a) => ({ kind: 'createMaintenance', assetId, version: a.version, departmentId: a.stewardDepartmentId!, maintenanceKind: 'CORRECTIVE', defectId }));
}

/** Reports a defect (as `actor`) and returns its identifier. */
export async function reportDefect(backend: ServicesBackend, assetId: string, actor: ServiceActor = EQ_ACTORS.techA1, reader: ServiceActor = actor): Promise<string> {
  return assetStep(backend, actor, assetId, (a) => ({ kind: 'reportDefect', assetId, version: a.version, severity: 'OBSERVED', description: 'Synthetic loose part' }), reader);
}

export type MaintenanceStage = 'ASSIGNED' | 'ACCEPTED' | 'IN_PROGRESS' | 'INSPECTED' | 'WORKED' | 'PENDING_VERIFICATION' | 'VERIFIED' | 'COMPLETED';
const STAGES: readonly MaintenanceStage[] = ['ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'INSPECTED', 'WORKED', 'PENDING_VERIFICATION', 'VERIFIED', 'COMPLETED'];

export type MaintenanceActors = { readonly admin: ServiceActor; readonly technician: ServiceActor; readonly verifier: ServiceActor };
export const DEPT_A_CREW: MaintenanceActors = { admin: EQ_ACTORS.deptAdminA, technician: EQ_ACTORS.techA1, verifier: EQ_ACTORS.techA2 };

/**
 * Drives an open request up to `until`: assign → accept → start (immediate
 * MAINTENANCE hold) → inspection under the hold (`outcome` on every item) →
 * work record → submission → verification APPROVE → completion.
 */
export async function driveMaintenance(backend: ServicesBackend, requestId: string, until: MaintenanceStage, crew: MaintenanceActors = DEPT_A_CREW, outcome: Outcome = 'PASS'): Promise<void> {
  const reached = (s: MaintenanceStage) => STAGES.indexOf(until) >= STAGES.indexOf(s);
  const m0 = await readMaintenance(backend, requestId, crew.admin);
  if (m0.taskStatus === 'PENDING') await requestStep(backend, crew.admin, requestId, (m) => ({ kind: 'assign', requestId, version: m.version, staffId: crew.technician.staffId!, replaceActive: false }));
  if (!reached('ACCEPTED')) return;
  const m1 = await readMaintenance(backend, requestId, crew.technician);
  if (m1.taskStatus === 'ASSIGNED') await requestStep(backend, crew.technician, requestId, (m) => ({ kind: 'respond', requestId, version: m.version, assignmentId: m.assignmentId!, accept: true }));
  if (!reached('IN_PROGRESS')) return;
  await requestStep(backend, crew.technician, requestId, (m) => ({ kind: 'start', requestId, version: m.version }));
  if (!reached('INSPECTED')) return;
  const m2 = await readMaintenance(backend, requestId, crew.technician);
  await assetStep(backend, crew.technician, m2.assetId, (a) => ({ kind: 'recordInspection', assetId: a.assetId, version: a.version, reservationId: m2.reservationId!, revisionId: a.checklistRevisionId!, results: allItems(outcome) }));
  if (!reached('WORKED')) return;
  await requestStep(backend, crew.technician, requestId, (m) => ({ kind: 'recordWork', requestId, version: m.version, description: 'Synthetic part replaced' }));
  if (!reached('PENDING_VERIFICATION')) return;
  await requestStep(backend, crew.technician, requestId, (m) => ({ kind: 'submit', requestId, version: m.version, inspectionId: m.inspectionId! }));
  if (!reached('VERIFIED')) return;
  await requestStep(backend, crew.verifier, requestId, (m) => ({ kind: 'verify', requestId, version: m.version, submissionId: m.submissionId!, decision: 'APPROVE', reason: null }));
  if (!reached('COMPLETED')) return;
  await requestStep(backend, crew.admin, requestId, (m) => ({ kind: 'finish', requestId, version: m.version, cancel: false }));
}
