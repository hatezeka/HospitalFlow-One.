import { useCallback, useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';

import { canPresent, type AccessSnapshot } from '@/access/access-snapshot';
import {
  AppText,
  Card,
  DestructiveButton,
  EmptyState,
  ErrorState,
  IconButton,
  LoadingState,
  OfflineState,
  PrimaryButton,
  RadioGroup,
  Screen,
  SecondaryButton,
  SectionHeading,
  StatusBadge,
  TextField,
  ToastProvider,
} from '@/design-system/components';
import { useAppTheme, useThemePreference } from '@/design-system/theme/ThemeProvider';
import type { ThemePreference } from '@/design-system/theme/theme';
import type { FeedbackTone, OperationalUrgency } from '@/design-system/tokens/semantic-colors';
import type { TypographyVariant } from '@/design-system/tokens/scales';
import { FEATURE_REGISTRY } from '@/features/feature-registry';
import {
  createSyntheticIdentityGateway,
  SYNTHETIC_HOSPITAL_NAMES,
  SYNTHETIC_PROFILES,
  type SyntheticProfileId,
} from '@/fixtures/synthetic/identity-fixtures';
import { useI18n } from '@/localization/LocalizationProvider';
import type { Locale } from '@/localization/locales';
import { loadAccessSnapshot } from '@/services/identity/load-access-snapshot';
import {
  nextOperationStatus,
  OPERATION_PRESENTATION,
  isInFlight,
  type OperationEvent,
  type OperationStatus,
} from '@/services/operations/operation-status';

import { ComponentShowcaseSections } from './ComponentShowcaseSections';

const TONES: readonly FeedbackTone[] = ['success', 'warning', 'error', 'info', 'neutral'];
const URGENCIES: readonly OperationalUrgency[] = ['routine', 'elevated', 'urgent', 'immediate'];
const TYPE_VARIANTS: readonly TypographyVariant[] = ['display', 'title', 'heading', 'body', 'bodyStrong', 'label', 'caption', 'overline'];
/** Fixed synthetic instant so the formatting demo is deterministic. */
const SAMPLE_DATE = new Date(Date.UTC(2026, 11, 6, 14, 30));

type Props = {
  /** Simulated latency of the synthetic actions (tests pass a small value). */
  readonly latencyMs?: number;
};

/**
 * DEVELOPMENT SHOWCASE — renders the real design-system components with
 * synthetic, non-sensitive data. It holds no session, calls no backend and
 * is reachable only through the dev-only `/dev` route group.
 */
export function DesignSystemShowcase(props: Props) {
  return (
    <ToastProvider>
      <ShowcaseContent {...props} />
    </ToastProvider>
  );
}

function ShowcaseContent({ latencyMs = 1200 }: Props) {
  const theme = useAppTheme();
  const { colors, spacing } = theme;
  const { preference, setPreference } = useThemePreference();
  const i18n = useI18n();
  const { t, tp } = i18n;

  // Buttons: accepted-press counter demonstrates repeated-press protection.
  const [accepted, setAccepted] = useState(0);
  const simulate = useCallback(
    () => new Promise<void>((resolve) => setTimeout(resolve, latencyMs)).then(() => setAccepted((n) => n + 1)),
    [latencyMs],
  );

  // Text field validation.
  const [room, setRoom] = useState('');
  const [touched, setTouched] = useState(false);
  const roomError = touched && room.trim() === '' ? t('showcase.input.error') : undefined;

  // Operation outcome demo (client-side status only).
  const [status, setStatus] = useState<OperationStatus>('idle');
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const send = (event: OperationEvent) => setStatus((s) => nextOperationStatus(s, event));
  const startOperation = () => {
    send({ type: 'submit' });
    timers.current.push(setTimeout(() => send({ type: 'accepted' }), latencyMs / 2));
    timers.current.push(setTimeout(() => send({ type: 'serverConfirmed' }), latencyMs));
  };

  // Permission-based presentation with synthetic identities.
  const [profile, setProfile] = useState<SyntheticProfileId>('nurseAndCleaningLead');
  // Results are keyed by profile so a stale load never shows under another profile.
  const [loaded, setLoaded] = useState<{ profile: SyntheticProfileId; snapshot: AccessSnapshot } | null>(null);
  const snapshot: AccessSnapshot = loaded?.profile === profile ? loaded.snapshot : { status: 'unresolved' };
  useEffect(() => {
    let active = true;
    // Multi-hospital identities must choose explicitly; the showcase preselects the first membership.
    void loadAccessSnapshot(createSyntheticIdentityGateway(profile), {
      hospitalNames: SYNTHETIC_HOSPITAL_NAMES,
      preferredHospitalId: SYNTHETIC_PROFILES[profile].hospitals[0]?.hospitalId,
    }).then((next) => {
      if (active) setLoaded({ profile, snapshot: next });
    });
    return () => {
      active = false;
    };
  }, [profile]);

  const swatches: readonly [string, string][] = [
    ['brand.primary', colors.brand.primary],
    ['brand.structural', colors.brand.structural],
    ['background.canvas', colors.background.canvas],
    ['background.surface', colors.background.surface],
    ['text.primary', colors.text.primary],
    ['text.secondary', colors.text.secondary],
    ['border.strong', colors.border.strong],
    ['action.destructive', colors.action.destructive],
    ...TONES.map((tone): [string, string] => [`feedback.${tone}`, colors.feedback[tone].fg]),
    ...URGENCIES.map((u): [string, string] => [`urgency.${u}`, colors.urgency[u].bg]),
  ];

  const resolved = snapshot.status === 'resolved' ? snapshot : null;

  return (
    <Screen testID="design-system-showcase">
      <View
        style={{ backgroundColor: colors.brand.structural, borderRadius: theme.radius.lg, padding: spacing.lg, gap: spacing.xs }}>
        <Text accessibilityRole="header" style={[theme.typography.title, { color: colors.brand.onStructural }]}>
          {t('common.appName')} · {t('showcase.title')}
        </Text>
        <Text style={[theme.typography.caption, { color: colors.brand.onStructural }]}>P16.01 · P16.02</Text>
      </View>
      <StatusBadge kind="feedback" tone="warning" label={t('showcase.synthetic')} testID="synthetic-banner" />

      <SectionHeading title={t('showcase.section.preferences')} />
      <Card>
        <RadioGroup<ThemePreference>
          layout="chips"
          label={t('theme.label')}
          testID="theme-choice"
          value={preference}
          onChange={setPreference}
          options={[
            { value: 'system', label: t('theme.system') },
            { value: 'light', label: t('theme.light') },
            { value: 'dark', label: t('theme.dark') },
          ]}
        />
        <RadioGroup<Locale>
          layout="chips"
          label={t('language.label')}
          testID="locale-choice"
          value={i18n.locale}
          onChange={i18n.setLocale}
          options={[
            { value: 'sq', label: t('language.sq') },
            { value: 'en', label: t('language.en') },
          ]}
        />
      </Card>

      <SectionHeading title={t('showcase.section.colors')} />
      <Card>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          {swatches.map(([name, value]) => (
            <View key={name} style={{ width: 148, flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              <View
                style={{ width: 28, height: 28, borderRadius: theme.radius.sm, backgroundColor: value, borderWidth: 1, borderColor: colors.border.default }}
              />
              <View style={{ flexShrink: 1 }}>
                <AppText variant="caption">{name}</AppText>
                <AppText variant="caption" tone="tertiary">
                  {value}
                </AppText>
              </View>
            </View>
          ))}
        </View>
      </Card>

      <SectionHeading title={t('showcase.section.typography')} />
      <Card>
        {TYPE_VARIANTS.map((variant) => (
          <AppText key={variant} variant={variant}>
            {variant} · {t('showcase.card.title')}
          </AppText>
        ))}
      </Card>

      <SectionHeading title={t('showcase.section.buttons')} />
      <Card>
        <PrimaryButton label={t('showcase.button.primary')} icon="add" onPress={() => undefined} size="comfortable" />
        <SecondaryButton label={t('showcase.button.secondary')} onPress={() => undefined} />
        <DestructiveButton label={t('showcase.button.destructive')} onPress={() => undefined} />
        <PrimaryButton label={t('showcase.button.disabled')} disabled />
        <PrimaryButton label={t('showcase.button.async')} onPress={simulate} testID="async-button" />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <IconButton icon="refresh" accessibilityLabel={t('showcase.button.refresh')} onPress={simulate} />
          <AppText tone="secondary" testID="press-count">
            {tp('showcase.pressCount', accepted)}
          </AppText>
        </View>
      </Card>

      <SectionHeading title={t('showcase.section.cards')} />
      <Card accessibilityLabel={`${t('showcase.card.title')}. ${t('urgency.urgent')}. ${t('showcase.card.body')}`}>
        <AppText variant="heading">{t('showcase.card.title')}</AppText>
        <StatusBadge kind="urgency" level="urgent" />
        <AppText tone="secondary">{t('showcase.card.body')}</AppText>
      </Card>

      <SectionHeading title={t('showcase.section.status')} />
      <Card>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          {TONES.map((tone) => (
            <StatusBadge key={tone} kind="feedback" tone={tone} label={t(`feedback.${tone}`)} />
          ))}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          {URGENCIES.map((level) => (
            <StatusBadge key={level} kind="urgency" level={level} />
          ))}
        </View>
      </Card>

      <SectionHeading title={t('showcase.section.inputs')} />
      <Card>
        <TextField
          label={t('showcase.input.label')}
          helperText={t('showcase.input.helper')}
          errorText={roomError}
          value={room}
          onChangeText={setRoom}
          onBlur={() => setTouched(true)}
          required
          keyboardType="numbers-and-punctuation"
          testID="room-field"
        />
        <TextField label={t('showcase.button.disabled')} value="2.14" onChangeText={() => undefined} disabled />
      </Card>

      <SectionHeading title={t('showcase.section.states')} />
      <Card>
        <LoadingState label={t('showcase.loading')} />
      </Card>
      <Card>
        <EmptyState action={{ label: t('showcase.button.primary'), onPress: () => undefined }} />
      </Card>
      <Card>
        <ErrorState requestId="5e000000-0000-4000-8000-00000000e001" onRetry={() => undefined} />
      </Card>
      <Card>
        <OfflineState onRetry={() => undefined} />
      </Card>

      <SectionHeading title={t('showcase.section.operations')} />
      <Card>
        <StatusBadge
          kind="feedback"
          tone={OPERATION_PRESENTATION[status].tone}
          label={t(OPERATION_PRESENTATION[status].labelKey)}
          testID="operation-status"
        />
        <PrimaryButton
          label={t('showcase.operation.start')}
          onPress={startOperation}
          loading={isInFlight(status)}
          disabled={status === 'confirmed'}
          testID="operation-start"
        />
        <SecondaryButton
          label={t('showcase.operation.queue')}
          onPress={() => send({ type: 'offline' })}
          disabled={status !== 'idle'}
          testID="operation-offline"
        />
        <SecondaryButton label={t('showcase.operation.reset')} onPress={() => send({ type: 'reset' })} testID="operation-reset" />
      </Card>

      <SectionHeading title={t('showcase.section.access')} description={t('showcase.access.disclaimer')} />
      <Card>
        <RadioGroup<SyntheticProfileId>
          layout="chips"
          label={t('showcase.access.fixture')}
          testID="profile-choice"
          value={profile}
          onChange={setProfile}
          options={[
            { value: 'nurseAndCleaningLead', label: 'Nurse + Cleaning' },
            { value: 'patient', label: 'Patient' },
            { value: 'hospitalAdmin', label: 'Hospital admin' },
          ]}
        />
        {resolved ? (
          <View style={{ gap: spacing.xs }}>
            <AppText>{t('showcase.access.identity', { name: resolved.profile.displayName })}</AppText>
            <AppText tone="secondary">
              {t('showcase.access.hospital', {
                name:
                  resolved.memberships.find((m) => m.hospitalId === resolved.selectedHospitalId)?.displayName ?? '—',
              })}
            </AppText>
            {resolved.permissions && resolved.permissions.unknown.length > 0 ? (
              <AppText tone="warning" testID="unknown-codes">
                {tp('showcase.access.unknown', resolved.permissions.unknown.length)}
              </AppText>
            ) : null}
            {FEATURE_REGISTRY.map((feature) => {
              const visible = canPresent(snapshot, feature.entryRequirement);
              return (
                <View
                  key={feature.id}
                  testID={`feature-${feature.id}`}
                  style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, flexWrap: 'wrap' }}>
                  <AppText style={{ flexShrink: 1 }}>
                    {t(feature.titleKey)} · {feature.plannedPackage}
                  </AppText>
                  <StatusBadge
                    kind="feedback"
                    tone={visible ? 'success' : 'neutral'}
                    label={visible ? t('showcase.access.visible') : t('showcase.access.hidden')}
                  />
                </View>
              );
            })}
          </View>
        ) : (
          <LoadingState />
        )}
      </Card>

      <SectionHeading title={t('showcase.section.formatting')} />
      <Card>
        <AppText testID="formatted-date">
          {t('showcase.format.date', { value: i18n.formatDateTime(SAMPLE_DATE, { dateStyle: 'long', timeStyle: 'short', timeZone: 'UTC' }) })}
        </AppText>
        <AppText testID="formatted-number">
          {t('showcase.format.number', { value: i18n.formatNumber(12345.67) })}
        </AppText>
      </Card>

      <ComponentShowcaseSections latencyMs={latencyMs} />
    </Screen>
  );
}
