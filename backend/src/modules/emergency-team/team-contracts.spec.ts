import { randomUUID } from 'node:crypto';
import {
  arrivalBody,
  availabilityBody,
  configureMemberBody,
  messageQuery,
  preparationResultBody,
  receivingCaseView,
  reserveRoomBody,
  resourcePage,
  sendMessageBody,
  specialistResponseBody,
  teamPage,
} from './team-contracts.js';

describe('P13.01 Emergency Team controlled contracts', () => {
  const id = randomUUID();

  it('defaults to a new reservation and requires an explicit replacement', () => {
    expect(reserveRoomBody.parse({ roomId: id, version: 0 })).toEqual({
      roomId: id,
      version: 0,
      replace: false,
    });
    expect(reserveRoomBody.safeParse({ roomId: id, version: -1 }).success).toBe(
      false,
    );
    expect(
      reserveRoomBody.safeParse({ roomId: id, version: 1, replace: 'true' })
        .success,
    ).toBe(false);
  });

  it('keeps roster responsibilities separate from clinical authority', () => {
    expect(
      configureMemberBody.safeParse({
        action: 'ADD',
        staffId: id,
        duty: 'PHYSICIAN',
        required: true,
      }).success,
    ).toBe(true);
    expect(
      configureMemberBody.safeParse({
        action: 'REMOVE',
        staffId: id,
        duty: 'PHYSICIAN',
      }).success,
    ).toBe(false);
    expect(
      configureMemberBody.safeParse({
        action: 'ADD',
        staffId: id,
        duty: 'DOCTOR',
        required: true,
        licensed: true,
      }).success,
    ).toBe(false);
  });

  it('validates time offsets and rejects an ambiguous availability timestamp', () => {
    expect(
      availabilityBody.parse({ availableUntil: '2026-10-25T02:30:00+02:00' }),
    ).toEqual({ availableUntil: '2026-10-25T00:30:00.000Z' });
    expect(availabilityBody.parse({ availableUntil: null })).toEqual({
      availableUntil: null,
    });
    expect(
      availabilityBody.safeParse({ availableUntil: '2026-10-25T02:30:00' })
        .success,
    ).toBe(false);
  });

  it('bounds collections and structured communication', () => {
    expect(teamPage.safeParse({ limit: '101' }).success).toBe(false);
    expect(resourcePage.safeParse({ kind: 'PATIENT' }).success).toBe(false);
    expect(
      messageQuery.safeParse({ caseId: id, missionId: id, cursor: 'unsigned' })
        .success,
    ).toBe(false);
    expect(
      sendMessageBody.safeParse({
        caseId: id,
        missionId: id,
        missionVersion: 0,
        kind: 'CONTACT_REQUESTED',
        note: 'synthetic',
      }).success,
    ).toBe(false);
  });

  it('keeps preparation, specialist response and arrival transitions distinct', () => {
    expect(
      preparationResultBody.safeParse({ result: 'PASS', version: 1 }).success,
    ).toBe(true);
    expect(
      preparationResultBody.safeParse({
        result: 'PASS',
        version: 1,
        ready: true,
      }).success,
    ).toBe(false);
    expect(
      specialistResponseBody.safeParse({ status: 'ASSIGNED', version: 1 })
        .success,
    ).toBe(false);
    expect(
      arrivalBody.safeParse({
        observation: 'OBSERVED',
        version: 1,
        acceptHandover: true,
      }).success,
    ).toBe(false);
  });

  it('rejects clinical data added to the bounded case projection', () => {
    const offer = {
      incomingId: id,
      hospitalId: id,
      departmentId: id,
      status: 'OFFERED',
      version: 0,
      createdAt: '2026-12-06T12:00:00.000Z',
      acknowledgedAt: null,
      mission: null,
      ready: false,
      teamAssignmentId: null,
      roomReservationId: null,
      latestArrival: null,
    };
    expect(receivingCaseView.safeParse(offer).success).toBe(true);
    expect(
      receivingCaseView.safeParse({ ...offer, patientIdentity: 'synthetic' })
        .success,
    ).toBe(false);
  });
});
