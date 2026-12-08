/**
 * Presentation authorization and perspectives of the Equipment and
 * Maintenance workspace (P16.08-B).
 *
 * Sources, and nothing else:
 *  - each operation's generated `x-authorization` (`canOp`, ALL / ANY);
 *  - for the two reservation operations published with `ANY`
 *    [`equipment.reservation.manage`, `equipment.inspection.record`], the
 *    narrative purpose split ([EQ] reserve: administrator for OPERATIONS,
 *    technician for INSPECTION) selects which PURPOSE may be offered;
 *  - server-returned context where the audience depends on it
 *    (`heldByCaller`, `assignedToCaller`, the steward department): the UI
 *    states the rule and the backend decides.
 *
 * Hospital administrator / department administrator / maintenance technician
 * / defect reporter are NAMES OF PERSPECTIVES derived from codes; no role
 * label ever grants anything. This decides VISIBILITY only and fails closed;
 * the backend authorizes every request (docs/p16-08/EQUIPMENT_LIFECYCLE.md § Access).
 */
import { satisfies } from '@/access/permissions';

import { canOp, type Perms } from '../ops/ops-access';
import type { EquipmentPurpose } from './equipment-contracts';

/**
 * Perspectives, each from the code of the operation it needs:
 *  - registryReader     reads the registry, assets and reservations (`equipment.asset.read`)
 *  - catalogManager     configures categories and publishes checklists (`equipment.catalog.manage`)
 *  - registrar          registers assets (`equipment.asset.register`)
 *  - assetManager       activation and stewardship facts (`equipment.asset.manage`)
 *  - defectReporter     reports a defect (`equipment.defect.report`)
 *  - safetyManager      restricts an asset (`equipment.restriction.manage`)
 *  - inspector          records inspections (`equipment.inspection.record`)
 *  - serviceAuthority   authorizes the return to service (`equipment.service.restore`)
 *  - maintenancePlanner creates, assigns, prioritises and closes work (`maintenance.request.create`)
 *  - technician         accepts and executes work (`maintenance.task.execute`)
 *  - verifier           verifies another technician's repair (`maintenance.task.verify`)
 *  - scheduler          preventive schedules (`maintenance.schedule.manage`)
 *  - historyReader      maintenance requests and their history (`maintenance.history.read`)
 */
export const EQUIPMENT_PERSPECTIVES = [
  'registryReader',
  'catalogManager',
  'registrar',
  'assetManager',
  'defectReporter',
  'safetyManager',
  'inspector',
  'serviceAuthority',
  'maintenancePlanner',
  'technician',
  'verifier',
  'scheduler',
  'historyReader',
] as const;
export type EquipmentPerspective = (typeof EQUIPMENT_PERSPECTIVES)[number];

export function canEquipmentPerspective(p: Perms, x: EquipmentPerspective): boolean {
  switch (x) {
    case 'registryReader':
      return canOp(p, 'listEquipmentAssets');
    case 'catalogManager':
      return canOp(p, 'configureEquipmentCategory');
    case 'registrar':
      return canOp(p, 'registerEquipmentAsset');
    case 'assetManager':
      return canOp(p, 'setEquipmentActivation');
    case 'defectReporter':
      return canOp(p, 'reportEquipmentDefect');
    case 'safetyManager':
      return canOp(p, 'restrictEquipmentAsset');
    case 'inspector':
      return canOp(p, 'recordEquipmentInspection');
    case 'serviceAuthority':
      return canOp(p, 'restoreEquipmentService');
    case 'maintenancePlanner':
      return canOp(p, 'createEquipmentMaintenanceRequest');
    case 'technician':
      return canOp(p, 'startEquipmentMaintenance');
    case 'verifier':
      return canOp(p, 'verifyEquipmentMaintenance');
    case 'scheduler':
      return canOp(p, 'configureEquipmentPreventiveSchedule');
    case 'historyReader':
      return canOp(p, 'listEquipmentMaintenanceRequests');
  }
}

export const equipmentPerspectives = (p: Perms): EquipmentPerspective[] => EQUIPMENT_PERSPECTIVES.filter((x) => canEquipmentPerspective(p, x));

/**
 * The reservation purposes this caller may be OFFERED: the operation's ANY
 * requirement, narrowed by the narrative purpose split. The backend still
 * decides (holder, department, availability).
 */
export function reservationPurposes(p: Perms): EquipmentPurpose[] {
  if (!canOp(p, 'reserveEquipmentAsset')) return [];
  const out: EquipmentPurpose[] = [];
  if (satisfies(p, { all: ['equipment.reservation.manage'] })) out.push('OPERATIONS');
  if (satisfies(p, { all: ['equipment.inspection.record'] })) out.push('INSPECTION');
  return out;
}
/** Release of an own OPERATIONS / INSPECTION reservation needs the same purpose code. */
export const canReleasePurpose = (p: Perms, purpose: string): boolean =>
  canOp(p, 'releaseEquipmentReservation') && (purpose === 'OPERATIONS' ? satisfies(p, { all: ['equipment.reservation.manage'] }) : purpose === 'INSPECTION' ? satisfies(p, { all: ['equipment.inspection.record'] }) : false);

/** Screens of the workspace, each governed by the operation(s) it needs first. */
export const equipmentScreens = (p: Perms) => ({
  /** The registry (paged, filterable). */
  assets: canOp(p, 'listEquipmentAssets'),
  /** One asset: identity, technical state and the commands on it. */
  asset: canOp(p, 'getEquipmentAsset'),
  /** Registration needs the category catalog to choose a category. */
  register: canOp(p, 'registerEquipmentAsset') && canOp(p, 'listEquipmentCategories'),
  /** Category catalog and checklists (read for asset readers; configuration for the catalog manager). */
  catalog: canOp(p, 'listEquipmentCategories'),
  /** Reservations of one asset (and reserve / release). */
  reservations: canOp(p, 'listEquipmentReservations'),
  /** Asset history (events, defects, inspections). */
  history: canOp(p, 'listEquipmentAssetHistory'),
  /** Inspection recording needs the asset (version), its reservations (the hold) and the checklist. */
  inspection: canOp(p, 'recordEquipmentInspection') && canOp(p, 'getEquipmentAsset') && canOp(p, 'listEquipmentReservations') && canOp(p, 'getEquipmentChecklist'),
  /** Preventive schedule of one asset. */
  schedule: canOp(p, 'getEquipmentPreventiveSchedule'),
  /** Maintenance work list. */
  maintenance: canOp(p, 'listEquipmentMaintenanceRequests'),
  /** One maintenance request and its lifecycle commands. */
  maintenanceRequest: canOp(p, 'getEquipmentMaintenanceRequest'),
  /** Creation needs the asset (its version) and, for CORRECTIVE, its defect history. */
  createMaintenance: canOp(p, 'createEquipmentMaintenanceRequest') && canOp(p, 'getEquipmentAsset'),
  /** Assignment: the department's technicians. */
  assignment: canOp(p, 'listEquipmentMaintenanceWorkers') && canOp(p, 'getEquipmentMaintenanceRequest'),
  /** Plans of a request: they live in the asset's reservations. */
  plans: canOp(p, 'planEquipmentMaintenance') && canOp(p, 'getEquipmentMaintenanceRequest') && canOp(p, 'listEquipmentReservations'),
  /** Work and verification history of a request. */
  maintenanceHistory: canOp(p, 'listEquipmentMaintenanceHistory'),
});
export type EquipmentScreenKey = keyof ReturnType<typeof equipmentScreens>;

/**
 * Entering the workspace home: at least one screen, or the defect-report
 * operation alone (the home then explains that reporting needs the asset's
 * version, which only an asset reader can obtain — EQUIPMENT_LIFECYCLE.md § Open questions).
 */
export const canOpenEquipmentHome = (p: Perms): boolean => Object.values(equipmentScreens(p)).some(Boolean) || canOp(p, 'reportEquipmentDefect');
