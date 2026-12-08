/**
 * Presentation authorization and perspectives of the Internal Transport
 * workspace (P16.08-A).
 *
 * Sources, and nothing else:
 *  - each operation's generated `x-authorization` (`canOp`, ALL / ANY);
 *  - server-returned context where the audience depends on it (the offered
 *    or accepted worker, the nominated receiver, the source / destination
 *    department): the UI states the rule and the backend decides.
 *
 * Transport coordinator / transport staff / clinician / administrator are
 * NAMES OF PERSPECTIVES derived from codes; no role label ever grants
 * anything. This decides VISIBILITY only and fails closed; the backend
 * authorizes every request (docs/p16-08/INTERNAL_TRANSPORT_LIFECYCLE.md § Access).
 */
import { canOp, type Perms } from '../ops/ops-access';

/**
 * Perspectives, each from the code of the operation it needs:
 *  - requestReader      reads requests, detail, destination and reservation (`transport.request.read`)
 *  - originator         creates a request for an own Care encounter (`transport.request.create`)
 *  - pickupClinician    confirms the pickup at the source (`transport.patient.pickup`)
 *  - coordinator        assigns, reschedules, cancels, completes (`transport.task.assign`)
 *  - worker             answers the offer, executes the movement (`transport.task.execute`)
 *  - receiver           confirms the handover as the nominee (`transport.handover.confirm`)
 *  - careTransfer       applies the Care-authorized placement change (`transport.care.transfer`)
 *  - historyReader      plans, assignments and events (`transport.history.read`)
 *  - equipmentReader    the canonical transport equipment (`transport.equipment.read`)
 *  - modeReader         the mode catalog (`transport.mode.manage` OR `transport.request.read`)
 *  - escalationReporter reports or manages escalations (`transport.escalation.report` OR `.manage`)
 */
export const TRANSPORT_PERSPECTIVES = [
  'requestReader',
  'originator',
  'pickupClinician',
  'coordinator',
  'worker',
  'receiver',
  'careTransfer',
  'historyReader',
  'equipmentReader',
  'modeReader',
  'escalationReporter',
] as const;
export type TransportPerspective = (typeof TRANSPORT_PERSPECTIVES)[number];

export function canTransportPerspective(p: Perms, x: TransportPerspective): boolean {
  switch (x) {
    case 'requestReader':
      return canOp(p, 'listInternalTransportRequests');
    case 'originator':
      return canOp(p, 'createInternalTransportRequest');
    case 'pickupClinician':
      return canOp(p, 'confirmInternalTransportPickup');
    case 'coordinator':
      return canOp(p, 'assignInternalTransportWorker');
    case 'worker':
      return canOp(p, 'startInternalTransportMovement');
    case 'receiver':
      return canOp(p, 'confirmInternalTransportHandover');
    case 'careTransfer':
      return canOp(p, 'applyInternalTransportCareLocationTransfer');
    case 'historyReader':
      return canOp(p, 'listInternalTransportEvents');
    case 'equipmentReader':
      return canOp(p, 'listInternalTransportEquipment');
    case 'modeReader':
      return canOp(p, 'listInternalTransportModes');
    case 'escalationReporter':
      return canOp(p, 'escalateInternalTransportRequest');
  }
}

export const transportPerspectives = (p: Perms): TransportPerspective[] => TRANSPORT_PERSPECTIVES.filter((x) => canTransportPerspective(p, x));

/** Screens of the workspace, each governed by the operation(s) it needs first. */
export const transportScreens = (p: Perms) => ({
  /** All requests in the caller's context (`view=ALL`). */
  requests: canOp(p, 'listInternalTransportRequests'),
  /** The caller's own offered / accepted assignments (`view=ASSIGNED`); same operation. */
  inbox: canOp(p, 'listInternalTransportRequests') && canOp(p, 'respondToInternalTransportAssignment'),
  request: canOp(p, 'getInternalTransportRequest'),
  /** Creation needs the mode catalog to choose a mode. */
  create: canOp(p, 'createInternalTransportRequest') && canOp(p, 'listInternalTransportModes'),
  /** The coordinator's assignment screen: eligible workers plus the assignment history. */
  assignment: canOp(p, 'listInternalTransportWorkers'),
  /** Per-request equipment: the canonical list plus reserve / release. */
  equipment: canOp(p, 'getInternalTransportRequest') && canOp(p, 'listInternalTransportEquipment') && canOp(p, 'reserveInternalTransportEquipment'),
  destination: canOp(p, 'getInternalTransportDestination'),
  history: canOp(p, 'listInternalTransportEvents') || canOp(p, 'listInternalTransportPlans'),
  /** The hospital's canonical transport equipment (read only). */
  equipmentCatalog: canOp(p, 'listInternalTransportEquipment'),
  modes: canOp(p, 'listInternalTransportModes'),
});
export type TransportScreenKey = keyof ReturnType<typeof transportScreens>;

/** Entering the workspace home: at least one screen. */
export const canOpenTransportHome = (p: Perms): boolean => Object.values(transportScreens(p)).some(Boolean);
