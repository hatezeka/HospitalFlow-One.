import { InternalServerErrorException } from '@nestjs/common';
import type { Request } from 'express';
import * as z from 'zod';
import type { KeysetPage } from './pagination.js';
import { requestId } from './request-context.js';

export const utcTimestampOutput = z
  .date()
  .transform((value) => value.toISOString())
  .pipe(
    z.string().meta({
      description: 'UTC ISO 8601 text with milliseconds, serialized by Date.toISOString().',
      pattern: '^(?:\\d{4}|[+-]\\d{6})-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$',
    }),
  );

export function serializeResponse<Schema extends z.ZodType>(
  schema: Schema,
  value: z.input<Schema>,
): z.output<Schema> {
  const result = schema.safeParse(value);
  if (!result.success) throw new InternalServerErrorException();
  return result.data;
}

export function successResponse<Schema extends z.ZodType>(
  request: Request,
  schema: Schema,
  value: z.input<Schema>,
) {
  return {
    data: serializeResponse(schema, value),
    meta: { requestId: requestId(request) },
  };
}

export function pageResponse<Schema extends z.ZodType>(
  request: Request,
  projection: Schema,
  page: KeysetPage<z.input<Schema>>,
) {
  return {
    data: page.items.map((item) => serializeResponse(projection, item)),
    meta: {
      requestId: requestId(request),
      pagination: {
        limit: page.limit,
        hasMore: page.nextCursor !== null,
        nextCursor: page.nextCursor,
      },
    },
  };
}
