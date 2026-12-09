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
  if (path === '/account' || /^\/workspace\/[A-Za-z]{1,32}$/.test(path)) return true;
  // Patient workspace (P16.04): fixed screens, and a single UUID segment for
  // a request or an encounter. Nothing else under /patient is remembered.
  const uuid = '[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}';
  return (
    /^\/patient(\/(profile|assistance|history|requests))?$/.test(path) ||
    new RegExp(`^/patient/(requests|encounter)/${uuid}$`).test(path) ||
    // Nurse workspace (P16.05): fixed screens and one UUID segment. Query
    // strings (e.g. a record-code hint) are never remembered.
    /^\/nursing(\/(tasks|patients|history))?$/.test(path) ||
    new RegExp(`^/nursing/(tasks|patients|reviews)/${uuid}$`).test(path) ||
    // Doctor workspace (P16.05): fixed screens and one UUID segment (plus the
    // response versions of one review).
    /^\/doctor(\/(patients|reviews|reviews\/history))?$/.test(path) ||
    new RegExp(`^/doctor/(patients|reviews)/${uuid}$`).test(path) ||
    new RegExp(`^/doctor/reviews/${uuid}/responses$`).test(path) ||
    // Appointment and Cleaning workspaces (P16.06): fixed screens only. Detail
    // screens need a perspective / department parameter and query strings are
    // never remembered, so they are not resumed.
    /^\/appointments(\/(book|mine|doctor|reception|calendars))?$/.test(path) ||
    /^\/cleaning(\/(request|inspections|schedules|checklists))?$/.test(path) ||
    // Ambulance workspace (P16.07-A): fixed screens only. Detail screens
    // (vehicle, crew, shift) are reached inside the app and never resumed.
    // P16.07-B adds the mission list and mission creation; mission detail
    // screens (mission, location, transport, patient, handover) are not resumed.
    /^\/ambulance(\/(vehicles|vehicles\/register|fleet-types|crews|personnel|me|shifts|shifts\/activate|missions|missions\/create))?$/.test(path) ||
    // Emergency Dispatch workspace (P16.07-C): fixed screens only. Case and
    // mission screens are reached inside the app and never resumed.
    /^\/dispatch(\/(cases|cases\/register|ambulances))?$/.test(path) ||
    // Emergency Team workspace (P16.07-D): fixed screens only. Incoming case
    // screens (offer, team, room, handover, …) are reached inside the app and
    // never resumed.
    /^\/emergency-team(\/(cases|handovers|personnel|configuration))?$/.test(path) ||
    // Internal Transport workspace (P16.08-A): fixed screens only. Request
    // screens (detail, assignment, equipment, destination, history) are
    // reached inside the app and never resumed; query strings never are.
    /^\/transport(\/(requests|inbox|create|equipment|modes))?$/.test(path) ||
    // Equipment and Maintenance workspace (P16.08-B): fixed screens only. Asset
    // and maintenance-request screens (detail, reservations, history,
    // inspection, schedule, assignment, plans) are reached inside the app and
    // never resumed; query strings never are.
    /^\/equipment(\/(assets|register|catalog|maintenance))?$/.test(path) ||
    // Laboratory workspace (P16.08-C): fixed screens only. Order, item,
    // specimen, processing, result and release screens are reached inside the
    // app and never resumed; query strings never are.
    /^\/laboratory(\/(catalog|create))?$/.test(path) ||
    // Radiology workspace (P16.08-D): fixed screens only. Revision, order,
    // item, schedule, report and release screens are reached inside the app
    // and never resumed; query strings never are.
    /^\/radiology(\/(catalog|create|catalog-admin))?$/.test(path) ||
    // Pharmacy workspace (P16.08-E): fixed screens only. Revision, location,
    // lot, request, item, preparation, handover and history screens are
    // reached inside the app and never resumed; query strings never are.
    /^\/pharmacy(\/(catalog|catalog-admin|create|stock))?$/.test(path) ||
    // Nutrition workspace (P16.08-F): fixed screens only. Request, work,
    // history and meal screens are reached inside the app and never resumed;
    // query strings never are.
    /^\/nutrition(\/(catalog|catalog-admin|create|context|menu))?$/.test(path) ||
    path === '/communication'
  );
}
