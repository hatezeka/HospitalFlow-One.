/**
 * P16.07-D scenarios through the REAL typed client (`createApiClient`,
 * generated from the pinned INT-01 snapshot), the REAL runtime validators
 * and the REAL team API (`createTeamApi`), against the labelled MOCK backend
 * `src/test-utils/emergency-backend.ts` (shared state with the P16.07-A
 * fleet, P16.07-B missions and P16.07-C dispatch). Every incoming case is
 * created by the real upstream operations (dispatch case + linked mission +
 * sharing offer).
 *
 *   H  team / room / equipment readiness (backend-evaluated); reservation is
 *      not availability; specialist lifecycle
 *   I  arrival is a HUMAN observation (with a discrepancy variant); a GPS
 *      position never confirms it, and an observation is not acceptance
 *   J  submission from B, review, clarification round trip → new revision
 *   K  exact-version acceptance: stale / superseded refused (locally and by
 *      the server); responsibility + receiving encounter atomically; BOTH
 *      acceptance codes required
 *   O  doctor / nurse / coordinator / crew / dispatcher on all 39 operations;
 *      department and hospital isolation; revocation of an offer
 *   P  stale versions, idempotency, unknown outcome on acceptance
 *   Q  pagination beyond 100 rows; a late answer for another case is discarded
 *
 * Distinct synthetic actors and identifiers (`5e700000-`). No real backend,
 * no real receiving hospital, no PostgreSQL concurrency is claimed.
 */
import { act, renderHook } from '@testing-library/react-native';

import { parseEffectivePermissions } from '@/access/permissions';
import { canPresentOperation } from '@/navigation/operation-access';
import type { ApiResult } from '@/services/api/client/api-client';
import { OPERATIONS, type OperationId } from '@/services/api/generated/openapi.generated';
import { collectAllPages } from '@/services/pagination/collect-pages';
import { createEmergencyBackend, EM, EM_CODES, type EmActor, type EmergencyBackend, type SyntheticRequest } from '@/test-utils/emergency-backend';
import { dispatchApiAs, DISPATCH_ACTORS } from '@/test-utils/emergency-dispatch-flow';
import { flowKey, missionApiAs, MISSION_ACTORS, ok } from '@/test-utils/emergency-mission-flow';
import {
  acceptCurrent,
  confirmAssignment,
  crewStep,
  declareAvailable,
  makeReady,
  offeredIncoming,
  reviewCurrent,
  submitHandover,
  teamApiAs,
  teamStep,
  TEAM_ACTORS,
  type Incoming,
} from '@/test-utils/emergency-team-flow';

import { ApiPageError } from '../care/api-helpers';
import { teamPerspectives } from '../emergency-team/team-access';
import { acceptableAt, reviewBody } from '../emergency-team/team-api';
import { TEAM_OPERATIONS } from '../emergency-team/team-contracts';
import { acceptanceBlockers, alertCommands, readinessOffered, reviewOffered } from '../emergency-team/team-presentation';
import { useApiResource } from '../patient/patient-state';

const { doctor: DOCTOR, doctor2: DOCTOR2, nurse: NURSE, coordinator: COORD, admin: ADMIN, specialist: SPECIALIST, otherDept: OTHER_DEPT, reviewOnly: REVIEW_ONLY, transferOnly: TRANSFER_ONLY, h2Doctor: H2 } = TEAM_ACTORS;
const { lead: LEAD, driver: DRIVER } = MISSION_ACTORS;
const { dispatcher: DISPATCHER } = DISPATCH_ACTORS;

const code = (r: ApiResult<unknown>) => (r.ok ? 'OK' : r.error.code);
const perms = (a: EmActor, h: string = EM.receiving) => parseEffectivePermissions(h, { permissions: a.codes[h] ?? [] });
const signal = () => new AbortController().signal;
const posts = (b: EmergencyBackend) => b.calls.filter((c) => c.method !== 'GET');
/** Raw typed-client call (server enforcement without the app's re-read). */
const anyBody = (b: unknown): b is never => b !== Symbol.for('never');
function raw(backend: EmergencyBackend, actor: EmActor, op: OperationId, options: { pathParams?: Record<string, string>; body?: unknown; query?: Record<string, string>; idempotencyKey?: string }, hospitalId: string = EM.receiving) {
  const client = backend.client();
  backend.setActor(actor);
  return client.call(op, { hospitalId, idempotencyKey: OPERATIONS[op].method === 'GET' ? undefined : flowKey(), validate: anyBody, ...options } as never) as Promise<ApiResult<unknown>>;
}

async function setup(acknowledge = true) {
  const backend = createEmergencyBackend({ actor: DOCTOR });
  const incoming = await offeredIncoming(backend, { acknowledge });
  return { backend, ...incoming, as: (a: EmActor, h: string = EM.receiving) => teamApiAs(backend, a, h) };
}
const caseOf = async (backend: EmergencyBackend, incomingId: string, a: EmActor = DOCTOR) => ok(await teamApiAs(backend, a).case(incomingId), 'case');

/**
 * Arrival at the destination, handover submitted, arrival observed by the nurse: ready for review. P16.08
 * (EHT:59, EHT:92): TEAM-A is assigned and the DOCTOR confirmed it (`confirmed: false` leaves it unconfirmed).
 * P16.08 INT-22 (EHT:53): a second reviewing doctor must be a confirmed member too (`members`).
 */
async function atHandover(backend: EmergencyBackend, inc: Incoming, options: { readonly confirmed?: boolean; readonly members?: readonly EmActor[] } = {}) {
  await submitHandover(backend, inc);
  ok(await teamStep(backend, NURSE, inc.incomingId, (version) => ({ kind: 'observeArrival', incomingId: inc.incomingId, version, observation: 'OBSERVED' })), 'arrival');
  await confirmAssignment(backend, inc.incomingId, options.confirmed === false ? [] : (options.members ?? [DOCTOR]));
}

describe('H — readiness, reservation vs availability, specialists', () => {
  it('readiness is evaluated by the backend against the CURRENT team, room and mandatory preparations', async () => {
    const { backend, incomingId } = await setup();
    const coord = teamApiAs(backend, COORD);
    // Nothing held yet: the confirmation is offered (the server decides) and refused.
    let c = await caseOf(backend, incomingId);
    expect(c).toMatchObject({ status: 'ACKNOWLEDGED', ready: false, teamAssignmentId: null, roomReservationId: null });
    expect(readinessOffered(perms(COORD), c)).toBe(true);
    expect(readinessOffered(perms(NURSE), c)).toBe(false);
    expect(code(await teamStep(backend, COORD, incomingId, (version) => ({ kind: 'confirmReadiness', incomingId, version })))).toBe('BUSINESS_STATE_CONFLICT');
    // A team needs every REQUIRED roster member available (short-lived declarations).
    expect(code(await teamStep(backend, COORD, incomingId, (version) => ({ kind: 'assignTeam', incomingId, version, teamId: EM.teamA, replacing: null })))).toBe('BUSINESS_STATE_CONFLICT');
    await makeReady(backend, incomingId);
    c = await caseOf(backend, incomingId);
    expect(c.ready).toBe(true);
    expect(readinessOffered(perms(COORD), c)).toBe(false);
    // Any change of the room clears the backend verdict; the replaced room's evidence no longer counts.
    ok(await teamStep(backend, COORD, incomingId, (version) => ({ kind: 'reserveRoom', incomingId, version, roomId: EM.room2, replacing: c.roomReservationId })));
    c = await caseOf(backend, incomingId);
    expect(c.ready).toBe(false);
    expect(code(await teamStep(backend, COORD, incomingId, (version) => ({ kind: 'confirmReadiness', incomingId, version })))).toBe('BUSINESS_STATE_CONFLICT');
    const prep = (await collectAllPages(coord.resourcesPage(incomingId, 'PREPARATION'), { getKey: (r) => r.resourceId, signal: signal() })).items;
    expect(prep.map((p) => [p.code, p.preparationKind, p.mandatory, p.evidence?.result ?? null])).toEqual([
      ['ROOM-READY', 'ROOM', true, 'PASS'],
      ['MONITOR', 'EQUIPMENT', true, 'PASS'],
      ['WARMER', 'EQUIPMENT', false, null],
    ]);
  });

  it('a reservation never creates occupancy or availability; an occupied room or an implicit substitution is refused', async () => {
    const { backend, incomingId } = await setup();
    const coord = teamApiAs(backend, COORD);
    const rooms = async () => (await collectAllPages(coord.resourcesPage(incomingId, 'ROOM'), { getKey: (r) => r.resourceId, signal: signal() })).items;
    // Eligible rooms only (department + configured room type); TR-3 is occupied.
    expect((await rooms()).map((r) => [r.code, r.reserved, r.occupied])).toEqual([
      ['TR-1', false, false],
      ['TR-2', false, false],
      ['TR-3', false, true],
    ]);
    expect(code(await teamStep(backend, COORD, incomingId, (version) => ({ kind: 'reserveRoom', incomingId, version, roomId: EM.roomOccupied, replacing: null })))).toBe('BUSINESS_STATE_CONFLICT');
    const reservationId = ok(await teamStep(backend, COORD, incomingId, (version) => ({ kind: 'reserveRoom', incomingId, version, roomId: EM.room1, replacing: null }))).id;
    expect(backend.state.rooms.get(EM.room1)!.occupied).toBe(false);
    expect((await rooms())[0]).toMatchObject({ code: 'TR-1', reserved: true, occupied: false });
    // A reservation is not an availability declaration of anybody.
    expect((await collectAllPages(coord.personnelPage, { getKey: (x) => x.staffId, signal: signal() })).items).toEqual([]);
    // A second room without an explicit replacement is refused (no unauthorized substitution) — sent raw, server-side.
    const v = (await caseOf(backend, incomingId)).version;
    expect(code(await raw(backend, COORD, 'reserveEmergencyReceivingRoom', { pathParams: { incomingId }, body: { version: v, roomId: EM.room2 } }))).toBe('BUSINESS_STATE_CONFLICT');
    // Replacement additionally requires emergency.team.assign (published description).
    const reserver: EmActor = { name: 'room-only', codes: { [EM.receiving]: ['emergency.incoming.read', 'emergency.room.reserve'] }, staffId: EM.rcoord };
    expect(code(await raw(backend, reserver, 'reserveEmergencyReceivingRoom', { pathParams: { incomingId }, body: { version: v, roomId: EM.room2, replace: true } }))).toBe('PERMISSION_DENIED');
    // The app re-reads first: a replacement of a reservation the user did not see is refused before sending.
    backend.calls.length = 0;
    expect(code(await coord.run({ kind: 'reserveRoom', incomingId, version: v, roomId: EM.room2, replacing: null }, flowKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    expect(posts(backend)).toEqual([]);
    ok(await coord.run({ kind: 'reserveRoom', incomingId, version: v, roomId: EM.room2, replacing: reservationId }, flowKey()));
    const history = (await collectAllPages(coord.reservationsPage(incomingId), { getKey: (r) => r.reservationId, signal: signal() })).items;
    expect(history.map((r) => [r.roomId, r.releasedAt === null])).toEqual([
      [EM.room1, false],
      [EM.room2, true],
    ]);
    expect([...backend.state.rooms.values()].every((r) => r.occupied === (r.roomId === EM.roomOccupied))).toBe(true);
  });

  it('availability is a short-lived declaration by the professional; it reserves nothing', async () => {
    const { backend } = await setup();
    const nurse = teamApiAs(backend, NURSE);
    expect(code(await nurse.run({ kind: 'declareAvailability', availableUntil: new Date(backend.now() + 13 * 3_600_000).toISOString() }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await nurse.run({ kind: 'declareAvailability', availableUntil: new Date(backend.now() - 1000).toISOString() }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');
    await declareAvailable(backend, [NURSE]);
    const list = (await collectAllPages(teamApiAs(backend, COORD).personnelPage, { getKey: (x) => x.staffId, signal: signal() })).items;
    expect(list).toEqual([expect.objectContaining({ staffId: EM.rnurse, assigned: false, emergencyNurse: true, emergencyDoctor: false })]);
    ok(await nurse.run({ kind: 'declareAvailability', availableUntil: null }, flowKey()));
    expect((await collectAllPages(teamApiAs(backend, COORD).personnelPage, { getKey: (x) => x.staffId, signal: signal() })).items).toEqual([]);
    // The declaration expires with time (the server evaluates it).
    await declareAvailable(backend, [NURSE]);
    backend.advance(2 * 3_600_000);
    expect((await collectAllPages(teamApiAs(backend, COORD).personnelPage, { getKey: (x) => x.staffId, signal: signal() })).items).toEqual([]);
  });

  it('team acknowledgement is individual; a member acknowledges only the own row, once', async () => {
    const { backend, incomingId } = await setup();
    await declareAvailable(backend, [DOCTOR, NURSE, COORD]);
    const assignmentId = ok(await teamStep(backend, COORD, incomingId, (version) => ({ kind: 'assignTeam', incomingId, version, teamId: EM.teamA, replacing: null }))).id;
    const members = async () => (await collectAllPages(teamApiAs(backend, COORD).membersPage(incomingId, assignmentId), { getKey: (m) => m.memberId, signal: signal() })).items;
    expect((await members()).map((m) => [m.staffId, m.duty, m.required, m.acknowledgedAt])).toEqual([
      [EM.rdoctor, 'PHYSICIAN', true, null],
      [EM.rnurse, 'NURSE', true, null],
      [EM.rcoord, 'COORDINATOR', false, null],
    ]);
    ok(await teamStep(backend, NURSE, incomingId, (version) => ({ kind: 'acknowledgeAssignment', incomingId, version })));
    expect((await members()).filter((m) => m.acknowledgedAt !== null).map((m) => m.staffId)).toEqual([EM.rnurse]);
    expect(code(await teamStep(backend, NURSE, incomingId, (version) => ({ kind: 'acknowledgeAssignment', incomingId, version })))).toBe('BUSINESS_STATE_CONFLICT');
    // A professional outside the current assignment cannot acknowledge it.
    expect(code(await teamStep(backend, DOCTOR2, incomingId, (version) => ({ kind: 'acknowledgeAssignment', incomingId, version })))).toBe('PERMISSION_DENIED');
    // TEAM-B members are not available: the replacement is refused; the current team stays.
    expect(code(await teamStep(backend, COORD, incomingId, (version) => ({ kind: 'assignTeam', incomingId, version, teamId: EM.teamB, replacing: assignmentId })))).toBe('BUSINESS_STATE_CONFLICT');
    await declareAvailable(backend, [DOCTOR2, TEAM_ACTORS.nurse2]);
    ok(await teamStep(backend, COORD, incomingId, (version) => ({ kind: 'assignTeam', incomingId, version, teamId: EM.teamB, replacing: assignmentId })));
    const assignments = (await collectAllPages(teamApiAs(backend, COORD).assignmentsPage(incomingId), { getKey: (a) => a.assignmentId, signal: signal() })).items;
    expect(assignments.map((a) => [a.teamId, a.releasedAt === null])).toEqual([
      [EM.teamA, false],
      [EM.teamB, true],
    ]);
    // The replaced members are released, including their acknowledgement.
    expect((await members()).every((m) => m.releasedAt !== null)).toBe(true);
  });

  it('specialist lifecycle: request → assign → the PERSONAL specialist accepts → resolves; cancellation at the request version', async () => {
    const { backend, incomingId } = await setup();
    const coord = teamApiAs(backend, COORD);
    const requests = async () => (await collectAllPages(coord.resourcesPage(incomingId, 'SPECIALIST_REQUEST'), { getKey: (r) => r.resourceId, signal: signal() })).items;
    const requestId = ok(await teamStep(backend, COORD, incomingId, (version) => ({ kind: 'requestSpecialist', incomingId, version, specializationId: EM.specCardio }))).id;
    expect(await requests()).toEqual([expect.objectContaining({ resourceId: requestId, status: 'REQUESTED', assignedStaffId: null, version: 1 })]);
    // The specialist sees nothing before being assigned (another department).
    expect(code(await teamApiAs(backend, SPECIALIST).case(incomingId))).toBe('RESOURCE_NOT_FOUND');
    // An ineligible staff member (no such specialization) is refused.
    expect(code(await coord.run({ kind: 'assignSpecialist', incomingId, requestId, version: 1, staffId: EM.rother }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');
    ok(await coord.run({ kind: 'assignSpecialist', incomingId, requestId, version: 1, staffId: EM.rspecialist }, flowKey()));
    const specialist = teamApiAs(backend, SPECIALIST);
    expect(ok(await specialist.case(incomingId)).incomingId).toBe(incomingId);
    // Somebody else with the respond code is not the personal assignment.
    const other: EmActor = { ...SPECIALIST, name: 'not-assigned', staffId: EM.rother };
    expect(code(await teamApiAs(backend, other).run({ kind: 'respondSpecialist', incomingId, requestId, version: 2, status: 'ACCEPTED' }, flowKey()))).toBe('RESOURCE_NOT_FOUND');
    ok(await specialist.run({ kind: 'respondSpecialist', incomingId, requestId, version: 2, status: 'ACCEPTED' }, flowKey()));
    // A cancellation reviewed at an older request version is refused BEFORE sending.
    backend.calls.length = 0;
    expect(code(await coord.run({ kind: 'cancelSpecialist', incomingId, requestId, version: 2 }, flowKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    expect(posts(backend)).toEqual([]);
    ok(await specialist.run({ kind: 'respondSpecialist', incomingId, requestId, version: 3, status: 'RESOLVED' }, flowKey()));
    expect((await requests())[0]).toMatchObject({ status: 'RESOLVED', version: 4 });
    // A resolved request is no longer pending or active: not cancellable.
    expect(code(await raw(backend, COORD, 'cancelEmergencyReceivingSpecialist', { pathParams: { incomingId, requestId }, body: { version: 4 } }))).toBe('BUSINESS_STATE_CONFLICT');
  });
});

describe('I — arrival is a human observation', () => {
  it('a position at the destination confirms nothing; the observation is attributable, with a discrepancy variant, and is not acceptance', async () => {
    const { backend, incomingId, missionId, destinationId } = await setup();
    // The crew publishes a position (GPS) and an estimate: the receiving tracking shows them as returned.
    const measuredAt = new Date(backend.now() - 5_000).toISOString();
    ok(await missionApiAs(backend, DRIVER).run({ kind: 'publishPosition', missionId, latitude: 10.5, longitude: 20.25, accuracyMeters: 30, measuredAt }, flowKey()));
    await crewStep(backend, missionId, (v) => ({ kind: 'setEstimate', missionId, version: v, destinationSelectionId: destinationId, arrivalEstimate: new Date(backend.now() + 600_000).toISOString(), uncertaintySeconds: 120 }));
    // P16.08 reconciliation replacement of `ok(await teamApiAs(backend, NURSE).tracking(incomingId))`: ETR:92, ETR:126
    // (mission context and tracking only for the acknowledger or a CONFIRMED member of the current assignment).
    // A nurse who is not (yet) a confirmed member reads NEITHER the tracking NOR the mission context.
    expect(code(await teamApiAs(backend, NURSE).tracking(incomingId))).toBe('RESOURCE_NOT_FOUND');
    expect((await caseOf(backend, incomingId, NURSE)).mission).toBeNull();
    // The acknowledging doctor reads it; once the nurse confirmed her assignment she reads the same tracking.
    expect(ok(await teamApiAs(backend, DOCTOR).tracking(incomingId)).position).toMatchObject({ measuredAt, stale: false });
    await confirmAssignment(backend, incomingId, [NURSE]);
    expect((await caseOf(backend, incomingId, NURSE)).mission).not.toBeNull();
    const tracking = ok(await teamApiAs(backend, NURSE).tracking(incomingId));
    expect(tracking.position).toMatchObject({ latitude: 10.5, longitude: 20.25, accuracyMeters: 30, measuredAt, stale: false });
    expect(tracking.eta).toMatchObject({ uncertaintySeconds: 120 });
    // The crew declares arrival at the destination (ambulance side). The receiving case records NO arrival.
    await crewStep(backend, missionId, (v) => ({ kind: 'arriveDestination', missionId, version: v, destinationSelectionId: destinationId }));
    expect((await caseOf(backend, incomingId)).latestArrival).toBeNull();
    // A discrepancy is recorded by a human, attributed, with the declared phase at that time.
    ok(await teamStep(backend, NURSE, incomingId, (version) => ({ kind: 'observeArrival', incomingId, version, observation: 'DISCREPANCY' })));
    let c = await caseOf(backend, incomingId);
    expect(c.latestArrival).toMatchObject({ observation: 'DISCREPANCY', staffId: EM.rnurse, declaredPhase: 'AT_HOSPITAL', readyAtObservation: false });
    ok(await teamStep(backend, DOCTOR, incomingId, (version) => ({ kind: 'observeArrival', incomingId, version, observation: 'OBSERVED' })));
    c = await caseOf(backend, incomingId);
    expect(c.latestArrival).toMatchObject({ observation: 'OBSERVED', staffId: EM.rdoctor });
    // Not acceptance: the mission, custody and the grant are unchanged.
    const tr = ok(await missionApiAs(backend, LEAD).transport(missionId));
    expect(tr).toMatchObject({ status: 'AT_HOSPITAL', custody: 'IN_AMBULANCE_CUSTODY' });
    expect([...backend.state.grants.values()].find((g) => g.missionId === missionId)!.status).toBe('ACKNOWLEDGED');
    expect(code(await teamApiAs(backend, DOCTOR).transfer(incomingId))).toBe('RESOURCE_NOT_FOUND');
    // The coordinator (no arrival code) can neither be offered nor perform it.
    expect(code(await teamStep(backend, COORD, incomingId, (version) => ({ kind: 'observeArrival', incomingId, version, observation: 'OBSERVED' })))).toBe('PERMISSION_DENIED');
  });

  it('alerts: the system receipt is not the human acknowledgement; the acknowledgement follows the receipt', async () => {
    const { backend, incomingId, missionId, destinationId } = await setup();
    await crewStep(backend, missionId, (v) => ({ kind: 'prearrival', missionId, version: v, destinationSelectionId: destinationId, declaration: 'PRE_ARRIVAL' }));
    const nurse = teamApiAs(backend, NURSE);
    const c = await caseOf(backend, incomingId, NURSE);
    let [alert] = ok(await nurse.alerts(incomingId));
    expect(alert).toMatchObject({ kind: 'PRE_ARRIVAL', receivedAt: null, acknowledgedAt: null });
    expect(alertCommands(perms(NURSE), c, alert)).toEqual(['receive']);
    expect(code(await teamStep(backend, NURSE, incomingId, (version) => ({ kind: 'processAlert', incomingId, version, reportId: alert.reportId, action: 'ACKNOWLEDGE' })))).toBe('BUSINESS_STATE_CONFLICT');
    ok(await teamStep(backend, NURSE, incomingId, (version) => ({ kind: 'processAlert', incomingId, version, reportId: alert.reportId, action: 'RECEIVE' })));
    [alert] = ok(await nurse.alerts(incomingId));
    expect(alert.receivedAt).not.toBeNull();
    expect(alert.acknowledgedAt).toBeNull();
    expect(alertCommands(perms(NURSE), await caseOf(backend, incomingId), alert)).toEqual(['acknowledge']);
    ok(await teamStep(backend, NURSE, incomingId, (version) => ({ kind: 'processAlert', incomingId, version, reportId: alert.reportId, action: 'ACKNOWLEDGE' })));
    [alert] = ok(await nurse.alerts(incomingId));
    expect(alertCommands(perms(NURSE), await caseOf(backend, incomingId), alert)).toEqual([]);
  });
});

describe('J — handover from B, review and the clarification round trip', () => {
  it('the submitted handover is reviewed at the effective version; a clarification reaches the sender and comes back as a NEW revision', async () => {
    const s = await setup();
    const { backend, incomingId, missionId } = s;
    // Before submission there is no handover evidence.
    expect(code(await teamApiAs(backend, DOCTOR).evidence(incomingId))).toBe('RESOURCE_NOT_FOUND');
    const handoverId = await submitHandover(backend, s);
    // P16.08 INT-22 (EHT:53): both reviewing doctors are assigned, confirmed members of the case.
    await confirmAssignment(backend, incomingId, [DOCTOR, DOCTOR2]);
    const doctor = teamApiAs(backend, DOCTOR);
    let e = ok(await doctor.evidence(incomingId));
    expect(e).toMatchObject({ handoverId, missionId, handoverVersion: 1, clarificationRequired: false, effectiveReview: null, senderHospitalId: EM.h1 });
    // Minimal evidence: kinds and times only, never clinical content.
    for (const item of e.careEvidence) expect(Object.keys(item).sort()).toEqual(['kind', 'occurredAt']);
    const c = await caseOf(backend, incomingId);
    expect(reviewOffered(perms(DOCTOR), c, e)).toBe(true);
    expect(reviewOffered(perms(NURSE), c, e)).toBe(false);
    // A reason is required for a clarification request and forbidden for REVIEWED (published oneOf).
    expect(reviewBody(e.version, 1, { action: 'REVIEWED' })).toEqual({ version: e.version, handoverVersion: 1, action: 'REVIEWED' });
    expect(code(await raw(backend, DOCTOR, 'reviewEmergencyReceivingHandover', { pathParams: { incomingId }, body: { version: e.version, handoverVersion: 1, action: 'CLARIFICATION_REQUIRED' } }))).toBe('REQUEST_VALIDATION_FAILED');
    ok(await doctor.run({ kind: 'review', incomingId, version: e.version, handoverVersion: 1, decision: { action: 'CLARIFICATION_REQUIRED', reason: 'INFORMATION_INCOMPLETE' } }, flowKey()));
    e = ok(await doctor.evidence(incomingId));
    expect(e).toMatchObject({ handoverVersion: 1, clarificationRequired: true, effectiveReview: { action: 'CLARIFICATION_REQUIRED', reason: 'INFORMATION_INCOMPLETE', handoverVersion: 1 } });
    expect(reviewOffered(perms(DOCTOR), await caseOf(backend, incomingId), e)).toBe(false);
    // The sender (P16.07-B) sees the request with the incoming version it was asked at, and answers.
    const lead = missionApiAs(backend, LEAD);
    const h = ok(await lead.handover(missionId)).handover!;
    expect(h).toMatchObject({ clarificationRequired: true, receivingRevision: { handoverVersion: 1, incomingVersion: e.version } });
    ok(await lead.run({ kind: 'clarifyHandover', missionId, handoverVersion: 1, incomingVersion: e.version, answer: 'EVIDENCE_REVIEWED' }, flowKey()));
    e = ok(await doctor.evidence(incomingId));
    // A NEW revision: the earlier review does not carry over.
    expect(e).toMatchObject({ handoverVersion: 2, clarificationRequired: false, effectiveReview: null });
    const revisions = (await collectAllPages(doctor.revisionsPage(incomingId), { getKey: (r) => r.revisionId, signal: signal() })).items;
    expect(revisions.map((r) => [r.handoverVersion, r.answer])).toEqual([
      [1, null],
      [2, 'EVIDENCE_REVIEWED'],
    ]);
    expect(revisions.every((r) => r.senderStaffId === EM.clinician1)).toBe(true);
    // A review naming the superseded version is refused by the server.
    expect(code(await raw(backend, DOCTOR, 'reviewEmergencyReceivingHandover', { pathParams: { incomingId }, body: { version: e.version, handoverVersion: 1, action: 'REVIEWED' } }))).toBe('EXPECTED_VERSION_CONFLICT');
    ok(await reviewCurrent(backend, incomingId));
    const reviews = (await collectAllPages(doctor.reviewsPage(incomingId), { getKey: (r) => r.reviewId, signal: signal() })).items;
    expect(reviews.map((r) => [r.handoverVersion, r.action, r.reviewerStaffId])).toEqual([
      [1, 'CLARIFICATION_REQUIRED', EM.rdoctor],
      [2, 'REVIEWED', EM.rdoctor],
    ]);
    // A deferral is a separate human decision with a reason; it supersedes nothing earlier silently.
    e = ok(await doctor.evidence(incomingId));
    ok(await teamApiAs(backend, DOCTOR2).run({ kind: 'review', incomingId, version: e.version, handoverVersion: 2, decision: { action: 'DEFERRED', reason: 'RECIPIENT_UNAVAILABLE' } }, flowKey()));
    expect(ok(await doctor.evidence(incomingId)).effectiveReview).toMatchObject({ action: 'DEFERRED', reviewerStaffId: EM.rdoctor2 });
  });
});

describe('K — exact-version acceptance', () => {
  it('needs the CURRENT reviewed version; a superseded version is refused locally (re-read) and by the server', async () => {
    const s = await setup();
    const { backend, incomingId, missionId } = s;
    await atHandover(backend, s, { members: [DOCTOR, DOCTOR2] });
    const doctor = teamApiAs(backend, DOCTOR);
    let e = ok(await doctor.evidence(incomingId));
    let c = await caseOf(backend, incomingId);
    expect(acceptanceBlockers(perms(DOCTOR), c, e)).toEqual(['notReviewed']);
    ok(await reviewCurrent(backend, incomingId));
    e = ok(await doctor.evidence(incomingId));
    c = await caseOf(backend, incomingId);
    expect(acceptanceBlockers(perms(DOCTOR), c, e)).toEqual([]);
    expect(acceptableAt(e, c.version, 1)).toBe(true);
    const stale = { version: e.version, handoverVersion: e.handoverVersion };
    // Another doctor asks a clarification; the sender answers with a NEW revision (v2).
    ok(await teamApiAs(backend, DOCTOR2).run({ kind: 'review', incomingId, version: e.version, handoverVersion: 1, decision: { action: 'CLARIFICATION_REQUIRED', reason: 'EVIDENCE_INCONSISTENT' } }, flowKey()));
    const lead = missionApiAs(backend, LEAD);
    const h = ok(await lead.handover(missionId)).handover!;
    ok(await lead.run({ kind: 'clarifyHandover', missionId, handoverVersion: 1, incomingVersion: h.receivingRevision!.incomingVersion, answer: 'UNABLE_TO_CLARIFY' }, flowKey()));
    // The first doctor's screen still shows v1 REVIEWED: the acceptance is refused BEFORE sending.
    backend.calls.length = 0;
    expect(code(await doctor.run({ kind: 'accept', incomingId, ...stale }, flowKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    expect(posts(backend)).toEqual([]);
    // The server refuses the superseded version and a stale incoming version too; nothing changed.
    const fresh = ok(await doctor.evidence(incomingId));
    expect(code(await raw(backend, DOCTOR, 'acceptEmergencyReceivingHandover', { pathParams: { incomingId }, body: { version: fresh.version, handoverVersion: 1 } }))).toBe('EXPECTED_VERSION_CONFLICT');
    expect(code(await raw(backend, DOCTOR, 'acceptEmergencyReceivingHandover', { pathParams: { incomingId }, body: { version: stale.version, handoverVersion: 2 } }))).toBe('EXPECTED_VERSION_CONFLICT');
    // v2 is not reviewed yet: neither offered nor accepted.
    expect(acceptanceBlockers(perms(DOCTOR), await caseOf(backend, incomingId), fresh)).toEqual(['notReviewed']);
    expect(code(await raw(backend, DOCTOR, 'acceptEmergencyReceivingHandover', { pathParams: { incomingId }, body: { version: fresh.version, handoverVersion: 2 } }))).toBe('BUSINESS_STATE_CONFLICT');
    expect(ok(await lead.transport(missionId)).custody).toBe('IN_AMBULANCE_CUSTODY');
    ok(await reviewCurrent(backend, incomingId));
    ok(await acceptCurrent(backend, incomingId));
    expect(ok(await lead.transport(missionId)).custody).toBe('TRANSFERRED');
  });

  it('acceptance establishes responsibility, custody, the grant and the receiving encounter in ONE step; the receipt is the accepting doctor’s', async () => {
    const s = await setup();
    const { backend, incomingId, missionId, grantId, caseId } = s;
    await atHandover(backend, s);
    ok(await reviewCurrent(backend, incomingId));
    const transferId = ok(await acceptCurrent(backend, incomingId)).id;
    const receipt = ok(await teamApiAs(backend, DOCTOR).transfer(incomingId));
    expect(receipt.transferId).toBe(transferId);
    expect(Object.keys(receipt).sort()).toEqual(['encounterId', 'patientId', 'transferId', 'transferredAt']);
    const tr = ok(await missionApiAs(backend, LEAD).transport(missionId));
    expect(tr.custody).toBe('TRANSFERRED');
    expect(backend.state.grants.get(grantId)!.status).toBe('TRANSFERRED');
    expect(ok(await dispatchApiAs(backend, DISPATCHER).grant(caseId, missionId)).grant).toMatchObject({ grantId, status: 'TRANSFERRED' });
    // Only the accepting doctor reads the receipt; another doctor with the codes is refused.
    expect(code(await teamApiAs(backend, DOCTOR2).transfer(incomingId))).toBe('PERMISSION_DENIED');
    // A second acceptance is refused; the transferred case leaves "my handovers".
    expect(code(await raw(backend, DOCTOR, 'acceptEmergencyReceivingHandover', { pathParams: { incomingId }, body: { version: (await caseOf(backend, incomingId)).version, handoverVersion: 1 } }))).toBe('BUSINESS_STATE_CONFLICT');
    expect((await collectAllPages(teamApiAs(backend, DOCTOR).handoversPage, { getKey: (h) => h.incomingId, signal: signal() })).items).toEqual([]);
  });

  it('BOTH acceptance codes are required: one of them is neither offered nor accepted; a nurse cannot accept', async () => {
    const s = await setup();
    const { backend, incomingId } = s;
    await atHandover(backend, s);
    ok(await reviewCurrent(backend, incomingId));
    const e = ok(await teamApiAs(backend, DOCTOR).evidence(incomingId));
    const c = await caseOf(backend, incomingId);
    for (const a of [REVIEW_ONLY, TRANSFER_ONLY, NURSE, COORD]) {
      expect(canPresentOperation(perms(a), 'acceptEmergencyReceivingHandover')).toBe(false);
      expect(acceptanceBlockers(perms(a), c, e)).toContain('permission');
      expect(code(await raw(backend, a, 'acceptEmergencyReceivingHandover', { pathParams: { incomingId }, body: { version: e.version, handoverVersion: e.handoverVersion } }))).toBe('PERMISSION_DENIED');
    }
    expect(teamPerspectives(perms(DOCTOR))).toContain('handoverAcceptor');
    expect(teamPerspectives(perms(REVIEW_ONLY))).not.toContain('handoverAcceptor');
    expect(teamPerspectives(perms(NURSE))).not.toContain('handoverReviewer');
    expect(backend.state.grants.get(s.grantId)!.status).toBe('ACKNOWLEDGED');
    ok(await acceptCurrent(backend, incomingId));
  });
});

describe('P16.08 — acceptance by the confirmed member who authored the latest REVIEWED review (EHT:59, EHT:92)', () => {
  /**
   * Current versions WITHOUT the receiving evidence read (P16.08 INT-22: an unconfirmed member or a
   * non-member cannot read it): the incoming version from the case (department-visible) and the
   * handover version from the sender's own handover read.
   */
  const currentVersions = async (backend: EmergencyBackend, s: Incoming) => ({
    version: (await caseOf(backend, s.incomingId)).version,
    handoverVersion: ok(await missionApiAs(backend, LEAD).handover(s.missionId)).handover!.receivingRevision!.handoverVersion,
  });
  const acceptRaw = async (backend: EmergencyBackend, a: EmActor, s: Incoming) =>
    code(await raw(backend, a, 'acceptEmergencyReceivingHandover', { pathParams: { incomingId: s.incomingId }, body: await currentVersions(backend, s) }));
  const reviewRaw = async (backend: EmergencyBackend, a: EmActor, s: Incoming) =>
    code(await raw(backend, a, 'reviewEmergencyReceivingHandover', { pathParams: { incomingId: s.incomingId }, body: { ...(await currentVersions(backend, s)), action: 'REVIEWED' } }));

  it('another doctor’s REVIEWED review does not authorize the acceptance (409) until the caller records their own', async () => {
    const s = await setup();
    const { backend, incomingId, missionId } = s;
    await atHandover(backend, s, { members: [DOCTOR, DOCTOR2] });
    ok(await reviewCurrent(backend, incomingId, DOCTOR2));
    expect(ok(await teamApiAs(backend, DOCTOR).evidence(incomingId)).effectiveReview).toMatchObject({ action: 'REVIEWED', reviewerStaffId: EM.rdoctor2 });
    expect(await acceptRaw(backend, DOCTOR, s)).toBe('BUSINESS_STATE_CONFLICT');
    // Through the app path too (the current version is acceptable locally; the server decides).
    expect(code(await acceptCurrent(backend, incomingId))).toBe('BUSINESS_STATE_CONFLICT');
    expect(ok(await missionApiAs(backend, LEAD).transport(missionId)).custody).toBe('IN_AMBULANCE_CUSTODY');
    ok(await reviewCurrent(backend, incomingId));
    ok(await acceptCurrent(backend, incomingId));
    expect(ok(await teamApiAs(backend, DOCTOR).transfer(incomingId)).transferId).toEqual(expect.any(String));
  });

  it('an assigned doctor who has not confirmed the assignment is refused (409); after the confirmation the acceptance succeeds', async () => {
    const s = await setup();
    const { backend, incomingId } = s;
    await atHandover(backend, s, { confirmed: false });
    // P16.08 INT-22 (EHT:53, ETC-HAND-04): the unconfirmed member can neither read the evidence (403) nor review (409).
    expect(code(await teamApiAs(backend, DOCTOR).evidence(incomingId))).toBe('PERMISSION_DENIED');
    expect(await reviewRaw(backend, DOCTOR, s)).toBe('BUSINESS_STATE_CONFLICT');
    expect(await acceptRaw(backend, DOCTOR, s)).toBe('BUSINESS_STATE_CONFLICT');
    expect(backend.state.grants.get(s.grantId)!.status).toBe('ACKNOWLEDGED');
    expect([...backend.state.incoming.values()].find((i) => i.incomingId === incomingId)!.reviews).toEqual([]);
    ok(await teamStep(backend, DOCTOR, incomingId, (version) => ({ kind: 'acknowledgeAssignment', incomingId, version })));
    ok(await reviewCurrent(backend, incomingId));
    ok(await acceptCurrent(backend, incomingId));
    expect(backend.state.grants.get(s.grantId)!.status).toBe('TRANSFERRED');
  });

  it('a doctor with both codes who is not a member of the current assignment is refused (403), also without any assignment', async () => {
    const s = await setup();
    const { backend, incomingId } = s;
    // No team assigned at all: the acknowledging doctor is not a member. P16.08 INT-22 (EHT:53): he can no longer
    // author a review either (403), and the acceptance is refused (403).
    await submitHandover(backend, s);
    ok(await teamStep(backend, NURSE, incomingId, (version) => ({ kind: 'observeArrival', incomingId, version, observation: 'OBSERVED' })));
    expect(await reviewRaw(backend, DOCTOR, s)).toBe('PERMISSION_DENIED');
    expect(await acceptRaw(backend, DOCTOR, s)).toBe('PERMISSION_DENIED');
    // TEAM-B: DOCTOR2 confirms and records his own REVIEWED review as a member…
    await declareAvailable(backend, [DOCTOR2, TEAM_ACTORS.nurse2]);
    ok(await teamStep(backend, COORD, incomingId, (version) => ({ kind: 'assignTeam', incomingId, version, teamId: EM.teamB, replacing: null })));
    ok(await teamStep(backend, DOCTOR2, incomingId, (version) => ({ kind: 'acknowledgeAssignment', incomingId, version })));
    ok(await reviewCurrent(backend, incomingId, DOCTOR2));
    // …then withdraws his availability and TEAM-A replaces TEAM-B (DOCTOR confirmed): DOCTOR2 holds both codes and
    // his own latest review, but is no longer on the team.
    ok(await teamApiAs(backend, DOCTOR2).run({ kind: 'declareAvailability', availableUntil: null }, flowKey()));
    await declareAvailable(backend, [DOCTOR, NURSE, COORD]);
    const replacing = (await caseOf(backend, incomingId)).teamAssignmentId;
    ok(await teamStep(backend, COORD, incomingId, (version) => ({ kind: 'assignTeam', incomingId, version, teamId: EM.teamA, replacing })));
    ok(await teamStep(backend, DOCTOR, incomingId, (version) => ({ kind: 'acknowledgeAssignment', incomingId, version })));
    expect(ok(await teamApiAs(backend, DOCTOR).evidence(incomingId)).effectiveReview).toMatchObject({ action: 'REVIEWED', reviewerStaffId: EM.rdoctor2 });
    expect(await acceptRaw(backend, DOCTOR2, s)).toBe('PERMISSION_DENIED');
    expect(await reviewRaw(backend, DOCTOR2, s)).toBe('PERMISSION_DENIED');
    expect(backend.state.grants.get(s.grantId)!.status).toBe('ACKNOWLEDGED');
    expect([...backend.state.incoming.values()].filter((i) => i.transfer)).toEqual([]);
  });

  it('after the transfer the active evidence is closed (404); the accepting doctor keeps the stored reviews, revisions and the receipt (EHT:47)', async () => {
    const s = await setup();
    const { backend, incomingId } = s;
    await atHandover(backend, s);
    ok(await reviewCurrent(backend, incomingId));
    ok(await acceptCurrent(backend, incomingId));
    for (const a of [DOCTOR, DOCTOR2]) expect(code(await teamApiAs(backend, a).evidence(incomingId))).toBe('RESOURCE_NOT_FOUND');
    const doctor = teamApiAs(backend, DOCTOR);
    const reviews = (await collectAllPages(doctor.reviewsPage(incomingId), { getKey: (r) => r.reviewId, signal: signal() })).items;
    expect(reviews.map((r) => [r.action, r.reviewerStaffId])).toEqual([['REVIEWED', EM.rdoctor]]);
    const revisions = (await collectAllPages(doctor.revisionsPage(incomingId), { getKey: (r) => r.revisionId, signal: signal() })).items;
    expect(revisions.length).toBeGreaterThanOrEqual(1);
    ok(await doctor.transfer(incomingId));
  });
});

describe('P16.08 INT-22 — handover review and evidence belong to an assigned, confirmed member (EHT:45, EHT:49, EHT:53, ETC-HAND-02/04/16)', () => {
  const first = { cursor: null, limit: 20 };
  const queue = async (backend: EmergencyBackend, a: EmActor) => (await collectAllPages(teamApiAs(backend, a).handoversPage, { getKey: (h) => h.incomingId, signal: signal() })).items.map((h) => h.incomingId);
  const review = async (backend: EmergencyBackend, a: EmActor, incomingId: string) => {
    const c = await caseOf(backend, incomingId);
    return code(await raw(backend, a, 'reviewEmergencyReceivingHandover', { pathParams: { incomingId }, body: { version: c.version, handoverVersion: 1, action: 'REVIEWED' } }));
  };
  /** The page loaders throw `ApiPageError` on a refusal: [revisions, reviews] as 'OK' or the error code. */
  const historyCodes = async (backend: EmergencyBackend, a: EmActor, incomingId: string) => {
    const api = teamApiAs(backend, a);
    const codeOf = (p: Promise<unknown>) => p.then(() => 'OK', (e: ApiPageError) => e.failure.error.code);
    return [await codeOf(api.revisionsPage(incomingId)(first)), await codeOf(api.reviewsPage(incomingId)(first))];
  };

  it('a department doctor who is not on the team: not in the queue, no evidence or history (403), no review (403); nothing is recorded', async () => {
    const s = await setup();
    const { backend, incomingId } = s;
    await atHandover(backend, s);
    // DOCTOR2: same department, both doctor codes, not a member of TEAM-A (no availability declared).
    expect(await queue(backend, DOCTOR2)).toEqual([]);
    expect(code(await teamApiAs(backend, DOCTOR2).evidence(incomingId))).toBe('PERMISSION_DENIED');
    expect(await historyCodes(backend, DOCTOR2, incomingId)).toEqual(['PERMISSION_DENIED', 'PERMISSION_DENIED']);
    expect(await review(backend, DOCTOR2, incomingId)).toBe('PERMISSION_DENIED');
    expect([...backend.state.incoming.values()].find((i) => i.incomingId === incomingId)!.reviews).toEqual([]);
    // The confirmed member (positive control) lists, reads and reviews.
    expect(await queue(backend, DOCTOR)).toEqual([incomingId]);
    ok(await teamApiAs(backend, DOCTOR).evidence(incomingId));
    expect(await historyCodes(backend, DOCTOR, incomingId)).toEqual(['OK', 'OK']);
    expect(await review(backend, DOCTOR, incomingId)).toBe('OK');
  });

  it('an assigned member who has not confirmed: not in the queue, no evidence (403), review refused (409); after confirming, all of it', async () => {
    const s = await setup();
    const { backend, incomingId } = s;
    await atHandover(backend, s, { confirmed: false });
    expect(await queue(backend, DOCTOR)).toEqual([]);
    expect(code(await teamApiAs(backend, DOCTOR).evidence(incomingId))).toBe('PERMISSION_DENIED');
    expect(await historyCodes(backend, DOCTOR, incomingId)).toEqual(['PERMISSION_DENIED', 'PERMISSION_DENIED']);
    expect(await review(backend, DOCTOR, incomingId)).toBe('BUSINESS_STATE_CONFLICT');
    ok(await teamStep(backend, DOCTOR, incomingId, (version) => ({ kind: 'acknowledgeAssignment', incomingId, version })));
    expect(await queue(backend, DOCTOR)).toEqual([incomingId]);
    ok(await teamApiAs(backend, DOCTOR).evidence(incomingId));
    expect(await review(backend, DOCTOR, incomingId)).toBe('OK');
  });

  it('after the transfer the stored history is the accepting doctor’s own archive; a member who reviewed before is refused (403)', async () => {
    const s = await setup();
    const { backend, incomingId } = s;
    await atHandover(backend, s, { members: [DOCTOR, DOCTOR2] });
    // DOCTOR2, a confirmed member, records a deferral first: he has a review on record and reads the history.
    const e = ok(await teamApiAs(backend, DOCTOR2).evidence(incomingId));
    ok(await teamApiAs(backend, DOCTOR2).run({ kind: 'review', incomingId, version: e.version, handoverVersion: e.handoverVersion, decision: { action: 'DEFERRED', reason: 'RECIPIENT_UNAVAILABLE' } }, flowKey()));
    expect(await historyCodes(backend, DOCTOR2, incomingId)).toEqual(['OK', 'OK']);
    ok(await reviewCurrent(backend, incomingId));
    ok(await acceptCurrent(backend, incomingId));
    // The accepting doctor keeps his own archive; the other member is refused; the active evidence is closed for both.
    expect(await historyCodes(backend, DOCTOR, incomingId)).toEqual(['OK', 'OK']);
    expect(await historyCodes(backend, DOCTOR2, incomingId)).toEqual(['PERMISSION_DENIED', 'PERMISSION_DENIED']);
    for (const a of [DOCTOR, DOCTOR2]) expect(code(await teamApiAs(backend, a).evidence(incomingId))).toBe('RESOURCE_NOT_FOUND');
  });
});

describe('O — authorization, department and hospital isolation on all 39 operations', () => {
  const probe = (op: OperationId): SyntheticRequest => ({
    method: OPERATIONS[op].method,
    path: OPERATIONS[op].path.replace(/\{\w+\}/g, EM.room1),
    query: new URLSearchParams(op === 'listEmergencyReceivingResources' ? { kind: 'TEAM' } : op === 'listEmergencyReceivingMessages' ? { caseId: EM.room1, missionId: EM.room1 } : {}),
    headers: { 'X-Hospital-Id': EM.receiving, 'Idempotency-Key': flowKey() },
    body: OPERATIONS[op].hasRequestBody ? {} : undefined,
  });
  const ACTORS = {
    doctor: DOCTOR,
    nurse: NURSE,
    coordinator: COORD,
    admin: ADMIN,
    specialist: SPECIALIST,
    crew: { ...LEAD, codes: { [EM.receiving]: EM_CODES.missionCrew } },
    dispatcher: { ...DISPATCHER, codes: { [EM.receiving]: EM_CODES.dispatcher } },
  } satisfies Record<string, EmActor>;

  it.each(Object.keys(ACTORS) as (keyof typeof ACTORS)[])('client presentation and server authorization agree for %s on all 39 operations', (name) => {
    const backend = createEmergencyBackend({ actor: ACTORS[name] });
    const ops = Object.values(TEAM_OPERATIONS);
    expect(ops).toHaveLength(39);
    expect(new Set(ops).size).toBe(39);
    for (const op of ops) {
      expect(OPERATIONS[op].path.startsWith('/api/v1/hospitals/emergency-team')).toBe(true);
      const reply = backend.route(probe(op));
      const denied = reply !== 'network' && reply.status === 403;
      expect({ op, offered: canPresentOperation(perms(ACTORS[name]), op) }).toEqual({ op, offered: !denied });
    }
    expect(backend.unimplemented).toEqual([]);
  });

  it('the crew holds no receiving perspective, the dispatcher only the message one (server-scoped); the professional perspectives follow from codes', () => {
    expect(teamPerspectives(perms(ACTORS.crew))).toEqual([]);
    // `emergency.communication` is shared with dispatch: the receiving reads are scoped by the server to receiving staff (404 otherwise).
    expect(teamPerspectives(perms(ACTORS.dispatcher))).toEqual(['communicator']);
    expect(teamPerspectives(perms(DOCTOR))).toEqual(['incomingReader', 'offerResponder', 'teamMember', 'arrivalObserver', 'handoverReviewer', 'handoverAcceptor', 'communicator']);
    expect(teamPerspectives(perms(NURSE))).toEqual(['incomingReader', 'offerResponder', 'teamMember', 'arrivalObserver', 'communicator']);
    expect(teamPerspectives(perms(COORD))).toEqual(['incomingReader', 'offerResponder', 'teamMember', 'teamCoordinator', 'roomCoordinator', 'readinessConfirmer', 'specialistManager', 'communicator']);
    expect(teamPerspectives(perms(ADMIN))).toEqual(['unitAdministrator']);
  });

  it('another department sees nothing; another hospital is refused or finds nothing', async () => {
    const { backend, incomingId } = await setup(false);
    expect((await collectAllPages(teamApiAs(backend, OTHER_DEPT).casesPage, { getKey: (r) => r.incomingId, signal: signal() })).items).toEqual([]);
    expect(code(await teamApiAs(backend, OTHER_DEPT).case(incomingId))).toBe('RESOURCE_NOT_FOUND');
    expect(code(await raw(backend, OTHER_DEPT, 'respondToEmergencyReceivingOffer', { pathParams: { incomingId }, body: { version: 0, decision: 'ACKNOWLEDGE' } }))).toBe('RESOURCE_NOT_FOUND');
    // The doctor has no membership of EM.h2: refused by the context.
    expect(code(await teamApiAs(backend, DOCTOR, EM.h2).case(incomingId))).toBe('HOSPITAL_ACCESS_DENIED');
    // A doctor of EM.h2 finds nothing of EM.receiving.
    expect(code(await teamApiAs(backend, H2, EM.h2).case(incomingId))).toBe('RESOURCE_NOT_FOUND');
    expect((await collectAllPages(teamApiAs(backend, H2, EM.h2).casesPage, { getKey: (r) => r.incomingId, signal: signal() })).items).toEqual([]);
  });

  it('revocation: a revoked offer leaves the queue; its case, tracking, commands, release and replays answer 404 and the server releases the allocation', async () => {
    const { backend, incomingId, caseId, missionId, grantId } = await setup();
    await declareAvailable(backend, [DOCTOR, NURSE, COORD]);
    const assignKey = flowKey();
    const assignBody = { version: (await caseOf(backend, incomingId)).version, teamId: EM.teamA };
    ok(await raw(backend, COORD, 'assignEmergencyReceivingTeam', { pathParams: { incomingId }, body: assignBody, idempotencyKey: assignKey }));
    expect((await caseOf(backend, incomingId)).mission).toMatchObject({ caseId, missionId });
    const before = await caseOf(backend, incomingId);
    expect(before.teamAssignmentId).not.toBeNull();
    const d = dispatchApiAs(backend, DISPATCHER);
    ok(await d.run({ kind: 'revoke', caseId, missionId, grantId, version: ok(await d.grant(caseId, missionId)).grant!.version }, flowKey()));
    expect((await collectAllPages(teamApiAs(backend, DOCTOR).casesPage, { getKey: (r) => r.incomingId, signal: signal() })).items).toEqual([]);
    // P16.08 reconciliation replacement of `c.mission` null / `c.teamAssignmentId` not null on a still-readable case,
    // DECLINE and arrival → BUSINESS_STATE_CONFLICT and a successful TEAM release: ETR:112 (denial for the grant is
    // masked as 404), ETR:133 ("E mohon lirimin e grantit të vjetër"), ETR:137 (released allocation rows are retained),
    // EHT:85 / EHT:87 (G refuses the old grant's resource and the replay after supersession).
    for (const a of [DOCTOR, NURSE, COORD]) expect(code(await teamApiAs(backend, a).case(incomingId))).toBe('RESOURCE_NOT_FOUND');
    expect(code(await raw(backend, DOCTOR, 'respondToEmergencyReceivingOffer', { pathParams: { incomingId }, body: { version: before.version, decision: 'DECLINE' } }))).toBe('RESOURCE_NOT_FOUND');
    expect(code(await raw(backend, NURSE, 'observeEmergencyReceivingArrival', { pathParams: { incomingId }, body: { version: before.version, observation: 'OBSERVED' } }))).toBe('RESOURCE_NOT_FOUND');
    expect(code(await teamApiAs(backend, NURSE).tracking(incomingId))).toBe('RESOURCE_NOT_FOUND');
    expect(code(await raw(backend, COORD, 'releaseEmergencyReceivingResources', { pathParams: { incomingId }, body: { version: before.version, resource: 'TEAM' } }))).toBe('RESOURCE_NOT_FOUND');
    // The replay of the earlier (successful) assignment with the SAME key is refused too.
    expect(code(await raw(backend, COORD, 'assignEmergencyReceivingTeam', { pathParams: { incomingId }, body: assignBody, idempotencyKey: assignKey }))).toBe('RESOURCE_NOT_FOUND');
    // The server released the allocation itself; the released rows remain in the history.
    const row = backend.state.incoming.get(incomingId)!;
    expect(row.assignments).toHaveLength(1);
    expect(row.assignments[0]!.releasedAt).not.toBeNull();
    expect(row.assignments[0]!.members.every((x) => x.releasedAt !== null)).toBe(true);
    expect(row.ready).toBe(false);
  });

  it('release of a room additionally needs emergency.room.reserve (published)', async () => {
    const { backend, incomingId } = await setup();
    ok(await teamStep(backend, COORD, incomingId, (version) => ({ kind: 'reserveRoom', incomingId, version, roomId: EM.room1, replacing: null })));
    const teamOnly: EmActor = { name: 'team-only', codes: { [EM.receiving]: ['emergency.incoming.read', 'emergency.team.assign'] }, staffId: EM.rcoord };
    expect(code(await teamStep(backend, teamOnly, incomingId, (version) => ({ kind: 'release', incomingId, version, resource: 'ROOM' })))).toBe('PERMISSION_DENIED');
    ok(await teamStep(backend, COORD, incomingId, (version) => ({ kind: 'release', incomingId, version, resource: 'ROOM' })));
  });

  it('preparation evidence: only the ASSIGNED member with the code of the stored kind records it', async () => {
    const { backend, incomingId } = await setup();
    await declareAvailable(backend, [DOCTOR, NURSE, COORD]);
    ok(await teamStep(backend, COORD, incomingId, (version) => ({ kind: 'assignTeam', incomingId, version, teamId: EM.teamA, replacing: null })));
    // Not a current member: refused.
    expect(code(await teamStep(backend, COORD, incomingId, (version) => ({ kind: 'assignPreparation', incomingId, version, definitionId: EM.prepMonitor, staffId: EM.rnurse2 })))).toBe('BUSINESS_STATE_CONFLICT');
    const doctorPrep = ok(await teamStep(backend, COORD, incomingId, (version) => ({ kind: 'assignPreparation', incomingId, version, definitionId: EM.prepMonitor, staffId: EM.rdoctor }))).id;
    // The doctor is assigned but holds no emergency.equipment.prepare; the nurse holds it but is not assigned.
    expect(code(await teamStep(backend, DOCTOR, incomingId, (version) => ({ kind: 'recordPreparation', incomingId, version, preparationId: doctorPrep, result: 'PASS' })))).toBe('PERMISSION_DENIED');
    expect(code(await teamStep(backend, NURSE, incomingId, (version) => ({ kind: 'recordPreparation', incomingId, version, preparationId: doctorPrep, result: 'PASS' })))).toBe('PERMISSION_DENIED');
    // ROOM evidence needs a current reservation.
    const roomPrep = ok(await teamStep(backend, COORD, incomingId, (version) => ({ kind: 'assignPreparation', incomingId, version, definitionId: EM.prepRoom, staffId: EM.rnurse }))).id;
    expect(code(await teamStep(backend, NURSE, incomingId, (version) => ({ kind: 'recordPreparation', incomingId, version, preparationId: roomPrep, result: 'PASS' })))).toBe('BUSINESS_STATE_CONFLICT');
  });
});

describe('P — stale versions, idempotency and the unknown outcome of an acceptance', () => {
  it('a stale incoming version is refused by the server and changes nothing', async () => {
    const { backend, incomingId } = await setup();
    const before = await caseOf(backend, incomingId);
    expect(code(await raw(backend, COORD, 'confirmEmergencyReceivingReadiness', { pathParams: { incomingId }, body: { version: before.version + 1 } }))).toBe('EXPECTED_VERSION_CONFLICT');
    expect(code(await raw(backend, DOCTOR, 'respondToEmergencyReceivingOffer', { pathParams: { incomingId }, body: { version: before.version - 1, decision: 'DECLINE' } }))).toBe('EXPECTED_VERSION_CONFLICT');
    expect(await caseOf(backend, incomingId)).toEqual(before);
  });

  it('a decline reviewed at an older version is refused before sending; the same key with a different payload is refused', async () => {
    const { backend, incomingId } = await setup(false);
    const doctor = teamApiAs(backend, DOCTOR);
    const v = (await caseOf(backend, incomingId)).version;
    ok(await teamStep(backend, NURSE, incomingId, (version) => ({ kind: 'respondToOffer', incomingId, version, decision: 'ACKNOWLEDGE' })));
    backend.calls.length = 0;
    expect(code(await doctor.run({ kind: 'respondToOffer', incomingId, version: v, decision: 'DECLINE' }, flowKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    expect(posts(backend)).toEqual([]);
    const k = flowKey();
    const until = new Date(backend.now() + 3_600_000).toISOString();
    ok(await doctor.run({ kind: 'declareAvailability', availableUntil: until }, k));
    ok(await doctor.run({ kind: 'declareAvailability', availableUntil: until }, k));
    expect(code(await doctor.run({ kind: 'declareAvailability', availableUntil: null }, k))).toBe('IDEMPOTENCY_CONFLICT');
  });

  it('a lost acceptance response is an unknown outcome: no second transfer; the re-read shows the result', async () => {
    const s = await setup();
    const { backend, incomingId } = s;
    await atHandover(backend, s);
    ok(await reviewCurrent(backend, incomingId));
    const doctor = teamApiAs(backend, DOCTOR);
    const e = ok(await doctor.evidence(incomingId));
    const action = { kind: 'accept' as const, incomingId, version: e.version, handoverVersion: e.handoverVersion };
    const k = flowKey();
    backend.loseResponse((r) => r.method === 'POST' && r.path.endsWith('/handover/acceptance'));
    const lost = await doctor.run(action, k);
    expect(!lost.ok && lost.outcomeUnknown).toBe(true);
    // Never resubmitted from stale state: the re-read sees the changed case and refuses locally.
    // P16.08 reconciliation replacement of `toBe('EXPECTED_VERSION_CONFLICT')`: EHT:47 ("Marrja e evidencës aktive
    // mbyllet me transferimin") — the re-read of the evidence now finds no active handover (404), still before any POST.
    backend.calls.length = 0;
    expect(code(await doctor.run(action, k))).toBe('RESOURCE_NOT_FOUND');
    expect(posts(backend)).toEqual([]);
    expect(backend.calls.map((c) => c.method)).toEqual(['GET']);
    const receipt = ok(await doctor.transfer(incomingId));
    // The server replays the original outcome for the same key and body (one transfer only).
    const replay = await raw(backend, DOCTOR, 'acceptEmergencyReceivingHandover', { pathParams: { incomingId }, body: { version: e.version, handoverVersion: e.handoverVersion }, idempotencyKey: k });
    expect(replay).toMatchObject({ ok: true, data: { data: { id: receipt.transferId } } });
    // A new key is a new request: refused (already transferred).
    expect(code(await raw(backend, DOCTOR, 'acceptEmergencyReceivingHandover', { pathParams: { incomingId }, body: { version: (await caseOf(backend, incomingId)).version, handoverVersion: e.handoverVersion } }))).toBe('BUSINESS_STATE_CONFLICT');
    expect([...backend.state.incoming.values()].filter((i) => i.transfer).map((i) => i.transfer!.transferId)).toEqual([receipt.transferId]);
  });

  it('every team command carries X-Hospital-Id and an Idempotency-Key; reads carry none', async () => {
    const { backend, incomingId } = await setup();
    backend.calls.length = 0;
    await makeReady(backend, incomingId);
    const team = backend.calls.filter((c) => c.path.includes('/emergency-team'));
    expect(team.length).toBeGreaterThan(10);
    for (const c of team) {
      expect(c.headers['X-Hospital-Id']).toBe(EM.receiving);
      if (c.method !== 'GET') expect(c.headers['Idempotency-Key']).toMatch(/^5e700000-/);
      else expect(c.headers['Idempotency-Key']).toBeUndefined();
    }
    expect(backend.unimplemented).toEqual([]);
  });
});

describe('Q — pagination beyond 100 rows; a late answer for another case is discarded', () => {
  it('traverses 130 reservations and the timeline with opaque cursors', async () => {
    const { backend, incomingId } = await setup();
    const coord = teamApiAs(backend, COORD);
    let current: string | null = null;
    for (let i = 0; i < 130; i += 1) {
      const roomId = i % 2 === 0 ? EM.room1 : EM.room2;
      current = ok(await teamStep(backend, COORD, incomingId, (version) => ({ kind: 'reserveRoom', incomingId, version, roomId, replacing: current }))).id;
    }
    const all = await collectAllPages(coord.reservationsPage(incomingId), { getKey: (r) => r.reservationId, signal: signal(), limit: 100 });
    expect(all).toMatchObject({ truncated: false, pages: 2 });
    expect(new Set(all.items.map((r) => r.reservationId)).size).toBe(130);
    expect(all.items.filter((r) => r.releasedAt === null).map((r) => r.reservationId)).toEqual([current]);
    const history = await collectAllPages(coord.historyPage(incomingId), { getKey: (h) => h.eventId, signal: signal(), limit: 100 });
    expect(history.items.length).toBeGreaterThan(130);
    const first = await coord.reservationsPage(incomingId)({ cursor: null, limit: 100 });
    // A cursor is bound to its collection and to the actor.
    expect(await coord.historyPage(incomingId)({ cursor: first.nextCursor, limit: 100 }).catch((e: ApiPageError) => e.failure.error.code)).toBe('CURSOR_INVALID');
    expect(await teamApiAs(backend, DOCTOR).reservationsPage(incomingId)({ cursor: first.nextCursor, limit: 100 }).catch((e: ApiPageError) => e.failure.error.code)).toBe('CURSOR_INVALID');
  });

  it('switching incoming cases never shows the late answer of the previous one', async () => {
    const backend = createEmergencyBackend({ actor: DOCTOR });
    const a = await offeredIncoming(backend);
    const api = teamApiAs(backend, DOCTOR);
    const gates = new Map<string, () => void>();
    const load = (id: string) => async () => {
      await new Promise<void>((resolve) => gates.set(id, resolve));
      return api.case(id);
    };
    const b = 'b' + a.incomingId.slice(1);
    const hook = await renderHook(({ id }: { id: string }) => useApiResource(`team-case|${id}`, load(id)), { initialProps: { id: a.incomingId } });
    await act(async () => {
      await hook.rerender({ id: b });
    });
    expect(hook.result.current.status).toBe('loading');
    await act(async () => {
      gates.get(b)!();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(hook.result.current.status).toBe('notFound');
    await act(async () => {
      gates.get(a.incomingId)!();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(hook.result.current.status).toBe('notFound');
  });
});
