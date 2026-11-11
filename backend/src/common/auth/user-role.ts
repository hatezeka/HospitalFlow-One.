export const USER_ROLES = [
  'ADMIN',
  'DOCTOR',
  'NURSE',
  'CLEANER',
] as const;

export type UserRole = (typeof USER_ROLES)[number];
