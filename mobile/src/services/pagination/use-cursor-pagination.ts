import { useCallback, useEffect, useRef, useState } from 'react';

import { appendUnique, clampLimit, PaginationContractError, validatePage, type FetchCursorPage } from './cursor-pagination';

type State<T> = {
  /** Query (search/filter) the data belongs to. */
  readonly key: string | null;
  /** Retry attempt the data belongs to (a retry shows loading immediately). */
  readonly attempt: number;
  readonly items: readonly T[];
  readonly hasMore: boolean;
  readonly cursor: string | null;
  readonly error: unknown;
  readonly loadingMore: boolean;
  readonly loadMoreError: unknown;
  readonly refreshing: boolean;
  readonly refreshError: unknown;
};

const EMPTY: State<never> = {
  key: null,
  attempt: -1,
  items: [],
  hasMore: false,
  cursor: null,
  error: null,
  loadingMore: false,
  loadMoreError: null,
  refreshing: false,
  refreshError: null,
};

export type CursorPaginationView<T> = {
  readonly items: readonly T[];
  /** First page of the current query is loading (nothing to show yet). */
  readonly isInitialLoading: boolean;
  /** First page failed. */
  readonly error: unknown;
  readonly hasMore: boolean;
  readonly loadingMore: boolean;
  readonly loadMoreError: unknown;
  readonly refreshing: boolean;
  readonly refreshError: unknown;
  /** Requests the next page. Ignored while a page is in flight or when there is none. */
  readonly loadMore: () => void;
  /** Reloads from the first page, keeping current rows visible until it succeeds. */
  readonly refresh: () => void;
  /** Retries the failed first page. */
  readonly retry: () => void;
};

/**
 * Cursor-paginated list state for the published contract.
 *
 *  - Changing `queryKey` (search text, filters, sort) restarts from the
 *    first page; responses for an older query or an older refresh are
 *    discarded (no stale replacement).
 *  - `loadMore` cannot run twice concurrently (no duplicate requests).
 *  - Requests are aborted on query change and unmount.
 *  - Nothing is retried automatically; errors wait for an explicit action.
 *  - A cursor the server already handed out in this traversal is refused
 *    as a contract violation (P16.06.01): no infinite cursor loop.
 *  - State is memory-only.
 */
export function useCursorPagination<T>({ fetchPage, getKey, queryKey = '', limit }: {
  readonly fetchPage: FetchCursorPage<T>;
  readonly getKey: (item: T) => string;
  readonly queryKey?: string;
  readonly limit?: number;
}): CursorPaginationView<T> {
  const pageSize = clampLimit(limit);
  const [state, setState] = useState<State<T>>(EMPTY);
  const [attempt, setAttempt] = useState(0);
  const generation = useRef(0);
  const moreInFlight = useRef(false);
  const fetchRef = useRef(fetchPage);
  const keyRef = useRef(getKey);
  const controllers = useRef(new Set<AbortController>());
  /** Cursors handed out in the current traversal (loop protection). */
  const seen = useRef(new Set<string>());

  useEffect(() => {
    fetchRef.current = fetchPage;
    keyRef.current = getKey;
  });

  const request = useCallback(
    (cursor: string | null) => {
      const controller = new AbortController();
      controllers.current.add(controller);
      return fetchRef
        .current({ cursor, limit: pageSize, signal: controller.signal })
        .then((page) => validatePage(page, pageSize))
        .finally(() => controllers.current.delete(controller));
    },
    [pageSize],
  );

  const abortAll = () => {
    for (const c of controllers.current) c.abort();
    controllers.current.clear();
  };

  // First page for the current query (and explicit retries).
  useEffect(() => {
    const own = ++generation.current;
    let active = true;
    moreInFlight.current = false;
    abortAll();
    request(null).then(
      (page) => {
        if (!active || own !== generation.current) return;
        seen.current = new Set(page.nextCursor === null ? [] : [page.nextCursor]);
        setState({ ...EMPTY, key: queryKey, attempt, items: appendUnique([], page.items, keyRef.current), hasMore: page.hasMore, cursor: page.nextCursor });
      },
      (error: unknown) => {
        if (!active || own !== generation.current) return;
        setState({ ...EMPTY, key: queryKey, attempt, error });
      },
    );
    return () => {
      active = false;
      abortAll();
    };
  }, [queryKey, attempt, request]);

  const current = state.key === queryKey && state.attempt === attempt;

  const loadMore = useCallback(() => {
    if (!current || !state.hasMore || state.cursor === null || state.error || state.refreshing || moreInFlight.current) return;
    moreInFlight.current = true;
    const own = generation.current;
    setState((s) => ({ ...s, loadingMore: true, loadMoreError: null }));
    request(state.cursor).then(
      (page) => {
        if (own !== generation.current) return;
        moreInFlight.current = false;
        if (page.nextCursor !== null && seen.current.has(page.nextCursor)) {
          // The server repeated a cursor: keep the rows already shown, stop, and say so.
          setState((s) => ({ ...s, items: appendUnique(s.items, page.items, keyRef.current), hasMore: false, cursor: null, loadingMore: false, loadMoreError: new PaginationContractError('the server repeated a cursor') }));
          return;
        }
        if (page.nextCursor !== null) seen.current.add(page.nextCursor);
        setState((s) => ({ ...s, items: appendUnique(s.items, page.items, keyRef.current), hasMore: page.hasMore, cursor: page.nextCursor, loadingMore: false }));
      },
      (error: unknown) => {
        if (own !== generation.current) return;
        moreInFlight.current = false;
        setState((s) => ({ ...s, loadingMore: false, loadMoreError: error }));
      },
    );
  }, [current, state.hasMore, state.cursor, state.error, state.refreshing, request]);

  const refresh = useCallback(() => {
    if (!current || state.refreshing) return;
    const own = ++generation.current;
    moreInFlight.current = false;
    abortAll();
    setState((s) => ({ ...s, refreshing: true, refreshError: null, loadingMore: false, loadMoreError: null }));
    request(null).then(
      (page) => {
        if (own !== generation.current) return;
        seen.current = new Set(page.nextCursor === null ? [] : [page.nextCursor]);
        setState({ ...EMPTY, key: queryKey, attempt, items: appendUnique([], page.items, keyRef.current), hasMore: page.hasMore, cursor: page.nextCursor });
      },
      (error: unknown) => {
        if (own !== generation.current) return;
        setState((s) => ({ ...s, refreshing: false, refreshError: error }));
      },
    );
  }, [current, state.refreshing, queryKey, attempt, request]);

  const retry = useCallback(() => setAttempt((a) => a + 1), []);

  return {
    items: current ? state.items : [],
    isInitialLoading: !current,
    error: current ? state.error : null,
    hasMore: current && state.hasMore,
    loadingMore: current && state.loadingMore,
    loadMoreError: current ? state.loadMoreError : null,
    refreshing: current && state.refreshing,
    refreshError: current ? state.refreshError : null,
    loadMore,
    refresh,
    retry,
  };
}
