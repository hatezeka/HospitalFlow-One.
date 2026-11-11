import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { PermissionsGuard } from './permissions.guard.js';
import { RequirePermissions } from './require-permissions.decorator.js';

@RequirePermissions('cleaning:read')
class CleaningController {
  @RequirePermissions('cleaning:complete')
  completeTask(this: void) {}

  @RequirePermissions('users:manage')
  manageUsers(this: void) {}

  listTasks(this: void) {}
}

describe('RBAC permissions integration', () => {
  const reflector = new Reflector();
  const guard = new PermissionsGuard(reflector);

  function canAccess(
    role: unknown,
    method: keyof CleaningController,
  ): boolean {
    const controller = new CleaningController();

    const context = {
      getHandler: () => controller[method],
      getClass: () => CleaningController,
      switchToHttp: () => ({
        getRequest: () => ({
          user: { role },
        }),
      }),
    } as unknown as ExecutionContext;

    return guard.canActivate(context);
  }

  it('allows CLEANER to complete cleaning tasks', () => {
    expect(canAccess('CLEANER', 'completeTask')).toBe(true);
  });

  it('denies DOCTOR permission to complete tasks', () => {
    expect(canAccess('DOCTOR', 'completeTask')).toBe(false);
  });

  it('allows ADMIN to manage users', () => {
    expect(canAccess('ADMIN', 'manageUsers')).toBe(true);
  });

  it('denies CLEANER permission to manage users', () => {
    expect(canAccess('CLEANER', 'manageUsers')).toBe(false);
  });

  it('allows NURSE to read cleaning tasks', () => {
    expect(canAccess('NURSE', 'listTasks')).toBe(true);
  });

  it('denies invalid roles', () => {
    expect(canAccess('INVALID', 'completeTask')).toBe(false);
  });

  it('denies missing roles', () => {
    expect(canAccess(undefined, 'completeTask')).toBe(false);
  });
});
