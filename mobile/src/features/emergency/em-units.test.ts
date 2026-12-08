/**
 * P16.07-A unit evidence: operation inventory against the generated client,
 * contract projections (fail closed on drift), perspectives from operation
 * codes and server context (never role names), the command rules of the
 * fleet / shift / recovery lifecycles, inspection drafts, payload equality
 * for idempotency and the em.* localization parity. Synthetic identifiers only.
 */
import { parseEffectivePermissions } from '@/access/permissions';
import type { Instant } from '@/design-system/components/forms/date-time-values';
import { OPERATIONS, type OperationId } from '@/services/api/generated/openapi.generated';
import { en } from '@/localization/resources/en';
import { emEn } from '@/localization/resources/em.en';
import { emSq } from '@/localization/resources/em.sq';
import { sq } from '@/localization/resources/sq';
import { canEnterWorkspace, deferredFeatures, DEFERRED_CONTRACT_AREAS, workspaceById } from '@/navigation/workspace-catalog';
import { isResumablePath } from '@/navigation/route-targets';

import { ambulancePerspectives, ambulanceScreens, eligibleDuties, ownCrewRole } from '../ambulance/ambulance-access';
import {
  AMBULANCE_A_OPERATIONS,
  CHECK_RESULTS,
  CREW_DUTIES,
  OPERATIONAL_ROLES,
  RECORD_STATES,
  RECOVERY_DISPOSITIONS,
  SHIFT_STATES,
  VEHICLE_AVAILABILITIES,
  VEHICLE_EVENT_TYPES,
  isAmbulanceCode,
  isAmbulanceLabel,
  toCrewMember,
  toPersonnel,
  toRecovery,
  toShift,
  toVehicle,
  type AmbulanceRecovery,
  type AmbulanceShift,
  type AmbulanceVehicle,
  type ChecklistRequirement,
} from '../ambulance/ambulance-contracts';
import { sameAmbulanceAction } from '../ambulance/ambulance-api';
import { AMBULANCE_B_OPERATIONS } from '../ambulance/mission-contracts';
import { inspectionEvidence, recoveryCommands, shiftCommands, shiftLeadContext, shiftLeadNotice, vehicleCommands, EMPTY_DRAFT } from '../ambulance/ambulance-presentation';
import { canonicalJson, emRef } from './em-shared';

const H = '5e700000-0000-4000-8000-0000000000a1';
const U = (n: number) => `5e700000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const AT = '2027-10-31T01:30:00.000Z' as Instant;
const perms = (...codes: string[]) => parseEffectivePermissions(H, { permissions: codes });

const FLEET = ['ambulance.fleet.read', 'ambulance.fleet.manage'];
const AVAILABILITY = ['ambulance.fleet.read', 'ambulance.availability.manage'];
const CREWS = ['ambulance.fleet.read', 'ambulance.crew.manage'];
const SHIFTS = ['ambulance.fleet.read', 'ambulance.shift.manage', 'ambulance.crew.manage'];
const LEAD = ['ambulance.fleet.read', 'ambulance.crew.operate', 'ambulance.equipment.inspect', 'ambulance.readiness.confirm'];
const MEMBER = ['ambulance.fleet.read', 'ambulance.crew.operate', 'ambulance.equipment.inspect'];

const isAmbulancePath = (p: string) => p.startsWith('/api/v1/hospitals/ambulances');
const isMissionPath = (p: string) => /^\/api\/v1\/hospitals\/ambulances\/(missions|support-requests)(\/|$)/.test(p);
const opsWhere = (f: (p: string) => boolean) => (Object.keys(OPERATIONS) as OperationId[]).filter((op) => f(OPERATIONS[op].path)).sort();

const vehicle = (over: Partial<AmbulanceVehicle> = {}): AmbulanceVehicle => ({
  vehicleId: U(1),
  typeId: U(2),
  code: 'AMB-01',
  label: 'Synthetic unit',
  createdAt: AT,
  retiredAt: null,
  availability: 'OFF_DUTY',
  version: 3,
  currentShiftId: null,
  currentMissionId: null,
  ...over,
});
const shift = (over: Partial<AmbulanceShift> = {}): AmbulanceShift => ({ shiftId: U(3), vehicleId: U(1), crewId: U(4), openedAt: AT, closedAt: null, timeZone: 'Europe/Tirane', vehicleVersion: 3, ...over });
const recovery = (over: Partial<AmbulanceRecovery> = {}): AmbulanceRecovery => ({
  shiftId: U(3),
  vehicleId: U(1),
  version: 5,
  recoveryRequired: false,
  readyForConfirmation: false,
  previousRecovery: null,
  inspection: null,
  ...over,
});

describe('operation inventory (verified INT-01 snapshot)', () => {
  // P16.07-B replacement of "P16.07-A maps the 29 ... exactly once" (which also asserted that
  // the workspace held ONLY those 29): A's 29 operations are still mapped exactly once, and the
  // workspace now holds them together with B's 37 (asserted in the next test).
  it('P16.07-A maps the 29 fleet, crew, shift, readiness and recovery operations exactly once', () => {
    const a = opsWhere((p) => isAmbulancePath(p) && !isMissionPath(p));
    expect(a).toHaveLength(29);
    expect(Object.values(AMBULANCE_A_OPERATIONS).sort()).toEqual(a);
    expect(new Set(Object.values(AMBULANCE_A_OPERATIONS)).size).toBe(29);
    const workspace = workspaceById('ambulances').operations;
    for (const op of a) expect(workspace.filter((x) => x === op)).toHaveLength(1);
  });

  // P16.07-B replacement of "the 37 mission ... stay deferred to P16.07-B": the 37 operations are
  // mapped exactly once by B, A + B are disjoint and together the whole /ambulances area, which is
  // exactly the workspace; no deferred area holds an Ambulance operation any more.
  it('P16.07-B maps the 37 mission and support-request operations exactly once; A + B are the whole /ambulances workspace', () => {
    const b = opsWhere(isMissionPath);
    expect(b).toHaveLength(37);
    expect(Object.values(AMBULANCE_B_OPERATIONS).sort()).toEqual(b);
    expect(new Set(Object.values(AMBULANCE_B_OPERATIONS)).size).toBe(37);
    const a = new Set<string>(Object.values(AMBULANCE_A_OPERATIONS));
    expect(Object.values(AMBULANCE_B_OPERATIONS).filter((op) => a.has(op))).toEqual([]);
    expect([...Object.values(AMBULANCE_A_OPERATIONS), ...Object.values(AMBULANCE_B_OPERATIONS)].sort()).toEqual(opsWhere(isAmbulancePath));
    expect([...workspaceById('ambulances').operations].sort()).toEqual(opsWhere(isAmbulancePath));
    expect(opsWhere(isAmbulancePath)).toHaveLength(66);
    expect(DEFERRED_CONTRACT_AREAS.find((x) => x.feature === 'ambulance')).toBeUndefined();
    for (const area of DEFERRED_CONTRACT_AREAS) expect(area.operations.filter((op) => isAmbulancePath(OPERATIONS[op].path))).toEqual([]);
  });

  it('no P16.07-A operation needs a mission code (the A and B permission sets are disjoint)', () => {
    const codesOf = (ops: readonly OperationId[]) =>
      new Set(ops.flatMap((op) => {
        const auth = OPERATIONS[op].authorization;
        return auth && auth.boundary === 'permission-protected' ? (auth.requirements as readonly { codes: readonly string[] }[]).flatMap((r) => r.codes) : [];
      }));
    const a = codesOf(Object.values(AMBULANCE_A_OPERATIONS));
    const b = codesOf(opsWhere(isMissionPath));
    expect([...a].filter((c) => b.has(c))).toEqual([]);
  });
});

describe('contract projections fail closed', () => {
  const raw = { ...vehicle() };
  it('accepts a published vehicle and rejects unknown availability, bad code or version', () => {
    expect(toVehicle(raw)).toEqual(vehicle());
    expect(toVehicle({ ...raw, availability: 'READY' })).toBeNull();
    expect(toVehicle({ ...raw, code: 'amb 01' })).toBeNull();
    expect(toVehicle({ ...raw, version: -1 })).toBeNull();
    expect(toVehicle({ ...raw, currentShiftId: 'not-a-uuid' })).toBeNull();
  });
  it('shift, crew member, personnel and recovery projections keep only published fields', () => {
    expect(toShift({ ...shift(), extra: 1 })).toEqual(shift());
    expect(toShift({ ...shift(), vehicleVersion: '3' })).toBeNull();
    const member = { crewId: U(4), membershipId: U(5), staffId: U(6), staffCode: 'DRV-01', duty: 'DRIVER', lead: false, eligible: true, joinedAt: AT, endedAt: null };
    expect(toCrewMember(member)).toEqual(member);
    expect(toCrewMember({ ...member, duty: 'PILOT' })).toBeNull();
    const own = { staffId: U(6), staffCode: 'DRV-01', eligibleDriver: true, eligibleClinician: false, operationalRoles: ['AMBULANCE_DRIVER'], currentCrewId: null, currentShiftId: null };
    expect(toPersonnel(own)).toEqual(own);
    expect(toPersonnel({ ...own, operationalRoles: ['CAPTAIN'] })).toBeNull();
    const r = recovery({ recoveryRequired: true, previousRecovery: { missionId: U(9), disposition: 'NO_TRANSPORT', releasedAt: AT } });
    expect(toRecovery(r)).toEqual(r);
    expect(toRecovery({ ...r, previousRecovery: { missionId: U(9), disposition: 'ABANDONED', releasedAt: AT } })).toBeNull();
  });
  it('codes and labels follow the published patterns', () => {
    expect(isAmbulanceCode('AMB-01')).toBe(true);
    expect(isAmbulanceCode('A'.repeat(33))).toBe(false);
    expect(isAmbulanceCode('-AMB')).toBe(false);
    expect(isAmbulanceLabel('Synthetic unit')).toBe(true);
    expect(isAmbulanceLabel(' padded')).toBe(false);
    expect(isAmbulanceLabel('x'.repeat(121))).toBe(false);
  });
});

describe('perspectives from operation codes (never role names)', () => {
  it.each([
    ['fleet', FLEET, ['fleet']],
    ['availability', AVAILABILITY, ['availability']],
    ['crews', CREWS, ['crews']],
    ['shifts', SHIFTS, ['crews', 'shifts']],
    ['lead', LEAD, ['crewOperator']],
    ['member', MEMBER, ['crewOperator']],
    ['none', [], []],
  ])('%s', (_name, codes, expected) => {
    expect(ambulancePerspectives(perms(...(codes as string[])))).toEqual(expected);
  });

  it('an unrelated professional neither enters the workspace nor sees any screen', () => {
    const p = perms('cleaning.task.read.assigned', 'nursing.assistance.read');
    expect(canEnterWorkspace(p, 'ambulances')).toBe(false);
    expect(Object.values(ambulanceScreens(p)).some(Boolean)).toBe(false);
    expect(canEnterWorkspace(perms(...FLEET), 'ambulances')).toBe(true);
  });

  // P16.07-B replacement of "the partially covered Ambulance entry is planned only for holders of
  // a deferred mission code": the entry is fully covered now, so NO code (fleet, crew or any
  // mission code) lists Ambulance as planned, and every single mission code opens the workspace.
  it('the Ambulance entry is never "planned": every mission code opens the workspace instead', () => {
    const planned = (codes: string[]) => deferredFeatures(perms(...codes)).some((f) => f.id === 'ambulance');
    expect(planned(FLEET)).toBe(false);
    expect(planned(LEAD)).toBe(false);
    const missionCodes = [...new Set(Object.values(AMBULANCE_B_OPERATIONS).flatMap((op) => {
      const auth = OPERATIONS[op].authorization;
      return auth && auth.boundary === 'permission-protected' ? (auth.requirements as readonly { codes: readonly string[] }[]).flatMap((r) => r.codes) : [];
    }))];
    expect(missionCodes.length).toBeGreaterThan(0);
    for (const code of missionCodes) {
      expect(planned([code])).toBe(false);
      expect(planned([...FLEET, code])).toBe(false);
    }
    expect(canEnterWorkspace(perms('ambulance.mission.assign'), 'ambulances')).toBe(true);
  });

  it('the crew role comes from the server membership rows; operational roles are displayed, never evaluated', () => {
    const own = { staffId: U(6), staffCode: 'CLN-01', eligibleDriver: false, eligibleClinician: true, operationalRoles: ['AMBULANCE_DRIVER' as const], currentCrewId: U(4), currentShiftId: null };
    const row = { crewId: U(4), membershipId: U(5), staffId: U(6), staffCode: 'CLN-01', duty: 'CLINICIAN' as const, lead: true, eligible: true, joinedAt: AT, endedAt: null };
    expect(ownCrewRole(own, [row])).toEqual({ duty: 'CLINICIAN', lead: true });
    expect(ownCrewRole(own, [{ ...row, endedAt: AT }])).toBeNull();
    expect(ownCrewRole({ ...own, currentCrewId: null }, [row])).toBeNull();
    expect(eligibleDuties(own)).toEqual(['CLINICIAN']);
  });
});

describe('vehicle, shift and recovery command rules', () => {
  it('maintenance and retirement only while off duty; restriction only for an operating vehicle', () => {
    const all = perms(...FLEET, 'ambulance.availability.manage');
    expect(vehicleCommands(all, vehicle())).toEqual(['enterMaintenance', 'retire']);
    expect(vehicleCommands(all, vehicle({ availability: 'MAINTENANCE' }))).toEqual(['leaveMaintenance']);
    expect(vehicleCommands(all, vehicle({ availability: 'AVAILABLE' }))).toEqual(['restrictUnavailable', 'requireInspection']);
    expect(vehicleCommands(all, vehicle({ availability: 'INSPECTION_REQUIRED' }))).toEqual(['restrictUnavailable']);
    expect(vehicleCommands(all, vehicle({ availability: 'UNAVAILABLE' }))).toEqual(['requireInspection']);
    expect(vehicleCommands(all, vehicle({ retiredAt: AT }))).toEqual([]);
    expect(vehicleCommands(perms(...AVAILABILITY), vehicle())).toEqual([]);
    expect(vehicleCommands(perms('ambulance.fleet.read'), vehicle({ availability: 'AVAILABLE' }))).toEqual([]);
  });

  it('readiness is offered while the server says INSPECTION_REQUIRED; a closed shift offers nothing', () => {
    const lead = perms(...LEAD);
    expect(shiftCommands(lead, shift(), vehicle({ availability: 'INSPECTION_REQUIRED' }), 'lead')).toEqual(['recordInspection', 'confirmReadiness']);
    expect(shiftCommands(lead, shift(), vehicle({ availability: 'AVAILABLE' }), 'lead')).toEqual([]);
    expect(shiftCommands(perms(...MEMBER), shift(), null, 'notLead')).toEqual(['recordInspection']);
    expect(shiftCommands(perms(...SHIFTS), shift(), vehicle({ availability: 'AVAILABLE' }), 'unknown')).toEqual(['complete']);
    expect(shiftCommands(perms(...SHIFTS, ...LEAD), shift({ closedAt: AT }), null, 'lead')).toEqual([]);
  });

  it('recovery commands follow recoveryRequired / readyForConfirmation exactly', () => {
    const lead = perms(...LEAD);
    expect(recoveryCommands(lead, recovery(), 'lead')).toEqual([]);
    expect(recoveryCommands(lead, recovery({ recoveryRequired: true }), 'lead')).toEqual(['recordRecoveryInspection']);
    expect(recoveryCommands(lead, recovery({ recoveryRequired: true, readyForConfirmation: true }), 'lead')).toEqual(['recordRecoveryInspection', 'confirmRecovery']);
    expect(recoveryCommands(perms(...MEMBER), recovery({ recoveryRequired: true, readyForConfirmation: true }), 'lead')).toEqual(['recordRecoveryInspection']);
  });

  // P16.08 (FCM:44, FCM:57, ATH:44, ATH:100): readiness and recovery confirmation are the shift lead's acts.
  it('P16.08: readiness / recovery confirmation only for the shift lead; unknown context is offered with a notice, loading is not', () => {
    const lead = perms(...LEAD);
    const waiting = vehicle({ availability: 'INSPECTION_REQUIRED' });
    const ready = recovery({ recoveryRequired: true, readyForConfirmation: true });
    expect(shiftCommands(lead, shift(), waiting, 'notLead')).toEqual(['recordInspection']);
    expect(shiftCommands(lead, shift(), waiting, 'loading')).toEqual(['recordInspection']);
    expect(shiftCommands(lead, shift(), waiting, 'unknown')).toEqual(['recordInspection', 'confirmReadiness']);
    expect(recoveryCommands(lead, ready, 'notLead')).toEqual(['recordRecoveryInspection']);
    expect(recoveryCommands(lead, ready, 'loading')).toEqual(['recordRecoveryInspection']);
    expect(recoveryCommands(lead, ready, 'unknown')).toEqual(['recordRecoveryInspection', 'confirmRecovery']);
    expect((['lead', 'notLead', 'unknown', 'loading'] as const).map(shiftLeadNotice)).toEqual([false, true, true, false]);
    expect(shiftLeadContext({ role: { duty: 'CLINICIAN', lead: true }, status: 'ready' })).toBe('lead');
    expect(shiftLeadContext({ role: { duty: 'CLINICIAN', lead: false }, status: 'ready' })).toBe('notLead');
    expect(shiftLeadContext({ role: { duty: 'DRIVER' }, status: 'ready' })).toBe('notLead');
    expect(shiftLeadContext({ role: null, status: 'ready' })).toBe('notLead');
    expect(shiftLeadContext({ role: null, status: 'unavailable' })).toBe('unknown');
    expect(shiftLeadContext({ role: null, status: 'loading' })).toBe('loading');
  });

  // P16.08 (FCM:36 "pa rikuperim"): no operational restriction during post-mission recovery.
  it('P16.08: no operational restriction is offered while the vehicle is RECOVERY_REQUIRED', () => {
    const all = perms(...FLEET, 'ambulance.availability.manage');
    expect(vehicleCommands(all, vehicle({ availability: 'RECOVERY_REQUIRED' }))).toEqual([]);
    expect(vehicleCommands(perms(...AVAILABILITY), vehicle({ availability: 'RECOVERY_REQUIRED' }))).toEqual([]);
  });

  it('an inspection draft is complete only with one published result per listed requirement', () => {
    const reqs: ChecklistRequirement[] = [
      { requirementId: U(20), code: 'DEFIB', label: 'Defibrillator', mandatory: true },
      { requirementId: U(21), code: 'SPLINT', label: 'Splint set', mandatory: false },
    ];
    expect(inspectionEvidence(reqs, EMPTY_DRAFT)).toBeNull();
    expect(inspectionEvidence([], EMPTY_DRAFT)).toBeNull();
    expect(inspectionEvidence(reqs, { cleaned: true, restocked: false, results: { [U(20)]: 'PASS' } })).toBeNull();
    // A FAILED or MISSING result is evidence too: the server evaluates readiness.
    expect(inspectionEvidence(reqs, { cleaned: true, restocked: false, results: { [U(20)]: 'FAILED', [U(21)]: 'MISSING' } })).toEqual({
      cleaned: true,
      restocked: false,
      checks: { [U(20)]: 'FAILED', [U(21)]: 'MISSING' },
    });
  });
});

describe('idempotent replay identity', () => {
  it('compares actions by canonical payload (key order does not matter)', () => {
    expect(canonicalJson({ b: 1, a: [{ d: 2, c: 3 }] })).toBe('{"a":[{"c":3,"d":2}],"b":1}');
    expect(sameAmbulanceAction({ kind: 'restriction', vehicleId: U(1), version: 3, state: 'UNAVAILABLE' }, { state: 'UNAVAILABLE', version: 3, vehicleId: U(1), kind: 'restriction' })).toBe(true);
    expect(sameAmbulanceAction({ kind: 'restriction', vehicleId: U(1), version: 3, state: 'UNAVAILABLE' }, { kind: 'restriction', vehicleId: U(1), version: 4, state: 'UNAVAILABLE' })).toBe(false);
    expect(emRef(U(1))).toBe('00000001');
  });
});

describe('resumable paths', () => {
  it('remembers fixed ambulance screens only, never details or query strings', () => {
    expect(isResumablePath('/ambulance')).toBe(true);
    expect(isResumablePath('/ambulance/vehicles')).toBe(true);
    expect(isResumablePath('/ambulance/shifts/activate')).toBe(true);
    expect(isResumablePath(`/ambulance/vehicles/${U(1)}`)).toBe(false);
    expect(isResumablePath(`/ambulance/shifts/${U(3)}`)).toBe(false);
    expect(isResumablePath('/ambulance/vehicles?state=ALL')).toBe(false);
  });
});

describe('em.* localization', () => {
  it('Albanian and English have exactly the same keys, all wired into the bundles', () => {
    expect(Object.keys(emEn).sort()).toEqual(Object.keys(emSq).sort());
    for (const k of Object.keys(emSq)) {
      expect((sq as Record<string, string>)[k]).toBe((emSq as Record<string, string>)[k]);
      expect((en as Record<string, string>)[k]).toBe((emEn as Record<string, string>)[k]);
      expect((emSq as Record<string, string>)[k].trim()).not.toBe('');
      expect((emEn as Record<string, string>)[k].trim()).not.toBe('');
    }
  });

  it('every dynamic key built from a published enum exists', () => {
    const keys = new Set(Object.keys(emSq));
    const dynamic = [
      ...VEHICLE_AVAILABILITIES.map((x) => `em.availability.${x}`),
      ...CHECK_RESULTS.map((x) => `em.check.${x}`),
      ...CREW_DUTIES.map((x) => `em.duty.${x}`),
      ...OPERATIONAL_ROLES.map((x) => `em.opRole.${x}`),
      ...RECOVERY_DISPOSITIONS.map((x) => `em.disposition.${x}`),
      ...VEHICLE_EVENT_TYPES.map((x) => `em.event.${x}`),
      ...RECORD_STATES.map((x) => `em.recordFilter.${x}`),
      ...SHIFT_STATES.map((x) => `em.shiftFilter.${x}`),
      ...['enterMaintenance', 'leaveMaintenance', 'restrictUnavailable', 'requireInspection', 'retire'].flatMap((c) => [`em.cmd.${c}.title`, `em.cmd.${c}.body`]),
      ...['fleet', 'availability', 'crews', 'shifts', 'crewOperator'].map((x) => `em.perspective.${x}`),
    ];
    expect(dynamic.filter((k) => !keys.has(k))).toEqual([]);
  });
});
