import { SetMetadata } from '@nestjs/common';
import { PERMISSIONS_KEY } from './permissions.guard.js';
import type { Permission } from './permissions.js';

export const RequirePermissions = (
  ...permissions: Permission[]
) => SetMetadata(PERMISSIONS_KEY, permissions);
