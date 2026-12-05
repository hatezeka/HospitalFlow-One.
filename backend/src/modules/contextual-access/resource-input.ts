import { BadRequestException, NotFoundException } from '@nestjs/common';
import { errorBody } from '../../http/application-errors.js';
import { isNonNilUuid } from '../../shared/identifier.js';

export function resourceId(input: unknown): string {
  if (!isNonNilUuid(input)) {
    throw new BadRequestException(errorBody('RESOURCE_ID_INVALID'));
  }
  return input.toLowerCase();
}

export function expectedVersion(input: unknown): number {
  if (
    typeof input !== 'number' ||
    !Number.isInteger(input) ||
    input < 0 ||
    input > 2_147_483_647
  ) {
    throw new BadRequestException(errorBody('RESOURCE_VERSION_INVALID'));
  }
  return input;
}

export function resourceNotFound() {
  return new NotFoundException(errorBody('RESOURCE_NOT_FOUND'));
}

export function requireResource<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw resourceNotFound();
  return value;
}
