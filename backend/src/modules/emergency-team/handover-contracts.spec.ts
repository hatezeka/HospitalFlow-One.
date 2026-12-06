import { randomUUID } from 'node:crypto';
import {
  acceptHandoverBody,
  handoverEvidenceView,
  handoverSummaryView,
  receivingRevisionView,
  receivingTransferView,
  reviewHandoverBody,
} from './handover-contracts.js';

describe('P13.02 controlled handover contracts', () => {
  const key = randomUUID();
  const timestamp = '2026-12-06T12:00:00.000Z';
  const summary = {
    incomingId: key,
    hospitalId: key,
    senderHospitalId: key,
    caseId: key,
    missionId: key,
    destinationId: key,
    handoverId: key,
    submittedAt: timestamp,
    version: 0,
    handoverVersion: 1,
    clarificationRequired: false,
  };
  const version = { version: 0, handoverVersion: 1 };

  it('requires both bounded versions and rejects client identity or readiness assertions', () => {
    expect(acceptHandoverBody.parse(version)).toEqual(version);
    expect(
      acceptHandoverBody.safeParse({ ...version, handoverVersion: 0 }).success,
    ).toBe(false);
    expect(
      acceptHandoverBody.safeParse({ ...version, version: 2_147_483_648 })
        .success,
    ).toBe(false);
    expect(
      acceptHandoverBody.safeParse({ ...version, patientId: key, ready: true })
        .success,
    ).toBe(false);
  });

  it('requires the native structured reason for clarification and deferral', () => {
    expect(
      reviewHandoverBody.parse({ ...version, action: 'REVIEWED' }),
    ).toEqual({ ...version, action: 'REVIEWED', reason: null });
    expect(
      reviewHandoverBody.safeParse({
        ...version,
        action: 'REVIEWED',
        reason: 'RECIPIENT_UNAVAILABLE',
      }).success,
    ).toBe(false);
    expect(
      reviewHandoverBody.safeParse({
        ...version,
        action: 'CLARIFICATION_REQUIRED',
        reason: 'INFORMATION_INCOMPLETE',
      }).success,
    ).toBe(true);
    expect(
      reviewHandoverBody.safeParse({
        ...version,
        action: 'DEFERRED',
        reason: 'RECIPIENT_UNAVAILABLE',
      }).success,
    ).toBe(true);
    expect(
      reviewHandoverBody.safeParse({ ...version, action: 'DEFERRED' }).success,
    ).toBe(false);
    expect(
      reviewHandoverBody.safeParse({
        ...version,
        action: 'CLARIFICATION_REQUIRED',
        reason: 'Synthetic free text',
      }).success,
    ).toBe(false);
  });

  it('projects the inbox without clinical evidence or source identifiers', () => {
    expect(handoverSummaryView.safeParse(summary).success).toBe(true);
    expect(
      handoverSummaryView.safeParse({ ...summary, careEvidence: [] }).success,
    ).toBe(false);
    expect(
      handoverSummaryView.safeParse({ ...summary, sourcePatientId: key })
        .success,
    ).toBe(false);
  });

  it('bounds the effective prehospital evidence and uses UTC timestamps', () => {
    const evidence = { kind: 'ASSESSMENT', occurredAt: timestamp };
    const current = {
      ...summary,
      effectiveReview: null,
      latestArrival: null,
      ready: true,
      careEvidence: [evidence],
    };
    expect(handoverEvidenceView.safeParse(current).success).toBe(true);
    expect(
      handoverEvidenceView.safeParse({
        ...current,
        careEvidence: Array(41).fill(evidence),
      }).success,
    ).toBe(false);
    expect(
      handoverEvidenceView.safeParse({
        ...current,
        careEvidence: [
          { ...evidence, occurredAt: '2026-12-06T13:00:00+01:00' },
        ],
      }).success,
    ).toBe(false);
  });

  it('retains a structured clarification answer and rejects unrelated transfer identity fields', () => {
    expect(
      receivingRevisionView.safeParse({
        revisionId: key,
        senderStaffId: key,
        handoverVersion: 2,
        answer: 'UNABLE_TO_CLARIFY',
        recordedAt: timestamp,
      }).success,
    ).toBe(true);
    const transfer = {
      transferId: key,
      patientId: key,
      encounterId: key,
      transferredAt: timestamp,
    };
    expect(receivingTransferView.safeParse(transfer).success).toBe(true);
    expect(
      receivingTransferView.safeParse({ ...transfer, sourcePatientId: key })
        .success,
    ).toBe(false);
  });
});
