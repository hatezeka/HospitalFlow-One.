import { randomUUID } from 'node:crypto';
import { ApplicationHttpError } from '../../http/application-errors.js';
import { rethrowWorkflowFailure } from '../contextual-access/workflow-errors.js';
import {
  dependencyPage,
  escalationPage,
  verificationHistoryPage,
  newAssignmentBody,
  newDependencyBody,
  newEscalationBody,
  pendingVerificationPage,
  versionBody,
  newRequestBody,
  newTaskBody,
  requestPage,
} from './workflow-contracts.js';

describe('Workflow command and query schemas', () => {
  it('validates category-specific context and normalizes the public UUID fields', () => {
    const roomId = randomUUID();
    const patientId = randomUUID();
    const encounterId = randomUUID();
    expect(
      newRequestBody.parse({
        category: 'CLEANING',
        roomId: roomId.toUpperCase(),
      }),
    ).toEqual({ category: 'CLEANING', roomId });
    expect(
      newRequestBody.parse({
        category: 'PATIENT_ASSISTANCE',
        patientId,
        encounterId,
      }),
    ).toEqual({ category: 'PATIENT_ASSISTANCE', patientId, encounterId });
    for (const value of [
      { category: 'CLEANING', roomId, patientId },
      { category: 'PATIENT_ASSISTANCE', patientId, roomId },
      { category: 'CLEANING', roomId, actorId: patientId },
      {
        category: 'PATIENT_ASSISTANCE',
        patientId,
        encounterId,
        destinationDepartmentId: roomId,
      },
    ]) {
      expect(newRequestBody.safeParse(value).success).toBe(false);
    }
  });

  it('uses bounded, noncoerced versions and keeps assignment authority fields closed', () => {
    const staffId = randomUUID();
    expect(newTaskBody.parse({ version: 0, taskCode: 'FIRST' })).toEqual({
      version: 0,
      taskCode: 'FIRST',
      required: true,
      requiresVerification: false,
    });
    expect(
      newAssignmentBody.parse({ version: 2_147_483_647, staffId }),
    ).toEqual({ version: 2_147_483_647, staffId });
    for (const version of [-1, 2_147_483_648, 1.5, '1']) {
      expect(newAssignmentBody.safeParse({ version, staffId }).success).toBe(
        false,
      );
    }
    expect(
      newAssignmentBody.safeParse({ version: 1, staffId, replace: true })
        .success,
    ).toBe(false);
    expect(
      newTaskBody.safeParse({ version: 1, taskCode: 'T', status: 'COMPLETED' })
        .success,
    ).toBe(false);
  });

  it('validates the documented list filters, limit and defaults', () => {
    expect(requestPage.parse({})).toEqual({ limit: 20, scope: 'accessible' });
    expect(
      requestPage.parse({ limit: '100', scope: 'mine', status: 'OPEN' }),
    ).toEqual({ limit: 100, scope: 'mine', status: 'OPEN' });
    for (const query of [
      { limit: '101' },
      { limit: '1.0' },
      { status: ['OPEN', 'CANCELLED'] },
      { membershipId: randomUUID() },
      { scope: 'all-hospitals' },
    ]) {
      expect(requestPage.safeParse(query).success).toBe(false);
    }
  });

  it('validates fixed command kinds and scopes the pending-verification query', () => {
    const target = randomUUID();
    expect(pendingVerificationPage.parse({ requestId: target.toUpperCase() }))
      .toEqual({ requestId: target, limit: 20 });
    expect(pendingVerificationPage.safeParse({ hospitalId: target }).success).toBe(false);
    expect(newDependencyBody.parse({
      predecessorId: target,
      kind: 'FINISH_TO_FINISH',
      version: 0,
    })).toEqual({ predecessorId: target, kind: 'FINISH_TO_FINISH', version: 0 });
    expect(newDependencyBody.safeParse({
      predecessorId: target,
      kind: 'FINISH_TO_START',
      optional: true,
      version: 0,
    }).success).toBe(false);
    expect(newEscalationBody.safeParse({
      destinationDepartmentId: target,
      reason: 'priority override',
      version: 1,
    }).success).toBe(false);
    expect(versionBody.safeParse({ version: 1, verifierId: target }).success).toBe(false);
  });

  it('keeps Workflow history filters closed and bounded for every collection', () => {
    expect(dependencyPage.parse({})).toEqual({ direction: 'prerequisites', limit: 20 });
    expect(dependencyPage.parse({ direction: 'dependents', limit: '100' }))
      .toEqual({ direction: 'dependents', limit: 100 });
    expect(verificationHistoryPage.parse({ status: 'VOIDED' }))
      .toEqual({ status: 'VOIDED', limit: 20 });
    expect(escalationPage.parse({ status: 'OPEN' })).toEqual({ status: 'OPEN', limit: 20 });
    expect(dependencyPage.safeParse({ direction: 'all' }).success).toBe(false);
    expect(verificationHistoryPage.safeParse({ status: 'COMPLETE' }).success).toBe(false);
    expect(escalationPage.safeParse({ limit: '101', destinationDepartmentId: randomUUID() }).success)
      .toBe(false);
  });

  it('maps known workflow conflicts while preserving technical aborts for the retry policy', () => {
    for (const [code, message, expected] of [
      ['40001', 'Workflow version conflict.', 'EXPECTED_VERSION_CONFLICT'],
      [
        '23505',
        'Idempotency key conflicts with a different payload.',
        'IDEMPOTENCY_CONFLICT',
      ],
      [
        '23514',
        'Request has unfinished work, verification or escalation.',
        'BUSINESS_STATE_CONFLICT',
      ],
    ]) {
      expect(() => rethrowWorkflowFailure({ code, message })).toThrow(
        ApplicationHttpError,
      );
      try {
        rethrowWorkflowFailure({ code, message });
      } catch (error) {
        expect(error).toMatchObject({
          response: { code: expected, statusCode: 409 },
        });
      }
    }
    const technical = new Error(
      'could not serialize access due to concurrent update',
    );
    Object.assign(technical, { code: '40001' });
    expect(() => rethrowWorkflowFailure(technical)).toThrow(technical);
  });
});
