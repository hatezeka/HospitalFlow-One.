/**
 * Test-only driver of the P16.08-E Pharmacy flow through the REAL typed
 * client and the REAL pharmacy API (`createPharmacyApi`) against the labelled
 * MOCK services backend (`services-backend/`). Every step is a published
 * operation made as the actor that operation needs, each with a fresh read
 * of the REQUEST version it carries. Synthetic identities, identifiers,
 * products ("SYN-PRODUCT-A") and lot codes only; nothing here prescribes,
 * doses, substitutes or administers.
 */
import type { HospitalCall } from '@/features/care/api-helpers';
import { createPharmacyApi, type PharmacyAction, type PharmacyApi, type RequestLine } from '@/features/pharmacy/pharmacy-api';
import type { PharmacyRequest, Priority, RequestItem } from '@/features/pharmacy/pharmacy-contracts';
import type { ApiResult } from '@/services/api/client/api-client';

import { PH, PH_ACTORS, type ServiceActor, type ServicesBackend } from './services-backend';

let seq = 0;
/** A fresh synthetic Idempotency-Key (UUID v4 shape). */
export const phKey = () => `5e75ffff-0000-4000-9500-${String(++seq).padStart(12, '0')}`;
let lotSeq = 0;
/** A fresh synthetic lot code (unique per test run). */
export const phLot = () => `SYN-LOT-T${String(++lotSeq).padStart(4, '0')}`;

export function ok<T>(r: ApiResult<T>, what = 'step'): T {
  if (!r.ok) throw new Error(`${what}: expected success, got ${r.kind} ${r.status} ${r.error.code}`);
  return r.data;
}

export function pharmacyApiAs(backend: ServicesBackend, actor: ServiceActor, hospitalId: string = PH.h1): PharmacyApi {
  const client = backend.client();
  backend.setActor(actor);
  const call = ((op: never, options: object) => {
    backend.setActor(actor);
    return client.call(op, { ...options, hospitalId } as never);
  }) as unknown as HospitalCall;
  return createPharmacyApi(call);
}

/** The current request (read as `actor`). */
export async function readRequest(backend: ServicesBackend, requestId: string, actor: ServiceActor = PH_ACTORS.pharmA): Promise<PharmacyRequest> {
  return ok(await pharmacyApiAs(backend, actor).request(requestId), 'read request');
}

/** The current item of a request (read as `actor`). */
export async function readItem(backend: ServicesBackend, requestId: string, itemId: string, actor: ServiceActor = PH_ACTORS.pharmA): Promise<RequestItem> {
  const list = ok(await pharmacyApiAs(backend, actor).items(requestId), 'read items');
  const hit = list.find((i) => i.itemId === itemId);
  if (!hit) throw new Error(`item ${itemId} not in request ${requestId}`);
  return hit;
}

/** One versioned step: reads the request (as `reader`, default the actor), builds the action and sends it as `actor` with a fresh key. */
export async function requestStep(backend: ServicesBackend, actor: ServiceActor, requestId: string, build: (r: PharmacyRequest) => PharmacyAction, reader: ServiceActor = actor): Promise<string> {
  const r = await readRequest(backend, requestId, reader);
  const action = build(r);
  return ok(await pharmacyApiAs(backend, actor).send(action, phKey()), action.kind).id;
}

/** One line of product A in its base unit. */
export const lineA = (quantity = '5', unitId: string = PH.unitBase): RequestLine => ({ productId: PH.productA, unitId, quantity });

/** Creates a request of doctor A (ward A, encounter 1) to the main pharmacy department. */
export async function createPhRequest(backend: ServicesBackend, lines: readonly RequestLine[] = [lineA()], priority: Priority = 'NORMAL', actor: ServiceActor = PH_ACTORS.doctorA): Promise<string> {
  const action: PharmacyAction = { kind: 'createRequest', draft: { patientId: PH.patient1, encounterId: PH.encounter1, sourceDepartmentId: PH.wardA, departmentId: PH.pharmDept, priority, items: lines } };
  return ok(await pharmacyApiAs(backend, actor).send(action, phKey()), 'createRequest').id;
}

export type PhStage = 'CREATED' | 'REVIEWED' | 'ASSIGNED' | 'ACCEPTED' | 'RESERVED' | 'PREPARED' | 'VERIFIED' | 'ISSUED' | 'RECEIVED' | 'CLOSED';
const ORDER: readonly PhStage[] = ['CREATED', 'REVIEWED', 'ASSIGNED', 'ACCEPTED', 'RESERVED', 'PREPARED', 'VERIFIED', 'ISSUED', 'RECEIVED', 'CLOSED'];

export type PhFlow = { requestId: string; itemId: string; assignmentId?: string; preparationId?: string; handoverId?: string };
export type PhFlowOptions = {
  readonly line?: RequestLine;
  readonly locationId?: string;
  readonly allowPartial?: boolean;
  /** The named receiver of the issue (default nurse A, Care team of encounter 1). */
  readonly receiver?: ServiceActor;
};

/**
 * Drives ONE new single-item request up to `until` (inclusive): Care
 * requests; pharmacist A reviews, offers the item to himself and accepts;
 * the server reserves by FEFO at the main location; A prepares the exact
 * reservations and the full quantity; pharmacist B verifies (independent)
 * and issues to the named receiver; the receiver accepts the issued
 * quantity; A closes.
 */
export async function phRequestTo(backend: ServicesBackend, until: PhStage, opts: PhFlowOptions = {}): Promise<PhFlow> {
  const { pharmA, pharmB } = PH_ACTORS;
  const receiver = opts.receiver ?? PH_ACTORS.nurseA;
  const reach = (s: PhStage) => ORDER.indexOf(s) <= ORDER.indexOf(until);
  const requestId = await createPhRequest(backend, [opts.line ?? lineA()]);
  const [first] = ok(await pharmacyApiAs(backend, PH_ACTORS.doctorA).items(requestId), 'items');
  const flow: PhFlow = { requestId, itemId: first.itemId };
  const base = (r: PharmacyRequest) => ({ requestId, version: r.version, itemId: flow.itemId });
  if (reach('REVIEWED')) await requestStep(backend, pharmA, requestId, (r) => ({ kind: 'reviewItem', ...base(r), decision: 'APPROVED' }));
  if (reach('ASSIGNED')) flow.assignmentId = await requestStep(backend, pharmA, requestId, (r) => ({ kind: 'assignItem', ...base(r), staffId: PH.pharmA, replaceActive: false }));
  if (reach('ACCEPTED')) await requestStep(backend, pharmA, requestId, (r) => ({ kind: 'respondAssignment', ...base(r), assignmentId: flow.assignmentId!, accept: true }));
  if (reach('RESERVED')) await requestStep(backend, pharmA, requestId, (r) => ({ kind: 'reserveStock', ...base(r), locationId: opts.locationId ?? PH.locMain, allowPartial: opts.allowPartial ?? false }));
  if (reach('PREPARED')) {
    const scan = ok(await pharmacyApiAs(backend, pharmA).allAllocations(flow.itemId), 'allocations');
    const item = await readItem(backend, requestId, flow.itemId);
    const ids = scan.allocations.filter((a) => a.status === 'ACTIVE').map((a) => a.reservationId);
    flow.preparationId = await requestStep(backend, pharmA, requestId, (r) => ({ kind: 'prepareItem', ...base(r), reservationIds: ids, quantity: item.baseQuantity }));
  }
  if (reach('VERIFIED')) await requestStep(backend, pharmB, requestId, (r) => ({ kind: 'verifyPreparation', requestId, version: r.version, preparationId: flow.preparationId!, approve: true }));
  if (reach('ISSUED')) flow.handoverId = await requestStep(backend, pharmB, requestId, (r) => ({ kind: 'issueItem', requestId, version: r.version, preparationId: flow.preparationId!, receiverStaffId: receiver.staffId! }));
  if (reach('RECEIVED')) {
    const h = ok(await pharmacyApiAs(backend, receiver).handover(flow.handoverId!), 'handover');
    await requestStep(backend, receiver, requestId, (r) => ({ kind: 'confirmHandover', requestId, version: r.version, handoverId: flow.handoverId!, accepted: true, quantity: h.issuedQuantity }));
  }
  if (reach('CLOSED')) await requestStep(backend, pharmA, requestId, (r) => ({ kind: 'closeRequest', requestId, version: r.version }));
  return flow;
}
