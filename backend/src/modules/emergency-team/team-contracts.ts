import * as z from 'zod';
import {
  HOSPITAL_NAMESPACE,
  VERSIONED_API_PATH,
} from '../../http/api-routes.js';
import { paginationQuery } from '../../http/pagination.js';
import { uuidInput } from '../../http/request-fields.js';
import { instantInput, utcTimestampText } from '../../http/time-fields.js';
import { missionStatus } from '../ambulance-management/ambulance-contracts.js';
import { versionBody } from '../workflow/workflow-contracts.js';

export const emergencyTeamPath =
  VERSIONED_API_PATH + '/' + HOSPITAL_NAMESPACE + '/emergency-team';

export const configure = ['emergency.resources.configure'] as const;
export const incomingRead = ['emergency.incoming.read'] as const;
export const incomingAcknowledge = ['emergency.incoming.acknowledge'] as const;
export const teamAssign = ['emergency.team.assign'] as const;
export const teamAcknowledge = ['emergency.team.acknowledge'] as const;
export const roomReserve = ['emergency.room.reserve'] as const;
export const confirmReadiness = ['emergency.readiness.confirm'] as const;
export const confirmArrival = ['emergency.arrival.confirm'] as const;
export const specialistManage = ['emergency.specialist.manage'] as const;
export const specialistRespond = ['emergency.specialist.respond'] as const;
export const communicate = ['emergency.communication'] as const;

const code = z.string().regex(/^[A-Z0-9][A-Z0-9_-]{0,31}$/);
const time = utcTimestampText.nullable();
const version = versionBody.shape.version;
const roomType = z.enum([
  'INPATIENT',
  'EXAMINATION',
  'EMERGENCY_TREATMENT',
  'LABORATORY',
  'RADIOLOGY',
  'ADMINISTRATIVE',
  'STORAGE',
  'OTHER',
]);
const duty = z.enum(['COORDINATOR', 'PHYSICIAN', 'NURSE']);
const observation = z.enum(['OBSERVED', 'DISCREPANCY']);
const preparationKind = z.enum(['ROOM', 'EQUIPMENT']);
const preparationResult = z.enum(['PASS', 'FAILED', 'UNAVAILABLE']);
const specialistState = z.enum([
  'REQUESTED',
  'ASSIGNED',
  'ACCEPTED',
  'RESOLVED',
  'CANCELLED',
]);
const messageKind = z.enum([
  'CONTACT_REQUESTED',
  'STATUS_REQUESTED',
  'COORDINATION_UPDATE',
]);
const liveStatus = z.enum(['OFFERED', 'ACKNOWLEDGED']);
const page = paginationQuery();

export const teamPage = page;
export const resourcePage = page.extend({
  kind: z.enum([
    'TEAM',
    'ROOM',
    'PREPARATION',
    'SPECIALIZATION',
    'SPECIALIST_REQUEST',
  ]),
});
export const messageQuery = page
  .pick({ limit: true })
  .extend({ caseId: uuidInput, missionId: uuidInput });

export const incomingPath = z.strictObject({ incomingId: uuidInput });
export const assignmentPath = incomingPath.extend({ assignmentId: uuidInput });
export const teamPath = z.strictObject({ teamId: uuidInput });
export const preparationPath = incomingPath.extend({
  preparationId: uuidInput,
});
export const reportPath = incomingPath.extend({ reportId: uuidInput });
export const specialistPath = incomingPath.extend({ requestId: uuidInput });
export const messagePath = incomingPath.extend({ messageId: uuidInput });

export const configureUnitBody = z.strictObject({
  departmentId: uuidInput,
  roomType: roomType.nullable(),
  specialistRequired: z.boolean(),
});
export const configureTeamBody = z.strictObject({ code });
export const configureMemberBody = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('ADD'),
    staffId: uuidInput,
    duty,
    required: z.boolean(),
  }),
  z.strictObject({ action: z.literal('REMOVE'), staffId: uuidInput }),
]);
export const availabilityBody = z.strictObject({
  availableUntil: instantInput.nullable(),
});
export const offerResponseBody = versionBody.extend({
  decision: z.enum(['ACKNOWLEDGE', 'DECLINE']),
});
export const assignTeamBody = versionBody.extend({ teamId: uuidInput });
export const reserveRoomBody = versionBody.extend({
  roomId: uuidInput,
  replace: z.boolean().default(false),
});
export const releaseBody = versionBody.extend({
  resource: z.enum(['ROOM', 'TEAM', 'BOTH']),
});
export const configurePreparationBody = z.strictObject({
  code,
  kind: preparationKind,
  mandatory: z.boolean(),
});
export const assignPreparationBody = versionBody.extend({
  definitionId: uuidInput,
  staffId: uuidInput,
});
export const preparationResultBody = versionBody.extend({
  result: preparationResult,
});
export const arrivalBody = versionBody.extend({ observation });
export const alertBody = versionBody.extend({
  action: z.enum(['RECEIVE', 'ACKNOWLEDGE']),
});
export const requestSpecialistBody = versionBody.extend({
  specializationId: uuidInput,
});
export const assignSpecialistBody = versionBody.extend({ staffId: uuidInput });
export const specialistResponseBody = versionBody.extend({
  status: z.enum(['ACCEPTED', 'RESOLVED']),
});
export const sendMessageBody = z.strictObject({
  caseId: uuidInput,
  missionId: uuidInput,
  missionVersion: version,
  kind: messageKind,
});

export const incomingView = incomingPath.extend({
  hospitalId: uuidInput,
  departmentId: uuidInput,
  status: liveStatus,
  version,
  createdAt: utcTimestampText,
  acknowledgedAt: time,
});
const observedArrival = z.strictObject({
  observationId: uuidInput,
  observation,
  observedAt: utcTimestampText,
  staffId: uuidInput,
  declaredPhase: missionStatus,
  readyAtObservation: z.boolean(),
});
export const receivingCaseView = incomingView.extend({
  mission: z
    .strictObject({
      caseId: uuidInput,
      missionId: uuidInput,
      destinationId: uuidInput,
      senderHospitalId: uuidInput,
      phase: missionStatus,
      version,
      sharingScope: z.literal('EMERGENCY_COORDINATION_V1'),
    })
    .nullable(),
  teamAssignmentId: uuidInput.nullable(),
  roomReservationId: uuidInput.nullable(),
  ready: z.boolean(),
  latestArrival: observedArrival.nullable(),
});
export const trackingView = z.strictObject({
  position: z
    .strictObject({
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
      accuracyMeters: z.number().positive(),
      source: z.string().min(1),
      measuredAt: utcTimestampText,
      stale: z.boolean(),
    })
    .nullable(),
  eta: z
    .strictObject({
      estimatedArrival: utcTimestampText,
      source: z.string().min(1),
      uncertaintySeconds: z.int().nonnegative().nullable(),
    })
    .nullable(),
});
export const personnelView = z.strictObject({
  staffId: uuidInput,
  availableUntil: utcTimestampText,
  assigned: z.boolean(),
  emergencyDoctor: z.boolean(),
  emergencyNurse: z.boolean(),
});
export const resourceView = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('TEAM'),
    resourceId: uuidInput,
    code,
    reserved: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal('ROOM'),
    resourceId: uuidInput,
    code,
    reserved: z.boolean(),
    occupied: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal('PREPARATION'),
    resourceId: uuidInput,
    code,
    preparationKind,
    mandatory: z.boolean(),
    evidence: z
      .strictObject({
        preparationId: uuidInput,
        assignedStaffId: uuidInput,
        result: preparationResult.nullable(),
        recordedAt: time,
      })
      .nullable(),
  }),
  z.strictObject({
    kind: z.literal('SPECIALIZATION'),
    resourceId: uuidInput,
    code,
  }),
  z.strictObject({
    kind: z.literal('SPECIALIST_REQUEST'),
    resourceId: uuidInput,
    specializationId: uuidInput,
    assignedStaffId: uuidInput.nullable(),
    status: specialistState,
    version,
  }),
]);
export const assignmentView = z.strictObject({
  assignmentId: uuidInput,
  teamId: uuidInput,
  assignedByStaffId: uuidInput,
  createdAt: utcTimestampText,
  releasedAt: time,
});
export const memberView = z.strictObject({
  memberId: uuidInput,
  staffId: uuidInput,
  duty,
  required: z.boolean(),
  acknowledgedAt: time,
  releasedAt: time,
});
export const reservationView = z.strictObject({
  reservationId: uuidInput,
  roomId: uuidInput,
  reservedByStaffId: uuidInput,
  createdAt: utcTimestampText,
  releasedAt: time,
});
export const historyView = z.strictObject({
  eventId: uuidInput,
  resourceId: uuidInput,
  eventType: z.string().min(1),
  occurredAt: utcTimestampText,
});
export const alertsView = z.strictObject({
  items: z
    .array(
      z.strictObject({
        reportId: uuidInput,
        kind: z.enum(['PRE_ARRIVAL', 'NEARBY']),
        recordedAt: utcTimestampText,
        receivedAt: time,
        acknowledgedAt: time,
      }),
    )
    .max(2),
});
const messageAudience = z.enum(['DISPATCH', 'CREW', 'RECEIVING']);
export const messagesView = z.strictObject({
  items: z
    .array(
      z.strictObject({
        messageId: uuidInput,
        kind: messageKind,
        origin: messageAudience,
        audience: messageAudience,
        recordedAt: utcTimestampText,
        acknowledgedAt: time,
      }),
    )
    .max(100),
});
