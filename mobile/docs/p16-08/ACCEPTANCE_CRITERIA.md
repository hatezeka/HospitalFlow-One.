# P16.08 — Acceptance criteria

**Status values:**

- **PASS**: executed automated evidence exists in this repository.
- **PARTIAL**: implemented, but the evidence covers only part of the criterion.
- **NOT TESTED**: no executed evidence.

All evidence uses the synthetic MOCK backend (`src/test-utils/services-backend/`) or rendered components under Jest. Nothing here claims device, real-backend or clinical validation.

Evidence files for § A:

- **S**: `src/features/internal-transport/transport-scenarios.test.ts`;
- **U**: `transport-units.test.ts`;
- **UI**: `transport-ui.test.tsx`;
- **R**: `transport-render.test.tsx` (rendered flows of every form and command screen);
- **CAT**: `src/navigation/workspace-catalog.test.ts`;
- **LOC**: `src/localization/localization.test.tsx`.

Evidence files for § B:

- **S**: `src/features/equipment/equipment-scenarios.test.ts` (sections A–M, R, Z);
- **U**: `equipment-units.test.ts`;
- **UI**: `equipment-ui.test.tsx`;
- **R**: `equipment-render.test.tsx` (rendered flows of every form and command screen);
- **CAT** and **LOC** as for § A.

Evidence files for § C:

- **S**: `src/features/laboratory/laboratory-scenarios.test.ts` (sections A–G, I, L, M, R, Z);
- **U**: `laboratory-units.test.ts`;
- **UI**: `laboratory-ui.test.tsx`;
- **R**: `laboratory-render.test.tsx` (rendered flows of every form and command screen);
- **DEC**: `src/features/hospital-services/decimal.test.ts`;
- **CAT** and **LOC** as for § A.

Evidence files for § D:

- **S**: `src/features/radiology/radiology-scenarios.test.ts` (sections A, C–F, T, R, I, L, M, Z);
- **U**: `radiology-units.test.ts`;
- **UI**: `radiology-ui.test.tsx`;
- **R**: `radiology-render.test.tsx` (rendered flows of every form and command screen);
- **CAT** and **LOC** as for § A.

## A Internal Transport (P16.08-A)

| ID | Criterion | Status | Evidence |
|---|---|---|---|
| MOB-IT-01 | All 29 published operations are reachable from a screen, and each answered 2xx at least once through the real typed client | PASS | S § Z coverage; U "SCREEN_OPERATION_MAPPING § A lists every … (29 rows)"; `SCREEN_OPERATION_MAPPING.md` § A |
| MOB-IT-02 | Every operation is offered only when its `x-authorization` codes allow it; a missing code is refused 403 by the server and not offered by the client | PASS | S § L (one case per missing code per operation; "not presented ⇒ 403" for every synthetic actor) |
| MOB-IT-03 | Denied screens and deep links start zero protected requests | PASS | UI "denied Internal Transport screens and deep links" (11 URLs, 3 actors) |
| MOB-IT-04 | Workspace `transport` (P16.08, professional) equals exactly the 29 internal-transport paths; `internalTransport` is covered, not deferred; the chooser and `/workspace/transport` open it | PASS | CAT (exact path set, partition, deferred list replacement); UI "the home chooser opens …" |
| MOB-IT-05 | `isResumablePath` resumes only the fixed screens; never request screens, query strings or look-alike paths | PASS | CAT "resumes only the fixed Internal Transport screens" |
| MOB-IT-06 | Temporary vs permanent: a temporary transport keeps the Care placement and awaits its return; a permanent transport needs the Care-authorized transfer before completion | PASS | S § B/G; U "temporary vs permanent" |
| MOB-IT-07 | The Care placement changes only through `applyInternalTransportCareLocationTransfer`; the handover does not change it | PASS | S § B/G (placement read after handover and after the transfer); R "the nominee confirms the handover …" |
| MOB-IT-08 | A destination bed is an exclusive reservation, shown as a reservation and never as availability; a second reservation is refused 409; reschedule replaces it | PASS | S § C (three tests) |
| MOB-IT-09 | Equipment comes from the canonical registry; restricted or mismatched assets are refused; release frees the asset | PASS | S § D |
| MOB-IT-10 | Cancellation before pickup closes the assignment and reservations; after pickup it is not offered and is refused by the server | PASS | S § H; U "cancellation"; UI "no cancellation after pickup" |
| MOB-IT-11 | Obligations that block completion (Care transfer pending, open escalation) are shown as returned; completion is not offered while they hold | PASS | S § I; U "completion obligations"; UI "completion obligations are shown as reported" |
| MOB-IT-12 | Commands use a stable Idempotency-Key; the same key and body replays; another body conflicts; no automatic retry | PASS | S § J/K/N; the CommandRunner is reused unchanged (its own tests in `src/features/care`) |
| MOB-IT-13 | Expected versions are sent as last read; a stale version is refused (server 409, and locally for consequential acts) and the request is re-read | PASS | S "a stale version is refused …"; U "every consequential act re-reads first" |
| MOB-IT-14 | An unknown outcome (lost response) is reconciled by reading, never resent automatically | PASS | S "a lost response is an unknown outcome …" |
| MOB-IT-15 | Consequential acts ask for confirmation, send once and re-read | PASS | UI "a consequential completion …"; R: assign, decline, release equipment, reserve destination, reschedule, pickup, confirm handover, Care transfer, resolve and cancel each send nothing before the confirmation and exactly once after it |
| MOB-IT-16 | Lists use cursor pagination beyond 100 rows without truncation; a cursor is bound to its filters | PASS | S § M (230 requests, 3 pages) |
| MOB-IT-17 | Loading, error with retry, and empty states | PASS | UI "loading, then an error with retry", "an empty inbox says so" |
| MOB-IT-18 | Strict projections fail closed on malformed bodies (unknown enum, non-UUID, local time without offset, over-long text, wrong types) | PASS | U "projections fail closed" |
| MOB-IT-19 | Status is shown as text, never by colour alone; every published value and confirmation has Albanian and English text | PASS | U "presentation"; UI list "phase as text"; LOC parity / no empty / placeholders |
| MOB-IT-20 | Hospital time for input and display; UTC shown for exact instants | PARTIAL | R "creation": 09:30 entered in Europe/Berlin is sent as 07:30 UTC. `useExactTimeText` renders plans, events, assignments and the reservation, but the rendered UTC text is not asserted |
| MOB-IT-21 | Controls carry accessible labels | PARTIAL | Shared design-system controls (labelled fields, radio groups, buttons) are used and every field has a label key. Transport UI tests find elements by test id and text, not by accessibility label. No screen-reader run |
| MOB-IT-22 | Hospital isolation: another hospital sees nothing | PASS | S "perspectives follow from codes; another hospital finds nothing" |
| MOB-IT-23 | The forms for create, return, reschedule, handover receiver and escalation reason send exactly the published bodies with explicit user choices (no defaults for kind, purpose, mode or reason) | PASS | R "creation", "reschedule …", "… nominates the receiver explicitly", "… explicitly chosen reason", "… creates the return with an explicit mode"; U "sends exactly the published bodies" |
| MOB-IT-24 | Behaviour on a physical device (Android / iOS) and against the real backend | NOT TESTED | No device or real backend was used in P16.08-A |
| MOB-IT-25 | Clinical or operational validation with real staff | NOT TESTED | Out of scope; synthetic data only |

Contract gaps that limit the screens are listed in `INTERNAL_TRANSPORT_LIFECYCLE.md` § 6.

## B Equipment and Maintenance (P16.08-B)

| ID | Criterion | Status | Evidence |
|---|---|---|---|
| MOB-EQ-01 | All 39 published operations are reachable from a screen, and each answered 2xx at least once through the real typed client | PASS | S § Z; U "the equipment operations are exactly the workspace operations", "SCREEN_OPERATION_MAPPING § B lists every … (39 rows)"; `SCREEN_OPERATION_MAPPING.md` § B |
| MOB-EQ-02 | Every operation is offered only when its `x-authorization` codes allow it; a missing code is refused 403 by the server and not offered by the client | PASS | S § L ("covers all 39 operations"; one case per missing code per operation; "not presented ⇒ 403" for every synthetic actor) |
| MOB-EQ-03 | Denied screens and deep links (including malformed identifiers) start zero protected requests | PASS | UI "denied Equipment screens and deep links …" (15 URLs for a member without codes, 8 actor-specific denials) |
| MOB-EQ-04 | Workspace `equipment` (P16.08, professional) equals exactly the 39 `/equipment` paths; `equipmentMaintenance` is covered, not deferred; the chooser and `/workspace/equipment` open it | PASS | CAT (exact path set, partition, deferred list replacement); UI "the home chooser opens the Equipment workspace …" |
| MOB-EQ-05 | `isResumablePath` resumes only the fixed screens; never asset or request screens, query strings or look-alike paths | PASS | CAT "resumes only the fixed Equipment and Maintenance screens (P16.08-B) …" |
| MOB-EQ-06 | Registered ≠ serviceable and inspection ≠ release: a new asset is not usable; a passed inspection does not release it; only the separate authorized restoration does, never by the inspector | PASS | S § A (three tests); R "registration …", "inspection under the caller’s hold …", "the authorized return to service …" |
| MOB-EQ-07 | Restricted, unknown, inactive or retired equipment is never usable; no command overrides a restriction; restoration is offered only when the asset is not eligible | PASS | S § C; U "usable needs every returned fact …", "there is no override …"; UI "a restriction asks for confirmation … no override" |
| MOB-EQ-08 | Reservation ≠ availability ≠ use: a hold is shown as held, not in use; only the holder releases it; custody commands wait for unfinished reservations | PASS | S § B, § H "activation is explicit …"; U "reservation ≠ availability ≠ use …"; R "an OPERATIONS hold is shown held …" |
| MOB-EQ-09 | One canonical registry shared with Internal Transport: a restriction of an asset in transport use records attention and Transport sees it unavailable; Internal Transport behaviour is unchanged | PASS | S § C (three tests); the 123 transport tests pass unchanged |
| MOB-EQ-10 | Work completion ≠ verified repair ≠ authorized restoration: each is its own command, offered only in its state; completed maintenance is shown as still needing the return to service | PASS | S § D; U "completion ≠ verification ≠ restoration …"; UI "completed maintenance is shown as still needing …"; R "completion is confirmed, keeps the asset not usable …" |
| MOB-EQ-11 | Verification is by another technician; a rejection needs a reason, raises the attempt and the safety generation, and stales earlier evidence | PASS | S § D, § E; R "the technician submits …", "verification: a rejection needs an explicit reason …" |
| MOB-EQ-12 | A new checklist revision invalidates earlier releases until a new inspection and authorized release | PASS | S § F |
| MOB-EQ-13 | Category configuration and checklist publication by the hospital administrator; version 0 names an absent row; an unchanged command is a conflict | PASS | S § G; R "the hospital administrator publishes a checklist revision …" |
| MOB-EQ-14 | Stewardship, relocation against the topology and department, explicit activation and terminal retirement | PASS | S § H (three tests) |
| MOB-EQ-15 | Preventive schedules: the revision carries the hospital zone; generation is on the interval and idempotent by date | PASS | S § I; R "a schedule is configured …" |
| MOB-EQ-16 | Interval plans: a confirmed slot is activated by a start inside its window; offsets must match the hospital zone; missed and cancelled plans are recorded | PASS | S § J (two tests); R "plans: a window in the hospital zone …" |
| MOB-EQ-17 | Assignment only to a technician of the department; replacement is explicit; a replaced or other technician cannot answer; priority and cancellation before the start | PASS | S § K; R "assignment …", "the offered technician accepts …", "priority is an explicit choice …" |
| MOB-EQ-18 | Commands use a stable Idempotency-Key; the same key and body replays; another body conflicts; no automatic retry | PASS | S § R "the same key and body replays …"; the CommandRunner is reused unchanged |
| MOB-EQ-19 | Expected versions are sent as last read; a stale version is refused (server 409, and locally for consequential acts) | PASS | S § R "a stale version is refused …"; U "… re-reads before every consequential act"; UI "a consequential command on a version changed meanwhile is refused locally …" |
| MOB-EQ-20 | An unknown outcome (lost response) is reconciled by reading, never resent automatically | PASS | S § R "a lost response is an unknown outcome …" |
| MOB-EQ-21 | Consequential acts ask for confirmation, send once and re-read | PASS | UI "a restriction asks for confirmation, sends once …"; R: checklist publication, schedule configuration, reservation release, restoration, assignment, start, submission, approval, completion and cancellation each send nothing before the confirmation and exactly once after it |
| MOB-EQ-22 | Lists use cursor pagination beyond 100 rows without truncation; a cursor is bound to its filters | PASS | S § M (232 assets, 3 pages) |
| MOB-EQ-23 | Loading, error with retry, empty and not-found states | PASS | UI "an asset read shows loading, then an error with retry …", "an empty maintenance list says so", "an asset outside the caller’s scope is shown as not found" |
| MOB-EQ-24 | Strict projections fail closed on malformed bodies | PASS | U "projections fail closed" (two tests) |
| MOB-EQ-25 | Lifecycle, condition and usability are shown as separate texts, never by colour alone; every published value and confirmation has Albanian and English text with the same placeholders | PASS | UI "the registry renders the server rows with lifecycle, condition and usability as separate texts"; U "every published value set … is labelled in sq and en", "every literal equipment key … exists in both languages"; LOC |
| MOB-EQ-26 | Hospital time for input and display; UTC shown for exact instants | PARTIAL | R "plans": 12:00 entered in Europe/Berlin is sent as 10:00 UTC; schedule generation dates are in the hospital zone (S § I). `useExactTimeText` renders instants, but the rendered UTC text is not asserted |
| MOB-EQ-27 | Controls carry accessible labels | PARTIAL | Shared design-system controls are used and every field has a label key. Equipment UI tests find elements by test id and text, not by accessibility label. No screen-reader run |
| MOB-EQ-28 | Hospital isolation: another hospital sees nothing | PASS | S § L "perspectives follow from codes; another hospital finds nothing of this one" |
| MOB-EQ-29 | Forms send exactly the published bodies with explicit user choices (no defaults for category, severity, kind, outcome, reason or priority) | PASS | U "sends each command body with only the published fields", "omits absent optional registration facts …"; R "registration …", "a defect report …", "inspection …", "a corrective request …", "verification …", "priority …" |
| MOB-EQ-30 | Behaviour on a physical device (Android / iOS) and against the real backend | NOT TESTED | No device or real backend was used in P16.08-B |
| MOB-EQ-31 | Clinical, biomedical or operational validation with real staff and real equipment | NOT TESTED | Out of scope; synthetic data only |

Contract gaps that limit the Equipment screens are listed in `EQUIPMENT_LIFECYCLE.md` § 7; MOCK assumptions in § 6.

## C Laboratory (P16.08-C)

| ID | Criterion | Status | Evidence |
|---|---|---|---|
| MOB-LAB-01 | All 37 published operations are reachable from a screen, and each answered 2xx at least once through the real typed client | PASS | S § Z; U "the laboratory operations are exactly the workspace operations", "SCREEN_OPERATION_MAPPING § C lists every Laboratory operation exactly once (37 rows)"; `SCREEN_OPERATION_MAPPING.md` § C |
| MOB-LAB-02 | Every operation is offered only when its `x-authorization` code allows it; a missing code is refused 403 by the server and not offered by the client | PASS | S § L ("covers all 37 operations, each with ONE ALL code"; 403 per missing code; presentation agrees with the server for every synthetic actor) |
| MOB-LAB-03 | Denied screens and deep links (including malformed identifiers) start zero protected requests | PASS | UI "denied Laboratory screens and deep links …" (11 URLs for a member without laboratory codes, plus 7 actor-specific denials) |
| MOB-LAB-04 | Workspace `laboratory` (P16.08, professional) equals exactly the 37 `/laboratory` paths; `laboratory` is covered, not deferred; the chooser opens it | PASS | CAT (exact path set, partition, deferred list replacement); UI "the home chooser opens the Laboratory workspace …" |
| MOB-LAB-05 | `isResumablePath` resumes only the fixed screens (home, catalog, create); never order, item or specimen screens, query strings or look-alike paths | PASS | CAT "resumes only the fixed Laboratory screens (P16.08-C) …" |
| MOB-LAB-06 | No autonomous clinical interpretation: values are shown exactly; no range, flag, abnormal / critical label, trend or recommendation | PASS | U "no text or code interprets a result …" (both languages and every feature source); UI exact value '12345678901234567890.123456789012345678' |
| MOB-LAB-07 | Exact decimals: up to 20 integer and 18 fractional digits are kept as text end to end; invalid input is refused locally (nothing sent) and by the server; a JSON number is refused | PASS | DEC (44 tests); S § D (two tests); U "values: a NUMERIC value must be an exact contract decimal string …", "value entry …"; R "a value typed with a comma …" |
| MOB-LAB-08 | The acknowledgement policy is shown and sent as declared: required / not required / not specified; "not specified" is never shown or sent as "not required" | PASS | S § B; U "the acknowledgement policy …", "bodies …"; UI "an unspecified policy reads 'Not specified' …"; R "the release needs explicit 'important' and policy choices …", "a declared policy is sent as chosen …" |
| MOB-LAB-09 | Reading never acknowledges; an acknowledgement belongs to the exact effective release; a superseded release offers nothing; a correction never inherits an acknowledgement | PASS | S § B, § C; U "acknowledgement is offered on the effective, unacknowledged release only …"; UI "values are shown exactly …; reading never acknowledges …", "after a correction the superseded release offers nothing …" |
| MOB-LAB-10 | Specimen custody: each stage once and in order; receipt needs the exact accession; `occurredAt` neither in the future nor before the previous event; a rejection needs a reason and allows exactly one replacement | PASS | S § E (two tests); R "registration …", "collection, handover and transfer …", "receipt requires the exact accession …", "Care replaces a rejected specimen …" |
| MOB-LAB-11 | Item cancellation needs a reason and is refused while the specimen is in custody, a reservation is held or successors depend on the item | PASS | S § E "cancellation is refused …"; R "Care cancels an item only with an explicit reason …" |
| MOB-LAB-12 | Assignment only to a technician of the laboratory; replacement is explicit; only the offered technician answers; a decline returns the task | PASS | S § F; R "the assignment needs an explicit technician …", "a decline asks first …" |
| MOB-LAB-13 | The author never verifies or releases; a verification rejection needs a reason and returns the task to work | PASS | S § F "the author never verifies or releases …"; R "submission without a dialog; a verification rejection needs an explicit reason …" |
| MOB-LAB-14 | One canonical analyzer registry: an Equipment restriction of the analyzer in use projects `INTERRUPTION_REQUIRED`; finish is blocked; the interruption keeps the reservation; preparation needs reserve rights and an eligible matching analyzer; Internal Transport and Equipment behaviour is unchanged | PASS | S § G (three tests); R "after an Equipment restriction …"; the 123 transport and 138 equipment tests pass with unchanged assertions |
| MOB-LAB-15 | Commands use a stable Idempotency-Key; the same key and body replays; another body conflicts; no automatic retry | PASS | S § R "the same key and body replays …"; the CommandRunner is reused unchanged |
| MOB-LAB-16 | The order version is sent as last read; a stale version is refused (server 409, and locally for consequential acts) and never resubmitted | PASS | S § R "a stale version is refused …"; U "consequential acts re-read the order version first …"; UI "an acknowledgement on an order version changed meanwhile is refused locally …" |
| MOB-LAB-17 | An unknown outcome (lost response) is reconciled by reading, never resent automatically | PASS | S § R "a lost acknowledgement response is an unknown outcome …" |
| MOB-LAB-18 | Consequential acts ask for confirmation, send once and re-read | PASS | UI acknowledgement; R: completion, evaluation (reject, accept), replacement, decline, item cancellation, preparation cancellation, finish, interruption, approval, rejection, release and correction each send nothing before the confirmation and exactly once after it |
| MOB-LAB-19 | Lists use cursor pagination beyond 100 rows without truncation; a cursor is bound to its filters and actor | PASS | S § M (231 orders, 3 pages) |
| MOB-LAB-20 | Loading, error with retry, empty and not-found states | PASS | UI "an order read shows loading, then an error with retry …", "an order outside the caller’s context is shown as not found", empty order list |
| MOB-LAB-21 | Strict projections fail closed on malformed bodies; absent policy fields and counts are "not returned", never false or zero | PASS | U "projections fail closed" (five tests); UI "Not returned" |
| MOB-LAB-22 | Status is shown as text, never by colour alone; unrecognised order or task statuses are shown raw and offer nothing; every published value and confirmation has Albanian and English text with the same placeholders | PASS | U "known statuses are labelled; an unrecognised status …", "every published value set … is labelled in sq and en", "every literal laboratory key …"; LOC |
| MOB-LAB-23 | Completion obligations are shown as returned and a refused completion explains why | PARTIAL | The pending required acknowledgements count is shown as returned ("Not returned" when absent; UI). S § A/B: the server refuses completion while items are unresolved or a required acknowledgement is pending. The shared runner shows that business-state 409 as "Data has changed – refresh", not the reason (observed while writing R; `LABORATORY_LIFECYCLE.md` open question 12) |
| MOB-LAB-24 | Hospital time for input and display; UTC shown for exact instants | PARTIAL | The specimen instant input reuses the shared hospital-zone `OptionalMomentInput`; S § E checks the `occurredAt` bounds through the API. No rendered test enters an instant, and the rendered UTC text is not asserted |
| MOB-LAB-25 | Controls carry accessible labels | PARTIAL | Shared design-system controls are used and every field has a label key. Laboratory UI tests find elements by test id and text, not by accessibility label. No screen-reader run |
| MOB-LAB-26 | Hospital isolation and context visibility: another hospital sees nothing; an order is visible in its Care or laboratory context only | PASS | S § I (two tests) |
| MOB-LAB-27 | Forms send exactly the published bodies with explicit user choices (no defaults for tests, specimen type, items, decision, reason, technician, predecessor, rule, coded value, `important` or policy) | PASS | U "bodies: absent optional fields are omitted …"; R every form flow |
| MOB-LAB-28 | Behaviour on a physical device (Android / iOS) and against the real backend | NOT TESTED | No device or real backend was used in P16.08-C |
| MOB-LAB-29 | Clinical or laboratory validation with real staff, real specimens and real analyzers | NOT TESTED | Out of scope; synthetic data only |

Contract gaps that limit the Laboratory screens are listed in `LABORATORY_LIFECYCLE.md` § 7; MOCK assumptions in § 6.

## D Radiology (P16.08-D)

| ID | Criterion | Status | Evidence |
|---|---|---|---|
| MOB-RAD-01 | All 38 published operations are reachable from a screen, and each answered 2xx at least once through the real typed client | PASS | S § Z; U "the radiology operations are exactly the workspace operations", "SCREEN_OPERATION_MAPPING § D lists every Radiology operation exactly once (38 rows)"; `SCREEN_OPERATION_MAPPING.md` § D |
| MOB-RAD-02 | Every operation is offered only when its `x-authorization` codes allow it (two `ALL` codes for schedule and reschedule, an `ANY` pair for the versions read); a missing code is refused 403 by the server and not offered by the client | PASS | S § L ("covers all 38 operations …", 40 cases; "perspectives and screens follow from codes") |
| MOB-RAD-03 | Denied screens and deep links (including malformed identifiers) start zero protected requests | PASS | UI "denied Radiology screens and deep links …" (12 URLs for a member without radiology codes, plus 10 perspective and malformed-identifier cases) |
| MOB-RAD-04 | Workspace `radiology` (P16.08, professional) equals exactly the 38 `/radiology` paths; `radiology` is covered, not deferred; the chooser opens it | PASS | CAT (exact path set, partition, deferred list replacement); UI "the home chooser opens the Radiology workspace …" |
| MOB-RAD-05 | `isResumablePath` resumes only the fixed screens (orders, catalog, create, catalog administration); never revision, order, item, schedule, report or release screens, query strings or look-alike paths | PASS | CAT "resumes only the fixed Radiology screens (P16.08-D) …" |
| MOB-RAD-06 | No images, viewers, links, RIS / PACS or DICOM; a study is metadata only; no finding, impression, abnormal / critical label, score or recommendation | PASS | U "study: only the four published metadata fields are projected …", "no text or code interprets a report or shows an image …" (both languages and every feature source; the negated boundary text is asserted exactly); S § A study keys |
| MOB-RAD-07 | The report narrative is sent exactly as typed and shown exactly as returned (whitespace, line breaks, non-ASCII); only blank input is refused | PASS | S § F "the narrative is stored and returned exactly as typed …"; UI "the narrative is shown exactly as returned …"; R "the assigned author records the narrative exactly as typed …" |
| MOB-RAD-08 | One canonical equipment registry and one temporal gate: a schedule takes an interval reservation on a canonical modality; Equipment maintenance and immediate holds refuse overlaps both ways; `[)` adjacency is allowed; room and operator are exclusive | PASS | S § D (three tests) |
| MOB-RAD-09 | Reservation ≠ availability ≠ use: an Equipment restriction projects `REVIEW_REQUIRED` before the start (start refused and not offered) and `INTERRUPTION_REQUIRED` during use (completion refused; the interruption keeps the reservation) | PASS | S § E (two tests); UI "… stated as REVIEW_REQUIRED …", "… stated as INTERRUPTION_REQUIRED …" |
| MOB-RAD-10 | The start needs the arrival, the latest required preparation evidence, an approved human clearance, the accepted operator and the confirmed interval | PASS | S § E "the start needs …"; R preparation, clearance, arrival, start |
| MOB-RAD-11 | Rescheduling names the previous schedule and moves the reservation atomically; cancel and missed resolve an unstarted schedule | PASS | S § D "reschedule names the previous schedule …"; R "a reschedule names the previous schedule …", "an unstarted schedule is cancelled only after confirming" |
| MOB-RAD-12 | Internal Transport stays authoritative: links need the same patient, the scheduled room and the declared leg; the arrival waits for the transport, the start for the handover; a changed plan revision is stated and refused; the return leg is independent of the release and the acknowledgement; Transport behaviour is unchanged | PASS | S § T (two tests); R "Care links an Internal Transport request …"; the 123 transport tests pass with unchanged assertions |
| MOB-RAD-13 | Operator offer only to radiology staff of the department; replacement explicit; only the offered operator answers; a decline returns the task. The returned assignment identifier stays visible after the re-read, because no read returns it | PASS | S § A "responsibility …"; R "radiology accepts, offers the operator, the offered operator accepts with the returned identifier …" |
| MOB-RAD-14 | Author ≠ verifier ≠ releaser; a verification rejection needs a reason; the study reference is required when the revision requires one | PASS | S § F "author, verifier and releaser are separated …"; R approval and release, rejection |
| MOB-RAD-15 | Reading never acknowledges; an acknowledgement belongs to the exact effective release; a superseded release offers nothing; a correction starts unacknowledged and targets the exact effective release | PASS | S § A, § F "a correction targets the exact effective release …"; U "acknowledgement is offered on the effective release the reader has not acknowledged …"; UI releases, superseded; R correction |
| MOB-RAD-16 | Closure does not wait for the acknowledgement; an order of disposed items only closes as `CANCELLED`; nothing unresolved closes | PASS | S § A (two tests); R "radiology closes an order …" |
| MOB-RAD-17 | Commands use a stable Idempotency-Key; the same key and body replays; another body conflicts; no automatic retry | PASS | S § R "the same key and body replays …"; the CommandRunner is reused unchanged |
| MOB-RAD-18 | The order version is sent as last read; a stale version is refused (server 409, and locally for consequential acts) and never resubmitted | PASS | S § R "a stale version is refused …"; U "consequential acts re-read the order version first …"; UI "an acknowledgement on an order version changed meanwhile is refused locally …" |
| MOB-RAD-19 | An unknown outcome (lost response) is reconciled by reading, never resent automatically | PASS | S § R "a lost acknowledgement response is an unknown outcome …" |
| MOB-RAD-20 | Consequential acts ask for confirmation, send once and re-read | PASS | UI acknowledgement. R: review rejection, item cancellation, publication, deactivation, reschedule, schedule cancellation, clearance, arrival, start, completion, approval, rejection, release, correction and closure each send nothing before the confirmation and exactly once after it |
| MOB-RAD-21 | Lists use cursor pagination beyond 100 rows without truncation; a cursor is bound to its filters and actor | PASS | S § M (231 orders, 3 pages) |
| MOB-RAD-22 | Bounded scans never truncate silently. A schedule scan stopped at its limit is stated as such, never as "not found"; a complete scan without it is "not in this item". A truncated version history is stated and withholds record / correct | PASS | U "a schedule scan stopped at its page limit …"; UI "a schedule beyond the scanned pages is stated as a scan limit …", "a complete scan without the schedule …", "a version history beyond the scanned pages is flagged …" |
| MOB-RAD-23 | Loading, error with retry, empty and not-found states | PASS | UI "an order read shows loading, then an error with retry …", "an order outside the caller’s context is shown as not found", empty order list |
| MOB-RAD-24 | Strict projections fail closed on malformed bodies | PASS | U "projections fail closed" (six tests) |
| MOB-RAD-25 | Status is shown as text, never by colour alone; every published value, perspective and confirmation has Albanian and English text with the same placeholders | PASS | U "every status is a text label with a tone …", "every published value set … is labelled in sq and en", "every literal radiology key …"; LOC |
| MOB-RAD-26 | Hospital time for input and display; UTC shown for exact instants | PARTIAL | The schedule start is entered as hospital wall time with the zone shown (R: 10:00 Europe/Berlin is sent as 08:00Z). S § D checks `Z`, a matching offset and a mismatched offset through the API. The rendered UTC text of exact instants is not asserted |
| MOB-RAD-27 | A refused command explains its business reason | PARTIAL | The server refuses with 409 `BUSINESS_STATE_CONFLICT` (S throughout). The shared runner shows it as "Data has changed – refresh", not the reason (`RADIOLOGY_LIFECYCLE.md` open question 9) |
| MOB-RAD-28 | Controls carry accessible labels | PARTIAL | Shared design-system controls are used and every field has a label key. Radiology UI tests find elements by test id and text, not by accessibility label. No screen-reader run |
| MOB-RAD-29 | Hospital isolation and context visibility: another hospital sees nothing; an order is visible in its Care or radiology context only | PASS | S § I (two tests) |
| MOB-RAD-30 | Forms send exactly the published bodies with explicit user choices. There are no defaults for types, priority, reason, staff, assignment, room, instant, asset, requirement, readiness, clearance, leg, study, narrative, correction reason, `important` or `active` | PASS | U "bodies: optional fields are omitted when absent …"; R every form flow |
| MOB-RAD-31 | Behaviour on a physical device (Android / iOS) and against the real backend | NOT TESTED | No device or real backend was used in P16.08-D |
| MOB-RAD-32 | Clinical or radiological validation with real staff, real patients and real modalities; real PostgreSQL concurrency and production authorization | NOT TESTED | Out of scope; synthetic data only |

Contract gaps that limit the Radiology screens are listed in `RADIOLOGY_LIFECYCLE.md` § 7; MOCK assumptions in § 6.

## E Pharmacy (P16.08-E)

**Status key for this section.** **PASS\*** = the named S / U / CAT cases were executed on 2026-12-08 in a cloud session **with a scratch esbuild runner and a Jest-compatible shim, not with Jest** (the npm registry was unreachable, so `npm ci` could not run). The same runner reproduced every accepted area's counts exactly (Transport 28 / 60, Equipment 16 / 75, Laboratory 21 / 74 + decimal 44, Radiology 23 / 84, catalog 27) and the two documented WIP failures, so it detects both passes and failures; it is still not Jest. A PASS\* becomes PASS only when the local gate (`GATE=gateE bash tools/validation/gate.sh`) runs the suites under Jest. **NOT TESTED** = the evidence needs rendering (`pharmacy-ui.test.tsx`, `pharmacy-render.test.tsx`), a device or a real backend.

| ID | Criterion | Status | Evidence |
|---|---|---|---|
| MOB-PH-01 | All 45 published operations are reachable from a screen, and each answered 2xx at least once through the real typed client | PASS\* | S § Z "every one of the 45 Pharmacy operations answered 2xx …"; U "the pharmacy operations are exactly the workspace operations …", "SCREEN_OPERATION_MAPPING § E lists every Pharmacy operation exactly once (45 rows)"; `SCREEN_OPERATION_MAPPING.md` § E |
| MOB-PH-02 | Every operation is offered only when its `x-authorization` codes allow it (43 single `ALL` codes, the correction with two `ALL` codes, the location read with an `ANY` pair); a missing code is refused 403 by the server and not offered by the client | PASS\* | S § L "covers all 45 operations …", "perspectives and screens follow from codes"; U "screens and the home entry; locations need ANY of the two codes; correction needs BOTH" |
| MOB-PH-03 | Denied screens and deep links (including malformed identifiers) start zero protected requests | NOT TESTED | UI "denied Pharmacy screens and deep links …" (13 URLs for a member without pharmacy codes, plus 12 perspective and malformed-identifier cases) — written, not executed |
| MOB-PH-04 | Workspace `pharmacy` equals exactly the 45 `/pharmacy` paths; `pharmacy` is covered, not deferred; the chooser opens it | PASS\* (catalog) / NOT TESTED (chooser) | CAT (exact path set, partition, deferred list replacement) executed; UI "the home chooser opens the Pharmacy workspace …" not executed |
| MOB-PH-05 | `isResumablePath` resumes only the fixed Pharmacy screens; never request, item, preparation, handover, location, lot or revision screens, query strings or look-alike paths | PASS\* | CAT "resumes only the fixed Pharmacy screens (P16.08-E) …" |
| MOB-PH-06 | Exact decimals: quantities are decimal text end to end; no binary floating point touches a quantity; equality is canonical text; nothing is rounded | PASS\* | U "input is canonical decimal text …", "display keeps every digit beyond float precision …", "the feature source never converts a quantity to a number …" (source audit with exact allow-list); S § X (three tests, incl. a quantity beyond 2^53) |
| MOB-PH-07 | Server FEFO: the client names a location and `allowPartial` only; lots are chosen by the server; a preparation names the returned ACTIVE reservations only | PASS\* | S § A, § Q "a shortfall with allowPartial=false reserves nothing …", § X "FEFO splits an exact quantity across lots …"; U "server FEFO: …", "bodies: … a reservation names a LOCATION only (server FEFO) …" |
| MOB-PH-08 | Quarantine, recall, expiry and other restrictions: such stock is never reserved, prepared, issued or shown as usable; a return lands in quarantine only | PASS\* (logic) / NOT TESTED (rendered) | S § Q (three tests), § S "a restriction takes the lot out of usable stock …", "… quarantine never moves to ordinary stock"; U "only a returned ELIGIBLE row is usable …"; UI "a recalled lot is shown as not usable …" not executed |
| MOB-PH-09 | Independent verification: the preparer is refused (403) and never offered verification; a rejection needs a reason; a rejected preparation is never issued | PASS\* (logic) / NOT TESTED (rendered) | S § V (two tests); U "independent verification: never offered for a preparation of this session …"; UI "preparation is not pre-selected … the own preparation is not offered …", "another pharmacist's session offers the verification …" not executed |
| MOB-PH-10 | Issue ≠ receipt ≠ administration: only the named receiver records receipt; receipt is custody evidence; no operation, path, field or text names administration except the one boundary statement | PASS\* | S § H (two tests: administration absent from every operation id and path); U "no text prescribes, doses, substitutes, advises treatment or administration — except the ONE boundary statement …"; `ph.boundary.administration` |
| MOB-PH-11 | Immutable ledger: no operation writes it directly; entries never change; corrections are compensating entries | PASS\* | S § S "the ledger is append-only …", "a count is approved by ANOTHER pharmacist (an ADJUSTMENT on a difference) …" |
| MOB-PH-12 | Separation of duties for counts and restrictions: approval and clearance by ANOTHER actor; offered only for items not recorded in this session | PASS\* (server side) / PARTIAL (client side) | S § S (approval and clearance by another pharmacist; recorder 403; stale generation refused locally); U "closure … approval and clearance by code and session". PARTIAL: the client exclusion is session-only (INT-59) |
| MOB-PH-13 | No prescription, dose, substitution, recommendation or clinical interpretation; synthetic products only | PASS\* | U "no text prescribes, doses, substitutes …"; U projection scan for clinical field names ("requests, items, allocations … every nullable field must be present …") |
| MOB-PH-14 | Projections fail closed (missing nullable fields, quantities outside the grammar, impossible dates, missing versions) | PASS\* | U "projections fail closed" (five tests) |
| MOB-PH-15 | Consequential acts re-read their governing version and stop locally when it changed; a 409 is never auto-resubmitted | PASS\* (API) / NOT TESTED (rendered) | U "consequential acts re-read their governing version first …"; S § R "a stale version is refused by the server (409) and … locally before sending; never resubmitted"; UI "a closure on a request version changed meanwhile is refused locally …" not executed |
| MOB-PH-16 | Idempotency: one key per logical action; replay returns the stored result; another body is an idempotency conflict; a lost response is an unknown outcome reconciled by reading, without a second ledger debit | PASS\* | S § R (three tests) |
| MOB-PH-17 | Hospital isolation and context visibility: another hospital finds nothing; a request is visible in its Care or Pharmacy context only; inventory to the department's pharmacists only | PASS\* | S § I (two tests). The second ran for the first time on 2026-12-08 and exposed a MOCK guard-order defect, corrected (INT-70; `PHARMACY_LIFECYCLE.md` § 6.4) |
| MOB-PH-18 | Pagination beyond 100 rows without truncation (pages of at most 99); a cursor is bound to its filters and actor | PASS\* | S § M "collects 231 requests in three pages of at most 99 …"; U "pages: the limit sent never exceeds the published 99 …" (fixture corrected, see ledger) |
| MOB-PH-19 | Bounded scans never truncate silently: a lot beyond the scan is a scan limit (never "not found", nothing sent); a truncated allocation list withholds preparation | PASS\* (API) / NOT TESTED (rendered) | U "a lot scan stopped at its page limit …"; S § M "a lot lookup distinguishes …"; UI "a lot beyond the scanned pages …", "a truncated allocation scan withholds the preparation …" not executed |
| MOB-PH-20 | Every value set, perspective and confirmation is labelled in sq and en with the same placeholders | PASS\* | U "every published value set, perspective and confirmation is labelled in sq and en", "every literal pharmacy key … exists in both languages" |
| MOB-PH-21 | Commands go through the shared runner: the exact body is sent once; consequential acts confirm first; nothing is pre-selected | PASS\* (bodies) / NOT TESTED (rendered) | U "bodies: optional fields are omitted when absent …"; UI "preparation is not pre-selected, asks first and sends the exact body once …" not executed |
| MOB-PH-22 | Loading, error with retry and not-found states of the request screen | NOT TESTED | UI "a request read shows loading, then an error with retry …", "a request outside the caller's Care and Pharmacy context is shown as not found" not executed |
| MOB-PH-23 | Rendered flows of every Pharmacy form and command screen (`pharmacy-render.test.tsx`) | NOT TESTED | not written in this session (see ledger § P16.08-E "Remaining") |
| MOB-PH-24 | Accessible labels; VoiceOver / TalkBack; native devices | NOT TESTED | cross-cutting limitation (`CLOUD_HANDOFF.md` § 12) |
| MOB-PH-25 | Business-state refusals state their reason (e.g. closure while a receipt is pending) | PARTIAL | the shared runner presents every 409 alike (INT-49) |

## F Nutrition (P16.08-F) — PARTIAL (core only)

**Status key:** as in § E (**PASS\*** = executed with the scratch runner, not Jest). Only the contract, API, access, presentation and MOCK layers exist. Screens, routes, localization, the workspace entry and UI / render tests are **not implemented**, so every screen-level criterion is **NOT IMPLEMENTED**, not merely untested.

| ID | Criterion | Status | Evidence |
|---|---|---|---|
| MOB-NU-01 | All 45 published operations are called through the real typed client and each answered 2xx at least once | PASS\* (client) | S § Z "every one of the 45 Nutrition operations answered 2xx …"; U "the nutrition operations are exactly the published /nutrition/ paths" (14 reads, 31 commands) |
| MOB-NU-02 | All 45 operations are reachable from screens | NOT IMPLEMENTED | no screens or routes yet; `SCREEN_OPERATION_MAPPING.md` § F not written |
| MOB-NU-03 | Every operation is offered only through its codes (43 single `ALL`, one `ALL` pair for offers, one `ANY` pair for creation); a missing code is refused 403 | PASS\* | S § L (46 code cases; per-actor "never presented ⇒ 403") |
| MOB-NU-04 | Allergy / intolerance evidence carries its provenance (source, status, revision, prior evidence, instant) as returned; a repeated report never weakens an active decision | PASS\* | S § E "evidence keeps its provenance …"; U "dietary context: provenance and revision links are required …", "allergies: … provenance is kept whole" |
| MOB-NU-05 | `REVIEW_REQUIRED` ≠ `MISSING_INFORMATION` (distinct codes, distinct texts); absence of allergies is never inferred from missing information | PASS\* | S § E "the six outcomes come from the server …", "no recorded allergy is 'nothing recorded' …"; U "eligibility: six distinct published outcomes …", "allergies: an empty list is 'nothing recorded' …" |
| MOB-NU-06 | Diet authorizations and restrictions are revisions; a stale context version is refused by the server and locally before sending | PASS\* | S § V (two tests); U "consequential acts re-read …" |
| MOB-NU-07 | Capacity is server-held (hold, release, retained, issued); never computed on the client; one slot per patient, date and period | PASS\* | S § B (three tests), § X "… RETAINS the prepared portions" |
| MOB-NU-08 | Stale preparation evidence is invalidated after a context change: never issued or delivered (withheld locally, refused by the server); a new preparation restores it; old evidence stays readable | PASS\* | S § S (two tests); U "stale evidence is never issued or delivered …" |
| MOB-NU-09 | Issue ≠ delivery ≠ receipt; receipt ≠ consumption (no operation, field or code names consumption) | PASS\* | S § A (two tests), § H (two tests); U source scan |
| MOB-NU-10 | Independent verification: the preparer is refused 403; a rejection needs a reason; the task is offered to ANOTHER worker | PASS\* | S § D (three tests) |
| MOB-NU-11 | No autonomous diets: nothing suggests, substitutes or recommends | PASS\* (source scan) | U "no code names consumption, recommends, suggests or substitutes …"; localization not written yet |
| MOB-NU-12 | Hospital isolation and context visibility (patient, Care, department staff; issue room only to patient, Care and the assigned worker) | PASS\* | S § I (two tests) |
| MOB-NU-13 | Idempotency, expected versions, unknown outcome without a second commitment | PASS\* | S § R (three tests) |
| MOB-NU-14 | Pagination beyond 100 rows (pages of ≤ 99, cursor bound to filters and actor) | PASS\* | S § M; U "pages: …" |
| MOB-NU-15 | The one date path parameter (`serviceDate`) is validated by its published schema | PASS\* | S § C (impossible dates refused 400 by the MOCK core) |
| MOB-NU-16 | Denied deep links start zero requests; loading / error / retry; rendered flows; localization sq / en | NOT IMPLEMENTED | screens not written |
| MOB-NU-17 | Device, VoiceOver / TalkBack | NOT TESTED | cross-cutting limitation |
