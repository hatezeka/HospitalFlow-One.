import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { isNonNilUuid } from '../shared/identifier.js';

export const REQUEST_ID_HEADER = 'X-Request-Id';
const requestIds = new WeakMap<Request, string>();

export function requestId(request: Request): string {
  const previous = requestIds.get(request);
  if (previous) return previous;

  const header = request.headers['x-request-id'];
  const singleHeader =
    (request.headersDistinct?.['x-request-id']?.length ?? 0) <= 1;
  const id =
    singleHeader && isNonNilUuid(header) ? header.toLowerCase() : randomUUID();
  requestIds.set(request, id);
  return id;
}

export function correlateRequest(
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  response.setHeader(REQUEST_ID_HEADER, requestId(request));
  next();
}
