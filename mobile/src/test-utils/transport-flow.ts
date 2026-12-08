/**
 * Test-only driver of the P16.08-A Internal Transport flow through the REAL
 * typed client and the REAL transport API (`createTransportApi`) against the
 * labelled MOCK services backend (`services-backend/`). Every step is a
 * published operation made as the actor that operation needs, each with a
 * fresh read of the version it carries. Synthetic identities and
 * identifiers only.
 */
import type { HospitalCall } from '@/features/care/api-helpers';
import { createTransportApi, type CreateTransportDraft, type TransportAction, type TransportApi } from '@/features/internal-transport/transport-api';
import type { TransportPhase, TransportRequest } from '@/features/internal-transport/transport-contracts';
import type { ApiResult } from '@/services/api/client/api-client';

import { IT, IT_ACTORS, type ServiceActor, type ServicesBackend } from './services-backend';

let seq = 0;
/** A fresh synthetic Idempotency-Key (UUID v4 shape). */
export const flowKey = () => `5e71ffff-0000-4000-9100-${String(++seq).padStart(12, '0')}`;

export function ok<T>(r: ApiResult<T>, what = 'step'): T {
  if (!r.ok) throw new Error(`${what}: expected success, got ${r.kind} ${r.status} ${r.error.code}`);
  return r.data;
}

export function transportApiAs(backend: ServicesBackend, actor: ServiceActor, hospitalId: string = IT.h1): TransportApi {
  const client = backend.client();
  backend.setActor(actor);
  const call = ((op: never, options: object) => {
    backend.setActor(actor);
    return client.call(op, { ...options, hospitalId } as never);
  }) as unknown as HospitalCall;
  return createTransportApi(call);
}

/** The current request (read as `actor`). */
export async function readRequest(backend: ServicesBackend, requestId: string, actor: ServiceActor = IT_ACTORS.coordA): Promise<TransportRequest> {
  return ok(await transportApiAs(backend, actor).request(requestId), 'read request');
}

/** One versioned step: reads the request as `actor`, builds the action from it, sends it with a fresh key. */
export async function step(backend: ServicesBackend, actor: ServiceActor, requestId: string, build: (r: TransportRequest) => TransportAction): Promise<string> {
  const api = transportApiAs(backend, actor);
  const r = ok(await api.request(requestId), 'read before step');
  const action = build(r);
  return ok(await api.send(action, flowKey()), action.kind).id;
}

/** The default temporary examination draft: patient 1 from room A1 to the examination room, by wheelchair. */
export const temporaryDraft = (overrides: Partial<CreateTransportDraft> = {}): CreateTransportDraft => ({
  patientId: IT.patient1,
  encounterId: IT.enc1,
  expectedLocationId: IT.loc1,
  destinationRoomId: IT.roomExam,
  destinationBedId: null,
  modeId: IT.modeWheel,
  kind: 'TEMPORARY',
  purpose: 'EXAMINATION',
  requestedAt: null,
  ...overrides,
});

/** The default permanent relocation draft: patient 2 from bed A2 to bed B1, walking. */
export const permanentDraft = (overrides: Partial<CreateTransportDraft> = {}): CreateTransportDraft => ({
  patientId: IT.patient2,
  encounterId: IT.enc2,
  expectedLocationId: IT.loc2,
  destinationRoomId: IT.roomB1,
  destinationBedId: IT.bedB1,
  modeId: IT.modeWalk,
  kind: 'PERMANENT',
  purpose: 'CARE_RELOCATION',
  requestedAt: null,
  ...overrides,
});

export async function createRequest(backend: ServicesBackend, draft: CreateTransportDraft, actor: ServiceActor = IT_ACTORS.clinicianA): Promise<string> {
  return ok(await transportApiAs(backend, actor).send({ kind: 'create', draft }, flowKey()), 'create').id;
}

/** The actors of one leg (outbound from department A, return from department B). */
export type LegActors = { readonly coord: ServiceActor; readonly worker: ServiceActor; readonly pickup: ServiceActor; readonly receiver: ServiceActor; readonly receiverStaffId: string; readonly equipment: string | null };
export const OUTBOUND: LegActors = { coord: IT_ACTORS.coordA, worker: IT_ACTORS.workerA1, pickup: IT_ACTORS.clinicianA, receiver: IT_ACTORS.clinicianB, receiverStaffId: IT.clinicianB, equipment: IT.wheel1 };
export const RETURN_LEG: LegActors = { coord: IT_ACTORS.coordB, worker: IT_ACTORS.workerB1, pickup: IT_ACTORS.clinicianB, receiver: IT_ACTORS.clinicianA, receiverStaffId: IT.clinicianA, equipment: IT.wheel2 };

const ORDER: readonly TransportPhase[] = ['REQUESTED', 'PICKUP_CONFIRMED', 'IN_TRANSIT', 'ARRIVED', 'HANDOVER_PENDING', 'HANDED_OVER', 'COMPLETED'];

/**
 * Drives a REQUESTED request up to `until` with the leg's actors:
 * assign + accept (+ equipment when the mode needs it) → pickup → start →
 * arrival → handover submission → confirmation (→ Care transfer for a
 * PERMANENT transport when `transfer`) → completion.
 */
export async function drive(backend: ServicesBackend, requestId: string, until: TransportPhase, leg: LegActors = OUTBOUND, options: { readonly transfer?: boolean; readonly accepted?: boolean } = {}): Promise<void> {
  const reached = (p: TransportPhase) => ORDER.indexOf(until) >= ORDER.indexOf(p);
  const r0 = await readRequest(backend, requestId, leg.coord);
  if (r0.assignmentStatus === null) {
    await step(backend, leg.coord, requestId, (r) => ({ kind: 'assign', requestId, version: r.version, workerStaffId: leg.worker.staffId!, replace: false }));
  }
  if (options.accepted === false) return;
  const r1 = await readRequest(backend, requestId, leg.coord);
  if (r1.assignmentStatus === 'OFFERED') await step(backend, leg.worker, requestId, (r) => ({ kind: 'respond', requestId, version: r.version, assignmentId: r.assignmentId!, decision: 'ACCEPT' }));
  if (r1.equipmentKind !== null && leg.equipment) await step(backend, leg.coord, requestId, (r) => ({ kind: 'reserveEquipment', requestId, version: r.version, equipmentId: leg.equipment! }));
  if (!reached('PICKUP_CONFIRMED')) return;
  await step(backend, leg.pickup, requestId, (r) => ({ kind: 'pickup', requestId, version: r.version, planId: r.planId }));
  if (!reached('IN_TRANSIT')) return;
  await step(backend, leg.worker, requestId, (r) => ({ kind: 'start', requestId, version: r.version }));
  if (!reached('ARRIVED')) return;
  await step(backend, leg.worker, requestId, (r) => ({ kind: 'arrival', requestId, version: r.version, planId: r.planId, roomId: r.destinationRoomId }));
  if (!reached('HANDOVER_PENDING')) return;
  await step(backend, leg.worker, requestId, (r) => ({ kind: 'submitHandover', requestId, version: r.version, receivingStaffId: leg.receiverStaffId }));
  if (!reached('HANDED_OVER')) return;
  await step(backend, leg.receiver, requestId, (r) => ({ kind: 'confirmHandover', requestId, version: r.version, submissionId: r.handoverSubmissionId! }));
  const handed = await readRequest(backend, requestId, leg.coord);
  if (handed.kind === 'PERMANENT' && options.transfer !== false && reached('COMPLETED')) {
    await step(backend, leg.receiver, requestId, (r) => ({ kind: 'careTransfer', requestId, version: r.version, expectedLocationId: r.originalLocationId }));
  }
  if (!reached('COMPLETED')) return;
  await step(backend, leg.coord, requestId, (r) => ({ kind: 'complete', requestId, version: r.version }));
}
