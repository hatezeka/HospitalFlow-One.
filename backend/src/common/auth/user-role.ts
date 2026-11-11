export const USER_ROLES = [
  'ADMIN',
  'DOCTOR',
  'NURSE',
  'PATIENT',
  'CLEANER',
] as const;

export type UserRole = (typeof USER_ROLES)[number];
