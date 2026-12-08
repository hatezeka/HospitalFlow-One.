/**
 * Test-only driver of the P16.08-D Radiology flow through the REAL typed
 * client and the REAL radiology API (`createRadiologyApi`) against the
 * labelled MOCK services backend (`services-backend/`). Every step is a
 * published operation made as the actor that operation needs, each with a
 * fresh read of the ORDER version it carries. Synthetic identities,
 * identifiers, accessions and narratives only; nothing here interprets a
 * report.
 */
import type { HospitalCall } from '@/features/care/api-helpers';
import { createRadiologyApi, type RadiologyAction, type RadiologyApi, type StudyDraft } from '@/features/radiology/radiology-api';
import type { Order, OrderItem, Priority, Schedule } from '@/features/radiology/radiology-contracts';
import type { ApiResult } from '@/services/api/client/api-client';

import { RAD, RAD_ACTORS, type ServiceActor, type ServicesBackend } from './services-backend';

let seq = 0;
/** A fresh synthetic Idempotency-Key (UUID v4 shape). */
export const radKey = () => `5e74ffff-0000-4000-9400-${String(++seq).padStart(12, '0')}`;
let accessionSeq = 0;
/** A fresh synthetic study accession (unique per test run). */
export const radAccession = () => `SYN-RAD-${String(++accessionSeq).padStart(4, '0')}`;

export function ok<T>(r: ApiResult<T>, what = 'step'): T {
  if (!r.ok) throw new Error(`${what}: expected success, got ${r.kind} ${r.status} ${r.error.code}`);
  return r.data;
}

export function radiologyApiAs(backend: ServicesBackend, actor: ServiceActor, hospitalId: string = RAD.h1): RadiologyApi {
  const client = backend.client();
  backend.setActor(actor);
  const call = ((op: never, options: object) => {
    backend.setActor(actor);
    return client.call(op, { ...options, hospitalId } as never);
  }) as unknown as HospitalCall;
  return createRadiologyApi(call);
}

/** The current order (read as `actor`). */
export async function readOrder(backend: ServicesBackend, orderId: string, actor: ServiceActor = RAD_ACTORS.operatorA): Promise<Order> {
  return ok(await radiologyApiAs(backend, actor).order(orderId), 'read order');
}

/** The current item of an order (read as `actor`). */
export async function readItem(backend: ServicesBackend, orderId: string, itemId: string, actor: ServiceActor = RAD_ACTORS.operatorA): Promise<OrderItem> {
  const list = ok(await radiologyApiAs(backend, actor).items(orderId), 'read items');
  const hit = list.find((i) => i.itemId === itemId);
  if (!hit) throw new Error(`item ${itemId} not in order ${orderId}`);
  return hit;
}

/** One schedule of an item (read as `actor`). */
export async function readSchedule(backend: ServicesBackend, itemId: string, scheduleId: string, actor: ServiceActor = RAD_ACTORS.operatorA): Promise<Schedule> {
  return ok(await radiologyApiAs(backend, actor).schedule(itemId, scheduleId), 'read schedule');
}

/**
 * One versioned step: reads the order (as `reader`, default the actor), builds
 * the action from it and sends it as `actor` with a fresh key.
 */
export async function orderStep(backend: ServicesBackend, actor: ServiceActor, orderId: string, build: (o: Order) => RadiologyAction, reader: ServiceActor = actor): Promise<string> {
  const o = await readOrder(backend, orderId, reader);
  const action = build(o);
  return ok(await radiologyApiAs(backend, actor).send(action, radKey()), action.kind).id;
}

/** The ordering context of an order (default: doctor A of ward A for encounter 1). */
export type OrderContext = { readonly actor: ServiceActor; readonly patientId: string; readonly encounterId: string; readonly sourceDepartmentId: string };
export const WARD_A: OrderContext = { actor: RAD_ACTORS.doctorA, patientId: RAD.patient1, encounterId: RAD.encounter1, sourceDepartmentId: RAD.wardA };

/** Creates an order in the radiology department for `typeIds`. */
export async function createRadOrder(backend: ServicesBackend, typeIds: readonly string[] = [RAD.typeA], priority: Priority = 'NORMAL', ctx: OrderContext = WARD_A): Promise<string> {
  const action: RadiologyAction = { kind: 'createOrder', draft: { patientId: ctx.patientId, encounterId: ctx.encounterId, sourceDepartmentId: ctx.sourceDepartmentId, departmentId: RAD.radDept, typeIds, priority } };
  return ok(await radiologyApiAs(backend, ctx.actor).send(action, radKey()), 'createOrder').id;
}

/** A start instant one hour after the MOCK clock (`Z` form). */
export const slotAfter = (backend: ServicesBackend, minutes = 60) => new Date(backend.now() + minutes * 60000).toISOString();

/** Moves the MOCK clock to one second after `startsAt` (inside the confirmed interval). */
export function advanceTo(backend: ServicesBackend, startsAt: string) {
  const delta = Date.parse(startsAt) + 1000 - backend.now();
  if (delta > 0) backend.advance(delta);
}

/** A synthetic study reference (metadata only): an external source with an accession, no UID. */
export const studyOf = (accession: string = radAccession()): StudyDraft => ({ sourceSystem: 'SYN_SOURCE', accession, externalId: `syn-${accession.toLowerCase()}`, studyUid: null });

export type RadStage =
  | 'CREATED'
  | 'REVIEWED'
  | 'ASSIGNED'
  | 'TASK_ACCEPTED'
  | 'REPORTER'
  | 'SCHEDULED'
  | 'PREPARED'
  | 'CLEARED'
  | 'ARRIVED'
  | 'STARTED'
  | 'EXAM_COMPLETED'
  | 'STUDY'
  | 'RECORDED'
  | 'SUBMITTED'
  | 'VERIFIED'
  | 'RELEASED';
const ORDER: readonly RadStage[] = ['CREATED', 'REVIEWED', 'ASSIGNED', 'TASK_ACCEPTED', 'REPORTER', 'SCHEDULED', 'PREPARED', 'CLEARED', 'ARRIVED', 'STARTED', 'EXAM_COMPLETED', 'STUDY', 'RECORDED', 'SUBMITTED', 'VERIFIED', 'RELEASED'];

export type RadFlow = {
  orderId: string;
  itemId: string;
  startsAt: string;
  assignmentId?: string;
  scheduleId?: string;
  executionId?: string;
  studyId?: string;
  versionId?: string;
  releaseId?: string;
};

export type RadFlowOptions = {
  readonly typeId?: string;
  readonly priority?: Priority;
  readonly context?: OrderContext;
  readonly operator?: ServiceActor;
  readonly assetId?: string;
  readonly roomId?: string;
  /** The schedule start (default one hour after the MOCK clock at scheduling). */
  readonly startsAt?: string;
  readonly narrative?: string;
  readonly important?: boolean;
};

/** The synthetic narrative of a report version (human-authored text stand-in; never interpreted). */
export const NARRATIVE = 'Synthetic report narrative 1.';

/**
 * Drives ONE new single-item order up to `until` (inclusive): Care orders;
 * radiology reviews, offers the operator (who accepts) and assigns the
 * reporter; the operator schedules on a canonical modality; Care prepares;
 * the radiologist clears; radiology confirms the arrival; the clock reaches
 * the start; the operator starts and completes; radiology registers the
 * study (when the revision requires one); radiologist A records and submits;
 * radiologist B verifies and releases.
 */
export async function radOrderTo(backend: ServicesBackend, until: RadStage, opts: RadFlowOptions = {}): Promise<RadFlow> {
  backend.radiology.commissionModalities();
  const typeId = opts.typeId ?? RAD.typeA;
  const ctx = opts.context ?? WARD_A;
  const op = opts.operator ?? RAD_ACTORS.operatorA;
  const { radiologistA, radiologistB, operatorA } = RAD_ACTORS;
  const reach = (s: RadStage) => ORDER.indexOf(s) <= ORDER.indexOf(until);
  const orderId = await createRadOrder(backend, [typeId], opts.priority ?? 'NORMAL', ctx);
  const items = ok(await radiologyApiAs(backend, ctx.actor).items(orderId), 'items');
  const flow: RadFlow = { orderId, itemId: items[0].itemId, startsAt: '' };
  const itemId = flow.itemId;
  if (reach('REVIEWED')) await orderStep(backend, operatorA, orderId, (o) => ({ kind: 'reviewItem', orderId, version: o.version, itemId, accept: true }));
  if (reach('ASSIGNED')) flow.assignmentId = await orderStep(backend, operatorA, orderId, (o) => ({ kind: 'assignOperator', orderId, version: o.version, itemId, staffId: op.staffId!, replaceActive: false }));
  if (reach('TASK_ACCEPTED')) await orderStep(backend, op, orderId, (o) => ({ kind: 'respondAssignment', orderId, version: o.version, itemId, assignmentId: flow.assignmentId!, accept: true }));
  if (reach('REPORTER')) await orderStep(backend, operatorA, orderId, (o) => ({ kind: 'assignReporter', orderId, version: o.version, itemId, staffId: RAD.radiologistA }));
  flow.startsAt = opts.startsAt ?? slotAfter(backend);
  const assetId = opts.assetId ?? RAD.modality1;
  const roomId = opts.roomId ?? RAD.room1;
  if (reach('SCHEDULED')) flow.scheduleId = await orderStep(backend, operatorA, orderId, (o) => ({ kind: 'scheduleExam', orderId, version: o.version, itemId, assetId, roomId, startsAt: flow.startsAt }));
  const scheduleId = flow.scheduleId!;
  if (reach('PREPARED') && typeId === RAD.typeA)
    for (const requirementId of [RAD.reqFasting, RAD.reqConsent]) await orderStep(backend, ctx.actor, orderId, (o) => ({ kind: 'recordPreparation', orderId, version: o.version, scheduleId, requirementId, ready: true }));
  if (reach('CLEARED')) await orderStep(backend, radiologistA, orderId, (o) => ({ kind: 'recordClearance', orderId, version: o.version, scheduleId, approved: true }));
  if (reach('ARRIVED')) await orderStep(backend, operatorA, orderId, (o) => ({ kind: 'confirmArrival', orderId, version: o.version, scheduleId, patientId: ctx.patientId, encounterId: ctx.encounterId, roomId }));
  if (reach('STARTED')) {
    advanceTo(backend, flow.startsAt);
    flow.executionId = await orderStep(backend, op, orderId, (o) => ({ kind: 'startExam', orderId, version: o.version, scheduleId }));
  }
  if (reach('EXAM_COMPLETED')) await orderStep(backend, op, orderId, (o) => ({ kind: 'endExam', orderId, version: o.version, executionId: flow.executionId!, interrupted: false }));
  if (reach('STUDY') && typeId === RAD.typeA)
    flow.studyId = await orderStep(backend, operatorA, orderId, (o) => ({ kind: 'registerStudy', orderId, version: o.version, executionId: flow.executionId!, patientId: ctx.patientId, encounterId: ctx.encounterId, study: studyOf() }));
  if (reach('RECORDED'))
    flow.versionId = await orderStep(backend, radiologistA, orderId, (o) => ({ kind: 'recordReport', orderId, version: o.version, itemId, narrative: opts.narrative ?? NARRATIVE, studyId: flow.studyId ?? null }));
  if (reach('SUBMITTED')) await orderStep(backend, radiologistA, orderId, (o) => ({ kind: 'submitReport', orderId, version: o.version, versionId: flow.versionId! }));
  if (reach('VERIFIED')) await orderStep(backend, radiologistB, orderId, (o) => ({ kind: 'verifyReport', orderId, version: o.version, versionId: flow.versionId!, approve: true }));
  if (reach('RELEASED')) flow.releaseId = await orderStep(backend, radiologistB, orderId, (o) => ({ kind: 'releaseReport', orderId, version: o.version, versionId: flow.versionId!, important: opts.important ?? false }));
  return flow;
}

/**
 * From a RELEASED flow: radiologist A corrects the effective release, submits
 * it; radiologist B verifies and releases the correction. Returns the new
 * version and release.
 */
export async function correctAndRelease(backend: ServicesBackend, flow: RadFlow, narrative = 'Synthetic corrected narrative 2.'): Promise<{ versionId: string; releaseId: string }> {
  const { orderId, itemId } = flow;
  const { radiologistA, radiologistB } = RAD_ACTORS;
  const versionId = await orderStep(backend, radiologistA, orderId, (o) => ({ kind: 'correctReport', orderId, version: o.version, itemId, priorReleaseId: flow.releaseId!, reason: 'DOCUMENTATION_CORRECTION', narrative, studyId: flow.studyId ?? null }));
  await orderStep(backend, radiologistA, orderId, (o) => ({ kind: 'submitReport', orderId, version: o.version, versionId }));
  await orderStep(backend, radiologistB, orderId, (o) => ({ kind: 'verifyReport', orderId, version: o.version, versionId, approve: true }));
  const releaseId = await orderStep(backend, radiologistB, orderId, (o) => ({ kind: 'releaseReport', orderId, version: o.version, versionId, important: false }));
  return { versionId, releaseId };
}

/** Care acknowledges `releaseId` (as `actor`, default doctor A). */
export async function acknowledgeRelease(backend: ServicesBackend, orderId: string, releaseId: string, actor: ServiceActor = RAD_ACTORS.doctorA): Promise<string> {
  return orderStep(backend, actor, orderId, (o) => ({ kind: 'acknowledgeReport', orderId, version: o.version, releaseId }), actor);
}
