import { HttpException } from '@nestjs/common';
import {
  expectedVersion,
  requireResource,
  resourceId,
} from './resource-input.js';

describe('Contextual resource inputs', () => {
  const id = '683e2534-3c16-44f5-a385-d9139c34db40';

  it('normalizes a single UUID without granting access to its resource', () => {
    expect(resourceId(id.toUpperCase())).toBe(id);
  });

  it.each([
    undefined,
    {},
    [id],
    ' ' + id,
    '00000000-0000-0000-0000-000000000000',
    id + ',other',
  ])(
    'rejects a resource identifier that is absent, ambiguous or malformed (%j)',
    (value) => {
      expect(() => resourceId(value)).toThrow(HttpException);
    },
  );

  it('keeps the full non-negative PostgreSQL integer contract for versions', () => {
    expect(expectedVersion(0)).toBe(0);
    expect(expectedVersion(2_147_483_647)).toBe(2_147_483_647);
    for (const candidate of ['1', -1, 1.5, Infinity, 2_147_483_648]) {
      expect(() => expectedVersion(candidate)).toThrow(HttpException);
    }
  });

  it('treats only missing or filtered rows as absent', () => {
    expect(requireResource({ patientId: id })).toEqual({ patientId: id });
    expect(() => requireResource(null)).toThrow(HttpException);
    expect(() => requireResource(undefined)).toThrow(HttpException);
  });
});
