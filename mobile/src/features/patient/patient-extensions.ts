/**
 * Patient workspace extension points (P16.04, MOB-PAT-02). They are shown
 * only to a patient who already holds a related self-service code, and
 * nothing is read from legacy tables (`kerkesat_pastrimit` stays unused).
 *
 * Appointments, Cleaning and Nutrition are linked from the patient home
 * when the corresponding workspace admits the member.
 */
import { satisfies, type EffectivePermissions, type PermissionRequirement } from '@/access/permissions';
import type { TranslationKey } from '@/localization/translator';

export type PatientExtensionPoint = {
  readonly id: 'appointments' | 'cleaning' | 'nutrition';
  readonly titleKey: TranslationKey;
  readonly plannedPackage: 'P16.06' | 'P16.08';
  readonly requirement: PermissionRequirement;
  /** Implemented workspace this point opens; absent means still planned. */
  readonly workspace?: 'appointments' | 'cleaning' | 'nutrition';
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
    titleKey: 'workspace.nutrition.title',
    plannedPackage: 'P16.08',
    requirement: { any: ['nutrition.request.create.self'] },
    workspace: 'nutrition',
  },
];

export function patientExtensionPoints(permissions: EffectivePermissions | null): PatientExtensionPoint[] {
  return PATIENT_EXTENSION_POINTS.filter((p) => satisfies(permissions, p.requirement));
}
