# HospitalFlow One design system (P16.01)

Calm, professional healthcare identity: deep navy for structure, teal for
interaction, clean neutral surfaces, restrained shadows and high-contrast
status indicators. Full values: [DESIGN_TOKENS.md](DESIGN_TOKENS.md).

## Rules

1. **Only semantic tokens in screens.** Literal colours live only in
   `tokens/palette.ts`. Components read `useAppTheme().colors.<role>`.
   Spacing, radius, type, icon and touch sizes come from the theme too.
2. **Colour is never the only signal.** Every status has a distinct icon shape
   and a visible text label, and is announced as one element.
3. **Operational urgency ≠ clinical triage.** `routine / elevated / urgent /
   immediate` describe how fast staff should act on a coordination item. Never
   map triage categories onto it implicitly; features map backend codes explicitly.
4. **One click, with safeguards.** The primary action is visible and large
   (`size="comfortable"`, 56dp). Destructive and clinical actions still need
   explicit confirmation (P16.02), current authorization (backend) and
   version/conflict handling.
5. **Never show success early.** Use the operation-status model; queued
   offline work is shown as *queued – not sent*, never as done.
6. **Text must be allowed to grow.** Font scaling stays on; do not set fixed
   heights on text containers or truncate critical information.

## Components (P16.01 foundation set)

| Component | Notes |
|---|---|
| `Button`, `PrimaryButton`, `SecondaryButton`, `DestructiveButton` | 48dp min (56dp `comfortable`), busy/disabled states, repeated-press guard, label stays visible while busy |
| `IconButton` | 48×48 target, `accessibilityLabel` required by type |
| `AppText` | Typography variants + tone colours, scalable |
| `Screen` | Safe area, canvas colour, scrolls by default (large fonts / small screens) |
| `Card` | Surface + subtle border + low elevation; optional single accessible label |
| `StatusBadge` | `kind: 'feedback'` (success/warning/error/info/neutral) or `kind: 'urgency'` |
| `LoadingState`, `EmptyState`, `ErrorState`, `OfflineState` | Translated defaults, live regions, retry actions |
| `TextField` | Visible label = accessible name, required marker, helper/error text, 48dp |
| `SectionHeading` | Exposed as a header for screen-reader navigation |
| `Icon` | Decorative only (hidden from assistive tech) |
| `usePressGuard` | Hook behind the buttons; reusable for custom pressables |

The full component package (dialogs, confirmation sheets, lists, segmented
controls, toasts…) belongs to **P16.02**.

## Usage examples

```tsx
import { AppProviders } from '@/app-shell/AppProviders';
import { createDevicePreferenceStore } from '@/preferences/device-preference-store';

const store = createDevicePreferenceStore();
export default function Root() {
  return <AppProviders store={store}>{/* navigation */}</AppProviders>;
}
```

```tsx
import { PrimaryButton, StatusBadge, ErrorState, Screen } from '@/design-system/components';
import { useI18n } from '@/localization';
import { toPresentableError } from '@/services/api/errors';

function Example({ send, error }: { send: () => Promise<void>; error?: unknown }) {
  const { t } = useI18n();
  if (error) {
    const e = toPresentableError(error);
    return <ErrorState message={t(e.messageKey)} requestId={e.requestId} onRetry={e.retryable ? send : undefined} />;
  }
  return (
    <Screen>
      <StatusBadge kind="urgency" level="urgent" />
      {/* Returns a promise: the button shows busy and ignores repeated presses until it settles. */}
      <PrimaryButton label={t('showcase.button.primary')} onPress={send} size="comfortable" />
    </Screen>
  );
}
```

```tsx
import { useAppTheme } from '@/design-system/theme/ThemeProvider';

function Divider() {
  const { colors, spacing } = useAppTheme();
  return <View style={{ height: 1, backgroundColor: colors.border.subtle, marginVertical: spacing.md }} />;
}
```

## Themes

`AppThemeProvider` resolves `system | light | dark`. `system` follows
`useColorScheme()` (unknown → light). An explicit choice overrides the OS and
is persisted through the allow-listed preference store. Both themes share
every token key (tested) and every text/background pair meets WCAG AA in both
(tested).
