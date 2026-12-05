import { invalidAuthorizationConfiguration } from './authorization-errors.js';
import {
  permissionCodes,
  type PermissionCode,
} from './permission-codes.generated.js';

export type PermissionMode = 'ALL' | 'ANY';
export type PermissionRequirement = Readonly<{
  mode: PermissionMode;
  codes: readonly [PermissionCode, ...PermissionCode[]];
}>;

const knownCodes: ReadonlySet<string> = new Set(permissionCodes);
const PERMISSION_REQUIREMENTS = Symbol('permission-requirements');

function normalizeRequirement(
  mode: unknown,
  codes: unknown,
): PermissionRequirement {
  const candidates: unknown[] = Array.isArray(codes) ? Array.from(codes) : [];
  if (
    (mode !== 'ALL' && mode !== 'ANY') ||
    candidates.length === 0 ||
    !candidates.every(
      (code) => typeof code === 'string' && knownCodes.has(code),
    )
  ) {
    throw invalidAuthorizationConfiguration();
  }
  const [first, ...others] = new Set(candidates as PermissionCode[]);
  return Object.freeze({
    mode,
    codes: Object.freeze([first, ...others] as const),
  });
}

export function validatePermissionRequirements(
  metadata: unknown,
): PermissionRequirement[] {
  if (!Array.isArray(metadata) || metadata.length === 0)
    throw invalidAuthorizationConfiguration();
  return Array.from(metadata, (item: unknown) => {
    if (
      !item ||
      typeof item !== 'object' ||
      !('mode' in item) ||
      !('codes' in item)
    ) {
      throw invalidAuthorizationConfiguration();
    }
    return normalizeRequirement(item.mode, item.codes);
  });
}

function ownRequirements(subject: object): PermissionRequirement[] {
  const value: unknown = Reflect.getOwnMetadata(
    PERMISSION_REQUIREMENTS,
    subject,
  );
  return value === undefined ? [] : validatePermissionRequirements(value);
}

function declarePermissions(
  mode: PermissionMode,
  codes: readonly [PermissionCode, ...PermissionCode[]],
): ClassDecorator & MethodDecorator {
  return (
    target: object,
    _key?: string | symbol,
    descriptor?: PropertyDescriptor,
  ) => {
    const subject = descriptor?.value ?? target;
    // Preserve every declaration, including multiple decorators at the same level.
    Reflect.defineMetadata(
      PERMISSION_REQUIREMENTS,
      [...ownRequirements(subject), normalizeRequirement(mode, codes)],
      subject,
    );
  };
}

export function RequireAllPermissions(
  ...codes: [PermissionCode, ...PermissionCode[]]
) {
  return declarePermissions('ALL', codes);
}

export function RequireAnyPermission(
  ...codes: [PermissionCode, ...PermissionCode[]]
) {
  return declarePermissions('ANY', codes);
}

export function routePermissionRequirements(
  controller: object,
  handler: object,
) {
  const operationRequirements = ownRequirements(handler);
  const requirements = [...operationRequirements];
  for (
    let level = controller;
    typeof level === 'function';
    level = Object.getPrototypeOf(level)
  ) {
    requirements.unshift(...ownRequirements(level));
  }
  return {
    requirements,
    hasMethodRequirements: operationRequirements.length > 0,
  };
}
