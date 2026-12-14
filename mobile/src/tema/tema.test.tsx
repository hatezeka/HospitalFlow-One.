import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { TemaProvider, useTema } from './tema';

let mockSkemaEPajisjes: 'light' | 'dark' = 'light';
jest.mock('@/hooks/use-color-scheme', () => ({ useColorScheme: () => mockSkemaEPajisjes }));

// Ne Jest s'ka localStorage: nje ruajtje e thjeshte ne memorie.
const ruajtja = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => ruajtja.get(k) ?? null,
    setItem: (k: string, v: string) => void ruajtja.set(k, String(v)),
    removeItem: (k: string) => void ruajtja.delete(k),
    clear: () => ruajtja.clear(),
  },
});

const wrapper =({ children }: { children: ReactNode }) => <TemaProvider>{children}</TemaProvider>;

describe('Tema (light / dark / sipas pajisjes)', () => {
  beforeEach(() => {
    localStorage.clear();
    mockSkemaEPajisjes = 'light';
  });

  it('pa zgjedhje te ruajtur ndjek pajisjen', async () => {
    mockSkemaEPajisjes = 'dark';
    const { result } = await renderHook(() => useTema(), { wrapper });
    expect(result.current.zgjedhja).toBe('system');
    expect(result.current.modi).toBe('dark');
    expect(result.current.eErret).toBe(true);
  });

  it('zgjedhja e qarte ruhet dhe mund te kthehet te pajisja', async () => {
    mockSkemaEPajisjes = 'dark';
    const { result } = await renderHook(() => useTema(), { wrapper });

    await act(async () => result.current.vendos('light'));
    expect(result.current.modi).toBe('light');
    expect(localStorage.getItem('hf_tema')).toBe('light');

    await act(async () => result.current.vendos('system'));
    expect(result.current.modi).toBe('dark');
    expect(localStorage.getItem('hf_tema')).toBeNull();
  });

  it('ndrysho() kalon te tema e kundert e asaj qe shfaqet', async () => {
    const { result } = await renderHook(() => useTema(), { wrapper });
    expect(result.current.modi).toBe('light');
    await act(async () => result.current.ndrysho());
    expect(result.current.modi).toBe('dark');
    expect(result.current.zgjedhja).toBe('dark');
  });

  it('lexon zgjedhjen e ruajtur me pare', async () => {
    localStorage.setItem('hf_tema', 'dark');
    const { result } = await renderHook(() => useTema(), { wrapper });
    expect(result.current.modi).toBe('dark');
  });
});
