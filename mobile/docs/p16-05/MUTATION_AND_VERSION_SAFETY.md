# Mutation, version and unknown-outcome safety (MOB-CARE-16)

There is a single client-side submission model, `src/services/operations/use-idempotent-command.ts`. It is shared by the P16.04 patient assistance form (refactored onto it, with unchanged behaviour and all P16.04 tests passing) and by every nursing action through `ActionRunner` (`NursingShared.tsx`).

## Rules

| Rule | Implementation |
|---|---|
| One logical action = one `Idempotency-Key` | The key is created on the first submit. The same payload (`sameAction`: every field equal) reuses the key; a different payload, such as a refreshed `version`, gets a new key |
| Current version always sent | Each action is built from the authoritative task or review that is currently displayed. The runner is keyed on the authoritative state (`${version}:${status}` on the task; response, version, status, acknowledgement and clarification on the review), so a refresh that changes it remounts the runner with fresh state |
| No double submission | The in-flight ref ignores any further submit; the 600 ms press guard of the design-system buttons also applies. Test: "repeated presses while a step is in flight send one request" |
| Confirmation for consequential steps | `ConfirmDialog` for decline, submit, complete, escalate, doctor review, clarify, acknowledge and resolve. Cancelling sends nothing |
| No automatic retry | The client never retries a mutation. An unknown outcome (network loss, timeout, 5xx without a definite answer, stale context) becomes `outcomeUnknown`: the specific step and all other steps are **locked** |
| Leaving an unknown outcome | (a) an explicit **re-send of the same step with the same key** (the server applies it at most once), or (b) **refresh**: if the authoritative state shows the step applied, the runner remounts and the lock is released. A new key is never used for the old payload |
| Success only from the server | `confirmed` only after a 2xx response that passes validation. The screen then re-reads the task or review, and labels such as "Completed" and "Resolved" come from that authoritative read |
| Conflicts | `IDEMPOTENCY_CONFLICT`, `EXPECTED_VERSION_CONFLICT` and `BUSINESS_STATE_CONFLICT` end in `conflict`: nothing is overwritten, no success is shown, and the nurse is asked to refresh |
| Definite failures | Shown with the presentable error and a request reference; the task is unchanged. Dismiss returns to idle |
| Context change | A response that arrives after a hospital switch or sign-out is discarded (reads: `aborted`; writes: `outcomeUnknown`, never "success") |

## Evidence

**Jest, scenario D:**

- accept → start → complete, each step with the current version and its own key;
- decline confirmation;
- repeated presses;
- version conflict;
- unknown outcome with a same-key re-send that applies once;
- refresh releasing the lock;
- submit vs complete when verification is required;
- definite refusal;
- idempotency conflict;
- completion refused while a review is open.

**Jest, scenario F:** an amendment conflict on acknowledge.

**Units:** `use-idempotent-command` (key reuse, refusal after confirmed or unknown, aborted → idle).

**Web (Chromium):**

- accept, start and review request are one POST each, with their own key and the current version;
- an unknown outcome is not retried automatically and the other steps are locked;
- a re-send reuses the same key (the identical key is logged twice) and applies once;
- a version conflict overwrites nothing and shows no success.

Screenshots 10–12.

## Limitations

- The exactly-once guarantee depends on the server's idempotency store. The mock models the P07 replay semantics; no real server was used.
- A server reached after the app was closed, with the outcome unknown, is reconciled only by reading the task again. Nothing is persisted locally, by design.
