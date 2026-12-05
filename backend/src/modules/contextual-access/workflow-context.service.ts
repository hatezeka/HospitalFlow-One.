import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import type { HospitalTransaction } from '../hospital-context/hospital-context.service.js';
import {
  ContextualOperationService,
  type OperationPermissions,
} from './contextual-operation.service.js';
import {
  expectedVersion,
  requireResource,
  resourceId,
} from './resource-input.js';
import { rethrowWorkflowFailure } from './workflow-errors.js';

export const taskContextPermissions = [
  'workflow.task.read.assigned',
] as const satisfies OperationPermissions;
export const startTaskPermissions = [
  ...taskContextPermissions,
  'workflow.task.execute',
] as const satisfies OperationPermissions;
export const cancelTaskPermissions = [
  'workflow.task.cancel',
] as const satisfies OperationPermissions;
export const createRequestPermissions = [
  'workflow.request.create',
] as const satisfies OperationPermissions;
export const createTaskPermissions = [
  'workflow.task.create',
] as const satisfies OperationPermissions;

interface RequestedTask {
  requestId: unknown;
  taskId: unknown;
}

interface TaskCommand {
  taskId: unknown;
  version: unknown;
  retryKey: unknown;
}

type RequestCreation =
  | { category: 'CLEANING'; roomId: string }
  | {
      category: 'PATIENT_ASSISTANCE';
      patientId: string;
      encounterId: string;
      roomId?: string;
    };

interface InitialTask {
  requestId: string;
  taskCode: string;
  departmentId: string | null;
  retryKey: string;
}

export interface TaskContext {
  requestId: string;
  taskId: string;
  status: string;
  version: number;
}

export interface AssignmentContext {
  taskId: string;
  assignmentId: string;
  status: string;
}

@Injectable()
export class WorkflowContextService {
  constructor(
    @Inject(ContextualOperationService)
    private readonly operations: ContextualOperationService,
  ) {}

  readTask(request: Request, input: RequestedTask): Promise<TaskContext> {
    const requestId = resourceId(input.requestId);
    const taskId = resourceId(input.taskId);
    return this.operations.execute(
      request,
      taskContextPermissions,
      async (tx, h) => {
        const [task] = await tx.$queryRaw<TaskContext[]>`
        SELECT t.id AS "taskId", t.request_id AS "requestId", t.status::text, t.version
        FROM hospitalflow_workflow.tasks t
        WHERE t.hospital_id = ${h}::uuid AND t.id = ${taskId}::uuid AND t.request_id = ${requestId}::uuid
      `;
        return requireResource(task);
      },
    );
  }

  readAssignment(
    request: Request,
    input: RequestedTask & { assignmentId: unknown },
  ): Promise<AssignmentContext> {
    const requestId = resourceId(input.requestId);
    const taskId = resourceId(input.taskId);
    const assignmentId = resourceId(input.assignmentId);
    return this.operations.execute(
      request,
      taskContextPermissions,
      async (tx, h) => {
        const [assignment] = await tx.$queryRaw<AssignmentContext[]>`
        SELECT a.id AS "assignmentId", a.task_id AS "taskId", a.status::text
        FROM hospitalflow_workflow.task_assignments a
        JOIN hospitalflow_workflow.tasks t ON t.hospital_id = a.hospital_id AND t.id = a.task_id
        WHERE a.hospital_id = ${h}::uuid AND a.id = ${assignmentId}::uuid
          AND a.staff_id = hospitalflow_care.current_staff(a.hospital_id) AND a.ended_at IS NULL
          AND t.id = ${taskId}::uuid AND t.request_id = ${requestId}::uuid
      `;
        return requireResource(assignment);
      },
    );
  }

  startTask(
    request: Request,
    input: RequestedTask & { version: unknown; retryKey: unknown },
  ): Promise<{ taskId: string }> {
    const requestId = resourceId(input.requestId);
    const taskId = resourceId(input.taskId);
    const version = expectedVersion(input.version);
    const retryKey = resourceId(input.retryKey);
    return this.operations.mutate(request, 'confirmed-rollback', (scope) =>
      this.operations.withinTransaction(
        scope,
        startTaskPermissions,
        async (tx, h) => {
          const [result] = await tx.$queryRaw<{ taskId: string }[]>`
        SELECT hospitalflow_workflow.advance_task(
          t.hospital_id, t.id, 'START'::text, ${version}::integer, ${retryKey}::uuid
        ) AS "taskId"
        FROM hospitalflow_workflow.tasks t
        WHERE t.hospital_id = ${h}::uuid AND t.id = ${taskId}::uuid AND t.request_id = ${requestId}::uuid
      `.catch(rethrowWorkflowFailure);
          return requireResource(result);
        },
      ),
    );
  }

  submitTask(request: Request, input: TaskCommand) {
    return this.advanceTask(request, input, 'SUBMIT');
  }

  completeTask(request: Request, input: TaskCommand) {
    return this.advanceTask(request, input, 'COMPLETE');
  }

  cancelTask(request: Request, input: TaskCommand) {
    return this.advanceTask(request, input, 'CANCEL');
  }

  private advanceTask(
    request: Request,
    input: TaskCommand,
    action: 'SUBMIT' | 'COMPLETE' | 'CANCEL',
  ): Promise<{ taskId: string }> {
    const taskId = resourceId(input.taskId);
    const version = expectedVersion(input.version);
    const retryKey = resourceId(input.retryKey);
    const permissions =
      action === 'CANCEL' ? cancelTaskPermissions : startTaskPermissions;
    return this.operations.mutate(request, 'none', (scope) =>
      this.operations.withinTransaction(scope, permissions, async (tx, h) => {
        const [result] = await tx.$queryRaw<{ taskId: string }[]>`
          SELECT hospitalflow_workflow.advance_task(
            ${h}::uuid, ${taskId}::uuid, ${action}::text, ${version}::integer, ${retryKey}::uuid
          ) AS "taskId"
        `.catch(rethrowWorkflowFailure);
        return requireResource(result);
      }),
    );
  }

  createRoomRequest(
    scope: HospitalTransaction,
    input: { roomId: string; retryKey: string },
  ) {
    return this.createRequest(scope, { ...input, category: 'CLEANING' });
  }

  createRequest(
    scope: HospitalTransaction,
    input: RequestCreation & { retryKey: string },
  ): Promise<string> {
    const patient =
      input.category === 'PATIENT_ASSISTANCE' ? input.patientId : null;
    const encounter =
      input.category === 'PATIENT_ASSISTANCE' ? input.encounterId : null;
    return this.operations.withinTransaction(
      scope,
      createRequestPermissions,
      async (tx, hospitalId) => {
        const [result] = await tx.$queryRaw<{ requestId: string }[]>`
          SELECT hospitalflow_workflow.create_request(
            ${hospitalId}::uuid, ${input.category}::text, ${patient}::uuid, ${encounter}::uuid,
            NULL::uuid, NULL::uuid, ${input.roomId ?? null}::uuid, ${input.retryKey}::uuid
          ) AS "requestId"
        `.catch(rethrowWorkflowFailure);
        return requireResource(result).requestId;
      },
    );
  }

  createInitialTask(scope: HospitalTransaction, input: InitialTask) {
    return this.createTask(scope, {
      ...input,
      required: true,
      requiresVerification: false,
      version: 0,
    });
  }

  createTaskInRequest(
    request: Request,
    input: InitialTask & {
      required: boolean;
      requiresVerification: boolean;
      version: number;
    },
  ) {
    return this.operations.mutate(request, 'none', async (scope) => ({
      taskId: await this.createTask(scope, input),
    }));
  }

  createTask(
    scope: HospitalTransaction,
    input: InitialTask & {
      required: boolean;
      requiresVerification: boolean;
      version: number;
    },
  ): Promise<string> {
    return this.operations.withinTransaction(
      scope,
      createTaskPermissions,
      async (tx, hospitalId) => {
        const [result] = await tx.$queryRaw<{ taskId: string }[]>`
          SELECT hospitalflow_workflow.create_task(
            ${hospitalId}::uuid, ${input.requestId}::uuid, ${input.taskCode}::text,
            ${input.departmentId}::uuid, ${input.required}::boolean,
            ${input.requiresVerification}::boolean, ${input.version}::integer, ${input.retryKey}::uuid
          ) AS "taskId"
        `.catch(rethrowWorkflowFailure);
        return requireResource(result).taskId;
      },
    );
  }
}
