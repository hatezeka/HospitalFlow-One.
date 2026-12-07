/**
 * Presentation authorization and perspectives of the Ambulance workspace
 * (P16.07-A: fleet, crews, personnel, shifts, readiness, recovery).
 *
 * Sources, and nothing else:
 *  - each operation's generated `x-authorization` (`canOp`, ALL/ANY);
 *  - server-returned context: the caller's own ambulance personnel record
 *    (`getOwnAmbulancePersonnel`: eligible duties, current crew, current
 *    shift) and the crew membership rows (`duty`, `lead`).
 *
 * No role label (AMBULANCE_DRIVER, PARAMEDIC, …) ever grants anything: the
 * published `operationalRoles` are displayed, never evaluated. This decides
 * VISIBILITY only and fails closed; the backend authorizes every request.
 */
import { canOp, type Perms } from '../ops/ops-access';
import type { AmbulancePersonnel, CrewMember } from './ambulance-contracts';

/**
 * Perspectives of the workspace, each derived from the codes of the
 * operations it needs (never from a role name):
 *  - fleet         fleet manager: vehicles, fleet types, requirements (`ambulance.fleet.manage`)
 *  - availability  availability manager: operational restriction (`ambulance.availability.manage`)
 *  - crews         crew manager: crews, memberships, eligible personnel (`ambulance.crew.manage`)
 *  - shifts        shift manager: activate / complete shifts (`ambulance.shift.manage`)
 *  - crewOperator  crew member: own duties and assignments (`ambulance.crew.operate`)
 */
export type AmbulancePerspective = 'fleet' | 'availability' | 'crews' | 'shifts' | 'crewOperator';

export const AMBULANCE_PERSPECTIVES: readonly AmbulancePerspective[] = ['fleet', 'availability', 'crews', 'shifts', 'crewOperator'];

export function canAmbulancePerspective(p: Perms, perspective: AmbulancePerspective): boolean {
  switch (perspective) {
    case 'fleet':
      return canOp(p, 'listAmbulanceVehicles') && (canOp(p, 'registerAmbulanceVehicle') || canOp(p, 'createAmbulanceFleetType') || canOp(p, 'setAmbulanceMaintenanceState'));
    case 'availability':
      return canOp(p, 'getAmbulanceVehicle') && canOp(p, 'setAmbulanceOperationalRestriction');
    case 'crews':
      return canOp(p, 'listAmbulanceCrews') && (canOp(p, 'registerAmbulanceCrew') || canOp(p, 'changeAmbulanceCrewMembership') || canOp(p, 'listEligibleAmbulancePersonnel'));
    case 'shifts':
      return canOp(p, 'listAmbulanceShifts') && (canOp(p, 'activateAmbulanceShift') || canOp(p, 'completeAmbulanceShift'));
    case 'crewOperator':
      return canOp(p, 'getOwnAmbulancePersonnel');
  }
}

export const ambulancePerspectives = (p: Perms): AmbulancePerspective[] => AMBULANCE_PERSPECTIVES.filter((x) => canAmbulancePerspective(p, x));

/** Screens of the workspace, each governed by the operations it reads first. */
export const ambulanceScreens = (p: Perms) => ({
  vehicles: canOp(p, 'listAmbulanceVehicles'),
  vehicle: canOp(p, 'getAmbulanceVehicle'),
  registerVehicle: canOp(p, 'registerAmbulanceVehicle') && canOp(p, 'listAmbulanceFleetTypes'),
  fleetTypes: canOp(p, 'listAmbulanceFleetTypes'),
  crews: canOp(p, 'listAmbulanceCrews'),
  crew: canOp(p, 'listAmbulanceCrewMembers'),
  personnel: canOp(p, 'listEligibleAmbulancePersonnel'),
  me: canOp(p, 'getOwnAmbulancePersonnel'),
  shifts: canOp(p, 'listAmbulanceShifts'),
  activateShift: canOp(p, 'activateAmbulanceShift') && canOp(p, 'listAmbulanceCrews') && canOp(p, 'listAmbulanceVehicles'),
  /** A shift screen opens for any of its own reads; each section re-checks its operation. */
  shift: canOp(p, 'getAmbulanceShift') || canOp(p, 'listAmbulanceReadinessChecklist') || canOp(p, 'listAmbulanceInspections') || canOp(p, 'getAmbulanceRecovery'),
});

/** The caller's role in a crew, from the server-returned CURRENT membership rows only. */
export type CrewRole = { readonly duty: 'DRIVER' } | { readonly duty: 'CLINICIAN'; readonly lead: boolean };

export function ownCrewRole(own: AmbulancePersonnel | null, members: readonly CrewMember[]): CrewRole | null {
  if (!own || !own.currentCrewId) return null;
  const m = members.find((x) => x.staffId === own.staffId && x.crewId === own.currentCrewId && x.endedAt === null);
  if (!m) return null;
  return m.duty === 'DRIVER' ? { duty: 'DRIVER' } : { duty: 'CLINICIAN', lead: m.lead };
}

/** Duties the server says the caller is eligible for (never inferred from `operationalRoles`). */
export const eligibleDuties = (own: AmbulancePersonnel): readonly ('DRIVER' | 'CLINICIAN')[] =>
  [own.eligibleDriver ? ('DRIVER' as const) : null, own.eligibleClinician ? ('CLINICIAN' as const) : null].filter((d): d is 'DRIVER' | 'CLINICIAN' => d !== null);

// ---------------------------------------------------------------- P16.07-B: missions

/**
 * Mission perspectives (P16.07-B), each from the codes of the operations it
 * needs, never from a role label:
 *  - missionReader     reads assigned missions or the mission history
 *  - dispatchOwner     creates, reassigns and cancels standalone missions (`ambulance.mission.assign`)
 *  - crewResponder     may answer an assignment (`ambulance.mission.respond`); the server additionally
 *                      requires the caller to LEAD the assigned crew, so the UI offers it only when the
 *                      server-returned membership rows say so
 *  - crewExecutor      mission execution (`ambulance.mission.execute`)
 *  - clinicalCrew      prehospital encounter and evidence (`ambulance.clinical.read`)
 */
export type MissionPerspective = 'missionReader' | 'dispatchOwner' | 'crewResponder' | 'crewExecutor' | 'clinicalCrew';

export const MISSION_PERSPECTIVES: readonly MissionPerspective[] = ['missionReader', 'dispatchOwner', 'crewResponder', 'crewExecutor', 'clinicalCrew'];

export function canMissionPerspective(p: Perms, perspective: MissionPerspective): boolean {
  switch (perspective) {
    case 'missionReader':
      return canOp(p, 'listAmbulanceMissions');
    case 'dispatchOwner':
      return canOp(p, 'createAmbulanceMission') || canOp(p, 'reassignAmbulanceMission') || canOp(p, 'cancelAmbulanceMission');
    case 'crewResponder':
      return canOp(p, 'acceptAmbulanceMission') || canOp(p, 'declineAmbulanceMission');
    case 'crewExecutor':
      return canOp(p, 'departOnAmbulanceMission');
    case 'clinicalCrew':
      return canOp(p, 'getAmbulancePrehospitalEncounter') || canOp(p, 'listAmbulancePrehospitalEvidence');
  }
}

export const missionPerspectives = (p: Perms): MissionPerspective[] => MISSION_PERSPECTIVES.filter((x) => canMissionPerspective(p, x));

/** Mission screens, each governed by the operations it reads first. */
export const missionScreens = (p: Perms) => ({
  missions: canOp(p, 'listAmbulanceMissions'),
  mission: canOp(p, 'getAmbulanceMission'),
  /** Standalone creation needs the shift lookup to choose an eligible shift. */
  createMission: canOp(p, 'createAmbulanceMission') && canOp(p, 'listAmbulanceShifts'),
  location: canOp(p, 'getAmbulanceMissionScene') || canOp(p, 'getAmbulanceMissionPosition') || canOp(p, 'listAmbulanceMissionTrajectory'),
  transport: canOp(p, 'getAmbulanceTransport'),
  patient: canOp(p, 'getAmbulancePrehospitalEncounter') || canOp(p, 'listAmbulancePrehospitalEvidence'),
  handover: canOp(p, 'getAmbulanceTransportHandover'),
});

/**
 * The caller's role on ONE mission: the server-returned own personnel record
 * and CURRENT membership rows of the mission's assigned crew. `null` = not a
 * current member of that crew (or not determinable): crew commands are then
 * not offered (the server decides anyway).
 */
export function missionCrewRole(own: AmbulancePersonnel | null, members: readonly CrewMember[], crewId: string | null): CrewRole | null {
  if (!own || !crewId || own.currentCrewId !== crewId) return null;
  return ownCrewRole(own, members);
}
