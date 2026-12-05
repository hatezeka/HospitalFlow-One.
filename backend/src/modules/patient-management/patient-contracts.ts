import * as z from 'zod';
import {
  HOSPITAL_NAMESPACE,
  VERSIONED_API_PATH,
} from '../../http/api-routes.js';
import { paginationQuery } from '../../http/pagination.js';
import { uuidInput } from '../../http/request-fields.js';
import { utcTimestampText } from '../../http/time-fields.js';
import {
  encounterContextPermissions,
  patientContextPermissions,
} from '../contextual-access/care-context.service.js';
import type { OperationPermissions } from '../contextual-access/contextual-operation.service.js';
import { createRequestPermissions } from '../contextual-access/workflow-context.service.js';

const hospitalPath = VERSIONED_API_PATH + '/' + HOSPITAL_NAMESPACE;
export const patientsPath = hospitalPath + '/patients';
export const encountersPath = hospitalPath + '/encounters';

const recordCode = z
  .string()
  .min(1)
  .max(32)
  .regex(/^[A-Z0-9][A-Z0-9_-]{0,31}$/);
const identityStatus = z.enum(['TEMPORARY', 'VERIFIED']);
const openEncounterStatus = z.enum(['REGISTERED', 'ACTIVE']);
const historyStatus = z.enum(['REGISTERED', 'ACTIVE', 'COMPLETED', 'CANCELLED']);
const encounterType = z.enum(['OUTPATIENT', 'INPATIENT', 'EMERGENCY']);
const careTeamKind = z.enum(['PHYSICIAN', 'NURSE']);
const requestStatus = z.enum(['OPEN', 'COMPLETED', 'CANCELLED']);

export const emptyQuery = z.strictObject({});
export const emptyCommand = z.strictObject({}).optional();
export const patientPath = z.strictObject({ patientId: uuidInput });
export const encounterPath = z.strictObject({ encounterId: uuidInput });
export const serviceRequestPath = z.strictObject({ requestId: uuidInput });

export const newPatientBody = z.strictObject({ recordCode });
export const newEncounterBody = z.strictObject({
  encounterCode: recordCode,
  type: encounterType,
});
const locationFields = z.strictObject({
  departmentId: uuidInput.optional(),
  wardId: uuidInput.optional(),
  roomId: uuidInput.optional(),
  bedId: uuidInput.optional(),
});
const locationTarget = ({
  departmentId,
  roomId,
  bedId,
}: z.output<typeof locationFields>) => Boolean(departmentId || roomId || bedId);
const targetRequirement = {
  anyOf: [
    { required: ['departmentId'] },
    { required: ['roomId'] },
    { required: ['bedId'] },
  ],
  description:
    'Specify a department, a room or a bed. PostgreSQL verifies their relationship.',
};
export const assignLocationBody = locationFields
  .refine(locationTarget)
  .meta(targetRequirement);
const expectedLocation = z.strictObject({ expectedLocationId: uuidInput });
export const transferBody = locationFields
  .extend(expectedLocation.shape)
  .refine(locationTarget)
  .meta(targetRequirement);
export const releaseLocationBody = expectedLocation;
export const careTeamBody = z.strictObject({
  staffId: uuidInput,
  kind: careTeamKind,
});
export const assistanceDescription = z
  .string()
  .min(1)
  .regex(/\S/u)
  .regex(/^[^\p{Cc}\p{Cs}]+$/u)
  .refine((description) => Array.from(description).length <= 500)
  .meta({
    maxLength: 500,
    description:
      'Nonblank plain text up to 500 characters, without control characters.',
  });
export const assistanceBody = z.strictObject({
  encounterId: uuidInput,
  description: assistanceDescription.optional(),
});

const scope = z
  .enum(['current', 'history'])
  .default('current')
  .meta({ 'x-wire-default': 'current' });
export const patientPage = paginationQuery().extend({
  recordCode: recordCode.optional(),
  identityStatus: identityStatus.optional(),
});
export const encounterPage = paginationQuery().extend({
  status: openEncounterStatus.optional(),
  type: encounterType.optional(),
});
export const relatedCarePage = paginationQuery().extend({ scope });
export const ownEncounterPage = paginationQuery().extend({
  status: openEncounterStatus.optional(),
});
export const ownEncounterHistoryPage = paginationQuery().extend({
  status: historyStatus.optional(),
});
export const ownCareTeamPage = paginationQuery();
export const ownRequestPage = paginationQuery().extend({
  status: requestStatus.optional(),
});

export const patientIdentity = patientPath;
export const ownPatientView = patientIdentity.extend({
  recordCode,
  identityStatus: z.literal('VERIFIED'),
});
export const patientView = patientIdentity.extend({
  recordCode,
  identityStatus,
  createdAt: utcTimestampText,
});
export const registeredEncounter = encounterPath.extend({
  patientId: uuidInput,
  status: z.literal('REGISTERED'),
});
export const encounterView = encounterPath.extend({
  patientId: uuidInput,
  encounterCode: recordCode,
  type: encounterType,
  status: openEncounterStatus,
  openedAt: utcTimestampText,
  updatedAt: utcTimestampText,
});
export const activatedEncounter = encounterPath.extend({
  status: z.literal('ACTIVE'),
});
export const completedEncounter = encounterPath.extend({
  status: z.literal('COMPLETED'),
});
export const cancelledEncounter = encounterPath.extend({
  status: z.literal('CANCELLED'),
});
export const locationChange = encounterPath.extend({ locationId: uuidInput });
export const releasedLocation = encounterPath.extend({ locationId: z.null() });
export const locationView = locationChange.extend({
  departmentId: uuidInput.nullable(),
  wardId: uuidInput.nullable(),
  roomId: uuidInput.nullable(),
  bedId: uuidInput.nullable(),
  startedAt: utcTimestampText,
  endedAt: utcTimestampText.nullable(),
});
export const careTeamChange = encounterPath.extend(careTeamBody.shape);
export const careTeamView = careTeamChange.extend({
  assignmentId: uuidInput,
  startedAt: utcTimestampText,
  endedAt: utcTimestampText.nullable(),
});
export const ownRequestView = serviceRequestPath.extend({
  encounterId: uuidInput,
  status: requestStatus,
  createdAt: utcTimestampText,
  updatedAt: utcTimestampText,
});

export const ownEncounterView = encounterView.pick({
  encounterId: true,
  type: true,
  status: true,
  openedAt: true,
});
const contactTelephone = z
  .string()
  .max(16)
  .regex(/^[+][1-9][0-9]{1,14}$/)
  .describe('Patient-provided telephone in international +digits form.');
const contactEmail = z
  .string()
  .max(254)
  .regex(/^[A-Za-z0-9_+'-]+([.][A-Za-z0-9_+'-]+)*@([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?[.])+[A-Za-z]{2,63}$/)
  .refine((value) => value.indexOf('@') <= 64)
  .meta({
    allOf: [{ pattern: '^[^@]{1,64}@' }],
    description: 'Patient-provided ASCII contact email. The local part can have up to 64 characters.',
  });
const contactVersion = z.int().min(0).max(2147483647);
export const ownContactView = z.strictObject({
  telephone: contactTelephone.nullable(),
  email: contactEmail.nullable(),
  version: contactVersion.describe('Revision of the contact record. Zero denotes a patient without a stored contact record.'),
});
export const updateOwnContactBody = z.strictObject({
  expectedVersion: contactVersion.describe('Version returned by the last contact read.'),
  telephone: contactTelephone.nullable().optional(),
  email: contactEmail.nullable().optional(),
}).refine(({ telephone, email }) => telephone !== undefined || email !== undefined)
  .meta({
    anyOf: [{ required: ['telephone'] }, { required: ['email'] }],
    description: 'Send at least one contact field. Omit a field to preserve it or send null to clear it.',
  });
export const ownEncounterHistoryView = ownEncounterView.extend({
  status: historyStatus,
  activationRecordedAt: utcTimestampText.nullable().describe('Time recorded in the Care activation audit event, when available.'),
  closedAt: utcTimestampText.nullable().describe('Completion or cancellation time recorded by Care.'),
});

export const ownLocationView = locationView.pick({
  encounterId: true,
  locationId: true,
  roomId: true,
  bedId: true,
  startedAt: true,
});
export const ownCareTeamView = z.strictObject({
  assignmentId: uuidInput,
  duty: careTeamKind,
  startedAt: utcTimestampText,
});

const count = z.int().nonnegative();
export const ownRequestProgressView = ownRequestView.extend({
  description: assistanceDescription.nullable(),
  tasks: z
    .strictObject({
      pending: count,
      assigned: count,
      accepted: count,
      inProgress: count,
      pendingVerification: count,
      verified: count,
      completed: count,
      cancelled: count,
    })
    .describe('Counts of tasks by their current Workflow states.'),
  verifications: z
    .strictObject({
      pending: count,
      approved: count,
      rejected: count,
      voided: count,
    })
    .describe(
      'Counts of recorded verification attempts, including earlier attempts.',
    ),
  escalations: z
    .strictObject({
      open: count,
      resolved: count,
    })
    .describe('Counts of recorded open and resolved Workflow escalations.'),
});

export const registerPatientPermissions = [
  'patient.record.create',
] as const satisfies OperationPermissions;
export const staffPatientReadPermissions = [
  'patient.record.read.assigned',
  ...encounterContextPermissions,
] as const satisfies OperationPermissions;
export const registerEncounterPermissions = [
  'encounter.create',
] as const satisfies OperationPermissions;
export const lifecyclePermissions = [
  'encounter.lifecycle.manage',
] as const satisfies OperationPermissions;
export const locationPermissions = [
  'encounter.location.manage',
] as const satisfies OperationPermissions;
export const careTeamPermissions = [
  'care.team.assignment.manage',
] as const satisfies OperationPermissions;
export const ownContactPermissions = [
  ...patientContextPermissions,
  'patient.contact.manage.self',
] as const satisfies OperationPermissions;
export const ownEncounterHistoryPermissions = [
  ...patientContextPermissions,
  'encounter.history.read.self',
] as const satisfies OperationPermissions;
export const ownRequestCreatePermissions = [
  ...patientContextPermissions,
  ...createRequestPermissions,
] as const satisfies OperationPermissions;
export const ownRequestReadPermissions = [
  ...patientContextPermissions,
  'workflow.request.read.self',
] as const satisfies OperationPermissions;

export const careCommandErrors = [
  'RESOURCE_NOT_FOUND',
  'BUSINESS_STATE_CONFLICT',
  'TRANSACTION_OUTCOME_UNKNOWN',
] as const;
export const locationCommandErrors = [
  ...careCommandErrors,
  'EXPECTED_VERSION_CONFLICT',
] as const;
export const contactCommandErrors = [
  ...careCommandErrors,
  'EXPECTED_VERSION_CONFLICT',
] as const;
export const assistanceErrors = [
  ...careCommandErrors,
  'IDEMPOTENCY_CONFLICT',
] as const;
