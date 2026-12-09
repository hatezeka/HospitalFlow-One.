import type { ReactNode } from 'react';
import { View } from 'react-native';

import { InboxShortcut } from '@/features/communication/InboxShortcut';
import { AppText } from '@/design-system/components/AppText';
import { PrimaryButton, SecondaryButton } from '@/design-system/components/Button';
import { ListRow } from '@/design-system/components/collections/Collections';
import { DetailList, InfoCard, ProfileSummary } from '@/design-system/components/display/Display';
import { InlineMessage, NotificationBanner } from '@/design-system/components/feedback/Feedback';
import { IconButton } from '@/design-system/components/IconButton';
import { Screen } from '@/design-system/components/Screen';
import { EmptyState } from '@/design-system/components/StateViews';
import { useAppTheme } from '@/design-system/theme/ThemeProvider';
import { useI18n } from '@/localization/LocalizationProvider';
import type { SessionState } from '@/session/session-controller';
import { useSession, useSessionController } from '@/session/SessionProvider';

import { hospitalLabel } from '../hospital-label';
import {
  canEnterWorkspace,
  deferredFeatures,
  isWorkspaceId,
  presentableOperations,
  visibleWorkspaces,
  workspaceById,
} from '../workspace-catalog';
import { PreferenceControls, ScreenTitle, SignOutButton } from './shared';

type Ready = Extract<SessionState, { status: 'ready' }>;

export function useReady(): Ready | null {
  const state = useSession();
  return state.status === 'ready' ? state : null;
}

/** Header shared by every authorized screen: who, where, and the account entry. */
export function WorkspaceHeader({ onOpenAccount }: { readonly onOpenAccount: () => void }) {
  const ready = useReady();
  const { t } = useI18n();
  const theme = useAppTheme();
  if (!ready) return null;
  const membership = ready.memberships.find((m) => m.hospitalId === ready.hospitalId)!;
  return (
    <View
      style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}
      accessibilityRole="summary"
      testID="workspace-header">
      <View style={{ flex: 1, gap: theme.spacing.xxs }}>
        <AppText variant="bodyStrong" numberOfLines={2}>
          {ready.identity.profile.displayName}
        </AppText>
        <AppText variant="caption" tone="secondary" numberOfLines={2} testID="workspace-header-hospital">
          {/* The unnamed fallback already reads "Hospital <ref>"; prefix only a real name.
              P16.06.01: the authoritative name comes from GET /hospitals/context/metadata. */}
          {ready.hospital.status === 'available'
            ? t('workspace.header.hospital', { hospital: ready.hospital.name })
            : membership.displayName
              ? t('workspace.header.hospital', { hospital: membership.displayName })
              : hospitalLabel(t, membership)}
        </AppText>
      </View>
      <IconButton icon="person" accessibilityLabel={t('nav.account')} onPress={onOpenAccount} testID="open-account" />
    </View>
  );
}

export function AuthorizedScreen({ children, onOpenAccount, testID }: { readonly children: ReactNode; readonly onOpenAccount: () => void; readonly testID: string }) {
  // Defence in depth: the route guard already requires `ready`, but nothing
  // protected renders even for one frame in any other state.
  const ready = useReady();
  if (!ready) return null;
  return (
    <Screen testID={testID}>
      <WorkspaceHeader onOpenAccount={onOpenAccount} />
      <InboxShortcut />
      {children}
    </Screen>
  );
}

export function WorkspaceHomeScreen({
  onOpenWorkspace,
  onOpenAccount,
}: {
  readonly onOpenWorkspace: (id: string) => void;
  readonly onOpenAccount: () => void;
}) {
  const ready = useReady();
  const { t, tp } = useI18n();
  const theme = useAppTheme();
  if (!ready) return null;
  const workspaces = visibleWorkspaces(ready.permissions);
  const deferred = deferredFeatures(ready.permissions);

  return (
    <AuthorizedScreen onOpenAccount={onOpenAccount} testID="screen-workspace-home">
      <ScreenTitle title={t('workspace.home.title')} subtitle={t('workspace.home.subtitle')} />
      {ready.permissions.unknown.length > 0 ? (
        <InlineMessage tone="info" message={tp('workspace.unknownPermissions', ready.permissions.unknown.length)} testID="unknown-permissions" />
      ) : null}
      {workspaces.length === 0 ? (
        <EmptyState title={t('workspace.none.title')} body={t('workspace.none.body')} testID="workspace-none" />
      ) : (
        <View style={{ gap: theme.spacing.sm }} accessibilityRole="list" testID="workspace-list">
          {workspaces.map((w) => (
            <ListRow
              key={w.id}
              title={t(w.titleKey)}
              subtitle={t(w.descriptionKey)}
              icon={w.icon}
              onPress={() => onOpenWorkspace(w.id)}
              testID={`workspace-${w.id}`}
            />
          ))}
        </View>
      )}
      {deferred.length > 0 ? (
        <View style={{ gap: theme.spacing.sm }} testID="deferred-list">
          <AppText variant="heading" accessibilityRole="header">
            {t('workspace.deferred.title')}
          </AppText>
          <AppText tone="secondary">{t('workspace.deferred.body')}</AppText>
          {deferred.map((f) => (
            <ListRow
              key={f.id}
              title={t(f.titleKey)}
              status={{ label: t('workspace.deferred.status'), tone: 'neutral' }}
              icon="pending"
              testID={`deferred-${f.id}`}
            />
          ))}
        </View>
      ) : null}
    </AuthorizedScreen>
  );
}

export function AccessDenied({ onGoHome }: { readonly onGoHome: () => void }) {
  const { t } = useI18n();
  return (
    <View testID="access-denied" style={{ gap: 16 }}>
      <NotificationBanner tone="warning" title={t('access.denied.title')} message={t('access.denied.body')} />
      <PrimaryButton label={t('nav.home')} onPress={onGoHome} testID="access-denied-home" />
    </View>
  );
}

/**
 * Workspace layout (shell only). Entry is re-checked here, so a deep link to a
 * workspace the user may not use shows "access denied" and nothing else.
 */
export function WorkspaceAreaScreen({
  area,
  onGoHome,
  onOpenAccount,
}: {
  readonly area: unknown;
  readonly onGoHome: () => void;
  readonly onOpenAccount: () => void;
}) {
  const ready = useReady();
  const { t } = useI18n();
  if (!ready) return null;
  if (!isWorkspaceId(area) || !canEnterWorkspace(ready.permissions, area)) {
    return (
      <AuthorizedScreen onOpenAccount={onOpenAccount} testID="screen-workspace-denied">
        <AccessDenied onGoHome={onGoHome} />
      </AuthorizedScreen>
    );
  }
  const workspace = workspaceById(area);
  const allowed = presentableOperations(ready.permissions, workspace);
  return (
    <AuthorizedScreen onOpenAccount={onOpenAccount} testID={`screen-workspace-${area}`}>
      <ScreenTitle title={t(workspace.titleKey)} subtitle={t(workspace.descriptionKey)} />
      <InfoCard
        title={t('workspace.area.capabilities', { allowed: allowed.length, total: workspace.operations.length })}
        icon="verified"
        status={{ label: t('workspace.area.shellStatus'), tone: 'info' }}>
        <AppText tone="secondary">{t('workspace.area.deliveredIn', { package: workspace.plannedPackage })}</AppText>
      </InfoCard>
      <AppText variant="caption" tone="secondary">
        {t('access.presentationOnly')}
      </AppText>
      <SecondaryButton label={t('nav.home')} onPress={onGoHome} testID="workspace-home" />
    </AuthorizedScreen>
  );
}

export function AccountScreen({ onGoHome }: { readonly onGoHome: () => void }) {
  const ready = useReady();
  const controller = useSessionController();
  const { t } = useI18n();
  if (!ready) return null;
  const membership = ready.memberships.find((m) => m.hospitalId === ready.hospitalId)!;
  return (
    <Screen testID="screen-account">
      <ScreenTitle title={t('nav.account')} />
      <ProfileSummary name={ready.identity.profile.displayName} detail={ready.identity.email ?? undefined} />
      <DetailList
        items={[
          { label: t('account.hospital'), value: ready.hospital.status === 'available' ? ready.hospital.name : hospitalLabel(t, membership) },
          {
            label: t('account.timezone'),
            value:
              ready.timezone.status === 'available'
                ? ready.timezone.iana
                : ready.timezone.status === 'loading'
                  ? t('account.timezone.loading')
                  : ready.timezone.reason === 'notInPublishedContract'
                    ? t('account.timezone.unavailable')
                    : t('account.timezone.failed'),
          },
        ]}
      />
      {ready.memberships.length > 1 ? (
        <SecondaryButton label={t('nav.switchHospital')} icon="refresh" onPress={() => controller.chooseAnotherHospital()} testID="switch-hospital" />
      ) : null}
      <PreferenceControls testID="account-preferences" />
      <SecondaryButton label={t('nav.home')} onPress={onGoHome} testID="account-home" />
      <SignOutButton />
    </Screen>
  );
}
