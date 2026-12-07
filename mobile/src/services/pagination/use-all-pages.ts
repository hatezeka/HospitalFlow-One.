/**
 * React state for a complete, bounded selector traversal (`collectAllPages`).
 *
 *  - `queryKey === null` makes no request (e.g. the screen is denied or a
 *    parent choice is missing).
 *  - Changing `queryKey` (hospital, perspective, department, filter) aborts
 *    the previous traversal; its late pages are discarded (no stale
 *    replacement, no previous-hospital rows).
 *  - Unmount aborts. Nothing is retried automatically; `retry()` starts over
 *    from the first page (also after a cursor error, as INT-01 requires).
 *  - Rows live in component memory only.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import { collectAllPages, COLLECT_DEFAULT_MAX_PAGES, PaginationAbortedError } from './collect-pages';
import type { FetchCursorPage } from './cursor-pagination';

export type AllPagesView<T> =
  | { readonly status: 'idle' }
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly items: readonly T[]; readonly truncated: boolean }
  | { readonly status: 'error'; readonly error: unknown };

export function useAllPages<T>({
  fetchPage,
  getKey,
  queryKey,
  limit = 100,
  maxPages = COLLECT_DEFAULT_MAX_PAGES,
}: {
  readonly fetchPage: FetchCursorPage<T>;
  readonly getKey: (item: T) => string;
  readonly queryKey: string | null;
  readonly limit?: number;
  readonly maxPages?: number;
}): AllPagesView<T> & { readonly retry: () => void } {
  const [result, setResult] = useState<{ key: string; attempt: number; view: AllPagesView<T> } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const fetchRef = useRef(fetchPage);
  const keyRef = useRef(getKey);
  useEffect(() => {
    fetchRef.current = fetchPage;
    keyRef.current = getKey;
  });

  useEffect(() => {
    if (queryKey === null) return;
    const controller = new AbortController();
    collectAllPages<T>((req) => fetchRef.current(req), { getKey: (item) => keyRef.current(item), signal: controller.signal, limit, maxPages }).then(
      (rows) => {
        if (!controller.signal.aborted) setResult({ key: queryKey, attempt, view: { status: 'ready', items: rows.items, truncated: rows.truncated } });
      },
      (error: unknown) => {
        if (controller.signal.aborted || error instanceof PaginationAbortedError) return;
        setResult({ key: queryKey, attempt, view: { status: 'error', error } });
      },
    );
    return () => controller.abort();
  }, [queryKey, attempt, limit, maxPages]);

  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  let view: AllPagesView<T>;
  if (queryKey === null) view = { status: 'idle' };
  else if (!result || result.key !== queryKey || result.attempt !== attempt) view = { status: 'loading' };
  else view = result.view;
  return { ...view, retry } as AllPagesView<T> & { readonly retry: () => void };
}
