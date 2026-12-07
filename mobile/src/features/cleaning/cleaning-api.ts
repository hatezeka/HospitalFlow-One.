/**
 * Cleaning and Hygiene calls through the canonical typed client (P16.06).
 *
 * Every call goes through `useHospitalApi()` (verified `X-Hospital-Id`,
 * context abort, stale-response discard, central revocation handling).
 * Every command carries the caller's Idempotency-Key of ONE logical action
 * and the expected task / request / schedule / template version from the
 * authoritative record. Nothing is retried here. No legacy table
 * (`kerkesat_pastrimit`) and no direct database access is used.
 */
import { useMemo } from 'react';

import type { LocalDate } from '@/design-system/components/forms/date-time-values';
import type { ApiResult } from '@/services/api/client/api-client';
import type { CursorPage } from '@/services/pagination/cursor-pagination';
import { useHospitalApi } from '@/session/SessionProvider';

import { mapResource, pageOf, pageQuery, type HospitalCall } from '../care/api-helpers';
import type { CleaningRequestPerspective, CleaningTaskPerspective } from '../ops/ops-access';
import { pageValidator, resourceValidator } from '../patient/patient-contracts';
import {
  toAssignment,
  toAssignmentIdResult,
  toAttempt,
  toAttemptIdResult,
  toCategory,
  toChecklistRevision,
  toChecklistTemplate,
  toCleaningDepartment,
  toCleaningRequest,
  toCleaningTask,
  toCleaningWorker,
  toLocation,
  toOccurrence,
  toRequestEvent,
  toRequestIdResult,
  toResultIdResult,
  toRevisionIdResult,
  toSchedule,
  toScheduleIdResult,
  toTaskChecklist,
  toTaskIdResult,
  toTemplateIdResult,
  toVerificationIdResult,
  toWorkerContext,
  type ChecklistRevision,
  type ChecklistTemplate,
  type CleaningAssignment,
  type CleaningAttempt,
  type CleaningCategoryRow,
  type CleaningDepartment,
  type CleaningLocation,
  type CleaningOccurrence,
  type CleaningPriority,
  type CleaningRequest,
  type CleaningRequestEvent,
  type CleaningRequestStatus,
  type CleaningSchedule,
  type CleaningTask,
  type CleaningTaskStatus,
  type CleaningWorker,
  type CleaningWorkerContext,
  type ItemOutcome,
  type RejectionReason,
  type TaskChecklist,
} from './cleaning-contracts';

type PageRequest = { cursor: string | null; limit: number };

export type ScheduleFields = {
  readonly locationId: string;
  readonly categoryId: string;
  readonly active: boolean;
  readonly effectiveFrom: LocalDate;
  readonly effectiveTo: LocalDate;
  /** `HH:mm:ss` hospital wall-clock time. */
  readonly localTime: string;
  /** ISO 1..7, or null for a daily schedule. */
  readonly weekday: number | null;
};

/** One logical Cleaning mutation (contract operations only). */
export type CleaningAction =
  | { readonly kind: 'createSelf' | 'createAssisted'; readonly encounterId: string }
  | { readonly kind: 'createOperational'; readonly locationId: string; readonly categoryId: string }
  | { readonly kind: 'finish'; readonly requestId: string; readonly cancel: boolean; readonly taskVersion: number; readonly requestVersion: number }
  | { readonly kind: 'assign'; readonly taskId: string; readonly version: number; readonly workerId: string; readonly replaceActive: boolean }
  | { readonly kind: 'respond'; readonly assignmentId: string; readonly version: number; readonly accept: boolean }
  | { readonly kind: 'start' | 'submit'; readonly taskId: string; readonly version: number }
  | { readonly kind: 'recordItem'; readonly taskId: string; readonly attemptId: string; readonly itemId: string; readonly version: number; readonly outcome: ItemOutcome }
  | { readonly kind: 'approve'; readonly taskId: string; readonly version: number }
  | { readonly kind: 'reject'; readonly taskId: string; readonly version: number; readonly reason: RejectionReason }
  | { readonly kind: 'priority'; readonly taskId: string; readonly priority: CleaningPriority; readonly taskVersion: number; readonly requestVersion: number }
  | ({ readonly kind: 'createSchedule' } & ScheduleFields)
  | ({ readonly kind: 'reviseSchedule'; readonly scheduleId: string; readonly version: number } & ScheduleFields)
  | { readonly kind: 'generateOccurrence'; readonly scheduleId: string; readonly version: number; readonly localDate: LocalDate }
  | { readonly kind: 'createTemplate'; readonly categoryId: string; readonly code: string; readonly name: string }
  | {
      readonly kind: 'publishRevision';
      readonly templateId: string;
      readonly version: number;
      readonly items: readonly { readonly code: string; readonly label: string; readonly mandatory: boolean }[];
    };

export type CleaningActionResult = { readonly id: string };

const idResult = (r: ApiResult<{ readonly data: unknown }>, project: (v: unknown) => string | null): ApiResult<CleaningActionResult> =>
  r.ok ? { ...r, data: { id: project(r.data.data)! } } : r;

const scheduleBody = (a: ScheduleFields) => ({
  locationId: a.locationId,
  categoryId: a.categoryId,
  active: a.active,
  effectiveFrom: a.effectiveFrom,
  effectiveTo: a.effectiveTo,
  localTime: a.localTime,
  weekday: a.weekday,
});

export function createCleaningApi(call: HospitalCall) {
  return {
    // ---- requests (patient, nurse, operational)
    requestsPage:
      (perspective: CleaningRequestPerspective, status: CleaningRequestStatus | null) =>
      (request: PageRequest): Promise<CursorPage<CleaningRequest>> =>
        pageOf(
          call('listCleaningRequests', { query: { ...pageQuery(request.cursor, request.limit), perspective, ...(status ? { status } : {}) }, validate: pageValidator(toCleaningRequest) }),
          toCleaningRequest,
        ),
    request: async (requestId: string, perspective: CleaningRequestPerspective): Promise<ApiResult<CleaningRequest>> =>
      mapResource(await call('getCleaningRequest', { pathParams: { requestId }, query: { perspective }, validate: resourceValidator(toCleaningRequest) }), toCleaningRequest),
    requestHistoryPage:
      (requestId: string) =>
      (request: PageRequest): Promise<CursorPage<CleaningRequestEvent>> =>
        pageOf(call('listCleaningRequestHistory', { pathParams: { requestId }, query: pageQuery(request.cursor, request.limit), validate: pageValidator(toRequestEvent) }), toRequestEvent),
    categoriesPage:
      (departmentId: string) =>
      (request: PageRequest): Promise<CursorPage<CleaningCategoryRow>> =>
        pageOf(call('listCleaningCategories', { pathParams: { departmentId }, query: pageQuery(request.cursor, request.limit), validate: pageValidator(toCategory) }), toCategory),
    locationsPage:
      (departmentId: string) =>
      (request: PageRequest): Promise<CursorPage<CleaningLocation>> =>
        pageOf(call('listCleaningLocations', { pathParams: { departmentId }, query: pageQuery(request.cursor, request.limit), validate: pageValidator(toLocation) }), toLocation),

    // ---- professional contexts
    workerContextPage: (request: PageRequest): Promise<CursorPage<CleaningWorkerContext>> =>
      pageOf(call('listOwnCleaningWorkerContext', { query: pageQuery(request.cursor, request.limit), validate: pageValidator(toWorkerContext) }), toWorkerContext),
    /** INT-01: departments of an authorized supervisor, with or without a worker record. */
    supervisorDepartmentsPage: (request: PageRequest): Promise<CursorPage<CleaningDepartment>> =>
      pageOf(call('listOwnCleaningSupervisorDepartments', { query: pageQuery(request.cursor, request.limit), validate: pageValidator(toCleaningDepartment) }), toCleaningDepartment),

    // ---- tasks
    tasksPage:
      (departmentId: string, perspective: CleaningTaskPerspective, status: CleaningTaskStatus | null) =>
      (request: PageRequest): Promise<CursorPage<CleaningTask>> =>
        pageOf(
          call('listCleaningTasks', {
            pathParams: { departmentId },
            query: { ...pageQuery(request.cursor, request.limit), perspective, ...(status ? { status } : {}) },
            validate: pageValidator(toCleaningTask),
          }),
          toCleaningTask,
        ),
    task: async (taskId: string, perspective: CleaningTaskPerspective): Promise<ApiResult<CleaningTask>> =>
      mapResource(await call('getCleaningTask', { pathParams: { taskId }, query: { perspective }, validate: resourceValidator(toCleaningTask) }), toCleaningTask),
    workersPage:
      (departmentId: string) =>
      (request: PageRequest): Promise<CursorPage<CleaningWorker>> =>
        pageOf(call('listEligibleCleaningWorkers', { pathParams: { departmentId }, query: pageQuery(request.cursor, request.limit), validate: pageValidator(toCleaningWorker) }), toCleaningWorker),
    assignmentsPage:
      (taskId: string, perspective: CleaningTaskPerspective) =>
      (request: PageRequest): Promise<CursorPage<CleaningAssignment>> =>
        pageOf(
          call('listCleaningAssignments', { pathParams: { taskId }, query: { ...pageQuery(request.cursor, request.limit), perspective }, validate: pageValidator(toAssignment) }),
          toAssignment,
        ),
    attemptsPage:
      (taskId: string, perspective: CleaningTaskPerspective) =>
      (request: PageRequest): Promise<CursorPage<CleaningAttempt>> =>
        pageOf(call('listCleaningAttempts', { pathParams: { taskId }, query: { ...pageQuery(request.cursor, request.limit), perspective }, validate: pageValidator(toAttempt) }), toAttempt),
    checklist: async (taskId: string, perspective: CleaningTaskPerspective, attemptId: string | null): Promise<ApiResult<TaskChecklist>> =>
      mapResource(
        await call('getCleaningTaskChecklist', {
          pathParams: { taskId },
          query: { perspective, ...(attemptId ? { attemptId } : {}) },
          validate: resourceValidator(toTaskChecklist),
        }),
        toTaskChecklist,
      ),
    inspectionsPage:
      (departmentId: string) =>
      (request: PageRequest): Promise<CursorPage<CleaningTask>> =>
        pageOf(call('listPendingCleaningInspections', { pathParams: { departmentId }, query: pageQuery(request.cursor, request.limit), validate: pageValidator(toCleaningTask) }), toCleaningTask),

    // ---- schedules and occurrences
    schedulesPage:
      (departmentId: string) =>
      (request: PageRequest): Promise<CursorPage<CleaningSchedule>> =>
        pageOf(call('listCleaningSchedules', { pathParams: { departmentId }, query: pageQuery(request.cursor, request.limit), validate: pageValidator(toSchedule) }), toSchedule),
    schedule: async (scheduleId: string): Promise<ApiResult<CleaningSchedule>> =>
      mapResource(await call('getCleaningSchedule', { pathParams: { scheduleId }, validate: resourceValidator(toSchedule) }), toSchedule),
    scheduleRevisionsPage:
      (scheduleId: string) =>
      (request: PageRequest): Promise<CursorPage<CleaningSchedule>> =>
        pageOf(call('listCleaningScheduleRevisions', { pathParams: { scheduleId }, query: pageQuery(request.cursor, request.limit), validate: pageValidator(toSchedule) }), toSchedule),
    occurrencesPage:
      (scheduleId: string) =>
      (request: PageRequest): Promise<CursorPage<CleaningOccurrence>> =>
        pageOf(call('listCleaningOccurrences', { pathParams: { scheduleId }, query: pageQuery(request.cursor, request.limit), validate: pageValidator(toOccurrence) }), toOccurrence),

    // ---- checklist catalogue (HOSPITAL_ADMIN + cleaning.checklist.manage)
    templatesPage: (request: PageRequest): Promise<CursorPage<ChecklistTemplate>> =>
      pageOf(call('listCleaningChecklistTemplates', { query: pageQuery(request.cursor, request.limit), validate: pageValidator(toChecklistTemplate) }), toChecklistTemplate),
    revisionsPage:
      (templateId: string) =>
      (request: PageRequest): Promise<CursorPage<ChecklistRevision>> =>
        pageOf(call('listCleaningChecklistRevisions', { pathParams: { templateId }, query: pageQuery(request.cursor, request.limit), validate: pageValidator(toChecklistRevision) }), toChecklistRevision),

    /** Runs ONE logical action with its Idempotency-Key. Never retries. */
    run: async (a: CleaningAction, idempotencyKey: string): Promise<ApiResult<CleaningActionResult>> => {
      switch (a.kind) {
        case 'createSelf':
          return idResult(await call('createOwnCleaningRequest', { idempotencyKey, body: { encounterId: a.encounterId }, validate: resourceValidator(toRequestIdResult) }), toRequestIdResult);
        case 'createAssisted':
          return idResult(await call('createNurseAssistedCleaningRequest', { idempotencyKey, body: { encounterId: a.encounterId }, validate: resourceValidator(toRequestIdResult) }), toRequestIdResult);
        case 'createOperational':
          return idResult(
            await call('createOperationalCleaningRequest', { idempotencyKey, body: { locationId: a.locationId, categoryId: a.categoryId }, validate: resourceValidator(toRequestIdResult) }),
            toRequestIdResult,
          );
        case 'finish':
          return idResult(
            await call('finishCleaningRequest', {
              idempotencyKey,
              pathParams: { requestId: a.requestId },
              body: { cancel: a.cancel, taskVersion: a.taskVersion, requestVersion: a.requestVersion },
              validate: resourceValidator(toRequestIdResult),
            }),
            toRequestIdResult,
          );
        case 'assign':
          return idResult(
            await call('assignCleaningWorker', {
              idempotencyKey,
              pathParams: { taskId: a.taskId },
              body: { version: a.version, workerId: a.workerId, replaceActive: a.replaceActive },
              validate: resourceValidator(toAssignmentIdResult),
            }),
            toAssignmentIdResult,
          );
        case 'respond':
          return idResult(
            await call('respondToCleaningAssignment', {
              idempotencyKey,
              pathParams: { assignmentId: a.assignmentId },
              body: { version: a.version, accept: a.accept },
              validate: resourceValidator(toAssignmentIdResult),
            }),
            toAssignmentIdResult,
          );
        case 'start':
          return idResult(await call('startCleaningTask', { idempotencyKey, pathParams: { taskId: a.taskId }, body: { version: a.version }, validate: resourceValidator(toAttemptIdResult) }), toAttemptIdResult);
        case 'submit':
          return idResult(
            await call('submitCleaningForInspection', { idempotencyKey, pathParams: { taskId: a.taskId }, body: { version: a.version }, validate: resourceValidator(toVerificationIdResult) }),
            toVerificationIdResult,
          );
        case 'recordItem':
          return idResult(
            await call('recordCleaningChecklistItem', {
              idempotencyKey,
              pathParams: { taskId: a.taskId, attemptId: a.attemptId, itemId: a.itemId },
              body: { version: a.version, outcome: a.outcome },
              validate: resourceValidator(toResultIdResult),
            }),
            toResultIdResult,
          );
        case 'approve':
          return idResult(
            await call('decideCleaningInspection', {
              idempotencyKey,
              pathParams: { taskId: a.taskId },
              body: { version: a.version, decision: 'APPROVE' },
              validate: resourceValidator(toVerificationIdResult),
            }),
            toVerificationIdResult,
          );
        case 'reject':
          return idResult(
            await call('decideCleaningInspection', {
              idempotencyKey,
              pathParams: { taskId: a.taskId },
              body: { version: a.version, decision: 'REJECT', reason: a.reason },
              validate: resourceValidator(toVerificationIdResult),
            }),
            toVerificationIdResult,
          );
        case 'priority':
          return idResult(
            await call('changeCleaningPriority', {
              idempotencyKey,
              pathParams: { taskId: a.taskId },
              body: { priority: a.priority, taskVersion: a.taskVersion, requestVersion: a.requestVersion },
              validate: resourceValidator(toTaskIdResult),
            }),
            toTaskIdResult,
          );
        case 'createSchedule':
          return idResult(await call('createCleaningSchedule', { idempotencyKey, body: scheduleBody(a), validate: resourceValidator(toScheduleIdResult) }), toScheduleIdResult);
        case 'reviseSchedule':
          return idResult(
            await call('reviseCleaningSchedule', {
              idempotencyKey,
              pathParams: { scheduleId: a.scheduleId },
              body: { version: a.version, ...scheduleBody(a) },
              validate: resourceValidator(toScheduleIdResult),
            }),
            toScheduleIdResult,
          );
        case 'generateOccurrence':
          return idResult(
            await call('generateCleaningOccurrence', {
              idempotencyKey,
              pathParams: { scheduleId: a.scheduleId },
              body: { version: a.version, localDate: a.localDate },
              validate: resourceValidator(toRequestIdResult),
            }),
            toRequestIdResult,
          );
        case 'createTemplate':
          return idResult(
            await call('createCleaningChecklistTemplate', { idempotencyKey, body: { categoryId: a.categoryId, code: a.code, name: a.name }, validate: resourceValidator(toTemplateIdResult) }),
            toTemplateIdResult,
          );
        case 'publishRevision':
          return idResult(
            await call('publishCleaningChecklistRevision', {
              idempotencyKey,
              pathParams: { templateId: a.templateId },
              body: { version: a.version, items: a.items.map((i) => ({ code: i.code, label: i.label, mandatory: i.mandatory })) },
              validate: resourceValidator(toRevisionIdResult),
            }),
            toRevisionIdResult,
          );
      }
    },
  };
}

export type CleaningApi = ReturnType<typeof createCleaningApi>;

export function useCleaningApi(): CleaningApi {
  const call = useHospitalApi();
  return useMemo(() => createCleaningApi(call), [call]);
}

/**
 * Same logical mutation ⇔ the same payload, compared structurally (a
 * checklist revision carries an item array). Only then is the
 * Idempotency-Key reused.
 */
export function sameCleaningAction(a: CleaningAction, b: CleaningAction): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
