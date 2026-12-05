import {
  RequestMethod,
  VERSION_NEUTRAL,
  VersioningType,
  type INestApplicationContext,
} from '@nestjs/common';
import {
  METHOD_METADATA,
  MODULE_PATH,
  PATH_METADATA,
  ROUTE_ARGS_METADATA,
  VERSION_METADATA,
} from '@nestjs/common/constants.js';
import { RouteParamtypes } from '@nestjs/common/enums/route-paramtypes.enum.js';
import {
  ApplicationConfig,
  DiscoveryService,
  MetadataScanner,
  ModulesContainer,
  Reflector,
} from '@nestjs/core';
import {
  API_PREFIX,
  API_VERSION,
  legacyGetPaths,
  usesHospitalContext,
  VERSIONED_API_PATH,
} from '../../http/api-routes.js';
import { invalidAuthorizationConfiguration } from './authorization-errors.js';
import type { PermissionRequirement } from './permission-requirements.js';
import {
  resolveRouteAuthorization,
  ROUTE_AUTHORIZATION_CONTRACTS,
  type RouteAuthorizationContract,
} from './route-authorization.js';

export interface HttpRouteAuthorization {
  method: string;
  path: string;
  controller: string;
  handler: string;
  boundary: RouteAuthorizationContract['kind'] | 'permission-protected';
  requirements: readonly PermissionRequirement[];
}

export type HttpRouteVisitor = (
  route: HttpRouteAuthorization,
  controller: Function,
  handler: Function,
) => void;

const legacyPaths = new Set<string>(legacyGetPaths);
const dtoParameters = new Set<number>([
  RouteParamtypes.BODY,
  RouteParamtypes.QUERY,
  RouteParamtypes.PARAM,
]);

function composePath(...parts: string[]): string {
  return (
    '/' +
    parts
      .map((part) => part.replace(/^\/+|\/+$/g, ''))
      .filter(Boolean)
      .join('/')
  );
}

function usesVersionedConvention(config: ApplicationConfig): boolean {
  const versioning = config.getVersioning();
  if (!versioning && !config.getGlobalPrefix()) return false;
  const exclusions = config.getGlobalPrefixOptions().exclude ?? [];
  if (
    versioning?.type !== VersioningType.URI ||
    versioning.prefix !== undefined ||
    versioning.defaultVersion !== undefined ||
    config.getGlobalPrefix() !== API_PREFIX ||
    exclusions.length !== legacyPaths.size ||
    !legacyGetPaths.every((path) =>
      exclusions.some(
        (route) =>
          route.path === path && route.requestMethod === RequestMethod.GET,
      ),
    )
  ) {
    throw invalidAuthorizationConfiguration();
  }
  return true;
}

function requireRequestSchemas(controller: Function, handler: string): void {
  const parameters = Reflect.getMetadata(
    ROUTE_ARGS_METADATA,
    controller,
    handler,
  ) as Record<string, { data?: unknown; schema?: unknown }> | undefined;
  for (const [key, { data, schema }] of Object.entries(parameters ?? {})) {
    if (
      dtoParameters.has(Number(key.split(':', 1)[0])) &&
      (!schema || data !== undefined)
    ) {
      throw invalidAuthorizationConfiguration();
    }
  }
}

export function inspectHttpRouteAuthorization(
  app: Pick<INestApplicationContext, 'get'>,
  visit?: HttpRouteVisitor,
): HttpRouteAuthorization[] {
  const discovery = app.get(DiscoveryService);
  const scanner = app.get(MetadataScanner);
  const reflector = app.get(Reflector);
  const applicationId = app.get(ModulesContainer).applicationId;
  const isVersioned = usesVersionedConvention(app.get(ApplicationConfig));
  const contracts = app.get<readonly RouteAuthorizationContract[]>(
    ROUTE_AUTHORIZATION_CONTRACTS,
  );
  const routes: HttpRouteAuthorization[] = [];

  for (const { metatype: controller, host } of discovery.getControllers()) {
    if (!controller) throw invalidAuthorizationConfiguration();
    const modulePath = host?.metatype
      ? (reflector.get<string | undefined>(
          MODULE_PATH + applicationId,
          host.metatype,
        ) ?? reflector.get<string | undefined>(MODULE_PATH, host.metatype))
      : undefined;
    const prefix = reflector.get<string | string[]>(PATH_METADATA, controller);
    if (prefix === undefined) throw invalidAuthorizationConfiguration();
    const prototype = controller.prototype as object;
    for (const name of scanner.getAllMethodNames(prototype)) {
      const handler: unknown = Reflect.get(prototype, name);
      if (typeof handler !== 'function') continue;
      const path = reflector.get<string | string[] | undefined>(
        PATH_METADATA,
        handler,
      );
      if (path === undefined) continue;
      const method =
        RequestMethod[reflector.get<RequestMethod>(METHOD_METADATA, handler)];
      if (!method) throw invalidAuthorizationConfiguration();
      const { kind, requirements } = resolveRouteAuthorization(
        controller,
        handler,
        contracts,
        reflector,
      );
      const business = kind === 'permission-protected';
      const needsHospital =
        business || kind === 'hospital-context' || kind === 'own-capabilities';

      if (isVersioned) {
        const version =
          reflector.get<unknown>(VERSION_METADATA, handler) ??
          reflector.get<unknown>(VERSION_METADATA, controller);
        if (business) {
          if (version !== API_VERSION)
            throw invalidAuthorizationConfiguration();
          requireRequestSchemas(controller, name);
        } else if (version !== undefined && version !== VERSION_NEUTRAL) {
          throw invalidAuthorizationConfiguration();
        }
      }

      for (const controllerPath of [prefix].flat()) {
        for (const methodPath of [path].flat()) {
          const localPath = composePath(
            modulePath ?? '',
            controllerPath,
            methodPath,
          );
          const legacy =
            method === 'GET' && legacyPaths.has(localPath.toLowerCase());
          if (isVersioned && legacy === business) {
            throw invalidAuthorizationConfiguration();
          }
          const endpoint =
            isVersioned && business
              ? VERSIONED_API_PATH + localPath
              : localPath;
          if (usesHospitalContext(endpoint) !== needsHospital)
            throw invalidAuthorizationConfiguration();
          const route: HttpRouteAuthorization = {
            method,
            path: endpoint,
            controller: controller.name,
            handler: name,
            boundary: kind,
            requirements,
          };
          routes.push(route);
          visit?.(route, controller, handler);
        }
      }
    }
  }
  return routes.sort(
    (a, b) =>
      a.path.localeCompare(b.path, 'en') ||
      a.method.localeCompare(b.method, 'en'),
  );
}
