import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Request } from 'express';
import request from 'supertest';
import { AppModule } from '../../src/app.module.js';
import { AppConfig, validateConfig } from '../../src/config/app-config.js';
import { RequireAllPermissions } from '../../src/modules/authorization/permission-requirements.js';
import {
  CareContextService,
  departmentContextPermissions,
  encounterContextPermissions,
  patientContextPermissions,
} from '../../src/modules/contextual-access/care-context.service.js';
import {
  CommunicationContextService,
  notificationContextPermissions,
  operationalAuditPermissions,
  threadContextPermissions,
} from '../../src/modules/contextual-access/communication-context.service.js';
import { ContextualAccessModule } from '../../src/modules/contextual-access/contextual-access.module.js';
import {
  DomainProjectionService,
  cleaningQueuePermissions,
  emergencyProjectionPermissions,
  laboratoryOrderPermissions,
  laboratoryReleasePermissions,
} from '../../src/modules/contextual-access/domain-projection.service.js';
import {
  WorkflowContextService,
  startTaskPermissions,
  taskContextPermissions,
} from '../../src/modules/contextual-access/workflow-context.service.js';
import { startTlsSyntheticAuthProvider } from './synthetic-auth-tls.js';

export const BEFORE_CONTEXTUAL_OPERATION = Symbol(
  'BEFORE_CONTEXTUAL_OPERATION',
);

const probe = '/hospitals/context-probe';

@Controller(probe)
export class ContextualProbeController {
  constructor(
    @Inject(CareContextService) private readonly care: CareContextService,
    @Inject(WorkflowContextService)
    private readonly workflow: WorkflowContextService,
    @Inject(DomainProjectionService)
    private readonly domains: DomainProjectionService,
    @Inject(CommunicationContextService)
    private readonly communication: CommunicationContextService,
    @Inject(BEFORE_CONTEXTUAL_OPERATION)
    private readonly beforeOperation: () => Promise<void>,
  ) {}

  @Get('patients/:patientId')
  @RequireAllPermissions(...patientContextPermissions)
  async patient(@Req() req: Request, @Param('patientId') patientId: string) {
    await this.beforeOperation();
    return this.care.readPatient(req, patientId);
  }

  @Get('patients/:patientId/encounters/:encounterId')
  @RequireAllPermissions(...encounterContextPermissions)
  async encounter(
    @Req() req: Request,
    @Param() ids: { patientId: string; encounterId: string },
  ) {
    await this.beforeOperation();
    return this.care.readEncounter(req, ids);
  }

  @Get('departments/:departmentId/assignments')
  @RequireAllPermissions(...departmentContextPermissions)
  department(@Req() req: Request, @Param('departmentId') id: string) {
    return this.care.readDepartmentAssignments(req, id);
  }

  @Get('requests/:requestId/tasks/:taskId')
  @RequireAllPermissions(...taskContextPermissions)
  task(
    @Req() req: Request,
    @Param() ids: { requestId: string; taskId: string },
  ) {
    return this.workflow.readTask(req, ids);
  }

  @Get('requests/:requestId/tasks/:taskId/assignments/:assignmentId')
  @RequireAllPermissions(...taskContextPermissions)
  assignment(
    @Req() req: Request,
    @Param() ids: { requestId: string; taskId: string; assignmentId: string },
  ) {
    return this.workflow.readAssignment(req, ids);
  }

  @Post('requests/:requestId/tasks/:taskId/start')
  @HttpCode(200)
  @RequireAllPermissions(...startTaskPermissions)
  async start(
    @Req() req: Request,
    @Param() ids: { requestId: string; taskId: string },
    @Body('version') version: unknown,
    @Body('retryKey') retryKey: unknown,
  ) {
    await this.beforeOperation();
    return this.workflow.startTask(req, { ...ids, version, retryKey });
  }

  @Get('cleaning/:departmentId')
  @RequireAllPermissions(...cleaningQueuePermissions)
  cleaning(@Req() req: Request, @Param('departmentId') id: string) {
    return this.domains.readCleaningQueue(req, id);
  }

  @Get('laboratory/:orderId')
  @RequireAllPermissions(...laboratoryOrderPermissions)
  laboratory(@Req() req: Request, @Param('orderId') id: string) {
    return this.domains.readLaboratoryOrder(req, id);
  }

  @Get('laboratory/:orderId/releases')
  @RequireAllPermissions(...laboratoryReleasePermissions)
  releases(@Req() req: Request, @Param('orderId') id: string) {
    return this.domains.readLaboratoryReleases(req, id);
  }

  @Get('emergency/:incomingId')
  @RequireAllPermissions(...emergencyProjectionPermissions)
  emergency(@Req() req: Request, @Param('incomingId') id: string) {
    return this.domains.readEmergencyHandover(req, id);
  }

  @Get('notifications/:recipientId')
  @RequireAllPermissions(...notificationContextPermissions)
  notification(@Req() req: Request, @Param('recipientId') id: string) {
    return this.communication.readNotification(req, id);
  }

  @Get('threads/:threadId')
  @RequireAllPermissions(...threadContextPermissions)
  thread(@Req() req: Request, @Param('threadId') id: string) {
    return this.communication.readThread(req, id);
  }

  @Get('audit/requests/:requestId')
  @RequireAllPermissions(...operationalAuditPermissions)
  audit(@Req() req: Request, @Param('requestId') id: string) {
    return this.communication.readOperationalAudit(req, id);
  }
}

export function contextualTestingModule(
  beforeOperation = () => Promise.resolve(),
) {
  return Test.createTestingModule({
    imports: [AppModule, ContextualAccessModule],
    controllers: [ContextualProbeController],
    providers: [
      { provide: BEFORE_CONTEXTUAL_OPERATION, useValue: beforeOperation },
    ],
  });
}

export async function startContextualHttp(url: string) {
  const provider = await startTlsSyntheticAuthProvider();
  let app;
  let operationHook: () => Promise<void> = () => Promise.resolve();
  try {
    const settings = validateConfig({
      NODE_ENV: 'test',
      ...provider.config,
      TEST_DATABASE_URL: url,
      DATABASE_POOL_MAX: '1',
      DATABASE_TRANSACTION_TIMEOUT_MS: '8000',
    });
    const testing = await contextualTestingModule(() => operationHook())
      .overrideProvider(AppConfig)
      .useValue({ settings })
      .compile();
    app = testing.createNestApplication({ logger: false });
    await app.listen(0, '127.0.0.1');
  } catch (error) {
    try {
      await app?.close();
    } finally {
      await provider.close();
    }
    throw error;
  }
  const server: import('supertest/types.js').App = app.getHttpServer();
  return {
    app,
    setBeforeOperation(hook: () => Promise<void>) {
      operationHook = hook;
    },
    token(subject: string, claims?: Record<string, unknown>) {
      return provider.token(subject, claims);
    },
    get(
      path: string,
      actor: { id: string },
      hospitalId: string,
      token = provider.token(actor.id),
    ) {
      return request(server)
        .get(probe + '/' + path)
        .auth(token, { type: 'bearer' })
        .set('X-Hospital-Id', hospitalId);
    },
    post(
      path: string,
      actor: { id: string },
      hospitalId: string,
      token = provider.token(actor.id),
    ) {
      return request(server)
        .post(probe + '/' + path)
        .auth(token, { type: 'bearer' })
        .set('X-Hospital-Id', hospitalId);
    },
    async close() {
      try {
        await app.close();
      } finally {
        await provider.close();
      }
    },
  };
}

export async function withContextualHttp(
  url: string,
  exercise: (
    http: Awaited<ReturnType<typeof startContextualHttp>>,
  ) => Promise<void>,
): Promise<void> {
  const http = await startContextualHttp(url);
  try {
    await exercise(http);
  } finally {
    await http.close();
  }
}
