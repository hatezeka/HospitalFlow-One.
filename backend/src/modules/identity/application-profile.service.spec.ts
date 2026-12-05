import { randomUUID } from 'node:crypto';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { SupabaseAuthGuard } from '../auth/supabase-auth.guard.js';
import type { SupabaseTokenVerifier } from '../auth/supabase-token-verifier.js';
import type { DatabaseService } from '../database/database.service.js';
import { ApplicationProfileService } from './application-profile.service.js';

describe('application profile resolution', () => {
  const subject = randomUUID();
  const profileId = randomUUID();
  const runtimeTransactionAs = vi.fn();
  const service = new ApplicationProfileService({
    runtimeTransactionAs,
  } as unknown as DatabaseService);
  const identity = Object.freeze({ id: subject, email: null });

  async function verifiedRequest() {
    const request = {
      headers: { authorization: 'Bearer provider-fixture' },
      body: { id: randomUUID(), role: 'ignored' },
    } as Request;
    const guard = new SupabaseAuthGuard(new Reflector(), {
      verify: vi.fn().mockResolvedValue(identity),
    } as unknown as SupabaseTokenVerifier);
    await guard.canActivate({
      getType: () => 'http',
      getHandler: () => () => undefined,
      getClass: () => class TestController {},
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => ({ setHeader: vi.fn() }),
      }),
    } as unknown as ExecutionContext);
    return request;
  }

  beforeEach(() => {
    runtimeTransactionAs.mockReset();
  });

  it('requires the trusted request context and ignores a supplied subject', async () => {
    await expect(
      service.resolveOwn({ body: { id: subject } } as Request),
    ).rejects.toMatchObject({
      response: { code: 'AUTH_CONTEXT_MISSING' },
    });
    expect(runtimeTransactionAs).not.toHaveBeenCalled();
  });

  it('returns only the minimal own profile with the separate internal UUID', async () => {
    const row = {
      id: profileId,
      displayName: 'Synthetic',
      status: 'ACTIVE',
    };
    runtimeTransactionAs.mockResolvedValue([row]);
    await expect(service.resolveOwn(await verifiedRequest())).resolves.toEqual({
      id: profileId,
      displayName: 'Synthetic',
      status: 'ACTIVE',
    });
    expect(runtimeTransactionAs).toHaveBeenCalledExactlyOnceWith(
      identity,
      expect.any(Function),
    );
  });

  it('denies a subject with a missing own profile', async () => {
    runtimeTransactionAs.mockResolvedValue([
      { id: null, displayName: null, status: 'MISSING' },
    ]);
    await expect(
      service.resolveOwn(await verifiedRequest()),
    ).rejects.toMatchObject({
      response: { code: 'APPLICATION_PROFILE_MISSING' },
    });
  });

  it('refuses an inconsistent mapping without returning another profile', async () => {
    runtimeTransactionAs.mockResolvedValue([
      {
        id: profileId,
        displayName: 'Different synthetic',
        status: 'CONFLICT',
      },
    ]);
    await expect(
      service.resolveOwn(await verifiedRequest()),
    ).rejects.toMatchObject({
      response: { code: 'PROFILE_MAPPING_CONFLICT' },
    });
  });

  it('returns only the safe disabled status without profile identifiers', async () => {
    runtimeTransactionAs.mockResolvedValue([
      { id: null, displayName: null, status: 'DISABLED' },
    ]);
    await expect(
      service.resolveOwn(await verifiedRequest()),
    ).rejects.toMatchObject({
      response: { statusCode: 403, code: 'APPLICATION_PROFILE_DISABLED' },
    });
  });

  it('hides underlying identity database diagnostic details', async () => {
    runtimeTransactionAs.mockRejectedValue(
      new Error('private connection data'),
    );
    const result = service.resolveOwn(await verifiedRequest());
    await expect(result).rejects.toMatchObject({
      response: { statusCode: 503, code: 'PROFILE_INFRASTRUCTURE_UNAVAILABLE' },
    });
    await expect(result).rejects.not.toThrow('private connection data');
  });
});
