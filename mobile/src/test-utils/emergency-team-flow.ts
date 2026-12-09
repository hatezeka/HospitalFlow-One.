/**
 * Test-only driver of the P16.07-D Emergency Team flow through the REAL
 * typed client and the REAL team API (`createTeamApi`) against the labelled
 * MOCK `emergency-backend.ts`. The incoming case is created by the REAL
 * upstream operations: a dispatch case (C) linked to a mission (B) in
 * TRANSPORTING, offered to the receiving hospital through the sharing grant.
 * Every receiving step is a published operation made as the actor that
 * operation needs, each with a fresh read of the versions it carries.
 * Synthetic identities and identifiers only.
 */
import type { HospitalCall } from '@/features/care/api-helpers';
import type { MissionAction } from '@/features/ambulance/mission-api';
import { createTeamApi, type TeamAction, type TeamApi } from '@/features/emergency-team/team-api';
import { collectAllPages } from '@/services/pagination/collect-pages';

import { EM, EM_CODES, type EmActor, type EmergencyBackend } from './emergency-backend';
import { bothVersions, dispatchApiAs, DISPATCH_ACTORS, linkMission, registerCase } from './emergency-dispatch-flow';
import { driveMission, flowKey, missionApiAs, MISSION_ACTORS, ok, readyMissionShift } from './emergency-mission-flow';

const at = (codes: readonly string[]) => ({ [EM.receiving]: codes });

/**
 * Receiving actors (codes only; the perspective follows from them):
 *  - doctor / doctor2   emergency doctors of the ED (review + BOTH acceptance codes)
 *  - nurse / nurse2     emergency nurses of the ED (no review, no acceptance)
 *  - coordinator        the team coordinator of the ED (team, room, readiness, specialists)
 *  - admin              the unit administrator (configuration only)
 *  - specialist         a cardiology specialist of ANOTHER department
 *  - otherDept          a doctor of another department with the doctor codes
 *  - reviewOnly         a doctor holding `emergency.handover.accept` but NOT `emergency.responsibility.transfer`
 *  - transferOnly       a doctor holding `emergency.responsibility.transfer` but NOT `emergency.handover.accept`
 *  - h2Doctor           a doctor of EM.h2 (hospital isolation)
 */
export const TEAM_ACTORS = {
  doctor: { name: 'receiving-doctor', codes: at(EM_CODES.receivingDoctor), staffId: EM.rdoctor },
  doctor2: { name: 'receiving-doctor-2', codes: at(EM_CODES.receivingDoctor), staffId: EM.rdoctor2 },
  nurse: { name: 'receiving-nurse', codes: at(EM_CODES.receivingNurse), staffId: EM.rnurse },
  nurse2: { name: 'receiving-nurse-2', codes: at(EM_CODES.receivingNurse), staffId: EM.rnurse2 },
  coordinator: { name: 'team-coordinator', codes: at(EM_CODES.teamCoordinator), staffId: EM.rcoord },
  admin: { name: 'unit-administrator', codes: at(EM_CODES.unitAdministrator), staffId: EM.rcoord },
  specialist: { name: 'cardiology-specialist', codes: at(EM_CODES.specialist), staffId: EM.rspecialist },
  otherDept: { name: 'other-department-doctor', codes: at(EM_CODES.receivingDoctor), staffId: EM.rother },
  reviewOnly: { name: 'accept-without-transfer', codes: at(EM_CODES.receivingDoctor.filter((c) => c !== 'emergency.responsibility.transfer')), staffId: EM.rdoctor },
  transferOnly: { name: 'transfer-without-accept', codes: at(EM_CODES.receivingDoctor.filter((c) => c !== 'emergency.handover.accept')), staffId: EM.rdoctor },
  h2Doctor: { name: 'h2-doctor', codes: { [EM.h2]: EM_CODES.receivingDoctor }, staffId: EM.rstaffH2 },
} satisfies Record<string, EmActor>;

export function teamApiAs(backend: EmergencyBackend, actor: EmActor, hospitalId: string = EM.receiving): TeamApi {
  const client = backend.client();
  backend.setActor(actor);
  const call = ((op: never, options: object) => {
    backend.setActor(actor);
    return client.call(op, { ...options, hospitalId } as never);
  }) as unknown as HospitalCall;
  return createTeamApi(call);
}

const signal = () => new AbortController().signal;

/** Fresh incoming-case version (as the doctor). */
export async function incomingVersion(backend: EmergencyBackend, incomingId: string, actor: EmActor = TEAM_ACTORS.doctor): Promise<number> {
  return ok(await teamApiAs(backend, actor).case(incomingId), 'incoming case').version;
}

/** Runs one versioned incoming-case command with a fresh version. */
export async function teamStep(backend: EmergencyBackend, actor: EmActor, incomingId: string, action: (version: number) => TeamAction) {
  const api = teamApiAs(backend, actor);
  return api.run(action(await incomingVersion(backend, incomingId, actor)), flowKey());
}

export type Incoming = { readonly caseId: string; readonly missionId: string; readonly grantId: string; readonly incomingId: string; readonly destinationId: string; readonly shiftId: string };

/**
 * A dispatch case linked to a mission in TRANSPORTING towards EM.receiving,
 * offered through the sharing grant; returns the derived incoming case
 * (found through the receiving queue). `acknowledge` also acknowledges it.
 */
export async function offeredIncoming(backend: EmergencyBackend, options: { readonly acknowledge?: boolean; readonly shiftId?: string } = {}): Promise<Incoming> {
  const shiftId = options.shiftId ?? (await readyMissionShift(backend)).shiftId;
  const missionId = await driveMission(backend, shiftId, 'TRANSPORTING');
  const caseId = await registerCase(backend);
  await linkMission(backend, caseId, missionId);
  const d = dispatchApiAs(backend, DISPATCH_ACTORS.dispatcher);
  const destinationId = ok(await d.grant(caseId, missionId), 'grant').destination!.destinationId;
  const grantId = ok(await d.run({ kind: 'offer', ...(await bothVersions(backend, caseId, missionId)), destinationId }, flowKey()), 'offer').id;
  const doctor = teamApiAs(backend, TEAM_ACTORS.doctor);
  const queued = new Set<string>();
  const queue = await collectAllPages(doctor.casesPage, { getKey: (r) => r.incomingId, signal: signal() });
  for (const r of queue.items) queued.add(r.incomingId);
  const incomingId = [...backend.state.incoming.values()].find((i) => i.grantId === grantId)!.incomingId;
  if (!queued.has(incomingId)) throw new Error('offered incoming case is not in the receiving queue');
  if (options.acknowledge) ok(await teamStep(backend, TEAM_ACTORS.doctor, incomingId, (version) => ({ kind: 'respondToOffer', incomingId, version, decision: 'ACKNOWLEDGE' })), 'acknowledge');
  return { caseId, missionId, grantId, incomingId, destinationId, shiftId };
}

/** Short-lived availability declarations (1 hour ahead on the mock clock) for the given actors. */
export async function declareAvailable(backend: EmergencyBackend, actors: readonly EmActor[], hours = 1): Promise<void> {
  for (const a of actors) {
    ok(await teamApiAs(backend, a).run({ kind: 'declareAvailability', availableUntil: new Date(backend.now() + hours * 3_600_000).toISOString() }, flowKey()), `availability ${a.name}`);
  }
}

/** Crew step on the linked mission through the P16.07-B API with a fresh mission version. */
export async function crewStep(backend: EmergencyBackend, missionId: string, action: (version: number) => MissionAction, actor: EmActor = MISSION_ACTORS.lead) {
  const crew = missionApiAs(backend, actor);
  return ok(await crew.run(action(ok(await crew.mission(missionId), 'mission').version), flowKey()), 'crew step');
}

/** The crew arrives at the destination, prepares and submits the handover (P16.07-B). Returns the handover id. */
export async function submitHandover(backend: EmergencyBackend, incoming: Incoming): Promise<string> {
  const { missionId, destinationId } = incoming;
  await crewStep(backend, missionId, (v) => ({ kind: 'arriveDestination', missionId, version: v, destinationSelectionId: destinationId }));
  await crewStep(backend, missionId, (v) => ({ kind: 'prepareHandover', missionId, version: v }));
  const handoverId = ok(await missionApiAs(backend, MISSION_ACTORS.lead).handover(missionId), 'handover').handover!.handoverId;
  await crewStep(backend, missionId, (v) => ({ kind: 'submitHandover', missionId, version: v, handoverId }));
  return handoverId;
}

/**
 * Full readiness through the published operations: availability, TEAM-A,
 * individual acknowledgements, TR-1, both mandatory preparations assigned
 * (room → nurse, monitor → nurse) and recorded PASS, then the backend
 * readiness evaluation.
 */
export async function makeReady(backend: EmergencyBackend, incomingId: string): Promise<void> {
  const { coordinator, doctor, nurse } = TEAM_ACTORS;
  await declareAvailable(backend, [doctor, nurse, coordinator]);
  ok(await teamStep(backend, coordinator, incomingId, (version) => ({ kind: 'assignTeam', incomingId, version, teamId: EM.teamA, replacing: null })), 'team');
  for (const a of [doctor, nurse]) ok(await teamStep(backend, a, incomingId, (version) => ({ kind: 'acknowledgeAssignment', incomingId, version })), `ack ${a.name}`);
  ok(await teamStep(backend, coordinator, incomingId, (version) => ({ kind: 'reserveRoom', incomingId, version, roomId: EM.room1, replacing: null })), 'room');
  for (const definitionId of [EM.prepRoom, EM.prepMonitor]) {
    const preparationId = ok(await teamStep(backend, coordinator, incomingId, (version) => ({ kind: 'assignPreparation', incomingId, version, definitionId, staffId: EM.rnurse })), 'prep assign').id;
    ok(await teamStep(backend, nurse, incomingId, (version) => ({ kind: 'recordPreparation', incomingId, version, preparationId, result: 'PASS' })), 'prep record');
  }
  ok(await teamStep(backend, coordinator, incomingId, (version) => ({ kind: 'confirmReadiness', incomingId, version })), 'readiness');
}

/**
 * P16.08 (EHT:59, EHT:92 "anëtar i konfirmuar"): the accepting doctor must be a CONFIRMED member of the
 * current team assignment. Availability for the TEAM-A roster, the coordinator assigns TEAM-A and the
 * given members acknowledge their own assignment (default: the doctor). Readiness is not implied.
 * P16.08 INT-22 (EHT:53): reviews and evidence reads also need a confirmed member, so a second doctor
 * (`doctor2`, an OPTIONAL TEAM-A physician) is put on the team by naming them in `members`: only then is
 * their availability declared before the assignment.
 */
export async function confirmAssignment(backend: EmergencyBackend, incomingId: string, members: readonly EmActor[] = [TEAM_ACTORS.doctor]): Promise<void> {
  const { coordinator, doctor, nurse } = TEAM_ACTORS;
  await declareAvailable(backend, [doctor, nurse, coordinator, ...members.filter((m) => m !== doctor && m !== nurse && m !== coordinator)]);
  ok(await teamStep(backend, coordinator, incomingId, (version) => ({ kind: 'assignTeam', incomingId, version, teamId: EM.teamA, replacing: null })), 'team');
  for (const a of members) ok(await teamStep(backend, a, incomingId, (version) => ({ kind: 'acknowledgeAssignment', incomingId, version })), `ack ${a.name}`);
}

/** Reviews the CURRENT handover version as REVIEWED (doctor), with fresh versions. */
export async function reviewCurrent(backend: EmergencyBackend, incomingId: string, actor: EmActor = TEAM_ACTORS.doctor) {
  const api = teamApiAs(backend, actor);
  const e = ok(await api.evidence(incomingId), 'evidence');
  return api.run({ kind: 'review', incomingId, version: e.version, handoverVersion: e.handoverVersion, decision: { action: 'REVIEWED' } }, flowKey());
}

/** Accepts the CURRENT reviewed handover version (re-read by the API before sending). */
export async function acceptCurrent(backend: EmergencyBackend, incomingId: string, actor: EmActor = TEAM_ACTORS.doctor) {
  const api = teamApiAs(backend, actor);
  const e = ok(await api.evidence(incomingId), 'evidence');
  return api.run({ kind: 'accept', incomingId, version: e.version, handoverVersion: e.handoverVersion }, flowKey());
}
