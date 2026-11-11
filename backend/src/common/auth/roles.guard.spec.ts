import { describe, expect, it, vi } from 'vitest';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from './roles.guard.js';
import type { UserRole } from './user-role.js';

function createGuard(
  requiredRoles: UserRole[] | undefined,
  role?: unknown,
) {
  const reflector = new Reflector();

  vi.spyOn(reflector, 'getAllAndOverride')
    .mockReturnValue(requiredRoles);

  const guard = new RolesGuard(reflector);

  const context = {
    getHandler: () => function handler() {},
    getClass: () => class TestController {},
    switchToHttp: () => ({
      getRequest: () => ({
        user: role === undefined ? undefined : { role },
      }),
    }),
  } as unknown as ExecutionContext;

  return { guard, context };
}

describe('RolesGuard', () => {
  it('allows an authorized role', () => {
    const { guard, context } = createGuard(
      ['ADMIN', 'DOCTOR'],
      'DOCTOR',
    );

    expect(guard.canActivate(context)).toBe(true);
  });

  it('rejects an unauthorized role', () => {
    const { guard, context } = createGuard(
      ['ADMIN'],
      'CLEANER',
    );

    expect(guard.canActivate(context)).toBe(false);
  });

  it('rejects a user without a role', () => {
    const { guard, context } = createGuard(['ADMIN']);

    expect(guard.canActivate(context)).toBe(false);
  });

  it('rejects an invalid role', () => {
    const { guard, context } = createGuard(
      ['ADMIN'],
      'SUPERADMIN',
    );

    expect(guard.canActivate(context)).toBe(false);
  });

  it('allows access when no roles are required', () => {
    const { guard, context } = createGuard(
      undefined,
    );

    expect(guard.canActivate(context)).toBe(true);
  });
});
