import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import type * as z from 'zod';
import { Prisma } from '../../generated/prisma/client.js';
import { ApplicationHttpError } from '../../http/application-errors.js';
import { rethrowAmbulanceFailure } from '../ambulance-management/ambulance-errors.js';
import type { PermissionMode } from '../authorization/permission-requirements.js';
import {
  ContextualOperationService,
  type OperationPermissions,
} from '../contextual-access/contextual-operation.service.js';
import { requireResource } from '../contextual-access/resource-input.js';
import {
  databaseErrorCode,
  databaseErrorMessage,
} from '../database/database-error.js';
import type { versionBody } from '../workflow/workflow-contracts.js';
import {
  applyTransferBody,
  arrivalBody,
  arrive,
  assign,
  assignBody,
  assignmentPath,
  cancel,
  careTransfer,
  complete,
  confirmHandoverBody,
  create,
  createRequestBody,
  createReturnBody,
  equipmentReserve,
  escalate,
  escalateBody,
  escalationPath,
  evaluate,
  execute,
  handoverConfirm,
  handoverSubmit,
  pickup,
  pickupBody,
  requestPath,
  reschedule,
  rescheduleBody,
  reserveBody,
  resolve,
  respond,
  respondBody,
  returnCreate,
  submitHandoverBody,
} from './internal-transport-contracts.js';

const expectedVersionDiagnostics = new Set([
  'Transport version conflict.',
  'Allocated pickup context has changed.',
  'Current location changed. Read and confirm the intended operation.',
]);

function rethrowInternalTransportFailure(error: unknown): never {
  const message = databaseErrorMessage(error);
  if (
    databaseErrorCode(error) === '40001' &&
    message &&
    expectedVersionDiagnostics.has(message)
  ) {
    throw new ApplicationHttpError('EXPECTED_VERSION_CONFLICT');
  }
  return rethrowAmbulanceFailure(error);
}

@Injectable()
export class InternalTransportCommandsService {
  constructor(
    @Inject(ContextualOperationService)
    private readonly operations: ContextualOperationService,
  ) {}

  private command(
    request: Request,
    permissions: OperationPermissions,
    sql: (h: string) => Prisma.Sql,
    mode: PermissionMode = 'ALL',
  ) {
    return this.operations.mutate(request, 'none', (scope) =>
      this.operations.withinTransaction(
        scope,
        permissions,
        async (tx, h) => {
          const [row] = await tx
            .$queryRaw<{ id: string }[]>(sql(h))
            .catch(rethrowInternalTransportFailure);
          return requireResource(row?.id);
        },
        mode,
      ),
    );
  }

  createRequest(
    request: Request,
    body: z.output<typeof createRequestBody>,
    key: string,
  ) {
    return this.command(
      request,
      create,
      (h) => Prisma.sql`
        SELECT hospitalflow_transport.create_request(
          ${h}::uuid,
          ${body.patientId}::uuid,
          ${body.encounterId}::uuid,
          ${body.expectedLocationId}::uuid,
          ${body.destinationRoomId}::uuid,
          ${body.destinationBedId}::uuid,
          ${body.modeId}::uuid,
          ${body.kind}::hospitalflow_transport.transport_kind,
          ${body.purpose}::hospitalflow_transport.purpose,
          ${body.requestedAt}::timestamptz,
          ${key}::uuid
        ) AS id`,
    );
  }

  reschedule(
    request: Request,
    path: z.output<typeof requestPath>,
    body: z.output<typeof rescheduleBody>,
    key: string,
  ) {
    return this.command(
      request,
      reschedule,
      (h) => Prisma.sql`
        SELECT hospitalflow_transport.reschedule(
          ${h}::uuid,
          ${path.requestId}::uuid,
          ${body.destinationRoomId}::uuid,
          ${body.destinationBedId}::uuid,
          ${body.requestedAt}::timestamptz,
          ${body.version}::integer,
          ${key}::uuid
        ) AS id`,
    );
  }

  createReturn(
    request: Request,
    path: z.output<typeof requestPath>,
    body: z.output<typeof createReturnBody>,
    key: string,
  ) {
    return this.command(
      request,
      returnCreate,
      (h) => Prisma.sql`
        SELECT hospitalflow_transport.create_return(
          ${h}::uuid,
          ${path.requestId}::uuid,
          ${body.modeId}::uuid,
          ${body.requestedAt}::timestamptz,
          ${body.version}::integer,
          ${key}::uuid
        ) AS id`,
    );
  }

  assign(
    request: Request,
    path: z.output<typeof requestPath>,
    body: z.output<typeof assignBody>,
    key: string,
  ) {
    return this.command(
      request,
      assign,
      (h) => Prisma.sql`
        SELECT hospitalflow_transport.assign_task(
          ${h}::uuid,
          ${path.requestId}::uuid,
          ${body.workerStaffId}::uuid,
          ${body.replace}::boolean,
          ${body.version}::integer,
          ${key}::uuid
        ) AS id`,
    );
  }

  respond(
    request: Request,
    path: z.output<typeof assignmentPath>,
    body: z.output<typeof respondBody>,
    key: string,
  ) {
    return this.command(
      request,
      respond,
      (h) => Prisma.sql`
        SELECT hospitalflow_transport.respond_assignment(
          ${h}::uuid,
          ${path.requestId}::uuid,
          ${path.assignmentId}::uuid,
          ${body.decision === 'ACCEPT'}::boolean,
          ${body.version}::integer,
          ${key}::uuid
        ) AS id`,
    );
  }

  reserveDestination(
    request: Request,
    path: z.output<typeof requestPath>,
    body: z.output<typeof pickupBody>,
    key: string,
  ) {
    return this.command(
      request,
      reschedule,
      (h) => Prisma.sql`
        SELECT hospitalflow_transport.reserve_destination(
          ${h}::uuid,
          ${path.requestId}::uuid,
          ${body.planId}::uuid,
          ${body.version}::integer,
          ${key}::uuid
        ) AS id`,
    );
  }

  reserve(
    request: Request,
    path: z.output<typeof requestPath>,
    body: z.output<typeof reserveBody>,
    key: string,
  ) {
    return this.command(
      request,
      equipmentReserve,
      (h) => Prisma.sql`
        SELECT hospitalflow_transport.reserve_equipment(
          ${h}::uuid,
          ${path.requestId}::uuid,
          ${body.equipmentId}::uuid,
          ${body.version}::integer,
          ${key}::uuid
        ) AS id`,
    );
  }

  release(
    request: Request,
    path: z.output<typeof requestPath>,
    body: z.output<typeof versionBody>,
    key: string,
  ) {
    return this.command(
      request,
      equipmentReserve,
      (h) => Prisma.sql`
        SELECT hospitalflow_transport.release_equipment(
          ${h}::uuid,
          ${path.requestId}::uuid,
          ${body.version}::integer,
          ${key}::uuid
        ) AS id`,
    );
  }

  evaluateDestination(
    request: Request,
    path: z.output<typeof requestPath>,
    body: z.output<typeof versionBody>,
    key: string,
  ) {
    return this.command(
      request,
      evaluate,
      (h) => Prisma.sql`
        SELECT hospitalflow_transport.evaluate_destination(
          ${h}::uuid,
          ${path.requestId}::uuid,
          ${body.version}::integer,
          ${key}::uuid
        ) AS id`,
    );
  }

  pickup(
    request: Request,
    path: z.output<typeof requestPath>,
    body: z.output<typeof pickupBody>,
    key: string,
  ) {
    return this.command(
      request,
      pickup,
      (h) => Prisma.sql`
        SELECT hospitalflow_transport.confirm_pickup(
          ${h}::uuid,
          ${path.requestId}::uuid,
          ${body.planId}::uuid,
          ${body.version}::integer,
          ${key}::uuid
        ) AS id`,
    );
  }

  start(
    request: Request,
    path: z.output<typeof requestPath>,
    body: z.output<typeof versionBody>,
    key: string,
  ) {
    return this.command(
      request,
      execute,
      (h) => Prisma.sql`
        SELECT hospitalflow_transport.start_transport(
          ${h}::uuid,
          ${path.requestId}::uuid,
          ${body.version}::integer,
          ${key}::uuid
        ) AS id`,
    );
  }

  arrive(
    request: Request,
    path: z.output<typeof requestPath>,
    body: z.output<typeof arrivalBody>,
    key: string,
  ) {
    return this.command(
      request,
      arrive,
      (h) => Prisma.sql`
        SELECT hospitalflow_transport.confirm_arrival(
          ${h}::uuid,
          ${path.requestId}::uuid,
          ${body.planId}::uuid,
          ${body.roomId}::uuid,
          ${body.version}::integer,
          ${key}::uuid
        ) AS id`,
    );
  }

  submitHandover(
    request: Request,
    path: z.output<typeof requestPath>,
    body: z.output<typeof submitHandoverBody>,
    key: string,
  ) {
    return this.command(
      request,
      handoverSubmit,
      (h) => Prisma.sql`
        SELECT hospitalflow_transport.submit_handover(
          ${h}::uuid,
          ${path.requestId}::uuid,
          ${body.receivingStaffId}::uuid,
          ${body.version}::integer,
          ${key}::uuid
        ) AS id`,
    );
  }

  confirmHandover(
    request: Request,
    path: z.output<typeof requestPath>,
    body: z.output<typeof confirmHandoverBody>,
    key: string,
  ) {
    return this.command(
      request,
      handoverConfirm,
      (h) => Prisma.sql`
        SELECT hospitalflow_transport.confirm_handover(
          ${h}::uuid,
          ${path.requestId}::uuid,
          ${body.submissionId}::uuid,
          ${body.version}::integer,
          ${key}::uuid
        ) AS id`,
    );
  }

  applyTransfer(
    request: Request,
    path: z.output<typeof requestPath>,
    body: z.output<typeof applyTransferBody>,
    key: string,
  ) {
    return this.command(
      request,
      careTransfer,
      (h) => Prisma.sql`
        SELECT hospitalflow_transport.apply_transfer(
          ${h}::uuid,
          ${path.requestId}::uuid,
          ${body.expectedLocationId}::uuid,
          ${body.version}::integer,
          ${key}::uuid
        ) AS id`,
    );
  }

  complete(
    request: Request,
    path: z.output<typeof requestPath>,
    body: z.output<typeof versionBody>,
    key: string,
  ) {
    return this.command(
      request,
      complete,
      (h) => Prisma.sql`
        SELECT hospitalflow_transport.finish_transport(
          ${h}::uuid,
          ${path.requestId}::uuid,
          false::boolean,
          ${body.version}::integer,
          ${key}::uuid
        ) AS id`,
    );
  }

  cancel(
    request: Request,
    path: z.output<typeof requestPath>,
    body: z.output<typeof versionBody>,
    key: string,
  ) {
    return this.command(
      request,
      cancel,
      (h) => Prisma.sql`
        SELECT hospitalflow_transport.finish_transport(
          ${h}::uuid,
          ${path.requestId}::uuid,
          true::boolean,
          ${body.version}::integer,
          ${key}::uuid
        ) AS id`,
    );
  }

  escalate(
    request: Request,
    path: z.output<typeof requestPath>,
    body: z.output<typeof escalateBody>,
    key: string,
  ) {
    return this.command(
      request,
      escalate,
      (h) => Prisma.sql`
        SELECT hospitalflow_transport.escalate(
          ${h}::uuid,
          ${path.requestId}::uuid,
          ${body.reason}::hospitalflow_workflow.escalation_reason,
          ${body.version}::integer,
          ${key}::uuid
        ) AS id`,
      'ANY',
    );
  }

  resolveEscalation(
    request: Request,
    path: z.output<typeof escalationPath>,
    body: z.output<typeof versionBody>,
    key: string,
  ) {
    return this.command(
      request,
      resolve,
      (h) => Prisma.sql`
        SELECT hospitalflow_transport.resolve_escalation(
          ${h}::uuid,
          ${path.requestId}::uuid,
          ${path.escalationId}::uuid,
          ${body.version}::integer,
          ${key}::uuid
        ) AS id`,
    );
  }
}
