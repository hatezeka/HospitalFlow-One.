import { randomUUID } from 'node:crypto';
import { ApplicationHttpError } from '../../http/application-errors.js';
import { rethrowCareFailure } from './care-operation-errors.js';
import {
  assistanceBody,
  assignLocationBody,
  newEncounterBody,
  newPatientBody,
  ownContactView,
  ownEncounterHistoryPage,
  ownEncounterPage,
  patientPage,
  transferBody,
  updateOwnContactBody,
} from './patient-contracts.js';

describe('Patient Management contracts', () => {
  it('accepts only the canonical patient code and rejects invented demographic and identity fields', () => {
    expect(newPatientBody.parse({ recordCode: 'PAT-026_A' })).toEqual({
      recordCode: 'PAT-026_A',
    });
    for (const recordCode of ['pat-1', ' PAT-1', 'PAT.1', '', 'X'.repeat(33)]) {
      expect(newPatientBody.safeParse({ recordCode }).success).toBe(false);
    }
    expect(
      newPatientBody.safeParse({ recordCode: 'PAT-1', profileId: randomUUID() })
        .success,
    ).toBe(false);
    expect(
      newPatientBody.safeParse({
        recordCode: 'PAT-1',
        displayName: 'Synthetic',
      }).success,
    ).toBe(false);
  });

  it('accepts actual encounter types without accepting lifecycle or actor fields', () => {
    for (const type of ['OUTPATIENT', 'INPATIENT', 'EMERGENCY']) {
      const input = { encounterCode: 'ENC-1', type };
      expect(newEncounterBody.safeParse(input).success).toBe(true);
      expect(
        newEncounterBody.safeParse({ ...input, status: 'ACTIVE' }).success,
      ).toBe(false);
    }
    expect(
      newEncounterBody.safeParse({ encounterCode: 'ENC-1', type: 'OTHER' })
        .success,
    ).toBe(false);
  });

  it('requires a permanent location destination and a nonzero prior location ID for transfer', () => {
    const bedId = randomUUID();
    const expectedLocationId = randomUUID();
    expect(assignLocationBody.parse({ bedId })).toEqual({ bedId });
    expect(assignLocationBody.safeParse({ wardId: randomUUID() }).success).toBe(
      false,
    );
    expect(transferBody.safeParse({ bedId }).success).toBe(false);
    expect(
      transferBody.parse({
        bedId,
        expectedLocationId: expectedLocationId.toUpperCase(),
      }),
    ).toEqual({ bedId, expectedLocationId });
    expect(
      transferBody.safeParse({ bedId, expectedLocationId, version: 2 }).success,
    ).toBe(false);
  });

  it('binds assistance only to the submitted encounter and limits the patient search filters', () => {
    const encounterId = randomUUID();
    expect(assistanceBody.parse({ encounterId })).toEqual({ encounterId });
    for (const input of [
      { category: 'CLEANING' },
      { patientId: randomUUID() },
      { notes: 'Synthetic text' },
    ]) {
      expect(assistanceBody.safeParse({ encounterId, ...input }).success).toBe(
        false,
      );
    }
    expect(patientPage.parse({ recordCode: 'PAT-1', limit: '1' })).toEqual({
      recordCode: 'PAT-1',
      limit: 1,
    });
    expect(patientPage.safeParse({ name: 'Synthetic' }).success).toBe(false);
    expect(patientPage.safeParse({ limit: '101' }).success).toBe(false);
  });

  it('bounds a supplied assistance description in Unicode characters and retains the submitted text', () => {
    const encounterId = randomUUID();
    const description = '  Kërkesë sintetike  ';
    expect(assistanceBody.parse({ encounterId, description })).toEqual({
      encounterId,
      description,
    });
    const edge = '🪪'.repeat(500);
    expect(
      assistanceBody.safeParse({ encounterId, description: edge }).success,
    ).toBe(true);
    for (const invalid of [
      '',
      ' \u00a0 ',
      'Line\nbreak',
      '\u0000',
      '\uD800',
      edge + 'X',
      null,
    ]) {
      expect(
        assistanceBody.safeParse({ encounterId, description: invalid }).success,
      ).toBe(false);
    }
  });

  it('validates exact contact formats and retains the distinction between a null and an omitted field', () => {
    expect(updateOwnContactBody.parse({ expectedVersion: 0, telephone: null }))
      .toEqual({ expectedVersion: 0, telephone: null });
    const input = { expectedVersion: 1, email: "name.o'neil+tag@example.test" };
    expect(updateOwnContactBody.parse(input)).toEqual(input);
    expect(ownContactView.parse({ telephone: null, email: null, version: 0 })).toEqual({
      telephone: null, email: null, version: 0,
    });
    for (const data of [
      { expectedVersion: 1 },
      { expectedVersion: '1', email: null },
      { expectedVersion: -1, telephone: null },
      { expectedVersion: 2147483648, telephone: null },
      { expectedVersion: 1, telephone: '0049123456789' },
      { expectedVersion: 1, telephone: '+0123456789' },
      { expectedVersion: 1, email: 'a..b@example.test' },
      { expectedVersion: 1, email: 'a@a-.example.test' },
      { expectedVersion: 1, email: 'a'.repeat(65) + '@example.test' },
      { expectedVersion: 1, email: 'a@example.test\n' },
      { expectedVersion: 1, email: null, authEmail: 'a@example.test' },
    ]) expect(updateOwnContactBody.safeParse(data).success).toBe(false);
  });

  it('keeps terminal statuses exclusive to the bounded administrative history query', () => {
    for (const status of ['COMPLETED', 'CANCELLED']) {
      expect(ownEncounterPage.safeParse({ status }).success).toBe(false);
      expect(ownEncounterHistoryPage.parse({ status, limit: '1' })).toEqual({ status, limit: 1 });
    }
    expect(ownEncounterHistoryPage.safeParse({ limit: '101' }).success).toBe(false);
    expect(ownEncounterHistoryPage.safeParse({ status: 'DISCHARGED' }).success).toBe(false);
    expect(ownEncounterHistoryPage.safeParse({ patientId: randomUUID() }).success).toBe(false);
  });

  it('maps the exact stale-contact diagnostic and preserves a generic serialization failure', () => {
    expect(() => rethrowCareFailure({
      code: 'P2010',
      meta: { code: '40001', message: 'Patient contact version conflict.' },
    })).toThrow(expect.objectContaining({
      response: expect.objectContaining({ code: 'EXPECTED_VERSION_CONFLICT', statusCode: 409 }),
    }));
    const generic = new Error('could not serialize access');
    Object.assign(generic, { code: '40001' });
    expect(() => rethrowCareFailure(generic)).toThrow(generic);
  });

  it('maps only the authoritative stale-location diagnostic to a version conflict', () => {
    expect(() =>
      rethrowCareFailure({
        code: 'P2010',
        meta: {
          code: '40001',
          message:
            'Current location changed. Read and confirm the intended operation.',
        },
      }),
    ).toThrow(ApplicationHttpError);
    const other = new Error('could not serialize access');
    Object.assign(other, { code: '40001' });
    expect(() => rethrowCareFailure(other)).toThrow(other);
  });
});
