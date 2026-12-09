# Raporti inxhinierik P16.09-B

## Baza dhe ndryshimet

`feature/hospitalflow-one-frontend-cloud` filloi me working tree të pastër dhe HEAD lokal/remote `029c35a997c0b4008b5709bea3bde50f1f666edd`. Tree `8c0c5f82444a328f0721a760c1c867807c712885`, prindi P16.08 `9d8dccee6c69a2798c467fdd641f3a8c77c3ddca`. Të gjitha referencat në GitHub, përfshirë gjashtë degët e mbrojtura, përputhen para dhe pas punës. Lockfile SHA-256 `97fd50e67c85aa11af0f5f046608da7458da2667c5aa70f7b75ddf4ff4fa3e53`. Paketa dhe kontratat janë identike me bazën.

P16.09-A e linte SSE të menaxhuar nga sesioni, pa një kufi të veçantë për kalimin në sfond. P16.09-B e mbyll lidhjen kur aplikacioni kalon në inactive/background, bashkon riverifikimet në të njëjtin kontekst dhe në rikthim hap një stream vetëm nëse sesioni dhe autorizimi janë ende të vlefshëm. U shtua kufiri i kornizave që parser-i mund të prodhojë nga një lexim. Statusi i pezullimit ka tekst SQ/EN dhe live region në Web. Nuk u shtuan operacione, varësi ose autorizime.

## Gate dhe rezultatet

Ekzekutimi nga `mobile/` përdori `CI=1 EXPO_NO_DOTENV=1 GATE=p1609b-final-20261209-01 bash tools/validation/gate.sh`. Gate-i ekzekutoi komandat në rendin e mëposhtëm.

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

Të shtatë kontrollet e kontratës kaluan edhe para ndryshimeve. Kontrolli i pavarur i identiteteve Jest, barazia e 103 çelësave të përkthimit, `git fsck --no-dangling`, krahasimi i SHA-ve remote dhe prova e izolimit të skedarëve dolën 0. Kontrolli online Expo nga P16.09-A doli 1 dhe mbetet evidencë historike, me të njëjtat varësi dhe propozim. Të dy auditimet e kësaj pakete dhanë zero dobësi.

| Mbulimi | P16.09-A | P16.09-B |
| --- | ---: | ---: |
| Statements | 88.44% | 88.42% |
| Branches | 83.81% | 83.80% |
| Functions | 84.70% | 84.63% |
| Lines | 91.13% | 91.11% |

Jest kaloi 2 228/2 228 raste në 99/99 suita. Krahasimi sipas shtegut, titullit, statusit dhe numrit të përsëritjeve ruajti të 2 224 rastet e publikuara. Katër rastet e reja provojnë pezullimin, rikthimin, revokimin, përfundimet e vona dhe kufirin e kornizave.

`node tools/web-verification/run.mjs` doli 0 mbi eksportin Web të gate-it. Chrome kaloi 72/72 kontrolle dhe 67/67 nënkontrolle. W71 përdori lidhje reale HTTP loopback dhe sinjale visibility të shfletuesit për të provuar pezullimin dhe rakordimin. W72 përdori Tab dhe Enter për një read të verifikuar në 320 px dhe temën e errët. W68 ruajti matricën 320/390 px, dy gjuhët dhe dy temat. Ekzekutimi i fokusuar W62–W72 doli 0. Krahasimi me P16.09-A ruajti W01–W70 dhe të 67 nënkontrollet. W69 ushtroi 25 operacionet P15.

| Eksporti | Skedarët | Bajtet | Digest SHA-256 i inventarit |
| --- | ---: | ---: | --- |
| Web | 530 | 13180146 | `3f9d2a5b4dd6c67ea691f9edca113a54034c9ee43554c7ce09c31fa4eed38d78` |
| Android | 31 | 9318374 | `fed79705ef2c1a91ec4acc6c12a77b645e73d4e95a08de77b5643038e6996545` |
| iOS | 27 | 8112202 | `a5c3f5a00d9cf7f0e025249a69112450810d5b7a0bbdf2c8114a3236178d15a3` |

Inventari i përbashkët përpara/pas Chrome ka SHA-256 `3ef6425e971f326caae205b9095ef7d8132fa52cce76245b609b3a4130496bdf`. Skanimi i JS/HTML/Hermes nuk gjeti marker-at e fixture-ve Communication. Evidenca dhe manifesti kumulativ ruhen në dosjen e autorizuar të backup-eve, me emrin që fillon `HospitalFlow-One-P1609B-FINAL-20261209-029c35a`.

## Gjendja e dorëzimit

Frontend-i dhe testet sintetike janë kualifikuar. Testimi fizik, lexuesit e ekranit, push-i real dhe integrimi i shërbimeve reale mbeten në matricë. Skedarët e P16.09-B qëndrojnë lokalë mbi P16.09-A, pa staging. [Matrica](IMPLEMENTATION_LEDGER.md) · [P16.10](P16_10_HANDOFF.md) · [Propozimi First Experience & Discovery](FIRST_EXPERIENCE_DISCOVERY.md)
