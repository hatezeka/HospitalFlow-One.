import { randomBytes, randomUUID } from 'node:crypto';
import {
  createServer,
  request as httpRequest,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { Controller, Post, Req, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Request } from 'express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import {
  ROUTE_AUTHORIZATION_CONTRACTS,
  defineRouteAuthorization,
  routeAuthorizationContracts,
} from '../src/modules/authorization/route-authorization.js';
import { AppConfig, validateConfig } from '../src/config/app-config.js';
import { requireVerifiedIdentity } from '../src/modules/auth/supabase-auth.guard.js';
import {
  signSyntheticAccessToken,
  syntheticAuthJson as json,
  syntheticUserEndpoint,
} from './support/synthetic-auth-provider.js';

const loopback = '127.0.0.1';
const probePath = '/test-auth-boundary';
const subjectA = randomUUID();
const subjectB = randomUUID();
const testEmail = 'synthetic@example.test';
const providerDetail = 'private synthetic provider diagnostic';

let protectedCalls = 0;

@Controller('test-auth-boundary')
class ProtectedProbeController {
  @Post()
  run(@Req() req: Request) {
    protectedCalls++;
    const identity = requireVerifiedIdentity(req);
    return {
      id: identity.id,
      provider: identity.provider,
      immutable: Object.isFrozen(identity),
      fields: Object.keys(identity).sort(),
    };
  }
}

describe('Trusted authentication over HTTP', () => {
  const apiKey = 'sb_publishable_' + randomBytes(12).toString('hex');
  let issuer: string;
  let signingKey: Buffer;
  let providerCalls = 0;
  let providerReply: (req: IncomingMessage, res: ServerResponse) => void;
  let app: INestApplication<App>;
  const provider = createServer((req, res) => {
    providerCalls++;
    providerReply(req, res);
  });

  function token(
    claims: Record<string, unknown> = {},
    key = signingKey,
    alg = 'HS256',
  ): string {
    return signSyntheticAccessToken(issuer, subjectA, key, claims, alg);
  }

  function userEndpoint(req: IncomingMessage, res: ServerResponse) {
    syntheticUserEndpoint(
      req,
      res,
      apiKey,
      signingKey,
      (subject) => (subject === subjectA ? testEmail : undefined),
      providerDetail,
    );
  }

  function protectedRoute(accessToken?: string) {
    const req = request(app.getHttpServer()).post(probePath);
    return accessToken === undefined
      ? req
      : req.set('Authorization', 'Bearer ' + accessToken);
  }

  beforeAll(async () => {
    await new Promise<void>((resolve) => provider.listen(0, loopback, resolve));
    const address = provider.address();
    if (!address || typeof address === 'string') {
      throw new Error('Test provider could not bind to loopback.');
    }
    const origin = 'http://' + loopback + ':' + address.port;
    issuer = origin + '/auth/v1';
    const settings = validateConfig({
      NODE_ENV: 'test',
      SUPABASE_URL: origin,
      SUPABASE_PUBLISHABLE_KEY: apiKey,
      SUPABASE_AUTH_TIMEOUT_MS: '500',
      TEST_DATABASE_URL: 'postgresql://127.0.0.1/hospitalflow_auth_test',
    });
    const module = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ProtectedProbeController],
    })
      .overrideProvider(ROUTE_AUTHORIZATION_CONTRACTS)
      .useValue([
        ...routeAuthorizationContracts,
        defineRouteAuthorization(
          ProtectedProbeController,
          'run',
          'authenticated',
        ),
      ])
      .overrideProvider(AppConfig)
      .useValue({ settings })
      .compile();
    app = module.createNestApplication({ logger: false });
    await app.listen(0, loopback);
  });

  afterAll(async () => {
    try {
      await app?.close();
    } finally {
      provider.closeAllConnections();
      await new Promise<void>((resolve, reject) => {
        provider.close((error) => (error ? reject(error) : resolve()));
      });
    }
  });

  beforeEach(() => {
    protectedCalls = 0;
    providerCalls = 0;
    signingKey = randomBytes(32);
    providerReply = userEndpoint;
  });

  it('preserves the /auth/me projection and prevents caching', async () => {
    const tokenForA = token();
    await request(app.getHttpServer())
      .get('/auth/me')
      .query({ userId: subjectB })
      .set('X-User-Id', subjectB)
      .set('Authorization', 'bEaReR  ' + tokenForA)
      .expect('Cache-Control', 'no-store')
      .expect(200, { user: { id: subjectA, email: testEmail } });
    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', 'Bearer ' + token({ sub: subjectB }))
      .expect(200, { user: { id: subjectB, email: null } });
    expect(providerCalls).toBe(2);
  });

  it('allows explicitly public endpoints during an Auth outage', async () => {
    providerReply = (_req, res) => json(res, 503, {});
    await request(app.getHttpServer())
      .get('/')
      .set('Authorization', 'Bearer ' + token())
      .expect(200, 'Hello World!');
    await request(app.getHttpServer()).get('/health').expect(200);
    expect(providerCalls).toBe(0);
  });

  it('protects routes by default and ignores body, cookie and URL credentials', async () => {
    await protectedRoute()
      .query({ access_token: 'ignored-query-credential' })
      .set('Cookie', 'access_token=' + token())
      .send({
        id: subjectA,
        role: 'admin',
        authenticatedUser: { id: subjectA },
      })
      .expect('WWW-Authenticate', 'Bearer')
      .expect(401, {
        statusCode: 401,
        error: 'Unauthorized',
        code: 'AUTH_CREDENTIALS_MISSING',
        message: 'Bearer token mungon.',
      });
    await request(app.getHttpServer()).get('/auth/me').expect(401);
    expect(providerCalls).toBe(0);
    expect(protectedCalls).toBe(0);
  });

  it.each([
    'Basic fixture',
    'Bearer',
    'Bearer first second',
    'Bearer first,Bearer second',
  ])(
    'rejects malformed Authorization fields before calling the provider %#',
    async (header) => {
      const res = await protectedRoute()
        .set('Authorization', header)
        .expect(401);
      expect(res.body.code).toBe('AUTH_CREDENTIALS_MALFORMED');
      expect(providerCalls).toBe(0);
      expect(protectedCalls).toBe(0);
    },
  );

  it('rejects two actual Authorization fields on the wire', async () => {
    const target = new URL(probePath, await app.getUrl());
    const values = ['Bearer ' + token(), 'Bearer ' + token({ sub: subjectB })];
    const response = await new Promise<{ status?: number; code: unknown }>(
      (resolve, reject) => {
        const incoming = httpRequest(
          target,
          {
            method: 'POST',
            headers: { Authorization: values },
          },
          (res) => {
            res.setEncoding('utf8');
            let body = '';
            res.on('data', (chunk: string) => {
              body += chunk;
            });
            res.once('error', reject);
            res.once('end', () => {
              try {
                resolve({
                  status: res.statusCode,
                  code: JSON.parse(body).code as unknown,
                });
              } catch {
                reject(
                  new Error(
                    'The server did not return a structured auth error.',
                  ),
                );
              }
            });
          },
        );
        incoming.once('error', reject);
        incoming.end();
      },
    );
    expect(response).toEqual({
      status: 401,
      code: 'AUTH_CREDENTIALS_MALFORMED',
    });
    expect(providerCalls).toBe(0);
    expect(protectedCalls).toBe(0);
  });

  it('rejects an invalid signature using the actual SDK HTTP request', async () => {
    const badToken = token({}, randomBytes(32));
    const res = await protectedRoute(badToken).expect(401);
    expect(res.body.code).toBe('AUTH_TOKEN_INVALID');
    expect(
      res.text.includes(badToken) || res.text.includes(providerDetail),
    ).toBe(false);
    expect(providerCalls).toBe(1);
    expect(protectedCalls).toBe(0);
  });

  it.each([
    ['expired', { exp: 2, iat: 1 }, 'AUTH_TOKEN_EXPIRED'],
    [
      'not active',
      { nbf: 9_999_999_000, exp: 9_999_999_100 },
      'AUTH_TOKEN_NOT_YET_VALID',
    ],
    [
      'issuer',
      { iss: 'https://other.invalid/auth/v1' },
      'AUTH_TOKEN_UNTRUSTED',
    ],
    ['audience', { aud: 'other-audience' }, 'AUTH_TOKEN_UNTRUSTED'],
    ['subject', { sub: 'not-a-uuid' }, 'AUTH_TOKEN_INVALID'],
  ] as const)(
    'rejects an unacceptable %s claim',
    async (_kind, claims, code) => {
      const res = await protectedRoute(token(claims)).expect(401);
      expect(res.body.code).toBe(code);
      expect(providerCalls).toBe(0);
      expect(protectedCalls).toBe(0);
    },
  );

  it('rejects invalid tokens on /auth/me with the same error contract', async () => {
    const res = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', 'Bearer ' + token({ exp: 2, iat: 1 }))
      .expect(401);
    expect(res.body.code).toBe('AUTH_TOKEN_EXPIRED');
  });

  it.each([429, 502])(
    'handles provider HTTP %d without exposing its diagnostic',
    async (status) => {
      providerReply = (_req, res) => json(res, status, { msg: providerDetail });
      await protectedRoute(token()).expect(503, {
        statusCode: 503,
        error: 'Service Unavailable',
        code: 'AUTH_PROVIDER_UNAVAILABLE',
        message: 'Verifikimi i autentikimit nuk eshte i disponueshem.',
      });
      expect(providerCalls).toBe(1);
      expect(protectedCalls).toBe(0);
    },
  );

  it.each([
    { status: 400, code: 'session_not_found' },
    { status: 403, code: 'user_banned' },
  ])(
    'revalidates after the provider returns $code',
    async ({ status, code }) => {
      const accessToken = token();
      await protectedRoute(accessToken).expect(201);

      providerReply = (_req, res) =>
        json(res, status, { error_code: code, msg: providerDetail });
      const response = await protectedRoute(accessToken).expect(401);
      expect(response.body.code).toBe('AUTH_TOKEN_INVALID');
      expect(response.text.includes(providerDetail)).toBe(false);
      expect(providerCalls).toBe(2);
      expect(protectedCalls).toBe(1);
    },
  );

  it('fails closed when the transport fails', async () => {
    providerReply = (req) => req.socket.destroy();
    const res = await protectedRoute(token()).expect(503);
    expect(res.body.code).toBe('AUTH_PROVIDER_UNAVAILABLE');
    expect(protectedCalls).toBe(0);
  });

  it.each([false, true])(
    'bounds stalled upstream responses (headers sent = %s)',
    async (sendHeaders) => {
      providerReply = (_req, res) => {
        if (sendHeaders) {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.write('{"id":');
        }
      };
      const res = await protectedRoute(token()).timeout(2_000).expect(503);
      expect(res.body.code).toBe('AUTH_PROVIDER_TIMEOUT');
      expect(providerCalls).toBe(1);
      expect(protectedCalls).toBe(0);
    },
  );

  it.each([
    { id: subjectB, email: testEmail },
    { id: subjectA, email: { sensitive: true } },
    {},
  ])('rejects a malformed or inconsistent user projection %#', async (body) => {
    providerReply = (_req, res) => json(res, 200, body);
    const res = await protectedRoute(token()).expect(503);
    expect(res.body.code).toBe('AUTH_PROVIDER_INVALID_RESPONSE');
    expect(protectedCalls).toBe(0);
  });

  it('refuses redirects without forwarding credentials to the new target', async () => {
    providerReply = (_req, res) => {
      res.writeHead(302, { location: '/redirected' });
      res.end();
    };
    const res = await protectedRoute(token()).expect(503);
    expect(res.body.code).toBe('AUTH_PROVIDER_UNAVAILABLE');
    expect(providerCalls).toBe(1);
    expect(protectedCalls).toBe(0);
  });

  it('keeps protected requests separate and ignores client or provider role claims', async () => {
    const claim = {
      sub: subjectB,
      role: 'hospitalflow_notification_worker',
      hospitalId: 'claimed',
    };
    const [a, b] = await Promise.all([
      protectedRoute(token({ role: 'service_role', hospitalId: 'claimed' }))
        .set('X-User-Id', subjectB)
        .set('X-Role', 'hospitalflow_identity_sync')
        .set('X-Hospital-Id', 'claimed')
        .query({ userId: subjectB })
        .send({ authenticatedUser: { id: subjectB }, ...claim })
        .expect(201),
      protectedRoute(token({ sub: subjectB }))
        .send({ id: subjectA, role: 'admin' })
        .expect(201),
    ]);
    const fields = [
      'audience',
      'email',
      'expiresAt',
      'id',
      'issuer',
      'provider',
    ];
    expect(a.body).toEqual({
      id: subjectA,
      provider: 'supabase',
      immutable: true,
      fields,
    });
    expect(b.body).toEqual({
      id: subjectB,
      provider: 'supabase',
      immutable: true,
      fields,
    });
    await protectedRoute().expect(401);
    expect(protectedCalls).toBe(2);
    expect(providerCalls).toBe(2);
  });

  it('follows the synthetic provider signing key change without caching prior identity', async () => {
    const oldToken = token();
    await protectedRoute(oldToken).expect(201);
    signingKey = randomBytes(32);
    await protectedRoute(oldToken).expect(401);
    await protectedRoute(token()).expect(201);
    expect(providerCalls).toBe(3);
    expect(protectedCalls).toBe(2);
  });

  it('marks credential and upstream failures on authenticated routes as no-store', async () => {
    const missing = await request(app.getHttpServer())
      .get('/auth/me')
      .expect(401);
    providerReply = (_req, res) => json(res, 503, { msg: providerDetail });
    const unavailable = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', 'Bearer ' + token())
      .expect(503);
    expect(missing.headers['cache-control']).toBe('no-store');
    expect(unavailable.headers['cache-control']).toBe('no-store');
    expect(unavailable.text).not.toContain(providerDetail);
  });
});
