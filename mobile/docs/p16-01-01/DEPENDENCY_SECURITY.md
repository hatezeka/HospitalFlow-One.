# P16.01.01 — Dependency security inventory (MOB-STAB-02…05)

Evidence: `npm audit --json` before and after, `npm ls`, `package-lock.json`
diff, registry metadata (`npm view`) and the packed public APIs of the candidate
versions. Node 22.23.5, npm 10.9.9, Expo SDK 58 (`expo ~58.0.23`),
React Native 0.88.1. Nothing was suppressed, `npm audit fix --force` was not
used, and Expo SDK and React Native were not downgraded.

## 1. Counts

| | total | critical | high | moderate | low |
|---|---|---|---|---|---|
| P07 baseline (`9744482`), full | 8 | 1 | 1 | 5 | 1 |
| P16.01 (`bc9dccc`), full | 26 | 1 | 1 | 23 | 1 |
| P16.01 (`bc9dccc`), `--omit=dev` | 24 | 1 | 1 | 21 | 1 |
| **P16.01.01, full** | **0** | 0 | 0 | 0 | 0 |
| **P16.01.01, `--omit=dev`** | **0** | 0 | 0 | 0 | 0 |

The 26 entries are package nodes. They reduce to **6 vulnerable packages
carrying 11 distinct advisories**. The other 20 nodes (`expo`, `jest`,
`jest-expo`, `@react-native/jest-preset`, `@expo/fingerprint`, `babel-jest`,
`@jest/*`, `jest-*`, `babel-plugin-istanbul`, `test-exclude`) are flagged only
because they depend on one of the six. npm's own suggestion for them was a
semver-major downgrade (`expo@52.0.49`, `jest-expo@56.0.0`, `jest@30.4.2`),
which was rejected.

`--omit=dev` still reported 24 because `glob`/`minimatch` are also reached from
`expo` → `@expo/cli` / `@expo/fingerprint`, which are production-graph packages
in the lockfile. Being in the production *install* graph does not mean the code
ships in the app: all six packages run in Node (CLI, Metro, dev server, test
runner), and none of them appears in the Android, iOS or web bundles.

## 2. Per-advisory inventory (before → after)

| Advisory | Severity (CVSS) | Package@installed | Dependency path(s) | Direct? | Exposure | Patched | Exploit prerequisites | Remediation (verified) |
|---|---|---|---|---|---|---|---|---|
| GHSA-ghv9-86vm-4v8m | critical | cross-spawn@7.0.6 | `expo`→`@expo/cli`→`@expo/spawn-async`; `react-native`→`@react-native/debugger-shell`; `eslint`; `execa@5`; `foreground-child` | transitive | build/dev tooling (Node); not in bundles | ≥7.1.0 | **Windows** host spawning a batch file with attacker-influenced arguments | override `cross-spawn` → **7.1.2** (same major) |
| GHSA-m6qr-m48x-3xhh | high | cross-spawn@7.0.6 | as above | transitive | as above | ≥7.1.0 | Windows; attacker-controlled argument ending in backslashes before `"` | same |
| GHSA-w3gc-668g-rf8f | high (8.1) | cross-spawn@7.0.6 | as above | transitive | as above | ≥7.1.1 | Windows; command string that is not a plain program name/path | same |
| GHSA-37g9-w4hg-h9qr | high (7.5) | ws@7.5.13; ws@8.22.1 | 7.x: `react-native`, `metro`, `@react-native/dev-middleware`, `react-devtools-core`; 8.x: `expo/@expo/cli`, `@expo/ws-tunnel` | transitive | Metro dev server, debugger/inspector, devtools, Expo tunnel (development only) | 7.5.14 / 8.23.0 | Network access to a running dev-server/inspector WebSocket; peer floods pings → memory exhaustion | overrides `ws@^7` → **7.5.14**, `ws@^8` → **8.23.1** (same majors) |
| GHSA-6jpm-p5cq-9q44 | moderate (5.3) | terser@5.51.2 | `metro-minify-terser` (Metro) | transitive | **build time** (release minification) | ≥5.51.3 | Input source maps carrying `sourcesContent` are minified; their source leaks into output maps | override `terser` → **5.51.4** |
| GHSA-w73w-hhm4-q25p | low (3.7) | node-forge@1.4.3 | `expo`→`@expo/cli`, `@expo/code-signing-certificates` | transitive | CLI code signing for updates | ≥1.4.4 | Parsing/using an attacker-supplied multi-prime RSA private key | override `node-forge` → **1.4.4** |
| GHSA-3g3m-2fjr-6pw4 | moderate | glob@10.5.0 | `jest`/`jest-expo` → `babel-plugin-istanbul@8`→`test-exclude@7` (7 nested copies) | transitive | **testing** (coverage) | ≥13.0.7 | Caller relies on `AbortSignal` to stop a traversal | override `glob` → **14.0.7** |
| GHSA-qxr8-q827-836c | moderate | glob@13.0.6 | `@expo/cli`, `@expo/fingerprint`, `@jest/reporters`, `jest-config`, `jest-runtime` | transitive | CLI/fingerprint (build), testing | ≥14.0.6 | Attacker-controlled `ignore` patterns (brace-expansion DoS) | same |
| GHSA-c6wh-w8c3-cv3g | moderate | glob@7.2.3, 10.5.0, 13.0.6 | 7.2.3: `@react-native/jest-preset`→`babel-jest@29`→`babel-plugin-istanbul@6`→`test-exclude@6` | transitive | build, testing | ≥14.0.6 | Absolute `ignore` pattern with a root/cwd path containing braces | same, plus override `babel-plugin-istanbul` → **^8.0.0** (removes `test-exclude@6`/`glob@7`) |
| GHSA-g3hv-75wg-m249 | moderate | minimatch@9.0.9, 10.2.6 | 9.x via `glob@10`; 10.x via `@expo/fingerprint`, `glob@13`, `test-exclude@7` | transitive | build (fingerprint), testing | ≥11.0.1 | Attacker-controlled glob patterns (globparts amplification DoS) | override `minimatch@>=7.0.0` → **11.0.10** |
| GHSA-c859-jr93-m5j4 | moderate (5.4) | minimatch@9.0.9, 10.2.6 | as above | transitive | as above | ≥11.0.8 | Code that relies on `minimatch.escape()` producing a literal matcher | same |

`minimatch@3.1.5` (ESLint, `eslint-plugin-react`, `eslint-plugin-import`) is
outside every advisory range (≥7.0.0) and was intentionally **not** overridden
(the override key is scoped to `>=7.0.0`).

## 3. Exact dependency changes

`package.json` gained an `overrides` block. No direct dependency, no Expo
package and no React Native version changed.

```json
"overrides": {
  "cross-spawn": "^7.1.2",
  "ws@^7": "^7.5.14",
  "ws@^8": "^8.23.1",
  "node-forge": "^1.4.4",
  "terser": "^5.51.4",
  "babel-plugin-istanbul": "^8.0.0",
  "glob": "^14.0.7",
  "minimatch@>=7.0.0": "^11.0.10"
}
```

Resolved lockfile changes (hoisted entries). The 95 removed entries are nested
duplicates (`glob@10`/`minimatch@9`/`test-exclude@7`/`babel-plugin-istanbul@8`
×7 and their helpers) collapsed by de-duplication, plus `glob@7` and its
helpers.

| Package | Before | After | Semver |
|---|---|---|---|
| cross-spawn | 7.0.6 | 7.1.2 | minor |
| ws (react-native/metro) | 7.5.13 | 7.5.14 | patch |
| ws (expo CLI) | 8.22.1 | 8.23.1 | minor |
| node-forge | 1.4.3 | 1.4.4 | patch |
| terser | 5.51.2 | 5.51.4 | patch |
| glob | 13.0.6 (and 10.5.0, 7.2.3) | 14.0.7 | major (transitive) |
| minimatch (≥7 line) | 10.2.6 (and 9.0.9) | 11.0.10 | major (transitive) |
| path-scurry (glob dependency) | 2.0.2 | 3.0.3 | major (follows glob 14) |
| babel-plugin-istanbul (babel-jest 29 path) | 6.1.1 | 8.0.0 | major (dev only) |
| test-exclude (hoisted) | 6.0.0 | 7.0.2 | major (dev only) |
| istanbul-lib-instrument (hoisted) | 5.2.1 | 6.0.3 | major (dev only) |

## 4. Compatibility verification for the transitive major bumps

* **glob 13 → 14**: identical CommonJS export set (`glob`, `globSync`, `sync`,
  `Glob`, `escape`, `hasMagic`, iterate/stream variants) verified by loading
  both packed versions. Option types differ only by removed `debug` and added
  `normalize`. No consumer passes `debug`. glob 10 → 14 adds `braceExpandMax`
  only. Node engine `18 || 20 || >=22` (we run 22).
* **minimatch 9/10 → 11**: v11 removes the top-level `makeRe` export. Every
  affected consumer was inspected: `@expo/fingerprint` uses `new Minimatch()` /
  `.match()`, `test-exclude@7` uses `minimatch()`, `glob@14` is built for v11.
  No consumer imports `makeRe`. Node engine `20 || >=22`.
* **babel-plugin-istanbul 6 → 8** (only under `@react-native/jest-preset`'s
  `babel-jest@29`): same Babel-plugin interface; the Jest 30 toolchain already
  used v8.
* **Runtime evidence**: clean `npm ci`, `npm ls` (exit 0, overrides shown as
  `overridden`), all 201 tests, coverage instrumentation (identical 172-test
  coverage figures before adding new tests), `expo config`, `expo install
  --check` (offline), Android/iOS/web release exports (Metro + terser +
  fingerprint), and the web dev server all pass.

## 5. Unresolved findings

None. No critical or high finding remains. Production readiness is not
claimed on this basis alone.

Caveats:

* `expo install --check` ran offline (`EXPO_OFFLINE=1`) because the Expo API
  host is not reachable from this environment. It validated direct
  dependencies against the SDK's bundled module list only.
* Overrides force transitive versions outside some declared ranges
  (e.g. `test-exclude@7` declares `glob ^10`). Review and remove each override
  when the upstream packages adopt fixed ranges, and re-run this inventory on
  every Expo SDK upgrade.
* The advisory database changes daily. These results reflect the run on
  2026-12-06.
