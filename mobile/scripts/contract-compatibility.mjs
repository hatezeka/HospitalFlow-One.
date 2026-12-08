#!/usr/bin/env node
/**
 * P16.08-0: compatibility of the pinned contract with a historical baseline.
 *
 *   node scripts/contract-compatibility.mjs --write-baseline <old openapi.json> --label <name>
 *       writes contracts/history/<name>.operations.json (one-time, from a
 *       verified historical OpenAPI, e.g. `git show f07507e:mobile/contracts/
 *       source/docs/architecture/openapi.json`)
 *   node scripts/contract-compatibility.mjs            # write docs/p16-08/CONTRACT_COMPATIBILITY.md
 *   node scripts/contract-compatibility.mjs --check    # fail on drift or incompatibility
 *
 * For every operation the TRANSITIVE closure is compared, not only the
 * serialized operation object: path-level and operation parameters, request
 * body and every response, with every $ref resolved recursively (cycles are
 * marked). The only normalization is the shared API error-code enumeration
 * (an enum equal to the complete code set): its values are compared
 * separately, and the baseline set must be a subset of the current set (new
 * codes are additions, removed codes are a break).
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { loadContractSource, mobileRoot, sha256 } from './contract-source.mjs';

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const BASELINE = join(mobileRoot, 'contracts/history/INT-01-ea0aa30c.operations.json');
const TARGET = join(mobileRoot, 'docs/p16-08/CONTRACT_COMPATIBILITY.md');
const EMERGENCY = /^\/api\/v1\/hospitals\/(ambulances|emergency-dispatch|emergency-team)(\/|$)/;

const canon = (v) =>
  Array.isArray(v)
    ? `[${v.map(canon).join(',')}]`
    : v && typeof v === 'object'
      ? `{${Object.keys(v)
          .sort()
          .map((k) => `${JSON.stringify(k)}:${canon(v[k])}`)
          .join(',')}}`
      : JSON.stringify(v);

function errorCodes(doc) {
  const legacy = doc.components?.schemas?.LegacyError?.properties?.code?.enum ?? [];
  const versioned = doc.components?.schemas?.VersionedError?.properties?.error?.properties?.code?.enum ?? [];
  return [...new Set([...legacy, ...versioned])].sort();
}

function closure(doc, node, stack = []) {
  if (Array.isArray(node)) return node.map((n) => closure(doc, n, stack));
  if (node && typeof node === 'object') {
    if (typeof node.$ref === 'string') {
      if (stack.includes(node.$ref)) return { $cycle: node.$ref };
      const target = node.$ref
        .replace(/^#\//, '')
        .split('/')
        .reduce((a, k) => (a ? a[k] : undefined), doc);
      if (target === undefined) throw new Error(`unresolvable $ref ${node.$ref}`);
      return closure(doc, target, [...stack, node.$ref]);
    }
    return Object.fromEntries(Object.keys(node).map((k) => [k, closure(doc, node[k], stack)]));
  }
  return node;
}

/**
 * Replaces an enum that equals the COMPLETE API error-code set (the shared
 * error envelope) by a marker. Partial error-code enums of a single response
 * are compared exactly.
 */
function normalize(v, codes) {
  if (Array.isArray(v)) return v.map((x) => normalize(x, codes));
  if (v && typeof v === 'object') {
    return Object.fromEntries(
      Object.entries(v).map(([k, x]) => [
        k,
        k === 'enum' && Array.isArray(x) && x.length === codes.size && x.every((e) => codes.has(e)) ? '<api-error-codes>' : normalize(x, codes),
      ]),
    );
  }
  return v;
}

function inventory(doc) {
  const codes = new Set(errorCodes(doc));
  const ops = {};
  for (const [path, methods] of Object.entries(doc.paths)) {
    for (const [method, op] of Object.entries(methods)) {
      if (!op || typeof op !== 'object' || !op.operationId) continue;
      const params = [...(methods.parameters ?? []), ...(op.parameters ?? [])].map((p) => closure(doc, p));
      const full = { method, path, parameters: params, op: closure(doc, op) };
      ops[op.operationId] = {
        method: method.toUpperCase(),
        path,
        authorization: canon(op['x-authorization'] ?? null),
        idempotencyKey: params.some((p) => p.in === 'header' && p.name === 'Idempotency-Key' && p.required),
        hospitalContext: params.some((p) => p.in === 'header' && p.name === 'X-Hospital-Id' && p.required),
        closureSha256: createHash('sha256').update(canon(normalize(full, codes))).digest('hex'),
      };
    }
  }
  return { errorCodes: [...codes].sort(), operations: Object.fromEntries(Object.entries(ops).sort(([a], [b]) => a.localeCompare(b))) };
}

const baselineInput = arg('--write-baseline');
if (baselineInput) {
  const text = readFileSync(baselineInput, 'utf8');
  const label = arg('--label');
  if (!label) throw new Error('--label is required');
  const inv = inventory(JSON.parse(text));
  mkdirSync(dirname(BASELINE), { recursive: true });
  writeFileSync(BASELINE, `${JSON.stringify({ label, openApiSha256: sha256(text), operationCount: Object.keys(inv.operations).length, ...inv }, null, 2)}\n`);
  console.log(`baseline written: ${Object.keys(inv.operations).length} operations`);
  process.exit(0);
}

const base = JSON.parse(readFileSync(BASELINE, 'utf8'));
const source = loadContractSource();
const current = inventory(JSON.parse(source.openApiText));
const missing = [];
const broken = [];
let identical = 0;
for (const [id, b] of Object.entries(base.operations)) {
  const c = current.operations[id];
  if (!c) {
    missing.push(id);
    continue;
  }
  const diffs = ['method', 'path', 'authorization', 'idempotencyKey', 'hospitalContext', 'closureSha256'].filter((k) => b[k] !== c[k]);
  if (diffs.length) broken.push(`${id} (${diffs.join(', ')})`);
  else identical += 1;
}
const added = Object.keys(current.operations).filter((id) => !base.operations[id]);
const removedCodes = base.errorCodes.filter((c) => !current.errorCodes.includes(c));
const addedCodes = current.errorCodes.filter((c) => !base.errorCodes.includes(c));
const emergency = Object.entries(base.operations).filter(([, b]) => EMERGENCY.test(b.path));
const emergencyIdentical = emergency.filter(([id]) => !missing.includes(id) && !broken.some((x) => x.startsWith(`${id} `))).length;
const byArea = {};
for (const id of added) {
  const seg = current.operations[id].path.replace('/api/v1/hospitals/', '').split('/')[0];
  byArea[seg] = (byArea[seg] ?? 0) + 1;
}
const compatible = missing.length === 0 && broken.length === 0 && removedCodes.length === 0;

const doc = `# P16.08 — Contract compatibility (generated)

Generated by \`scripts/contract-compatibility.mjs\`. Do not edit by hand.

| Item | Value |
|---|---|
| Baseline | ${base.label}, OpenAPI SHA-256 \`${base.openApiSha256}\`, ${base.operationCount} operations (\`contracts/history/INT-01-ea0aa30c.operations.json\`) |
| Current | ${source.label}, OpenAPI SHA-256 \`${sha256(source.openApiText)}\`, ${Object.keys(current.operations).length} operations |
| Method | transitive closure per operation (path and operation parameters, request body, every response; all \`$ref\` resolved recursively), compared by SHA-256 of canonical JSON. Only the API error-code enumeration is compared separately |
| **Result** | **${compatible ? 'COMPATIBLE' : 'INCOMPATIBLE'}** |

## Baseline operations

| Check | Result |
|---|---|
| Baseline operations still published | ${base.operationCount - missing.length} / ${base.operationCount} |
| Identical method, path, \`x-authorization\`, Idempotency-Key, hospital context and transitive closure | ${identical} / ${base.operationCount} |
| P16.07 Ambulance and Emergency operations identical | ${emergencyIdentical} / ${emergency.length} |
| Missing | ${missing.length ? missing.join(', ') : 'none'} |
| Changed | ${broken.length ? broken.join('; ') : 'none'} |

## API error codes

| Check | Result |
|---|---|
| Baseline codes | ${base.errorCodes.length} |
| Current codes | ${current.errorCodes.length} |
| Removed | ${removedCodes.length ? removedCodes.join(', ') : 'none'} |
| Added | ${addedCodes.length ? addedCodes.map((c) => `\`${c}\``).join(', ') : 'none'} |

The added codes appear in the shared error envelopes, which is why the raw closure of every operation changed. With the error-code enumeration compared separately, the closures are otherwise identical.

## Added operations (${added.length})

| Area (\`/api/v1/hospitals/…\`) | Operations |
|---|---|
${Object.entries(byArea)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([k, v]) => `| \`${k}\` | ${v} |`)
  .join('\n')}
`;

if (process.argv.includes('--check')) {
  const existing = existsSync(TARGET) ? readFileSync(TARGET, 'utf8') : '';
  if (!compatible) {
    console.error('INCOMPATIBLE contract change');
    process.exit(1);
  }
  if (existing !== doc) {
    console.error(`out of date: ${TARGET}`);
    process.exit(1);
  }
  console.log(`compatible: ${identical}/${base.operationCount} identical, ${added.length} added, error codes +${addedCodes.length}`);
} else {
  mkdirSync(dirname(TARGET), { recursive: true });
  writeFileSync(TARGET, doc);
  console.log(`${compatible ? 'compatible' : 'INCOMPATIBLE'}: ${identical}/${base.operationCount} identical, ${added.length} added`);
  if (!compatible) process.exit(1);
}
