/**
 * Presentation authorization and perspectives of the Emergency Dispatch
 * workspace (P16.07-C).
 *
 * Sources, and nothing else:
 *  - each operation's generated `x-authorization` (`canOp`, ALL/ANY). Several
 *    dispatch operations require codes from BOTH domains (`emergency.*` AND
 *    `ambulance.*`); `canOp` evaluates the published requirement exactly, so
 *    holding only one domain never offers them;
 *  - server-returned context where an operation's audience depends on it
 *    (the designated classifier, a message's audience): the UI states the
 *    rule and the server decides.
 *
 * No role label (dispatcher, emergency doctor, crew lead, …) ever grants
 * anything. This decides VISIBILITY only and fails closed; the backend
 * authorizes every request.
 */
import { canOp, type Perms } from '../ops/ops-access';

/**
 * Perspectives of the workspace, each derived from the codes of the
 * operations it needs (never from a role name):
 *  - caseReader          reads the case queue and cases (`emergency.case.read`)
 *  - intake              registers emergency reports (`emergency.case.create`)
 *  - coordinator         operational priority and classifier designation (`emergency.case.manage`)
 *  - locationVerifier    records incident location revisions (`emergency.location.verify`)
 *  - classifier          records the human assessment attestation (`emergency.classification.record`);
 *                        the server additionally requires the caller to be the DESIGNATED classifier
 *  - missionDispatcher   assigns, links, reassigns, cancels missions (`emergency.mission.assign` + `ambulance.mission.assign`)
 *  - destinationCoordinator  reads, offers and revokes the sharing grant (`emergency.sharing.manage` [+ `ambulance.mission.assign` to offer])
 *  - communicator        dispatch ⇄ crew structured messages (`emergency.communication` + `ambulance.mission.read.assigned`)
 *  - supportCoordinator  requests or resolves mission support (`emergency.support.coordinate` + `ambulance.mission.assign`)
 *  - closer              closes or withdraws the case (`emergency.case.close`): a SEPARATE authority
 *                        from transport completion
 *  - auditor             reads the minimized timeline (`emergency.audit.read`)
 */
export type DispatchPerspective =
  | 'caseReader'
  | 'intake'
  | 'coordinator'
  | 'locationVerifier'
  | 'classifier'
  | 'missionDispatcher'
  | 'destinationCoordinator'
  | 'communicator'
  | 'supportCoordinator'
  | 'closer'
  | 'auditor';

export const DISPATCH_PERSPECTIVES: readonly DispatchPerspective[] = [
  'caseReader',
  'intake',
  'coordinator',
  'locationVerifier',
  'classifier',
  'missionDispatcher',
  'destinationCoordinator',
  'communicator',
  'supportCoordinator',
  'closer',
  'auditor',
];

export function canDispatchPerspective(p: Perms, perspective: DispatchPerspective): boolean {
  switch (perspective) {
    case 'caseReader':
      return canOp(p, 'listEmergencyDispatchCases');
    case 'intake':
      return canOp(p, 'registerEmergencyDispatchCase');
    case 'coordinator':
      return canOp(p, 'coordinateEmergencyDispatchCase');
    case 'locationVerifier':
      return canOp(p, 'recordEmergencyDispatchLocation');
    case 'classifier':
      return canOp(p, 'recordEmergencyDispatchClassification');
    case 'missionDispatcher':
      return canOp(p, 'assignEmergencyDispatchMission') || canOp(p, 'linkEmergencyDispatchMission') || canOp(p, 'reassignEmergencyDispatchMission') || canOp(p, 'cancelEmergencyDispatchMission');
    case 'destinationCoordinator':
      return canOp(p, 'getEmergencyDispatchGrant');
    case 'communicator':
      return canOp(p, 'listEmergencyDispatchMessages');
    case 'supportCoordinator':
      return canOp(p, 'coordinateEmergencyDispatchSupport');
    case 'closer':
      return canOp(p, 'closeEmergencyDispatchCase');
    case 'auditor':
      return canOp(p, 'listEmergencyDispatchHistory');
  }
}

export const dispatchPerspectives = (p: Perms): DispatchPerspective[] => DISPATCH_PERSPECTIVES.filter((x) => canDispatchPerspective(p, x));

/** Screens of the workspace, each governed by the operation it reads first. */
export const dispatchScreens = (p: Perms) => ({
  cases: canOp(p, 'listEmergencyDispatchCases'),
  case: canOp(p, 'getEmergencyDispatchCase'),
  registerCase: canOp(p, 'registerEmergencyDispatchCase'),
  locations: canOp(p, 'listEmergencyDispatchLocations'),
  history: canOp(p, 'listEmergencyDispatchHistory'),
  ambulances: canOp(p, 'listEmergencyDispatchAmbulances'),
  /** Mission monitoring opens for its first read (progress); position and trajectory re-check their own operations. */
  mission: canOp(p, 'getEmergencyDispatchMission'),
  sharing: canOp(p, 'getEmergencyDispatchGrant'),
  messages: canOp(p, 'listEmergencyDispatchMessages'),
});

/**
 * Message contexts the caller may choose, from codes only: the DISPATCH side
 * for case readers, the CREW side for crew operators. The server checks the
 * crew context against the CURRENT crew of the mission (MOCK assumption,
 * docs/p16-07/EMERGENCY_DISPATCH_LIFECYCLE.md § Open questions).
 */
export function messageContexts(p: Perms): readonly ('DISPATCH' | 'CREW')[] {
  if (!canOp(p, 'listEmergencyDispatchMessages')) return [];
  return [canOp(p, 'getEmergencyDispatchCase') ? ('DISPATCH' as const) : null, canOp(p, 'getOwnAmbulancePersonnel') ? ('CREW' as const) : null].filter((c): c is 'DISPATCH' | 'CREW' => c !== null);
}
