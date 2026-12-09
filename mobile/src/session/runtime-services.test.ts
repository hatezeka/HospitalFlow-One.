/**
 * Production service wiring (MOB-NAV-04/06). Supabase and the keystore are
 * labelled MOCKS; no project is contacted and no session is created.
 */
import { createRuntimeServices } from './runtime-services';

const mockGetSupabase = jest.fn(() => ({ auth: { getSession: jest.fn(async () => ({ data: { session: null }, error: null })) } }));
const mockReadSupabaseConfig = jest.fn();

jest.mock('../../lib/supabase', () => ({
  getSupabase: () => mockGetSupabase(),
  readSupabaseConfig: () => mockReadSupabaseConfig(),
}));
// MOCK: keystore-backed storage.
jest.mock('./secure-session-storage', () => {
  const map = new Map<string, string>();
  return {
    createSessionStorage: () => ({
      getItem: async (k: string) => map.get(k) ?? null,
      setItem: async (k: string, v: string) => void map.set(k, v),
      removeItem: async (k: string) => void map.delete(k),
    }),
  };
});

const saved = process.env.EXPO_PUBLIC_HF1_API_BASE_URL;
const savedEnvironment = process.env.EXPO_PUBLIC_HF1_ENVIRONMENT;
afterEach(() => {
  if (saved === undefined) delete process.env.EXPO_PUBLIC_HF1_API_BASE_URL;
  else process.env.EXPO_PUBLIC_HF1_API_BASE_URL = saved;
  if (savedEnvironment === undefined) delete process.env.EXPO_PUBLIC_HF1_ENVIRONMENT;
  else process.env.EXPO_PUBLIC_HF1_ENVIRONMENT = savedEnvironment;
  mockGetSupabase.mockClear();
});

describe('createRuntimeServices', () => {
  it('fails closed, reporting both configurations, and creates no client', () => {
    delete process.env.EXPO_PUBLIC_HF1_API_BASE_URL;
    mockReadSupabaseConfig.mockReturnValueOnce({ ok: false, issues: [{ variable: 'EXPO_PUBLIC_SUPABASE_URL', code: 'missing' }] });
    const result = createRuntimeServices();
    expect(result).toEqual({
      ok: false,
      issues: [
        { variable: 'EXPO_PUBLIC_SUPABASE_URL', code: 'missing' },
        { variable: 'EXPO_PUBLIC_HF1_API_BASE_URL', code: 'missing' },
      ],
    });
    expect(mockGetSupabase).not.toHaveBeenCalled();
  });

  it('fails closed when only the API base URL is invalid', () => {
    process.env.EXPO_PUBLIC_HF1_API_BASE_URL = 'http://api.hf1.synthetic';
    mockReadSupabaseConfig.mockReturnValueOnce({ ok: true, config: { url: 'https://synthetic-project.hf1.synthetic', anonKey: 'k' } });
    expect(createRuntimeServices()).toMatchObject({ ok: false, issues: [{ code: 'insecure-protocol' }] });
    expect(mockGetSupabase).not.toHaveBeenCalled();
  });

  it('wires the real API gateways (never a synthetic one) from valid configuration', async () => {
    process.env.EXPO_PUBLIC_HF1_ENVIRONMENT = 'synthetic';
    process.env.EXPO_PUBLIC_HF1_API_BASE_URL = 'https://api.hf1.synthetic';
    mockReadSupabaseConfig.mockReturnValueOnce({ ok: true, config: { url: 'https://synthetic-project.hf1.synthetic', anonKey: 'k' } });
    const result = createRuntimeServices();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(mockGetSupabase).toHaveBeenCalledTimes(1);
    expect(Object.keys(result.services).sort()).toEqual(['activity', 'api', 'auth', 'identity', 'notificationStream']);
    // No session: the client refuses to send an authenticated request.
    expect(await result.services.identity.getProfile()).toMatchObject({ ok: false, kind: 'unauthenticated' });
    expect(await result.services.notificationStream?.({
      hospitalId: '5e770000-0000-4000-8000-000000000001',
      cursor: null,
      signal: new AbortController().signal,
    })).toMatchObject({ ok: false, status: 401 });
    await result.services.activity!.write(42);
    expect(await result.services.activity!.read()).toBe(42);
  });
});
