import {
  CanActivate,
  ExecutionContext,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from './roles.decorator.js';
import { USER_ROLES, type UserRole } from './user-role.js';

interface AuthenticatedUser {
  role?: unknown;
}

interface AuthenticatedRequest {
  user?: AuthenticatedUser;
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles =
      this.reflector.getAllAndOverride<UserRole[]>(
        ROLES_KEY,
        [context.getHandler(), context.getClass()],
      );

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const request = context
      .switchToHttp()
      .getRequest<AuthenticatedRequest>();

    const role = request.user?.role;

    if (
      typeof role !== 'string' ||
      !USER_ROLES.some((allowedRole) => allowedRole === role)
    ) {
      return false;
    }

    return requiredRoles.includes(role as UserRole);
  }
}
