import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

import { createSyntheticIdentityGateway, SYNTHETIC_HOSPITALS } from '@/fixtures/synthetic/identity-fixtures';
import { en } from '@/localization/resources/en';

import { HOSPITAL_CONTEXT_HEADER, isBackendUuid } from './api/contracts';
import { apiErrorCodes } from './api/error-codes.generated';
import { ERROR_MESSAGE_KEY, isApiErrorCode, toPresentableError } from './api/errors';
import type { IdentityGateway } from './identity/identity-gateway';
import { loadAccessSnapshot } from './identity/load-access-snapshot';
import {
  isCompleted,
  isInFlight,
  nextOperationStatus,
  OPERATION_PRESENTATION,
  type OperationEvent,
  type OperationStatus,
} from './operations/operation-status';

describe('API contract snapshot', () => {
  // P16.08-0: P15 (9e1367c) adds REALTIME_CAPACITY_REACHED and REALTIME_UNAVAILABLE
  // to the 46 codes of INT-01; no code was removed (CONTRACT_COMPATIBILITY.md).
  it('contains the 48 published error codes', () => {
    expect(apiErrorCodes).toHaveLength(48);
  });

  // P16.08-0: previously read the repository-root docs/architecture/openapi.json,
  // a P07 backend checkpoint copy outside mobile/ that is no longer the generator
  // input. The pinned, provenance-verified contract is the source of truth.
  it('matches the pinned contracts/source/docs/architecture/openapi.json', () => {
    const source = join(__dirname, '../../contracts/source/docs/architecture/openapi.json');
    expect(existsSync(source)).toBe(true);
    const doc = JSON.parse(readFileSync(source, 'utf8'));
    expect(doc.openapi).toBe('3.1.2');
    expect([...apiErrorCodes]).toEqual([...doc.components.schemas.LegacyError.properties.code.enum].sort());
    expect(doc.components.parameters.HospitalSelection.name).toBe(HOSPITAL_CONTEXT_HEADER);
    for (const path of ['/identity/profile', '/identity/hospitals', '/hospitals/context', '/hospitals/permissions']) {
      expect(doc.paths[path]?.get).toBeDefined();
    }
  });

  it('validates backend UUIDs (nonzero, canonical form)', () => {
    expect(isBackendUuid(SYNTHETIC_HOSPITALS.north.hospitalId)).toBe(true);
    expect(isBackendUuid('00000000-0000-0000-0000-000000000000')).toBe(false);
    expect(isBackendUuid('not-a-uuid')).toBe(false);
  });
});

describe('error presentation', () => {
  it('maps every published error code to a translated message', () => {
    for (const code of apiErrorCodes) {
      const presented = toPresentableError({ statusCode: 400, code, message: 'server text' });
      expect(presented.code).toBe(code);
      expect(en[presented.messageKey]).toBeTruthy();
    }
    for (const key of Object.values(ERROR_MESSAGE_KEY)) expect(en[key]).toBeTruthy();
  });

  it('reads both legacy and versioned envelopes', () => {
    expect(toPresentableError({ statusCode: 403, code: 'PERMISSION_DENIED', message: 'x' }).category).toBe('permission');
    const v = toPresentableError({
      error: { code: 'EXPECTED_VERSION_CONFLICT', message: 'x' },
      meta: { requestId: '5e000000-0000-4000-8000-00000000e001' },
    });
    expect(v).toMatchObject({ category: 'conflict', requestId: '5e000000-0000-4000-8000-00000000e001', retryable: false });
  });

  it('handles unknown bodies and codes safely', () => {
    for (const body of [null, 'boom', { code: 'SOMETHING_NEW' }, { error: { code: 1 } }]) {
      expect(toPresentableError(body)).toMatchObject({ code: null, category: 'unknown', messageKey: 'apiError.unknown' });
    }
    expect(isApiErrorCode('SOMETHING_NEW')).toBe(false);
  });

  it('never marks an unknown transaction outcome as blindly retryable', () => {
    const p = toPresentableError({ error: { code: 'TRANSACTION_OUTCOME_UNKNOWN', message: 'x', retryable: true }, meta: { requestId: 'r' } });
    expect(p).toMatchObject({ category: 'outcomeUnknown', retryable: false });
    expect(toPresentableError({ statusCode: 503, code: 'DATABASE_UNAVAILABLE', message: 'x' }).retryable).toBe(true);
  });
});

describe('operation status (client view)', () => {
  const run = (events: OperationEvent[], from: OperationStatus = 'idle') => events.reduce(nextOperationStatus, from);

  it('reaches confirmed only through an authoritative server confirmation', () => {
    expect(run([{ type: 'submit' }, { type: 'accepted' }])).toBe('awaitingConfirmation');
    expect(run([{ type: 'submit' }, { type: 'accepted' }, { type: 'serverConfirmed' }])).toBe('confirmed');
    expect(isCompleted('awaitingConfirmation')).toBe(false);
  });

  it('never treats queued offline work as completed', () => {
    const queued = run([{ type: 'offline' }]);
    expect(queued).toBe('queuedOffline');
    expect(isCompleted(queued)).toBe(false);
    expect(nextOperationStatus(queued, { type: 'serverConfirmed' })).toBe('queuedOffline');
  });

  it('reports conflicts and unknown outcomes distinctly', () => {
    expect(run([{ type: 'submit' }, { type: 'serverRejected', conflict: true }])).toBe('conflict');
    expect(run([{ type: 'submit' }, { type: 'connectionLost' }])).toBe('outcomeUnknown');
  });

  it('ignores invalid transitions and keeps controls disabled while in flight', () => {
    expect(nextOperationStatus('confirmed', { type: 'submit' })).toBe('confirmed');
    expect(isInFlight('submitting')).toBe(true);
    expect(isInFlight('queuedOffline')).toBe(false);
  });

  it('has a translated label for every status', () => {
    for (const { labelKey } of Object.values(OPERATION_PRESENTATION)) expect(en[labelKey]).toBeTruthy();
  });
});

describe('loadAccessSnapshot (through the replaceable gateway)', () => {
  it('auto-selects the only membership and loads its permissions', async () => {
    const s = await loadAccessSnapshot(createSyntheticIdentityGateway('patient'));
    expect(s).toMatchObject({ status: 'resolved', source: 'synthetic-fixture', selectedHospitalId: SYNTHETIC_HOSPITALS.north.hospitalId });
  });

  it('does not silently pick a hospital when several are available', async () => {
    const s = await loadAccessSnapshot(createSyntheticIdentityGateway('hospitalAdmin'));
    expect(s).toMatchObject({ status: 'resolved', selectedHospitalId: null, permissions: null });
  });

  it('records unknown codes from the gateway without granting them', async () => {
    const s = await loadAccessSnapshot(createSyntheticIdentityGateway('nurseAndCleaningLead'));
    expect(s.status === 'resolved' && s.permissions?.unknown).toEqual(['future.module.unreleased']);
  });

  it('returns an error snapshot on gateway failure or context mismatch', async () => {
    const failing: IdentityGateway = {
      ...createSyntheticIdentityGateway('patient'),
      listPermissions: () => Promise.reject(new Error('offline')),
    };
    expect(await loadAccessSnapshot(failing)).toEqual({ status: 'error', reason: 'IDENTITY_UNAVAILABLE' });

    const mismatched: IdentityGateway = {
      ...createSyntheticIdentityGateway('patient'),
      getContext: async () => ({ context: SYNTHETIC_HOSPITALS.south }),
    };
    expect(await loadAccessSnapshot(mismatched)).toEqual({ status: 'error', reason: 'HOSPITAL_CONTEXT_MISMATCH' });
  });

  it('the synthetic gateway refuses hospitals outside the fixture', async () => {
    await expect(createSyntheticIdentityGateway('patient').listPermissions(SYNTHETIC_HOSPITALS.south.hospitalId)).rejects.toThrow();
  });
});
