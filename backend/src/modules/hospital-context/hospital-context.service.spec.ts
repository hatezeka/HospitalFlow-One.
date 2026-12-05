import { randomUUID } from 'node:crypto';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import {
  assertVerifiedRequestIdentity,
  SupabaseAuthGuard,
} from '../auth/supabase-auth.guard.js';
import type {
  SupabaseTokenVerifier,
  VerifiedIdentity,
} from '../auth/supabase-token-verifier.js';
import {
  DatabaseService,
  RuntimePrincipalUnavailable,
} from '../database/database.service.js';
import { safeHospitalFailure } from './hospital-context-errors.js';
import { HospitalContextGuard } from './hospital-context.guard.js';
import {
  HospitalContextService,
  requestedHospitalId,
  useHospitalTransaction,
  type HospitalTransaction,
} from './hospital-context.service.js';

const subject = randomUUID();
const profileId = randomUUID();
const hospitalId = randomUUID();
const membershipId = randomUUID();
const membership = { hospitalId, membershipId };
const profile = { id: profileId, displayName: 'Synthetic', status: 'ACTIVE' };
const identity: VerifiedIdentity = Object.freeze({
  id: subject,
  email: null,
  provider: 'supabase',
  issuer: 'https://synthetic.invalid/auth/v1',
  audience: 'authenticated',
  expiresAt: Math.floor(Date.now() / 1000) + 600,
});

function incoming(overrides: Partial<Request> = {}) {
  return {
    path: '/hospitals/context',
    headers: { authorization: 'Bearer synthetic', 'x-hospital-id': hospitalId },
    params: {},
    query: {},
    ...overrides,
  } as Request;
}

function execution(req: Request) {
  return {
    getType: () => 'http',
    getHandler: () => () => undefined,
    getClass: () => class SyntheticController {},
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => ({ setHeader: vi.fn() }),
    }),
  } as unknown as ExecutionContext;
}

async function authenticated(req = incoming()) {
  const guard = new SupabaseAuthGuard(new Reflector(), {
    verify: vi.fn().mockResolvedValue(identity),
  } as unknown as SupabaseTokenVerifier);
  await guard.canActivate(execution(req));
  return req;
}

function contextService() {
  const query = vi.fn(
    async (
      sql: TemplateStringsArray,
      ..._parameters: unknown[]
    ): Promise<unknown[]> => {
      const template = sql.join(' ');
      if (template.includes('own_profile_status')) return [profile];
      if (template.includes('hospitalflow_iam.own_active_hospital_memberships'))
        return [membership];
      throw new Error('Unexpected synthetic query');
    },
  );
  const transactionClient = { $queryRaw: query };
  const runtimeTransactionAs = vi.fn(
    async (
      _identity: VerifiedIdentity,
      work: (tx: typeof transactionClient) => Promise<unknown>,
      _isolation?: string,
    ) => work(transactionClient),
  );
  const service = new HospitalContextService({
    runtimeTransactionAs,
  } as unknown as DatabaseService);
  return { service, query, transactionClient, runtimeTransactionAs };
}

const errorBody = (statusCode: number, code: string) => ({
  response: expect.objectContaining({ statusCode, code }),
});

describe('canonical hospital selector', () => {
  it('normalizes a valid UUID', () => {
    expect(
      requestedHospitalId(
        incoming({ headers: { 'x-hospital-id': hospitalId.toUpperCase() } }),
      ),
    ).toBe(hospitalId);
  });

  it.each([
    [{}, 'HOSPITAL_CONTEXT_REQUIRED'],
    [{ 'x-hospital-id': 'bad' }, 'HOSPITAL_CONTEXT_INVALID'],
    [
      { 'x-hospital-id': '00000000-0000-0000-0000-000000000000' },
      'HOSPITAL_CONTEXT_INVALID',
    ],
    [{ 'x-hospital-id': hospitalId + ' ' }, 'HOSPITAL_CONTEXT_INVALID'],
    [
      { 'x-hospital-id': hospitalId + ',' + hospitalId },
      'HOSPITAL_CONTEXT_AMBIGUOUS',
    ],
  ])('rejects invalid selectors (%#)', (headers, code) => {
    expect(() => requestedHospitalId(incoming({ headers }))).toThrow(
      expect.objectContaining(errorBody(400, code)),
    );
  });

  it.each<Partial<Request>>([
    { headersDistinct: { 'x-hospital-id': [hospitalId, hospitalId] } },
    { query: { hospital_id: randomUUID() } },
    { params: { hospitalId } },
    { body: { 'X-Hospital-Id': randomUUID() } },
  ])('rejects duplicate or competing declarations (%#)', (overrides) => {
    expect(() => requestedHospitalId(incoming(overrides))).toThrow(
      expect.objectContaining(errorBody(400, 'HOSPITAL_CONTEXT_AMBIGUOUS')),
    );
  });
});

describe('trusted hospital request and transaction', () => {
  it('checks hospital scope by namespace and preserves authentication-only routes', async () => {
    const { service, runtimeTransactionAs } = contextService();
    const guard = new HospitalContextGuard(service);
    const req = await authenticated(
      incoming({
        path: '/identity/hospitals',
        headers: { authorization: 'Bearer synthetic' },
      }),
    );
    await expect(guard.canActivate(execution(req))).resolves.toBe(true);
    expect(runtimeTransactionAs).not.toHaveBeenCalled();
    await expect(
      guard.canActivate(execution(incoming({ path: '/HOSPITALS/synthetic' }))),
    ).rejects.toMatchObject(errorBody(401, 'AUTH_CONTEXT_MISSING'));
    await expect(
      guard.canActivate(execution(await authenticated())),
    ).resolves.toBe(true);
    expect(runtimeTransactionAs).toHaveBeenCalledOnce();
  });

  it('requires a verified object and server-established context', async () => {
    const { service, runtimeTransactionAs } = contextService();
    const req = incoming({
      body: { id: subject, role: 'ADMIN', context: membership },
    });
    await expect(service.authorize(req)).rejects.toMatchObject(
      errorBody(401, 'AUTH_CONTEXT_MISSING'),
    );
    expect(() => assertVerifiedRequestIdentity({ ...identity })).toThrow(
      expect.objectContaining(errorBody(401, 'AUTH_CONTEXT_MISSING')),
    );
    await authenticated(req);
    expect(() => service.requireContext(req)).toThrow(
      expect.objectContaining(errorBody(403, 'HOSPITAL_ACCESS_DENIED')),
    );
    expect(runtimeTransactionAs).not.toHaveBeenCalled();
  });

  it('builds the frozen context only from bound identity and matching membership', async () => {
    const { service, query, runtimeTransactionAs } = contextService();
    const request = await authenticated(
      incoming({
        body: {
          subject: randomUUID(),
          membershipId: randomUUID(),
          role: 'ADMIN',
        },
      }),
    );
    await service.authorize(request);
    expect(runtimeTransactionAs).toHaveBeenCalledWith(
      identity,
      expect.any(Function),
    );
    const context = service.requireContext(request);
    expect(context).toEqual({ subject, profileId, hospitalId, membershipId });
    expect(Object.isFrozen(context)).toBe(true);
    expect(query.mock.calls[1].slice(1)).toEqual([hospitalId]);
    const separate = await authenticated();
    expect(() => service.requireContext(separate)).toThrow(
      expect.objectContaining(errorBody(403, 'HOSPITAL_ACCESS_DENIED')),
    );
  });

  it('queries discovery using transaction identity and returns minimal identifiers', async () => {
    const { service, query } = contextService();
    await expect(service.discover(await authenticated())).resolves.toEqual([
      membership,
    ]);
    expect(query.mock.calls[1].slice(1)).toEqual([null]);
  });

  it('denies an unavailable membership or disabled own profile', async () => {
    const { service, query } = contextService();
    const request = await authenticated();
    query.mockResolvedValueOnce([profile]).mockResolvedValueOnce([]);
    await expect(service.authorize(request)).rejects.toMatchObject(
      errorBody(403, 'HOSPITAL_ACCESS_DENIED'),
    );
    query.mockResolvedValueOnce([
      { id: null, displayName: null, status: 'DISABLED' },
    ]);
    await expect(service.authorize(request)).rejects.toMatchObject(
      errorBody(403, 'APPLICATION_PROFILE_DISABLED'),
    );
  });

  it('revalidates the same membership in the operation transaction', async () => {
    const { service, query, runtimeTransactionAs } = contextService();
    const request = await authenticated();
    await service.authorize(request);
    const work = vi.fn();
    query
      .mockResolvedValueOnce([profile])
      .mockResolvedValueOnce([{ hospitalId, membershipId: randomUUID() }]);
    await expect(service.execute(request, work)).rejects.toMatchObject(
      errorBody(403, 'HOSPITAL_ACCESS_DENIED'),
    );
    expect(runtimeTransactionAs).toHaveBeenLastCalledWith(
      identity,
      expect.any(Function),
      'RepeatableRead',
    );
    expect(work).not.toHaveBeenCalled();
  });

  it('propagates the exact client to nested work and declines changed or stale scopes', async () => {
    const { service, transactionClient } = contextService();
    const request = await authenticated();
    await service.authorize(request);
    const scope = await service.execute(request, async (scope) => {
      await useHospitalTransaction(scope, hospitalId, async (outer, bound) => {
        expect(outer).toBe(transactionClient);
        expect(bound).toBe(hospitalId);
        await useHospitalTransaction(scope, bound, async (inner) => {
          expect(inner).toBe(outer);
        });
      });
      const work = vi.fn();
      expect(() => useHospitalTransaction(scope, randomUUID(), work)).toThrow();
      expect(() =>
        useHospitalTransaction({ ...scope }, hospitalId, work),
      ).toThrow();
      expect(work).not.toHaveBeenCalled();
      return scope;
    });
    expect(() => useHospitalTransaction(scope, hospitalId, vi.fn())).toThrow(
      expect.objectContaining(errorBody(409, 'HOSPITAL_CONTEXT_MISMATCH')),
    );
  });

  it('clears the capability on failure and suppresses unexpected operation details', async () => {
    const { service } = contextService();
    const request = await authenticated();
    await service.authorize(request);
    let captured: HospitalTransaction | undefined;
    await expect(
      service.execute(request, async (scope) => {
        captured = scope;
        throw new Error('synthetic private diagnostic');
      }),
    ).rejects.toMatchObject(errorBody(500, 'HOSPITAL_TRANSACTION_FAILED'));
    expect(captured).toBeDefined();
    expect(() =>
      useHospitalTransaction(captured!, hospitalId, vi.fn()),
    ).toThrow();
  });
});

describe('safe hospital transaction failures', () => {
  it.each([
    [{ code: '42501' }, 403, 'HOSPITAL_ACCESS_DENIED'],
    [{ code: 'P2034' }, 409, 'HOSPITAL_TRANSACTION_CONFLICT'],
    [
      { code: 'P2010', meta: { code: '40P01' } },
      409,
      'HOSPITAL_TRANSACTION_CONFLICT',
    ],
    [
      { meta: { driverAdapterError: { cause: { originalCode: '40001' } } } },
      409,
      'HOSPITAL_TRANSACTION_CONFLICT',
    ],
    [{ code: 'P2028' }, 503, 'HOSPITAL_CONTEXT_UNAVAILABLE'],
    [{ code: '57P01' }, 503, 'HOSPITAL_CONTEXT_UNAVAILABLE'],
    [new RuntimePrincipalUnavailable(), 503, 'HOSPITAL_CONTEXT_UNAVAILABLE'],
    [
      new Error(
        'Client has encountered a connection error and is not queryable',
      ),
      503,
      'HOSPITAL_CONTEXT_UNAVAILABLE',
    ],
    [{ code: 'unexpected' }, 500, 'HOSPITAL_TRANSACTION_FAILED'],
  ] as const)(
    'maps failure category %# to a stable response',
    (failure, status, code) => {
      expect(safeHospitalFailure(failure, true).getResponse()).toMatchObject({
        statusCode: status,
        code,
      });
    },
  );

  it('hides infrastructure diagnostics', () => {
    const error = new Error('private synthetic diagnostic');
    const response = safeHospitalFailure(error).getResponse();
    expect(response).toMatchObject({
      statusCode: 503,
      code: 'HOSPITAL_CONTEXT_UNAVAILABLE',
    });
    expect(JSON.stringify(response)).not.toContain(error.message);
  });
});
