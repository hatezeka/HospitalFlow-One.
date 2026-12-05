import { openapi } from '@readme/openapi-schemas';
import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
ajv.addFormat(
  'media-range',
  /^[!\x23$%&'*+.^_\x60|~0-9a-z-]+\/[!\x23$%&'*+.^_\x60|~0-9a-z-]+(?:\s*;[^\r\n]*)?$/i,
);

// Ajv supports dynamic anchors at the root. For this standalone OpenAPI schema,
// #meta refers to its own Schema Object definition. Validate payload schemas separately.
const structure = JSON.parse(
  JSON.stringify(openapi.v31, (_key, value) => {
    if (value?.$dynamicRef !== '#meta') return value;
    const { $dynamicRef, ...keywords } = value;
    return { ...keywords, $ref: '#/$defs/schema' };
  }),
);
const validateStructure = ajv.compile(structure);

function resolveReference(document, ref) {
  if (typeof ref !== 'string' || !ref.startsWith('#/')) {
    throw new Error('OpenAPI references must resolve within the artifact.');
  }
  let target = document;
  for (const segment of decodeURIComponent(ref.slice(2)).split('/')) {
    const key = segment.replaceAll('~1', '/').replaceAll('~0', '~');
    if (!target || typeof target !== 'object' || !Object.hasOwn(target, key)) {
      throw new Error('OpenAPI reference does not resolve: ' + ref);
    }
    target = target[key];
  }
  if (
    typeof target !== 'boolean' &&
    (!target || typeof target !== 'object' || Array.isArray(target))
  ) {
    throw new Error('OpenAPI reference resolves to an invalid object: ' + ref);
  }
  return target;
}

function inspectSchemas(value, document) {
  if (value === null || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    if (key === '$ref') {
      resolveReference(document, child);
    }
    if (
      (key === 'schema' || key === 'x-query-schema') &&
      !ajv.validateSchema(child)
    ) {
      throw new Error('Invalid JSON Schema in OpenAPI: ' + ajv.errorsText());
    }
    inspectSchemas(child, document);
  }
}

export function validateOpenApi(document) {
  if (!validateStructure(document)) {
    throw new Error(
      'Invalid OpenAPI document: ' +
        ajv.errorsText(validateStructure.errors?.slice(0, 8)),
    );
  }
  const operationIds = new Set();
  for (const item of Object.values(document.paths ?? {})) {
    for (const operation of Object.values(item)) {
      if (!operation?.operationId) continue;
      if (operationIds.has(operation.operationId)) {
        throw new Error(
          'Duplicate OpenAPI operationId: ' + operation.operationId,
        );
      }
      operationIds.add(operation.operationId);
    }
  }
  for (const schema of Object.values(document.components?.schemas ?? {})) {
    if (!ajv.validateSchema(schema)) {
      throw new Error('Invalid OpenAPI component schema: ' + ajv.errorsText());
    }
  }
  inspectSchemas(document, document);
}

export function createResponseValidator(document) {
  const validators = new WeakMap();
  function checkSchema(schema, value, label) {
    let validate = validators.get(schema);
    if (!validate) {
      validate = ajv.compile({ ...schema, components: document.components });
      validators.set(schema, validate);
    }
    if (!validate(value)) {
      throw new Error(
        label + ' violates OpenAPI: ' + ajv.errorsText(validate.errors),
      );
    }
  }

  return ({ method, path, status, headers, body }) => {
    const response =
      document.paths[path]?.[method.toLowerCase()]?.responses?.[status];
    const label = method.toUpperCase() + ' ' + path + ' ' + status;
    if (!response) throw new Error('Undocumented response: ' + label);
    for (const [name, declaration] of Object.entries(response.headers ?? {})) {
      const header = declaration.$ref
        ? resolveReference(document, declaration.$ref)
        : declaration;
      const value = headers[name.toLowerCase()];
      if (value === undefined && !header.required) continue;
      checkSchema(header.schema, value, label + ' header ' + name);
    }
    if (!response.content) {
      if (body !== undefined)
        throw new Error(label + ' must have no response body.');
      return;
    }
    const mediaType = headers['content-type']?.split(';', 1)[0].trim();
    const schema = response.content[mediaType]?.schema;
    if (!schema)
      throw new Error(label + ' returned an undocumented content type.');
    checkSchema(schema, body, label + ' body');
  };
}
