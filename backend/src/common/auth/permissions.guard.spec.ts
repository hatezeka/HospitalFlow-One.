import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import {
  PermissionsGuard,
  PERMISSIONS_KEY,
} from './permissions.guard.js';
import type { Permission } from './permissions.js';

describe('PermissionsGuard', () => {
  function check(
    role: unknown,
    requiredPermissions: Permission[] | undefined,
    includeUser = true,
  ): boolean {
    const reflector = new Reflector();

    const metadata = vi.spyOn(
      reflector,
      'getAllAndOverride',
    );

    metadata.mockReturnValue(requiredPermissions);

    const guard = new PermissionsGuard(reflector);

    const request = includeUser
      ? { user: { role } }
      : {};

    const context = {
      getHandler: () => class TestHandler {},
      getClass: () => class TestController {},
      switchToHttp: () => ({
        getRequest: () => request,
      }),
    } as unknown as ExecutionContext;

    const result = guard.canActivate(context);

    expect(metadata).toHaveBeenCalledWith(
      PERMISSIONS_KEY,
      expect.any(Array),
    );

    return result;
  }

  it('allows ADMIN to manage users', () => {
    expect(check('ADMIN', ['users:manage'])).toBe(true);
  });

  it('allows CLEANER to complete cleaning tasks', () => {
    expect(check('CLEANER', ['cleaning:complete'])).toBe(true);
  });

  it('denies DOCTOR permission to complete cleaning tasks', () => {
    expect(check('DOCTOR', ['cleaning:complete'])).toBe(false);
  });

  it('allows NURSE to create cleaning requests', () => {
    expect(check('NURSE', ['cleaning:create'])).toBe(true);
  });

  it('denies CLEANER permission to manage users', () => {
    expect(check('CLEANER', ['users:manage'])).toBe(false);
  });

  it('denies PATIENT protected permissions', () => {
    expect(check('PATIENT', ['cleaning:read'])).toBe(false);
    expect(check('PATIENT', ['cleaning:create'])).toBe(false);
    expect(check('PATIENT', ['users:manage'])).toBe(false);
  });
  it('denies a missing role', () => {
    expect(check(undefined, ['cleaning:read'])).toBe(false);
  });

  it('denies an invalid role', () => {
    expect(check('SUPERADMIN', ['users:manage'])).toBe(false);
  });

  it('denies a missing user', () => {
    expect(check(undefined, ['cleaning:read'], false)).toBe(false);
  });

  it('allows routes without required permissions', () => {
    expect(check(undefined, undefined, false)).toBe(true);
  });

  it('requires all declared permissions', () => {
    expect(
      check('CLEANER', ['cleaning:read', 'users:manage']),
    ).toBe(false);

    expect(
      check('ADMIN', ['cleaning:read', 'users:manage']),
    ).toBe(true);
  });
});
