import * as z from 'zod';
import { uuidInput } from '../../http/request-fields.js';
import { utcTimestampText } from '../../http/time-fields.js';
import { handoverRevisionView } from '../ambulance-transport/transport-contracts.js';
import { versionBody } from '../workflow/workflow-contracts.js';
import { receivingCaseView } from './team-contracts.js';

export const handoverReview = ['emergency.handover.review'] as const;
export const handoverTransferRead = ['emergency.handover.accept'] as const;
export const handoverAccept = [
  ...handoverTransferRead,
  'emergency.responsibility.transfer',
] as const;

const handoverVersion = handoverRevisionView.shape.handoverVersion;
const reviewReason = z.enum([
  'INFORMATION_INCOMPLETE',
  'EVIDENCE_INCONSISTENT',
  'RECIPIENT_UNAVAILABLE',
]);
const reviewAction = z.enum(['REVIEWED', 'CLARIFICATION_REQUIRED', 'DEFERRED']);

export const acceptHandoverBody = versionBody.extend({ handoverVersion });
export const reviewHandoverBody = z.discriminatedUnion('action', [
  acceptHandoverBody.extend({
    action: z.literal('REVIEWED'),
    reason: z.null().default(null),
  }),
  acceptHandoverBody.extend({
    action: z.enum(['CLARIFICATION_REQUIRED', 'DEFERRED']),
    reason: reviewReason,
  }),
]);

export const handoverSummaryView = acceptHandoverBody.extend({
  incomingId: uuidInput,
  hospitalId: uuidInput,
  senderHospitalId: uuidInput,
  caseId: uuidInput,
  missionId: uuidInput,
  destinationId: uuidInput,
  handoverId: uuidInput,
  submittedAt: utcTimestampText,
  clarificationRequired: z.boolean(),
});

export const handoverReviewView = z.strictObject({
  reviewId: uuidInput,
  handoverVersion,
  incomingVersion: versionBody.shape.version,
  reviewerStaffId: uuidInput,
  action: reviewAction,
  reason: reviewReason.nullable(),
  recordedAt: utcTimestampText,
});

export const receivingRevisionView = handoverRevisionView.extend({
  revisionId: uuidInput,
  senderStaffId: uuidInput,
});

export const handoverEvidenceView = handoverSummaryView.extend({
  effectiveReview: handoverReviewView.nullable(),
  careEvidence: z
    .array(
      z.strictObject({
        kind: z.enum(['ASSESSMENT', 'INTERVENTION']),
        occurredAt: utcTimestampText,
      }),
    )
    .max(40),
  ready: receivingCaseView.shape.ready,
  latestArrival: receivingCaseView.shape.latestArrival,
});

export const receivingTransferView = z.strictObject({
  transferId: uuidInput,
  patientId: uuidInput,
  encounterId: uuidInput,
  transferredAt: utcTimestampText,
});
