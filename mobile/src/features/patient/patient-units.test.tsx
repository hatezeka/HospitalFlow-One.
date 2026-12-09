/**
 * P16.04 unit evidence: contract validation and projection, presentation,
 * in-memory state hooks, contact diff, extension points and resumable paths.
 * Synthetic values only (reserved `5e000000-` identifiers, `.invalid` e-mail).
 */
import { act, renderHook } from '@testing-library/react-native';

import { parseEffectivePermissions } from '@/access/permissions';
import { en } from '@/localization/resources/en';
import { isResumablePath } from '@/navigation/route-targets';
import type { ApiResult } from '@/services/api/client/api-client';
import { failure, okResult } from '@/test-utils/session-doubles';

import type { PatientApi } from './patient-api';
import {
  descriptionLength,
  isValidDescription,
  isValidEmail,
  isValidTelephone,
  pageValidator,
  PATIENT_OPERATIONS,
  resourceValidator,
  toCareTeamAssignment,
  toContact,
  toCreatedRequestId,
  toEncounter,
  toHistoryItem,
  toLocation,
  toProfile,
  toProgress,
  toRequest,
} from './patient-contracts';
import { patientExtensionPoints, PATIENT_EXTENSION_POINTS } from './patient-extensions';
import { careTeamDuty, encounterStatus, encounterType, requestStatus, shortRef } from './patient-presentation';
import { useApiResource, useAssistanceSubmission } from './patient-state';
import { contactChanges } from './screens/PatientProfileScreen';
import { patientHomePath } from './use-patient-nav';

const ID = '5e000000-0000-4000-8000-0000000000e1';
const RID = '5e000000-0000-4000-8000-0000000000f1';
const AT = '2026-12-01T10:00:00Z';
const t = (key: string, values?: Record<string, string | number>) => {
  let text = (en as Record<string, string>)[key] ?? `MISSING:${key}`;
  for (const [k, v] of Object.entries(values ?? {})) text = text.replace(`{${k}}`, String(v));
  return text;
};

describe('contract field rules', () => {
  it('telephone follows the published E.164-shaped pattern and length', () => {
    expect(isValidTelephone('+355600000001')).toBe(true);
    expect(isValidTelephone('+12')).toBe(true);
    for (const bad of ['0600000001', '+0600000001', '+3556000000011111', '+355 600', '+', '+1']) expect(isValidTelephone(bad)).toBe(false);
  });

  it('e-mail follows the published pattern, total and local-part limits', () => {
    expect(isValidEmail('patient.synthetic@hf1.invalid')).toBe(true);
    expect(isValidEmail(`${'a'.repeat(64)}@hf1.invalid`)).toBe(true);
    expect(isValidEmail(`${'a'.repeat(65)}@hf1.invalid`)).toBe(false);
    expect(isValidEmail(`a@${'b'.repeat(250)}.invalid`)).toBe(false);
    for (const bad of ['no-at.invalid', '@hf1.invalid', 'a..b@hf1.invalid', 'a@hf1', 'a b@hf1.invalid']) expect(isValidEmail(bad)).toBe(false);
  });

  it('description length is counted in code points, like the backend', () => {
    const emoji = '🙂'.repeat(500); // 1000 UTF-16 units, 500 code points
    expect(descriptionLength(emoji)).toBe(500);
    expect(isValidDescription(emoji)).toBe(true);
    expect(isValidDescription(`${emoji}x`)).toBe(false);
    expect(isValidDescription('   ')).toBe(false);
    expect(isValidDescription('line\nbreak')).toBe(false); // \p{Cc}
    expect(isValidDescription('Synthetic: water please')).toBe(true);
  });
});

describe('record projection', () => {
  it('profile requires a UUID, the record-code pattern and VERIFIED', () => {
    expect(toProfile({ patientId: ID, recordCode: 'SYN-0001', identityStatus: 'VERIFIED', extra: 'x' })).toEqual({
      patientId: ID,
      recordCode: 'SYN-0001',
      identityStatus: 'VERIFIED',
    });
    expect(toProfile({ patientId: ID, recordCode: 'syn', identityStatus: 'VERIFIED' })).toBeNull();
    expect(toProfile({ patientId: ID, recordCode: 'SYN', identityStatus: 'PENDING' })).toBeNull();
  });

  it('contact accepts nulls and rejects invalid stored values', () => {
    expect(toContact({ telephone: null, email: null, version: 0 })).toEqual({ telephone: null, email: null, version: 0 });
    expect(toContact({ telephone: '0600', email: null, version: 1 })).toBeNull();
    expect(toContact({ telephone: null, email: null, version: -1 })).toBeNull();
    expect(toContact({ telephone: null, email: null, version: 2147483648 })).toBeNull();
  });

  it('enumerations are bounded tokens (a newer value is kept, not trusted); ids and instants are strict', () => {
    expect(toEncounter({ encounterId: ID, type: 'HOME_CARE', status: 'ACTIVE', openedAt: AT })?.type).toBe('HOME_CARE');
    expect(toEncounter({ encounterId: ID, type: 'inpatient', status: 'ACTIVE', openedAt: AT })).toBeNull();
    expect(toEncounter({ encounterId: 'x', type: 'INPATIENT', status: 'ACTIVE', openedAt: AT })).toBeNull();
    expect(toEncounter({ encounterId: ID, type: 'INPATIENT', status: 'ACTIVE', openedAt: 'yesterday' })).toBeNull();
  });

  it('location keeps nullable room and bed identifiers only', () => {
    expect(toLocation({ encounterId: ID, locationId: ID, roomId: null, bedId: null, startedAt: AT, name: 'Ward' })).toEqual({
      encounterId: ID,
      locationId: ID,
      roomId: null,
      bedId: null,
      startedAt: AT,
    });
    expect(toLocation({ encounterId: ID, locationId: ID, roomId: 'Room 1', bedId: null, startedAt: AT })).toBeNull();
  });

  it('progress requires every published counter as a non-negative integer', () => {
    const base = { requestId: RID, encounterId: ID, status: 'OPEN', createdAt: AT, updatedAt: AT, description: null };
    const tasks = { pending: 0, assigned: 1, accepted: 0, inProgress: 0, pendingVerification: 0, verified: 0, completed: 0, cancelled: 0 };
    const ok = { ...base, tasks, verifications: { pending: 0, approved: 0, rejected: 0, voided: 0 }, escalations: { open: 0, resolved: 0 } };
    expect(toProgress(ok)?.tasks.assigned).toBe(1);
    expect(toProgress({ ...ok, tasks: { ...tasks, assigned: -1 } })).toBeNull();
    expect(toProgress({ ...ok, tasks: { ...tasks, assigned: 1.5 } })).toBeNull();
    expect(toProgress({ ...ok, escalations: { open: 0 } })).toBeNull();
    expect(toRequest(base)).not.toBeNull();
  });

  it('envelopes: request id in meta, cursor invariant, page size bound', () => {
    const meta = { requestId: RID };
    expect(resourceValidator(toRequest)({ data: { requestId: RID, encounterId: ID, status: 'OPEN', createdAt: AT, updatedAt: AT }, meta })).toBe(true);
    expect(resourceValidator(toRequest)({ data: {}, meta })).toBe(false);
    const page = (pagination: unknown, data: unknown[] = []) => pageValidator(toRequest)({ data, meta: { ...meta, pagination } });
    expect(page({ limit: 20, hasMore: false, nextCursor: null })).toBe(true);
    expect(page({ limit: 20, hasMore: true, nextCursor: 'c20' })).toBe(true);
    expect(page({ limit: 20, hasMore: true, nextCursor: null })).toBe(false);
    expect(page({ limit: 20, hasMore: false, nextCursor: 'c20' })).toBe(false);
    expect(page({ limit: 101, hasMore: false, nextCursor: null })).toBe(false);
    expect(page({ limit: 20, hasMore: false, nextCursor: null }, [{ requestId: 'bad' }])).toBe(false);
  });

  it('every projector rejects non-objects and each malformed field', () => {
    const projectors = [toProfile, toContact, toEncounter, toHistoryItem, toLocation, toCareTeamAssignment, toRequest, toProgress, toCreatedRequestId];
    for (const project of projectors) for (const bad of [null, [], 'x', 1]) expect(project(bad)).toBeNull();
    const enc = { encounterId: ID, type: 'INPATIENT', status: 'ACTIVE', openedAt: AT };
    expect(toHistoryItem({ ...enc, activationRecordedAt: null, closedAt: null })).not.toBeNull();
    expect(toHistoryItem({ ...enc, activationRecordedAt: 'x', closedAt: null })).toBeNull();
    expect(toHistoryItem({ ...enc, activationRecordedAt: null, closedAt: 'x' })).toBeNull();
    expect(toHistoryItem({ ...enc, type: 1, activationRecordedAt: null, closedAt: null })).toBeNull();
    const loc = { encounterId: ID, locationId: ID, roomId: ID, bedId: ID, startedAt: AT };
    expect(toLocation(loc)).not.toBeNull();
    for (const k of ['encounterId', 'locationId', 'bedId', 'startedAt'] as const) expect(toLocation({ ...loc, [k]: 'x' })).toBeNull();
    const ct = { assignmentId: ID, duty: 'NURSE', startedAt: AT };
    expect(toCareTeamAssignment(ct)).not.toBeNull();
    for (const k of ['assignmentId', 'duty', 'startedAt'] as const) expect(toCareTeamAssignment({ ...ct, [k]: 'x y' })).toBeNull();
    const req = { requestId: RID, encounterId: ID, status: 'OPEN', createdAt: AT, updatedAt: AT };
    for (const k of ['requestId', 'encounterId', 'status', 'createdAt', 'updatedAt'] as const) expect(toRequest({ ...req, [k]: 'x y' })).toBeNull();
    const tasks = { pending: 0, assigned: 0, accepted: 0, inProgress: 0, pendingVerification: 0, verified: 0, completed: 0, cancelled: 0 };
    const prog = { ...req, description: 'ok', tasks, verifications: { pending: 0, approved: 0, rejected: 0, voided: 0 }, escalations: { open: 0, resolved: 0 } };
    expect(toProgress(prog)?.description).toBe('ok');
    for (const patch of [{ description: '   ' }, { description: 5 }, { tasks: null }, { verifications: [] }, { escalations: 'x' }, { requestId: 'x' }]) expect(toProgress({ ...prog, ...patch })).toBeNull();
    expect(toContact({ telephone: 1, email: null, version: 0 })).toBeNull();
    expect(toContact({ telephone: null, email: 'bad', version: 0 })).toBeNull();
    expect(toContact({ telephone: null, email: 1, version: 0 })).toBeNull();
    expect(toProfile({ patientId: ID, recordCode: 1, identityStatus: 'VERIFIED' })).toBeNull();
    expect(toCreatedRequestId({ requestId: RID })).toBe(RID);
  });

  it('envelopes reject a missing or malformed meta', () => {
    const v = pageValidator(toRequest);
    expect(v(null)).toBe(false);
    expect(v({ data: 'x', meta: {} })).toBe(false);
    expect(v({ data: new Array(101).fill(null), meta: {} })).toBe(false);
    expect(v({ data: [], meta: null })).toBe(false);
    expect(v({ data: [], meta: { requestId: 'x', pagination: {} } })).toBe(false);
    expect(v({ data: [], meta: { requestId: RID } })).toBe(false);
    expect(v({ data: [], meta: { requestId: RID, pagination: { limit: 0, hasMore: false, nextCursor: null } } })).toBe(false);
    expect(v({ data: [], meta: { requestId: RID, pagination: { limit: 20, hasMore: 'no', nextCursor: null } } })).toBe(false);
    expect(v({ data: [], meta: { requestId: RID, pagination: { limit: 20, hasMore: true, nextCursor: '' } } })).toBe(false);
    expect(v({ data: [], meta: { requestId: RID, pagination: { limit: 20, hasMore: true, nextCursor: 'x'.repeat(301) } } })).toBe(false);
    const r = resourceValidator(toRequest);
    expect(r(null)).toBe(false);
    expect(r({ data: {}, meta: null })).toBe(false);
    expect(r({ data: {}, meta: { requestId: 'x' } })).toBe(false);
  });

  it('maps exactly the eleven published patient operations', () => {
    expect(new Set(Object.values(PATIENT_OPERATIONS)).size).toBe(11);
  });
});

describe('presentation', () => {
  it('unknown values are neutral "unknown", never a success state', () => {
    expect(requestStatus(t, 'ON_HOLD_FUTURE')).toEqual(expect.objectContaining({ label: 'Unknown status' }));
    expect(requestStatus(t, 'ON_HOLD_FUTURE').tone).not.toBe('success');
    expect(encounterStatus(t, 'NEW_STATE').label).toBe('Unknown status');
    expect(encounterType(t, 'HOME_CARE')).toBe('Unknown type');
    expect(careTeamDuty(t, 'PHARMACIST')).toBe('Unknown role');
    expect(careTeamDuty(t, 'NURSE')).toBe('Nurse');
  });

  it('short references come from the identifier and are never names', () => {
    expect(shortRef('5e000000-0000-4000-8000-0000000000d1')).toBe('000000D1');
  });
});

describe('contact changes (absent ≠ null)', () => {
  const current = { telephone: '+355600000001', email: 'a@hf1.invalid', version: 3 };
  it('omits unchanged fields, sends null for an emptied field and trims', () => {
    expect(contactChanges(current, { telephone: '+355600000001', email: 'a@hf1.invalid' })).toEqual({});
    expect(contactChanges(current, { telephone: ' +355600000002 ', email: 'a@hf1.invalid' })).toEqual({ telephone: '+355600000002' });
    expect(contactChanges(current, { telephone: '+355600000001', email: '  ' })).toEqual({ email: null });
    expect(contactChanges({ telephone: null, email: null, version: 0 }, { telephone: '', email: '' })).toEqual({});
  });
});

describe('extension points', () => {
  it('are listed only with a related self code and are never operations', () => {
    expect(patientExtensionPoints(parseEffectivePermissions(ID, { permissions: ['identity.membership.read.self'] }))).toEqual([]);
    const withCleaning = patientExtensionPoints(parseEffectivePermissions(ID, { permissions: ['cleaning.request.read.self'] }));
    expect(withCleaning.map((p) => p.id)).toEqual(['cleaning']);
    const withNutrition = patientExtensionPoints(parseEffectivePermissions(ID, { permissions: ['nutrition.request.create.self'] }));
    expect(withNutrition).toEqual([expect.objectContaining({ id: 'nutrition', workspace: 'nutrition' })]);
    expect(PATIENT_EXTENSION_POINTS.every((p) => p.plannedPackage !== ('P16.04' as string))).toBe(true);
    expect(patientExtensionPoints(null)).toEqual([]);
  });
});

describe('patient home target', () => {
  const perms = (codes: string[]) => parseEffectivePermissions(ID, { permissions: codes });
  it('is /patient with patient access (patient-only or multi-context) and / without it', () => {
    expect(patientHomePath(perms(['identity.membership.read.self']))).toBe('/patient');
    expect(patientHomePath(perms(['identity.membership.read.self', 'workflow.request.read.self']))).toBe('/patient');
    expect(patientHomePath(perms(['identity.membership.read.self', 'encounter.read.assigned']))).toBe('/patient');
    expect(patientHomePath(perms(['encounter.read.assigned']))).toBe('/');
    expect(patientHomePath(null)).toBe('/');
  });
});

describe('resumable patient paths', () => {
  it('accepts only fixed screens and a single UUID segment', () => {
    for (const ok of ['/patient', '/patient/profile', '/patient/assistance', '/patient/history', '/patient/requests', `/patient/requests/${RID}`, `/patient/encounter/${ID}`]) {
      expect(isResumablePath(ok)).toBe(true);
    }
    for (const bad of ['/patient/', `/patient/requests/${RID}/progress`, '/patient/encounter/x', '/patient/admin', `//evil.invalid/patient`]) {
      expect(isResumablePath(bad)).toBe(false);
    }
  });
});

describe('useApiResource', () => {
  it('distinguishes not found from error and keeps data visible while refreshing', async () => {
    let next: ApiResult<string> = okResult('first');
    const load = jest.fn(async () => next);
    const hook = await renderHook(() => useApiResource('k', load));
    expect(hook.result.current.status).toBe('ready');
    next = okResult('second');
    await act(async () => {
      hook.result.current.reload();
    });
    expect(hook.result.current).toEqual(expect.objectContaining({ status: 'ready', data: 'second', refreshing: false }));
    next = failure(404, 'RESOURCE_NOT_FOUND');
    await act(async () => {
      hook.result.current.reload();
    });
    expect(hook.result.current.status).toBe('notFound');
    next = failure(503, 'SERVICE_UNAVAILABLE');
    await act(async () => {
      hook.result.current.reload();
    });
    expect(hook.result.current.status).toBe('error');
  });

  it('does not load for a null key and ignores an aborted result', async () => {
    const load = jest.fn(async (): Promise<ApiResult<string>> => failure(0, null, 'aborted'));
    const idle = await renderHook(() => useApiResource(null, load));
    expect(load).not.toHaveBeenCalled();
    expect(idle.result.current.status).toBe('loading');
    const aborted = await renderHook(() => useApiResource('k', load));
    expect(load).toHaveBeenCalledTimes(1);
    expect(aborted.result.current.status).toBe('loading');
  });
});

describe('useAssistanceSubmission', () => {
  const payload = { encounterId: ID, description: null };
  function api(results: ApiResult<{ requestId: string }>[]) {
    const createAssistance = jest.fn(async (_: { idempotencyKey: string }) => results.shift()!);
    return { api: { createAssistance } as unknown as PatientApi, createAssistance };
  }
  const unknownOutcome = { ...failure(503, 'TRANSACTION_OUTCOME_UNKNOWN'), outcomeUnknown: true };

  it('keeps one key per logical request, locks after an unknown outcome and re-sends with the same key', async () => {
    const { api: a, createAssistance } = api([unknownOutcome, { ok: true, status: 201, data: { requestId: RID }, requestId: null }]);
    let n = 0;
    const hook = await renderHook(() => useAssistanceSubmission(a, () => `5e000000-0000-4000-8000-00000000000${++n}`));
    await act(async () => {
      hook.result.current.submit(payload);
    });
    expect(hook.result.current.state.status).toBe('outcomeUnknown');
    let accepted = true;
    await act(async () => {
      accepted = hook.result.current.submit({ ...payload, description: 'changed' });
    });
    expect(accepted).toBe(false); // payload locked while unresolved
    await act(async () => {
      hook.result.current.resendSame();
    });
    expect(hook.result.current.state).toEqual(expect.objectContaining({ status: 'confirmed', requestId: RID }));
    const keys = createAssistance.mock.calls.map((c) => c[0].idempotencyKey);
    expect(keys).toEqual([keys[0], keys[0]]);
  });

  it('a retry after a definite failure reuses the key for the same payload and a new payload gets a new key', async () => {
    const { api: a, createAssistance } = api([failure(503, 'SERVICE_UNAVAILABLE'), failure(503, 'SERVICE_UNAVAILABLE'), failure(503, 'SERVICE_UNAVAILABLE')]);
    let n = 0;
    const hook = await renderHook(() => useAssistanceSubmission(a, () => `5e000000-0000-4000-8000-00000000000${++n}`));
    await act(async () => {
      hook.result.current.submit(payload);
    });
    await act(async () => {
      hook.result.current.submit(payload);
    });
    await act(async () => {
      hook.result.current.submit({ ...payload, description: 'other' });
    });
    const keys = createAssistance.mock.calls.map((c) => c[0].idempotencyKey);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it('an idempotency conflict is a conflict; without a secure random source nothing is sent', async () => {
    const { api: a } = api([failure(409, 'IDEMPOTENCY_CONFLICT')]);
    const hook = await renderHook(() => useAssistanceSubmission(a, () => '5e000000-0000-4000-8000-000000000009'));
    await act(async () => {
      hook.result.current.submit(payload);
    });
    expect(hook.result.current.state.status).toBe('conflict');
    const { api: b, createAssistance } = api([]);
    const noKey = await renderHook(() => useAssistanceSubmission(b, () => null));
    await act(async () => {
      noKey.result.current.submit(payload);
    });
    expect(createAssistance).not.toHaveBeenCalled();
    expect(noKey.result.current.state.status).toBe('failed');
  });

  it('ignores a second submit while one is in flight', async () => {
    let resolve: (r: ApiResult<{ requestId: string }>) => void = () => undefined;
    const createAssistance = jest.fn(() => new Promise<ApiResult<{ requestId: string }>>((r) => (resolve = r)));
    const hook = await renderHook(() => useAssistanceSubmission({ createAssistance } as unknown as PatientApi, () => '5e000000-0000-4000-8000-000000000007'));
    await act(async () => {
      hook.result.current.submit(payload);
      hook.result.current.submit(payload);
    });
    expect(createAssistance).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolve({ ok: true, status: 201, data: { requestId: RID }, requestId: null });
    });
    expect(hook.result.current.state.status).toBe('confirmed');
  });
});
