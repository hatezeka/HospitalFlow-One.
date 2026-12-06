/**
 * Client side of the published signed-cursor pagination contract
 * (OpenAPI `PaginatedResponse.meta.pagination`, query `cursor` + `limit`):
 *
 *  - `limit`: integer 1..100, server default 20.
 *  - `cursor`: opaque string, 1..300 characters. The client never builds,
 *    parses, modifies or persists it; it only echoes `nextCursor` back.
 *  - `hasMore === true` ⇔ `nextCursor` is a string; `hasMore === false` ⇔ `nextCursor === null`.
 *  - No offsets and no page numbers are assumed.
 *
 * Pages live in memory only. Protected records are never written to device
 * storage for list caching.
 */

export const PAGINATION_LIMIT = { min: 1, max: 100, default: 20 } as const;
export const CURSOR_MAX_LENGTH = 300;

export type CursorPage<T> = {
  readonly items: readonly T[];
  readonly hasMore: boolean;
  readonly nextCursor: string | null;
};

export type FetchCursorPage<T> = (request: {
  /** `null` for the first page; otherwise exactly the previous `nextCursor`. */
  readonly cursor: string | null;
  readonly limit: number;
  readonly signal: AbortSignal;
}) => Promise<CursorPage<T>>;

export class PaginationContractError extends Error {
  constructor(reason: string) {
    super(`Pagination response violates the published contract: ${reason}.`);
    this.name = 'PaginationContractError';
  }
}

export function clampLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) return PAGINATION_LIMIT.default;
  return Math.min(PAGINATION_LIMIT.max, Math.max(PAGINATION_LIMIT.min, Math.floor(limit)));
}

/** Rejects pages that break the `hasMore`/`nextCursor` invariant or the size limits. */
export function validatePage<T>(page: CursorPage<T>, limit: number): CursorPage<T> {
  if (!page || !Array.isArray(page.items)) throw new PaginationContractError('items is not an array');
  if (page.items.length > limit) throw new PaginationContractError('more items than the requested limit');
  if (page.hasMore) {
    if (typeof page.nextCursor !== 'string' || page.nextCursor.length < 1 || page.nextCursor.length > CURSOR_MAX_LENGTH) {
      throw new PaginationContractError('hasMore without a valid nextCursor');
    }
  } else if (page.nextCursor !== null) {
    throw new PaginationContractError('nextCursor present although hasMore is false');
  }
  return page;
}

/** Appends a page, keeping the first occurrence of every key (no duplicate rows). */
export function appendUnique<T>(current: readonly T[], incoming: readonly T[], getKey: (item: T) => string): T[] {
  const seen = new Set(current.map(getKey));
  const result = [...current];
  for (const item of incoming) {
    const key = getKey(item);
    if (!seen.has(key)) {
      seen.add(key);
      result.push(item);
    }
  }
  return result;
}
