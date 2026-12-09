import { codesInDomain, scopeOf, type PermissionCode, type PermissionRequirement } from '@/access/permissions';
import type { TranslationKey } from '@/localization/translator';

/**
 * Extension points for future HospitalFlow One feature modules.
 *
 * P16.01 deliberately ships NO screens for these modules. Each descriptor
 * states which package will implement it and a PROVISIONAL presentation
 * requirement built only from published permission codes. P16.03 (navigation
 * and role-based layouts) validates and finalises each requirement against
 * the backend contract before any entry point is shown.
 *
 * Audience is declared, not inferred: a hospital administrator never sees a
 * clinical module unless the backend grants the corresponding clinical code.
 */
export type FeatureAudience = 'patient-self-service' | 'professional' | 'shared';

export type FeatureId =
  | 'patient'
  | 'nurse'
  | 'doctor'
  | 'appointments'
  | 'cleaning'
  | 'ambulance'
  | 'emergencyDispatch'
  | 'emergencyTeam'
  | 'internalTransport'
  | 'equipmentMaintenance'
  | 'laboratory'
  | 'radiology'
  | 'pharmacy'
  | 'nutrition'
  | 'notifications';

export type PlannedPackage = 'P16.04' | 'P16.05' | 'P16.06' | 'P16.07' | 'P16.08' | 'P16.09';

export type FeatureDescriptor = {
  readonly id: FeatureId;
  readonly titleKey: TranslationKey;
  readonly audience: FeatureAudience;
  readonly plannedPackage: PlannedPackage;
  readonly status: 'planned';
  readonly entryRequirement: PermissionRequirement;
};

const hospitalScoped = (...domains: string[]): readonly PermissionCode[] =>
  domains.flatMap((d) => codesInDomain(d)).filter((code) => scopeOf(code) === 'hospital');

const feature = (
  id: FeatureId,
  audience: FeatureAudience,
  plannedPackage: PlannedPackage,
  any: readonly PermissionCode[],
): FeatureDescriptor => ({
  id,
  titleKey: `feature.${id}` as TranslationKey,
  audience,
  plannedPackage,
  status: 'planned',
  entryRequirement: { any },
});

export const FEATURE_REGISTRY: readonly FeatureDescriptor[] = [
  feature('patient', 'patient-self-service', 'P16.04', [
    'patient.contact.manage.self',
    'encounter.history.read.self',
  ]),
  feature('nurse', 'professional', 'P16.05', hospitalScoped('nursing')),
  feature('doctor', 'professional', 'P16.05', hospitalScoped('doctor')),
  feature('appointments', 'professional', 'P16.06', hospitalScoped('appointment')),
  feature('cleaning', 'professional', 'P16.06', hospitalScoped('cleaning')),
  feature('ambulance', 'professional', 'P16.07', hospitalScoped('ambulance')),
  feature('emergencyDispatch', 'professional', 'P16.07', [
    'emergency.case.create',
    'emergency.mission.assign',
    'emergency.location.verify',
    'emergency.support.coordinate',
  ]),
  feature('emergencyTeam', 'professional', 'P16.07', [
    'emergency.team.acknowledge',
    'emergency.readiness.confirm',
    'emergency.room.prepare',
    'emergency.handover.accept',
    'emergency.arrival.confirm',
  ]),
  feature('internalTransport', 'professional', 'P16.08', hospitalScoped('transport')),
  feature('equipmentMaintenance', 'professional', 'P16.08', hospitalScoped('equipment', 'maintenance')),
  feature('laboratory', 'professional', 'P16.08', hospitalScoped('laboratory')),
  feature('radiology', 'professional', 'P16.08', hospitalScoped('radiology')),
  feature('pharmacy', 'professional', 'P16.08', hospitalScoped('pharmacy')),
  feature('nutrition', 'shared', 'P16.08', hospitalScoped('nutrition')),
  // P16.08-0: Communication (25 operations incl. the SSE stream) is P16.09 scope.
  feature('notifications', 'shared', 'P16.09', hospitalScoped('communication', 'notification')),
];
