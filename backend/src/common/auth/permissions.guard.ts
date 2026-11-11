import {
  CanActivate,
  ExecutionContext,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  hasPermission,
  type Permission,
} from './permissions.js';
import {
  USER_ROLES,
  type UserRole,
} from './user-role.js';

export const PERMISSIONS_KEY = 'permissions';

interface AuthenticatedRequest {
  user?: {
    role?: unknown;
  };
}

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredPermissions =
      this.reflector.getAllAndOverride<Permission[]>(
        PERMISSIONS_KEY,
        [context.getHandler(), context.getClass()],
      );

    if (
      !requiredPermissions ||
      requiredPermissions.length === 0
    ) {
      return true;
    }

    const request =
      context.switchToHttp().getRequest<AuthenticatedRequest>();

    const role = request.user?.role;

    if (
      typeof role !== 'string' ||
      !USER_ROLES.some((allowedRole) => allowedRole === role)
    ) {
      return false;
    }

    return requiredPermissions.every((permission) =>
      hasPermission(role as UserRole, permission),
    );
  }
}
