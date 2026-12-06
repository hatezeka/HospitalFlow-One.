import * as z from 'zod';
import {
  HOSPITAL_NAMESPACE,
  VERSIONED_API_PATH,
} from '../../http/api-routes.js';
import { paginationQuery } from '../../http/pagination.js';
import { uuidInput } from '../../http/request-fields.js';
import { utcTimestampText } from '../../http/time-fields.js';
import { versionBody } from '../workflow/workflow-contracts.js';

export const ambulancePath =
  VERSIONED_API_PATH + '/' + HOSPITAL_NAMESPACE + '/ambulances';

export const fleetRead = ['ambulance.fleet.read'] as const;
export const fleetManage = ['ambulance.fleet.manage'] as const;
export const crewManage = ['ambulance.crew.manage'] as const;
export const crewOperate = ['ambulance.crew.operate'] as const;
export const crewRead = [...crewManage, ...crewOperate] as const;
export const shiftManage = ['ambulance.shift.manage'] as const;
export const equipmentInspect = ['ambulance.equipment.inspect'] as const;
export const readinessConfirm = ['ambulance.readiness.confirm'] as const;
export const availabilityManage = ['ambulance.availability.manage'] as const;
export const missionAssign = ['ambulance.mission.assign'] as const;
export const missionRead = [
  'ambulance.mission.read.assigned',
  'ambulance.history.read',
] as const;
export const missionHistory = ['ambulance.history.read'] as const;
export const missionRespond = ['ambulance.mission.respond'] as const;
export const missionExecute = ['ambulance.mission.execute'] as const;

export const typeKey = z.strictObject({ typeId: uuidInput });
export const vehicleKey = z.strictObject({ vehicleId: uuidInput });
export const crewKey = z.strictObject({ crewId: uuidInput });
export const shiftKey = z.strictObject({ shiftId: uuidInput });
export const missionKey = z.strictObject({ missionId: uuidInput });
export const inspectionKey = shiftKey.extend({ inspectionId: uuidInput });

const code = z.string().regex(/^[A-Z0-9][A-Z0-9_-]{0,31}$/);
const storedLabel = z
  .string()
  .min(1)
  .refine((value) => Array.from(value).length <= 120)
  .meta({ maxLength: 120 });
const label = storedLabel
  .regex(/^(?!\s)(?!.*\p{Cc}).*\S$/u)
  .meta({ maxLength: 120 });
const duty = z.enum(['DRIVER', 'CLINICIAN']);
const checkResult = z.enum(['PASS', 'FAILED', 'MISSING']);
const availability = z.enum([
  'OFF_DUTY',
  'INSPECTION_REQUIRED',
  'AVAILABLE',
  'RESERVED',
  'ON_MISSION',
  'RECOVERY_REQUIRED',
  'UNAVAILABLE',
  'MAINTENANCE',
]);
export const missionStatus = z.enum([
  'ASSIGNED',
  'ACCEPTED',
  'EN_ROUTE_TO_SCENE',
  'AT_SCENE',
  'PATIENT_ENCOUNTER',
  'PICKED_UP',
  'TRANSPORTING',
  'AT_HOSPITAL',
  'HANDOVER_PENDING',
  'DECLINED',
  'CANCELLED',
  'NO_TRANSPORT',
  'COMPLETED',
]);
const declineReason = z.enum(['CREW_UNAVAILABLE', 'RESOURCE_UNAVAILABLE']);
const cancelReason = z.enum(['DISPATCH_WITHDRAWN', 'RESOURCE_UNAVAILABLE']);
const missionReason = z.enum([
  'CREW_UNAVAILABLE',
  'RESOURCE_UNAVAILABLE',
  'DISPATCH_WITHDRAWN',
  'NO_PATIENT_ASSUMED',
]);
const activeFilter = z.enum(['ACTIVE', 'RETIRED', 'ALL']).default('ACTIVE');
const nullableTime = utcTimestampText.nullable();

export const emptyQuery = z.strictObject({});
export const ambulancePage = paginationQuery();
export const typesPage = ambulancePage.extend({ state: activeFilter });
export const vehiclesPage = typesPage.extend({
  typeId: uuidInput.optional(),
  availability: availability.optional(),
});
export const personnelPage = ambulancePage.extend({ duty: duty.optional() });
export const crewMembersPage = ambulancePage.extend({
  state: z.enum(['CURRENT', 'HISTORY']).default('CURRENT'),
});
export const shiftsPage = ambulancePage.extend({
  state: z.enum(['CURRENT', 'CLOSED', 'ALL']).default('CURRENT'),
  vehicleId: uuidInput.optional(),
  crewId: uuidInput.optional(),
});
export const missionsPage = ambulancePage.extend({
  status: missionStatus.optional(),
  current: z.enum(['true', 'false']).default('false'),
});

export const registerCatalogBody = z.strictObject({ code, label });
export const createRequirementBody = registerCatalogBody.extend({
  mandatory: z.boolean(),
});
export const registerVehicleBody = registerCatalogBody.extend(typeKey.shape);
export const ambulanceVersion = versionBody;
export const maintenanceBody = versionBody.extend({
  state: z.enum(['MAINTENANCE', 'OFF_DUTY']),
});
export const availabilityBody = versionBody.extend({
  state: z.enum(['UNAVAILABLE', 'INSPECTION_REQUIRED']),
});
export const crewMembershipBody = z.union([
  z.strictObject({
    action: z.literal('ASSIGN'),
    staffId: uuidInput,
    duty: z.literal('DRIVER'),
    lead: z.literal(false),
  }),
  z.strictObject({
    action: z.literal('ASSIGN'),
    staffId: uuidInput,
    duty: z.literal('CLINICIAN'),
    lead: z.boolean(),
  }),
  z.strictObject({ action: z.literal('REMOVE'), staffId: uuidInput }),
]);
export const activateShiftBody = versionBody.extend({
  ...vehicleKey.shape,
  ...crewKey.shape,
});
export const inspectionBody = versionBody.extend({
  cleaned: z.boolean().describe('Crew attestation of vehicle cleaning.'),
  restocked: z.boolean().describe('Crew attestation of vehicle restocking.'),
  checks: z.record(uuidInput, checkResult),
});
export const createMissionBody = z.strictObject({
  ...shiftKey.shape,
  reference: code,
});
export const reassignMissionBody = versionBody.extend(shiftKey.shape);
export const declineMissionBody = versionBody.extend({ reason: declineReason });
export const cancelMissionBody = versionBody.extend({ reason: cancelReason });
export const emptyBody = z.strictObject({});

export const ambulanceResult = z.strictObject({ id: uuidInput });
const identityFields = {
  code,
  label: storedLabel,
  createdAt: utcTimestampText,
  retiredAt: nullableTime,
};
export const fleetTypeView = typeKey.extend(identityFields);
export const vehicleView = vehicleKey.extend({
  ...typeKey.shape,
  ...identityFields,
  availability,
  version: versionBody.shape.version,
  currentShiftId: uuidInput.nullable(),
  currentMissionId: uuidInput.nullable(),
});
export const personnelView = z.strictObject({
  staffId: uuidInput,
  staffCode: code,
  eligibleDriver: z.boolean(),
  eligibleClinician: z.boolean(),
  operationalRoles: z
    .array(
      z.enum([
        'AMBULANCE_DRIVER',
        'PARAMEDIC',
        'EMERGENCY_DOCTOR',
        'EMERGENCY_NURSE',
      ]),
    )
    .max(4),
  currentCrewId: uuidInput.nullable(),
  currentShiftId: uuidInput.nullable(),
});
export const crewView = crewKey.extend({
  ...identityFields,
  eligible: z.boolean(),
});
export const crewMemberView = crewKey.extend({
  membershipId: uuidInput,
  staffId: uuidInput,
  staffCode: code,
  duty,
  lead: z.boolean(),
  eligible: z.boolean(),
  joinedAt: utcTimestampText,
  endedAt: nullableTime,
});
export const shiftView = shiftKey.extend({
  ...vehicleKey.shape,
  ...crewKey.shape,
  openedAt: utcTimestampText,
  closedAt: nullableTime,
  timeZone: z.string().min(1).max(64),
  vehicleVersion: versionBody.shape.version.describe(
    'Current version of the allocated vehicle.',
  ),
});
const checklistFields = {
  requirementId: uuidInput,
  code,
  label: storedLabel,
  mandatory: z.boolean(),
};
export const checklistView = z.strictObject(checklistFields);
export const inspectionItemView = checklistView.extend({ result: checkResult });
export const inspectionView = inspectionKey.extend({
  cleaned: z.boolean(),
  restocked: z.boolean(),
  vehicleVersion: versionBody.shape.version,
  recordedAt: utcTimestampText,
});
export const missionView = missionKey.extend({
  reference: code,
  status: missionStatus,
  reason: missionReason.nullable(),
  version: versionBody.shape.version,
  createdAt: utcTimestampText,
  updatedAt: utcTimestampText,
  closedAt: nullableTime,
  assignment: z
    .strictObject({
      assignmentId: uuidInput,
      ...vehicleKey.shape,
      ...shiftKey.shape,
      ...crewKey.shape,
      assignedAt: utcTimestampText,
    })
    .nullable(),
});
export const eventView = z.strictObject({
  eventId: uuidInput,
  eventType: z.enum([
    'ambulance.fleet.vehicle_registered',
    'ambulance.fleet.vehicle_retired',
    'ambulance.vehicle.availability',
    'ambulance.vehicle.readiness_confirmed',
    'ambulance.mission.assigned',
    'ambulance.mission.accepted',
    'ambulance.mission.declined',
    'ambulance.mission.en_route_to_scene',
    'ambulance.mission.cancelled',
  ]),
  occurredAt: utcTimestampText,
});

export const ambulanceReadErrors = [
  'RESOURCE_NOT_FOUND',
  'CURSOR_INVALID',
  'REQUEST_VALIDATION_FAILED',
] as const;
export const ambulanceCommandErrors = [
  'RESOURCE_NOT_FOUND',
  'REQUEST_VALIDATION_FAILED',
  'IDEMPOTENCY_KEY_REQUIRED',
  'IDEMPOTENCY_KEY_INVALID',
  'IDEMPOTENCY_CONFLICT',
  'BUSINESS_STATE_CONFLICT',
  'EXPECTED_VERSION_CONFLICT',
  'DATABASE_TRANSACTION_CONFLICT',
  'TRANSACTION_OUTCOME_UNKNOWN',
] as const;
