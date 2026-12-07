import { isDeepStrictEqual } from 'node:util';
import {
  HTTP_CODE_METADATA,
  ROUTE_ARGS_METADATA,
} from '@nestjs/common/constants.js';
import { RouteParamtypes } from '@nestjs/common/enums/route-paramtypes.enum.js';
import type { NestExpressApplication } from '@nestjs/platform-express';
import * as z from 'zod';
import {
  inspectHttpRouteAuthorization,
  type HttpRouteAuthorization,
} from '../modules/authorization/http-route-inventory.js';
import { HOSPITAL_ID_HEADER } from '../modules/hospital-context/hospital-context.service.js';
import {
  VERSIONED_API_PATH,
  HOSPITAL_NAMESPACE,
  isVersionedApiPath,
  usesHospitalContext,
} from './api-routes.js';
import {
  applicationErrors,
  type ApplicationErrorCode,
} from './application-errors.js';
import { IDEMPOTENCY_KEY_HEADER } from './idempotency-key.js';
import { REQUEST_ID_HEADER } from './request-context.js';
import { uuidInput } from './request-fields.js';
import {
  DocumentHttpOperation,
  type HttpOperationDocumentation,
} from './openapi-operation.js';
import {
  component,
  reusableHttpSchemas,
  schemaForWire,
  versionedResponseSchema,
  type WireSchema,
} from './openapi-schemas.js';

type Reference = { $ref: string };
type Parameter =
  | Reference
  | {
      name: string;
      in: 'path' | 'query' | 'header';
      required: boolean;
      schema: unknown;
    };
type Content = Record<string, { schema: WireSchema }>;
type ResponseDocumentation = {
  description: string;
  headers: Record<string, Reference>;
  content?: Content;
};
type RequestDocumentation = {
  parameters: Parameter[];
  requestBody?: { required: boolean; content: Content };
  'x-query-schema'?: WireSchema;
};
type Operation = RequestDocumentation & {
  operationId: string;
  summary: string;
  description?: string;
  security: Record<string, string[]>[];
  responses: Record<string, ResponseDocumentation>;
  'x-authorization': {
    boundary: HttpRouteAuthorization['boundary'];
    activeProfileRequired: boolean;
    hospitalContextRequired: boolean;
    requirements: HttpRouteAuthorization['requirements'];
  };
};

const referenceHeaders = {
  [REQUEST_ID_HEADER]: component('headers', 'RequestId'),
};
const noStoreHeaders = {
  ...referenceHeaders,
  'Cache-Control': component('headers', 'NoStore'),
};
const createdHeaders = {
  ...noStoreHeaders,
  Location: component('headers', 'Location'),
};

const protectedErrors = (
  Object.keys(applicationErrors) as ApplicationErrorCode[]
).filter((code) => code.startsWith('AUTH_'));
const profileErrors = [
  'APPLICATION_PROFILE_MISSING',
  'APPLICATION_PROFILE_DISABLED',
  'PROFILE_MAPPING_CONFLICT',
] as const;
const hospitalErrors = [
  'HOSPITAL_ACCESS_DENIED',
  'HOSPITAL_CONTEXT_MISMATCH',
  'HOSPITAL_CONTEXT_UNAVAILABLE',
  'HOSPITAL_TRANSACTION_CONFLICT',
  'AUTHORIZATION_UNAVAILABLE',
] as const;
const selectedHospitalErrors = [
  'HOSPITAL_CONTEXT_REQUIRED',
  'HOSPITAL_CONTEXT_INVALID',
  'HOSPITAL_CONTEXT_AMBIGUOUS',
  'HOSPITAL_TRANSACTION_FAILED',
] as const;
const transportErrors = [
  'REQUEST_BODY_INVALID',
  'REQUEST_BODY_TOO_LARGE',
  'REQUEST_CONTENT_UNSUPPORTED',
  'INTERNAL_ERROR',
] as const;
const errorDescriptions: Partial<Record<number, string>> = {
  400: 'Invalid request',
  401: 'Bearer authentication failed',
  403: 'Access denied',
  404: 'Protected resource unavailable',
  409: 'Operation conflict',
  413: 'Request body exceeds the configured limit',
  415: 'Unsupported content type, charset or encoding',
  500: 'Controlled server failure',
  503: 'Required infrastructure unavailable',
};

function jsonContent(schema: WireSchema): Content {
  return { 'application/json': { schema } };
}

function requestContracts(
  route: HttpRouteAuthorization,
  controller: Function,
  template: string,
  doc: HttpOperationDocumentation,
): RequestDocumentation {
  const parameters: Parameter[] = [component('parameters', 'ClientRequestId')];
  if (usesHospitalContext(route.path)) {
    parameters.push(component('parameters', 'HospitalSelection'));
  }
  if (doc.idempotencyKey) {
    parameters.push(component('parameters', 'IdempotencyKey'));
  }

  if (doc.lastEventId) {
    parameters.push({
      name: 'Last-Event-ID',
      in: 'header',
      required: false,
      schema: { type: 'string', minLength: 1, maxLength: 300 },
    });
  }

  const result: RequestDocumentation = { parameters };
  const pathVariables = [...template.matchAll(/\{([^{}]+)\}/g)].map(
    (match) => match[1],
  );
  const args = Reflect.getMetadata(
    ROUTE_ARGS_METADATA,
    controller,
    route.handler,
  ) as Record<string, { schema?: unknown }> | undefined;
  const seen = new Set<RouteParamtypes>();
  for (const [key, binding] of Object.entries(args ?? {})) {
    const type = Number(key.split(':', 1)[0]) as RouteParamtypes;
    if (
      type !== RouteParamtypes.PARAM &&
      type !== RouteParamtypes.QUERY &&
      type !== RouteParamtypes.BODY
    )
      continue;
    if (!(binding.schema instanceof z.ZodType) || seen.has(type)) {
      throw new Error(
        'Invalid OpenAPI DTO binding for ' + route.method + ' ' + route.path,
      );
    }
    seen.add(type);
    const wire = schemaForWire(binding.schema, 'input');
    if (type === RouteParamtypes.BODY) {
      result.requestBody = {
        required: !binding.schema.safeParse(undefined).success,
        content: jsonContent(wire),
      };
      continue;
    }
    const location = type === RouteParamtypes.PARAM ? 'path' : 'query';
    if (
      wire.type !== 'object' ||
      !wire.properties ||
      typeof wire.properties !== 'object'
    ) {
      throw new Error(
        'OpenAPI ' + location + ' bindings must describe a named DTO object.',
      );
    }
    if (location === 'query') result['x-query-schema'] = wire;
    const required = new Set(Array.isArray(wire.required) ? wire.required : []);
    for (const [name, schema] of Object.entries(wire.properties)) {
      if (
        location === 'path' &&
        (!pathVariables.includes(name) || !required.has(name))
      ) {
        throw new Error(
          'OpenAPI path parameter differs from the route template: ' + name,
        );
      }
      parameters.push({
        name,
        in: location,
        required: required.has(name),
        schema,
      });
    }
  }
  if (
    pathVariables.some(
      (name) =>
        !parameters.some(
          (param) =>
            'name' in param && param.in === 'path' && param.name === name,
        ),
    )
  ) {
    throw new Error('Missing OpenAPI path DTO for ' + route.path);
  }
  return result;
}

function errorsForRoute(
  route: HttpRouteAuthorization,
  doc: HttpOperationDocumentation,
  versioned: boolean,
  withDto: boolean,
  pathWithParameters: boolean,
) {
  const codes = new Set<ApplicationErrorCode>([
    ...transportErrors,
    ...(route.boundary !== 'public' ? protectedErrors : []),
    ...(route.boundary !== 'public' && route.boundary !== 'authenticated'
      ? profileErrors
      : []),
    ...(route.boundary === 'own-profile'
      ? (['PROFILE_INFRASTRUCTURE_UNAVAILABLE'] as const)
      : []),
    ...(route.boundary === 'own-memberships' || usesHospitalContext(route.path)
      ? hospitalErrors
      : []),
    ...(usesHospitalContext(route.path) ? selectedHospitalErrors : []),
    ...(versioned
      ? (['PERMISSION_DENIED', 'AUTHORIZATION_CONFIGURATION_INVALID'] as const)
      : []),
    ...(withDto ? (['REQUEST_VALIDATION_FAILED'] as const) : []),
    ...(pathWithParameters ? (['REQUEST_PATH_INVALID'] as const) : []),
    ...(doc.idempotencyKey
      ? (['IDEMPOTENCY_KEY_REQUIRED', 'IDEMPOTENCY_KEY_INVALID'] as const)
      : []),
    ...(doc.errors ?? []),
  ]);
  const byStatus = new Map<number, ApplicationErrorCode[]>();
  for (const code of [...codes].sort()) {
    const status = applicationErrors[code][0];
    const group = byStatus.get(status) ?? [];
    group.push(code);
    byStatus.set(status, group);
  }

  const responses: Record<string, ResponseDocumentation> = {};
  for (const [status, group] of byStatus) {
    const code = { enum: group };
    const properties = versioned
      ? { error: { type: 'object', properties: { code } } }
      : { statusCode: { const: status }, code };
    responses[status] = {
      description: group.includes('TRANSACTION_OUTCOME_UNKNOWN')
        ? 'Required infrastructure unavailable or transaction outcome unconfirmed'
        : (errorDescriptions[status] ?? 'Request failed'),
      headers:
        status === 401
          ? {
              ...noStoreHeaders,
              'WWW-Authenticate': component('headers', 'BearerChallenge'),
            }
          : noStoreHeaders,
      content: jsonContent({
        allOf: [
          component('schemas', versioned ? 'VersionedError' : 'LegacyError'),
          { type: 'object', properties },
        ],
      }),
    };
  }
  return responses;
}

function successForRoute(
  route: HttpRouteAuthorization,
  handler: Function,
  { success }: HttpOperationDocumentation,
): [number, ResponseDocumentation] {
  const explicitCode: unknown = Reflect.getMetadata(
    HTTP_CODE_METADATA,
    handler,
  );
  const status =
    typeof explicitCode === 'number'
      ? explicitCode
      : route.method === 'POST'
        ? 201
        : 200;
  if (
    (success.kind === 'created' && status !== 201) ||
    (status === 204 && success.kind !== 'empty')
  ) {
    throw new Error(
      'OpenAPI success projection disagrees with the Nest status for ' +
        route.path,
    );
  }
  const headers =
    route.boundary === 'public' ? referenceHeaders : noStoreHeaders;
  if (success.kind === 'empty')
    return [status, { description: 'No response body', headers }];

  const schema = schemaForWire(success.schema);
  if (success.kind === 'plain') {
    return [
      status,
      {
        description: 'Success',
        headers,
        content: { [success.mediaType ?? 'application/json']: { schema } },
      },
    ];
  }

  return [
    status,
    {
      description: success.kind === 'created' ? 'Resource created' : 'Success',
      headers: success.kind === 'created' ? createdHeaders : headers,
      content: jsonContent(
        versionedResponseSchema(
          success.kind,
          schema,
          success.kind === 'page' ? success.maximum : undefined,
        ),
      ),
    },
  ];
}

function authorizationDescription(route: HttpRouteAuthorization) {
  const publicRoute = route.boundary === 'public';
  return {
    security: publicRoute ? [] : [{ BearerAuth: [] }],
    'x-authorization': {
      boundary: route.boundary,
      activeProfileRequired: !publicRoute && route.boundary !== 'authenticated',
      hospitalContextRequired: usesHospitalContext(route.path),
      requirements: route.requirements,
    },
  };
}

export function buildOpenApiDocument(app: Pick<NestExpressApplication, 'get'>) {
  const paths: Record<string, Record<string, Operation>> = {};
  const operationIds = new Set<string>();
  const documented = new Map<HttpRouteAuthorization, [string, Operation]>();
  const routes = inspectHttpRouteAuthorization(
    app,
    (route, controller, handler) => {
      const doc = Reflect.getOwnMetadata(DocumentHttpOperation.KEY, handler) as
        HttpOperationDocumentation | undefined;
      if (!doc) {
        throw new Error(
          'Missing OpenAPI documentation for ' +
            route.method +
            ' ' +
            route.path,
        );
      }
      if (operationIds.has(doc.operationId)) {
        throw new Error('Duplicate OpenAPI operationId: ' + doc.operationId);
      }
      operationIds.add(doc.operationId);

      const template = route.path.replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, '{$1}');
      const request = requestContracts(route, controller, template, doc);
      const [status, success] = successForRoute(route, handler, doc);
      const responses = errorsForRoute(
        route,
        doc,
        isVersionedApiPath(route.path),
        request.requestBody !== undefined ||
          request['x-query-schema'] !== undefined ||
          template !== route.path,
        template !== route.path,
      );
      responses[status] = success;
      if (doc.unavailable) {
        responses[503] = {
          description: 'Restricted database runtime is unavailable',
          headers: noStoreHeaders,
          content: jsonContent(schemaForWire(doc.unavailable)),
        };
      }
      documented.set(route, [
        template,
        {
          operationId: doc.operationId,
          summary: doc.summary,
          ...(doc.description && { description: doc.description }),
          ...authorizationDescription(route),
          ...request,
          responses,
        },
      ]);
    },
  );

  for (const route of routes) {
    const [template, operation] = documented.get(route)!;
    const method = route.method.toLowerCase();
    const item = (paths[template] ??= {});
    if (item[method])
      throw new Error(
        'Duplicate OpenAPI route: ' + route.method + ' ' + template,
      );
    item[method] = operation;
  }

  return {
    openapi: '3.1.2',
    info: {
      title: 'HospitalFlow One Core API',
      version: '1.0.0',
      description:
        'Core compatibility and Workflow operations. Hospital business operations use ' +
        VERSIONED_API_PATH +
        '/' +
        HOSPITAL_NAMESPACE +
        '. ALL permission groups require every code. ANY groups require at least one. ' +
        'Every group applies alongside the resource-level authorization in the trusted database transaction.',
    },
    paths,
    components: {
      securitySchemes: {
        BearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'A verified Supabase Auth access token.',
        },
      },
      schemas: reusableHttpSchemas(),
      headers: {
        RequestId: {
          description: 'Server-confirmed correlation identifier',
          required: true,
          schema: schemaForWire(uuidInput),
        },
        NoStore: {
          required: true,
          schema: { type: 'string', const: 'no-store' },
        },
        BearerChallenge: {
          required: true,
          schema: { type: 'string', const: 'Bearer' },
        },
        Location: {
          required: true,
          schema: { type: 'string', format: 'uri-reference' },
        },
      },
      parameters: {
        ClientRequestId: {
          name: REQUEST_ID_HEADER,
          in: 'header',
          description:
            'Optional correlation hint. A single nonzero UUID is normalized to lower case. Invalid or duplicate values are replaced.',
          schema: { type: 'string' },
        },
        HospitalSelection: {
          name: HOSPITAL_ID_HEADER,
          in: 'header',
          required: true,
          description:
            'Select one active hospital membership with a single nonzero UUID. Duplicates and alternative input locations are rejected.',
          schema: schemaForWire(uuidInput, 'input'),
        },
        IdempotencyKey: {
          name: IDEMPOTENCY_KEY_HEADER,
          in: 'header',
          required: true,
          description:
            'One 36-character nonzero UUID normalized to lower case. Duplicate or ambiguous values are rejected. For operations with native idempotency.',
          schema: schemaForWire(uuidInput, 'input'),
        },
      },
      responses: {
        CreatedResource: {
          description: 'Resource created',
          headers: createdHeaders,
          content: jsonContent(component('schemas', 'ResourceResponse')),
        },
        NoContent: { description: 'No response body', headers: noStoreHeaders },
      },
    },
  };
}

export type OpenApiDocument = ReturnType<typeof buildOpenApiDocument>;

export function assertOpenApiMatches(
  recorded: OpenApiDocument,
  expected: OpenApiDocument,
): void {
  const routeKeys = (doc: OpenApiDocument) =>
    new Set(
      Object.entries(doc.paths).flatMap(([path, item]) =>
        Object.keys(item).map((method) => method.toUpperCase() + ' ' + path),
      ),
    );
  const expectedRoutes = routeKeys(expected);
  const recordedRoutes = routeKeys(recorded);
  const missing = [...expectedRoutes].filter(
    (route) => !recordedRoutes.has(route),
  );
  const extra = [...recordedRoutes].filter(
    (route) => !expectedRoutes.has(route),
  );
  if (missing.length || extra.length) {
    throw new Error(
      'OpenAPI route drift. Missing: ' +
        missing.join(', ') +
        '. Extra: ' +
        extra.join(', ') +
        '.',
    );
  }
  if (!isDeepStrictEqual(recorded, expected)) {
    throw new Error(
      'OpenAPI contract drift. Regenerate explicitly and review the schema or authorization changes.',
    );
  }
}
