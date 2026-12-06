# Design-token reference (generated)

Generated from `src/design-system/tokens/*.ts` by the P16.01 documentation step. Contrast ratios are computed with the same WCAG formula the token tests use.

## Semantic colours

| Role | Light | Dark |
|---|---|---|
| `brand.primary` | `#0A6767` | `#6FCFC8` |
| `brand.primaryPressed` | `#085A5A` | `#A7E3DE` |
| `brand.onPrimary` | `#FFFFFF` | `#071A2E` |
| `brand.structural` | `#0B2540` | `#122130` |
| `brand.onStructural` | `#FFFFFF` | `#F7F9FA` |
| `background.canvas` | `#F7F9FA` | `#08111B` |
| `background.surface` | `#FFFFFF` | `#0C1824` |
| `background.surfaceRaised` | `#FFFFFF` | `#122130` |
| `background.surfaceSunken` | `#F0F3F5` | `#08111B` |
| `text.primary` | `#111C27` | `#F7F9FA` |
| `text.secondary` | `#46576A` | `#C9D3DA` |
| `text.tertiary` | `#5D6E7C` | `#A9B6C0` |
| `text.inverse` | `#FFFFFF` | `#071A2E` |
| `text.link` | `#085A5A` | `#6FCFC8` |
| `text.disabled` | `#5D6E7C` | `#8292A0` |
| `border.subtle` | `#E2E8EC` | `#1A2C3E` |
| `border.default` | `#C9D3DA` | `#24394E` |
| `border.strong` | `#8292A0` | `#8292A0` |
| `border.focus` | `#0A6767` | `#6FCFC8` |
| `action.secondaryBg` | `#DDF3F1` | `#1A2C3E` |
| `action.secondaryBgPressed` | `#A7E3DE` | `#24394E` |
| `action.secondaryFg` | `#064747` | `#A7E3DE` |
| `action.destructive` | `#B3261E` | `#F4A09A` |
| `action.destructivePressed` | `#8C1D18` | `#FDE8E6` |
| `action.onDestructive` | `#FFFFFF` | `#071A2E` |
| `action.disabledBg` | `#E2E8EC` | `#1A2C3E` |
| `action.disabledFg` | `#46576A` | `#A9B6C0` |
| `feedback.success.fg` | `#0F5A36` | `#7BD7A4` |
| `feedback.success.bg` | `#E2F5EA` | `#0F2C1F` |
| `feedback.success.border` | `#146C43` | `#7BD7A4` |
| `feedback.warning.fg` | `#7A4300` | `#F4C762` |
| `feedback.warning.bg` | `#FFF3D4` | `#30240A` |
| `feedback.warning.border` | `#8F5100` | `#F4C762` |
| `feedback.error.fg` | `#8C1D18` | `#F4A09A` |
| `feedback.error.bg` | `#FDE8E6` | `#3B1513` |
| `feedback.error.border` | `#B3261E` | `#F4A09A` |
| `feedback.info.fg` | `#174A8F` | `#93BDF3` |
| `feedback.info.bg` | `#E5EFFB` | `#13294A` |
| `feedback.info.border` | `#1D5FB8` | `#93BDF3` |
| `feedback.neutral.fg` | `#334354` | `#C9D3DA` |
| `feedback.neutral.bg` | `#F0F3F5` | `#122130` |
| `feedback.neutral.border` | `#8292A0` | `#8292A0` |
| `urgency.routine.fg` | `#334354` | `#C9D3DA` |
| `urgency.routine.bg` | `#F0F3F5` | `#122130` |
| `urgency.routine.border` | `#8292A0` | `#8292A0` |
| `urgency.elevated.fg` | `#7A4300` | `#F4C762` |
| `urgency.elevated.bg` | `#FFF3D4` | `#30240A` |
| `urgency.elevated.border` | `#8F5100` | `#F4C762` |
| `urgency.urgent.fg` | `#8E3A0B` | `#F8A872` |
| `urgency.urgent.bg` | `#FDEBDD` | `#3A1E0E` |
| `urgency.urgent.border` | `#8E3A0B` | `#F8A872` |
| `urgency.immediate.fg` | `#FFFFFF` | `#071A2E` |
| `urgency.immediate.bg` | `#B3261E` | `#F4A09A` |
| `urgency.immediate.border` | `#8C1D18` | `#FDE8E6` |
| `shadow` | `#071A2E` | `#000000` |

## Key contrast ratios

| Pair | Light | Dark |
|---|---|---|
| text.primary on canvas | 16.31:1 | 17.97:1 |
| text.secondary on surface | 7.42:1 | 11.79:1 |
| text.tertiary on surface | 5.27:1 | 8.65:1 |
| onPrimary on primary | 6.67:1 | 9.56:1 |
| onDestructive on destructive | 6.54:1 | 8.65:1 |
| disabledFg on disabledBg | 6.00:1 | 6.88:1 |
| border.strong on surface (non-text) | 3.20:1 | 5.61:1 |
| feedback.success fg/bg | 7.29:1 | 8.64:1 |
| feedback.warning fg/bg | 7.23:1 | 9.54:1 |
| feedback.error fg/bg | 7.75:1 | 7.94:1 |
| feedback.info fg/bg | 7.49:1 | 7.49:1 |
| urgency.routine fg/bg | 9.10:1 | 10.74:1 |
| urgency.elevated fg/bg | 7.23:1 | 9.54:1 |
| urgency.urgent fg/bg | 6.56:1 | 7.90:1 |
| urgency.immediate fg/bg | 6.54:1 | 8.65:1 |

## Spacing (logical px)

| Token | Value |
|---|---|
| `none` | 0 |
| `xxs` | 2 |
| `xs` | 4 |
| `sm` | 8 |
| `md` | 12 |
| `lg` | 16 |
| `xl` | 24 |
| `xxl` | 32 |
| `xxxl` | 48 |

## Radius

| Token | Value |
|---|---|
| `none` | 0 |
| `sm` | 6 |
| `md` | 10 |
| `lg` | 14 |
| `pill` | 999 |

## Font weight

| Token | Value |
|---|---|
| `regular` | 400 |
| `medium` | 500 |
| `semibold` | 600 |
| `bold` | 700 |

## Typography

| Token | Value |
|---|---|
| `display` | `{"fontSize":28,"lineHeight":34,"fontWeight":"700"}` |
| `title` | `{"fontSize":22,"lineHeight":28,"fontWeight":"700"}` |
| `heading` | `{"fontSize":18,"lineHeight":24,"fontWeight":"600"}` |
| `body` | `{"fontSize":16,"lineHeight":24,"fontWeight":"400"}` |
| `bodyStrong` | `{"fontSize":16,"lineHeight":24,"fontWeight":"600"}` |
| `label` | `{"fontSize":15,"lineHeight":20,"fontWeight":"600"}` |
| `caption` | `{"fontSize":13,"lineHeight":18,"fontWeight":"400"}` |
| `overline` | `{"fontSize":12,"lineHeight":16,"fontWeight":"700","letterSpacing":0.6}` |

## Icon size

| Token | Value |
|---|---|
| `sm` | 16 |
| `md` | 20 |
| `lg` | 24 |
| `xl` | 32 |

## Touch target

| Token | Value |
|---|---|
| `minimum` | 48 |
| `comfortable` | 56 |

## Motion

| Token | Value |
|---|---|
| `pressCooldownMs` | 600 |

Elevation levels: none, low, medium (see `createTheme` in `theme/theme.ts`).
