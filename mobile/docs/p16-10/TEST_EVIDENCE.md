# Evidenca P16.10

Gate `p1610-final-20261209-02` u ekzekutua nga `mobile/` me `CI=1 EXPO_NO_DOTENV=1` në Git Bash. Përdori vetëm origjina sintetike për eksportet. Provat e fokusuara të adapterit kaluan 81 teste në 9 suita. Gate-i i plotë kaloi 2 232 teste në 101 suita. Krahasimi sipas skedarit, titullit, statusit dhe shumëfishimit ruajti të 2 228 rastet e P16.09-B.

| Komanda | Dalja |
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

Të dy auditimet dhanë zero dobësi. `git fsck --no-dangling` dhe `git diff --exit-code HEAD -- package.json package-lock.json contracts` dolën 0. Referencat e degëve në GitHub përputhen me leximin fillestar. Kontrolli online i Expo-s me 15 rekomandime ruhet si evidencë historike.

| Mbulimi | P16.09-B | P16.10 |
| --- | ---: | ---: |
| Statements | 88.42% | 88.41% |
| Branches | 83.80% | 83.75% |
| Functions | 84.63% | 84.62% |
| Lines | 91.11% | 91.13% |

Kontrolli pararendës zbuloi rend të ndryshuar të gabimeve të konfigurimit. P16.10 ruajti rendin auth/API dhe shtoi profilin pas tyre. Raporti që kaloi u gjenerua pas korrigjimit.

## Chrome dhe integriteti i eksporteve

node tools/web-verification/run.mjs doli 0. Kaluan 73 kontrolle dhe 67 nënkontrolle; W01-W72 dhe 67 nënkontrollet historike ruhen. W73 provoi gabimin e kontrolluar, zero kërkesa te destinacioni i redirect-it dhe rikuperimin pas rihyrjes. W68 ruajti matricën 320/390 px, dy temat dhe dy gjuhët. W69 regjistroi 25 operacione dhe zero kërkesa jashtë mjedisit sintetik. W70/W71 ushtruan stream HTTP real në loopback.

SHA-256 i inventarit para dhe pas Chrome: f93964bf0e81f05721412d7d04a5f9ea4ac09f2dab811b3caa6b1c55b76fcede.

| Platforma | Skedarët | Bajtet | SHA-256 i inventarit |
| --- | ---: | ---: | --- |
| web | 530 | 13181914 | 085dc8dfb91b7edfd33d408e5c56481db4c7d7367b70508538b9233739d22d69 |
| android | 31 | 9321849 | ee5821a630ae72c57acf06291b7a93d39b52e81a6e2497feaebe568627c70995 |
| ios | 27 | 8115429 | 4b9a0539bbf8a99b11317d33a6e42c02842ecb7c29ff40f38532f30dbd9ef48f |

Evidenca ruhet te HospitalFlow-One-P1610-FINAL-20261209-41564bb.evidence dhe indeksohet nga manifesti SHA-256.
