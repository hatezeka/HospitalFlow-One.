# Browser verification of the web export (synthetic data only)

Reproducible Chrome checks for the HospitalFlow One web export. It contains:

- W01–W42 from P16.06.02: Appointment, Cleaning, authorization, the layout matrix and transport.
- W21, the P16.05 Doctor workspace regression, with sub-checks W21a–W21i (added in P16.07 S-A).
- W43–W52 from P16.07: Ambulance, Emergency Dispatch and Emergency Team (entry and denial, fleet, missions, location and ETA, hospital time, the layout matrix, dispatch, receiving readiness, arrival, handover and acceptance, completion, recovery and closure, network isolation), with lettered sub-checks.
- W53–W61 from P16.08 (local recovery, 2026-12-08): Internal Transport, Equipment, Laboratory and Radiology (workspace entry and denial, the transport request list, the canonical asset registry, the INT-49 business-state refusals of laboratory completion and radiology closure, the layout matrix, network isolation). W57 (Pharmacy: entry, denial, home matrix, request creation W57d) and W58 (Nutrition: entry, creation, denial, home and request matrices) were NOT TESTED in the first local run and are real checks since the final Cloud / local reconciliation (2026-12-08). W57d and the page-error assertion of W58b were added after W58b exposed D-9, a release-build-only crash (see `docs/p16-08/INTEGRATION_ISSUE_REGISTER.md`).

The final checks include W57e/f (independent Pharmacy verification, issue, named receipt, loading, localized retry and empty state) and W58f–h (Nutrition issue, delivery, receipt, allergy-change invalidation, and switching between two synthetic hospital memberships). The runner records each command and its version and idempotency header at the browser boundary.

The suite talks to no real service:

- Supabase Auth and the HospitalFlow API are answered in-process by the labelled synthetic backends in `src/test-utils/`, wrapped by `harness-backend.ts`.
- The P16.07 actors (`EM_ACTORS`) belong to the emergency backend's own synthetic hospitals (`5e700000-` prefix); their upstream facts are created by the test-only flow drivers (`src/test-utils/emergency-*-flow.ts`) through the real typed client.
- The P16.08 actors (`SVC_ACTORS`) belong to the services backend's synthetic hospital (`5e710000-` prefix); its facts (one transport request, a laboratory order with a pending acknowledgement, a radiology order) are created by `src/test-utils/{transport,laboratory,radiology}-flow.ts` through the real typed client.
- Every request to any other non-loopback host is blocked and recorded as a violation.

## What lives where

| Path | Role |
|---|---|
| `run.mjs` | Orchestrator: bundles the backend, serves the export, launches Chrome, runs the modules and writes the results. |
| `config.mjs` | Reads the `HF1_*` environment variables (no hard-coded session paths). |
| `build-backend.mjs` | Bundles `harness-backend.ts` with esbuild into the **output** directory. |
| `harness-backend.ts` | Synthetic actors and routing to `ops-backend` / `nursing-backend` / `emergency-backend` / `services-backend`; P16.07 and P16.08 fixture seeding. |
| `lib.mjs` | Static server, synthetic auth, API routing, host blocking and layout probes. |
| `session.mjs` | Result recording (stable W-ids), click/visible helpers and screenshots. |
| `checks/ops.mjs` | W01–W42 (W21 delegates to `checks/doctor.mjs`). |
| `checks/doctor.mjs` | W21 umbrella plus W21a–W21i. |
| `checks/emergency.mjs` | W43–W52 (P16.07) with lettered sub-checks. |
| `checks/services.mjs` | W53–W61 (P16.08) with lettered sub-checks. |

Nothing in `src/` imports this folder:

- Jest only matches `src/**`, and `expo export` only bundles the router app.
- The tools are **not** application dependencies; they live in an external folder (next section).
- `npm run lint:full` and `npm run typecheck` cover this folder without any config change.

## One-time setup (outside `mobile/`)

Create the tools folder in any directory outside the repository:

```powershell
mkdir C:\hf1-web-tools; cd C:\hf1-web-tools
npm init -y
npm i playwright-core@1.65.2 esbuild@0.28.2
```

The suite uses the installed Google Chrome and downloads no browser. Its default path is `C:/Program Files/Google/Chrome/Application/chrome.exe`; override it with `HF1_CHROME`.

## Build the web export (synthetic values)

Run this from `mobile/`, in Git Bash:

```bash
CI=1 \
EXPO_PUBLIC_HF1_ENVIRONMENT=synthetic \
EXPO_PUBLIC_SUPABASE_URL=https://synthetic-project.hf1.synthetic \
EXPO_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_synthetic0000000000000000 \
EXPO_PUBLIC_HF1_API_BASE_URL=https://api.hf1.synthetic \
npx expo export --platform web --output-dir <export-dir>
```

The origins must be exactly these synthetic values, because `lib.mjs` routes only them. Choose an `<export-dir>` outside the repository.

## Run

Run this from `mobile/`, in Git Bash:

```bash
HF1_WEB_TOOLS=C:/hf1-web-tools \
HF1_WEB_EXPORT=<export-dir> \
HF1_WEB_OUT=<output-dir> \
node tools/web-verification/run.mjs
```

| Variable | Required | Meaning |
|---|---|---|
| `HF1_WEB_TOOLS` | yes | Folder that contains `node_modules/playwright-core` and `node_modules/esbuild`. |
| `HF1_WEB_EXPORT` | yes | Output of the export step above. |
| `HF1_WEB_OUT` | no | Results directory (default: `<system temp>/hf1-web-verification`). |
| `HF1_CHROME` | no | Chrome executable. |
| `HF1_WEB_ONLY` | no | `doctor` runs only W21 and its sub-checks; `emergency` runs only W43–W52; `services` runs only W53–W61; the default runs everything. |

The run writes these outputs to `HF1_WEB_OUT`:

- `web-verification-results.json`, with the summary, every result (`pass`: `true` / `false` / `null` = NOT TESTED) and the layout issues;
- `screenshots/*.png`;
- `harness-backend.cjs`, the bundled backend.

The exit code is `1` if any check or sub-check fails.

Evidence that is kept in the repository is copied by hand into `docs/<package>/…`. Keep only a small selection of screenshots there.

## Rules

- Synthetic data and the labelled mocks only; never point the export at a real Supabase project or API.
- Never relax a check to make it pass. A failure is recorded as it is, and product defects are reported, not patched from here.
- Keep the W-ids stable: new checks get new ids or lettered sub-checks.
- `build-backend.mjs` replaces exactly one module in the Node bundle, `@/session/SessionProvider`, with a stub that throws if called: the emergency flow drivers import the feature API factories, whose modules also export React hooks that the harness never calls. A second plugin gives `src/test-utils/` modules that read the pinned contract snapshot through `__dirname` their own source directory (otherwise the bundle would look in the output directory); the module content is otherwise unchanged.
