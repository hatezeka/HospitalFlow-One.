# P16.02 — Component catalog

All components extend the single P16.01 design system
(`src/design-system`). They use the existing semantic tokens
(`useAppTheme()`), the existing sq/en resources (`useI18n()`) and the
P16.01 operation model. No second design system, no new dependency.

Import path: `@/design-system/components` (generic) and
`@/design-system/patterns/hospital` (hospital presentation patterns).

## Reused P16.01 foundations (unchanged API)

`AppText`, `Button` / `PrimaryButton` / `SecondaryButton` /
`DestructiveButton` (600 ms press cooldown, async lock), `IconButton`,
`Card`, `Screen`, `SectionHeading`, `StatusBadge`, `EmptyState`,
`ErrorState`, `LoadingState`, `OfflineState`, `Icon`, `TextField`,
`AppThemeProvider`, `LocalizationProvider`, `AppProviders`,
`OPERATION_PRESENTATION` / `isInFlight`, `toPresentableError`.

Extended (backwards compatible):

| Component | Extension |
|---|---|
| `TextField` | Built on `FormField`; new `optional`, `loading`, `multiline`, `numberOfLines`, `leading`, `trailing`, `inputMode`, `autoCorrect`, `accessibilityRole`; character counter for multi-line fields with a contract `maxLength`; web focus outline handled by the frame. Existing props and the 48 px input target are unchanged. |
| `StatusBadge` | Radius `lg` instead of `pill`, so long or enlarged labels wrap inside a rounded rectangle instead of a clipping ellipse (found in P16.02 screenshots). |
| `Icon` | 20 new semantic glyphs (search, chevrons, check/radio states, calendar, clock, person, team, bed, ambulance, verified, pending, filter, sort, history). |
| Showcase `ChoiceGroup` | Removed; replaced by `RadioGroup layout="chips"` with the same test IDs (the P16.01 file itself said this belonged to P16.02). |

## Forms (`components/forms/`)

| Component | Purpose | Key props |
|---|---|---|
| `FormField`, `useFieldPresentation`, `RequirementIndicator`, `FieldMessage` | Shared label / required–optional marker / helper / error (icon + live region) for every control | `label`, `requirement`, `helperText`, `errorText`, `loading`, `disabled` |
| `TextField`, `MultilineField` | Text and multi-line text | see above |
| `SearchField` | Search with clear button and explicit submit | `value`, `onChangeText`, `onSubmit` |
| `SelectField<T>` | Single choice via bottom sheet; unknown value shown as "Unknown value" | `options`, `value: T \| null`, `loading` |
| `Checkbox`, `RadioGroup<T>` (`list` / `chips`), `SwitchField` | Selection controls with proper roles/states; no silent default | `value: T \| null`, `options[].disabled`, `errorText` |
| `NumericField` | Number entry; emits `number \| null`; bounds only when supplied by the caller (from the API schema) | `min`, `max`, `integer`, `unit` |
| `DateField` | **Calendar date** (`LocalDate`, `YYYY-MM-DD`, no zone), typed as `DD.MM.YYYY` (sq) / `DD/MM/YYYY` (en) | `min`, `max` |
| `TimeField` | **Wall-clock time** (`LocalTime`, `HH:mm`, 24 h, no zone) | — |
| `date-time-values` | Branded `LocalDate` / `LocalTime` / `Instant` (ISO with `Z`/offset), guards, parsing, `formatLocalDate` (UTC-pinned, never shifts), `formatInstant` (explicit `timeZone`) | — |

## Display (`components/display/`)

`InfoCard`, `SummaryMetric`, `DetailRow` / `DetailList` (empty → "Not
provided"), `ProfileSummary` (initials decorative, no contact details),
`Timeline` (state in words: Recorded / In progress / Pending),
`ActivityItem`, `ProgressIndicator` (progressbar with min/max/now, clamped),
`Checklist` (Done / Not done in text), `ExpandableSection` (`expanded`
state). Status values use `PresentedStatus { label, tone }`.

## Lists (`components/collections/`, `services/pagination/`)

| Item | Purpose |
|---|---|
| `ListRow` | One accessible element; button with chevron when pressable (≥ 48 px) |
| `FilterChips` | Explicit, server-supported filters; count and "Clear filters" |
| `SortControl` | Shows "Sorted by: …"; sheet with radio options |
| `CollectionList<T>` | First-load loading / error / empty / offline, rows (stable keys), stale-offline and refresh-error notices, explicit "Show more" with guarded end-reached, end-of-list text; virtualised (FlatList) or plain |
| `useCursorPagination` | Signed-cursor contract client: opaque cursor echoed verbatim, limit 1..100 (default 20), page validation, no duplicate load-more, stale-query discard, abort on change/unmount, no auto-retry, memory only |
| `cursor-pagination` | `clampLimit`, `validatePage`, `appendUnique`, `PaginationContractError` |

## Actions and feedback (`components/feedback/`)

| Component | Behaviour |
|---|---|
| `ActionGroup` | Stacked (default, mobile) or inline action layout |
| `ConfirmDialog` | Explicit confirmation; non-dismissible and buttons disabled while in flight; never shows success itself; no confirm after `outcomeUnknown` / `conflict` (only "Check current state"); confirm after `failed` only if `retrySafe`; optional acknowledgement |
| `DestructiveConfirmDialog` | Destructive styling + mandatory acknowledgement |
| `ModalSheet` | Bottom sheet or centred dialog; `accessibilityViewIsModal`; `dismissible={false}` blocks backdrop, back button and close |
| `NotificationBanner` | Persistent; errors/warnings assertive, others polite; actions; dismiss |
| `InlineMessage`, `OfflineBanner`, `LoadingOverlay` | Inline status, explicit offline retry, busy progress overlay |
| `OperationFeedback` | Presents the 8 client operation states; retry only for retry-safe failures; verify for unknown/conflict; never automatic |
| `ToastProvider` / `useToast` | One transient message; `notifyOperation` uses the success message only for `confirmed`; screen-reader announcement |

## Hospital presentation patterns (`patterns/hospital/`)

Published contract values (verified against `docs/architecture/openapi.json`
by `lifecycle-values.test.ts`): `WorkflowTaskStatusBadge`,
`PriorityIndicator` (workflow priority → operational urgency, never
`immediate`), `VerificationStateView` (verified mark only for `APPROVED`),
`ServiceRequestProgress`, `AssignmentSummary`, `CareTeamList`,
`EncounterSummary`.

No published contract — caller supplies already mapped status:
`RoomBedSummary`, `AppointmentSummary` (`LocalDate` + `LocalTime`),
`CalendarSlot` (selecting does not book), `AmbulanceAvailability`.

Any value outside the published lists renders as **"Unknown value"** —
never coerced, never guessed.
