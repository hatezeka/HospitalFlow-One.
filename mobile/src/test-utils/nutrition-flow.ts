/**
 * Test-only driver of the P16.08-F Nutrition flow through the REAL typed
 * client and the REAL nutrition API (`createNutritionApi`) against the
 * labelled MOCK services backend (`services-backend/`). Every step is a
 * published operation made as the actor that operation needs, each with a
 * fresh read of the REQUEST version it carries. Synthetic identities,
 * identifiers, meals ("SYN-MEAL-A") and allergens only; nothing here
 * recommends a diet or records consumption.
 */
import type { HospitalCall } from '@/features/care/api-helpers';
import { createNutritionApi, type NutritionAction, type NutritionApi } from '@/features/nutrition/nutrition-api';
import type { NutritionRequest } from '@/features/nutrition/nutrition-contracts';
import type { ApiResult } from '@/services/api/client/api-client';

import { NU, NU_ACTORS, type ServiceActor, type ServicesBackend } from './services-backend';

let seq = 0;
/** A fresh synthetic Idempotency-Key (UUID v4 shape). */
export const nuKey = () => `5e76ffff-0000-4000-9600-${String(++seq).padStart(12, '0')}`;

export function ok<T>(r: ApiResult<T>, what = 'step'): T {
  if (!r.ok) throw new Error(`${what}: expected success, got ${r.kind} ${r.status} ${r.error.code}`);
  return r.data;
}

export function nutritionApiAs(backend: ServicesBackend, actor: ServiceActor, hospitalId: string = NU.h1): NutritionApi {
  const client = backend.client();
  backend.setActor(actor);
  const call = ((op: never, options: object) => {
    backend.setActor(actor);
    return client.call(op, { ...options, hospitalId } as never);
  }) as unknown as HospitalCall;
  return createNutritionApi(call);
}

/** The current request (read as `actor`). */
export async function readNuRequest(backend: ServicesBackend, requestId: string, actor: ServiceActor = NU_ACTORS.cookA): Promise<NutritionRequest> {
  return ok(await nutritionApiAs(backend, actor).request(requestId), 'read request');
}

/** One versioned step: reads the request (as `reader`, default the actor), builds the action and sends it as `actor` with a fresh key. */
export async function nuStep(backend: ServicesBackend, actor: ServiceActor, requestId: string, build: (r: NutritionRequest) => NutritionAction, reader: ServiceActor = actor): Promise<string> {
  const r = await readNuRequest(backend, requestId, reader);
  const action = build(r);
  return ok(await nutritionApiAs(backend, actor).send(action, nuKey()), action.kind).id;
}

/** Creates a request of the Care team (nurse A) for patient 1 / encounter 1 for an offer (default offer A, one portion). */
export async function createNuRequest(backend: ServicesBackend, offerId: string = NU.offerA, portions = 1, actor: ServiceActor = NU_ACTORS.nurseA, source: 'PATIENT' | 'CARE' = 'CARE'): Promise<string> {
  const action: NutritionAction = { kind: 'createRequest', patientId: NU.patient1, encounterId: NU.encounter1, offerId, portions, preferenceId: null, source };
  return ok(await nutritionApiAs(backend, actor).send(action, nuKey()), 'createRequest').id;
}

export type NuStage = 'CREATED' | 'REVIEWED' | 'ASSIGNED' | 'ACCEPTED' | 'RESERVED' | 'PREPARED' | 'VERIFIED' | 'ISSUED' | 'DELIVERED' | 'RECEIVED' | 'COMPLETED';
const ORDER: readonly NuStage[] = ['CREATED', 'REVIEWED', 'ASSIGNED', 'ACCEPTED', 'RESERVED', 'PREPARED', 'VERIFIED', 'ISSUED', 'DELIVERED', 'RECEIVED', 'COMPLETED'];
export type NuFlow = { requestId: string; assignmentId?: string; reservationId?: string; preparationId?: string; issueId?: string; deliveryId?: string };

/**
 * Drives ONE new request up to `until` (inclusive): nurse A requests for patient 1; cook B reviews and offers the task to cook A
 * (assignment targets ANOTHER worker); cook A accepts, reserves, prepares; cook B verifies (independent); cook A issues to the
 * patient's current room and records the delivery; the linked patient accepts the exact portions; cook B completes.
 */
export async function nuRequestTo(backend: ServicesBackend, until: NuStage, opts: { readonly offerId?: string; readonly portions?: number } = {}): Promise<NuFlow> {
  const { cookA, cookB, patient1 } = NU_ACTORS;
  const reach = (s: NuStage) => ORDER.indexOf(s) <= ORDER.indexOf(until);
  const requestId = await createNuRequest(backend, opts.offerId ?? NU.offerA, opts.portions ?? 1);
  const flow: NuFlow = { requestId };
  const v = (r: NutritionRequest) => ({ requestId, version: r.version });
  if (reach('REVIEWED')) await nuStep(backend, cookB, requestId, (r) => ({ kind: 'reviewRequest', ...v(r), approved: true }));
  if (reach('ASSIGNED')) flow.assignmentId = await nuStep(backend, cookB, requestId, (r) => ({ kind: 'assignTask', ...v(r), staffId: NU.cookA, replaceActive: false }));
  if (reach('ACCEPTED')) await nuStep(backend, cookA, requestId, (r) => ({ kind: 'respondAssignment', ...v(r), assignmentId: flow.assignmentId!, accepted: true }));
  if (reach('RESERVED')) flow.reservationId = await nuStep(backend, cookA, requestId, (r) => ({ kind: 'reservePortions', ...v(r) }));
  if (reach('PREPARED')) flow.preparationId = await nuStep(backend, cookA, requestId, (r) => ({ kind: 'prepareMeal', ...v(r), mealRevisionId: r.mealRevisionId, portions: r.portions }));
  if (reach('VERIFIED')) await nuStep(backend, cookB, requestId, (r) => ({ kind: 'verifyPreparation', ...v(r), preparationId: flow.preparationId!, approved: true }));
  if (reach('ISSUED')) flow.issueId = await nuStep(backend, cookA, requestId, (r) => ({ kind: 'issueMeal', ...v(r), preparationId: flow.preparationId!, portions: r.portions, roomId: NU.room1 }));
  if (reach('DELIVERED')) flow.deliveryId = await nuStep(backend, cookA, requestId, (r) => ({ kind: 'recordDelivery', ...v(r), issueId: flow.issueId!, roomId: NU.room1 }));
  if (reach('RECEIVED')) await nuStep(backend, patient1, requestId, (r) => ({ kind: 'confirmDelivery', ...v(r), deliveryId: flow.deliveryId!, accepted: true, reportedPortions: r.portions, source: 'PATIENT' }));
  if (reach('COMPLETED')) await nuStep(backend, cookB, requestId, (r) => ({ kind: 'completeRequest', ...v(r) }));
  return flow;
}
