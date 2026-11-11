import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { PERMISSIONS_KEY } from './permissions.guard.js';
import { RequirePermissions } from './require-permissions.decorator.js';

describe('RequirePermissions decorator', () => {
  const reflector = new Reflector();

  it('registers one required permission', () => {
    class TestController {
      @RequirePermissions('cleaning:read')
      getRequests(this: void) {}
    }

    const permissions = reflector.get(
      PERMISSIONS_KEY,
      TestController.prototype.getRequests,
    );

    expect(permissions).toEqual(['cleaning:read']);
  });

  it('registers multiple required permissions', () => {
    class TestController {
      @RequirePermissions('cleaning:read', 'cleaning:complete')
      completeTask(this: void) {}
    }

    const permissions = reflector.get(
      PERMISSIONS_KEY,
      TestController.prototype.completeTask,
    );

    expect(permissions).toEqual([
      'cleaning:read',
      'cleaning:complete',
    ]);
  });

  it('supports class-level permissions', () => {
    @RequirePermissions('users:manage')
    class AdminController {}

    const permissions = reflector.get(
      PERMISSIONS_KEY,
      AdminController,
    );

    expect(permissions).toEqual(['users:manage']);
  });

  it('does not add permissions to undecorated methods', () => {
    class PublicController {
      getStatus(this: void) {}
    }

    const permissions = reflector.get(
      PERMISSIONS_KEY,
      PublicController.prototype.getStatus,
    );

    expect(permissions).toBeUndefined();
  });
});
