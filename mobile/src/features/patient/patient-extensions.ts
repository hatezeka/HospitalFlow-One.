/**
 * Patient workspace extension points (P16.04, MOB-PAT-02). They are shown
 * only to a patient who already holds a related self-service code, and
 * nothing is read from legacy tables (`kerkesat_pastrimit` stays unused).
 *
 * P16.06: Appointments and Cleaning are IMPLEMENTED workspaces
 * (`workspace`); the patient home links to them when the workspace admits
 * the member. Nutrition remains planned and is never navigable.
 */
import { satisfies, type EffectivePermissions, type PermissionRequirement } from '@/access/permissions';
import type { TranslationKey } from '@/localization/translator';

export type PatientExtensionPoint = {
  readonly id: 'appointments' | 'cleaning' | 'nutrition';
  readonly titleKey: TranslationKey;
  readonly plannedPackage: 'P16.06' | 'P16.08';
  readonly requirement: PermissionRequirement;
  /** Implemented workspace this point opens (P16.06); absent = planned only. */
  readonly workspace?: 'appointments' | 'cleaning';
};

export const PATIENT_EXTENSION_POINTS: readonly PatientExtensionPoint[] = [
  {
    id: 'appointments',
    titleKey: 'feature.appointments',
    plannedPackage: 'P16.06',
    requirement: { any: ['appointment.booking.read.self', 'appointment.booking.create.self'] },
    workspace: 'appointments',
  },
  {
    id: 'cleaning',
    titleKey: 'feature.cleaning',
    plannedPackage: 'P16.06',
    requirement: { any: ['cleaning.request.create.self', 'cleaning.request.read.self'] },
    workspace: 'cleaning',
  },
  {
    id: 'nutrition',
    titleKey: 'feature.nutrition',
    plannedPackage: 'P16.08',
    requirement: { any: ['nutrition.request.create.self'] },
  },
];

export function patientExtensionPoints(permissions: EffectivePermissions | null): PatientExtensionPoint[] {
  return PATIENT_EXTENSION_POINTS.filter((p) => satisfies(permissions, p.requirement));
}
