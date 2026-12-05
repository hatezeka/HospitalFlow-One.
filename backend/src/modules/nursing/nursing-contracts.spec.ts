import { randomUUID } from 'node:crypto';
import {
  assignedAssistance,
  clarificationBody,
  escalationBody,
  nursingAssignmentsPage,
  nursingReview,
} from './nursing-contracts.js';
import { rethrowNursingReviewFailure } from './nursing-review.service.js';

describe('Nursing contracts', () => {
  it('requires a selected doctor, department, reason and exact task version', () => {
    const input = {
      doctorStaffId: randomUUID(),
      destinationDepartmentId: randomUUID(),
      reason: 'ASSISTANCE',
      version: 3,
    };
    expect(escalationBody.parse(input)).toEqual(input);
    for (const invalid of [
      { ...input, version: -1 },
      { ...input, version: 1.1 },
      { ...input, version: '3' },
      { ...input, reason: 'OTHER' },
      { ...input, doctorStaffId: '00000000-0000-0000-0000-000000000000' },
      { ...input, actorId: randomUUID() },
      { ...input, encounterId: randomUUID() },
    ])
      expect(escalationBody.safeParse(invalid).success).toBe(false);
  });

  it('limits clarification to actual answer values and rejects free clinical text', () => {
    expect(
      clarificationBody.parse({ version: 4, answer: 'NO_CHANGE_REPORTED' }),
    ).toEqual({ version: 4, answer: 'NO_CHANGE_REPORTED' });
    expect(
      clarificationBody.safeParse({ version: 4, answer: 'OTHER' }).success,
    ).toBe(false);
    expect(
      clarificationBody.safeParse({
        version: 4,
        answer: 'INFORMATION_PROVIDED',
        notes: 'Synthetic',
      }).success,
    ).toBe(false);
  });

  it('provides bounded current and historical scopes with a request filter', () => {
    const requestId = randomUUID();
    expect(nursingAssignmentsPage.parse({})).toEqual({
      scope: 'current',
      limit: 20,
    });
    expect(
      nursingAssignmentsPage.parse({
        scope: 'history',
        limit: '100',
        requestId,
      }),
    ).toEqual({ scope: 'history', limit: 100, requestId });
    for (const invalid of [
      { limit: '101' },
      { scope: 'all' },
      { staffId: randomUUID() },
    ]) {
      expect(nursingAssignmentsPage.safeParse(invalid).success).toBe(false);
    }
  });

  it('validates minimized assistance and effective review projections without contact or clinical note properties', () => {
    const assistance = {
      requestId: randomUUID(),
      encounterId: randomUUID(),
      description: 'Synthetic',
    };
    expect(assignedAssistance.parse(assistance)).toEqual(assistance);
    expect(
      assignedAssistance.safeParse({
        ...assistance,
        patientEmail: 'synth@example.test',
      }).success,
    ).toBe(false);
    const review = {
      reviewId: randomUUID(),
      requestId: assistance.requestId,
      encounterId: assistance.encounterId,
      nursingTaskId: randomUUID(),
      nursingTaskVersion: 4,
      doctorTaskId: randomUUID(),
      doctorTaskStatus: 'ASSIGNED',
      reviewStatus: 'OPEN',
      response: null,
      followUp: null,
    };
    expect(nursingReview.parse(review)).toEqual(review);
    expect(
      nursingReview.safeParse({ ...review, doctorNotes: 'Synthetic' }).success,
    ).toBe(false);
  });

  it('maps native Nursing state conflicts and Workflow versions while preserving other SQL failures', () => {
    const state = {
      code: 'P2010',
      meta: {
        code: '23514',
        message: 'Only the effective response may be acknowledged.',
      },
    };
    const stale = {
      code: 'P2010',
      meta: { code: '40001', message: 'Workflow version conflict.' },
    };
    expect(() => rethrowNursingReviewFailure(state)).toThrow(
      expect.objectContaining({
        response: expect.objectContaining({ code: 'BUSINESS_STATE_CONFLICT' }),
      }),
    );
    expect(() => rethrowNursingReviewFailure(stale)).toThrow(
      expect.objectContaining({
        response: expect.objectContaining({
          code: 'EXPECTED_VERSION_CONFLICT',
        }),
      }),
    );
    const unavailable = Object.assign(new Error('Synthetic failure'), {
      code: '08006',
    });
    expect(() => rethrowNursingReviewFailure(unavailable)).toThrow(unavailable);
  });
});
