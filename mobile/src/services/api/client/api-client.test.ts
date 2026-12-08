import { validateApiConfig } from '@/config/api-config';

import int01 from '../../../../contracts/history/INT-01-ea0aa30c.operations.json';
import { OPERATIONS, OPERATION_COUNT, API_CONTRACT_SHA256 } from '../generated/openapi.generated';
import { createApiClient, createUuidV4, type ApiClientOptions } from './api-client';
import {
  createApiIdentityGateway,
  createIdentityApi,
  IdentityRequestError,
  isAuthMeResponse,
  isHospitalPermissionsResponse,
  isIdentityHospitalsResponse,
  isIdentityProfileResponse,
} from '../../identity/identity-api';

// Synthetic identifiers only (no real hospital, user or token).
const HOSPITAL = '11111111-1111-4111-8111-111111111111';
const MEMBERSHIP = '22222222-2222-4222-8222-222222222222';
const USER = '33333333-3333-4333-8333-333333333333';
const SERVER_REQ = '44444444-4444-4444-8444-444444444444';
const CLIENT_REQ = '55555555-5555-4555-8555-555555555555';
const IDEM = '66666666-6666-4666-8666-666666666666';
const TOKEN = 'synthetic-test-access-token';
const BASE = 'https://api.hf1.synthetic';

type Recorded = { url: string; init: RequestInit };

function fakeResponse(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  const text = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    status,
    headers: { get: (name: string) => lower[name.toLowerCase()] ?? null },
    text: async () => text,
  } as unknown as Response;
}

function setup(
  respond: (req: Recorded) => Response | Promise<Response>,
  overrides: Partial<ApiClientOptions> = {},
) {
  const calls: Recorded[] = [];
  const fetchMock = jest.fn(async (url: string, init: RequestInit) => {
    const req = { url, init };
    calls.push(req);
    return respond(req);
  });
  const client = createApiClient({
    baseUrl: BASE,
    getAccessToken: async () => TOKEN,
    fetch: fetchMock as unknown as typeof fetch,
    createRequestId: () => CLIENT_REQ,
    ...overrides,
  });
  return { client, calls, fetchMock, identity: createIdentityApi(client) };
}

const headersOf = (r: Recorded) => r.init.headers as Record<string, string>;
const anyBody = (_: unknown): _ is never => true;

describe('generated contract', () => {
  // P16.06.01: the verified INT-01 package (ea0aa30c) superseded and extended
  // P11 (bae1b57).
  // P16.08-0: the verified P15 package (9e1367c) supersedes INT-01. This test
  // REPLACES "exposes exactly the 313 published operations of the pinned
  // OpenAPI document (INT-01 ea0aa30c, verified package)" with a stronger
  // guarantee: every one of the 313 INT-01 operations (historical snapshot in
  // contracts/history) is still published with the same method, path,
  // x-authorization, Idempotency-Key and hospital context, exactly 229 are
  // added, and the earlier pinned assertions still hold.
  it('exposes exactly the 542 published operations of the pinned OpenAPI document (P15 9e1367c, verified package), a strict superset of INT-01', () => {
    expect(OPERATION_COUNT).toBe(542);
    expect(Object.keys(OPERATIONS)).toHaveLength(542);
    expect(API_CONTRACT_SHA256).toBe('bfab6ca6c54f1a5c60c6171fc7968eda516f77eed522e4043e641fe5ee229fc4');
    const baseline = int01.operations as Record<string, { method: string; path: string; authorization: string; idempotencyKey: boolean; hospitalContext: boolean }>;
    expect(Object.keys(baseline)).toHaveLength(313);
    for (const [id, b] of Object.entries(baseline)) {
      const meta = (OPERATIONS as Record<string, (typeof OPERATIONS)[keyof typeof OPERATIONS]>)[id];
      expect(meta).toBeDefined();
      expect({ id, method: meta.method, path: meta.path, idempotencyKey: meta.idempotencyKey, hospitalContext: meta.hospitalContext }).toEqual({
        id,
        method: b.method,
        path: b.path,
        idempotencyKey: b.idempotencyKey,
        hospitalContext: b.hospitalContext,
      });
      expect(JSON.parse(b.authorization)).toEqual(meta.authorization);
    }
    expect(Object.keys(OPERATIONS).filter((id) => !(id in baseline))).toHaveLength(229);
    expect(OPERATIONS.getOwnIdentity).toMatchObject({ method: 'GET', path: '/auth/me', hospitalContext: false });
    expect(OPERATIONS.listOwnEffectivePermissions).toMatchObject({ path: '/hospitals/permissions', hospitalContext: true });
    expect(OPERATIONS.getHospitalContextMetadata).toMatchObject({
      method: 'GET',
      path: '/hospitals/context/metadata',
      hospitalContext: true,
      authorization: { boundary: 'hospital-context', requirements: [] },
    });
    expect(OPERATIONS.listOwnCleaningSupervisorDepartments.authorization.requirements).toEqual([
      { mode: 'ALL', codes: ['cleaning.schedule.manage'] },
    ]);
    expect(OPERATIONS.changeCleaningPriority.authorization.requirements).toEqual([
      {
        mode: 'ALL',
        codes: ['cleaning.priority.manage', 'workflow.request.priority.manage', 'workflow.task.priority.manage'],
      },
    ]);
  });

  it('marks every mutation that requires Idempotency-Key as a non-GET operation', () => {
    for (const meta of Object.values(OPERATIONS)) {
      if (meta.idempotencyKey) expect(meta.method).not.toBe('GET');
    }
  });

  it('classifies the single SSE operation as event-stream and every other operation by its success media (P16.08-0)', () => {
    const byMedia: Record<string, string[]> = {};
    for (const [id, meta] of Object.entries(OPERATIONS)) (byMedia[meta.responseMedia] ??= []).push(id);
    expect(byMedia['event-stream']).toEqual(['streamNotificationInvalidations']);
    expect(byMedia.text).toEqual(['getServiceGreeting']);
    expect(byMedia.json).toHaveLength(540);
    expect(OPERATIONS.streamNotificationInvalidations).toMatchObject({ method: 'GET', path: '/api/v1/hospitals/communication/notifications/realtime', hospitalContext: true });
  });
});

describe('streaming operations are never sent through the JSON client (P16.08-0)', () => {
  it('refuses the SSE operation locally: zero requests, validation failure, no unknown outcome', async () => {
    const { client, calls } = setup(() => fakeResponse(200, 'event: inbox.invalidate\ndata: {}\n\n'));
    const r = await client.call('streamNotificationInvalidations', { hospitalId: HOSPITAL, validate: anyBody } as never);
    expect(calls).toHaveLength(0);
    expect(r).toMatchObject({ ok: false, kind: 'invalidRequest', outcomeUnknown: false, error: { code: 'REQUEST_CONTENT_UNSUPPORTED', category: 'validation' } });
  });

  it('presents the two P15 realtime error codes as unavailable, never as an unknown write outcome', async () => {
    for (const [status, code] of [
      [429, 'REALTIME_CAPACITY_REACHED'],
      [503, 'REALTIME_UNAVAILABLE'],
    ] as const) {
      const { client } = setup(() => fakeResponse(status, { error: { code }, meta: { requestId: SERVER_REQ } }));
      const r = await client.call('getOwnIdentity', { validate: anyBody });
      expect(r).toMatchObject({ ok: false, kind: 'http', status, outcomeUnknown: false, error: { code, category: 'unavailable', retryable: true } });
    }
  });
});

describe('api base-URL configuration (fail-closed)', () => {
  it('rejects a missing, malformed or credential-bearing URL', () => {
    expect(validateApiConfig({ baseUrl: undefined, isDev: true })).toEqual({
      ok: false,
      issues: [{ variable: 'EXPO_PUBLIC_HF1_API_BASE_URL', code: 'missing' }],
    });
    expect(validateApiConfig({ baseUrl: 'not a url', isDev: true }).ok).toBe(false);
    expect(validateApiConfig({ baseUrl: 'https://u:p@api.hf1.synthetic', isDev: true })).toMatchObject({
      issues: [{ code: 'unexpected-url-components' }],
    });
    expect(validateApiConfig({ baseUrl: 'https://api.hf1.synthetic/?k=v', isDev: true })).toMatchObject({
      issues: [{ code: 'unexpected-url-components' }],
    });
  });

  it('allows plain HTTP only for loopback in development, never in release', () => {
    expect(validateApiConfig({ baseUrl: 'http://localhost:3000', isDev: true }).ok).toBe(true);
    expect(validateApiConfig({ baseUrl: 'http://localhost:3000', isDev: false }).ok).toBe(false);
    expect(validateApiConfig({ baseUrl: 'http://api.hf1.synthetic', isDev: true })).toMatchObject({
      issues: [{ code: 'insecure-protocol' }],
    });
    expect(validateApiConfig({ baseUrl: 'ftp://api.hf1.synthetic', isDev: true }).ok).toBe(false);
  });

  it('rejects reserved placeholder hosts in release and normalises the path prefix', () => {
    expect(validateApiConfig({ baseUrl: 'https://api.example.com', isDev: false })).toMatchObject({
      issues: [{ code: 'placeholder' }],
    });
    expect(validateApiConfig({ baseUrl: 'https://api.hf1.synthetic/v1/', isDev: true })).toEqual({
      ok: true,
      config: { baseUrl: 'https://api.hf1.synthetic/v1' },
    });
  });
});

describe('api client requests', () => {
  it('sends Bearer and X-Request-Id, omits X-Hospital-Id where the contract does not require it', async () => {
    const { identity, calls } = setup(() =>
      fakeResponse(200, { user: { id: USER, email: null } }, { 'X-Request-Id': SERVER_REQ }),
    );
    const result = await identity.getIdentity();
    expect(result).toEqual({ ok: true, status: 200, data: { user: { id: USER, email: null } }, requestId: SERVER_REQ });
    expect(calls[0].url).toBe(`${BASE}/auth/me`);
    expect(calls[0].init.method).toBe('GET');
    expect(calls[0].init.credentials).toBe('omit');
    expect(headersOf(calls[0])).toEqual({
      Accept: 'application/json',
      Authorization: `Bearer ${TOKEN}`,
      'X-Request-Id': CLIENT_REQ,
    });
  });

  it('sends X-Hospital-Id (lower case) for hospital-context operations', async () => {
    const { identity, calls } = setup(() => fakeResponse(200, { permissions: ['workflow.task.read.assigned'] }));
    const result = await identity.listPermissions(HOSPITAL.toUpperCase());
    expect(result.ok).toBe(true);
    expect(calls[0].url).toBe(`${BASE}/hospitals/permissions`);
    expect(headersOf(calls[0])['X-Hospital-Id']).toBe(HOSPITAL);
  });

  it('refuses to send a hospital-context request without a valid hospital id', async () => {
    const { identity, fetchMock } = setup(() => fakeResponse(200, {}));
    for (const bad of ['', 'not-a-uuid', '00000000-0000-0000-0000-000000000000']) {
      const result = await identity.getContext(bad);
      expect(result).toMatchObject({ ok: false, kind: 'invalidRequest', error: { code: 'HOSPITAL_CONTEXT_REQUIRED' } });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends nothing without an access token', async () => {
    const { identity, fetchMock } = setup(() => fakeResponse(200, {}), { getAccessToken: async () => null });
    const result = await identity.getProfile();
    expect(result).toMatchObject({ ok: false, kind: 'unauthenticated', error: { category: 'authentication' } });
    expect(fetchMock).not.toHaveBeenCalled();

    const throwing = setup(() => fakeResponse(200, {}), {
      getAccessToken: async () => {
        throw new Error('storage unavailable');
      },
    });
    expect(await throwing.identity.getProfile()).toMatchObject({ ok: false, kind: 'unauthenticated' });
  });

  it('does not send public operations with a token and omits the request id when none can be generated', async () => {
    const { client, calls } = setup(() => fakeResponse(200, { status: 'ok' }), { createRequestId: () => null });
    await client.call('getLiveness', { validate: anyBody });
    expect(headersOf(calls[0])).toEqual({ Accept: 'application/json' });
  });

  it('requires Idempotency-Key and the request body for idempotent mutations, and fills path parameters', async () => {
    const { client, calls, fetchMock } = setup(() => fakeResponse(201, { data: {} }));
    const missingKey = await client.call('cancelWorkflowTask', {
      hospitalId: HOSPITAL,
      pathParams: { taskId: HOSPITAL },
      body: {} as never,
      validate: anyBody,
    });
    expect(missingKey).toMatchObject({ ok: false, kind: 'invalidRequest', error: { code: 'IDEMPOTENCY_KEY_REQUIRED' } });
    expect(fetchMock).not.toHaveBeenCalled();

    const meta = OPERATIONS.cancelWorkflowTask;
    const params = Object.fromEntries(meta.pathParams.map((p) => [p, MEMBERSHIP]));
    await client.call('cancelWorkflowTask', {
      hospitalId: HOSPITAL,
      idempotencyKey: IDEM,
      pathParams: params as never,
      body: { reason: 'synthetic' } as never,
      validate: anyBody,
    });
    expect(calls[0].init.method).toBe(meta.method);
    expect(calls[0].url).toBe(BASE + meta.path.replace(/\{[^}]+\}/g, MEMBERSHIP));
    expect(headersOf(calls[0])['Idempotency-Key']).toBe(IDEM);
    expect(headersOf(calls[0])['Content-Type']).toBe('application/json');
    expect(calls[0].init.body).toBe(JSON.stringify({ reason: 'synthetic' }));
  });

  it('rejects a missing path parameter before sending', async () => {
    const { client, fetchMock } = setup(() => fakeResponse(200, {}));
    const result = await client.call('readWorkflowTask', {
      hospitalId: HOSPITAL,
      pathParams: {} as never,
      validate: anyBody,
    });
    expect(result).toMatchObject({ ok: false, kind: 'invalidRequest', error: { code: 'REQUEST_PATH_INVALID' } });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('encodes query parameters deterministically and keeps the cursor opaque', async () => {
    const { client, calls } = setup(() => fakeResponse(200, { data: [] }));
    const cursor = 'opaque+cursor/==';
    await client.call('listWorkflowRequests', {
      hospitalId: HOSPITAL,
      query: { limit: 20, cursor } as never,
      validate: anyBody,
    });
    expect(calls[0].url).toBe(`${BASE}${OPERATIONS.listWorkflowRequests.path}?cursor=${encodeURIComponent(cursor)}&limit=20`);
  });
});

describe('api client responses and errors', () => {
  it('maps a versioned error envelope to a presentable error with the server request id', async () => {
    const { identity } = setup(() =>
      fakeResponse(403, { error: { code: 'APPLICATION_PROFILE_DISABLED', message: 'raw server text' }, meta: { requestId: SERVER_REQ } }),
    );
    const result = await identity.getProfile();
    expect(result).toEqual({
      ok: false,
      kind: 'http',
      status: 403,
      outcomeUnknown: false,
      requestId: null,
      error: {
        code: 'APPLICATION_PROFILE_DISABLED',
        category: 'permission',
        messageKey: 'apiError.permission',
        requestId: SERVER_REQ,
        retryable: false,
      },
    });
    expect(JSON.stringify(result)).not.toContain('raw server text');
  });

  it('maps legacy errors and unknown codes without exposing raw text', async () => {
    const { identity } = setup(() => fakeResponse(401, { statusCode: 401, code: 'AUTH_TOKEN_EXPIRED', message: 'x' }));
    expect(await identity.getIdentity()).toMatchObject({ ok: false, error: { code: 'AUTH_TOKEN_EXPIRED', category: 'authentication' } });

    const unknown = setup(() => fakeResponse(418, { code: 'SOMETHING_NEW' }));
    expect(await unknown.identity.getIdentity()).toMatchObject({ ok: false, error: { code: null, category: 'unknown' } });

    const html = setup(() => fakeResponse(502, '<html>gateway</html>'));
    expect(await html.identity.getIdentity()).toMatchObject({ ok: false, kind: 'http', outcomeUnknown: false });
  });

  it('never returns a malformed success body', async () => {
    const cases: unknown[] = [
      { user: { id: 'not-a-uuid', email: null } },
      { user: { id: USER } },
      '<<not json',
      null,
    ];
    for (const body of cases) {
      const { identity } = setup(() => fakeResponse(200, body ?? undefined));
      expect(await identity.getIdentity()).toMatchObject({ ok: false, kind: 'invalidResponse', outcomeUnknown: false });
    }
  });

  it('keeps TRANSACTION_OUTCOME_UNKNOWN distinct and never retryable', async () => {
    const { client, fetchMock } = setup(() =>
      fakeResponse(503, { error: { code: 'TRANSACTION_OUTCOME_UNKNOWN', message: 'x', retryable: true }, meta: { requestId: SERVER_REQ } }),
    );
    const result = await client.call('createWorkflowRequest', {
      hospitalId: HOSPITAL,
      idempotencyKey: IDEM,
      body: {} as never,
      validate: anyBody,
    });
    expect(result).toMatchObject({ ok: false, outcomeUnknown: true, error: { category: 'outcomeUnknown', retryable: false } });
    expect(fetchMock).toHaveBeenCalledTimes(1); // no automatic retry
  });

  it('treats a lost connection on a write as an unknown outcome, but not on a read', async () => {
    const failing = () => Promise.reject(new TypeError('Network request failed'));
    const write = setup(failing);
    const w = await write.client.call('createWorkflowRequest', {
      hospitalId: HOSPITAL,
      idempotencyKey: IDEM,
      body: {} as never,
      validate: anyBody,
    });
    expect(w).toMatchObject({ ok: false, kind: 'network', outcomeUnknown: true, error: { category: 'outcomeUnknown' } });
    expect(write.fetchMock).toHaveBeenCalledTimes(1);

    const read = setup(failing);
    expect(await read.identity.getProfile()).toMatchObject({ ok: false, kind: 'network', outcomeUnknown: false, error: { category: 'unavailable' } });
  });

  it('treats an unexplained 5xx on a write as an unknown outcome', async () => {
    const { client } = setup(() => fakeResponse(502, '<html>bad gateway</html>'));
    const result = await client.call('createWorkflowRequest', {
      hospitalId: HOSPITAL,
      idempotencyKey: IDEM,
      body: {} as never,
      validate: anyBody,
    });
    expect(result).toMatchObject({ ok: false, kind: 'http', status: 502, outcomeUnknown: true });
  });
});

describe('api client cancellation and timeout', () => {
  afterEach(() => jest.useRealTimers());

  function hangingFetch(req: Recorded): Promise<Response> {
    return new Promise((_, reject) => {
      req.init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
    });
  }

  it('aborts with the caller signal and reports aborted', async () => {
    const { identity } = setup(hangingFetch);
    const controller = new AbortController();
    const pending = identity.getProfile(controller.signal);
    controller.abort();
    expect(await pending).toMatchObject({ ok: false, kind: 'aborted' });

    const already = new AbortController();
    already.abort();
    const { identity: second, fetchMock } = setup(hangingFetch);
    expect(await second.getProfile(already.signal)).toMatchObject({ ok: false, kind: 'aborted' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('times out after the bounded timeout', async () => {
    jest.useFakeTimers();
    const { identity } = setup(hangingFetch, { timeoutMs: 1000 });
    const pending = identity.getProfile();
    await jest.advanceTimersByTimeAsync(1000);
    expect(await pending).toMatchObject({ ok: false, kind: 'timeout', error: { category: 'unavailable', retryable: true } });
  });

  it('discards a response whose caller aborted while the body was being read', async () => {
    const controller = new AbortController();
    const { identity } = setup(
      () =>
        ({
          status: 200,
          headers: { get: () => null },
          text: async () => {
            controller.abort();
            return JSON.stringify({ profile: { id: USER, displayName: 'Synthetic', status: 'ACTIVE' } });
          },
        }) as unknown as Response,
    );
    expect(await identity.getProfile(controller.signal)).toMatchObject({ ok: false, kind: 'aborted' });
  });
});

describe('identity validators and gateway adapter', () => {
  it('validates identity shapes strictly', () => {
    expect(isAuthMeResponse({ user: { id: USER, email: 'synthetic@hf1.invalid' } })).toBe(true);
    expect(isIdentityProfileResponse({ profile: { id: USER, displayName: 'Synthetic', status: 'ACTIVE' } })).toBe(true);
    expect(isIdentityProfileResponse({ profile: { id: USER, displayName: 'Synthetic', status: 'DISABLED' } })).toBe(false);
    expect(isIdentityProfileResponse({ profile: { id: USER, displayName: '  ', status: 'ACTIVE' } })).toBe(false);
    expect(isIdentityHospitalsResponse({ hospitals: [] })).toBe(true);
    expect(isIdentityHospitalsResponse({ hospitals: [{ hospitalId: HOSPITAL, membershipId: MEMBERSHIP }] })).toBe(true);
    expect(
      isIdentityHospitalsResponse({
        hospitals: [
          { hospitalId: HOSPITAL, membershipId: MEMBERSHIP },
          { hospitalId: HOSPITAL, membershipId: USER },
        ],
      }),
    ).toBe(false);
    expect(isIdentityHospitalsResponse({ hospitals: [{ hospitalId: HOSPITAL, membershipId: MEMBERSHIP, role: 'ADMIN' }] })).toBe(false);
    expect(isHospitalPermissionsResponse({ permissions: ['future.code.unknown'] })).toBe(true);
    expect(isHospitalPermissionsResponse({ permissions: [1] })).toBe(false);
  });

  it('adapts the API to the IdentityGateway boundary and surfaces failures as typed errors', async () => {
    const ok = setup((req) =>
      req.url.endsWith('/identity/profile')
        ? fakeResponse(200, { profile: { id: USER, displayName: 'Synthetic', status: 'ACTIVE' } })
        : fakeResponse(403, { statusCode: 403, code: 'HOSPITAL_ACCESS_DENIED', message: 'x' }),
    );
    const gateway = createApiIdentityGateway(ok.identity);
    expect(gateway.kind).toBe('api');
    await expect(gateway.getProfile()).resolves.toEqual({ profile: { id: USER, displayName: 'Synthetic', status: 'ACTIVE' } });
    const failure = await gateway.getContext(HOSPITAL).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(IdentityRequestError);
    expect((failure as IdentityRequestError).failure.error.code).toBe('HOSPITAL_ACCESS_DENIED');
    await expect(gateway.listHospitals()).rejects.toBeInstanceOf(IdentityRequestError);
    await expect(gateway.listPermissions(HOSPITAL)).rejects.toBeInstanceOf(IdentityRequestError);
  });
});

describe('request id generation', () => {
  it('produces RFC 4122 v4 UUIDs or null', () => {
    const id = createUuidV4();
    if (id !== null) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    const original = globalThis.crypto;
    Object.defineProperty(globalThis, 'crypto', { value: { getRandomValues: (a: Uint8Array) => a.fill(255) }, configurable: true });
    expect(createUuidV4()).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff');
    Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true });
    expect(createUuidV4()).toBeNull();
    Object.defineProperty(globalThis, 'crypto', { value: original, configurable: true });
  });
});
