import * as z from 'zod';
import {
  HOSPITAL_NAMESPACE,
  VERSIONED_API_PATH,
} from '../../http/api-routes.js';
import { paginationQuery } from '../../http/pagination.js';
import { uuidInput } from '../../http/request-fields.js';
import { utcTimestampText } from '../../http/time-fields.js';
import { missionStatus } from '../ambulance-management/ambulance-contracts.js';
import { versionBody } from '../workflow/workflow-contracts.js';

export const dispatchPath =
  VERSIONED_API_PATH + '/' + HOSPITAL_NAMESPACE + '/emergency-dispatch';

export const caseCreate = ['emergency.case.create'] as const;
export const caseRead = ['emergency.case.read'] as const;
export const caseManage = ['emergency.case.manage'] as const;
export const caseClose = ['emergency.case.close'] as const;
export const locationVerify = ['emergency.location.verify'] as const;
export const classify = ['emergency.classification.record'] as const;
export const resourceRead = ['emergency.resource.read'] as const;
export const auditRead = ['emergency.audit.read'] as const;
export const missionAssign = [
  'emergency.mission.assign',
  'ambulance.mission.assign',
] as const;
export const missionRead = [
  ...caseRead,
  'ambulance.mission.read.assigned',
] as const;
export const dispatchLocationRead = [
  ...missionRead,
  'ambulance.location.read',
] as const;
export const supportManage = [
  'emergency.support.coordinate',
  'ambulance.mission.assign',
] as const;
export const sharingRead = [...caseRead, 'emergency.sharing.manage'] as const;
export const sharingManage = [
  'emergency.sharing.manage',
  'ambulance.mission.assign',
] as const;
export const sharingRevoke = ['emergency.sharing.manage'] as const;
export const communicate = [
  'emergency.communication',
  'ambulance.mission.read.assigned',
] as const;

const priority = z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']);
const caseStatus = z.enum(['REPORTED', 'COORDINATING', 'CLOSED', 'CANCELLED']);
const outcome = z.enum([
  'COORDINATION_FINISHED',
  'REFERRED_EXTERNALLY',
  'REPORT_WITHDRAWN',
]);
const attestation = z.enum(['UNKNOWN', 'HUMAN_ASSESSMENT_RECORDED']);
const source = z.enum(['UNKNOWN', 'REPORT', 'DISPATCH_VERIFICATION']);
const reference = z.string().regex(/^[A-Z0-9][A-Z0-9_-]{0,31}$/);
const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);
const accuracyMeters = z.int().min(1).max(100_000);
const description = z
  .string()
  .min(1)
  .max(200)
  .regex(/^(?!\s)(?!.*\p{Cc}).*\S$/u);
const audience = z.enum(['DISPATCH', 'CREW']);
const messageKind = z.enum([
  'CONTACT_REQUESTED',
  'STATUS_REQUESTED',
  'COORDINATION_UPDATE',
]);
const nullableTime = utcTimestampText.nullable();
const page = paginationQuery();
const boundedLimit = page.pick({ limit: true });

export const caseKey = z.strictObject({ caseId: uuidInput });
export const caseMissionKey = caseKey.extend({ missionId: uuidInput });
export const grantKey = caseMissionKey.extend({ grantId: uuidInput });
export const messageKey = caseMissionKey.extend({ messageId: uuidInput });
export const dispatchPage = page;
export const casePage = page.extend({
  state: z.enum(['OPEN', 'ALL']).default('OPEN'),
});
export const availableQuery = boundedLimit.extend({
  capabilityId: uuidInput.optional(),
});
export const messagesQuery = boundedLimit.extend({ context: audience });

export const registerCaseBody = z.strictObject({
  reference,
  priority: priority.default('NORMAL'),
  patientIdentity: z.literal('UNKNOWN').default('UNKNOWN'),
});
export const caseCoordinationBody = versionBody.extend({
  priority,
  classifierStaffId: uuidInput.nullable(),
});
export const classificationBody = versionBody.extend({ attestation });
export const locationBody = z.union([
  versionBody.extend({ source: z.literal('UNKNOWN') }),
  versionBody.extend({
    source: source.exclude(['UNKNOWN']),
    latitude,
    longitude,
    accuracyMeters: accuracyMeters.optional(),
    description: description.optional(),
  }),
  versionBody.extend({
    source: source.exclude(['UNKNOWN']),
    description,
  }),
]);

const caseAndMissionVersions = z.strictObject({
  caseVersion: versionBody.shape.version,
  missionVersion: versionBody.shape.version,
});
export const assignBody = z.strictObject({
  caseVersion: versionBody.shape.version,
  reference,
  shiftId: uuidInput,
  capabilityId: uuidInput.optional(),
});
export const linkBody = caseAndMissionVersions.extend({ missionId: uuidInput });
export const reassignBody = caseAndMissionVersions.extend({
  shiftId: uuidInput,
  capabilityId: uuidInput.optional(),
});
export const cancelBody = caseAndMissionVersions.extend({
  reason: z.enum(['DISPATCH_WITHDRAWN', 'RESOURCE_UNAVAILABLE']),
});
export const supportBody = caseAndMissionVersions.extend({
  kind: z.enum([
    'AMBULANCE',
    'CLINICAL_PERSONNEL',
    'EQUIPMENT',
    'RECEIVING_COORDINATION',
  ]),
  resolve: z.boolean(),
});
export const offerBody = caseAndMissionVersions.extend({
  destinationId: uuidInput,
});
export const closeBody = versionBody.extend({ outcome });
export const messageBody = versionBody.extend({
  context: audience,
  kind: messageKind,
});

export const caseView = caseKey.extend({
  reference,
  status: caseStatus,
  priority,
  version: z.int().nonnegative(),
  classifierStaffId: uuidInput.nullable(),
  classification: z
    .strictObject({
      revision: z.int().positive(),
      attestation,
      recordedAt: utcTimestampText,
    })
    .nullable(),
  outcome: outcome.nullable(),
  createdAt: utcTimestampText,
  updatedAt: utcTimestampText,
  closedAt: nullableTime,
});
export const locationView = z.strictObject({
  locationId: uuidInput,
  revision: z.int().nonnegative(),
  source,
  latitude: latitude.nullable(),
  longitude: longitude.nullable(),
  accuracyMeters: accuracyMeters.nullable(),
  description: description.nullable(),
  recordedAt: utcTimestampText,
});
export const dispatchMissionView = z.strictObject({
  missionId: uuidInput,
  version: z.int().nonnegative(),
  status: missionStatus,
  linkedAt: utcTimestampText,
  locationId: uuidInput,
  patientIdentity: z.enum(['UNKNOWN', 'TEMPORARY', 'VERIFIED']),
  destinationId: uuidInput.nullable(),
  grantId: uuidInput.nullable(),
  openSupport: z.int().nonnegative(),
  activeAllocation: z
    .strictObject({
      vehicleId: uuidInput,
      shiftId: uuidInput,
      crewId: uuidInput,
    })
    .nullable(),
});
export const availabilityView = z.strictObject({
  items: z
    .array(
      z.strictObject({
        vehicleId: uuidInput,
        vehicleCode: reference,
        shiftId: uuidInput,
        crewId: uuidInput,
      }),
    )
    .max(100),
});
export const dispatchEventView = z.strictObject({
  eventId: uuidInput,
  eventType: z.string().min(1),
  resourceId: uuidInput,
  occurredAt: utcTimestampText,
});
export const grantView = caseMissionKey.extend({
  destination: z
    .strictObject({
      destinationId: uuidInput,
      receivingHospitalId: uuidInput,
    })
    .nullable(),
  grant: z
    .strictObject({
      grantId: uuidInput,
      status: z.enum([
        'OFFERED',
        'ACKNOWLEDGED',
        'REVOKED',
        'SUPERSEDED',
        'TRANSFERRED',
      ]),
      scope: z.literal('EMERGENCY_COORDINATION_V1'),
      version: z.int().nonnegative(),
      createdAt: utcTimestampText,
      endedAt: nullableTime,
    })
    .nullable(),
});
export const messagesView = z.strictObject({
  items: z
    .array(
      z.strictObject({
        messageId: uuidInput,
        origin: audience,
        audience,
        kind: messageKind,
        recordedAt: utcTimestampText,
        acknowledgedAt: nullableTime,
      }),
    )
    .max(100),
});
