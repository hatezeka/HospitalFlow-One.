import type { Reflector } from '@nestjs/core';
import { AppController } from '../../app.controller.js';
import { PUBLIC_ROUTE } from '../auth/public-route.js';
import { AuthController } from '../auth/auth.controller.js';
import { HealthController } from '../health/health.controller.js';
import {
  HospitalContextController,
  OwnHospitalMembershipsController,
} from '../hospital-context/hospital-context.controller.js';
import { ApplicationProfileController } from '../identity/application-profile.controller.js';
import { invalidAuthorizationConfiguration } from './authorization-errors.js';
import { HospitalPermissionsController } from './hospital-permissions.controller.js';
import { routePermissionRequirements } from './permission-requirements.js';

export const ROUTE_AUTHORIZATION_CONTRACTS = Symbol(
  'route-authorization-contracts',
);

export interface RouteAuthorizationContract {
  readonly controller: object;
  readonly handler: object;
  readonly kind:
    | 'public'
    | 'authenticated'
    | 'own-profile'
    | 'own-memberships'
    | 'hospital-context'
    | 'own-capabilities';
}

export function defineRouteAuthorization<T extends { prototype: object }>(
  controller: T,
  method: keyof T['prototype'] & string,
  kind: RouteAuthorizationContract['kind'],
): RouteAuthorizationContract {
  const handler: unknown = Reflect.get(controller.prototype, method);
  if (typeof handler !== 'function') throw invalidAuthorizationConfiguration();
  return Object.freeze({ controller, handler, kind });
}

// Access without a permission requirement is granted only to these concrete handlers.
export const routeAuthorizationContracts = Object.freeze([
  defineRouteAuthorization(AppController, 'getHello', 'public'),
  defineRouteAuthorization(HealthController, 'getHealth', 'public'),
  defineRouteAuthorization(HealthController, 'getReadiness', 'public'),
  defineRouteAuthorization(AuthController, 'getMe', 'authenticated'),
  defineRouteAuthorization(
    ApplicationProfileController,
    'getOwnProfile',
    'own-profile',
  ),
  defineRouteAuthorization(
    OwnHospitalMembershipsController,
    'discover',
    'own-memberships',
  ),
  defineRouteAuthorization(
    HospitalContextController,
    'current',
    'hospital-context',
  ),
  defineRouteAuthorization(
    HospitalContextController,
    'metadata',
    'hospital-context',
  ),
  defineRouteAuthorization(
    HospitalPermissionsController,
    'own',
    'own-capabilities',
  ),
]);

export function resolveRouteAuthorization(
  controller: Function,
  handler: Function,
  contracts: readonly RouteAuthorizationContract[],
  reflector: Reflector,
) {
  const { requirements, hasMethodRequirements } = routePermissionRequirements(
    controller,
    handler,
  );
  const markedPublic =
    reflector.getAllAndOverride<boolean>(PUBLIC_ROUTE, [
      handler,
      controller,
    ]) === true;
  const contract = contracts.find(
    (route) => route.controller === controller && route.handler === handler,
  );

  if (contract) {
    if (
      requirements.length > 0 ||
      markedPublic !== (contract.kind === 'public')
    )
      throw invalidAuthorizationConfiguration();
    return { kind: contract.kind, requirements };
  }

  if (markedPublic || !hasMethodRequirements)
    throw invalidAuthorizationConfiguration();
  return { kind: 'permission-protected' as const, requirements };
}
