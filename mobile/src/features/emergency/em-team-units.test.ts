/**
 * P16.07-D unit checks: the Emergency Team inventory against the generated
 * contract, the screen ↔ operation mapping total (130 rows, each Emergency
 * operation exactly once), fail-closed projections, perspectives and command
 * rules from codes only, the acceptance blockers, review bodies, the re-read
 * set, resumable paths and em.* key parity for every dynamic key.
 * Synthetic identifiers only.
 */
import fs from 'node:fs';
import path from 'node:path';

import { parseEffectivePermissions } from '@/access/permissions';
import type { Instant } from '@/design-system/components/forms/date-time-values';
import { emEn } from '@/localization/resources/em.en';
import { emSq } from '@/localization/resources/em.sq';
import { isResumablePath } from '@/navigation/route-targets';
import { workspaceById } from '@/navigation/workspace-catalog';
import { OPERATIONS, type OperationId } from '@/services/api/generated/openapi.generated';
import { EM, EM_CODES } from '@/test-utils/emergency-backend';

import { canRelease, canReplaceRoom, teamPerspectives, teamScreens } from '../emergency-team/team-access';
import { acceptableAt, REVALIDATED_TEAM_ACTIONS, reviewBody } from '../emergency-team/team-api';
import {
  ARRIVAL_OBSERVATIONS,
  INCOMING_STATUSES,
  PREPARATION_RESULTS,
  RELEASE_RESOURCES,
  REVIEW_ACTIONS,
  REVIEW_REASONS,
  SPECIALIST_STATUSES,
  TEAM_OPERATIONS,
  toIncomingCase,
  toIncomingRow,
  type HandoverEvidence,
  type IncomingCase,
} from '../emergency-team/team-contracts';
import { acceptanceBlockers, alertCommands, offerCommands, releaseOptions, reviewOffered, specialistCommands } from '../emergency-team/team-presentation';

const ROOT = path.resolve(__dirname, '../../..');
const perms = (...codes: string[]) => parseEffectivePermissions(EM.receiving, { permissions: codes });
const codesOf = (k: keyof typeof EM_CODES) => perms(...EM_CODES[k]);
const T0 = '2027-03-27T22:00:00.000Z' as Instant;

const row = { incomingId: EM.vehicle1, hospitalId: EM.receiving, departmentId: EM.deptEd, status: 'ACKNOWLEDGED', version: 4, createdAt: T0, acknowledgedAt: T0 };
const kase = (over: Partial<IncomingCase> = {}): IncomingCase => ({ ...(row as IncomingCase), mission: null, teamAssignmentId: null, roomReservationId: null, ready: false, latestArrival: null, ...over });
const evidence = (over: Partial<HandoverEvidence> = {}): HandoverEvidence => ({
  version: 4,
  handoverVersion: 2,
  incomingId: EM.vehicle1,
  hospitalId: EM.receiving,
  senderHospitalId: EM.h1,
  caseId: EM.vehicle2,
  missionId: EM.vehicle2,
  destinationId: EM.vehicle2,
  handoverId: EM.vehicle2,
  submittedAt: T0,
  clarificationRequired: false,
  effectiveReview: { reviewId: EM.vehicle2, handoverVersion: 2, incomingVersion: 4, reviewerStaffId: EM.rdoctor, action: 'REVIEWED', reason: null, recordedAt: T0 },
  careEvidence: [],
  ready: false,
  latestArrival: null,
  ...over,
});

describe('inventory and the screen ↔ operation mapping', () => {
  it('TEAM_OPERATIONS is exactly the 39 published /emergency-team operations and the emergencyTeam workspace', () => {
    const published = (Object.keys(OPERATIONS) as OperationId[]).filter((id) => OPERATIONS[id].path.startsWith('/api/v1/hospitals/emergency-team/'));
    const inventory = Object.values(TEAM_OPERATIONS);
    expect(new Set(inventory).size).toBe(39);
    expect([...inventory].sort()).toEqual([...published].sort());
    expect([...workspaceById('emergencyTeam').operations].sort()).toEqual([...published].sort());
  });

  it('SCREEN_OPERATION_MAPPING lists every Emergency operation exactly once (130 rows)', () => {
    const doc = fs.readFileSync(path.join(ROOT, 'docs/p16-07/SCREEN_OPERATION_MAPPING.md'), 'utf8');
    const rows = doc
      .split(/\r?\n/)
      .map((l) => /^\| ([a-z][A-Za-z]+) \|/.exec(l)?.[1])
      .filter((id): id is string => !!id && id !== 'operationId');
    expect(rows).toHaveLength(130);
    expect(new Set(rows).size).toBe(130);
    const expected = [...workspaceById('ambulances').operations, ...workspaceById('dispatch').operations, ...workspaceById('emergencyTeam').operations];
    expect([...rows].sort()).toEqual([...expected].sort());
    for (const id of rows) expect(OPERATIONS[id as OperationId]).toBeDefined();
  });
});

describe('fail-closed projections', () => {
  it('accepts the published row and rejects unknown enums, versions and instants', () => {
    expect(toIncomingRow(row)).toEqual(row);
    expect(toIncomingRow({ ...row, extra: 'dropped' })).toEqual(row);
    expect(toIncomingRow({ ...row, status: 'TRANSFERRED' })).toBeNull();
    expect(toIncomingRow({ ...row, version: -1 })).toBeNull();
    expect(toIncomingRow({ ...row, createdAt: 'yesterday' })).toBeNull();
    expect(toIncomingRow({ ...row, incomingId: 'not-a-uuid' })).toBeNull();
  });

  it('a case whose nested mission context does not project fails closed as a whole', () => {
    const base = { ...row, mission: null, teamAssignmentId: null, roomReservationId: null, ready: false, latestArrival: null };
    expect(toIncomingCase(base)).not.toBeNull();
    expect(toIncomingCase({ ...base, mission: { caseId: EM.vehicle2 } })).toBeNull();
    expect(toIncomingCase({ ...base, latestArrival: { observation: 'GPS' } })).toBeNull();
  });
});

describe('perspectives and screens from codes only', () => {
  it('the doctor, nurse, coordinator and unit administrator are code sets; role-like labels grant nothing', () => {
    expect(teamPerspectives(codesOf('receivingDoctor'))).toEqual(expect.arrayContaining(['handoverReviewer', 'handoverAcceptor', 'arrivalObserver']));
    expect(teamPerspectives(codesOf('receivingNurse'))).not.toContain('handoverAcceptor');
    expect(teamPerspectives(codesOf('teamCoordinator'))).toEqual(expect.arrayContaining(['teamCoordinator', 'roomCoordinator']));
    expect(teamPerspectives(codesOf('unitAdministrator'))).toContain('unitAdministrator');
    expect(teamPerspectives(perms('EMERGENCY_DOCTOR', 'emergency_doctor', 'role.emergency.doctor'))).toEqual([]);
    expect(Object.values(teamScreens(perms())).some(Boolean)).toBe(false);
  });

  it('acceptance needs BOTH codes; one of them alone is a "permission" blocker', () => {
    const c = kase();
    const e = evidence();
    expect(acceptanceBlockers(perms('emergency.handover.accept', 'emergency.responsibility.transfer'), c, e)).toEqual([]);
    expect(acceptanceBlockers(perms('emergency.handover.accept'), c, e)).toEqual(['permission']);
    expect(acceptanceBlockers(perms('emergency.responsibility.transfer'), c, e)).toEqual(['permission']);
  });

  it('room release and replacement need the published extra codes', () => {
    expect(canRelease(perms('emergency.team.assign'), 'TEAM')).toBe(true);
    expect(canRelease(perms('emergency.team.assign'), 'ROOM')).toBe(false);
    expect(canRelease(perms('emergency.team.assign', 'emergency.room.reserve'), 'BOTH')).toBe(true);
    expect(canReplaceRoom(perms('emergency.room.reserve'))).toBe(false);
    expect(canReplaceRoom(perms('emergency.room.reserve', 'emergency.team.assign'))).toBe(true);
  });
});

describe('command rules on the returned state', () => {
  const all = codesOf('teamCoordinator');
  it('offer: acknowledge + decline while OFFERED, decline only once acknowledged', () => {
    const p = perms('emergency.incoming.acknowledge');
    expect(offerCommands(p, kase({ status: 'OFFERED' }))).toEqual(['acknowledge', 'decline']);
    expect(offerCommands(p, kase())).toEqual(['decline']);
    expect(offerCommands(perms(), kase({ status: 'OFFERED' }))).toEqual([]);
  });

  it('alerts: the receipt comes first; the human acknowledgement is a separate, later act', () => {
    const p = perms('emergency.incoming.acknowledge');
    const a = { reportId: EM.vehicle2, kind: 'PRE_ARRIVAL' as const, recordedAt: T0, receivedAt: null, acknowledgedAt: null };
    expect(alertCommands(p, kase(), a)).toEqual(['receive']);
    expect(alertCommands(p, kase(), { ...a, receivedAt: T0 })).toEqual(['acknowledge']);
    expect(alertCommands(p, kase(), { ...a, receivedAt: T0, acknowledgedAt: T0 })).toEqual([]);
    expect(alertCommands(p, kase({ status: 'OFFERED' }), a)).toEqual([]);
  });

  it('release offers only what the returned case holds', () => {
    expect(releaseOptions(all, kase())).toEqual([]);
    expect(releaseOptions(all, kase({ teamAssignmentId: EM.vehicle2 }))).toEqual(['TEAM']);
    expect(releaseOptions(all, kase({ teamAssignmentId: EM.vehicle2, roomReservationId: EM.vehicle2 }))).toEqual(['TEAM', 'ROOM', 'BOTH']);
  });

  it('specialist commands follow the returned request status', () => {
    const manage = perms('emergency.specialist.manage');
    const respond = perms('emergency.specialist.respond');
    expect(specialistCommands(manage, 'REQUESTED')).toEqual(['assign', 'cancel']);
    expect(specialistCommands(manage, 'RESOLVED')).toEqual([]);
    expect(specialistCommands(respond, 'ASSIGNED')).toEqual(['accept']);
    expect(specialistCommands(respond, 'ACCEPTED')).toEqual(['resolve']);
    expect(specialistCommands(respond, 'CANCELLED')).toEqual([]);
  });
});

describe('review and exact-version acceptance', () => {
  const doctor = codesOf('receivingDoctor');
  it('blockers name every reason as text: stale case, pending clarification, not reviewed, other version, transferred', () => {
    expect(acceptanceBlockers(doctor, kase({ version: 5 }), evidence())).toEqual(['staleCase']);
    expect(acceptanceBlockers(doctor, kase(), evidence({ clarificationRequired: true }))).toEqual(['clarificationPending']);
    expect(acceptanceBlockers(doctor, kase(), evidence({ effectiveReview: null }))).toEqual(['notReviewed']);
    const deferred = evidence().effectiveReview!;
    expect(acceptanceBlockers(doctor, kase(), evidence({ effectiveReview: { ...deferred, action: 'DEFERRED', reason: 'RECIPIENT_UNAVAILABLE' } }))).toEqual(['notReviewed']);
    expect(acceptanceBlockers(doctor, kase(), evidence({ handoverVersion: 3 }))).toEqual(['reviewedOtherVersion']);
    const mission = { caseId: EM.vehicle2, missionId: EM.vehicle2, destinationId: EM.vehicle2, senderHospitalId: EM.h1, phase: 'COMPLETED' as const, version: 9, sharingScope: 'EMERGENCY_COORDINATION_V1' as const };
    expect(acceptanceBlockers(doctor, kase({ mission }), evidence())).toEqual(['transferred']);
  });

  it('acceptableAt holds only for the exact reviewed pair', () => {
    expect(acceptableAt(evidence(), 4, 2)).toBe(true);
    expect(acceptableAt(evidence(), 3, 2)).toBe(false);
    expect(acceptableAt(evidence(), 4, 1)).toBe(false);
    expect(acceptableAt(evidence({ clarificationRequired: true }), 4, 2)).toBe(false);
  });

  it('review is offered only on the current case version with no pending clarification', () => {
    expect(reviewOffered(doctor, kase(), evidence())).toBe(true);
    expect(reviewOffered(doctor, kase({ version: 5 }), evidence())).toBe(false);
    expect(reviewOffered(doctor, kase(), evidence({ clarificationRequired: true }))).toBe(false);
  });

  it('the review body follows the published oneOf: REVIEWED never carries a reason', () => {
    expect(reviewBody(4, 2, { action: 'REVIEWED' })).toEqual({ version: 4, handoverVersion: 2, action: 'REVIEWED' });
    expect(reviewBody(4, 2, { action: 'DEFERRED', reason: 'RECIPIENT_UNAVAILABLE' })).toEqual({ version: 4, handoverVersion: 2, action: 'DEFERRED', reason: 'RECIPIENT_UNAVAILABLE' });
  });

  it('every consequential act is re-read before sending', () => {
    expect([...REVALIDATED_TEAM_ACTIONS].sort()).toEqual(['accept', 'assignSpecialist', 'assignTeam', 'cancelSpecialist', 'confirmReadiness', 'release', 'reserveRoom', 'respondToOffer', 'review']);
  });
});

describe('routes and localization', () => {
  it('lists are resumable; case screens are not', () => {
    for (const p of ['/emergency-team', '/emergency-team/cases', '/emergency-team/handovers', '/emergency-team/personnel', '/emergency-team/configuration']) expect(isResumablePath(p)).toBe(true);
    for (const p of [`/emergency-team/cases/${EM.vehicle1}`, `/emergency-team/cases/${EM.vehicle1}/handover`]) expect(isResumablePath(p)).toBe(false);
  });

  it('em.team.* keys have exact sq / en parity, including every dynamic key', () => {
    const sq = Object.keys(emSq).filter((k) => k.startsWith('em.team.') || k.startsWith('workspace.emergencyTeam.'));
    const en = Object.keys(emEn).filter((k) => k.startsWith('em.team.') || k.startsWith('workspace.emergencyTeam.'));
    expect(sq.sort()).toEqual(en.sort());
    const dynamic = [
      ...INCOMING_STATUSES.map((s) => `em.team.status.${s}`),
      ...ARRIVAL_OBSERVATIONS.map((s) => `em.team.arrival.${s}`),
      ...REVIEW_ACTIONS.map((s) => `em.team.review.action.${s}`),
      ...REVIEW_REASONS.map((s) => `em.team.review.reason.${s}`),
      ...SPECIALIST_STATUSES.map((s) => `em.team.specialist.status.${s}`),
      ...PREPARATION_RESULTS.map((s) => `em.team.prep.result.${s}`),
      ...RELEASE_RESOURCES.map((s) => `em.team.release.${s}`),
      ...['permission', 'transferred', 'staleCase', 'clarificationPending', 'notReviewed', 'reviewedOtherVersion'].map((b) => `em.team.accept.blocker.${b}`),
      ...['accept', 'cancelSpecialist', 'configure', 'decline', 'observeArrival', 'readiness', 'recordPreparation', 'release', 'replaceTeam', 'review'].flatMap((k) => [`em.team.cmd.${k}.title`, `em.team.cmd.${k}.body`]),
    ];
    for (const k of dynamic) {
      expect({ k, sq: k in emSq }).toEqual({ k, sq: true });
      expect({ k, en: k in emEn }).toEqual({ k, en: true });
    }
  });
});
