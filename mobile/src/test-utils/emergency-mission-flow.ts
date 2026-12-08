/**
 * Test-only driver of the P16.07-B mission lifecycle through the REAL typed
 * client and the REAL mission API (`createMissionApi`) against the labelled
 * MOCK `emergency-backend.ts`. Every step is a published operation, made as
 * the actor the operation needs (dispatch owner, crew lead, clinician), each
 * with a fresh read of the mission version. The only non-operation step is
 * the MOCK receiving acceptance (`backend.receiving.acceptHandover`), the
 * stand-in for the Emergency Team act that P16.07-D implements.
 * Synthetic identities and identifiers only.
 */
import type { ApiResult } from '@/services/api/client/api-client';

import { createAmbulanceApi, type AmbulanceApi } from '@/features/ambulance/ambulance-api';
import { createMissionApi, type MissionAction, type MissionApi } from '@/features/ambulance/mission-api';
import type { HospitalCall } from '@/features/care/api-helpers';

import { EM, EM_CODES, type EmActor, type EmergencyBackend } from './emergency-backend';

/** Mission actors: dispatch owner, the crew lead (clinician1), the driver (driver1). */
export const MISSION_ACTORS = {
  dispatcher: { name: 'dispatcher', codes: { [EM.h1]: EM_CODES.missionDispatcher } },
  lead: { name: 'mission-lead', codes: { [EM.h1]: EM_CODES.missionCrew }, staffId: EM.clinician1 },
  driver: { name: 'mission-driver', codes: { [EM.h1]: EM_CODES.missionDriver }, staffId: EM.driver1 },
} satisfies Record<string, EmActor>;

export const STEPS = ['ASSIGNED', 'ACCEPTED', 'EN_ROUTE_TO_SCENE', 'AT_SCENE', 'PATIENT_ENCOUNTER', 'PICKED_UP', 'TRANSPORTING', 'AT_HOSPITAL', 'HANDOVER_PENDING', 'TRANSFERRED', 'COMPLETED'] as const;
export type MissionStep = (typeof STEPS)[number];

let seq = 0;
/** A fresh synthetic Idempotency-Key per logical action. */
export const flowKey = () => `5e700000-0000-4000-9100-${String(++seq).padStart(12, '0')}`;

export function missionApiAs(backend: EmergencyBackend, actor: EmActor, hospitalId: string = EM.h1): MissionApi {
  const client = backend.client();
  backend.setActor(actor);
  const call = ((op: never, options: object) => {
    backend.setActor(actor);
    return client.call(op, { ...options, hospitalId } as never);
  }) as unknown as HospitalCall;
  return createMissionApi(call);
}

export function ok<T>(r: ApiResult<T>, what = 'step'): T {
  if (!r.ok) throw new Error(`${what}: expected success, got ${r.kind} ${r.status} ${r.error.code}`);
  return r.data;
}

/**
 * Creates a standalone mission on `shiftId` (dispatch owner) and drives it
 * up to `until` with the crew of that shift (`lead` = its clinician lead).
 * Returns the mission id.
 */
export async function driveMission(
  backend: EmergencyBackend,
  shiftId: string,
  until: MissionStep,
  options: { readonly reference?: string; readonly lead?: EmActor; readonly patientId?: string | null; readonly receivingHospitalId?: string } = {},
): Promise<string> {
  const lead = options.lead ?? MISSION_ACTORS.lead;
  const dispatcher = missionApiAs(backend, MISSION_ACTORS.dispatcher);
  const missionId = ok(await dispatcher.run({ kind: 'createMission', shiftId, reference: options.reference ?? `MSN-${++seq}` }, flowKey()), 'create').id;
  const target = STEPS.indexOf(until);
  const crew = missionApiAs(backend, lead);
  const version = async () => ok(await crew.mission(missionId), 'read').version;
  const destination = async () => ok(await crew.transport(missionId), 'transport').destination!.destinationSelectionId;
  const step = async (action: (v: number) => Promise<MissionAction>) => ok(await crew.run(await action(await version()), flowKey()), 'command');
  const plan: (() => Promise<unknown>)[] = [
    () => step(async (v) => ({ kind: 'accept', missionId, version: v })),
    () => step(async (v) => ({ kind: 'depart', missionId, version: v })),
    () => step(async (v) => ({ kind: 'arriveScene', missionId, version: v })),
    () => step(async (v) => ({ kind: 'registerEncounter', missionId, version: v, patientId: options.patientId === undefined ? EM.patient1 : options.patientId })),
    () => step(async (v) => ({ kind: 'pickUp', missionId, version: v })),
    async () => {
      await step(async (v) => ({ kind: 'selectDestination', missionId, version: v, receivingHospitalId: options.receivingHospitalId ?? EM.receiving }));
      await step(async (v) => ({ kind: 'startTransport', missionId, version: v }));
    },
    async () => step(async (v) => ({ kind: 'arriveDestination', missionId, version: v, destinationSelectionId: await destination() })),
    async () => {
      await step(async (v) => ({ kind: 'prepareHandover', missionId, version: v }));
      const handoverId = ok(await crew.handover(missionId), 'handover').handover!.handoverId;
      await step(async (v) => ({ kind: 'submitHandover', missionId, version: v, handoverId }));
    },
    async () => backend.receiving.acceptHandover(missionId, ok(await crew.handover(missionId), 'handover').handover!.receivingRevision!.handoverVersion),
    () => step(async (v) => ({ kind: 'complete', missionId, version: v })),
  ];
  for (let i = 0; i < target; i += 1) await plan[i]();
  return missionId;
}

/**
 * A shift whose vehicle the server evaluated AVAILABLE, through the real
 * P16.07-A operations: crew (driver + clinician lead), activation, a complete
 * inspection and the readiness evaluation. Defaults: AMB-01 with DRV-01 and
 * CLN-01 (the `MISSION_ACTORS.lead`). Returns the shift and crew ids.
 */
export async function readyMissionShift(
  backend: EmergencyBackend,
  options: { readonly vehicleId?: string; readonly driverId?: string; readonly leadId?: string; readonly crewCode?: string; readonly clinicianId?: string } = {},
): Promise<{ readonly shiftId: string; readonly crewId: string }> {
  const vehicleId = options.vehicleId ?? EM.vehicle1;
  const client = backend.client();
  const asActor = (actor: EmActor): AmbulanceApi => {
    const call = ((op: never, o: object) => {
      backend.setActor(actor);
      return client.call(op, { ...o, hospitalId: EM.h1 } as never);
    }) as unknown as HospitalCall;
    return createAmbulanceApi(call);
  };
  const crews = asActor({ name: 'flow-crews', codes: { [EM.h1]: EM_CODES.crewManager } });
  const crewId = ok(await crews.run({ kind: 'registerCrew', code: options.crewCode ?? `CREW-${++seq}`, label: 'Synthetic crew' }, flowKey()), 'crew').id;
  ok(await crews.run({ kind: 'assignDriver', crewId, staffId: options.driverId ?? EM.driver1 }, flowKey()), 'driver');
  ok(await crews.run({ kind: 'assignClinician', crewId, staffId: options.leadId ?? EM.clinician1, lead: true }, flowKey()), 'lead');
  // P16.08: an optional second, NON-lead clinician of the same crew (lead-only acts are refused to them).
  if (options.clinicianId) ok(await crews.run({ kind: 'assignClinician', crewId, staffId: options.clinicianId, lead: false }, flowKey()), 'clinician');
  const shifts = asActor({ name: 'flow-shifts', codes: { [EM.h1]: EM_CODES.shiftManager } });
  const shiftId = ok(await shifts.run({ kind: 'activateShift', vehicleId, crewId, version: ok(await shifts.vehicle(vehicleId), 'vehicle').version }, flowKey()), 'shift').id;
  const lead = asActor({ name: 'flow-lead', codes: { [EM.h1]: EM_CODES.crewLead }, staffId: options.leadId ?? EM.clinician1 });
  const version = ok(await lead.shift(shiftId), 'shift read').vehicleVersion;
  const checks = { [EM.reqDefib]: 'PASS', [EM.reqOxygen]: 'PASS', [EM.reqSplint]: 'PASS' } as const;
  ok(await lead.run({ kind: 'recordInspection', shiftId, version, cleaned: true, restocked: true, checks }, flowKey()), 'inspection');
  ok(await lead.run({ kind: 'confirmReadiness', shiftId, version }, flowKey()), 'readiness');
  return { shiftId, crewId };
}
