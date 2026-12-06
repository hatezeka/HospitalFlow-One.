/**
 * MOCK: synthetic patient self-service backend for P16.04 tests.
 *
 * It answers the eleven published `/patients/me*` operations with bodies
 * shaped exactly like the P07 OpenAPI contract, behind a fake `fetch` that is
 * passed to the REAL typed client (`createApiClient`). No network, no backend
 * and no real patient: every identifier uses the reserved synthetic
 * `5e000000-` prefix and every value is invented test data. Evidence produced
 * with it is "synthetic contract-shaped", never "real backend integration".
 *
 * Behaviour modelled from the contract (and only that):
 *  - contact PATCH with `expectedVersion`; stale version → 409
 *    EXPECTED_VERSION_CONFLICT; absent field kept, `null` clears;
 *  - assistance POST with `Idempotency-Key`; same key + same body → same id;
 *    same key + other body → 409 IDEMPOTENCY_CONFLICT;
 *  - opaque cursors with the `hasMore ⇔ nextCursor` invariant;
 *  - 404 RESOURCE_NOT_FOUND for absent location / unknown ids.
 * Faults (network loss, 503 outcome unknown, 403…) are injected per call.
 */
import { createApiClient, type ApiClient } from '@/services/api/client/api-client';

const P = '/api/v1/hospitals/patients/me';
export const SYNTHETIC_API_BASE = 'https://api.hf1.invalid';

let seq = 0;
const syntheticId = (block: string) => `5e000000-0000-4000-8000-${block}${String(++seq).padStart(12 - block.length, '0')}`;

export const PAT = {
  patient: '5e000000-0000-4000-8000-0000000000c1',
  encA: '5e000000-0000-4000-8000-0000000000e1',
  encB: '5e000000-0000-4000-8000-0000000000e2',
  encOld: '5e000000-0000-4000-8000-0000000000e9',
  location: '5e000000-0000-4000-8000-0000000000d1',
  room: '5e000000-0000-4000-8000-0000000000d2',
  bed: '5e000000-0000-4000-8000-0000000000d3',
  req1: '5e000000-0000-4000-8000-0000000000f1',
  req2: '5e000000-0000-4000-8000-0000000000f2',
} as const;

/** All patient self-service codes of the published operations. */
export const PATIENT_FULL_CODES = [
  'identity.membership.read.self',
  'patient.contact.manage.self',
  'encounter.history.read.self',
  'workflow.request.read.self',
  'workflow.request.create',
] as const;

export type SyntheticRequest = { method: string; path: string; query: URLSearchParams; headers: Record<string, string>; body: unknown };
type Reply = { status: number; body?: unknown } | 'network';
type Fault = (req: SyntheticRequest) => Reply | undefined;

type Encounter = { encounterId: string; type: string; status: string; openedAt: string };
type HistoryRow = Encounter & { activationRecordedAt: string | null; closedAt: string | null };
type RequestRow = { requestId: string; encounterId: string; status: string; createdAt: string; updatedAt: string; description: string | null };

const zero = { pending: 0, assigned: 0, accepted: 0, inProgress: 0, pendingVerification: 0, verified: 0, completed: 0, cancelled: 0 };

export function createPatientBackend(
  seed: {
    linked?: boolean;
    encounters?: Encounter[];
    withLocation?: boolean;
    careTeam?: number;
    requests?: RequestRow[];
    history?: HistoryRow[];
  } = {},
) {
  const state = {
    linked: seed.linked ?? true,
    contact: { telephone: '+355600000001' as string | null, email: 'patient.synthetic@hf1.invalid' as string | null, version: 3 },
    encounters: seed.encounters ?? [{ encounterId: PAT.encA, type: 'INPATIENT', status: 'ACTIVE', openedAt: '2026-11-30T08:15:00Z' }],
    withLocation: seed.withLocation ?? true,
    careTeam: Array.from({ length: seed.careTeam ?? 2 }, (_, i) => ({
      assignmentId: `5e000000-0000-4000-8000-0000000a${String(i).padStart(4, '0')}`,
      duty: i % 2 === 0 ? 'NURSE' : 'PHYSICIAN',
      startedAt: '2026-11-30T09:00:00Z',
    })),
    requests:
      seed.requests ??
      ([
        { requestId: PAT.req1, encounterId: PAT.encA, status: 'OPEN', createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:05:00Z', description: 'Synthetic: need water' },
        { requestId: PAT.req2, encounterId: PAT.encA, status: 'COMPLETED', createdAt: '2026-11-30T12:00:00Z', updatedAt: '2026-11-30T12:30:00Z', description: null },
      ] as RequestRow[]),
    history:
      seed.history ??
      ([
        { encounterId: PAT.encA, type: 'INPATIENT', status: 'ACTIVE', openedAt: '2026-11-30T08:15:00Z', activationRecordedAt: '2026-11-30T08:20:00Z', closedAt: null },
        { encounterId: PAT.encOld, type: 'OUTPATIENT', status: 'COMPLETED', openedAt: '2026-10-01T09:00:00Z', activationRecordedAt: null, closedAt: '2026-10-01T11:00:00Z' },
      ] as HistoryRow[]),
    progressAvailable: true,
    idempotency: new Map<string, { body: string; requestId: string }>(),
  };
  const calls: SyntheticRequest[] = [];
  const faults: { match: (r: SyntheticRequest) => boolean; fault: Fault; once: boolean }[] = [];

  const meta = () => ({ requestId: syntheticId('0000b') });
  const resource = (data: unknown, status = 200): Reply => ({ status, body: { data, meta: meta() } });
  const error = (status: number, code: string): Reply => ({ status, body: { error: { code, retryable: false }, meta: meta() } });

  function page<T>(rows: T[], q: URLSearchParams): Reply {
    const limit = Number(q.get('limit') ?? '20');
    const start = q.get('cursor') ? Number(q.get('cursor')!.slice(1)) : 0;
    const slice = rows.slice(start, start + limit);
    const hasMore = start + limit < rows.length;
    return { status: 200, body: { data: slice, meta: { ...meta(), pagination: { limit, hasMore, nextCursor: hasMore ? `c${start + limit}` : null } } } };
  }
  const byStatus = <T extends { status: string }>(rows: T[], q: URLSearchParams) => (q.get('status') ? rows.filter((r) => r.status === q.get('status')) : rows);
  const own = (id: string) => state.encounters.some((e) => e.encounterId === id);
  const progressOf = (r: RequestRow) => ({
    requestId: r.requestId,
    encounterId: r.encounterId,
    status: r.status,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    description: r.description,
    tasks: r.status === 'COMPLETED' ? { ...zero, completed: 1 } : { ...zero, assigned: 1 },
    verifications: { pending: 0, approved: 0, rejected: 0, voided: 0 },
    escalations: { open: 0, resolved: 0 },
  });

  function route(req: SyntheticRequest): Reply {
    const { method, path, query } = req;
    if (!path.startsWith(P)) return error(404, 'ROUTE_NOT_FOUND');
    const rest = path.slice(P.length);
    if (!state.linked) return error(404, 'RESOURCE_NOT_FOUND');
    if (method === 'GET' && rest === '') return resource({ patientId: PAT.patient, recordCode: 'SYN-0001', identityStatus: 'VERIFIED' });
    if (rest === '/contact' && method === 'GET') return resource(state.contact);
    if (rest === '/contact' && method === 'PATCH') {
      const body = req.body as { expectedVersion: number; telephone?: string | null; email?: string | null };
      if (body.expectedVersion !== state.contact.version) return error(409, 'EXPECTED_VERSION_CONFLICT');
      state.contact = {
        telephone: body.telephone !== undefined ? body.telephone : state.contact.telephone,
        email: body.email !== undefined ? body.email : state.contact.email,
        version: state.contact.version + 1,
      };
      return resource(state.contact);
    }
    if (method === 'GET' && rest === '/encounters') return page(byStatus(state.encounters, query), query);
    if (method === 'GET' && rest === '/encounters/history') return page(byStatus(state.history, query), query);
    let m = /^\/encounters\/([^/]+)\/(location|care-team)$/.exec(rest);
    if (method === 'GET' && m) {
      if (!own(m[1])) return error(404, 'RESOURCE_NOT_FOUND');
      if (m[2] === 'care-team') return page(state.careTeam, query);
      if (!state.withLocation) return error(404, 'RESOURCE_NOT_FOUND');
      return resource({ encounterId: m[1], locationId: PAT.location, roomId: PAT.room, bedId: null, startedAt: '2026-11-30T08:30:00Z' });
    }
    if (method === 'GET' && rest === '/requests') {
      const rows = byStatus(state.requests, query).map(({ description: _d, ...r }) => r);
      return page(rows, query);
    }
    m = /^\/requests\/([^/]+)(\/progress)?$/.exec(rest);
    if (method === 'GET' && m) {
      const r = state.requests.find((x) => x.requestId === m![1]);
      if (!r) return error(404, 'RESOURCE_NOT_FOUND');
      if (m[2]) return state.progressAvailable ? resource(progressOf(r)) : error(404, 'RESOURCE_NOT_FOUND');
      const { description: _d, ...row } = r;
      return resource(row);
    }
    if (method === 'POST' && rest === '/requests') {
      const key = req.headers['Idempotency-Key'];
      const raw = JSON.stringify(req.body);
      const seen = state.idempotency.get(key);
      if (seen) return seen.body === raw ? resource({ requestId: seen.requestId }, 201) : error(409, 'IDEMPOTENCY_CONFLICT');
      const body = req.body as { encounterId: string; description?: string };
      if (!own(body.encounterId)) return error(409, 'BUSINESS_STATE_CONFLICT');
      const requestId = syntheticId('000f');
      state.idempotency.set(key, { body: raw, requestId });
      const now = '2026-12-06T10:00:00Z';
      state.requests.unshift({ requestId, encounterId: body.encounterId, status: 'OPEN', createdAt: now, updatedAt: now, description: body.description ?? null });
      return resource({ requestId }, 201);
    }
    return error(404, 'ROUTE_NOT_FOUND');
  }

  const fetch = jest.fn(async (url: string, init: RequestInit) => {
    const u = new URL(url);
    const req: SyntheticRequest = {
      method: init.method ?? 'GET',
      path: u.pathname,
      query: u.searchParams,
      headers: { ...(init.headers as Record<string, string>) },
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    };
    calls.push(req);
    let reply: Reply | undefined;
    const i = faults.findIndex((f) => f.match(req));
    if (i >= 0) {
      reply = faults[i].fault(req);
      if (faults[i].once) faults.splice(i, 1);
    }
    reply ??= route(req);
    if (reply === 'network') throw new TypeError('Synthetic network failure');
    const text = reply.body === undefined ? '' : JSON.stringify(reply.body);
    return { status: reply.status, headers: { get: () => null }, text: async () => text } as unknown as Response;
  });

  return {
    state,
    calls,
    fetch,
    /** Inject a fault for matching requests (`once` by default). The route still runs when the fault returns undefined. */
    fault(match: (r: SyntheticRequest) => boolean, fault: Fault, once = true) {
      faults.push({ match, fault, once });
    },
    callsTo(method: string, suffix: string) {
      return calls.filter((c) => c.method === method && c.path === `${P}${suffix}`);
    },
    client(): ApiClient {
      return createApiClient({ baseUrl: SYNTHETIC_API_BASE, getAccessToken: async () => 'synthetic-token', fetch: fetch as unknown as typeof globalThis.fetch });
    },
    route,
  };
}

export type PatientBackend = ReturnType<typeof createPatientBackend>;
export const PATIENT_PATH = P;
