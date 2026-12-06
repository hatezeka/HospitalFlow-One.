import { randomUUID } from 'node:crypto';
import {
  availabilityBody,
  cancelMissionBody,
  createMissionBody,
  crewMembershipBody,
  declineMissionBody,
  inspectionBody,
  maintenanceBody,
  registerCatalogBody,
  shiftView,
  vehiclesPage,
} from './ambulance-contracts.js';
import { rethrowAmbulanceFailure } from './ambulance-errors.js';

describe('P11.01 ambulance input and error contracts', () => {
  it('normalizes native UUID input and allows native single-character catalog labels', () => {
    const shiftId = randomUUID();
    expect(
      createMissionBody.parse({
        shiftId: shiftId.toUpperCase(),
        reference: 'A',
      }),
    ).toEqual({ shiftId, reference: 'A' });
    expect(registerCatalogBody.parse({ code: 'A', label: 'A' })).toEqual({
      code: 'A',
      label: 'A',
    });
    expect(
      registerCatalogBody.safeParse({ code: 'A', label: 'A\nB' }).success,
    ).toBe(false);
  });

  it('excludes raw operational state and Emergency case data from command DTOs', () => {
    const shiftId = randomUUID();
    expect(
      createMissionBody.safeParse({
        shiftId,
        reference: 'A',
        caseId: randomUUID(),
      }).success,
    ).toBe(false);
    expect(
      availabilityBody.safeParse({ version: 2, state: 'AVAILABLE' }).success,
    ).toBe(false);
    expect(
      maintenanceBody.safeParse({ version: 2, state: 'INSPECTION_REQUIRED' })
        .success,
    ).toBe(false);
    expect(
      declineMissionBody.safeParse({ version: 0, reason: 'DISPATCH_WITHDRAWN' })
        .success,
    ).toBe(false);
    expect(
      cancelMissionBody.safeParse({ version: 0, reason: 'NO_PATIENT_ASSUMED' })
        .success,
    ).toBe(false);
  });

  it('requires explicit attestations and restricted checklist outcomes', () => {
    const requirement = randomUUID();
    const body = {
      version: 0,
      cleaned: true,
      restocked: true,
      checks: { [requirement]: 'PASS' },
    };
    expect(inspectionBody.parse(body)).toEqual(body);
    expect(
      inspectionBody.safeParse({ ...body, restocked: 'true' }).success,
    ).toBe(false);
    expect(
      inspectionBody.safeParse({ ...body, checks: { invalid: 'PASS' } })
        .success,
    ).toBe(false);
    expect(
      inspectionBody.safeParse({
        ...body,
        checks: { [requirement]: 'APPROVED' },
      }).success,
    ).toBe(false);
    expect(
      inspectionBody.safeParse({ ...body, cleaningTaskId: randomUUID() })
        .success,
    ).toBe(false);
  });

  it('validates only supported membership changes and prevents a driver lead claim', () => {
    const staffId = randomUUID();
    expect(crewMembershipBody.parse({ action: 'REMOVE', staffId })).toEqual({
      action: 'REMOVE',
      staffId,
    });
    expect(
      crewMembershipBody.safeParse({
        action: 'ASSIGN',
        staffId,
        duty: 'DRIVER',
        lead: true,
      }).success,
    ).toBe(false);
    expect(
      crewMembershipBody.safeParse({
        action: 'ASSIGN',
        staffId,
        duty: 'CLINICIAN',
        lead: false,
      }).success,
    ).toBe(true);
    expect(
      crewMembershipBody.safeParse({
        action: 'REMOVE',
        staffId,
        duty: 'CLINICIAN',
      }).success,
    ).toBe(false);
  });

  it('bounds page sizes and requires canonical UTC timestamps in shift projections', () => {
    expect(vehiclesPage.parse({})).toMatchObject({ state: 'ACTIVE' });
    expect(vehiclesPage.safeParse({ limit: '101' }).success).toBe(false);
    expect(vehiclesPage.safeParse({ skip: '1' }).success).toBe(false);
    const shift = {
      shiftId: randomUUID(),
      vehicleId: randomUUID(),
      crewId: randomUUID(),
      vehicleVersion: 1,
      openedAt: '2026-10-25T00:30:00.000Z',
      closedAt: '2026-10-25T01:30:00.000Z',
      timeZone: 'Europe/Berlin',
    };
    expect(shiftView.parse(shift)).toEqual(shift);
    expect(
      shiftView.safeParse({
        ...shift,
        openedAt: '2026-10-25T02:30:00.000+02:00',
      }).success,
    ).toBe(false);
  });

  it('maps exact known business and retry conflicts while preserving unexpected database failures', () => {
    for (const [failure, expected] of [
      [
        { code: '40001', message: 'Ambulance version conflict.' },
        'EXPECTED_VERSION_CONFLICT',
      ],
      [
        {
          code: '23505',
          message: 'Idempotency key conflicts with a different payload.',
        },
        'IDEMPOTENCY_CONFLICT',
      ],
      [
        { code: '23505', message: 'Duplicate fleet code.' },
        'BUSINESS_STATE_CONFLICT',
      ],
      [
        {
          code: '23514',
          message: 'Clinical details never enter the public response.',
        },
        'BUSINESS_STATE_CONFLICT',
      ],
    ] as const) {
      expect(() => rethrowAmbulanceFailure(failure)).toThrow(
        expect.objectContaining({
          response: expect.objectContaining({ code: expected }),
        }),
      );
    }
    const unexpected = new Error('Unexpected database error.');
    expect(() => rethrowAmbulanceFailure(unexpected)).toThrow(unexpected);
    const retryConflict = {
      code: '40001',
      message: 'could not serialize access due to concurrent update',
    };
    expect(() => rethrowAmbulanceFailure(retryConflict)).toThrow(
      retryConflict.message,
    );
  });
});
