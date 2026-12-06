/**
 * Nurse workspace calls through the canonical typed client (P16.05).
 *
 * Every call goes through `useHospitalApi()` (Bearer token, verified
 * `X-Hospital-Id`, request id, context abort signal, stale-response discard,
 * central revocation handling). Every mutation carries the caller-supplied
 * Idempotency-Key of ONE logical action and the `version` the contract
 * requires; nothing is retried here. Results live in component memory only.
 */
import { useMemo } from 'react';

import type { ApiResult } from '@/services/api/client/api-client';
import type { CursorPage } from '@/services/pagination/cursor-pagination';
import { useHospitalApi } from '@/session/SessionProvider';

import { mapResource, pageOf, pageQuery, type HospitalCall } from '../care/api-helpers';
import { pageValidator, resourceValidator } from '../patient/patient-contracts';
import {
  toAssignmentIdResult,
  toAssistanceAssignment,
  toCareTeamMember,
  toDoctorReview,
  toEscalationIdResult,
  toNursingContext,
  toNursingDepartment,
  toNursingEncounter,
  toNursingPatient,
  toPatientAssistance,
  toResponseIdResult,
  toReviewIdResult,
  toTaskEscalation,
  toTaskIdResult,
  toWorkflowTask,
  type AssistanceAssignment,
  type CareTeamMember,
  type ClarificationAnswer,
  type DoctorReview,
  type EscalationReason,
  type NursingContext,
  type NursingDepartment,
  type NursingEncounter,
  type NursingPatient,
  type PatientAssistance,
  type TaskEscalation,
  type WorkflowTask,
} from './nursing-contracts';

type PageRequest = { cursor: string | null; limit: number };

/** The nursing and workflow mutations the Nurse UI may start (contract operations). */
export type NursingAction =
  | { readonly kind: 'accept'; readonly assignmentId: string; readonly version: number }
  | { readonly kind: 'reject'; readonly assignmentId: string; readonly version: number }
  | { readonly kind: 'start'; readonly requestId: string; readonly taskId: string; readonly version: number }
  | { readonly kind: 'submit'; readonly taskId: string; readonly version: number }
  | { readonly kind: 'complete'; readonly taskId: string; readonly version: number }
  | { readonly kind: 'escalate'; readonly taskId: string; readonly version: number; readonly destinationDepartmentId: string; readonly reason: EscalationReason }
  | {
      readonly kind: 'requestReview';
      readonly taskId: string;
      readonly version: number;
      readonly destinationDepartmentId: string;
      readonly reason: EscalationReason;
      readonly doctorStaffId: string;
    }
  | { readonly kind: 'acknowledge'; readonly responseId: string; readonly version: number }
  | { readonly kind: 'clarify'; readonly responseId: string; readonly version: number; readonly answer: ClarificationAnswer }
  | { readonly kind: 'resolve'; readonly reviewId: string; readonly version: number };

/** Server identifier returned by a confirmed action. */
export type ActionResult = { readonly id: string };

const idResult = (r: ApiResult<{ readonly data: unknown }>, project: (v: unknown) => string | null): ApiResult<ActionResult> =>
  r.ok ? { ...r, data: { id: project(r.data.data)! } } : r;

export function createNursingApi(call: HospitalCall) {
  return {
    context: async (): Promise<ApiResult<NursingContext>> =>
      mapResource(await call('readOwnNursingContext', { validate: resourceValidator(toNursingContext) }), toNursingContext),

    departmentsPage: (request: PageRequest): Promise<CursorPage<NursingDepartment>> =>
      pageOf(
        call('listOwnNursingDepartmentAssignments', { query: pageQuery(request.cursor, request.limit), validate: pageValidator(toNursingDepartment) }),
        toNursingDepartment,
      ),

    /** First page (≤100) of own department assignments, used as escalation destinations. */
    departments: async (): Promise<ApiResult<readonly NursingDepartment[]>> => {
      const r = await call('listOwnNursingDepartmentAssignments', { query: { limit: '100' }, validate: pageValidator(toNursingDepartment) });
      return r.ok ? { ...r, data: r.data.data.map((row) => toNursingDepartment(row)!) } : r;
    },

    tasksPage: (status: string | null) => (request: PageRequest): Promise<CursorPage<WorkflowTask>> =>
      pageOf(
        call('listAssignedWorkflowTasks', {
          query: { ...pageQuery(request.cursor, request.limit), ...(status ? { status: status as 'PENDING' } : {}) },
          validate: pageValidator(toWorkflowTask),
        }),
        toWorkflowTask,
      ),

    patientsPage: (request: PageRequest): Promise<CursorPage<NursingPatient>> =>
      pageOf(call('listNursingAssignedPatients', { query: pageQuery(request.cursor, request.limit), validate: pageValidator(toNursingPatient) }), toNursingPatient),

    encountersPage: (patientId: string, status: 'REGISTERED' | 'ACTIVE' | null) => (request: PageRequest): Promise<CursorPage<NursingEncounter>> =>
      pageOf(
        call('listNursingAssignedEncounters', {
          pathParams: { patientId },
          query: { ...pageQuery(request.cursor, request.limit), ...(status ? { status } : {}) },
          validate: pageValidator(toNursingEncounter),
        }),
        toNursingEncounter,
      ),

    assignmentsPage: (scope: 'current' | 'history') => (request: PageRequest): Promise<CursorPage<AssistanceAssignment>> =>
      pageOf(
        call('listNursingAssistanceAssignments', { query: { ...pageQuery(request.cursor, request.limit), scope }, validate: pageValidator(toAssistanceAssignment) }),
        toAssistanceAssignment,
      ),

    /** The assignment rows of one request (current scope), first page only. */
    assignmentsForRequest: async (requestId: string): Promise<ApiResult<readonly AssistanceAssignment[]>> => {
      const r = await call('listNursingAssistanceAssignments', { query: { limit: '20', scope: 'current', requestId }, validate: pageValidator(toAssistanceAssignment) });
      return r.ok ? { ...r, data: r.data.data.map((row) => toAssistanceAssignment(row)!) } : r;
    },

    assistance: async (requestId: string): Promise<ApiResult<PatientAssistance>> =>
      mapResource(await call('readNursingAssignedPatientAssistance', { pathParams: { requestId }, validate: resourceValidator(toPatientAssistance) }), toPatientAssistance),

    /** Physicians and nurses on the encounter's current care team (identifiers only). */
    careTeam: async (encounterId: string): Promise<ApiResult<readonly CareTeamMember[]>> => {
      const r = await call('listEncounterCareTeam', { pathParams: { encounterId }, query: { limit: '100', scope: 'current' }, validate: pageValidator(toCareTeamMember) });
      return r.ok ? { ...r, data: r.data.data.map((row) => toCareTeamMember(row)!) } : r;
    },

    task: async (taskId: string): Promise<ApiResult<WorkflowTask>> =>
      mapResource(await call('readWorkflowTask', { pathParams: { taskId }, validate: resourceValidator(toWorkflowTask) }), toWorkflowTask),

    escalations: async (taskId: string): Promise<ApiResult<readonly TaskEscalation[]>> => {
      const r = await call('listWorkflowTaskEscalations', { pathParams: { taskId }, query: { limit: '20' }, validate: pageValidator(toTaskEscalation) });
      return r.ok ? { ...r, data: r.data.data.map((row) => toTaskEscalation(row)!) } : r;
    },

    review: async (reviewId: string): Promise<ApiResult<DoctorReview>> =>
      mapResource(await call('readNursingDoctorReview', { pathParams: { reviewId }, validate: resourceValidator(toDoctorReview) }), toDoctorReview),

    /** Runs ONE logical action with its Idempotency-Key. Never retries. */
    run: async (action: NursingAction, idempotencyKey: string): Promise<ApiResult<ActionResult>> => {
      const common = { idempotencyKey };
      switch (action.kind) {
        case 'accept':
          return idResult(await call('acceptWorkflowAssignment', { ...common, pathParams: { assignmentId: action.assignmentId }, body: { version: action.version }, validate: resourceValidator(toAssignmentIdResult) }), toAssignmentIdResult);
        case 'reject':
          return idResult(await call('rejectWorkflowAssignment', { ...common, pathParams: { assignmentId: action.assignmentId }, body: { version: action.version }, validate: resourceValidator(toAssignmentIdResult) }), toAssignmentIdResult);
        case 'start':
          return idResult(
            await call('startWorkflowTask', { ...common, pathParams: { requestId: action.requestId, taskId: action.taskId }, body: { version: action.version }, validate: resourceValidator(toTaskIdResult) }),
            toTaskIdResult,
          );
        case 'submit':
          return idResult(await call('submitWorkflowTask', { ...common, pathParams: { taskId: action.taskId }, body: { version: action.version }, validate: resourceValidator(toTaskIdResult) }), toTaskIdResult);
        case 'complete':
          return idResult(await call('completeWorkflowTask', { ...common, pathParams: { taskId: action.taskId }, body: { version: action.version }, validate: resourceValidator(toTaskIdResult) }), toTaskIdResult);
        case 'escalate':
          return idResult(
            await call('escalateWorkflowTask', {
              ...common,
              pathParams: { taskId: action.taskId },
              body: { version: action.version, destinationDepartmentId: action.destinationDepartmentId, reason: action.reason },
              validate: resourceValidator(toEscalationIdResult),
            }),
            toEscalationIdResult,
          );
        case 'requestReview':
          return idResult(
            await call('requestNursingDoctorReview', {
              ...common,
              pathParams: { taskId: action.taskId },
              body: { version: action.version, destinationDepartmentId: action.destinationDepartmentId, reason: action.reason, doctorStaffId: action.doctorStaffId },
              validate: resourceValidator(toReviewIdResult),
            }),
            toReviewIdResult,
          );
        case 'acknowledge':
          return idResult(
            await call('acknowledgeNursingDoctorResponse', { ...common, pathParams: { responseId: action.responseId }, body: { version: action.version }, validate: resourceValidator(toResponseIdResult) }),
            toResponseIdResult,
          );
        case 'clarify':
          return idResult(
            await call('clarifyNursingDoctorResponse', {
              ...common,
              pathParams: { responseId: action.responseId },
              body: { version: action.version, answer: action.answer },
              validate: resourceValidator(toResponseIdResult),
            }),
            toResponseIdResult,
          );
        case 'resolve':
          return idResult(await call('resolveNursingDoctorReview', { ...common, pathParams: { reviewId: action.reviewId }, body: { version: action.version }, validate: resourceValidator(toReviewIdResult) }), toReviewIdResult);
      }
    },
  };
}

export type NursingApi = ReturnType<typeof createNursingApi>;

export function useNursingApi(): NursingApi {
  const call = useHospitalApi();
  return useMemo(() => createNursingApi(call), [call]);
}

/** Two actions are the same logical mutation when every field is equal. */
export function sameAction(a: NursingAction, b: NursingAction): boolean {
  const ka = Object.keys(a) as (keyof NursingAction)[];
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
}
