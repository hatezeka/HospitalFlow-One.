import * as z from 'zod';
import {
  applicationErrors,
  type ApplicationErrorCode,
} from './application-errors.js';
import { MAX_CURSOR_LENGTH, MAX_PAGE_LIMIT } from './pagination.js';
import { uuidInput, decimalText } from './request-fields.js';
import { MAX_VALIDATION_DETAILS } from './request-validation.pipe.js';
import { utcTimestampOutput } from './response-dto.js';

export type WireSchema = Record<string, unknown>;

export function schemaForWire(
  schema: z.ZodType,
  io: 'input' | 'output' = 'output',
): WireSchema {
  const { $schema: _dialect, ...wire } = z.toJSONSchema(schema, {
    io,
    target: 'draft-2020-12',
    cycles: 'throw',
    override: ({ jsonSchema }) => {
      const wireDefault = jsonSchema['x-wire-default'];
      if (io === 'input' && typeof wireDefault === 'string') {
        jsonSchema.default = wireDefault;
      }
      delete jsonSchema['x-wire-default'];
    },
  });
  return wire;
}

export function component(
  section: 'headers' | 'parameters' | 'responses' | 'schemas',
  name: string,
) {
  return { $ref: '#/components/' + section + '/' + name };
}

function objectSchema(properties: Record<string, unknown>) {
  return {
    type: 'object',
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  };
}

const errorCode = z.enum(
  (Object.keys(applicationErrors) as ApplicationErrorCode[]).sort(),
);
const legacyError = z.strictObject({
  statusCode: z.int().min(400).max(599),
  code: errorCode,
  message: z.string(),
  error: z.string().optional(),
});
const versionedError = z.strictObject({
  error: z.strictObject({
    code: errorCode,
    message: z.string(),
    details: z
      .array(
        z.strictObject({
          path: z.string(),
          code: z.literal('INVALID_FIELD'),
        }),
      )
      .max(MAX_VALIDATION_DETAILS)
      .optional(),
    retryable: z.literal(true).optional(),
  }),
  meta: z.strictObject({ requestId: uuidInput }),
});

export function reusableHttpSchemas(): Record<string, WireSchema> {
  const requestMeta = component('schemas', 'RequestMeta');
  return {
    UtcTimestamp: schemaForWire(utcTimestampOutput),
    ExactDecimal24Scale6: schemaForWire(decimalText(24, 6)),
    LegacyError: schemaForWire(legacyError),
    VersionedError: schemaForWire(versionedError),
    RequestMeta: objectSchema({ requestId: schemaForWire(uuidInput) }),
    ResourceResponse: objectSchema({ data: true, meta: requestMeta }),
    CollectionResponse: objectSchema({
      data: { type: 'array', items: true },
      meta: requestMeta,
    }),
    PaginatedResponse: objectSchema({
      data: { type: 'array', items: true, maxItems: MAX_PAGE_LIMIT },
      meta: objectSchema({
        requestId: schemaForWire(uuidInput),
        pagination: {
          ...objectSchema({
            limit: { type: 'integer', minimum: 1, maximum: MAX_PAGE_LIMIT },
            hasMore: { type: 'boolean' },
            nextCursor: {
              type: ['string', 'null'],
              minLength: 1,
              maxLength: MAX_CURSOR_LENGTH,
            },
          }),
          oneOf: [
            {
              properties: {
                hasMore: { const: true },
                nextCursor: { type: 'string' },
              },
            },
            {
              properties: {
                hasMore: { const: false },
                nextCursor: { type: 'null' },
              },
            },
          ],
        },
      }),
    }),
  };
}

export function versionedResponseSchema(
  kind: 'resource' | 'collection' | 'page' | 'created',
  payload: WireSchema,
  maximum?: number,
): WireSchema {
  if (kind === 'resource' || kind === 'created') {
    return {
      allOf: [
        component('schemas', 'ResourceResponse'),
        { type: 'object', properties: { data: payload } },
      ],
    };
  }
  return {
    allOf: [
      component(
        'schemas',
        kind === 'page' ? 'PaginatedResponse' : 'CollectionResponse',
      ),
      {
        type: 'object',
        properties: {
          data: {
            type: 'array',
            items: payload,
            ...(maximum && { maxItems: maximum }),
          },
          ...(maximum && {
            meta: {
              type: 'object',
              properties: {
                pagination: {
                  type: 'object',
                  properties: { limit: { maximum } },
                },
              },
            },
          }),
        },
      },
    ],
  };
}
