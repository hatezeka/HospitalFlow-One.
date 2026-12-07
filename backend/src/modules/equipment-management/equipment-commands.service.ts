import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import type * as z from 'zod';
import { Prisma } from '../../generated/prisma/client.js';
import { ApplicationHttpError } from '../../http/application-errors.js';
import type { PermissionMode } from '../authorization/permission-requirements.js';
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
  equipmentPermissions as permissions,
  type activationBody,
  type assignBody,
  type assignmentResponseBody,
  type checklistBody,
  type equipmentCategoryBody,
  type finishBody,
  type inspectionBody,
  type maintenanceBody,
  type maintenancePlanBody,
  type maintenancePlanDecisionBody,
  type preventiveBody,
  type preventiveGenerateBody,
  type priorityBody,
  type registrationBody,
  type relocateBody,
  type reportDefectBody,
  type reservationBody,
  type restrictionBody,
  type stewardBody,
  type submissionBody,
  type verificationBody,
  type workBody,
} from './equipment-contracts.js';

function rethrowEquipmentFailure(error: unknown): never {
  const code = databaseErrorCode(error);
  if (isNativeIdempotencyConflict(error)) {
    throw new ApplicationHttpError('IDEMPOTENCY_CONFLICT');
  }
  const message = databaseErrorMessage(error);
  if (
    code === '40001' &&
    (message === 'Equipment version conflict.' ||
      message === 'Workflow version conflict.')
  ) {
    throw new ApplicationHttpError('EXPECTED_VERSION_CONFLICT');
  }
  if (code === '22023' || code === '22007' || code === '22008') {
    throw new ApplicationHttpError('REQUEST_VALIDATION_FAILED');
  }
  if (code === '23505' || code === '23514' || code === '23P01') {
    throw new ApplicationHttpError('BUSINESS_STATE_CONFLICT');
  }
  throw error;
}

@Injectable()
export class EquipmentCommandsService {
  constructor(
    @Inject(ContextualOperationService)
    private readonly operations: ContextualOperationService,
  ) {}

  private run(
    request: Request,
    required: OperationPermissions,
    statement: (h: string) => Prisma.Sql,
    mode: PermissionMode = 'ALL',
  ) {
    return this.operations.mutate(request, 'none', (scope) =>
      this.operations.withinTransaction(
        scope,
        required,
        async (tx, h) => {
          const [result] = await tx
            .$queryRaw<{ id: string }[]>(statement(h))
            .catch(rethrowEquipmentFailure);
          return requireResource(result?.id);
        },
        mode,
      ),
    );
  }

  configureCategory(
    request: Request,
    body: z.output<typeof equipmentCategoryBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.catalog,
      (h) => Prisma.sql`
      SELECT hospitalflow_equipment.configure_category(
        ${h}::uuid,${body.code}::hospitalflow_equipment.category_code,${body.name}::text,
        ${body.active}::boolean,${body.version}::integer,${key}::uuid
      ) AS id`,
    );
  }

  register(
    request: Request,
    body: z.output<typeof registrationBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.register,
      (h) => Prisma.sql`
      SELECT hospitalflow_equipment.register_asset(
        ${h}::uuid,${body.categoryId}::uuid,${body.assetCode}::text,${body.displayName}::text,
        ${body.manufacturer ?? null}::text,${body.model ?? null}::text,${body.serialNumber ?? null}::text,
        ${body.stewardDepartmentId ?? null}::uuid,${key}::uuid
      ) AS id`,
    );
  }

  assignSteward(
    request: Request,
    assetId: string,
    body: z.output<typeof stewardBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.manage,
      (h) => Prisma.sql`
      SELECT hospitalflow_equipment.assign_steward(
        ${h}::uuid,${assetId}::uuid,${body.departmentId}::uuid,${body.version}::integer,${key}::uuid
      ) AS id`,
    );
  }

  relocate(
    request: Request,
    assetId: string,
    body: z.output<typeof relocateBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.location,
      (h) => Prisma.sql`
      SELECT hospitalflow_equipment.relocate(
        ${h}::uuid,${assetId}::uuid,${body.location?.roomId ?? null}::uuid,
        ${body.location?.floorId ?? null}::uuid,${body.location?.buildingId ?? null}::uuid,
        ${body.location?.departmentId ?? null}::uuid,${body.location?.wardId ?? null}::uuid,
        ${body.version}::integer,${key}::uuid
      ) AS id`,
    );
  }

  activate(
    request: Request,
    assetId: string,
    body: z.output<typeof activationBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.manage,
      (h) => Prisma.sql`
      SELECT hospitalflow_equipment.set_activation(
        ${h}::uuid,${assetId}::uuid,${body.active}::boolean,${body.version}::integer,${key}::uuid
      ) AS id`,
    );
  }

  retire(
    request: Request,
    assetId: string,
    body: z.output<typeof versionBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.retire,
      (h) => Prisma.sql`
      SELECT hospitalflow_equipment.retire(
        ${h}::uuid,${assetId}::uuid,${body.version}::integer,${key}::uuid
      ) AS id`,
    );
  }

  reserve(
    request: Request,
    assetId: string,
    body: z.output<typeof reservationBody>,
    key: string,
  ) {
    return this.run(
      request,
      body.purpose === 'INSPECTION' ? permissions.inspect : permissions.reserve,
      (h) => Prisma.sql`
      SELECT hospitalflow_equipment.reserve(
        ${h}::uuid,${assetId}::uuid,${body.purpose}::hospitalflow_equipment.reservation_purpose,
        ${body.version}::integer,${key}::uuid
      ) AS id`,
    );
  }

  release(
    request: Request,
    assetId: string,
    reservationId: string,
    body: z.output<typeof versionBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.reservation,
      (h) => Prisma.sql`
      SELECT hospitalflow_equipment.release(
        ${h}::uuid,${assetId}::uuid,${reservationId}::uuid,${body.version}::integer,${key}::uuid
      ) AS id`,
      'ANY',
    );
  }

  report(
    request: Request,
    assetId: string,
    body: z.output<typeof reportDefectBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.report,
      (h) => Prisma.sql`
      SELECT hospitalflow_equipment.report_defect(
        ${h}::uuid,${assetId}::uuid,${body.severity}::hospitalflow_equipment.defect_severity,
        ${body.description}::text,${body.version}::integer,${key}::uuid
      ) AS id`,
    );
  }

  restrict(
    request: Request,
    assetId: string,
    body: z.output<typeof restrictionBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.restrict,
      (h) => Prisma.sql`
      SELECT hospitalflow_equipment.restrict_asset(
        ${h}::uuid,${assetId}::uuid,${body.reason}::hospitalflow_equipment.restriction_reason,
        ${body.version}::integer,${key}::uuid
      ) AS id`,
    );
  }

  publishChecklist(
    request: Request,
    categoryId: string,
    body: z.output<typeof checklistBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.catalog,
      (h) => Prisma.sql`
      SELECT hospitalflow_equipment.publish_checklist(
        ${h}::uuid,${categoryId}::uuid,${JSON.stringify(body.items)}::jsonb,${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  inspect(
    request: Request,
    assetId: string,
    body: z.output<typeof inspectionBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.inspect,
      (h) => Prisma.sql`
      SELECT hospitalflow_equipment.record_inspection(
        ${h}::uuid,${assetId}::uuid,${body.reservationId}::uuid,${body.revisionId}::uuid,
        ${JSON.stringify(body.results)}::jsonb,${body.version}::integer,${key}::uuid
      ) AS id`,
    );
  }

  restore(
    request: Request,
    assetId: string,
    body: z.output<typeof submissionBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.restore,
      (h) => Prisma.sql`
      SELECT hospitalflow_equipment.restore_service(
        ${h}::uuid,${assetId}::uuid,${body.inspectionId}::uuid,${body.version}::integer,${key}::uuid
      ) AS id`,
    );
  }

  createWork(
    request: Request,
    body: z.output<typeof maintenanceBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.create,
      (h) => Prisma.sql`
      SELECT hospitalflow_equipment.create_maintenance(
        ${h}::uuid,${body.assetId}::uuid,${body.departmentId}::uuid,
        ${body.kind}::hospitalflow_equipment.work_kind,${body.kind === 'CORRECTIVE' ? body.defectId : null}::uuid,
        ${body.version}::integer,${key}::uuid
      ) AS id`,
    );
  }

  assign(
    request: Request,
    requestId: string,
    body: z.output<typeof assignBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.assign,
      (h) => Prisma.sql`
      SELECT hospitalflow_equipment.assign_task(
        ${h}::uuid,${requestId}::uuid,${body.staffId}::uuid,${body.replaceActive}::boolean,
        ${body.version}::integer,${key}::uuid
      ) AS id`,
    );
  }

  respond(
    request: Request,
    requestId: string,
    assignmentId: string,
    body: z.output<typeof assignmentResponseBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.respond,
      (h) => Prisma.sql`
      SELECT hospitalflow_equipment.respond_assignment(
        ${h}::uuid,${requestId}::uuid,${assignmentId}::uuid,${body.accept}::boolean,
        ${body.version}::integer,${key}::uuid
      ) AS id`,
    );
  }

  priority(
    request: Request,
    requestId: string,
    body: z.output<typeof priorityBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.priority,
      (h) => Prisma.sql`
      SELECT hospitalflow_equipment.set_priority(
        ${h}::uuid,${requestId}::uuid,${body.priority}::hospitalflow_workflow.priority,
        ${body.version}::integer,${key}::uuid
      ) AS id`,
    );
  }

  start(
    request: Request,
    requestId: string,
    body: z.output<typeof versionBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.start,
      (h) => Prisma.sql`
      SELECT hospitalflow_equipment.start_maintenance(
        ${h}::uuid,${requestId}::uuid,${body.version}::integer,${key}::uuid
      ) AS id`,
    );
  }

  record(
    request: Request,
    requestId: string,
    body: z.output<typeof workBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.record,
      (h) => Prisma.sql`
      SELECT hospitalflow_equipment.record_work(
        ${h}::uuid,${requestId}::uuid,${body.description}::text,${body.version}::integer,${key}::uuid
      ) AS id`,
    );
  }

  submit(
    request: Request,
    requestId: string,
    body: z.output<typeof submissionBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.submit,
      (h) => Prisma.sql`
      SELECT hospitalflow_equipment.submit_maintenance(
        ${h}::uuid,${requestId}::uuid,${body.inspectionId}::uuid,${body.version}::integer,${key}::uuid
      ) AS id`,
    );
  }

  verify(
    request: Request,
    requestId: string,
    submissionId: string,
    body: z.output<typeof verificationBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.verify,
      (h) => Prisma.sql`
      SELECT hospitalflow_equipment.verify_repair(
        ${h}::uuid,${requestId}::uuid,${submissionId}::uuid,${body.decision === 'APPROVE'}::boolean,
        ${body.decision === 'REJECT' ? body.reason : null}::hospitalflow_equipment.rejection_reason,
        ${body.version}::integer,${key}::uuid
      ) AS id`,
    );
  }

  finish(
    request: Request,
    requestId: string,
    body: z.output<typeof finishBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.finish,
      (h) => Prisma.sql`
      SELECT hospitalflow_equipment.finish_maintenance(
        ${h}::uuid,${requestId}::uuid,${body.cancel}::boolean,${body.version}::integer,${key}::uuid
      ) AS id`,
    );
  }

  plan(
    request: Request,
    requestId: string,
    body: z.output<typeof maintenancePlanBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.plan,
      (h) => Prisma.sql`
      SELECT hospitalflow_equipment.plan_maintenance_slot(
        ${h}::uuid,${requestId}::uuid,${body.startsAt}::text,${body.endsAt}::text,${body.version}::integer,
        ${key}::uuid
      ) AS id`,
    );
  }

  changePlan(
    request: Request,
    requestId: string,
    reservationId: string,
    body: z.output<typeof maintenancePlanDecisionBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.plan,
      (h) => Prisma.sql`
      SELECT hospitalflow_equipment.change_maintenance_slot(
        ${h}::uuid,${requestId}::uuid,${reservationId}::uuid,${body.decision}::text,
        ${body.version}::integer,${key}::uuid
      ) AS id`,
    );
  }

  configurePreventive(
    request: Request,
    assetId: string,
    body: z.output<typeof preventiveBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.preventive,
      (h) => Prisma.sql`
      SELECT hospitalflow_equipment.configure_schedule(
        ${h}::uuid,${assetId}::uuid,${body.departmentId}::uuid,${body.active}::boolean,
        ${body.startDate}::date,${body.endDate}::date,${body.intervalDays}::integer,
        ${body.version}::integer,${key}::uuid
      ) AS id`,
    );
  }

  generateDue(
    request: Request,
    scheduleId: string,
    body: z.output<typeof preventiveGenerateBody>,
    key: string,
  ) {
    return this.run(
      request,
      permissions.preventive,
      (h) => Prisma.sql`
      SELECT hospitalflow_equipment.generate_due(
        ${h}::uuid,${scheduleId}::uuid,${body.dueDate}::date,${body.version}::integer,${key}::uuid
      ) AS id`,
    );
  }
}
