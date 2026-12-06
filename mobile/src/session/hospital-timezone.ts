/**
 * Hospital time-zone boundary (P16.03, MOB-NAV-13; P16.02 handoff item 5).
 *
 * The database stores an IANA time zone per hospital (`hospitals.timezone`,
 * docs/backend/database-foundation.md), but no published HTTP operation
 * returns it (P07 OpenAPI: /hospitals/context returns only hospitalId and
 * membershipId). Until the backend publishes it, the hospital time zone is
 * explicitly UNAVAILABLE. The device time zone is never substituted and no
 * zone is invented. Screens that must show hospital-local wall-clock time are
 * blocked on this gap; instants are shown with an explicit device-zone label.
 */
export type HospitalTimezone =
  | { readonly status: 'unavailable'; readonly reason: 'notInPublishedContract' }
  | { readonly status: 'available'; readonly iana: string; readonly source: 'api' };

export const HOSPITAL_TIMEZONE_UNAVAILABLE: HospitalTimezone = {
  status: 'unavailable',
  reason: 'notInPublishedContract',
};

/** Accepts only a syntactically valid IANA name supplied by a published API field. */
export function hospitalTimezoneFromApi(value: unknown): HospitalTimezone {
  if (typeof value !== 'string' || !/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){1,2}$|^UTC$/.test(value)) {
    return HOSPITAL_TIMEZONE_UNAVAILABLE;
  }
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
  } catch {
    return HOSPITAL_TIMEZONE_UNAVAILABLE;
  }
  return { status: 'available', iana: value, source: 'api' };
}
