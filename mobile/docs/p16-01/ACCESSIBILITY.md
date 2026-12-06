# Accessibility (P16.01)

This document records what is implemented and what is **verified**. It does
not claim WCAG or platform conformance.

## Implemented

| Area | Implementation |
|---|---|
| Accessible names | Buttons use their label; `IconButton` requires `accessibilityLabel` (type-enforced); text fields use the visible label (+ ", required") |
| Roles | `button`, `header`, `progressbar`, `alert`, `radiogroup`/`radio`, `text` on badges |
| States | `disabled`, `busy`, `checked/selected`, `aria-invalid` on fields with errors |
| Live regions | Loading (polite), errors (assertive), field errors (polite) |
| Colour independence | Every status/urgency has icon shape + text; icons are decorative and hidden |
| Contrast | All text pairs ≥ 4.5:1 and UI boundaries ≥ 3:1 in light and dark (token tests) |
| Touch targets | 48dp minimum, 56dp for primary screen actions (tests) |
| Dynamic type | Font scaling never disabled; labels wrap; `Screen` scrolls by default |
| Repeated input | Press guard prevents double submission |
| Errors | Plain-language, translated, with recovery action; raw errors are never shown |

## Automated evidence

* Jest/RNTL tests query by role and accessible name (`getByRole('button', { name })`),
  assert roles, states, hints, live regions, 48dp sizes and contrast ratios.
* Browser accessibility tree of the running showcase (Chromium, web): 15 headings,
  12 buttons, 3 radiogroups with 8 radios, 2 progressbars and 2 textboxes, one reported
  as `"Room number, required" [invalid]` after validation.

## Manual validation still required (not performed)

* VoiceOver (iOS) and TalkBack (Android) on physical devices: reading order,
  focus order, announcement of live regions and busy state.
* Largest system font sizes (iOS AX5, Android 200%) on small devices (320dp width).
* Switch Access / external keyboard focus visibility on native.
* Colour-vision-deficiency review of urgency badges on real displays.
* Native rendering of `expo-symbols` glyphs (verified on web only).
