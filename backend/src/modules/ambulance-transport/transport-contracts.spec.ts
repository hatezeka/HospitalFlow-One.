import { randomUUID } from 'node:crypto';
import {
  arrivalBody,
  clarificationBody,
  clinicalEvidenceBody,
  observationBody,
  registerEncounterBody,
  sceneEvidenceBody,
  trajectoryQuery,
} from './transport-contracts.js';

describe('P11.02 transport input contracts', () => {
  const measuredAt = '2026-12-06T13:00:00.123Z';
  const observation = {
    latitude: 0,
    longitude: 0,
    accuracyMeters: 20,
    measuredAt,
  };

  it('enforces finite native coordinates and the reported accuracy bounds', () => {
    expect(
      observationBody.parse({
        ...observation,
        latitude: 90,
        longitude: -180,
        accuracyMeters: 10_000,
      }),
    ).toEqual({
      ...observation,
      latitude: 90,
      longitude: -180,
      accuracyMeters: 10_000,
    });
    for (const invalid of [
      { latitude: 90.01 },
      { longitude: -180.01 },
      { latitude: Number.NaN },
      { accuracyMeters: Infinity },
      { accuracyMeters: 0 },
      { latitude: '0' },
    ])
      expect(
        observationBody.safeParse({ ...observation, ...invalid }).success,
      ).toBe(false);
  });

  it('normalizes offset timestamps and rejects precision loss or receipt substitution', () => {
    expect(
      observationBody.parse({
        ...observation,
        measuredAt: '2026-12-06T14:00:00.123+01:00',
      }),
    ).toEqual(observation);
    for (const value of [
      '2026-12-06T13:00:00.1234Z',
      '2026-12-06T13:00:00',
      '2026-12-06T13:00:00-00:00',
    ]) {
      expect(
        observationBody.safeParse({ ...observation, measuredAt: value })
          .success,
      ).toBe(false);
    }
    expect(
      observationBody.safeParse({
        ...observation,
        receivedAt: measuredAt,
        vehicleId: randomUUID(),
      }).success,
    ).toBe(false);
  });

  it('bounds the half-open trajectory window and signed page size', () => {
    expect(
      trajectoryQuery.safeParse({
        from: measuredAt,
        to: '2026-12-07T13:00:00.123Z',
        limit: '100',
      }).success,
    ).toBe(true);
    expect(
      trajectoryQuery.safeParse({
        from: measuredAt,
        to: '2026-12-07T13:00:00.124Z',
      }).success,
    ).toBe(false);
    expect(
      trajectoryQuery.safeParse({ from: measuredAt, to: measuredAt }).success,
    ).toBe(false);
    expect(
      trajectoryQuery.safeParse({
        from: measuredAt,
        to: '2026-12-06T13:01:00.000Z',
        limit: '101',
      }).success,
    ).toBe(false);
  });

  it('requires complete scene coordinates or a bounded address, with crew-source attribution', () => {
    const body = {
      version: 2,
      latitude: null,
      longitude: null,
      accuracyMeters: null,
      address: 'Synthetic address',
      source: 'CREW_REPORT',
    };
    expect(sceneEvidenceBody.safeParse(body).success).toBe(true);
    expect(sceneEvidenceBody.safeParse({ ...body, latitude: 0 }).success).toBe(
      false,
    );
    expect(
      sceneEvidenceBody.safeParse({ ...body, accuracyMeters: 5 }).success,
    ).toBe(false);
    expect(
      sceneEvidenceBody.safeParse({ ...body, address: null }).success,
    ).toBe(false);
    expect(
      sceneEvidenceBody.safeParse({ ...body, source: 'DISPATCH_REPORT' })
        .success,
    ).toBe(false);
  });

  it('requires explicit unverified or existing identity and keeps clinical content outside the native evidence shape', () => {
    expect(
      registerEncounterBody.safeParse({ version: 1, patientId: null }).success,
    ).toBe(true);
    expect(registerEncounterBody.safeParse({ version: 1 }).success).toBe(false);
    expect(
      registerEncounterBody.safeParse({
        version: 1,
        patientId: randomUUID(),
        verified: true,
      }).success,
    ).toBe(false);
    const evidence = {
      version: 3,
      occurredAt: measuredAt,
      supersedesId: null,
      retracted: false,
    };
    expect(clinicalEvidenceBody.safeParse(evidence).success).toBe(true);
    expect(
      clinicalEvidenceBody.safeParse({ ...evidence, retracted: true }).success,
    ).toBe(false);
    expect(
      clinicalEvidenceBody.safeParse({
        ...evidence,
        diagnosis: 'Synthetic text',
      }).success,
    ).toBe(false);
  });

  it('binds destination and clarification revisions without receiving-side identity or acceptance input', () => {
    expect(
      arrivalBody.safeParse({
        version: 3,
        destinationSelectionId: randomUUID(),
      }).success,
    ).toBe(true);
    expect(
      arrivalBody.safeParse({ version: 3, receivingHospitalId: randomUUID() })
        .success,
    ).toBe(false);
    const clarify = {
      handoverVersion: 1,
      incomingVersion: 2,
      answer: 'EVIDENCE_REVIEWED',
    };
    expect(clarificationBody.safeParse(clarify).success).toBe(true);
    expect(
      clarificationBody.safeParse({ ...clarify, incomingId: randomUUID() })
        .success,
    ).toBe(false);
    expect(
      clarificationBody.safeParse({ ...clarify, answer: 'ACCEPTED' }).success,
    ).toBe(false);
  });
});
