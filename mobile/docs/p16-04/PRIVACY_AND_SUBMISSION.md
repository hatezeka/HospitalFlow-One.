# Privacy and submission behaviour

## Data handling (MOB-PAT-14)

* Patient records exist only in component memory of the `(app)` stack; they
  are dropped on hospital switch, sign-out, revocation and unmount.
* Nothing patient-related is written to SecureStore, AsyncStorage,
  `localStorage`, `sessionStorage` or preferences (rendered test inspects the
  preference backend; the web run inspects browser storage).
* The client never sends a patient identifier: the server resolves the
  patient from the authenticated membership. `patientId` is read but not
  shown or re-sent.
* No staff names, no inferred roles beyond the published `duty`, no location
  names (identifiers only, with a notice that names are not published).
* No logging of responses; fixtures and the synthetic backend live in
  `src/test-utils` and are absent from all release bundles (bundle search).
* History is labelled as visit history, not a medical record.

## Assistance submission (MOB-PAT-09/10)

* One logical request = one Idempotency-Key (UUID v4 from a CSPRNG; if none is
  available nothing is sent).
* The same key is reused only for the identical payload: explicit re-send
  after an unknown outcome, or a new attempt after a definite failure.
* No automatic retry. After an unknown outcome the form is locked; the only
  actions are "send the same request again" (same key, the backend returns
  the same request id) or "check my requests".
* A changed payload gets a new key; `IDEMPOTENCY_CONFLICT` shows a conflict
  and offers only a new request.
* Double press is blocked by the P16.02 press guard and the in-flight check.
* Confirmation says "recorded" and explicitly not "accepted"; the screen
  states it is not an emergency call; no ETA, no triage, no derived progress.

## Contact update (MOB-PAT-05)

* `expectedVersion` from the last read; only changed fields are sent; an
  unchanged field is omitted (server keeps it), an emptied field is `null`
  (server clears it). Values are trimmed and validated with the published
  patterns before sending; "no change" sends nothing.
* `EXPECTED_VERSION_CONFLICT`: the draft is kept, the stored value is re-read
  and shown, the next save uses the new version.
* Unknown outcome (`TRANSACTION_OUTCOME_UNKNOWN`, lost connection): saving is
  locked until the stored value is re-read ("verify").
* The UI states that contact details are provided by the patient and NOT
  verified by the hospital. Legal identity is not editable and not part of
  any patient operation.
