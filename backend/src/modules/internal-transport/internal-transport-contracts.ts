import * as z from 'zod';
import {
  HOSPITAL_NAMESPACE,
  VERSIONED_API_PATH,
} from '../../http/api-routes.js';
import { paginationQuery } from '../../http/pagination.js';
import { uuidInput } from '../../http/request-fields.js';
import { instantInput, utcTimestampText } from '../../http/time-fields.js';
import { versionBody } from '../workflow/workflow-contracts.js';

export const internalTransportPath =
  VERSIONED_API_PATH + '/' + HOSPITAL_NAMESPACE + '/internal-transport';

export const create = ['transport.request.create'] as const;
export const reschedule = ['transport.request.reschedule'] as const;
export const returnCreate = ['transport.return.create'] as const;
export const assign = ['transport.task.assign'] as const;
export const respond = ['transport.task.accept'] as const;
export const equipmentReserve = ['transport.equipment.reserve'] as const;
export const evaluate = ['transport.readiness.evaluate'] as const;
export const pickup = ['transport.patient.pickup'] as const;
export const execute = ['transport.task.execute'] as const;
export const arrive = ['transport.destination.arrive'] as const;
export const handoverSubmit = ['transport.handover.submit'] as const;
export const handoverConfirm = ['transport.handover.confirm'] as const;
export const careTransfer = ['transport.care.transfer'] as const;
export const complete = ['transport.task.complete'] as const;
export const cancel = ['transport.request.cancel'] as const;
export const escalate = [
  'transport.escalation.manage',
  'transport.escalation.report',
] as const;
export const resolve = ['transport.escalation.manage'] as const;
export const read = ['transport.request.read'] as const;
export const equipmentRead = ['transport.equipment.read'] as const;
export const modeRead = [
  'transport.mode.manage',
  'transport.request.read',
] as const;
export const history = ['transport.history.read'] as const;

const kind = z.enum(['TEMPORARY', 'PERMANENT']);
const outboundPurpose = z.enum([
  'EXAMINATION',
  'INTERNAL_SERVICE',
  'CARE_RELOCATION',
]);
const mode = z.enum([
  'WALKING_ASSISTANCE',
  'WHEELCHAIR',
  'STRETCHER',
  'BED_TRANSPORT',
]);
const equipmentKind = z.enum(['WHEELCHAIR', 'STRETCHER', 'TRANSPORT_BED']);
const assignmentStatus = z.enum([
  'OFFERED',
  'ACCEPTED',
  'REJECTED',
  'REVOKED',
  'FINISHED',
]);
const requestedAt = instantInput.nullable().default(null);
const version = versionBody.shape.version;
const time = utcTimestampText.nullable();
const id = uuidInput.nullable();

export const requestPath = z.strictObject({ requestId: uuidInput });
export const assignmentPath = requestPath.extend({ assignmentId: uuidInput });
export const escalationPath = requestPath.extend({ escalationId: uuidInput });
export const transportPage = paginationQuery();
export const requestQuery = transportPage.extend({
  view: z.enum(['ALL', 'ASSIGNED']).default('ALL'),
});

export const createRequestBody = z.strictObject({
  patientId: uuidInput,
  encounterId: uuidInput,
  expectedLocationId: uuidInput,
  destinationRoomId: uuidInput,
  destinationBedId: id.default(null),
  modeId: uuidInput,
  kind,
  purpose: outboundPurpose,
  requestedAt,
});
export const rescheduleBody = versionBody.extend({
  destinationRoomId: uuidInput,
  destinationBedId: id.default(null),
  requestedAt,
});
export const createReturnBody = versionBody.extend({
  modeId: uuidInput,
  requestedAt,
});
export const assignBody = versionBody.extend({
  workerStaffId: uuidInput,
  replace: z.boolean(),
});
export const respondBody = versionBody.extend({
  decision: z.enum(['ACCEPT', 'DECLINE']),
});
export const reserveBody = versionBody.extend({ equipmentId: uuidInput });
export const pickupBody = versionBody.extend({ planId: uuidInput });
export const arrivalBody = pickupBody.extend({ roomId: uuidInput });
export const submitHandoverBody = versionBody.extend({
  receivingStaffId: uuidInput,
});
export const confirmHandoverBody = versionBody.extend({
  submissionId: uuidInput,
});
export const applyTransferBody = versionBody.extend({
  expectedLocationId: uuidInput,
});
export const escalateBody = versionBody.extend({
  reason: z.enum(['ASSISTANCE', 'SUPERVISOR', 'BLOCKED', 'REASSIGNMENT']),
});

export const transportResult = z.strictObject({ id: uuidInput });
export const requestView = z.strictObject({
  requestId: uuidInput,
  createdAt: utcTimestampText,
  version,
  planId: uuidInput,
  planRevision: z.int().positive(),
  phase: z.enum([
    'REQUESTED',
    'PICKUP_CONFIRMED',
    'IN_TRANSIT',
    'ARRIVED',
    'HANDOVER_PENDING',
    'HANDED_OVER',
    'COMPLETED',
    'CANCELLED',
  ]),
  kind,
  purpose: z.enum([...outboundPurpose.options, 'RETURN']),
  requestedAt: time,
  priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']),
  taskStatus: z.enum([
    'PENDING',
    'ASSIGNED',
    'ACCEPTED',
    'IN_PROGRESS',
    'PENDING_VERIFICATION',
    'VERIFIED',
    'COMPLETED',
    'CANCELLED',
  ]),
  workerStaffId: id,
  assignmentId: id,
  assignmentStatus: assignmentStatus.nullable(),
  modeId: uuidInput,
  mode,
  equipmentKind: equipmentKind.nullable(),
  pickupRoomId: uuidInput,
  destinationRoomId: uuidInput,
  destinationBedId: id,
  returnOf: id,
  awaitingReturn: z.boolean(),
  custodyActive: z.boolean(),
  originalLocationId: uuidInput,
  appliedLocationId: id,
  handoverSubmissionId: id,
  receivingStaffId: id,
  patientReference: z.string().max(32).nullable(),
  openEscalations: z.int().nonnegative(),
});

export const destinationView = z.strictObject({
  planId: uuidInput,
  planRevision: z.int().positive(),
  roomId: uuidInput,
  bedId: id,
  topologyCurrent: z.boolean(),
  bedOccupied: z.boolean(),
  emergencyReserved: z.boolean(),
  hygienePolicyVersion: version.nullable(),
  lastEvaluation: z
    .strictObject({
      checkId: uuidInput,
      checkedAt: utcTimestampText,
      policyVersion: version.nullable(),
      satisfied: z.boolean(),
    })
    .nullable(),
});

export const destinationReservationView = z.strictObject({
  reservation: z
    .strictObject({
      reservationId: uuidInput,
      planId: uuidInput,
      planRevision: z.int().positive(),
      roomId: uuidInput,
      bedId: uuidInput,
      reservedAt: utcTimestampText,
      endedAt: time,
      endReason: z.enum(['REPLACED', 'CANCELLED', 'CONSUMED']).nullable(),
      legacy: z.boolean(),
    })
    .nullable(),
});

export const workerView = z.strictObject({
  staffId: uuidInput,
  staffCode: z.string().max(32),
  assigned: z.boolean(),
});
export const equipmentView = z.strictObject({
  equipmentId: uuidInput,
  reference: z.string().max(96),
  kind: equipmentKind,
  operationallyAvailable: z.boolean(),
  reserved: z.boolean(),
  version,
});
export const modesView = z.strictObject({
  items: z
    .array(
      z.strictObject({
        modeId: uuidInput,
        code: mode,
        equipmentKind: equipmentKind.nullable(),
        active: z.boolean(),
        version,
      }),
    )
    .max(4),
});
export const eventView = z.strictObject({
  eventId: uuidInput,
  resourceId: uuidInput,
  eventType: z.string().max(48),
  occurredAt: utcTimestampText,
});
export const planView = z.strictObject({
  planId: uuidInput,
  revision: z.int().positive(),
  effective: z.boolean(),
  pickupRoomId: uuidInput,
  destinationRoomId: uuidInput,
  destinationBedId: id,
  requestedAt: time,
  createdAt: utcTimestampText,
});
export const assignmentView = z.strictObject({
  assignmentId: uuidInput,
  staffId: uuidInput,
  status: assignmentStatus,
  createdAt: utcTimestampText,
  endedAt: time,
});
