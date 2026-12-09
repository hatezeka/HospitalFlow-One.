# P16.09-A test evidence

This record preserves the pre-publication checkpoint evidence. See [final qualification](FINAL_QUALIFICATION.md) for the later run with W70 and the final exports.

The checkpoint gate ran on 2026-12-09 via Git Bash from `mobile/` with `GATE=p1609a-candidate-20261209-02` and `CI=1`. Base `9d8dccee6c69a2798c467fdd641f3a8c77c3ddca`, tree `d232a19e8c3547333b36b92df11d446dae9b3658`, parent `a957fb785a4ec31cadb0fb94ed71afa40665c6a0`. GitHub confirmed the same base on the authorized Cloud frontend branch.

| Gate command | Exit |
| --- | ---: |
| `npm ci` | 0 |
| `npm ls --all` | 0 |
| `npm run contracts:check` | 0 |
| `npm run api:check` | 0 |
| `npm run contracts:compat` | 0 |
| `npm run contracts:services-digest` | 0 |
| `node scripts/emergency-contract-digest.mjs --check` | 0 |
| `node scripts/communication-contract-digest.mjs --check` | 0 |
| `npm run contracts:narrative` | 0 |
| `npm run typecheck` | 0 |
| `npm run lint:full` | 0 |
| `npm run lint` | 0 |
| `npm run test:ci -- --json --outputFile=<gate>/jest.json` | 0 |
| `EXPO_OFFLINE=1 npx expo install --check` | 0 |
| `npm audit --json` | 0 |
| `npm audit --omit=dev --json` | 0 |
| `npx expo export --platform android --output-dir <gate>/export-android` | 0 |
| `npx expo export --platform ios --output-dir <gate>/export-ios` | 0 |
| `npx expo export --platform web --output-dir <gate>/export-web` | 0 |
| `git diff --check` | 0 |

All 20 gate commands passed. The Communication digest covers 24 JSON operations, one SSE operation and seven idempotent commands. Git integrity `git fsck --no-dangling` passed. Both npm audit reports returned zero vulnerabilities in every severity. `npm ci` installed 1,254 packages. The supplementary online Expo check exited 1 and listed 14 newer recommended versions. Package and lockfile bytes match P16.08. The three exports succeeded on those locked versions.

Jest passed 2,223/2,223 cases across 98/98 suites. The case-by-case multiset comparison against the published gate preserved all 2,182 baseline results and added 41 cases. Five invalid frame inputs share a parameterized test title, so the existing unique-title comparator reports 37 new titles. The four new suites cover all 25 synthetic operations, rendered authorization and commands, 14 cross-domain projections and realtime framing/reconciliation. The focused open-handle run passed all 41 Communication cases and reported no open handles. The full parallel run recorded a worker exit warning. Exact localization check found 102 equal, nonempty keys in each language.

| Coverage | P16.08 | P16.09-A |
| --- | ---: | ---: |
| Statements | 88.85% | 88.43% |
| Branches | 84.35% | 83.80% |
| Functions | 84.89% | 84.70% |
| Lines | 91.44% | 91.12% |

| Export | Files | Bytes | SHA-256 of relative path, size and content hash inventory |
| --- | ---: | ---: | --- |
| Android | 31 | 9,315,387 | `de2a051018ebb2217427101f17ad33ff6149bfdbae8d747765586958d46e8b12` |
| iOS | 27 | 8,112,947 | `b33a78dc835f9f57bef7de34e017349d752b07e7d595a952450062324889557a` |
| Web | 530 | 13,178,701 | `a7629445cbc4e16528786f3ce6ca55fd18d3ca906633cae2e669666a8d3201f8` |

Release scan of JS, Hermes bytecode and HTML found zero selected Communication test fixture markers. The earlier P16.08 observation of a native Hermes local build path still applies to release preparation.

## Chrome regression on the gated Web export

All 69 controls and all 67 sub-controls passed, with zero failures or skipped results. Comparison with the P16.08 browser report retained every passing W01-W61 control and each of the 67 prior passing sub-controls. W61 recorded zero uncaught page errors. W62-W69 exercised Communication entry, inbox state transitions, preferences, endpoint lifecycle, thread and participant commands, oversight, reconnect with hospital isolation, bilingual responsive layout and network isolation. W69 observed 24 distinct operations in Chrome and zero external requests. The remaining notification trace operation was exercised by the typed Jest scenarios.

Chrome used the same gated export. Inventory file SHA-256 before and after the run matched: 4defb6a212d4c4816b3a5d5ff8b6e5eb4fc51acbab8fa37902b7994f6cabef3b. App exports and the browser harness used synthetic inputs. Native devices, physical notifications, clinical validation, VoiceOver and TalkBack remain NOT TESTED.

The source checkpoint and evidence are preserved under the authorized Frontend backup directory. The selective manifest links the exact source/archive hashes, gate exits and evidence hashes.
