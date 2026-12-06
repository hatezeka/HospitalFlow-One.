import * as z from 'zod';
import { boundedInteger, uuidInput } from '../../http/request-fields.js';
import { instantInput, utcTimestampText } from '../../http/time-fields.js';
import {
  ambulancePage,
  ambulanceVersion,
  missionKey,
  missionStatus,
  shiftKey,
} from '../ambulance-management/ambulance-contracts.js';

export const locationPublish = ['ambulance.location.publish'] as const;
export const locationRead = ['ambulance.location.read'] as const;
export const clinicalRead = ['ambulance.clinical.read'] as const;
export const patientRegister = ['ambulance.patient.register'] as const;
export const assessmentRecord = ['ambulance.assessment.record'] as const;
export const interventionRecord = ['ambulance.intervention.record'] as const;
export const destinationManage = ['ambulance.destination.manage'] as const;
export const etaUpdate = ['ambulance.eta.update'] as const;
export const prearrivalSubmit = ['ambulance.prearrival.submit'] as const;
export const handoverSubmit = ['ambulance.handover.submit'] as const;
export const supportRequest = ['ambulance.support.request'] as const;
export const missionComplete = ['ambulance.mission.complete'] as const;

const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);
const accuracyMeters = z.number().gt(0).max(10_000);
const nullableTime = utcTimestampText.nullable();
const nullableId = uuidInput.nullable();
const uncertaintySeconds = boundedInteger(0, 86_400).nullable();
const sceneSource = z.enum(['CREW_REPORT', 'CREW_CONFIRMED']);
const address = z
  .string()
  .min(1)
  .regex(/^(?!\s)(?!.*\p{Cc}).*\S$/u)
  .refine((value) => Array.from(value).length <= 200)
  .meta({ maxLength: 200 });

export const trajectoryQuery = ambulancePage
  .extend({
    from: instantInput,
    to: instantInput,
  })
  .refine(({ from, to }) => {
    const duration = Date.parse(to) - Date.parse(from);
    return duration > 0 && duration <= 86_400_000;
  })
  .describe('Half-open measurement interval of at most 24 hours.');

export const observationBody = z.strictObject({
  latitude,
  longitude,
  accuracyMeters,
  measuredAt: instantInput,
});

export const sceneEvidenceBody = ambulanceVersion
  .extend({
    latitude: latitude.nullable(),
    longitude: longitude.nullable(),
    accuracyMeters: accuracyMeters.nullable(),
    address: address.nullable(),
    source: sceneSource,
  })
  .refine((input) => {
    const coordinates = input.latitude !== null && input.longitude !== null;
    return (
      coordinates ||
      (input.latitude === null &&
        input.longitude === null &&
        input.accuracyMeters === null &&
        input.address !== null)
    );
  })
  .describe(
    'Supply a coordinate pair or an address. Accuracy requires both coordinates.',
  );

export const registerEncounterBody = ambulanceVersion.extend({
  patientId: nullableId.describe(
    'Use null for an explicitly unverified patient.',
  ),
});
export const destinationBody = ambulanceVersion.extend({
  receivingHospitalId: uuidInput,
});
export const arrivalBody = ambulanceVersion.extend({
  destinationSelectionId: uuidInput,
});
export const etaBody = arrivalBody.extend({
  arrivalEstimate: instantInput,
  uncertaintySeconds,
});
export const prearrivalBody = arrivalBody.extend({
  kind: z.enum(['PRE_ARRIVAL', 'NEARBY']),
});
export const clinicalEvidenceBody = ambulanceVersion
  .extend({
    occurredAt: instantInput,
    supersedesId: nullableId,
    retracted: z.boolean(),
  })
  .refine(({ supersedesId, retracted }) => !retracted || supersedesId !== null);

export const supportBody = ambulanceVersion.extend({
  kind: z.enum([
    'AMBULANCE',
    'CLINICAL_PERSONNEL',
    'EQUIPMENT',
    'RECEIVING_COORDINATION',
  ]),
});
export const supportKey = z.strictObject({ supportRequestId: uuidInput });
export const handoverSubmitBody = ambulanceVersion.extend({
  handoverId: uuidInput,
});
const clarificationAnswer = z.enum(['EVIDENCE_REVIEWED', 'UNABLE_TO_CLARIFY']);
const positiveVersion = boundedInteger(1, 2_147_483_647);
export const clarificationBody = z.strictObject({
  handoverVersion: positiveVersion,
  incomingVersion: ambulanceVersion.shape.version,
  answer: clarificationAnswer,
});

export const trajectorySampleView = z.strictObject({
  observationId: uuidInput,
  latitude,
  longitude,
  accuracyMeters,
  measuredAt: utcTimestampText,
  receivedAt: utcTimestampText,
  source: z.literal('CREW_DEVICE'),
});
export const positionView = missionKey.extend({
  position: trajectorySampleView.extend({ stale: z.boolean() }).nullable(),
});
export const sceneView = missionKey.extend({
  scene: z
    .strictObject({
      locationId: uuidInput,
      latitude: latitude.nullable(),
      longitude: longitude.nullable(),
      accuracyMeters: accuracyMeters.nullable(),
      address: z.string().nullable(),
      source: z.enum(['DISPATCH_REPORT', 'CREW_REPORT', 'CREW_CONFIRMED']),
      recordedAt: utcTimestampText,
    })
    .nullable(),
});

export const transportView = missionKey.extend({
  status: missionStatus,
  version: ambulanceVersion.shape.version,
  closedAt: nullableTime,
  custody: z.enum([
    'NONE',
    'ASSOCIATED',
    'IN_AMBULANCE_CUSTODY',
    'TRANSFERRED',
  ]),
  transferredAt: nullableTime,
  openSupportRequests: boundedInteger(0, 4),
  allocation: z
    .strictObject({
      vehicleId: uuidInput,
      shiftId: uuidInput,
      assignedAt: utcTimestampText,
      endedAt: nullableTime,
    })
    .nullable(),
  destination: z
    .strictObject({
      destinationSelectionId: uuidInput,
      receivingHospitalId: uuidInput,
      arrived: z.boolean(),
      etaStatus: z.enum(['CURRENT', 'STALE', 'UNAVAILABLE']),
      arrivalEstimate: nullableTime,
      estimateSource: z.literal('CREW_ESTIMATE').nullable(),
      estimatedAt: nullableTime,
      uncertaintySeconds,
    })
    .nullable(),
});

export const encounterView = missionKey.extend({
  encounter: z
    .strictObject({
      encounterId: uuidInput,
      patientId: uuidInput,
      recordedAt: utcTimestampText,
    })
    .nullable(),
});
export const clinicalEvidenceView = z.strictObject({
  evidenceId: uuidInput,
  encounterId: uuidInput,
  authorStaffId: uuidInput,
  kind: z.enum(['ASSESSMENT', 'INTERVENTION']),
  occurredAt: utcTimestampText,
  recordedAt: utcTimestampText,
  supersedesId: nullableId,
  retracted: z.boolean(),
  effective: z.boolean(),
});

export const handoverView = missionKey.extend({
  handover: z
    .strictObject({
      handoverId: uuidInput,
      destinationSelectionId: uuidInput,
      preparedAt: utcTimestampText,
      submittedAt: nullableTime,
      transferredAt: nullableTime,
      clarificationRequired: z.boolean(),
      receivingRevision: z
        .strictObject({
          handoverVersion: positiveVersion,
          incomingVersion: ambulanceVersion.shape.version,
        })
        .nullable(),
    })
    .nullable(),
});
export const handoverRevisionView = z.strictObject({
  handoverVersion: positiveVersion,
  answer: clarificationAnswer.nullable(),
  recordedAt: utcTimestampText,
});
export const transportEventView = z.strictObject({
  eventId: uuidInput,
  eventType: z.enum([
    'ambulance.mission.at_scene',
    'ambulance.mission.patient_encounter',
    'ambulance.mission.picked_up',
    'ambulance.mission.transporting',
    'ambulance.mission.at_hospital',
    'ambulance.mission.handover_pending',
    'ambulance.mission.no_transport',
    'ambulance.mission.completed',
    'ambulance.destination.selected',
    'ambulance.transport.eta_updated',
    'ambulance.transport.pre_arrival',
    'ambulance.transport.nearby',
    'ambulance.support.requested',
    'ambulance.support.withdrawn',
    'ambulance.handover.prepared',
    'ambulance.handover.submitted',
    'emergency.handover.clarified',
    'emergency.responsibility.transferred',
  ]),
  occurredAt: utcTimestampText,
});
export const recoveryView = shiftKey.extend({
  vehicleId: uuidInput,
  version: ambulanceVersion.shape.version,
  recoveryRequired: z.boolean(),
  readyForConfirmation: z.boolean(),
  previousRecovery: z
    .strictObject({
      missionId: uuidInput,
      disposition: z.enum(['COMPLETED', 'NO_TRANSPORT']),
      releasedAt: utcTimestampText,
    })
    .nullable(),
  inspection: z
    .strictObject({
      inspectionId: uuidInput,
      cleaned: z.boolean(),
      restocked: z.boolean(),
      recordedAt: utcTimestampText,
    })
    .nullable(),
});
