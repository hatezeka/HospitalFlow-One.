# Localization guide (sq / en)

* Locales: `sq` (default, base resource) and `en`. Intl tags `sq-AL`, `en-GB`.
* Resources: `src/localization/resources/sq.ts` (base, `as const`) and `en.ts`
  typed as `Record<TranslationKey, string>`. A missing English key is a
  **compile error**. Tests also check: no empty strings, identical
  `{placeholders}` in both languages, complete `_one/_other` plural pairs.
* Start-up locale: stored preference → `initialLocale` prop → device locale
  (`Intl…resolvedOptions().locale`, e.g. `sq-XK` → `sq`) → `sq`.
* Fallback chain: requested locale → `sq` → `en`. If no resource has the key,
  the key itself is shown (never a blank label) and `onMissing` is called.
  In development each gap is warned once.
* `t(key, values)` interpolates `{name}`; unknown placeholders stay visible.
  `tp(baseKey, count)` chooses `_one`/`_other` with `Intl.PluralRules`.
* `formatDateTime(value, options)` and `formatNumber(value)` use the active
  locale; invalid inputs render as an empty string.

## Internal codes vs. labels

Permission codes, lifecycle states and backend error identifiers are machine
values and are **never** put through `t()` or stored as translations. Code
maps them explicitly to display keys, e.g. `ERROR_MESSAGE_KEY` in
`services/api/errors.ts` and `OPERATION_PRESENTATION` in
`services/operations/operation-status.ts`. Unknown codes map to a generic label.

## Adding text

1. Add the key to `sq.ts` (Albanian first, professional healthcare wording).
2. Add the same key to `en.ts` (the compiler will insist).
3. Use `t('your.key')` via `useI18n()`.
4. `npm test` re-checks completeness and placeholders.

Terminology used: *Kujdesi infermieror*, *Urgjenca operative*, *Rutinë / E
rritur / Urgjente / E menjëhershme*, *Në pritje të konfirmimit*, *Në radhë –
ende e padërguar*. A native-speaker clinical-terminology review is still
recommended before release.
