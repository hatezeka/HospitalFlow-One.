# P16.02 — Accessibility requirements and evidence

Scope: requirements built into the components and verified by automated
tests and web screenshots. **No physical-device or assistive-technology
(TalkBack / VoiceOver / NVDA) validation has been performed.** That remains
a required step before any accessibility claim beyond "designed and tested
in automation".

| Requirement | Implementation | Automated evidence |
|---|---|---|
| Accessible names | Every control is named by its visible label + requirement ("Room, required"); placeholders never name a field | `forms.test.tsx` (names), `variants.test.tsx` |
| Roles and states | checkbox / radio / radiogroup / switch / button / search / progressbar / header / list; `checked`, `selected`, `expanded`, `disabled`, `busy` | forms, collections, display, feedback, patterns tests |
| Errors | Error text with icon, polite live region, announced as hint ("Error: …"); shown after blur, or at once for server errors | `forms.test.tsx`, `variants.test.tsx` |
| Status beyond colour | Badges = icon + text; timeline/checklist states in words; urgency shapes differ | `display.test.tsx`, P16.01 `StatusBadge` tests |
| Touch targets | ≥ 48 px (`touchTarget.minimum`) for inputs, rows, chips, slots, icon buttons | `collections.test.tsx` (row), P16.01 TextField/Button tests |
| Modal focus | `accessibilityViewIsModal` / `aria-modal`; header title; close button; non-dismissible while in flight | `feedback.test.tsx` |
| Announcements | Banners assertive for error/warning; toast announced via `announceForAccessibility`; operation failures assertive | `feedback.test.tsx` |
| Font scaling / long strings | No fixed heights on text containers; `flexShrink`, wrapping, `maxWidth: '100%'`; badge radius fixed for multi-line labels | Screenshots 14–15 (320 px), `variants.test.tsx` |
| Small screens | Stacked action groups; full-width sheets; wrapping chip rows | Screenshots 14–15 at 320 px width |
| Contrast | Only P16.01 semantic tokens (AA-checked in P16.01 token tests); no new colours | P16.01 `tokens.test.ts`, `display.test.tsx` (theme tokens) |
| Light / dark | All colours from the active theme | `display.test.tsx`, screenshots 01–07 (light) / 08–13 (dark) |
| Web keyboard | Controls are `Pressable` / `TextInput` (focusable on react-native-web); inputs keep a visible 2 px focus frame | Manual web run only (screenshots); no automated keyboard-traversal test |
| Decorative content hidden | Initials avatar, backdrop hidden from assistive tech | `display.test.tsx`, `feedback.test.tsx` |

Known gaps: keyboard traversal order and Escape handling on web are not
covered by automated tests; dynamic type at 200 % was not measured on
devices; screen-reader reading order not validated on devices.
