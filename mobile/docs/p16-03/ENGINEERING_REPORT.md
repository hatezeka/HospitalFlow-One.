# P16.03 — Raporti inxhinierik (Arkitektura e navigimit, integrimi i autentikimit dhe paraqitjet sipas roleve)

**Statusi:** i implementuar dhe i validuar lokalisht; **pa commit dhe pa push**
(pret autorizim të veçantë). Pika e nisjes: `5a083d1` (P16.02, i publikuar,
SHA lokale = SHA remote). Kontrata: `docs/architecture/openapi.json`,
SHA-256 `ad2f634c…`, 76 operacione, e pandryshuar.

Klasat e evidencës: **implementuar** (kodi ekziston) · **verifikuar
(unit/integrim)** (Jest me mock-e të etiketuara) · **verifikuar (web, backend
sintetik)** (Chromium me API sintetike të interceptuar). Asgjë nuk u verifikua
me backend real, projekt real Supabase apo pajisje fizike.

## 1. Arkitektura

Rrënja (`src/app/_layout.tsx`): `AppProviders` (temë → gjuhë → error
boundary) → `ToastProvider` → `SessionProvider` → `ConfigIssuesContext` →
`RootNavigator` me një `Stack.Protected` për çdo gjendje sesioni:
`(app)` (gati), `sign-in`, `select-hospital`, `session` (porta për gjendjet e
ndërmjetme dhe gabimet), `dev` (vetëm në zhvillim, i hapur qëllimisht),
`+not-found`. `(app)` ka çelës `hospitalId:gjenerata`, pra ndërrimi i spitalit
shkatërron çdo gjendje të ekranit të mëparshëm.

Gjendjet e sesionit: `configUnavailable`, `restoring`, `signedOut`,
`loadingIdentity`, `profileUnavailable`, `identityError`, `noHospitalAccess`,
`selectingHospital`, `loadingContext`, `contextError`, `ready`.

## 2. Matrica MOB-NAV

| ID | Implementimi | Evidenca | Statusi | Kufizime |
|---|---|---|---|---|
| MOB-NAV-01 | struktura `src/app`, `session`, `navigation`, `services/api`; P16.01/02 të ruajtura | 303 teste bazë të pandryshuara; NAVIGATION_ARCHITECTURE.md | PASS | — |
| MOB-NAV-02 | ripërdorim selektiv nga master (layout, sesioni, hyrja, Logo, supabase) — i përshtatur, pa kopjim të drejtpërdrejtë | RECONCILIATION_INVENTORY.md; `p16-03-invariants` | PASS | ekranet legacy mbeten të paruteuara në `src/legacy/` |
| MOB-NAV-03 | rrënjë e unifikuar, rendi i providerëve i dokumentuar | `navigation.test.tsx`, `SessionProvider.test.tsx` | PASS | — |
| MOB-NAV-04 | konfigurim fail-closed për Supabase dhe API (`api-config.ts`) | `runtime-services.test.ts`, `api-config` në coverage 94/93/100/100 | PASS | validatori i URL-së Supabase ende pranon nëndomene të hosteve të rezervuara (boshllëk i P16.01.01) |
| MOB-NAV-05 | `SessionController`, ruajtje në keystore (native), pastrim i kopjeve legacy, 60 min pasivitet | `session-controller` (40), `session-storage` (15), web 24/24 | PASS | web përdor `localStorage`; pa pajisje |
| MOB-NAV-06 | gjenerator pa varësi, `api:check` për drift, klient i tipizuar me Bearer / X-Hospital-Id / X-Request-Id, timeout, anulim, `outcomeUnknown`, pa retry | `api-client.test.ts` (25), `api:check` exit 0 | PASS | — |
| MOB-NAV-07 | `/auth/me`, `/identity/profile`, `/identity/hospitals` me validatorë strikt | teste të kontrollorit; web | PASS | vetëm backend sintetik |
| MOB-NAV-08 | zgjedhje vetëm nga lista e serverit; auto-zgjedhje me 1 anëtarësi; pa ruajtje të spitalit | web: "two memberships require a hospital choice", "single membership auto-selected" | PASS | emri i spitalit mungon në kontratë |
| MOB-NAV-09 | gjenerata + AbortController; `useHospitalApi` hedh përgjigjet e vjetra; rinisje e navigimit | `SessionProvider.test.tsx`, web "switch" ×3 | PASS | — |
| MOB-NAV-10 | hapësira pune të nxjerra nga `x-authorization` e operacioneve | `workspace-catalog.test.ts` (11), web | PASS | vetëm paraqitje; serveri vendos |
| MOB-NAV-11 | kodet e panjohura refuzohen; pa role; pa implikim kodesh | testet e katalogut; njoftimi i web-it | PASS | — |
| MOB-NAV-12 | rrugë të mbrojtura, rifillim i deep link-ut vetëm për rrugë të lejuara, `AccessDenied` | `navigation.test.tsx` (20), web | PASS | — |
| MOB-NAV-13 | shtëpia e hapësirave, zona, llogaria; kufi i tipizuar i zonës kohore | `screens.test.tsx` (14) | PASS (vetëm shell) | ekranet funksionale shtyhen në P16.04–06; zona kohore e spitalit `unavailable` |
| MOB-NAV-14 | toast për ndërrim, dalje dhe dështime API; pa diagnostikë të papërpunuar | `screens.test.tsx`, web | PASS | — |
| MOB-NAV-15 | 67 çelësa të rinj në sq dhe en; forma shumësi | testet e lokalizimit; screenshot-et sq/en | PASS | — |
| MOB-NAV-16 | komponentë P16.02 me role/etiketa; pa overflow në 320 px; temë e errët | web + unit | PASS me kufizim | pa lexues ekrani dhe pa pajisje |
| MOB-NAV-17 | trajtim qendror i `HOSPITAL_ACCESS_DENIED`, `PERMISSION_DENIED`, kodeve të kontekstit dhe tokenit | `session-controller`, `SessionProvider`, `screens` | PASS | — |
| MOB-NAV-18 | pa token në log/URL/preferenca; pa fixtures/showcase në release | invariants; kërkimi në bundle 0 goditje | PASS | — |
| MOB-NAV-19 | validim i plotë | TEST_EVIDENCE.md: të gjitha exit 0; 452/452; audit 0/0; 3 eksporte | PASS | eksportet nuk u ekzekutuan në pajisje |
| MOB-NAV-20 | ndryshime vetëm në `mobile/`; dokumentacion; handoff | `git status`; këto dokumente | PASS | commit/push pret autorizim |

## 3. Testet dhe coverage

452 teste (303 bazë + 149 të reja), të gjitha kalojnë; asnjë test bazë nuk u
hoq apo riemërtua. Coverage: para 94.46 / 89.68 / 91.34 / 96.10 → pas
**94.59 / 90.58 / 92.48 / 97.27** (statements / branches / functions / lines).

## 4. Varësitë dhe siguria

Varësi e re e vetme: `expo-secure-store ~58.0.2` (e përputhur me SDK 58).
`npm audit` 0 dhe `npm audit --omit=dev` 0; pa `npm audit fix --force`.

## 5. Defektet e gjetura dhe të rregulluara gjatë verifikimit në web

1. Deep link i mbrojtur binte në `/dev/design-system` në zhvillim.
2. Titulli shfaqte "Spitali: Spitali 5E000000".
3. "1 permissions" — forma e shumësit.
4. Dy spitale me të njëjtin prefiks ID dukeshin identikë në listë.

## 6. Kufizimet

* Pa emër spitali dhe pa zonë kohore në kontratën HTTP (kërkohet ndryshim në backend).
* Pa validim me backend real, Supabase real, Android/iOS apo lexues ekrani.
* Sesioni në web ruhet në `localStorage`.
* Pastrimi nuk ka kontratë; ekranet legacy mbeten të paruteuara.
* Pa regjistrim, rivendosje fjalëkalimi apo MFA.
* Nuk pretendohet pranim klinik, gatishmëri për prodhim apo integrim i plotë me backend real.

## 7. Gatishmëria për P16.04

Teknikisht gati (shih P16_04_HANDOFF.md), me kushtet: autorizim i veçantë
për commit/push të P16.03 dhe autorizim i qartë për fillimin e P16.04.
P16.04 nuk u fillua.
