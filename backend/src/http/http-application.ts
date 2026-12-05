import { VersioningType, type NestApplicationOptions } from '@nestjs/common';
import {
  ExpressAdapter,
  type NestExpressApplication,
} from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { parse } from 'node:querystring';
import { AppConfig } from '../config/app-config.js';
import { inspectHttpRouteAuthorization } from '../modules/authorization/http-route-inventory.js';
import {
  API_PREFIX,
  isVersionedApiPath,
  legacyPrefixExclusions,
  usesHospitalContext,
} from './api-routes.js';
import { ApiExceptionFilter } from './api-exception.filter.js';
import { correlateRequest } from './request-context.js';
import { requestError } from './request-errors.js';

export const httpApplicationOptions = {
  bodyParser: false,
} satisfies NestApplicationOptions;

export class HospitalHttpAdapter extends ExpressAdapter {
  override setNotFoundHandler(
    ...args: Parameters<ExpressAdapter['setNotFoundHandler']>
  ): void {
    super.setNotFoundHandler(...args);
    // A global prefix makes Nest's default fallback cover only the prefix and its exclusions.
    if (args[1]) this.use(args[0]);
  }

  override mapException(error: unknown): unknown {
    if (error instanceof URIError) return requestError('REQUEST_PATH_INVALID');
    if (error instanceof SyntaxError)
      return requestError('REQUEST_BODY_INVALID');

    if (error && typeof error === 'object' && 'type' in error) {
      switch (error.type) {
        case 'entity.too.large':
        case 'parameters.too.many':
          return requestError('REQUEST_BODY_TOO_LARGE');
        case 'charset.unsupported':
        case 'encoding.unsupported':
          return requestError('REQUEST_CONTENT_UNSUPPORTED');
        case 'entity.parse.failed':
        case 'request.aborted':
        case 'request.size.invalid':
        case 'querystring.parse.rangeError':
          return requestError('REQUEST_BODY_INVALID');
      }
    }
    return super.mapException(error);
  }
}

function inspectContent(
  request: Request,
  response: Response,
  next: NextFunction,
) {
  if (usesHospitalContext(request.path)) {
    response.setHeader('Cache-Control', 'no-store');
  }
  if (isVersionedApiPath(request.path)) {
    const hasBody =
      request.headers['transfer-encoding'] !== undefined ||
      Number(request.headers['content-length'] ?? 0) > 0;

    if (
      hasBody &&
      ((request.headersDistinct?.['content-type']?.length ?? 0) > 1 ||
        request.is('application/json') !== 'application/json')
    ) {
      next(requestError('REQUEST_CONTENT_UNSUPPORTED'));
      return;
    }
  }
  next();
}

export function configureHttpApplication(app: NestExpressApplication) {
  app.enableVersioning({ type: VersioningType.URI });
  app.setGlobalPrefix(API_PREFIX, { exclude: legacyPrefixExclusions });

  // Keep every occurrence so duplicates and unknown keys reach strict DTOs.
  app.set('query parser', (input: string) =>
    parse(input, '&', '=', { maxKeys: 0 }),
  );
  app.useGlobalFilters(new ApiExceptionFilter());
  app.use(correlateRequest);
  app.use(inspectContent);
  const limit = app.get(AppConfig).settings.httpBodyLimitBytes;
  app.useBodyParser('json', { limit, strict: true, inflate: false });
  app.useBodyParser('urlencoded', { limit, extended: true, inflate: false });

  return inspectHttpRouteAuthorization(app);
}
