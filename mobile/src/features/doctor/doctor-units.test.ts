/**
 * P16.05 Doctor workspace units (MOB-CARE-02/09..13/16/18): contract
 * projections (every defensive branch), P08 lifecycle stage and offers,
 * request shapes of the 15 operations through the REAL typed client.
 *
 * MOCK (labelled): a recording fake `fetch` that answers every call with a
 * contract-shaped body. Synthetic identifiers only.
 */
import { parseEffectivePermissions, type EffectivePermissions } from '@/access/permissions';
import type { Instant } from '@/design-system/components/forms/date-time-values';
import { createTranslator } from '@/localization/translator';
import { createApiClient } from '@/services/api/client/api-client';
import { OPERATIONS } from '@/services/api/generated/openapi.generated';

import { idOf, isBoundedText, isNullableInstant, isNullableUuid, isOrdinal, isRecordCode, isToken, isVersion, VERSION_MAX } from '../care/contract-guards';
import { createDoctorApi, sameDoctorAction, type DoctorAction } from './doctor-api';
import {
  DOCTOR_OPERATIONS,
  toDoctorAssignmentIdResult,
  toDoctorContext,
  toDoctorDepartment,
  toDoctorEncounter,
  toDoctorPatient,
  toDoctorResponseIdResult,
  toDoctorResponseVersion,
  toDoctorReviewDetail,
  toDoctorReviewItem,
  toDoctorSpecialization,
  toDoctorTaskIdResult,
  type DoctorReviewDetail,
} from './doctor-contracts';
import { canDoctor, doctorAssignmentStatus, doctorClarificationAnswer, doctorOffers, doctorStage, finalOutcomeLabel, isFinalOutcome } from './doctor-presentation';

const U = (n: number) => `5e000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const AT = '2026-12-06T08:05:00Z' as Instant;
const perms = (...codes: string[]) => parseEffectivePermissions(U(1), { permissions: codes });
const FULL = perms(
  'encounter.read.assigned',
  'patient.record.read.assigned',
  'doctor.review.accept',
  'doctor.review.execute',
  'doctor.response.create',
  'doctor.response.amend',
  'doctor.clarification.request',
  'workflow.task.accept',
  'workflow.task.execute',
  'clinical.coordination.history.read',
);
const translator = createTranslator({ locale: 'en' });
const t = (key: Parameters<typeof translator.t>[0], values?: Record<string, string | number>) => translator.t(key, values);

const response = (over: Record<string, unknown> = {}) => ({ responseId: U(30), ordinal: 1, outcome: 'REVIEW_COMPLETED', submittedAt: AT, clarification: null, acknowledgedAt: null, ...over });
const detailBody = (over: Record<string, unknown> = {}) => ({
  reviewId: U(10),
  requestId: U(11),
  encounterId: U(12),
  nursingTaskId: U(13),
  doctorTaskId: U(14),
  taskVersion: 3,
  taskStatus: 'IN_PROGRESS',
  assignmentId: U(15),
  assignmentStatus: 'ACCEPTED',
  reviewStatus: 'OPEN',
  response: null,
  followUp: null,
  ...over,
});
const detail = (over: Record<string, unknown> = {}) => toDoctorReviewDetail(detailBody(over)) as DoctorReviewDetail;

describe('shared contract guards (P16.05)', () => {
  it('accept exactly the published shapes', () => {
    expect(isToken('IN_PROGRESS')).toBe(true);
    expect(isToken('in_progress')).toBe(false);
    expect(isToken('A'.repeat(41))).toBe(false);
    expect(isNullableInstant(null)).toBe(true);
    expect(isNullableInstant('yesterday')).toBe(false);
    expect(isNullableUuid(null)).toBe(true);
    expect(isNullableUuid('x')).toBe(false);
    expect(isVersion(0)).toBe(true);
    expect(isVersion(VERSION_MAX)).toBe(true);
    expect(isVersion(VERSION_MAX + 1)).toBe(false);
    expect(isVersion(-1)).toBe(false);
    expect(isVersion(1.5)).toBe(false);
    expect(isOrdinal(2)).toBe(true);
    expect(isOrdinal('2')).toBe(false);
    expect(isRecordCode('SYN-0001')).toBe(true);
    expect(isRecordCode('syn 1')).toBe(false);
    expect(isBoundedText('Cardiology', 120)).toBe(true);
    expect(isBoundedText('', 120)).toBe(false);
    expect(isBoundedText('x'.repeat(121), 120)).toBe(false);
    expect(isBoundedText('a\u0007b', 120)).toBe(false);
    expect(idOf('taskId')({ taskId: U(1) })).toBe(U(1));
    expect(idOf('taskId')({ taskId: 'x' })).toBeNull();
    expect(idOf('taskId')([U(1)])).toBeNull();
  });
});

describe('doctor contract projections (MOB-CARE-02/09..11)', () => {
  it('context: own staff record with the DOCTOR role only', () => {
    expect(toDoctorContext({ staffId: U(1), staffCode: 'DOC-1', role: 'DOCTOR', extra: 'dropped' })).toEqual({ staffId: U(1), staffCode: 'DOC-1', role: 'DOCTOR' });
    expect(toDoctorContext({ staffId: U(1), staffCode: 'DOC-1', role: 'NURSE' })).toBeNull();
    expect(toDoctorContext({ staffId: 'x', staffCode: 'DOC-1', role: 'DOCTOR' })).toBeNull();
    expect(toDoctorContext({ staffId: U(1), staffCode: 'x'.repeat(33), role: 'DOCTOR' })).toBeNull();
    expect(toDoctorContext(null)).toBeNull();
  });

  it('departments and specializations', () => {
    const d = { assignmentId: U(1), departmentId: U(2), wardId: null, startedAt: AT };
    expect(toDoctorDepartment(d)).toEqual(d);
    expect(toDoctorDepartment({ ...d, wardId: U(3) })?.wardId).toBe(U(3));
    expect(toDoctorDepartment({ ...d, wardId: 'ward' })).toBeNull();
    expect(toDoctorDepartment({ ...d, startedAt: 'now' })).toBeNull();
    expect(toDoctorDepartment('x')).toBeNull();
    const s = { assignmentId: U(1), specializationId: U(2), code: 'INTMED', name: 'Internal medicine', assignedAt: AT };
    expect(toDoctorSpecialization(s)).toEqual(s);
    expect(toDoctorSpecialization({ ...s, name: '' })).toBeNull();
    expect(toDoctorSpecialization({ ...s, code: 'x'.repeat(33) })).toBeNull();
    expect(toDoctorSpecialization({ ...s, specializationId: 1 })).toBeNull();
  });

  it('assigned patients and encounters', () => {
    const p = { patientId: U(1), recordCode: 'SYN-1', identityStatus: 'VERIFIED', createdAt: AT, name: 'never shown' };
    expect(toDoctorPatient(p)).toEqual({ patientId: U(1), recordCode: 'SYN-1', identityStatus: 'VERIFIED', createdAt: AT });
    expect(toDoctorPatient({ ...p, recordCode: 'bad code' })).toBeNull();
    expect(toDoctorPatient({ ...p, identityStatus: 7 })).toBeNull();
    const e = { encounterId: U(2), patientId: U(1), encounterCode: 'ENC-1', type: 'INPATIENT', status: 'ACTIVE', openedAt: AT, updatedAt: AT };
    expect(toDoctorEncounter(e)).toEqual(e);
    expect(toDoctorEncounter({ ...e, encounterCode: '' })).toBeNull();
    expect(toDoctorEncounter({ ...e, updatedAt: null })).toBeNull();
    expect(toDoctorEncounter({ ...e, type: 'x' })).toBeNull();
  });

  it('review rows', () => {
    const row = {
      reviewId: U(1),
      requestId: U(2),
      encounterId: U(3),
      doctorTaskId: U(4),
      taskVersion: 1,
      taskStatus: 'ASSIGNED',
      assignmentId: U(5),
      assignmentStatus: 'OFFERED',
      assignedAt: AT,
      endedAt: null,
      reviewStatus: 'OPEN',
    };
    expect(toDoctorReviewItem(row)).toEqual(row);
    expect(toDoctorReviewItem({ ...row, endedAt: AT })?.endedAt).toBe(AT);
    expect(toDoctorReviewItem({ ...row, requestId: 'x' })).toBeNull();
    expect(toDoctorReviewItem({ ...row, taskVersion: -2 })).toBeNull();
    expect(toDoctorReviewItem({ ...row, assignedAt: null })).toBeNull();
    expect(toDoctorReviewItem({ ...row, endedAt: 'later' })).toBeNull();
    expect(toDoctorReviewItem(undefined)).toBeNull();
  });

  it('review detail: effective response, follow-up, and every malformed branch', () => {
    expect(detail()).toMatchObject({ taskVersion: 3, response: null, followUp: null });
    expect(detail({ response: response(), followUp: { taskId: U(20), status: 'ASSIGNED', version: 0 } })).toMatchObject({
      response: { responseId: U(30), ordinal: 1 },
      followUp: { taskId: U(20), status: 'ASSIGNED', version: 0 },
    });
    expect(toDoctorReviewDetail(detailBody({ nursingTaskId: 'x' }))).toBeNull();
    expect(toDoctorReviewDetail(detailBody({ taskVersion: 'v3' }))).toBeNull();
    expect(toDoctorReviewDetail(detailBody({ reviewStatus: null }))).toBeNull();
    expect(toDoctorReviewDetail(detailBody({ response: { ...response(), submittedAt: 'x' } }))).toBeNull();
    expect(toDoctorReviewDetail(detailBody({ response: response({ clarification: { answer: 'x', recordedAt: AT } }) }))).toBeNull();
    expect(toDoctorReviewDetail(detailBody({ followUp: { taskId: U(20), status: 'ASSIGNED' } }))).toBeNull();
    expect(toDoctorReviewDetail(detailBody({ followUp: 'pending' }))).toBeNull();
    expect(toDoctorReviewDetail([])).toBeNull();
  });

  it('response versions carry their effective flag', () => {
    expect(toDoctorResponseVersion({ ...response(), effective: true })).toMatchObject({ responseId: U(30), effective: true });
    expect(toDoctorResponseVersion(response())).toBeNull();
    expect(toDoctorResponseVersion({ ...response({ ordinal: 'one' }), effective: false })).toBeNull();
    expect(toDoctorResponseVersion(null)).toBeNull();
  });

  it('command results are the published identifiers only', () => {
    expect(toDoctorAssignmentIdResult({ assignmentId: U(1) })).toBe(U(1));
    expect(toDoctorTaskIdResult({ taskId: U(2) })).toBe(U(2));
    expect(toDoctorResponseIdResult({ responseId: U(3) })).toBe(U(3));
    expect(toDoctorResponseIdResult({ responseId: 'x' })).toBeNull();
  });

  it('every doctor operation is published, permission-protected, and every mutation is idempotent', () => {
    for (const id of Object.values(DOCTOR_OPERATIONS)) {
      const op = OPERATIONS[id];
      expect(op.authorization?.boundary).toBe('permission-protected');
      if (op.method !== 'GET') expect(op.idempotencyKey).toBe(true);
    }
  });
});

describe('P08 lifecycle stage and offered actions (MOB-CARE-12/13)', () => {
  const kinds = (d: DoctorReviewDetail, p: EffectivePermissions | null = FULL) => doctorOffers(d, p).map((o) => o.kind);

  it.each([
    ['resolved', { reviewStatus: 'RESOLVED' }],
    ['completed', { taskStatus: 'COMPLETED', assignmentStatus: 'FINISHED' }],
    ['completed', { taskStatus: 'PENDING_VERIFICATION' }],
    ['offered', { taskStatus: 'ASSIGNED', assignmentStatus: 'OFFERED' }],
    ['unknown', { taskStatus: 'IN_PROGRESS', assignmentStatus: 'OFFERED' }],
    ['unknown', { assignmentStatus: 'FINISHED' }],
    ['accepted', { taskStatus: 'ACCEPTED' }],
    ['unknown', { taskStatus: 'PENDING' }],
    ['respond', {}],
    ['awaitingClarification', { response: response({ outcome: 'ADDITIONAL_INFORMATION_REQUIRED' }) }],
    ['clarificationAnswered', { response: response({ outcome: 'ADDITIONAL_INFORMATION_REQUIRED', clarification: { answer: 'NO_CHANGE_REPORTED', recordedAt: AT } }) }],
    ['awaitingAcknowledgement', { response: response() }],
    ['readyToComplete', { response: response({ acknowledgedAt: AT }) }],
    ['unknown', { response: response({ outcome: 'FUTURE_OUTCOME' }) }],
    ['unknown', { reviewStatus: 'ARCHIVED' }],
    ['unknown', { assignmentStatus: 'REJECTED' }],
    ['unknown', { taskStatus: 'PAUSED' }],
  ])('stage %s for %j', (expected, over) => {
    expect(doctorStage(detail(over))).toBe(expected);
  });

  it('offers follow the lifecycle; completion only after acknowledgement; no amendment once a follow-up exists; no reject', () => {
    expect(kinds(detail({ taskStatus: 'ASSIGNED', assignmentStatus: 'OFFERED' }))).toEqual(['accept']);
    expect(kinds(detail({ taskStatus: 'ACCEPTED' }))).toEqual(['start']);
    expect(kinds(detail())).toEqual(['submit', 'clarify']);
    expect(kinds(detail({ response: response({ outcome: 'ADDITIONAL_INFORMATION_REQUIRED' }) }))).toEqual([]);
    expect(kinds(detail({ response: response({ outcome: 'ADDITIONAL_INFORMATION_REQUIRED', clarification: { answer: 'INFORMATION_PROVIDED', recordedAt: AT } }) }))).toEqual(['amend', 'clarify']);
    expect(kinds(detail({ response: response() }))).toEqual(['amend', 'clarify']);
    expect(kinds(detail({ response: response({ acknowledgedAt: AT }) }))).toEqual(['complete', 'amend']);
    expect(kinds(detail({ response: response({ acknowledgedAt: AT }), followUp: { taskId: U(20), status: 'ASSIGNED', version: 0 } }))).toEqual(['complete']);
    expect(kinds(detail({ taskStatus: 'COMPLETED', assignmentStatus: 'FINISHED' }))).toEqual([]);
    const all = [detail(), detail({ response: response() }), detail({ response: response({ acknowledgedAt: AT }) })].flatMap((d) => kinds(d));
    expect(all).not.toContain('reject');
  });

  it('offers need the published permissions; a clarification after a response also needs the amend code', () => {
    const noAmend = perms('encounter.read.assigned', 'doctor.review.accept', 'doctor.review.execute', 'doctor.response.create', 'doctor.clarification.request', 'workflow.task.execute', 'clinical.coordination.history.read');
    expect(kinds(detail(), noAmend)).toEqual(['submit', 'clarify']);
    expect(kinds(detail({ response: response() }), noAmend)).toEqual([]);
    expect(kinds(detail({ taskStatus: 'ASSIGNED', assignmentStatus: 'OFFERED' }), perms('encounter.read.assigned', 'doctor.review.accept'))).toEqual([]);
    expect(kinds(detail({ taskStatus: 'ACCEPTED' }), perms('encounter.read.assigned', 'doctor.review.execute'))).toEqual([]);
    expect(kinds(detail({ response: response({ acknowledgedAt: AT }) }), null)).toEqual([]);
    expect(canDoctor(perms('doctor.review.accept', 'encounter.read.assigned'), 'inbox')).toBe(false);
    expect(canDoctor(FULL, 'history')).toBe(true);
  });

  it('labels: only published values, anything else is "unknown" and neutral', () => {
    expect(doctorAssignmentStatus(t, 'OFFERED')).toEqual({ label: 'Offered', tone: 'warning' });
    expect(doctorAssignmentStatus(t, 'ACCEPTED').tone).toBe('info');
    expect(doctorAssignmentStatus(t, 'FINISHED').tone).toBe('neutral');
    expect(doctorAssignmentStatus(t, 'GONE')).toEqual({ label: 'Unknown value', tone: 'neutral' });
    expect(finalOutcomeLabel(t, 'NURSING_FOLLOW_UP_REQUIRED')).toBe('Nursing follow-up required');
    expect(doctorClarificationAnswer(t, 'NO_CHANGE_REPORTED')).toBe('The nurse reported no change');
    expect(doctorClarificationAnswer(t, 'MAYBE')).toBe('Unknown value');
    expect(isFinalOutcome('REVIEW_COMPLETED')).toBe(true);
    expect(isFinalOutcome('ADDITIONAL_INFORMATION_REQUIRED')).toBe(false);
  });
});

describe('request shapes of the 15 doctor operations through the real typed client (MOB-CARE-16)', () => {
  type Sent = { method: string; path: string; query: URLSearchParams; headers: Record<string, string>; body: unknown };
  function setup(reply: (s: Sent) => unknown) {
    const sent: Sent[] = [];
    const fetch = jest.fn(async (url: string, init: RequestInit) => {
      const u = new URL(url);
      const s = { method: init.method ?? 'GET', path: u.pathname, query: u.searchParams, headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(init.body as string) : undefined };
      sent.push(s);
      const text = JSON.stringify({ data: reply(s), meta: { requestId: U(99), ...(s.method === 'GET' && Array.isArray(reply(s)) ? { pagination: { limit: 20, hasMore: false, nextCursor: null } } : {}) } });
      return { status: 200, headers: { get: () => null }, text: async () => text } as unknown as Response;
    });
    const client = createApiClient({ baseUrl: 'https://api.hf1.invalid', getAccessToken: async () => 'synthetic-token', fetch: fetch as unknown as typeof globalThis.fetch });
    const api = createDoctorApi((operation, options) => client.call(operation as never, { ...(options as object), hospitalId: U(500) } as never) as never);
    return { api, sent };
  }

  it('reads send only the published filters and paginate with limit/cursor', async () => {
    const { api, sent } = setup((s) => (s.path.endsWith('/doctors/me') ? { staffId: U(1), staffCode: 'DOC-1', role: 'DOCTOR' } : []));
    await api.context();
    await api.departmentsPage({ cursor: null, limit: 20 });
    await api.specializationsPage({ cursor: 'c1', limit: 5 });
    await api.patientsPage({ recordCode: 'SYN-1', identityStatus: 'TEMPORARY' })({ cursor: null, limit: 20 });
    await api.patientsPage({ recordCode: null, identityStatus: null })({ cursor: null, limit: 20 });
    await api.encountersPage(U(7), { status: 'ACTIVE', type: 'EMERGENCY' })({ cursor: null, limit: 20 });
    await api.encountersPage(U(7), { status: null, type: null })({ cursor: null, limit: 20 });
    await api.inboxPage({ cursor: null, limit: 20 });
    await api.historyPage({ cursor: null, limit: 20 });
    await api.responsesPage(U(8))({ cursor: null, limit: 20 });
    const q = (i: number) => Object.fromEntries(sent[i].query.entries());
    expect(sent.map((s) => s.path.replace('/api/v1/hospitals', ''))).toEqual([
      '/doctors/me',
      '/doctors/me/departments',
      '/doctors/me/specializations',
      '/doctors/patients',
      '/doctors/patients',
      `/doctors/patients/${U(7)}/encounters`,
      `/doctors/patients/${U(7)}/encounters`,
      '/doctors/reviews',
      '/doctors/reviews/history',
      `/doctors/reviews/${U(8)}/responses`,
    ]);
    expect(q(2)).toEqual({ limit: '5', cursor: 'c1' });
    expect(q(3)).toEqual({ limit: '20', recordCode: 'SYN-1', identityStatus: 'TEMPORARY' });
    expect(q(4)).toEqual({ limit: '20' });
    expect(q(5)).toEqual({ limit: '20', status: 'ACTIVE', type: 'EMERGENCY' });
    expect(q(6)).toEqual({ limit: '20' });
    expect(sent.every((s) => s.headers['X-Hospital-Id'] === U(500) && s.method === 'GET' && !s.headers['Idempotency-Key'])).toBe(true);
  });

  it('commands send the doctor task version and the caller key; clarification names the effective version only when there is one', async () => {
    const { api, sent } = setup((s) => (s.path.endsWith('/accept') ? { assignmentId: U(1) } : /\/(start|complete)$/.test(s.path) ? { taskId: U(2) } : { responseId: U(3) }));
    const r = U(10);
    const actions: DoctorAction[] = [
      { kind: 'accept', reviewId: r, version: 1 },
      { kind: 'start', reviewId: r, version: 2 },
      { kind: 'submit', reviewId: r, version: 3, outcome: 'REVIEW_COMPLETED' },
      { kind: 'clarify', reviewId: r, version: 4, effectiveResponseId: U(3) },
      { kind: 'clarify', reviewId: r, version: 4, effectiveResponseId: null },
      { kind: 'amend', reviewId: r, responseId: U(3), version: 5, outcome: 'NURSING_FOLLOW_UP_REQUIRED' },
      { kind: 'complete', reviewId: r, version: 6 },
    ];
    const results = [];
    for (const [i, a] of actions.entries()) results.push(await api.run(a, U(200 + i)));
    expect(results.map((x) => (x.ok ? x.data.id : null))).toEqual([U(1), U(2), U(3), U(3), U(3), U(3), U(2)]);
    expect(sent.map((s) => [s.method, s.path.replace(`/api/v1/hospitals/doctors/reviews/${r}`, ''), s.body, s.headers['Idempotency-Key']])).toEqual([
      ['POST', '/accept', { version: 1 }, U(200)],
      ['POST', '/start', { version: 2 }, U(201)],
      ['POST', '/responses', { version: 3, outcome: 'REVIEW_COMPLETED' }, U(202)],
      ['POST', '/clarifications', { version: 4, effectiveResponseId: U(3) }, U(203)],
      ['POST', '/clarifications', { version: 4 }, U(204)],
      ['POST', `/responses/${U(3)}/amend`, { version: 5, outcome: 'NURSING_FOLLOW_UP_REQUIRED' }, U(205)],
      ['POST', '/complete', { version: 6 }, U(206)],
    ]);
  });

  it('a malformed command result is rejected, never reported as success', async () => {
    const { api } = setup(() => ({ responseId: 'not-a-uuid' }));
    const res = await api.run({ kind: 'submit', reviewId: U(10), version: 1, outcome: 'REVIEW_COMPLETED' }, U(300));
    expect(res.ok).toBe(false);
  });

  it('two actions are the same logical mutation only when every field is equal', () => {
    const a: DoctorAction = { kind: 'amend', reviewId: U(1), responseId: U(2), version: 3, outcome: 'REVIEW_COMPLETED' };
    expect(sameDoctorAction(a, { ...a })).toBe(true);
    expect(sameDoctorAction(a, { ...a, outcome: 'NURSING_FOLLOW_UP_REQUIRED' })).toBe(false);
    expect(sameDoctorAction(a, { kind: 'complete', reviewId: U(1), version: 3 })).toBe(false);
  });
});
