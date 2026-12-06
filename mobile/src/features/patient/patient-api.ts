/**
 * Patient self-service calls through the canonical typed client (P16.04).
 *
 * Every call goes through `useHospitalApi()`: Bearer token, the verified
 * `X-Hospital-Id`, `X-Request-Id`, the context abort signal, stale-response
 * discard on hospital switch and central revocation handling all come from
 * P16.03. Nothing here stores data: results live in component memory only.
 *
 * The patient is never identified by the client: every `/patients/me*`
 * operation resolves the patient on the server from the authenticated
 * membership.
 */
import { useMemo } from 'react';

import type { ApiFailure, ApiResult } from '@/services/api/client/api-client';
import type { CursorPage } from '@/services/pagination/cursor-pagination';
import { useHospitalApi } from '@/session/SessionProvider';

import {
  pageValidator,
  projectRows,
  resourceValidator,
  toCareTeamAssignment,
  toContact,
  toCreatedRequestId,
  toEncounter,
  toHistoryItem,
  toLocation,
  toProfile,
  toProgress,
  toRequest,
  type AssistanceProgress,
  type CareTeamAssignment,
  type Page,
  type PatientContact,
  type PatientEncounter,
  type PatientEncounterHistoryItem,
  type PatientLocation,
  type PatientProfile,
  type PatientRequest,
  type Resource,
} from './patient-contracts';

export type HospitalCall = ReturnType<typeof useHospitalApi>;

/** Thrown by page loaders so `useCursorPagination` keeps the structured failure. */
export class PatientPageError extends Error {
  readonly failure: ApiFailure;

  constructor(failure: ApiFailure) {
    super('Patient page request failed.');
    this.name = 'PatientPageError';
    this.failure = failure;
  }
}

function mapResource<T>(result: ApiResult<Resource<unknown>>, project: (v: unknown) => T | null): ApiResult<T> {
  return result.ok ? { ...result, data: project(result.data.data) as T } : result;
}

async function page<T>(result: Promise<ApiResult<Page<unknown>>>, project: (v: unknown) => T | null): Promise<CursorPage<T>> {
  const r = await result;
  if (!r.ok) throw new PatientPageError(r);
  return { items: projectRows(r.data.data, project), hasMore: r.data.meta.pagination.hasMore, nextCursor: r.data.meta.pagination.nextCursor };
}

const pageQuery = (cursor: string | null, limit: number) => ({ limit: String(limit), ...(cursor ? { cursor } : {}) });

export type EncounterHistoryStatus = 'REGISTERED' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED';
export type RequestStatusFilter = 'OPEN' | 'COMPLETED' | 'CANCELLED';

export type ContactUpdate = {
  readonly expectedVersion: number;
  /** Absent = keep the stored value; `null` = clear it; string = replace it. */
  readonly telephone?: string | null;
  readonly email?: string | null;
};

export function createPatientApi(call: HospitalCall) {
  return {
    profile: async (): Promise<ApiResult<PatientProfile>> =>
      mapResource(await call('readOwnPatientProfile', { validate: resourceValidator(toProfile) }), toProfile),

    contact: async (): Promise<ApiResult<PatientContact>> =>
      mapResource(await call('readOwnPatientContact', { validate: resourceValidator(toContact) }), toContact),

    updateContact: async (update: ContactUpdate): Promise<ApiResult<PatientContact>> => {
      // Only the fields the patient actually changed are sent: an omitted
      // field is preserved by the server; `null` explicitly clears it.
      const body: { expectedVersion: number; telephone?: string | null; email?: string | null } = { expectedVersion: update.expectedVersion };
      if (update.telephone !== undefined) body.telephone = update.telephone;
      if (update.email !== undefined) body.email = update.email;
      return mapResource(await call('updateOwnPatientContact', { body, validate: resourceValidator(toContact) }), toContact);
    },

    /** Current (REGISTERED or ACTIVE) encounters, first page only: enough for the dashboard. */
    currentEncounters: async (limit = 20): Promise<ApiResult<{ readonly items: PatientEncounter[]; readonly hasMore: boolean }>> => {
      const r = await call('listOwnPatientEncounters', { query: { limit: String(limit) }, validate: pageValidator(toEncounter) });
      return r.ok ? { ...r, data: { items: projectRows(r.data.data, toEncounter), hasMore: r.data.meta.pagination.hasMore } } : r;
    },

    location: async (encounterId: string): Promise<ApiResult<PatientLocation>> =>
      mapResource(await call('readOwnPatientEncounterLocation', { pathParams: { encounterId }, validate: resourceValidator(toLocation) }), toLocation),

    careTeamPage: (encounterId: string) => (request: { cursor: string | null; limit: number }): Promise<CursorPage<CareTeamAssignment>> =>
      page(
        call('listOwnPatientEncounterCareTeam', {
          pathParams: { encounterId },
          query: pageQuery(request.cursor, request.limit),
          validate: pageValidator(toCareTeamAssignment),
        }),
        toCareTeamAssignment,
      ),

    historyPage: (status: EncounterHistoryStatus | null) => (request: { cursor: string | null; limit: number }): Promise<CursorPage<PatientEncounterHistoryItem>> =>
      page(
        call('listOwnPatientEncounterHistory', {
          query: { ...pageQuery(request.cursor, request.limit), ...(status ? { status } : {}) },
          validate: pageValidator(toHistoryItem),
        }),
        toHistoryItem,
      ),

    requestsPage: (status: RequestStatusFilter | null) => (request: { cursor: string | null; limit: number }): Promise<CursorPage<PatientRequest>> =>
      page(
        call('listOwnPatientRequests', {
          query: { ...pageQuery(request.cursor, request.limit), ...(status ? { status } : {}) },
          validate: pageValidator(toRequest),
        }),
        toRequest,
      ),

    requestDetailRead: async (requestId: string): Promise<ApiResult<PatientRequest>> =>
      mapResource(await call('readOwnPatientRequest', { pathParams: { requestId }, validate: resourceValidator(toRequest) }), toRequest),

    progress: async (requestId: string): Promise<ApiResult<AssistanceProgress>> =>
      mapResource(await call('readOwnPatientAssistanceProgress', { pathParams: { requestId }, validate: resourceValidator(toProgress) }), toProgress),

    /**
     * One logical submission = one Idempotency-Key, supplied by the caller and
     * reused verbatim for an explicit re-send of the SAME payload.
     */
    createAssistance: async (input: { readonly encounterId: string; readonly description: string | null; readonly idempotencyKey: string }): Promise<ApiResult<{ readonly requestId: string }>> => {
      const body = input.description === null ? { encounterId: input.encounterId } : { encounterId: input.encounterId, description: input.description };
      const r = await call('createOwnPatientAssistance', {
        body,
        idempotencyKey: input.idempotencyKey,
        validate: resourceValidator(toCreatedRequestId),
      });
      return r.ok ? { ...r, data: { requestId: toCreatedRequestId(r.data.data)! } } : r;
    },
  };
}

export type PatientApi = ReturnType<typeof createPatientApi>;

export function usePatientApi(): PatientApi {
  const call = useHospitalApi();
  return useMemo(() => createPatientApi(call), [call]);
}
