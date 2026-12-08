/**
 * P16.07-A scenarios through the REAL typed client (`createApiClient`,
 * generated from the pinned INT-01 snapshot), the REAL runtime validators
 * and the REAL feature API (`createAmbulanceApi`), against the labelled
 * MOCK backend `src/test-utils/emergency-backend.ts` (x-authorization,
 * hospital context, idempotency, scoped opaque cursors, expected versions,
 * request schemas, lifecycle preconditions from the operation summaries).
 *
 *   A  fleet and vehicle management
 *   B  crew readiness (partial: crews, memberships, shifts, inspection, readiness)
 *   M  post-mission recovery before renewed availability (partial; the missions are the real P16.07-B operations)
 *   O  authorization denials and hospital isolation (partial)
 *   P  idempotency, stale versions, unknown outcomes (partial)
 *   Q  pagination beyond 100 rows, cursors bound to filters and actor (partial)
 *
 * Distinct synthetic actors and identifiers (`5e700000-`). No real backend,
 * no PostgreSQL, no real concurrency or transactional guarantee is claimed.
 */
import { parseEffectivePermissions } from '@/access/permissions';
import { canPresentOperation } from '@/navigation/operation-access';
import type { ApiClient, ApiResult } from '@/services/api/client/api-client';
import { OPERATIONS, type OperationId } from '@/services/api/generated/openapi.generated';
import { collectAllPages } from '@/services/pagination/collect-pages';
import { createEmergencyBackend, EM, EM_CODES, type EmActor, type EmergencyBackend, type SyntheticRequest } from '@/test-utils/emergency-backend';
import { driveMission, flowKey, missionApiAs, MISSION_ACTORS, ok } from '@/test-utils/emergency-mission-flow';

import { missionCrewRole } from '../ambulance/ambulance-access';
import { createAmbulanceApi, type AmbulanceAction, type AmbulanceApi } from '../ambulance/ambulance-api';
import { AMBULANCE_A_OPERATIONS, type AmbulanceVehicle } from '../ambulance/ambulance-contracts';
import { recoveryCommands, shiftCommands, shiftLeadContext, vehicleCommands, type ShiftLeadContext } from '../ambulance/ambulance-presentation';
import { ApiPageError, type HospitalCall } from '../care/api-helpers';

let keySeq = 0;
/** A fresh synthetic Idempotency-Key per logical action. */
const key = () => `5e700000-0000-4000-9000-${String(++keySeq).padStart(12, '0')}`;

/** Binds a hospital and an actor: every call is made as that actor (the mock backend authorizes per request). */
function bind(client: ApiClient, hospitalId: string, before: () => void = () => undefined): HospitalCall {
  return ((op: never, options: object) => {
    before();
    return client.call(op, { ...options, hospitalId } as never);
  }) as unknown as HospitalCall;
}

const ACTORS = {
  fleet: { name: 'fleet', codes: { [EM.h1]: EM_CODES.fleetManager } },
  availability: { name: 'availability', codes: { [EM.h1]: EM_CODES.availabilityManager } },
  crews: { name: 'crews', codes: { [EM.h1]: EM_CODES.crewManager } },
  shifts: { name: 'shifts', codes: { [EM.h1]: EM_CODES.shiftManager } },
  lead: { name: 'lead', codes: { [EM.h1]: EM_CODES.crewLead }, staffId: EM.clinician1 },
  driver: { name: 'driver', codes: { [EM.h1]: EM_CODES.crewMember }, staffId: EM.driver1 },
  outsider: { name: 'outsider', codes: { [EM.h1]: EM_CODES.crewLead }, staffId: EM.clinician2 },
} satisfies Record<string, EmActor>;

function setup(actor: EmActor = ACTORS.fleet) {
  const backend = createEmergencyBackend({ actor });
  const client = backend.client();
  const as = (a: EmActor, hospitalId: string = EM.h1): AmbulanceApi => {
    backend.setActor(a);
    return createAmbulanceApi(bind(client, hospitalId, () => backend.setActor(a)));
  };
  return { backend, as };
}
const data = <T,>(r: ApiResult<T>): T => {
  if (!r.ok) throw new Error(`expected success, got ${r.kind} ${r.status} ${r.error.code}`);
  return r.data;
};
const code = (r: ApiResult<unknown>) => (r.ok ? 'OK' : r.error.code);
const signal = () => new AbortController().signal;
const all = <T,>(fetchPage: Parameters<typeof collectAllPages<T>>[0], getKey: (x: T) => string) => collectAllPages(fetchPage, { getKey, signal: signal(), limit: 100 });
const vehicleOf = async (api: AmbulanceApi, vehicleId: string) => data(await api.vehicle(vehicleId));
const perms = (a: EmActor) => parseEffectivePermissions(EM.h1, { permissions: a.codes[EM.h1] ?? [] });

/** An eligible crew: DRV-01 driver and CLN-01 clinician lead (crew manager). */
async function eligibleCrew(as: ReturnType<typeof setup>['as'], crewCode = 'CREW-A') {
  const api = as(ACTORS.crews);
  const crewId = data(await api.run({ kind: 'registerCrew', code: crewCode, label: 'Synthetic crew' }, key())).id;
  data(await api.run({ kind: 'assignDriver', crewId, staffId: EM.driver1 }, key()));
  data(await api.run({ kind: 'assignClinician', crewId, staffId: EM.clinician1, lead: true }, key()));
  return crewId;
}

/** Active shift of AMB-01 with the eligible crew (shift manager). */
async function activeShift(as: ReturnType<typeof setup>['as']) {
  const crewId = await eligibleCrew(as);
  const api = as(ACTORS.shifts);
  const v = await vehicleOf(api, EM.vehicle1);
  const shiftId = data(await api.run({ kind: 'activateShift', vehicleId: EM.vehicle1, crewId, version: v.version }, key())).id;
  return { crewId, shiftId };
}

const PASS_ALL = { [EM.reqDefib]: 'PASS', [EM.reqOxygen]: 'PASS', [EM.reqSplint]: 'PASS' } as const;

/** Records an inspection (crew lead) at the shift's current vehicle version. */
async function inspect(as: ReturnType<typeof setup>['as'], shiftId: string, evidence: { cleaned: boolean; restocked: boolean; checks: Record<string, 'PASS' | 'FAILED' | 'MISSING'> }) {
  const api = as(ACTORS.lead);
  const shift = data(await api.shift(shiftId));
  return api.run({ kind: 'recordInspection', shiftId, version: shift.vehicleVersion, ...evidence }, key());
}

/** Shift with a vehicle the server evaluated as AVAILABLE. */
async function readyShift(as: ReturnType<typeof setup>['as']) {
  const s = await activeShift(as);
  data(await inspect(as, s.shiftId, { cleaned: true, restocked: true, checks: PASS_ALL }));
  const lead = as(ACTORS.lead);
  data(await lead.run({ kind: 'confirmReadiness', shiftId: s.shiftId, version: data(await lead.shift(s.shiftId)).vehicleVersion }, key()));
  return s;
}

describe('A — fleet and vehicle management', () => {
  it('creates a fleet type with an equipment requirement and registers an OFF_DUTY vehicle with history', async () => {
    const { as } = setup();
    const api = as(ACTORS.fleet);
    const typeId = data(await api.run({ kind: 'createFleetType', code: 'MICU', label: 'Mobile intensive care (synthetic)' }, key())).id;
    expect(code(await api.run({ kind: 'createFleetType', code: 'MICU', label: 'Duplicate' }, key()))).toBe('BUSINESS_STATE_CONFLICT');
    data(await api.run({ kind: 'createRequirement', typeId, code: 'MONITOR', label: 'Patient monitor', mandatory: true }, key()));
    expect(code(await api.run({ kind: 'createRequirement', typeId, code: 'MONITOR', label: 'Again', mandatory: false }, key()))).toBe('BUSINESS_STATE_CONFLICT');
    const types = await all(api.fleetTypesPage('ACTIVE'), (x) => x.typeId);
    expect(types.items.map((x) => x.code)).toEqual(['ALS', 'MICU']);
    const vehicleId = data(await api.run({ kind: 'registerVehicle', code: 'AMB-09', label: 'Synthetic unit nine', typeId }, key())).id;
    const v = await vehicleOf(api, vehicleId);
    expect(v).toMatchObject({ code: 'AMB-09', typeId, availability: 'OFF_DUTY', retiredAt: null, currentShiftId: null, currentMissionId: null });
    const history = await all(api.vehicleHistoryPage(vehicleId), (e) => e.eventId);
    expect(history.items.map((e) => e.eventType)).toEqual(['ambulance.fleet.vehicle_registered']);
    // Registration is not readiness: nothing is AVAILABLE.
    expect((await all(api.vehiclesPage({ state: 'ACTIVE', availability: 'AVAILABLE', typeId: null }), (x) => x.vehicleId)).items).toEqual([]);
  });

  it('maintenance only while off duty; retirement keeps the history and removes the vehicle from the active fleet', async () => {
    const { as } = setup();
    const api = as(ACTORS.fleet);
    let v = await vehicleOf(api, EM.vehicle2);
    data(await api.run({ kind: 'maintenance', vehicleId: v.vehicleId, version: v.version, state: 'MAINTENANCE' }, key()));
    v = await vehicleOf(api, EM.vehicle2);
    expect(v.availability).toBe('MAINTENANCE');
    expect(code(await api.run({ kind: 'maintenance', vehicleId: v.vehicleId, version: v.version, state: 'MAINTENANCE' }, key()))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await api.run({ kind: 'retireVehicle', vehicleId: v.vehicleId, version: v.version }, key()))).toBe('BUSINESS_STATE_CONFLICT');
    data(await api.run({ kind: 'maintenance', vehicleId: v.vehicleId, version: v.version, state: 'OFF_DUTY' }, key()));
    v = await vehicleOf(api, EM.vehicle2);
    expect(v.availability).toBe('OFF_DUTY');
    data(await api.run({ kind: 'retireVehicle', vehicleId: v.vehicleId, version: v.version }, key()));
    v = await vehicleOf(api, EM.vehicle2);
    expect(v.retiredAt).not.toBeNull();
    // Administrative state and availability stay separate facts.
    expect(v.availability).toBe('OFF_DUTY');
    expect(vehicleCommands(perms(ACTORS.fleet), v)).toEqual([]);
    expect(code(await api.run({ kind: 'maintenance', vehicleId: v.vehicleId, version: v.version, state: 'MAINTENANCE' }, key()))).toBe('BUSINESS_STATE_CONFLICT');
    expect((await all(api.vehiclesPage({ state: 'ACTIVE', availability: null, typeId: null }), (x) => x.vehicleId)).items.map((x) => x.code)).toEqual(['AMB-01']);
    expect((await all(api.vehiclesPage({ state: 'RETIRED', availability: null, typeId: null }), (x) => x.vehicleId)).items.map((x) => x.code)).toEqual(['AMB-02']);
    const history = await all(api.vehicleHistoryPage(EM.vehicle2), (e) => e.eventId);
    expect(history.items.map((e) => e.eventType)).toEqual([
      'ambulance.fleet.vehicle_retired',
      'ambulance.vehicle.availability',
      'ambulance.vehicle.availability',
      'ambulance.fleet.vehicle_registered',
    ]);
  });

  it('a vehicle on an active shift can be neither put into maintenance nor retired', async () => {
    const { as } = setup();
    await activeShift(as);
    const api = as(ACTORS.fleet);
    const v = await vehicleOf(api, EM.vehicle1);
    expect(v.availability).toBe('INSPECTION_REQUIRED');
    expect(vehicleCommands(perms(ACTORS.fleet), v)).toEqual([]);
    expect(code(await api.run({ kind: 'maintenance', vehicleId: v.vehicleId, version: v.version, state: 'MAINTENANCE' }, key()))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await api.run({ kind: 'retireVehicle', vehicleId: v.vehicleId, version: v.version }, key()))).toBe('BUSINESS_STATE_CONFLICT');
  });

  it('operational restriction and "require a fresh inspection": an older inspection no longer counts', async () => {
    const { as } = setup();
    const { shiftId } = await readyShift(as);
    const avail = as(ACTORS.availability);
    let v = await vehicleOf(avail, EM.vehicle1);
    expect(v.availability).toBe('AVAILABLE');
    expect(vehicleCommands(perms(ACTORS.availability), v)).toEqual(['restrictUnavailable', 'requireInspection']);
    data(await avail.run({ kind: 'restriction', vehicleId: v.vehicleId, version: v.version, state: 'INSPECTION_REQUIRED' }, key()));
    v = await vehicleOf(avail, EM.vehicle1);
    expect(v.availability).toBe('INSPECTION_REQUIRED');
    // The evidence recorded before the restriction belongs to an older vehicle version.
    const lead = as(ACTORS.lead);
    expect(code(await lead.run({ kind: 'confirmReadiness', shiftId, version: v.version }, key()))).toBe('BUSINESS_STATE_CONFLICT');
    data(await inspect(as, shiftId, { cleaned: true, restocked: true, checks: PASS_ALL }));
    data(await lead.run({ kind: 'confirmReadiness', shiftId, version: (await vehicleOf(lead, EM.vehicle1)).version }, key()));
    v = await vehicleOf(avail, EM.vehicle1);
    expect(v.availability).toBe('AVAILABLE');
    data(await avail.run({ kind: 'restriction', vehicleId: v.vehicleId, version: v.version, state: 'UNAVAILABLE' }, key()));
    expect((await vehicleOf(avail, EM.vehicle1)).availability).toBe('UNAVAILABLE');
  });
});

describe('B — crew readiness (partial)', () => {
  it('membership follows the published discriminators and the server decides eligibility', async () => {
    const { backend, as } = setup();
    const api = as(ACTORS.crews);
    const crewId = data(await api.run({ kind: 'registerCrew', code: 'CREW-B', label: 'Synthetic crew B' }, key())).id;
    const crew = async () => (await all(api.crewsPage('ALL'), (c) => c.crewId)).items.find((c) => c.crewId === crewId)!;
    expect((await crew()).eligible).toBe(false);
    // A DRIVER can never be lead: the typed action has no such shape, and the server refuses the raw body.
    const raw = backend.route({
      method: 'POST',
      path: `/api/v1/hospitals/ambulances/crews/${crewId}/members`,
      query: new URLSearchParams(),
      headers: { 'X-Hospital-Id': EM.h1, 'Idempotency-Key': key() },
      body: { action: 'ASSIGN', staffId: EM.driver1, duty: 'DRIVER', lead: true },
    });
    expect(raw !== 'network' && raw.status).toBe(400);
    // Eligibility for the duty is the server's (driver-only staff cannot be a clinician, no-duty staff nothing).
    expect(code(await api.run({ kind: 'assignClinician', crewId, staffId: EM.driver1, lead: false }, key()))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await api.run({ kind: 'assignDriver', crewId, staffId: EM.noDuty }, key()))).toBe('BUSINESS_STATE_CONFLICT');
    data(await api.run({ kind: 'assignDriver', crewId, staffId: EM.driver1 }, key()));
    expect((await crew()).eligible).toBe(false);
    data(await api.run({ kind: 'assignClinician', crewId, staffId: EM.clinician1, lead: true }, key()));
    expect(code(await api.run({ kind: 'assignClinician', crewId, staffId: EM.clinician2, lead: true }, key()))).toBe('BUSINESS_STATE_CONFLICT');
    expect((await crew()).eligible).toBe(true);
    const members = await all(api.crewMembersPage(crewId, 'CURRENT'), (m) => m.membershipId);
    expect(members.items.map((m) => [m.staffCode, m.duty, m.lead])).toEqual([
      ['DRV-01', 'DRIVER', false],
      ['CLN-01', 'CLINICIAN', true],
    ]);
    // One crew at a time.
    const other = data(await api.run({ kind: 'registerCrew', code: 'CREW-C', label: 'Synthetic crew C' }, key())).id;
    expect(code(await api.run({ kind: 'assignDriver', crewId: other, staffId: EM.driver1 }, key()))).toBe('BUSINESS_STATE_CONFLICT');
    // Personnel shows the current allocation.
    const personnel = await all(api.personnelPage('DRIVER'), (x) => x.staffId);
    expect(personnel.items.find((x) => x.staffId === EM.driver1)).toMatchObject({ currentCrewId: crewId, currentShiftId: null });
    expect(personnel.items.some((x) => x.staffId === EM.noDuty)).toBe(false);
    // Ending a membership keeps it in the history.
    data(await api.run({ kind: 'removeMember', crewId, staffId: EM.driver1 }, key()));
    expect((await crew()).eligible).toBe(false);
    expect((await all(api.crewMembersPage(crewId, 'HISTORY'), (m) => m.membershipId)).items.map((m) => m.staffCode)).toEqual(['DRV-01']);
  });

  it('activation needs an eligible crew and an off-duty vehicle at the read version; it does not make the vehicle ready', async () => {
    const { as } = setup();
    const crewApi = as(ACTORS.crews);
    const incomplete = data(await crewApi.run({ kind: 'registerCrew', code: 'CREW-X', label: 'Incomplete' }, key())).id;
    data(await crewApi.run({ kind: 'assignDriver', crewId: incomplete, staffId: EM.driver2 }, key()));
    const crewId = await eligibleCrew(as);
    const fleet = as(ACTORS.fleet);
    const v2 = await vehicleOf(fleet, EM.vehicle2);
    data(await fleet.run({ kind: 'maintenance', vehicleId: EM.vehicle2, version: v2.version, state: 'MAINTENANCE' }, key()));
    const api = as(ACTORS.shifts);
    const v1 = await vehicleOf(api, EM.vehicle1);
    expect(code(await api.run({ kind: 'activateShift', vehicleId: EM.vehicle1, crewId: incomplete, version: v1.version }, key()))).toBe('BUSINESS_STATE_CONFLICT');
    const inMaintenance = await vehicleOf(api, EM.vehicle2);
    expect(code(await api.run({ kind: 'activateShift', vehicleId: EM.vehicle2, crewId, version: inMaintenance.version }, key()))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await api.run({ kind: 'activateShift', vehicleId: EM.vehicle1, crewId, version: v1.version - 1 }, key()))).toBe('EXPECTED_VERSION_CONFLICT');
    const shiftId = data(await api.run({ kind: 'activateShift', vehicleId: EM.vehicle1, crewId, version: v1.version }, key())).id;
    const shift = data(await api.shift(shiftId));
    expect(shift).toMatchObject({ vehicleId: EM.vehicle1, crewId, closedAt: null, timeZone: 'Europe/Berlin' });
    // Vehicle + eligible crew + active shift ≠ readiness.
    const v = await vehicleOf(api, EM.vehicle1);
    expect(v).toMatchObject({ availability: 'INSPECTION_REQUIRED', currentShiftId: shiftId });
    expect(v.availability).not.toBe('AVAILABLE');
    // Memberships cannot change during an active shift; the crew cannot be retired.
    expect(code(await crewApi.run({ kind: 'removeMember', crewId, staffId: EM.driver1 }, key()))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await crewApi.run({ kind: 'retireCrew', crewId }, key()))).toBe('BUSINESS_STATE_CONFLICT');
    expect(data(await as(ACTORS.lead).ownPersonnel())).toMatchObject({ staffCode: 'CLN-01', currentCrewId: crewId, currentShiftId: shiftId, eligibleClinician: true });
    const current = await all(as(ACTORS.shifts).shiftsPage({ state: 'CURRENT', vehicleId: EM.vehicle1, crewId: null }), (s) => s.shiftId);
    expect(current.items.map((s) => s.shiftId)).toEqual([shiftId]);
  });

  it('inspection evidence is recorded by the crew; readiness is evaluated by the server only', async () => {
    const { as } = setup();
    const { shiftId } = await activeShift(as);
    const lead = as(ACTORS.lead);
    const checklist = await all(lead.checklistPage(shiftId), (r) => r.requirementId);
    expect(checklist.items.map((r) => [r.code, r.mandatory])).toEqual([
      ['DEFIB', true],
      ['OXYGEN', true],
      ['SPLINT', false],
    ]);
    // A crew member of ANOTHER crew cannot read this shift's checklist.
    const outsider = await as(ACTORS.outsider).checklistPage(shiftId)({ cursor: null, limit: 20 }).catch((e: ApiPageError) => e.failure.error.code);
    expect(outsider).toBe('RESOURCE_NOT_FOUND');
    // Every requirement needs a result.
    expect(code(await inspect(as, shiftId, { cleaned: true, restocked: true, checks: { [EM.reqDefib]: 'PASS' } }))).toBe('REQUEST_VALIDATION_FAILED');
    // A failed mandatory item: the evidence is recorded, readiness is refused, availability unchanged.
    data(await inspect(as, shiftId, { cleaned: true, restocked: true, checks: { ...PASS_ALL, [EM.reqOxygen]: 'FAILED' } }));
    let shift = data(await lead.shift(shiftId));
    const vehicle = await vehicleOf(lead, EM.vehicle1);
    expect(shiftCommands(perms(ACTORS.lead), shift, vehicle, 'lead')).toEqual(['recordInspection', 'confirmReadiness']);
    expect(code(await lead.run({ kind: 'confirmReadiness', shiftId, version: shift.vehicleVersion }, key()))).toBe('BUSINESS_STATE_CONFLICT');
    expect((await vehicleOf(lead, EM.vehicle1)).availability).toBe('INSPECTION_REQUIRED');
    // Cleaning attestation missing: still not ready (attestations are evidence, not availability).
    data(await inspect(as, shiftId, { cleaned: false, restocked: true, checks: PASS_ALL }));
    expect(code(await lead.run({ kind: 'confirmReadiness', shiftId, version: shift.vehicleVersion }, key()))).toBe('BUSINESS_STATE_CONFLICT');
    // A driver without readiness.confirm may inspect but is never offered the evaluation.
    expect(shiftCommands(perms(ACTORS.driver), shift, vehicle, 'notLead')).toEqual(['recordInspection']);
    data(await inspect(as, shiftId, { cleaned: true, restocked: true, checks: { ...PASS_ALL, [EM.reqSplint]: 'MISSING' } }));
    data(await lead.run({ kind: 'confirmReadiness', shiftId, version: shift.vehicleVersion }, key()));
    expect((await vehicleOf(lead, EM.vehicle1)).availability).toBe('AVAILABLE');
    shift = data(await lead.shift(shiftId));
    expect(shiftCommands(perms(ACTORS.lead), shift, await vehicleOf(lead, EM.vehicle1), 'lead')).toEqual([]);
    const inspections = await all(lead.inspectionsPage(shiftId), (i) => i.inspectionId);
    expect(inspections.items.map((i) => [i.cleaned, i.restocked])).toEqual([
      [true, true],
      [false, true],
      [true, true],
    ]);
    const items = await all(lead.inspectionItemsPage(shiftId, inspections.items[2].inspectionId), (x) => x.requirementId);
    expect(items.items.map((x) => [x.code, x.result])).toEqual([
      ['DEFIB', 'PASS'],
      ['OXYGEN', 'FAILED'],
      ['SPLINT', 'PASS'],
    ]);
    const history = await all(as(ACTORS.fleet).vehicleHistoryPage(EM.vehicle1), (e) => e.eventId);
    expect(history.items[0].eventType).toBe('ambulance.vehicle.readiness_confirmed');
  });

  it('a shift closes only free of mission and recovery obligations, and the vehicle returns off duty', async () => {
    const { backend, as } = setup();
    const { shiftId } = await readyShift(as);
    // P16.07-B: a real standalone mission reserves the vehicle (formerly the synthetic `fleet.reserveForMission` hook).
    await driveMission(backend, shiftId, 'ASSIGNED');
    const api = as(ACTORS.shifts);
    let shift = data(await api.shift(shiftId));
    expect(code(await api.run({ kind: 'completeShift', shiftId, version: shift.vehicleVersion }, key()))).toBe('BUSINESS_STATE_CONFLICT');
    const { shiftId: second } = await readyShiftOn(as, backend);
    shift = data(await api.shift(second));
    data(await api.run({ kind: 'completeShift', shiftId: second, version: shift.vehicleVersion }, key()));
    shift = data(await api.shift(second));
    expect(shift.closedAt).not.toBeNull();
    expect(await vehicleOf(api, EM.vehicle2)).toMatchObject({ availability: 'OFF_DUTY', currentShiftId: null });
    expect((await all(api.shiftsPage({ state: 'CLOSED', vehicleId: null, crewId: null }), (s) => s.shiftId)).items.map((s) => s.shiftId)).toEqual([second]);
  });
});

/** A second ready shift on AMB-02 with a second crew (DRV-02 + CLN-03 lead). */
async function readyShiftOn(as: ReturnType<typeof setup>['as'], backend: EmergencyBackend) {
  const crews = as(ACTORS.crews);
  const crewId = data(await crews.run({ kind: 'registerCrew', code: 'CREW-2', label: 'Second crew' }, key())).id;
  data(await crews.run({ kind: 'assignDriver', crewId, staffId: EM.driver2 }, key()));
  data(await crews.run({ kind: 'assignClinician', crewId, staffId: EM.clinician3, lead: true }, key()));
  const api = as(ACTORS.shifts);
  const shiftId = data(await api.run({ kind: 'activateShift', vehicleId: EM.vehicle2, crewId, version: (await vehicleOf(api, EM.vehicle2)).version }, key())).id;
  const lead3 = { name: 'lead3', codes: { [EM.h1]: EM_CODES.crewLead }, staffId: EM.clinician3 };
  const l = as(lead3);
  const version = data(await l.shift(shiftId)).vehicleVersion;
  data(await l.run({ kind: 'recordInspection', shiftId, version, cleaned: true, restocked: true, checks: PASS_ALL }, key()));
  data(await l.run({ kind: 'confirmReadiness', shiftId, version }, key()));
  expect(backend.state.vehicles.get(EM.vehicle2)!.availability).toBe('AVAILABLE');
  return { shiftId, crewId };
}

describe('M — recovery inspection and confirmation before renewed availability (partial)', () => {
  it('a released mission leaves the vehicle in RECOVERY_REQUIRED until the recovery confirmation', async () => {
    const { backend, as } = setup();
    const { shiftId } = await readyShift(as);
    const lead = as(ACTORS.lead);
    expect(data(await lead.recovery(shiftId))).toMatchObject({ recoveryRequired: false, readyForConfirmation: false, previousRecovery: null, inspection: null });
    // P16.07-B: the real mission lifecycle (create, accept, depart, scene, pickup, transport, arrival,
    // handover, MOCK receiving acceptance, completion) replaces the former synthetic fleet hooks.
    const missionId = await driveMission(backend, shiftId, 'COMPLETED');
    let v = await vehicleOf(lead, EM.vehicle1);
    expect(v).toMatchObject({ availability: 'RECOVERY_REQUIRED', currentMissionId: null, currentShiftId: shiftId });
    let r = data(await lead.recovery(shiftId));
    expect(r).toMatchObject({ recoveryRequired: true, readyForConfirmation: false, inspection: null, previousRecovery: { missionId, disposition: 'COMPLETED' } });
    expect(recoveryCommands(perms(ACTORS.lead), r, 'lead')).toEqual(['recordRecoveryInspection']);
    // Mission completion is not renewed availability: no confirmation, no shift completion.
    expect(code(await lead.run({ kind: 'confirmRecovery', shiftId, version: r.version }, key()))).toBe('BUSINESS_STATE_CONFLICT');
    const shifts = as(ACTORS.shifts);
    expect(code(await shifts.run({ kind: 'completeShift', shiftId, version: r.version }, key()))).toBe('BUSINESS_STATE_CONFLICT');
    // Incomplete recovery evidence (not restocked): recorded, but not ready.
    data(await lead.run({ kind: 'recordRecoveryInspection', shiftId, version: r.version, cleaned: true, restocked: false, checks: PASS_ALL }, key()));
    r = data(await lead.recovery(shiftId));
    expect(r).toMatchObject({ recoveryRequired: true, readyForConfirmation: false, inspection: { cleaned: true, restocked: false } });
    expect(recoveryCommands(perms(ACTORS.lead), r, 'lead')).toEqual(['recordRecoveryInspection']);
    data(await lead.run({ kind: 'recordRecoveryInspection', shiftId, version: r.version, cleaned: true, restocked: true, checks: PASS_ALL }, key()));
    r = data(await lead.recovery(shiftId));
    expect(r).toMatchObject({ recoveryRequired: true, readyForConfirmation: true });
    expect(recoveryCommands(perms(ACTORS.lead), r, 'lead')).toEqual(['recordRecoveryInspection', 'confirmRecovery']);
    // A crew member without readiness.confirm records evidence but never confirms.
    expect(recoveryCommands(perms(ACTORS.driver), r, 'notLead')).toEqual(['recordRecoveryInspection']);
    data(await lead.run({ kind: 'confirmRecovery', shiftId, version: r.version }, key()));
    v = await vehicleOf(lead, EM.vehicle1);
    expect(v.availability).toBe('AVAILABLE');
    expect(data(await lead.recovery(shiftId))).toMatchObject({ recoveryRequired: false, readyForConfirmation: false });
  });

  it('a no-transport release needs the same recovery; the recovery evidence is shift-crew only', async () => {
    const { backend, as } = setup();
    const { shiftId } = await readyShift(as);
    // P16.07-B: the real no-patient outcome at the scene (formerly the synthetic fleet hooks).
    const missionId = await driveMission(backend, shiftId, 'AT_SCENE');
    const crew = missionApiAs(backend, MISSION_ACTORS.lead);
    ok(await crew.run({ kind: 'noTransport', missionId, version: ok(await crew.mission(missionId)).version }, flowKey()));
    const r = data(await as(ACTORS.lead).recovery(shiftId));
    expect(r.previousRecovery).toMatchObject({ missionId, disposition: 'NO_TRANSPORT' });
    expect(code(await as(ACTORS.outsider).recovery(shiftId))).toBe('RESOURCE_NOT_FOUND');
    expect(code(await as(ACTORS.outsider).run({ kind: 'recordRecoveryInspection', shiftId, version: r.version, cleaned: true, restocked: true, checks: PASS_ALL }, key()))).toBe('RESOURCE_NOT_FOUND');
  });
});

describe('O — authorization denials and hospital isolation (partial)', () => {
  /** A request that reaches authorization for `op` (dummy path ids, minimal body). */
  const probe = (op: OperationId): SyntheticRequest => ({
    method: OPERATIONS[op].method,
    path: OPERATIONS[op].path.replace(/\{\w+\}/g, EM.vehicle1),
    query: new URLSearchParams(),
    headers: { 'X-Hospital-Id': EM.h1, 'Idempotency-Key': key() },
    body: OPERATIONS[op].hasRequestBody ? {} : undefined,
  });

  it.each(Object.keys(ACTORS) as (keyof typeof ACTORS)[])('client presentation and server authorization agree for %s on all 29 operations', (name) => {
    const backend = createEmergencyBackend({ actor: ACTORS[name] });
    for (const op of Object.values(AMBULANCE_A_OPERATIONS)) {
      const reply = backend.route(probe(op));
      const denied = reply !== 'network' && reply.status === 403;
      expect({ op, offered: canPresentOperation(perms(ACTORS[name]), op) }).toEqual({ op, offered: !denied });
    }
  });

  it('refuses commands without their codes and a hospital outside the membership', async () => {
    const { as } = setup();
    const lead = as(ACTORS.lead);
    expect(code(await lead.run({ kind: 'registerVehicle', code: 'AMB-77', label: 'Not allowed', typeId: EM.typeAls }, key()))).toBe('PERMISSION_DENIED');
    const fleet = as(ACTORS.fleet);
    expect(code(await fleet.run({ kind: 'activateShift', vehicleId: EM.vehicle1, crewId: EM.vehicle2, version: 1 }, key()))).toBe('PERMISSION_DENIED');
    expect(code(await fleet.run({ kind: 'restriction', vehicleId: EM.vehicle1, version: 1, state: 'UNAVAILABLE' }, key()))).toBe('PERMISSION_DENIED');
    const foreign = as(ACTORS.fleet, EM.h2);
    const denied = await foreign.vehiclesPage({ state: 'ACTIVE', availability: null, typeId: null })({ cursor: null, limit: 20 }).catch((e: ApiPageError) => e.failure.error.code);
    expect(denied).toBe('HOSPITAL_ACCESS_DENIED');
  });

  it('a member of two hospitals sees only the selected hospital; foreign identifiers are not found', async () => {
    const both: EmActor = { name: 'both', codes: { [EM.h1]: EM_CODES.fleetManager, [EM.h2]: EM_CODES.fleetManager } };
    const { as } = setup(both);
    const h1 = as(both, EM.h1);
    const h2 = as(both, EM.h2);
    expect((await all(h1.vehiclesPage({ state: 'ALL', availability: null, typeId: null }), (v) => v.vehicleId)).items.map((v) => v.code)).toEqual(['AMB-01', 'AMB-02']);
    expect((await all(h2.vehiclesPage({ state: 'ALL', availability: null, typeId: null }), (v) => v.vehicleId)).items.map((v) => v.code)).toEqual(['EAST-01']);
    expect(code(await h2.vehicle(EM.vehicle1))).toBe('RESOURCE_NOT_FOUND');
    expect(code(await h2.run({ kind: 'registerVehicle', code: 'X-1', label: 'Cross hospital', typeId: EM.typeAls }, key()))).toBe('RESOURCE_NOT_FOUND');
  });
});

describe('P — idempotency, stale versions and unknown outcomes (partial)', () => {
  it('a lost registration is resolved by re-sending the SAME key and body: one vehicle, the same id', async () => {
    const { backend, as } = setup();
    const api = as(ACTORS.fleet);
    const action: AmbulanceAction = { kind: 'registerVehicle', code: 'AMB-10', label: 'Synthetic unit ten', typeId: EM.typeAls };
    const k = key();
    backend.loseResponse((r) => r.method === 'POST');
    const lost = await api.run(action, k);
    expect(!lost.ok && lost.outcomeUnknown).toBe(true);
    // Reconcile by reading: the server applied it once.
    expect((await all(api.vehiclesPage({ state: 'ACTIVE', availability: null, typeId: null }), (v) => v.vehicleId)).items.filter((v) => v.code === 'AMB-10')).toHaveLength(1);
    const again = data(await api.run(action, k));
    expect([...backend.state.vehicles.values()].filter((v) => v.code === 'AMB-10').map((v) => v.vehicleId)).toEqual([again.id]);
    expect(code(await api.run({ ...action, label: 'Another body' }, k))).toBe('IDEMPOTENCY_CONFLICT');
  });

  it('a stale version is refused and changes nothing; a lost readiness evaluation is read back, never re-applied', async () => {
    const { backend, as } = setup();
    const fleet = as(ACTORS.fleet);
    const v: AmbulanceVehicle = await vehicleOf(fleet, EM.vehicle2);
    data(await fleet.run({ kind: 'maintenance', vehicleId: v.vehicleId, version: v.version, state: 'MAINTENANCE' }, key()));
    expect(code(await fleet.run({ kind: 'maintenance', vehicleId: v.vehicleId, version: v.version, state: 'OFF_DUTY' }, key()))).toBe('EXPECTED_VERSION_CONFLICT');
    expect((await vehicleOf(fleet, EM.vehicle2)).availability).toBe('MAINTENANCE');
    const { shiftId } = await activeShift(as);
    data(await inspect(as, shiftId, { cleaned: true, restocked: true, checks: PASS_ALL }));
    const lead = as(ACTORS.lead);
    const version = data(await lead.shift(shiftId)).vehicleVersion;
    const k = key();
    backend.loseResponse((r) => r.path.endsWith('/readiness'));
    const lost = await lead.run({ kind: 'confirmReadiness', shiftId, version }, k);
    expect(!lost.ok && lost.outcomeUnknown).toBe(true);
    const after = await vehicleOf(lead, EM.vehicle1);
    expect(after.availability).toBe('AVAILABLE');
    const events = () => backend.state.vehicles.get(EM.vehicle1)!.events.filter((e) => e.eventType === 'ambulance.vehicle.readiness_confirmed').length;
    expect(events()).toBe(1);
    // The same key replays the recorded answer; nothing is applied twice.
    data(await lead.run({ kind: 'confirmReadiness', shiftId, version }, k));
    expect(events()).toBe(1);
    expect((await vehicleOf(lead, EM.vehicle1)).version).toBe(after.version);
  });

  it('every command carries X-Hospital-Id and an Idempotency-Key; reads carry no key', async () => {
    const { backend, as } = setup();
    await readyShift(as);
    // registerCrew, 2 memberships, vehicle read, activate, shift read, inspection, shift read, readiness.
    expect(backend.calls.map((c) => c.method).sort()).toEqual([...Array(3).fill('GET'), ...Array(6).fill('POST')]);
    for (const c of backend.calls) {
      expect(c.headers['X-Hospital-Id']).toBe(EM.h1);
      if (c.method === 'POST') expect(c.headers['Idempotency-Key']).toMatch(/^5e700000-/);
      else expect(c.headers['Idempotency-Key']).toBeUndefined();
    }
    expect(backend.unimplemented).toEqual([]);
  });
});

describe('Q — pagination beyond 100 rows (partial)', () => {
  it('traverses 257 vehicles with opaque cursors (no truncation, no duplicates); a cursor is bound to its filters and actor', async () => {
    const { backend, as } = setup();
    for (let i = 0; i < 255; i += 1) {
      const vehicleId = `5e700000-0000-4000-8000-9${String(i).padStart(11, '0')}`;
      backend.state.vehicles.set(vehicleId, {
        ...backend.state.vehicles.get(EM.vehicle1)!,
        vehicleId,
        code: `AMB-${String(100 + i)}`,
        availability: i % 2 ? 'OFF_DUTY' : 'MAINTENANCE',
        events: [],
      });
    }
    const api = as(ACTORS.fleet);
    const fetchAll = api.vehiclesPage({ state: 'ACTIVE', availability: null, typeId: null });
    const result = await collectAllPages(fetchAll, { getKey: (v) => v.vehicleId, signal: signal(), limit: 100 });
    expect(result).toMatchObject({ truncated: false, pages: 3 });
    expect(new Set(result.items.map((v) => v.vehicleId)).size).toBe(257);
    const offDuty = await all(api.vehiclesPage({ state: 'ACTIVE', availability: 'OFF_DUTY', typeId: null }), (v) => v.vehicleId);
    expect(offDuty.items.every((v) => v.availability === 'OFF_DUTY')).toBe(true);
    expect(offDuty.items).toHaveLength(127 + 2);
    const first = await fetchAll({ cursor: null, limit: 100 });
    expect(first.hasMore).toBe(true);
    const otherFilter = api.vehiclesPage({ state: 'ACTIVE', availability: 'MAINTENANCE', typeId: null });
    expect(await otherFilter({ cursor: first.nextCursor, limit: 100 }).catch((e: ApiPageError) => e.failure.error.code)).toBe('CURSOR_INVALID');
    const otherActor = as({ ...ACTORS.fleet, name: 'fleet-2' });
    expect(await otherActor.vehiclesPage({ state: 'ACTIVE', availability: null, typeId: null })({ cursor: first.nextCursor, limit: 100 }).catch((e: ApiPageError) => e.failure.error.code)).toBe('CURSOR_INVALID');
    // The cursor is echoed unchanged.
    expect(backend.calls.filter((c) => c.query.get('cursor')).every((c) => c.query.get('cursor')!.startsWith('e1.'))).toBe(true);
  });
});

describe('P16.08 — readiness / recovery confirmation by the shift lead; no restriction during recovery', () => {
  /** DRV-01 holding the readiness code (so the refusal is the lead rule, not a missing code). */
  const DRIVER_WITH_CODE: EmActor = { name: 'driver-with-readiness-code', codes: { [EM.h1]: EM_CODES.crewLead }, staffId: EM.driver1 };

  /** The shift-lead context exactly as the shift screen derives it: own personnel + CURRENT rows of the shift's crew. */
  async function leadContextOf(api: AmbulanceApi, crewId: string): Promise<ShiftLeadContext> {
    const own = data(await api.ownPersonnel());
    const members = await all(api.crewMembersPage(crewId, 'CURRENT'), (m) => m.membershipId);
    return shiftLeadContext({ role: missionCrewRole(own, members.items, crewId), status: 'ready' });
  }

  // FCM:44 / FCM:57 readiness "udhëheqës"; FCM:59 403 for the missing authority, 404 outside the context.
  it('readiness: only the lead is offered it and accepted; a crew member with the code is refused 403, another crew 404', async () => {
    const { as } = setup();
    const { shiftId, crewId } = await activeShift(as);
    data(await inspect(as, shiftId, { cleaned: true, restocked: true, checks: PASS_ALL }));
    const shift = data(await as(ACTORS.lead).shift(shiftId));
    const vehicle = await vehicleOf(as(ACTORS.lead), EM.vehicle1);
    const driverContext = await leadContextOf(as(DRIVER_WITH_CODE), crewId);
    expect(driverContext).toBe('notLead');
    expect(await leadContextOf(as(ACTORS.lead), crewId)).toBe('lead');
    expect(shiftCommands(perms(DRIVER_WITH_CODE), shift, vehicle, driverContext)).toEqual(['recordInspection']);
    expect(code(await as(DRIVER_WITH_CODE).run({ kind: 'confirmReadiness', shiftId, version: shift.vehicleVersion }, key()))).toBe('PERMISSION_DENIED');
    expect(code(await as(ACTORS.outsider).run({ kind: 'confirmReadiness', shiftId, version: shift.vehicleVersion }, key()))).toBe('RESOURCE_NOT_FOUND');
    expect(vehicle.availability).toBe('INSPECTION_REQUIRED');
    expect((await vehicleOf(as(ACTORS.lead), EM.vehicle1)).availability).toBe('INSPECTION_REQUIRED');
    data(await as(ACTORS.lead).run({ kind: 'confirmReadiness', shiftId, version: shift.vehicleVersion }, key()));
    expect((await vehicleOf(as(ACTORS.lead), EM.vehicle1)).availability).toBe('AVAILABLE');
  });

  // ATH:44 recovery confirm "Udhëheqësi i turnit"; ATH:100 AMB-TRANS-16 "E refuzon … nga shoferi"; FCM:36 restriction "pa rikuperim".
  it('recovery: the driver is refused 403 and not offered it; no restriction is offered or accepted while RECOVERY_REQUIRED', async () => {
    const { backend, as } = setup();
    const { shiftId, crewId } = await readyShift(as);
    await driveMission(backend, shiftId, 'COMPLETED');
    const availability = as(ACTORS.availability);
    const v = await vehicleOf(availability, EM.vehicle1);
    expect(v.availability).toBe('RECOVERY_REQUIRED');
    expect(vehicleCommands(perms(ACTORS.availability), v)).toEqual([]);
    expect(code(await availability.run({ kind: 'restriction', vehicleId: EM.vehicle1, version: v.version, state: 'UNAVAILABLE' }, key()))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await availability.run({ kind: 'restriction', vehicleId: EM.vehicle1, version: v.version, state: 'INSPECTION_REQUIRED' }, key()))).toBe('BUSINESS_STATE_CONFLICT');
    const lead = as(ACTORS.lead);
    let r = data(await lead.recovery(shiftId));
    data(await lead.run({ kind: 'recordRecoveryInspection', shiftId, version: r.version, cleaned: true, restocked: true, checks: PASS_ALL }, key()));
    r = data(await lead.recovery(shiftId));
    expect(r.readyForConfirmation).toBe(true);
    const driverContext = await leadContextOf(as(DRIVER_WITH_CODE), crewId);
    expect(recoveryCommands(perms(DRIVER_WITH_CODE), r, driverContext)).toEqual(['recordRecoveryInspection']);
    expect(recoveryCommands(perms(ACTORS.lead), r, await leadContextOf(lead, crewId))).toEqual(['recordRecoveryInspection', 'confirmRecovery']);
    expect(code(await as(DRIVER_WITH_CODE).run({ kind: 'confirmRecovery', shiftId, version: r.version }, key()))).toBe('PERMISSION_DENIED');
    expect(code(await as(ACTORS.outsider).run({ kind: 'confirmRecovery', shiftId, version: r.version }, key()))).toBe('RESOURCE_NOT_FOUND');
    expect((await vehicleOf(lead, EM.vehicle1)).availability).toBe('RECOVERY_REQUIRED');
    data(await lead.run({ kind: 'confirmRecovery', shiftId, version: r.version }, key()));
    expect((await vehicleOf(lead, EM.vehicle1)).availability).toBe('AVAILABLE');
  });
});
