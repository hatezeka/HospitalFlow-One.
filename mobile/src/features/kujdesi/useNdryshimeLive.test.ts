import { renderHook } from '@testing-library/react-native';
import { AppState } from 'react-native';

import { PRITJA_MS, krijoGrumbullues, useNdryshimeLive } from './useNdryshimeLive';

type Dëgjuesi = { filtri: Record<string, unknown>; cb: () => void };
type MockKanali = { emri: string; degjuesit: Dëgjuesi[]; statusi?: (s: string) => void };

const mockKanalet: MockKanali[] = [];
const mockRemoveChannel = jest.fn(async () => 'ok');
const mockKonfigurimi = { ok: true };

jest.mock('../../../lib/supabase', () => ({
  get konfigurimiSupabase() {
    return mockKonfigurimi;
  },
  supabase: {
    channel: (emri: string) => {
      const k: MockKanali = { emri, degjuesit: [] };
      mockKanalet.push(k);
      const api = {
        on: (_lloji: string, filtri: Record<string, unknown>, cb: () => void) => {
          k.degjuesit.push({ filtri, cb });
          return api;
        },
        subscribe: (cb: MockKanali['statusi']) => {
          k.statusi = cb;
          return api;
        },
      };
      return api;
    },
    removeChannel: (...a: unknown[]) => mockRemoveChannel(...(a as [])),
  },
}));

describe('krijoGrumbullues', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('bashkon thirrjet e njepasnjeshme ne nje', () => {
    const fn = jest.fn();
    const g = krijoGrumbullues(fn, 100);
    g.thirr();
    jest.advanceTimersByTime(50);
    g.thirr();
    g.thirr();
    jest.advanceTimersByTime(99);
    expect(fn).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('anulo nuk lejon thirrjen e pritur', () => {
    const fn = jest.fn();
    const g = krijoGrumbullues(fn, 100);
    g.thirr();
    g.anulo();
    jest.advanceTimersByTime(500);
    expect(fn).not.toHaveBeenCalled();
  });
});

describe('useNdryshimeLive', () => {
  // Mock-u i jest-expo nuk kthen subscription; React Native e kthen gjithmone.
  let ndryshimetEAplikacionit: ((s: string) => void)[] = [];
  const largimet = jest.fn();

  beforeEach(() => {
    jest.useFakeTimers();
    mockKanalet.length = 0;
    mockRemoveChannel.mockClear();
    mockKonfigurimi.ok = true;
    ndryshimetEAplikacionit = [];
    largimet.mockClear();
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_e, cb) => {
      ndryshimetEAplikacionit.push(cb as (s: string) => void);
      return { remove: largimet } as unknown as ReturnType<typeof AppState.addEventListener>;
    });
  });
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('degjon cdo tabele me filtrin e saj dhe rifreskon nje here per disa ngjarje', async () => {
    const onNdryshim = jest.fn();
    await renderHook(() =>
      useNdryshimeLive(
        [{ tabela: 'service_requests', filtri: 'id=eq.k1' }, { tabela: 'task_escalations' }],
        onNdryshim
      )
    );

    expect(mockKanalet).toHaveLength(1);
    const [k] = mockKanalet;
    expect(k.degjuesit.map((d) => d.filtri)).toEqual([
      { event: '*', schema: 'public', table: 'service_requests', filter: 'id=eq.k1' },
      { event: '*', schema: 'public', table: 'task_escalations' },
    ]);

    k.degjuesit[0].cb();
    k.degjuesit[1].cb();
    k.degjuesit[0].cb();
    jest.advanceTimersByTime(PRITJA_MS);
    expect(onNdryshim).toHaveBeenCalledTimes(1);
  });

  it('rifreskon pas rilidhjes, por jo ne lidhjen e pare', async () => {
    const onNdryshim = jest.fn();
    await renderHook(() => useNdryshimeLive([{ tabela: 'appointments' }], onNdryshim));
    const [k] = mockKanalet;

    k.statusi?.('SUBSCRIBED');
    jest.advanceTimersByTime(PRITJA_MS);
    expect(onNdryshim).not.toHaveBeenCalled();

    k.statusi?.('CHANNEL_ERROR');
    k.statusi?.('SUBSCRIBED');
    jest.advanceTimersByTime(PRITJA_MS);
    expect(onNdryshim).toHaveBeenCalledTimes(1);
  });

  it('rifreskon kur aplikacioni kthehet ne plan te pare', async () => {
    const onNdryshim = jest.fn();
    await renderHook(() => useNdryshimeLive([{ tabela: 'appointments' }], onNdryshim));

    ndryshimetEAplikacionit[0]('background');
    ndryshimetEAplikacionit[0]('active');
    jest.advanceTimersByTime(PRITJA_MS);
    expect(onNdryshim).toHaveBeenCalledTimes(1);
  });

  it('nuk e rihap kanalin per te njejtat burime dhe e mbyll ne largim', async () => {
    const { rerender, unmount } = await renderHook(
      ({ id }: { id: string }) => useNdryshimeLive([{ tabela: 'service_requests', filtri: `id=eq.${id}` }], jest.fn()),
      { initialProps: { id: 'a' } }
    );
    await rerender({ id: 'a' });
    expect(mockKanalet).toHaveLength(1);

    await rerender({ id: 'b' });
    expect(mockKanalet).toHaveLength(2);
    expect(mockRemoveChannel).toHaveBeenCalledTimes(1);

    await unmount();
    expect(mockRemoveChannel).toHaveBeenCalledTimes(2);
    expect(largimet).toHaveBeenCalledTimes(2);
  });

  it('pa konfigurim te vlefshem nuk hap kanal', async () => {
    mockKonfigurimi.ok = false;
    await renderHook(() => useNdryshimeLive([{ tabela: 'appointments' }], jest.fn()));
    expect(mockKanalet).toHaveLength(0);
  });
});
