/**
 * Complete, BOUNDED cursor traversal for selectors (P16.06.01; replaces the
 * P16.06 `firstPage` limitation).
 *
 * Use it only where the UI needs every authorized row at once: a department,
 * doctor, appointment-type, worker, location or category SELECTOR. Long,
 * open-ended collections (bookings, tasks, history) use the incremental
 * `useCursorPagination` instead.
 *
 * Contract (INT-01 frontend integration, item 4): send the opaque
 * `meta.pagination.nextCursor` unchanged with the SAME hospital, session,
 * filters and limit; append `data`; stop when the cursor is `null`.
 *
 * Protections:
 *  - every page is validated (`hasMore` ⇔ cursor, size ≤ limit);
 *  - a cursor that was already sent is a contract violation (no infinite
 *    loop), not a reason to keep going;
 *  - rows are de-duplicated by their resource key;
 *  - `maxPages` bounds the work. Reaching it is reported as `truncated: true`
 *    so the UI can SAY the list is incomplete. Nothing is silently cut off
 *    at 100 or at any other number;
 *  - the caller's AbortSignal stops traversal between pages (hospital
 *    switch, sign-out, new query).
 */
import { appendUnique, clampLimit, PaginationContractError, validatePage, type FetchCursorPage } from './cursor-pagination';

export const COLLECT_DEFAULT_MAX_PAGES = 20;

export type CollectedRows<T> = {
  readonly items: readonly T[];
  /** True when `maxPages` was reached while the server still reported more rows. */
  readonly truncated: boolean;
  readonly pages: number;
};

export class PaginationAbortedError extends Error {
  constructor() {
    super('Pagination aborted.');
    this.name = 'PaginationAbortedError';
  }
}

export async function collectAllPages<T>(
  fetchPage: FetchCursorPage<T>,
  options: {
    readonly getKey: (item: T) => string;
    readonly signal: AbortSignal;
    readonly limit?: number;
    readonly maxPages?: number;
  },
): Promise<CollectedRows<T>> {
  const limit = clampLimit(options.limit ?? 100);
  const maxPages = Math.max(1, Math.floor(options.maxPages ?? COLLECT_DEFAULT_MAX_PAGES));
  const sent = new Set<string>();
  let cursor: string | null = null;
  let items: T[] = [];
  let pages = 0;
  for (;;) {
    if (options.signal.aborted) throw new PaginationAbortedError();
    const page = validatePage(await fetchPage({ cursor, limit, signal: options.signal }), limit);
    if (options.signal.aborted) throw new PaginationAbortedError();
    pages += 1;
    items = appendUnique(items, page.items, options.getKey);
    if (!page.hasMore) return { items, truncated: false, pages };
    const next = page.nextCursor as string;
    if (next === cursor || sent.has(next)) throw new PaginationContractError('the server repeated a cursor');
    if (cursor !== null) sent.add(cursor);
    sent.add(next);
    if (pages >= maxPages) return { items, truncated: true, pages };
    cursor = next;
  }
}
