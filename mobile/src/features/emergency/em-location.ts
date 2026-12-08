/**
 * Location, ETA and version presentation rules shared by the emergency areas
 * (P16.07-B; reused by Dispatch and Emergency Team). Pure functions, no
 * React, no network, no external location service. See
 * docs/p16-07/LOCATION_AND_ETA_SEMANTICS.md.
 *
 *  - A position is a crew-reported observation, presented as attributed TEXT
 *    (coordinates, source, measurement time, receipt time, accuracy). No map,
 *    no routing, no geofencing, no reverse geocoding.
 *  - Measurement time (`measuredAt`, the device) and receipt time
 *    (`receivedAt`, the server) are two facts and are shown separately.
 *  - Freshness is the SERVER's verdict (`stale`); a missing position is its
 *    own state. The client never recomputes either.
 *  - GPS accuracy is a measurement uncertainty radius, never a distance to
 *    anything, and never evidence of arrival.
 *  - An ETA is always labelled with its source and its uncertainty and is
 *    never a guarantee; the server's `etaStatus` decides whether it is current.
 */
import type { Instant } from '@/design-system/components/forms/date-time-values';

// ---------------------------------------------------------------- positions

export type PositionFacts = {
  readonly latitude: number;
  readonly longitude: number;
  readonly accuracyMeters: number;
  readonly measuredAt: Instant;
  /** Server receipt time; null where the read does not publish it (Emergency Team tracking, P16.07-D). */
  readonly receivedAt: Instant | null;
  readonly stale: boolean;
};

/** The three presentable states of an effective position, exactly from the server read. */
export type PositionState<P extends PositionFacts = PositionFacts> =
  | { readonly kind: 'missing' }
  | { readonly kind: 'stale'; readonly position: P }
  | { readonly kind: 'current'; readonly position: P };

export function positionState<P extends PositionFacts>(position: P | null): PositionState<P> {
  if (!position) return { kind: 'missing' };
  return position.stale ? { kind: 'stale', position } : { kind: 'current', position };
}

/** Decimal degrees with five decimals (about one metre), hemisphere-neutral and locale-neutral. */
export function coordinateText(latitude: number, longitude: number): string {
  return `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;
}

/** Accuracy in whole metres for display (published as a number up to 10 000 m). */
export const accuracyMetres = (accuracyMeters: number): number => Math.max(1, Math.round(accuracyMeters));

/**
 * Whole seconds between measurement and receipt (receipt minus measurement),
 * or null when the server received it "before" it was measured (clock skew
 * between device and server: shown as such, never corrected).
 */
export function receiptDelaySeconds(measuredAt: Instant, receivedAt: Instant): number | null {
  const d = Date.parse(receivedAt) - Date.parse(measuredAt);
  return Number.isFinite(d) && d >= 0 ? Math.round(d / 1000) : null;
}

// ---------------------------------------------------------------- trajectory window

/** Bounded spans offered for a trajectory window (minutes). */
export const TRAJECTORY_SPANS = [15, 60, 240] as const;
export type TrajectorySpan = (typeof TRAJECTORY_SPANS)[number];

/** UTC instant with exactly three fractional digits and `Z` (the published response form). */
export const utcInstant = (ms: number): string => new Date(ms).toISOString();

/**
 * The exact measurement-time window sent as `from` / `to`: it ends at the
 * anchor (the latest effective measurement, or the given clock when there
 * is none) and spans the chosen bounded number of minutes. The window is
 * built from instants only; the device zone plays no part.
 *
 * P16.08 (ATH:50): the server window is half-open `[from, to)`, so an
 * anchored window ends one millisecond AFTER the anchor (instants carry at
 * most three fractional digits) to include the anchor measurement itself.
 * Rows arrive newest first (descending measurement time).
 */
export function trajectoryWindow(anchor: Instant | null, nowMs: number, span: TrajectorySpan): { readonly from: string; readonly to: string } {
  const parsed = anchor ? Date.parse(anchor) : Number.NaN;
  if (Number.isFinite(parsed)) return { from: utcInstant(parsed + 1 - span * 60000), to: utcInstant(parsed + 1) };
  const end = Math.floor(nowMs / 60000) * 60000;
  return { from: utcInstant(end - span * 60000), to: utcInstant(end) };
}

// ---------------------------------------------------------------- crew input (position, scene)

export type CoordinateDraft = { readonly latitude: string; readonly longitude: string; readonly accuracy: string };

const NUMBER = /^-?\d{1,3}(?:\.\d{1,7})?$/;
const parseNumber = (text: string): number | null => (NUMBER.test(text.trim()) ? Number(text.trim()) : null);

/** A complete, published-range coordinate pair with an accuracy, or null. */
export function parseObservation(d: CoordinateDraft): { latitude: number; longitude: number; accuracyMeters: number } | null {
  const latitude = parseNumber(d.latitude);
  const longitude = parseNumber(d.longitude);
  const accuracy = /^\d{1,5}(?:\.\d{1,2})?$/.test(d.accuracy.trim()) ? Number(d.accuracy.trim()) : null;
  if (latitude === null || longitude === null || accuracy === null) return null;
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180 || accuracy <= 0 || accuracy > 10000) return null;
  return { latitude, longitude, accuracyMeters: accuracy };
}

/**
 * Scene evidence draft → the published body fields, or null. Published rule:
 * "Supply a coordinate pair or an address. Accuracy requires both
 * coordinates." Empty coordinate fields mean "no coordinates".
 */
export function parseSceneDraft(d: CoordinateDraft & { readonly address: string }): {
  latitude: number | null;
  longitude: number | null;
  accuracyMeters: number | null;
  address: string | null;
} | null {
  const address = d.address.trim() === '' ? null : d.address.trim();
  if (address !== null && (address.length > 200 || /\p{Cc}/u.test(address))) return null;
  const noCoordinates = d.latitude.trim() === '' && d.longitude.trim() === '';
  if (noCoordinates) {
    if (d.accuracy.trim() !== '' || address === null) return null;
    return { latitude: null, longitude: null, accuracyMeters: null, address };
  }
  const latitude = parseNumber(d.latitude);
  const longitude = parseNumber(d.longitude);
  if (latitude === null || longitude === null || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
  let accuracyMeters: number | null = null;
  if (d.accuracy.trim() !== '') {
    const a = /^\d{1,5}(?:\.\d{1,2})?$/.test(d.accuracy.trim()) ? Number(d.accuracy.trim()) : null;
    if (a === null || a <= 0 || a > 10000) return null;
    accuracyMeters = a;
  }
  return { latitude, longitude, accuracyMeters, address };
}

// ---------------------------------------------------------------- ETA

export type EtaFacts = {
  readonly etaStatus: 'CURRENT' | 'STALE' | 'UNAVAILABLE';
  readonly arrivalEstimate: Instant | null;
  readonly estimateSource: 'CREW_ESTIMATE' | null;
  readonly estimatedAt: Instant | null;
  readonly uncertaintySeconds: number | null;
};

/**
 * ETA presentation from the server facts. `unavailable` whenever the server
 * says so OR an estimate field is missing; otherwise the estimate with its
 * source, the time it was made and its uncertainty (null = not reported,
 * which is said explicitly; never treated as zero).
 */
export type EtaView =
  | { readonly kind: 'unavailable' }
  | {
      readonly kind: 'current' | 'stale';
      readonly arrivalEstimate: Instant;
      readonly source: 'CREW_ESTIMATE';
      readonly estimatedAt: Instant;
      readonly uncertaintyMinutes: number | null;
    };

export function etaView(f: EtaFacts | null): EtaView {
  if (!f || f.etaStatus === 'UNAVAILABLE' || !f.arrivalEstimate || !f.estimateSource || !f.estimatedAt) return { kind: 'unavailable' };
  return {
    kind: f.etaStatus === 'STALE' ? 'stale' : 'current',
    arrivalEstimate: f.arrivalEstimate,
    source: f.estimateSource,
    estimatedAt: f.estimatedAt,
    uncertaintyMinutes: f.uncertaintySeconds === null ? null : Math.ceil(f.uncertaintySeconds / 60),
  };
}

/** Crew ETA input: whole minutes until arrival (1..1440) and optional uncertainty minutes (0..1440). */
export function parseEtaDraft(minutes: string, uncertainty: string): { minutes: number; uncertaintySeconds: number | null } | null {
  if (!/^\d{1,4}$/.test(minutes.trim())) return null;
  const m = Number(minutes.trim());
  if (m < 1 || m > 1440) return null;
  if (uncertainty.trim() === '') return { minutes: m, uncertaintySeconds: null };
  if (!/^\d{1,4}$/.test(uncertainty.trim())) return null;
  const u = Number(uncertainty.trim());
  return u <= 1440 ? { minutes: m, uncertaintySeconds: u * 60 } : null;
}

/** Minutes ago (0..720) → the instant a crew act occurred, from the given clock. */
export function parseMinutesAgo(text: string, nowMs: number): string | null {
  if (!/^\d{1,3}$/.test(text.trim())) return null;
  const n = Number(text.trim());
  return n <= 720 ? utcInstant(nowMs - n * 60000) : null;
}
