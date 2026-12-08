/**
 * P16.07 end-to-end scenarios across the four emergency areas (A fleet,
 * B missions, C dispatch, D Emergency Team), through the REAL typed client,
 * the REAL validators and the REAL area APIs against the labelled MOCK
 * backend `src/test-utils/emergency-backend.ts` (one shared state). No
 * stand-in hook is used on these paths: the receiving acceptance is the
 * published Emergency Team operation.
 *
 *   L  dispatch → mission → pickup → transport → offer → readiness → arrival
 *      observation → handover → review → acceptance (atomic responsibility +
 *      receiving encounter) → transport completion allowed → case closure by
 *      the dispatch supervisor as a SEPARATE act
 *   M  completion is not renewed availability: the vehicle needs recovery
 *      before a new dispatch assignment
 *   N  an offer ending with unresolved responsibilities across domains: the
 *      revoked receiving case answers 404 and the server releases its team
 *      and room allocation (P16.08, ETR:137), the mission keeps custody, and
 *      the dispatch case cannot close
 *
 * Synthetic actors and identifiers only. No real dispatch, ambulance or
 * receiving infrastructure is claimed.
 */
import { createAmbulanceApi } from '@/features/ambulance/ambulance-api';
import type { HospitalCall } from '@/features/care/api-helpers';
import { parseEffectivePermissions } from '@/access/permissions';
import type { ApiResult } from '@/services/api/client/api-client';
import { collectAllPages } from '@/services/pagination/collect-pages';
import { createEmergencyBackend, EM, EM_CODES, type EmActor, type EmergencyBackend } from '@/test-utils/emergency-backend';
import { assignMission, bothVersions, caseVersion, dispatchApiAs, DISPATCH_ACTORS, registerCase } from '@/test-utils/emergency-dispatch-flow';
import { flowKey, missionApiAs, MISSION_ACTORS, ok, readyMissionShift } from '@/test-utils/emergency-mission-flow';
import { acceptCurrent, confirmAssignment, crewStep, declareAvailable, makeReady, reviewCurrent, teamApiAs, teamStep, TEAM_ACTORS } from '@/test-utils/emergency-team-flow';

import { caseObligations, closureOffered } from '../emergency-dispatch/dispatch-presentation';
import { acceptanceBlockers } from '../emergency-team/team-presentation';

const { dispatcher: DISPATCHER, supervisor: SUPERVISOR } = DISPATCH_ACTORS;
const { lead: LEAD } = MISSION_ACTORS;
const { doctor: DOCTOR, nurse: NURSE, coordinator: COORD } = TEAM_ACTORS;
const CREW_LEAD: EmActor = { name: 'e2e-crew-lead', codes: { [EM.h1]: EM_CODES.crewLead }, staffId: EM.clinician1 };
const PASS_ALL = { [EM.reqDefib]: 'PASS', [EM.reqOxygen]: 'PASS', [EM.reqSplint]: 'PASS' } as const;

const code = (r: ApiResult<unknown>) => (r.ok ? 'OK' : r.error.code);
const signal = () => new AbortController().signal;
const perms = (a: EmActor, h: string) => parseEffectivePermissions(h, { permissions: a.codes[h] ?? [] });

function fleetAs(backend: EmergencyBackend, actor: EmActor) {
  const client = backend.client();
  const call = ((op: never, o: object) => {
    backend.setActor(actor);
    return client.call(op, { ...o, hospitalId: EM.h1 } as never);
  }) as unknown as HospitalCall;
  return createAmbulanceApi(call);
}

/** A dispatch-governed mission, driven by the crew to TRANSPORTING towards EM.receiving, offered to it. */
async function dispatchedTransport(backend: EmergencyBackend, shiftId: string) {
  const caseId = await registerCase(backend);
  const missionId = await assignMission(backend, caseId, shiftId);
  for (const kind of ['accept', 'depart', 'arriveScene'] as const) await crewStep(backend, missionId, (v) => ({ kind, missionId, version: v }));
  await crewStep(backend, missionId, (v) => ({ kind: 'registerEncounter', missionId, version: v, patientId: EM.patient1 }));
  await crewStep(backend, missionId, (v) => ({ kind: 'pickUp', missionId, version: v }));
  await crewStep(backend, missionId, (v) => ({ kind: 'selectDestination', missionId, version: v, receivingHospitalId: EM.receiving }));
  await crewStep(backend, missionId, (v) => ({ kind: 'startTransport', missionId, version: v }));
  const d = dispatchApiAs(backend, DISPATCHER);
  const destinationId = ok(await d.grant(caseId, missionId), 'grant').destination!.destinationId;
  const grantId = ok(await d.run({ kind: 'offer', ...(await bothVersions(backend, caseId, missionId)), destinationId }, flowKey()), 'offer').id;
  const queue = await collectAllPages(teamApiAs(backend, DOCTOR).casesPage, { getKey: (r) => r.incomingId, signal: signal() });
  const incomingId = [...backend.state.incoming.values()].find((i) => i.grantId === grantId)!.incomingId;
  expect(queue.items.map((r) => [r.incomingId, r.status])).toEqual([[incomingId, 'OFFERED']]);
  return { caseId, missionId, destinationId, grantId, incomingId };
}

describe('L — end to end: dispatch to acceptance, completion, then separate closure', () => {
  it('runs the whole chain through published operations only', async () => {
    const backend = createEmergencyBackend({ actor: DISPATCHER });
    const { shiftId } = await readyMissionShift(backend);
    const { caseId, missionId, destinationId, grantId, incomingId } = await dispatchedTransport(backend, shiftId);
    const doctor = teamApiAs(backend, DOCTOR);
    // Before acknowledgement the linked mission context is not published to the receiver.
    expect(ok(await doctor.case(incomingId)).mission).toBeNull();
    ok(await teamStep(backend, DOCTOR, incomingId, (version) => ({ kind: 'respondToOffer', incomingId, version, decision: 'ACKNOWLEDGE' })));
    expect(ok(await dispatchApiAs(backend, DISPATCHER).grant(caseId, missionId)).grant).toMatchObject({ grantId, status: 'ACKNOWLEDGED' });
    const ctx = ok(await doctor.case(incomingId)).mission!;
    expect(ctx).toMatchObject({ caseId, missionId, destinationId, senderHospitalId: EM.h1, phase: 'TRANSPORTING', sharingScope: 'EMERGENCY_COORDINATION_V1' });
    // Receiving readiness (team, room, preparations; backend-evaluated).
    await makeReady(backend, incomingId);
    expect(ok(await doctor.case(incomingId)).ready).toBe(true);
    // Pre-arrival alert: receipt, then the human acknowledgement.
    await crewStep(backend, missionId, (v) => ({ kind: 'prearrival', missionId, version: v, destinationSelectionId: destinationId, declaration: 'NEARBY' }));
    const [alert] = ok(await teamApiAs(backend, NURSE).alerts(incomingId));
    for (const action of ['RECEIVE', 'ACKNOWLEDGE'] as const) ok(await teamStep(backend, NURSE, incomingId, (version) => ({ kind: 'processAlert', incomingId, version, reportId: alert.reportId, action })));
    // A structured message to the current crew, bound to the case, the mission and its version.
    const m = ok(await doctor.case(incomingId)).mission!;
    ok(await teamApiAs(backend, COORD).run({ kind: 'send', incomingId, caseId: m.caseId, missionId: m.missionId, missionVersion: m.version, message: 'STATUS_REQUESTED' }, flowKey()));
    const sent = ok(await doctor.messages(incomingId, caseId, missionId));
    expect(sent.map((x) => [x.kind, x.origin, x.audience])).toEqual([['STATUS_REQUESTED', 'RECEIVING', 'CREW']]);
    // Arrival (ambulance side), handover submission (sender side).
    await crewStep(backend, missionId, (v) => ({ kind: 'arriveDestination', missionId, version: v, destinationSelectionId: destinationId }));
    await crewStep(backend, missionId, (v) => ({ kind: 'prepareHandover', missionId, version: v }));
    const lead = missionApiAs(backend, LEAD);
    const handoverId = ok(await lead.handover(missionId)).handover!.handoverId;
    await crewStep(backend, missionId, (v) => ({ kind: 'submitHandover', missionId, version: v, handoverId }));
    // "My handovers": the doctor is a current team member of this case.
    const mine = await collectAllPages(doctor.handoversPage, { getKey: (h) => h.incomingId, signal: signal() });
    expect(mine.items.map((h) => [h.incomingId, h.handoverId, h.handoverVersion])).toEqual([[incomingId, handoverId, 1]]);
    // The HUMAN arrival observation, the review, then the acceptance.
    ok(await teamStep(backend, NURSE, incomingId, (version) => ({ kind: 'observeArrival', incomingId, version, observation: 'OBSERVED' })));
    expect(ok(await lead.transport(missionId)).custody).toBe('IN_AMBULANCE_CUSTODY');
    ok(await reviewCurrent(backend, incomingId));
    expect(ok(await lead.transport(missionId)).custody).toBe('IN_AMBULANCE_CUSTODY');
    expect(acceptanceBlockers(perms(DOCTOR, EM.receiving), ok(await doctor.case(incomingId)), ok(await doctor.evidence(incomingId)))).toEqual([]);
    // The transport cannot complete before the responsibility transfer.
    expect(code(await missionApiAs(backend, LEAD).run({ kind: 'complete', missionId, version: ok(await lead.mission(missionId)).version }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');
    const transferId = ok(await acceptCurrent(backend, incomingId)).id;
    const receipt = ok(await doctor.transfer(incomingId));
    expect(receipt).toMatchObject({ transferId });
    expect(ok(await lead.transport(missionId)).custody).toBe('TRANSFERRED');
    expect(backend.state.grants.get(grantId)!.status).toBe('TRANSFERRED');
    expect((await collectAllPages(doctor.handoversPage, { getKey: (h) => h.incomingId, signal: signal() })).items).toEqual([]);
    // Transport completion is now allowed (B) and is NOT case closure (C).
    await crewStep(backend, missionId, (v) => ({ kind: 'complete', missionId, version: v }));
    const d = dispatchApiAs(backend, DISPATCHER);
    expect(ok(await d.mission(caseId, missionId)).status).toBe('COMPLETED');
    expect(ok(await d.case(caseId))).toMatchObject({ status: 'COORDINATING', closedAt: null });
    const supervisor = dispatchApiAs(backend, SUPERVISOR);
    const rows = (await collectAllPages(supervisor.missionsPage(caseId), { getKey: (x) => x.missionId, signal: signal() })).items;
    expect(caseObligations(rows)).toEqual([]);
    expect(closureOffered(perms(DISPATCHER, EM.h1), ok(await d.case(caseId)), { complete: true, rows })).toBe(false);
    expect(closureOffered(perms(SUPERVISOR, EM.h1), ok(await supervisor.case(caseId)), { complete: true, rows })).toBe(true);
    ok(await supervisor.run({ kind: 'close', caseId, version: await caseVersion(backend, caseId), outcome: 'COORDINATION_FINISHED' }, flowKey()));
    expect(ok(await supervisor.case(caseId))).toMatchObject({ status: 'CLOSED', outcome: 'COORDINATION_FINISHED' });
    // The receiving resources are released by the receiving side (they are not ended by the closure).
    expect(ok(await doctor.case(incomingId)).roomReservationId).not.toBeNull();
    ok(await teamStep(backend, COORD, incomingId, (version) => ({ kind: 'release', incomingId, version, resource: 'BOTH' })));
    expect(ok(await doctor.case(incomingId))).toMatchObject({ teamAssignmentId: null, roomReservationId: null });
    // The minimized receiving timeline records the chain.
    const history = (await collectAllPages(doctor.historyPage(incomingId), { getKey: (h) => h.eventId, signal: signal() })).items.map((h) => h.eventType);
    expect(history).toEqual(expect.arrayContaining(['emergency.incoming.offered', 'emergency.incoming.acknowledged', 'emergency.readiness.confirmed', 'emergency.arrival.observed', 'emergency.handover.reviewed', 'emergency.responsibility.transferred']));
  });
});

describe('M — vehicle recovery before renewed availability', () => {
  it('after an accepted handover and completion, a new assignment waits for the recovery confirmation', async () => {
    const backend = createEmergencyBackend({ actor: DISPATCHER });
    const { shiftId } = await readyMissionShift(backend);
    const { missionId, incomingId } = await dispatchedTransport(backend, shiftId);
    ok(await teamStep(backend, DOCTOR, incomingId, (version) => ({ kind: 'respondToOffer', incomingId, version, decision: 'ACKNOWLEDGE' })));
    const { destinationId } = [...backend.state.grants.values()].find((g) => g.missionId === missionId)!;
    await crewStep(backend, missionId, (v) => ({ kind: 'arriveDestination', missionId, version: v, destinationSelectionId: destinationId }));
    await crewStep(backend, missionId, (v) => ({ kind: 'prepareHandover', missionId, version: v }));
    const handoverId = ok(await missionApiAs(backend, LEAD).handover(missionId)).handover!.handoverId;
    await crewStep(backend, missionId, (v) => ({ kind: 'submitHandover', missionId, version: v, handoverId }));
    ok(await teamStep(backend, DOCTOR, incomingId, (version) => ({ kind: 'observeArrival', incomingId, version, observation: 'OBSERVED' })));
    // P16.08 (EHT:59, EHT:92): the accepting doctor is a confirmed member of the current team assignment.
    await confirmAssignment(backend, incomingId);
    ok(await reviewCurrent(backend, incomingId));
    ok(await acceptCurrent(backend, incomingId));
    await crewStep(backend, missionId, (v) => ({ kind: 'complete', missionId, version: v }));
    expect(backend.state.vehicles.get(EM.vehicle1)!.availability).toBe('RECOVERY_REQUIRED');
    // The dispatcher cannot assign the shift again (server-evaluated eligibility).
    const next = await registerCase(backend);
    const d = dispatchApiAs(backend, DISPATCHER);
    expect(code(await d.run({ kind: 'assign', caseId: next, caseVersion: await caseVersion(backend, next), reference: 'EMS-M2', shiftId }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');
    const crewLead = fleetAs(backend, CREW_LEAD);
    let r = ok(await crewLead.recovery(shiftId));
    expect(r).toMatchObject({ recoveryRequired: true, previousRecovery: { missionId, disposition: 'COMPLETED' } });
    ok(await crewLead.run({ kind: 'recordRecoveryInspection', shiftId, version: r.version, cleaned: true, restocked: true, checks: PASS_ALL }, flowKey()));
    r = ok(await crewLead.recovery(shiftId));
    ok(await crewLead.run({ kind: 'confirmRecovery', shiftId, version: r.version }, flowKey()));
    expect(backend.state.vehicles.get(EM.vehicle1)!.availability).toBe('AVAILABLE');
    expect(await assignMission(backend, next, shiftId)).toEqual(expect.any(String));
  });
});

describe('N — an offer ending with unresolved responsibilities across domains', () => {
  it('the revoked receiving case answers 404 and its allocation is released by the server; the mission keeps custody; the case cannot close', async () => {
    const backend = createEmergencyBackend({ actor: DISPATCHER });
    const { shiftId } = await readyMissionShift(backend);
    const { caseId, missionId, grantId, incomingId } = await dispatchedTransport(backend, shiftId);
    ok(await teamStep(backend, DOCTOR, incomingId, (version) => ({ kind: 'respondToOffer', incomingId, version, decision: 'ACKNOWLEDGE' })));
    await declareAvailable(backend, [DOCTOR, NURSE, COORD]);
    ok(await teamStep(backend, COORD, incomingId, (version) => ({ kind: 'assignTeam', incomingId, version, teamId: EM.teamA, replacing: null })));
    ok(await teamStep(backend, COORD, incomingId, (version) => ({ kind: 'reserveRoom', incomingId, version, roomId: EM.room1, replacing: null })));
    const requestId = ok(await teamStep(backend, COORD, incomingId, (version) => ({ kind: 'requestSpecialist', incomingId, version, specializationId: EM.specTrauma }))).id;
    // The dispatcher ends the offer (revocation of the exact grant).
    const d = dispatchApiAs(backend, DISPATCHER);
    ok(await d.run({ kind: 'revoke', caseId, missionId, grantId, version: ok(await d.grant(caseId, missionId)).grant!.version }, flowKey()));
    const coord = teamApiAs(backend, COORD);
    // Receiving side: the case left the queue.
    expect((await collectAllPages(coord.casesPage, { getKey: (r) => r.incomingId, signal: signal() })).items).toEqual([]);
    // P16.08 reconciliation replacement of the still-readable case with held team/room, the listed open specialist
    // request, the 409 readiness refusal and the later explicit cancelSpecialist + release BOTH: ETR:137 ("E ruan
    // rreshtat e alokimit të liruar" / "E mohon lexim, lirim dhe replay për grantin e vjetër dhe lexim pas revokimit
    // eksplicit"), ETR:112 (grant denial masked as 404). The server released the allocation; nothing is accepted.
    expect(code(await coord.case(incomingId))).toBe('RESOURCE_NOT_FOUND');
    await expect(collectAllPages(coord.resourcesPage(incomingId, 'SPECIALIST_REQUEST'), { getKey: (r) => r.resourceId, signal: signal() })).rejects.toThrow();
    const row = backend.state.incoming.get(incomingId)!;
    expect(row.assignments.map((a) => a.releasedAt !== null)).toEqual([true]);
    expect(row.reservations.map((r) => r.releasedAt !== null)).toEqual([true]);
    expect(row.ready).toBe(false);
    expect(backend.state.rooms.get(EM.room1)!.occupied).toBe(false);
    backend.calls.length = 0;
    for (const action of [
      { kind: 'confirmReadiness', incomingId, version: row.version },
      { kind: 'release', incomingId, version: row.version, resource: 'BOTH' },
      { kind: 'cancelSpecialist', incomingId, requestId, version: 1 },
    ] as const) {
      expect(code(await coord.run(action, flowKey()))).toBe('RESOURCE_NOT_FOUND');
    }
    expect(backend.calls.filter((x) => x.method !== 'GET')).toEqual([]);
    // Ambulance side: custody and the clinical responsibility stay with the crew.
    expect(ok(await missionApiAs(backend, LEAD).transport(missionId))).toMatchObject({ status: 'TRANSPORTING', custody: 'IN_AMBULANCE_CUSTODY' });
    // Dispatch side: the open mission is an obligation; closure is refused.
    const supervisor = dispatchApiAs(backend, SUPERVISOR);
    const rows = (await collectAllPages(supervisor.missionsPage(caseId), { getKey: (x) => x.missionId, signal: signal() })).items;
    expect(caseObligations(rows)).toEqual([{ missionId, items: ['missionOpen', 'allocationHeld'] }]);
    expect(code(await supervisor.run({ kind: 'close', caseId, version: await caseVersion(backend, caseId), outcome: 'COORDINATION_FINISHED' }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');
  });
});
