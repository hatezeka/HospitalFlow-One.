import { View } from 'react-native';

import { AppText } from '@/design-system/components/AppText';
import { SecondaryButton } from '@/design-system/components/Button';
import { RadioGroup } from '@/design-system/components/forms/SelectionControls';
import { useAppTheme, useThemePreference } from '@/design-system/theme/ThemeProvider';
import type { ThemePreference } from '@/design-system/theme/theme';
import { useI18n } from '@/localization/LocalizationProvider';
import type { Locale } from '@/localization/locales';
import { useSessionController } from '@/session/SessionProvider';

/**
 * HospitalFlow One brand mark. Adapted from `master` src/components/Logo.tsx
 * (a building with a cross, four windows and a mint door, drawn with Views on
 * a 52 x 52 grid). The brand colours are fixed artwork, not theme tokens.
 */
export function BrandMark({ size = 52 }: { readonly size?: number }) {
  const k = size / 52;
  const px = (v: number) => v * k;
  const blue = '#3276A9';
  const box = (left: number, top: number, width: number, height: number, color: string, radius = 0) => ({
    position: 'absolute' as const,
    left: px(left),
    top: px(top),
    width: px(width),
    height: px(height),
    borderRadius: px(radius),
    backgroundColor: color,
  });
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel="HospitalFlow One"
      style={{ width: size, height: size, borderRadius: px(15), backgroundColor: blue, overflow: 'hidden' }}>
      <View style={box(13, 16, 26, 26, '#FFFFFF', 3)} />
      <View style={box(21, 9, 10, 10, '#FFFFFF', 2)} />
      <View style={box(24.5, 11, 3, 6, blue)} />
      <View style={box(23, 12.5, 6, 3, blue)} />
      {[
        [17, 21],
        [30, 21],
        [17, 30],
        [30, 30],
      ].map(([l, t]) => (
        <View key={`${l}-${t}`} style={box(l, t, 5, 5, blue, 1)} />
      ))}
      <View style={box(23, 33, 6, 9, '#9FE1CB', 1)} />
    </View>
  );
}

/** Theme and language, available before and after sign-in (stored as preferences only). */
export function PreferenceControls({ testID }: { readonly testID?: string }) {
  const { t, locale, setLocale } = useI18n();
  const { preference, setPreference } = useThemePreference();
  const theme = useAppTheme();
  return (
    <View style={{ gap: theme.spacing.md }} testID={testID}>
      <RadioGroup<Locale>
        label={t('language.label')}
        layout="chips"
        value={locale}
        onChange={setLocale}
        options={[
          { value: 'sq', label: t('language.sq') },
          { value: 'en', label: t('language.en') },
        ]}
      />
      <RadioGroup<ThemePreference>
        label={t('theme.label')}
        layout="chips"
        value={preference}
        onChange={setPreference}
        options={[
          { value: 'system', label: t('theme.system') },
          { value: 'light', label: t('theme.light') },
          { value: 'dark', label: t('theme.dark') },
        ]}
      />
    </View>
  );
}

export function SignOutButton({ testID = 'sign-out' }: { readonly testID?: string }) {
  const controller = useSessionController();
  const { t } = useI18n();
  return <SecondaryButton label={t('nav.signOut')} icon="close" onPress={() => controller.signOut('signedOut')} testID={testID} />;
}

export function ScreenTitle({ title, subtitle }: { readonly title: string; readonly subtitle?: string }) {
  const theme = useAppTheme();
  return (
    <View style={{ gap: theme.spacing.xs }}>
      <AppText variant="title" accessibilityRole="header">
        {title}
      </AppText>
      {subtitle ? <AppText tone="secondary">{subtitle}</AppText> : null}
    </View>
  );
}
