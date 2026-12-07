/**
 * Hospital metadata and time-zone boundary (P16.03 MOB-NAV-13; resolved in
 * P16.06.01 by INT-01, MOB-OPS-04 / SD-P16.06-03).
 *
 * INT-01 publishes `GET /hospitals/context/metadata`, which returns
 * `{ hospital: { hospitalId, name, timeZone } }` for the hospital sent as
 * `X-Hospital-Id`. The session controller reads it with the SAME hospital
 * id and the SAME context generation as the permissions, so a late answer
 * from a previous hospital is discarded.
 *
 * Rules:
 *  - The device time zone is never substituted, and no zone or hospital name
 *    is invented. Without valid metadata, hospital-local presentation is
 *    explicitly unavailable (the UI says so, and instants are shown in UTC
 *    with a "UTC" label).
 *  - The schema does not constrain `timeZone` to IANA, so the value is
 *    validated here, both syntactically and by the runtime's IANA database,
 *    and rejected otherwise (`invalidTimeZone`).
 *  - A response naming a different hospital than the one requested is
 *    rejected as a whole (`metadataMismatch`).
 */
export type HospitalTimezoneUnavailableReason =
  /** The identity API of this build does not offer the metadata operation (pre-INT-01 doubles). */
  | 'notInPublishedContract'
  /** The metadata request failed (network, server, validation); retry is possible. */
  | 'metadataUnavailable'
  /** The published value is not a usable IANA zone. */
  | 'invalidTimeZone'
  /** The response named another hospital than the selected one. */
  | 'metadataMismatch';

export type HospitalTimezone =
  | { readonly status: 'loading' }
  | { readonly status: 'unavailable'; readonly reason: HospitalTimezoneUnavailableReason }
  | { readonly status: 'available'; readonly iana: string; readonly source: 'api' };

export const HOSPITAL_TIMEZONE_UNAVAILABLE: HospitalTimezone = {
  status: 'unavailable',
  reason: 'notInPublishedContract',
};

export const HOSPITAL_TIMEZONE_LOADING: HospitalTimezone = { status: 'loading' };

/** Authoritative hospital metadata for the selected hospital (in memory only). */
export type HospitalMetadata =
  | { readonly status: 'loading' }
  | { readonly status: 'unavailable'; readonly reason: HospitalTimezoneUnavailableReason }
  | { readonly status: 'available'; readonly hospitalId: string; readonly name: string };

export const HOSPITAL_METADATA_UNPUBLISHED: HospitalMetadata = { status: 'unavailable', reason: 'notInPublishedContract' };

const IANA_SHAPE = /^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){1,2}$|^UTC$/;

/** Accepts only a syntactically valid IANA name that the runtime can apply. */
export function hospitalTimezoneFromApi(value: unknown): HospitalTimezone {
  const invalid: HospitalTimezone = { status: 'unavailable', reason: 'invalidTimeZone' };
  if (typeof value !== 'string' || value.length > 64 || !IANA_SHAPE.test(value)) return invalid;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
  } catch {
    return invalid;
  }
  return { status: 'available', iana: value, source: 'api' };
}

/**
 * Projects a validated metadata body for `requestedHospitalId` into the
 * session's metadata and time zone. Pure; used by the session controller.
 */
export function projectHospitalMetadata(
  requestedHospitalId: string,
  hospital: { readonly hospitalId: string; readonly name: string; readonly timeZone: string },
): { readonly metadata: HospitalMetadata; readonly timezone: HospitalTimezone } {
  if (hospital.hospitalId.toLowerCase() !== requestedHospitalId.toLowerCase()) {
    return {
      metadata: { status: 'unavailable', reason: 'metadataMismatch' },
      timezone: { status: 'unavailable', reason: 'metadataMismatch' },
    };
  }
  return {
    metadata: { status: 'available', hospitalId: requestedHospitalId.toLowerCase(), name: hospital.name },
    timezone: hospitalTimezoneFromApi(hospital.timeZone),
  };
}
