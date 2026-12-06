import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import type * as z from 'zod';
import { Prisma } from '../../generated/prisma/client.js';
import {
  ContextualOperationService,
  type OperationPermissions,
} from '../contextual-access/contextual-operation.service.js';
import { requireResource } from '../contextual-access/resource-input.js';
import {
  assistedIntakePermissions,
  assignPermissions,
  checklistManagePermissions,
  operationalIntakePermissions,
  patientIntakePermissions,
  priorityPermissions,
  recordPermissions,
  respondPermissions,
  schedulePermissions,
  startPermissions,
  submitPermissions,
  verifyPermissions,
  type assignCleaningBody,
  type checklistOutcomeBody,
  type createChecklistBody,
  type createCleaningScheduleBody,
  type finishCleaningBody,
  type changePriorityBody,
  type inspectionBody,
  type occurrenceBody,
  type operationalCleaningBody,
  type publishChecklistBody,
  type respondCleaningBody,
  type reviseCleaningScheduleBody,
  type taskItemKey,
} from './cleaning-contracts.js';
import { rethrowCleaningFailure } from './cleaning-errors.js';

@Injectable()
export class CleaningCommandsService {
  constructor(
    @Inject(ContextualOperationService)
    private readonly operations: ContextualOperationService,
  ) {}

  private command(
    request: Request,
    permissions: OperationPermissions,
    sql: (h: string) => Prisma.Sql,
  ) {
    return this.operations.mutate(request, 'none', (scope) =>
      this.operations.withinTransaction(scope, permissions, async (tx, h) => {
        const [result] = await tx
          .$queryRaw<{ id: string }[]>(sql(h))
          .catch(rethrowCleaningFailure);
        return requireResource(result).id;
      }),
    );
  }

  createPatientRequest(request: Request, encounterId: string, key: string) {
    return this.command(
      request,
      patientIntakePermissions,
      (h) => Prisma.sql`
      SELECT hospitalflow_cleaning.create_encounter_request(${h}::uuid,${encounterId}::uuid,
        'PATIENT'::hospitalflow_cleaning.request_source,${key}::uuid) AS id`,
    );
  }

  createAssistedRequest(request: Request, encounterId: string, key: string) {
    return this.command(
      request,
      assistedIntakePermissions,
      (h) => Prisma.sql`
      SELECT hospitalflow_cleaning.create_encounter_request(${h}::uuid,${encounterId}::uuid,
        'ASSISTED'::hospitalflow_cleaning.request_source,${key}::uuid) AS id`,
    );
  }

  createOperationalRequest(
    request: Request,
    input: z.output<typeof operationalCleaningBody>,
    key: string,
  ) {
    return this.command(
      request,
      operationalIntakePermissions,
      (h) => Prisma.sql`
      SELECT hospitalflow_cleaning.create_request(${h}::uuid,${input.categoryId}::uuid,${input.locationId}::uuid,
        'OPERATIONAL'::hospitalflow_cleaning.request_source,NULL::uuid,${key}::uuid) AS id`,
    );
  }

  assign(
    request: Request,
    taskId: string,
    input: z.output<typeof assignCleaningBody>,
    key: string,
  ) {
    return this.command(
      request,
      assignPermissions,
      (h) => Prisma.sql`
      SELECT hospitalflow_cleaning.assign_task(${h}::uuid,${taskId}::uuid,${input.workerId}::uuid,
        ${input.replaceActive}::boolean,${input.version}::integer,${key}::uuid) AS id`,
    );
  }

  respond(
    request: Request,
    assignmentId: string,
    input: z.output<typeof respondCleaningBody>,
    key: string,
  ) {
    return this.command(
      request,
      respondPermissions,
      (h) => Prisma.sql`
      SELECT hospitalflow_cleaning.respond_assignment(${h}::uuid,${assignmentId}::uuid,
        ${input.accept}::boolean,${input.version}::integer,${key}::uuid) AS id`,
    );
  }

  start(request: Request, taskId: string, version: number, key: string) {
    return this.command(
      request,
      startPermissions,
      (h) => Prisma.sql`
      SELECT hospitalflow_cleaning.start_task(${h}::uuid,${taskId}::uuid,${version}::integer,${key}::uuid) AS id`,
    );
  }

  record(
    request: Request,
    path: z.output<typeof taskItemKey>,
    input: z.output<typeof checklistOutcomeBody>,
    key: string,
  ) {
    return this.command(
      request,
      recordPermissions,
      (h) => Prisma.sql`
      SELECT hospitalflow_cleaning.record_check(${h}::uuid,${path.taskId}::uuid,${path.attemptId}::uuid,${path.itemId}::uuid,
        ${input.outcome}::hospitalflow_cleaning.check_outcome,${input.version}::integer,${key}::uuid) AS id`,
    );
  }

  submit(request: Request, taskId: string, version: number, key: string) {
    return this.command(
      request,
      submitPermissions,
      (h) => Prisma.sql`
      SELECT hospitalflow_cleaning.submit_completion(${h}::uuid,${taskId}::uuid,${version}::integer,${key}::uuid) AS id`,
    );
  }

  inspect(
    request: Request,
    taskId: string,
    input: z.output<typeof inspectionBody>,
    key: string,
  ) {
    const approval = input.decision === 'APPROVE';
    const reason = input.decision === 'REJECT' ? input.reason : null;
    return this.command(
      request,
      verifyPermissions,
      (h) => Prisma.sql`
      SELECT hospitalflow_cleaning.verify_completion(${h}::uuid,${taskId}::uuid,${approval}::boolean,
        ${reason}::hospitalflow_cleaning.rejection_reason,${input.version}::integer,${key}::uuid) AS id`,
    );
  }

  changePriority(
    request: Request,
    taskId: string,
    input: z.output<typeof changePriorityBody>,
    key: string,
  ) {
    return this.command(
      request,
      priorityPermissions,
      (h) => Prisma.sql`
      SELECT hospitalflow_cleaning.set_priority(${h}::uuid,${taskId}::uuid,${input.priority}::hospitalflow_workflow.priority,
        ${input.requestVersion}::integer,${input.taskVersion}::integer,${key}::uuid) AS id`,
    );
  }

  finish(
    request: Request,
    requestId: string,
    input: z.output<typeof finishCleaningBody>,
    key: string,
  ) {
    return this.command(
      request,
      assignPermissions,
      (h) => Prisma.sql`
      SELECT hospitalflow_cleaning.finish_request(${h}::uuid,${requestId}::uuid,${input.cancel}::boolean,
        ${input.requestVersion}::integer,${input.taskVersion}::integer,${key}::uuid) AS id`,
    );
  }

  createChecklist(
    request: Request,
    input: z.output<typeof createChecklistBody>,
    key: string,
  ) {
    return this.command(
      request,
      checklistManagePermissions,
      (h) => Prisma.sql`
      SELECT hospitalflow_cleaning.configure_checklist(${h}::uuid,${input.categoryId}::uuid,
        ${input.code}::text,${input.name}::text,${key}::uuid) AS id`,
    );
  }

  publishChecklist(
    request: Request,
    templateId: string,
    input: z.output<typeof publishChecklistBody>,
    key: string,
  ) {
    return this.command(
      request,
      checklistManagePermissions,
      (h) => Prisma.sql`
      SELECT hospitalflow_cleaning.publish_checklist(${h}::uuid,${templateId}::uuid,
        ${JSON.stringify(input.items)}::jsonb,${input.version}::integer,${key}::uuid) AS id`,
    );
  }

  saveSchedule(
    request: Request,
    scheduleId: string | null,
    input:
      | z.output<typeof createCleaningScheduleBody>
      | z.output<typeof reviseCleaningScheduleBody>,
    version: number,
    key: string,
  ) {
    return this.command(
      request,
      schedulePermissions,
      (h) => Prisma.sql`
      SELECT hospitalflow_cleaning.save_schedule(${h}::uuid,${scheduleId}::uuid,${input.locationId}::uuid,${input.categoryId}::uuid,
        ${input.active}::boolean,${input.effectiveFrom}::date,${input.effectiveTo}::date,${input.localTime}::time,
        ${input.weekday}::smallint,${version}::integer,${key}::uuid) AS id`,
    );
  }

  generateOccurrence(
    request: Request,
    scheduleId: string,
    input: z.output<typeof occurrenceBody>,
    key: string,
  ) {
    return this.command(
      request,
      schedulePermissions,
      (h) => Prisma.sql`
      SELECT hospitalflow_cleaning.generate_scheduled(${h}::uuid,${scheduleId}::uuid,
        ${input.localDate}::date,${input.version}::integer,${key}::uuid) AS id`,
    );
  }
}
