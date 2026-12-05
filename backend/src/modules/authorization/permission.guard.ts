import {
  Inject,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { requireVerifiedIdentity } from '../auth/supabase-auth.guard.js';
import { HospitalContextService } from '../hospital-context/hospital-context.service.js';
import { invalidAuthorizationConfiguration } from './authorization-errors.js';
import { AuthorizationService } from './authorization.service.js';
import {
  resolveRouteAuthorization,
  ROUTE_AUTHORIZATION_CONTRACTS,
  type RouteAuthorizationContract,
} from './route-authorization.js';

@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(HospitalContextService)
    private readonly contexts: HospitalContextService,
    @Inject(AuthorizationService)
    private readonly authorization: AuthorizationService,
    @Inject(ROUTE_AUTHORIZATION_CONTRACTS)
    private readonly contracts: readonly RouteAuthorizationContract[],
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') throw invalidAuthorizationConfiguration();
    const request = context.switchToHttp().getRequest<Request>();
    const { kind, requirements } = resolveRouteAuthorization(
      context.getClass(),
      context.getHandler(),
      this.contracts,
      this.reflector,
    );

    if (kind === 'permission-protected') {
      await this.authorization.authorizeRoute(request, requirements);
    } else if (kind !== 'public') {
      requireVerifiedIdentity(request);
      if (kind === 'hospital-context' || kind === 'own-capabilities')
        this.contexts.requireContext(request);
    }
    return true;
  }
}
