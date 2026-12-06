import { randomUUID } from 'node:crypto';
import {
  availableQuery,
  casePage,
  locationBody,
  messageBody,
  registerCaseBody,
  reassignBody,
} from './dispatch-contracts.js';

describe('Emergency dispatch request validation', () => {
  it('accepts an unknown identity without requiring patient details', () => {
    expect(registerCaseBody.parse({ reference: 'DISPATCH-01' })).toEqual({
      reference: 'DISPATCH-01',
      priority: 'NORMAL',
      patientIdentity: 'UNKNOWN',
    });
    expect(
      registerCaseBody.safeParse({
        reference: 'DISPATCH-01',
        patientId: randomUUID(),
      }).success,
    ).toBe(false);
    expect(
      registerCaseBody.safeParse({
        reference: 'DISPATCH-01',
        patientIdentity: 'TEMPORARY',
      }).success,
    ).toBe(false);
  });

  it('distinguishes coordinates, location descriptions and unknown locations', () => {
    expect(
      locationBody.safeParse({ version: 0, source: 'UNKNOWN' }).success,
    ).toBe(true);
    expect(
      locationBody.safeParse({
        version: 1,
        source: 'REPORT',
        latitude: 0,
        longitude: 0,
        accuracyMeters: 1,
      }).success,
    ).toBe(true);
    expect(
      locationBody.safeParse({
        version: 2,
        source: 'DISPATCH_VERIFICATION',
        description: 'Synthetic route',
      }).success,
    ).toBe(true);
    for (const invalid of [
      { source: 'UNKNOWN', latitude: 0, longitude: 0 },
      { source: 'REPORT', latitude: 0 },
      { source: 'REPORT', latitude: 91, longitude: 0 },
      { source: 'REPORT', latitude: 0, longitude: 0, accuracyMeters: 0 },
      { source: 'REPORT', description: 'x\ny' },
    ]) {
      expect(locationBody.safeParse({ ...invalid, version: 0 }).success).toBe(
        false,
      );
    }
  });

  it('bounds reads and requires both versions for mission reassignment', () => {
    expect(casePage.parse({})).toEqual({ limit: 20, state: 'OPEN' });
    expect(availableQuery.safeParse({ limit: '101' }).success).toBe(false);
    expect(availableQuery.safeParse({ cursor: 'unsupported' }).success).toBe(
      false,
    );
    expect(
      reassignBody.safeParse({
        caseVersion: 1,
        missionVersion: 2,
        shiftId: randomUUID(),
      }).success,
    ).toBe(true);
    expect(
      reassignBody.safeParse({ missionVersion: 2, shiftId: randomUUID() })
        .success,
    ).toBe(false);
  });

  it('limits structured communication to dispatch and crew', () => {
    const body = { version: 0, kind: 'CONTACT_REQUESTED' };
    expect(messageBody.safeParse({ ...body, context: 'CREW' }).success).toBe(
      true,
    );
    expect(
      messageBody.safeParse({ ...body, context: 'RECEIVING' }).success,
    ).toBe(false);
    expect(
      messageBody.safeParse({
        ...body,
        context: 'DISPATCH',
        message: 'free text',
      }).success,
    ).toBe(false);
  });
});
