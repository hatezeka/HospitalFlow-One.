/**
 * Browser-verification harness backend (synthetic data only; never part of the app bundle).
 *
 * Bundled for Node by `build-backend.mjs` and used by `run.mjs`. It wraps the
 * project's labelled synthetic contract backends:
 *  - `src/test-utils/ops-backend.ts` (Appointment, Cleaning, hospital metadata),
 *    one shared instance for every actor so lifecycles cross actors;
 *  - `src/test-utils/nursing-backend.ts` (P16.05 Doctor and P07 Nurse/Workflow
 *    operations under `/doctors`, `/nursing`, `/workflow`);
 *  - `src/test-utils/emergency-backend.ts` (P16.07 Ambulance, Emergency Dispatch
 *    and Emergency Team, 130 operations), one shared instance answering only the
 *    emergency actors (`em`), whose hospital is the emergency backend's own
 *    synthetic hospital (`5e700000-` prefix);
 * and answers the identity operations with synthetic data. The P16.06 / P16.05
 * identifiers use the reserved synthetic `5e000000-` prefix.
 */
import { createEmergencyBackend, EM, EM_CODES, type EmActor } from '@/test-utils/emergency-backend';
import { bothVersions, dispatchApiAs, DISPATCH_ACTORS, linkMission, registerCase, assignMission, caseVersion } from '@/test-utils/emergency-dispatch-flow';
import { driveMission, flowKey, missionApiAs, MISSION_ACTORS, ok, readyMissionShift } from '@/test-utils/emergency-mission-flow';
import { declareAvailable, teamApiAs, teamStep, TEAM_ACTORS } from '@/test-utils/emergency-team-flow';
import { collectAllPages } from '@/services/pagination/collect-pages';
import { createNursingBackend, DOCTOR_CODES, NUR, NURSE_CODES } from '@/test-utils/nursing-backend';
import { createOpsBackend, OPS, OPS_CODES, type Actor, type SyntheticRequest } from '@/test-utils/ops-backend';
import { OPERATIONS, type OperationId } from '@/services/api/generated/openapi.generated';

const uid = (n: string) => `5e000000-0000-4000-8000-${n.padStart(12, '0')}`;
const emUid = (n: string) => `5e700000-0000-4000-8000-${n.padStart(12, '0')}`;
const H = '/api/v1/hospitals';

/** P16.07: an emergency actor signs in to ONE emergency hospital and is answered by the emergency backend. */
export type EmMembership = { readonly hospitalId: string; readonly membershipId: string; readonly actor: EmActor };
export type HarnessActor = Actor & { readonly userId: string; readonly email: string; readonly displayName: string; readonly em?: EmMembership };

const PATIENT_CODES = ['patient.contact.manage.self', 'encounter.history.read.self', 'workflow.request.read.self', 'workflow.request.create', ...OPS_CODES.patient];

export const ACTORS: Record<string, HarnessActor> = {
  patient: { name: 'patient', userId: uid('9001'), email: 'patient@hf1.invalid', displayName: 'Synthetic Patient', codes: { [OPS.h1]: PATIENT_CODES }, patientId: OPS.patient1 },
  reception: { name: 'reception', userId: uid('9002'), email: 'reception@hf1.invalid', displayName: 'Synthetic Reception', codes: { [OPS.h1]: OPS_CODES.reception }, receptionDepartments: [OPS.dept1] },
  doctor: { name: 'doctor', userId: uid('9003'), email: 'doctor@hf1.invalid', displayName: 'Synthetic Doctor', codes: { [OPS.h1]: OPS_CODES.doctor }, providerId: OPS.doctor1 },
  worker: { name: 'worker', userId: uid('9004'), email: 'worker@hf1.invalid', displayName: 'Synthetic Worker', codes: { [OPS.h1]: OPS_CODES.worker }, workerRecords: [{ staffId: OPS.worker1, departmentId: OPS.dept1 }] },
  supervisor: { name: 'supervisor', userId: uid('9005'), email: 'supervisor@hf1.invalid', displayName: 'Synthetic Supervisor', codes: { [OPS.h1]: OPS_CODES.supervisor }, supervisorDepartments: [OPS.dept1], staffId: OPS.supervisorStaff },
  supervisor2of3: { name: 'supervisor2of3', userId: uid('9006'), email: 'supervisor2@hf1.invalid', displayName: 'Synthetic Supervisor Two', codes: { [OPS.h1]: OPS_CODES.supervisor.filter((c) => c !== 'workflow.task.priority.manage') }, supervisorDepartments: [OPS.dept1], staffId: uid('3102') },
  nurse: { name: 'nurse', userId: uid('9007'), email: 'nurse@hf1.invalid', displayName: 'Synthetic Nurse', codes: { [OPS.h1]: OPS_CODES.nurse }, nurseEncounters: [OPS.enc1] },
  /** P16.05 doctor: exactly the P08 doctor codes (no appointment codes). */
  physician: { name: 'physician', userId: uid('9008'), email: 'physician@hf1.invalid', displayName: 'Synthetic Physician', codes: { [OPS.h1]: [...DOCTOR_CODES] } },
  /** P07 nurse: the full nursing codes (includes encounter.read.assigned, which must not open Doctor: F-02). */
  nurseP07: { name: 'nurseP07', userId: uid('9009'), email: 'nurse.p07@hf1.invalid', displayName: 'Synthetic Ward Nurse', codes: { [OPS.h1]: [...NURSE_CODES] } },
};

// ---------------------------------------------------------------- P16.07 emergency actors
/** Membership of the synthetic receiving hospital (EM.receiving); the backend fixtures define m1 / m2 only. */
const EM_RECEIVING_MEMBERSHIP = emUid('b3');
const EM_HOSPITAL_NAMES: Record<string, string> = { [EM.h1]: 'Synthetic Emergency Hospital', [EM.receiving]: 'Synthetic Receiving Hospital' };

function emActor(key: string, n: string, displayName: string, hospital: 'h1' | 'receiving', codes: readonly string[], staffId?: string): HarnessActor {
  const hospitalId = hospital === 'h1' ? EM.h1 : EM.receiving;
  const actor: EmActor = { name: `web-${key}`, codes: { [hospitalId]: [...codes] }, ...(staffId ? { staffId } : {}) };
  return {
    name: key,
    userId: emUid(n),
    email: `${key.toLowerCase()}.em@hf1.invalid`,
    displayName,
    codes: {},
    em: { hospitalId, membershipId: hospital === 'h1' ? EM.m1 : EM_RECEIVING_MEMBERSHIP, actor },
  };
}

/**
 * P16.07 perspectives, derived only from codes and the server context (`staffId`),
 * exactly the code sets the labelled emergency backend defines (`EM_CODES`).
 */
export const EM_ACTORS: Record<string, HarnessActor> = {
  emFleet: emActor('emFleet', '9101', 'Synthetic Fleet Manager', 'h1', EM_CODES.fleetManager),
  emShifts: emActor('emShifts', '9102', 'Synthetic Shift Manager', 'h1', EM_CODES.shiftManager),
  /** Crew lead of CREW-WEB1 (CLN-01) on AMB-01. */
  emLead: emActor('emLead', '9103', 'Synthetic Crew Lead', 'h1', EM_CODES.missionCrew, EM.clinician1),
  /** Driver of CREW-WEB1 (DRV-01). */
  emDriver: emActor('emDriver', '9104', 'Synthetic Driver', 'h1', EM_CODES.missionDriver, EM.driver1),
  /** Crew lead of CREW-WEB2 (CLN-02) on AMB-02. */
  emLead2: emActor('emLead2', '9105', 'Synthetic Crew Lead Two', 'h1', EM_CODES.missionCrew, EM.clinician2),
  emDispatcher: emActor('emDispatcher', '9106', 'Synthetic Dispatcher', 'h1', EM_CODES.dispatcher),
  emSupervisor: emActor('emSupervisor', '9107', 'Synthetic Dispatch Supervisor', 'h1', EM_CODES.dispatchSupervisor),
  /** The designated classifier of CASE-WEB-2 (human attestation only). */
  emClassifier: emActor('emClassifier', '9108', 'Synthetic Emergency Doctor', 'h1', EM_CODES.emergencyDoctor, EM.edoctor),
  rDoctor: emActor('rDoctor', '9111', 'Synthetic Receiving Doctor', 'receiving', EM_CODES.receivingDoctor, EM.rdoctor),
  rNurse: emActor('rNurse', '9112', 'Synthetic Receiving Nurse', 'receiving', EM_CODES.receivingNurse, EM.rnurse),
  rCoord: emActor('rCoord', '9113', 'Synthetic Team Coordinator', 'receiving', EM_CODES.teamCoordinator, EM.rcoord),
  /** A member of the emergency hospital without any ambulance or emergency code. */
  emOutsider: emActor('emOutsider', '9120', 'Synthetic Cleaner', 'h1', ['cleaning.task.read.assigned', 'cleaning.task.accept']),
};
Object.assign(ACTORS, EM_ACTORS);

const IDENTITY_OPS: OperationId[] = ['getOwnIdentity', 'getOwnProfile', 'listOwnHospitalMemberships', 'getHospitalContext', 'listOwnEffectivePermissions', 'listOwnPatientEncounters'];
const matcher = (op: OperationId) => ({ op, method: OPERATIONS[op].method, re: new RegExp(`^${OPERATIONS[op].path.replace(/\{(\w+)\}/g, '[^/]+')}$`) });
const IDENTITY = IDENTITY_OPS.map(matcher);
const ALL = (Object.keys(OPERATIONS) as OperationId[]).map(matcher);
/** Paths answered by the P16.05 / P07 synthetic backend. */
const NURSING_PREFIXES = [`${H}/doctors/`, `${H}/nursing/`, `${H}/workflow/`];

export type HarnessReply = { status: number; body?: unknown; op: string | null };

export function createHarness(slotStarts: string[]) {
  const backend = createOpsBackend({ actor: ACTORS.patient });
  backend.state.slotStarts[OPS.doctor1] = [...slotStarts];
  backend.state.slotStarts[OPS.doctor2] = [...slotStarts];
  const nursing = createNursingBackend();
  const meta = () => ({ requestId: uid('0000b' + Math.floor(Math.random() * 1e6)) });
  let fixtureKey = 0;

  /** A doctor review requested by the ward nurse for the synthetic physician (fixture acting as another actor). */
  function seedDoctorReview(): { reviewId: string; inboxAssignmentId: string; doctorTaskVersion: () => number } {
    const t = nursing.task();
    t.status = 'IN_PROGRESS';
    nursing.state.assignments[0].assignmentStatus = 'ACCEPTED';
    const r = nursing.route({
      method: 'POST',
      path: `${H}/nursing/tasks/${NUR.task1}/doctor-review`,
      query: new URLSearchParams(),
      headers: { 'Idempotency-Key': `harness-fixture-${++fixtureKey}` },
      body: { version: t.version, destinationDepartmentId: NUR.dept1, reason: 'ASSISTANCE', doctorStaffId: NUR.physician },
    });
    if (r === 'network' || r.status >= 300) throw new Error(`doctor review fixture refused: ${JSON.stringify(r)}`);
    const reviewId = (r.body as { data: { reviewId: string } }).data.reviewId;
    const review = nursing.state.reviews.get(reviewId)!;
    return { reviewId, inboxAssignmentId: review.doctorAssignment!.assignmentId, doctorTaskVersion: () => nursing.task(review.doctorTaskId).version };
  }

  // ---------------------------------------------------------------- P16.07 emergency backend
  /** ONE emergency backend for every emergency actor, so lifecycles cross actors (crew → dispatch → receiving). */
  const em = createEmergencyBackend({ actor: EM_ACTORS.emDispatcher.em!.actor });
  /** Requests of emergency actors outside the emergency operations (recorded; answered 404 by the emergency backend). */
  const emUnrouted: { actor: string; method: string; path: string }[] = [];
  /**
   * One-shot faults for browser requests of emergency actors. `em.fault` applies only to the
   * backend's own fetch path; the harness calls `em.route` directly, so it applies its own.
   */
  const emFaults: { match: (r: SyntheticRequest) => boolean; reply: { status: number; body?: unknown } }[] = [];
  function emFaultOnce(match: (r: SyntheticRequest) => boolean, reply: { status: number; body?: unknown }) {
    emFaults.push({ match, reply });
  }

  function handleEm(actor: HarnessActor, membership: EmMembership, method: string, pathname: string, query: URLSearchParams, headers: Record<string, string>, body: unknown): HarnessReply {
    const opOf = ALL.find((m) => m.method === method && m.re.test(pathname))?.op ?? null;
    const home = headers['X-Hospital-Id'] === membership.hospitalId;
    const denied = (code: string): HarnessReply => ({ status: 403, body: { error: { code, message: 'x' }, meta: meta() }, op: opOf });
    switch (opOf) {
      case 'getOwnIdentity':
        return { status: 200, body: { user: { id: actor.userId, email: actor.email } }, op: opOf };
      case 'getOwnProfile':
        return { status: 200, body: { profile: { id: actor.userId, displayName: actor.displayName, status: 'ACTIVE' } }, op: opOf };
      case 'listOwnHospitalMemberships':
        return { status: 200, body: { hospitals: [{ hospitalId: membership.hospitalId, membershipId: membership.membershipId }] }, op: opOf };
      case 'getHospitalContext':
        return home ? { status: 200, body: { context: { hospitalId: membership.hospitalId, membershipId: membership.membershipId } }, op: opOf } : denied('HOSPITAL_ACCESS_DENIED');
      case 'listOwnEffectivePermissions':
        return { status: 200, body: { permissions: [...(membership.actor.codes[membership.hospitalId] ?? [])] }, op: opOf };
      case 'getHospitalContextMetadata':
        return home
          ? { status: 200, body: { hospital: { hospitalId: membership.hospitalId, name: EM_HOSPITAL_NAMES[membership.hospitalId], timeZone: em.state.zones[membership.hospitalId] } }, op: opOf }
          : denied('HOSPITAL_ACCESS_DENIED');
      case 'listOwnPatientEncounters':
        return denied('PERMISSION_DENIED');
      default:
        break;
    }
    if (!/^\/api\/v1\/hospitals\/(ambulances|emergency-dispatch|emergency-team)(\/|$)/.test(pathname)) emUnrouted.push({ actor: actor.name, method, path: pathname });
    const req: SyntheticRequest = { method, path: pathname, query, headers, body };
    const faultAt = emFaults.findIndex((f) => f.match(req));
    if (faultAt >= 0) {
      const [f] = emFaults.splice(faultAt, 1);
      return { status: f.reply.status, body: f.reply.body, op: opOf };
    }
    em.setActor(membership.actor);
    const reply = em.route(req);
    if (reply === 'network') return { status: 503, op: opOf };
    return { status: reply.status, body: reply.body, op: opOf };
  }

  /** Synthetic upstream facts created through the REAL typed client as the actor each operation needs. */
  type EmFixture = {
    shift1: string;
    shift2: string;
    mission1: string;
    mission1Ref: string;
    mission2: string;
    mission2Ref: string;
    case1: string;
    case1Ref: string;
    case2: string;
    case2Ref: string;
    destination1: string;
    incoming1: string;
  };
  let emFixture: EmFixture | null = null;

  /**
   * CREW-WEB1 (DRV-01 + CLN-01 lead) on AMB-01: ready, mission MSN-WEB-1 driven to TRANSPORTING,
   * linked to CASE-WEB-1, offered to the receiving hospital and acknowledged there, with a crew
   * ETA (± 5 min) and one crew-device position; receiving availability, TEAM-A and acknowledgements.
   * CREW-WEB2 (DRV-02 + CLN-02 lead) on AMB-02: ready; CASE-WEB-2 (priority HIGH, classifier
   * designated) with the dispatch mission EMS-WEB-2 at ASSIGNED.
   */
  async function seedEmergency(): Promise<EmFixture> {
    if (emFixture) return emFixture;
    const s1 = await readyMissionShift(em, { crewCode: 'CREW-WEB1' });
    const mission1 = await driveMission(em, s1.shiftId, 'TRANSPORTING', { reference: 'MSN-WEB-1' });
    const case1 = await registerCase(em, 'CASE-WEB-1');
    await linkMission(em, case1, mission1);
    const d = dispatchApiAs(em, DISPATCH_ACTORS.dispatcher);
    const destination1 = ok(await d.grant(case1, mission1), 'grant').destination!.destinationId;
    const grantId = ok(await d.run({ kind: 'offer', ...(await bothVersions(em, case1, mission1)), destinationId: destination1 }, flowKey()), 'offer').id;
    // The receiving queue read derives the incoming case from the grant (as `offeredIncoming` does).
    await collectAllPages(teamApiAs(em, TEAM_ACTORS.doctor).casesPage, { getKey: (r) => r.incomingId, signal: new AbortController().signal });
    const incoming1 = [...em.state.incoming.values()].find((i) => i.grantId === grantId)!.incomingId;
    ok(await teamStep(em, TEAM_ACTORS.doctor, incoming1, (version) => ({ kind: 'respondToOffer', incomingId: incoming1, version, decision: 'ACKNOWLEDGE' })), 'acknowledge');
    const lead = missionApiAs(em, MISSION_ACTORS.lead);
    const tr = ok(await lead.transport(mission1), 'transport');
    ok(
      await lead.run(
        { kind: 'setEstimate', missionId: mission1, version: tr.version, destinationSelectionId: tr.destination!.destinationSelectionId, arrivalEstimate: new Date(em.now() + 15 * 60_000).toISOString(), uncertaintySeconds: 300 },
        flowKey(),
      ),
      'estimate',
    );
    ok(await missionApiAs(em, MISSION_ACTORS.driver).run({ kind: 'publishPosition', missionId: mission1, latitude: 10.5, longitude: 20.25, accuracyMeters: 12, measuredAt: new Date(em.now() - 5_000).toISOString() }, flowKey()), 'position');
    const { coordinator, doctor, nurse } = TEAM_ACTORS;
    await declareAvailable(em, [doctor, nurse, coordinator], 12);
    ok(await teamStep(em, coordinator, incoming1, (version) => ({ kind: 'assignTeam', incomingId: incoming1, version, teamId: EM.teamA, replacing: null })), 'team');
    for (const a of [doctor, nurse]) ok(await teamStep(em, a, incoming1, (version) => ({ kind: 'acknowledgeAssignment', incomingId: incoming1, version })), `ack ${a.name}`);

    const s2 = await readyMissionShift(em, { vehicleId: EM.vehicle2, driverId: EM.driver2, leadId: EM.clinician2, crewCode: 'CREW-WEB2' });
    const case2 = await registerCase(em, 'CASE-WEB-2');
    ok(await dispatchApiAs(em, DISPATCH_ACTORS.dispatcher).run({ kind: 'coordinate', caseId: case2, version: await caseVersion(em, case2), priority: 'HIGH', classifierStaffId: EM.edoctor }, flowKey()), 'coordinate');
    const mission2 = await assignMission(em, case2, s2.shiftId, 'EMS-WEB-2');
    const ref = (id: string) => em.state.missions.get(id)!.reference;
    emFixture = {
      shift1: s1.shiftId,
      shift2: s2.shiftId,
      mission1,
      mission1Ref: ref(mission1),
      mission2,
      mission2Ref: ref(mission2),
      case1,
      case1Ref: em.state.cases.get(case1)!.reference,
      case2,
      case2Ref: em.state.cases.get(case2)!.reference,
      destination1,
      incoming1,
    };
    return emFixture;
  }

  /** The two mandatory preparations of the incoming case, assigned (coordinator) and recorded PASS (nurse). */
  async function emPreparations(incomingId: string): Promise<void> {
    const { coordinator, nurse } = TEAM_ACTORS;
    for (const definitionId of [EM.prepRoom, EM.prepMonitor]) {
      const preparationId = ok(await teamStep(em, coordinator, incomingId, (version) => ({ kind: 'assignPreparation', incomingId, version, definitionId, staffId: EM.rnurse })), 'prep assign').id;
      ok(await teamStep(em, nurse, incomingId, (version) => ({ kind: 'recordPreparation', incomingId, version, preparationId, result: 'PASS' })), 'prep record');
    }
  }

  /** The crew (CLN-01) arrives at the destination and prepares the handover record (submission is left to the UI). */
  async function emArriveAndPrepare(missionId: string, destinationSelectionId: string): Promise<void> {
    const crew = missionApiAs(em, MISSION_ACTORS.lead);
    ok(await crew.run({ kind: 'arriveDestination', missionId, version: ok(await crew.mission(missionId), 'mission').version, destinationSelectionId }, flowKey()), 'arrive');
    ok(await crew.run({ kind: 'prepareHandover', missionId, version: ok(await crew.mission(missionId), 'mission').version }, flowKey()), 'prepare');
  }

  function handle(actor: HarnessActor, method: string, pathname: string, query: URLSearchParams, headers: Record<string, string>, body: unknown): HarnessReply {
    if (actor.em) return handleEm(actor, actor.em, method, pathname, query, headers, body);
    const ident = IDENTITY.find((m) => m.method === method && m.re.test(pathname));
    const opOf = ALL.find((m) => m.method === method && m.re.test(pathname))?.op ?? null;
    if (ident) {
      const inH1 = headers['X-Hospital-Id'] === OPS.h1;
      switch (ident.op) {
        case 'getOwnIdentity':
          return { status: 200, body: { user: { id: actor.userId, email: actor.email } }, op: ident.op };
        case 'getOwnProfile':
          return { status: 200, body: { profile: { id: actor.userId, displayName: actor.displayName, status: 'ACTIVE' } }, op: ident.op };
        case 'listOwnHospitalMemberships':
          return { status: 200, body: { hospitals: [{ hospitalId: OPS.h1, membershipId: OPS.m1 }] }, op: ident.op };
        case 'getHospitalContext':
          return inH1
            ? { status: 200, body: { context: { hospitalId: OPS.h1, membershipId: OPS.m1 } }, op: ident.op }
            : { status: 403, body: { error: { code: 'HOSPITAL_ACCESS_DENIED', message: 'x' }, meta: meta() }, op: ident.op };
        case 'listOwnEffectivePermissions':
          return { status: 200, body: { permissions: [...(actor.codes[OPS.h1] ?? [])] }, op: ident.op };
        case 'listOwnPatientEncounters':
          if (!actor.patientId) return { status: 403, body: { error: { code: 'PERMISSION_DENIED', message: 'x' }, meta: meta() }, op: ident.op };
          return {
            status: 200,
            body: { data: [{ encounterId: OPS.enc1, type: 'INPATIENT', status: 'ACTIVE', openedAt: '2026-12-01T08:00:00.000Z' }], meta: { ...meta(), pagination: { limit: 20, hasMore: false, nextCursor: null } } },
            op: ident.op,
          };
        default:
          break;
      }
    }
    const req: SyntheticRequest = { method, path: pathname, query, headers, body };
    if (NURSING_PREFIXES.some((p) => pathname.startsWith(p))) {
      nursing.calls.push(req);
      const reply = nursing.route(req);
      if (reply === 'network') return { status: 503, op: opOf };
      return { status: reply.status, body: reply.body, op: opOf };
    }
    backend.setActor(actor);
    backend.calls.push(req);
    const reply = backend.route(req);
    if (reply === 'network') return { status: 503, op: opOf };
    return { status: reply.status, body: reply.body, op: opOf };
  }

  return { backend, nursing, handle, seedDoctorReview, OPS, NUR, em, emUnrouted, emFaultOnce, seedEmergency, emPreparations, emArriveAndPrepare, EM };
}
export { OPERATIONS };
