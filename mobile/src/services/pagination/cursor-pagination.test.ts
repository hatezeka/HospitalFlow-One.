import { act, renderHook } from '@testing-library/react-native';

import { appendUnique, clampLimit, CURSOR_MAX_LENGTH, PaginationContractError, validatePage, type CursorPage } from './cursor-pagination';
import { useCursorPagination } from './use-cursor-pagination';

type Row = { id: string };
const rows = (...ids: string[]): Row[] => ids.map((id) => ({ id }));
const getKey = (r: Row) => r.id;

/** A fetch whose responses the test resolves explicitly, in any order. */
function controlledFetch() {
  const calls: { cursor: string | null; limit: number; signal: AbortSignal; resolve: (p: CursorPage<Row>) => void; reject: (e: unknown) => void }[] = [];
  const fetchPage = jest.fn(
    ({ cursor, limit, signal }: { cursor: string | null; limit: number; signal: AbortSignal }) =>
      new Promise<CursorPage<Row>>((resolve, reject) => calls.push({ cursor, limit, signal, resolve, reject })),
  );
  return { fetchPage, calls };
}

describe('signed-cursor contract helpers', () => {
  it('clamps the limit to the published 1..100 range with default 20', () => {
    expect(clampLimit(undefined)).toBe(20);
    expect(clampLimit(Number.NaN)).toBe(20);
    expect(clampLimit(0)).toBe(1);
    expect(clampLimit(500)).toBe(100);
    expect(clampLimit(25.7)).toBe(25);
  });

  it('enforces hasMore ⇔ nextCursor and the size limits', () => {
    expect(validatePage({ items: rows('a'), hasMore: true, nextCursor: 'opaque' }, 20).items).toHaveLength(1);
    expect(validatePage({ items: [], hasMore: false, nextCursor: null }, 20).items).toHaveLength(0);
    expect(() => validatePage({ items: [], hasMore: true, nextCursor: null }, 20)).toThrow(PaginationContractError);
    expect(() => validatePage({ items: [], hasMore: true, nextCursor: '' }, 20)).toThrow(PaginationContractError);
    expect(() => validatePage({ items: [], hasMore: true, nextCursor: 'x'.repeat(CURSOR_MAX_LENGTH + 1) }, 20)).toThrow(PaginationContractError);
    expect(() => validatePage({ items: [], hasMore: false, nextCursor: 'c' }, 20)).toThrow(PaginationContractError);
    expect(() => validatePage({ items: rows('a', 'b'), hasMore: false, nextCursor: null }, 1)).toThrow(/more items than the requested limit/);
    expect(() => validatePage({ items: 'x' } as unknown as CursorPage<Row>, 20)).toThrow(/items is not an array/);
  });

  it('appends pages without duplicate keys, keeping the first occurrence', () => {
    const first = [{ id: 'a', v: 1 }];
    expect(appendUnique(first, [{ id: 'a', v: 2 }, { id: 'b', v: 3 }], (r) => r.id)).toEqual([{ id: 'a', v: 1 }, { id: 'b', v: 3 }]);
  });
});

describe('useCursorPagination', () => {
  it('loads the first page without a cursor and follows nextCursor verbatim', async () => {
    const { fetchPage, calls } = controlledFetch();
    const { result } = await renderHook(() => useCursorPagination({ fetchPage, getKey, limit: 2 }));
    expect(result.current.isInitialLoading).toBe(true);
    expect(calls[0]).toMatchObject({ cursor: null, limit: 2 });
    await act(async () => calls[0].resolve({ items: rows('a', 'b'), hasMore: true, nextCursor: 'sig.v1:abc' }));
    expect(result.current.items.map(getKey)).toEqual(['a', 'b']);
    expect(result.current.hasMore).toBe(true);

    await act(async () => result.current.loadMore());
    expect(calls[1].cursor).toBe('sig.v1:abc');
    expect(result.current.loadingMore).toBe(true);
    await act(async () => calls[1].resolve({ items: rows('b', 'c'), hasMore: false, nextCursor: null }));
    expect(result.current.items.map(getKey)).toEqual(['a', 'b', 'c']);
    expect(result.current.hasMore).toBe(false);
    expect(result.current.loadingMore).toBe(false);
  });

  it('never sends a duplicate load-more while one is in flight', async () => {
    const { fetchPage, calls } = controlledFetch();
    const { result } = await renderHook(() => useCursorPagination({ fetchPage, getKey }));
    await act(async () => calls[0].resolve({ items: rows('a'), hasMore: true, nextCursor: 'c1' }));
    await act(async () => {
      result.current.loadMore();
      result.current.loadMore();
    });
    await act(async () => result.current.loadMore());
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });

  it('discards a response that belongs to a previous query (no stale replacement)', async () => {
    const { fetchPage, calls } = controlledFetch();
    const { result, rerender } = await renderHook((props: { q: string }) => useCursorPagination({ fetchPage, getKey, queryKey: props.q }), {
      initialProps: { q: 'old' },
    });
    await rerender({ q: 'new' });
    expect(calls[0].signal.aborted).toBe(true);
    await act(async () => calls[1].resolve({ items: rows('new-1'), hasMore: false, nextCursor: null }));
    await act(async () => calls[0].resolve({ items: rows('old-1'), hasMore: false, nextCursor: null }));
    expect(result.current.items.map(getKey)).toEqual(['new-1']);
  });

  it('reports a contract violation as an error instead of showing the page', async () => {
    const { fetchPage, calls } = controlledFetch();
    const { result } = await renderHook(() => useCursorPagination({ fetchPage, getKey }));
    await act(async () => calls[0].resolve({ items: rows('a'), hasMore: true, nextCursor: null }));
    expect(result.current.items).toEqual([]);
    expect(result.current.error).toBeInstanceOf(PaginationContractError);
  });

  it('does not retry automatically; retry restarts from the first page', async () => {
    const { fetchPage, calls } = controlledFetch();
    const { result } = await renderHook(() => useCursorPagination({ fetchPage, getKey }));
    await act(async () => calls[0].reject(new Error('network')));
    expect(result.current.error).toBeInstanceOf(Error);
    expect(fetchPage).toHaveBeenCalledTimes(1);
    await act(async () => result.current.retry());
    expect(result.current.isInitialLoading).toBe(true);
    expect(result.current.error).toBeNull();
    expect(calls[1].cursor).toBeNull();
    await act(async () => calls[1].resolve({ items: rows('a'), hasMore: false, nextCursor: null }));
    expect(result.current.items.map(getKey)).toEqual(['a']);
  });

  it('keeps rows after a failed load-more and lets the user try again', async () => {
    const { fetchPage, calls } = controlledFetch();
    const { result } = await renderHook(() => useCursorPagination({ fetchPage, getKey }));
    await act(async () => calls[0].resolve({ items: rows('a'), hasMore: true, nextCursor: 'c1' }));
    await act(async () => result.current.loadMore());
    await act(async () => calls[1].reject(new Error('timeout')));
    expect(result.current.items.map(getKey)).toEqual(['a']);
    expect(result.current.loadMoreError).toBeInstanceOf(Error);
    await act(async () => result.current.loadMore());
    expect(calls[2].cursor).toBe('c1');
  });

  it('refresh keeps current rows visible, replaces them on success and keeps them on failure', async () => {
    const { fetchPage, calls } = controlledFetch();
    const { result } = await renderHook(() => useCursorPagination({ fetchPage, getKey }));
    await act(async () => calls[0].resolve({ items: rows('a'), hasMore: false, nextCursor: null }));
    await act(async () => result.current.refresh());
    expect(result.current.refreshing).toBe(true);
    expect(result.current.items.map(getKey)).toEqual(['a']);
    await act(async () => calls[1].reject(new Error('offline')));
    expect(result.current.refreshError).toBeInstanceOf(Error);
    expect(result.current.items.map(getKey)).toEqual(['a']);
    await act(async () => result.current.refresh());
    await act(async () => calls[2].resolve({ items: rows('z'), hasMore: false, nextCursor: null }));
    expect(result.current.items.map(getKey)).toEqual(['z']);
    expect(result.current.refreshError).toBeNull();
  });

  it('aborts in-flight requests on unmount', async () => {
    const { fetchPage, calls } = controlledFetch();
    const { unmount } = await renderHook(() => useCursorPagination({ fetchPage, getKey }));
    await unmount();
    expect(calls[0].signal.aborted).toBe(true);
  });
});
