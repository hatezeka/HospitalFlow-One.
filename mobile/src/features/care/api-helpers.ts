/**
 * Envelope helpers shared by the patient (P16.04) and professional (P16.05)
 * workspaces. Every call still goes through `useHospitalApi()` (P16.03).
 */
import type { ApiFailure, ApiResult } from '@/services/api/client/api-client';
import type { CursorPage } from '@/services/pagination/cursor-pagination';
import type { useHospitalApi } from '@/session/SessionProvider';

import { projectRows, type Page, type Resource } from '../patient/patient-contracts';

export type HospitalCall = ReturnType<typeof useHospitalApi>;

/** Thrown by page loaders so `useCursorPagination` keeps the structured failure. */
export class ApiPageError extends Error {
  readonly failure: ApiFailure;

  constructor(failure: ApiFailure) {
    super('Page request failed.');
    this.name = 'ApiPageError';
    this.failure = failure;
  }
}

export function mapResource<T>(result: ApiResult<Resource<unknown>>, project: (v: unknown) => T | null): ApiResult<T> {
  return result.ok ? { ...result, data: project(result.data.data) as T } : result;
}

export async function pageOf<T>(result: Promise<ApiResult<Page<unknown>>>, project: (v: unknown) => T | null): Promise<CursorPage<T>> {
  const r = await result;
  if (!r.ok) throw new ApiPageError(r);
  return { items: projectRows(r.data.data, project), hasMore: r.data.meta.pagination.hasMore, nextCursor: r.data.meta.pagination.nextCursor };
}

export const pageQuery = (cursor: string | null, limit: number) => ({ limit: String(limit), ...(cursor ? { cursor } : {}) });
