/**
 * P16.05 defensive projection branches of the Nurse contracts (MOB-CARE-02):
 * every published field of every projection is checked once with a valid and
 * once with an invalid value, so that a malformed body is never shown.
 * Synthetic values only; no network.
 */
import type { Instant } from '@/design-system/components/forms/date-time-values';

import {
  toAssignmentIdResult,
  toAssistanceAssignment,
  toCareTeamMember,
  toDoctorResponse,
  toDoctorReview,
  toEscalationIdResult,
  toNursingContext,
  toNursingDepartment,
  toNursingEncounter,
  toNursingPatient,
  toPatientAssistance,
  toResponseIdResult,
  toReviewIdResult,
  toTaskEscalation,
  toTaskIdResult,
  toWorkflowTask,
} from './nursing-contracts';

const U = (n: number) => `5e000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const AT = '2026-12-06T08:05:00Z' as Instant;

/** Applies each invalid override to a valid body and expects the projection to refuse it. */
function refuses(project: (v: unknown) => unknown, valid: Record<string, unknown>, invalid: Record<string, unknown>[]) {
  expect(project(valid)).not.toBeNull();
  for (const over of invalid) expect([over, project({ ...valid, ...over })]).toEqual([over, null]);
  expect(project(null)).toBeNull();
  expect(project([valid])).toBeNull();
}

describe('nurse contract projections: every defensive branch (MOB-CARE-02)', () => {
  it('own nursing context', () => {
    refuses(toNursingContext, { staffId: U(1), staffCode: 'NUR-1', roles: ['NURSE', 'HEAD_NURSE'] }, [
      { staffId: 'x' },
      { staffCode: 7 },
      { staffCode: '' },
      { staffCode: 'x'.repeat(33) },
      { roles: 'NURSE' },
      { roles: ['nurse'] },
    ]);
  });

  it('department assignments', () => {
    refuses(toNursingDepartment, { assignmentId: U(1), departmentId: U(2), wardId: U(3), startedAt: AT }, [
      { assignmentId: null },
      { departmentId: 'x' },
      { wardId: 'ward' },
      { startedAt: '2026-12-06' },
    ]);
    expect(toNursingDepartment({ assignmentId: U(1), departmentId: U(2), wardId: null, startedAt: AT })?.wardId).toBeNull();
  });

  it('assigned patients and encounters', () => {
    refuses(toNursingPatient, { patientId: U(1), recordCode: 'SYN-1', identityStatus: 'VERIFIED', createdAt: AT }, [
      { patientId: 'x' },
      { identityStatus: 'verified' },
      { createdAt: 0 },
      { recordCode: 1 },
      { recordCode: '-SYN' },
    ]);
    refuses(toNursingEncounter, { encounterId: U(1), patientId: U(2), encounterCode: 'ENC-1', type: 'INPATIENT', status: 'ACTIVE', openedAt: AT, updatedAt: AT }, [
      { encounterId: 'x' },
      { patientId: 'x' },
      { type: 'x' },
      { status: null },
      { encounterCode: 5 },
      { encounterCode: '' },
      { encounterCode: 'x'.repeat(33) },
      { openedAt: 'x' },
      { updatedAt: null },
    ]);
  });

  it('assistance assignments and the patient’s own words', () => {
    refuses(
      toAssistanceAssignment,
      {
        assignmentId: U(1),
        requestId: U(2),
        encounterId: U(3),
        taskId: U(4),
        reviewId: U(5),
        assignmentStatus: 'ACCEPTED',
        requestStatus: 'OPEN',
        taskStatus: 'IN_PROGRESS',
        taskVersion: 2,
        assignedAt: AT,
        endedAt: AT,
      },
      [{ taskId: 'x' }, { reviewId: 'x' }, { assignmentStatus: 1 }, { requestStatus: 'open' }, { taskStatus: '' }, { taskVersion: '2' }, { endedAt: 'x' }],
    );
    refuses(toPatientAssistance, { requestId: U(1), encounterId: U(2), description: 'Synthetic words' }, [
      { requestId: 'x' },
      { encounterId: 'x' },
      { description: 3 },
      { description: '' },
      { description: 'line\u0000break' },
    ]);
  });

  it('workflow tasks', () => {
    refuses(
      toWorkflowTask,
      {
        taskId: U(1),
        requestId: U(2),
        taskCode: 'PATIENT_ASSISTANCE',
        departmentId: null,
        required: true,
        requiresVerification: false,
        status: 'ASSIGNED',
        priority: 'HIGH',
        version: 0,
        ownAssignmentId: null,
        createdAt: AT,
        updatedAt: AT,
      },
      [
        { requestId: 'x' },
        { departmentId: 'x' },
        { ownAssignmentId: 'x' },
        { taskCode: 9 },
        { required: 'yes' },
        { requiresVerification: null },
        { status: 'x' },
        { priority: 'x' },
        { createdAt: 'x' },
        { updatedAt: 'x' },
      ],
    );
  });

  it('escalations and the care team', () => {
    refuses(
      toTaskEscalation,
      { escalationId: U(1), taskId: U(2), requestId: U(3), destinationDepartmentId: U(4), status: 'OPEN', reason: 'ASSISTANCE', createdAt: AT, resolvedAt: null },
      [{ escalationId: 'x' }, { destinationDepartmentId: null }, { status: 'open' }, { reason: 1 }, { createdAt: null }, { resolvedAt: 'later' }],
    );
    refuses(toCareTeamMember, { encounterId: U(1), staffId: U(2), assignmentId: U(3), kind: 'PHYSICIAN', startedAt: AT, endedAt: null }, [
      { staffId: 'x' },
      { assignmentId: 'x' },
      { kind: 'physician' },
      { startedAt: 'x' },
      { endedAt: 'x' },
    ]);
  });

  it('effective response: null is "none yet", malformed is undefined (never shown)', () => {
    const r = { responseId: U(1), ordinal: 2, outcome: 'REVIEW_COMPLETED', submittedAt: AT, clarification: { answer: 'INFORMATION_PROVIDED', recordedAt: AT }, acknowledgedAt: AT };
    expect(toDoctorResponse(null)).toBeNull();
    expect(toDoctorResponse(r)).toEqual(r);
    for (const over of [{ responseId: 'x' }, { ordinal: '2' }, { outcome: 'x' }, { submittedAt: null }, { acknowledgedAt: 'x' }, { clarification: 'yes' }, { clarification: { answer: 'x', recordedAt: AT } }, { clarification: { answer: 'INFORMATION_PROVIDED', recordedAt: 'x' } }]) {
      expect([over, toDoctorResponse({ ...r, ...over })]).toEqual([over, undefined]);
    }
    expect(toDoctorResponse('x')).toBeUndefined();
  });

  it('nurse view of a doctor review', () => {
    const base = { reviewId: U(1), requestId: U(2), encounterId: U(3), nursingTaskId: U(4), nursingTaskVersion: 2, doctorTaskId: U(5), doctorTaskStatus: 'IN_PROGRESS', reviewStatus: 'OPEN', response: null, followUp: { taskId: U(6), status: 'ASSIGNED', version: 0 } };
    refuses(toDoctorReview, base, [{ doctorTaskId: 'x' }, { nursingTaskVersion: -1 }, { doctorTaskStatus: 'x' }, { reviewStatus: 1 }, { followUp: 'x' }, { followUp: { taskId: 'x', status: 'ASSIGNED', version: 0 } }, { followUp: { taskId: U(6), status: 'x', version: 0 } }]);
    expect(toDoctorReview(base)?.followUp).toEqual({ taskId: U(6), status: 'ASSIGNED', version: 0 });
  });

  it('command results', () => {
    for (const [project, field] of [
      [toTaskIdResult, 'taskId'],
      [toAssignmentIdResult, 'assignmentId'],
      [toEscalationIdResult, 'escalationId'],
      [toReviewIdResult, 'reviewId'],
      [toResponseIdResult, 'responseId'],
    ] as const) {
      expect(project({ [field]: U(9) })).toBe(U(9));
      expect(project({ [field]: 'x' })).toBeNull();
      expect(project(null)).toBeNull();
    }
  });
});
