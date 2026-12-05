import {
  Body,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  type Type,
} from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, type TestingModule } from '@nestjs/testing';
import type { Request } from 'express';
import * as z from 'zod';
import { AppModule } from '../../src/app.module.js';
import { AppConfig, validateConfig } from '../../src/config/app-config.js';
import { Prisma } from '../../src/generated/prisma/client.js';
import { HospitalApiController } from '../../src/http/api-routes.js';
import { DocumentHttpOperation } from '../../src/http/openapi-operation.js';
import {
  configureHttpApplication,
  HospitalHttpAdapter,
  httpApplicationOptions,
} from '../../src/http/http-application.js';
import {
  booleanQuery,
  boundedInteger,
  decimalText,
  integerQuery,
  uuidInput,
} from '../../src/http/request-fields.js';
import {
  serializeResponse,
  utcTimestampOutput,
} from '../../src/http/response-dto.js';
import {
  hospitalTimeZoneInput,
  instantRangeInput,
  localDateInput,
} from '../../src/http/time-fields.js';
import { RequireAllPermissions } from '../../src/modules/authorization/permission-requirements.js';
import { ContextualAccessModule } from '../../src/modules/contextual-access/contextual-access.module.js';
import {
  startTaskPermissions,
  WorkflowContextService,
} from '../../src/modules/contextual-access/workflow-context.service.js';
import { startTlsSyntheticAuthProvider } from './synthetic-auth-tls.js';

export const apiProbePath = '/api/v1/hospitals/workflow/contract-probe';

const taskPath = z.strictObject({ requestId: uuidInput, taskId: uuidInput });
const startTaskBody = z.strictObject({
  version: boundedInteger(0, 2_147_483_647),
  retryKey: uuidInput,
});
const emptyQuery = z.strictObject({});
const taskStartedResponse = z.object({ taskId: uuidInput });

const item = z.strictObject({ id: uuidInput, enabled: z.boolean() });
const quantity = decimalText(24, 6);
const note = z.string().min(1).max(40).nullable().optional();
const label = z
  .string()
  .max(32)
  .refine((value) => value.trim().length > 0);
const taskState = z.enum(['ACCEPTED', 'IN_PROGRESS']);
const valuesBody = z.strictObject({
  targetId: uuidInput,
  label,
  quantity,
  day: localDateInput,
  zone: hospitalTimeZoneInput,
  window: instantRangeInput,
  details: z.strictObject({ note, items: z.array(item).min(1).max(3) }),
});
const valuesQuery = z.strictObject({
  after: uuidInput.optional(),
  limit: integerQuery(1, 100).optional(),
  includeDetails: booleanQuery.optional(),
  state: taskState.optional(),
});
const valuesResponse = z.object({
  targetId: uuidInput,
  startsAt: utcTimestampOutput,
  endsAt: utcTimestampOutput,
  day: localDateInput,
  zone: hospitalTimeZoneInput,
  quantity,
  details: z.object({ note }),
  filters: z.object({
    after: uuidInput.optional(),
    limit: boundedInteger(1, 100).optional(),
    includeDetails: z.boolean().optional(),
    state: taskState.optional(),
  }),
});

@HospitalApiController('workflow')
class ApiContractProbeController {
  constructor(
    @Inject(WorkflowContextService)
    private readonly workflow: WorkflowContextService,
  ) {}

  @Post('contract-probe/requests/:requestId/tasks/:taskId/start')
  @HttpCode(200)
  @RequireAllPermissions(...startTaskPermissions)
  @DocumentHttpOperation({
    operationId: 'probeLegacyWorkflowStartDto',
    summary: 'Test strict Workflow request parsing',
    success: { kind: 'plain', schema: taskStartedResponse },
    errors: ['EXPECTED_VERSION_CONFLICT', 'RESOURCE_NOT_FOUND'],
  })
  async start(
    @Req() request: Request,
    @Param({ schema: taskPath }) path: z.output<typeof taskPath>,
    @Body({ schema: startTaskBody }) body: z.output<typeof startTaskBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ): Promise<z.output<typeof taskStartedResponse>> {
    const result = await this.workflow.startTask(request, {
      requestId: path.requestId,
      taskId: path.taskId,
      version: body.version,
      retryKey: body.retryKey,
    });
    return serializeResponse(taskStartedResponse, result);
  }

  @Post('contract-probe/values')
  @HttpCode(200)
  @RequireAllPermissions(...startTaskPermissions)
  @DocumentHttpOperation({
    operationId: 'probeDtoScalarTypes',
    summary: 'Test dates, exact values and explicit projections',
    success: { kind: 'plain', schema: valuesResponse },
  })
  sample(
    @Body({ schema: valuesBody }) body: z.output<typeof valuesBody>,
    @Query({ schema: valuesQuery }) query: z.output<typeof valuesQuery>,
  ): z.output<typeof valuesResponse> {
    const projection = {
      targetId: body.targetId,
      startsAt: new Date(body.window.startsAt),
      endsAt: new Date(body.window.endsAt),
      day: body.day,
      zone: body.zone,
      quantity: new Prisma.Decimal(body.quantity).toFixed(),
      details: body.details,
      filters: query,
      internalField: 'synthetic-response-detail',
    };
    return serializeResponse(valuesResponse, projection);
  }
}

export function apiTestingModule(...additionalControllers: Type[]) {
  return Test.createTestingModule({
    imports: [AppModule, ContextualAccessModule],
    controllers: [ApiContractProbeController, ...additionalControllers],
  });
}

export async function startApiTestApp(testing: TestingModule) {
  const app = testing.createNestApplication<NestExpressApplication>(
    new HospitalHttpAdapter(),
    { ...httpApplicationOptions, logger: false },
  );
  try {
    const routes = configureHttpApplication(app);
    await app.listen(0, '127.0.0.1');
    return { app, routes };
  } catch (error) {
    await app.close();
    throw error;
  }
}

export async function withApiHttp(
  database: string | { readonly url: string; readonly poolMax: number },
  exercise: (
    app: NestExpressApplication,
    provider: Awaited<ReturnType<typeof startTlsSyntheticAuthProvider>>,
  ) => Promise<void>,
  ...controllers: Type[]
) {
  const { url, poolMax } =
    typeof database === 'string' ? { url: database, poolMax: 1 } : database;
  const provider = await startTlsSyntheticAuthProvider();
  try {
    const testing = await apiTestingModule(...controllers)
      .overrideProvider(AppConfig)
      .useValue({
        settings: validateConfig({
          NODE_ENV: 'test',
          ...provider.config,
          TEST_DATABASE_URL: url,
          DATABASE_POOL_MAX: String(poolMax),
          DATABASE_TRANSACTION_TIMEOUT_MS: '8000',
        }),
      })
      .compile();
    const { app } = await startApiTestApp(testing);
    try {
      await exercise(app, provider);
    } finally {
      await app.close();
    }
  } finally {
    await provider.close();
  }
}
