/**
 * Role-oriented workspaces (P16.03, MOB-NAV-10/13).
 *
 * A workspace is offered only when the user may perform at least one of its
 * PUBLISHED operations in the selected hospital. Membership in a workspace is
 * derived from the operation path in the generated contract, never from a
 * role name. Areas without published operations, and published contract
 * areas whose screens belong to a later package (`DEFERRED_CONTRACT_AREAS`),
 * are listed as deferred (from the P16.01 feature registry) and are never
 * navigable.
 */
import type { EffectivePermissions } from '@/access/permissions';
import { isPermissionCode, satisfies } from '@/access/permissions';
import type { IconName } from '@/design-system/components/Icon';
import { FEATURE_REGISTRY, type FeatureDescriptor, type PlannedPackage } from '@/features/feature-registry';
import type { TranslationKey } from '@/localization/translator';
import { OPERATIONS, type OperationId } from '@/services/api/generated/openapi.generated';

import { canPresentOperation, satisfiesRequirements } from './operation-access';

export type WorkspaceId = 'patient' | 'nursing' | 'doctor' | 'appointments' | 'cleaning' | 'ambulances' | 'dispatch' | 'emergencyTeam' | 'transport' | 'equipment' | 'laboratory' | 'radiology' | 'pharmacy' | 'nutrition' | 'notifications' | 'careRecords' | 'workflow';

export type WorkspaceDescriptor = {
  readonly id: WorkspaceId;
  readonly titleKey: TranslationKey;
  readonly descriptionKey: TranslationKey;
  readonly icon: IconName;
  /**
   * `shared` (P16.06): one contract area that serves patient self-service AND
   * professional perspectives (Appointments, Cleaning). Entry needs at least
   * one presentable operation; each screen then checks its own perspective
   * (`features/ops/ops-access.ts`), so a patient code never unlocks a
   * professional perspective and vice versa.
   */
  readonly audience: 'patient-self-service' | 'professional' | 'shared';
  readonly plannedPackage: PlannedPackage;
  /** Published operations that make up this workspace (generated contract). */
  readonly operations: readonly OperationId[];
  /**
   * P16.01 registry feature whose governed entry requirement must ALSO hold
   * (F-02, P16.05). The P07/P08 own-context reads (`/nursing/me`,
   * `/doctors/me`) require only `encounter.read.assigned`; the staff role that
   * separates a nurse from a doctor is checked by the server and is not
   * expressed in permission codes. Without this, every nurse would be offered
   * the Doctor workspace and every doctor the Nursing workspace.
   */
  readonly entryFeature?: FeatureDescriptor['id'];
};

const HOSPITAL_API = '/api/v1/hospitals';
const ALL_IDS = Object.keys(OPERATIONS) as OperationId[];
const byPath = (test: (path: string) => boolean) => ALL_IDS.filter((id) => test(OPERATIONS[id].path)).sort();

const isPatientSelf = (p: string) => p === `${HOSPITAL_API}/patients/me` || p.startsWith(`${HOSPITAL_API}/patients/me/`);

const AMBULANCE_API = `${HOSPITAL_API}/ambulances`;
const isAmbulance = (p: string) => p === AMBULANCE_API || p.startsWith(`${AMBULANCE_API}/`);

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
    entryFeature: 'nurse',
  },
  {
    id: 'doctor',
    titleKey: 'workspace.doctor.title',
    descriptionKey: 'workspace.doctor.description',
    icon: 'person',
    audience: 'professional',
    plannedPackage: 'P16.05',
    operations: byPath((p) => p.startsWith(`${HOSPITAL_API}/doctors/`)),
    entryFeature: 'doctor',
  },
  {
    id: 'appointments',
    titleKey: 'workspace.appointments.title',
    descriptionKey: 'workspace.appointments.description',
    icon: 'calendar',
    audience: 'shared',
    plannedPackage: 'P16.06',
    operations: byPath((p) => p.startsWith(`${HOSPITAL_API}/appointments`)),
  },
  {
    id: 'cleaning',
    titleKey: 'workspace.cleaning.title',
    descriptionKey: 'workspace.cleaning.description',
    icon: 'check',
    audience: 'shared',
    plannedPackage: 'P16.06',
    operations: byPath((p) => p.startsWith(`${HOSPITAL_API}/cleaning`)),
  },
  {
    // P16.07-A: fleet, crews, personnel, shifts, readiness and recovery.
    // P16.07-B: missions, transport, location, prehospital evidence, sender
    // handover and mission support. The whole `/ambulances` area.
    id: 'ambulances',
    titleKey: 'workspace.ambulances.title',
    descriptionKey: 'workspace.ambulances.description',
    icon: 'ambulance',
    audience: 'professional',
    plannedPackage: 'P16.07',
    operations: byPath(isAmbulance),
  },
  {
    // P16.07-C: Emergency Dispatch. The whole `/emergency-dispatch` area:
    // cases, incident locations, coordination and classification
    // attestation, missions, sharing grants, messages, support, closure.
    id: 'dispatch',
    titleKey: 'workspace.dispatch.title',
    descriptionKey: 'workspace.dispatch.description',
    icon: 'ambulance',
    audience: 'professional',
    plannedPackage: 'P16.07',
    operations: byPath((p) => p.startsWith(`${HOSPITAL_API}/emergency-dispatch`)),
  },
  {
    // P16.07-D: Emergency Team (receiving side). The whole `/emergency-team`
    // area: incoming offers, alerts, tracking, the human arrival observation,
    // team, personnel availability, rooms, preparations, readiness,
    // specialists, release, handover review and acceptance, transfer receipt,
    // messages, history and unit configuration.
    id: 'emergencyTeam',
    titleKey: 'workspace.emergencyTeam.title',
    descriptionKey: 'workspace.emergencyTeam.description',
    icon: 'bed',
    audience: 'professional',
    plannedPackage: 'P16.07',
    operations: byPath((p) => p.startsWith(`${HOSPITAL_API}/emergency-team`)),
  },
  {
    // P16.08-A: Internal Transport. The whole `/internal-transport` area
    // (exactly the 29 published operations): mode catalog, canonical transport
    // equipment, requests, plans and rescheduling, worker assignment, equipment
    // reservation, destination evaluation and exclusive bed reservation,
    // pickup, movement, arrival, handover, the Care-authorized placement
    // transfer, completion, cancellation, escalations, returns and history.
    id: 'transport',
    titleKey: 'workspace.transport.title',
    descriptionKey: 'workspace.transport.description',
    icon: 'team',
    audience: 'professional',
    plannedPackage: 'P16.08',
    operations: byPath((p) => p.startsWith(`${HOSPITAL_API}/internal-transport`)),
  },
  {
    // P16.08-B: Equipment and Maintenance. The whole `/equipment` area
    // (exactly the 39 published operations): category catalog and versioned
    // checklists, the canonical asset registry (registration, stewardship,
    // location, activation, retirement), Operations / Inspection reservations,
    // defects and restrictions, inspections, the authorized return to service,
    // maintenance requests (assignment, start, work, submission, independent
    // verification, completion, plans) and preventive schedules.
    id: 'equipment',
    titleKey: 'workspace.equipment.title',
    descriptionKey: 'workspace.equipment.description',
    icon: 'check',
    audience: 'professional',
    plannedPackage: 'P16.08',
    operations: byPath((p) => p.startsWith(`${HOSPITAL_API}/equipment/`)),
  },
  {
    // P16.08-C: Laboratory. The whole `/laboratory` area (exactly the 37
    // published operations): department catalog and result components,
    // orders and items, review, dependencies, cancellation and completion,
    // specimen registration and the chain of custody, processing assignment
    // and runs on canonical analyzers, result versions (record, submit,
    // verify, release, correct) and the acknowledgement of the effective release.
    id: 'laboratory',
    titleKey: 'workspace.laboratory.title',
    descriptionKey: 'workspace.laboratory.description',
    icon: 'filter',
    audience: 'professional',
    plannedPackage: 'P16.08',
    operations: byPath((p) => p.startsWith(`${HOSPITAL_API}/laboratory/`)),
  },
  {
    // P16.08-D: Radiology. The whole `/radiology` area (exactly the 38
    // published operations): the examination catalog (identity, published
    // revisions), orders and items, review, cancellation and closure, the
    // operator and report-author assignments, temporal schedules on the
    // canonical equipment reservation (candidates, scheduling, rescheduling,
    // cancellation or missed disposition), preparation evidence, the human
    // clearance, arrival and the Internal Transport links, the examination
    // execution, study metadata, report versions (record, submit, verify,
    // release, correct) and the acknowledgement of the effective release.
    id: 'radiology',
    titleKey: 'workspace.radiology.title',
    descriptionKey: 'workspace.radiology.description',
    icon: 'search',
    audience: 'professional',
    plannedPackage: 'P16.08',
    operations: byPath((p) => p.startsWith(`${HOSPITAL_API}/radiology/`)),
  },
  {
    // P16.08-E: Pharmacy. The whole `/pharmacy` area (exactly the 45
    // published operations): the catalog (units, products, immutable
    // revisions, exact conversions), stock locations and lots, receipts,
    // transfers, disposals, the immutable ledger, reconciliation, counts and
    // their independent approval, restrictions (quarantine, recall, …) and
    // their independent clearance, requests and items (review, correction,
    // cancellation, dependency, assignment), server-FEFO reservation and
    // release, preparation, independent verification, issue to a named
    // receiver, the receipt, returns to quarantine and closure.
    id: 'pharmacy',
    titleKey: 'workspace.pharmacy.title',
    descriptionKey: 'workspace.pharmacy.description',
    icon: 'verified',
    audience: 'professional',
    plannedPackage: 'P16.08',
    operations: byPath((p) => p.startsWith(`${HOSPITAL_API}/pharmacy/`)),
  },
  {
    // P16.08-F: Nutrition. The whole `/nutrition` area (exactly the 45
    // published operations): the catalog (policy, allergens, ingredient and
    // meal revisions with declarations, diets), service periods and offers
    // with server-held capacity, the patient dietary context (diet
    // authorizations, restrictions, allergy and intolerance evidence with
    // provenance, preferences), the server's eligibility, requests (review,
    // modification, assignment, portion hold and release, preparation,
    // independent verification, issue, delivery, receipt as custody,
    // exceptions, cancellation, completion) and their history. `shared`: the
    // linked patient requests, reports, prefers and confirms receipt; each
    // screen checks its own perspective (`nutrition-access.ts`).
    id: 'nutrition',
    titleKey: 'workspace.nutrition.title',
    descriptionKey: 'workspace.nutrition.description',
    icon: 'check',
    audience: 'shared',
    plannedPackage: 'P16.08',
    operations: byPath((p) => p.startsWith(`${HOSPITAL_API}/nutrition/`)),
  },
  {
    id: 'notifications',
    titleKey: 'workspace.notifications.title',
    descriptionKey: 'workspace.notifications.description',
    icon: 'check',
    audience: 'shared',
    plannedPackage: 'P16.09',
    operations: byPath((p) => p.startsWith(HOSPITAL_API + '/communication/')),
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

/**
 * Published contract areas whose screens belong to a LATER package (P11
 * contract, P16.05; INT-01, P16.06.01): their operations exist in the
 * generated client but no workspace offers them yet. Appointments and
 * Cleaning left this list in P16.06; Ambulance left it in P16.07-B
 * (P16.07-A had narrowed it to the mission operations); Emergency Dispatch, Emergency Team and
 * Internal Transport joined it with the INT-01 snapshot; Emergency Dispatch left it in P16.07-C and Emergency Team in P16.07-D.
 * Internal Transport left it in P16.08-A (all 29 operations reachable from the `transport` workspace);
 * Equipment and Maintenance left it in P16.08-B (all 39 operations reachable from the `equipment` workspace);
 * Laboratory left it in P16.08-C (all 37 operations reachable from the `laboratory` workspace);
 * Radiology left it in P16.08-D (all 38 operations reachable from the `radiology` workspace);
 * Pharmacy left it in P16.08-E (all 45 operations reachable from the `pharmacy` workspace);
 * Nutrition left it in P16.08-F (all 45 operations reachable from the `nutrition` workspace).
 * The P15 contract (9e1367c, P16.08-0) adds Equipment and Maintenance, Laboratory, Radiology,
 * Pharmacy and Nutrition in P16.08. P16.09-A adds the 25 Communication operations to the workspace.
 * Every permission-protected
 * operation belongs to exactly one workspace or exactly one of these areas.
 */
export type DeferredContractArea = { readonly feature: FeatureDescriptor['id']; readonly operations: readonly OperationId[] };
export const DEFERRED_CONTRACT_AREAS: readonly DeferredContractArea[] = [];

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

type Requirement = { readonly mode: 'ALL' | 'ANY'; readonly codes: readonly string[] };
const requirementsOf = (id: OperationId): readonly Requirement[] => {
  const auth = OPERATIONS[id].authorization;
  return auth && auth.boundary === 'permission-protected' ? (auth.requirements as readonly Requirement[]) : [];
};

/**
 * Codes required by at least one patient self-service operation
 * (`/patients/me*`), derived from the generated contract (F-01, P16.05).
 */
export const PATIENT_SELF_SERVICE_CODES: ReadonlySet<string> = new Set(
  WORKSPACES.find((w) => w.id === 'patient')!.operations.flatMap((id) => requirementsOf(id).flatMap((r) => r.codes)),
);

/** The same permissions without any code a patient self-service operation uses. */
function withoutPatientSelfServiceCodes(permissions: EffectivePermissions): EffectivePermissions {
  return { ...permissions, known: new Set([...permissions.known].filter((c) => !PATIENT_SELF_SERVICE_CODES.has(c))) };
}

/**
 * Workspace entry (F-01 correction, P16.05, MOB-CARE-03).
 *
 * The P07 contract publishes no audience metadata: generic operations such as
 * `createWorkflowRequest` (`workflow.request.create`) or `listWorkflowRequests`
 * (`workflow.request.read.self`) are satisfied by the same codes a patient
 * holds for self-service. A PROFESSIONAL workspace is therefore entered only
 * when at least one of its operations is satisfied by codes that no patient
 * self-service operation requires. Patient-only identities never see a
 * professional workspace; professionals (e.g. `workflow.task.read.assigned`)
 * keep it; a member holding both kinds of codes sees both. A professional
 * whose ONLY codes are shared with patient self-service is hidden (fail
 * closed) until the contract publishes audience metadata.
 *
 * F-02 (P16.05, P11 sync): a workspace with an `entryFeature` also requires
 * that registry feature's entry requirement (any hospital-scoped code of its
 * permission domain, e.g. `doctor.*` for the Doctor workspace), so the shared
 * own-context reads never offer the Doctor workspace to a nurse or the
 * Nursing workspace to a doctor. This decides presentation only; the backend
 * authorizes every request.
 */
export function canEnterWorkspace(permissions: EffectivePermissions | null, id: WorkspaceId): boolean {
  if (!permissions) return false;
  const workspace = workspaceById(id);
  if (workspace.audience !== 'professional') return presentableOperations(permissions, workspace).length > 0;
  const professional = withoutPatientSelfServiceCodes(permissions);
  if (workspace.entryFeature) {
    const feature = FEATURE_REGISTRY.find((f) => f.id === workspace.entryFeature);
    if (!feature || !satisfies(professional, feature.entryRequirement)) return false;
  }
  return workspace.operations.some((op) => canPresentOperation(permissions, op) && satisfiesRequirements(professional, requirementsOf(op)));
}

export function visibleWorkspaces(permissions: EffectivePermissions | null): WorkspaceDescriptor[] {
  return WORKSPACES.filter((w) => canEnterWorkspace(permissions, w.id));
}

/** Registry entries now covered by a contract-backed workspace. */
const COVERED_FEATURES = new Set<FeatureDescriptor['id']>(['patient', 'nurse', 'doctor', 'appointments', 'cleaning', 'ambulance', 'emergencyDispatch', 'emergencyTeam', 'internalTransport', 'equipmentMaintenance', 'laboratory', 'radiology', 'pharmacy', 'nutrition', 'notifications']);

/**
 * Registry entries PARTIALLY covered by a workspace: listed as "planned" only
 * to a member holding a code of a still-deferred operation of that entry, so
 * nobody is told that a workspace they can open is unavailable. P16.07-A used
 * it for Ambulance while the mission operations were deferred; since
 * P16.07-B the whole Ambulance area is a workspace (COVERED_FEATURES) and no
 * entry is partially covered.
 */
const PARTIALLY_COVERED_FEATURES = new Set<FeatureDescriptor['id']>([]);

const deferredAreaCodes = (feature: FeatureDescriptor['id']): ReadonlySet<string> =>
  new Set(DEFERRED_CONTRACT_AREAS.filter((a) => a.feature === feature).flatMap((a) => a.operations.flatMap((id) => requirementsOf(id).flatMap((r) => r.codes))));

const holdsAnyCode = (permissions: EffectivePermissions | null, codes: ReadonlySet<string>) =>
  !!permissions && [...codes].some((c) => isPermissionCode(c) && permissions.known.has(c));

/**
 * Areas without an implemented workspace (no published operations, or a
 * published contract area deferred to a later package). Shown only as "planned, not
 * available" and only to users holding a related published permission code;
 * never navigable, never backed by legacy tables.
 */
export function deferredFeatures(permissions: EffectivePermissions | null): FeatureDescriptor[] {
  return FEATURE_REGISTRY.filter(
    (f) =>
      !COVERED_FEATURES.has(f.id) &&
      satisfies(permissions, f.entryRequirement) &&
      (!PARTIALLY_COVERED_FEATURES.has(f.id) || holdsAnyCode(permissions, deferredAreaCodes(f.id))),
  );
}
