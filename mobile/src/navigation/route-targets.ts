import type { SessionStatus } from '@/session/session-controller';

/** Top-level route group that presents each session state (P16.03, MOB-NAV-12). */
export type RouteGroup = 'sign-in' | 'session' | 'select-hospital' | '(app)';

export function routeGroupFor(status: SessionStatus): RouteGroup {
  switch (status) {
    case 'signedOut':
      return 'sign-in';
    case 'selectingHospital':
      return 'select-hospital';
    case 'ready':
      return '(app)';
    default:
      return 'session';
  }
}

export const ROUTE_FOR_GROUP: Readonly<Record<RouteGroup, '/sign-in' | '/session' | '/select-hospital' | '/'>> = {
  'sign-in': '/sign-in',
  session: '/session',
  'select-hospital': '/select-hospital',
  '(app)': '/',
};

/**
 * Authorized paths that may be resumed after sign-in / hospital selection.
 * Only these shapes are remembered (in memory), so an arbitrary external URL
 * can never be replayed; the destination screen re-checks permissions.
 */
export function isResumablePath(path: string): boolean {
  return path === '/account' || /^\/workspace\/[A-Za-z]{1,32}$/.test(path);
}
