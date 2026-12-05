import {
  Injectable,
  StandardSchemaValidationPipe,
  type ArgumentMetadata,
  type StandardSchemaValidationPipeOptions,
} from '@nestjs/common';
import * as z from 'zod';
import type { ValidationDetail } from './application-errors.js';
import { requestError } from './request-errors.js';

type SchemaIssues = Parameters<
  NonNullable<StandardSchemaValidationPipeOptions['exceptionFactory']>
>[0];

class InvalidSchemaInput extends Error {
  constructor(readonly issues: SchemaIssues) {
    super('Invalid request schema input.');
  }
}

const forbiddenObjectKeys = new Set(['__proto__', 'constructor', 'prototype']);
const maximumDepth = 32;
export const MAX_VALIDATION_DETAILS = 8;

function hasSafeStructure(value: unknown, depth = 0): boolean {
  if (value === null || typeof value !== 'object') return true;
  if (depth >= maximumDepth) return false;

  return Object.entries(value).every(
    ([key, child]) =>
      !forbiddenObjectKeys.has(key) && hasSafeStructure(child, depth + 1),
  );
}

function validationDetails(
  metadata: ArgumentMetadata,
  issues: SchemaIssues,
): ValidationDetail[] {
  const source = metadata.type === 'param' ? 'params' : metadata.type;
  const shape =
    metadata.schema instanceof z.ZodObject ? metadata.schema.shape : {};
  const paths = new Set<string>();

  for (const issue of issues) {
    const segment = issue.path?.[0];
    const key =
      typeof segment === 'object' && segment !== null ? segment.key : segment;
    if (
      typeof key === 'string' &&
      /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(key) &&
      Object.hasOwn(shape, key)
    ) {
      paths.add(source + '.' + key);
    } else {
      paths.add(source);
    }
  }
  return [...paths]
    .sort()
    .slice(0, MAX_VALIDATION_DETAILS)
    .map((path) => ({ path, code: 'INVALID_FIELD' }));
}

@Injectable()
export class RequestValidationPipe extends StandardSchemaValidationPipe {
  constructor() {
    super({
      transform: true,
      exceptionFactory: (issues) => new InvalidSchemaInput(issues),
    });
  }

  override async transform<T>(
    value: T,
    metadata: ArgumentMetadata,
  ): Promise<T> {
    if (metadata.schema && !hasSafeStructure(value)) {
      const source = metadata.type === 'param' ? 'params' : metadata.type;
      throw requestError('REQUEST_VALIDATION_FAILED', [
        { path: source, code: 'INVALID_FIELD' },
      ]);
    }

    try {
      return await super.transform(value, metadata);
    } catch (error) {
      if (!(error instanceof InvalidSchemaInput)) throw error;
      throw requestError(
        'REQUEST_VALIDATION_FAILED',
        validationDetails(metadata, error.issues),
      );
    }
  }
}
