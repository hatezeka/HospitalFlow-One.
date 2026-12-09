/**
 * P16.07-C scenarios through the REAL typed client (`createApiClient`,
 * generated from the pinned INT-01 snapshot), the REAL runtime validators
 * and the REAL dispatch API (`createDispatchApi`), against the labelled MOCK
 * backend `src/test-utils/emergency-backend.ts` (shared state with the
 * P16.07-A fleet and P16.07-B missions).
 *
 *   F  emergency case and dispatch: registration with unknown identity,
 *      operational coordination, the designated human attestation, incident
 *      location revisions, assignment / link / reassignment / cancellation,
 *      structured messages dispatcher ⇄ current crew, support coordination
 *   G  destination sharing and diversion: scoped grant for the current
 *      destination, receiving-side offers (MOCK D hooks), supersession on a
 *      destination change, revoke of the exact grant, transfer on the published
 *      receiving acceptance (P16.07-D operations)
 *   L  (partial) consequential acts re-read first: a changed case, mission,
 *      designation, destination or grant is refused BEFORE sending
 *   N  (partial) closure needs every obligation resolved; transport
 *      completion is not case closure; a cancellation keeps obligations listed
 *   O  presentation ⇔ authorization on all 25 operations for 6 actors;
 *      hospital isolation
 *   P  idempotency, stale versions and unknown outcomes
 *   Q  pagination beyond 100 cases; cursors bound to the filter
 *
 * Distinct synthetic actors and identifiers (`5e700000-`); synthetic
 * coordinates only. No real dispatch infrastructure, no real backend, no
 * PostgreSQL concurrency is claimed.
 */
import { parseEffectivePermissions } from '@/access/permissions';
import { canPresentOperation } from '@/navigation/operation-access';
import type { ApiResult } from '@/services/api/client/api-client';
import { OPERATIONS, type OperationId } from '@/services/api/generated/openapi.generated';
import { collectAllPages } from '@/services/pagination/collect-pages';
import { createEmergencyBackend, EM, EM_CODES, type EmActor, type EmergencyBackend, type SyntheticRequest } from '@/test-utils/emergency-backend';
import { assignMission, bothVersions, caseVersion, dispatchApiAs, DISPATCH_ACTORS, linkMission, registerCase } from '@/test-utils/emergency-dispatch-flow';
import { driveMission, flowKey, missionApiAs, MISSION_ACTORS, ok, readyMissionShift } from '@/test-utils/emergency-mission-flow';
import { acceptCurrent, confirmAssignment, reviewCurrent, teamApiAs, teamStep, TEAM_ACTORS } from '@/test-utils/emergency-team-flow';

import type { MissionApi, MissionAction } from '../ambulance/mission-api';
import { ApiPageError } from '../care/api-helpers';
import { messageContexts } from '../emergency-dispatch/dispatch-access';
import type { DispatchApi } from '../emergency-dispatch/dispatch-api';
import { DISPATCH_OPERATIONS } from '../emergency-dispatch/dispatch-contracts';
import { canAcknowledge, caseCommands, caseObligations, classificationState, closureOffered, dispatchCancelBlockedNotice, dispatchMissionCommands, sharingCommands } from '../emergency-dispatch/dispatch-presentation';

const { dispatcher: DISPATCHER, supervisor: SUPERVISOR, doctor: DOCTOR, doctor2: DOCTOR2, crewComms: CREW, otherCrew: OTHER_CREW } = DISPATCH_ACTORS;
const { lead: LEAD } = MISSION_ACTORS;
const FLEET: EmActor = { name: 'fleet-c', codes: { [EM.h1]: EM_CODES.fleetManager } };

const code = (r: ApiResult<unknown>) => (r.ok ? 'OK' : r.error.code);
const perms = (a: EmActor) => parseEffectivePermissions(EM.h1, { permissions: a.codes[EM.h1] ?? [] });
const signal = () => new AbortController().signal;
/** Raw typed-client calls (server enforcement without the app's re-read); any JSON body is accepted for the check. */
const anyBody = (b: unknown): b is never => b !== Symbol.for('never');
const posts = (b: EmergencyBackend) => b.calls.filter((c) => c.method !== 'GET');

async function setup() {
  const backend = createEmergencyBackend({ actor: DISPATCHER });
  const { shiftId, crewId } = await readyMissionShift(backend);
  return { backend, shiftId, crewId, d: dispatchApiAs(backend, DISPATCHER), as: (a: EmActor, h: string = EM.h1) => dispatchApiAs(backend, a, h) };
}
/** A second ready shift (AMB-02, DRV-02, CLN-02 lead). */
const secondShift = (backend: EmergencyBackend) => readyMissionShift(backend, { vehicleId: EM.vehicle2, driverId: EM.driver2, leadId: EM.clinician2 });
const caseOf = async (api: DispatchApi, id: string) => ok(await api.case(id), 'case');
const linkedOf = async (api: DispatchApi, caseId: string) => (await collectAllPages(api.missionsPage(caseId), { getKey: (m) => m.missionId, signal: signal() })).items;

/** Crew steps on a (linked) mission through the P16.07-B API, each with a fresh version. */
async function crewStep(backend: EmergencyBackend, action: (version: number) => MissionAction, actor: EmActor = LEAD) {
  const crew: MissionApi = missionApiAs(backend, actor);
  const missionId = action(0).kind === 'createMission' ? '' : (action(0) as { missionId: string }).missionId;
  return ok(await crew.run(action(ok(await crew.mission(missionId), 'mission').version), flowKey()), 'crew step');
}

describe('F — emergency case and dispatch', () => {
  it('registration: unknown patient identity, REPORTED, initial location revision UNKNOWN, timeline entry', async () => {
    const { backend, d } = await setup();
    backend.calls.length = 0;
    const id = ok(await d.run({ kind: 'registerCase', reference: 'CASE-F1', priority: null }, flowKey())).id;
    const sent = posts(backend)[0];
    expect(sent.body).toEqual({ reference: 'CASE-F1', patientIdentity: 'UNKNOWN' });
    const c = await caseOf(d, id);
    expect(c).toMatchObject({ reference: 'CASE-F1', status: 'REPORTED', classifierStaffId: null, classification: null, outcome: null, closedAt: null });
    const locations = await collectAllPages(d.locationsPage(id), { getKey: (l) => l.locationId, signal: signal() });
    expect(locations.items).toEqual([expect.objectContaining({ revision: 0, source: 'UNKNOWN', latitude: null, description: null })]);
    const history = await collectAllPages(d.historyPage(id), { getKey: (e) => e.eventId, signal: signal() });
    expect(history.items.map((e) => e.eventType)).toEqual(['emergency.case.registered']);
    // The same reference cannot open a second case while the first is open (mock rule).
    expect(code(await d.run({ kind: 'registerCase', reference: 'CASE-F1', priority: 'HIGH' }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');
  });

  it('operational priority and designation are dispatcher settings; only the DESIGNATED doctor records the attestation', async () => {
    const { backend, d, as } = await setup();
    const id = await registerCase(backend);
    let c = await caseOf(d, id);
    // No designation yet: the attestation is not offered and the server refuses it.
    expect(classificationState(perms(DOCTOR), c)).toBe('noDesignation');
    expect(caseCommands(perms(DOCTOR), c)).not.toContain('classify');
    expect(code(await as(DOCTOR).run({ kind: 'classify', caseId: id, version: c.version, attestation: 'UNKNOWN', designation: null }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');
    // A person who is not an authorized classifier cannot be designated.
    expect(code(await d.run({ kind: 'coordinate', caseId: id, version: c.version, priority: 'URGENT', classifierStaffId: EM.driver1 }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');
    ok(await d.run({ kind: 'coordinate', caseId: id, version: c.version, priority: 'URGENT', classifierStaffId: EM.edoctor }, flowKey()));
    c = await caseOf(d, id);
    expect(c).toMatchObject({ status: 'COORDINATING', priority: 'URGENT', classifierStaffId: EM.edoctor, classification: null });
    // The dispatcher holds no attestation code: neither offered nor accepted.
    expect(caseCommands(perms(DISPATCHER), c)).not.toContain('classify');
    expect(code(await d.run({ kind: 'classify', caseId: id, version: c.version, attestation: 'HUMAN_ASSESSMENT_RECORDED', designation: EM.edoctor }, flowKey()))).toBe('PERMISSION_DENIED');
    // Another authorized classifier with the same codes is offered the form (codes only) but refused by the server.
    expect(caseCommands(perms(DOCTOR2), c)).toContain('classify');
    expect(code(await as(DOCTOR2).run({ kind: 'classify', caseId: id, version: c.version, attestation: 'HUMAN_ASSESSMENT_RECORDED', designation: EM.edoctor }, flowKey()))).toBe('PERMISSION_DENIED');
    expect((await caseOf(d, id)).classification).toBeNull();
    ok(await as(DOCTOR).run({ kind: 'classify', caseId: id, version: c.version, attestation: 'HUMAN_ASSESSMENT_RECORDED', designation: EM.edoctor }, flowKey()));
    c = await caseOf(d, id);
    expect(c.classification).toMatchObject({ revision: 1, attestation: 'HUMAN_ASSESSMENT_RECORDED' });
    expect(backend.state.cases.get(id)!.classification!.authorStaffId).toBe(EM.edoctor);
    // A second attestation is a new revision (nothing is overwritten silently).
    ok(await as(DOCTOR).run({ kind: 'classify', caseId: id, version: c.version, attestation: 'UNKNOWN', designation: EM.edoctor }, flowKey()));
    expect((await caseOf(d, id)).classification).toMatchObject({ revision: 2, attestation: 'UNKNOWN' });
  });

  it('incident location revisions keep their provenance; only the three published body variants are accepted', async () => {
    const { backend, d } = await setup();
    const id = await registerCase(backend);
    const v = () => caseVersion(backend, id);
    ok(await d.run({ kind: 'recordLocation', caseId: id, version: await v(), location: { source: 'REPORT', description: 'Synthetic street 1' } }, flowKey()));
    ok(await d.run({ kind: 'recordLocation', caseId: id, version: await v(), location: { source: 'DISPATCH_VERIFICATION', latitude: 10.1234567, longitude: 20.7654321, accuracyMeters: 25, description: null } }, flowKey()));
    ok(await d.run({ kind: 'recordLocation', caseId: id, version: await v(), location: { source: 'UNKNOWN' } }, flowKey()));
    const rows = (await collectAllPages(d.locationsPage(id), { getKey: (l) => l.locationId, signal: signal() })).items;
    expect(rows.map((l) => [l.revision, l.source])).toEqual([
      [3, 'UNKNOWN'],
      [2, 'DISPATCH_VERIFICATION'],
      [1, 'REPORT'],
      [0, 'UNKNOWN'],
    ]);
    expect(rows[1]).toMatchObject({ latitude: 10.1234567, longitude: 20.7654321, accuracyMeters: 25, description: null });
    // Bodies outside the published variants are refused by the server.
    const client = backend.client();
    backend.setActor(DISPATCHER);
    const raw = (body: object) => client.call('recordEmergencyDispatchLocation', { hospitalId: EM.h1, pathParams: { caseId: id }, idempotencyKey: flowKey(), body: body as never, validate: anyBody });
    const version = await v();
    expect(code(await raw({ version, source: 'UNKNOWN', description: 'x' }))).toBe('REQUEST_VALIDATION_FAILED');
    expect(code(await raw({ version, source: 'REPORT', accuracyMeters: 10, description: 'x' }))).toBe('REQUEST_VALIDATION_FAILED');
    expect(code(await raw({ version, source: 'REPORT', latitude: 1, longitude: 2, accuracyMeters: 0 }))).toBe('REQUEST_VALIDATION_FAILED');
    expect(await caseVersion(backend, id)).toBe(version);
  });

  it('assignment reserves an eligible shift from the snapshot; the mission is dispatch-governed and starts from the reported location', async () => {
    const { backend, shiftId, d } = await setup();
    const id = await registerCase(backend);
    ok(await d.run({ kind: 'recordLocation', caseId: id, version: await caseVersion(backend, id), location: { source: 'REPORT', latitude: 10.5, longitude: 20.5, accuracyMeters: 50000, description: 'Synthetic square' } }, flowKey()));
    const snapshot = ok(await d.ambulances());
    expect(snapshot).toEqual([expect.objectContaining({ shiftId, vehicleId: EM.vehicle1 })]);
    backend.calls.length = 0;
    const missionId = ok(await d.run({ kind: 'assign', caseId: id, caseVersion: await caseVersion(backend, id), reference: 'EMS-F4', shiftId }, flowKey())).id;
    // Consequential act: the case was read again immediately before the command.
    expect(backend.calls.map((c) => `${c.method} ${c.path.split('/emergency-dispatch')[1]}`).slice(-2)).toEqual([`GET /cases/${id}`, `POST /cases/${id}/missions`]);
    const m = backend.state.missions.get(missionId)!;
    expect(m).toMatchObject({ origin: 'DISPATCH', status: 'ASSIGNED', reference: 'EMS-F4' });
    expect(m.scene).toMatchObject({ source: 'DISPATCH_REPORT', latitude: 10.5, accuracyMeters: null, address: 'Synthetic square' });
    expect(backend.state.vehicles.get(EM.vehicle1)!.currentMissionId).toBe(missionId);
    expect(ok(await d.ambulances())).toEqual([]);
    const [row] = await linkedOf(d, id);
    expect(row).toMatchObject({ missionId, status: 'ASSIGNED', patientIdentity: 'UNKNOWN', destinationId: null, grantId: null, openSupport: 0, activeAllocation: { vehicleId: EM.vehicle1, shiftId } });
    expect((await caseOf(d, id)).status).toBe('COORDINATING');
    // The same shift cannot be reserved twice.
    const other = await registerCase(backend);
    expect(code(await d.run({ kind: 'assign', caseId: other, caseVersion: await caseVersion(backend, other), reference: 'EMS-F4B', shiftId }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');
    // The standalone P16.07-B cancellation refuses a dispatch-governed mission.
    const standalone = missionApiAs(backend, MISSION_ACTORS.dispatcher);
    expect(code(await standalone.run({ kind: 'cancel', missionId, version: m.version, reason: 'DISPATCH_WITHDRAWN' }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');
  });

  it('reassignment preserves the history and is refused after acceptance; cancellation follows the native window', async () => {
    const { backend, shiftId, d } = await setup();
    const second = await secondShift(backend);
    const id = await registerCase(backend);
    const missionId = await assignMission(backend, id, shiftId);
    const tr = ok(await d.mission(id, missionId));
    expect(dispatchMissionCommands(perms(DISPATCHER), await caseOf(d, id), tr)).toEqual(['reassign', 'cancel', 'support']);
    ok(await d.run({ kind: 'reassign', ...(await bothVersions(backend, id, missionId)), shiftId: second.shiftId }, flowKey()));
    expect(backend.state.links.get(missionId)!.previousAllocations).toEqual([expect.objectContaining({ vehicleId: EM.vehicle1, shiftId })]);
    expect(backend.state.vehicles.get(EM.vehicle1)!.currentMissionId).toBeNull();
    expect(backend.state.vehicles.get(EM.vehicle2)!.currentMissionId).toBe(missionId);
    const history = await collectAllPages(d.historyPage(id), { getKey: (e) => e.eventId, signal: signal() });
    expect(history.items.map((e) => e.eventType)).toContain('emergency.mission.reassigned');
    // The crew of the new shift (CLN-02) accepts; reassignment is then refused by the server.
    await crewStep(backend, (v) => ({ kind: 'accept', missionId, version: v }), { ...MISSION_ACTORS.lead, name: 'lead-2', staffId: EM.clinician2 });
    expect(code(await d.run({ kind: 'reassign', ...(await bothVersions(backend, id, missionId)), shiftId }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');
    // Cancellation while ACCEPTED is within the native window.
    ok(await d.run({ kind: 'cancel', ...(await bothVersions(backend, id, missionId)), reason: 'RESOURCE_UNAVAILABLE' }, flowKey()));
    expect(ok(await d.mission(id, missionId))).toMatchObject({ status: 'CANCELLED' });
    expect(backend.state.vehicles.get(EM.vehicle2)!.currentMissionId).toBeNull();
    // A closed mission offers no dispatch command.
    expect(dispatchMissionCommands(perms(DISPATCHER), await caseOf(d, id), ok(await d.mission(id, missionId)))).toEqual([]);
  });

  it('cancellation after departure is refused by the native lifecycle and shown as returned', async () => {
    const { backend, shiftId, d } = await setup();
    const id = await registerCase(backend);
    const missionId = await assignMission(backend, id, shiftId);
    await crewStep(backend, (v) => ({ kind: 'accept', missionId, version: v }));
    await crewStep(backend, (v) => ({ kind: 'depart', missionId, version: v }));
    // Still offered while open: the lifecycle decides.
    expect(dispatchMissionCommands(perms(DISPATCHER), await caseOf(d, id), ok(await d.mission(id, missionId)))).toContain('cancel');
    expect(code(await d.run({ kind: 'cancel', ...(await bothVersions(backend, id, missionId)), reason: 'DISPATCH_WITHDRAWN' }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');
    expect(ok(await d.mission(id, missionId)).status).toBe('EN_ROUTE_TO_SCENE');
  });

  it('linking an existing mission: open and unlinked only; it becomes dispatch-governed', async () => {
    const { backend, shiftId, d } = await setup();
    const standaloneId = await driveMission(backend, shiftId, 'ACCEPTED');
    const a = await registerCase(backend);
    const b = await registerCase(backend);
    await linkMission(backend, a, standaloneId);
    expect(backend.state.missions.get(standaloneId)!.origin).toBe('DISPATCH');
    expect((await linkedOf(d, a)).map((m) => m.missionId)).toEqual([standaloneId]);
    // A mission belongs to one case.
    const mv = ok(await d.ambulanceMission(standaloneId)).version;
    expect(code(await d.run({ kind: 'link', caseId: b, missionId: standaloneId, caseVersion: await caseVersion(backend, b), missionVersion: mv }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');
    // The mission read through the dispatch case is the SAME mission (B's transport projection).
    expect(ok(await d.mission(a, standaloneId))).toMatchObject({ missionId: standaloneId, status: 'ACCEPTED', version: mv });
    // Not linked to case b: not found there.
    expect(code(await d.mission(b, standaloneId))).toBe('RESOURCE_NOT_FOUND');
  });

  it('structured messages reach the CURRENT crew; the audience acknowledges once; nobody else does', async () => {
    const { backend, shiftId, d, as } = await setup();
    const id = await registerCase(backend);
    const missionId = await assignMission(backend, id, shiftId);
    expect(messageContexts(perms(DISPATCHER))).toEqual(['DISPATCH']);
    expect(messageContexts(perms(CREW))).toEqual(['CREW']);
    const version = ok(await d.mission(id, missionId)).version;
    const sent = ok(await d.run({ kind: 'send', caseId: id, missionId, version, context: 'DISPATCH', message: 'STATUS_REQUESTED' }, flowKey())).id;
    // Sending does not advance the mission version (mock assumption).
    expect(ok(await d.mission(id, missionId)).version).toBe(version);
    // The crew lead sees it on the CREW side (its mission version comes from its own mission read).
    const crew = as(CREW);
    const crewVersion = ok(await missionApiAs(backend, CREW).mission(missionId)).version;
    expect(crewVersion).toBe(version);
    const inbox = ok(await crew.messages(id, missionId, 'CREW'));
    expect(inbox).toEqual([expect.objectContaining({ messageId: sent, origin: 'DISPATCH', audience: 'CREW', kind: 'STATUS_REQUESTED', acknowledgedAt: null })]);
    expect(canAcknowledge(perms(CREW), 'CREW', inbox[0])).toBe(true);
    expect(canAcknowledge(perms(DISPATCHER), 'DISPATCH', inbox[0])).toBe(false);
    // Not the audience: refused by the server.
    expect(code(await d.run({ kind: 'acknowledge', caseId: id, missionId, messageId: sent }, flowKey()))).toBe('PERMISSION_DENIED');
    // A clinician of another crew is not the current crew.
    expect(code(await as(OTHER_CREW).messages(id, missionId, 'CREW'))).toBe('PERMISSION_DENIED');
    ok(await crew.run({ kind: 'acknowledge', caseId: id, missionId, messageId: sent }, flowKey()));
    expect(code(await crew.run({ kind: 'acknowledge', caseId: id, missionId, messageId: sent }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');
    // The crew answers; the dispatcher sees it as its audience.
    ok(await crew.run({ kind: 'send', caseId: id, missionId, version: crewVersion, context: 'CREW', message: 'CONTACT_REQUESTED' }, flowKey()));
    const dispatchView = ok(await d.messages(id, missionId, 'DISPATCH'));
    expect(dispatchView.map((x) => [x.origin, x.audience, x.acknowledgedAt === null])).toEqual([
      ['CREW', 'DISPATCH', true],
      ['DISPATCH', 'CREW', false],
    ]);
    // A stale mission version is refused.
    expect(code(await d.run({ kind: 'send', caseId: id, missionId, version: version + 5, context: 'DISPATCH', message: 'COORDINATION_UPDATE' }, flowKey()))).toBe('EXPECTED_VERSION_CONFLICT');
  });

  it('support is requested and resolved by kind on the linked mission; the crew transport timeline shows it', async () => {
    const { backend, shiftId, d } = await setup();
    const id = await registerCase(backend);
    const missionId = await assignMission(backend, id, shiftId);
    ok(await d.run({ kind: 'support', ...(await bothVersions(backend, id, missionId)), support: 'EQUIPMENT', resolve: false }, flowKey()));
    expect(ok(await d.mission(id, missionId)).openSupportRequests).toBe(1);
    expect(code(await d.run({ kind: 'support', ...(await bothVersions(backend, id, missionId)), support: 'EQUIPMENT', resolve: false }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');
    expect(code(await d.run({ kind: 'support', ...(await bothVersions(backend, id, missionId)), support: 'AMBULANCE', resolve: true }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');
    ok(await d.run({ kind: 'support', ...(await bothVersions(backend, id, missionId)), support: 'EQUIPMENT', resolve: true }, flowKey()));
    expect(ok(await d.mission(id, missionId)).openSupportRequests).toBe(0);
    const events = backend.state.missions.get(missionId)!.transportEvents.map((e) => e.eventType);
    expect(events).toEqual(expect.arrayContaining(['ambulance.support.requested', 'ambulance.support.withdrawn']));
  });

  it('monitoring reads the crew-published position and trajectory of the active mission only', async () => {
    const { backend, shiftId, d } = await setup();
    const id = await registerCase(backend);
    const missionId = await assignMission(backend, id, shiftId);
    expect(ok(await d.position(id, missionId)).position).toBeNull();
    await crewStep(backend, (v) => ({ kind: 'accept', missionId, version: v }));
    await crewStep(backend, (v) => ({ kind: 'depart', missionId, version: v }));
    const measuredAt = new Date(backend.now() - 30_000).toISOString();
    ok(await missionApiAs(backend, LEAD).run({ kind: 'publishPosition', missionId, latitude: 10.25, longitude: 20.25, accuracyMeters: 12.5, measuredAt }, flowKey()));
    const read = ok(await d.position(id, missionId));
    expect(read.position).toMatchObject({ latitude: 10.25, accuracyMeters: 12.5, measuredAt, stale: false });
    const from = new Date(backend.now() - 3_600_000).toISOString();
    const to = new Date(backend.now()).toISOString();
    const page = await d.trajectoryPage(id, missionId, { from, to })({ cursor: null, limit: 100 });
    expect(page.items.map((o) => o.latitude)).toEqual([10.25]);
    // A position changes no status or arrival.
    expect(ok(await d.mission(id, missionId))).toMatchObject({ status: 'EN_ROUTE_TO_SCENE', destination: null });
  });
});

describe('G — destination sharing and diversion', () => {
  /** A linked mission in TRANSPORTING with a destination at EM.receiving. */
  async function transporting() {
    const s = await setup();
    const missionId = await driveMission(s.backend, s.shiftId, 'TRANSPORTING');
    const caseId = await registerCase(s.backend);
    await linkMission(s.backend, caseId, missionId);
    return { ...s, caseId, missionId };
  }

  it('a grant is scoped to the current destination; the receiving side sees the offer; revoke ends exactly that grant', async () => {
    const { backend, d, caseId, missionId } = await transporting();
    let s = ok(await d.grant(caseId, missionId));
    const tr = ok(await d.mission(caseId, missionId));
    expect(s.destination).toEqual({ destinationId: tr.destination!.destinationSelectionId, receivingHospitalId: EM.receiving });
    expect(s.grant).toBeNull();
    expect(sharingCommands(perms(DISPATCHER), await caseOf(d, caseId), tr, s)).toEqual(['offer']);
    const grantId = ok(await d.run({ kind: 'offer', ...(await bothVersions(backend, caseId, missionId)), destinationId: s.destination!.destinationId }, flowKey())).id;
    s = ok(await d.grant(caseId, missionId));
    expect(s.grant).toMatchObject({ grantId, status: 'OFFERED', scope: 'EMERGENCY_COORDINATION_V1', version: 1, endedAt: null });
    // A second grant for the same destination is refused while one has not ended.
    expect(code(await d.run({ kind: 'offer', ...(await bothVersions(backend, caseId, missionId)), destinationId: s.destination!.destinationId }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');
    // P16.07-D hook: the receiving hospital sees exactly this offer and acknowledges it.
    expect(backend.sharing.offersFor(EM.receiving)).toEqual([expect.objectContaining({ grantId, caseId, missionId, hospitalId: EM.h1, destinationId: s.destination!.destinationId, status: 'OFFERED' })]);
    backend.sharing.acknowledge(grantId);
    s = ok(await d.grant(caseId, missionId));
    expect(s.grant).toMatchObject({ status: 'ACKNOWLEDGED', version: 2 });
    expect(sharingCommands(perms(DISPATCHER), await caseOf(d, caseId), ok(await d.mission(caseId, missionId)), s)).toEqual(['revoke']);
    ok(await d.run({ kind: 'revoke', caseId, missionId, grantId, version: 2 }, flowKey()));
    s = ok(await d.grant(caseId, missionId));
    expect(s.grant).toMatchObject({ grantId, status: 'REVOKED' });
    expect(s.grant!.endedAt).not.toBeNull();
    expect(backend.sharing.offersFor(EM.receiving)).toEqual([]);
    // A revoked grant is not revoked again; a new one may be offered for the same current destination.
    expect(code(await d.run({ kind: 'revoke', caseId, missionId, grantId, version: s.grant!.version }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');
    expect(sharingCommands(perms(DISPATCHER), await caseOf(d, caseId), ok(await d.mission(caseId, missionId)), s)).toEqual(['offer']);
  });

  it('diversion: a destination change supersedes the grant; the old grant cannot be revoked; a new one is offered for the new destination', async () => {
    const { backend, d, caseId, missionId } = await transporting();
    const first = ok(await d.grant(caseId, missionId)).destination!;
    const grantId = ok(await d.run({ kind: 'offer', ...(await bothVersions(backend, caseId, missionId)), destinationId: first.destinationId }, flowKey())).id;
    // The crew diverts (ambulance-side destination change).
    await crewStep(backend, (v) => ({ kind: 'selectDestination', missionId, version: v, receivingHospitalId: EM.h2 }));
    expect(backend.state.grants.get(grantId)).toMatchObject({ status: 'SUPERSEDED' });
    const s = ok(await d.grant(caseId, missionId));
    expect(s.destination).toMatchObject({ receivingHospitalId: EM.h2 });
    expect(s.destination!.destinationId).not.toBe(first.destinationId);
    expect(s.grant).toBeNull();
    expect(backend.sharing.offersFor(EM.receiving)).toEqual([]);
    expect(code(await d.run({ kind: 'revoke', caseId, missionId, grantId, version: backend.state.grants.get(grantId)!.version }, flowKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    // An offer naming the OLD destination is refused locally (re-read) and by the server.
    const client = backend.client();
    backend.setActor(DISPATCHER);
    const both = await bothVersions(backend, caseId, missionId);
    expect(
      code(await client.call('offerEmergencyDispatchSharing', { hospitalId: EM.h1, pathParams: { caseId, missionId }, idempotencyKey: flowKey(), body: { caseVersion: both.caseVersion, missionVersion: both.missionVersion, destinationId: first.destinationId }, validate: anyBody })),
    ).toBe('BUSINESS_STATE_CONFLICT');
    const second = ok(await d.run({ kind: 'offer', ...both, destinationId: s.destination!.destinationId }, flowKey())).id;
    expect(backend.sharing.offersFor(EM.h2).map((g) => g.grantId)).toEqual([second]);
    const history = await collectAllPages(d.historyPage(caseId), { getKey: (e) => e.eventId, signal: signal() });
    expect(history.items.map((e) => e.eventType)).toEqual(expect.arrayContaining(['emergency.sharing.offered', 'emergency.sharing.superseded']));
  });

  // P16.07-D replaced the MOCK `backend.receiving.acceptHandover` hook used here by the published Emergency Team
  // operations (stronger: the receiving acknowledgement, arrival observation, review and acceptance are real calls).
  it('the receiving acceptance transfers the grant of the current destination', async () => {
    const { backend, d, caseId, missionId } = await transporting();
    const dest = ok(await d.grant(caseId, missionId)).destination!;
    const grantId = ok(await d.run({ kind: 'offer', ...(await bothVersions(backend, caseId, missionId)), destinationId: dest.destinationId }, flowKey())).id;
    await crewStep(backend, (v) => ({ kind: 'arriveDestination', missionId, version: v, destinationSelectionId: dest.destinationId }));
    await crewStep(backend, (v) => ({ kind: 'prepareHandover', missionId, version: v }));
    const lead = missionApiAs(backend, LEAD);
    const handoverId = ok(await lead.handover(missionId)).handover!.handoverId;
    await crewStep(backend, (v) => ({ kind: 'submitHandover', missionId, version: v, handoverId }));
    // The stand-in hook is refused for a mission with a published receiving path.
    expect(() => backend.receiving.acceptHandover(missionId, 1)).toThrow(/published receiving path/);
    await teamApiAs(backend, TEAM_ACTORS.doctor).casesPage({ cursor: null, limit: 20 });
    const incomingId = [...backend.state.incoming.values()].find((i) => i.grantId === grantId)!.incomingId;
    ok(await teamStep(backend, TEAM_ACTORS.doctor, incomingId, (version) => ({ kind: 'respondToOffer', incomingId, version, decision: 'ACKNOWLEDGE' })));
    ok(await teamStep(backend, TEAM_ACTORS.nurse, incomingId, (version) => ({ kind: 'observeArrival', incomingId, version, observation: 'OBSERVED' })));
    // P16.08 (EHT:59, EHT:92): the accepting doctor is a confirmed member of the current team assignment;
    // P16.08 INT-22 (EHT:53): the review is authored by a confirmed member too, so the confirmation comes first.
    await confirmAssignment(backend, incomingId);
    ok(await reviewCurrent(backend, incomingId));
    ok(await acceptCurrent(backend, incomingId));
    expect(ok(await d.grant(caseId, missionId)).grant).toMatchObject({ grantId, status: 'TRANSFERRED' });
    expect(ok(await d.mission(caseId, missionId))).toMatchObject({ custody: 'TRANSFERRED' });
  });
});

describe('L — consequential acts re-read first (partial)', () => {
  it('a changed case version, designation, mission version or grant is refused BEFORE sending; nothing is resubmitted', async () => {
    const { backend, shiftId, d, as } = await setup();
    const id = await registerCase(backend);
    const reviewed = await caseOf(d, id);
    // Someone else changes the case after the dispatcher reviewed it.
    ok(await d.run({ kind: 'recordLocation', caseId: id, version: reviewed.version, location: { source: 'REPORT', description: 'Synthetic place' } }, flowKey()));
    backend.calls.length = 0;
    const r = await d.run({ kind: 'assign', caseId: id, caseVersion: reviewed.version, reference: 'EMS-L1', shiftId }, flowKey());
    expect(code(r)).toBe('EXPECTED_VERSION_CONFLICT');
    expect(posts(backend)).toEqual([]);
    expect([...backend.state.missions.values()]).toEqual([]);
    // The designation the doctor reviewed changed: refused before sending.
    const v = await caseVersion(backend, id);
    ok(await d.run({ kind: 'coordinate', caseId: id, version: v, priority: 'HIGH', classifierStaffId: EM.edoctor }, flowKey()));
    const designatedVersion = await caseVersion(backend, id);
    backend.calls.length = 0;
    expect(code(await as(DOCTOR).run({ kind: 'classify', caseId: id, version: designatedVersion, attestation: 'UNKNOWN', designation: EM.edoctor2 }, flowKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    expect(posts(backend)).toEqual([]);
    // A changed mission version (the crew accepted) refuses the reviewed cancellation locally.
    const missionId = await assignMission(backend, id, shiftId);
    const both = await bothVersions(backend, id, missionId);
    await crewStep(backend, (x) => ({ kind: 'accept', missionId, version: x }));
    backend.calls.length = 0;
    expect(code(await d.run({ kind: 'cancel', ...both, reason: 'DISPATCH_WITHDRAWN' }, flowKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    expect(posts(backend)).toEqual([]);
    expect(ok(await d.mission(id, missionId)).status).toBe('ACCEPTED');
  });

  it('a revoke for a grant whose version changed (receiver acknowledged) is refused locally; the server also enforces the grant version', async () => {
    const s = await setup();
    const missionId = await driveMission(s.backend, s.shiftId, 'TRANSPORTING');
    const caseId = await registerCase(s.backend);
    await linkMission(s.backend, caseId, missionId);
    const dest = ok(await s.d.grant(caseId, missionId)).destination!;
    const grantId = ok(await s.d.run({ kind: 'offer', ...(await bothVersions(s.backend, caseId, missionId)), destinationId: dest.destinationId }, flowKey())).id;
    s.backend.sharing.acknowledge(grantId);
    s.backend.calls.length = 0;
    expect(code(await s.d.run({ kind: 'revoke', caseId, missionId, grantId, version: 1 }, flowKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    expect(posts(s.backend)).toEqual([]);
    const client = s.backend.client();
    s.backend.setActor(DISPATCHER);
    expect(code(await client.call('revokeEmergencyDispatchSharing', { hospitalId: EM.h1, pathParams: { caseId, missionId, grantId }, idempotencyKey: flowKey(), body: { version: 1 }, validate: anyBody }))).toBe('EXPECTED_VERSION_CONFLICT');
    expect(s.backend.state.grants.get(grantId)!.status).toBe('ACKNOWLEDGED');
  });
});

describe('N — closure obligations; transport completion is not case closure (partial)', () => {
  it('open missions, open support and held allocations block closure and stay listed; completion does not close the case', async () => {
    const { backend, shiftId, d, as } = await setup();
    const id = await registerCase(backend);
    const missionId = await assignMission(backend, id, shiftId);
    ok(await d.run({ kind: 'support', ...(await bothVersions(backend, id, missionId)), support: 'CLINICAL_PERSONNEL', resolve: false }, flowKey()));
    const supervisor = as(SUPERVISOR);
    let rows = await linkedOf(supervisor, id);
    expect(caseObligations(rows)).toEqual([{ missionId, items: ['missionOpen', 'supportOpen', 'allocationHeld'] }]);
    expect(closureOffered(perms(SUPERVISOR), await caseOf(supervisor, id), { complete: true, rows })).toBe(false);
    expect(code(await supervisor.run({ kind: 'close', caseId: id, version: await caseVersion(backend, id), outcome: 'REPORT_WITHDRAWN' }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');
    // P16.08 reconciliation replacement of "the dispatcher cancels the mission: the open support stays listed as an
    // obligation" (the cancellation SUCCEEDED with open support): DSP:69 "`cancel_dispatch_mission` … delegon anulimin në
    // lifecycle-in native të Ambulance, i cili mbron … mbështetjen e pazgjidhur" and DSP:107 ("Detyrimet dhe gjendjet e
    // misionit u nënshtrohen kushteve native"). Cancellation is not offered, the open support is shown as the blocker,
    // the server refuses 409 and changes nothing; the case stays unclosable; after the support is resolved the
    // cancellation succeeds and no obligation remains.
    const tr = ok(await d.mission(id, missionId));
    expect(dispatchMissionCommands(perms(DISPATCHER), await caseOf(d, id), tr)).not.toContain('cancel');
    expect(dispatchCancelBlockedNotice(perms(DISPATCHER), await caseOf(d, id), tr)).toBe(true);
    expect(code(await d.run({ kind: 'cancel', ...(await bothVersions(backend, id, missionId)), reason: 'DISPATCH_WITHDRAWN' }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');
    expect(ok(await d.mission(id, missionId))).toMatchObject({ status: 'ASSIGNED', openSupportRequests: 1 });
    rows = await linkedOf(supervisor, id);
    expect(caseObligations(rows)).toEqual([{ missionId, items: ['missionOpen', 'supportOpen', 'allocationHeld'] }]);
    expect(code(await supervisor.run({ kind: 'close', caseId: id, version: await caseVersion(backend, id), outcome: 'REPORT_WITHDRAWN' }, flowKey()))).toBe('BUSINESS_STATE_CONFLICT');
    ok(await d.run({ kind: 'support', ...(await bothVersions(backend, id, missionId)), support: 'CLINICAL_PERSONNEL', resolve: true }, flowKey()));
    const resolved = ok(await d.mission(id, missionId));
    expect(dispatchMissionCommands(perms(DISPATCHER), await caseOf(d, id), resolved)).toContain('cancel');
    expect(dispatchCancelBlockedNotice(perms(DISPATCHER), await caseOf(d, id), resolved)).toBe(false);
    ok(await d.run({ kind: 'cancel', ...(await bothVersions(backend, id, missionId)), reason: 'DISPATCH_WITHDRAWN' }, flowKey()));
    rows = await linkedOf(supervisor, id);
    expect(caseObligations(rows)).toEqual([]);
    // Incomplete read: never offered.
    expect(closureOffered(perms(SUPERVISOR), await caseOf(supervisor, id), { complete: false, rows })).toBe(false);
    expect(closureOffered(perms(SUPERVISOR), await caseOf(supervisor, id), { complete: true, rows })).toBe(true);
    // The dispatcher is not the closing authority.
    expect(closureOffered(perms(DISPATCHER), await caseOf(d, id), { complete: true, rows })).toBe(false);
    expect(code(await d.run({ kind: 'close', caseId: id, version: await caseVersion(backend, id), outcome: 'REPORT_WITHDRAWN' }, flowKey()))).toBe('PERMISSION_DENIED');
    ok(await supervisor.run({ kind: 'close', caseId: id, version: await caseVersion(backend, id), outcome: 'REPORT_WITHDRAWN' }, flowKey()));
    expect(await caseOf(supervisor, id)).toMatchObject({ status: 'CANCELLED', outcome: 'REPORT_WITHDRAWN' });
    expect(caseCommands(perms(DISPATCHER), await caseOf(d, id))).toEqual([]);
  });

  it('a completed transport leaves the case open until the separate closure', async () => {
    const { backend, shiftId, d, as } = await setup();
    const missionId = await driveMission(backend, shiftId, 'TRANSPORTING');
    const id = await registerCase(backend);
    await linkMission(backend, id, missionId);
    const dest = ok(await d.mission(id, missionId)).destination!.destinationSelectionId;
    await crewStep(backend, (v) => ({ kind: 'arriveDestination', missionId, version: v, destinationSelectionId: dest }));
    await crewStep(backend, (v) => ({ kind: 'prepareHandover', missionId, version: v }));
    const lead = missionApiAs(backend, LEAD);
    const handoverId = ok(await lead.handover(missionId)).handover!.handoverId;
    await crewStep(backend, (v) => ({ kind: 'submitHandover', missionId, version: v, handoverId }));
    backend.receiving.acceptHandover(missionId, ok(await lead.handover(missionId)).handover!.receivingRevision!.handoverVersion);
    await crewStep(backend, (v) => ({ kind: 'complete', missionId, version: v }));
    expect(ok(await d.mission(id, missionId)).status).toBe('COMPLETED');
    const c = await caseOf(d, id);
    expect(c).toMatchObject({ status: 'COORDINATING', closedAt: null });
    const supervisor = as(SUPERVISOR);
    const rows = await linkedOf(supervisor, id);
    expect(caseObligations(rows)).toEqual([]);
    ok(await supervisor.run({ kind: 'close', caseId: id, version: c.version, outcome: 'COORDINATION_FINISHED' }, flowKey()));
    expect(await caseOf(supervisor, id)).toMatchObject({ status: 'CLOSED', outcome: 'COORDINATION_FINISHED' });
  });
});

describe('O — authorization and hospital isolation on all 25 operations', () => {
  const probe = (op: OperationId): SyntheticRequest => ({
    method: OPERATIONS[op].method,
    path: OPERATIONS[op].path.replace(/\{\w+\}/g, EM.vehicle1),
    query: new URLSearchParams(op === 'listEmergencyDispatchTrajectory' ? { from: '2027-03-27T21:00:00.000Z', to: '2027-03-27T22:00:00.000Z' } : {}),
    headers: { 'X-Hospital-Id': EM.h1, 'Idempotency-Key': flowKey() },
    body: OPERATIONS[op].hasRequestBody ? {} : undefined,
  });
  const ACTORS = { dispatcher: DISPATCHER, supervisor: SUPERVISOR, doctor: DOCTOR, crew: CREW, lead: LEAD, fleet: FLEET };

  it.each(Object.keys(ACTORS) as (keyof typeof ACTORS)[])('client presentation and server authorization agree for %s on all 25 operations', (name) => {
    const backend = createEmergencyBackend({ actor: ACTORS[name] });
    const ops = Object.values(DISPATCH_OPERATIONS);
    expect(ops).toHaveLength(25);
    expect(new Set(ops).size).toBe(25);
    for (const op of ops) {
      expect(OPERATIONS[op].path.startsWith('/api/v1/hospitals/emergency-dispatch')).toBe(true);
      const reply = backend.route(probe(op));
      const denied = reply !== 'network' && reply.status === 403;
      expect({ op, offered: canPresentOperation(perms(ACTORS[name]), op) }).toEqual({ op, offered: !denied });
    }
    expect(backend.unimplemented).toEqual([]);
  });

  it('several operations need codes from BOTH domains: one domain alone is neither offered nor accepted', async () => {
    const { backend, shiftId } = await setup();
    const id = await registerCase(backend);
    const emergencyOnly: EmActor = { name: 'emergency-only', codes: { [EM.h1]: EM_CODES.dispatcher.filter((c) => c.startsWith('emergency.')) } };
    expect(canPresentOperation(perms(emergencyOnly), 'assignEmergencyDispatchMission')).toBe(false);
    const api = dispatchApiAs(backend, emergencyOnly);
    expect(code(await api.run({ kind: 'assign', caseId: id, caseVersion: await caseVersion(backend, id), reference: 'EMS-O1', shiftId }, flowKey()))).toBe('PERMISSION_DENIED');
    expect(await api.missionsPage(id)({ cursor: null, limit: 20 }).then(() => 'OK', (e: ApiPageError) => e.failure.error.code)).toBe('PERMISSION_DENIED');
  });

  it('another hospital is refused and a foreign case identifier is not found', async () => {
    const { backend, as } = await setup();
    const id = await registerCase(backend);
    expect(code(await as(DISPATCHER, EM.h2).case(id))).toBe('HOSPITAL_ACCESS_DENIED');
    const two: EmActor = { name: 'two-hospitals', codes: { [EM.h1]: EM_CODES.dispatcher, [EM.h2]: EM_CODES.dispatcher } };
    expect(code(await as(two, EM.h2).case(id))).toBe('RESOURCE_NOT_FOUND');
    expect((await as(two, EM.h2).casesPage('ALL')({ cursor: null, limit: 100 })).items).toEqual([]);
    expect(ok(await as(two, EM.h2).ambulances())).toEqual([]);
  });
});

describe('P — idempotency, stale versions and unknown outcomes', () => {
  it('a lost registration is replayed with the SAME key: one case; a different payload under that key is refused', async () => {
    const { backend, d } = await setup();
    const k = flowKey();
    backend.loseResponse((r) => r.method === 'POST' && r.path.endsWith('/emergency-dispatch/cases'));
    const lost = await d.run({ kind: 'registerCase', reference: 'CASE-P1', priority: 'HIGH' }, k);
    expect(!lost.ok && lost.outcomeUnknown).toBe(true);
    const replay = ok(await d.run({ kind: 'registerCase', reference: 'CASE-P1', priority: 'HIGH' }, k));
    expect([...backend.state.cases.values()].map((c) => c.caseId)).toEqual([replay.id]);
    expect(code(await d.run({ kind: 'registerCase', reference: 'CASE-P1', priority: 'LOW' }, k))).toBe('IDEMPOTENCY_CONFLICT');
  });

  it('a stale case version is refused by the server and changes nothing', async () => {
    const { backend, d } = await setup();
    const id = await registerCase(backend);
    const before = await caseOf(d, id);
    expect(code(await d.run({ kind: 'coordinate', caseId: id, version: before.version + 1, priority: 'LOW', classifierStaffId: null }, flowKey()))).toBe('EXPECTED_VERSION_CONFLICT');
    expect(await caseOf(d, id)).toEqual(before);
  });

  it('every dispatch command carries X-Hospital-Id and an Idempotency-Key; reads carry none', async () => {
    const { backend, shiftId } = await setup();
    backend.calls.length = 0;
    const id = await registerCase(backend);
    const missionId = await assignMission(backend, id, shiftId);
    const d = dispatchApiAs(backend, DISPATCHER);
    ok(await d.run({ kind: 'send', caseId: id, missionId, version: ok(await d.mission(id, missionId)).version, context: 'DISPATCH', message: 'CONTACT_REQUESTED' }, flowKey()));
    const dispatchCalls = backend.calls.filter((c) => c.path.includes('/emergency-dispatch'));
    expect(dispatchCalls.length).toBeGreaterThan(5);
    for (const c of dispatchCalls) {
      expect(c.headers['X-Hospital-Id']).toBe(EM.h1);
      if (c.method !== 'GET') expect(c.headers['Idempotency-Key']).toMatch(/^5e700000-/);
      else expect(c.headers['Idempotency-Key']).toBeUndefined();
    }
    expect(backend.unimplemented).toEqual([]);
  });
});

describe('Q — pagination beyond 100 cases', () => {
  it('traverses 130 cases with opaque cursors; OPEN / ALL filters; a cursor is bound to its filter', async () => {
    const { backend, d } = await setup();
    const supervisor = dispatchApiAs(backend, SUPERVISOR);
    for (let i = 0; i < 130; i += 1) {
      const id = ok(await d.run({ kind: 'registerCase', reference: `CASE-Q${i}`, priority: null }, flowKey())).id;
      if (i % 2 === 1) ok(await supervisor.run({ kind: 'close', caseId: id, version: await caseVersion(backend, id), outcome: 'REPORT_WITHDRAWN' }, flowKey()));
    }
    const all = await collectAllPages(d.casesPage('ALL'), { getKey: (c) => c.caseId, signal: signal(), limit: 100 });
    expect(all).toMatchObject({ truncated: false, pages: 2 });
    expect(new Set(all.items.map((c) => c.caseId)).size).toBe(130);
    const open = await collectAllPages(d.casesPage('OPEN'), { getKey: (c) => c.caseId, signal: signal() });
    expect(open.items).toHaveLength(65);
    expect(open.items.every((c) => c.status === 'REPORTED')).toBe(true);
    const first = await d.casesPage('ALL')({ cursor: null, limit: 100 });
    expect(await d.casesPage('OPEN')({ cursor: first.nextCursor, limit: 100 }).catch((e: ApiPageError) => e.failure.error.code)).toBe('CURSOR_INVALID');
    // A cursor is bound to the actor as well.
    expect(await supervisor.casesPage('ALL')({ cursor: first.nextCursor, limit: 100 }).catch((e: ApiPageError) => e.failure.error.code)).toBe('CURSOR_INVALID');
  });
});
