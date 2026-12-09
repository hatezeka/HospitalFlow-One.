/**
 * Application session state machine (P16.03, MOB-NAV-05/07/08/09/10/17).
 *
 * Framework-independent so every transition is unit-testable. It separates:
 *   provider session  -> AuthGateway (a token exists; proves nothing else)
 *   verified identity -> GET /auth/me
 *   application profile -> GET /identity/profile (missing / disabled handled)
 *   memberships       -> GET /identity/hospitals
 *   selected hospital -> GET /hospitals/context (server confirms membership)
 *   permissions       -> GET /hospitals/permissions (for that hospital only)
 *   hospital metadata -> GET /hospitals/context/metadata (same hospital and
 *                        generation; INT-01, P16.06.01): name and IANA zone
 *
 * Stale-state isolation: every transition that changes who or where the user
 * is bumps `generation` and aborts the requests of the previous generation.
 * A response that arrives for an older generation is discarded, so a late
 * answer from the previous hospital can never restore its data.
 *
 * Hospital selection is held in memory only. Stored hospital ids are never
 * trusted: a restored session always re-reads memberships, and a single
 * membership is selected automatically, several require a choice.
 *
 * None of this is authorization. The backend re-checks every request.
 */
import { parseEffectivePermissions, type EffectivePermissions } from '@/access/permissions';
import type { HospitalMembership, IdentityProfile } from '@/access/access-snapshot';
import type { ApiClient, ApiFailure } from '@/services/api/client/api-client';
import type { PresentableError } from '@/services/api/errors';
import type { IdentityApi } from '@/services/identity/identity-api';

import type { AuthGateway, ProviderSession, SignInResult } from './auth-gateway';
import {
  HOSPITAL_METADATA_UNPUBLISHED,
  HOSPITAL_TIMEZONE_LOADING,
  HOSPITAL_TIMEZONE_UNAVAILABLE,
  projectHospitalMetadata,
  type HospitalMetadata,
  type HospitalTimezone,
} from './hospital-timezone';

export type VerifiedIdentity = {
  readonly userId: string;
  readonly email: string | null;
  readonly profile: IdentityProfile;
};

export type SignedOutReason = 'none' | 'signedOut' | 'expired' | 'inactivity' | 'userChanged';
export type SelectionNotice = 'accessRevoked' | 'contextInvalid' | null;

export type SessionState =
  | { readonly status: 'configUnavailable' }
  | { readonly status: 'restoring' }
  | { readonly status: 'signedOut'; readonly reason: SignedOutReason }
  | { readonly status: 'loadingIdentity' }
  | { readonly status: 'profileUnavailable'; readonly reason: 'missing' | 'disabled' | 'conflict' }
  | { readonly status: 'identityError'; readonly error: PresentableError }
  | { readonly status: 'noHospitalAccess'; readonly identity: VerifiedIdentity; readonly notice: SelectionNotice }
  | {
      readonly status: 'selectingHospital';
      readonly identity: VerifiedIdentity;
      readonly memberships: readonly HospitalMembership[];
      readonly notice: SelectionNotice;
    }
  | {
      readonly status: 'loadingContext';
      readonly identity: VerifiedIdentity;
      readonly memberships: readonly HospitalMembership[];
      readonly hospitalId: string;
    }
  | {
      readonly status: 'contextError';
      readonly identity: VerifiedIdentity;
      readonly memberships: readonly HospitalMembership[];
      readonly hospitalId: string;
      readonly error: PresentableError;
    }
  | {
      readonly status: 'ready';
      readonly identity: VerifiedIdentity;
      readonly memberships: readonly HospitalMembership[];
      readonly hospitalId: string;
      readonly membershipId: string;
      readonly permissions: EffectivePermissions;
      readonly timezone: HospitalTimezone;
      /** Authoritative name of the selected hospital (INT-01); never invented. */
      readonly hospital: HospitalMetadata;
      /** Changes whenever protected screen state must be discarded. */
      readonly contextKey: string;
    };

export type SessionStatus = SessionState['status'];

export const INACTIVITY_LIMIT_MS = 60 * 60 * 1000;

export type ActivityStore = {
  read(): Promise<number | null>;
  write(timestamp: number): Promise<void>;
  clear(): Promise<void>;
};

export type SessionServices = {
  readonly notificationStream?: import('@/features/communication/realtime-transport').OpenInboxStream;
  readonly auth: AuthGateway;
  readonly identity: IdentityApi;
  /** Typed client for protected feature requests (wrapped by `useHospitalApi`). */
  readonly api?: ApiClient;
  readonly activity?: ActivityStore;
  readonly now?: () => number;
};

type Listener = (state: SessionState) => void;

const AUTH_CODES = new Set(['AUTH_TOKEN_EXPIRED', 'AUTH_TOKEN_INVALID', 'AUTH_TOKEN_UNTRUSTED', 'AUTH_TOKEN_NOT_YET_VALID', 'AUTH_CREDENTIALS_MISSING', 'AUTH_CREDENTIALS_MALFORMED', 'AUTH_CONTEXT_MISSING']);

function isAuthFailure(f: ApiFailure): boolean {
  return f.kind === 'unauthenticated' || f.status === 401 || (f.error.code !== null && AUTH_CODES.has(f.error.code));
}

export class SessionController {
  private state: SessionState;
  private readonly listeners = new Set<Listener>();
  private generation = 0;
  private controller = new AbortController();
  private lastSubject: string | null = null;
  /** In-memory only; cleared on sign-out. Never persisted, never trusted alone. */
  private lastHospitalId: string | null = null;
  private unsubscribeProvider: (() => void) | null = null;
  private lastActivityWrite = 0;
  private revalidation: { readonly generation: number; readonly work: Promise<void> } | null = null;

  constructor(private readonly services: SessionServices | null) {
    this.state = services ? { status: 'restoring' } : { status: 'configUnavailable' };
  }

  getState = (): SessionState => this.state;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private now(): number {
    return this.services?.now?.() ?? Date.now();
  }

  private set(next: SessionState) {
    this.state = next;
    this.listeners.forEach((l) => l(next));
  }

  /** Start a new generation: cancel everything in flight. */
  private advance(): { gen: number; signal: AbortSignal } {
    this.controller.abort();
    this.controller = new AbortController();
    this.generation += 1;
    return { gen: this.generation, signal: this.controller.signal };
  }

  private current(gen: number): boolean {
    return gen === this.generation;
  }

  /** Signal for protected requests of the current context; aborted on any switch. */
  getContextSignal(): AbortSignal {
    return this.controller.signal;
  }

  getServices(): SessionServices | null {
    return this.services;
  }

  getGeneration(): number {
    return this.generation;
  }

  async start(): Promise<void> {
    const services = this.services;
    if (!services) return;
    if (!this.unsubscribeProvider) {
      this.unsubscribeProvider = services.auth.onSessionChange((event, session) => this.onProviderEvent(event, session));
    }
    const { gen } = this.advance();
    this.set({ status: 'restoring' });
    const session = await services.auth.restoreSession();
    if (!this.current(gen)) return;
    if (!session) {
      this.set({ status: 'signedOut', reason: 'none' });
      return;
    }
    if (await this.inactivityExpired()) {
      if (!this.current(gen)) return;
      await this.signOut('inactivity');
      return;
    }
    if (!this.current(gen)) return;
    this.lastSubject = session.subject;
    await this.recordActivity(true);
    await this.loadIdentity();
  }

  dispose(): void {
    this.unsubscribeProvider?.();
    this.unsubscribeProvider = null;
    this.advance();
    this.listeners.clear();
  }

  async signIn(email: string, password: string): Promise<SignInResult> {
    const services = this.services;
    if (!services) return { ok: false, reason: 'configUnavailable' };
    const result = await services.auth.signInWithPassword(email.trim(), password);
    if (!result.ok) return result;
    const session = await services.auth.restoreSession();
    if (!session) return { ok: false, reason: 'unavailable' };
    this.lastSubject = session.subject;
    this.lastHospitalId = null;
    await this.recordActivity(true);
    void this.loadIdentity();
    return { ok: true };
  }

  async signOut(reason: SignedOutReason = 'signedOut'): Promise<void> {
    this.advance();
    this.lastHospitalId = null;
    this.lastSubject = null;
    // Present signed-out immediately: protected state is gone before the provider call ends.
    this.set({ status: 'signedOut', reason });
    if (!this.services) return;
    await this.services.activity?.clear().catch(() => undefined);
    await this.services.auth.signOut();
  }

  private onProviderEvent(event: 'signedIn' | 'signedOut' | 'refreshed', session: ProviderSession | null) {
    if (event === 'signedOut') {
      if (this.state.status !== 'signedOut' && this.state.status !== 'configUnavailable') {
        this.advance();
        this.lastHospitalId = null;
        this.lastSubject = null;
        this.set({ status: 'signedOut', reason: 'expired' });
      }
      return;
    }
    if (session && this.lastSubject && session.subject !== this.lastSubject) {
      // A different account took over this storage (e.g. another tab): drop everything.
      this.lastHospitalId = null;
      this.lastSubject = session.subject;
      void this.loadIdentity();
    }
  }

  /** Re-run identity loading after an error (One Click retry). */
  retry(): Promise<void> {
    const s = this.state;
    if (s.status === 'contextError') return this.selectHospital(s.hospitalId);
    return this.loadIdentity();
  }

  async loadIdentity(): Promise<void> {
    const services = this.services;
    if (!services) return;
    const { gen, signal } = this.advance();
    this.set({ status: 'loadingIdentity' });

    const me = await services.identity.getIdentity(signal);
    if (!this.current(gen)) return;
    if (!me.ok) return this.handleIdentityFailure(me);

    const profile = await services.identity.getProfile(signal);
    if (!this.current(gen)) return;
    if (!profile.ok) {
      const code = profile.error.code;
      if (code === 'APPLICATION_PROFILE_MISSING') return this.set({ status: 'profileUnavailable', reason: 'missing' });
      if (code === 'APPLICATION_PROFILE_DISABLED') return this.set({ status: 'profileUnavailable', reason: 'disabled' });
      if (code === 'PROFILE_MAPPING_CONFLICT') return this.set({ status: 'profileUnavailable', reason: 'conflict' });
      return this.handleIdentityFailure(profile);
    }
    const identity: VerifiedIdentity = {
      userId: me.data.user.id,
      email: me.data.user.email,
      profile: profile.data.profile,
    };
    await this.loadMemberships(gen, signal, identity, null);
  }

  private async loadMemberships(gen: number, signal: AbortSignal, identity: VerifiedIdentity, notice: SelectionNotice) {
    const services = this.services!;
    const hospitals = await services.identity.listHospitals(signal);
    if (!this.current(gen)) return;
    if (!hospitals.ok) return this.handleIdentityFailure(hospitals);
    const memberships: HospitalMembership[] = hospitals.data.hospitals.map((h) => ({
      hospitalId: h.hospitalId.toLowerCase(),
      membershipId: h.membershipId.toLowerCase(),
    }));
    if (memberships.length === 0) {
      this.lastHospitalId = null;
      return this.set({ status: 'noHospitalAccess', identity, notice });
    }
    const remembered = memberships.find((m) => m.hospitalId === this.lastHospitalId);
    if (!remembered) this.lastHospitalId = null;
    const pick = notice ? undefined : (remembered ?? (memberships.length === 1 ? memberships[0] : undefined));
    if (!pick) return this.set({ status: 'selectingHospital', identity, memberships, notice });
    await this.loadContext(identity, memberships, pick.hospitalId);
  }

  private handleIdentityFailure(failure: ApiFailure) {
    if (failure.kind === 'aborted') return;
    if (isAuthFailure(failure)) {
      void this.signOut('expired');
      return;
    }
    this.set({ status: 'identityError', error: failure.error });
  }

  private identityOf(): { identity: VerifiedIdentity; memberships: readonly HospitalMembership[] } | null {
    const s = this.state;
    if (s.status === 'selectingHospital' || s.status === 'loadingContext' || s.status === 'contextError' || s.status === 'ready') {
      return { identity: s.identity, memberships: s.memberships };
    }
    return null;
  }

  /**
   * Select or switch hospital. Only a hospital from the server-provided
   * membership list is accepted; anything else is refused without a request.
   */
  async selectHospital(hospitalId: string): Promise<void> {
    const known = this.identityOf();
    if (!known) return;
    const id = hospitalId.toLowerCase();
    if (!known.memberships.some((m) => m.hospitalId === id)) return;
    await this.loadContext(known.identity, known.memberships, id);
  }

  /** Leave the current hospital and choose again (keeps identity). */
  async chooseAnotherHospital(): Promise<void> {
    const known = this.identityOf();
    if (!known) return;
    this.advance();
    this.set({ status: 'selectingHospital', identity: known.identity, memberships: known.memberships, notice: null });
  }

  private async loadContext(identity: VerifiedIdentity, memberships: readonly HospitalMembership[], hospitalId: string) {
    const services = this.services!;
    const { gen, signal } = this.advance();
    // Permissions of any previous hospital are dropped before anything else.
    this.set({ status: 'loadingContext', identity, memberships, hospitalId });

    const context = await services.identity.getContext(hospitalId, signal);
    if (!this.current(gen)) return;
    if (!context.ok) return this.handleContextFailure(context, identity, memberships, hospitalId, gen, signal);
    const membership = memberships.find((m) => m.hospitalId === hospitalId)!;
    if (
      context.data.context.hospitalId.toLowerCase() !== hospitalId ||
      context.data.context.membershipId.toLowerCase() !== membership.membershipId
    ) {
      return this.set({
        status: 'contextError',
        identity,
        memberships,
        hospitalId,
        error: { code: 'HOSPITAL_CONTEXT_MISMATCH', category: 'hospitalContext', messageKey: 'apiError.hospitalContext', requestId: context.requestId, retryable: false },
      });
    }
    const permissions = await services.identity.listPermissions(hospitalId, signal);
    if (!this.current(gen)) return;
    if (!permissions.ok) return this.handleContextFailure(permissions, identity, memberships, hospitalId, gen, signal);

    this.lastHospitalId = hospitalId;
    const withMetadata = typeof services.identity.getContextMetadata === 'function';
    this.set({
      status: 'ready',
      identity,
      memberships,
      hospitalId,
      membershipId: membership.membershipId,
      permissions: parseEffectivePermissions(hospitalId, permissions.data),
      timezone: withMetadata ? HOSPITAL_TIMEZONE_LOADING : HOSPITAL_TIMEZONE_UNAVAILABLE,
      hospital: withMetadata ? { status: 'loading' } : HOSPITAL_METADATA_UNPUBLISHED,
      contextKey: `${hospitalId}:${gen}`,
    });
    if (withMetadata) await this.loadMetadata(gen, signal, hospitalId);
  }

  /**
   * Reads the authoritative hospital name and time zone for the CURRENT
   * context (INT-01). Same `X-Hospital-Id` and the same generation as the
   * permissions: a hospital switch, sign-out or revocation aborts the request
   * and a late answer is discarded. A failure never invents a value; it
   * leaves the metadata explicitly unavailable (retry with `retryMetadata`),
   * except revocation and authentication failures, which the central handler
   * turns into the usual session transitions.
   */
  private async loadMetadata(gen: number, signal: AbortSignal, hospitalId: string): Promise<void> {
    const load = this.services?.identity.getContextMetadata;
    if (!load) return;
    const result = await load(hospitalId, signal);
    const s = this.state;
    if (!this.current(gen) || s.status !== 'ready' || s.hospitalId !== hospitalId) return;
    if (!result.ok) {
      if (result.kind === 'aborted') return;
      // Revocation / authentication / context failures change the session centrally.
      await this.handleApiFailure(result, gen);
      const after = this.state;
      if (!this.current(gen) || after.status !== 'ready' || after.hospitalId !== hospitalId) return;
      this.set({
        ...after,
        hospital: { status: 'unavailable', reason: 'metadataUnavailable' },
        timezone: { status: 'unavailable', reason: 'metadataUnavailable' },
      });
      return;
    }
    const projected = projectHospitalMetadata(hospitalId, result.data.hospital);
    this.set({ ...s, hospital: projected.metadata, timezone: projected.timezone });
  }

  /** Explicit retry after the metadata could not be read (One Click retry). */
  async retryMetadata(): Promise<void> {
    const s = this.state;
    if (s.status !== 'ready' || s.hospital.status !== 'unavailable' || s.hospital.reason !== 'metadataUnavailable') return;
    const gen = this.generation;
    this.set({ ...s, hospital: { status: 'loading' }, timezone: HOSPITAL_TIMEZONE_LOADING });
    await this.loadMetadata(gen, this.controller.signal, s.hospitalId);
  }

  private async handleContextFailure(
    failure: ApiFailure,
    identity: VerifiedIdentity,
    memberships: readonly HospitalMembership[],
    hospitalId: string,
    gen: number,
    signal: AbortSignal,
  ) {
    if (failure.kind === 'aborted') return;
    if (isAuthFailure(failure)) return void this.signOut('expired');
    const code = failure.error.code;
    if (code === 'APPLICATION_PROFILE_MISSING' || code === 'APPLICATION_PROFILE_DISABLED') {
      return this.set({ status: 'profileUnavailable', reason: code === 'APPLICATION_PROFILE_MISSING' ? 'missing' : 'disabled' });
    }
    if (code === 'HOSPITAL_ACCESS_DENIED') {
      // Membership revoked: never fall back to the old hospital; re-read memberships.
      this.lastHospitalId = null;
      return this.loadMemberships(gen, signal, identity, 'accessRevoked');
    }
    if (code === 'HOSPITAL_CONTEXT_INVALID' || code === 'HOSPITAL_CONTEXT_REQUIRED' || code === 'HOSPITAL_CONTEXT_AMBIGUOUS' || code === 'HOSPITAL_CONTEXT_MISMATCH') {
      this.lastHospitalId = null;
      return this.set({ status: 'selectingHospital', identity, memberships, notice: 'contextInvalid' });
    }
    this.set({ status: 'contextError', identity, memberships, hospitalId, error: failure.error });
  }

  /** Re-read permissions for the current hospital; the result replaces, never merges. */
  async refreshPermissions(): Promise<void> {
    const s = this.state;
    if (s.status !== 'ready' || !this.services) return;
    const gen = this.generation;
    const result = await this.services.identity.listPermissions(s.hospitalId, this.controller.signal);
    if (!this.current(gen) || this.state.status !== 'ready' || this.state.hospitalId !== s.hospitalId) return;
    if (!result.ok) return this.handleContextFailure(result, s.identity, s.memberships, s.hospitalId, gen, this.controller.signal);
    this.set({ ...this.state, permissions: parseEffectivePermissions(s.hospitalId, result.data) });
  }

  /**
   * Revalidate after the app returns to the foreground: the provider session
   * must still exist, the membership must still exist, permissions are re-read.
   */
  revalidate(): Promise<void> {
    const generation = this.generation;
    if (this.revalidation?.generation === generation) return this.revalidation.work;
    const work = this.revalidateContext(generation).finally(() => {
      if (this.revalidation?.work === work) this.revalidation = null;
    });
    this.revalidation = { generation, work };
    return work;
  }

  private async revalidateContext(gen: number): Promise<void> {
    const services = this.services;
    const s = this.state;
    if (!services || s.status !== 'ready') return;
    const expired = await this.inactivityExpired();
    if (!this.current(gen)) return;
    if (expired) return this.signOut('inactivity');
    const session = await services.auth.restoreSession();
    if (!this.current(gen)) return;
    if (!session) return this.signOut('expired');
    const hospitals = await services.identity.listHospitals(this.controller.signal);
    if (!this.current(gen) || this.state.status !== 'ready') return;
    if (!hospitals.ok) {
      if (isAuthFailure(hospitals)) return this.signOut('expired');
      return; // transient: keep the context, the backend still checks each request
    }
    const still = hospitals.data.hospitals.some((h) => h.hospitalId.toLowerCase() === s.hospitalId &&
      h.membershipId.toLowerCase() === s.membershipId);
    if (!still) {
      const { signal } = this.advance();
      this.lastHospitalId = null;
      return this.loadMemberships(this.generation, signal, s.identity, 'accessRevoked');
    }
    await this.refreshPermissions();
  }

  /**
   * Central reaction to a failed protected request (MOB-NAV-17). Returns true
   * when the session changed as a result.
   */
  async handleApiFailure(failure: ApiFailure, requestGeneration: number): Promise<boolean> {
    if (requestGeneration !== this.generation) return false; // stale: ignore
    if (isAuthFailure(failure)) {
      await this.signOut('expired');
      return true;
    }
    const s = this.state;
    if (s.status !== 'ready') return false;
    const code = failure.error.code;
    if (code === 'HOSPITAL_ACCESS_DENIED' || code === 'APPLICATION_PROFILE_DISABLED' || code === 'APPLICATION_PROFILE_MISSING') {
      await this.handleContextFailure(failure, s.identity, s.memberships, s.hospitalId, this.advance().gen, this.controller.signal);
      return true;
    }
    if (code === 'HOSPITAL_CONTEXT_INVALID' || code === 'HOSPITAL_CONTEXT_MISMATCH' || code === 'HOSPITAL_CONTEXT_REQUIRED' || code === 'HOSPITAL_CONTEXT_AMBIGUOUS') {
      this.advance();
      this.lastHospitalId = null;
      this.set({ status: 'selectingHospital', identity: s.identity, memberships: s.memberships, notice: 'contextInvalid' });
      return true;
    }
    if (code === 'PERMISSION_DENIED') {
      await this.refreshPermissions();
      return true;
    }
    return false;
  }

  /** Record user activity (throttled persistence). */
  async recordActivity(force = false): Promise<void> {
    const store = this.services?.activity;
    const now = this.now();
    if (!store || (!force && now - this.lastActivityWrite < 30_000)) return;
    this.lastActivityWrite = now;
    await store.write(now).catch(() => undefined);
  }

  private async inactivityExpired(): Promise<boolean> {
    const store = this.services?.activity;
    if (!store) return false;
    const last = await store.read().catch(() => null);
    return last !== null && this.now() - last > INACTIVITY_LIMIT_MS;
  }

  /** Called periodically; signs out after 60 minutes without activity (adapted from master). */
  async checkInactivity(): Promise<void> {
    const s = this.state.status;
    if (s === 'signedOut' || s === 'configUnavailable' || s === 'restoring') return;
    if (await this.inactivityExpired()) await this.signOut('inactivity');
  }
}
