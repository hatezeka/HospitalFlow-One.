import { Reflector } from '@nestjs/core';
import type * as z from 'zod';
import type { ApplicationErrorCode } from './application-errors.js';

type SuccessProjection =
  | {
      readonly kind: 'plain';
      readonly schema: z.ZodType;
      readonly mediaType?: 'text/html' | 'text/event-stream';
    }
  | {
      readonly kind: 'resource' | 'collection' | 'created';
      readonly schema: z.ZodType;
    }
  | {
      readonly kind: 'page';
      readonly schema: z.ZodType;
      readonly maximum: number;
    }
  | { readonly kind: 'empty' };

export interface HttpOperationDocumentation {
  readonly operationId: string;
  readonly summary: string;
  readonly description?: string;
  readonly success: SuccessProjection;
  readonly errors?: readonly ApplicationErrorCode[];
  readonly idempotencyKey?: true;
  readonly lastEventId?: true;
  readonly unavailable?: z.ZodType;
}

export const DocumentHttpOperation =
  Reflector.createDecorator<HttpOperationDocumentation>();
