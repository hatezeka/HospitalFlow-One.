import { createContext, useContext, type ReactNode } from 'react';

import { canPresent, UNRESOLVED_ACCESS, type AccessSnapshot } from './access-snapshot';
import type { PermissionRequirement } from './permissions';

const AccessContext = createContext<AccessSnapshot>(UNRESOLVED_ACCESS);

/**
 * Supplies the current presentation snapshot. The snapshot is produced by an
 * identity gateway (P16.10: authoritative API; today: synthetic fixtures in
 * the development showcase only). Without a provider everything is hidden.
 */
export function AccessProvider({
  snapshot,
  children,
}: {
  readonly snapshot: AccessSnapshot;
  readonly children: ReactNode;
}) {
  return <AccessContext.Provider value={snapshot}>{children}</AccessContext.Provider>;
}

export function useAccessSnapshot(): AccessSnapshot {
  return useContext(AccessContext);
}

export function useCanPresent(requirement: PermissionRequirement): boolean {
  return canPresent(useAccessSnapshot(), requirement);
}

/** Renders `children` only when the requirement is met; otherwise `fallback`. */
export function PresentWhen({
  requirement,
  children,
  fallback = null,
}: {
  readonly requirement: PermissionRequirement;
  readonly children: ReactNode;
  readonly fallback?: ReactNode;
}) {
  return <>{useCanPresent(requirement) ? children : fallback}</>;
}
