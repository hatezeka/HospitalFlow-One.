# P16.02 → P16.03 handoff

P16.03 has **not** started. This note lists what P16.03 (role navigation and
screens) can rely on and what it must still resolve.

## Ready to use

* Complete form, display, list, feedback and hospital-pattern components
  (see [COMPONENT_CATALOG.md](COMPONENT_CATALOG.md), [USAGE.md](USAGE.md)).
* `useCursorPagination` for every list endpoint with `meta.pagination`.
* `lifecycle-values.ts` for presenting published workflow / verification /
  encounter values, contract-checked by tests.
* Confirmation / operation-feedback pattern aligned with the P16.01 model.

## Prerequisites before P16.03 screens

1. **Publication of P16.02** — currently uncommitted; needs separate authorization.
2. **Explicit P16.03 phase authorization.**
3. Mount `ToastProvider` once inside `AppProviders` at the root layout
   (today only the showcase mounts it).
4. A typed API client for the P07 endpoints (generated from OpenAPI) that
   returns `CursorPage` and maps HTTP errors to `toPresentableError`.
5. Decide the hospital time zone source for `formatInstant` (per hospital
   setting vs device) — not defined in the published contract.
6. Rooms/beds, appointments and ambulances have **no published contract**;
   their screens must wait for one (no legacy Supabase business tables).
7. Optional: split `showcase.*` strings into a dev-only resource so they no
   longer ship in release bundles.

## Open validation items (carry forward)

* Device / simulator runs on Android and iOS; TalkBack / VoiceOver checks.
* Web keyboard traversal and Escape behaviour automated tests.
* Native-speaker review of new Albanian strings.
* Master reconciliation (P16.01 `RECONCILIATION_PLAN.md`) remains open.
