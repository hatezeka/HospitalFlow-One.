#!/usr/bin/env bash
# HospitalFlow One — official local validation gate (P16.08), portable.
#
# Runs the official gate commands from mobile/, records each exit code and keeps
# every log. Works on Linux, macOS and Git Bash on Windows.
#
#   GATE=<name> bash tools/validation/gate.sh
#
# Environment:
#   GATE          name of this run (default: gate)
#   HF1_GATE_OUT  parent directory for results (default: ${TMPDIR:-/tmp}/hf1-gate)
#   HF1_GATE_SKIP space-separated step names to skip, e.g. "export-ios export-android"
#                 (a skipped step is recorded as "SKIPPED", never as 0)
#
# Output: $HF1_GATE_OUT/$GATE/{exits.txt,<step>.log,jest.json,export-*}
# A step passes only when its line in exits.txt reads "<step> 0".
# The web/android/ios exports use synthetic EXPO_PUBLIC_* values only.
set -u
MOBILE="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$MOBILE" || exit 2
NAME="${GATE:-gate}"
G="${HF1_GATE_OUT:-${TMPDIR:-/tmp}/hf1-gate}/$NAME"
mkdir -p "$G"
: > "$G/exits.txt"
SKIP=" ${HF1_GATE_SKIP:-} "
run() {
  name=$1; shift
  case "$SKIP" in *" $name "*) echo "$name SKIPPED" >> "$G/exits.txt"; return;; esac
  "$@" > "$G/$name.log" 2>&1
  echo "$name $?" >> "$G/exits.txt"
}
run npm-ci npm ci
run ls-all npm ls --all
run contracts-check npm run contracts:check
run api-check npm run api:check
run contracts-compat npm run contracts:compat
run services-digest npm run contracts:services-digest
run digest-check node scripts/emergency-contract-digest.mjs --check
run communication-digest node scripts/communication-contract-digest.mjs --check
run narrative-check npm run contracts:narrative
run typecheck npm run typecheck
run lint-full npm run lint:full
run expo-lint npm run lint
run test-ci npm run test:ci -- --json --outputFile="$G/jest.json"
EXPO_OFFLINE=1 run expo-check npx expo install --check
run audit npm audit --json
run audit-prod npm audit --omit=dev --json
export EXPO_PUBLIC_HF1_ENVIRONMENT=synthetic
export EXPO_PUBLIC_SUPABASE_URL=https://synthetic-project.hf1.synthetic
export EXPO_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_synthetic0000000000000000
export EXPO_PUBLIC_HF1_API_BASE_URL=https://api.hf1.synthetic
for p in android ios web; do
  rm -rf "$G/export-$p"
  run "export-$p" npx expo export --platform "$p" --output-dir "$G/export-$p"
done
run diff-check git diff --check
echo DONE >> "$G/exits.txt"
echo "results: $G"
cat "$G/exits.txt"
