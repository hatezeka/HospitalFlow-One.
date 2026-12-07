import { readFileSync } from 'node:fs';
import { Get, type Type } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import * as z from 'zod';
import {
  createResponseValidator,
  validateOpenApi,
} from '../scripts/openapi-validation.mjs';
import { AppModule } from '../src/app.module.js';
import { AppConfig, validateConfig } from '../src/config/app-config.js';
import { HospitalApiController } from '../src/http/api-routes.js';
import {
  assertOpenApiMatches,
  buildOpenApiDocument,
  type OpenApiDocument,
} from '../src/http/openapi-document.js';
import { DocumentHttpOperation } from '../src/http/openapi-operation.js';
import { inspectHttpRouteAuthorization } from '../src/modules/authorization/http-route-inventory.js';
import {
  RequireAllPermissions,
  RequireAnyPermission,
} from '../src/modules/authorization/permission-requirements.js';
import { DatabaseService } from '../src/modules/database/database.service.js';
import {
  startApiTestApp,
  withApiHttp,
  apiProbePath,
} from './support/api-http.js';
import {
  InboxApiProbeController,
  inboxProbePath,
} from './support/inbox-http.js';
import { startTlsSyntheticAuthProvider } from './support/synthetic-auth-tls.js';
import {
  EquipmentTransactionProbeController,
  WorkflowTransactionProbeController,
  equipmentTransactionPath,
  workflowTransactionPath,
} from './support/transaction-http.js';

const dbUrl = 'postgresql://127.0.0.1:1/openapi_contract_test';
const artifactPath = new URL(
  '../../docs/architecture/openapi.json',
  import.meta.url,
);
const subject = 'a3469f6e-8afe-4eca-84ed-83902752f45e';

@HospitalApiController('permission-doc-test')
@RequireAllPermissions('identity.membership.read.self')
class PermissionDocProbeController {
  @Get()
  @RequireAnyPermission('organization.hospital.read', 'patient.record.create')
  @DocumentHttpOperation({
    operationId: 'probeAllAndAny',
    summary: 'Check permission metadata in the documentation builder',
    success: { kind: 'plain', schema: z.strictObject({}) },
  })
  read() {
    return {};
  }
}

@HospitalApiController('undocumented-test')
class UndocumentedProbeController {
  @Get()
  @RequireAllPermissions('identity.membership.read.self')
  read() {
    return {};
  }
}

describe('OpenAPI contract of the configured production app', () => {
  let app: NestExpressApplication;
  let provider: Awaited<ReturnType<typeof startTlsSyntheticAuthProvider>>;
  let artifact: OpenApiDocument;
  let generated: OpenApiDocument;
  const isReady = vi.fn<() => Promise<boolean>>();

  beforeAll(async () => {
    provider = await startTlsSyntheticAuthProvider();
    const testing = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AppConfig)
      .useValue({
        settings: validateConfig({
          NODE_ENV: 'test',
          TEST_DATABASE_URL: dbUrl,
          ...provider.config,
        }),
      })
      .overrideProvider(DatabaseService)
      .useValue({ isReady })
      .compile();
    app = (await startApiTestApp(testing)).app;
    artifact = JSON.parse(
      readFileSync(artifactPath, 'utf8'),
    ) as OpenApiDocument;
    generated = buildOpenApiDocument(app);
  }, 30_000);

  afterAll(async () => {
    try {
      await app?.close();
    } finally {
      await provider?.close();
    }
  });

  it('validates a reproducible OpenAPI 3.1 document for all eight production routes', () => {
    validateOpenApi(artifact);
    expect(artifact.openapi).toBe('3.1.2');
    assertOpenApiMatches(artifact, generated);
    expect(JSON.stringify(buildOpenApiDocument(app))).toBe(
      JSON.stringify(generated),
    );
    const routes = inspectHttpRouteAuthorization(app);
    const legacy = routes.filter(
      (route) => route.boundary !== 'permission-protected',
    );
    expect(legacy).toHaveLength(9);
    expect(
      Object.keys(artifact.paths).filter(
        (path) => !path.startsWith('/api/v1/'),
      ),
    ).toEqual(legacy.map((route) => route.path));
    expect(legacy.map(({ path }) => Object.keys(artifact.paths[path]))).toEqual(
      legacy.map(({ method }) => [method.toLowerCase()]),
    );
    const documented = Object.values(artifact.paths).flatMap((item) =>
      Object.values(item),
    );
    expect(documented).toHaveLength(routes.length);
    expect(
      new Set(documented.map((operation) => operation.operationId)).size,
    ).toBe(routes.length);
  });

  it('rejects both kinds of route coverage drift without updating the artifact', () => {
    const modified = structuredClone(artifact);
    modified.paths['/absent'] = modified.paths['/health'];
    delete modified.paths['/health'];
    expect(() => assertOpenApiMatches(modified, generated)).toThrow(
      'Missing: GET /health. Extra: GET /absent.',
    );
    expect(JSON.parse(readFileSync(artifactPath, 'utf8'))).toEqual(artifact);
  });

  it('rejects schema or security changes on an existing operation', () => {
    const modified = structuredClone(artifact);
    modified.paths['/auth/me'].get.security = [];
    expect(() => assertOpenApiMatches(modified, generated)).toThrow(
      'OpenAPI contract drift',
    );
    modified.paths['/auth/me'].get.security =
      artifact.paths['/auth/me'].get.security;
    modified.paths['/auth/me'].get.responses[200].content = {
      'application/json': { schema: { type: 'string' } },
    };
    expect(() => assertOpenApiMatches(modified, generated)).toThrow(
      'OpenAPI contract drift',
    );
  });

  it.each([
    ['#/components/schemas/Absent', 'does not resolve'],
    ['#/info/title', 'resolves to an invalid object'],
    ['https://example.invalid/schema', 'resolve within the artifact'],
  ])('rejects broken or external references (%#)', (ref, message) => {
    const modified = structuredClone(artifact);
    modified.paths['/health'].get.responses[200].content = {
      'application/json': { schema: { $ref: ref } },
    };
    expect(() => validateOpenApi(modified)).toThrow(message);
  });

  it('rejects invalid OpenAPI structure, invalid schemas and duplicate operation IDs', () => {
    const modified = structuredClone(artifact);
    expect(() => validateOpenApi({ ...modified, info: {} })).toThrow(
      'Invalid OpenAPI document',
    );
    modified.components.schemas.LegacyError = { type: 'invalid' };
    expect(() => validateOpenApi(modified)).toThrow(
      'Invalid OpenAPI component schema',
    );
    modified.components.schemas.LegacyError =
      artifact.components.schemas.LegacyError;
    modified.paths['/health'].get.operationId =
      modified.paths['/'].get.operationId;
    expect(() => validateOpenApi(modified)).toThrow(
      'Duplicate OpenAPI operationId',
    );
  });

  it('derives public, authenticated, profile and hospital requirements from the runtime inventory', () => {
    for (const route of inspectHttpRouteAuthorization(app)) {
      const path = route.path.replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, '{$1}');
      const operation = generated.paths[path][route.method.toLowerCase()];
      expect(operation['x-authorization'].boundary).toBe(route.boundary);
      expect(operation['x-authorization'].requirements).toEqual(
        route.requirements,
      );
      expect(operation.security).toEqual(
        route.boundary === 'public' ? [] : [{ BearerAuth: [] }],
      );
    }
    expect(
      generated.paths['/auth/me'].get['x-authorization'].activeProfileRequired,
    ).toBe(false);
    expect(
      generated.paths['/identity/profile'].get['x-authorization']
        .activeProfileRequired,
    ).toBe(true);
    expect(generated.paths['/identity/hospitals'].get.parameters).toHaveLength(
      1,
    );
    expect(generated.paths['/hospitals/context'].get.parameters).toContainEqual(
      {
        $ref: '#/components/parameters/HospitalSelection',
      },
    );
    expect(generated.components.parameters.HospitalSelection).toMatchObject({
      name: 'X-Hospital-Id',
      required: true,
      schema: { minLength: 36, maxLength: 36, format: 'uuid' },
    });
  });

  it('validates real compatibility bodies and headers, including readiness and nullable identity email', async () => {
    const http = request(app.getHttpServer());
    const verify = createResponseValidator(artifact);
    isReady.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const calls = [
      ['/', await http.get('/').expect(200)],
      ['/health', await http.get('/health').expect(200)],
      ['/health/ready', await http.get('/health/ready').expect(200)],
      ['/health/ready', await http.get('/health/ready').expect(503)],
      ['/auth/me', await http.get('/auth/me').expect(401)],
      [
        '/auth/me',
        await http
          .get('/auth/me')
          .auth(provider.token(subject), { type: 'bearer' })
          .expect(200),
      ],
    ] as const;
    for (const [path, res] of calls) {
      const contentType = res.header['content-type'] as string;
      verify({
        method: 'GET',
        path,
        status: res.status,
        headers: res.headers,
        body: contentType.startsWith('application/json') ? res.body : res.text,
      });
    }
    expect(() =>
      verify({
        method: 'GET',
        path: '/auth/me',
        status: 200,
        headers: calls[5][1].headers,
        body: { user: { id: subject, email: null } },
      }),
    ).not.toThrow();
    expect(() =>
      verify({
        method: 'GET',
        path: '/auth/me',
        status: 200,
        headers: calls[5][1].headers,
        body: { user: { id: subject, email: null, internalRole: 'synthetic' } },
      }),
    ).toThrow('violates OpenAPI');
  });

  it('ships no documentation HTTP route, fixtures, credentials or database addresses', async () => {
    const http = request(app.getHttpServer());
    for (const path of [
      '/openapi.json',
      '/docs',
      '/api/docs',
      '/swagger',
      '/swagger-json',
    ]) {
      await http.get(path).expect(404);
    }
    const serialized = JSON.stringify(artifact);
    expect(serialized).not.toMatch(
      /contract-probe|transaction-probe|identity-sync|postgres(?:ql)?:\/\/|sb_(?:publishable|secret)_|api_cursor_signing_key|prisma.*(?:Error|stack)/i,
    );
    const nursingPaths = new Set([
      'assignments',
      'me',
      'me/departments',
      'patients',
      'patients/{patientId}/encounters',
      'requests/{requestId}/assistance',
      'responses/{responseId}/acknowledge',
      'responses/{responseId}/clarify',
      'reviews/{reviewId}',
      'reviews/{reviewId}/resolve',
      'tasks/{taskId}/doctor-review',
    ].map((path) => '/api/v1/hospitals/nursing/' + path));
    const doctorPaths = new Set([
      'me',
      'me/departments',
      'me/specializations',
      'patients',
      'patients/{patientId}/encounters',
      'reviews',
      'reviews/history',
      'reviews/{reviewId}',
      'reviews/{reviewId}/accept',
      'reviews/{reviewId}/clarifications',
      'reviews/{reviewId}/complete',
      'reviews/{reviewId}/responses',
      'reviews/{reviewId}/responses/{responseId}/amend',
      'reviews/{reviewId}/start',
    ].map((path) => '/api/v1/hospitals/doctors/' + path));
    const appointmentPaths = new Set([
      'availability',
      'bookings',
      'bookings/assisted',
      'bookings/self',
      'bookings/{appointmentId}',
      'bookings/{appointmentId}/cancel',
      'bookings/{appointmentId}/check-in',
      'bookings/{appointmentId}/complete',
      'bookings/{appointmentId}/confirm',
      'bookings/{appointmentId}/history',
      'bookings/{appointmentId}/no-show',
      'bookings/{appointmentId}/reject',
      'bookings/{appointmentId}/reschedule',
      'bookings/{appointmentId}/start',
      'calendars',
      'calendars/{providerId}/departments/{departmentId}',
      'calendars/{providerId}/departments/{departmentId}/exceptions',
      'calendars/{providerId}/departments/{departmentId}/exceptions/{exceptionId}/retire',
      'calendars/{providerId}/departments/{departmentId}/schedules',
      'calendars/{providerId}/departments/{departmentId}/schedules/{scheduleId}/retire',
      'departments',
      'departments/{departmentId}/doctors',
      'departments/{departmentId}/types',
      'reception/departments/{departmentId}/patients',
    ].map((path) => '/api/v1/hospitals/appointments/' + path));
    const cleaningPaths = new Set([
      'assignments/{assignmentId}/respond',
      'checklists',
      'checklists/{templateId}/revisions',
      'departments/{departmentId}/categories',
      'departments/{departmentId}/inspections',
      'departments/{departmentId}/locations',
      'departments/{departmentId}/schedules',
      'departments/{departmentId}/tasks',
      'departments/{departmentId}/workers',
      'requests',
      'requests/assisted',
      'requests/operational',
      'requests/self',
      'requests/{requestId}',
      'requests/{requestId}/finish',
      'requests/{requestId}/history',
      'schedules',
      'schedules/{scheduleId}',
      'schedules/{scheduleId}/occurrences',
      'schedules/{scheduleId}/revisions',
      'tasks/{taskId}',
      'tasks/{taskId}/assignments',
      'tasks/{taskId}/attempts',
      'tasks/{taskId}/attempts/{attemptId}/items/{itemId}',
      'tasks/{taskId}/checklist',
      'tasks/{taskId}/inspection',
      'tasks/{taskId}/priority',
      'tasks/{taskId}/start',
      'tasks/{taskId}/submit',
      'workers/me',
      'supervisors/me/departments',
    ].map((path) => '/api/v1/hospitals/cleaning/' + path));
    const ambulancePaths = new Set([
      'crews',
      'crews/{crewId}/members',
      'crews/{crewId}/retire',
      'fleet-types',
      'fleet-types/{typeId}/requirements',
      'missions',
      'missions/{missionId}',
      'missions/{missionId}/accept',
      'missions/{missionId}/cancel',
      'missions/{missionId}/decline',
      'missions/{missionId}/depart',
      'missions/{missionId}/history',
      'missions/{missionId}/reassign',
      'personnel',
      'personnel/me',
      'shifts',
      'shifts/{shiftId}',
      'shifts/{shiftId}/checklist',
      'shifts/{shiftId}/complete',
      'shifts/{shiftId}/inspections',
      'shifts/{shiftId}/inspections/{inspectionId}/items',
      'shifts/{shiftId}/readiness',
      'vehicles',
      'vehicles/{vehicleId}',
      'vehicles/{vehicleId}/history',
      'vehicles/{vehicleId}/maintenance',
      'vehicles/{vehicleId}/operational-restriction',
      'vehicles/{vehicleId}/retire',
    ].map((path) => '/api/v1/hospitals/ambulances/' + path));
    const transportPaths = new Set([
      'missions/{missionId}/location',
      'missions/{missionId}/trajectory',
      'missions/{missionId}/scene',
      'missions/{missionId}/transport',
      'missions/{missionId}/transport-history',
      'missions/{missionId}/patient-encounter',
      'missions/{missionId}/prehospital-evidence',
      'missions/{missionId}/handover',
      'missions/{missionId}/handover/revisions',
      'shifts/{shiftId}/recovery',
      'missions/{missionId}/scene/arrive',
      'missions/{missionId}/pickup',
      'missions/{missionId}/transport/start',
      'missions/{missionId}/destination',
      'missions/{missionId}/destination/arrive',
      'missions/{missionId}/eta',
      'missions/{missionId}/prearrival',
      'missions/{missionId}/prehospital-evidence/assessments',
      'missions/{missionId}/prehospital-evidence/interventions',
      'missions/{missionId}/support',
      'support-requests/{supportRequestId}/withdraw',
      'missions/{missionId}/handover/prepare',
      'missions/{missionId}/handover/submit',
      'missions/{missionId}/handover/clarifications',
      'missions/{missionId}/complete',
      'missions/{missionId}/no-transport',
      'shifts/{shiftId}/recovery/inspections',
      'shifts/{shiftId}/recovery/confirm',
    ].map((path) => '/api/v1/hospitals/ambulances/' + path));
    const dispatchPaths = new Set([
      'available-ambulances',
      'cases',
      'cases/{caseId}',
      'cases/{caseId}/classifications',
      'cases/{caseId}/close',
      'cases/{caseId}/coordination',
      'cases/{caseId}/history',
      'cases/{caseId}/locations',
      'cases/{caseId}/missions',
      'cases/{caseId}/missions/link',
      'cases/{caseId}/missions/{missionId}',
      'cases/{caseId}/missions/{missionId}/cancel',
      'cases/{caseId}/missions/{missionId}/location',
      'cases/{caseId}/missions/{missionId}/messages',
      'cases/{caseId}/missions/{missionId}/messages/{messageId}/acknowledge',
      'cases/{caseId}/missions/{missionId}/reassign',
      'cases/{caseId}/missions/{missionId}/sharing',
      'cases/{caseId}/missions/{missionId}/sharing/{grantId}/revoke',
      'cases/{caseId}/missions/{missionId}/support',
      'cases/{caseId}/missions/{missionId}/trajectory',
    ].map((path) => '/api/v1/hospitals/emergency-dispatch/' + path));
    const emergencyTeamPaths = new Set([
      'availability',
      'cases',
      'cases/{incomingId}',
      'cases/{incomingId}/alerts',
      'cases/{incomingId}/alerts/{reportId}/receipt',
      'cases/{incomingId}/arrivals',
      'cases/{incomingId}/history',
      'cases/{incomingId}/messages',
      'cases/{incomingId}/messages/{messageId}/acknowledge',
      'cases/{incomingId}/offer-response',
      'cases/{incomingId}/preparations',
      'cases/{incomingId}/preparations/{preparationId}/evidence',
      'cases/{incomingId}/readiness',
      'cases/{incomingId}/resource-releases',
      'cases/{incomingId}/resources',
      'cases/{incomingId}/room-reservations',
      'cases/{incomingId}/specialist-requests',
      'cases/{incomingId}/specialist-requests/{requestId}/assignment',
      'cases/{incomingId}/specialist-requests/{requestId}/cancellation',
      'cases/{incomingId}/specialist-requests/{requestId}/response',
      'cases/{incomingId}/team-acknowledgements',
      'cases/{incomingId}/team-assignments',
      'cases/{incomingId}/team-assignments/{assignmentId}/members',
      'cases/{incomingId}/tracking',
      'personnel',
      'preparation-definitions',
      'teams',
      'teams/{teamId}/members',
      'unit',
    ].map((path) => '/api/v1/hospitals/emergency-team/' + path));
    const emergencyHandoverPaths = new Set([
      'cases/{incomingId}/handover/acceptance',
      'cases/{incomingId}/handover/evidence',
      'cases/{incomingId}/handover/reviews',
      'cases/{incomingId}/handover/revisions',
      'cases/{incomingId}/handover/transfer',
      'handovers',
    ].map((path) => '/api/v1/hospitals/emergency-team/' + path));
    const internalTransportPaths = new Set([
      'equipment',
      'modes',
      'requests',
      'requests/{requestId}',
      'requests/{requestId}/arrival',
      'requests/{requestId}/assignments',
      'requests/{requestId}/assignments/{assignmentId}/response',
      'requests/{requestId}/cancel',
      'requests/{requestId}/care-transfer',
      'requests/{requestId}/complete',
      'requests/{requestId}/destination',
      'requests/{requestId}/destination/evaluations',
      'requests/{requestId}/destination/reservation',
      'requests/{requestId}/equipment-releases',
      'requests/{requestId}/equipment-reservations',
      'requests/{requestId}/escalations',
      'requests/{requestId}/escalations/{escalationId}/resolution',
      'requests/{requestId}/handover/confirmation',
      'requests/{requestId}/handover/submission',
      'requests/{requestId}/history',
      'requests/{requestId}/pickup',
      'requests/{requestId}/plans',
      'requests/{requestId}/reschedule',
      'requests/{requestId}/return',
      'requests/{requestId}/start',
      'requests/{requestId}/workers',
    ].map((path) => '/api/v1/hospitals/internal-transport/' + path));
    const equipmentPaths = new Set([
      'assets',
      'assets/{assetId}',
      'assets/{assetId}/activation',
      'assets/{assetId}/defects',
      'assets/{assetId}/history',
      'assets/{assetId}/inspections',
      'assets/{assetId}/location',
      'assets/{assetId}/preventive-schedule',
      'assets/{assetId}/reservations',
      'assets/{assetId}/reservations/{reservationId}/release',
      'assets/{assetId}/restrictions',
      'assets/{assetId}/retire',
      'assets/{assetId}/return-to-service',
      'assets/{assetId}/steward',
      'categories',
      'categories/{categoryId}/checklist',
      'categories/{categoryId}/checklist-revisions',
      'departments/{departmentId}/workers',
      'maintenance',
      'maintenance/{requestId}',
      'maintenance/{requestId}/assignments',
      'maintenance/{requestId}/assignments/{assignmentId}/response',
      'maintenance/{requestId}/finish',
      'maintenance/{requestId}/history',
      'maintenance/{requestId}/plans',
      'maintenance/{requestId}/plans/{reservationId}/decision',
      'maintenance/{requestId}/priority',
      'maintenance/{requestId}/start',
      'maintenance/{requestId}/submissions',
      'maintenance/{requestId}/submissions/{submissionId}/verification',
      'maintenance/{requestId}/work-records',
      'preventive-schedules/{scheduleId}/occurrences',
      'preventive-schedules/{scheduleId}/revisions',
    ].map((path) => '/api/v1/hospitals/equipment/' + path));
    const laboratoryPaths = new Set([
      'catalog/revisions/{testRevisionId}/components',
      'departments/{departmentId}/catalog',
      'items/{itemId}/assignments',
      'items/{itemId}/assignments/{assignmentId}/response',
      'items/{itemId}/cancellation',
      'items/{itemId}/corrections',
      'items/{itemId}/dependencies',
      'items/{itemId}/processing',
      'items/{itemId}/results',
      'orders',
      'orders/{orderId}',
      'orders/{orderId}/completion',
      'orders/{orderId}/history',
      'orders/{orderId}/items',
      'orders/{orderId}/releases',
      'orders/{orderId}/review',
      'orders/{orderId}/specimens',
      'processing/{processingId}/cancellation',
      'processing/{processingId}/finish',
      'processing/{processingId}/interruption',
      'processing/{processingId}/start',
      'releases/{releaseId}/acknowledgement',
      'result-versions/{versionId}/release',
      'result-versions/{versionId}/submission',
      'result-versions/{versionId}/verification',
      'specimens/{specimenId}/collection',
      'specimens/{specimenId}/custody',
      'specimens/{specimenId}/evaluation',
      'specimens/{specimenId}/handover',
      'specimens/{specimenId}/receipt',
      'specimens/{specimenId}/replacement',
      'specimens/{specimenId}/transfer',
    ].map((path) => '/api/v1/hospitals/laboratory/' + path));
    const nutritionPaths = new Set([
      'allergens',
      'departments/{departmentId}/catalog/{serviceDate}',
      'departments/{departmentId}/periods',
      'diets',
      'ingredients',
      'ingredients/{ingredientId}/revisions',
      'meal-revisions/{mealRevisionId}',
      'meals',
      'meals/{mealId}/revisions',
      'offers/{offerId}/capacity',
      'patients/{patientId}/encounters/{encounterId}/context',
      'patients/{patientId}/encounters/{encounterId}/diet-authorizations',
      'patients/{patientId}/encounters/{encounterId}/offers/{offerId}/eligibility',
      'patients/{patientId}/encounters/{encounterId}/preferences',
      'patients/{patientId}/encounters/{encounterId}/restrictions',
      'patients/{patientId}/encounters/{encounterId}/restrictions/{restrictionId}/revocation',
      'patients/{patientId}/encounters/{encounterId}/sensitivities',
      'patients/{patientId}/encounters/{encounterId}/sensitivities/{sensitivityId}/decisions',
      'periods/{serviceId}',
      'periods/{serviceId}/offers',
      'policy',
      'requests',
      'requests/{requestId}',
      'requests/{requestId}/assignments',
      'requests/{requestId}/assignments/{assignmentId}/response',
      'requests/{requestId}/cancellation',
      'requests/{requestId}/completion',
      'requests/{requestId}/custody',
      'requests/{requestId}/deliveries',
      'requests/{requestId}/deliveries/{deliveryId}/receipt',
      'requests/{requestId}/exceptions',
      'requests/{requestId}/exceptions/{exceptionId}/resolution',
      'requests/{requestId}/history',
      'requests/{requestId}/issues',
      'requests/{requestId}/preparations',
      'requests/{requestId}/preparations/{preparationId}/verification',
      'requests/{requestId}/reservation',
      'requests/{requestId}/reservation-release',
      'requests/{requestId}/review',
      'requests/{requestId}/selections',
    ].map((path) => '/api/v1/hospitals/nutrition/' + path));
    const pharmacyPaths = new Set([
      'counts/{countId}/approval',
      'departments/{departmentId}/locations',
      'departments/{departmentId}/lots',
      'handover-lines/{lineId}/returns',
      'handovers/{handoverId}',
      'handovers/{handoverId}/lines',
      'handovers/{handoverId}/receipt',
      'items/{itemId}/allocations',
      'items/{itemId}/assignments',
      'items/{itemId}/assignments/{assignmentId}/response',
      'items/{itemId}/cancellation',
      'items/{itemId}/correction',
      'items/{itemId}/dependencies',
      'items/{itemId}/preparations',
      'items/{itemId}/reservation-release',
      'items/{itemId}/reservations',
      'items/{itemId}/review',
      'locations/{locationId}/availability',
      'locations/{locationId}/counts',
      'locations/{locationId}/ledger',
      'locations/{locationId}/reconciliation',
      'lots/{batchId}/counts',
      'lots/{batchId}/disposals',
      'lots/{batchId}/receipts',
      'lots/{batchId}/restrictions',
      'lots/{batchId}/transfers',
      'preparations/{preparationId}/issue',
      'preparations/{preparationId}/verification',
      'products',
      'products/{productId}/revisions',
      'requests',
      'requests/{requestId}',
      'requests/{requestId}/completion',
      'requests/{requestId}/history',
      'requests/{requestId}/items',
      'restrictions/{restrictionId}/clearance',
      'revisions/{revisionId}',
      'revisions/{revisionId}/conversions',
      'units',
    ].map((path) => '/api/v1/hospitals/pharmacy/' + path));
    const radiologyPaths = new Set([
      'catalog/revisions/{revisionId}',
      'catalog/types/{typeId}/revisions',
      'departments/{departmentId}/catalog',
      'executions/{executionId}/outcome',
      'executions/{executionId}/studies',
      'items/{itemId}/assignments',
      'items/{itemId}/assignments/{assignmentId}/response',
      'items/{itemId}/cancellation',
      'items/{itemId}/corrections',
      'items/{itemId}/equipment-candidates',
      'items/{itemId}/report-versions',
      'items/{itemId}/reporter',
      'items/{itemId}/rescheduling',
      'items/{itemId}/review',
      'items/{itemId}/schedules',
      'orders',
      'orders/{orderId}',
      'orders/{orderId}/completion',
      'orders/{orderId}/history',
      'orders/{orderId}/items',
      'orders/{orderId}/releases',
      'releases/{releaseId}/acknowledgement',
      'report-versions/{versionId}/release',
      'report-versions/{versionId}/submission',
      'report-versions/{versionId}/verification',
      'schedules/{scheduleId}/arrival',
      'schedules/{scheduleId}/clearance',
      'schedules/{scheduleId}/disposition',
      'schedules/{scheduleId}/preparation',
      'schedules/{scheduleId}/start',
      'schedules/{scheduleId}/transport-links',
    ].map((path) => '/api/v1/hospitals/radiology/' + path));
    const communicationPaths = new Set([
      'audit/requests/{requestId}',
      'notifications/categories',
      'notifications/endpoints',
      'notifications/endpoints/{endpointId}',
      'notifications/endpoints/{endpointId}/revoke',
      'notifications/history',
      'notifications/inbox',
      'notifications/inbox/{recipientId}',
      'notifications/inbox/{recipientId}/acknowledge',
      'notifications/inbox/{recipientId}/archive',
      'notifications/inbox/{recipientId}/read',
      'notifications/inbox/{recipientId}/trace',
      'notifications/preferences',
      'notifications/realtime',
      'notifications/realtime/metrics',
      'notifications/unread',
      'threads',
      'threads/{threadId}',
      'threads/{threadId}/messages',
      'threads/{threadId}/messages/{messageId}/receipt',
      'threads/{threadId}/participants',
      'threads/{threadId}/participants/{participantId}/remove',
    ].map((path) => '/api/v1/hospitals/communication/' + path));
    expect(
      Object.keys(artifact.paths)
        .filter((path) => path.startsWith('/api/v1/'))
        .every((path) =>
          path.startsWith('/api/v1/hospitals/workflow/') ||
          path === '/api/v1/hospitals/patients' ||
          path.startsWith('/api/v1/hospitals/patients/') ||
          path.startsWith('/api/v1/hospitals/encounters/') ||
          nursingPaths.has(path) ||
          doctorPaths.has(path) ||
          appointmentPaths.has(path) ||
          cleaningPaths.has(path) ||
          ambulancePaths.has(path) ||
          transportPaths.has(path) ||
          dispatchPaths.has(path) ||
          emergencyTeamPaths.has(path) ||
          emergencyHandoverPaths.has(path) ||
          internalTransportPaths.has(path) ||
          equipmentPaths.has(path) ||
          laboratoryPaths.has(path) ||
          radiologyPaths.has(path) ||
          pharmacyPaths.has(path) ||
          nutritionPaths.has(path) ||
          communicationPaths.has(path),
        ),
    ).toBe(true);
  });
});

describe('Reusable OpenAPI contract for isolated domain examples', () => {
  function inspectFixtures(
    exercise: (app: NestExpressApplication) => Promise<void>,
    ...controllers: Type[]
  ) {
    return withApiHttp(dbUrl, exercise, ...controllers);
  }

  it('reflects actual Workflow and Equipment DTOs, required UUIDs and the idempotency header', async () => {
    await inspectFixtures(
      async (app) => {
        const doc = buildOpenApiDocument(app);
        validateOpenApi(doc);
        const start =
          doc.paths[
            workflowTransactionPath +
              '/requests/{requestId}/tasks/{taskId}/start'
          ].post;
        const reserve =
          doc.paths[equipmentTransactionPath + '/assets/{assetId}/reserve']
            .post;
        const open = doc.paths[workflowTransactionPath + '/intake'].post;
        for (const mutation of [start, reserve, open]) {
          expect(mutation.parameters).toContainEqual({
            $ref: '#/components/parameters/IdempotencyKey',
          });
          expect(mutation.requestBody?.required).toBe(true);
          expect(mutation['x-query-schema']).toMatchObject({
            additionalProperties: false,
          });
          expect(JSON.stringify(mutation.responses[409])).toContain(
            'IDEMPOTENCY_CONFLICT',
          );
          expect(JSON.stringify(mutation.responses[503])).toContain(
            'TRANSACTION_OUTCOME_UNKNOWN',
          );
        }
        expect(start.parameters).toContainEqual(
          expect.objectContaining({
            name: 'taskId',
            in: 'path',
            required: true,
            schema: expect.objectContaining({ minLength: 36, maxLength: 36 }),
          }),
        );
        expect(
          start.requestBody?.content['application/json'].schema,
        ).toMatchObject({
          type: 'object',
          required: ['version'],
          additionalProperties: false,
          properties: {
            version: { type: 'integer', minimum: 0, maximum: 2_147_483_647 },
          },
        });
        expect(
          open.requestBody?.content['application/json'].schema.required,
        ).toEqual(['roomId', 'taskCode']);
      },
      WorkflowTransactionProbeController,
      EquipmentTransactionProbeController,
    );
  });

  it('describes the strict Inbox wire query, page limits, and nullable projected timestamps', async () => {
    await inspectFixtures(async (app) => {
      const doc = buildOpenApiDocument(app);
      const inbox = doc.paths[inboxProbePath].get;
      expect(inbox['x-query-schema']).toMatchObject({
        additionalProperties: false,
        properties: {
          limit: {
            type: 'string',
            default: '20',
            'x-integer-range': { minimum: 1, maximum: 99 },
          },
          includeArchived: { enum: ['true', 'false'], default: 'false' },
          category: {
            enum: ['WORKFLOW', 'CLINICAL', 'EMERGENCY', 'OPERATIONS'],
          },
          priority: { enum: ['LOW', 'NORMAL', 'HIGH', 'CRITICAL'] },
          sort: { const: 'createdAt' },
          direction: { const: 'desc' },
        },
      });
      expect(JSON.stringify(inbox.responses[200])).toContain('"maxItems":99');
      const valid = createResponseValidator(doc);
      const response = {
        method: 'GET',
        path: inboxProbePath,
        status: 200,
        headers: {
          'content-type': 'application/json',
          'cache-control': 'no-store',
          'x-request-id': subject,
        },
        body: {
          data: [
            {
              recipientId: subject,
              category: 'WORKFLOW',
              priority: 'NORMAL',
              createdAt: '2026-12-05T00:00:00.000Z',
              readAt: null,
              acknowledgedAt: null,
            },
          ],
          meta: {
            requestId: subject,
            pagination: { limit: 99, hasMore: false, nextCursor: null },
          },
        },
      };
      expect(() => valid(response)).not.toThrow();
      response.body.meta.pagination.hasMore = true;
      expect(() => valid(response)).toThrow('violates OpenAPI');
    }, InboxApiProbeController);
  });

  it('derives exact scalar, nullable and nested collection shapes from the existing validation DTO', async () => {
    await inspectFixtures(async (app) => {
      const doc = buildOpenApiDocument(app);
      const values = doc.paths[apiProbePath + '/values'].post;
      expect(
        values.requestBody?.content['application/json'].schema,
      ).toMatchObject({
        additionalProperties: false,
        properties: {
          quantity: {
            type: 'string',
            'x-decimal': { precision: 24, scale: 6 },
          },
          day: { format: 'date' },
          window: {
            additionalProperties: false,
            required: ['startsAt', 'endsAt'],
          },
          details: {
            additionalProperties: false,
            required: ['items'],
            properties: {
              note: {
                anyOf: [
                  expect.objectContaining({ type: 'string' }),
                  { type: 'null' },
                ],
              },
              items: { type: 'array', minItems: 1, maxItems: 3 },
            },
          },
        },
      });
      expect(JSON.stringify(values.responses[200])).toContain(
        'Date.toISOString()',
      );
      expect(JSON.stringify(values.responses[200])).not.toContain(
        'internalField',
      );
    });
  });

  it('propagates real ALL and ANY groups and fails generation for an undocumented route', async () => {
    await inspectFixtures(async (app) => {
      const doc = buildOpenApiDocument(app);
      expect(
        doc.paths['/api/v1/hospitals/permission-doc-test'].get[
          'x-authorization'
        ],
      ).toEqual({
        boundary: 'permission-protected',
        activeProfileRequired: true,
        hospitalContextRequired: true,
        requirements: [
          { mode: 'ALL', codes: ['identity.membership.read.self'] },
          {
            mode: 'ANY',
            codes: ['organization.hospital.read', 'patient.record.create'],
          },
        ],
      });
    }, PermissionDocProbeController);
    await inspectFixtures(async (app) => {
      expect(() => buildOpenApiDocument(app)).toThrow(
        'Missing OpenAPI documentation for GET /api/v1/hospitals/undocumented-test',
      );
    }, UndocumentedProbeController);
  });
});
