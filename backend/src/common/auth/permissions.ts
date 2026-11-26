import type { UserRole } from './user-role.js';

export const PERMISSIONS = [
  'cleaning:create',
  'cleaning:read',
  'cleaning:claim',
  'cleaning:complete',
  'users:manage',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const ROLE_PERMISSIONS: Record<
  UserRole,
  readonly Permission[]
> = {
  ADMIN: [
    'cleaning:create',
    'cleaning:read',
    'cleaning:claim',
    'cleaning:complete',
    'users:manage',
  ],
  DOCTOR: [
    'cleaning:create',
    'cleaning:read',
  ],
  NURSE: [
    'cleaning:create',
    'cleaning:read',
  ],
  HEAD_NURSE: [
    'cleaning:create',
    'cleaning:read',
  ],
  PATIENT: [],
  CLEANER: [
    'cleaning:read',
    'cleaning:claim',
    'cleaning:complete',
  ],
};

export function hasPermission(
  role: UserRole,
  permission: Permission,
): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}
