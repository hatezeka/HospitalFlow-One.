# P16.01.01 — Raporti inxhinierik (Stabilizimi i sigurisë dhe i bazës së frontend-it)

**Statusi:** PASS për të 15 kriteret MOB-STAB, me kufizimet e seksionit 9.
Puna u publikua me autorizim si një commit i vetëm në `feature/hospitalflow-one-frontend` (prind `bc9dccc`), me push normal (pa force).
Ky është nënfazë korrigjuese e P16.01; nuk shton fazë kryesore në roadmap.
P16.02 nuk ka filluar.

## 1. Pika e nisjes

| | |
|---|---|
| Repozitori | `hatezeka/HospitalFlow-One.` |
| Dega | `feature/hospitalflow-one-frontend` |
| Checkpoint-i i frontend-it | `bc9dccc6265051dfee421c1d9f93ae1e0c3ca22f` (lokal = remote, verifikuar) |
| Baza e backend-it P07 | `974448236df38211f291b32618c1d18f4d2878e2` |
| Direktoria | `mobile/` |
| Kriteret | `ACCEPTANCE_CRITERIA.md`, ruajtur para implementimit |

## 2. Siguria e varësive

Inventari i plotë për çdo advisory (identifikuesi, paketa dhe versioni, rruga,
direkt/tranzitiv, ekspozimi, versioni i rregulluar, përputhshmëria, kushtet e
shfrytëzimit dhe zgjidhja) është te [DEPENDENCY_SECURITY.md](DEPENDENCY_SECURITY.md).

| `npm audit` | gjithsej | kritike | të larta | mesatare | të ulëta |
|---|---|---|---|---|---|
| P07 (`9744482`) | 8 | 1 | 1 | 5 | 1 |
| P16.01 (`bc9dccc`) | 26 | 1 | 1 | 23 | 1 |
| P16.01, `--omit=dev` | 24 | 1 | 1 | 21 | 1 |
| **P16.01.01** | **0** | 0 | 0 | 0 | 0 |
| **P16.01.01, `--omit=dev`** | **0** | 0 | 0 | 0 | 0 |

26 gjetjet janë nyje paketash. Ato reduktohen në 6 paketa të cenueshme me 11
advisory të veçanta: `cross-spawn` (3), `ws` (1), `terser` (1), `node-forge`
(1), `glob` (3), `minimatch` (2). Gjetjet e tjera janë vetëm përhapje nëpër
varësi. Zgjidhja është një bllok `overrides` në `package.json`:

* **Brenda të njëjtit major:** `cross-spawn` 7.1.2, `ws` 7.5.14 dhe 8.23.1, `node-forge` 1.4.4, `terser` 5.51.4.
* **Major tranzitiv, me API të verifikuar:**
  * `glob` 14.0.7.
  * `minimatch` 11.0.10, vetëm për linjën ≥7. `minimatch@3` i ESLint jashtë rrezikut mbetet i paprekur.
  * `babel-plugin-istanbul` ^8, vetëm për shtegun `babel-jest@29`.

Ekspozimi: të 6 paketat ekzekutohen në Node (CLI, Metro, dev server, Jest). Asnjëra nuk
gjendet në bundle-t Android/iOS/web. Kjo nuk u përdor si arsye për t'i lënë pa
rregulluar. Nuk u përdor `npm audit fix --force`. Nuk u ul Expo SDK ose React
Native. Nuk ndryshoi asnjë varësi direkte. Nuk mbetet asnjë advisory pa zgjidhje.

## 3. Korrigjimi i konfigurimit të mjedisit

Detajet janë te [ENVIRONMENT_CONFIGURATION.md](ENVIRONMENT_CONFIGURATION.md).

* **Shkaku:** `lib/supabase.ts` hidhte gabim gjatë vlerësimit të modulit. Me
  `web.output: "static"`, eksporti web dështonte me exit 1. Kjo u riprodhua.
* **Zgjidhja:**
  * Validim i pastër në `src/config/supabase-config.ts`.
  * Klient lazy `getSupabase()`, i krijuar vetëm nga konfigurim i vlefshëm.
  * Pa fallback, pa URL ose çelës të paracaktuar, pa mënyrë sintetike.
  * Refuzohen çelësat `sb_secret_`/`service_role` në çdo build.
  * Në release refuzohen hostet placeholder ose loopback, dhe HTTP lejohet vetëm për loopback në development.
* **Fail closed:** pa konfigurim, ekrani kryesor shfaq "Identifikimi nuk është i
  disponueshëm". Nuk ka formular hyrjeje, nuk krijohet klient, nuk ka sesion dhe
  nuk dërgohet asnjë kërkesë. Mesazhet nuk përmbajnë vlera.
* **Arkitektura e ruajtur:** Supabase Auth me localStorage të përhershme,
  auto-refresh dhe `detectSessionInUrl: false`.

## 4. Lint i gjithë aplikacionit

| Gjetja | Shkaku | Korrigjimi |
|---|---|---|
| `src/app/index.tsx:122` `react-hooks/set-state-in-effect` | Efekti thërriste `merrKerkesat()`, e cila bënte `setLoading(true)` në mënyrë sinkrone | Leximi u nda në `lexoKerkesat()` (pa gjendje). Efekti e zbaton rezultatin në mënyrë asinkrone, me mbrojtje anulimi. Rifreskimi manual mbeti i njëjtë. Dalja nga llogaria rivendos `loading`/`error`. |
| `src/hooks/use-color-scheme.web.ts:11` (i njëjti rregull) | `setHasHydrated(true)` brenda efektit | `useSyncExternalStore` me snapshot serveri `false` (`'light'` në render statik) dhe klienti `true` |
| 2 paralajmërime `unicode-bom` | BOM në `css.d.ts` dhe `lib/supabase.ts` | BOM u hoq |

Nuk u çaktivizua asnjë rregull globalisht dhe nuk u përjashtua asnjë skedar.
`eslint . --max-warnings 0` kalon me exit 0, dhe po ashtu `expo lint`. `validate` tani
përdor `lint:full` në vend të `lint:p16`.

## 5. Eksportet dhe izolimi i bundle-ve

Asnjë eksport nuk përdori `.env` ose variabla `EXPO_PUBLIC_*`.

| Platforma | Exit | Madhësia e bundle-it | Showcase / fixtures / jest / `5e000000-` / `supabase.invalid` |
|---|---|---|---|
| Android | 0 | 4,752,153 B (1 `.hbc`) | 0 / 0 / 0 / 0 / 0 |
| iOS | 0 | 4,528,444 B (1 `.hbc`) | 0 / 0 / 0 / 0 / 0 |
| Web | 0 (para korrigjimit: 1) | 2,416,268 B (8 JS) | 0 / 0 / 0 / 0 / 0 |
| Web me vlera sintetike (vetëm në scratch) | 0 | — | `index.html` shfaq kontrollin e sesionit |

Shënime për bundle-t:

* `sb_secret_` gjendet vetëm si literal i rregullit të validimit dhe i kontrollit
  të formatit në supabase-js. Nuk ka çelës.
* Në web, rruga `/dev/design-system` gjenerohet si shell. Chunk-u i saj në release
  kthen `null` dhe HTML-ja nuk ka përmbajtje të showcase-it.
* Në `index.html` të web-it pa konfigurim nuk ka formular hyrjeje.

## 6. Testet dhe mbulimi

| | Para (`bc9dccc`) | Pas |
|---|---|---|
| Suita / teste | 12 / 172 | 18 / 201 |
| 172 testet ekzistuese | — | të gjitha kalojnë. 12 skedarët e testeve nuk u ndryshuan (`git diff` bosh). |
| Instruksione / degëzime / funksione / rreshta | 93.68 / 89.54 / 92.1 / 94.27 % | 94.32 / 90.39 / 92.68 / 95 % |

Pas ndryshimit të varësive dhe para testeve të reja, mbulimi ishte identik
(93.68/89.54). Kjo tregon se zinxhiri i ri istanbul mat njësoj.
`collectCoverageFrom` u zgjerua me `lib/**`. Asnjë skedar nuk u hoq nga mbulimi.

29 teste të reja në 6 suita:

* `supabase-config.test.ts`: mungesë, format i gabuar, protokoll jo i sigurt,
  komponentë URL, placeholder, çelësa të privilegjuar, ndarja dev/release dhe
  mesazhe pa vlera.
* `supabase-client.test.ts`: importi pa konfigurim nuk dështon, fail-closed,
  klient i vetëm me opsionet ekzistuese. Supabase dhe localStorage janë mock të etiketuar.
* `home-screen-unconfigured.test.tsx`: pa konfigurim nuk ka hyrje dhe nuk krijohet klient.
* `home-screen-configured.test.tsx`: hyrja, ngarkimi, rifreskimi, gabimi dhe dalja
  pas korrigjimit të lint. Përdor mock dhe të dhëna sintetike.
* `use-color-scheme-web.test.tsx`: klienti dhe render-i statik.
* `security-invariants.test.ts`: fixtures importohen vetëm nga showcase;
  showcase mbetet pas `__DEV__`; ID-të sintetike përdorin prefiksin
  `5e000000-`; nuk ka URL/çelës/fallback të koduar; shtresat e prezantimit nuk
  importojnë Supabase; preferencat ruajnë vetëm temën dhe gjuhën.

Testi i mutacioneve (i rikthyer pas provës): klient pa validim → 2 teste dështojnë;
kontroll i hequr për `service_role` → 1 dështon; ekran pa fail-closed → 1 dështon.

## 7. Komandat dhe exit code-t

| Komanda | Exit |
|---|---|
| `npm ci` (pas `rm -rf node_modules`) | 0 |
| `EXPO_OFFLINE=1 npx expo install --check` | 0 (offline) |
| `npx expo config --type public` | 0 |
| `npm ls` | 0 |
| `npm run typecheck` | 0 |
| `npm run lint:full` (`eslint . --max-warnings 0`) | 0 |
| `npm run lint` (`expo lint`) | 0 |
| `npm run contracts:check` (340 kode lejesh, 46 kode gabimesh) | 0 |
| `npm run test:ci` | 0 |
| `npm run validate` | 0 |
| `npm audit` / `npm audit --omit=dev` | 0 / 0 (0 gjetje) |
| `npx expo export --platform android` / `ios` / `web` | 0 / 0 / 0 |
| `npx jest --ci --json <12 skedarët e vjetër>` | 172/172 kalojnë |
| `npx expo start --web` + Playwright (`/`, `/dev/design-system`) | 200/200, 0 gabime në konsolë, 0 çelësa localStorage |
| `git diff --check` | 0 |

Verifikimi web është verifikim **sintetik** në Chromium headless. Eksportet
Android/iOS provojnë vetëm se build-i JS kalon. **Nuk ka ekzekutim në pajisje
fizike ose emulator**, dhe as validim VoiceOver/TalkBack.

## 8. Skedarët

Të krijuar:

* `src/config/supabase-config.ts`
* `src/config/supabase-config.test.ts`
* `src/config/supabase-client.test.ts`
* `src/security/home-screen-unconfigured.test.tsx`
* `src/security/home-screen-configured.test.tsx`
* `src/security/use-color-scheme-web.test.tsx`
* `src/security/security-invariants.test.ts`
* `docs/p16-01-01/ACCEPTANCE_CRITERIA.md`
* `docs/p16-01-01/DEPENDENCY_SECURITY.md`
* `docs/p16-01-01/ENVIRONMENT_CONFIGURATION.md`
* `docs/p16-01-01/ENGINEERING_REPORT.md`

Të ndryshuar:

* `package.json`: `overrides`, `lint:full`, `validate`, `collectCoverageFrom`.
* `package-lock.json`
* `lib/supabase.ts`
* `src/app/index.tsx`
* `src/components/auth/LoginScreen.tsx`
* `src/components/NewRequestScreen.tsx`
* `src/hooks/use-color-scheme.web.ts`
* `css.d.ts`: BOM.
* `docs/p16-01/README.md`, `ARCHITECTURE.md` dhe `RECONCILIATION_PLAN.md`: seksioni 7, gjetjet për `master`.

Të gjithë skedarët janë brenda `mobile/`.

## 9. Matrica MOB-STAB

| ID | Statusi | Evidenca |
|---|---|---|
| MOB-STAB-01 Ruajtja e checkpoint-it | PASS | HEAD = remote = `bc9dccc`. 172 testet e vjetra kalojnë. Skedarët e testeve janë të pandryshuar. |
| MOB-STAB-02 Inventari i sigurisë | PASS | `DEPENDENCY_SECURITY.md` §2 (11 advisory, 6 paketa) |
| MOB-STAB-03 Gjetja kritike | PASS | `cross-spawn` 7.1.2. `npm audit`: 0 kritike. |
| MOB-STAB-04 Gjetjet e larta | PASS | `cross-spawn`, `ws` 7.5.14/8.23.1. 0 të larta. |
| MOB-STAB-05 Mesatare/të ulëta | PASS | `glob`, `minimatch`, `terser`, `node-forge`. 0 gjetje, pa `--force`, pa downgrade. |
| MOB-STAB-06 Konfigurimi i sigurt | PASS | `supabase-config.ts`, `lib/supabase.ts`. 16 teste konfigurimi/klienti (12 + 4) dhe 5 teste të ekranit. Mutacionet kapen. |
| MOB-STAB-07 Eksporti web | PASS | Exit 0 pa `.env` (para: exit 1) dhe me vlera sintetike |
| MOB-STAB-08 Lint i plotë | PASS | `eslint . --max-warnings 0` dhe `expo lint` kalojnë me exit 0. Asnjë rregull ose skedar nuk u përjashtua. |
| MOB-STAB-09 Sistemi i dizajnit dhe lokalizimi | PASS | Testet e tokens/temës/i18n/komponentëve kalojnë pa ndryshim. Showcase-i u renderua në web dev. |
| MOB-STAB-10 Siguria e lejeve dhe e autentikimit | PASS | Testet ekzistuese: deny-by-default, lidhja me spitalin, admin ≠ klinik. Testet e reja: fail-closed, pa fallback, fixtures vetëm në dev, preferencat pa të dhëna personale. |
| MOB-STAB-11 Android/iOS | PASS | Exit 0 / 0. Nuk është validim në pajisje. |
| MOB-STAB-12 Regresioni dhe përputhshmëria | PASS | `npm ci`, `npm ls`, `expo config`, `expo install --check` (offline), typecheck, 201 teste |
| MOB-STAB-13 Izolimi i bundle-ve | PASS | 0 ndodhi të showcase/fixtures/jest në të 3 platformat |
| MOB-STAB-14 Izolimi i repozitorit dhe degëve | PASS | Ndryshime vetëm në `mobile/`. Degët e tjera janë të pandryshuara. VERITRACE është i pastër. Publikuar vetëm në degën e frontend-it. |
| MOB-STAB-15 Dokumentimi dhe dorëzimi | PASS | Ky raport, `DEPENDENCY_SECURITY.md`, `ENVIRONMENT_CONFIGURATION.md`, `RECONCILIATION_PLAN.md` §7 |

## 10. Kufizimet që mbeten

1. Nuk ka validim në pajisje fizike ose emulator, dhe as VoiceOver/TalkBack.
2. `expo install --check` u ekzekutua offline, sepse API-ja e Expo nuk arrihet nga ky mjedis.
3. `overrides` duhen rishikuar në çdo përditësim të Expo SDK dhe duhen hequr kur
   paketat upstream të përfshijnë versionet e rregulluara.
4. Integrimi real me backend nuk është i plotë. Aksesi i drejtpërdrejtë te
   `kerkesat_pastrimit` mbetet (jashtë fushës; P16.05/P16.10).
5. Rakordimi me `master` nuk u krye. `lib/supabase.ts` i `master` do të ketë
   konflikt; zgjidhja e propozuar është te `RECONCILIATION_PLAN.md` §7.
6. Ekrani fail-closed përdor tekst shqip të koduar në ekranin e trashëguar.
   Kalimi në burimet e lokalizimit P16.01 bëhet kur të portohet ekrani.
7. Baza e të dhënave të advisory-ve ndryshon çdo ditë. Rezultati vlen për
   ekzekutimin e 2026-12-06.

## 11. Gatishmëria për P16.02

Bllokuesit e trashëguar të sigurisë, të konfigurimit dhe të lint-it janë mbyllur.
P16.02 mund të fillojë pas autorizimit të veçantë; ky checkpoint u ruajt me commit dhe push të autorizuar. Nuk pretendohet pranim klinik, gatishmëri
për prodhim ose validim në pajisje.
