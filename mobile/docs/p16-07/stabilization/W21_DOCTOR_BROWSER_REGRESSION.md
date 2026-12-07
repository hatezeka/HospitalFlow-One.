# W21: Doctor workspace browser regression (P16.07 stabilization S-A)

This is a regression of the existing P16.05 Doctor workspace, run in the installed Google Chrome against a fresh web export of the current working tree. The full P16.06.02 browser suite was rerun in the same run.

**Scope:** synthetic data only. No external host was contacted: W40 passed and recorded zero blocked-host violations. No application code, dependencies or `docs/p16-06/` evidence were changed.

## Setup

| Item | Value |
|---|---|
| Browser | Google Chrome 159.0.8154.59 (installed), headless, driven by `playwright-core` 1.65.2 |
| Bundler for the synthetic backend | `esbuild` 0.28.2 |
| Tools location | external folder (`HF1_WEB_TOOLS`), not an app dependency |
| Export | `CI=1 npx expo export --platform web` with the synthetic `EXPO_PUBLIC_*` values (see `tools/web-verification/README.md`) |
| Backends | `src/test-utils/ops-backend.ts` (Appointment/Cleaning) and `src/test-utils/nursing-backend.ts` (P16.05/P07 doctor, nursing, workflow), wrapped by `tools/web-verification/harness-backend.ts` |
| Device / hospital zone | Europe/Tirane / Europe/Berlin (plus an Asia/Tokyo device-zone leak check, W22) |
| Actors | `physician` (DOCTOR_CODES, staff code DOC-0001), `nurseP07` (NURSE_CODES) and `patient`: synthetic `@hf1.invalid` identities |

The review is seeded as an offer from the synthetic ward nurse to the synthetic physician. It goes through the nursing backend's own doctor-review route (task IN_PROGRESS, assignment ACCEPTED).

## Rerun

```bash
cd mobile
HF1_WEB_TOOLS=<tools-dir> HF1_WEB_EXPORT=<export-dir> HF1_WEB_OUT=<output-dir> node tools/web-verification/run.mjs
# W21 only:
HF1_WEB_ONLY=doctor HF1_WEB_TOOLS=<tools-dir> HF1_WEB_EXPORT=<export-dir> HF1_WEB_OUT=<output-dir> node tools/web-verification/run.mjs
```

## Totals

| Level | Pass | Fail | Not tested |
|---|---|---|---|
| Top-level checks W01–W42 | 42 | 0 | 0 |
| W21 sub-checks W21a–W21i | 9 | 0 | 0 |

Full results are in [web-verification-results.json](web-verification-results.json).

## W21 sub-checks

| ID | Check | Result | Evidence |
|---|---|---|---|
| W21a | Physician signs in. The chooser offers Doctor and not Nursing (F-02). Doctor opens its home | PASS | Entries are `workspace-doctor` and `workspace-careRecords`. `workspace-careRecords` (Patients and encounters) is legitimately granted by `encounter.read.assigned`. |
| W21b | The home shows staff code, role, specialization and department | PASS | "Staff code DOC-0001 · Role Doctor", "Synthetic internal medicine" and department `…d311` |
| W21c | The assigned-patients list shows only the assigned patient | PASS | The unassigned patient is not listed |
| W21d | The review inbox opens and lists the offered review | PASS | Row `doctor-inbox-…00da00000003` |
| W21e | The review detail never shows or requests the private assistance description | PASS | Description shown: false. `/assistance` requested: false. |
| W21f | Accept sends exactly one POST with the expected version and an Idempotency-Key | PASS | One POST to `/doctors/reviews/{id}/accept`, body `{"version":0}`, key present, 200. The doctor task moved to version 1. |
| W21g | The ward nurse is offered Nursing, not Doctor. In-app `/doctor` is denied with 0 doctor requests (F-02) | PASS | `access-denied` shown, 0 `/doctors/` calls |
| W21h | A patient-only identity is denied at `/doctor` and at `/doctor/reviews/{id}` with 0 doctor requests (F-01) | PASS | `access-denied` both times, 0 `/doctors/` calls |
| W21i | Doctor home and review inbox at sq/en × light/dark × 390/320: no horizontal overflow, targets ≥ 44 px, `lang` follows the UI | PASS | 16 screens: overflow 0, no small targets, `lang` correct |

The umbrella W21 is PASS only when every sub-check passes.

## Changes compared with the P16.06.02 run (`docs/p16-06/`, unchanged)

- **IDs and names:** W01–W42 keep the same IDs and names. W21 changes from a smoke check to the umbrella of W21a–W21i.
- **Call counts:** only the counts in three check names grew, because W21 now makes real doctor, nursing and workflow calls:
  - W35: 605 → 705 calls;
  - W36: 440 → 510 calls;
  - W38: 17 → 18 idempotent writes (the doctor accept).
- **24-hour time output (S-B):** no text expectation had to be adapted. The W22 slot text is identical to P16.06.02: "8 Dec 2026, 09:00 – 8 Dec 2026, 09:30".
- **Harness correction during development:** the first draft of W21a/W21g counted `workspace-careRecords` as "Nursing". That was wrong: F-02 concerns the Nursing workspace, and Patients and encounters is shared by doctors and nurses by design (`src/navigation/workspace-catalog.ts`). The check now targets `workspace-nursing` exactly, which also makes W21g stricter for the nurse.

## Not tested (honest limits)

- Native iOS and Android builds. This is a web export in desktop Chrome with mobile viewports.
- A real backend and a real Supabase. All responses come from the labelled synthetic contract mocks.
- Doctor actions after acceptance: execute, response create/amend and clarification. Only the accept transition is exercised in the browser; the others remain covered by the Jest suites.
- Screen readers and keyboard-only navigation. Assistive-technology behaviour beyond `lang`, target size and overflow was not checked.

## Screenshots (`screenshots/`, 17 PNG, about 1.7 MB)

- W21 flow: `w21-01` … `w21-08`.
- W21 matrix samples: `w21-matrix-sq-light-320-*` and `w21-matrix-en-dark-390-*`.
- Samples confirming the earlier checks still pass:
  - `life-03` (booking detail, 24-hour time);
  - `life-16` (worker checklist);
  - `auth-01` (patient denied);
  - `zone-01` (Tokyo device, Berlin hospital);
  - `matrix-sq-light-320-05` (cleaning tasks at 320 px).

The full set of 105 screenshots is regenerated in `HF1_WEB_OUT` on every run.

## Product defects

None found.
