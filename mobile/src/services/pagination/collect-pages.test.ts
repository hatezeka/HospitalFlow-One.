/**
 * Complete bounded cursor traversal (P16.06.01, scenario L; INT-01 frontend
 * integration item 4). Synthetic server pages; opaque cursors.
 */
import { collectAllPages, PaginationAbortedError } from './collect-pages';
import { PaginationContractError, type CursorPage } from './cursor-pagination';

type Row = { readonly id: string };
const rows = (n: number, from = 0): Row[] => Array.from({ length: n }, (_, i) => ({ id: `r-${from + i}` }));

/** A synthetic server with opaque, signed-looking cursors over `total` rows. */
function server(total: number) {
  const all = rows(total);
  const calls: { cursor: string | null; limit: number }[] = [];
  const fetchPage = async ({ cursor, limit }: { cursor: string | null; limit: number; signal: AbortSignal }): Promise<CursorPage<Row>> => {
    calls.push({ cursor, limit });
    const offset = cursor === null ? 0 : Number(/^c\.(\d+)\.sig\+\/=$/.exec(cursor)![1]);
    const items = all.slice(offset, offset + limit);
    const next = offset + limit < total ? `c.${offset + limit}.sig+/=` : null;
    return { items, hasMore: next !== null, nextCursor: next };
  };
  return { fetchPage, calls };
}
const key = (r: Row) => r.id;
const signal = () => new AbortController().signal;

describe('collectAllPages', () => {
  it('collects more than 100 rows across pages with the opaque cursors, unchanged and in order', async () => {
    const s = server(257);
    const result = await collectAllPages(s.fetchPage, { getKey: key, signal: signal(), limit: 100 });
    expect(result.items).toHaveLength(257);
    expect(result.truncated).toBe(false);
    expect(result.pages).toBe(3);
    expect(s.calls).toEqual([
      { cursor: null, limit: 100 },
      { cursor: 'c.100.sig+/=', limit: 100 },
      { cursor: 'c.200.sig+/=', limit: 100 },
    ]);
    expect(result.items[100]).toEqual({ id: 'r-100' });
  });

  it('stops after exactly one request when the first page is the last', async () => {
    const s = server(7);
    const result = await collectAllPages(s.fetchPage, { getKey: key, signal: signal() });
    expect(result).toEqual({ items: rows(7), truncated: false, pages: 1 });
    expect(s.calls).toHaveLength(1);
  });

  it('reports truncation explicitly at the page bound instead of cutting silently', async () => {
    const s = server(1000);
    const result = await collectAllPages(s.fetchPage, { getKey: key, signal: signal(), limit: 100, maxPages: 3 });
    expect(result.items).toHaveLength(300);
    expect(result.truncated).toBe(true);
    expect(s.calls).toHaveLength(3);
  });

  it('de-duplicates rows repeated across pages by resource key', async () => {
    const pages: CursorPage<Row>[] = [
      { items: rows(3), hasMore: true, nextCursor: 'a' },
      { items: [{ id: 'r-2' }, ...rows(2, 3)], hasMore: false, nextCursor: null },
    ];
    let i = 0;
    const result = await collectAllPages(async () => pages[i++], { getKey: key, signal: signal() });
    expect(result.items.map((r) => r.id)).toEqual(['r-0', 'r-1', 'r-2', 'r-3', 'r-4']);
  });

  it('refuses a repeated cursor (no infinite loop)', async () => {
    let calls = 0;
    const loop = async (): Promise<CursorPage<Row>> => {
      calls += 1;
      return { items: rows(1, calls), hasMore: true, nextCursor: calls === 1 ? 'same' : calls === 2 ? 'other' : 'same' };
    };
    await expect(collectAllPages(loop, { getKey: key, signal: signal(), maxPages: 50 })).rejects.toThrow(PaginationContractError);
    expect(calls).toBe(3);
  });

  it('refuses pages that break the hasMore/nextCursor invariant or exceed the limit', async () => {
    await expect(collectAllPages(async () => ({ items: [], hasMore: true, nextCursor: null }), { getKey: key, signal: signal() })).rejects.toThrow(PaginationContractError);
    await expect(collectAllPages(async () => ({ items: rows(3), hasMore: false, nextCursor: null }), { getKey: key, signal: signal(), limit: 2 })).rejects.toThrow(PaginationContractError);
  });

  it('stops between pages when the context is aborted (hospital switch, sign-out)', async () => {
    const controller = new AbortController();
    const s = server(500);
    const fetchPage: typeof s.fetchPage = async (req) => {
      const page = await s.fetchPage(req);
      if (s.calls.length === 2) controller.abort();
      return page;
    };
    await expect(collectAllPages(fetchPage, { getKey: key, signal: controller.signal, limit: 100 })).rejects.toThrow(PaginationAbortedError);
    expect(s.calls).toHaveLength(2);
  });
});
