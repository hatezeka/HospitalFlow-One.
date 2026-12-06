import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { AppConfig, validateConfig } from '../src/config/app-config.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import { buildOpenApiDocument } from '../src/http/openapi-document.js';
import { DatabaseService } from '../src/modules/database/database.service.js';
import { workflowPath } from '../src/modules/workflow/workflow-contracts.js';
import { createResponseValidator } from '../scripts/openapi-validation.mjs';
import { startApiTestApp } from './support/api-http.js';
import { startSyntheticAuthProvider } from './support/synthetic-auth-provider.js';

const subject = randomUUID();
const hospitalId = randomUUID();
const membershipId = randomUUID();
const profileId = randomUUID();
const requestId = randomUUID();
const roomId = randomUUID();
const key = randomUUID();
const requestIdHeader = randomUUID();
const taskId = randomUUID();
const addedReads = [
  '/tasks/:taskId/verifications',
  '/verifications/:verificationId',
  '/tasks/:taskId/dependencies',
  '/tasks/:taskId/escalations',
  '/escalations/:escalationId',
];
const obligationContracts = [
  {
    name: 'verification approval',
    path: '/tasks/' + taskId + '/verification/approve',
    permission: 'workflow.task.verify',
    routine: 'verify_task',
    input: { version: 2 },
    params: [hospitalId, taskId, true, 2, key],
    identity: 'verificationId',
  },
  {
    name: 'verification rejection',
    path: '/tasks/' + taskId + '/verification/reject',
    permission: 'workflow.task.verify',
    routine: 'verify_task',
    input: { version: 2 },
    params: [hospitalId, taskId, false, 2, key],
    identity: 'verificationId',
  },
  {
    name: 'dependency creation',
    path: '/tasks/' + taskId + '/dependencies',
    permission: 'workflow.task.dependency.manage',
    routine: 'add_dependency',
    input: { version: 2, predecessorId: roomId.toUpperCase(), kind: 'FINISH_TO_START' },
    params: [hospitalId, taskId, roomId, 'FINISH_TO_START', 2, key],
    identity: 'dependencyId',
  },
  {
    name: 'escalation creation',
    path: '/tasks/' + taskId + '/escalations',
    permission: 'workflow.task.escalate',
    routine: 'escalate_task',
    input: { version: 2, destinationDepartmentId: roomId, reason: 'BLOCKED' },
    params: [hospitalId, taskId, roomId, 'BLOCKED', 2, key],
    identity: 'escalationId',
  },
  {
    name: 'escalation resolution',
    path: '/escalations/' + roomId + '/resolve',
    permission: 'workflow.task.escalation.resolve',
    routine: 'resolve_escalation',
    input: { version: 2 },
    params: [hospitalId, roomId, 2, key],
    identity: 'escalationId',
  },
] as const;

describe('Production Workflow controllers through the normal NestJS bootstrap', () => {
  let app: Awaited<ReturnType<typeof startApiTestApp>>;
  let provider: Awaited<ReturnType<typeof startSyntheticAuthProvider>>;
  const granted = new Set<string>();
  const mutations =
    vi.fn<(name: string, ...values: unknown[]) => Record<string, unknown>[]>();
  const hospital = { hospitalId, membershipId };
  const profile = {
    id: profileId,
    displayName: 'Synthetic Workflow profile',
    status: 'ACTIVE',
  };

  async function query(
    statement: TemplateStringsArray | Prisma.Sql,
    ...params: unknown[]
  ) {
    const sql = 'text' in statement ? statement.text : statement.join(' ');
    if (sql.includes('own_profile_status')) return [profile];
    if (sql.includes('own_active_hospital_memberships')) {
      return params[0] === hospitalId ? [hospital] : [];
    }
    if ('values' in statement && sql.includes('has_hospital_permission')) {
      const [, ...codes] = statement.values as [string, ...string[]];
      return codes.map((code) => ({ code, granted: granted.has(code) }));
    }
    return mutations(sql, ...params);
  }

  const target = workflowPath + '/requests';
  const http = () => request(app.app.getHttpServer());
  const signed = () =>
    http()
      .post(target)
      .auth(provider.token(subject), { type: 'bearer' })
      .set('X-Hospital-Id', hospitalId)
      .set('X-Request-Id', requestIdHeader);

  beforeAll(async () => {
    provider = await startSyntheticAuthProvider();
    const testing = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AppConfig)
      .useValue({
        settings: validateConfig({
          NODE_ENV: 'test',
          ...provider.config,
          TEST_DATABASE_URL: 'postgresql://127.0.0.1/workflow_api_test',
        }),
      })
      .overrideProvider(DatabaseService)
      .useValue({
        runtimeTransactionAs: (
          _identity: unknown,
          work: (tx: { $queryRaw: typeof query }) => unknown,
        ) => work({ $queryRaw: query }),
      })
      .compile();
    app = await startApiTestApp(testing);
  });

  beforeEach(() => {
    granted.clear();
    granted.add('workflow.request.create');
    mutations.mockReset().mockReturnValue([{ requestId }]);
  });

  afterAll(async () => {
    try {
      await app?.app.close();
    } finally {
      await provider?.close();
    }
  });

  it('has 19 new permission-protected operations with consistent OpenAPI security metadata', () => {
    const routes = app.routes.filter((route) =>
      route.path.startsWith(workflowPath + '/'),
    );
    const document = buildOpenApiDocument(app.app);
    const newPaths = new Set([
      ...obligationContracts.map(({ path }) =>
        workflowPath + path.replace(taskId, ':taskId').replace(roomId, ':escalationId'),
      ),
      workflowPath + '/verifications/pending',
    ]);
    const historyPaths = new Set(addedReads.map((path) => workflowPath + path));
    const isHistoryRead = ({ method, path }: { method: string; path: string }) =>
      method === 'GET' && historyPaths.has(path);
    const previousWorkflow = routes.filter((route) => !newPaths.has(route.path) && !isHistoryRead(route));
    expect(previousWorkflow).toHaveLength(19);
    expect(previousWorkflow.filter(({ method }) => method === 'GET')).toHaveLength(7);
    const workflowAndCore = [
      ...routes,
      ...app.routes.filter((route) => !route.path.startsWith('/api/v1/')),
    ];
    expect(workflowAndCore.filter((route) => !isHistoryRead(route))).toHaveLength(34);
    expect(workflowAndCore).toHaveLength(39);
    expect(routes.filter(isHistoryRead)).toHaveLength(5);
    expect(routes.filter((route) => newPaths.has(route.path) && !isHistoryRead(route))).toHaveLength(6);
    for (const route of routes) {
      const path = route.path.replace(/:([a-zA-Z]\w*)/g, '{$1}');
      const operation = document.paths[path][route.method.toLowerCase()];
      expect(route.boundary).toBe('permission-protected');
      expect(route.requirements.length).toBeGreaterThan(0);
      expect(operation.security).toEqual([{ BearerAuth: [] }]);
      expect(operation['x-authorization'].requirements).toEqual(
        route.requirements,
      );
      expect(operation.parameters).toContainEqual({
        $ref: '#/components/parameters/HospitalSelection',
      });
      if (route.method === 'POST') {
        expect(operation.parameters).toContainEqual({
          $ref: '#/components/parameters/IdempotencyKey',
        });
        expect(operation.requestBody?.required).toBe(true);
      }
    }
  });

  it('delegates an authorized creation with normalized input and returns the documented 201 Location', async () => {
    const result = await signed()
      .set('Idempotency-Key', key.toUpperCase())
      .send({ category: 'CLEANING', roomId: roomId.toUpperCase() })
      .expect(201)
      .expect('Location', target + '/' + requestId)
      .expect('X-Request-Id', requestIdHeader)
      .expect('Cache-Control', 'no-store');
    expect(mutations).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('hospitalflow_workflow.create_request'),
      hospitalId,
      'CLEANING',
      null,
      null,
      roomId,
      key,
    );
    const validate = createResponseValidator(buildOpenApiDocument(app.app));
    validate({
      method: 'POST',
      path: target,
      status: result.status,
      headers: result.headers,
      body: result.body,
    });
  });

  it('checks bearer, hospital and effective permissions before command delegation', async () => {
    const body = { category: 'CLEANING', roomId };
    await http().post(target).send(body).expect(401);
    await signed().unset('X-Hospital-Id').send(body).expect(400);
    granted.clear();
    await signed().set('X-Role', 'HOSPITAL_ADMIN').send(body).expect(403);
    expect(mutations).not.toHaveBeenCalled();
  });

  it('rejects missing or invalid idempotency keys and protected fields without SQL mutation', async () => {
    const body = { category: 'CLEANING', roomId };
    await signed()
      .send(body)
      .expect(400)
      .expect(({ body }) => {
        expect(body.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
      });
    await signed()
      .set('Idempotency-Key', '00000000-0000-0000-0000-000000000000')
      .send(body)
      .expect(400)
      .expect(({ body }) => {
        expect(body.error.code).toBe('IDEMPOTENCY_KEY_INVALID');
      });
    await signed()
      .set('Idempotency-Key', key)
      .send({ ...body, membershipId, status: 'OPEN' })
      .expect(400)
      .expect(({ body }) => {
        expect(body.error.code).toBe('REQUEST_VALIDATION_FAILED');
        expect(body.meta.requestId).toBe(requestIdHeader);
      });
    expect(mutations).not.toHaveBeenCalled();
  });

  it('rejects dedicated-domain codes before they can reach the Workflow creation routine', async () => {
    for (const category of [
      'HYGIENE_CLEANING',
      'INTERNAL_TRANSPORT',
      'EQUIPMENT_MAINTENANCE',
      'LABORATORY_ORDER',
      'RADIOLOGY_REQUEST',
      'PHARMACY_REQUEST',
      'NUTRITION_REQUEST',
    ]) {
      await signed()
        .set('Idempotency-Key', key)
        .send({ category, roomId })
        .expect(400)
        .expect(({ body }) => {
          expect(body.error.code).toBe('REQUEST_VALIDATION_FAILED');
        });
    }
    expect(mutations).not.toHaveBeenCalled();
  });

  it.each(obligationContracts)(
    'binds the $name command to its authority, validated DTO and documented response',
    async ({ path, permission, routine, input, params, identity }) => {
      const call = () =>
        http().post(workflowPath + path)
          .auth(provider.token(subject), { type: 'bearer' })
          .set('X-Hospital-Id', hospitalId)
          .set('X-Request-Id', requestIdHeader)
          .set('Idempotency-Key', key.toUpperCase());
      await call().send(input).expect(403);
      granted.add(permission);
      await call().unset('Idempotency-Key').send(input).expect(400);
      await call().send({ ...input, actorId: subject }).expect(400);
      await call().send({ ...input, version: '2' }).expect(400);
      expect(mutations).not.toHaveBeenCalled();
      mutations.mockReturnValue([{ [identity]: requestId }]);
      const response = await call().send(input).expect(200)
        .expect('X-Request-Id', requestIdHeader)
        .expect('Cache-Control', 'no-store');
      expect(mutations).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining('hospitalflow_workflow.' + routine),
        ...params,
      );
      expect(response.body.data).toEqual({ [identity]: requestId });
      createResponseValidator(buildOpenApiDocument(app.app))({
        method: 'POST',
        path: workflowPath + path.replace(taskId, '{taskId}').replace(roomId, '{escalationId}'),
        status: response.status,
        headers: response.headers,
        body: response.body,
      });
    },
  );

  it('validates permission combinations and rejects arbitrary filters on pending verification', async () => {
    const pending = () => http().get(workflowPath + '/verifications/pending')
      .auth(provider.token(subject), { type: 'bearer' })
      .set('X-Hospital-Id', hospitalId);
    granted.add('workflow.task.verify');
    await pending().expect(403);
    granted.add('workflow.task.read.assigned');
    await pending().query({ status: 'APPROVED' }).expect(400);
    await pending().query({ limit: 101 }).expect(400);
    expect(mutations).not.toHaveBeenCalled();
  });

  it('binds verification history and detail to typed selectors with scoped filters and permission checks', async () => {
    const call = (path: string) => http().get(workflowPath + path)
      .auth(provider.token(subject), { type: 'bearer' })
      .set('X-Hospital-Id', hospitalId).set('X-Request-Id', requestIdHeader);
    const history = '/tasks/' + taskId + '/verifications';
    const createdAt = '2026-12-05T13:00:16.031Z';
    const decision = {
      verificationId: roomId, taskId, requestId, status: 'REJECTED', createdAt,
      submittedTaskVersion: 5, decidedByMembershipId: membershipId, decidedAt: createdAt,
    };
    granted.add('workflow.task.read.assigned');
    await call(history).expect(403);
    granted.add('workflow.task.verify');
    await call(history).query({ status: 'INVALID' }).expect(400);
    await call(history).query({ actorId: subject }).expect(400);
    await call(history).query({ cursor: 'invalid' }).expect(400);
    expect(mutations).not.toHaveBeenCalled();
    mutations.mockReturnValue([decision]);
    const response = await call(history).query({ status: 'REJECTED' }).expect(200)
      .expect('X-Request-Id', requestIdHeader).expect('Cache-Control', 'no-store');
    expect(response.body.data).toEqual([decision]);
    expect(mutations).toHaveBeenNthCalledWith(1,
      expect.stringContaining('hospitalflow_workflow.read_verifications'),
      hospitalId, taskId, null, 'REJECTED', null, null, 21,
    );
    const detail = await call('/verifications/' + roomId.toUpperCase()).expect(200);
    expect(detail.body.data).toEqual(decision);
    expect(mutations).toHaveBeenNthCalledWith(2,
      expect.stringContaining('hospitalflow_workflow.read_verifications'),
      hospitalId, null, roomId, null, null, null, 1,
    );
    const validate = createResponseValidator(buildOpenApiDocument(app.app));
    validate({ method: 'GET', path: workflowPath + '/tasks/{taskId}/verifications',
      status: response.status, headers: response.headers, body: response.body });
    validate({ method: 'GET', path: workflowPath + '/verifications/{verificationId}',
      status: detail.status, headers: detail.headers, body: detail.body });
  });

  it('requires task visibility permissions and one escalation permission and validates the read query', async () => {
    const path = '/tasks/' + taskId + '/escalations';
    const call = () => http().get(workflowPath + path)
      .auth(provider.token(subject), { type: 'bearer' }).set('X-Hospital-Id', hospitalId);
    granted.add('workflow.task.escalation.resolve');
    await call().expect(403);
    granted.add('workflow.task.read.assigned');
    await call().query({ status: 'RESOLVED', membershipId }).expect(400);
    granted.delete('workflow.task.escalation.resolve');
    await call().expect(403);
    expect(mutations).not.toHaveBeenCalled();
    granted.add('workflow.task.escalate');
    mutations.mockReturnValue([]);
    const response = await call().query({ status: 'RESOLVED', limit: 2 }).expect(200);
    expect(mutations).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('hospitalflow_workflow.read_escalations'),
      hospitalId, taskId, null, true, null, null, 3,
    );
    expect(response.body.data).toEqual([]);
    createResponseValidator(buildOpenApiDocument(app.app))({
      method: 'GET', path: workflowPath + '/tasks/{taskId}/escalations',
      status: response.status, headers: response.headers, body: response.body,
    });
  });

  it('leaves unsupported Workflow and technical routes outside the versioned graph', async () => {
    for (const suffix of ['/verify', '/escalate']) {
      await http()
        .post(workflowPath + '/tasks/' + randomUUID() + suffix)
        .send({})
        .expect(404);
    }
    await http().get(workflowPath + '/categories').expect(404);
    await http().get(workflowPath + '/verifications/' + randomUUID() + '/history').expect(404);
    await http().delete(workflowPath + '/tasks/' + taskId + '/dependencies/' + roomId).expect(404);
    await http().get(workflowPath + '/escalations').expect(404);
    await http().post('/hospitals/workflow/requests').send({}).expect(404);
  });
});
