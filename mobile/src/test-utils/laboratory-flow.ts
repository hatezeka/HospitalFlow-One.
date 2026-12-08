/**
 * Test-only driver of the P16.08-C Laboratory flow through the REAL typed
 * client and the REAL laboratory API (`createLaboratoryApi`) against the
 * labelled MOCK services backend (`services-backend/`). Every step is a
 * published operation made as the actor that operation needs, each with a
 * fresh read of the ORDER version it carries. Synthetic identities,
 * identifiers, accessions and values only.
 */
import type { HospitalCall } from '@/features/care/api-helpers';
import { createLaboratoryApi, type LaboratoryAction, type LaboratoryApi, type ValuesDraft } from '@/features/laboratory/laboratory-api';
import type { Order, OrderItem } from '@/features/laboratory/laboratory-contracts';
import type { ApiResult } from '@/services/api/client/api-client';

import { LAB, LAB_ACTORS, type ServiceActor, type ServicesBackend } from './services-backend';

let seq = 0;
/** A fresh synthetic Idempotency-Key (UUID v4 shape). */
export const labKey = () => `5e73ffff-0000-4000-9300-${String(++seq).padStart(12, '0')}`;
let accessionSeq = 0;
/** A fresh synthetic accession (unique per test run). */
export const labAccession = () => `SYN-ACC-${String(++accessionSeq).padStart(4, '0')}`;

export function ok<T>(r: ApiResult<T>, what = 'step'): T {
  if (!r.ok) throw new Error(`${what}: expected success, got ${r.kind} ${r.status} ${r.error.code}`);
  return r.data;
}

export function laboratoryApiAs(backend: ServicesBackend, actor: ServiceActor, hospitalId: string = LAB.h1): LaboratoryApi {
  const client = backend.client();
  backend.setActor(actor);
  const call = ((op: never, options: object) => {
    backend.setActor(actor);
    return client.call(op, { ...options, hospitalId } as never);
  }) as unknown as HospitalCall;
  return createLaboratoryApi(call);
}

/** The current order (read as `actor`). */
export async function readOrder(backend: ServicesBackend, orderId: string, actor: ServiceActor = LAB_ACTORS.techA): Promise<Order> {
  return ok(await laboratoryApiAs(backend, actor).order(orderId), 'read order');
}

/** The current item of an order (read as `actor`). */
export async function readItem(backend: ServicesBackend, orderId: string, itemId: string, actor: ServiceActor = LAB_ACTORS.techA): Promise<OrderItem> {
  const list = ok(await laboratoryApiAs(backend, actor).items(orderId), 'read items');
  const hit = list.find((i) => i.itemId === itemId);
  if (!hit) throw new Error(`item ${itemId} not in order ${orderId}`);
  return hit;
}

/**
 * One versioned step: reads the order (as `reader`, default the actor), builds
 * the action from it and sends it as `actor` with a fresh key.
 */
export async function orderStep(backend: ServicesBackend, actor: ServiceActor, orderId: string, build: (o: Order) => LaboratoryAction, reader: ServiceActor = actor): Promise<string> {
  const o = await readOrder(backend, orderId, reader);
  const action = build(o);
  return ok(await laboratoryApiAs(backend, actor).send(action, labKey()), action.kind).id;
}

/** Creates an order of encounter 1 (as doctor A) for `testIds` in the laboratory department. */
export async function createLabOrder(backend: ServicesBackend, testIds: readonly string[] = [LAB.testA], actor: ServiceActor = LAB_ACTORS.doctorA): Promise<string> {
  const action: LaboratoryAction = { kind: 'createOrder', draft: { patientId: LAB.patient1, encounterId: LAB.encounter1, sourceDepartmentId: LAB.wardA, departmentId: LAB.labDept, testIds } };
  return ok(await laboratoryApiAs(backend, actor).send(action, labKey()), 'createOrder').id;
}

/** Valid values of the synthetic tests (exact decimal text). */
export const VALUES: Readonly<Record<string, ValuesDraft>> = {
  [LAB.testA]: { VALUE_A: { value: '12.5', unit: 'unit-a' }, CODE_A: { value: 'CHOICE_1' } },
  [LAB.testB]: { VALUE_B: { value: '0.100000000000000001' } },
  [LAB.testD]: { TEXT_D: { value: 'Synthetic text' } },
};

export type LabStage =
  | 'CREATED'
  | 'REVIEWED'
  | 'REGISTERED'
  | 'COLLECTED'
  | 'HANDED_OVER'
  | 'IN_TRANSIT'
  | 'RECEIVED'
  | 'ACCEPTED'
  | 'ASSIGNED'
  | 'TASK_ACCEPTED'
  | 'PREPARED'
  | 'RUNNING'
  | 'FINISHED'
  | 'RECORDED'
  | 'SUBMITTED'
  | 'VERIFIED'
  | 'RELEASED';
const ORDER: readonly LabStage[] = ['CREATED', 'REVIEWED', 'REGISTERED', 'COLLECTED', 'HANDED_OVER', 'IN_TRANSIT', 'RECEIVED', 'ACCEPTED', 'ASSIGNED', 'TASK_ACCEPTED', 'PREPARED', 'RUNNING', 'FINISHED', 'RECORDED', 'SUBMITTED', 'VERIFIED', 'RELEASED'];

export type LabFlow = {
  orderId: string;
  itemId: string;
  accession: string;
  specimenId?: string;
  assignmentId?: string;
  processingId?: string;
  versionId?: string;
  releaseId?: string;
};

export type LabFlowOptions = {
  readonly testId?: string;
  /** The analyzer of an equipment test (default analyzer 1 for test B). */
  readonly assetId?: string | null;
  readonly values?: ValuesDraft;
  readonly important?: boolean;
  /** The declared acknowledgement policy (`null` = unspecified). */
  readonly acknowledgementRequired?: boolean | null;
  readonly technician?: ServiceActor;
};

/**
 * Drives ONE new single-item order of encounter 1 up to `until` (inclusive):
 * Care creates, registers and moves the specimen; the laboratory reviews,
 * receives, accepts, assigns; the technician accepts, prepares, runs and
 * records; the specialist verifies and releases.
 */
export async function labOrderTo(backend: ServicesBackend, until: LabStage, opts: LabFlowOptions = {}): Promise<LabFlow> {
  const testId = opts.testId ?? LAB.testA;
  const tech = opts.technician ?? LAB_ACTORS.techA;
  const reach = (s: LabStage) => ORDER.indexOf(s) <= ORDER.indexOf(until);
  const orderId = await createLabOrder(backend, [testId]);
  const items = ok(await laboratoryApiAs(backend, LAB_ACTORS.doctorA).items(orderId), 'items');
  const flow: LabFlow = { orderId, itemId: items[0].itemId, accession: labAccession() };
  const { nurseA, techA, specialist } = LAB_ACTORS;
  const typeOf = testId === LAB.testD ? LAB.typeOther : LAB.typeMain;
  if (reach('REVIEWED')) await orderStep(backend, techA, orderId, (o) => ({ kind: 'reviewOrder', orderId, version: o.version }));
  if (reach('REGISTERED'))
    flow.specimenId = await orderStep(backend, nurseA, orderId, (o) => ({
      kind: 'registerSpecimen',
      orderId,
      version: o.version,
      patientId: LAB.patient1,
      encounterId: LAB.encounter1,
      typeRevisionId: typeOf,
      accession: flow.accession,
      itemIds: [flow.itemId],
    }));
  const custody = (kind: 'collect' | 'handover' | 'transfer') => orderStep(backend, nurseA, orderId, (o) => ({ kind, orderId, version: o.version, specimenId: flow.specimenId!, accession: null, occurredAt: null }));
  if (reach('COLLECTED')) await custody('collect');
  if (reach('HANDED_OVER')) await custody('handover');
  if (reach('IN_TRANSIT')) await custody('transfer');
  if (reach('RECEIVED')) await orderStep(backend, techA, orderId, (o) => ({ kind: 'receive', orderId, version: o.version, specimenId: flow.specimenId!, accession: flow.accession, occurredAt: null }));
  if (reach('ACCEPTED')) await orderStep(backend, techA, orderId, (o) => ({ kind: 'evaluate', orderId, version: o.version, specimenId: flow.specimenId!, accession: null, occurredAt: null, decision: 'ACCEPTED' }));
  if (reach('ASSIGNED')) flow.assignmentId = await orderStep(backend, techA, orderId, (o) => ({ kind: 'assign', orderId, version: o.version, itemId: flow.itemId, staffId: tech.staffId!, replaceActive: false }));
  if (reach('TASK_ACCEPTED')) await orderStep(backend, tech, orderId, (o) => ({ kind: 'respond', orderId, version: o.version, itemId: flow.itemId, assignmentId: flow.assignmentId!, accept: true }));
  const assetId = opts.assetId !== undefined ? opts.assetId : testId === LAB.testB ? LAB.analyzer1 : null;
  if (reach('PREPARED')) flow.processingId = await orderStep(backend, tech, orderId, (o) => ({ kind: 'prepare', orderId, version: o.version, itemId: flow.itemId, specimenId: flow.specimenId!, assetId }));
  if (reach('RUNNING')) await orderStep(backend, tech, orderId, (o) => ({ kind: 'start', orderId, version: o.version, processingId: flow.processingId! }));
  if (reach('FINISHED')) await orderStep(backend, tech, orderId, (o) => ({ kind: 'finish', orderId, version: o.version, processingId: flow.processingId! }));
  const values = opts.values ?? VALUES[testId];
  if (reach('RECORDED')) flow.versionId = await orderStep(backend, tech, orderId, (o) => ({ kind: 'record', orderId, version: o.version, itemId: flow.itemId, values }));
  if (reach('SUBMITTED')) await orderStep(backend, tech, orderId, (o) => ({ kind: 'submit', orderId, version: o.version, versionId: flow.versionId! }));
  if (reach('VERIFIED')) await orderStep(backend, specialist, orderId, (o) => ({ kind: 'verify', orderId, version: o.version, versionId: flow.versionId!, approve: true }));
  if (reach('RELEASED'))
    flow.releaseId = await orderStep(backend, specialist, orderId, (o) => ({
      kind: 'release',
      orderId,
      version: o.version,
      versionId: flow.versionId!,
      important: opts.important ?? false,
      acknowledgementRequired: opts.acknowledgementRequired === undefined ? true : opts.acknowledgementRequired,
    }));
  return flow;
}

/**
 * From a RELEASED flow: the technician corrects the effective release, then
 * the specialist verifies and releases the correction (`acknowledgementRequired`
 * as declared; `null` = not declared, inherited). Returns the new release.
 */
export async function correctAndRelease(backend: ServicesBackend, flow: LabFlow, values: ValuesDraft, acknowledgementRequired: boolean | null = null, tech: ServiceActor = LAB_ACTORS.techA): Promise<{ versionId: string; releaseId: string }> {
  const { orderId } = flow;
  const versionId = await orderStep(backend, tech, orderId, (o) => ({ kind: 'correct', orderId, version: o.version, itemId: flow.itemId, priorReleaseId: flow.releaseId!, reason: 'VALUE_CORRECTION', values }));
  await orderStep(backend, tech, orderId, (o) => ({ kind: 'submit', orderId, version: o.version, versionId }));
  await orderStep(backend, LAB_ACTORS.specialist, orderId, (o) => ({ kind: 'verify', orderId, version: o.version, versionId, approve: true }));
  const releaseId = await orderStep(backend, LAB_ACTORS.specialist, orderId, (o) => ({ kind: 'release', orderId, version: o.version, versionId, important: false, acknowledgementRequired }));
  return { versionId, releaseId };
}

/** Care acknowledges `releaseId` (as `actor`, default doctor A). */
export async function acknowledge(backend: ServicesBackend, orderId: string, releaseId: string, actor: ServiceActor = LAB_ACTORS.doctorA): Promise<string> {
  return orderStep(backend, actor, orderId, (o) => ({ kind: 'acknowledge', orderId, version: o.version, releaseId }));
}
