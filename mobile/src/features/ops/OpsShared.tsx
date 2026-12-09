/**
 * Building blocks shared by the Appointment and Cleaning screens (P16.06).
 * They arrange P16.02 components, reuse the P16.04 resource states and the
 * shared professional `CommandRunner`: no new visual system, no second
 * authorization or workflow engine.
 */
import { useCallback, useSyncExternalStore, type ReactNode } from 'react';
import { View } from 'react-native';

import { AppText } from '@/design-system/components/AppText';
import { SecondaryButton } from '@/design-system/components/Button';
import { InlineMessage, NotificationBanner } from '@/design-system/components/feedback/Feedback';
import { formatInstantInZone, type Instant } from '@/design-system/components/forms/date-time-values';
import { LoadingState } from '@/design-system/components/StateViews';
import { useI18n } from '@/localization/LocalizationProvider';
import type { TranslationKey } from '@/localization/translator';
import { AccessDenied, AuthorizedScreen, useReady } from '@/navigation/screens/WorkspaceScreens';
import { ScreenTitle } from '@/navigation/screens/shared';
import { canEnterWorkspace, type WorkspaceId } from '@/navigation/workspace-catalog';
import type { ApiResult } from '@/services/api/client/api-client';
import type { HospitalTimezone } from '@/session/hospital-timezone';
import { useSession, useSessionController } from '@/session/SessionProvider';

import { CommandRunner, type CommandChoice } from '../care/CommandRunner';
import { useInstantText } from '../care/use-instant-text';
import { pageFailure } from '../patient/patient-state';
import { useFailureText } from '../patient/screens/PatientShared';
import { isRepeatedWallTime, offsetLabel, toHospitalLocal } from './hospital-time';

/** Navigation shared by every ops screen. */
export type OpsBaseNav = {
  readonly chooser: () => void;
  readonly account: () => void;
};

export function useOpsReady() {
  const ready = useReady();
  return { ready, permissions: ready?.permissions ?? null };
}

/**
 * Screen frame for every Appointment / Cleaning route: shared header, and
 * "access denied" (with NO data request) when the workspace or the
 * perspective the screen needs is not allowed. Data hooks live only in
 * children rendered after this check, so a denied deep link initiates zero
 * protected domain requests.
 */
export function OpsScreen({
  nav,
  workspace,
  allowed,
  title,
  subtitle,
  testID,
  children,
}: {
  readonly nav: OpsBaseNav;
  /** Contract workspace whose entry is re-checked (Appointments, Cleaning; Ambulances since P16.07). */
  readonly workspace: WorkspaceId;
  readonly allowed: boolean;
  readonly title: string;
  readonly subtitle?: string;
  readonly testID: string;
  readonly children: ReactNode;
}) {
  const { ready, permissions } = useOpsReady();
  if (!ready) return null;
  if (!canEnterWorkspace(permissions, workspace) || !allowed) {
    return (
      <AuthorizedScreen onOpenAccount={nav.account} testID={`${testID}-denied`}>
        <AccessDenied onGoHome={nav.chooser} />
      </AuthorizedScreen>
    );
  }
  return (
    <AuthorizedScreen onOpenAccount={nav.account} testID={testID}>
      <ScreenTitle title={title} subtitle={subtitle} />
      {children}
    </AuthorizedScreen>
  );
}

/** The ops runner: the shared `CommandRunner` with the `ops` feedback texts. */
export function OpsActionRunner<A extends { readonly kind: string }, R>(props: {
  readonly run: (action: A, key: string) => Promise<ApiResult<R>>;
  readonly same: (a: A, b: A) => boolean;
  readonly choices: readonly CommandChoice<A>[];
  readonly onConfirmed: (action: A, result: R) => void;
  readonly onRefresh: () => void;
  readonly refreshing: boolean;
  readonly allowNextDraft?: boolean;
  readonly testID: string;
}) {
  return <CommandRunner<A, R> text="ops" {...props} />;
}

export function Caption({ children, testID }: { readonly children: string; readonly testID?: string }) {
  return (
    <AppText variant="caption" tone="secondary" testID={testID}>
      {children}
    </AppText>
  );
}

export function SectionHeader({ title, description }: { readonly title: string; readonly description?: string }) {
  return (
    <View style={{ gap: 4 }}>
      <AppText variant="heading" accessibilityRole="header">
        {title}
      </AppText>
      {description ? <AppText tone="secondary">{description}</AppText> : null}
    </View>
  );
}

/** Structured text for a page-loader failure (`useCursorPagination` / `useAllPages`). */
export function usePageFailureText() {
  const failureText = useFailureText();
  return (error: unknown) => failureText(pageFailure(error));
}

// ---------------------------------------------------------------- hospital time (MOB-OPS-04)

const MINUTE = 60_000;
const subscribeMinute = (onChange: () => void) => {
  const timer = setInterval(onChange, MINUTE);
  return () => clearInterval(timer);
};
const minuteSnapshot = () => Math.floor(Date.now() / MINUTE) * MINUTE;

/**
 * The current instant, rounded down to the minute, as an external store:
 * render stays pure and the value updates once a minute. Used only for
 * presentation hints (e.g. whether a booked interval has ended); the server
 * decides every time-dependent rule.
 */
export function useMinuteClock(): number {
  return useSyncExternalStore(subscribeMinute, minuteSnapshot, minuteSnapshot);
}

/** The authoritative hospital zone of the current context (INT-01). Never the device zone. */
export function useHospitalZone(): HospitalTimezone {
  const state = useSession();
  return state.status === 'ready' ? state.timezone : { status: 'loading' };
}

/**
 * Hospital-local presentation of an instant: in the hospital zone, with the
 * UTC offset added when the wall time is a repeated (fall-back) hour so two
 * moments are never shown identically. Without a hospital zone the shared
 * UTC-labelled text is used, never the device zone.
 */
export function useHospitalTimeText() {
  const { locale, t } = useI18n();
  const zone = useHospitalZone();
  const fallback = useInstantText();
  const iana = zone.status === 'available' ? zone.iana : null;
  return useCallback(
    (at: Instant) => {
      if (!iana) return fallback(at);
      const text = formatInstantInZone(at, locale, iana);
      if (!text) return fallback(at);
      return isRepeatedWallTime(at, iana) ? t('ops.time.withOffset', { time: text, offset: offsetLabel(toHospitalLocal(at, iana).offsetMinutes) }) : text;
    },
    [fallback, iana, locale, t],
  );
}

const ZONE_REASON_KEY: Readonly<Record<string, TranslationKey>> = {
  notInPublishedContract: 'ops.zone.unavailable.notInPublishedContract',
  metadataUnavailable: 'ops.zone.unavailable.metadataUnavailable',
  invalidTimeZone: 'ops.zone.unavailable.invalidTimeZone',
  metadataMismatch: 'ops.zone.unavailable.metadataMismatch',
};

/**
 * Gate for hospital-local CALENDAR work (availability, booking, schedules,
 * exceptions). While the authoritative zone is loading or unavailable the
 * children are not rendered and nothing is requested; the screen says why
 * and offers a retry where one can help.
 */
export function HospitalZoneGate({ testID, children }: { readonly testID: string; readonly children: (zone: string) => ReactNode }) {
  const { t } = useI18n();
  const zone = useHospitalZone();
  const controller = useSessionController();
  if (zone.status === 'loading') return <LoadingState label={t('ops.zone.loading')} testID={`${testID}-zone-loading`} />;
  if (zone.status === 'unavailable') {
    return (
      <View style={{ gap: 12 }} testID={`${testID}-zone-unavailable`}>
        <NotificationBanner tone="warning" title={t('ops.zone.unavailable.title')} message={t(ZONE_REASON_KEY[zone.reason])} />
        {zone.reason === 'metadataUnavailable' ? (
          <SecondaryButton label={t('common.retry')} icon="refresh" onPress={() => void controller.retryMetadata()} testID={`${testID}-zone-retry`} />
        ) : null}
      </View>
    );
  }
  return <>{children(zone.iana)}</>;
}

/** One-line statement of the zone used for every local time on the screen. */
export function HospitalZoneNote({ zone, testID }: { readonly zone: string; readonly testID?: string }) {
  const { t } = useI18n();
  return <InlineMessage tone="info" message={t('ops.zone.note', { zone })} testID={testID} />;
}

/** A record carries its own zone; if it differs from the hospital metadata, say so (never hide it). */
export function ZoneMismatchNotice({ recordZone, hospitalZone, testID }: { readonly recordZone: string; readonly hospitalZone: string; readonly testID?: string }) {
  const { t } = useI18n();
  if (recordZone === hospitalZone) return null;
  return <InlineMessage tone="warning" message={t('ops.zone.recordMismatch', { record: recordZone, hospital: hospitalZone })} testID={testID} />;
}
