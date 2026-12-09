import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { loadContractSource, mobileRoot, sha256 } from './contract-source.mjs';

const source = loadContractSource();
const openapi = JSON.parse(source.openApiText);
const prefix = '/api/v1/hospitals/communication/';
const resolve = (value) => value?.$ref
  ? value.$ref.split('/').slice(1).reduce((current, key) => current[key], openapi)
  : value;

const operations = [];
for (const [path, methods] of Object.entries(openapi.paths)) {
  if (!path.startsWith(prefix)) continue;
  for (const [method, definition] of Object.entries(methods)) {
    if (!definition.operationId) continue;
    const parameters = (definition.parameters ?? []).map(resolve);
    const success = Object.entries(definition.responses).filter(([status]) => /^2\d\d$/.test(status));
    const media = [...new Set(success.flatMap(([, response]) => Object.keys(resolve(response).content ?? {})))];
    operations.push({
      id: definition.operationId,
      method: method.toUpperCase(),
      path,
      authorization: definition['x-authorization'].requirements,
      headerNames: parameters.filter((parameter) => parameter.in === 'header').map((parameter) => parameter.name),
      idempotencyKey: parameters.some((parameter) => parameter.in === 'header' && parameter.name === 'Idempotency-Key' && parameter.required),
      media,
      schemaSha256: sha256(JSON.stringify({ paths: parameters, request: definition.requestBody, success })),
    });
  }
}
operations.sort((a, b) => a.id.localeCompare(b.id, 'en'));
const stream = operations.filter((operation) => operation.media.includes('text/event-stream'));
const json = operations.filter((operation) => operation.media.includes('application/json'));
if (new Set(operations.map(({ id }) => id)).size !== 25 || json.length !== 24 ||
    stream.length !== 1 || stream[0].id !== 'streamNotificationInvalidations' ||
    operations.filter((operation) => operation.idempotencyKey).length !== 7) {
  throw new Error('Communication operation, media or idempotency inventory changed.');
}
const contract = readFileSync(join(mobileRoot, 'src/features/communication/communication-contract.ts'), 'utf8');
const consumed = [...contract.matchAll(/^  (\w+): (?:resource|page)\(/gm)].map((match) => match[1]).sort();
if (JSON.stringify(consumed) !== JSON.stringify(json.map(({ id }) => id).sort())) {
  throw new Error('Communication runtime validators do not cover the 24 JSON operations exactly.');
}
const report = JSON.stringify({ openApiSha256: sha256(source.openApiText), jsonOperations: json.length,
  streamOperations: stream.length, inventorySha256: sha256(JSON.stringify(operations)), operations }, null, 2) + '\n';
const target = join(mobileRoot, 'docs/p16-09/OPERATION_INVENTORY.json');
if (process.argv.includes('--write')) writeFileSync(target, report);
else if (readFileSync(target, 'utf8').replace(/\r\n/g, '\n') !== report) throw new Error('Communication contract inventory differs from the pin.');
console.log('Communication contract: 24 JSON operations, 1 authenticated SSE operation, 7 idempotent commands.');
