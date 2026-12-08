/**
 * P16.08-A scenarios through the REAL typed client (`createApiClient`,
 * generated from the pinned P15 contract), the REAL runtime validators and
 * the REAL transport API (`createTransportApi`), against the labelled MOCK
 * services backend (`src/test-utils/services-backend/`): the 29 Internal
 * Transport operations with the narrative lifecycle preconditions, sharing
 * the Org / Care / canonical-equipment state of the core.
 *
 *   A  create and plan; published pairing and validation
 *   B  temporary vs permanent; the return leg; Care placement untouched by
 *      a temporary transport and by the handover
 *   C  the destination bed reservation is EXCLUSIVE (a second reservation is
 *      refused with 409); occupancy and the Emergency hold; reschedule
 *      replaces the reservation atomically
 *   D  equipment from the canonical registry and reservation
 *   E  pickup preconditions; F handover; G Care-authorized placement transfer
 *   H  cancellation before vs after pickup
 *   I  an open escalation blocks completion (and cancellation)
 *   J  idempotent replay and key conflict; K expected-version conflict
 *   L  403 for every missing code of every operation; client presentation
 *      agrees with server authorization
 *   M  pagination beyond 100 rows without truncation; cursor binding
 *   N  unknown outcome reconciled by reading
 *   Z  every one of the 29 operations answered 2xx at least once
 *
 * Synthetic actors and identifiers (`5e710000-`, canonical equipment
 * `5e720000-`). No real backend, PostgreSQL concurrency or clinical use is
 * claimed.
 */
import { parseEffectivePermissions } from '@/access/permissions';
import { canPresentOperation } from '@/navigation/operation-access';
import type { ApiResult } from '@/services/api/client/api-client';
import { OPERATIONS, type OperationId } from '@/services/api/generated/openapi.generated';
import { collectAllPages } from '@/services/pagination/collect-pages';
import { createServicesBackend, IT, IT_ACTORS, IT_CODES, type ServiceActor, type ServicesBackend } from '@/test-utils/services-backend';
import { createRequest, drive, flowKey, ok, OUTBOUND, permanentDraft, readRequest, RETURN_LEG, step, temporaryDraft, transportApiAs } from '@/test-utils/transport-flow';

import { ApiPageError } from '../care/api-helpers';
import { canOp, missingCodes } from '../ops/ops-access';
import { transportPerspectives } from './transport-access';
import type { TransportAction } from './transport-api';
import { TRANSPORT_OPERATION_IDS, TRANSPORT_OPERATIONS, type TransportRequest } from './transport-contracts';
import { cancelState, completionBlockers, detailCommands } from './transport-presentation';

const { clinicianA: CLIN_A, clinicianB: CLIN_B, clinicianC: CLIN_C, coordA: COORD_A, workerA1: WORKER_A1, workerA2: WORKER_A2, admin: ADMIN, h2Clinician: H2 } = IT_ACTORS;

const code = (r: ApiResult<unknown>) => (r.ok ? 'OK' : r.error.code);
const perms = (a: ServiceActor, h: string = IT.h1) => parseEffectivePermissions(h, { permissions: a.codes[h] ?? [] });
const signal = () => new AbortController().signal;
const posts = (b: ServicesBackend) => b.calls.filter((c) => c.method !== 'GET');
const anyBody = (b: unknown): b is never => b !== Symbol.for('never');
/** Raw typed-client call (server enforcement without the app's re-read). */
function raw(backend: ServicesBackend, actor: ServiceActor, op: OperationId, options: { pathParams?: Record<string, string>; body?: unknown; query?: Record<string, string>; idempotencyKey?: string }, hospitalId: string = IT.h1) {
  const client = backend.client();
  backend.setActor(actor);
  return client.call(op, { hospitalId, idempotencyKey: OPERATIONS[op].method === 'GET' ? undefined : flowKey(), validate: anyBody, ...options } as never) as Promise<ApiResult<unknown>>;
}

const backends: ServicesBackend[] = [];
function setup(actor: ServiceActor = CLIN_A): ServicesBackend {
  const b = createServicesBackend({ actor });
  backends.push(b);
  return b;
}
/** Sends one action as `actor` built from a fresh read; returns the raw result. */
async function attempt(backend: ServicesBackend, actor: ServiceActor, requestId: string, build: (r: TransportRequest) => TransportAction) {
  const api = transportApiAs(backend, actor);
  const r = ok(await api.request(requestId), 'read before attempt');
  return api.send(build(r), flowKey());
}

afterEach(() => {
  for (const b of backends) {
    expect(b.violations).toEqual([]);
    expect(b.unimplemented).toEqual([]);
  }
});

// ---------------------------------------------------------------- A

describe('A — create and plan', () => {
  it('a Care clinician at the source creates a temporary examination; the plan, version and projections are the server’s', async () => {
    const backend = setup();
    const id = await createRequest(backend, temporaryDraft());
    expect(backend.served.some((s) => s.op === 'createInternalTransportRequest' && s.status === 201)).toBe(true);
    const r = await readRequest(backend, id, CLIN_A);
    expect(r).toMatchObject({ phase: 'REQUESTED', taskStatus: 'PENDING', version: 0, planRevision: 1, kind: 'TEMPORARY', purpose: 'EXAMINATION', mode: 'WHEELCHAIR', equipmentKind: 'WHEELCHAIR' });
    expect(r).toMatchObject({ pickupRoomId: IT.roomA1, destinationRoomId: IT.roomExam, destinationBedId: null, originalLocationId: IT.loc1, appliedLocationId: null, custodyActive: false, awaitingReturn: false, patientReference: null, openEscalations: 0 });
    const plans = await collectAllPages(transportApiAs(backend, CLIN_A).plansPage(id), { getKey: (p) => p.planId, signal: signal() });
    expect(plans.items).toEqual([expect.objectContaining({ planId: r.planId, revision: 1, effective: true })]);
    const events = await collectAllPages(transportApiAs(backend, CLIN_A).eventsPage(id), { getKey: (e) => e.eventId, signal: signal() });
    expect(events.items.map((e) => e.eventType)).toEqual(['transport.request.created']);
  });

  it('kind and purpose follow the published pairing; the expected location is checked; inactive modes are refused', async () => {
    const backend = setup();
    const api = transportApiAs(backend, CLIN_A);
    expect(code(await api.send({ kind: 'create', draft: temporaryDraft({ kind: 'PERMANENT', purpose: 'EXAMINATION' }) }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await api.send({ kind: 'create', draft: temporaryDraft({ expectedLocationId: IT.loc2 }) }, flowKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    expect(code(await api.send({ kind: 'create', draft: temporaryDraft({ modeId: IT.modeStretcher }) }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');
    // A permanent relocation from a bed needs a destination bed.
    expect(code(await api.send({ kind: 'create', draft: permanentDraft({ destinationBedId: null }) }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');
    // Only a Care clinician of the encounter in the source department may create.
    expect(code(await transportApiAs(backend, CLIN_B).send({ kind: 'create', draft: temporaryDraft() }, flowKey()))).toBe('PERMISSION_DENIED');
    // Malformed identifiers never reach a handler (published request validation).
    expect(code(await raw(backend, CLIN_A, 'createInternalTransportRequest', { body: { ...temporaryDraft(), patientId: 'not-a-uuid' } }))).toBe('REQUEST_VALIDATION_FAILED');
    const modes = ok(await transportApiAs(backend, ADMIN).modes(), 'modes');
    expect(modes.map((m) => [m.code, m.active])).toEqual([
      ['BED_TRANSPORT', true],
      ['STRETCHER', false],
      ['WALKING_ASSISTANCE', true],
      ['WHEELCHAIR', true],
    ]);
  });
});

// ---------------------------------------------------------------- B, G

describe('B/G — temporary vs permanent; return; Care-authorized transfer', () => {
  it('a temporary transport keeps the Care placement, completes with custody open, and returns to the original room and bed', async () => {
    const backend = setup();
    const out = await createRequest(backend, temporaryDraft());
    await drive(backend, out, 'HANDED_OVER');
    let r = await readRequest(backend, out);
    expect(r).toMatchObject({ phase: 'HANDED_OVER', custodyActive: true, appliedLocationId: null });
    expect(detailCommands(perms(CLIN_B), r)).not.toContain('careTransfer');
    // The Care transfer is not a temporary-transport step (server refusal too).
    expect(code(await attempt(backend, CLIN_B, out, (x) => ({ kind: 'careTransfer', requestId: out, version: x.version, expectedLocationId: x.originalLocationId })))).toBe('BUSINESS_STATE_CONFLICT');
    expect(completionBlockers(r)).toEqual([]);
    await step(backend, COORD_A, out, (x) => ({ kind: 'complete', requestId: out, version: x.version }));
    r = await readRequest(backend, out);
    expect(r).toMatchObject({ phase: 'COMPLETED', custodyActive: true, awaitingReturn: true, appliedLocationId: null });
    expect(backend.shared.placements.get(IT.loc1)).toMatchObject({ active: true, roomId: IT.roomA1, bedId: IT.bedA1 });
    expect(detailCommands(perms(CLIN_B), r)).toEqual(['createReturn']);
    // Only the receiver of the outbound creates the return.
    expect(code(await attempt(backend, CLIN_A, out, (x) => ({ kind: 'createReturn', requestId: out, version: x.version, modeId: IT.modeWheel, requestedAt: null })))).toBe('PERMISSION_DENIED');
    const ret = await step(backend, CLIN_B, out, (x) => ({ kind: 'createReturn', requestId: out, version: x.version, modeId: IT.modeWheel, requestedAt: null }));
    expect(backend.served.some((s) => s.op === 'createInternalTransportReturn' && s.status === 201)).toBe(true);
    const back = await readRequest(backend, ret, IT_ACTORS.coordB);
    expect(back).toMatchObject({ purpose: 'RETURN', kind: 'TEMPORARY', returnOf: out, pickupRoomId: IT.roomExam, destinationRoomId: IT.roomA1, destinationBedId: IT.bedA1, originalLocationId: IT.loc1 });
    // A second effective return is refused.
    expect(code(await attempt(backend, CLIN_B, out, (x) => ({ kind: 'createReturn', requestId: out, version: x.version, modeId: IT.modeWalk, requestedAt: null })))).toBe('BUSINESS_STATE_CONFLICT');
    await drive(backend, ret, 'COMPLETED', RETURN_LEG);
    expect(await readRequest(backend, ret, IT_ACTORS.coordB)).toMatchObject({ phase: 'COMPLETED', custodyActive: false });
    expect(await readRequest(backend, out)).toMatchObject({ awaitingReturn: false, custodyActive: false });
    expect(backend.shared.placements.get(IT.loc1)!.active).toBe(true);
  });

  it('a permanent transport: the handover leaves the placement; only the Care-authorized transfer changes it; completion needs it', async () => {
    const backend = setup();
    const id = await createRequest(backend, permanentDraft());
    await drive(backend, id, 'HANDED_OVER');
    let r = await readRequest(backend, id);
    expect(r).toMatchObject({ phase: 'HANDED_OVER', appliedLocationId: null });
    // Handover is not a placement change.
    expect(backend.shared.placements.get(IT.loc2)).toMatchObject({ active: true, bedId: IT.bedA2 });
    expect(completionBlockers(r)).toEqual(['careTransfer']);
    expect(code(await attempt(backend, COORD_A, id, (x) => ({ kind: 'complete', requestId: id, version: x.version })))).toBe('BUSINESS_STATE_CONFLICT');
    expect(detailCommands(perms(CLIN_B), r)).toContain('careTransfer');
    // Source-department clinician: not the destination professional (server context).
    expect(code(await attempt(backend, CLIN_A, id, (x) => ({ kind: 'careTransfer', requestId: id, version: x.version, expectedLocationId: x.originalLocationId })))).toBe('PERMISSION_DENIED');
    // A stale expected placement is refused and nothing changes.
    expect(code(await attempt(backend, CLIN_B, id, (x) => ({ kind: 'careTransfer', requestId: id, version: x.version, expectedLocationId: IT.loc3 })))).toBe('EXPECTED_VERSION_CONFLICT');
    expect(backend.shared.placements.get(IT.loc2)!.active).toBe(true);
    await step(backend, CLIN_B, id, (x) => ({ kind: 'careTransfer', requestId: id, version: x.version, expectedLocationId: x.originalLocationId }));
    r = await readRequest(backend, id);
    expect(r.phase).toBe('HANDED_OVER');
    expect(r.appliedLocationId).not.toBeNull();
    expect(backend.shared.placements.get(IT.loc2)!.active).toBe(false);
    expect(backend.shared.placements.get(r.appliedLocationId!)).toMatchObject({ active: true, roomId: IT.roomB1, bedId: IT.bedB1 });
    const res = ok(await transportApiAs(backend, COORD_A).destinationReservation(id), 'reservation');
    expect(res).toMatchObject({ bedId: IT.bedB1, endReason: 'CONSUMED' });
    expect(completionBlockers(r)).toEqual([]);
    await step(backend, COORD_A, id, (x) => ({ kind: 'complete', requestId: id, version: x.version }));
    expect(await readRequest(backend, id)).toMatchObject({ phase: 'COMPLETED', custodyActive: false, awaitingReturn: false });
  });
});

// ---------------------------------------------------------------- C

describe('C — the destination bed reservation is exclusive; reservation is not availability', () => {
  it('a second reservation of the same bed is refused with 409; occupancy and the Emergency hold refuse too', async () => {
    const backend = setup();
    const first = await createRequest(backend, permanentDraft());
    const second = await createRequest(backend, permanentDraft({ patientId: IT.patient3, encounterId: IT.enc3, expectedLocationId: IT.loc3 }));
    const coord = transportApiAs(backend, COORD_A);
    expect(ok(await coord.destinationReservation(first), 'none yet')).toBeNull();
    await step(backend, COORD_A, first, (x) => ({ kind: 'reserveDestination', requestId: first, version: x.version, planId: x.planId }));
    expect(ok(await coord.destinationReservation(first), 'held')).toMatchObject({ bedId: IT.bedB1, endedAt: null, endReason: null, legacy: false });
    const refused = await attempt(backend, COORD_A, second, (x) => ({ kind: 'reserveDestination', requestId: second, version: x.version, planId: x.planId }));
    expect(refused.ok).toBe(false);
    expect(refused.ok ? 0 : refused.status).toBe(409);
    expect(code(refused)).toBe('BUSINESS_STATE_CONFLICT');
    expect(ok(await coord.destinationReservation(second), 'second has none')).toBeNull();
    // The reserved bed is NOT occupied in Care: the reservation is not occupancy.
    expect(ok(await coord.destination(second), 'destination')).toMatchObject({ bedId: IT.bedB1, bedOccupied: false, emergencyReserved: false });
    // A bed occupied in Care (patient 4) and a room held by Emergency are refused.
    const occupied = await createRequest(backend, permanentDraft({ patientId: IT.patient3, encounterId: IT.enc3, expectedLocationId: IT.loc3, destinationBedId: IT.bedB3 }));
    expect(ok(await coord.destination(occupied), 'occupied')).toMatchObject({ bedOccupied: true });
    expect(code(await attempt(backend, COORD_A, occupied, (x) => ({ kind: 'reserveDestination', requestId: occupied, version: x.version, planId: x.planId })))).toBe('BUSINESS_STATE_CONFLICT');
    const held = await createRequest(backend, permanentDraft({ patientId: IT.patient3, encounterId: IT.enc3, expectedLocationId: IT.loc3, destinationRoomId: IT.roomEmergency, destinationBedId: IT.bedE1 }));
    expect(ok(await coord.destination(held), 'held')).toMatchObject({ emergencyReserved: true });
    expect(code(await attempt(backend, COORD_A, held, (x) => ({ kind: 'reserveDestination', requestId: held, version: x.version, planId: x.planId })))).toBe('BUSINESS_STATE_CONFLICT');
    // A temporary transport never uses the destination reservation.
    const temp = await createRequest(backend, temporaryDraft());
    expect(code(await attempt(backend, COORD_A, temp, (x) => ({ kind: 'reserveDestination', requestId: temp, version: x.version, planId: x.planId })))).toBe('BUSINESS_STATE_CONFLICT');
  });

  it('rescheduling replaces the active reservation atomically; the freed bed can then be reserved by another plan', async () => {
    const backend = setup();
    const first = await createRequest(backend, permanentDraft());
    const second = await createRequest(backend, permanentDraft({ patientId: IT.patient3, encounterId: IT.enc3, expectedLocationId: IT.loc3 }));
    await step(backend, COORD_A, first, (x) => ({ kind: 'reserveDestination', requestId: first, version: x.version, planId: x.planId }));
    // Replacing onto an occupied bed is refused and nothing changes.
    expect(code(await attempt(backend, COORD_A, first, (x) => ({ kind: 'reschedule', requestId: first, version: x.version, destinationRoomId: IT.roomB1, destinationBedId: IT.bedB3, requestedAt: null })))).toBe('BUSINESS_STATE_CONFLICT');
    expect(await readRequest(backend, first)).toMatchObject({ planRevision: 1, destinationBedId: IT.bedB1 });
    await step(backend, COORD_A, first, (x) => ({ kind: 'reschedule', requestId: first, version: x.version, destinationRoomId: IT.roomB1, destinationBedId: IT.bedB2, requestedAt: null }));
    const r = await readRequest(backend, first);
    expect(r).toMatchObject({ planRevision: 2, destinationBedId: IT.bedB2 });
    expect(ok(await transportApiAs(backend, COORD_A).destinationReservation(first), 'new')).toMatchObject({ bedId: IT.bedB2, planRevision: 2, endedAt: null });
    const plans = await collectAllPages(transportApiAs(backend, COORD_A).plansPage(first), { getKey: (p) => p.planId, signal: signal() });
    expect(plans.items.map((p) => [p.revision, p.effective])).toEqual([
      [2, true],
      [1, false],
    ]);
    const events = await collectAllPages(transportApiAs(backend, COORD_A).eventsPage(first), { getKey: (e) => e.eventId, signal: signal() });
    expect(events.items.map((e) => e.eventType)).toContain('transport.destination.reservation.replaced');
    await step(backend, COORD_A, second, (x) => ({ kind: 'reserveDestination', requestId: second, version: x.version, planId: x.planId }));
  });

  it('a permanent pickup without a reservation acquires it atomically; a held bed refuses the pickup', async () => {
    const backend = setup();
    const first = await createRequest(backend, permanentDraft());
    const second = await createRequest(backend, permanentDraft({ patientId: IT.patient3, encounterId: IT.enc3, expectedLocationId: IT.loc3 }));
    await step(backend, COORD_A, second, (x) => ({ kind: 'reserveDestination', requestId: second, version: x.version, planId: x.planId }));
    await drive(backend, first, 'REQUESTED');
    expect(code(await attempt(backend, CLIN_A, first, (x) => ({ kind: 'pickup', requestId: first, version: x.version, planId: x.planId })))).toBe('BUSINESS_STATE_CONFLICT');
    await step(backend, COORD_A, second, (x) => ({ kind: 'cancel', requestId: second, version: x.version }));
    expect(ok(await transportApiAs(backend, COORD_A).destinationReservation(second), 'cancelled')).toMatchObject({ endReason: 'CANCELLED' });
    await step(backend, CLIN_A, first, (x) => ({ kind: 'pickup', requestId: first, version: x.version, planId: x.planId }));
    expect(ok(await transportApiAs(backend, COORD_A).destinationReservation(first), 'acquired')).toMatchObject({ bedId: IT.bedB1, endedAt: null });
  });
});

// ---------------------------------------------------------------- D

describe('D — equipment from the canonical registry and reservation', () => {
  it('reserves the canonical asset of the mode’s kind exclusively; restricted or mismatched assets are refused; release frees it', async () => {
    const backend = setup();
    const id = await createRequest(backend, temporaryDraft());
    const other = await createRequest(backend, temporaryDraft({ patientId: IT.patient3, encounterId: IT.enc3, expectedLocationId: IT.loc3 }));
    const coord = transportApiAs(backend, COORD_A);
    const list = async () => (await collectAllPages(coord.equipmentPage, { getKey: (e) => e.equipmentId, signal: signal() })).items;
    expect((await list()).map((e) => [e.reference, e.kind, e.operationallyAvailable, e.reserved])).toEqual([
      ['ST-001', 'STRETCHER', true, false],
      ['TB-001', 'TRANSPORT_BED', true, false],
      ['WC-001', 'WHEELCHAIR', true, false],
      ['WC-002', 'WHEELCHAIR', true, false],
      ['WC-009', 'WHEELCHAIR', false, false],
    ]);
    expect(code(await attempt(backend, COORD_A, id, (x) => ({ kind: 'reserveEquipment', requestId: id, version: x.version, equipmentId: IT.wheelRestricted })))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await attempt(backend, COORD_A, id, (x) => ({ kind: 'reserveEquipment', requestId: id, version: x.version, equipmentId: IT.stretcher1 })))).toBe('BUSINESS_STATE_CONFLICT');
    await step(backend, COORD_A, id, (x) => ({ kind: 'reserveEquipment', requestId: id, version: x.version, equipmentId: IT.wheel1 }));
    // The transport reservation IS the canonical reservation row (shared with Equipment and Maintenance).
    expect([...backend.shared.assetReservations.values()]).toEqual([expect.objectContaining({ assetId: IT.wheel1, purpose: 'TRANSPORT', requestId: id, releasedAt: null })]);
    expect((await list()).find((e) => e.equipmentId === IT.wheel1)).toMatchObject({ reserved: true });
    expect(code(await attempt(backend, COORD_A, other, (x) => ({ kind: 'reserveEquipment', requestId: other, version: x.version, equipmentId: IT.wheel1 })))).toBe('BUSINESS_STATE_CONFLICT');
    await step(backend, COORD_A, id, (x) => ({ kind: 'releaseEquipment', requestId: id, version: x.version }));
    expect((await list()).find((e) => e.equipmentId === IT.wheel1)).toMatchObject({ reserved: false });
    expect(code(await attempt(backend, COORD_A, id, (x) => ({ kind: 'releaseEquipment', requestId: id, version: x.version })))).toBe('BUSINESS_STATE_CONFLICT');
    // Pickup needs the equipment of the mode.
    await drive(backend, id, 'REQUESTED', { ...OUTBOUND, equipment: null });
    expect(code(await attempt(backend, CLIN_A, id, (x) => ({ kind: 'pickup', requestId: id, version: x.version, planId: x.planId })))).toBe('BUSINESS_STATE_CONFLICT');
    // A walking transport uses no equipment.
    const walk = await createRequest(backend, temporaryDraft({ patientId: IT.patient2, encounterId: IT.enc2, expectedLocationId: IT.loc2, modeId: IT.modeWalk }));
    expect(code(await attempt(backend, COORD_A, walk, (x) => ({ kind: 'reserveEquipment', requestId: walk, version: x.version, equipmentId: IT.wheel2 })))).toBe('BUSINESS_STATE_CONFLICT');
  });
});

// ---------------------------------------------------------------- E, F

describe('E/F — pickup and handover preconditions', () => {
  it('pickup needs the accepted worker, the effective plan, the time reached, the hygiene evidence and the source clinician', async () => {
    const backend = setup();
    const later = new Date(backend.now() + 3_600_000).toISOString();
    const id = await createRequest(backend, temporaryDraft({ destinationRoomId: IT.roomHygiene, requestedAt: later }));
    const pickup = (a: ServiceActor) => attempt(backend, a, id, (x) => ({ kind: 'pickup', requestId: id, version: x.version, planId: x.planId }));
    expect(code(await pickup(CLIN_A))).toBe('BUSINESS_STATE_CONFLICT');
    await drive(backend, id, 'REQUESTED', OUTBOUND, { accepted: false });
    let r = await readRequest(backend, id);
    expect(r.assignmentStatus).toBe('OFFERED');
    expect(detailCommands(perms(CLIN_A), r)).not.toContain('pickup');
    expect(code(await pickup(CLIN_A))).toBe('BUSINESS_STATE_CONFLICT');
    await drive(backend, id, 'REQUESTED');
    // Wrong plan id.
    expect(code(await attempt(backend, CLIN_A, id, (x) => ({ kind: 'pickup', requestId: id, version: x.version, planId: IT.patient1 })))).toBe('BUSINESS_STATE_CONFLICT');
    // Not yet due.
    expect(code(await pickup(CLIN_A))).toBe('BUSINESS_STATE_CONFLICT');
    backend.advance(2 * 3_600_000);
    // The destination hygiene evidence is evaluated by the server and not satisfied yet.
    await step(backend, COORD_A, id, (x) => ({ kind: 'evaluateDestination', requestId: id, version: x.version }));
    expect(ok(await transportApiAs(backend, COORD_A).destination(id), 'dest').lastEvaluation).toMatchObject({ satisfied: false, policyVersion: 3 });
    expect(code(await pickup(CLIN_A))).toBe('BUSINESS_STATE_CONFLICT');
    backend.transport.setHygieneApproved(IT.roomHygiene, true);
    await step(backend, COORD_A, id, (x) => ({ kind: 'evaluateDestination', requestId: id, version: x.version }));
    expect(ok(await transportApiAs(backend, COORD_A).destination(id), 'dest').lastEvaluation).toMatchObject({ satisfied: true, policyVersion: 3 });
    // Perspective and context: the worker lacks the code; the destination clinician is not at the source; another department sees nothing.
    expect(canOp(perms(WORKER_A1), 'confirmInternalTransportPickup')).toBe(false);
    expect(code(await pickup(WORKER_A1))).toBe('PERMISSION_DENIED');
    expect(code(await pickup(CLIN_B))).toBe('PERMISSION_DENIED');
    expect(code(await transportApiAs(backend, CLIN_C).request(id))).toBe('RESOURCE_NOT_FOUND');
    await step(backend, CLIN_A, id, (x) => ({ kind: 'pickup', requestId: id, version: x.version, planId: x.planId }));
    r = await readRequest(backend, id);
    expect(r).toMatchObject({ phase: 'PICKUP_CONFIRMED', custodyActive: true });
    // The patient reference is published only to the accepted worker.
    expect(r.patientReference).toBeNull();
    expect((await readRequest(backend, id, WORKER_A1)).patientReference).toBe('SYN-0001');
    // One physical journey per patient.
    const again = await createRequest(backend, temporaryDraft());
    await drive(backend, again, 'REQUESTED', { ...OUTBOUND, worker: WORKER_A2, equipment: IT.wheel2 });
    expect(code(await attempt(backend, CLIN_A, again, (x) => ({ kind: 'pickup', requestId: again, version: x.version, planId: x.planId })))).toBe('BUSINESS_STATE_CONFLICT');
  });

  it('the handover names an active receiver of the destination department; only the nominee confirms the exact submission', async () => {
    const backend = setup();
    const id = await createRequest(backend, temporaryDraft());
    await drive(backend, id, 'ARRIVED');
    // Arrival names the effective plan and its destination room (wrong room refused before).
    const submit = (receivingStaffId: string) => attempt(backend, WORKER_A1, id, (x) => ({ kind: 'submitHandover', requestId: id, version: x.version, receivingStaffId }));
    expect(code(await submit(IT.workerA2))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await submit(IT.clinicianA))).toBe('BUSINESS_STATE_CONFLICT');
    await step(backend, WORKER_A1, id, (x) => ({ kind: 'submitHandover', requestId: id, version: x.version, receivingStaffId: IT.clinicianB }));
    const r = await readRequest(backend, id);
    expect(r).toMatchObject({ phase: 'HANDOVER_PENDING', receivingStaffId: IT.clinicianB });
    expect(code(await attempt(backend, CLIN_A, id, (x) => ({ kind: 'confirmHandover', requestId: id, version: x.version, submissionId: x.handoverSubmissionId! })))).toBe('PERMISSION_DENIED');
    expect(code(await attempt(backend, CLIN_B, id, (x) => ({ kind: 'confirmHandover', requestId: id, version: x.version, submissionId: IT.patient1 })))).toBe('BUSINESS_STATE_CONFLICT');
    await step(backend, CLIN_B, id, (x) => ({ kind: 'confirmHandover', requestId: id, version: x.version, submissionId: x.handoverSubmissionId! }));
    expect(await readRequest(backend, id)).toMatchObject({ phase: 'HANDED_OVER' });
    expect(backend.shared.placements.get(IT.loc1)).toMatchObject({ active: true, roomId: IT.roomA1 });
  });

  it('arrival at a room other than the effective destination is refused', async () => {
    const backend = setup();
    const id = await createRequest(backend, temporaryDraft());
    await drive(backend, id, 'IN_TRANSIT');
    expect(code(await attempt(backend, WORKER_A1, id, (x) => ({ kind: 'arrival', requestId: id, version: x.version, planId: x.planId, roomId: IT.roomB1 })))).toBe('BUSINESS_STATE_CONFLICT');
    await step(backend, WORKER_A1, id, (x) => ({ kind: 'arrival', requestId: id, version: x.version, planId: x.planId, roomId: x.destinationRoomId }));
  });
});

// ---------------------------------------------------------------- assignment

describe('assignment — one open assignment per worker; explicit replacement; decline', () => {
  it('replace must be explicit; the replaced offer can no longer be answered; a decline returns the task to PENDING', async () => {
    const backend = setup();
    const id = await createRequest(backend, temporaryDraft());
    const coord = transportApiAs(backend, COORD_A);
    const workers = await collectAllPages(coord.workersPage(id), { getKey: (w) => w.staffId, signal: signal() });
    expect(workers.items.map((w) => [w.staffCode, w.assigned])).toEqual([
      ['TRN-A1', false],
      ['TRN-A2', false],
    ]);
    await step(backend, COORD_A, id, (x) => ({ kind: 'assign', requestId: id, version: x.version, workerStaffId: IT.workerA1, replace: false }));
    const offered = await readRequest(backend, id);
    expect((await collectAllPages(transportApiAs(backend, WORKER_A1).requestsPage('ASSIGNED'), { getKey: (r) => r.requestId, signal: signal() })).items.map((r) => r.requestId)).toEqual([id]);
    expect((await collectAllPages(transportApiAs(backend, WORKER_A2).requestsPage('ASSIGNED'), { getKey: (r) => r.requestId, signal: signal() })).items).toEqual([]);
    expect(code(await attempt(backend, COORD_A, id, (x) => ({ kind: 'assign', requestId: id, version: x.version, workerStaffId: IT.workerA2, replace: false })))).toBe('BUSINESS_STATE_CONFLICT');
    await step(backend, COORD_A, id, (x) => ({ kind: 'assign', requestId: id, version: x.version, workerStaffId: IT.workerA2, replace: true }));
    expect(code(await attempt(backend, WORKER_A1, id, (x) => ({ kind: 'respond', requestId: id, version: x.version, assignmentId: offered.assignmentId!, decision: 'ACCEPT' })))).toBe('PERMISSION_DENIED');
    await step(backend, WORKER_A2, id, (x) => ({ kind: 'respond', requestId: id, version: x.version, assignmentId: x.assignmentId!, decision: 'DECLINE' }));
    expect(await readRequest(backend, id)).toMatchObject({ taskStatus: 'PENDING', assignmentStatus: null, workerStaffId: null });
    const history = await collectAllPages(coord.assignmentsPage(id), { getKey: (a) => a.assignmentId, signal: signal() });
    expect(history.items.map((a) => [a.staffId, a.status])).toEqual([
      [IT.workerA2, 'REJECTED'],
      [IT.workerA1, 'REVOKED'],
    ]);
  });
});

// ---------------------------------------------------------------- H, I

describe('H/I — cancellation before vs after pickup; escalations block completion', () => {
  it('before pickup the cancellation closes the assignment and the reservations; after pickup it is refused', async () => {
    const backend = setup();
    const id = await createRequest(backend, permanentDraft({ modeId: IT.modeWheel }));
    await drive(backend, id, 'REQUESTED');
    await step(backend, COORD_A, id, (x) => ({ kind: 'reserveDestination', requestId: id, version: x.version, planId: x.planId }));
    const before = await readRequest(backend, id);
    expect(cancelState(before)).toBe('offered');
    expect(detailCommands(perms(COORD_A), before)).toContain('cancel');
    await step(backend, COORD_A, id, (x) => ({ kind: 'cancel', requestId: id, version: x.version }));
    expect(await readRequest(backend, id)).toMatchObject({ phase: 'CANCELLED', taskStatus: 'CANCELLED', custodyActive: false });
    expect([...backend.shared.assetReservations.values()][0]).toMatchObject({ endReason: 'CANCELLED' });
    expect(ok(await transportApiAs(backend, COORD_A).destinationReservation(id), 'res')).toMatchObject({ endReason: 'CANCELLED' });
    const assignments = await collectAllPages(transportApiAs(backend, COORD_A).assignmentsPage(id), { getKey: (a) => a.assignmentId, signal: signal() });
    expect(assignments.items.map((a) => a.status)).toEqual(['REVOKED']);

    const moving = await createRequest(backend, temporaryDraft({ patientId: IT.patient3, encounterId: IT.enc3, expectedLocationId: IT.loc3 }));
    await drive(backend, moving, 'PICKUP_CONFIRMED');
    const after = await readRequest(backend, moving);
    expect(cancelState(after)).toBe('afterPickup');
    expect(detailCommands(perms(COORD_A), after)).not.toContain('cancel');
    expect(detailCommands(perms(COORD_A), after)).toContain('escalate');
    expect(code(await attempt(backend, COORD_A, moving, (x) => ({ kind: 'cancel', requestId: moving, version: x.version })))).toBe('BUSINESS_STATE_CONFLICT');
  });

  it('an open escalation blocks completion and cancellation until the coordinator resolves it', async () => {
    const backend = setup();
    const id = await createRequest(backend, temporaryDraft());
    await step(backend, COORD_A, id, (x) => ({ kind: 'escalate', requestId: id, version: x.version, reason: 'SUPERVISOR' }));
    expect(cancelState(await readRequest(backend, id))).toBe('blockedByEscalation');
    expect(code(await attempt(backend, COORD_A, id, (x) => ({ kind: 'cancel', requestId: id, version: x.version })))).toBe('BUSINESS_STATE_CONFLICT');
    const first = (await collectAllPages(transportApiAs(backend, COORD_A).eventsPage(id), { getKey: (e) => e.eventId, signal: signal() })).items.find((e) => e.eventType === 'transport.condition.escalated')!;
    await step(backend, COORD_A, id, (x) => ({ kind: 'resolveEscalation', requestId: id, version: x.version, escalationId: first.resourceId }));
    await drive(backend, id, 'HANDED_OVER');
    // The accepted worker reports; the coordinator resolves.
    await step(backend, WORKER_A1, id, (x) => ({ kind: 'escalate', requestId: id, version: x.version, reason: 'BLOCKED' }));
    const r = await readRequest(backend, id);
    expect(r).toMatchObject({ phase: 'HANDED_OVER', openEscalations: 1 });
    expect(completionBlockers(r)).toEqual(['escalations']);
    expect(code(await attempt(backend, COORD_A, id, (x) => ({ kind: 'complete', requestId: id, version: x.version })))).toBe('BUSINESS_STATE_CONFLICT');
    // Another worker of the department is not the reporter of this transport.
    expect(code(await attempt(backend, WORKER_A2, id, (x) => ({ kind: 'escalate', requestId: id, version: x.version, reason: 'ASSISTANCE' })))).toBe('PERMISSION_DENIED');
    expect(code(await attempt(backend, WORKER_A1, id, (x) => ({ kind: 'resolveEscalation', requestId: id, version: x.version, escalationId: first.resourceId })))).toBe('PERMISSION_DENIED');
    const events = (await collectAllPages(transportApiAs(backend, COORD_A).eventsPage(id), { getKey: (e) => e.eventId, signal: signal() })).items;
    const open = events.find((e) => e.eventType === 'transport.condition.escalated' && e.resourceId !== first.resourceId)!;
    expect(code(await attempt(backend, COORD_A, id, (x) => ({ kind: 'resolveEscalation', requestId: id, version: x.version, escalationId: first.resourceId })))).toBe('BUSINESS_STATE_CONFLICT');
    await step(backend, COORD_A, id, (x) => ({ kind: 'resolveEscalation', requestId: id, version: x.version, escalationId: open.resourceId }));
    expect(completionBlockers(await readRequest(backend, id))).toEqual([]);
    await step(backend, COORD_A, id, (x) => ({ kind: 'complete', requestId: id, version: x.version }));
    expect(await readRequest(backend, id)).toMatchObject({ phase: 'COMPLETED', openEscalations: 0 });
  });
});

// ---------------------------------------------------------------- J, K, N

describe('J/K/N — idempotency, expected versions, unknown outcome', () => {
  it('the same key and body replays the stored result once applied; the same key with another body is an idempotency conflict', async () => {
    const backend = setup();
    const id = await createRequest(backend, temporaryDraft());
    await drive(backend, id, 'PICKUP_CONFIRMED');
    const r = await readRequest(backend, id, WORKER_A1);
    const api = transportApiAs(backend, WORKER_A1);
    const key = flowKey();
    const start: TransportAction = { kind: 'start', requestId: id, version: r.version };
    const first = ok(await api.send(start, key), 'first');
    const replay = ok(await api.send(start, key), 'replay');
    expect(replay.id).toBe(first.id);
    expect((await readRequest(backend, id)).version).toBe(r.version + 1);
    expect(code(await api.send({ ...start, version: r.version + 1 }, key))).toBe('IDEMPOTENCY_CONFLICT');
    // A malformed key never leaves the client (refused locally; no request is sent).
    backend.calls.length = 0;
    expect(code(await raw(backend, WORKER_A1, 'startInternalTransportMovement', { pathParams: { requestId: id }, body: { version: r.version + 1 }, idempotencyKey: 'not-a-uuid' }))).toBe('IDEMPOTENCY_KEY_REQUIRED');
    expect(posts(backend)).toEqual([]);
  });

  it('a stale version is refused by the server (409) and, for consequential acts, locally before sending', async () => {
    const backend = setup();
    const id = await createRequest(backend, temporaryDraft());
    await drive(backend, id, 'REQUESTED');
    const r = await readRequest(backend, id, CLIN_A);
    // Someone else changes the request meanwhile.
    await step(backend, COORD_A, id, (x) => ({ kind: 'evaluateDestination', requestId: id, version: x.version }));
    const api = transportApiAs(backend, CLIN_A);
    const pickup: TransportAction = { kind: 'pickup', requestId: id, version: r.version, planId: r.planId };
    expect(code(await api.send(pickup, flowKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    backend.calls.length = 0;
    const local = await api.run(pickup, flowKey());
    expect(code(local)).toBe('EXPECTED_VERSION_CONFLICT');
    expect(local.ok ? true : local.outcomeUnknown).toBe(false);
    expect(posts(backend)).toEqual([]);
  });

  it('a lost response is an unknown outcome; reading reconciles it; the same key replays without applying twice', async () => {
    const backend = setup();
    const id = await createRequest(backend, temporaryDraft());
    await drive(backend, id, 'REQUESTED');
    const r = await readRequest(backend, id, CLIN_A);
    const api = transportApiAs(backend, CLIN_A);
    const key = flowKey();
    const pickup: TransportAction = { kind: 'pickup', requestId: id, version: r.version, planId: r.planId };
    backend.loseResponse((c) => c.method === 'POST' && c.path.endsWith('/pickup'));
    const lost = await api.run(pickup, key);
    expect(lost.ok).toBe(false);
    expect(lost.ok ? false : lost.outcomeUnknown).toBe(true);
    // Reconciliation by reading: the server applied it.
    const read = await readRequest(backend, id, CLIN_A);
    expect(read).toMatchObject({ phase: 'PICKUP_CONFIRMED', version: r.version + 1 });
    // "Send the same again" with the SAME key replays the stored result; nothing is applied twice.
    ok(await api.send(pickup, key), 'replay');
    expect((await readRequest(backend, id, CLIN_A)).version).toBe(r.version + 1);
    // The app's run() re-reads first and refuses locally: the reviewed version is gone.
    backend.calls.length = 0;
    expect(code(await api.run(pickup, flowKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    expect(posts(backend)).toEqual([]);
  });
});

// ---------------------------------------------------------------- L

const ALL_CODES = [...new Set([...IT_CODES.admin, ...IT_CODES.coordinator, ...IT_CODES.worker, ...IT_CODES.clinician])];

/** A request-shaped call for every operation (authorization is checked before any business rule). */
function probe(op: OperationId, requestId: string): { pathParams?: Record<string, string>; body?: unknown; query?: Record<string, string> } {
  const at = { requestId };
  const v = { version: 0 };
  const bodies: Partial<Record<OperationId, unknown>> = {
    createInternalTransportRequest: { ...temporaryDraft() },
    rescheduleInternalTransport: { ...v, destinationRoomId: IT.roomExam, destinationBedId: null, requestedAt: null },
    createInternalTransportReturn: { ...v, modeId: IT.modeWalk, requestedAt: null },
    assignInternalTransportWorker: { ...v, workerStaffId: IT.workerA1, replace: false },
    respondToInternalTransportAssignment: { ...v, decision: 'ACCEPT' },
    reserveInternalTransportEquipment: { ...v, equipmentId: IT.wheel1 },
    reserveInternalTransportDestination: { ...v, planId: requestId },
    confirmInternalTransportPickup: { ...v, planId: requestId },
    confirmInternalTransportArrival: { ...v, planId: requestId, roomId: IT.roomExam },
    submitInternalTransportHandover: { ...v, receivingStaffId: IT.clinicianB },
    confirmInternalTransportHandover: { ...v, submissionId: requestId },
    applyInternalTransportCareLocationTransfer: { ...v, expectedLocationId: IT.loc1 },
    escalateInternalTransportRequest: { ...v, reason: 'ASSISTANCE' },
  };
  const m = OPERATIONS[op];
  const pathParams: Record<string, string> = {};
  for (const name of m.pathParams as readonly string[]) pathParams[name] = name === 'requestId' ? requestId : IT.patient1;
  return {
    ...(Object.keys(pathParams).length > 0 ? { pathParams: { ...at, ...pathParams } } : {}),
    ...(m.hasRequestBody ? { body: bodies[op] ?? v } : {}),
  };
}

describe('L — authorization: 403 for every missing code; presentation agrees with the server', () => {
  const cases = TRANSPORT_OPERATION_IDS.flatMap((op) => {
    const auth = OPERATIONS[op].authorization;
    const reqs = auth && auth.boundary === 'permission-protected' ? (auth.requirements as readonly { mode: 'ALL' | 'ANY'; codes: readonly string[] }[]) : [];
    return reqs.flatMap((req) => (req.mode === 'ALL' ? req.codes.map((c) => [op, [c]] as const) : [[op, req.codes] as const]));
  });

  it('covers all 29 operations', () => {
    expect(TRANSPORT_OPERATION_IDS).toHaveLength(29);
    expect(new Set(cases.map(([op]) => op)).size).toBe(29);
  });

  it.each(cases)('%s without %j is refused with 403 and never offered', async (op, missing) => {
    const backend = setup();
    const id = await createRequest(backend, temporaryDraft());
    const actor: ServiceActor = { name: `missing-${missing.join('+')}`, codes: { [IT.h1]: ALL_CODES.filter((c) => !missing.includes(c)) }, staffId: IT.coordA };
    expect(canOp(perms(actor), op)).toBe(false);
    expect(missingCodes(perms(actor), op).length).toBeGreaterThan(0);
    const r = await raw(backend, actor, op, probe(op, id));
    expect(r.ok ? 200 : r.status).toBe(403);
    expect(code(r)).toBe('PERMISSION_DENIED');
  });

  // A presented operation may still be refused by the server's CONTEXT rules (42501 → 403 / 404, e.g. not the offered
  // worker): presentation decides visibility only. The strict direction is checked: never presented ⇒ always 403.
  it.each(Object.entries(IT_ACTORS))('every operation the client does not present to %s is refused with 403 by the server', async (_, actor) => {
    const backend = setup(actor);
    const id = await createRequest(backend, temporaryDraft());
    backend.setActor(actor);
    for (const op of TRANSPORT_OPERATION_IDS) {
      const hospitalId = Object.keys(actor.codes)[0];
      const m = OPERATIONS[op];
      const p = probe(op, id);
      const path = m.path.replace(/\{(\w+)\}/g, (_x, name: string) => p.pathParams![name]);
      const reply = backend.route({ method: m.method, path, query: new URLSearchParams(), headers: { 'X-Hospital-Id': hospitalId, ...(m.idempotencyKey ? { 'Idempotency-Key': flowKey() } : {}) }, body: p.body });
      const status = reply === 'network' ? 0 : reply.status;
      if (!canPresentOperation(perms(actor, hospitalId), op)) expect({ op, status }).toEqual({ op, status: 403 });
      else expect({ op, hospitalDenied: reply !== 'network' && JSON.stringify(reply.body).includes('HOSPITAL_ACCESS_DENIED') }).toEqual({ op, hospitalDenied: false });
    }
  });

  it('perspectives follow from codes; another hospital finds nothing', async () => {
    expect(transportPerspectives(perms(COORD_A))).toEqual(['requestReader', 'coordinator', 'historyReader', 'equipmentReader', 'modeReader', 'escalationReporter']);
    expect(transportPerspectives(perms(WORKER_A1))).toEqual(['requestReader', 'worker', 'historyReader', 'modeReader', 'escalationReporter']);
    expect(transportPerspectives(perms(CLIN_A))).toEqual(['requestReader', 'originator', 'pickupClinician', 'receiver', 'careTransfer', 'historyReader', 'modeReader']);
    expect(transportPerspectives(perms(ADMIN))).toEqual(['equipmentReader', 'modeReader']);
    const backend = setup();
    const id = await createRequest(backend, temporaryDraft());
    expect((await collectAllPages(transportApiAs(backend, H2, IT.h2).requestsPage('ALL'), { getKey: (r) => r.requestId, signal: signal() })).items).toEqual([]);
    expect(code(await transportApiAs(backend, H2, IT.h2).request(id))).toBe('RESOURCE_NOT_FOUND');
    expect(code(await transportApiAs(backend, H2, IT.h1).request(id))).toBe('HOSPITAL_ACCESS_DENIED');
    expect(Object.keys(TRANSPORT_OPERATIONS)).toHaveLength(29);
  });
});

// ---------------------------------------------------------------- M

describe('M — pagination beyond 100 rows', () => {
  it('collects 230 requests in three pages of at most 100, newest first, without truncation; a cursor is bound to its filters', async () => {
    const backend = setup();
    const created: string[] = [];
    for (let i = 0; i < 230; i += 1) created.push(await createRequest(backend, temporaryDraft()));
    const api = transportApiAs(backend, CLIN_A);
    const all = await collectAllPages(api.requestsPage('ALL'), { getKey: (r) => r.requestId, signal: signal(), limit: 100 });
    expect(all.truncated).toBe(false);
    expect(all.pages).toBe(3);
    expect(all.items).toHaveLength(230);
    expect(all.items.map((r) => r.requestId)).toEqual([...created].reverse());
    const first = await api.requestsPage('ALL')({ cursor: null, limit: 100 });
    expect(first.items).toHaveLength(100);
    expect(first.hasMore).toBe(true);
    // The ALL cursor is not accepted for the ASSIGNED view.
    await expect(api.requestsPage('ASSIGNED')({ cursor: first.nextCursor, limit: 100 })).rejects.toBeInstanceOf(ApiPageError);
    expect(backend.served.some((s) => s.op === 'listInternalTransportRequests' && s.status === 400)).toBe(true);
  });
});

// ---------------------------------------------------------------- Z

describe('Z — operation coverage', () => {
  it('every one of the 29 Internal Transport operations answered 2xx at least once in these scenarios', () => {
    const succeeded = new Set(backends.flatMap((b) => b.served.filter((s) => s.status >= 200 && s.status < 300).map((s) => s.op)));
    const missing = TRANSPORT_OPERATION_IDS.filter((op) => !succeeded.has(op));
    expect(missing).toEqual([]);
  });
});
