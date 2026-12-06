import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import {
  checklistOutcomeBody,
  createCleaningScheduleBody,
  departmentTaskPage,
  encounterCleaningBody,
  inspectionBody,
  publishChecklistBody,
  reviseCleaningScheduleBody,
} from './cleaning-contracts.js';
import { rethrowCleaningFailure } from './cleaning-errors.js';

describe('Cleaning API contracts', () => {
  const encounterId = randomUUID();
  const schedule = {
    locationId: randomUUID(),
    categoryId: randomUUID(),
    active: true,
    effectiveFrom: '2026-12-01',
    effectiveTo: '2026-12-31',
    localTime: '06:30:00',
  };

  it('accepts only an encounter selector for encounter-linked cleaning', () => {
    expect(encounterCleaningBody.parse({ encounterId })).toEqual({
      encounterId,
    });
    for (const field of [
      'patientId',
      'roomId',
      'locationId',
      'categoryId',
      'hospitalId',
    ]) {
      expect(
        encounterCleaningBody.safeParse({ encounterId, [field]: randomUUID() })
          .success,
      ).toBe(false);
    }
  });

  it('validates the actual inspection decisions and exact corrective reasons', () => {
    expect(
      inspectionBody.safeParse({ decision: 'APPROVE', version: 3 }).success,
    ).toBe(true);
    expect(
      inspectionBody.safeParse({
        decision: 'REJECT',
        version: 3,
        reason: 'CHECKLIST_FAILED',
      }).success,
    ).toBe(true);
    expect(
      inspectionBody.safeParse({ decision: 'REJECT', version: 3 }).success,
    ).toBe(false);
    expect(
      inspectionBody.safeParse({
        decision: 'APPROVE',
        version: 3,
        reason: 'AREA_UNAVAILABLE',
      }).success,
    ).toBe(false);
  });

  it('requires distinct checklist codes, at least one mandatory step and immutable structured outcomes', () => {
    const item = { code: 'STEP', label: 'Synthetic label', mandatory: true };
    expect(
      publishChecklistBody.safeParse({ version: 0, items: [item] }).success,
    ).toBe(true);
    expect(
      publishChecklistBody.safeParse({
        version: 0,
        items: [item, { ...item, mandatory: false }],
      }).success,
    ).toBe(false);
    expect(
      publishChecklistBody.safeParse({
        version: 0,
        items: [{ ...item, mandatory: false }],
      }).success,
    ).toBe(false);
    expect(
      checklistOutcomeBody.safeParse({
        outcome: 'PASS',
        version: 3,
        note: 'extra',
      }).success,
    ).toBe(false);
  });

  it('preserves local schedule time and rejects invalid ordering, weekdays and versions', () => {
    expect(
      createCleaningScheduleBody.parse({ ...schedule, weekday: null })
        .localTime,
    ).toBe('06:30:00');
    expect(
      reviseCleaningScheduleBody.safeParse({
        ...schedule,
        weekday: 7,
        version: 1,
        active: false,
      }).success,
    ).toBe(true);
    expect(
      reviseCleaningScheduleBody.safeParse({
        ...schedule,
        weekday: 8,
        version: 1,
      }).success,
    ).toBe(false);
    expect(
      createCleaningScheduleBody.safeParse({
        ...schedule,
        weekday: null,
        localTime: '24:00:00',
      }).success,
    ).toBe(false);
    expect(
      createCleaningScheduleBody.safeParse({
        ...schedule,
        weekday: null,
        effectiveTo: '2026-11-30',
      }).success,
    ).toBe(false);
  });

  it('bounds task filters, perspectives and page size', () => {
    expect(
      departmentTaskPage.parse({
        perspective: 'worker',
        status: 'ASSIGNED',
        limit: '1',
      }),
    ).toEqual({
      perspective: 'worker',
      status: 'ASSIGNED',
      limit: 1,
    });
    expect(
      departmentTaskPage.safeParse({ perspective: 'manager', limit: '10' })
        .success,
    ).toBe(false);
    expect(
      departmentTaskPage.safeParse({ perspective: 'worker', status: 'BLOCKED' })
        .success,
    ).toBe(false);
    expect(
      departmentTaskPage.safeParse({ perspective: 'supervisor', limit: '101' })
        .success,
    ).toBe(false);
  });

  it.each([
    ['40001', 'Cleaning version conflict.', 'EXPECTED_VERSION_CONFLICT'],
    [
      '23505',
      'Idempotency key conflicts with a different payload.',
      'IDEMPOTENCY_CONFLICT',
    ],
    [
      '23514',
      'Every mandatory item requires a recorded result before submission.',
      'BUSINESS_STATE_CONFLICT',
    ],
    ['22023', 'Invalid Cleaning page limit.', 'REQUEST_VALIDATION_FAILED'],
  ])('maps PostgreSQL code %s to a safe response', (code, message, apiCode) => {
    expect(() => rethrowCleaningFailure({ code, message })).toThrow(
      expect.objectContaining({
        response: expect.objectContaining({ code: apiCode }),
      }),
    );
  });

  it('leaves role revocation and genuine serialization failures to the shared boundary', () => {
    const revoked = new Error('role revocation');
    const contention = Object.assign(
      new Error('could not serialize access due to concurrent update'),
      { code: '40001' },
    );
    expect(() => rethrowCleaningFailure(revoked)).toThrow(revoked);
    expect(() => rethrowCleaningFailure(contention)).toThrow(contention);
  });
});
