import { permissionCodes, type PermissionCode } from './permission-codes.generated';

export type { PermissionCode };

const KNOWN = new Set<string>(permissionCodes);

export function isPermissionCode(value: unknown): value is PermissionCode {
  return typeof value === 'string' && KNOWN.has(value);
}

/**
 * Effective permissions for ONE hospital, as returned by
 * `GET /hospitals/permissions` (`{ permissions: string[] }`).
 *
 * Codes this build does not know are kept apart in `unknown`. They are never
 * granted: a newer backend may add codes whose meaning this UI cannot judge.
 */
export type EffectivePermissions = {
  readonly hospitalId: string;
  readonly known: ReadonlySet<PermissionCode>;
  readonly unknown: readonly string[];
};

export function parseEffectivePermissions(hospitalId: string, raw: unknown): EffectivePermissions {
  const known = new Set<PermissionCode>();
  const unknown: string[] = [];
  const list =
    raw && typeof raw === 'object' && Array.isArray((raw as { permissions?: unknown }).permissions)
      ? ((raw as { permissions: unknown[] }).permissions)
      : [];
  for (const item of list) {
    if (isPermissionCode(item)) known.add(item);
    else if (typeof item === 'string') unknown.push(item);
    // Non-string entries are discarded entirely.
  }
  return { hospitalId, known, unknown };
}

/**
 * A presentation requirement, mirroring the OpenAPI `x-authorization`
 * semantics: every `all` code is required, and at least one `any` code is
 * required when `any` is present.
 */
export type PermissionRequirement = {
  readonly all?: readonly PermissionCode[];
  readonly any?: readonly PermissionCode[];
};

/**
 * Deny by default: an empty requirement, an empty `any` list, or missing
 * permissions all evaluate to `false`. Role names are never consulted, so
 * administrative permissions cannot imply clinical ones.
 */
export function satisfies(
  permissions: EffectivePermissions | null | undefined,
  requirement: PermissionRequirement,
): boolean {
  if (!permissions) return false;
  const all = requirement.all ?? [];
  const any = requirement.any;
  if (all.length === 0 && (any === undefined || any.length === 0)) return false;
  if (any !== undefined && any.length === 0) return false;
  if (!all.every((code) => permissions.known.has(code))) return false;
  if (any !== undefined && !any.some((code) => permissions.known.has(code))) return false;
  return true;
}

/**
 * Data scope encoded in a code: `.self` codes act on the caller's OWN data.
 * Note: own-scope is not the same as "patient". For example
 * `appointment.schedule.manage.self` belongs to professionals. Whether a
 * feature is patient self-service or professional is declared explicitly
 * per feature (see `features/feature-registry.ts`), never inferred.
 */
export type PermissionScope = 'own' | 'hospital';

export function scopeOf(code: PermissionCode): PermissionScope {
  return code.endsWith('.self') ? 'own' : 'hospital';
}

/** Codes of the published catalog whose first segment equals `domain`. */
export function codesInDomain(domain: string): readonly PermissionCode[] {
  return permissionCodes.filter((code) => code.split('.')[0] === domain);
}
