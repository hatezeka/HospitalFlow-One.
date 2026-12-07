/**
 * Test-only driver of the P16.07-C Emergency Dispatch flow through the REAL
 * typed client and the REAL dispatch API (`createDispatchApi`) against the
 * labelled MOCK `emergency-backend.ts`. Every step is a published operation
 * made as the actor that operation needs, each with a fresh read of the
 * versions it carries. Synthetic identities and identifiers only.
 */
import type { HospitalCall } from '@/features/care/api-helpers';
import { createDispatchApi, type DispatchApi } from '@/features/emergency-dispatch/dispatch-api';

import { EM, EM_CODES, type EmActor, type EmergencyBackend } from './emergency-backend';
import { flowKey, MISSION_ACTORS, ok } from './emergency-mission-flow';

/**
 * Dispatch actors (codes only; no role label grants anything):
 *  - dispatcher   every dispatch code except closure and classification
 *  - supervisor   the separate closing authority
 *  - doctor       an authorized classifier (EM.edoctor) with the attestation code
 *  - doctor2      another authorized classifier (EM.edoctor2), same codes, NOT designated
 *  - crewComms    the crew lead of the mission crew (CLN-01) with the communication code
 *  - otherCrew    a clinician of another crew (CLN-02) with the same codes
 */
export const DISPATCH_ACTORS = {
  dispatcher: { name: 'dispatcher-c', codes: { [EM.h1]: EM_CODES.dispatcher } },
  supervisor: { name: 'dispatch-supervisor', codes: { [EM.h1]: EM_CODES.dispatchSupervisor } },
  doctor: { name: 'emergency-doctor', codes: { [EM.h1]: EM_CODES.emergencyDoctor }, staffId: EM.edoctor },
  doctor2: { name: 'emergency-doctor-2', codes: { [EM.h1]: EM_CODES.emergencyDoctor }, staffId: EM.edoctor2 },
  crewComms: { name: 'crew-comms', codes: { [EM.h1]: [...EM_CODES.missionCrew, 'emergency.communication'] }, staffId: EM.clinician1 },
  otherCrew: { name: 'other-crew-comms', codes: { [EM.h1]: [...EM_CODES.missionCrew, 'emergency.communication'] }, staffId: EM.clinician2 },
  lead: MISSION_ACTORS.lead,
} satisfies Record<string, EmActor>;

export function dispatchApiAs(backend: EmergencyBackend, actor: EmActor, hospitalId: string = EM.h1): DispatchApi {
  const client = backend.client();
  backend.setActor(actor);
  const call = ((op: never, options: object) => {
    backend.setActor(actor);
    return client.call(op, { ...options, hospitalId } as never);
  }) as unknown as HospitalCall;
  return createDispatchApi(call);
}

let seq = 0;

/** Registers a case as the dispatcher; returns its id. */
export async function registerCase(backend: EmergencyBackend, reference: string = `CASE-${++seq}`): Promise<string> {
  const d = dispatchApiAs(backend, DISPATCH_ACTORS.dispatcher);
  return ok(await d.run({ kind: 'registerCase', reference, priority: null }, flowKey()), 'register').id;
}

/** Current case version (fresh read as the dispatcher). */
export async function caseVersion(backend: EmergencyBackend, caseId: string): Promise<number> {
  return ok(await dispatchApiAs(backend, DISPATCH_ACTORS.dispatcher).case(caseId), 'case').version;
}

/** Assigns a dispatch mission on `shiftId` to the case; returns the mission id. */
export async function assignMission(backend: EmergencyBackend, caseId: string, shiftId: string, reference: string = `EMS-${++seq}`): Promise<string> {
  const d = dispatchApiAs(backend, DISPATCH_ACTORS.dispatcher);
  return ok(await d.run({ kind: 'assign', caseId, caseVersion: await caseVersion(backend, caseId), reference, shiftId }, flowKey()), 'assign').id;
}

/** Links an existing mission to the case (fresh case and mission versions). */
export async function linkMission(backend: EmergencyBackend, caseId: string, missionId: string): Promise<void> {
  const d = dispatchApiAs(backend, DISPATCH_ACTORS.dispatcher);
  const missionVersion = ok(await d.ambulanceMission(missionId), 'mission').version;
  ok(await d.run({ kind: 'link', caseId, missionId, caseVersion: await caseVersion(backend, caseId), missionVersion }, flowKey()), 'link');
}

/** Both versions a mission-scoped dispatch body carries, freshly read. */
export async function bothVersions(backend: EmergencyBackend, caseId: string, missionId: string) {
  const d = dispatchApiAs(backend, DISPATCH_ACTORS.dispatcher);
  return { caseId, missionId, caseVersion: await caseVersion(backend, caseId), missionVersion: ok(await d.mission(caseId, missionId), 'dispatch mission').version };
}
