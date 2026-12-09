/**
 * P16.08-A unit checks: projections accept exactly the published shapes and
 * fail closed; presentation offers commands only for the server-returned
 * state and the operation codes; perspectives come from codes; domain
 * boundaries (temporary vs permanent, Care transfer, exclusive destination
 * reservation, canonical equipment, cancellation before vs after pickup,
 * completion obligations as reported) hold; localization covers every
 * value label; the operation mapping document lists exactly the 29
 * operations.
 */
import fs from 'node:fs';
import path from 'node:path';

import { parseEffectivePermissions } from '@/access/permissions';
import { hsEn } from '@/localization/resources/hs.en';
import { hsSq } from '@/localization/resources/hs.sq';
import { workspaceById } from '@/navigation/workspace-catalog';
import { OPERATIONS, type OperationId } from '@/services/api/generated/openapi.generated';
import { IT, IT_CODES } from '@/test-utils/services-backend';

import { canOpenTransportHome, transportPerspectives, transportScreens, TRANSPORT_PERSPECTIVES } from './transport-access';
import { CONSEQUENTIAL_TRANSPORT_ACTIONS, createBody, REVALIDATED_TRANSPORT_ACTIONS, sameTransportAction, type TransportAction } from './transport-api';
import {
  ASSIGNMENT_STATUSES,
  EQUIPMENT_KINDS,
  ESCALATION_REASONS,
  RESERVATION_END_REASONS,
  TASK_STATUSES,
  toAssignment,
  toDestination,
  toEquipment,
  toEvent,
  toModeCatalog,
  toPlan,
  toReservationView,
  toTransportRequest,
  toWorker,
  TRANSPORT_KINDS,
  TRANSPORT_MODES,
  TRANSPORT_OPERATION_IDS,
  TRANSPORT_PHASES,
  TRANSPORT_PRIORITIES,
  TRANSPORT_PURPOSES,
} from './transport-contracts';
import {
  cancelState,
  completionBlockers,
  destinationCommandsOffered,
  detailCommands,
  equipmentCommandsOffered,
  phaseStatus,
  replacesAssignment,
  reservationStatus,
  resolveOffered,
} from './transport-presentation';
import { purposesFor } from './screens/TransportHomeScreens';

const ROOT = path.join(__dirname, '../../..');
const U = (n: string) => `5e710000-0000-4000-8000-${n.padStart(12, '0')}`;
const AT = '2027-05-10T07:00:00.000Z';
const perms = (...codes: string[]) => parseEffectivePermissions(IT.h1, { permissions: codes });
const ALL = perms(...new Set([...IT_CODES.admin, ...IT_CODES.coordinator, ...IT_CODES.worker, ...IT_CODES.clinician]));

const ROW = {
  requestId: U('1'),
  createdAt: AT,
  version: 3,
  planId: U('2'),
  planRevision: 1,
  phase: 'REQUESTED',
  kind: 'TEMPORARY',
  purpose: 'EXAMINATION',
  requestedAt: null,
  priority: 'NORMAL',
  taskStatus: 'PENDING',
  workerStaffId: null,
  assignmentId: null,
  assignmentStatus: null,
  modeId: U('3'),
  mode: 'WHEELCHAIR',
  equipmentKind: 'WHEELCHAIR',
  pickupRoomId: U('4'),
  destinationRoomId: U('5'),
  destinationBedId: null,
  returnOf: null,
  awaitingReturn: false,
  custodyActive: false,
  originalLocationId: U('6'),
  appliedLocationId: null,
  handoverSubmissionId: null,
  receivingStaffId: null,
  patientReference: null,
  openEscalations: 0,
} as const;
const req = (over: Partial<Record<keyof typeof ROW, unknown>> = {}) => toTransportRequest({ ...ROW, ...over })!;

describe('projections fail closed', () => {
  it('accepts exactly the published request shape and drops unknown fields', () => {
    expect(toTransportRequest(ROW)).toEqual(ROW);
    expect(toTransportRequest({ ...ROW, extra: 'x' })).toEqual(ROW);
  });

  it.each([
    ['a missing required field', (() => {
      const { openEscalations: _drop, ...rest } = ROW;
      return rest;
    })()],
    ['a missing nullable field', (() => {
      const { patientReference: _drop, ...rest } = ROW;
      return rest;
    })()],
    ['an unknown phase', { ...ROW, phase: 'LOST' }],
    ['an unknown purpose', { ...ROW, purpose: 'TRANSFER' }],
    ['a zero plan revision', { ...ROW, planRevision: 0 }],
    ['a negative version', { ...ROW, version: -1 }],
    ['a negative escalation count', { ...ROW, openEscalations: -1 }],
    ['a fractional escalation count', { ...ROW, openEscalations: 1.5 }],
    ['a non-UUID request', { ...ROW, requestId: 'r-1' }],
    ['a local-time instant', { ...ROW, createdAt: '2027-05-10T09:00:00' }],
    ['a date-only instant', { ...ROW, createdAt: '2027-05-10' }],
    ['an over-long patient reference', { ...ROW, patientReference: 'X'.repeat(33) }],
    ['a string boolean', { ...ROW, custodyActive: 'false' }],
    ['an unknown equipment kind', { ...ROW, equipmentKind: 'CHAIR' }],
  ])('rejects %s', (_, v) => {
    expect(toTransportRequest(v)).toBeNull();
  });

  it('projects the other published shapes strictly', () => {
    const mode = { modeId: U('3'), code: 'WHEELCHAIR', equipmentKind: 'WHEELCHAIR', active: true, version: 1 };
    expect(toModeCatalog({ items: [mode] })).toEqual({ items: [mode] });
    expect(toModeCatalog({ items: [mode, mode, mode, mode, mode] })).toBeNull();
    expect(toModeCatalog({ items: [{ ...mode, code: 'BOAT' }] })).toBeNull();
    expect(toModeCatalog({ items: [{ ...mode, equipmentKind: undefined }] })).toBeNull();
    const eq = { equipmentId: U('7'), reference: 'WC-001', kind: 'WHEELCHAIR', operationallyAvailable: true, reserved: false, version: 2 };
    expect(toEquipment(eq)).toEqual(eq);
    expect(toEquipment({ ...eq, reference: 'R'.repeat(97) })).toBeNull();
    expect(toEquipment({ ...eq, reserved: null })).toBeNull();
    const dest = { planId: U('2'), planRevision: 1, roomId: U('5'), bedId: null, topologyCurrent: true, bedOccupied: false, emergencyReserved: false, hygienePolicyVersion: null, lastEvaluation: null };
    expect(toDestination(dest)).toEqual(dest);
    expect(toDestination({ ...dest, lastEvaluation: { checkId: U('8'), checkedAt: AT, policyVersion: 3, satisfied: true } })?.lastEvaluation).toEqual({ checkId: U('8'), checkedAt: AT, policyVersion: 3, satisfied: true });
    expect(toDestination({ ...dest, lastEvaluation: { checkId: U('8'), checkedAt: AT, satisfied: true } })).toBeNull();
    expect(toDestination({ ...dest, bedOccupied: undefined })).toBeNull();
    const res = { reservationId: U('9'), planId: U('2'), planRevision: 1, roomId: U('5'), bedId: U('a'), reservedAt: AT, endedAt: null, endReason: null, legacy: false };
    expect(toReservationView({ reservation: null })).toEqual({ reservation: null });
    expect(toReservationView({ reservation: res })).toEqual({ reservation: res });
    expect(toReservationView({ reservation: { ...res, endReason: 'EXPIRED' } })).toBeNull();
    expect(toReservationView({ reservation: { ...res, bedId: null } })).toBeNull();
    expect(toReservationView({})).toBeNull();
    expect(toWorker({ staffId: U('b'), staffCode: 'TRN-A1', assigned: false })).toEqual({ staffId: U('b'), staffCode: 'TRN-A1', assigned: false });
    expect(toWorker({ staffId: U('b'), staffCode: 'X'.repeat(33), assigned: false })).toBeNull();
    expect(toEvent({ eventId: U('c'), resourceId: U('d'), eventType: 'transport.request.created', occurredAt: AT })).not.toBeNull();
    expect(toEvent({ eventId: U('c'), resourceId: U('d'), eventType: 'x'.repeat(49), occurredAt: AT })).toBeNull();
    const plan = { planId: U('2'), revision: 2, effective: true, pickupRoomId: U('4'), destinationRoomId: U('5'), destinationBedId: null, requestedAt: null, createdAt: AT };
    expect(toPlan(plan)).toEqual(plan);
    expect(toPlan({ ...plan, revision: 0 })).toBeNull();
    const a = { assignmentId: U('e'), staffId: U('b'), status: 'OFFERED', createdAt: AT, endedAt: null };
    expect(toAssignment(a)).toEqual(a);
    expect(toAssignment({ ...a, status: 'PAUSED' })).toBeNull();
    expect(toAssignment({ assignmentId: U('e'), staffId: U('b'), status: 'OFFERED', createdAt: AT })).toBeNull();
  });
});

describe('perspectives and screens come from operation codes', () => {
  it('derives the eleven perspectives and fails closed without codes', () => {
    expect(transportPerspectives(ALL)).toEqual([...TRANSPORT_PERSPECTIVES]);
    expect(transportPerspectives(null)).toEqual([]);
    expect(transportPerspectives(perms('encounter.read.assigned'))).toEqual([]);
    expect(canOpenTransportHome(null)).toBe(false);
    expect(Object.values(transportScreens(null)).some(Boolean)).toBe(false);
    // ANY requirement of the mode catalog: the administrator's mode code alone opens it.
    expect(transportScreens(perms('transport.mode.manage'))).toMatchObject({ modes: true, requests: false, create: false });
    // Creation needs the create code AND a mode read.
    expect(transportScreens(perms('transport.request.create')).create).toBe(false);
    expect(transportScreens(perms('transport.request.create', 'transport.request.read')).create).toBe(true);
    // The inbox is the worker's (it offers the response).
    expect(transportScreens(perms(...IT_CODES.worker)).inbox).toBe(true);
    expect(transportScreens(perms(...IT_CODES.clinician)).inbox).toBe(false);
  });
});

describe('commands follow the server-returned state and the codes', () => {
  const COORD = perms(...IT_CODES.coordinator);
  const WORKER = perms(...IT_CODES.worker);
  const CLIN = perms(...IT_CODES.clinician);

  it('offers each movement step only in its phase and to the perspective holding its code', () => {
    expect(detailCommands(WORKER, req({ assignmentStatus: 'OFFERED', assignmentId: U('e'), workerStaffId: U('b'), taskStatus: 'ASSIGNED' }))).toEqual(['respond', 'escalate']);
    expect(detailCommands(CLIN, req({ assignmentStatus: 'OFFERED', assignmentId: U('e') }))).toEqual([]);
    expect(detailCommands(CLIN, req({ assignmentStatus: 'ACCEPTED', assignmentId: U('e') }))).toEqual(['pickup']);
    expect(detailCommands(COORD, req())).toEqual(['cancel', 'escalate']);
    expect(detailCommands(WORKER, req({ phase: 'PICKUP_CONFIRMED' }))).toEqual(['start', 'escalate']);
    expect(detailCommands(WORKER, req({ phase: 'IN_TRANSIT' }))).toEqual(['arrival', 'escalate']);
    expect(detailCommands(WORKER, req({ phase: 'ARRIVED' }))).toEqual(['submitHandover', 'escalate']);
    expect(detailCommands(CLIN, req({ phase: 'HANDOVER_PENDING', handoverSubmissionId: U('f') }))).toEqual(['confirmHandover']);
    expect(detailCommands(CLIN, req({ phase: 'HANDOVER_PENDING' }))).toEqual([]);
    expect(detailCommands(COORD, req({ phase: 'HANDED_OVER' }))).toEqual(['complete', 'escalate']);
    expect(detailCommands(ALL, req({ phase: 'COMPLETED' }))).toEqual([]);
    expect(detailCommands(CLIN, req({ phase: 'COMPLETED', awaitingReturn: true, custodyActive: true }))).toEqual(['createReturn']);
    expect(detailCommands(ALL, req({ phase: 'CANCELLED' }))).toEqual([]);
    expect(detailCommands(null, req({ phase: 'HANDED_OVER' }))).toEqual([]);
  });

  it('temporary vs permanent: the Care transfer is offered only for a handed-over PERMANENT transport not yet applied', () => {
    expect(detailCommands(CLIN, req({ phase: 'HANDED_OVER', kind: 'TEMPORARY' }))).not.toContain('careTransfer');
    expect(detailCommands(CLIN, req({ phase: 'HANDED_OVER', kind: 'PERMANENT', purpose: 'CARE_RELOCATION', destinationBedId: U('a') }))).toContain('careTransfer');
    expect(detailCommands(CLIN, req({ phase: 'HANDED_OVER', kind: 'PERMANENT', purpose: 'CARE_RELOCATION', appliedLocationId: U('9') }))).not.toContain('careTransfer');
    // Handover is not a placement change: no Care transfer before HANDED_OVER.
    for (const phase of ['REQUESTED', 'PICKUP_CONFIRMED', 'IN_TRANSIT', 'ARRIVED', 'HANDOVER_PENDING'] as const)
      expect(detailCommands(ALL, req({ phase, kind: 'PERMANENT', purpose: 'CARE_RELOCATION', handoverSubmissionId: U('f') }))).not.toContain('careTransfer');
    expect(purposesFor('PERMANENT')).toEqual(['CARE_RELOCATION']);
    expect(purposesFor('TEMPORARY')).toEqual(['EXAMINATION', 'INTERNAL_SERVICE']);
    expect(purposesFor(null)).toEqual([]);
  });

  it('completion obligations are the server’s values, never inferred', () => {
    expect(completionBlockers(req({ phase: 'HANDED_OVER' }))).toEqual([]);
    expect(completionBlockers(req({ phase: 'HANDED_OVER', kind: 'PERMANENT', purpose: 'CARE_RELOCATION' }))).toEqual(['careTransfer']);
    expect(completionBlockers(req({ phase: 'HANDED_OVER', kind: 'PERMANENT', purpose: 'CARE_RELOCATION', appliedLocationId: U('9'), openEscalations: 2 }))).toEqual(['escalations']);
    // The custody / awaited-return flags never decide completion on the client.
    expect(completionBlockers(req({ phase: 'HANDED_OVER', custodyActive: true, awaitingReturn: true }))).toEqual([]);
  });

  it('cancellation: before pickup only, and not with an open escalation', () => {
    expect(cancelState(req())).toBe('offered');
    expect(cancelState(req({ openEscalations: 1 }))).toBe('blockedByEscalation');
    for (const phase of ['PICKUP_CONFIRMED', 'IN_TRANSIT', 'ARRIVED', 'HANDOVER_PENDING', 'HANDED_OVER'] as const) expect(cancelState(req({ phase }))).toBe('afterPickup');
    expect(cancelState(req({ phase: 'COMPLETED' }))).toBe('closed');
    expect(cancelState(req({ phase: 'CANCELLED' }))).toBe('closed');
    expect(detailCommands(COORD, req({ openEscalations: 1 }))).not.toContain('cancel');
  });

  it('destination: the exclusive reservation only for a PERMANENT plan with a bed, before pickup', () => {
    expect(destinationCommandsOffered(COORD, req())).toEqual({ evaluate: true, reserve: false, reschedule: true });
    expect(destinationCommandsOffered(COORD, req({ kind: 'PERMANENT', purpose: 'CARE_RELOCATION', destinationBedId: U('a') }))).toEqual({ evaluate: true, reserve: true, reschedule: true });
    expect(destinationCommandsOffered(COORD, req({ kind: 'PERMANENT', purpose: 'CARE_RELOCATION', destinationBedId: U('a'), phase: 'IN_TRANSIT' }))).toEqual({ evaluate: true, reserve: false, reschedule: false });
    expect(destinationCommandsOffered(COORD, req({ phase: 'COMPLETED' }))).toEqual({ evaluate: false, reserve: false, reschedule: false });
    expect(destinationCommandsOffered(CLIN, req({ kind: 'PERMANENT', purpose: 'CARE_RELOCATION', destinationBedId: U('a') }))).toEqual({ evaluate: false, reserve: false, reschedule: false });
  });

  it('equipment: only when the mode needs it, before pickup; replacement and resolution follow the returned state', () => {
    expect(equipmentCommandsOffered(COORD, req())).toEqual({ reserve: true, release: true });
    expect(equipmentCommandsOffered(COORD, req({ mode: 'WALKING_ASSISTANCE', equipmentKind: null }))).toEqual({ reserve: false, release: false });
    expect(equipmentCommandsOffered(COORD, req({ phase: 'PICKUP_CONFIRMED' }))).toEqual({ reserve: false, release: false });
    expect(equipmentCommandsOffered(WORKER, req())).toEqual({ reserve: false, release: false });
    expect(replacesAssignment(req({ assignmentStatus: 'OFFERED' }))).toBe(true);
    expect(replacesAssignment(req({ assignmentStatus: 'ACCEPTED' }))).toBe(true);
    expect(replacesAssignment(req({ assignmentStatus: 'REJECTED' }))).toBe(false);
    expect(replacesAssignment(req())).toBe(false);
    expect(resolveOffered(COORD, req({ openEscalations: 1 }))).toBe(true);
    expect(resolveOffered(COORD, req())).toBe(false);
    expect(resolveOffered(WORKER, req({ openEscalations: 1 }))).toBe(false);
  });
});

describe('the transport API sends exactly the published bodies', () => {
  it('sends the destination bed explicitly (published default null) and every consequential act re-reads first', () => {
    const body = createBody({ patientId: U('1'), encounterId: U('2'), expectedLocationId: U('3'), destinationRoomId: U('4'), destinationBedId: null, modeId: U('5'), kind: 'TEMPORARY', purpose: 'EXAMINATION', requestedAt: null });
    expect(Object.keys(body).sort()).toEqual(['destinationBedId', 'destinationRoomId', 'encounterId', 'expectedLocationId', 'kind', 'modeId', 'patientId', 'purpose', 'requestedAt']);
    expect(body.destinationBedId).toBeNull();
    expect(REVALIDATED_TRANSPORT_ACTIONS).toEqual(CONSEQUENTIAL_TRANSPORT_ACTIONS);
    for (const k of ['pickup', 'careTransfer', 'complete', 'cancel', 'confirmHandover', 'reserveDestination', 'assign'] as const) expect(CONSEQUENTIAL_TRANSPORT_ACTIONS).toContain(k);
    const a: TransportAction = { kind: 'cancel', requestId: U('1'), version: 3 };
    expect(sameTransportAction(a, { kind: 'cancel', requestId: U('1'), version: 3 })).toBe(true);
    expect(sameTransportAction(a, { kind: 'cancel', requestId: U('1'), version: 4 })).toBe(false);
  });
});

describe('presentation: status as text, every value labelled in both languages', () => {
  const t = (k: string) => k;
  it('phase labels are text with a tone (never colour alone)', () => {
    for (const p of TRANSPORT_PHASES) expect(phaseStatus(t as never, p).label).toBe(`it.phase.${p}`);
    expect(reservationStatus(t as never, null, null).label).toBe('it.reservation.active');
    expect(reservationStatus(t as never, 'CONSUMED', AT).label).toBe('it.reservation.ended.CONSUMED');
  });

  it('every published value set and every confirmation has non-empty sq and en texts with the same placeholders', () => {
    const keys = [
      ...TRANSPORT_PHASES.map((x) => `it.phase.${x}`),
      ...TASK_STATUSES.map((x) => `it.task.${x}`),
      ...TRANSPORT_KINDS.map((x) => `it.kind.${x}`),
      ...TRANSPORT_PURPOSES.map((x) => `it.purpose.${x}`),
      ...TRANSPORT_PRIORITIES.map((x) => `it.priority.${x}`),
      ...TRANSPORT_MODES.map((x) => `it.mode.${x}`),
      ...EQUIPMENT_KINDS.map((x) => `it.equipmentKind.${x}`),
      ...ESCALATION_REASONS.map((x) => `it.reason.${x}`),
      ...ASSIGNMENT_STATUSES.map((x) => `it.assignment.status.${x}`),
      ...RESERVATION_END_REASONS.map((x) => `it.reservation.ended.${x}`),
      ...TRANSPORT_PERSPECTIVES.map((x) => `it.perspective.${x}`),
      ...CONSEQUENTIAL_TRANSPORT_ACTIONS.flatMap((x) => [`it.cmd.${x}.title`, `it.cmd.${x}.body`]),
      'it.cmd.decline.title',
      'it.cmd.decline.body',
      'workspace.transport.title',
      'workspace.transport.description',
    ];
    const sq = hsSq as Record<string, string>;
    const en = hsEn as Record<string, string>;
    for (const k of keys) {
      expect({ k, sq: !!sq[k]?.trim(), en: !!en[k]?.trim() }).toEqual({ k, sq: true, en: true });
    }
    expect(Object.keys(hsEn).sort()).toEqual(Object.keys(hsSq).sort());
    const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const k of Object.keys(hsSq)) expect({ k, v: vars(en[k]) }).toEqual({ k, v: vars(sq[k]) });
    // P16.08-B replacement of `k.startsWith('it.') || k.startsWith('workspace.transport.')`: hs.*.ts now
    // also holds the Equipment and Maintenance texts. Not weaker: every key must still start with one
    // of an EXACT allow-list of the implemented P16.08 prefixes (no other area may add keys here), and
    // the transport keys are still asserted above, key by key, with parity and placeholders.
    // P16.08-C replacement of the allow-list ['it.', 'workspace.transport.', 'eq.', 'workspace.equipment.']:
    // the Laboratory texts (`lab.*`, `workspace.laboratory.*`) join hs.*.ts. Not weaker: the list stays an
    // EXACT allow-list (two prefixes added, none removed), and every laboratory key is asserted for
    // parity, non-empty values and placeholders here and in laboratory-units.test.ts.
    // P16.08-D replacement of the allow-list [..., 'lab.', 'workspace.laboratory.']: the Radiology texts
    // (`rad.*`, `workspace.radiology.*`) join hs.*.ts. Not weaker: the list stays an EXACT allow-list (two
    // prefixes added, none removed), and every radiology key is asserted for parity, non-empty values and
    // placeholders here and in radiology-units.test.ts.
    // P16.08-E replacement of the allow-list [..., 'rad.', 'workspace.radiology.']: the Pharmacy texts
    // (`ph.*`, `workspace.pharmacy.*`) join hs.*.ts. Not weaker: the list stays an EXACT allow-list (two
    // prefixes added, none removed), and every pharmacy key is asserted for parity, non-empty values and
    // placeholders here and in pharmacy-units.test.ts.
    // P16.08-F replacement of the allow-list [..., 'ph.', 'workspace.pharmacy.']: the Nutrition texts
    // (`nu.*`, `workspace.nutrition.*`) join hs.*.ts. Not weaker: the list stays an EXACT allow-list (two
    // prefixes added, none removed), and every nutrition key is asserted for parity, non-empty values and
    // placeholders here and in nutrition-ui.test.tsx.
    const HS_PREFIXES = ['it.', 'workspace.transport.', 'eq.', 'workspace.equipment.', 'lab.', 'workspace.laboratory.', 'rad.', 'workspace.radiology.', 'ph.', 'workspace.pharmacy.', 'nu.', 'workspace.nutrition.'];
    for (const k of Object.keys(hsSq)) expect({ k, ok: HS_PREFIXES.some((x) => k.startsWith(x)) }).toEqual({ k, ok: true });
  });
});

describe('the 29 operations: workspace, mapping document, reachability', () => {
  it('the transport operations are exactly the workspace operations', () => {
    expect(TRANSPORT_OPERATION_IDS).toHaveLength(29);
    expect([...TRANSPORT_OPERATION_IDS].sort()).toEqual([...workspaceById('transport').operations].sort());
    for (const id of TRANSPORT_OPERATION_IDS) expect(OPERATIONS[id].path.startsWith('/api/v1/hospitals/internal-transport')).toBe(true);
  });

  it('SCREEN_OPERATION_MAPPING § A lists every Internal Transport operation exactly once (29 rows)', () => {
    const doc = fs.readFileSync(path.join(ROOT, 'docs/p16-08/SCREEN_OPERATION_MAPPING.md'), 'utf8');
    const section = doc.split(/^## /m).find((s) => s.startsWith('A Internal Transport'))!;
    expect(section).toBeDefined();
    const rows = section
      .split(/\r?\n/)
      .map((l) => /^\| `?([a-z][A-Za-z]+)`? \|/.exec(l)?.[1])
      .filter((id): id is string => !!id && id !== 'operationId');
    expect(rows).toHaveLength(29);
    expect(new Set(rows).size).toBe(29);
    expect([...rows].sort()).toEqual([...TRANSPORT_OPERATION_IDS].sort());
    for (const id of rows) expect(OPERATIONS[id as OperationId]).toBeDefined();
  });
});
