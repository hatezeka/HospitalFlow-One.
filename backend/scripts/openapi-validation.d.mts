import type { OpenApiDocument } from '../src/http/openapi-document.js';

export function validateOpenApi(document: unknown): void;

export function createResponseValidator(
  document: OpenApiDocument,
): (response: {
  method: string;
  path: string;
  status: number;
  headers: Readonly<Record<string, string | undefined>>;
  body?: unknown;
}) => void;
