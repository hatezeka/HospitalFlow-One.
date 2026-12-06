import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { createResponseValidator } from '../scripts/openapi-validation.mjs';
import { AppModule } from '../src/app.module.js';
import { AppConfig, validateConfig } from '../src/config/app-config.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import { buildOpenApiDocument } from '../src/http/openapi-document.js';
import { appointmentsPath } from '../src/modules/appointment-management/appointment-contracts.js';
import { DatabaseService } from '../src/modules/database/database.service.js';
import { startApiTestApp } from './support/api-http.js';
import { startSyntheticAuthProvider } from './support/synthetic-auth-provider.js';

describe('Appointment Management HTTP authorization and DTO contracts', () => {
  const subject = randomUUID();
  const hospital = randomUUID();
  const membershipId = randomUUID();
  const profileId = randomUUID();
  const patientId = randomUUID();
  const providerId = randomUUID();
  const departmentId = randomUUID();
  const appointmentTypeId = randomUUID();
  const id = randomUUID();
  const key = randomUUID();
  const requestId = randomUUID();
  const granted = new Set<string>();
  const domain =
    vi.fn<(statement: string, ...params: unknown[]) => unknown[]>();
  let auth: Awaited<ReturnType<typeof startSyntheticAuthProvider>>;
  let app: Awaited<ReturnType<typeof startApiTestApp>>;

  async function query(
    statement: TemplateStringsArray | Prisma.Sql,
    ...params: unknown[]
  ) {
    const text = 'text' in statement ? statement.text : statement.join(' ');
    if (text.includes('own_profile_status'))
      return [{ id: profileId, displayName: 'Synthetic', status: 'ACTIVE' }];
    if (text.includes('own_active_hospital_memberships')) {
      return params[0] === hospital
        ? [{ hospitalId: hospital, membershipId }]
        : [];
    }
    if ('text' in statement && text.includes('has_hospital_permission')) {
      return (statement.values.slice(1) as string[]).map((code) => ({
        code,
        granted: granted.has(code),
      }));
    }
    if (text.includes('own_verified_patient_context'))
      return [{ patientId, recordCode: 'P09', identityStatus: 'VERIFIED' }];
    return domain(text, ...('text' in statement ? statement.values : params));
  }

  function allow(...permissions: string[]) {
    for (const permission of permissions) granted.add(permission);
  }

  function signed(method: 'get' | 'post', path: string, hospitalId = hospital) {
    return request(app.app.getHttpServer())
      [method](appointmentsPath + path)
      .auth(auth.token(subject), { type: 'bearer' })
      .set('X-Hospital-Id', hospitalId)
      .set('X-Request-Id', requestId)
      .expect('X-Request-Id', requestId)
      .expect('Cache-Control', 'no-store');
  }

  beforeAll(async () => {
    auth = await startSyntheticAuthProvider();
    const testing = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AppConfig)
      .useValue({
        settings: validateConfig({
          NODE_ENV: 'test',
          ...auth.config,
          TEST_DATABASE_URL: 'postgresql://127.0.0.1/appointment_http_test',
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
    domain.mockReset();
    granted.clear();
  });

  afterAll(async () => {
    try {
      await app?.app.close();
    } finally {
      await auth?.close();
    }
  });

  it('documents the 26 registered production operations with their actual permissions and headers', () => {
    const document = buildOpenApiDocument(app.app);
    const routes = app.routes.filter(({ path }) =>
      path.startsWith(appointmentsPath + '/'),
    );
    expect(routes).toHaveLength(26);
    expect(app.routes).toHaveLength(218);
    for (const { path, method, boundary, requirements } of routes) {
      const route =
        document.paths[path.replace(/:([A-Za-z]\w*)/g, '{$1}')][
          method.toLowerCase()
        ];
      expect(boundary).toBe('permission-protected');
      expect(route['x-authorization'].requirements).toEqual(requirements);
      expect(route.parameters).toContainEqual({
        $ref: '#/components/parameters/HospitalSelection',
      });
      expect(
        route.parameters.some(
          (parameter) =>
            '$ref' in parameter && parameter.$ref.endsWith('/IdempotencyKey'),
        ),
      ).toBe(method === 'POST');
    }
  });

  it('rejects unauthenticated and cross-hospital directory requests', async () => {
    await request(app.app.getHttpServer())
      .get(appointmentsPath + '/departments')
      .expect(401);
    allow('appointment.directory.read');
    await signed('get', '/departments', randomUUID()).expect(403);
    expect(domain).not.toHaveBeenCalled();
  });

  it('uses the verified patient rather than accepting a substitute for self booking', async () => {
    allow('identity.membership.read.self', 'appointment.booking.create.self');
    const body = {
      providerId,
      appointmentTypeId,
      startsAt: '2027-10-31T02:00:00+01:00',
    };
    await signed('post', '/bookings/self')
      .set('Idempotency-Key', key)
      .send({ ...body, patientId: randomUUID() })
      .expect(400);
    expect(domain).not.toHaveBeenCalled();
    domain.mockReturnValueOnce([{ id }]);
    const response = await signed('post', '/bookings/self')
      .set('Idempotency-Key', key)
      .send(body)
      .expect(200);
    expect(response.body.data).toEqual({ appointmentId: id });
    expect(domain).toHaveBeenCalledWith(
      expect.stringContaining('hospitalflow_appointments.book'),
      hospital,
      patientId,
      providerId,
      appointmentTypeId,
      body.startsAt,
      key,
    );
    createResponseValidator(buildOpenApiDocument(app.app))({
      method: 'POST',
      path: appointmentsPath + '/bookings/self',
      status: response.status,
      body: response.body,
      headers: response.headers,
    });
  });

  it('verifies the selected perspective separately from the union of read permissions', async () => {
    allow('identity.membership.read.self', 'appointment.booking.read.self');
    await signed(
      'get',
      '/bookings?perspective=reception&departmentId=' + departmentId,
    ).expect(403);
    expect(domain).not.toHaveBeenCalled();
    allow('appointment.booking.read.reception');
    domain.mockReturnValueOnce([]);
    await signed(
      'get',
      '/bookings?perspective=reception&departmentId=' + departmentId,
    ).expect(200);
    expect(domain).toHaveBeenCalledWith(
      expect.stringContaining('read_appointment_bookings'),
      hospital,
      'reception',
      departmentId,
      null,
      null,
      null,
      null,
      null,
      21,
    );
  });

  it('maps stale calendar revisions and does not call the write after a failed precondition', async () => {
    allow('appointment.schedule.manage.self');
    const path =
      '/calendars/' +
      providerId +
      '/departments/' +
      departmentId +
      '/schedules';
    const data = {
      calendarRevision: '12',
      weekday: 1,
      startMinute: 480,
      endMinute: 540,
      validFrom: '2027-01-01',
      validUntil: '2027-02-01',
    };
    await signed('post', path).send(data).expect(400);
    domain.mockImplementationOnce(() => {
      throw {
        code: '40001',
        message: 'Appointment calendar revision conflict.',
      };
    });
    const response = await signed('post', path)
      .set('Idempotency-Key', key)
      .send(data)
      .expect(409);
    expect(response.body.error.code).toBe('EXPECTED_VERSION_CONFLICT');
    expect(domain).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('check_calendar_revision'),
      hospital,
      providerId,
      departmentId,
      null,
      'appt_schedule_create',
      '12',
      key,
    );
  });
});
