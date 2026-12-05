import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import type { Prisma } from '../../generated/prisma/client.js';
import {
  ContextualOperationService,
  type OperationPermissions,
} from './contextual-operation.service.js';
import { requireResource, resourceId } from './resource-input.js';

export const cleaningQueuePermissions = [
  'cleaning.task.read.assigned',
] as const satisfies OperationPermissions;
export const laboratoryOrderPermissions = [
  'laboratory.order.read',
] as const satisfies OperationPermissions;
export const laboratoryReleasePermissions = [
  'laboratory.result.read.released',
] as const satisfies OperationPermissions;
export const emergencyProjectionPermissions = [
  'emergency.handover.review',
] as const satisfies OperationPermissions;

export interface CleaningQueueItem {
  requestId: string;
  taskId: string;
  assignmentId: string;
  locationCode: string;
  priority: string;
  taskStatus: string;
}

export interface LaboratoryOrderContext {
  orderId: string;
  departmentId: string;
  version: number;
  status: string;
}

export interface LaboratoryReleaseContext {
  releaseId: string;
  itemId: string;
  number: number;
  releasedAt: Date;
}

export interface EmergencyProjection {
  submittedAt: string | null;
  handoverRevision: number | null;
  clarificationRequired: boolean;
  careEvidence: Prisma.JsonValue;
}

@Injectable()
export class DomainProjectionService {
  constructor(
    @Inject(ContextualOperationService)
    private readonly operations: ContextualOperationService,
  ) {}

  readCleaningQueue(
    request: Request,
    input: unknown,
  ): Promise<CleaningQueueItem[]> {
    const departmentId = resourceId(input);
    return this.operations.execute(
      request,
      cleaningQueuePermissions,
      (tx, h) =>
        tx.$queryRaw<CleaningQueueItem[]>`
        SELECT q.request_id AS "requestId", q.task_id AS "taskId", q.assignment_id AS "assignmentId",
          q.location_code AS "locationCode", q.priority, q.task_status AS "taskStatus"
        FROM hospitalflow_cleaning.task_queue(${h}::uuid, ${departmentId}::uuid, true, 25) q
      `,
    );
  }

  readLaboratoryOrder(
    request: Request,
    input: unknown,
  ): Promise<LaboratoryOrderContext> {
    const orderId = resourceId(input);
    return this.operations.execute(
      request,
      laboratoryOrderPermissions,
      async (tx, h) => {
        const [order] = await tx.$queryRaw<LaboratoryOrderContext[]>`
        SELECT l.order_id AS "orderId", l.department_id AS "departmentId", l.version, l.status
        FROM hospitalflow_laboratory.read_order(${h}::uuid, ${orderId}::uuid) l
      `;
        return requireResource(order);
      },
    );
  }

  readLaboratoryReleases(
    request: Request,
    input: unknown,
  ): Promise<LaboratoryReleaseContext[]> {
    const orderId = resourceId(input);
    return this.operations.execute(
      request,
      laboratoryReleasePermissions,
      (tx, h) =>
        tx.$queryRaw<LaboratoryReleaseContext[]>`
        SELECT e.release_id AS "releaseId", e.item_id AS "itemId", e.number, e.released_at AS "releasedAt"
        FROM hospitalflow_laboratory.read_released(${h}::uuid, ${orderId}::uuid, false, 25, 0) e
      `,
    );
  }

  readEmergencyHandover(
    request: Request,
    input: unknown,
  ): Promise<EmergencyProjection> {
    const incomingId = resourceId(input);
    return this.operations.execute(
      request,
      emergencyProjectionPermissions,
      async (tx, h) => {
        const [handover] = await tx.$queryRaw<EmergencyProjection[]>`
        SELECT p.submitted_at AS "submittedAt", p.handover_revision AS "handoverRevision",
          p.clarification_required AS "clarificationRequired", p.care_evidence AS "careEvidence"
        FROM hospitalflow_emergency.prehospital_projection(${h}::uuid, ${incomingId}::uuid) p
      `;
        return requireResource(handover);
      },
    );
  }
}
