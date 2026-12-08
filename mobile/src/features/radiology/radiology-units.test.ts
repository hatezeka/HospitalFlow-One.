/**
 * P16.08-D units: the Radiology projections fail closed (an absent nullable
 * field, an unknown enum value, an out-of-range count, an empty narrative, a
 * study field outside the published four), the perspectives and screens come
 * from operation codes only, the presentation keeps the boundaries (no
 * interpretation, no image; reservation ≠ use; release, acknowledgement and
 * return transport independent; an acknowledgement only on the effective
 * release), the API sends only the published fields, re-reads before
 * consequential acts and never truncates a scan silently, every label exists
 * in both languages with the same placeholders, and the 38 operations are
 * exactly the workspace's and the mapping document's.
 *
 * Synthetic identifiers only (`5e740000-`).
 */
import fs from 'node:fs';
import path from 'node:path';

import { parseEffectivePermissions } from '@/access/permissions';
import { hsEn } from '@/localization/resources/hs.en';
import { hsSq } from '@/localization/resources/hs.sq';
import { workspaceById } from '@/navigation/workspace-catalog';
import { OPERATIONS, type OperationId } from '@/services/api/generated/openapi.generated';
import { RAD, RAD_CODES } from '@/test-utils/services-backend';

import type { HospitalCall } from '../care/api-helpers';
import { canOpenRadiologyHome, RADIOLOGY_PERSPECTIVES, radiologyPerspectives, radiologyScreens } from './radiology-access';
import { CONSEQUENTIAL_RADIOLOGY_ACTIONS, createRadiologyApi, resultFieldOf, REVALIDATED_RADIOLOGY_ACTIONS, SCAN_PAGES, sameRadiologyAction, type RadiologyAction } from './radiology-api';
import {
  CORRECTION_REASONS,
  EXECUTION_STATUSES,
  ITEM_PHASES,
  ITEM_REASONS,
  LEGS,
  MODALITIES,
  ORDER_STATUSES,
  PRIORITIES,
  RADIOLOGY_OPERATION_IDS,
  RADIOLOGY_OPERATIONS,
  SCHEDULE_END_REASONS,
  TASK_STATUSES,
  TRANSPORT_PHASES,
  VERIFY_REJECTION_REASONS,
  toCandidate,
  toCatalogEntry,
  toHistoryEntry,
  toItems,
  toOrder,
  toPreparation,
  toReportRelease,
  toReportVersion,
  toRevision,
  toSchedule,
  toStudy,
  toTransportLinks,
} from './radiology-contracts';
import {
  acknowledgeOffered,
  closeOffered,
  correctOffered,
  executionStatus,
  hasOpenVersion,
  isResolved,
  itemCommands,
  linkCurrent,
  orderStatus,
  phaseStatus,
  radRef,
  recordOffered,
  releaseStatus,
  rescheduleOffered,
  scheduleCommands,
  scheduleOffered,
  taskStatus,
  transportStatus,
  versionCommands,
  versionState,
  wholeNumber,
} from './radiology-presentation';
import { studyDraft } from './screens/RadScheduleScreens';

const ROOT = path.join(__dirname, '../../..');
const U = (n: string) => `5e740000-0000-4000-8000-${n.padStart(12, '0')}`;
const AT = '2027-05-10T07:00:00.000Z';
const LATER = '2027-05-10T08:00:00.000Z';
const perms = (...codes: readonly string[]) => parseEffectivePermissions(RAD.h1, { permissions: [...codes] });
const DOCTOR = perms(...RAD_CODES.doctor);
const NURSE = perms(...RAD_CODES.nurse);
const STAFF = perms(...RAD_CODES.radiology);
const ADMIN = perms(...RAD_CODES.admin);
const NONE = perms();
const t = ((k: string, v?: Record<string, string>) => (v ? `${k}${JSON.stringify(v)}` : k)) as never;

const ORDER = {
  orderId: U('1'),
  patientId: U('2'),
  encounterId: U('3'),
  sourceDepartmentId: U('6'),
  departmentId: U('5'),
  requesterStaffId: U('4'),
  version: 3,
  orderedAt: AT,
  status: 'OPEN',
  priority: 'NORMAL',
  totalItems: 1,
  resolvedItems: 0,
};
const order = (over: Record<string, unknown> = {}) => toOrder({ ...ORDER, ...over })!;
const ITEM = {
  itemId: U('11'),
  code: 'SYN_XRAY_A',
  examRevisionId: U('12'),
  reviewedAt: null,
  disposition: null,
  taskStatus: 'PENDING',
  executionId: null,
  executionStatus: null,
  latestScheduleId: null,
  reservationPhase: null,
  arrivalId: null,
  effectiveReleaseId: null,
};
const item = (over: Record<string, unknown> = {}) => toItems({ items: [{ ...ITEM, ...over }] })!.items[0];
const SCHEDULE = {
  scheduleId: U('21'),
  revision: 1,
  assetId: U('22'),
  roomId: U('23'),
  operatorStaffId: U('24'),
  startsAt: LATER,
  endsAt: '2027-05-10T08:15:00.000Z',
  timeZone: 'Europe/Berlin',
  endReason: null,
  reservationId: U('25'),
  reservationPhase: 'CONFIRMED',
  confirmedAt: AT,
  startedAt: null,
  releasedAt: null,
  executionId: null,
  executionState: null,
  executionEndedAt: null,
};
const schedule = (over: Record<string, unknown> = {}) => toSchedule({ ...SCHEDULE, ...over })!;
const VERSION = { versionId: U('31'), number: 1, authorStaffId: U('32'), recordedAt: AT, submitted: false, approved: null, rejectionReason: null, releaseId: null, replacesNumber: null, correctionReason: null, narrative: 'Synthetic narrative.', studyId: null };
const version = (over: Record<string, unknown> = {}) => toReportVersion({ ...VERSION, ...over })!;
const RELEASE = { releaseId: U('41'), itemId: U('11'), versionId: U('31'), number: 1, effective: true, important: false, releasedAt: AT, narrative: 'Synthetic narrative.', studyId: null, acknowledgedAt: null };
const release = (over: Record<string, unknown> = {}) => toReportRelease({ ...RELEASE, ...over })!;
const LINK = { transportRequestId: U('51'), leg: 'OUTBOUND', linkedRevision: 1, effectiveRevision: 1, phase: 'REQUESTED' };
const without = (o: Record<string, unknown>, k: string) => Object.fromEntries(Object.entries(o).filter(([x]) => x !== k));

// ---------------------------------------------------------------- projections

describe('projections fail closed', () => {
  it('order: an unknown priority or status, a missing field or a count beyond 32 is refused', () => {
    expect(order()).toMatchObject({ orderId: U('1'), version: 3, priority: 'NORMAL' });
    expect(toOrder({ ...ORDER, priority: 'STAT' })).toBeNull();
    expect(toOrder({ ...ORDER, status: 'CLOSED' })).toBeNull();
    expect(toOrder(without(ORDER, 'requesterStaffId'))).toBeNull();
    expect(toOrder({ ...ORDER, totalItems: 33 })).toBeNull();
    expect(toOrder({ ...ORDER, resolvedItems: -1 })).toBeNull();
    expect(toOrder({ ...ORDER, version: '3' })).toBeNull();
  });

  it('items: every nullable field must be present; unknown phases and execution statuses are refused; more than 32 items are refused', () => {
    expect(item()).toMatchObject({ itemId: U('11'), reservationPhase: null });
    for (const k of ['reviewedAt', 'disposition', 'executionId', 'executionStatus', 'latestScheduleId', 'reservationPhase', 'arrivalId', 'effectiveReleaseId']) expect(toItems({ items: [without(ITEM, k)] })).toBeNull();
    expect(item({ reservationPhase: 'REVIEW_REQUIRED' }).reservationPhase).toBe('REVIEW_REQUIRED');
    expect(item({ executionStatus: 'INTERRUPTION_REQUIRED' }).executionStatus).toBe('INTERRUPTION_REQUIRED');
    expect(toItems({ items: [{ ...ITEM, reservationPhase: 'BOOKED' }] })).toBeNull();
    expect(toItems({ items: [{ ...ITEM, executionStatus: 'PAUSED' }] })).toBeNull();
    expect(toItems({ items: [{ ...ITEM, taskStatus: 'DONE' }] })).toBeNull();
    expect(toItems({ items: Array.from({ length: 33 }, () => ITEM) })).toBeNull();
  });

  it('schedule: nullable fields must be present; the stored phase never carries the item projection REVIEW_REQUIRED', () => {
    expect(schedule()).toMatchObject({ scheduleId: U('21'), reservationPhase: 'CONFIRMED', timeZone: 'Europe/Berlin' });
    for (const k of ['endReason', 'confirmedAt', 'startedAt', 'releasedAt', 'executionId', 'executionState', 'executionEndedAt']) expect(toSchedule(without(SCHEDULE, k))).toBeNull();
    expect(toSchedule({ ...SCHEDULE, reservationPhase: 'REVIEW_REQUIRED' })).toBeNull();
    expect(toSchedule({ ...SCHEDULE, executionState: 'INTERRUPTION_REQUIRED' })).toBeNull();
    expect(toSchedule({ ...SCHEDULE, endReason: 'DONE' })).toBeNull();
    expect(toSchedule({ ...SCHEDULE, startsAt: '2027-05-10 08:00' })).toBeNull();
  });

  it('catalog, revision, candidates, history, preparation and transport links refuse what is not published', () => {
    const entry = { typeId: U('61'), code: 'SYN_XRAY_A', version: 1, revisionId: U('62'), revision: 1, label: 'Synthetic', modality: 'XRAY', durationSeconds: 900, requiresStudy: true };
    expect(toCatalogEntry(entry)).toEqual(entry);
    expect(toCatalogEntry({ ...entry, code: 'syn_lower' })).toBeNull();
    expect(toCatalogEntry({ ...entry, modality: 'PET' })).toBeNull();
    expect(toCatalogEntry({ ...entry, durationSeconds: 0 })).toBeNull();
    const requirement = { requirementId: U('63'), code: 'SYN_STEP', label: 'Synthetic step', required: true, validityMinutes: null };
    const revision = { revisionId: U('62'), typeId: U('61'), departmentId: U('5'), code: 'SYN_XRAY_A', revision: 1, label: 'Synthetic', modality: 'XRAY', durationSeconds: 900, requiresStudy: true, equipmentCategory: 'RADIOLOGY_EQUIPMENT', equipmentCapability: 'IMAGING_SUPPORT', specializationId: U('64'), publishedAt: AT, requirements: [requirement] };
    expect(toRevision(revision)?.requirements).toEqual([requirement]);
    expect(toRevision({ ...revision, requirements: [without(requirement, 'validityMinutes')] })).toBeNull();
    expect(toRevision({ ...revision, requirements: [{ ...requirement, validityMinutes: 10081 }] })).toBeNull();
    expect(toRevision({ ...revision, requirements: Array.from({ length: 33 }, () => requirement) })).toBeNull();
    expect(toRevision({ ...revision, equipmentCategory: 'SCANNER' })).toBeNull();
    expect(toCandidate({ assetId: U('71'), assetCode: 'RAD-SYN-01', displayName: 'Synthetic', category: 'RADIOLOGY_EQUIPMENT', capability: 'IMAGING_SUPPORT' })).not.toBeNull();
    expect(toCandidate({ assetId: U('71'), assetCode: 'RAD-SYN-01', displayName: 'Synthetic', category: 'RADIOLOGY_EQUIPMENT', capability: 'X' })).toBeNull();
    expect(toHistoryEntry({ eventId: U('81'), eventType: 'radiology.request.created', resourceId: U('1'), recordedAt: AT })).not.toBeNull();
    expect(toHistoryEntry({ eventId: U('81'), eventType: 'x'.repeat(101), resourceId: U('1'), recordedAt: AT })).toBeNull();
    const prep = { scheduleId: U('21'), arrival: null, clearance: null, requirements: [{ ...requirement, evidence: null }] };
    expect(toPreparation(prep)?.requirements[0].evidence).toBeNull();
    expect(toPreparation(without(prep, 'clearance'))).toBeNull();
    expect(toPreparation({ ...prep, requirements: [requirement] })).toBeNull();
    expect(toPreparation({ ...prep, requirements: [{ ...requirement, evidence: { evidenceId: U('82'), ready: true, recordedByStaffId: U('4'), recordedAt: AT } }] })).toBeNull();
    expect(toPreparation({ ...prep, clearance: { clearanceId: U('83'), approved: 'yes', recordedByStaffId: U('4'), recordedAt: AT } })).toBeNull();
    expect(toTransportLinks({ links: [LINK] })?.links).toEqual([LINK]);
    expect(toTransportLinks({ links: [LINK, { ...LINK, leg: 'RETURN' }, LINK] })).toBeNull();
    expect(toTransportLinks({ links: [{ ...LINK, phase: 'LOST' }] })).toBeNull();
    expect(toTransportLinks({ links: [{ ...LINK, leg: 'ROUND_TRIP' }] })).toBeNull();
  });

  it('study: only the four published metadata fields are projected (never a URL, image or viewer field); patterns are enforced', () => {
    const study = { studyId: U('91'), sourceSystem: 'SYN_SOURCE', accession: 'SYN-RAD-1', registeredAt: AT };
    expect(toStudy({ ...study, url: 'https://example.invalid/viewer', imageData: 'x' })).toEqual(study);
    expect(toStudy({ ...study, accession: 'syn rad' })).toBeNull();
    expect(toStudy({ ...study, sourceSystem: 'local' })).toBeNull();
  });

  it('report version and release: the narrative is non-empty and at most 8000 characters; nullable fields are present; unknown reasons are refused', () => {
    expect(version().narrative).toBe('Synthetic narrative.');
    expect(toReportVersion({ ...VERSION, narrative: '' })).toBeNull();
    expect(toReportVersion({ ...VERSION, narrative: 'x'.repeat(8001) })).toBeNull();
    expect(toReportVersion({ ...VERSION, narrative: 'x'.repeat(8000) })).not.toBeNull();
    expect(toReportVersion(without(VERSION, 'studyId'))).toBeNull();
    expect(toReportVersion({ ...VERSION, rejectionReason: 'OTHER' })).toBeNull();
    expect(toReportVersion({ ...VERSION, correctionReason: 'TYPO' })).toBeNull();
    expect(toReportVersion({ ...VERSION, approved: 'false' })).toBeNull();
    expect(release()).toMatchObject({ effective: true, acknowledgedAt: null });
    expect(toReportRelease(without(RELEASE, 'acknowledgedAt'))).toBeNull();
    expect(toReportRelease(without(RELEASE, 'studyId'))).toBeNull();
    expect(toReportRelease({ ...RELEASE, effective: 'true' })).toBeNull();
    expect(toReportRelease({ ...RELEASE, narrative: '' })).toBeNull();
  });
});

// ---------------------------------------------------------------- access

describe('perspectives and screens come from operation codes', () => {
  it('lists every perspective in order and none without codes', () => {
    expect(RADIOLOGY_PERSPECTIVES).toHaveLength(26);
    expect(radiologyPerspectives(NONE)).toEqual([]);
    expect(radiologyPerspectives(perms(...RAD_CODES.radiology, ...RAD_CODES.doctor, ...RAD_CODES.admin))).toEqual([...RADIOLOGY_PERSPECTIVES]);
    expect(radiologyPerspectives(NURSE)).toEqual(['orderReader', 'catalogReader', 'preparer', 'transportCoordinator', 'reportReader', 'acknowledger', 'historyReader']);
    // Scheduling needs BOTH codes of the operation.
    expect(radiologyPerspectives(perms('radiology.schedule.create'))).not.toContain('scheduler');
    expect(radiologyPerspectives(perms('radiology.schedule.create', 'radiology.equipment.reserve'))).toContain('scheduler');
    // The version read is ANY(record, verify): either code opens the report screen (with the order read).
    expect(radiologyScreens(perms('radiology.request.read', 'radiology.report.verify')).report).toBe(true);
    expect(radiologyScreens(perms('radiology.request.read', 'radiology.report.record')).report).toBe(true);
    expect(radiologyScreens(perms('radiology.request.read')).report).toBe(false);
  });

  it('screens and the home entry', () => {
    expect(Object.values(radiologyScreens(NONE)).every((x) => x === false)).toBe(true);
    expect(canOpenRadiologyHome(NONE)).toBe(false);
    expect(canOpenRadiologyHome(perms('radiology.history.read'))).toBe(true);
    expect(radiologyScreens(DOCTOR)).toEqual({ orders: true, order: true, create: true, catalog: true, catalogAdmin: false, revision: true, item: true, scheduleForm: false, schedule: true, report: false, releases: true, history: true });
    expect(radiologyScreens(STAFF)).toEqual({ orders: true, order: true, create: false, catalog: true, catalogAdmin: false, revision: true, item: true, scheduleForm: true, schedule: true, report: true, releases: false, history: true });
    expect(radiologyScreens(ADMIN)).toEqual({ orders: false, order: false, create: false, catalog: true, catalogAdmin: true, revision: true, item: false, scheduleForm: false, schedule: false, report: false, releases: false, history: false });
    // Creation needs the catalog read to choose types.
    expect(radiologyScreens(perms('radiology.request.create')).create).toBe(false);
  });
});

// ---------------------------------------------------------------- presentation

describe('presentation keeps the boundaries', () => {
  it('every status is a text label with a tone (never colour alone); references are short and upper case', () => {
    expect(orderStatus(t, 'OPEN')).toEqual({ label: 'rad.orderStatus.OPEN', tone: 'info' });
    expect(taskStatus(t, 'PENDING_VERIFICATION')).toEqual({ label: 'rad.task.PENDING_VERIFICATION', tone: 'warning' });
    expect(phaseStatus(t, 'REVIEW_REQUIRED')).toEqual({ label: 'rad.phase.REVIEW_REQUIRED', tone: 'error' });
    expect(executionStatus(t, 'INTERRUPTION_REQUIRED')).toEqual({ label: 'rad.execution.INTERRUPTION_REQUIRED', tone: 'error' });
    expect(transportStatus(t, 'HANDED_OVER')).toEqual({ label: 'rad.transport.HANDED_OVER', tone: 'success' });
    expect(releaseStatus(t, release())).toEqual({ label: 'rad.release.effective', tone: 'success' });
    expect(releaseStatus(t, release({ effective: false }))).toEqual({ label: 'rad.release.superseded', tone: 'neutral' });
    expect(radRef(U('abcdef12'))).toBe('ABCDEF12');
  });

  it('version state precedence: released > approved > rejected > submitted > draft; an open version blocks record and correct', () => {
    expect(versionState(version())).toBe('draft');
    expect(versionState(version({ submitted: true }))).toBe('submitted');
    expect(versionState(version({ submitted: true, approved: false, rejectionReason: 'CONTENT_REVIEW' }))).toBe('rejected');
    expect(versionState(version({ submitted: true, approved: true }))).toBe('approved');
    expect(versionState(version({ submitted: true, approved: true, releaseId: U('41') }))).toBe('released');
    expect(hasOpenVersion([version({ submitted: true, approved: false })])).toBe(false);
    expect(hasOpenVersion([version({ submitted: true, approved: true, releaseId: U('41') }), version({ number: 2 })])).toBe(true);
    const done = item({ reviewedAt: AT, taskStatus: 'IN_PROGRESS', executionId: U('26'), executionStatus: 'COMPLETED' });
    expect(recordOffered(STAFF, order(), done, [])).toBe(true);
    expect(recordOffered(STAFF, order(), done, [version()])).toBe(false);
    expect(recordOffered(STAFF, order(), item({ ...done, executionStatus: 'INTERRUPTED' }), [])).toBe(false);
    expect(recordOffered(DOCTOR, order(), done, [])).toBe(false);
    const released = item({ ...done, effectiveReleaseId: U('41') });
    expect(recordOffered(STAFF, order(), released, [])).toBe(false);
    expect(correctOffered(STAFF, order(), released, [version({ releaseId: U('41'), approved: true, submitted: true })])).toBe(true);
    expect(correctOffered(STAFF, order({ status: 'COMPLETED' }), released, [])).toBe(false);
    expect(versionCommands(STAFF, order(), version())).toEqual(['submit']);
    expect(versionCommands(STAFF, order(), version({ submitted: true }))).toEqual(['verify']);
    expect(versionCommands(STAFF, order(), version({ submitted: true, approved: true }))).toEqual(['release']);
    expect(versionCommands(STAFF, order(), version({ submitted: true, approved: false }))).toEqual([]);
    expect(versionCommands(STAFF, order({ status: 'CANCELLED' }), version())).toEqual([]);
    expect(versionCommands(DOCTOR, order(), version({ submitted: true }))).toEqual([]);
  });

  it('acknowledgement is offered on the effective release the reader has not acknowledged, with the code; never on the order state', () => {
    expect(acknowledgeOffered(DOCTOR, release())).toBe(true);
    expect(acknowledgeOffered(DOCTOR, release({ acknowledgedAt: AT }))).toBe(false);
    expect(acknowledgeOffered(DOCTOR, release({ effective: false }))).toBe(false);
    expect(acknowledgeOffered(STAFF, release())).toBe(false);
    // The closure never waits for it: an OPEN order with an unacknowledged release still offers the closure.
    expect(closeOffered(STAFF, order())).toBe(true);
    expect(closeOffered(STAFF, order({ status: 'COMPLETED' }))).toBe(false);
    expect(closeOffered(DOCTOR, order())).toBe(false);
  });

  it('item commands follow the returned state', () => {
    const o = order();
    expect(itemCommands(STAFF, o, item())).toEqual(['review']);
    expect(itemCommands(DOCTOR, o, item())).toEqual(['cancel']);
    const reviewed = item({ reviewedAt: AT });
    expect(itemCommands(STAFF, o, reviewed)).toEqual(['assignOperator', 'assignReporter']);
    expect(itemCommands(STAFF, o, item({ reviewedAt: AT, taskStatus: 'ASSIGNED' }))).toEqual(['assignOperator', 'respond', 'assignReporter']);
    // An open schedule: no cancel, no new operator offer.
    const scheduled = item({ reviewedAt: AT, taskStatus: 'ACCEPTED', latestScheduleId: U('21'), reservationPhase: 'CONFIRMED' });
    expect(itemCommands(DOCTOR, o, scheduled)).toEqual([]);
    expect(itemCommands(STAFF, o, scheduled)).toEqual(['assignReporter']);
    expect(itemCommands(DOCTOR, o, item({ ...scheduled, reservationPhase: 'CANCELLED' }))).toEqual(['cancel']);
    expect(itemCommands(STAFF, o, item({ disposition: 'REJECTED', taskStatus: 'CANCELLED' }))).toEqual([]);
    expect(itemCommands(STAFF, order({ status: 'COMPLETED' }), reviewed)).toEqual([]);
    expect(isResolved(item({ disposition: 'CANCELLED' }))).toBe(true);
    expect(isResolved(item({ effectiveReleaseId: U('41') }))).toBe(true);
    expect(isResolved(reviewed)).toBe(false);
    // Scheduling: only after the operator accepted; rescheduling only of an unstarted latest schedule (also REVIEW_REQUIRED).
    expect(scheduleOffered(STAFF, o, reviewed)).toBe(false);
    expect(scheduleOffered(STAFF, o, item({ reviewedAt: AT, taskStatus: 'ACCEPTED' }))).toBe(true);
    expect(scheduleOffered(STAFF, o, scheduled)).toBe(false);
    expect(rescheduleOffered(STAFF, o, scheduled)).toBe(true);
    expect(rescheduleOffered(STAFF, o, item({ ...scheduled, reservationPhase: 'REVIEW_REQUIRED' }))).toBe(true);
    expect(rescheduleOffered(STAFF, o, item({ ...scheduled, reservationPhase: 'ACTIVE', executionId: U('26'), executionStatus: 'RUNNING' }))).toBe(false);
    expect(rescheduleOffered(perms('radiology.schedule.reschedule'), o, scheduled)).toBe(false);
  });

  it('schedule commands: reservation ≠ availability ≠ use; arrival, start, completion, interruption and study each from their own returned state', () => {
    const o = order();
    const i = item({ reviewedAt: AT, taskStatus: 'ACCEPTED', latestScheduleId: U('21'), reservationPhase: 'CONFIRMED' });
    const s = schedule();
    expect(scheduleCommands(STAFF, o, i, s, null, false)).toEqual(['cancel', 'preparation', 'clearance', 'arrival']);
    expect(scheduleCommands(STAFF, o, i, s, null, true)).toEqual(['cancel', 'preparation', 'clearance', 'start']);
    // The item projection REVIEW_REQUIRED withholds the start; the stored phase still allows the cancellation.
    expect(scheduleCommands(STAFF, o, item({ ...i, reservationPhase: 'REVIEW_REQUIRED' }), s, null, true)).toEqual(['cancel', 'preparation', 'clearance']);
    expect(scheduleCommands(STAFF, o, i, schedule({ reservationPhase: 'MISSED_PENDING' }), null, false)).toEqual(['missed', 'preparation', 'clearance', 'arrival']);
    // Care: preparation and the transport links only; the links list unknown (null) offers no link.
    expect(scheduleCommands(DOCTOR, o, i, s, null, false)).toEqual(['preparation']);
    expect(scheduleCommands(DOCTOR, o, i, s, [], false)).toEqual(['preparation', 'linkOutbound']);
    const linked = [toTransportLinks({ links: [LINK] })!.links[0]];
    expect(scheduleCommands(DOCTOR, o, i, s, linked, false)).toEqual(['preparation', 'linkReturn']);
    const running = item({ ...i, reservationPhase: 'ACTIVE', executionId: U('26'), executionStatus: 'RUNNING', taskStatus: 'IN_PROGRESS' });
    const started = schedule({ reservationPhase: 'ACTIVE', startedAt: LATER, executionId: U('26'), executionState: 'RUNNING' });
    expect(scheduleCommands(STAFF, o, running, started, [], true)).toEqual(['complete']);
    expect(scheduleCommands(STAFF, o, item({ ...running, executionStatus: 'INTERRUPTION_REQUIRED' }), started, [], true)).toEqual(['interrupt']);
    const completed = schedule({ endReason: 'COMPLETED', reservationPhase: 'COMPLETED', releasedAt: LATER, executionId: U('26'), executionState: 'COMPLETED', executionEndedAt: LATER });
    expect(scheduleCommands(STAFF, o, item({ ...running, executionStatus: 'COMPLETED' }), completed, [], true)).toEqual(['registerStudy']);
    // The return leg stays linkable after the completion (independent of the report and the closure state of the item).
    expect(scheduleCommands(DOCTOR, o, item({ ...running, executionStatus: 'COMPLETED', effectiveReleaseId: U('41') }), completed, linked, true)).toEqual(['linkReturn']);
    expect(scheduleCommands(STAFF, order({ status: 'COMPLETED' }), i, s, [], true)).toEqual([]);
    expect(linkCurrent(linked[0])).toBe(true);
    expect(linkCurrent({ ...linked[0], effectiveRevision: 2 })).toBe(false);
  });

  it('form input: whole numbers are canonical digits within bounds; a study draft follows the LOCAL rule and the published patterns', () => {
    expect(wholeNumber('900', 1, 86400)).toBe(900);
    expect(wholeNumber(' 15 ', 1, 86400)).toBe(15);
    for (const x of ['', '0', '015', '1.5', '1e3', '-5', '86401', '9999999', '١٢']) expect({ x, n: wholeNumber(x, 1, 86400) }).toEqual({ x, n: null });
    const f = { sourceSystem: '', accession: '', externalId: '', studyUid: '' };
    expect(studyDraft({ ...f, sourceSystem: 'LOCAL', accession: 'SYN-1' })).toEqual({ sourceSystem: 'LOCAL', accession: 'SYN-1', externalId: null, studyUid: null });
    expect(studyDraft({ ...f, sourceSystem: 'LOCAL', accession: 'SYN-1', externalId: 'x1' })).toBeNull();
    expect(studyDraft({ ...f, sourceSystem: 'LOCAL', accession: 'SYN-1', studyUid: '1.2.3' })).toBeNull();
    expect(studyDraft({ ...f, sourceSystem: 'SYN_SOURCE', accession: 'SYN-1' })).toBeNull();
    expect(studyDraft({ ...f, sourceSystem: 'SYN_SOURCE', accession: 'SYN-1', externalId: ' ext.1 ', studyUid: '1.2.840.1' })).toEqual({ sourceSystem: 'SYN_SOURCE', accession: 'SYN-1', externalId: 'ext.1', studyUid: '1.2.840.1' });
    expect(studyDraft({ ...f, sourceSystem: 'SYN_SOURCE', accession: 'SYN-1', externalId: 'ext', studyUid: '1.02' })).toBeNull();
    expect(studyDraft({ ...f, sourceSystem: 'syn', accession: 'SYN-1', externalId: 'ext' })).toBeNull();
    expect(studyDraft({ ...f, sourceSystem: 'SYN_SOURCE', accession: 'syn 1', externalId: 'ext' })).toBeNull();
    expect(studyDraft({ ...f, sourceSystem: 'SYN_SOURCE', accession: 'SYN-1', externalId: 'ext', studyUid: `1.${'2'.repeat(63)}` })).toBeNull();
  });
});

// ---------------------------------------------------------------- the API

function ok<T>(r: { ok: boolean; data?: T }): T {
  if (!r.ok) throw new Error('expected success');
  return r.data as T;
}

describe('the API sends only the published fields', () => {
  const sent: { op: string; body: unknown; pathParams: unknown; query: unknown; key: unknown }[] = [];
  const RESULT = Object.fromEntries(
    ['typeId', 'revisionId', 'orderId', 'itemId', 'assignmentId', 'scheduleId', 'evidenceId', 'clearanceId', 'arrivalId', 'transportLinkId', 'executionId', 'studyId', 'versionId', 'releaseId', 'acknowledgementId'].map((k, n) => [k, U(`a${n}`)]),
  );
  const fake = (pages?: (op: string, query: Record<string, string>) => unknown) =>
    (async (op: string, o: { body?: unknown; pathParams?: unknown; query?: Record<string, string>; idempotencyKey?: string }) => {
      sent.push({ op, body: o.body, pathParams: o.pathParams, query: o.query, key: o.idempotencyKey });
      if (op === 'readRadiologyOrder') return { ok: true, status: 200, data: { data: { ...ORDER, version: 3 } }, requestId: 'r' };
      if (pages && op.startsWith('readRadiology')) return { ok: true, status: 200, data: pages(op, o.query ?? {}), requestId: 'r' };
      return { ok: true, status: 200, data: { data: RESULT }, requestId: 'r' };
    }) as unknown as HospitalCall;
  beforeEach(() => {
    sent.length = 0;
  });

  it('bodies: optional fields are omitted when absent (never null); each command sends exactly its published fields', async () => {
    const api = createRadiologyApi(fake());
    const base = { orderId: U('1'), version: 3 };
    const actions: RadiologyAction[] = [
      { kind: 'createOrder', draft: { patientId: U('2'), encounterId: U('3'), sourceDepartmentId: U('6'), departmentId: U('5'), typeIds: [U('61')], priority: 'HIGH' } },
      { kind: 'configureType', departmentId: U('5'), version: 0, code: 'SYN_NEW', active: true },
      {
        kind: 'publishRevision',
        typeId: U('61'),
        version: 1,
        draft: { label: 'Synthetic', modality: 'CT', durationSeconds: 600, equipmentCategory: 'RADIOLOGY_EQUIPMENT', equipmentCapability: 'IMAGING_SUPPORT', specializationId: U('64'), requiresStudy: false, requirements: [{ code: 'SYN_A', label: 'A', required: true, validityMinutes: null }, { code: 'SYN_B', label: 'B', required: false, validityMinutes: 30 }] },
      },
      { kind: 'reviewItem', ...base, itemId: U('11'), accept: true },
      { kind: 'reviewItem', ...base, itemId: U('11'), accept: false, reason: 'DUPLICATE_REQUEST' },
      { kind: 'scheduleExam', ...base, itemId: U('11'), assetId: U('22'), roomId: U('23'), startsAt: '2027-05-10T10:00:00+02:00' },
      { kind: 'rescheduleExam', ...base, itemId: U('11'), previousScheduleId: U('21'), assetId: U('22'), roomId: U('23'), startsAt: '2027-05-10T08:00:00Z' },
      { kind: 'registerStudy', ...base, executionId: U('26'), patientId: U('2'), encounterId: U('3'), study: { sourceSystem: 'LOCAL', accession: 'SYN-1', externalId: null, studyUid: null } },
      { kind: 'registerStudy', ...base, executionId: U('26'), patientId: U('2'), encounterId: U('3'), study: { sourceSystem: 'SYN_SOURCE', accession: 'SYN-2', externalId: 'e2', studyUid: '1.2.3' } },
      { kind: 'recordReport', ...base, itemId: U('11'), narrative: ' Exact\ntext ', studyId: null },
      { kind: 'recordReport', ...base, itemId: U('11'), narrative: 'Text', studyId: U('91') },
      { kind: 'verifyReport', ...base, versionId: U('31'), approve: false, reason: 'EVIDENCE_REVIEW' },
      { kind: 'verifyReport', ...base, versionId: U('31'), approve: true },
      { kind: 'correctReport', ...base, itemId: U('11'), priorReleaseId: U('41'), reason: 'VERIFIER_REQUEST', narrative: 'Corrected', studyId: null },
      { kind: 'respondAssignment', ...base, itemId: U('11'), assignmentId: U('13'), accept: false },
      { kind: 'linkTransport', ...base, scheduleId: U('21'), transportRequestId: U('51'), leg: 'RETURN' },
      { kind: 'confirmArrival', ...base, scheduleId: U('21'), patientId: U('2'), encounterId: U('3'), roomId: U('23') },
    ];
    for (const [n, a] of actions.entries()) await api.send(a, U(`9${n}`));
    expect(sent.map((s) => [s.op, s.body])).toEqual([
      ['createOrderRadiology', { patientId: U('2'), encounterId: U('3'), sourceDepartmentId: U('6'), departmentId: U('5'), typeIds: [U('61')], priority: 'HIGH' }],
      ['configureExaminationRadiology', { version: 0, code: 'SYN_NEW', active: true }],
      [
        'publishExaminationRadiology',
        {
          version: 1,
          label: 'Synthetic',
          modality: 'CT',
          durationSeconds: 600,
          equipmentCategory: 'RADIOLOGY_EQUIPMENT',
          equipmentCapability: 'IMAGING_SUPPORT',
          specializationId: U('64'),
          requiresStudy: false,
          requirements: [
            { code: 'SYN_A', label: 'A', required: true },
            { code: 'SYN_B', label: 'B', required: false, validityMinutes: 30 },
          ],
        },
      ],
      ['reviewItemRadiology', { version: 3, accept: true }],
      ['reviewItemRadiology', { version: 3, accept: false, reason: 'DUPLICATE_REQUEST' }],
      ['scheduleExamRadiology', { version: 3, assetId: U('22'), roomId: U('23'), startsAt: '2027-05-10T10:00:00+02:00' }],
      ['rescheduleExamRadiology', { version: 3, assetId: U('22'), roomId: U('23'), startsAt: '2027-05-10T08:00:00Z', previousScheduleId: U('21') }],
      ['registerStudyRadiology', { version: 3, patientId: U('2'), encounterId: U('3'), sourceSystem: 'LOCAL', accession: 'SYN-1' }],
      ['registerStudyRadiology', { version: 3, patientId: U('2'), encounterId: U('3'), sourceSystem: 'SYN_SOURCE', accession: 'SYN-2', externalId: 'e2', studyUid: '1.2.3' }],
      ['recordReportRadiology', { version: 3, narrative: ' Exact\ntext ' }],
      ['recordReportRadiology', { version: 3, studyId: U('91'), narrative: 'Text' }],
      ['verifyReportRadiology', { version: 3, approve: false, reason: 'EVIDENCE_REVIEW' }],
      ['verifyReportRadiology', { version: 3, approve: true }],
      ['correctReportRadiology', { version: 3, narrative: 'Corrected', priorReleaseId: U('41'), reason: 'VERIFIER_REQUEST' }],
      ['respondAssignmentRadiology', { version: 3, accept: false }],
      ['linkTransportRadiology', { version: 3, transportRequestId: U('51'), leg: 'RETURN' }],
      ['confirmArrivalRadiology', { version: 3, patientId: U('2'), encounterId: U('3'), roomId: U('23') }],
    ]);
    expect(sent[14].pathParams).toEqual({ itemId: U('11'), assignmentId: U('13') });
    expect(sent.every((s, n) => s.key === U(`9${n}`))).toBe(true);
    expect(sent.every((s) => s.op !== 'readRadiologyOrder')).toBe(true);
  });

  it('consequential acts re-read the order version first and stop locally when it changed; others are sent directly', async () => {
    const api = createRadiologyApi(fake());
    const stale = await api.run({ kind: 'acknowledgeReport', orderId: U('1'), version: 2, releaseId: U('41') }, U('99'));
    expect(stale.ok ? '' : stale.error.code).toBe('EXPECTED_VERSION_CONFLICT');
    expect(stale.ok ? true : stale.outcomeUnknown).toBe(false);
    expect(sent.map((s) => s.op)).toEqual(['readRadiologyOrder']);
    sent.length = 0;
    ok(await api.run({ kind: 'acknowledgeReport', orderId: U('1'), version: 3, releaseId: U('41') }, U('98')));
    expect(sent.map((s) => s.op)).toEqual(['readRadiologyOrder', 'acknowledgeReportRadiology']);
    sent.length = 0;
    ok(await api.run({ kind: 'recordPreparation', orderId: U('1'), version: 2, scheduleId: U('21'), requirementId: U('63'), ready: true }, U('97')));
    expect(sent.map((s) => s.op)).toEqual(['recordPreparationRadiology']);
    sent.length = 0;
    // Catalog commands carry the TYPE version (no single read): sent directly, the server checks the version.
    ok(await api.run({ kind: 'configureType', departmentId: U('5'), version: 4, code: 'SYN_A', active: false }, U('96')));
    expect(sent.map((s) => s.op)).toEqual(['configureExaminationRadiology']);
    expect(CONSEQUENTIAL_RADIOLOGY_ACTIONS).toEqual(REVALIDATED_RADIOLOGY_ACTIONS);
    for (const k of ['cancelItem', 'closeOrder', 'rescheduleExam', 'cancelSchedule', 'recordClearance', 'startExam', 'endExam', 'verifyReport', 'releaseReport', 'correctReport', 'acknowledgeReport'] as const) expect(CONSEQUENTIAL_RADIOLOGY_ACTIONS).toContain(k);
    expect(CONSEQUENTIAL_RADIOLOGY_ACTIONS).not.toContain('recordPreparation');
    expect(resultFieldOf('acknowledgeReport')).toBe('acknowledgementId');
    expect(resultFieldOf('linkTransport')).toBe('transportLinkId');
    expect(resultFieldOf('correctReport')).toBe('versionId');
    const a: RadiologyAction = { kind: 'acknowledgeReport', orderId: U('1'), version: 3, releaseId: U('41') };
    expect(sameRadiologyAction(a, { kind: 'acknowledgeReport', orderId: U('1'), version: 3, releaseId: U('41') })).toBe(true);
    expect(sameRadiologyAction(a, { kind: 'acknowledgeReport', orderId: U('1'), version: 3, releaseId: U('42') })).toBe(false);
  });

  it('reads: filters, candidates and includeHistory are sent only as set', async () => {
    const empty = { data: [], meta: { requestId: 'r', pagination: { limit: 20, hasMore: false, nextCursor: null } } };
    const api = createRadiologyApi(fake(() => empty));
    await api.ordersPage({ departmentId: null, encounterId: null })({ cursor: null, limit: 20 });
    await api.ordersPage({ departmentId: U('5'), encounterId: U('3') })({ cursor: null, limit: 20 });
    await api.releasesPage(false)(U('1'))({ cursor: null, limit: 20 });
    await api.releasesPage(true)(U('1'))({ cursor: null, limit: 20 });
    await api.candidatesPage(U('11'), U('23'), '2027-05-10T10:00:00+02:00')({ cursor: null, limit: 20 });
    expect(sent.map((s) => [s.op, s.query])).toEqual([
      ['readRadiologyOrders', { limit: '20' }],
      ['readRadiologyOrders', { limit: '20', departmentId: U('5'), encounterId: U('3') }],
      ['readRadiologyReleases', { limit: '20' }],
      ['readRadiologyReleases', { limit: '20', includeHistory: 'true' }],
      ['readRadiologyCandidates', { limit: '20', roomId: U('23'), startsAt: '2027-05-10T10:00:00+02:00' }],
    ]);
  });

  it('a schedule scan stopped at its page limit is stated as such, never as "not found"; a complete scan without it is "not found"; long version histories are flagged truncated', async () => {
    const page = (data: unknown[], hasMore: boolean) => ({ data, meta: { requestId: 'r', pagination: { limit: 100, hasMore, nextCursor: hasMore ? `c${sent.length}` : null } } });
    const endless = createRadiologyApi(fake(() => page([SCHEDULE], true)));
    expect(ok(await endless.scheduleLookup(U('11'), U('99')))).toEqual({ schedule: null, scanLimitReached: true });
    expect(sent).toHaveLength(SCAN_PAGES);
    expect(SCAN_PAGES).toBe(10);
    sent.length = 0;
    const wrapped = await endless.schedule(U('11'), U('99'));
    expect(wrapped.ok ? 'ok' : [wrapped.status, wrapped.error.code, wrapped.error.category]).toEqual([null, null, 'unknown']);
    sent.length = 0;
    const complete = createRadiologyApi(fake(() => page([SCHEDULE], false)));
    expect(ok(await complete.scheduleLookup(U('11'), U('99')))).toEqual({ schedule: null, scanLimitReached: false });
    const miss = await complete.schedule(U('11'), U('99'));
    expect(miss.ok ? '' : [miss.status, miss.error.code]).toEqual([404, 'RESOURCE_NOT_FOUND']);
    expect(ok(await complete.scheduleLookup(U('11'), U('21')))).toEqual({ schedule: expect.objectContaining({ scheduleId: U('21') }), scanLimitReached: false });
    sent.length = 0;
    const versions = createRadiologyApi(fake(() => page([VERSION], true)));
    const all = ok(await versions.allVersions(U('11')));
    expect(all.truncated).toBe(true);
    expect(all.versions).toHaveLength(10);
    expect(sent).toHaveLength(10);
    const short = createRadiologyApi(fake(() => page([VERSION], false)));
    expect(ok(await short.allVersions(U('11')))).toEqual({ versions: [expect.objectContaining({ versionId: U('31') })], truncated: false });
  });
});

// ---------------------------------------------------------------- i18n

describe('every label exists in both languages with the same placeholders', () => {
  const sq = hsSq as Record<string, string>;
  const en = hsEn as Record<string, string>;
  const radKeys = Object.keys(hsSq).filter((k) => k.startsWith('rad.') || k.startsWith('workspace.radiology.'));
  const sources = () => [
    ...fs.readdirSync(__dirname).filter((f) => /\.tsx?$/.test(f) && !f.includes('.test.')).map((f) => path.join(__dirname, f)),
    ...fs.readdirSync(path.join(__dirname, 'screens')).map((f) => path.join(__dirname, 'screens', f)),
  ];

  it('every published value set, perspective and confirmation is labelled in sq and en', () => {
    const keys = [
      ...ORDER_STATUSES.map((x) => `rad.orderStatus.${x}`),
      ...PRIORITIES.map((x) => `rad.priority.${x}`),
      ...TASK_STATUSES.map((x) => `rad.task.${x}`),
      ...['REJECTED', 'CANCELLED', 'none'].map((x) => `rad.disposition.${x}`),
      ...EXECUTION_STATUSES.map((x) => `rad.execution.${x}`),
      ...ITEM_PHASES.map((x) => `rad.phase.${x}`),
      ...SCHEDULE_END_REASONS.map((x) => `rad.endReason.${x}`),
      ...TRANSPORT_PHASES.map((x) => `rad.transport.${x}`),
      ...LEGS.map((x) => `rad.leg.${x}`),
      ...MODALITIES.map((x) => `rad.modality.${x}`),
      ...ITEM_REASONS.map((x) => `rad.reason.${x}`),
      ...VERIFY_REJECTION_REASONS.map((x) => `rad.verifyReason.${x}`),
      ...CORRECTION_REASONS.map((x) => `rad.correctionReason.${x}`),
      ...['draft', 'submitted', 'approved', 'rejected', 'released'].map((x) => `rad.version.${x}`),
      ...RADIOLOGY_PERSPECTIVES.map((x) => `rad.perspective.${x}`),
      'rad.release.effective',
      'rad.release.superseded',
      'workspace.radiology.title',
      'workspace.radiology.description',
    ];
    for (const k of keys) expect({ k, sq: !!sq[k]?.trim(), en: !!en[k]?.trim() }).toEqual({ k, sq: true, en: true });
    expect(Object.keys(hsEn).sort()).toEqual(Object.keys(hsSq).sort());
    const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const k of radKeys) expect({ k, v: vars(en[k]) }).toEqual({ k, v: vars(sq[k]) });
    for (const k of radKeys) expect({ k, sq: sq[k].trim() !== '', en: en[k].trim() !== '' }).toEqual({ k, sq: true, en: true });
  });

  it('every literal radiology key and every confirmation used by the feature exists in both languages', () => {
    const used = new Set<string>();
    const confirms = new Set<string>();
    for (const f of sources()) {
      const text = fs.readFileSync(f, 'utf8');
      for (const m of text.matchAll(/'((?:rad|workspace\.radiology)\.[A-Za-z0-9_.]+)'/g)) if (!m[1].endsWith('.')) used.add(m[1]);
      for (const m of text.matchAll(/confirmOf\('([A-Za-z]+)'\)/g)) confirms.add(m[1]);
    }
    expect(used.size).toBeGreaterThan(200);
    expect(confirms.size).toBeGreaterThan(10);
    for (const k of used) expect({ k, sq: !!sq[k], en: !!en[k] }).toEqual({ k, sq: true, en: true });
    for (const c of confirms) for (const k of [`rad.cmd.${c}.title`, `rad.cmd.${c}.body`]) expect({ k, sq: !!sq[k], en: !!en[k] }).toEqual({ k, sq: true, en: true });
  });

  it('no text or code interprets a report or shows an image (no finding, impression, abnormal / critical label, viewer, DICOM or PACS link)', () => {
    // The one boundary statement names what does NOT exist (images, viewers, RIS/PACS, DICOM); it is asserted to be that negation.
    expect(hsEn['rad.home.boundaries'].startsWith('There are no images, viewers, links, RIS/PACS or DICOM.')).toBe(true);
    expect(hsSq['rad.home.boundaries'].startsWith('Nuk ka imazhe, shikues, lidhje, RIS/PACS apo DICOM.')).toBe(true);
    for (const k of radKeys.filter((x) => x !== 'rad.home.boundaries')) expect({ k, en: /abnormal|critical|finding|impression|diagnos|recommend|viewer|dicom|pacs/i.test(en[k]), sq: /anormal|kritik|diagnoz|rekomand/i.test(sq[k]) }).toEqual({ k, en: false, sq: false });
    const code = (f: string) => fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    for (const f of sources()) expect({ f: path.basename(f), hit: /abnormal|critical|finding|impression|<Image|ImageBackground|WebView|dicom|pacs|https?:\/\//i.exec(code(f))?.[0] ?? null }).toEqual({ f: path.basename(f), hit: null });
  });
});

// ---------------------------------------------------------------- the 38 operations

describe('the 38 operations: workspace, mapping document', () => {
  it('the radiology operations are exactly the workspace operations', () => {
    expect(RADIOLOGY_OPERATION_IDS).toHaveLength(38);
    expect(new Set(RADIOLOGY_OPERATION_IDS).size).toBe(38);
    expect(Object.keys(RADIOLOGY_OPERATIONS)).toHaveLength(38);
    expect([...RADIOLOGY_OPERATION_IDS].sort()).toEqual([...workspaceById('radiology').operations].sort());
    for (const id of RADIOLOGY_OPERATION_IDS) expect(OPERATIONS[id].path.startsWith('/api/v1/hospitals/radiology/')).toBe(true);
    const published = (Object.keys(OPERATIONS) as OperationId[]).filter((id) => OPERATIONS[id].path.startsWith('/api/v1/hospitals/radiology/'));
    expect([...published].sort()).toEqual([...RADIOLOGY_OPERATION_IDS].sort());
  });

  it('SCREEN_OPERATION_MAPPING § D lists every Radiology operation exactly once (38 rows)', () => {
    const doc = fs.readFileSync(path.join(ROOT, 'docs/p16-08/SCREEN_OPERATION_MAPPING.md'), 'utf8');
    const section = doc.split(/^## /m).find((s) => s.startsWith('D Radiology'))!;
    expect(section).toBeDefined();
    const rows = section
      .split(/\r?\n/)
      .map((l) => /^\| `?([a-z][A-Za-z]+)`? \|/.exec(l)?.[1])
      .filter((id): id is string => !!id && id !== 'operationId');
    expect(rows).toHaveLength(38);
    expect(new Set(rows).size).toBe(38);
    expect([...rows].sort()).toEqual([...RADIOLOGY_OPERATION_IDS].sort());
    for (const id of rows) expect(OPERATIONS[id as OperationId]).toBeDefined();
  });
});
