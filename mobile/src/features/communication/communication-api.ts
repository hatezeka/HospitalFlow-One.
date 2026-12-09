import { useMemo } from 'react';

import { canOp, type Perms } from '@/features/ops/ops-access';
import { ApiPageError, pageQuery, type HospitalCall } from '@/features/care/api-helpers';
import type { ApiFailure, ApiResult, RequestParts, UntypedCall, UntypedCallOptions } from '@/services/api/client/api-client';
import { toPresentableError } from '@/services/api/errors';
import type { CursorPage } from '@/services/pagination/cursor-pagination';
import { useHospitalApi, useSession, useSessionController } from '@/session/SessionProvider';

import { type CommunicationJsonOperation, type CommunicationResponse, isCommunicationBody, isCommunicationResponse, PAGE_LIMIT, validCommunicationPath } from './communication-contract';

type Options<Id extends CommunicationJsonOperation> = RequestParts<Id> & {
  readonly signal?: AbortSignal;
  readonly idempotencyKey?: string;
};

function localFailure(code: 'PERMISSION_DENIED' | 'REQUEST_PATH_INVALID' | 'REQUEST_BODY_INVALID'): ApiFailure {
  return {
    ok: false, kind: 'invalidRequest', status: null, requestId: null,
    outcomeUnknown: false, error: toPresentableError({ code }),
  };
}

export function createCommunicationApi(call: HospitalCall, permissions: () => Perms) {
  return async <Id extends CommunicationJsonOperation>(id: Id, options: Options<Id>): Promise<ApiResult<CommunicationResponse<Id>>> => {
    if (!canOp(permissions(), id)) return localFailure('PERMISSION_DENIED');
    const parts = options as UntypedCallOptions;
    if (!validCommunicationPath(id, parts.pathParams)) return localFailure('REQUEST_PATH_INVALID');
    if (!isCommunicationBody(id, parts.body)) return localFailure('REQUEST_BODY_INVALID');
    // RequestParts already ties each path, body and query to its generated operation.
    return (call as unknown as UntypedCall)(id, {
      ...parts, validate: (value) => isCommunicationResponse(id, value),
    }) as Promise<ApiResult<CommunicationResponse<Id>>>;
  };
}

export function communicationData<T>(result: ApiResult<{ readonly data: T }>): ApiResult<T> {
  return result.ok ? { ...result, data: result.data.data } : result;
}

export function communicationPage<T>(result: ApiResult<{
  readonly data: readonly T[];
  readonly meta: { readonly pagination: { readonly hasMore: boolean; readonly nextCursor: string | null } };
}>): CursorPage<T> {
  if (!result.ok) throw new ApiPageError(result);
  const { hasMore, nextCursor } = result.data.meta.pagination;
  return { items: result.data.data, hasMore, nextCursor };
}

export const communicationPageQuery = (cursor: string | null, limit: number) => pageQuery(cursor, Math.min(PAGE_LIMIT, limit));

export function useCommunicationApi() {
  const call = useHospitalApi();
  const controller = useSessionController();
  const session = useSession();
  const context = session.status === 'ready' ? session.contextKey : null;
  return useMemo(() => createCommunicationApi(call, () => {
    const current = controller.getState();
    return current.status === 'ready' && current.contextKey === context ? current.permissions : null;
  }), [call, context, controller]);
}
