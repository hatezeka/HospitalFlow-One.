import {
  ServiceUnavailableException,
  UnauthorizedException,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { validateConfig } from '../../config/app-config.js';
import { PUBLIC_ROUTE } from './public-route.js';
import {
  requireVerifiedIdentity,
  SupabaseAuthGuard,
} from './supabase-auth.guard.js';
import { SupabaseTokenVerifier } from './supabase-token-verifier.js';

const { getUser } = vi.hoisted(() => ({ getUser: vi.fn() }));
vi.mock('@supabase/supabase-js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@supabase/supabase-js')>()),
  AuthClient: class {
    readonly getUser = getUser;
  },
}));

describe('SupabaseAuthGuard', () => {
  const settings = validateConfig({
    NODE_ENV: 'test',
    SUPABASE_URL: 'http://127.0.0.1:54321',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_mock',
    TEST_DATABASE_URL: 'postgresql://127.0.0.1/hospitalflow_test',
  });
  const issuer = 'http://127.0.0.1:54321/auth/v1';
  const id = '21aaf88a-11c9-44b0-9ac1-ee5ec26bb994';
  const guard = new SupabaseAuthGuard(
    new Reflector(),
    new SupabaseTokenVerifier({ settings }),
  );

  function tokenCredentials(exp = Math.floor(Date.now() / 1000) + 60) {
    const header = Buffer.from(JSON.stringify({ alg: 'HS256' })).toString(
      'base64url',
    );
    const claims = Buffer.from(
      JSON.stringify({
        sub: id,
        iss: issuer,
        aud: 'authenticated',
        exp,
      }),
    ).toString('base64url');
    const token = [
      header,
      claims,
      Buffer.from('fixture').toString('base64url'),
    ].join('.');
    return { token, exp, header: 'Bearer ' + token };
  }

  function request(authorization?: string, isPublic = false) {
    const req = { headers: { authorization } } as Request;
    const setHeader = vi.fn();
    const handler = () => undefined;
    if (isPublic) Reflect.defineMetadata(PUBLIC_ROUTE, true, handler);
    const context = {
      getType: () => 'http',
      getHandler: () => handler,
      getClass: () => class TestController {},
      switchToHttp: () => ({
        getRequest: () => req,
        getResponse: () => ({ setHeader }),
      }),
    } as unknown as ExecutionContext;
    return { req, context, setHeader };
  }

  beforeEach(() => {
    getUser.mockReset();
  });

  it.each([undefined, 'Basic mock-token', 'Bearer first second'])(
    'rejects missing or malformed authorization (%s)',
    async (authorization) => {
      const { context, setHeader } = request(authorization);
      await expect(guard.canActivate(context)).rejects.toThrow(
        UnauthorizedException,
      );
      expect(getUser).not.toHaveBeenCalled();
      expect(setHeader).toHaveBeenCalledWith('WWW-Authenticate', 'Bearer');
    },
  );

  it('rejects an invalid token', async () => {
    getUser.mockResolvedValue({ error: { status: 401 }, data: { user: null } });
    await expect(
      guard.canActivate(request(tokenCredentials().header).context),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('attaches only trusted fields as an immutable identity', async () => {
    getUser.mockResolvedValue({
      error: null,
      data: { user: { id, role: 'ignored', other: true } },
    });
    const credentials = tokenCredentials();
    const { req, context } = request(credentials.header);
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(getUser).toHaveBeenCalledExactlyOnceWith(credentials.token);
    const identity = requireVerifiedIdentity(req);
    expect(Object.isFrozen(identity)).toBe(true);
    expect(identity).toEqual({
      id,
      email: null,
      provider: 'supabase',
      issuer,
      audience: 'authenticated',
      expiresAt: credentials.exp,
    });
  });

  it('returns a safe 503 if the provider rejects the call', async () => {
    getUser.mockRejectedValue(new Error('private upstream detail'));
    const result = guard.canActivate(
      request(tokenCredentials().header).context,
    );
    await expect(result).rejects.toThrow(ServiceUnavailableException);
    await expect(result).rejects.toMatchObject({
      message: 'Verifikimi i autentikimit nuk eshte i disponueshem.',
      response: { code: 'AUTH_VERIFICATION_FAILED' },
    });
  });

  it('returns a 503 for an upstream server error returned by the SDK', async () => {
    getUser.mockResolvedValue({ error: { status: 502 }, data: { user: null } });
    await expect(
      guard.canActivate(request(tokenCredentials().header).context),
    ).rejects.toThrow(ServiceUnavailableException);
  });

  it('fails closed with a client-shaped request identity and no guard context', () => {
    const { req } = request();
    Object.assign(req, { authenticatedUser: { id, email: null } });
    expect(() => requireVerifiedIdentity(req)).toThrow(UnauthorizedException);
  });

  it('skips explicit public routes without minting an identity', async () => {
    const { req, context } = request('invalid credentials', true);
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(getUser).not.toHaveBeenCalled();
    expect(() => requireVerifiedIdentity(req)).toThrow(UnauthorizedException);
  });

  it('fails closed outside an HTTP context', async () => {
    const context = { getType: () => 'rpc' } as unknown as ExecutionContext;
    await expect(guard.canActivate(context)).rejects.toThrow(
      UnauthorizedException,
    );
    expect(getUser).not.toHaveBeenCalled();
  });

  it('rejects a token that expires during verification', async () => {
    const time = vi.spyOn(Date, 'now');
    const start = Date.now();
    const credentials = tokenCredentials(Math.floor(start / 1000) + 2);
    getUser.mockImplementationOnce(() => {
      time.mockReturnValue(start + 3_000);
      return Promise.resolve({ error: null, data: { user: { id } } });
    });
    try {
      const { req, context } = request(credentials.header);
      await expect(guard.canActivate(context)).rejects.toMatchObject({
        response: { code: 'AUTH_TOKEN_EXPIRED' },
      });
      expect(() => requireVerifiedIdentity(req)).toThrow(UnauthorizedException);
    } finally {
      time.mockRestore();
    }
  });
});
