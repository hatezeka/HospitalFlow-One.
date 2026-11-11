export const APP_ROLES = [
  'ADMIN',
  'DOCTOR',
  'NURSE',
  'PATIENT',
  'CLEANER',
] as const;

export type AppRole = (typeof APP_ROLES)[number];

export function isAppRole(value: unknown): value is AppRole {
  return (
    typeof value === 'string' &&
    APP_ROLES.some((role) => role === value)
  );
}

export const ROLE_LABELS: Record<AppRole, string> = {
  ADMIN: 'Administrator',
  DOCTOR: 'Mjek',
  NURSE: 'Infermier',
  PATIENT: 'Pacient',
  CLEANER: 'Pastrues',
};
