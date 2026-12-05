import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Response } from 'supertest';
import { createResponseValidator } from '../../scripts/openapi-validation.mjs';
import { buildOpenApiDocument } from '../../src/http/openapi-document.js';

export function documentedJsonResponse(
  app: NestExpressApplication,
  method: string,
  path: string,
) {
  const verify = createResponseValidator(buildOpenApiDocument(app));
  return (response: Response) =>
    verify({
      method,
      path,
      status: response.status,
      headers: response.headers,
      body: response.body,
    });
}
