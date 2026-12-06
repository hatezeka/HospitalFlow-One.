import { randomUUID } from 'node:crypto';
import {
  createRequestBody,
  createReturnBody,
  requestQuery,
  respondBody,
} from './internal-transport-contracts.js';

const request = {
  patientId: randomUUID(),
  encounterId: randomUUID(),
  expectedLocationId: randomUUID(),
  destinationRoomId: randomUUID(),
  modeId: randomUUID(),
  kind: 'TEMPORARY',
  purpose: 'EXAMINATION',
};

describe('Internal Transport input contracts', () => {
  it('normalizes the explicit offset in an ambiguous DST interval and defaults omitted fields', () => {
    expect(createRequestBody.parse(request)).toMatchObject({
      requestedAt: null,
      destinationBedId: null,
    });
    expect(
      createRequestBody.parse({
        ...request,
        requestedAt: '2026-10-25T02:30:00+02:00',
      }).requestedAt,
    ).toBe('2026-10-25T00:30:00.000Z');
    expect(
      createReturnBody.parse({
        modeId: request.modeId,
        version: 0,
        requestedAt: '2026-10-25T02:30:00+01:00',
      }).requestedAt,
    ).toBe('2026-10-25T01:30:00.000Z');
  });

  it('rejects unspecified time zones, the nil UUID and use of RETURN in the outbound command', () => {
    expect(
      createRequestBody.safeParse({
        ...request,
        requestedAt: '2026-10-25T02:30:00',
      }).success,
    ).toBe(false);
    expect(
      createRequestBody.safeParse({
        ...request,
        patientId: '00000000-0000-0000-0000-000000000000',
      }).success,
    ).toBe(false);
    expect(
      createRequestBody.safeParse({ ...request, purpose: 'RETURN' }).success,
    ).toBe(false);
  });

  it('requires typed expected versions and bounds the current-assignment inbox query', () => {
    expect(
      respondBody.safeParse({ decision: 'DECLINE', version: '1' }).success,
    ).toBe(false);
    expect(
      respondBody.safeParse({ decision: 'DECLINE', version: 2_147_483_648 })
        .success,
    ).toBe(false);
    expect(requestQuery.parse({ view: 'ASSIGNED', limit: '100' })).toEqual({
      view: 'ASSIGNED',
      limit: 100,
    });
    expect(
      requestQuery.safeParse({ view: 'ASSIGNED', limit: '101' }).success,
    ).toBe(false);
    expect(
      requestQuery.safeParse({ patientId: request.patientId }).success,
    ).toBe(false);
  });
});
