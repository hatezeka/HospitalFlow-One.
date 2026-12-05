import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request, { type Response } from 'supertest';
import { createResponseValidator } from '../../scripts/openapi-validation.mjs';
import { buildOpenApiDocument } from '../../src/http/openapi-document.js';
import { workflowPath } from '../../src/modules/workflow/workflow-contracts.js';

export function workflowHttp(
  app: NestExpressApplication,
  provider: { token(id: string): string },
) {
  const http = request(app.getHttpServer());
  const validate = createResponseValidator(buildOpenApiDocument(app));
  const call = (
    method: 'get' | 'post',
    path: string,
    actor: { id: string },
    hospitalId: string,
  ) =>
    http[method](workflowPath + path)
      .auth(provider.token(actor.id), { type: 'bearer' })
      .set('X-Hospital-Id', hospitalId)
      .expect('Cache-Control', 'no-store');

  return {
    get: (path: string, actor: { id: string }, hospitalId: string) =>
      call('get', path, actor, hospitalId),
    post: (
      path: string,
      actor: { id: string },
      hospitalId: string,
      key = randomUUID(),
    ) => call('post', path, actor, hospitalId).set('Idempotency-Key', key),
    documented:
      (method: 'GET' | 'POST', path: string) => (response: Response) =>
        validate({
          method,
          path: workflowPath + path,
          status: response.status,
          headers: response.headers,
          body: response.body,
        }),
  };
}
