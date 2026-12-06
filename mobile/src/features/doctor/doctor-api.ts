/**
 * Doctor workspace calls through the canonical typed client (P16.05,
 * MOB-CARE-09..13).
 *
 * Every call goes through `useHospitalApi()` (Bearer token, verified
 * `X-Hospital-Id`, request id, context abort signal, stale-response discard,
 * central revocation handling). Every command carries the caller-supplied
 * Idempotency-Key of ONE logical action and the DOCTOR task `version` from the
 * authoritative review; nothing is retried here. Results live in component
 * memory only.
 */
import { useMemo } from 'react';

import type { ApiResult } from '@/services/api/client/api-client';
import type { CursorPage } from '@/services/pagination/cursor-pagination';
import { useHospitalApi } from '@/session/SessionProvider';

import { mapResource, pageOf, pageQuery, type HospitalCall } from '../care/api-helpers';
import { pageValidator, resourceValidator } from '../patient/patient-contracts';
import {
  toDoctorAssignmentIdResult,
  toDoctorContext,
  toDoctorDepartment,
  toDoctorEncounter,
  toDoctorPatient,
  toDoctorResponseIdResult,
  toDoctorResponseVersion,
  toDoctorReviewDetail,
  toDoctorReviewItem,
  toDoctorSpecialization,
  toDoctorTaskIdResult,
  type DoctorContext,
  type DoctorDepartment,
  type DoctorEncounter,
  type DoctorPatient,
  type DoctorResponseVersion,
  type DoctorReviewDetail,
  type DoctorReviewItem,
  type DoctorSpecialization,
  type FinalOutcome,
} from './doctor-contracts';

type PageRequest = { cursor: string | null; limit: number };

/** The doctor review commands the Doctor UI may start (contract operations). */
export type DoctorAction =
  | { readonly kind: 'accept'; readonly reviewId: string; readonly version: number }
  | { readonly kind: 'start'; readonly reviewId: string; readonly version: number }
  | { readonly kind: 'complete'; readonly reviewId: string; readonly version: number }
  | { readonly kind: 'submit'; readonly reviewId: string; readonly version: number; readonly outcome: FinalOutcome }
  | { readonly kind: 'amend'; readonly reviewId: string; readonly responseId: string; readonly version: number; readonly outcome: FinalOutcome }
  | { readonly kind: 'clarify'; readonly reviewId: string; readonly version: number; readonly effectiveResponseId: string | null };

export type DoctorActionResult = { readonly id: string };

const idResult = (r: ApiResult<{ readonly data: unknown }>, project: (v: unknown) => string | null): ApiResult<DoctorActionResult> =>
  r.ok ? { ...r, data: { id: project(r.data.data)! } } : r;

export type PatientFilter = { readonly recordCode: string | null; readonly identityStatus: 'TEMPORARY' | 'VERIFIED' | null };
export type EncounterFilter = { readonly status: 'REGISTERED' | 'ACTIVE' | null; readonly type: 'OUTPATIENT' | 'INPATIENT' | 'EMERGENCY' | null };

export function createDoctorApi(call: HospitalCall) {
  return {
    context: async (): Promise<ApiResult<DoctorContext>> =>
      mapResource(await call('readOwnDoctorContext', { validate: resourceValidator(toDoctorContext) }), toDoctorContext),

    departmentsPage: (request: PageRequest): Promise<CursorPage<DoctorDepartment>> =>
      pageOf(call('listOwnDoctorDepartmentAssignments', { query: pageQuery(request.cursor, request.limit), validate: pageValidator(toDoctorDepartment) }), toDoctorDepartment),

    specializationsPage: (request: PageRequest): Promise<CursorPage<DoctorSpecialization>> =>
      pageOf(call('listOwnDoctorSpecializations', { query: pageQuery(request.cursor, request.limit), validate: pageValidator(toDoctorSpecialization) }), toDoctorSpecialization),

    patientsPage: (filter: PatientFilter) => (request: PageRequest): Promise<CursorPage<DoctorPatient>> =>
      pageOf(
        call('listDoctorAssignedPatients', {
          query: {
            ...pageQuery(request.cursor, request.limit),
            ...(filter.recordCode ? { recordCode: filter.recordCode } : {}),
            ...(filter.identityStatus ? { identityStatus: filter.identityStatus } : {}),
          },
          validate: pageValidator(toDoctorPatient),
        }),
        toDoctorPatient,
      ),

    encountersPage: (patientId: string, filter: EncounterFilter) => (request: PageRequest): Promise<CursorPage<DoctorEncounter>> =>
      pageOf(
        call('listDoctorAssignedPatientEncounters', {
          pathParams: { patientId },
          query: { ...pageQuery(request.cursor, request.limit), ...(filter.status ? { status: filter.status } : {}), ...(filter.type ? { type: filter.type } : {}) },
          validate: pageValidator(toDoctorEncounter),
        }),
        toDoctorEncounter,
      ),

    inboxPage: (request: PageRequest): Promise<CursorPage<DoctorReviewItem>> =>
      pageOf(call('listOwnDoctorReviewInbox', { query: pageQuery(request.cursor, request.limit), validate: pageValidator(toDoctorReviewItem) }), toDoctorReviewItem),

    historyPage: (request: PageRequest): Promise<CursorPage<DoctorReviewItem>> =>
      pageOf(call('listOwnDoctorReviewHistory', { query: pageQuery(request.cursor, request.limit), validate: pageValidator(toDoctorReviewItem) }), toDoctorReviewItem),

    review: async (reviewId: string): Promise<ApiResult<DoctorReviewDetail>> =>
      mapResource(await call('readOwnDoctorReview', { pathParams: { reviewId }, validate: resourceValidator(toDoctorReviewDetail) }), toDoctorReviewDetail),

    responsesPage: (reviewId: string) => (request: PageRequest): Promise<CursorPage<DoctorResponseVersion>> =>
      pageOf(
        call('listOwnDoctorReviewResponses', { pathParams: { reviewId }, query: pageQuery(request.cursor, request.limit), validate: pageValidator(toDoctorResponseVersion) }),
        toDoctorResponseVersion,
      ),

    /** Runs ONE logical action with its Idempotency-Key. Never retries. */
    run: async (action: DoctorAction, idempotencyKey: string): Promise<ApiResult<DoctorActionResult>> => {
      const common = { idempotencyKey, pathParams: { reviewId: action.reviewId } };
      switch (action.kind) {
        case 'accept':
          return idResult(
            await call('acceptOwnDoctorReview', { ...common, body: { version: action.version }, validate: resourceValidator(toDoctorAssignmentIdResult) }),
            toDoctorAssignmentIdResult,
          );
        case 'start':
          return idResult(await call('startOwnDoctorReview', { ...common, body: { version: action.version }, validate: resourceValidator(toDoctorTaskIdResult) }), toDoctorTaskIdResult);
        case 'complete':
          return idResult(await call('completeOwnDoctorReview', { ...common, body: { version: action.version }, validate: resourceValidator(toDoctorTaskIdResult) }), toDoctorTaskIdResult);
        case 'submit':
          return idResult(
            await call('submitOwnDoctorReviewResponse', {
              ...common,
              body: { version: action.version, outcome: action.outcome },
              validate: resourceValidator(toDoctorResponseIdResult),
            }),
            toDoctorResponseIdResult,
          );
        case 'amend':
          return idResult(
            await call('amendOwnDoctorReviewResponse', {
              idempotencyKey,
              pathParams: { reviewId: action.reviewId, responseId: action.responseId },
              body: { version: action.version, outcome: action.outcome },
              validate: resourceValidator(toDoctorResponseIdResult),
            }),
            toDoctorResponseIdResult,
          );
        case 'clarify':
          return idResult(
            await call('requestOwnDoctorReviewClarification', {
              ...common,
              body: { version: action.version, ...(action.effectiveResponseId ? { effectiveResponseId: action.effectiveResponseId } : {}) },
              validate: resourceValidator(toDoctorResponseIdResult),
            }),
            toDoctorResponseIdResult,
          );
      }
    },
  };
}

export type DoctorApi = ReturnType<typeof createDoctorApi>;

export function useDoctorApi(): DoctorApi {
  const call = useHospitalApi();
  return useMemo(() => createDoctorApi(call), [call]);
}

/** Two actions are the same logical mutation when every field is equal. */
export function sameDoctorAction(a: DoctorAction, b: DoctorAction): boolean {
  const ka = Object.keys(a) as (keyof DoctorAction)[];
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
}
