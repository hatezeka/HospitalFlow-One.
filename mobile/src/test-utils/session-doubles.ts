/**
 * Labelled test doubles (MOCKS) for the session layer. They stand in for
 * Supabase Auth and the backend identity API; no project, no network and no
 * real identity is involved. All identifiers use the reserved synthetic
 * `5e000000-` prefix.
 */
import type { ApiFailure, ApiResult } from '@/services/api/client/api-client';
import { toPresentableError } from '@/services/api/errors';
import type { IdentityApi } from '@/services/identity/identity-api';
import type { AuthGateway, ProviderSession, ProviderSessionEvent } from '@/session/auth-gateway';

export const SYN = {
  user: '5e000000-0000-4000-8000-000000000001',
  profile: '5e000000-0000-4000-8000-000000000002',
  h1: '5e000000-0000-4000-8000-0000000000a1',
  h2: '5e000000-0000-4000-8000-0000000000a2',
  m1: '5e000000-0000-4000-8000-0000000000b1',
  m2: '5e000000-0000-4000-8000-0000000000b2',
} as const;

export const okResult = <T>(data: T): ApiResult<T> => ({ ok: true, status: 200, data, requestId: null });

export const failure = (status: number, code: string | null, kind: ApiFailure['kind'] = 'http'): ApiFailure => ({
  ok: false,
  kind,
  status,
  error: toPresentableError(code ? { code } : null),
  outcomeUnknown: false,
  requestId: null,
});

export type MockAuth = AuthGateway & {
  emit: (event: ProviderSessionEvent, session: ProviderSession | null) => void;
};

export function createMockAuth(initial: ProviderSession | null = { subject: SYN.user }): MockAuth {
  let session = initial;
  let listener: ((e: ProviderSessionEvent, s: ProviderSession | null) => void) | null = null;
  return {
    restoreSession: jest.fn(async () => session),
    getAccessToken: jest.fn(async () => (session ? 'synthetic-token' : null)),
    signInWithPassword: jest.fn(async (email: string) => {
      if (email.startsWith('wrong')) return { ok: false as const, reason: 'invalidCredentials' as const };
      session = { subject: SYN.user };
      return { ok: true as const };
    }),
    signOut: jest.fn(async () => {
      session = null;
    }),
    onSessionChange: (l) => {
      listener = l;
      return () => {
        listener = null;
      };
    },
    emit: (event, s) => {
      session = s;
      listener?.(event, s);
    },
  };
}

export type Memberships = readonly { hospitalId: string; membershipId: string }[];

export function createMockIdentity(
  options: {
    memberships?: Memberships;
    permissions?: Record<string, readonly string[]>;
    overrides?: Partial<IdentityApi>;
  } = {},
): IdentityApi & { setPermissions: (hospitalId: string, codes: readonly string[]) => void } {
  const memberships = options.memberships ?? [
    { hospitalId: SYN.h1, membershipId: SYN.m1 },
    { hospitalId: SYN.h2, membershipId: SYN.m2 },
  ];
  const permissions: Record<string, readonly string[]> = { ...(options.permissions ?? {}) };
  return {
    getIdentity: jest.fn(async () => okResult({ user: { id: SYN.user, email: 'synthetic.user@hf1.invalid' } })),
    getProfile: jest.fn(async () => okResult({ profile: { id: SYN.profile, displayName: 'Synthetic User', status: 'ACTIVE' as const } })),
    listHospitals: jest.fn(async () => okResult({ hospitals: memberships })),
    getContext: jest.fn(async (hospitalId: string) =>
      okResult({ context: { hospitalId, membershipId: memberships.find((m) => m.hospitalId === hospitalId)!.membershipId } }),
    ),
    listPermissions: jest.fn(async (hospitalId: string) => okResult({ permissions: [...(permissions[hospitalId] ?? [])] })),
    setPermissions: (hospitalId, codes) => {
      permissions[hospitalId] = codes;
    },
    ...options.overrides,
  };
}

/** Published codes that unlock exactly one operation-backed workspace each. */
export const NURSING_CODES = ['encounter.read.assigned'] as const;
export const WORKFLOW_CODES = ['workflow.task.read.assigned'] as const;
export const PATIENT_SELF_CODES = ['identity.membership.read.self'] as const;
