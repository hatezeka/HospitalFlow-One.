# P16.01 — Raporti inxhinierik (Arkitektura mobile dhe sistemi i dizajnit)

**Statusi:** PASS brenda fushës së autorizuar, me kufizimet e mëposhtme. Puna u
publikua me autorizim si një commit i vetëm në degën `feature/hospitalflow-one-frontend`
(prind `9744482`); pa merge në asnjë degë tjetër.

## 1. Baza dhe dega

| | |
|---|---|
| Repozitori | `hatezeka/HospitalFlow-One.` |
| Commit-i fillestar | `974448236df38211f291b32618c1d18f4d2878e2` (checkpoint-i P07) |
| Dega e frontend-it | `feature/hospitalflow-one-frontend` — nuk ekzistonte në remote; u krijua nga commit-i i mësipërm dhe u publikua me push normal (pa force) |
| Direktoria | `mobile/` (aplikacioni kanonik). `mobile-cloud/` nuk u krijua (udhëzimi u zëvendësua). |

## 2. Çfarë u implementua (kod real)

* Token-ë semantikë (ngjyra, tipografi, hapësira, rreze, hije, ikona, prekje) dhe temë e çelët/e errët me preferencë `system|light|dark`.
* 15 komponentë bazë (përfshirë 3 variantet e butonit dhe `Icon`) + `usePressGuard` (mbrojtje nga shtypjet e përsëritura).
* Lokalizim `sq`/`en` pa librari të jashtme: fallback, zbulim i çelësave që mungojnë, shumës, data dhe numra sipas gjuhës.
* Kufij për prezantimin e lejeve (340 kode të publikuara, refuzim i paracaktuar, konteksti i spitalit), kufij të tipizuar për API-n (46 kode gabimi nga OpenAPI), modeli i statusit të veprimeve.
* Regjistri i 15 moduleve të ardhshme (pa ekrane), skript sinkronizimi i kontratave me `--check`.
* Showcase-i i zhvillimit `/dev/design-system` me të dhëna sintetike, i përjashtuar nga build-et release.

Çfarë **nuk** u bë: asnjë thirrje backend/Supabase, asnjë autentikim, asnjë ekran funksional, asnjë testim në pajisje fizike, asnjë P16.02.

## 3. Komandat dhe kodet e daljes

| Komanda (në `mobile/`) | Exit | Rezultati |
|---|---|---|
| `npm ci` | 0 | Instalim nga lockfile |
| `npx tsc --noEmit` (P07 i paprekur, para ndryshimeve) | 2 | Gabim ekzistues: mungonin tipet `*.css` |
| `npm run typecheck` | 0 | Strict, përfshirë testet |
| `npm run lint:p16` | 0 | 0 gabime, 0 paralajmërime në kodin P16.01 |
| `npm run lint` (i gjithë aplikacioni) | 1 | 2 gabime **ekzistuese** në `src/app/index.tsx:122` dhe `src/hooks/use-color-scheme.web.ts:11` (`react-hooks/set-state-in-effect`) |
| `npm run contracts:check` | 0 | 340 kode lejesh, 46 kode gabimi, pa devijim |
| `npm run test:ci` | 0 | 12 suite, **172 teste kaluan**; mbulimi 93.7% statements / 89.5% branches |
| `npm run validate` | 0 | typecheck + lint:p16 + contracts:check + test:ci |
| `npx expo config --type public` | 0 | Konfigurim valid |
| `EXPO_OFFLINE=1 npx expo install --check` | 0 | "Dependencies are up to date" (Expo paralajmëron se kontrolli offline është i pasigurt) |
| `npx expo install --check` (online) | 1 | `api.expo.dev` bllokohet nga proxy i mjedisit |
| `npm ls --all` | 0 | Pa varësi të pavlefshme |
| `npx expo export --platform android` | 0 | Bundle Hermes 4,745,151 B |
| `npx expo export --platform ios` | 0 | Bundle Hermes 4,521,485 B |
| `npx expo export --platform web` | 1 | Gabim **ekzistues**: `lib/supabase.ts` hedh "Mungon konfigurimi i Supabase" pa `.env`; i njëjti exit 1 u riprodhua në një worktree të pastër P07 |
| `npm audit` | 1 | Shih seksionin 5 |
| `git diff --check` | 0 | Pa whitespace problematik |

Kontrolli i bundle-ve release (Android dhe iOS): 0 shfaqje të emrave sintetikë, kodit të panjohur demonstrues, ID-së së showcase-it dhe Jest.

Testet u kontrolluan me mutacione: heqja e kontrollit `busy` në press guard dhe e kontrollit të spitalit në `canPresent` bëjnë që testet të dështojnë.

## 4. Pamjet (screenshots)

`screenshots/` përmban pamje **reale** të showcase-it që po ekzekutohej në web (Chromium, 390×844 @2x): shqip/e çelët (01–04) dhe anglisht/e errët (05–08). Për t'u nisur në web u përdorën vetëm për këtë seancë vlera placeholder të paarritshme (`https://supabase.invalid`) dhe `--experimental-webstorage` i Node, për shkak të `lib/supabase.ts` ekzistues. Asgjë nga këto nuk u ruajt në repo. Nuk janë pamje nga Android/iOS.

## 5. Siguria e varësive

| | Totali | Kritike | Të larta | Mesatare | Të ulëta |
|---|---|---|---|---|---|
| P07 bazë (`npm audit --package-lock-only`) | 8 | 1 | 1 | 5 | 1 |
| Pas P16.01 | 26 | 1 | 1 | 23 | 1 |

18 gjetjet e reja janë të gjitha **mesatare** në zinxhirin e Jest (`glob`/`minimatch` përmes `test-exclude`). Ato janë `devOptional` dhe nuk janë në bundle-t release (u verifikua). "Rregullimet" e propozuara nga npm janë downgrade (`jest-expo@56`), të papajtueshme me SDK 58, prandaj nuk u aplikuan. Gjetjet kritike (`cross-spawn`) dhe të larta (`ws`) ekzistonin që në P07.

## 6. Matrica e pranimit MOB-ARCH

| ID | Statusi | Implementimi | Prova | Kufizime |
|---|---|---|---|---|
| MOB-ARCH-01 Hapësirë e pavarur | PASS (përshtatur) | Degë lokale `feature/hospitalflow-one-frontend` nga `9744482`; ndryshime vetëm në `mobile/` | Seksioni 8, `git status` | Publikuar vetëm në këtë degë |
| MOB-ARCH-02 TypeScript strict | PASS | `strict: true`, kontrata të tipizuara, `TranslationKey`, `PermissionCode` | `typecheck` exit 0 | — |
| MOB-ARCH-03 Bazë Expo/RN e pajtueshme | PASS | SDK 58 / RN 0.88.1 pa upgrade; dev-deps nga `bundledNativeModules` | export Android/iOS 0; `install --check` offline 0 | Kontrolli online i bllokuar; web export ka bllokues ekzistues |
| MOB-ARCH-04 Organizim modular | PASS | `design-system`, `localization`, `access`, `services`, `features`, `app-shell` | ARCHITECTURE.md | — |
| MOB-ARCH-05 Token-ë semantikë | PASS | `tokens/palette.ts` → `semantic-colors.ts` | `tokens.test.ts` | — |
| MOB-ARCH-06 Tipografi dhe hapësira | PASS | `tokens/scales.ts` | Teste shkalle 4pt, line-height | — |
| MOB-ARCH-07 Tema e çelët | PASS | `lightColors` | Kontrast AA, teste komponentësh, screenshots 01–04 | — |
| MOB-ARCH-08 Tema e errët | PASS | `darkColors` | Kontrast AA, teste, screenshots 05–08 | — |
| MOB-ARCH-09 Preferenca e temës | PASS | `AppThemeProvider` + preference store | `ThemeProvider.test.tsx`; localStorage në web me vetëm 2 çelësa | — |
| MOB-ARCH-10 Komponentë bazë | PASS | 15 komponentë | `Button.test`, `components.test` | Paketa e plotë = P16.02 |
| MOB-ARCH-11 Aksesueshmëri | PASS (automatike) | Role, emra, gjendje, live regions, 48dp, kontrast | Teste + pema a11y e shfletuesit | VoiceOver/TalkBack dhe fontet maksimale **të pakryera** |
| MOB-ARCH-12 Shqip | PASS | `resources/sq.ts` | `localization.test.tsx`, screenshots | Rishikim terminologjik nga folës vendas i rekomanduar |
| MOB-ARCH-13 Anglisht | PASS | `resources/en.ts` | Plotësia e detyruar nga kompajleri + teste | — |
| MOB-ARCH-14 Kufij rolesh/lejesh | PASS | `access/*`, `feature-registry.ts` | `access.test.tsx` | Kërkesat e moduleve janë provizore deri në P16.03 |
| MOB-ARCH-15 Shërbime sintetike të pavarura | PASS | `IdentityGateway`, fixtures sintetike | `services.test.ts` | Adapteri HTTP = P16.10 |
| MOB-ARCH-16 Showcase funksional | PASS | `/dev/design-system` | `DesignSystemShowcase.test.tsx`, screenshots | Vetëm web; jo në pajisje |
| MOB-ARCH-17 Teste automatike | PASS | 12 suite / 172 teste | `test:ci` exit 0 | — |
| MOB-ARCH-18 Build, lint, varësi | PASS (me përjashtime ekzistuese) | Skriptet `validate`, `lint:p16` | Seksioni 3 | 2 gabime lint dhe web export ekzistues; audit me gjetje dev |
| MOB-ARCH-19 Izolim dhe siguri | PASS | Asnjë ndryshim jashtë `mobile/`; pa sekrete; showcase jashtë release | Seksioni 8, kontrolli i bundle-ve | — |
| MOB-ARCH-20 Dokumentim dhe dorëzim për P16.02 | PASS | `docs/p16-01/*` | Ky dokument | — |

## 7. Kufizime të mbetura

1. Eksporti web për release bllokohet nga konfigurimi ekzistues i env (`lib/supabase.ts`); lint i gjithë aplikacionit ka dështime të trashëguara; siguria e varësive (npm audit) kërkon detyrë të veçantë; integrimi real me backend nuk është i plotë.
   Nuk ka validim VoiceOver/TalkBack.
2. Asnjë validim në pajisje fizike ose emulator Android/iOS.
3. Bllokuesit ekzistues të P07: `lib/supabase.ts` (web/SSR pa `.env`), 2 gabime lint, tipet CSS (u rregullua me `css.d.ts` identik me `master`).
4. Ndryshimi i `src/app/_layout.tsx` është i përkohshëm dhe hiqet kur të adoptohet rrënja `Stack` e `master`.
5. Puna e `master` (tema, i18n, sesioni, M5) ende nuk është integruar; shih RECONCILIATION_PLAN.md.
6. Kërkesat e lejeve për modulet janë provizore; duhen konfirmuar me kontratat e backend-it në P16.03.

## 8. Izolimi

Ndryshime vetëm në `mobile/`: të modifikuar `package.json`, `package-lock.json`, `tsconfig.json`, `src/app/_layout.tsx`; të shtuar `css.d.ts`, `metro.config.js`, `eslint.config.js`, `jest.setup.tsx`, `scripts/sync-contract-snapshots.mjs`, `docs/p16-01/`, dhe direktoritë e reja në `src/` (`access`, `app-shell`, `app/dev`, `config`, `design-system`, `errors`, `features`, `fixtures`, `localization`, `preferences`, `services`, `test-utils`). Pa ndryshime në `backend/`, `supabase/`, `docs/` rrënjë, migrime, workflow-e, `AGENTS.md` ose degë të tjera.

## 9. Gatishmëria për P16.02

E gatshme. P16.02 mund të ndërtojë dialogë konfirmimi, lista, segmented control, toast, banner dhe fusha të avancuara mbi `useAppTheme()`, `usePressGuard`, `StatusBadge` dhe burimet e përkthimit. P16.02 nuk u nis.
