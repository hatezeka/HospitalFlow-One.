import { InternalServerErrorException } from '@nestjs/common';
import * as z from 'zod';
import { integerQuery } from './request-fields.js';

export const DEFAULT_PAGE_LIMIT = 20;
export const MAX_PAGE_LIMIT = 100;
export const MAX_CURSOR_LENGTH = 300;

export function paginationQuery(maximum = MAX_PAGE_LIMIT) {
  if (!Number.isInteger(maximum) || maximum < 1 || maximum > MAX_PAGE_LIMIT) {
    throw new RangeError('Invalid page limit.');
  }
  const defaultLimit = Math.min(DEFAULT_PAGE_LIMIT, maximum);
  return z.strictObject({
    limit: integerQuery(1, maximum)
      .default(defaultLimit)
      .meta({ 'x-wire-default': String(defaultLimit) }),
    cursor: z.string().min(1).max(MAX_CURSOR_LENGTH).optional(),
  });
}

export interface KeysetPage<Row> {
  readonly items: readonly Row[];
  readonly limit: number;
  readonly nextCursor: string | null;
}

export function pageFromLookahead<Row>(
  rows: readonly Row[],
  limit: number,
  encodePosition: (last: Row) => string,
): KeysetPage<Row> {
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > MAX_PAGE_LIMIT ||
    rows.length > limit + 1
  ) {
    throw new InternalServerErrorException();
  }

  const hasMore = rows.length > limit;
  return {
    items: hasMore ? rows.slice(0, limit) : rows,
    limit,
    nextCursor: hasMore ? encodePosition(rows[limit - 1]) : null,
  };
}
