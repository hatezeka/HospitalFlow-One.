import type { Instant, LocalDate, LocalTime } from '@/design-system/components/forms/date-time-values';
import type { FetchCursorPage } from '@/services/pagination/cursor-pagination';

/**
 * SYNTHETIC FIXTURES for the P16.02 development showcase. Invented values,
 * no real people, patients or hospitals. Loaded only through the dev-only
 * showcase (excluded from release bundles, verified by bundle search).
 */

export type SyntheticRoomRequest = {
  readonly id: string;
  readonly room: string;
  readonly status: 'OPEN' | 'COMPLETED' | 'CANCELLED';
  readonly priority: 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';
  readonly createdAt: Instant;
};

const STATUSES = ['OPEN', 'OPEN', 'COMPLETED', 'CANCELLED'] as const;
const PRIORITIES = ['NORMAL', 'LOW', 'HIGH', 'URGENT', 'NORMAL'] as const;

export const SYNTHETIC_ROOM_REQUESTS: readonly SyntheticRoomRequest[] = Array.from({ length: 45 }, (_, i) => {
  const floor = 1 + Math.floor(i / 15);
  const room = `${floor}.${String((i % 15) + 1).padStart(2, '0')}`;
  return {
    id: `syn-req-${String(i + 1).padStart(3, '0')}`,
    room,
    status: STATUSES[i % STATUSES.length],
    priority: PRIORITIES[i % PRIORITIES.length],
    createdAt: new Date(Date.UTC(2026, 11, 6, 6, 0) - i * 17 * 60_000).toISOString() as Instant,
  };
});

export const SYNTHETIC_PEOPLE = { nurse: 'Arta Sintetike', physician: 'Dr. Dritan Sintetik', verifier: 'Ema Sintetike', cleaner: 'Blerim Sintetik' } as const;
export const SYNTHETIC_INSTANTS = {
  created: '2026-12-06T07:10:00Z' as Instant,
  accepted: '2026-12-06T07:25:00Z' as Instant,
  verified: '2026-12-06T08:05:00Z' as Instant,
};
export const SYNTHETIC_APPOINTMENT = { date: '2026-12-07' as LocalDate, start: '09:00' as LocalTime, end: '09:30' as LocalTime };
export const SYNTHETIC_SLOTS: readonly { readonly start: LocalTime; readonly end: LocalTime; readonly free: boolean }[] = [
  { start: '09:00' as LocalTime, end: '09:30' as LocalTime, free: true },
  { start: '09:30' as LocalTime, end: '10:00' as LocalTime, free: false },
  { start: '10:00' as LocalTime, end: '10:30' as LocalTime, free: true },
];

export type SyntheticQuery = {
  readonly search: string;
  readonly statuses: readonly SyntheticRoomRequest['status'][];
  readonly sort: 'newest' | 'oldest';
  readonly fail: boolean;
};

/**
 * In-memory stand-in for a cursor-paginated endpoint. The cursor is opaque to
 * the client (this fixture plays the server). Honours abort signals.
 */
export function createSyntheticRoomFetch(query: SyntheticQuery, latencyMs: number): FetchCursorPage<SyntheticRoomRequest> {
  return ({ cursor, limit, signal }) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (query.fail) {
          reject(new Error('Synthetic server failure'));
          return;
        }
        const needle = query.search.trim().toLowerCase();
        const filtered = SYNTHETIC_ROOM_REQUESTS.filter(
          (r) => (needle === '' || r.room.includes(needle)) && (query.statuses.length === 0 || query.statuses.includes(r.status)),
        );
        const ordered = query.sort === 'newest' ? filtered : [...filtered].reverse();
        const start = cursor === null ? 0 : Number(cursor.replace('syn-cursor:', ''));
        const items = ordered.slice(start, start + limit);
        const next = start + items.length;
        const hasMore = next < ordered.length;
        resolve({ items, hasMore, nextCursor: hasMore ? `syn-cursor:${next}` : null });
      }, latencyMs);
      signal.addEventListener('abort', () => {
        clearTimeout(timer);
        const aborted = new Error('Aborted');
        aborted.name = 'AbortError';
        reject(aborted);
      });
    });
}
