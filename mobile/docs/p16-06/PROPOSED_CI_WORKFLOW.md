# P16.06.02 — Proposed frontend validation workflow (FOR REVIEW, NOT ACTIVE)

**Status:** proposal only. Nothing was added to `.github/workflows/`, and no repository setting was changed. Activating it requires separate explicit authorization from the maintainer.

## Why it is only a proposal

Checked on 2026-12-07:

| Check | Result |
|---|---|
| `gh api repos/hatezeka/HospitalFlow-One./actions/permissions` | `enabled: true`, `allowed_actions: all` |
| `git ls-tree -r HEAD .github` (on `feature/hospitalflow-one-frontend`) | empty: the branch has no workflow |
| `gh workflow list` | no workflow in the repository |

So no suitable existing workflow can be triggered. The official P16.06.02 gate was run instead in an isolated local clone with real registry access (see `TEST_EVIDENCE.md`, section 0). This workflow is for future repeatable validation on GitHub-hosted runners.

## Properties

- Runs only for `feature/hospitalflow-one-frontend` (push limited to `mobile/**`, or manual `workflow_dispatch`).
- Official GitHub-hosted `ubuntu-latest` runner, Node.js 22 (the line used in P16.05).
- `npm ci` from the committed `package-lock.json`; the job fails if the lockfile changes.
- Only the project's existing scripts and the commands already in the established gate.
- Synthetic, non-working `EXPO_PUBLIC_*` values (the same ones used since P16.01.01). No secrets and no production credentials.
- `permissions: contents: read` only. No deployment, release, publish or write step.
- Evidence (Jest JSON, coverage, audits, exports, bundle scan) is uploaded as a 14-day artifact.

## Workflow file (proposed path: `.github/workflows/mobile-frontend-validation.yml`)

```yaml
name: mobile-frontend-validation

on:
  workflow_dispatch:
  push:
    branches: [feature/hospitalflow-one-frontend]
    paths: ['mobile/**']

permissions:
  contents: read

concurrency:
  group: mobile-frontend-validation-${{ github.ref }}
  cancel-in-progress: true

jobs:
  validate:
    if: github.ref == 'refs/heads/feature/hospitalflow-one-frontend'
    runs-on: ubuntu-latest
    timeout-minutes: 45
    defaults:
      run:
        working-directory: mobile
    env:
      CI: '1'
      EXPO_PUBLIC_SUPABASE_URL: https://synthetic-project.supabase.co
      EXPO_PUBLIC_SUPABASE_ANON_KEY: sb_publishable_synthetic0000000000000000
      EXPO_PUBLIC_HF1_API_BASE_URL: https://api.hf1.synthetic
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: false

      - uses: actions/setup-node@v4
        with:
          node-version: '22'
          cache: npm
          cache-dependency-path: mobile/package-lock.json

      - name: Install (lockfile only)
        run: npm ci

      - name: Lockfile unchanged
        run: git diff --exit-code -- package.json package-lock.json

      - name: Expo and dependency consistency
        run: |
          EXPO_OFFLINE=1 npx expo install --check
          npx expo config --type public > /dev/null
          npm ls --all > /dev/null

      - name: Contract integrity and deterministic client
        run: |
          npm run contracts:check
          npm run api:check
          npm run api:generate
          git diff --exit-code -- src

      - name: Strict TypeScript
        run: npm run typecheck

      - name: ESLint
        run: |
          npm run lint:full
          npx expo lint

      - name: Jest regression with coverage
        run: npx jest --ci --coverage --json --outputFile=../evidence/jest.json

      - name: Dependency audits
        run: |
          npm audit --json > ../evidence/audit.json
          npm audit --omit=dev --json > ../evidence/audit-prod.json

      - name: Release exports
        run: |
          for p in android ios web; do
            npx expo export --platform "$p" --output-dir "../evidence/export-$p"
          done

      - name: Release bundle isolation
        run: |
          set -e
          patterns='nursing-backend createNursingBackend patient-backend createPatientBackend session-doubles test-utils NURSE_CODES DOCTOR_CODES NUR-0001 DOC-0001 doctorSelf setDoctorTask SIMULATED fixture- ops-backend createOpsBackend OPS_CODES 5e000000-0000-4000-8000 @testing-library expo-router/testing-library sk_live kerkesat_pastrimit'
          hits=0
          for pat in $patterns; do
            if grep -rlaF -- "$pat" ../evidence/export-*; then echo "FORBIDDEN: $pat"; hits=1; fi
          done
          if grep -raoE 'sb_secret_[A-Za-z0-9]{8,}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}' ../evidence/export-*; then hits=1; fi
          test "$hits" = 0

      - name: Keep evidence
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: p16-frontend-validation-evidence
          path: |
            evidence/jest.json
            evidence/audit*.json
            mobile/coverage/coverage-final.json
            mobile/coverage/lcov.info
          retention-days: 14
```

Not included, and deliberately so: browser verification at 320 and 390 px. That needs a synthetic backend harness outside the repository; it stays a separate step (see `TEST_EVIDENCE.md`).
