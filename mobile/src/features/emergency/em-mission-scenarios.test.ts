/**
 * P16.07-B scenarios through the REAL typed client (`createApiClient`,
 * generated from the pinned INT-01 snapshot), the REAL runtime validators
 * and the REAL mission API (`createMissionApi`), against the labelled MOCK
 * backend `src/test-utils/emergency-backend.ts`.
 *
 *   B  crew readiness gates the mission (partial: mission side)
 *   C  standalone mission: create, accept / decline (crew lead), reassign, cancel, depart
 *   D  transport to the receiving hospital and sender handover up to completion
 *      (the receiving acceptance is MOCK backend state: `backend.receiving.*`, the
 *      stand-in for P16.07-D; no receiving operation is implemented here)
 *   E  scene, position and trajectory (GPS never confirms arrival)
 *   I  ETA, pre-arrival and nearby (partial: sender side)
 *   J  prehospital encounter, pickup and append-only evidence (partial)
 *   L  versioned handover: revalidation, clarification, 409 without resubmission (partial)
 *   M  completion is not recovery (mission side)
 *   N  cancellation and no-transport keep unresolved items visible
 *   O  authorization and hospital isolation on all 37 operations
 *   P  idempotency, stale versions and unknown outcomes
 *   Q  pagination beyond 100 missions; a stale answer for another mission is discarded
 *
 * Distinct synthetic actors and identifiers (`5e700000-`); synthetic
 * coordinates only. No real backend, no real device, no real telemetry, no
 * PostgreSQL concurrency is claimed.
 */
import { act, renderHook } from '@testing-library/react-native';

import { parseEffectivePermissions } from '@/access/permissions';
import { canPresentOperation } from '@/navigation/operation-access';
import type { ApiResult } from '@/services/api/client/api-client';
import { OPERATIONS, type OperationId } from '@/services/api/generated/openapi.generated';
import { collectAllPages } from '@/services/pagination/collect-pages';
import { createEmergencyBackend, EM, EM_CODES, type EmActor, type EmergencyBackend, type SyntheticRequest } from '@/test-utils/emergency-backend';
import { driveMission, flowKey, missionApiAs, MISSION_ACTORS, ok, readyMissionShift } from '@/test-utils/emergency-mission-flow';

import { missionCrewRole } from '../ambulance/ambulance-access';
import { createAmbulanceApi } from '../ambulance/ambulance-api';
import type { MissionApi } from '../ambulance/mission-api';
import { AMBULANCE_B_OPERATIONS, type AmbulanceMission } from '../ambulance/mission-contracts';
import { clinicalCommands, completionAllowed, handoverCommands, handoverStage, missionCommands, transportCommands, unresolvedItems } from '../ambulance/mission-presentation';
import { ApiPageError, type HospitalCall } from '../care/api-helpers';
import { useApiResource } from '../patient/patient-state';
import { trajectoryWindow } from './em-location';

const { dispatcher: DISPATCHER, lead: LEAD, driver: DRIVER } = MISSION_ACTORS;
/** A clinician of another crew (CLN-02): every mission code, but not on the assigned crew. */
const OTHER_CLINICIAN: EmActor = { name: 'other-clinician', codes: { [EM.h1]: EM_CODES.missionCrew }, staffId: EM.clinician2 };
const FLEET: EmActor = { name: 'fleet', codes: { [EM.h1]: EM_CODES.fleetManager } };

const code = (r: ApiResult<unknown>) => (r.ok ? 'OK' : r.error.code);
const perms = (a: EmActor) => parseEffectivePermissions(EM.h1, { permissions: a.codes[EM.h1] ?? [] });
const signal = () => new AbortController().signal;

async function setup() {
  const backend = createEmergencyBackend({ actor: DISPATCHER });
  const { shiftId, crewId } = await readyMissionShift(backend);
  return { backend, shiftId, crewId, as: (a: EmActor, hospitalId: string = EM.h1) => missionApiAs(backend, a, hospitalId) };
}

const missionOf = async (api: MissionApi, id: string) => ok(await api.mission(id), 'mission');
const transportOf = async (api: MissionApi, id: string) => ok(await api.transport(id), 'transport');
const vehicleAvailability = (b: EmergencyBackend, vehicleId: string = EM.vehicle1) => b.state.vehicles.get(vehicleId)!.availability;
/** The crew role exactly as the screens derive it: own personnel + CURRENT member rows of the assigned crew. */
async function roleOf(backend: EmergencyBackend, actor: EmActor, m: AmbulanceMission) {
  const client = backend.client();
  const call = ((op: never, o: object) => {
    backend.setActor(actor);
    return client.call(op, { ...o, hospitalId: EM.h1 } as never);
  }) as unknown as HospitalCall;
  const api = createAmbulanceApi(call);
  const own = ok(await api.ownPersonnel(), 'own');
  const members = await collectAllPages(api.crewMembersPage(m.assignment!.crewId, 'CURRENT'), { getKey: (x) => x.membershipId, signal: signal() });
  return missionCrewRole(own, members.items, m.assignment!.crewId);
}

describe('B — crew readiness gates the mission (partial: mission side)', () => {
  it('a mission is created only on a shift whose vehicle the server evaluated AVAILABLE; readiness is never implied', async () => {
    const backend = createEmergencyBackend({ actor: DISPATCHER });
    // An activated shift that is NOT ready (inspection required): creation is refused.
    const client = backend.client();
    const call = (actor: EmActor) =>
      ((op: never, o: object) => {
        backend.setActor(actor);
        return client.call(op, { ...o, hospitalId: EM.h1 } as never);
      }) as unknown as HospitalCall;
    const crews = createAmbulanceApi(call({ name: 'c', codes: { [EM.h1]: EM_CODES.crewManager } }));
    const crewId = ok(await crews.run({ kind: 'registerCrew', code: 'CREW-NR', label: 'Not ready' }, flowKey())).id;
    ok(await crews.run({ kind: 'assignDriver', crewId, staffId: EM.driver1 }, flowKey()));
    ok(await crews.run({ kind: 'assignClinician', crewId, staffId: EM.clinician1, lead: true }, flowKey()));
    const shifts = createAmbulanceApi(call({ name: 's', codes: { [EM.h1]: EM_CODES.shiftManager } }));
    const shiftId = ok(await shifts.run({ kind: 'activateShift', vehicleId: EM.vehicle1, crewId, version: ok(await shifts.vehicle(EM.vehicle1)).version }, flowKey())).id;
    expect(vehicleAvailability(backend)).toBe('INSPECTION_REQUIRED');
    const d = missionApiAs(backend, DISPATCHER);
    expect(code(await d.run({ kind: 'createMission', shiftId, reference: 'MSN-NR' }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');
    expect(backend.state.missions.size).toBe(0);
  });

  it('creation reserves the vehicle; a second mission on the same shift is refused', async () => {
    const { backend, shiftId, as } = await setup();
    const d = as(DISPATCHER);
    const id = ok(await d.run({ kind: 'createMission', shiftId, reference: 'MSN-1' }, flowKey())).id;
    expect(await missionOf(d, id)).toMatchObject({ status: 'ASSIGNED', reference: 'MSN-1', closedAt: null, assignment: { shiftId, vehicleId: EM.vehicle1 } });
    expect(backend.state.vehicles.get(EM.vehicle1)!.currentMissionId).toBe(id);
    expect(code(await d.run({ kind: 'createMission', shiftId, reference: 'MSN-2' }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');
  });
});

describe('C — standalone mission: accept / decline (crew lead), reassign, cancel, depart', () => {
  it('only the clinician LEAD of the assigned crew accepts; the driver and another crew are refused by the server and not offered', async () => {
    const { backend, shiftId, as } = await setup();
    const id = await driveMission(backend, shiftId, 'ASSIGNED');
    const m = await missionOf(as(LEAD), id);
    const tr = await transportOf(as(LEAD), id);
    const leadRole = await roleOf(backend, LEAD, m);
    const driverRole = await roleOf(backend, DRIVER, m);
    expect(leadRole).toEqual({ duty: 'CLINICIAN', lead: true });
    expect(driverRole).toEqual({ duty: 'DRIVER' });
    expect(missionCommands(perms(LEAD), m, tr, leadRole)).toEqual(expect.arrayContaining(['accept', 'decline']));
    expect(missionCommands(perms(DRIVER), m, tr, driverRole)).toEqual([]);
    expect(code(await as(DRIVER).run({ kind: 'accept', missionId: id, version: m.version }, flowKey()))).toBe('PERMISSION_DENIED');
    // A clinician of another crew does not even see the mission.
    expect(code(await as(OTHER_CLINICIAN).run({ kind: 'accept', missionId: id, version: m.version }, flowKey()))).toBe('RESOURCE_NOT_FOUND');
    ok(await as(LEAD).run({ kind: 'accept', missionId: id, version: m.version }, flowKey()));
    expect((await missionOf(as(LEAD), id)).status).toBe('ACCEPTED');
  });

  it('decline closes the mission with its reason and frees the vehicle reservation', async () => {
    const { backend, shiftId, as } = await setup();
    const id = await driveMission(backend, shiftId, 'ASSIGNED');
    const m = await missionOf(as(LEAD), id);
    ok(await as(LEAD).run({ kind: 'decline', missionId: id, version: m.version, reason: 'CREW_UNAVAILABLE' }, flowKey()));
    const after = await missionOf(as(DISPATCHER), id);
    expect(after).toMatchObject({ status: 'DECLINED', reason: 'CREW_UNAVAILABLE' });
    expect(after.closedAt).not.toBeNull();
    expect(vehicleAvailability(backend)).toBe('AVAILABLE');
    expect(backend.state.vehicles.get(EM.vehicle1)!.currentMissionId).toBeNull();
    // The mission history (history reader) lists the published events, newest first as returned.
    const history = (await collectAllPages(as(DISPATCHER).missionHistoryPage(id), { getKey: (e) => e.eventId, signal: signal() })).items.map((e) => e.eventType);
    expect(history).toEqual(['ambulance.mission.declined', 'ambulance.mission.assigned']);
    expect(code(await as(LEAD).missionHistoryPage(id)({ cursor: null, limit: 10 }).then(() => ({ ok: true }) as ApiResult<unknown>, (e: ApiPageError) => e.failure))).toBe('PERMISSION_DENIED');
  });

  it('reassign moves an ASSIGNED mission to another ready shift; after acceptance it is refused', async () => {
    const { backend, shiftId, as } = await setup();
    const second = await readyMissionShift(backend, { vehicleId: EM.vehicle2, driverId: EM.driver2, leadId: EM.clinician3, crewCode: 'CREW-B2' });
    const id = await driveMission(backend, shiftId, 'ASSIGNED');
    const d = as(DISPATCHER);
    const m = await missionOf(d, id);
    expect(missionCommands(perms(DISPATCHER), m, null, null)).toEqual(['reassign', 'cancel']);
    ok(await d.run({ kind: 'reassign', missionId: id, version: m.version, shiftId: second.shiftId }, flowKey()));
    expect((await missionOf(d, id)).assignment).toMatchObject({ shiftId: second.shiftId, vehicleId: EM.vehicle2 });
    expect(vehicleAvailability(backend, EM.vehicle1)).toBe('AVAILABLE');
    // The old crew lost the mission; the new crew lead accepts it.
    const newLead: EmActor = { name: 'lead3', codes: { [EM.h1]: EM_CODES.missionCrew }, staffId: EM.clinician3 };
    expect(code(await as(LEAD).mission(id))).toBe('RESOURCE_NOT_FOUND');
    ok(await as(newLead).run({ kind: 'accept', missionId: id, version: (await missionOf(d, id)).version }, flowKey()));
    const accepted = await missionOf(d, id);
    expect(missionCommands(perms(DISPATCHER), accepted, null, null)).toEqual(['cancel']);
    expect(code(await d.run({ kind: 'reassign', missionId: id, version: accepted.version, shiftId }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');
  });

  it('depart is a crew act after acceptance; the vehicle goes ON_MISSION; cancellation is then not offered', async () => {
    const { backend, shiftId, as } = await setup();
    const id = await driveMission(backend, shiftId, 'ACCEPTED');
    const m = await missionOf(as(DRIVER), id);
    const role = await roleOf(backend, DRIVER, m);
    expect(missionCommands(perms(DRIVER), m, await transportOf(as(DRIVER), id), role)).toEqual(['depart']);
    ok(await as(DRIVER).run({ kind: 'depart', missionId: id, version: m.version }, flowKey()));
    expect(vehicleAvailability(backend)).toBe('ON_MISSION');
    const departed = await missionOf(as(DISPATCHER), id);
    expect(departed.status).toBe('EN_ROUTE_TO_SCENE');
    expect(missionCommands(perms(DISPATCHER), departed, null, null)).toEqual([]);
    expect(code(await as(DISPATCHER).run({ kind: 'cancel', missionId: id, version: departed.version, reason: 'DISPATCH_WITHDRAWN' }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');
  });
});

describe('D — transport and sender handover up to completion (receiving acceptance = MOCK backend state)', () => {
  it('arrival, submission and acceptance are separate facts; completion only after the server-confirmed transfer', async () => {
    const { backend, shiftId, as } = await setup();
    const id = await driveMission(backend, shiftId, 'AT_HOSPITAL');
    const lead = as(LEAD);
    let tr = await transportOf(lead, id);
    expect(tr).toMatchObject({ status: 'AT_HOSPITAL', custody: 'IN_AMBULANCE_CUSTODY', transferredAt: null, destination: { receivingHospitalId: EM.receiving, arrived: true } });
    expect(completionAllowed(tr)).toBe(false);
    expect(unresolvedItems(tr)).toEqual(['patientInCustody', 'vehicleHeld', 'notTransferred']);
    const role = await roleOf(backend, LEAD, await missionOf(lead, id));
    expect(handoverCommands(perms(LEAD), tr, null, role)).toEqual(['prepare']);
    ok(await lead.run({ kind: 'prepareHandover', missionId: id, version: tr.version }, flowKey()));
    let h = ok(await lead.handover(id)).handover!;
    expect(handoverStage(h)).toBe('prepared');
    tr = await transportOf(lead, id);
    ok(await lead.run({ kind: 'submitHandover', missionId: id, version: tr.version, handoverId: h.handoverId }, flowKey()));
    h = ok(await lead.handover(id)).handover!;
    tr = await transportOf(lead, id);
    // Submitted is NOT transferred: custody stays with the crew; completion is not offered.
    expect(handoverStage(h)).toBe('submitted');
    expect(tr).toMatchObject({ status: 'HANDOVER_PENDING', custody: 'IN_AMBULANCE_CUSTODY', transferredAt: null });
    expect(missionCommands(perms(LEAD), await missionOf(lead, id), tr, role)).not.toContain('complete');
    expect(code(await lead.run({ kind: 'complete', missionId: id, version: tr.version }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');
    // MOCK receiving acceptance of the exact current version (P16.07-D operation, modelled as backend state).
    backend.receiving.acceptHandover(id, h.receivingRevision!.handoverVersion);
    tr = await transportOf(lead, id);
    expect(tr.custody).toBe('TRANSFERRED');
    expect(tr.transferredAt).not.toBeNull();
    expect(handoverStage(ok(await lead.handover(id)).handover)).toBe('transferred');
    expect(completionAllowed(tr)).toBe(true);
    expect(missionCommands(perms(LEAD), await missionOf(lead, id), tr, role)).toContain('complete');
    ok(await lead.run({ kind: 'complete', missionId: id, version: tr.version }, flowKey()));
    const done = await transportOf(lead, id);
    expect(done.status).toBe('COMPLETED');
    expect(done.allocation!.endedAt).not.toBeNull();
    // The timeline is a history read (dispatch owner); the crew has no history code.
    const events = (await collectAllPages(as(DISPATCHER).transportEventsPage(id), { getKey: (e) => e.eventId, signal: signal() })).items.map((e) => e.eventType);
    expect(events.slice(0, 3)).toEqual(['ambulance.mission.completed', 'emergency.responsibility.transferred', 'ambulance.mission.handover_pending']);
  });

  it('the destination must be an active receiving hospital; a reselection drops the earlier estimate', async () => {
    const { backend, shiftId, as } = await setup();
    const id = await driveMission(backend, shiftId, 'PICKED_UP');
    const lead = as(LEAD);
    let v = (await missionOf(lead, id)).version;
    expect(code(await lead.run({ kind: 'selectDestination', missionId: id, version: v, receivingHospitalId: EM.receivingInactive }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');
    ok(await lead.run({ kind: 'selectDestination', missionId: id, version: v, receivingHospitalId: EM.receiving }, flowKey()));
    v = (await missionOf(lead, id)).version;
    ok(await lead.run({ kind: 'startTransport', missionId: id, version: v }, flowKey()));
    let tr = await transportOf(lead, id);
    const first = tr.destination!.destinationSelectionId;
    ok(await lead.run({ kind: 'setEstimate', missionId: id, version: tr.version, destinationSelectionId: first, arrivalEstimate: new Date(backend.now() + 900_000).toISOString(), uncertaintySeconds: 300 }, flowKey()));
    tr = await transportOf(lead, id);
    expect(tr.destination!.etaStatus).toBe('CURRENT');
    ok(await lead.run({ kind: 'selectDestination', missionId: id, version: tr.version, receivingHospitalId: EM.h1 }, flowKey()));
    tr = await transportOf(lead, id);
    expect(tr.destination).toMatchObject({ receivingHospitalId: EM.h1, arrived: false, etaStatus: 'UNAVAILABLE', arrivalEstimate: null, estimatedAt: null });
    expect(tr.destination!.destinationSelectionId).not.toBe(first);
    // The superseded selection can no longer be used for arrival.
    expect(code(await lead.run({ kind: 'arriveDestination', missionId: id, version: tr.version, destinationSelectionId: first }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');
  });
});

describe('E — scene, position and trajectory (GPS never confirms arrival)', () => {
  it('a published position changes no status, arrival or custody; the server says missing / current / stale', async () => {
    const { backend, shiftId, as } = await setup();
    const id = await driveMission(backend, shiftId, 'EN_ROUTE_TO_SCENE');
    const driver = as(DRIVER);
    expect(ok(await driver.position(id)).position).toBeNull();
    const before = await missionOf(driver, id);
    const measuredAt = new Date(backend.now() - 5_000).toISOString();
    ok(await driver.run({ kind: 'publishPosition', missionId: id, latitude: 10.5, longitude: 20.25, accuracyMeters: 12.5, measuredAt }, flowKey()));
    const after = await missionOf(driver, id);
    expect(after.status).toBe('EN_ROUTE_TO_SCENE');
    // Publication is not a versioned mission command: the mission version is unchanged.
    expect(after.version).toBe(before.version);
    const p = ok(await driver.position(id)).position!;
    expect(p).toMatchObject({ latitude: 10.5, longitude: 20.25, accuracyMeters: 12.5, measuredAt, stale: false, source: 'CREW_DEVICE' });
    expect(Date.parse(p.receivedAt)).toBeGreaterThanOrEqual(Date.parse(p.measuredAt));
    backend.advance(10 * 60_000);
    expect(ok(await driver.position(id)).position!.stale).toBe(true);
    // A future measurement and an out-of-range accuracy are refused.
    expect(code(await driver.run({ kind: 'publishPosition', missionId: id, latitude: 1, longitude: 1, accuracyMeters: 0, measuredAt }, flowKey()))).toBe('REQUEST_VALIDATION_FAILED');
    expect(code(await driver.run({ kind: 'publishPosition', missionId: id, latitude: 1, longitude: 1, accuracyMeters: 5, measuredAt: new Date(backend.now() + 3_600_000).toISOString() }, flowKey()))).toBe('REQUEST_VALIDATION_FAILED');
    // Arrival at the scene is only the explicit act.
    expect(ok(await driver.scene(id)).scene).toBeNull();
    ok(await driver.run({ kind: 'arriveScene', missionId: id, version: after.version }, flowKey()));
    expect((await missionOf(driver, id)).status).toBe('AT_SCENE');
  });

  it('the effective position is the latest MEASUREMENT, not the latest receipt; the trajectory keeps the server order inside the exact window', async () => {
    const { backend, shiftId, as } = await setup();
    const id = await driveMission(backend, shiftId, 'EN_ROUTE_TO_SCENE');
    const driver = as(DRIVER);
    const t = (s: number) => new Date(backend.now() - s * 1000).toISOString();
    for (const [lat, ago] of [[1, 30], [3, 10], [2, 20]] as const) ok(await driver.run({ kind: 'publishPosition', missionId: id, latitude: lat, longitude: 1, accuracyMeters: 5, measuredAt: t(ago) }, flowKey()));
    expect(ok(await driver.position(id)).position!.latitude).toBe(3);
    const anchor = ok(await driver.position(id)).position!.measuredAt;
    const window = trajectoryWindow(anchor, backend.now(), 15);
    const all = await collectAllPages(driver.trajectoryPage(id, window), { getKey: (o) => o.observationId, signal: signal() });
    // P16.08 reconciliation replacement of `.toEqual([1, 2, 3])` (ascending): ATH:50 "rend zbritës sipas `measured_at`,
    // `received_at` dhe UUID" — newest measurement first; the anchored client window includes the anchor itself.
    expect(all.items.map((o) => o.latitude)).toEqual([3, 2, 1]);
    const sent = backend.calls.filter((c) => c.path.endsWith('/trajectory'));
    expect(sent.length).toBeGreaterThan(0);
    for (const c of sent) {
      expect(c.query.get('from')).toBe(window.from);
      expect(c.query.get('to')).toBe(window.to);
      expect([...c.query.keys()].sort()).toEqual(['from', 'limit', 'to']);
    }
    // A narrower window returns only what was measured inside it.
    // P16.08 reconciliation replacement of `{ from: t(15), to: anchor }` → `[3]`: ATH:50 "Trajektorja përdor `[from, to)`" —
    // `to` is exclusive, so a window ending AT the anchor excludes it and one ending just after includes it.
    const narrow = await collectAllPages(driver.trajectoryPage(id, { from: t(15), to: window.to }), { getKey: (o) => o.observationId, signal: signal() });
    expect(narrow.items.map((o) => o.latitude)).toEqual([3]);
    const upToAnchor = await collectAllPages(driver.trajectoryPage(id, { from: t(15), to: anchor }), { getKey: (o) => o.observationId, signal: signal() });
    expect(upToAnchor.items).toEqual([]);
    // `from` is inclusive: a window starting exactly at the 20 s measurement includes it.
    const second = all.items.find((o) => o.latitude === 2)!.measuredAt;
    const fromInclusive = await collectAllPages(driver.trajectoryPage(id, { from: second, to: window.to }), { getKey: (o) => o.observationId, signal: signal() });
    expect(fromInclusive.items.map((o) => o.latitude)).toEqual([3, 2]);
    // A reversed or unbounded window is refused by the server.
    expect(await driver.trajectoryPage(id, { from: anchor, to: t(60) })({ cursor: null, limit: 10 }).catch((e: ApiPageError) => e.failure.error.code)).toBe('REQUEST_VALIDATION_FAILED');
  });

  it('scene evidence: a coordinate pair or an address; accuracy needs both coordinates', async () => {
    const { backend, shiftId, as } = await setup();
    const id = await driveMission(backend, shiftId, 'EN_ROUTE_TO_SCENE');
    const lead = as(LEAD);
    const v = (await missionOf(lead, id)).version;
    const base = { kind: 'recordScene', missionId: id, version: v, source: 'CREW_REPORT' } as const;
    expect(code(await lead.run({ ...base, latitude: null, longitude: null, accuracyMeters: 5, address: 'Synthetic street 1' }, flowKey()))).toBe('REQUEST_VALIDATION_FAILED');
    expect(code(await lead.run({ ...base, latitude: null, longitude: null, accuracyMeters: null, address: null }, flowKey()))).toBe('REQUEST_VALIDATION_FAILED');
    ok(await lead.run({ ...base, latitude: null, longitude: null, accuracyMeters: null, address: 'Synthetic street 1' }, flowKey()));
    expect(ok(await lead.scene(id)).scene).toMatchObject({ address: 'Synthetic street 1', latitude: null, source: 'CREW_REPORT' });
    expect((await missionOf(lead, id)).status).toBe('EN_ROUTE_TO_SCENE');
  });
});

describe('I — ETA, pre-arrival and nearby (partial: sender side)', () => {
  it('the estimate carries its source, time and uncertainty; it turns stale; declarations never confirm arrival', async () => {
    const { backend, shiftId, as } = await setup();
    const id = await driveMission(backend, shiftId, 'TRANSPORTING');
    const driver = as(DRIVER);
    let tr = await transportOf(driver, id);
    const sel = tr.destination!.destinationSelectionId;
    expect(tr.destination!.etaStatus).toBe('UNAVAILABLE');
    const eta = new Date(backend.now() + 20 * 60_000).toISOString();
    ok(await driver.run({ kind: 'setEstimate', missionId: id, version: tr.version, destinationSelectionId: sel, arrivalEstimate: eta, uncertaintySeconds: null }, flowKey()));
    tr = await transportOf(driver, id);
    expect(tr.destination).toMatchObject({ etaStatus: 'CURRENT', arrivalEstimate: eta, estimateSource: 'CREW_ESTIMATE', uncertaintySeconds: null });
    // P16.08 reconciliation replacement of the DRIVER's successful pre-arrival / nearby declarations: ATH:33
    // (POST …/prearrival) "Udhëheqësi, destinacioni aktual …" — the driver is refused (403) and not offered it;
    // the crew LEAD declares. The driver keeps the ETA (above).
    const lead = as(LEAD);
    for (const declaration of ['PRE_ARRIVAL', 'NEARBY'] as const) {
      expect(code(await driver.run({ kind: 'prearrival', missionId: id, version: (await transportOf(driver, id)).version, destinationSelectionId: sel, declaration }, flowKey()))).toBe('PERMISSION_DENIED');
      ok(await lead.run({ kind: 'prearrival', missionId: id, version: (await transportOf(lead, id)).version, destinationSelectionId: sel, declaration }, flowKey()));
    }
    const m = await missionOf(driver, id);
    expect(transportCommands(perms(DRIVER), await transportOf(driver, id), await roleOf(backend, DRIVER, m))).not.toContain('prearrival');
    expect(transportCommands(perms(LEAD), await transportOf(lead, id), await roleOf(backend, LEAD, m))).toContain('prearrival');
    tr = await transportOf(driver, id);
    expect(tr.status).toBe('TRANSPORTING');
    expect(tr.destination!.arrived).toBe(false);
    backend.advance(30 * 60_000);
    expect((await transportOf(driver, id)).destination!.etaStatus).toBe('STALE');
  });
});

describe('J — encounter, pickup and append-only evidence (partial)', () => {
  it('an authorized patient or an explicitly unverified identity; a driver cannot register; a foreign patient is not found', async () => {
    const { backend, shiftId, as } = await setup();
    const id = await driveMission(backend, shiftId, 'AT_SCENE');
    const v = (await missionOf(as(LEAD), id)).version;
    expect(clinicalCommands(perms(DRIVER), 'AT_SCENE', false, { duty: 'DRIVER' })).toEqual([]);
    expect(code(await as(DRIVER).run({ kind: 'registerEncounter', missionId: id, version: v, patientId: null }, flowKey()))).toBe('PERMISSION_DENIED');
    expect(code(await as(LEAD).run({ kind: 'registerEncounter', missionId: id, version: v, patientId: EM.patientH2 }, flowKey()))).toBe('RESOURCE_NOT_FOUND');
    ok(await as(LEAD).run({ kind: 'registerEncounter', missionId: id, version: v, patientId: null }, flowKey()));
    const e = ok(await as(LEAD).encounter(id)).encounter!;
    expect(e.patientId).toMatch(/^5e700000-/);
    expect(e.patientId).not.toBe(EM.patient1);
    // The driver never reads the clinical encounter.
    expect(code(await as(DRIVER).encounter(id))).toBe('PERMISSION_DENIED');
    const tr = await transportOf(as(LEAD), id);
    expect(tr.custody).toBe('ASSOCIATED');
    expect(unresolvedItems(tr)).toContain('patientAssociated');
  });

  it('pickup is custody, not clinical transfer; evidence corrections are appended, never overwritten', async () => {
    const { backend, shiftId, as } = await setup();
    const id = await driveMission(backend, shiftId, 'PATIENT_ENCOUNTER');
    const lead = as(LEAD);
    ok(await lead.run({ kind: 'pickUp', missionId: id, version: (await missionOf(lead, id)).version }, flowKey()));
    const tr = await transportOf(lead, id);
    expect(tr).toMatchObject({ custody: 'IN_AMBULANCE_CUSTODY', transferredAt: null });
    const at = new Date(backend.now() - 120_000).toISOString();
    const rec = async (supersedesId: string | null, retracted = false) =>
      ok(await lead.run({ kind: 'recordEvidence', missionId: id, version: (await missionOf(lead, id)).version, evidence: 'ASSESSMENT', occurredAt: at, supersedesId, retracted }, flowKey())).id;
    const first = await rec(null);
    const correction = await rec(first);
    // A superseded row cannot be corrected again; a retraction needs a target.
    expect(code(await lead.run({ kind: 'recordEvidence', missionId: id, version: (await missionOf(lead, id)).version, evidence: 'ASSESSMENT', occurredAt: at, supersedesId: first, retracted: false }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await lead.run({ kind: 'recordEvidence', missionId: id, version: (await missionOf(lead, id)).version, evidence: 'ASSESSMENT', occurredAt: at, supersedesId: null, retracted: true }, flowKey()))).toBe('REQUEST_VALIDATION_FAILED');
    const retraction = await rec(correction, true);
    // An intervention is its own kind: it cannot supersede an assessment row.
    const v = (await missionOf(lead, id)).version;
    expect(code(await lead.run({ kind: 'recordEvidence', missionId: id, version: v, evidence: 'INTERVENTION', occurredAt: at, supersedesId: retraction, retracted: false }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');
    const intervention = ok(await lead.run({ kind: 'recordEvidence', missionId: id, version: v, evidence: 'INTERVENTION', occurredAt: at, supersedesId: null, retracted: false }, flowKey())).id;
    const rows = (await collectAllPages(lead.evidencePage(id), { getKey: (r) => r.evidenceId, signal: signal() })).items;
    expect(rows.map((r) => [r.evidenceId, r.supersedesId, r.retracted, r.effective])).toEqual([
      [first, null, false, false],
      [correction, first, false, false],
      [retraction, correction, true, true],
      [intervention, null, false, true],
    ]);
    expect(rows.every((r) => r.authorStaffId === EM.clinician1)).toBe(true);
  });
});

describe('L — versioned handover: revalidation, clarification, 409 without resubmission (partial)', () => {
  it('a submission for a stale prepared record is refused BEFORE sending; nothing is resubmitted', async () => {
    const { backend, shiftId, as } = await setup();
    const id = await driveMission(backend, shiftId, 'AT_HOSPITAL');
    const lead = as(LEAD);
    ok(await lead.run({ kind: 'prepareHandover', missionId: id, version: (await missionOf(lead, id)).version }, flowKey()));
    const reviewed = ok(await lead.handover(id)).handover!;
    const reviewedVersion = (await transportOf(lead, id)).version;
    // Someone prepares again meanwhile: the reviewed record is superseded.
    ok(await lead.run({ kind: 'prepareHandover', missionId: id, version: reviewedVersion }, flowKey()));
    backend.calls.length = 0;
    const r = await lead.run({ kind: 'submitHandover', missionId: id, version: reviewedVersion, handoverId: reviewed.handoverId }, flowKey());
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error.code).toBe('EXPECTED_VERSION_CONFLICT');
    expect(!r.ok && r.outcomeUnknown).toBe(false);
    // Only the two revalidation reads were made; no submission was sent.
    expect(backend.calls.map((c) => c.method)).toEqual(['GET', 'GET']);
    expect(handoverStage(ok(await lead.handover(id)).handover)).toBe('prepared');
  });

  it('a clarification answers the exact receiving revision; a changed revision is refused locally and by the server', async () => {
    const { backend, shiftId, as } = await setup();
    const id = await driveMission(backend, shiftId, 'HANDOVER_PENDING');
    const lead = as(LEAD);
    backend.receiving.requestClarification(id);
    const h = ok(await lead.handover(id)).handover!;
    expect(handoverStage(h)).toBe('clarificationRequired');
    const role = await roleOf(backend, LEAD, await missionOf(lead, id));
    expect(handoverCommands(perms(LEAD), await transportOf(lead, id), h, role)).toEqual(['clarify']);
    const rev = h.receivingRevision!;
    // The receiving side asks again: the revision the user saw is stale.
    backend.receiving.requestClarification(id);
    backend.calls.length = 0;
    const stale = await lead.run({ kind: 'clarifyHandover', missionId: id, handoverVersion: rev.handoverVersion, incomingVersion: rev.incomingVersion, answer: 'EVIDENCE_REVIEWED' }, flowKey());
    expect(!stale.ok && stale.error.code).toBe('EXPECTED_VERSION_CONFLICT');
    expect(backend.calls.map((c) => c.method)).toEqual(['GET']);
    // The server enforces the same rule on its own (no revalidation in between).
    const raw = backend.route({
      method: 'POST',
      path: OPERATIONS.clarifyAmbulanceTransportHandover.path.replace('{missionId}', id),
      query: new URLSearchParams(),
      headers: { 'X-Hospital-Id': EM.h1, 'Idempotency-Key': flowKey() },
      body: { handoverVersion: rev.handoverVersion, incomingVersion: rev.incomingVersion, answer: 'EVIDENCE_REVIEWED' },
    });
    expect(raw !== 'network' && raw.status).toBe(409);
    const fresh = ok(await lead.handover(id)).handover!.receivingRevision!;
    ok(await lead.run({ kind: 'clarifyHandover', missionId: id, handoverVersion: fresh.handoverVersion, incomingVersion: fresh.incomingVersion, answer: 'UNABLE_TO_CLARIFY' }, flowKey()));
    const after = ok(await lead.handover(id)).handover!;
    expect(after.clarificationRequired).toBe(false);
    expect(after.receivingRevision!.handoverVersion).toBe(fresh.handoverVersion + 1);
    const revisions = (await collectAllPages(lead.handoverRevisionsPage(id), { getKey: (x) => String(x.handoverVersion), signal: signal() })).items;
    expect(revisions.map((x) => [x.handoverVersion, x.answer])).toEqual([
      [1, null],
      [2, 'UNABLE_TO_CLARIFY'],
    ]);
  });
});

describe('M — completion is not recovery (mission side)', () => {
  it('completion is refused with an open support request and leaves the vehicle in RECOVERY_REQUIRED', async () => {
    const { backend, shiftId, as } = await setup();
    const id = await driveMission(backend, shiftId, 'TRANSFERRED');
    const lead = as(LEAD);
    const supportId = ok(await lead.run({ kind: 'requestSupport', missionId: id, version: (await missionOf(lead, id)).version, support: 'EQUIPMENT' }, flowKey())).id;
    let tr = await transportOf(lead, id);
    expect(tr.openSupportRequests).toBe(1);
    expect(completionAllowed(tr)).toBe(false);
    expect(code(await lead.run({ kind: 'complete', missionId: id, version: tr.version }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');
    ok(await lead.run({ kind: 'withdrawSupport', supportRequestId: supportId, version: tr.version }, flowKey()));
    tr = await transportOf(lead, id);
    expect(completionAllowed(tr)).toBe(true);
    ok(await lead.run({ kind: 'complete', missionId: id, version: tr.version }, flowKey()));
    expect(vehicleAvailability(backend)).toBe('RECOVERY_REQUIRED');
    expect(transportCommands(perms(LEAD), await transportOf(lead, id), await roleOf(backend, LEAD, await missionOf(lead, id)))).toEqual([]);
  });
});

describe('N — cancellation and no-transport keep unresolved items visible', () => {
  // P16.08 reconciliation replacement of "a cancelled mission keeps its open support request listed as unresolved"
  // (cancellation SUCCEEDED with open support): DSP:69 "lifecycle-in native të Ambulance, i cili mbron … mbështetjen e
  // pazgjidhur" and FCM:50 (standalone cancel → native `advance_mission('CANCELLED')`). The open request stays listed as
  // the blocking obligation, the server refuses with 409, nothing changes, and only after it is withdrawn may the
  // mission be cancelled (then nothing stays unresolved).
  it('an open support request blocks the cancellation; it stays listed as unresolved until withdrawn', async () => {
    const { backend, shiftId, as } = await setup();
    const id = await driveMission(backend, shiftId, 'ACCEPTED');
    const lead = as(LEAD);
    const supportId = ok(await lead.run({ kind: 'requestSupport', missionId: id, version: (await missionOf(lead, id)).version, support: 'AMBULANCE' }, flowKey())).id;
    const d = as(DISPATCHER);
    let tr = await transportOf(d, id);
    expect(missionCommands(perms(DISPATCHER), await missionOf(d, id), tr, null)).not.toContain('cancel');
    expect(unresolvedItems(tr)).toEqual(['openSupport', 'vehicleHeld']);
    expect(code(await d.run({ kind: 'cancel', missionId: id, version: (await missionOf(d, id)).version, reason: 'DISPATCH_WITHDRAWN' }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');
    tr = await transportOf(d, id);
    expect(tr).toMatchObject({ status: 'ACCEPTED', openSupportRequests: 1 });
    expect(vehicleAvailability(backend)).toBe('RESERVED');
    ok(await lead.run({ kind: 'withdrawSupport', supportRequestId: supportId, version: tr.version }, flowKey()));
    tr = await transportOf(d, id);
    expect(missionCommands(perms(DISPATCHER), await missionOf(d, id), tr, null)).toContain('cancel');
    ok(await d.run({ kind: 'cancel', missionId: id, version: (await missionOf(d, id)).version, reason: 'DISPATCH_WITHDRAWN' }, flowKey()));
    tr = await transportOf(d, id);
    expect(tr).toMatchObject({ status: 'CANCELLED', openSupportRequests: 0 });
    expect(unresolvedItems(tr)).toEqual([]);
    expect(vehicleAvailability(backend)).toBe('AVAILABLE');
  });

  it('no-transport only without a patient; afterwards nothing is held and the vehicle needs recovery', async () => {
    const { backend, shiftId, as } = await setup();
    const withPatient = await driveMission(backend, shiftId, 'PATIENT_ENCOUNTER', { patientId: null });
    const lead = as(LEAD);
    const m = await missionOf(lead, withPatient);
    expect(missionCommands(perms(LEAD), m, await transportOf(lead, withPatient), await roleOf(backend, LEAD, m))).not.toContain('noTransport');
    expect(code(await lead.run({ kind: 'noTransport', missionId: withPatient, version: m.version }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');

    const fresh = createEmergencyBackend({ actor: DISPATCHER });
    const s = await readyMissionShift(fresh);
    const id = await driveMission(fresh, s.shiftId, 'AT_SCENE');
    const l = missionApiAs(fresh, LEAD);
    const at = await missionOf(l, id);
    expect(missionCommands(perms(LEAD), at, await transportOf(l, id), await roleOf(fresh, LEAD, at))).toContain('noTransport');
    ok(await l.run({ kind: 'noTransport', missionId: id, version: at.version }, flowKey()));
    const tr = await transportOf(l, id);
    expect(tr).toMatchObject({ status: 'NO_TRANSPORT', custody: 'NONE' });
    expect(unresolvedItems(tr)).toEqual([]);
    expect((await missionOf(l, id)).reason).toBe('NO_PATIENT_ASSUMED');
    expect(vehicleAvailability(fresh)).toBe('RECOVERY_REQUIRED');
  });
});

describe('O — authorization and hospital isolation on all 37 operations', () => {
  const probe = (op: OperationId): SyntheticRequest => ({
    method: OPERATIONS[op].method,
    path: OPERATIONS[op].path.replace(/\{\w+\}/g, EM.vehicle1),
    query: new URLSearchParams(op === 'listAmbulanceMissionTrajectory' ? { from: '2027-03-27T21:00:00.000Z', to: '2027-03-27T22:00:00.000Z' } : {}),
    headers: { 'X-Hospital-Id': EM.h1, 'Idempotency-Key': flowKey() },
    body: OPERATIONS[op].hasRequestBody ? {} : undefined,
  });
  const ACTORS = { dispatcher: DISPATCHER, lead: LEAD, driver: DRIVER, fleet: FLEET };

  it.each(Object.keys(ACTORS) as (keyof typeof ACTORS)[])('client presentation and server authorization agree for %s on all 37 operations', (name) => {
    const backend = createEmergencyBackend({ actor: ACTORS[name] });
    const ops = Object.values(AMBULANCE_B_OPERATIONS);
    expect(ops).toHaveLength(37);
    for (const op of ops) {
      const reply = backend.route(probe(op));
      const denied = reply !== 'network' && reply.status === 403;
      expect({ op, offered: canPresentOperation(perms(ACTORS[name]), op) }).toEqual({ op, offered: !denied });
    }
    expect(backend.unimplemented).toEqual([]);
  });

  it('another hospital is refused and a foreign mission identifier is not found', async () => {
    const { backend, shiftId, as } = await setup();
    const id = await driveMission(backend, shiftId, 'ASSIGNED');
    expect(code(await as(DISPATCHER, EM.h2).mission(id))).toBe('HOSPITAL_ACCESS_DENIED');
    const twoHospitals: EmActor = { name: 'two', codes: { [EM.h1]: EM_CODES.missionDispatcher, [EM.h2]: EM_CODES.missionDispatcher } };
    expect(code(await as(twoHospitals, EM.h2).mission(id))).toBe('RESOURCE_NOT_FOUND');
    expect(code(await as(twoHospitals, EM.h2).transport(id))).toBe('RESOURCE_NOT_FOUND');
    const page = await as(twoHospitals, EM.h2).missionsPage({ current: null, status: null })({ cursor: null, limit: 100 });
    expect(page.items).toEqual([]);
  });
});

describe('P — idempotency, stale versions and unknown outcomes', () => {
  it('a lost acceptance is read back and replayed with the SAME key: applied once', async () => {
    const { backend, shiftId, as } = await setup();
    const id = await driveMission(backend, shiftId, 'ASSIGNED');
    const lead = as(LEAD);
    const m = await missionOf(lead, id);
    const k = flowKey();
    backend.loseResponse((r) => r.path.endsWith('/accept'));
    const lost = await lead.run({ kind: 'accept', missionId: id, version: m.version }, k);
    expect(!lost.ok && lost.outcomeUnknown).toBe(true);
    const read = await missionOf(lead, id);
    expect(read.status).toBe('ACCEPTED');
    ok(await lead.run({ kind: 'accept', missionId: id, version: m.version }, k));
    expect((await missionOf(lead, id)).version).toBe(read.version);
    expect(backend.state.missions.get(id)!.history.filter((e) => e.eventType === 'ambulance.mission.accepted')).toHaveLength(1);
    expect(code(await lead.run({ kind: 'decline', missionId: id, version: m.version, reason: 'CREW_UNAVAILABLE' }, k))).not.toBe('OK');
  });

  it('a stale mission version is refused and changes nothing', async () => {
    const { backend, shiftId, as } = await setup();
    const id = await driveMission(backend, shiftId, 'ACCEPTED');
    const lead = as(LEAD);
    const m = await missionOf(lead, id);
    expect(code(await lead.run({ kind: 'depart', missionId: id, version: m.version - 1 }, flowKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    expect(await missionOf(lead, id)).toEqual(m);
  });

  it('every mission command carries X-Hospital-Id and an Idempotency-Key; reads carry none', async () => {
    const { backend, shiftId } = await setup();
    backend.calls.length = 0;
    await driveMission(backend, shiftId, 'COMPLETED');
    expect(backend.calls.length).toBeGreaterThan(20);
    for (const c of backend.calls) {
      expect(c.headers['X-Hospital-Id']).toBe(EM.h1);
      if (c.method === 'POST') expect(c.headers['Idempotency-Key']).toMatch(/^5e700000-/);
      else expect(c.headers['Idempotency-Key']).toBeUndefined();
    }
    expect(backend.unimplemented).toEqual([]);
  });
});

describe('Q — pagination beyond 100 missions; a stale answer for another mission is discarded', () => {
  it('traverses 130 missions with opaque cursors; the current / history filters partition them', async () => {
    const { shiftId, as } = await setup();
    const d = as(DISPATCHER);
    for (let i = 0; i < 130; i += 1) {
      const id = ok(await d.run({ kind: 'createMission', shiftId, reference: `MSN-Q${i}` }, flowKey())).id;
      if (i < 129) ok(await d.run({ kind: 'cancel', missionId: id, version: (await missionOf(d, id)).version, reason: 'RESOURCE_UNAVAILABLE' }, flowKey()));
    }
    const all = await collectAllPages(d.missionsPage({ current: null, status: null }), { getKey: (m) => m.missionId, signal: signal(), limit: 100 });
    expect(all).toMatchObject({ truncated: false, pages: 2 });
    expect(new Set(all.items.map((m) => m.missionId)).size).toBe(130);
    const current = await collectAllPages(d.missionsPage({ current: 'true', status: null }), { getKey: (m) => m.missionId, signal: signal() });
    const history = await collectAllPages(d.missionsPage({ current: 'false', status: null }), { getKey: (m) => m.missionId, signal: signal() });
    expect(current.items.map((m) => m.reference)).toEqual(['MSN-Q129']);
    expect(history.items).toHaveLength(129);
    expect(history.items.every((m) => m.closedAt !== null)).toBe(true);
    const first = await d.missionsPage({ current: null, status: null })({ cursor: null, limit: 100 });
    expect(await d.missionsPage({ current: 'false', status: null })({ cursor: first.nextCursor, limit: 100 }).catch((e: ApiPageError) => e.failure.error.code)).toBe('CURSOR_INVALID');
    // The crew lead (no history code) sees the missions of its CURRENT crew only; another crew sees none.
    const crewView = await collectAllPages(as(LEAD).missionsPage({ current: 'true', status: null }), { getKey: (m) => m.missionId, signal: signal() });
    expect(crewView.items.map((m) => m.reference)).toEqual(['MSN-Q129']);
    expect((await as(OTHER_CLINICIAN).missionsPage({ current: null, status: null })({ cursor: null, limit: 100 })).items).toEqual([]);
  });

  it('switching missions never shows the late answer of the previous one', async () => {
    const pending = new Map<string, (r: ApiResult<string>) => void>();
    const load = (key: string) => () => new Promise<ApiResult<string>>((resolve) => pending.set(key, resolve));
    const okResult = (data: string): ApiResult<string> => ({ ok: true, data, status: 200, requestId: null }) as unknown as ApiResult<string>;
    const hook = await renderHook(({ id }: { id: string }) => useApiResource(`amb-mission|${id}`, load(id)), { initialProps: { id: 'A' } });
    await act(async () => {
      await hook.rerender({ id: 'B' });
    });
    expect(hook.result.current.status).toBe('loading');
    await act(async () => {
      pending.get('B')!(okResult('mission B'));
      await Promise.resolve();
    });
    expect(hook.result.current).toMatchObject({ status: 'ready', data: 'mission B' });
    await act(async () => {
      pending.get('A')!(okResult('mission A (late)'));
      await Promise.resolve();
    });
    expect(hook.result.current).toMatchObject({ status: 'ready', data: 'mission B' });
  });
});

describe('P16.08 — lead-only crew acts and location rules (reconciled with the backend narrative)', () => {
  /** CLN-02 as a NON-lead clinician of the SAME crew, with every crew code. */
  const MEMBER: EmActor = { name: 'non-lead-clinician', codes: { [EM.h1]: EM_CODES.missionCrew }, staffId: EM.clinician2 };
  /** DRV-01 holding every crew code (so the refusal is the lead rule, not a missing code). */
  const DRIVER_ALL: EmActor = { name: 'driver-all-codes', codes: { [EM.h1]: EM_CODES.missionCrew }, staffId: EM.driver1 };

  async function setupWithMember() {
    const backend = createEmergencyBackend({ actor: DISPATCHER });
    const { shiftId } = await readyMissionShift(backend, { clinicianId: EM.clinician2 });
    return { backend, shiftId, as: (a: EmActor) => missionApiAs(backend, a) };
  }

  // ATH:28, 30, 33, 38–41: pickup, destination, pre-arrival, handover prepare / submit / clarify and completion — "Udhëheqësi".
  it('a non-lead crew member is refused (403) and not offered the lead acts; start transport, ETA and arrival stay crew acts', async () => {
    const { backend, shiftId, as } = await setupWithMember();
    const id = await driveMission(backend, shiftId, 'PATIENT_ENCOUNTER');
    const lead = as(LEAD);
    const member = as(MEMBER);
    const driver = as(DRIVER_ALL);
    const v = async () => (await missionOf(lead, id)).version;
    const m = await missionOf(lead, id);
    const memberRole = await roleOf(backend, MEMBER, m);
    expect(memberRole).toEqual({ duty: 'CLINICIAN', lead: false });
    expect(clinicalCommands(perms(MEMBER), m.status, true, memberRole)).not.toContain('pickUp');
    // Pickup.
    for (const api of [member, driver]) expect(code(await api.run({ kind: 'pickUp', missionId: id, version: await v() }, flowKey()))).toBe('PERMISSION_DENIED');
    ok(await lead.run({ kind: 'pickUp', missionId: id, version: await v() }, flowKey()));
    // Destination.
    expect(transportCommands(perms(MEMBER), await transportOf(member, id), memberRole)).not.toContain('selectDestination');
    for (const api of [member, driver]) expect(code(await api.run({ kind: 'selectDestination', missionId: id, version: await v(), receivingHospitalId: EM.receiving }, flowKey()))).toBe('PERMISSION_DENIED');
    ok(await lead.run({ kind: 'selectDestination', missionId: id, version: await v(), receivingHospitalId: EM.receiving }, flowKey()));
    // Start transport and the ETA are NOT lead-only.
    ok(await member.run({ kind: 'startTransport', missionId: id, version: await v() }, flowKey()));
    const sel = (await transportOf(lead, id)).destination!.destinationSelectionId;
    ok(await driver.run({ kind: 'setEstimate', missionId: id, version: await v(), destinationSelectionId: sel, arrivalEstimate: new Date(backend.now() + 600_000).toISOString(), uncertaintySeconds: 60 }, flowKey()));
    // Pre-arrival.
    for (const api of [member, driver]) expect(code(await api.run({ kind: 'prearrival', missionId: id, version: await v(), destinationSelectionId: sel, declaration: 'PRE_ARRIVAL' }, flowKey()))).toBe('PERMISSION_DENIED');
    ok(await lead.run({ kind: 'prearrival', missionId: id, version: await v(), destinationSelectionId: sel, declaration: 'PRE_ARRIVAL' }, flowKey()));
    // Arrival is NOT lead-only.
    ok(await member.run({ kind: 'arriveDestination', missionId: id, version: await v(), destinationSelectionId: sel }, flowKey()));
    // Handover prepare / submit.
    const arrivedTr = await transportOf(member, id);
    expect(handoverCommands(perms(MEMBER), arrivedTr, null, memberRole)).toEqual([]);
    expect(handoverCommands(perms(LEAD), arrivedTr, null, await roleOf(backend, LEAD, m))).toEqual(['prepare']);
    expect(code(await member.run({ kind: 'prepareHandover', missionId: id, version: await v() }, flowKey()))).toBe('PERMISSION_DENIED');
    ok(await lead.run({ kind: 'prepareHandover', missionId: id, version: await v() }, flowKey()));
    const handoverId = ok(await lead.handover(id)).handover!.handoverId;
    expect(code(await member.run({ kind: 'submitHandover', missionId: id, version: await v(), handoverId }, flowKey()))).toBe('PERMISSION_DENIED');
    ok(await lead.run({ kind: 'submitHandover', missionId: id, version: await v(), handoverId }, flowKey()));
    // Clarification.
    backend.receiving.requestClarification(id);
    const rev = ok(await lead.handover(id)).handover!.receivingRevision!;
    expect(code(await member.run({ kind: 'clarifyHandover', missionId: id, handoverVersion: rev.handoverVersion, incomingVersion: rev.incomingVersion, answer: 'EVIDENCE_REVIEWED' }, flowKey()))).toBe('PERMISSION_DENIED');
    ok(await lead.run({ kind: 'clarifyHandover', missionId: id, handoverVersion: rev.handoverVersion, incomingVersion: rev.incomingVersion, answer: 'EVIDENCE_REVIEWED' }, flowKey()));
    // Completion after the (MOCK) receiving acceptance.
    backend.receiving.acceptHandover(id, ok(await lead.handover(id)).handover!.receivingRevision!.handoverVersion);
    const transferred = await transportOf(member, id);
    expect(missionCommands(perms(MEMBER), await missionOf(member, id), transferred, memberRole)).not.toContain('complete');
    expect(code(await member.run({ kind: 'complete', missionId: id, version: await v() }, flowKey()))).toBe('PERMISSION_DENIED');
    ok(await lead.run({ kind: 'complete', missionId: id, version: await v() }, flowKey()));
    expect((await missionOf(lead, id)).status).toBe('COMPLETED');
  });

  // ATH:42 no-transport: "Udhëheqësi në vendngjarje, pa pacient të marrë".
  it('no-transport is refused to a non-lead clinician and offered to the lead only', async () => {
    const { backend, shiftId, as } = await setupWithMember();
    const id = await driveMission(backend, shiftId, 'AT_SCENE');
    const m = await missionOf(as(LEAD), id);
    const tr = await transportOf(as(LEAD), id);
    expect(missionCommands(perms(MEMBER), m, tr, await roleOf(backend, MEMBER, m))).not.toContain('noTransport');
    expect(missionCommands(perms(LEAD), m, tr, await roleOf(backend, LEAD, m))).toContain('noTransport');
    expect(code(await as(MEMBER).run({ kind: 'noTransport', missionId: id, version: m.version }, flowKey()))).toBe('PERMISSION_DENIED');
    expect(code(await as(DRIVER_ALL).run({ kind: 'noTransport', missionId: id, version: m.version }, flowKey()))).toBe('PERMISSION_DENIED');
    expect((await missionOf(as(LEAD), id)).status).toBe('AT_SCENE');
    ok(await as(LEAD).run({ kind: 'noTransport', missionId: id, version: m.version }, flowKey()));
  });

  // ATH:50 "shënon si të vjetër një matje mbi 60 sekonda"; "Leximi efektiv përjashton matjet pas çastit të kontrollit".
  it('a position is stale after 60 s; a measurement after the read instant is not the effective position', async () => {
    const { backend, shiftId, as } = await setup();
    const id = await driveMission(backend, shiftId, 'EN_ROUTE_TO_SCENE');
    const driver = as(DRIVER);
    const measuredAt = new Date(backend.now()).toISOString();
    ok(await driver.run({ kind: 'publishPosition', missionId: id, latitude: 1, longitude: 1, accuracyMeters: 5, measuredAt }, flowKey()));
    // The receipt itself ticked the mock clock by one second.
    backend.advance(59_000);
    expect(ok(await driver.position(id)).position).toMatchObject({ measuredAt, stale: false });
    backend.advance(1_001);
    expect(ok(await driver.position(id)).position).toMatchObject({ measuredAt, stale: true });
    // A measurement up to two minutes after receipt is stored, but it is not effective before its instant.
    const future = new Date(backend.now() + 90_000).toISOString();
    ok(await driver.run({ kind: 'publishPosition', missionId: id, latitude: 9, longitude: 9, accuracyMeters: 5, measuredAt: future }, flowKey()));
    expect(ok(await driver.position(id)).position!.latitude).toBe(1);
    backend.advance(90_000);
    expect(ok(await driver.position(id)).position!.latitude).toBe(9);
  });

  // ATH:48: stored from 24 h before receipt to 2 min after it, and after the assignment window opens (2 min before assignment).
  it('measurement bounds: two minutes after receipt at most, after the assignment window opened', async () => {
    const { backend, shiftId, as } = await setup();
    const id = await driveMission(backend, shiftId, 'EN_ROUTE_TO_SCENE');
    const driver = as(DRIVER);
    const assignedAt = Date.parse((await missionOf(driver, id)).assignment!.assignedAt);
    const publish = (ms: number) => driver.run({ kind: 'publishPosition', missionId: id, latitude: 1, longitude: 1, accuracyMeters: 5, measuredAt: new Date(ms).toISOString() }, flowKey());
    expect(code(await publish(backend.now() + 121_000))).toBe('REQUEST_VALIDATION_FAILED');
    ok(await publish(backend.now() + 119_000));
    // Before the assignment window (assignment − 2 min) is refused; just after its opening is accepted.
    expect(code(await publish(assignedAt - 120_000))).toBe('REQUEST_VALIDATION_FAILED');
    expect(code(await publish(assignedAt - 125_000))).toBe('REQUEST_VALIDATION_FAILED');
    ok(await publish(assignedAt - 119_000));
  });

  // ATH:52 "ETA efektive kërkon … moshë deri pesë minuta dhe një kohë mbërritjeje ende në të ardhmen ose në çastin e leximit".
  it('the ETA is stale after five minutes, or as soon as its arrival time has passed', async () => {
    const { backend, shiftId, as } = await setup();
    const id = await driveMission(backend, shiftId, 'TRANSPORTING');
    const driver = as(DRIVER);
    const set = async (arrivalMs: number) => {
      const tr = await transportOf(driver, id);
      ok(await driver.run({ kind: 'setEstimate', missionId: id, version: tr.version, destinationSelectionId: tr.destination!.destinationSelectionId, arrivalEstimate: new Date(arrivalMs).toISOString(), uncertaintySeconds: null }, flowKey()));
    };
    await set(backend.now() + 60 * 60_000);
    // Exactly five minutes after the estimate it is still effective; one millisecond later it is not.
    const estimatedAt = Date.parse((await transportOf(driver, id)).destination!.estimatedAt!);
    backend.advance(estimatedAt + 300_000 - backend.now());
    expect((await transportOf(driver, id)).destination!.etaStatus).toBe('CURRENT');
    backend.advance(1);
    expect((await transportOf(driver, id)).destination!.etaStatus).toBe('STALE');
    // A fresh estimate whose arrival time passes is no longer effective, even though it is younger than five minutes.
    await set(backend.now() + 60_000);
    expect((await transportOf(driver, id)).destination!.etaStatus).toBe('CURRENT');
    backend.advance(61_000);
    expect((await transportOf(driver, id)).destination!.etaStatus).toBe('STALE');
  });
});
