/**
 * Runtime validation and projection of the eleven published `/patients/me*`
 * operations (P07 OpenAPI, SHA-256 ad2f634c…). P16.04, MOB-PAT-03..12.
 *
 * Every success body is checked before use; a body that does not match is
 * reported as `invalidResponse` by the API client and never shown. Records
 * are then PROJECTED to the fields this build presents: unknown extra fields
 * from a newer backend are dropped, never displayed.
 *
 * Enumerated values (statuses, encounter type, duty) are accepted as bounded
 * upper-case tokens so that a value added by a newer backend is presented as
 * "unknown" instead of failing the whole screen; presentation maps only the
 * published values (`patient-presentation.ts`). Identifiers, timestamps and
 * counters are strict.
 */
import { isInstant, type Instant } from '@/design-system/components/forms/date-time-values';
import { isBackendUuid } from '@/services/api/contracts';
import type { OperationId } from '@/services/api/generated/openapi.generated';

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isToken = (v: unknown): v is string => typeof v === 'string' && /^[A-Z][A-Z_]{0,39}$/.test(v);
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const isNullableInstant = (v: unknown): v is Instant | null => v === null || isInstant(v);
const isNullableUuid = (v: unknown): v is string | null => v === null || isBackendUuid(v);

/** Published contact field rules (OpenAPI `patient contact`). */
export const TELEPHONE_PATTERN = /^[+][1-9][0-9]{1,14}$/;
export const EMAIL_PATTERN = /^[A-Za-z0-9_+'-]+([.][A-Za-z0-9_+'-]+)*@([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?[.])+[A-Za-z]{2,63}$/;
export const EMAIL_MAX = 254;
export const EMAIL_LOCAL_MAX = 64;
export const TELEPHONE_MAX = 16;
export const CONTACT_VERSION_MAX = 2147483647;
/** Published assistance description rules: nonblank, ≤ 500 characters, no control/surrogate code points. */
export const DESCRIPTION_MAX = 500;

export function isValidTelephone(v: string): boolean {
  return v.length <= TELEPHONE_MAX && TELEPHONE_PATTERN.test(v);
}

export function isValidEmail(v: string): boolean {
  const at = v.indexOf('@');
  return v.length <= EMAIL_MAX && at >= 1 && at <= EMAIL_LOCAL_MAX && EMAIL_PATTERN.test(v);
}

/** Length counted in Unicode code points, as the backend (`Array.from`) does. */
export function descriptionLength(v: string): number {
  return Array.from(v).length;
}

export function isValidDescription(v: string): boolean {
  const n = descriptionLength(v);
  return n >= 1 && n <= DESCRIPTION_MAX && /\S/.test(v) && /^[^\p{Cc}\p{Cs}]+$/u.test(v);
}

// ---------------------------------------------------------------- records

export type PatientProfile = { readonly patientId: string; readonly recordCode: string; readonly identityStatus: 'VERIFIED' };
export type PatientContact = { readonly telephone: string | null; readonly email: string | null; readonly version: number };
export type PatientEncounter = { readonly encounterId: string; readonly type: string; readonly status: string; readonly openedAt: Instant };
export type PatientEncounterHistoryItem = PatientEncounter & {
  readonly activationRecordedAt: Instant | null;
  readonly closedAt: Instant | null;
};
export type PatientLocation = {
  readonly encounterId: string;
  readonly locationId: string;
  readonly roomId: string | null;
  readonly bedId: string | null;
  readonly startedAt: Instant;
};
export type CareTeamAssignment = { readonly assignmentId: string; readonly duty: string; readonly startedAt: Instant };
export type PatientRequest = {
  readonly requestId: string;
  readonly encounterId: string;
  readonly status: string;
  readonly createdAt: Instant;
  readonly updatedAt: Instant;
};
export type AssistanceProgress = PatientRequest & {
  readonly description: string | null;
  readonly tasks: {
    readonly pending: number;
    readonly assigned: number;
    readonly accepted: number;
    readonly inProgress: number;
    readonly pendingVerification: number;
    readonly verified: number;
    readonly completed: number;
    readonly cancelled: number;
  };
  readonly verifications: { readonly pending: number; readonly approved: number; readonly rejected: number; readonly voided: number };
  readonly escalations: { readonly open: number; readonly resolved: number };
};

const TASK_KEYS = ['pending', 'assigned', 'accepted', 'inProgress', 'pendingVerification', 'verified', 'completed', 'cancelled'] as const;
const VERIFICATION_KEYS = ['pending', 'approved', 'rejected', 'voided'] as const;
const ESCALATION_KEYS = ['open', 'resolved'] as const;

function counters<K extends string>(v: unknown, keys: readonly K[]): Record<K, number> | null {
  if (!isObject(v)) return null;
  const out = {} as Record<K, number>;
  for (const k of keys) {
    if (!isCount(v[k])) return null;
    out[k] = v[k] as number;
  }
  return out;
}

export function toProfile(v: unknown): PatientProfile | null {
  if (!isObject(v) || !isBackendUuid(v.patientId) || v.identityStatus !== 'VERIFIED') return null;
  if (typeof v.recordCode !== 'string' || !/^[A-Z0-9][A-Z0-9_-]{0,31}$/.test(v.recordCode)) return null;
  return { patientId: v.patientId, recordCode: v.recordCode, identityStatus: 'VERIFIED' };
}

export function toContact(v: unknown): PatientContact | null {
  if (!isObject(v)) return null;
  const { telephone, email, version } = v;
  if (telephone !== null && (typeof telephone !== 'string' || !isValidTelephone(telephone))) return null;
  if (email !== null && (typeof email !== 'string' || !isValidEmail(email))) return null;
  if (!isCount(version) || version > CONTACT_VERSION_MAX) return null;
  return { telephone, email, version };
}

export function toEncounter(v: unknown): PatientEncounter | null {
  if (!isObject(v) || !isBackendUuid(v.encounterId) || !isToken(v.type) || !isToken(v.status) || !isInstant(v.openedAt)) return null;
  return { encounterId: v.encounterId, type: v.type, status: v.status, openedAt: v.openedAt };
}

export function toHistoryItem(v: unknown): PatientEncounterHistoryItem | null {
  const base = toEncounter(v);
  if (!base || !isObject(v) || !isNullableInstant(v.activationRecordedAt) || !isNullableInstant(v.closedAt)) return null;
  return { ...base, activationRecordedAt: v.activationRecordedAt, closedAt: v.closedAt };
}

export function toLocation(v: unknown): PatientLocation | null {
  if (!isObject(v) || !isBackendUuid(v.encounterId) || !isBackendUuid(v.locationId)) return null;
  if (!isNullableUuid(v.roomId) || !isNullableUuid(v.bedId) || !isInstant(v.startedAt)) return null;
  return { encounterId: v.encounterId, locationId: v.locationId, roomId: v.roomId, bedId: v.bedId, startedAt: v.startedAt };
}

export function toCareTeamAssignment(v: unknown): CareTeamAssignment | null {
  if (!isObject(v) || !isBackendUuid(v.assignmentId) || !isToken(v.duty) || !isInstant(v.startedAt)) return null;
  return { assignmentId: v.assignmentId, duty: v.duty, startedAt: v.startedAt };
}

export function toRequest(v: unknown): PatientRequest | null {
  if (!isObject(v) || !isBackendUuid(v.requestId) || !isBackendUuid(v.encounterId) || !isToken(v.status)) return null;
  if (!isInstant(v.createdAt) || !isInstant(v.updatedAt)) return null;
  return { requestId: v.requestId, encounterId: v.encounterId, status: v.status, createdAt: v.createdAt, updatedAt: v.updatedAt };
}

export function toProgress(v: unknown): AssistanceProgress | null {
  const base = toRequest(v);
  if (!base || !isObject(v)) return null;
  if (v.description !== null && (typeof v.description !== 'string' || !isValidDescription(v.description))) return null;
  const tasks = counters(v.tasks, TASK_KEYS);
  const verifications = counters(v.verifications, VERIFICATION_KEYS);
  const escalations = counters(v.escalations, ESCALATION_KEYS);
  if (!tasks || !verifications || !escalations) return null;
  return { ...base, description: v.description, tasks, verifications, escalations };
}

export function toCreatedRequestId(v: unknown): string | null {
  return isObject(v) && isBackendUuid(v.requestId) ? v.requestId : null;
}

// ---------------------------------------------------------------- envelopes

export type Resource<T> = { readonly data: T; readonly meta: { readonly requestId: string } };
export type Page<T> = {
  readonly data: readonly T[];
  readonly meta: { readonly requestId: string; readonly pagination: { readonly limit: number; readonly hasMore: boolean; readonly nextCursor: string | null } };
};

/** Versioned single-resource envelope whose `data` projects with `project`. */
export function resourceValidator<T>(project: (v: unknown) => T | null) {
  return (body: unknown): body is Resource<T> =>
    isObject(body) && isObject(body.meta) && isBackendUuid(body.meta.requestId) && project(body.data) !== null;
}

/** Versioned paginated envelope; every row must project and the cursor invariant must hold. */
export function pageValidator<T>(project: (v: unknown) => T | null) {
  return (body: unknown): body is Page<T> => {
    if (!isObject(body) || !Array.isArray(body.data) || body.data.length > 100) return false;
    if (!isObject(body.meta) || !isBackendUuid(body.meta.requestId) || !isObject(body.meta.pagination)) return false;
    const { limit, hasMore, nextCursor } = body.meta.pagination;
    if (!isCount(limit) || limit < 1 || limit > 100 || typeof hasMore !== 'boolean') return false;
    if (hasMore ? typeof nextCursor !== 'string' || nextCursor.length < 1 || nextCursor.length > 300 : nextCursor !== null) return false;
    return body.data.every((row) => project(row) !== null);
  };
}

/** Projects rows of a validated page (drops unknown fields). */
export function projectRows<T>(rows: readonly unknown[], project: (v: unknown) => T | null): T[] {
  return rows.map((r) => project(r) as T);
}

/** The eleven published patient self-service operations, by screen concern. */
export const PATIENT_OPERATIONS = {
  profile: 'readOwnPatientProfile',
  contactRead: 'readOwnPatientContact',
  contactUpdate: 'updateOwnPatientContact',
  encounters: 'listOwnPatientEncounters',
  location: 'readOwnPatientEncounterLocation',
  careTeam: 'listOwnPatientEncounterCareTeam',
  history: 'listOwnPatientEncounterHistory',
  requests: 'listOwnPatientRequests',
  requestDetail: 'readOwnPatientRequest',
  progress: 'readOwnPatientAssistanceProgress',
  createAssistance: 'createOwnPatientAssistance',
} as const satisfies Record<string, OperationId>;

export type PatientOperationKey = keyof typeof PATIENT_OPERATIONS;
