/**
 * INT-01 hospital metadata in the session (P16.06.01, MOB-OPS-04,
 * SD-P16.06-03; scenario E/M). The session reads
 * `GET /hospitals/context/metadata` with the SAME hospital id and context
 * generation as the permissions. MOCKS: auth gateway and identity API.
 */
import type { ApiFailure, ApiResult } from '@/services/api/client/api-client';
import { toPresentableError } from '@/services/api/errors';
import type { HospitalContextMetadataResponse } from '@/services/api/contracts';
import type { IdentityApi } from '@/services/identity/identity-api';
import { isHospitalContextMetadataResponse } from '@/services/identity/identity-api';

import type { AuthGateway } from './auth-gateway';
import { hospitalTimezoneFromApi, projectHospitalMetadata } from './hospital-timezone';
import { SessionController, type SessionState } from './session-controller';

const USER = '5e000000-0000-4000-8000-000000000001';
const H1 = '5e000000-0000-4000-8000-0000000000a1';
const H2 = '5e000000-0000-4000-8000-0000000000a2';
const M1 = '5e000000-0000-4000-8000-0000000000b1';
const M2 = '5e000000-0000-4000-8000-0000000000b2';
const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, data, requestId: null });
const fail = (status: number, code: string | null, kind: ApiFailure['kind'] = 'http'): ApiFailure => ({ ok: false, kind, status, error: toPresentableError(code ? { code } : null), outcomeUnknown: false, requestId: null });
const settle = async () => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

function auth(): AuthGateway {
  return {
    restoreSession: jest.fn(async () => ({ subject: USER })),
    getAccessToken: jest.fn(async () => 'synthetic-token'),
    signInWithPassword: jest.fn(async () => ({ ok: true as const })),
    signOut: jest.fn(async () => undefined),
    onSessionChange: () => () => undefined,
  };
}

type MetadataFn = (hospitalId: string, signal?: AbortSignal) => Promise<ApiResult<HospitalContextMetadataResponse>>;

function identity(metadata: MetadataFn, memberships = [{ hospitalId: H1, membershipId: M1 }, { hospitalId: H2, membershipId: M2 }]): IdentityApi {
  return {
    getIdentity: jest.fn(async () => ok({ user: { id: USER, email: null } })),
    getProfile: jest.fn(async () => ok({ profile: { id: USER, displayName: 'Synthetic User', status: 'ACTIVE' as const } })),
    listHospitals: jest.fn(async () => ok({ hospitals: memberships })),
    getContext: jest.fn(async (hospitalId: string) => ok({ context: { hospitalId, membershipId: memberships.find((m) => m.hospitalId === hospitalId)!.membershipId } })),
    listPermissions: jest.fn(async () => ok({ permissions: ['appointment.directory.read'] })),
    getContextMetadata: jest.fn(metadata),
  };
}

const meta = (hospitalId: string, name: string, timeZone: string) => ok({ hospital: { hospitalId, name, timeZone } });
const ready = (s: SessionState) => (s.status === 'ready' ? s : null);

describe('hospital metadata (INT-01)', () => {
  it('loads the authoritative name and IANA zone for the selected hospital with the same X-Hospital-Id', async () => {
    const id = identity(async (h) => meta(h, 'Synthetic General Hospital', 'Europe/Berlin'));
    const c = new SessionController({ auth: auth(), identity: id });
    await c.start();
    await c.selectHospital(H1);
    await settle();
    const s = ready(c.getState())!;
    expect(s.hospital).toEqual({ status: 'available', hospitalId: H1, name: 'Synthetic General Hospital' });
    expect(s.timezone).toEqual({ status: 'available', iana: 'Europe/Berlin', source: 'api' });
    expect(id.getContextMetadata).toHaveBeenCalledWith(H1, expect.anything());
    expect(id.listPermissions).toHaveBeenCalledWith(H1, expect.anything());
  });

  it('discards a late metadata answer of the previous hospital after a switch (no stale replacement)', async () => {
    let releaseH1: (v: ApiResult<HospitalContextMetadataResponse>) => void = () => undefined;
    const id = identity((h) =>
      h === H1 ? new Promise((resolve) => (releaseH1 = resolve)) : Promise.resolve(meta(H2, 'Synthetic East Hospital', 'Asia/Tokyo')),
    );
    const c = new SessionController({ auth: auth(), identity: id });
    await c.start();
    void c.selectHospital(H1);
    await settle();
    expect(ready(c.getState())?.timezone).toEqual({ status: 'loading' });
    await c.selectHospital(H2);
    await settle();
    releaseH1(meta(H1, 'Synthetic General Hospital', 'Europe/Berlin'));
    await settle();
    const s = ready(c.getState())!;
    expect(s.hospitalId).toBe(H2);
    expect(s.hospital).toEqual({ status: 'available', hospitalId: H2, name: 'Synthetic East Hospital' });
    expect(s.timezone).toMatchObject({ iana: 'Asia/Tokyo' });
  });

  it('never invents a zone: an invalid zone, a foreign hospital id or a failure leave it unavailable', async () => {
    for (const [answer, reason] of [
      [meta(H1, 'Synthetic', 'Mars/Olympus'), 'invalidTimeZone'],
      [meta(H1, 'Synthetic', '+02:00'), 'invalidTimeZone'],
      [meta(H2, 'Other hospital', 'Asia/Tokyo'), 'metadataMismatch'],
      [fail(503, 'DATABASE_UNAVAILABLE'), 'metadataUnavailable'],
      [fail(0, null, 'timeout'), 'metadataUnavailable'],
    ] as const) {
      const c = new SessionController({ auth: auth(), identity: identity(async () => answer as ApiResult<HospitalContextMetadataResponse>) });
      await c.start();
      await c.selectHospital(H1);
      await settle();
      const s = ready(c.getState())!;
      expect(s.timezone).toEqual({ status: 'unavailable', reason });
      if (reason === 'metadataMismatch') expect(s.hospital).toEqual({ status: 'unavailable', reason });
      if (reason === 'invalidTimeZone') expect(s.hospital).toMatchObject({ status: 'available', name: 'Synthetic' });
    }
  });

  it('retries after a transient failure on request', async () => {
    let calls = 0;
    const c = new SessionController({ auth: auth(), identity: identity(async (h) => (++calls === 1 ? fail(503, 'DATABASE_UNAVAILABLE') : meta(h, 'Synthetic General Hospital', 'Europe/Berlin'))) });
    await c.start();
    await c.selectHospital(H1);
    await settle();
    expect(ready(c.getState())?.timezone).toEqual({ status: 'unavailable', reason: 'metadataUnavailable' });
    await c.retryMetadata();
    await settle();
    expect(ready(c.getState())?.timezone).toMatchObject({ status: 'available', iana: 'Europe/Berlin' });
    expect(calls).toBe(2);
  });

  it('handles revocation and authentication failures centrally (unauthorized context)', async () => {
    const revoked = new SessionController({ auth: auth(), identity: identity(async () => fail(403, 'HOSPITAL_ACCESS_DENIED'), [{ hospitalId: H1, membershipId: M1 }]) });
    await revoked.start();
    await settle();
    expect(revoked.getState().status).not.toBe('ready');
    const expired = new SessionController({ auth: auth(), identity: identity(async () => fail(401, 'AUTH_TOKEN_EXPIRED')) });
    await expired.start();
    await expired.selectHospital(H1);
    await settle();
    expect(expired.getState()).toEqual({ status: 'signedOut', reason: 'expired' });
  });

  it('validates the exact published shape (no extra fields, bounded name and zone)', () => {
    expect(isHospitalContextMetadataResponse({ hospital: { hospitalId: H1, name: 'A', timeZone: 'Europe/Berlin' } })).toBe(true);
    expect(isHospitalContextMetadataResponse({ hospitalId: H1, name: 'A', timeZone: 'Europe/Berlin' })).toBe(false);
    expect(isHospitalContextMetadataResponse({ hospital: { hospitalId: H1, name: 'A', timeZone: 'Europe/Berlin', extra: 1 } })).toBe(false);
    expect(isHospitalContextMetadataResponse({ hospital: { hospitalId: H1, name: '', timeZone: 'Europe/Berlin' } })).toBe(false);
    expect(isHospitalContextMetadataResponse({ hospital: { hospitalId: H1, name: 'x'.repeat(201), timeZone: 'Europe/Berlin' } })).toBe(false);
    expect(isHospitalContextMetadataResponse({ hospital: { hospitalId: H1, name: 'A', timeZone: 'z'.repeat(65) } })).toBe(false);
  });

  it('projects pure: the device zone is never consulted', () => {
    expect(projectHospitalMetadata(H1, { hospitalId: H1.toUpperCase(), name: 'Synthetic', timeZone: 'America/Argentina/Buenos_Aires' }).timezone).toMatchObject({ status: 'available' });
    expect(hospitalTimezoneFromApi('Europe/Berlin')).toEqual({ status: 'available', iana: 'Europe/Berlin', source: 'api' });
    expect(hospitalTimezoneFromApi('Local')).toEqual({ status: 'unavailable', reason: 'invalidTimeZone' });
  });
});
