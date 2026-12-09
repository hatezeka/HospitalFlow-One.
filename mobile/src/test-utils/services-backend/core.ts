/**
 * Labelled MOCK: the contract-enforcing CORE of ONE synthetic backend for
 * the six P16.08 hospital-service areas of the pinned P15 contract
 * (backend commit 9e1367c, docs/p16-08/CONTRACT_SOURCE.md), behind a fake
 * `fetch` given to the REAL typed client (`createApiClient`).
 *
 * This core is area-neutral. Each area adds ONE module (`transport.ts` for
 * P16.08-A; later `equipment.ts`, `laboratory.ts`, `radiology.ts`,
 * `pharmacy.ts`, `nutrition.ts`) through `core.register(prefix, handlers)`
 * and shares the cross-area facts kept here (`shared`): Organization
 * topology, Care placements and care teams, staff, and the CANONICAL
 * equipment registry and reservations, which the narrative makes
 * authoritative for Transport, Laboratory and Radiology
 * (equipment-and-maintenance.md § Identiteti dhe integrimi i transportit;
 * internal-patient-transport-api.md § Disponueshmëria dhe kufijtë).
 * An operation of a registered prefix without a handler answers 500
 * INTERNAL_ERROR and is listed in `unimplemented`.
 *
 * Enforced for every operation, from the generated `OPERATIONS` table and
 * the pinned OpenAPI document itself:
 *  - routing by method + path template;
 *  - `X-Hospital-Id` membership of the acting principal (403 HOSPITAL_ACCESS_DENIED);
 *  - `x-authorization` ALL/ANY per hospital (403 PERMISSION_DENIED), BEFORE
 *    any idempotent replay (the permission is re-checked before reuse);
 *  - path identifiers (400 REQUEST_PATH_INVALID);
 *  - the published query schema (`x-query-schema`, integer ranges) and request
 *    body schema (400 REQUEST_VALIDATION_FAILED / REQUEST_BODY_INVALID);
 *  - `Idempotency-Key` where published: required and well-formed (400), replay
 *    of the same body under the same key, 409 IDEMPOTENCY_CONFLICT for another
 *    body; keys are scoped by hospital, operation and actor;
 *  - opaque cursors bound to operation, path (and so the parent resource),
 *    hospital, actor and filters (400 CURSOR_INVALID), at most 100 rows a page;
 *  - versioned error envelopes `{ error: { code, message }, meta: { requestId } }`;
 *  - SELF-CHECK: every reply is validated against the published response
 *    schema of its status and its error code against the published enum;
 *    a mismatch is recorded in `violations` (tests assert it stays empty),
 *    so the synthetic state the client sees is contract-valid.
 *
 * It is NOT PostgreSQL and proves nothing about real concurrency, real
 * authorization or the real backend. Identifiers use the per-area synthetic
 * prefixes of docs/p16-08/IMPLEMENTATION_GUIDE.md § 2; no real person,
 * patient, product, lot, location or infrastructure is represented.
 */
import fs from 'node:fs';
import path from 'node:path';

import { parseEffectivePermissions } from '@/access/permissions';
import { satisfiesRequirements } from '@/navigation/operation-access';
import { createApiClient, type ApiClient } from '@/services/api/client/api-client';
import { OPERATIONS, type OperationId } from '@/services/api/generated/openapi.generated';

export const SERVICES_API_BASE = 'https://api.hf1-services.invalid';

/** Synthetic identifier prefixes (IMPLEMENTATION_GUIDE.md § 2). `5e70ffff-` is the shared (Org / Care / core) block. */
export const SERVICE_PREFIXES = {
  shared: '5e70ffff-0000-4000-8000-',
  transport: '5e710000-0000-4000-8000-',
  equipment: '5e720000-0000-4000-8000-',
  laboratory: '5e730000-0000-4000-8000-',
  radiology: '5e740000-0000-4000-8000-',
  pharmacy: '5e750000-0000-4000-8000-',
  nutrition: '5e760000-0000-4000-8000-',
} as const;
export type ServiceArea = keyof typeof SERVICE_PREFIXES;

export const fixedId = (area: ServiceArea, n: string) => `${SERVICE_PREFIXES[area]}${n.padStart(12, '0')}`;

export type ServiceActor = {
  readonly name: string;
  /** Effective permission codes per hospital. */
  readonly codes: Readonly<Record<string, readonly string[]>>;
  /** Staff identity of the acting professional (department, Care team and assignment checks). */
  readonly staffId?: string;
};

export type SyntheticRequest = { method: string; path: string; query: URLSearchParams; headers: Record<string, string>; body: unknown };
export type Reply = { status: number; body?: unknown } | 'network';
export type Ctx = {
  readonly op: OperationId;
  readonly req: SyntheticRequest;
  /** Decoded path parameters. */
  readonly p: Record<string, string>;
  /** The validated JSON body (empty object for operations without a body). */
  readonly b: Record<string, unknown>;
  readonly q: URLSearchParams;
  readonly hospitalId: string;
  readonly actor: ServiceActor;
};
export type Handler = (ctx: Ctx) => Reply;

// ---------------------------------------------------------------- shared cross-area facts (Org, Care, canonical equipment)

export type StaffRow = {
  hospitalId: string;
  staffId: string;
  staffCode: string;
  departmentId: string;
  active: boolean;
  /** Operational flags of the synthetic staff member (identifiers only; never a role grant on the client). */
  transportWorker: boolean;
  /** P16.08-B: a maintenance technician of its department (identifier flag only). */
  maintenanceTechnician?: boolean;
  /** P16.08-B: hospital-wide equipment scope (the hospital administrator perspective of the MOCK). */
  hospitalScope?: boolean;
};
export type RoomRow = { hospitalId: string; roomId: string; departmentId: string; active: boolean };
export type BedRow = { hospitalId: string; bedId: string; roomId: string; active: boolean };
/** A Care placement (encounter location). Occupancy of a bed is a Care fact. */
export type PlacementRow = { hospitalId: string; locationId: string; patientId: string; encounterId: string; departmentId: string; roomId: string; bedId: string | null; active: boolean };
export type EncounterRow = { hospitalId: string; encounterId: string; patientId: string; active: boolean; patientReference: string };
/** Canonical equipment asset (Equipment and Maintenance is authoritative; P16.08-B owns its lifecycle). */
export type AssetRow = {
  hospitalId: string;
  assetId: string;
  reference: string;
  kind: string;
  /** Transport's read of the canonical eligibility; P16.08-B replaces it with a getter over the equipment facts. */
  operationallyAvailable: boolean;
  version: number;
  /** P16.08-B: the canonical equipment facts (lifecycle, technical condition, steward, location), owned by `equipment.ts`. */
  equipment?: unknown;
};
/** Canonical exclusive equipment reservation shared by Transport, Laboratory, Radiology and Maintenance. */
export type AssetReservationRow = {
  reservationId: string;
  hospitalId: string;
  assetId: string;
  purpose: 'TRANSPORT' | 'MAINTENANCE' | 'LABORATORY' | 'RADIOLOGY' | 'INSPECTION' | 'OPERATIONS';
  requestId: string | null;
  reservedByStaffId: string;
  reservedAt: string;
  releasedAt: string | null;
  endReason: string | null;
  /** P16.08-B interval plans: `[startsAt, endsAt)` (absent / null = an immediate hold). */
  startsAt?: string | null;
  endsAt?: string | null;
  confirmedAt?: string | null;
  /** Start of use (Transport: the confirmed pickup; Maintenance: the start). Absent / null = held, not in use. */
  startedAt?: string | null;
};

export type SharedState = {
  readonly staff: Map<string, StaffRow>;
  readonly rooms: Map<string, RoomRow>;
  readonly beds: Map<string, BedRow>;
  readonly encounters: Map<string, EncounterRow>;
  readonly placements: Map<string, PlacementRow>;
  /** encounterId → staff ids of the current Care team. */
  readonly careTeams: Map<string, Set<string>>;
  /** Rooms with an active Emergency room reservation (P02.09; Transport reads it, never writes it). */
  readonly emergencyHolds: Set<string>;
  readonly assets: Map<string, AssetRow>;
  readonly assetReservations: Map<string, AssetReservationRow>;
  readonly zones: Record<string, string>;
};

// ---------------------------------------------------------------- pinned OpenAPI (schema checks)

type Schema = boolean | { readonly [k: string]: unknown };
type OpenApiOperation = { readonly responses: Record<string, { readonly content?: Record<string, { readonly schema: Schema }> }>; readonly requestBody?: { readonly content: Record<string, { readonly schema: Schema }> }; readonly 'x-query-schema'?: Schema };

let spec: { paths: Record<string, Record<string, OpenApiOperation>>; components: Record<string, Record<string, unknown>> } | null = null;
function openApi() {
  spec ??= JSON.parse(fs.readFileSync(path.join(__dirname, '../../../contracts/source/docs/architecture/openapi.json'), 'utf8'));
  return spec!;
}
function operationDoc(op: OperationId): OpenApiOperation {
  const m = OPERATIONS[op];
  return openApi().paths[m.path][m.method.toLowerCase()];
}

const patterns = new Map<string, RegExp>();
function pattern(p: string): RegExp {
  let re = patterns.get(p);
  if (!re) {
    try {
      re = new RegExp(p, 'u');
    } catch {
      re = new RegExp(p);
    }
    patterns.set(p, re);
  }
  return re;
}
const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
function resolve(s: Schema): Schema {
  let cur = s;
  for (let i = 0; isPlainObject(cur) && typeof cur.$ref === 'string' && i < 10; i += 1) {
    cur = (cur.$ref as string)
      .split('/')
      .slice(1)
      .reduce<unknown>((a, k) => (a as Record<string, unknown>)[k], openApi()) as Schema;
  }
  return cur;
}
const typeOk = (t: string, v: unknown) =>
  t === 'null' ? v === null : t === 'integer' ? Number.isInteger(v) : t === 'number' ? typeof v === 'number' && Number.isFinite(v) : t === 'object' ? isPlainObject(v) : t === 'array' ? Array.isArray(v) : typeof v === t;

/** A minimal JSON Schema (2020-12 subset used by the pinned contract) check. Returns the first violation or null. */
export function schemaViolation(schema: Schema, v: unknown, at = '$'): string | null {
  const s = resolve(schema);
  if (s === true) return null;
  if (s === false) return `${at}: not allowed`;
  const n = s as Record<string, unknown>;
  for (const sub of (n.allOf as Schema[] | undefined) ?? []) {
    const e = schemaViolation(sub, v, at);
    if (e) return e;
  }
  if (Array.isArray(n.anyOf) && !(n.anyOf as Schema[]).some((sub) => schemaViolation(sub, v, at) === null)) return `${at}: no anyOf branch matches`;
  if (Array.isArray(n.oneOf) && (n.oneOf as Schema[]).filter((sub) => schemaViolation(sub, v, at) === null).length !== 1) return `${at}: not exactly one oneOf branch`;
  if (n.not !== undefined && schemaViolation(n.not as Schema, v, at) === null) return `${at}: matches a forbidden schema`;
  if ('const' in n && JSON.stringify(n.const) !== JSON.stringify(v)) return `${at}: const ${JSON.stringify(n.const)}`;
  if (Array.isArray(n.enum) && !n.enum.some((e) => e === v)) return `${at}: ${JSON.stringify(v)} not in enum`;
  if (n.type !== undefined) {
    const types = Array.isArray(n.type) ? (n.type as string[]) : [n.type as string];
    if (!types.some((t) => typeOk(t, v))) return `${at}: expected ${types.join('|')}`;
  }
  if (typeof v === 'string') {
    const len = [...v].length;
    if (typeof n.minLength === 'number' && len < n.minLength) return `${at}: shorter than ${n.minLength}`;
    if (typeof n.maxLength === 'number' && len > n.maxLength) return `${at}: longer than ${n.maxLength}`;
    if (typeof n.pattern === 'string' && !pattern(n.pattern).test(v)) return `${at}: pattern`;
    const range = n['x-integer-range'] as { minimum?: number; maximum?: number } | undefined;
    if (range && (range.minimum !== undefined && Number(v) < range.minimum || range.maximum !== undefined && Number(v) > range.maximum)) return `${at}: integer range`;
  }
  if (typeof v === 'number') {
    if (typeof n.minimum === 'number' && v < n.minimum) return `${at}: below minimum`;
    if (typeof n.maximum === 'number' && v > n.maximum) return `${at}: above maximum`;
    if (typeof n.exclusiveMinimum === 'number' && v <= n.exclusiveMinimum) return `${at}: not above exclusiveMinimum`;
  }
  if (Array.isArray(v)) {
    if (typeof n.maxItems === 'number' && v.length > n.maxItems) return `${at}: more than ${n.maxItems} items`;
    if (n.items !== undefined) {
      for (let i = 0; i < v.length; i += 1) {
        const e = schemaViolation(n.items as Schema, v[i], `${at}[${i}]`);
        if (e) return e;
      }
    }
  }
  if (isPlainObject(v)) {
    for (const k of (n.required as string[] | undefined) ?? []) if (!(k in v)) return `${at}.${k}: required`;
    const props = (n.properties as Record<string, Schema> | undefined) ?? {};
    for (const [k, sub] of Object.entries(props)) {
      if (!(k in v)) continue;
      const e = schemaViolation(sub, v[k], `${at}.${k}`);
      if (e) return e;
    }
    if (n.additionalProperties === false) for (const k of Object.keys(v)) if (!(k in props)) return `${at}.${k}: additional property`;
  }
  return null;
}

// ---------------------------------------------------------------- the core

const UUID = /^(?!00000000-0000-0000-0000-000000000000$)[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$/;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

const NOW = Date.parse('2027-05-10T07:00:00.000Z');

export function createServicesCore(options: { readonly actor: ServiceActor; readonly zones?: Readonly<Record<string, string>> }) {
  let actor = options.actor;
  const calls: SyntheticRequest[] = [];
  const unimplemented: OperationId[] = [];
  const violations: string[] = [];
  /** Every routed reply (operation and status), for operation-coverage assertions. */
  const served: { readonly op: OperationId; readonly status: number }[] = [];
  const faults: { match: (r: SyntheticRequest) => boolean; fault: (r: SyntheticRequest) => Reply | undefined; once: boolean }[] = [];
  /** Requests held unanswered until released (loading states). */
  const holds_: { match: (r: SyntheticRequest) => boolean; until: Promise<void> }[] = [];
  const idem = new Map<string, { body: string; reply: Reply }>();
  const cursors = new Map<string, { scope: string; offset: number }>();
  const handlers: Partial<Record<OperationId, Handler>> = {};
  const prefixes: string[] = [];
  let seq = 0;
  let cursorSeq = 0;
  let clock = NOW;

  /** A new synthetic identifier of `area` (the block keeps families apart inside one area). */
  const id = (area: ServiceArea, block: string) => `${SERVICE_PREFIXES[area]}${block}${String(++seq).padStart(12 - block.length, '0')}`;
  /** Every recorded fact gets its own instant, one second after the previous one (published `.sssZ` form). */
  const tick = () => new Date((clock += 1000)).toISOString();

  const shared: SharedState = {
    staff: new Map(),
    rooms: new Map(),
    beds: new Map(),
    encounters: new Map(),
    placements: new Map(),
    careTeams: new Map(),
    emergencyHolds: new Set(),
    assets: new Map(),
    assetReservations: new Map(),
    zones: { ...options.zones },
  };

  // ---------------------------------------------------------------- envelopes
  const meta = () => ({ requestId: id('shared', '0000b') });
  const resource = (data: unknown, status = 200): Reply => ({ status, body: { data, meta: meta() } });
  const created = (rowId: string, status = 200): Reply => resource({ id: rowId }, status);
  const error = (status: number, code: string): Reply => ({ status, body: { error: { code, message: code }, meta: meta() } });
  const invalid = () => error(400, 'REQUEST_VALIDATION_FAILED');
  const notFound = () => error(404, 'RESOURCE_NOT_FOUND');
  const conflict = () => error(409, 'BUSINESS_STATE_CONFLICT');
  const stale = () => error(409, 'EXPECTED_VERSION_CONFLICT');

  /**
   * One page of `rows` (already in the published order). The cursor is an
   * opaque handle bound to operation, path, hospital, actor and filters.
   */
  function page<T>(rows: readonly T[], req: SyntheticRequest, op: OperationId): Reply {
    const limit = Number(req.query.get('limit') ?? '20');
    const filters = new URLSearchParams([...req.query.entries()].filter(([k]) => k !== 'cursor' && k !== 'limit').sort());
    const scope = `${op}|${req.path}|${req.headers['X-Hospital-Id']}|${actor.name}|${filters.toString()}`;
    let start = 0;
    const cursor = req.query.get('cursor');
    if (cursor !== null) {
      const c = cursors.get(cursor);
      if (!c || c.scope !== scope) return error(400, 'CURSOR_INVALID');
      start = c.offset;
    }
    const slice = rows.slice(start, start + limit);
    const hasMore = start + limit < rows.length;
    let nextCursor: string | null = null;
    if (hasMore) {
      nextCursor = `sc1.${(++cursorSeq).toString(36)}.${Math.abs(hash(scope)).toString(36)}`;
      cursors.set(nextCursor, { scope, offset: start + limit });
    }
    return { status: 200, body: { data: slice, meta: { ...meta(), pagination: { limit, hasMore, nextCursor } } } };
  }

  const holds = (hospitalId: string, code: string) => (actor.codes[hospitalId] ?? []).includes(code);
  /** The acting staff row in this hospital (active only). */
  const actorStaff = (hospitalId: string): StaffRow | null => {
    const s = actor.staffId ? shared.staff.get(actor.staffId) : undefined;
    return s && s.hospitalId === hospitalId && s.active ? s : null;
  };

  // ---------------------------------------------------------------- routing through the generated contract
  let routes: { op: OperationId; method: string; re: RegExp }[] = [];
  function rebuildRoutes() {
    routes = (Object.keys(OPERATIONS) as OperationId[])
      .filter((op) => prefixes.some((p) => OPERATIONS[op].path === p || OPERATIONS[op].path.startsWith(`${p}/`)) || op === 'getHospitalContextMetadata')
      .map((op) => ({ op, method: OPERATIONS[op].method, re: new RegExp(`^${OPERATIONS[op].path.replace(/\{(\w+)\}/g, '(?<$1>[^/]+)')}$`) }));
  }
  rebuildRoutes();

  function authorize(op: OperationId, hospitalId: string | undefined): Reply | null {
    const m = OPERATIONS[op];
    if (m.hospitalContext && (!hospitalId || !(hospitalId in actor.codes))) return error(403, 'HOSPITAL_ACCESS_DENIED');
    const auth = m.authorization;
    if (auth && auth.boundary === 'permission-protected') {
      const perms = parseEffectivePermissions(hospitalId ?? '', { permissions: actor.codes[hospitalId ?? ''] ?? [] });
      if (!satisfiesRequirements(perms, auth.requirements as never)) return error(403, 'PERMISSION_DENIED');
    }
    return null;
  }

  function validateRequest(op: OperationId, req: SyntheticRequest): Reply | null {
    const doc = operationDoc(op);
    const querySchema = doc['x-query-schema'];
    const query: Record<string, string> = {};
    for (const [k, v] of req.query.entries()) {
      if (k in query) return invalid();
      query[k] = v;
    }
    if (querySchema ? schemaViolation(querySchema, query) : Object.keys(query).length > 0) return invalid();
    if (OPERATIONS[op].hasRequestBody) {
      if (!isPlainObject(req.body)) return error(400, 'REQUEST_BODY_INVALID');
      const bodySchema = doc.requestBody?.content['application/json']?.schema;
      if (bodySchema !== undefined && schemaViolation(bodySchema, req.body)) return invalid();
    }
    return null;
  }

  /**
   * A path value against its published parameter schema. Every identifier parameter is a UUID (unchanged check); P16.08-F adds the one
   * non-identifier path parameter of the contract (`readNutritionCatalog` `serviceDate`, a calendar date), validated by its own schema.
   */
  function pathValueOk(op: OperationId, name: string, value: string): boolean {
    if (op !== 'readNutritionCatalog' || name !== 'serviceDate') return isUuid(value);
    const doc = operationDoc(op) as OpenApiOperation & { readonly parameters?: readonly Schema[] };
    const param = (doc.parameters ?? []).map(resolve).find((x) => isPlainObject(x) && x.in === 'path' && x.name === name) as { readonly schema?: Schema } | undefined;
    const schema = param?.schema === undefined ? undefined : resolve(param.schema);
    return isPlainObject(schema) && schema.format === 'date' && schemaViolation(schema, value) === null;
  }

  function handle(op: OperationId, req: SyntheticRequest, groups: Record<string, string>, hospitalId: string): Reply {
    const p: Record<string, string> = {};
    for (const [k, value] of Object.entries(groups)) {
      let decoded: string;
      try {
        decoded = decodeURIComponent(value);
      } catch {
        return error(400, 'REQUEST_PATH_INVALID');
      }
      if (!pathValueOk(op, k, decoded)) return error(400, 'REQUEST_PATH_INVALID');
      p[k] = decoded;
    }
    const rejected = validateRequest(op, req);
    if (rejected) return rejected;
    const handler = handlers[op];
    if (!handler) {
      if (!unimplemented.includes(op)) unimplemented.push(op);
      return error(500, 'INTERNAL_ERROR');
    }
    const b = isPlainObject(req.body) ? req.body : {};
    return handler({ op, req, p, b, q: req.query, hospitalId, actor });
  }

  function selfCheck(op: OperationId, reply: Reply) {
    if (reply === 'network') return;
    const response = operationDoc(op).responses[String(reply.status)];
    if (!response) {
      violations.push(`${op}: undeclared status ${reply.status}`);
      return;
    }
    const schema = response.content?.['application/json']?.schema;
    if (!schema) {
      if (reply.body !== undefined) violations.push(`${op} ${reply.status}: body on a status without content`);
      return;
    }
    const e = schemaViolation(schema, reply.body);
    if (e) violations.push(`${op} ${reply.status}: ${e}`);
  }

  function route(req: SyntheticRequest): Reply {
    const match = routes.map((r) => ({ r, m: r.method === req.method ? r.re.exec(req.path) : null })).find((x) => x.m);
    if (!match) return notFound();
    const op = match.r.op;
    const reply = dispatch(op, req, (match.m!.groups ?? {}) as Record<string, string>);
    selfCheck(op, reply);
    if (reply !== 'network') served.push({ op, status: reply.status });
    return reply;
  }

  function dispatch(op: OperationId, req: SyntheticRequest, groups: Record<string, string>): Reply {
    const hospitalId = req.headers['X-Hospital-Id'];
    const denied = authorize(op, hospitalId);
    if (denied) return denied;
    if (OPERATIONS[op].idempotencyKey) {
      const key = req.headers['Idempotency-Key'];
      if (!key) return error(400, 'IDEMPOTENCY_KEY_REQUIRED');
      if (!isUuid(key)) return error(400, 'IDEMPOTENCY_KEY_INVALID');
      const k = `${hospitalId}|${op}|${actor.name}|${key.toLowerCase()}`;
      const body = JSON.stringify(req.body ?? null);
      const seen = idem.get(k);
      if (seen) return seen.body === body ? seen.reply : error(409, 'IDEMPOTENCY_CONFLICT');
      const reply = handle(op, req, groups, hospitalId);
      // Only an applied (2xx) result is retained; a refusal leaves the key free for the same logical retry.
      if (reply !== 'network' && reply.status < 300) idem.set(k, { body, reply });
      return reply;
    }
    return handle(op, req, groups, hospitalId);
  }

  async function fetchImpl(url: string, init: RequestInit): Promise<Response> {
    const u = new URL(url);
    const req: SyntheticRequest = {
      method: init.method ?? 'GET',
      path: u.pathname,
      query: u.searchParams,
      headers: { ...(init.headers as Record<string, string>) },
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    };
    calls.push(req);
    const held = holds_.find((x) => x.match(req));
    if (held) await held.until;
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
  }

  handlers.getHospitalContextMetadata = ({ hospitalId }) => ({ status: 200, body: { hospital: { hospitalId, name: 'Synthetic Services Hospital', timeZone: shared.zones[hospitalId] ?? 'Europe/Berlin' } } });

  return {
    calls,
    route,
    unimplemented,
    violations,
    served,
    shared,
    /** Area modules: own every operation under `prefix` and add their handlers. */
    register(prefix: string, moduleHandlers: Partial<Record<OperationId, Handler>>) {
      if (!prefixes.includes(prefix)) prefixes.push(prefix);
      Object.assign(handlers, moduleHandlers);
      rebuildRoutes();
    },
    kit: { id, tick, now: () => clock, resource, created, error, invalid, notFound, conflict, stale, page, holds, actorStaff, actor: () => actor },
    /** Moves the mock clock forward. */
    advance(ms: number) {
      clock += ms;
    },
    now: () => clock,
    actor: () => actor,
    setActor(next: ServiceActor) {
      actor = next;
    },
    /** One fault for the next matching request. */
    fault(match: (r: SyntheticRequest) => boolean, fault: (r: SyntheticRequest) => Reply | undefined, once = true) {
      faults.push({ match, fault, once });
    },
    /** Holds every matching request unanswered until the returned release is called (loading states). */
    hold(match: (r: SyntheticRequest) => boolean): () => void {
      let release: () => void = () => undefined;
      const until = new Promise<void>((resolve) => {
        release = resolve;
      });
      const entry = { match, until };
      holds_.push(entry);
      return () => {
        holds_.splice(holds_.indexOf(entry), 1);
        release();
      };
    },
    /** Apply the request on the server, then lose the response (unknown outcome). */
    loseResponse(match: (r: SyntheticRequest) => boolean) {
      faults.push({ match, fault: (r) => (route(r), 'network'), once: true });
    },
    client(): ApiClient {
      return createApiClient({ baseUrl: SERVICES_API_BASE, getAccessToken: async () => 'synthetic-token', fetch: fetchImpl as unknown as typeof globalThis.fetch, createRequestId: () => id('shared', '0000c') });
    },
    NOW,
  };
}

/** 32-bit FNV-1a (cursor tag only; the binding itself is the server-side scope). */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h | 0;
}

export type ServicesCore = ReturnType<typeof createServicesCore>;
export type CoreKit = ServicesCore['kit'];
