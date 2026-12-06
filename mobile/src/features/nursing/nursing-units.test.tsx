/**
 * P16.05 unit evidence: contract projections, presentation rules, the shared
 * idempotent-command model, deterministic time text and the Doctor boundary.
 * All values are synthetic (`5e000000-` identifiers).
 */
import { act, renderHook } from '@testing-library/react-native';

import { parseEffectivePermissions } from '@/access/permissions';
import { formatInstantInZone, wallClockIn, type Instant } from '@/design-system/components/forms/date-time-values';
import { FEATURE_REGISTRY } from '@/features/feature-registry';
import { canEnterWorkspace, deferredFeatures, isWorkspaceId } from '@/navigation/workspace-catalog';
import type { ApiResult } from '@/services/api/client/api-client';
import { OPERATIONS } from '@/services/api/generated/openapi.generated';
import { useIdempotentCommand } from '@/services/operations/use-idempotent-command';

import { DOCTOR_OPERATION_CRITERIA, DOCTOR_OPERATIONS } from '../doctor/doctor-contracts';
import { sameAction, type NursingAction } from './nursing-api';
import {
  NURSING_OPERATIONS,
  toAssistanceAssignment,
  toDoctorReview,
  toNursingContext,
  toNursingPatient,
  toPatientAssistance,
  toWorkflowTask,
  type DoctorReview,
  type WorkflowTask,
} from './nursing-contracts';
import { canAskDoctor, isWorkable, reviewStage, taskActions } from './nursing-presentation';

const U = (n: number) => `5e000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const AT = '2026-12-06T08:05:00Z' as Instant;
const perms = (...codes: string[]) => parseEffectivePermissions(U(1), { permissions: codes });
const ALL = perms(
  'encounter.read.assigned',
  'workflow.task.read.assigned',
  'workflow.task.execute',
  'workflow.task.accept',
  'workflow.task.reject',
  'workflow.task.escalate',
  'nursing.review.escalate',
);

const task = (over: Partial<WorkflowTask> = {}): WorkflowTask => ({
  taskId: U(10),
  requestId: U(11),
  taskCode: 'PATIENT_ASSISTANCE',
  departmentId: U(12),
  required: true,
  requiresVerification: false,
  status: 'ASSIGNED',
  priority: 'NORMAL',
  version: 3,
  ownAssignmentId: U(13),
  createdAt: AT,
  updatedAt: AT,
  ...over,
});

describe('contract projections (MOB-CARE-02/04/05/06)', () => {
  it('accepts exactly the published shapes and drops unknown fields', () => {
    expect(toNursingContext({ staffId: U(2), staffCode: 'NUR-1', roles: ['NURSE'], name: 'never shown' })).toEqual({ staffId: U(2), staffCode: 'NUR-1', roles: ['NURSE'] });
    expect(toWorkflowTask({ ...task(), extra: 'x' })).toEqual(task());
    expect(toPatientAssistance({ requestId: U(3), encounterId: U(4), description: null })).toEqual({ requestId: U(3), encounterId: U(4), description: null });
  });

  it('rejects malformed values instead of guessing', () => {
    expect(toNursingContext({ staffId: U(2), staffCode: 'NUR-1', roles: [] })).toBeNull();
    expect(toNursingContext({ staffId: U(2), staffCode: 'NUR-1', roles: ['NURSE', 'HEAD_NURSE', 'NURSE'] })).toBeNull();
    expect(toWorkflowTask({ ...task(), version: -1 })).toBeNull();
    expect(toWorkflowTask({ ...task(), version: 2147483648 })).toBeNull();
    expect(toWorkflowTask({ ...task(), taskCode: 'lower' })).toBeNull();
    expect(toWorkflowTask({ ...task(), taskId: '00000000-0000-0000-0000-000000000000' })).toBeNull();
    expect(toNursingPatient({ patientId: U(5), recordCode: 'bad code', identityStatus: 'VERIFIED', createdAt: AT })).toBeNull();
    expect(toPatientAssistance({ requestId: U(3), encounterId: U(4), description: 'tab\there' })).toBeNull();
    expect(
      toAssistanceAssignment({ assignmentId: U(1), requestId: U(2), encounterId: U(3), taskId: U(4), reviewId: null, assignmentStatus: 'OFFERED', requestStatus: 'OPEN', taskStatus: 'ASSIGNED', taskVersion: 1, assignedAt: 'yesterday', endedAt: null }),
    ).toBeNull();
  });

  it('a review with a malformed effective response or follow-up is rejected as a whole', () => {
    const base = { reviewId: U(1), requestId: U(2), encounterId: U(3), nursingTaskId: U(4), nursingTaskVersion: 2, doctorTaskId: U(5), doctorTaskStatus: 'IN_PROGRESS', reviewStatus: 'OPEN', response: null, followUp: null };
    expect(toDoctorReview(base)).not.toBeNull();
    expect(toDoctorReview({ ...base, response: { responseId: U(6), ordinal: 1, outcome: 'REVIEW_COMPLETED', submittedAt: AT, clarification: null } })).toBeNull();
    expect(toDoctorReview({ ...base, followUp: { taskId: U(7), status: 'ASSIGNED' } })).toBeNull();
  });

  it('every operation the Nurse UI uses is published, permission-protected, and every mutation is idempotent', () => {
    for (const id of Object.values(NURSING_OPERATIONS)) {
      const op = OPERATIONS[id];
      expect(op).toBeDefined();
      expect(op.authorization?.boundary).toBe('permission-protected');
      if (op.method !== 'GET') expect(op.idempotencyKey).toBe(true);
    }
    expect(Object.keys(NURSING_OPERATIONS)).toHaveLength(21);
  });
});

describe('task lifecycle presentation (MOB-CARE-07)', () => {
  const kinds = (t: WorkflowTask, p = ALL) => taskActions(t, p).map((a) => a.action.kind);

  it('offers only the published transitions for the authoritative status', () => {
    expect(kinds(task())).toEqual(['accept', 'reject']);
    expect(kinds(task({ status: 'ACCEPTED' }))).toEqual(['start']);
    expect(kinds(task({ status: 'IN_PROGRESS' }))).toEqual(['complete']);
    expect(kinds(task({ status: 'IN_PROGRESS', requiresVerification: true }))).toEqual(['submit']);
    for (const status of ['PENDING', 'PENDING_VERIFICATION', 'VERIFIED', 'COMPLETED', 'CANCELLED', 'FUTURE_STATE']) expect(kinds(task({ status }))).toEqual([]);
  });

  it('an assignment that is not the nurse’s own cannot be accepted', () => {
    expect(kinds(task({ ownAssignmentId: null }))).toEqual([]);
  });

  it('each action carries the task version and needs its own permission code', () => {
    const [accept] = taskActions(task({ version: 7 }), ALL);
    expect(accept.action).toEqual({ kind: 'accept', assignmentId: U(13), version: 7 });
    expect(kinds(task(), perms('workflow.task.read.assigned', 'workflow.task.reject'))).toEqual(['reject']);
    expect(kinds(task({ status: 'IN_PROGRESS' }), perms('workflow.task.read.assigned'))).toEqual([]);
  });

  it('consequential steps need confirmation; accept and start are one click', () => {
    const confirm = (t: WorkflowTask) => Object.fromEntries(taskActions(t, ALL).map((a) => [a.action.kind, a.confirm]));
    expect(confirm(task())).toEqual({ accept: false, reject: true });
    expect(confirm(task({ status: 'ACCEPTED' }))).toEqual({ start: false });
    expect(confirm(task({ status: 'IN_PROGRESS' }))).toEqual({ complete: true });
  });

  it('escalation needs an accepted or started task; a doctor review needs a started one', () => {
    expect(isWorkable(task({ status: 'ACCEPTED' }))).toBe(true);
    expect(canAskDoctor(task({ status: 'ACCEPTED' }))).toBe(false);
    expect(canAskDoctor(task({ status: 'IN_PROGRESS' }))).toBe(true);
    expect(isWorkable(task({ status: 'ASSIGNED' }))).toBe(false);
  });

  it('identical actions are one logical mutation; any changed field is a new one', () => {
    const a: NursingAction = { kind: 'escalate', taskId: U(1), version: 2, destinationDepartmentId: U(3), reason: 'BLOCKED' };
    expect(sameAction(a, { ...a })).toBe(true);
    expect(sameAction(a, { ...a, version: 3 })).toBe(false);
    expect(sameAction(a, { ...a, reason: 'SUPERVISOR' })).toBe(false);
    expect(sameAction({ kind: 'submit', taskId: U(1), version: 2 }, { kind: 'complete', taskId: U(1), version: 2 })).toBe(false);
  });
});

describe('effective response and follow-up stages (MOB-CARE-14)', () => {
  const review = (over: Partial<DoctorReview> = {}, response: Partial<NonNullable<DoctorReview['response']>> | null = {}): DoctorReview => ({
    reviewId: U(1),
    requestId: U(2),
    encounterId: U(3),
    nursingTaskId: U(4),
    nursingTaskVersion: 5,
    doctorTaskId: U(6),
    doctorTaskStatus: 'IN_PROGRESS',
    reviewStatus: 'OPEN',
    response: response === null ? null : { responseId: U(7), ordinal: 1, outcome: 'REVIEW_COMPLETED', submittedAt: AT, clarification: null, acknowledgedAt: null, ...response },
    followUp: null,
    ...over,
  });

  it('derives the stage only from the authoritative review', () => {
    expect(reviewStage(review({}, null))).toBe('awaitingResponse');
    expect(reviewStage(review({}, { outcome: 'ADDITIONAL_INFORMATION_REQUIRED' }))).toBe('clarificationRequired');
    expect(reviewStage(review({}, { outcome: 'ADDITIONAL_INFORMATION_REQUIRED', clarification: { answer: 'NO_CHANGE_REPORTED', recordedAt: AT } }))).toBe('awaitingAmendment');
    expect(reviewStage(review())).toBe('acknowledgementRequired');
    expect(reviewStage(review({}, { acknowledgedAt: AT }))).toBe('awaitingDoctorCompletion');
    expect(reviewStage(review({ doctorTaskStatus: 'COMPLETED' }, { acknowledgedAt: AT }))).toBe('readyToResolve');
    expect(reviewStage(review({ reviewStatus: 'RESOLVED' }))).toBe('resolved');
  });

  it('a mandatory follow-up must be completed (or verified) before resolution', () => {
    const ack = { outcome: 'NURSING_FOLLOW_UP_REQUIRED', acknowledgedAt: AT };
    expect(reviewStage(review({ doctorTaskStatus: 'COMPLETED' }, ack))).toBe('followUpPending');
    expect(reviewStage(review({ doctorTaskStatus: 'COMPLETED', followUp: { taskId: U(9), status: 'IN_PROGRESS', version: 1 } }, ack))).toBe('followUpPending');
    expect(reviewStage(review({ doctorTaskStatus: 'COMPLETED', followUp: { taskId: U(9), status: 'CANCELLED', version: 1 } }, ack))).toBe('followUpPending');
    expect(reviewStage(review({ doctorTaskStatus: 'COMPLETED', followUp: { taskId: U(9), status: 'VERIFIED', version: 2 } }, ack))).toBe('readyToResolve');
  });

  it('unknown values are never read as a known state', () => {
    expect(reviewStage(review({ reviewStatus: 'ARCHIVED' }))).toBe('unknown');
    expect(reviewStage(review({}, { outcome: 'AI_SUGGESTION' }))).toBe('unknown');
  });
});

describe('one logical mutation = one Idempotency-Key (MOB-CARE-16)', () => {
  type P = { readonly v: number };
  const failure = (over: object) => ({ ok: false as const, kind: 'http' as const, status: 409, requestId: null, outcomeUnknown: false, error: { code: 'X', category: 'conflict', messageKey: 'apiError.conflict', retryable: false }, ...over });

  function setup(replies: ApiResult<string>[]) {
    let n = 0;
    const keys: string[] = [];
    const run = jest.fn(async (_p: P, key: string) => {
      keys.push(key);
      return replies.shift()!;
    });
    const hook = renderHook(() => useIdempotentCommand<P, string>(run, { same: (a, b) => a.v === b.v, conflictCodes: ['EXPECTED_VERSION_CONFLICT'], createKey: () => `key-${++n}` }));
    return { hook, keys, run };
  }

  it('a definite failure followed by the same payload reuses the key; a changed payload gets a new one', async () => {
    const { hook, keys } = setup([failure({ status: 403, error: { code: 'PERMISSION_DENIED' } }) as never, failure({ status: 403, error: { code: 'PERMISSION_DENIED' } }) as never, { ok: true, status: 200, data: 'id', requestId: null } as never]);
    const r = await hook;
    await act(async () => void r.result.current.submit({ v: 1 }));
    await act(async () => void r.result.current.submit({ v: 1 }));
    await act(async () => void r.result.current.submit({ v: 2 }));
    expect(keys).toEqual(['key-1', 'key-1', 'key-2']);
    expect(r.result.current.state.status).toBe('confirmed');
  });

  it('an unknown outcome locks the payload: no new submission, only the same key again', async () => {
    const { hook, keys } = setup([failure({ kind: 'network', status: null, outcomeUnknown: true }) as never, { ok: true, status: 200, data: 'id', requestId: null } as never]);
    const r = await hook;
    await act(async () => void r.result.current.submit({ v: 1 }));
    expect(r.result.current.state.status).toBe('outcomeUnknown');
    let accepted = true;
    await act(async () => {
      accepted = r.result.current.submit({ v: 2 });
    });
    expect(accepted).toBe(false);
    await act(async () => void r.result.current.resendSame());
    expect(keys).toEqual(['key-1', 'key-1']);
    expect(r.result.current.state.status).toBe('confirmed');
  });

  it('a version conflict is a conflict (refresh needed), not a failure to retry', async () => {
    const { hook } = setup([failure({ error: { code: 'EXPECTED_VERSION_CONFLICT' } }) as never]);
    const r = await hook;
    await act(async () => void r.result.current.submit({ v: 1 }));
    expect(r.result.current.state.status).toBe('conflict');
    expect(r.result.current.resendSame()).toBe(false);
  });

  it('after a refresh the unknown-outcome lock can be released, and the old key is never reused for a new payload', async () => {
    const { hook, keys } = setup([failure({ kind: 'network', status: null, outcomeUnknown: true }) as never, { ok: true, status: 200, data: 'id', requestId: null } as never]);
    const r = await hook;
    await act(async () => void r.result.current.submit({ v: 1 }));
    await act(async () => r.result.current.abandonAfterRefresh());
    expect(r.result.current.state.status).toBe('idle');
    await act(async () => void r.result.current.submit({ v: 2 }));
    expect(keys).toEqual(['key-1', 'key-2']);
  });
});

describe('deterministic instant text (MOB-CARE-18)', () => {
  it('Albanian and English, 24-hour, month names from the app, never "p.d."', () => {
    expect(formatInstantInZone(AT, 'sq', 'UTC')).toBe('6 dhjetor 2026, 08:05');
    expect(formatInstantInZone(AT, 'en', 'UTC')).toBe('6 Dec 2026, 08:05');
    expect(formatInstantInZone('2026-11-30T21:15:00Z' as Instant, 'sq', 'UTC')).toBe('30 nëntor 2026, 21:15');
  });

  it('a published hospital zone is applied exactly; a missing or unknown zone is never guessed', () => {
    expect(formatInstantInZone('2026-12-06T23:30:00Z' as Instant, 'en', 'Europe/Tirane')).toBe('7 Dec 2026, 00:30');
    expect(formatInstantInZone('2026-07-06T23:30:00Z' as Instant, 'en', 'Europe/Tirane')).toBe('7 Jul 2026, 01:30');
    expect(formatInstantInZone(AT, 'en', 'Mars/Olympus')).toBeNull();
    expect(wallClockIn('not-an-instant' as never, 'UTC')).toBeNull();
  });
});

// Replaces the three P07 "Doctor workspace boundary (MOB-CARE-09..13 BLOCKED)"
// tests: the verified P11 package (bae1b57) publishes the 15 Doctor Management
// operations, so the boundary module was removed and these tests now assert
// the opposite, contract-derived facts (documented in docs/p16-05/TEST_EVIDENCE.md).
describe('Doctor workspace contract (MOB-CARE-09..13, P11 bae1b57)', () => {
  const DOCTOR_PATH = /^\/api\/v1\/hospitals\/doctors(\/|$)/;

  it('the pinned contract publishes exactly the 15 doctor operations the Doctor UI uses, all protected and idempotent when mutating', () => {
    const published = (Object.keys(OPERATIONS) as (keyof typeof OPERATIONS)[]).filter((id) => DOCTOR_PATH.test(OPERATIONS[id].path));
    expect(new Set(published)).toEqual(new Set(Object.values(DOCTOR_OPERATIONS)));
    expect(published).toHaveLength(15);
    for (const id of published) {
      expect(OPERATIONS[id].authorization?.boundary).toBe('permission-protected');
      if (OPERATIONS[id].method !== 'GET') expect(OPERATIONS[id].idempotencyKey).toBe(true);
    }
  });

  it('maps every doctor operation to MOB-CARE-09..13 and every criterion to at least one operation', () => {
    expect(Object.keys(DOCTOR_OPERATION_CRITERIA).sort()).toEqual(Object.keys(DOCTOR_OPERATIONS).sort());
    expect(new Set(Object.values(DOCTOR_OPERATION_CRITERIA))).toEqual(new Set(['MOB-CARE-09', 'MOB-CARE-10', 'MOB-CARE-11', 'MOB-CARE-12', 'MOB-CARE-13']));
  });

  it('doctor is a navigable workspace entered only with hospital-scoped doctor codes, and is no longer a deferred area', () => {
    expect(isWorkspaceId('doctor')).toBe(true);
    expect(FEATURE_REGISTRY.find((f) => f.id === 'doctor')).toBeDefined();
    const doctorCodes = perms('encounter.read.assigned', 'doctor.review.accept', 'doctor.review.execute', 'doctor.response.create');
    expect(deferredFeatures(doctorCodes).map((f) => f.id)).not.toContain('doctor');
    expect(canEnterWorkspace(doctorCodes, 'doctor')).toBe(true);
    expect(canEnterWorkspace(perms('encounter.read.assigned'), 'doctor')).toBe(false);
  });
});
