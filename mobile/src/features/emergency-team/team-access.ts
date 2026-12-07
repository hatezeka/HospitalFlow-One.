/**
 * Presentation authorization and perspectives of the Emergency Team
 * workspace (P16.07-D).
 *
 * Sources, and nothing else:
 *  - each operation's generated `x-authorization` (`canOp`, ALL/ANY). The
 *    acceptance requires BOTH `emergency.handover.accept` AND
 *    `emergency.responsibility.transfer`; `canOp` evaluates the published ALL
 *    requirement exactly, so holding one of them never offers it;
 *  - the three published operation descriptions that add a code on top of
 *    the operation requirement:
 *      reserveEmergencyReceivingRoom       "Replacement additionally requires emergency.team.assign."
 *      releaseEmergencyReceivingResources  "Releasing a room additionally requires emergency.room.reserve."
 *      recordEmergencyReceivingPreparation "The assigned caller also needs emergency.room.prepare or
 *                                           emergency.equipment.prepare for the stored preparation kind."
 *  - server-returned context where the audience depends on it (the current
 *    individual team assignment, the personal specialist assignment, the
 *    assigned preparation): the UI states the rule and the server decides.
 *
 * Emergency Doctor / Emergency Nurse / team coordinator / unit administrator
 * are NAMES OF PERSPECTIVES derived from codes; no role label ever grants
 * anything. This decides VISIBILITY only and fails closed; the backend
 * authorizes every request.
 */
import type { PermissionCode } from '@/access/permissions';

import { canOp, type Perms } from '../ops/ops-access';
import type { PreparationKind, ReleaseResource } from './team-contracts';

/** Holds one additional published code (descriptions above); never a role name. */
export const holdsCode = (p: Perms, code: PermissionCode): boolean => !!p && p.known.has(code);

/**
 * Perspectives, each from the codes of the operations it needs:
 *  - incomingReader      the incoming queue and cases (`emergency.incoming.read`)
 *  - offerResponder      acknowledges / declines offers, receives alerts, reads tracking (`emergency.incoming.acknowledge`)
 *  - teamMember          acknowledges the own assignment, declares availability, records assigned preparations (`emergency.team.acknowledge`)
 *  - arrivalObserver     records the HUMAN arrival observation (`emergency.arrival.confirm`)
 *  - handoverReviewer    reads the evidence and reviews it (`emergency.handover.review`)
 *  - handoverAcceptor    accepts the current reviewed handover (BOTH acceptance codes)
 *  - teamCoordinator     team, personnel, preparations assignment, release (`emergency.team.assign`)
 *  - roomCoordinator     room reservations (`emergency.room.reserve`)
 *  - readinessConfirmer  asks the backend to evaluate readiness (`emergency.readiness.confirm`)
 *  - specialistManager   specialist requests (`emergency.specialist.manage`)
 *  - specialist          responds to the PERSONAL specialist assignment (`emergency.specialist.respond`)
 *  - communicator        structured messages with the current crew (`emergency.communication`)
 *  - unitAdministrator   unit, team, roster and preparation configuration (`emergency.resources.configure`)
 */
export const TEAM_PERSPECTIVES = [
  'incomingReader',
  'offerResponder',
  'teamMember',
  'arrivalObserver',
  'handoverReviewer',
  'handoverAcceptor',
  'teamCoordinator',
  'roomCoordinator',
  'readinessConfirmer',
  'specialistManager',
  'specialist',
  'communicator',
  'unitAdministrator',
] as const;
export type TeamPerspective = (typeof TEAM_PERSPECTIVES)[number];

export function canTeamPerspective(p: Perms, x: TeamPerspective): boolean {
  switch (x) {
    case 'incomingReader':
      return canOp(p, 'listEmergencyReceivingCases');
    case 'offerResponder':
      return canOp(p, 'respondToEmergencyReceivingOffer');
    case 'teamMember':
      return canOp(p, 'acknowledgeEmergencyReceivingAssignment');
    case 'arrivalObserver':
      return canOp(p, 'observeEmergencyReceivingArrival');
    case 'handoverReviewer':
      return canOp(p, 'reviewEmergencyReceivingHandover');
    case 'handoverAcceptor':
      return canOp(p, 'acceptEmergencyReceivingHandover');
    case 'teamCoordinator':
      return canOp(p, 'assignEmergencyReceivingTeam');
    case 'roomCoordinator':
      return canOp(p, 'reserveEmergencyReceivingRoom');
    case 'readinessConfirmer':
      return canOp(p, 'confirmEmergencyReceivingReadiness');
    case 'specialistManager':
      return canOp(p, 'requestEmergencyReceivingSpecialist');
    case 'specialist':
      return canOp(p, 'respondToEmergencyReceivingSpecialist');
    case 'communicator':
      return canOp(p, 'listEmergencyReceivingMessages');
    case 'unitAdministrator':
      return canOp(p, 'configureEmergencyReceivingUnit');
  }
}

export const teamPerspectives = (p: Perms): TeamPerspective[] => TEAM_PERSPECTIVES.filter((x) => canTeamPerspective(p, x));

/** Screens of the workspace, each governed by the operation it reads first. */
export const teamScreens = (p: Perms) => ({
  cases: canOp(p, 'listEmergencyReceivingCases'),
  case: canOp(p, 'getEmergencyReceivingCase'),
  alerts: canOp(p, 'listEmergencyReceivingAlerts'),
  tracking: canOp(p, 'getEmergencyReceivingTracking'),
  team: canOp(p, 'listEmergencyReceivingAssignments'),
  room: canOp(p, 'listEmergencyReceivingReservations'),
  /** Preparations and specialists are published only by the resource read (`emergency.team.assign`). */
  preparations: canOp(p, 'listEmergencyReceivingResources'),
  specialists: canOp(p, 'listEmergencyReceivingResources'),
  handover: canOp(p, 'getEmergencyReceivingHandoverEvidence'),
  handovers: canOp(p, 'listEmergencyReceivingHandovers'),
  personnel: canOp(p, 'listEmergencyReceivingPersonnel') || canOp(p, 'declareEmergencyReceivingAvailability'),
  history: canOp(p, 'listEmergencyReceivingHistory'),
  messages: canOp(p, 'listEmergencyReceivingMessages'),
  configuration: canOp(p, 'configureEmergencyReceivingUnit') || canOp(p, 'configureEmergencyReceivingTeam') || canOp(p, 'configureEmergencyReceivingTeamMember') || canOp(p, 'configureEmergencyReceivingPreparation'),
});
export type TeamScreenKey = keyof ReturnType<typeof teamScreens>;

/** Explicit replacement of the current room reservation: the operation AND `emergency.team.assign` (published). */
export const canReplaceRoom = (p: Perms): boolean => canOp(p, 'reserveEmergencyReceivingRoom') && holdsCode(p, 'emergency.team.assign');

/** Releasing a room (ROOM or BOTH) needs the operation AND `emergency.room.reserve` (published). */
export const canRelease = (p: Perms, resource: ReleaseResource): boolean => canOp(p, 'releaseEmergencyReceivingResources') && (resource === 'TEAM' || holdsCode(p, 'emergency.room.reserve'));

/** Recording preparation evidence: the operation AND the code of the stored kind (published). The server checks the assignment. */
export const canRecordPreparation = (p: Perms, kind: PreparationKind): boolean =>
  canOp(p, 'recordEmergencyReceivingPreparation') && holdsCode(p, kind === 'ROOM' ? 'emergency.room.prepare' : 'emergency.equipment.prepare');
