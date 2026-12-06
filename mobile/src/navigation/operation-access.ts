/**
 * Presentation check against a published operation's `x-authorization`
 * (P16.03, MOB-NAV-10/11).
 *
 * Mirrors the backend rule: every requirement must hold; `ALL` needs every
 * code, `ANY` needs at least one. Codes unknown to this build are never
 * granted (they are not in `EffectivePermissions.known`). No role names, no
 * hierarchy, no implication between codes: an administrative code never
 * unlocks a clinical operation. This decides VISIBILITY only; the backend
 * authorizes every request again.
 */
import { isPermissionCode, type EffectivePermissions } from '@/access/permissions';
import { OPERATIONS, type OperationId } from '@/services/api/generated/openapi.generated';

type Requirement = { readonly mode: 'ALL' | 'ANY'; readonly codes: readonly string[] };

export function satisfiesRequirements(permissions: EffectivePermissions | null, requirements: readonly Requirement[]): boolean {
  if (!permissions || requirements.length === 0) return false; // nothing to grant on
  return requirements.every((r) => {
    if (r.codes.length === 0) return false;
    const held = (code: string) => isPermissionCode(code) && permissions.known.has(code);
    return r.mode === 'ALL' ? r.codes.every(held) : r.codes.some(held);
  });
}

/** May the UI offer an entry point to this permission-protected operation? */
export function canPresentOperation(permissions: EffectivePermissions | null, operationId: OperationId): boolean {
  const auth = OPERATIONS[operationId].authorization;
  if (!auth || auth.boundary !== 'permission-protected') return false;
  return satisfiesRequirements(permissions, auth.requirements as readonly Requirement[]);
}
