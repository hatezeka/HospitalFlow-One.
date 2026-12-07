import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import type * as z from 'zod';
import { Prisma } from '../../generated/prisma/client.js';
import { ApplicationHttpError } from '../../http/application-errors.js';
import {
  ContextualOperationService,
  type OperationPermissions,
} from '../contextual-access/contextual-operation.service.js';
import { requireResource } from '../contextual-access/resource-input.js';
import {
  databaseErrorCode,
  databaseErrorMessage,
  isNativeIdempotencyConflict,
} from '../database/database-error.js';
import type { versionBody } from '../workflow/workflow-contracts.js';
import {
  laboratoryPermissions as permissions,
  type addItemBody,
  type assignBody,
  type cancelBody,
  type correctBody,
  type createOrderBody,
  type custodyBody,
  type dependencyBody,
  type evaluateBody,
  type itemAssignment,
  type itemId,
  type offerBody,
  type orderId,
  type prepareBody,
  type processingId,
  type receiptBody,
  type recordBody,
  type registerBody,
  type releaseBody,
  type releaseId,
  type replacementBody,
  type specimenId,
  type verifyBody,
  type versionId,
} from './laboratory-contracts.js';

function rethrowLaboratoryFailure(error: unknown): never {
  const code = databaseErrorCode(error);
  if (isNativeIdempotencyConflict(error)) {
    throw new ApplicationHttpError('IDEMPOTENCY_CONFLICT');
  }
  if (
    code === '40001' &&
    databaseErrorMessage(error) === 'Laboratory version conflict.'
  ) {
    throw new ApplicationHttpError('EXPECTED_VERSION_CONFLICT');
  }
  if (code === '23505' || code === '23514' || code === '23P01') {
    throw new ApplicationHttpError('BUSINESS_STATE_CONFLICT');
  }
  throw error;
}

@Injectable()
export class LaboratoryCommandsService {
  constructor(
    @Inject(ContextualOperationService)
    private readonly operations: ContextualOperationService,
  ) {}

  private run(
    request: Request,
    required: OperationPermissions,
    statement: (hospitalId: string) => Prisma.Sql,
  ) {
    return this.operations.mutate(request, 'none', (scope) =>
      this.operations.withinTransaction(
        scope,
        required,
        async (tx, hospitalId) => {
          const [row] = await tx
            .$queryRaw<{ id: string }[]>(statement(hospitalId))
            .catch(rethrowLaboratoryFailure);
          return requireResource(row?.id);
        },
      ),
    );
  }

  createOrder(
    request: Request,
    body: z.output<typeof createOrderBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.create,
      (h) => Prisma.sql`
      SELECT hospitalflow_laboratory.create_order(
        ${h}::uuid, ${body.patientId}::uuid, ${body.encounterId}::uuid, ${body.sourceDepartmentId}::uuid,
        ${body.departmentId}::uuid, ARRAY[${Prisma.join(body.testIds)}]::uuid[], ${key}::uuid
      ) AS id`,
    );
  }

  addItem(
    request: Request,
    path: z.output<typeof orderId>,
    body: z.output<typeof addItemBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.create,
      (h) => Prisma.sql`
      SELECT hospitalflow_laboratory.add_order_item(
        ${h}::uuid, ${path.orderId}::uuid, ${body.testId}::uuid, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  reviewOrder(
    request: Request,
    path: z.output<typeof orderId>,
    body: z.output<typeof versionBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.review,
      (h) => Prisma.sql`
      SELECT hospitalflow_laboratory.review_order(
        ${h}::uuid, ${path.orderId}::uuid, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  addDependency(
    request: Request,
    path: z.output<typeof itemId>,
    body: z.output<typeof dependencyBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.review,
      (h) => Prisma.sql`
      SELECT hospitalflow_laboratory.add_dependency(
        ${h}::uuid, ${path.itemId}::uuid, ${body.predecessorId}::uuid,
        ${body.rule}::hospitalflow_workflow.dependency_kind, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  assignProcessing(
    request: Request,
    path: z.output<typeof itemId>,
    body: z.output<typeof assignBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.assign,
      (h) => Prisma.sql`
      SELECT hospitalflow_laboratory.assign_processing(
        ${h}::uuid, ${path.itemId}::uuid, ${body.staffId}::uuid, ${body.replaceActive}::boolean,
        ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  respondAssignment(
    request: Request,
    path: z.output<typeof itemAssignment>,
    body: z.output<typeof offerBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.accept,
      (h) => Prisma.sql`
      SELECT hospitalflow_laboratory.respond_assignment(
        ${h}::uuid, ${path.itemId}::uuid, ${path.assignmentId}::uuid, ${body.accept}::boolean,
        ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  registerSpecimen(
    request: Request,
    path: z.output<typeof orderId>,
    body: z.output<typeof registerBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.register,
      (h) => Prisma.sql`
      SELECT hospitalflow_laboratory.register_specimen(
        ${h}::uuid, ${path.orderId}::uuid, ${body.patientId}::uuid, ${body.encounterId}::uuid,
        ${body.typeRevisionId}::uuid, ${body.accession}::text, ARRAY[${Prisma.join(body.itemIds)}]::uuid[],
        ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  replaceSpecimen(
    request: Request,
    path: z.output<typeof specimenId>,
    body: z.output<typeof replacementBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.replace,
      (h) => Prisma.sql`
      SELECT hospitalflow_laboratory.replace_specimen(
        ${h}::uuid, ${path.specimenId}::uuid, ${body.accession}::text, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  collectSpecimen(
    request: Request,
    path: z.output<typeof specimenId>,
    body: z.output<typeof custodyBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.collect,
      (h) => Prisma.sql`
      SELECT hospitalflow_laboratory.transition_specimen(
        ${h}::uuid, ${path.specimenId}::uuid, ${'COLLECTED'}::hospitalflow_laboratory.custody_kind,
        ${body.accession ?? null}::text, ${body.occurredAt ?? null}::timestamptz,
        ${null}::hospitalflow_laboratory.specimen_rejection, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  handoverSpecimen(
    request: Request,
    path: z.output<typeof specimenId>,
    body: z.output<typeof custodyBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.handover,
      (h) => Prisma.sql`
      SELECT hospitalflow_laboratory.transition_specimen(
        ${h}::uuid, ${path.specimenId}::uuid, ${'HANDED_OVER'}::hospitalflow_laboratory.custody_kind,
        ${body.accession ?? null}::text, ${body.occurredAt ?? null}::timestamptz,
        ${null}::hospitalflow_laboratory.specimen_rejection, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  transferSpecimen(
    request: Request,
    path: z.output<typeof specimenId>,
    body: z.output<typeof custodyBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.handover,
      (h) => Prisma.sql`
      SELECT hospitalflow_laboratory.transition_specimen(
        ${h}::uuid, ${path.specimenId}::uuid, ${'IN_TRANSIT'}::hospitalflow_laboratory.custody_kind,
        ${body.accession ?? null}::text, ${body.occurredAt ?? null}::timestamptz,
        ${null}::hospitalflow_laboratory.specimen_rejection, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  receiveSpecimen(
    request: Request,
    path: z.output<typeof specimenId>,
    body: z.output<typeof receiptBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.receive,
      (h) => Prisma.sql`
      SELECT hospitalflow_laboratory.transition_specimen(
        ${h}::uuid, ${path.specimenId}::uuid, ${'RECEIVED'}::hospitalflow_laboratory.custody_kind,
        ${body.accession}::text, ${body.occurredAt ?? null}::timestamptz,
        ${null}::hospitalflow_laboratory.specimen_rejection, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  evaluateSpecimen(
    request: Request,
    path: z.output<typeof specimenId>,
    body: z.output<typeof evaluateBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.evaluate,
      (h) => Prisma.sql`
      SELECT hospitalflow_laboratory.transition_specimen(
        ${h}::uuid, ${path.specimenId}::uuid, ${body.decision}::hospitalflow_laboratory.custody_kind,
        ${body.accession ?? null}::text, ${body.occurredAt ?? null}::timestamptz,
        ${body.decision === 'REJECTED' ? body.reason : null}::hospitalflow_laboratory.specimen_rejection,
        ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  prepareProcessing(
    request: Request,
    path: z.output<typeof itemId>,
    body: z.output<typeof prepareBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.execute,
      (h) => Prisma.sql`
      SELECT hospitalflow_laboratory.prepare_processing(
        ${h}::uuid, ${path.itemId}::uuid, ${body.specimenId}::uuid, ${body.assetId ?? null}::uuid,
        ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  startProcessing(
    request: Request,
    path: z.output<typeof processingId>,
    body: z.output<typeof versionBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.execute,
      (h) => Prisma.sql`
      SELECT hospitalflow_laboratory.start_processing(
        ${h}::uuid, ${path.processingId}::uuid, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  finishProcessing(
    request: Request,
    path: z.output<typeof processingId>,
    body: z.output<typeof versionBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.execute,
      (h) => Prisma.sql`
      SELECT hospitalflow_laboratory.finish_processing(
        ${h}::uuid, ${path.processingId}::uuid, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  cancelPreparation(
    request: Request,
    path: z.output<typeof processingId>,
    body: z.output<typeof versionBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.execute,
      (h) => Prisma.sql`
      SELECT hospitalflow_laboratory.cancel_preparation(
        ${h}::uuid, ${path.processingId}::uuid, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  recordInterruption(
    request: Request,
    path: z.output<typeof processingId>,
    body: z.output<typeof versionBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.execute,
      (h) => Prisma.sql`
      SELECT hospitalflow_laboratory.record_interruption(
        ${h}::uuid, ${path.processingId}::uuid, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  recordResult(
    request: Request,
    path: z.output<typeof itemId>,
    body: z.output<typeof recordBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.record,
      (h) => Prisma.sql`
      SELECT hospitalflow_laboratory.record_result(
        ${h}::uuid, ${path.itemId}::uuid, ${JSON.stringify(body.values)}::jsonb, ${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  correctResult(
    request: Request,
    path: z.output<typeof itemId>,
    body: z.output<typeof correctBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.correct,
      (h) => Prisma.sql`
      SELECT hospitalflow_laboratory.correct_result(
        ${h}::uuid, ${path.itemId}::uuid, ${body.priorReleaseId}::uuid,
        ${body.reason}::hospitalflow_laboratory.correction_reason, ${JSON.stringify(body.values)}::jsonb,
        ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  submitResult(
    request: Request,
    path: z.output<typeof versionId>,
    body: z.output<typeof versionBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.record,
      (h) => Prisma.sql`
      SELECT hospitalflow_laboratory.submit_result(
        ${h}::uuid, ${path.versionId}::uuid, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  verifyResult(
    request: Request,
    path: z.output<typeof versionId>,
    body: z.output<typeof verifyBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.verify,
      (h) => Prisma.sql`
      SELECT hospitalflow_laboratory.verify_result(
        ${h}::uuid, ${path.versionId}::uuid, ${body.approve}::boolean,
        ${body.approve ? null : body.reason}::hospitalflow_laboratory.verification_rejection,
        ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  releaseResult(
    request: Request,
    path: z.output<typeof versionId>,
    body: z.output<typeof releaseBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.release,
      (h) => Prisma.sql`
      SELECT hospitalflow_laboratory.release_result_with_acknowledgement(
        ${h}::uuid, ${path.versionId}::uuid, ${body.important}::boolean,
        ${body.acknowledgementRequired ?? null}::boolean, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  acknowledgeResult(
    request: Request,
    path: z.output<typeof releaseId>,
    body: z.output<typeof versionBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.ack,
      (h) => Prisma.sql`
      SELECT hospitalflow_laboratory.acknowledge_result(
        ${h}::uuid, ${path.releaseId}::uuid, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  completeOrder(
    request: Request,
    path: z.output<typeof orderId>,
    body: z.output<typeof versionBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.complete,
      (h) => Prisma.sql`
      SELECT hospitalflow_laboratory.close_order(
        ${h}::uuid, ${path.orderId}::uuid, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  cancelItem(
    request: Request,
    path: z.output<typeof itemId>,
    body: z.output<typeof cancelBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.cancel,
      (h) => Prisma.sql`
      SELECT hospitalflow_laboratory.cancel_api_item(
        ${h}::uuid, ${path.itemId}::uuid, ${body.reason}::hospitalflow_laboratory.cancellation_reason,
        ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }
}
