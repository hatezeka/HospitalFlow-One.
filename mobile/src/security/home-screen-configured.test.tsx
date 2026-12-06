/**
 * Behaviour of the legacy home screen after the P16.01.01 lint correction
 * (no synchronous setState inside the data-loading effect). Supabase is a
 * labelled mock; all rows are synthetic.
 */
import { fireEvent, render, screen } from '@testing-library/react-native';

type Row = {
  id: string;
  dhoma: string;
  pershkrimi: string;
  prioriteti: string;
  statusi: string;
  created_at: string;
};

const SYNTHETIC_ROWS: Row[] = [
  {
    id: '5e000000-0000-4000-8000-0000000000a1',
    dhoma: 'S-101 (sintetike)',
    pershkrimi: 'Pastrim sintetik',
    prioriteti: 'larte',
    statusi: 'ne_pritje',
    created_at: '2026-01-01T00:00:00Z',
  },
];

const mockState: {
  session: object | null;
  result: { data: Row[] | null; error: { message: string } | null };
  listener: ((event: string, session: object | null) => void) | null;
} = { session: null, result: { data: [], error: null }, listener: null };

const mockFrom = jest.fn(() => ({
  select: () => ({ order: () => Promise.resolve(mockState.result) }),
}));
const mockSignOut = jest.fn(() => Promise.resolve({ error: null }));

// MOCK: Supabase client; never contacts a project.
jest.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    auth: {
      onAuthStateChange: (cb: (event: string, session: object | null) => void) => {
        mockState.listener = cb;
        return { data: { subscription: { unsubscribe: () => undefined } } };
      },
      getSession: () => Promise.resolve({ data: { session: mockState.session }, error: null }),
      signOut: mockSignOut,
      signInWithPassword: jest.fn(),
    },
    from: mockFrom,
  }),
}));
// MOCK: native SQLite storage is unavailable under Jest.
jest.mock('expo-sqlite/localStorage/install', () => {
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: () => null,
    setItem: () => undefined,
    removeItem: () => undefined,
  };
  return {};
});

process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://synthetic-project.supabase.co';
process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = 'sb_publishable_synthetic0000000000000000';

// eslint-disable-next-line @typescript-eslint/no-require-imports -- must load after the environment is set
const HomeScreen = require('../legacy/LegacyCleaningRequestsScreen').default as React.ComponentType;

beforeEach(() => {
  mockFrom.mockClear();
  mockState.session = null;
  mockState.result = { data: [], error: null };
});

describe('home screen with a valid (synthetic) configuration', () => {
  it('without a session shows sign-in and requests no data', async () => {
    await render(<HomeScreen />);
    expect(await screen.findByPlaceholderText('Shkruaj emailin')).toBeTruthy();
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it('loads requests after sign-in and refreshes on demand', async () => {
    mockState.session = { user: { id: 'synthetic' } };
    mockState.result = { data: SYNTHETIC_ROWS, error: null };
    await render(<HomeScreen />);
    expect(await screen.findByText('Gjithsej kërkesa: 1')).toBeTruthy();
    expect(screen.getByText('S-101 (sintetike)', { exact: false })).toBeTruthy();
    expect(mockFrom).toHaveBeenCalledWith('kerkesat_pastrimit');

    mockState.result = { data: [...SYNTHETIC_ROWS, { ...SYNTHETIC_ROWS[0], id: '5e000000-0000-4000-8000-0000000000a2' }], error: null };
    await fireEvent.press(screen.getByText(/Rifresko/));
    expect(await screen.findByText('Gjithsej kërkesa: 2')).toBeTruthy();
  });

  it('shows the read error returned by the data source', async () => {
    mockState.session = { user: { id: 'synthetic' } };
    mockState.result = { data: null, error: { message: 'synthetic failure' } };
    await render(<HomeScreen />);
    expect(await screen.findByText('Gabim: synthetic failure')).toBeTruthy();
  });

  it('signing out returns to sign-in and clears loaded requests', async () => {
    mockState.session = { user: { id: 'synthetic' } };
    mockState.result = { data: SYNTHETIC_ROWS, error: null };
    await render(<HomeScreen />);
    await screen.findByText('Gjithsej kërkesa: 1');
    await fireEvent.press(screen.getByText('Dil nga llogaria'));
    expect(mockSignOut).toHaveBeenCalled();
    expect(await screen.findByPlaceholderText('Shkruaj emailin')).toBeTruthy();
    expect(screen.queryByText('Gjithsej kërkesa: 1')).toBeNull();
  });
});
