import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import type * as z from 'zod';
import { Prisma } from '../../generated/prisma/client.js';
import {
  ContextualOperationService,
  type OperationPermissions,
} from '../contextual-access/contextual-operation.service.js';
import { requireResource } from '../contextual-access/resource-input.js';
import type { versionBody } from '../workflow/workflow-contracts.js';
import {
  radiologyPermissions as permissions,
  type arrivalBody,
  type cancelBody,
  type cancelScheduleBody,
  type clearanceBody,
  type configureBody,
  type correctBody,
  type createOrderBody,
  type departmentId,
  type endBody,
  type executionId,
  type itemAssignment,
  type itemId,
  type operatorBody,
  type orderId,
  type preparationBody,
  type publishBody,
  type recordBody,
  type releaseBody,
  type releaseId,
  type rescheduleBody,
  type respondBody,
  type reviewBody,
  type scheduleBody,
  type scheduleId,
  type staffBody,
  type studyBody,
  type transportBody,
  type typeId,
  type verifyBody,
  type versionId,
} from './radiology-contracts.js';
import { rethrowRadiologyFailure } from './radiology-errors.js';

@Injectable()
export class RadiologyCommandsService {
  constructor(
    @Inject(ContextualOperationService)
    private readonly operations: ContextualOperationService,
  ) {}

  private run(
    request: Request,
    required: OperationPermissions,
    statement: (h: string) => Prisma.Sql,
  ) {
    return this.operations.mutate(request, 'none', (scope) =>
      this.operations.withinTransaction(scope, required, async (tx, h) => {
        const [row] = await tx
          .$queryRaw<{ id: string }[]>(statement(h))
          .catch(rethrowRadiologyFailure);
        return requireResource(row?.id);
      }),
    );
  }

  configureExamination(
    request: Request,
    path: z.output<typeof departmentId>,
    body: z.output<typeof configureBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.manageCatalog,
      (h) => Prisma.sql`
      SELECT hospitalflow_radiology.configure_examination(
        ${h}::uuid, ${path.departmentId}::uuid, ${body.code}::text, ${body.active}::boolean, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  publishExamination(
    request: Request,
    path: z.output<typeof typeId>,
    body: z.output<typeof publishBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.manageCatalog,
      (h) => Prisma.sql`
      SELECT hospitalflow_radiology.publish_examination(
        ${h}::uuid, ${path.typeId}::uuid, ${body.label}::text, ${body.modality}::hospitalflow_radiology.modality, ${body.durationSeconds}::integer, ${body.equipmentCategory}::hospitalflow_equipment.category_code, ${body.equipmentCapability}::hospitalflow_equipment.capability_code, ${body.specializationId}::uuid, ${body.requiresStudy}::boolean, ${JSON.stringify(body.requirements)}::jsonb, ${body.version}::integer, ${key}::uuid
      ) AS id`,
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
      SELECT hospitalflow_radiology.create_request(
        ${h}::uuid, ${body.patientId}::uuid, ${body.encounterId}::uuid, ${body.sourceDepartmentId}::uuid, ${body.departmentId}::uuid, ARRAY[${Prisma.join(body.typeIds)}]::uuid[], ${body.priority}::hospitalflow_workflow.priority, ${key}::uuid
      ) AS id`,
    );
  }

  reviewItem(
    request: Request,
    path: z.output<typeof itemId>,
    body: z.output<typeof reviewBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.review,
      (h) => Prisma.sql`
      SELECT hospitalflow_radiology.review_item(
        ${h}::uuid, ${path.itemId}::uuid, ${body.accept}::boolean, ${body.accept ? null : body.reason}::hospitalflow_radiology.item_reason, ${body.version}::integer, ${key}::uuid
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
      SELECT hospitalflow_radiology.cancel_item(
        ${h}::uuid, ${path.itemId}::uuid, ${body.reason}::hospitalflow_radiology.item_reason, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  closeOrder(
    request: Request,
    path: z.output<typeof orderId>,
    body: z.output<typeof versionBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.close,
      (h) => Prisma.sql`
      SELECT hospitalflow_radiology.close_request(
        ${h}::uuid, ${path.orderId}::uuid, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  assignOperator(
    request: Request,
    path: z.output<typeof itemId>,
    body: z.output<typeof operatorBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.assign,
      (h) => Prisma.sql`
      SELECT hospitalflow_radiology.assign_operator(
        ${h}::uuid, ${path.itemId}::uuid, ${body.staffId}::uuid, ${body.replaceActive}::boolean, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  respondAssignment(
    request: Request,
    path: z.output<typeof itemAssignment>,
    body: z.output<typeof respondBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.respond,
      (h) => Prisma.sql`
      SELECT hospitalflow_radiology.respond_assignment(
        ${h}::uuid, ${path.itemId}::uuid, ${path.assignmentId}::uuid, ${body.accept}::boolean, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  scheduleExam(
    request: Request,
    path: z.output<typeof itemId>,
    body: z.output<typeof scheduleBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.schedule,
      (h) => Prisma.sql`
      SELECT hospitalflow_radiology.schedule_exam(
        ${h}::uuid, ${path.itemId}::uuid, ${body.assetId}::uuid, ${body.roomId}::uuid, ${body.startsAt}::text, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  rescheduleExam(
    request: Request,
    path: z.output<typeof itemId>,
    body: z.output<typeof rescheduleBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.reschedule,
      (h) => Prisma.sql`
      SELECT hospitalflow_radiology.reschedule_exam(
        ${h}::uuid, ${path.itemId}::uuid, ${body.previousScheduleId}::uuid, ${body.assetId}::uuid, ${body.roomId}::uuid, ${body.startsAt}::text, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  cancelSchedule(
    request: Request,
    path: z.output<typeof scheduleId>,
    body: z.output<typeof cancelScheduleBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.cancelSchedule,
      (h) => Prisma.sql`
      SELECT hospitalflow_radiology.cancel_schedule(
        ${h}::uuid, ${path.scheduleId}::uuid, ${body.missed}::boolean, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  recordPreparation(
    request: Request,
    path: z.output<typeof scheduleId>,
    body: z.output<typeof preparationBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.preparation,
      (h) => Prisma.sql`
      SELECT hospitalflow_radiology.record_preparation(
        ${h}::uuid, ${path.scheduleId}::uuid, ${body.requirementId}::uuid, ${body.ready}::boolean, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  recordClearance(
    request: Request,
    path: z.output<typeof scheduleId>,
    body: z.output<typeof clearanceBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.clearance,
      (h) => Prisma.sql`
      SELECT hospitalflow_radiology.record_clearance(
        ${h}::uuid, ${path.scheduleId}::uuid, ${body.approved}::boolean, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  linkTransport(
    request: Request,
    path: z.output<typeof scheduleId>,
    body: z.output<typeof transportBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.transport,
      (h) => Prisma.sql`
      SELECT hospitalflow_radiology.link_transport(
        ${h}::uuid, ${path.scheduleId}::uuid, ${body.transportRequestId}::uuid, ${body.leg}::hospitalflow_radiology.transport_leg, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  confirmArrival(
    request: Request,
    path: z.output<typeof scheduleId>,
    body: z.output<typeof arrivalBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.arrival,
      (h) => Prisma.sql`
      SELECT hospitalflow_radiology.confirm_arrival(
        ${h}::uuid, ${path.scheduleId}::uuid, ${body.patientId}::uuid, ${body.encounterId}::uuid, ${body.roomId}::uuid, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  startExam(
    request: Request,
    path: z.output<typeof scheduleId>,
    body: z.output<typeof versionBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.start,
      (h) => Prisma.sql`
      SELECT hospitalflow_radiology.start_exam(
        ${h}::uuid, ${path.scheduleId}::uuid, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  endExam(
    request: Request,
    path: z.output<typeof executionId>,
    body: z.output<typeof endBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.end,
      (h) => Prisma.sql`
      SELECT hospitalflow_radiology.end_exam(
        ${h}::uuid, ${path.executionId}::uuid, ${body.interrupted}::boolean, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  registerStudy(
    request: Request,
    path: z.output<typeof executionId>,
    body: z.output<typeof studyBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.study,
      (h) => Prisma.sql`
      SELECT hospitalflow_radiology.register_study(
        ${h}::uuid, ${path.executionId}::uuid, ${body.patientId}::uuid, ${body.encounterId}::uuid, ${body.sourceSystem}::text, ${body.accession}::text, ${body.externalId ?? null}::text, ${body.studyUid ?? null}::text, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  assignReporter(
    request: Request,
    path: z.output<typeof itemId>,
    body: z.output<typeof staffBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.assignReporter,
      (h) => Prisma.sql`
      SELECT hospitalflow_radiology.assign_reporter(
        ${h}::uuid, ${path.itemId}::uuid, ${body.staffId}::uuid, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  recordReport(
    request: Request,
    path: z.output<typeof itemId>,
    body: z.output<typeof recordBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.record,
      (h) => Prisma.sql`
      SELECT hospitalflow_radiology.record_report(
        ${h}::uuid, ${path.itemId}::uuid, ${body.studyId ?? null}::uuid, ${body.narrative}::text, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  correctReport(
    request: Request,
    path: z.output<typeof itemId>,
    body: z.output<typeof correctBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.correct,
      (h) => Prisma.sql`
      SELECT hospitalflow_radiology.correct_report(
        ${h}::uuid, ${path.itemId}::uuid, ${body.priorReleaseId}::uuid, ${body.reason}::hospitalflow_radiology.correction_reason, ${body.studyId ?? null}::uuid, ${body.narrative}::text, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  submitReport(
    request: Request,
    path: z.output<typeof versionId>,
    body: z.output<typeof versionBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.record,
      (h) => Prisma.sql`
      SELECT hospitalflow_radiology.submit_report(
        ${h}::uuid, ${path.versionId}::uuid, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  verifyReport(
    request: Request,
    path: z.output<typeof versionId>,
    body: z.output<typeof verifyBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.verify,
      (h) => Prisma.sql`
      SELECT hospitalflow_radiology.verify_report(
        ${h}::uuid, ${path.versionId}::uuid, ${body.approve}::boolean, ${body.approve ? null : body.reason}::hospitalflow_radiology.verification_rejection, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  releaseReport(
    request: Request,
    path: z.output<typeof versionId>,
    body: z.output<typeof releaseBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.release,
      (h) => Prisma.sql`
      SELECT hospitalflow_radiology.release_report(
        ${h}::uuid, ${path.versionId}::uuid, ${body.important}::boolean, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }

  acknowledgeReport(
    request: Request,
    path: z.output<typeof releaseId>,
    body: z.output<typeof versionBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.acknowledge,
      (h) => Prisma.sql`
      SELECT hospitalflow_radiology.acknowledge_report(
        ${h}::uuid, ${path.releaseId}::uuid, ${body.version}::integer, ${key}::uuid
      ) AS id`,
    );
  }
}
