/**
 * Role-oriented workspaces (P16.03, MOB-NAV-10/13).
 *
 * A workspace is offered only when the user may perform at least one of its
 * PUBLISHED operations in the selected hospital. Membership in a workspace is
 * derived from the operation path in the generated contract, never from a
 * role name. Areas without published operations are listed as deferred
 * (from the P16.01 feature registry) and are never navigable.
 */
import type { EffectivePermissions } from '@/access/permissions';
import { satisfies } from '@/access/permissions';
import type { IconName } from '@/design-system/components/Icon';
import { FEATURE_REGISTRY, type FeatureDescriptor, type PlannedPackage } from '@/features/feature-registry';
import type { TranslationKey } from '@/localization/translator';
import { OPERATIONS, type OperationId } from '@/services/api/generated/openapi.generated';

import { canPresentOperation } from './operation-access';

export type WorkspaceId = 'patient' | 'nursing' | 'careRecords' | 'workflow';

export type WorkspaceDescriptor = {
  readonly id: WorkspaceId;
  readonly titleKey: TranslationKey;
  readonly descriptionKey: TranslationKey;
  readonly icon: IconName;
  readonly audience: 'patient-self-service' | 'professional';
  readonly plannedPackage: PlannedPackage;
  /** Published operations that make up this workspace (generated contract). */
  readonly operations: readonly OperationId[];
};

const HOSPITAL_API = '/api/v1/hospitals';
const ALL_IDS = Object.keys(OPERATIONS) as OperationId[];
const byPath = (test: (path: string) => boolean) => ALL_IDS.filter((id) => test(OPERATIONS[id].path)).sort();

const isPatientSelf = (p: string) => p === `${HOSPITAL_API}/patients/me` || p.startsWith(`${HOSPITAL_API}/patients/me/`);

export const WORKSPACES: readonly WorkspaceDescriptor[] = [
  {
    id: 'patient',
    titleKey: 'workspace.patient.title',
    descriptionKey: 'workspace.patient.description',
    icon: 'person',
    audience: 'patient-self-service',
    plannedPackage: 'P16.04',
    operations: byPath(isPatientSelf),
  },
  {
    id: 'nursing',
    titleKey: 'workspace.nursing.title',
    descriptionKey: 'workspace.nursing.description',
    icon: 'team',
    audience: 'professional',
    plannedPackage: 'P16.05',
    operations: byPath((p) => p.startsWith(`${HOSPITAL_API}/nursing/`)),
  },
  {
    id: 'careRecords',
    titleKey: 'workspace.careRecords.title',
    descriptionKey: 'workspace.careRecords.description',
    icon: 'bed',
    audience: 'professional',
    plannedPackage: 'P16.05',
    operations: byPath(
      (p) => (p.startsWith(`${HOSPITAL_API}/patients`) && !isPatientSelf(p)) || p.startsWith(`${HOSPITAL_API}/encounters/`),
    ),
  },
  {
    id: 'workflow',
    titleKey: 'workspace.workflow.title',
    descriptionKey: 'workspace.workflow.description',
    icon: 'check',
    audience: 'professional',
    plannedPackage: 'P16.06',
    operations: byPath((p) => p.startsWith(`${HOSPITAL_API}/workflow/`)),
  },
];

export const WORKSPACE_IDS = WORKSPACES.map((w) => w.id);

export function isWorkspaceId(value: unknown): value is WorkspaceId {
  return typeof value === 'string' && (WORKSPACE_IDS as readonly string[]).includes(value);
}

export function workspaceById(id: WorkspaceId): WorkspaceDescriptor {
  return WORKSPACES.find((w) => w.id === id)!;
}

/** Operations of a workspace the user may be offered, in contract order. */
export function presentableOperations(permissions: EffectivePermissions | null, workspace: WorkspaceDescriptor): OperationId[] {
  return workspace.operations.filter((id) => canPresentOperation(permissions, id));
}

export function canEnterWorkspace(permissions: EffectivePermissions | null, id: WorkspaceId): boolean {
  return presentableOperations(permissions, workspaceById(id)).length > 0;
}

export function visibleWorkspaces(permissions: EffectivePermissions | null): WorkspaceDescriptor[] {
  return WORKSPACES.filter((w) => canEnterWorkspace(permissions, w.id));
}

/** Registry entries now covered by a contract-backed workspace. */
const COVERED_FEATURES = new Set<FeatureDescriptor['id']>(['patient', 'nurse']);

/**
 * Areas with NO published operations. Shown only as "planned, not
 * available" and only to users holding a related published permission code;
 * never navigable, never backed by legacy tables.
 */
export function deferredFeatures(permissions: EffectivePermissions | null): FeatureDescriptor[] {
  return FEATURE_REGISTRY.filter((f) => !COVERED_FEATURES.has(f.id) && satisfies(permissions, f.entryRequirement));
}
