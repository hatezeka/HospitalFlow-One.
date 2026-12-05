import { randomUUID } from 'node:crypto';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { Prisma } from '../../generated/prisma/client.js';
import { SupabaseAuthGuard } from '../auth/supabase-auth.guard.js';
import type {
  SupabaseTokenVerifier,
  VerifiedIdentity,
} from '../auth/supabase-token-verifier.js';
import type { DatabaseService } from '../database/database.service.js';
import { HospitalContextService } from '../hospital-context/hospital-context.service.js';
import { AuthorizationService } from './authorization.service.js';
import type { PermissionCode } from './permission-codes.generated.js';
import type { PermissionRequirement } from './permission-requirements.js';

const patient = 'patient.record.create';
const workflow = 'workflow.request.create';
const hospitalId = randomUUID();
const identity: VerifiedIdentity = Object.freeze({
  id: randomUUID(),
  email: null,
  provider: 'supabase',
  issuer: 'http://127.0.0.1/auth/v1',
  audience: 'authenticated',
  expiresAt: Math.floor(Date.now() / 1_000) + 600,
});
const profile = {
  id: randomUUID(),
  status: 'ACTIVE',
  displayName: 'Synthetic',
};
const membership = { hospitalId, membershipId: randomUUID() };

function harness(granted: PermissionCode[] = []) {
  const effective = new Set(granted);
  const query = vi.fn(async (sql: TemplateStringsArray | Prisma.Sql) => {
    if ('text' in sql) {
      const [hospital, ...codes] = sql.values as [string, ...PermissionCode[]];
      expect(hospital).toBe(hospitalId);
      return codes.map((code) => ({ code, granted: effective.has(code) }));
    }
    return sql.join(' ').includes('own_profile_status')
      ? [profile]
      : [membership];
  });
  const runtimeTransactionAs = vi.fn(
    async (
      _identity: VerifiedIdentity,
      callback: (tx: object) => Promise<unknown>,
    ) => callback({ $queryRaw: query }),
  );
  const contexts = new HospitalContextService({
    runtimeTransactionAs,
  } as unknown as DatabaseService);
  const service = new AuthorizationService(contexts);
  const request = {
    headers: { authorization: 'Bearer fixture', 'x-hospital-id': hospitalId },
  } as unknown as Request;

  async function authenticate() {
    const auth = new SupabaseAuthGuard(new Reflector(), {
      verify: () => Promise.resolve(identity),
    } as unknown as SupabaseTokenVerifier);
    await auth.canActivate({
      getType: () => 'http',
      getHandler: () => ({}),
      getClass: () => class TestController {},
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => ({ setHeader: vi.fn() }),
      }),
    } as unknown as ExecutionContext);
  }

  return {
    effective,
    query,
    runtimeTransactionAs,
    request,
    authenticate,
    contexts,
    service,
  };
}

const required: PermissionRequirement[] = [{ mode: 'ALL', codes: [patient] }];

describe('permission policy inside a verified transaction', () => {
  it('merges duplicate codes in one database query while keeping ALL and ANY distinct', async () => {
    const { service, contexts, query, request, authenticate } = harness([
      patient,
    ]);
    await authenticate();
    await contexts.authorize(request);
    await contexts.execute(request, async (scope) => {
      await expect(
        service.check(scope, [
          { mode: 'ANY', codes: [patient, patient, workflow] },
        ]),
      ).resolves.toBe(true);
      await expect(
        service.check(scope, [{ mode: 'ALL', codes: [patient, workflow] }]),
      ).resolves.toBe(false);
    });
    expect(
      query.mock.calls
        .filter(([sql]) => 'text' in sql)
        .map(([sql]) => (sql as Prisma.Sql).values),
    ).toEqual([
      [hospitalId, patient, workflow],
      [hospitalId, patient, workflow],
    ]);
  });

  it('rejects unknown codes before issuing any permission check', async () => {
    const { service, contexts, query, request, authenticate } = harness([
      patient,
    ]);
    await authenticate();
    await contexts.authorize(request);
    await expect(
      contexts.execute(request, (scope) =>
        service.check(scope, [
          { mode: 'ANY', codes: [patient, 'invalid.code' as PermissionCode] },
        ]),
      ),
    ).rejects.toMatchObject({
      response: expect.objectContaining({
        code: 'AUTHORIZATION_CONFIGURATION_INVALID',
      }),
    });
    expect(query.mock.calls.every(([sql]) => !('text' in sql))).toBe(true);
  });

  it('requires a verified actor and a server-established hospital context before IAM', async () => {
    const { service, request, runtimeTransactionAs, authenticate } = harness([
      patient,
    ]);
    await expect(
      service.authorizeRoute(request, required),
    ).rejects.toMatchObject({ status: 401 });
    await authenticate();
    await expect(
      service.authorizeRoute(request, required),
    ).rejects.toMatchObject({ status: 403 });
    expect(runtimeTransactionAs).not.toHaveBeenCalled();
  });

  it('re-evaluates the bound requirement on each operation and rejects permission loss', async () => {
    const { service, contexts, request, effective, authenticate } = harness([
      patient,
    ]);
    await authenticate();
    await contexts.authorize(request);
    await service.authorizeRoute(request, required);
    const operation = vi.fn(async () => 'committed');
    await expect(contexts.execute(request, operation)).resolves.toBe(
      'committed',
    );
    effective.clear();
    await expect(contexts.execute(request, operation)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'PERMISSION_DENIED' }),
    });
    expect(operation).toHaveBeenCalledOnce();
  });
});
