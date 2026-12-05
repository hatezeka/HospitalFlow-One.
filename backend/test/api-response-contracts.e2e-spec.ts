import {
  Body,
  Get,
  Header,
  HttpCode,
  HttpException,
  Post,
  Req,
  ServiceUnavailableException,
  Logger,
} from '@nestjs/common';
import type { Request } from 'express';
import { randomUUID } from 'node:crypto';
import { request as nodeRequest } from 'node:http';
import request, { type Response } from 'supertest';
import * as z from 'zod';
import { AppConfig, validateConfig } from '../src/config/app-config.js';
import { Prisma } from '../src/generated/prisma/client.js';
import { HospitalApiController } from '../src/http/api-routes.js';
import { decimalText, uuidInput } from '../src/http/request-fields.js';
import {
  successResponse,
  utcTimestampOutput,
} from '../src/http/response-dto.js';
import { instantInput } from '../src/http/time-fields.js';
import type { VerifiedIdentity } from '../src/modules/auth/supabase-token-verifier.js';
import { RequireAllPermissions } from '../src/modules/authorization/permission-requirements.js';
import type { PermissionCode } from '../src/modules/authorization/permission-codes.generated.js';
import { DatabaseService } from '../src/modules/database/database.service.js';
import { apiTestingModule, startApiTestApp } from './support/api-http.js';
import {
  inboxProbePath,
  InboxApiProbeController,
} from './support/inbox-http.js';
import { startSyntheticAuthProvider } from './support/synthetic-auth-provider.js';

const responsePath = '/api/v1/hospitals/workflow/response-probe';
const sensitive = 'synthetic-private-content';
const itemId = 'c769a92d-67d4-4e7a-85f6-1dd8dab2eed3';
const itemSchema = z.object({
  id: uuidInput,
  timestamp: utcTimestampOutput,
  quantity: decimalText(24, 6),
  note: z.string().nullable(),
});
const createdInput = z.strictObject({
  timestamp: instantInput,
  quantity: decimalText(24, 6),
  note: z.string().nullable(),
});
const exact = '999999999999999999.123456';
const item = {
  id: itemId.toUpperCase(),
  timestamp: new Date('2026-10-25T02:30:00+02:00'),
  quantity: new Prisma.Decimal(exact).toFixed(),
  note: null,
  internal: sensitive,
};

@HospitalApiController('workflow')
class ApiResponseProbeController {
  @Get('response-probe/single')
  @RequireAllPermissions('workflow.task.read.assigned')
  single(@Req() req: Request) {
    return successResponse(req, itemSchema, item);
  }

  @Get('response-probe/collection')
  @RequireAllPermissions('workflow.task.read.assigned')
  collection(@Req() req: Request) {
    return successResponse(req, z.array(itemSchema), []);
  }

  @Post('response-probe/created')
  @Header('Location', responsePath + '/single')
  @RequireAllPermissions('workflow.task.read.assigned')
  created(
    @Req() req: Request,
    @Body({ schema: createdInput }) body: z.output<typeof createdInput>,
  ) {
    return successResponse(req, itemSchema, {
      ...item,
      timestamp: new Date(body.timestamp),
      quantity: new Prisma.Decimal(body.quantity).toFixed(),
      note: body.note,
    });
  }

  @Post('response-probe/no-content')
  @HttpCode(204)
  @RequireAllPermissions('workflow.task.read.assigned')
  noContent(): void {}

  @Get('response-probe/unexpected')
  @RequireAllPermissions('workflow.task.read.assigned')
  unexpected() {
    throw new Error(sensitive);
  }

  @Get('response-probe/untrusted-exception')
  @RequireAllPermissions('workflow.task.read.assigned')
  untrusted() {
    throw new HttpException(
      { code: 'RESOURCE_NOT_FOUND', message: sensitive, details: [sensitive] },
      403,
    );
  }

  @Get('response-probe/availability')
  @Header('Retry-After', '10')
  @RequireAllPermissions('workflow.task.read.assigned')
  availability() {
    throw new ServiceUnavailableException(sensitive);
  }
}

function assertProblem(response: Response, code: string) {
  const id: unknown = response.headers['x-request-id'];
  expect(id).toMatch(/^[a-f0-9-]{36}$/);
  expect(response.body).toEqual({
    error: expect.objectContaining({ code, message: expect.any(String) }),
    meta: { requestId: id },
  });
  expect(response.headers['cache-control']).toBe('no-store');
  expect(response.text).not.toContain(sensitive);
  expect(response.body.error).not.toHaveProperty('stack');
}

describe('Versioned response contracts at the HTTP boundary', () => {
  const subject = randomUUID();
  const site = randomUUID();
  const profile = {
    id: randomUUID(),
    status: 'ACTIVE',
    displayName: 'Synthetic profile',
  };
  const membership = { hospitalId: site, membershipId: randomUUID() };
  const mayRead = vi.fn<(code: PermissionCode) => boolean>();
  const list = vi.fn<(...params: unknown[]) => unknown[]>();
  let provider: Awaited<ReturnType<typeof startSyntheticAuthProvider>>;
  let http: Awaited<ReturnType<typeof startApiTestApp>>;

  async function query(
    statement: TemplateStringsArray | Prisma.Sql,
    ...params: unknown[]
  ) {
    const sql = 'text' in statement ? statement.text : statement.join(' ');
    if (sql.includes('own_profile_status')) return [profile];
    if (sql.includes('own_active_hospital_memberships'))
      return params[0] === site ? [membership] : [];
    if ('values' in statement && sql.includes('has_hospital_permission')) {
      const [, ...codes] = statement.values as [string, ...PermissionCode[]];
      return codes.map((code) => ({ code, granted: mayRead(code) }));
    }
    if (sql.includes('hospitalflow_communication.list_inbox'))
      return list(...params);
    throw new Error('Unexpected mock query.');
  }

  beforeAll(async () => {
    provider = await startSyntheticAuthProvider();
    const testing = await apiTestingModule(
      ApiResponseProbeController,
      InboxApiProbeController,
    )
      .overrideProvider(AppConfig)
      .useValue({
        settings: validateConfig({
          NODE_ENV: 'test',
          ...provider.config,
          TEST_DATABASE_URL:
            'postgresql://127.0.0.1/hospitalflow_p0402_http_test',
          HTTP_BODY_LIMIT_BYTES: '4096',
        }),
      })
      .overrideProvider(DatabaseService)
      .useValue({
        isReady: () => Promise.resolve(false),
        runtimeTransactionAs: (
          _identity: VerifiedIdentity,
          work: (tx: { $queryRaw: typeof query }) => Promise<unknown>,
        ) => work({ $queryRaw: query }),
      })
      .compile();
    http = await startApiTestApp(testing);
  });

  beforeEach(() => {
    mayRead.mockReset().mockReturnValue(true);
    list.mockReset().mockReturnValue([]);
  });

  afterAll(async () => {
    try {
      await http?.app.close();
    } finally {
      await provider?.close();
    }
  });

  const server = () => request(http.app.getHttpServer());
  const get = (path: string) =>
    server()
      .get(path)
      .auth(provider.token(subject), { type: 'bearer' })
      .set('X-Hospital-Id', site);
  const post = (path: string) =>
    server()
      .post(responsePath + path)
      .auth(provider.token(subject), { type: 'bearer' })
      .set('X-Hospital-Id', site);

  it('preserves correlation and protocol headers on auth, context and permission failures', async () => {
    const id = randomUUID();
    const missing = await server()
      .get(inboxProbePath)
      .set('X-Request-Id', id.toUpperCase())
      .expect(401)
      .expect('WWW-Authenticate', 'Bearer')
      .expect('X-Request-Id', id);
    assertProblem(missing, 'AUTH_CREDENTIALS_MISSING');
    assertProblem(
      await get(inboxProbePath).unset('X-Hospital-Id').expect(400),
      'HOSPITAL_CONTEXT_REQUIRED',
    );
    assertProblem(
      await get(inboxProbePath).set('X-Hospital-Id', randomUUID()).expect(403),
      'HOSPITAL_ACCESS_DENIED',
    );
    mayRead.mockReturnValue(false);
    assertProblem(await get(inboxProbePath).expect(403), 'PERMISSION_DENIED');
    expect(list).not.toHaveBeenCalled();
  });

  it('keeps the existing legacy auth and readiness error bodies with correlation in headers', async () => {
    const auth = await server()
      .get('/auth/me')
      .expect(401)
      .expect('WWW-Authenticate', 'Bearer');
    expect(auth.body).toEqual({
      statusCode: 401,
      code: 'AUTH_CREDENTIALS_MISSING',
      error: 'Unauthorized',
      message: 'Bearer token mungon.',
    });
    await server()
      .get('/health/ready')
      .expect(503, { status: 'unavailable', database: 'unavailable' });
    expect(auth.headers['x-request-id']).toMatch(/^[a-f0-9-]{36}$/);
    expect(auth.headers['cache-control']).toBe('no-store');
  });

  it('normalizes early JSON, content-type and body-size errors without echoing input', async () => {
    const id = randomUUID();
    const malformed = await post('/created')
      .set('X-Request-Id', id)
      .type('json')
      .send('{"quantity":"' + sensitive)
      .expect(400)
      .expect('X-Request-Id', id);
    assertProblem(malformed, 'REQUEST_BODY_INVALID');
    assertProblem(
      await post('/created')
        .send({ note: 'a'.repeat(4100) })
        .expect(413),
      'REQUEST_BODY_TOO_LARGE',
    );
    assertProblem(
      await post('/created').type('text').send(sensitive).expect(415),
      'REQUEST_CONTENT_UNSUPPORTED',
    );
    assertProblem(
      await get('/api/v1/absent?hidden=' + sensitive).expect(404),
      'RESOURCE_NOT_FOUND',
    );
    const outsideApi = await server()
      .get('/missing/' + sensitive)
      .expect(404);
    expect(outsideApi.body).toMatchObject({
      statusCode: 404,
      code: 'RESOURCE_NOT_FOUND',
    });
    expect(outsideApi.text).not.toContain(sensitive);
    expect(outsideApi.headers['x-request-id']).toMatch(/^[a-f0-9-]{36}$/);
  });

  it('returns deterministic schema-owned paths without submitted field names or values', async () => {
    const rejected = await post('/created')
      .send({
        timestamp: sensitive,
        quantity: sensitive,
        note: null,
        [sensitive]: true,
      })
      .expect(400);
    assertProblem(rejected, 'REQUEST_VALIDATION_FAILED');
    expect(rejected.body.error.details).toEqual([
      { path: 'body', code: 'INVALID_FIELD' },
      { path: 'body.quantity', code: 'INVALID_FIELD' },
      { path: 'body.timestamp', code: 'INVALID_FIELD' },
    ]);
  });

  it('sanitizes unexpected service failures and logs only correlated diagnostic fields', async () => {
    const diagnostics = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    try {
      const failed = await get(responsePath + '/unexpected').expect(500);
      assertProblem(failed, 'INTERNAL_ERROR');
      expect(diagnostics).toHaveBeenCalledExactlyOnceWith({
        requestId: failed.headers['x-request-id'],
        code: 'INTERNAL_ERROR',
        statusCode: 500,
      });
      assertProblem(
        await get(responsePath + '/untrusted-exception').expect(403),
        'PERMISSION_DENIED',
      );
    } finally {
      diagnostics.mockRestore();
    }
  });

  it('keeps applicable headers on a service rejection', async () => {
    const result = await get(responsePath + '/availability')
      .expect(503)
      .expect('Retry-After', '10');
    assertProblem(result, 'HTTP_SERVICE_FAILURE');
  });

  it('generates insulated identifiers for parallel successful and failed calls', async () => {
    const ids = await Promise.all(
      Array.from({ length: 10 }, async (_, index) => {
        const result = await get(
          responsePath + (index % 2 ? '/single' : '/untrusted-exception'),
        )
          .set('X-Request-Id', 'invalid:' + sensitive)
          .expect(index % 2 ? 200 : 403);
        expect(result.body.meta.requestId).toBe(result.headers['x-request-id']);
        expect(result.body.meta.requestId).not.toContain(sensitive);
        return result.body.meta.requestId;
      }),
    );
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('replaces ambiguous duplicate correlation headers before guards', async () => {
    const submitted = randomUUID();
    const origin = await http.app.getUrl();
    const result = await new Promise<{
      id: string | string[] | undefined;
      status?: number;
    }>((resolve, reject) => {
      const duplicate = nodeRequest(
        new URL(inboxProbePath, origin),
        {
          headers: { 'X-Request-Id': [submitted, submitted] },
        },
        (response) => {
          response.resume();
          resolve({
            id: response.headers['x-request-id'],
            status: response.statusCode,
          });
        },
      );
      duplicate.once('error', reject);
      duplicate.end();
    });
    expect(result.status).toBe(401);
    expect(result.id).toMatch(/^[a-f0-9-]{36}$/);
    expect(result.id).not.toBe(submitted);
  });

  it('projects a single resource and a created resource with UTC and exact decimal text', async () => {
    const id = randomUUID();
    const expected = {
      id: itemId,
      timestamp: '2026-10-25T00:30:00.000Z',
      quantity: exact,
      note: null,
    };
    await get(responsePath + '/single')
      .set('X-Request-Id', id)
      .expect(200, { data: expected, meta: { requestId: id } });
    await post('/created')
      .set('X-Request-Id', id)
      .send({
        timestamp: '2026-10-25T02:30:00+02:00',
        quantity: exact,
        note: null,
      })
      .expect(201, { data: expected, meta: { requestId: id } })
      .expect('Location', responsePath + '/single');
    await get(responsePath + '/collection')
      .set('X-Request-Id', id)
      .expect(200, { data: [], meta: { requestId: id } });
    const empty = await post('/no-content')
      .set('X-Request-Id', id)
      .expect(204)
      .expect('X-Request-Id', id);
    expect(empty.text).toBe('');
    expect(empty.headers['content-type']).toBeUndefined();
  });

  it('binds only fixed typed filters and a bounded lookahead to the approved inbox function', async () => {
    const result = await get(
      inboxProbePath + '?category=CLINICAL&priority=HIGH&includeArchived=true',
    ).expect(200);
    expect(result.body).toEqual({
      data: [],
      meta: {
        requestId: result.headers['x-request-id'],
        pagination: { limit: 20, hasMore: false, nextCursor: null },
      },
    });
    expect(list).toHaveBeenCalledExactlyOnceWith(
      site,
      'CLINICAL',
      'HIGH',
      true,
      null,
      null,
      21,
    );
    await get(inboxProbePath + '?limit=99').expect(200);
    expect(list).toHaveBeenLastCalledWith(
      site,
      null,
      null,
      false,
      null,
      null,
      100,
    );
  });

  it.each([
    'limit=100',
    'limit=0',
    'limit=1&limit=1',
    'sort=category',
    'direction=asc',
    'sort=createdAt&sort=category',
    'category=OTHER',
    'priority%5Bin%5D=HIGH',
    'includeArchived=1',
    'afterId=' + itemId,
    'cursor=' + 'x'.repeat(301),
  ])(
    'rejects unsupported pagination input without executing the domain list (%s)',
    async (query) => {
      assertProblem(
        await get(inboxProbePath + '?' + query).expect(400),
        'REQUEST_VALIDATION_FAILED',
      );
      expect(list).not.toHaveBeenCalled();
    },
  );

  it('marks safe retryable conflicts and masks database and constraint diagnostics', async () => {
    list.mockImplementationOnce(() => {
      throw Object.assign(new Error(sensitive), { code: '40P01' });
    });
    const deadlock = await get(inboxProbePath).expect(409);
    assertProblem(deadlock, 'HOSPITAL_TRANSACTION_CONFLICT');
    expect(deadlock.body.error.retryable).toBe(true);

    list.mockImplementationOnce(() => {
      throw Object.assign(new Error(sensitive), { code: 'P2003' });
    });
    assertProblem(
      await get(inboxProbePath).expect(500),
      'HOSPITAL_TRANSACTION_FAILED',
    );

    list.mockImplementationOnce(() => {
      throw Object.assign(new Error(sensitive), { code: '08006' });
    });
    assertProblem(
      await get(inboxProbePath).expect(503),
      'HOSPITAL_CONTEXT_UNAVAILABLE',
    );

    list.mockImplementationOnce(() => {
      throw Object.assign(new Error(sensitive), { code: '42501' });
    });
    assertProblem(await get(inboxProbePath).expect(404), 'RESOURCE_NOT_FOUND');
  });
});
