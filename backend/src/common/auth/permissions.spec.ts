import { describe, expect, it } from 'vitest';
import {
  PERMISSIONS,
  ROLE_PERMISSIONS,
  hasPermission,
} from './permissions.js';
import { USER_ROLES } from './user-role.js';

describe('RBAC permissions', () => {
  it('allows ADMIN all permissions', () => {
    for (const permission of PERMISSIONS) {
      expect(hasPermission('ADMIN', permission)).toBe(true);
    }
  });

  it('allows DOCTOR to create and read cleaning requests', () => {
    expect(hasPermission('DOCTOR', 'cleaning:create')).toBe(true);
    expect(hasPermission('DOCTOR', 'cleaning:read')).toBe(true);
  });

  it('allows NURSE to create and read cleaning requests', () => {
    expect(hasPermission('NURSE', 'cleaning:create')).toBe(true);
    expect(hasPermission('NURSE', 'cleaning:read')).toBe(true);
  });

  it('allows CLEANER to claim and complete cleaning tasks', () => {
    expect(hasPermission('CLEANER', 'cleaning:claim')).toBe(true);
    expect(hasPermission('CLEANER', 'cleaning:complete')).toBe(true);
  });

  it('denies CLEANER permission to create requests', () => {
    expect(hasPermission('CLEANER', 'cleaning:create')).toBe(false);
  });

  it('denies DOCTOR permission to manage users', () => {
    expect(hasPermission('DOCTOR', 'users:manage')).toBe(false);
  });

  it('denies NURSE permission to complete cleaning tasks', () => {
    expect(hasPermission('NURSE', 'cleaning:complete')).toBe(false);
  });

  it('denies CLEANER permission to manage users', () => {
    expect(hasPermission('CLEANER', 'users:manage')).toBe(false);
  });

  it('denies PATIENT all existing permissions', () => {
    expect(ROLE_PERMISSIONS.PATIENT).toEqual([]);

    for (const permission of PERMISSIONS) {
      expect(hasPermission('PATIENT', permission)).toBe(false);
    }
  });
  it('defines a permission list for every user role', () => {
    for (const role of USER_ROLES) {
      expect(ROLE_PERMISSIONS[role]).toBeDefined();
    }
  });
});
