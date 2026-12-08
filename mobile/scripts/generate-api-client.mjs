#!/usr/bin/env node
/**
 * Generates the typed API contract for the mobile client from the published
 * backend OpenAPI document. Dependency-free on purpose: the common generator
 * (openapi-typescript 7.x) declares a `typescript ^5` peer, which conflicts
 * with this project's TypeScript 6 and would break `npm ci`.
 *
 *   node scripts/generate-api-client.mjs          # regenerate
 *   node scripts/generate-api-client.mjs --check  # fail on drift (CI)
 *
 * Source (read-only, owned by the backend team), resolved and verified by
 * scripts/contract-source.mjs: mobile/contracts/source/ when pinned, otherwise
 * ../docs/architecture/openapi.json
 * Output: src/services/api/generated/openapi.generated.ts
 *
 * Output contents (deterministic: sorted, no timestamps):
 *  - `Schema_<Name>` types for components.schemas.
 *  - `Operations`: per operationId the path/query parameters, request body and
 *    every declared response body, typed from the JSON Schemas.
 *  - `OPERATIONS`: runtime metadata (method, path template, header
 *    requirements, success statuses, success media kind — `json`, `none`,
 *    `text` or `event-stream` — and `x-authorization`).
 *
 * Only operations present in the document are generated. Exact decimal and
 * timestamp values stay `string` (their text is the contract). JSON-Schema
 * keywords without a TypeScript equivalent (`not`, `pattern`, bounds) are
 * enforced by the server and documented in comments where relevant.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { INPUTS, loadContractSource, mobileRoot, sha256 } from './contract-source.mjs';

const contract = loadContractSource();
const source = contract.label;
const target = join(mobileRoot, 'src/services/api/generated/openapi.generated.ts');
const check = process.argv.includes('--check');

const text = contract.openApiText;
const sha = sha256(text);
const doc = JSON.parse(text);
const METHODS = ['get', 'post', 'put', 'patch', 'delete'];

const lit = (v) => JSON.stringify(v);
const safeKey = (k) => (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) ? k : lit(k));

function resolveRef(ref) {
  const parts = ref.replace(/^#\//, '').split('/');
  let node = doc;
  for (const p of parts) node = node[p];
  if (node === undefined) throw new Error(`Unresolvable $ref ${ref}`);
  return node;
}

function ts(schema, depth = 0) {
  if (schema === true || schema === undefined) return 'unknown';
  if (schema === false) return 'never';
  if (schema.$ref) {
    const m = schema.$ref.match(/^#\/components\/schemas\/(.+)$/);
    if (m) return `Schema_${m[1]}`;
    return ts(resolveRef(schema.$ref), depth);
  }
  const pad = '  '.repeat(depth + 1);
  const end = '  '.repeat(depth);
  const parts = [];
  if ('const' in schema) return lit(schema.const);
  if (Array.isArray(schema.enum)) return schema.enum.map(lit).join(' | ') || 'never';
  if (schema.allOf) parts.push(schema.allOf.map((s) => wrap(ts(s, depth))).join(' & '));
  if (schema.anyOf) parts.push(wrap(schema.anyOf.map((s) => ts(s, depth)).join(' | ')));
  if (schema.oneOf) parts.push(wrap(schema.oneOf.map((s) => ts(s, depth)).join(' | ')));

  const types = Array.isArray(schema.type) ? schema.type : schema.type ? [schema.type] : [];
  const isObject = types.includes('object') || (types.length === 0 && (schema.properties || schema.additionalProperties));
  const own = [];
  for (const t of types) {
    if (t === 'object') continue;
    if (t === 'string') own.push('string');
    else if (t === 'integer' || t === 'number') own.push('number');
    else if (t === 'boolean') own.push('boolean');
    else if (t === 'null') own.push('null');
    else if (t === 'array') own.push(`readonly ${wrap(ts(schema.items, depth))}[]`);
    else throw new Error(`Unsupported type ${t}`);
  }
  if (isObject) {
    const req = new Set(schema.required ?? []);
    const props = Object.keys(schema.properties ?? {}).sort();
    const lines = props.map((k) => {
      const p = schema.properties[k];
      const note = p && typeof p === 'object' && p['x-decimal'] ? ` /** exact decimal text (precision ${p['x-decimal'].precision}, scale ${p['x-decimal'].scale}) */` : '';
      return `${pad}readonly ${safeKey(k)}${req.has(k) ? '' : '?'}: ${ts(p, depth + 1)};${note}`;
    });
    const ap = schema.additionalProperties;
    if (ap && typeof ap === 'object') lines.push(`${pad}readonly [key: string]: ${ts(ap, depth + 1)};`);
    else if (props.length === 0 && ap !== false) lines.push(`${pad}readonly [key: string]: unknown;`);
    own.push(lines.length ? `{\n${lines.join('\n')}\n${end}}` : 'Record<string, never>');
  }
  if (own.length) parts.push(own.length > 1 ? wrap(own.join(' | ')) : own[0]);
  if (parts.length === 0) return 'unknown';
  return parts.length === 1 ? parts[0] : parts.map(wrap).join(' & ');
}

/** True when `t` is ONE object literal `{ … }` (its first brace closes at the very end). */
function isSingleObjectLiteral(t) {
  if (!t.startsWith('{')) return false;
  let depth = 0;
  for (let i = 0; i < t.length; i += 1) {
    if (t[i] === '{') depth += 1;
    else if (t[i] === '}') {
      depth -= 1;
      if (depth === 0) return i === t.length - 1;
    }
  }
  return false;
}

/**
 * Parenthesize a type unless it is atomic. P16.06.01: a union of object
 * literals (`{…} | {…}`, first emitted by the INT-01 snapshot for arrays of
 * `oneOf` items) or of schema names starts with `{` / `Schema_` but is NOT
 * atomic. Left bare it produced `readonly {…} | {…}[]` (TS1354) and could bind
 * wrongly inside `&`.
 */
function wrap(t) {
  return /^[\w."'[\]]+$/.test(t) || isSingleObjectLiteral(t) || /^Schema_\w+$/.test(t) ? t : `(${t})`;
}

function param(p) {
  return p.$ref ? resolveRef(p.$ref) : p;
}

const out = [];
out.push('// GENERATED by mobile/scripts/generate-api-client.mjs — do not edit.');
out.push(`// Source: ${INPUTS.openApi}${contract.kind === 'pinned' ? ` — ${contract.provenance}` : ''}`);
out.push(`// Source SHA-256: ${sha}`);
out.push(`// OpenAPI: ${doc.openapi} · ${doc.info.title} ${doc.info.version}`);
out.push('');
out.push(`export const API_CONTRACT_SHA256 = ${lit(sha)};`);
out.push(`export const API_CONTRACT_VERSION = ${lit(doc.info.version)};`);
out.push('');

for (const name of Object.keys(doc.components?.schemas ?? {}).sort()) {
  out.push(`export type Schema_${name} = ${ts(doc.components.schemas[name])};`);
  out.push('');
}

const ops = [];
for (const path of Object.keys(doc.paths).sort()) {
  for (const method of METHODS) {
    const op = doc.paths[path][method];
    if (!op) continue;
    if (!op.operationId) throw new Error(`Missing operationId for ${method} ${path}`);
    ops.push({ path, method, op });
  }
}
ops.sort((a, b) => a.op.operationId.localeCompare(b.op.operationId));
const ids = new Set();
for (const { op } of ops) {
  if (ids.has(op.operationId)) throw new Error(`Duplicate operationId ${op.operationId}`);
  ids.add(op.operationId);
}

out.push('export type Operations = {');
const meta = [];
for (const { path, method, op } of ops) {
  const params = [...(doc.paths[path].parameters ?? []), ...(op.parameters ?? [])].map(param);
  const byIn = (where) => params.filter((p) => p.in === where).sort((a, b) => a.name.localeCompare(b.name));
  const obj = (list, depth) =>
    list.length === 0
      ? 'Record<string, never>'
      : `{\n${list.map((p) => `${'  '.repeat(depth + 1)}readonly ${safeKey(p.name)}${p.required ? '' : '?'}: ${p.in === 'path' ? 'string' : ts(p.schema, depth + 1)};`).join('\n')}\n${'  '.repeat(depth)}}`;
  const headers = byIn('header').map((p) => p.name);

  const rb = op.requestBody ? (op.requestBody.$ref ? resolveRef(op.requestBody.$ref) : op.requestBody) : null;
  const rbSchema = rb?.content?.['application/json']?.schema;
  const responses = [];
  const success = [];
  const successMedia = new Set();
  for (const code of Object.keys(op.responses).sort()) {
    const r = op.responses[code].$ref ? resolveRef(op.responses[code].$ref) : op.responses[code];
    const content = r.content ?? {};
    let type = 'null';
    if (content['application/json']) type = ts(content['application/json'].schema, 4);
    else if (Object.keys(content).length) type = 'string';
    responses.push(`      readonly ${code}: ${type};`);
    if (/^2\d\d$/.test(code)) {
      success.push(Number(code));
      for (const media of Object.keys(content)) successMedia.add(media);
    }
  }
  // P16.08-0: how the success body must be consumed. 'event-stream' (SSE,
  // P15 Communication) must never go through the JSON request/response path.
  const media = [...successMedia];
  if (media.length > 1) throw new Error(`Mixed success media types on ${op.operationId}: ${media}`);
  const responseMedia =
    media.length === 0
      ? 'none'
      : media[0] === 'application/json'
        ? 'json'
        : media[0] === 'text/event-stream'
          ? 'event-stream'
          : /^text\/[a-z.+-]+$/.test(media[0])
            ? 'text'
            : null;
  if (responseMedia === null) throw new Error(`Unsupported success media type on ${op.operationId}: ${media[0]}`);
  // Last-Event-ID is the SSE resume header; it is accepted only on event-stream operations.
  const allowedHeaders = ['X-Request-Id', 'X-Hospital-Id', 'Idempotency-Key', ...(responseMedia === 'event-stream' ? ['Last-Event-ID'] : [])];
  const unknownHeaders = headers.filter((h) => !allowedHeaders.includes(h));
  if (unknownHeaders.length) throw new Error(`Unsupported header parameters on ${op.operationId}: ${unknownHeaders}`);
  out.push(`  readonly ${op.operationId}: {`);
  out.push(`    readonly method: ${lit(method.toUpperCase())};`);
  out.push(`    readonly path: ${lit(path)};`);
  out.push(`    readonly pathParams: ${obj(byIn('path'), 2)};`);
  out.push(`    readonly query: ${obj(byIn('query'), 2)};`);
  out.push(`    readonly requestBody: ${rbSchema ? ts(rbSchema, 2) : 'never'};`);
  out.push('    readonly responses: {');
  out.push(...responses);
  out.push('    };');
  out.push('  };');

  meta.push(
    `  ${op.operationId}: {\n` +
      `    method: ${lit(method.toUpperCase())},\n` +
      `    path: ${lit(path)},\n` +
      `    pathParams: ${lit(byIn('path').map((p) => p.name))},\n` +
      `    queryParams: ${lit(byIn('query').map((p) => p.name))},\n` +
      `    hospitalContext: ${params.some((p) => p.in === 'header' && p.name === 'X-Hospital-Id' && p.required)},\n` +
      `    idempotencyKey: ${params.some((p) => p.in === 'header' && p.name === 'Idempotency-Key' && p.required)},\n` +
      `    authenticated: ${Array.isArray(op.security) ? op.security.length > 0 : Array.isArray(doc.security) && doc.security.length > 0},\n` +
      `    hasRequestBody: ${Boolean(rbSchema)},\n` +
      `    successStatuses: ${lit(success)},\n` +
      `    responseMedia: ${lit(responseMedia)},\n` +
      `    declaredStatuses: ${lit(Object.keys(op.responses).sort().map(Number))},\n` +
      `    authorization: ${lit(op['x-authorization'] ?? null)},\n` +
      '  },',
  );
}
out.push('};');
out.push('');
out.push('export type OperationId = keyof Operations;');
out.push('');
out.push('/** Runtime metadata for every published operation (and only those). */');
out.push('export const OPERATIONS = {');
out.push(...meta);
out.push('} as const;');
out.push('');
out.push(`export const OPERATION_COUNT = ${ops.length};`);
out.push('');

const generated = out.join('\n');
if (check) {
  const current = existsSync(target) ? readFileSync(target, 'utf8') : '';
  if (current !== generated) {
    console.error(`API client contract drift: ${target} does not match ${source}. Run "npm run api:generate".`);
    process.exit(1);
  }
  console.log(`API client contract up to date (${ops.length} operations, SHA-256 ${sha}).`);
} else {
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, generated);
  console.log(`Generated ${ops.length} operations from OpenAPI ${doc.openapi} (SHA-256 ${sha}).`);
}
