import { describe, expect, it } from 'vitest';
import {
  doctorAmendmentPath,
  doctorClarificationRequestBody,
  doctorResponseBody,
} from './doctor-contracts.js';
import { rethrowDoctorReviewFailure } from './doctor-review.service.js';

const responseId = '50505050-5050-4050-8050-505050505050';
const reviewId = '60606060-6060-4060-8060-606060606060';

describe('Doctor Management contracts', () => {
  it('separates final responses from structured clarification requests', () => {
    expect(
      doctorResponseBody.parse({
        outcome: 'NURSING_FOLLOW_UP_REQUIRED',
        version: 6,
      }),
    ).toEqual({
      outcome: 'NURSING_FOLLOW_UP_REQUIRED',
      version: 6,
    });
    expect(
      doctorResponseBody.safeParse({
        outcome: 'ADDITIONAL_INFORMATION_REQUIRED',
        version: 6,
      }).success,
    ).toBe(false);
    expect(
      doctorClarificationRequestBody.parse({
        effectiveResponseId: responseId,
        version: 6,
      }),
    ).toEqual({ effectiveResponseId: responseId, version: 6 });
  });

  it('requires canonical review and response identities and rejects injected participants', () => {
    expect(
      doctorAmendmentPath.safeParse({ reviewId, responseId }).success,
    ).toBe(true);
    expect(
      doctorAmendmentPath.safeParse({
        reviewId,
        responseId: '00000000-0000-0000-0000-000000000000',
      }).success,
    ).toBe(false);
    expect(
      doctorResponseBody.safeParse({
        version: 4,
        outcome: 'REVIEW_COMPLETED',
        staffId: reviewId,
      }).success,
    ).toBe(false);
    expect(
      doctorClarificationRequestBody.safeParse({
        version: 4,
        question: 'uncontracted text',
      }).success,
    ).toBe(false);
  });

  it.each([
    ['40001', 'Workflow version conflict.', 'EXPECTED_VERSION_CONFLICT'],
    [
      '23505',
      'Idempotency key conflicts with a different payload.',
      'IDEMPOTENCY_CONFLICT',
    ],
    [
      '23514',
      'Resolve clarification or follow-up before submitting another response.',
      'BUSINESS_STATE_CONFLICT',
    ],
    [
      '23514',
      'Response, clarification or exact acknowledgment is unresolved.',
      'BUSINESS_STATE_CONFLICT',
    ],
  ])(
    'maps native response and lifecycle failures without reflecting diagnostics',
    (code, message, expected) => {
      expect(() => rethrowDoctorReviewFailure({ code, message })).toThrow(
        expect.objectContaining({
          response: expect.objectContaining({ code: expected }),
        }),
      );
    },
  );

  it('keeps contextual denial and unexpected database failures at the common boundary', () => {
    const denial = { code: '42501', message: 'Doctor operation denied.' };
    const unexpected = new Error('Database failure');
    for (const error of [denial, unexpected]) {
      try {
        rethrowDoctorReviewFailure(error);
      } catch (caught) {
        expect(caught).toBe(error);
      }
    }
  });
});
