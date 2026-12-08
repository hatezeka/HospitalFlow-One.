# P03.04 — RBAC dhe kontrollet e lejeve

## Autoriteti IAM

PostgreSQL vendos lejet efektive me `hospitalflow_iam.has_hospital_permission(target_hospital uuid, required_permission text)`. Ky funksion përdor `auth_subject()`, profilin aktiv, spitalin aktiv, anëtarësinë aktive, caktimet e parevokuara të roleve të spitalit dhe mapimet aktuale të lejeve. Role të shumta kontribuojnë si bashkim i lejeve të tyre. Caktimet në një spital tjetër vlerësohen vetëm në kontekstin e atij spitali.

Katalogu përmban 23 role, 338 leje dhe 776 mapime. `SUPER_ADMIN` dhe `AUDITOR` kanë fushëveprim `PLATFORM`, me zero mapime në këtë katalog. Caktimet e zakonshme mbështeten në kontratën e kufizuar `hospitalflow_iam.set_membership_role(target_membership uuid, requested_role text, make_active boolean)`. Përgjegjësitë administrative dhe profesionale përdorin lejet eksplicite të katalogut. Kualifikimet dhe licencat profesionale ndjekin rrjedhat e tyre të verifikimit. [Manifesti i roleve, lejeve dhe operacioneve](database-operation-manifest.json)

`backend/scripts/generate-permission-catalog.mjs` lexon fushën `permissions` nga manifesti i katalogut, verifikon formatin, numrin dhe unikësinë dhe gjeneron `PermissionCode` nga një listë e renditur në mënyrë të riprodhueshme. `--check` kontrollon skedarin e gjeneruar. Provat krahasojnë listën me manifestin dhe me katalogun e instaluar në PostgreSQL. Lista shërben për tipizim dhe validim të identifikuesve. Leja për përdoruesin verifikohet në SQL për çdo kërkesë dhe transaksion. [Gjeneratori](../../backend/scripts/generate-permission-catalog.mjs)

Kriteret RBAC-01–RBAC-14 janë katalogu teknik i paketës. Rastet e përdorimit të MVP-së dhe kërkesat ekzistuese të domeneve ruajnë identifikuesit dhe fushëveprimin. [Gjurmueshmëria e databazës](database-integration.md)

## Kontrata e handler-it dhe rendi i guard-eve

`RequireAllPermissions(...codes)` kërkon çdo leje të listuar. `RequireAnyPermission(...codes)` kërkon të paktën një. Çdo deklaratë valide ka të paktën një kod. Validimi mbulon të gjithë kodet, përfshirë ato në një grup `ANY`. Kodet e përsëritura vlerësohen një herë për kontroll. Deklaratat nga klasa bazë, controller-i dhe metoda vendosen së bashku dhe duhet të plotësohen të gjitha. Çdo metodë biznesi deklaron grupin e vet të lejeve. Kushtet e klasës janë shtesë.

`AuthModule` regjistron në rend `SupabaseAuthGuard`, `HospitalContextGuard` dhe `PermissionGuard`. Prova reale HTTP ndjek autentikimin, profilin dhe anëtarësinë, kontrollin e lejeve, hyrjen në handler dhe riverifikimin në transaksionin e operacionit.

| Kategoria | Kontrata |
| --- | --- |
| Publike | `GET /`, `GET /health`, `GET /health/ready`. Identiteti i handler-it të miratuar dhe metadata `Public` duhet të përputhen. |
| Autentikim | `GET /auth/me` me token të verifikuar. |
| Profil dhe anëtarësi vetjake | `GET /identity/profile`, `GET /identity/hospitals`. Shërbimet e veta verifikojnë profilin dhe kontrollojnë fushëveprimin. |
| Kontekst vetjak | `GET /hospitals/context` dhe `GET /hospitals/permissions`. Parametri kanonik është `X-Hospital-Id`. |
| Operacion biznesi | Handler nën `/hospitals` me një grup të deklaruar `ALL` ose `ANY`. Guard-i kontrollon lejet përpara controller-it. |
| Kontekst specifik burimi | Operacioni vazhdon me portën SQL dhe RLS për pacientin, caktimin, episodin ose burimin përkatës. |
| Proces teknik | Proces i ndarë me principal të dedikuar dhe kontratën e vet SQL. |

Përjashtimet e prodhimit lidhen me klasën dhe funksionin konkret të handler-it në një listë të mbyllur. Një rrugë e paregjistruar në këtë listë, pa deklaratë lejeje në metodë, dështoi para controller-it. Metadata publike në një handler biznesi dështoi gjithashtu. Rrugët e provave janë controllers të fixture-it. Ato ngarkohen nga `TestingModule`, ndërsa artefakti i prodhimit përmban vetëm `src/`. [Kontrata e regjistruar](../../backend/src/modules/authorization/route-authorization.ts)

## Autorizimi në transaksion

`AuthorizationService.check` dhe `require` marrin një `HospitalTransaction` të gjallë dhe grupet e deklaruara. Seti unik i kodeve kalon si parametra të lidhur në një deklaratë SQL. `useHospitalTransaction` furnizon spitalin e verifikuar dhe klientin e transaksionit dhe kontrollon scope-in. Identiteti dhe spitali vijnë nga konteksti i verifikuar. Grupi i lejeve për kontroll vjen nga deklarata e metodës.

Guard-i lidh me kërkesën vetëm grupet e pandryshueshme të lejeve që duhen kontrolluar. Transaksioni i shkurtër i guard-it kryen kontrollin paraprak. Kur handler-i ose shërbimi i domenit thërret `HospitalContextService.execute(request, work)`, ekzekutuesi riverifikon profilin, spitalin dhe anëtarësinë. Para `work` ai ekzekuton kontrollin e lidhur të lejeve në të njëjtin klient Prisma. Funksioni i domenit merr atë klient përmes `useHospitalTransaction` dhe zbaton kushtet e veta. Shërbimet e mbrojtura përdorin këtë kufi për çdo operacion dhe përcjellin `scope` në thirrjet e ndërthurura. Guard-i dhe handler-i kanë transaksione të shkurtra të veçanta.

`own_active_hospital_memberships(uuid)` merr `FOR SHARE` mbi profilin, lifecycle-in, spitalin dhe anëtarësinë në transaksion të shkrueshëm. `has_hospital_permission` nga P02.12 rimerr spitalin, anëtarësinë, profilin, caktimin e rolit dhe mapimin me `FOR SHARE` në snapshot të fiksuar. Për operacionin, marrja e kyçjeve për lejet efektive është pika e renditjes me revokimin. Revokimi i komituar para riverifikimit mohon operacionin. Në rendin e kundërt, ndryshimi i autorizimit pret dhe kërkesa pasuese merr vendim të ri. Snapshot-et e vjetruara në `REPEATABLE READ` dhe `SERIALIZABLE` refuzohen me `40001`. Klienti e nis sërish kontrollin vetëm sipas rregullave të retry dhe idempotencës së operacionit. [Izolimi në PostgreSQL 18](https://www.postgresql.org/docs/18/transaction-iso.html)

`DatabaseService` dallon një transaksion `READ ONLY` me `RuntimeTransactionReadOnly` para callback-ut. Për autorizimin HTTP ky konfigurim jep `503`. Operacionet përdorin `REPEATABLE READ` të shkrueshëm dhe identitetin lokal `hospitalflow.auth_user_id`. Kontrollet e pool-it, timeout-it dhe principalit të kufizuar mbeten në ekzekutues. [Kontrata e identitetit dhe kontekstit](hospital-transaction-context.md)

## Aftësitë vetjake dhe kufijtë e domenit

`GET /hospitals/permissions` kthen `{ permissions: PermissionCode[] }` vetëm për subjektin dhe kontekstin e verifikuar, me `Cache-Control: no-store`. Ai vlerëson 338 kodet e katalogut të instaluar përmes të njëjtit vlerësues. Anëtarësia aktive pa rol merr listë bosh. Projeksioni mund të përdoret për paraqitjen në ndërfaqe. Çdo operacion kryen kontroll të ri dhe zbaton kushtet e burimit.

Provat u dhanë subjekteve sintetike role të ndryshme në spitale të ndryshme. Recepsioni në A mori lejen e regjistrimit të pacientit. Pastrimi në B mori lejen për kërkesë Workflow. Anëtarësia pa rol në C vendosi kontekstin me listë bosh. Spitali D u refuzua për subjektin pa anëtarësi. Kërkesat paralele ruajtën spitalin dhe subjektin edhe me një PID të përbashkët.

Lejet për pastrim, transport, mirëmbajtje dhe administrim u provuan veç nga qasja në kartela. U verifikuan kufijtë ndërmjet laboratorit, radiologjisë, farmacisë, ushqyerjes dhe ambulancës. Një mjek me leje leximi sipas caktimit mori zero rreshta për pacientin e palidhur. Një punonjës me leje `workflow.task.read.assigned` u refuzua nga funksioni i domenit për detyrën e pacaktuar. Përsëritja e kërkesës Workflow me të njëjtin çelës idempotence u refuzua kur roli u revokua.

Grant-i i Emergjencës lejon projeksionin e autorizuar për misionin në kontekstin pritës. Prova verifikoi lejen e zakonshme të spitalit pritës, mungesën e saj në spitalin burim dhe revokimin e projeksionit. Login-et e sinkronizimit dhe të worker-it ruajnë grantet e dedikuara. Projeksioni i përdoruesit bazohet te IAM spitalore. [Kontrata e Emergjencës](emergency-coordination-contract.md)

| HTTP | Sjellja |
| --- | --- |
| 401 | Autentikimi i pavlefshëm ose mungesa e identitetit të verifikuar. |
| 400 | Header-i i spitalit mungon, është i pavlefshëm ose i paqartë. |
| 403 | Profili, anëtarësia ose spitali i papranueshëm. `PERMISSION_DENIED` mbulon mungesën e lejes së operacionit. |
| 409 | Konflikti i kontekstit, serializimit ose transaksionit sipas kontratës ekzistuese. |
| 500 | `AUTHORIZATION_CONFIGURATION_INVALID` për kontratë route të munguar ose deklarata të papajtueshme. Deklarimi me kod të panjohur refuzohet kur konfigurohet. |
| 503 | Infrastruktura e domosdoshme e padisponueshme ose transaksioni i papërshtatshëm për kyçje. |

P03.05 mund të shtojë integrimin e politikave të burimit, lidhjeve pacient–personel dhe projeksioneve të autorizuara përmes të njëjtit transaksion. Qeverisja e roleve të platformës, validimi me Supabase real dhe kriteret klinike kërkojnë fushëveprim të veçantë.


## Pranimi i P03.04

| Kriteri | Statusi | Prova |
| --- | --- | --- |
| RBAC-01 · Lejet efektive | PASS | `has_hospital_permission` vlerëson subjektin dhe spitalin e transaksionit për kodet e katalogut. |
| RBAC-02 · Leja e operacionit | PASS | Guard-i refuzon para controller-it. Operacioni i Care u provua me principalin runtime të kufizuar. |
| RBAC-03 · Role të shumëfishta | PASS | Bashkimi i dy roleve plotësoi grupin e kombinuar dhe grantet e përsëritura dhanë një kod. |
| RBAC-04 · ALL | PASS | Një leje e munguar ndaloi grupin. Kushtet e klasës dhe metodës u kontrolluan bashkë. |
| RBAC-05 · ANY | PASS | Një leje e vlefshme e plotësoi grupin. Grupi pa leje efektive u refuzua. |
| RBAC-06 · Kode të panjohura | PASS | Tipizim i gjeneruar, validim i plotë dhe kontroll i drift-it me katalogun e instaluar. |
| RBAC-07 · Pretendimet e klientit | PASS | Pretendimet për role platforme, principalë teknikë dhe leje në JWT, header apo trup nuk vendosën autorizim. |
| RBAC-08 · Izolimi spitalor | PASS | Rolet në A dhe B, anëtarësia pa rol në C, mungesa e anëtarësisë në D dhe kërkesat paralele u provuan në PostgreSQL. |
| RBAC-09 · Revokimi | PASS | Heqja e rolit ose mapimit pas guard-it ndaloi operacionin. Përsëritja idempotente kërkoi leje aktuale. |
| RBAC-10 · Riverifikimi transaksional | PASS | Lejet u rikontrolluan para callback-ut me të njëjtin klient. Pritja e kyçjeve dhe `40001` u provuan. |
| RBAC-11 · Ndarja e privilegjeve | PASS | U kontrolluan rolet administrative e klinike, role platforme me zero mapime dhe grantet e runtime, sync dhe worker. |
| RBAC-12 · Aftësitë vetjake | PASS | Projeksion minimal për subjektin dhe spitalin e verifikuar. `no-store` dhe listë bosh pa role. |
| RBAC-13 · Kontrata e route | PASS | Metoda pa deklaratë u bllokua edhe me kusht në klasë. Metadata publike kontradiktore dështoi. |
| RBAC-14 · Kufijtë SQL dhe RLS | PASS | RLS filtroi pacientin e palidhur. Funksioni Workflow refuzoi detyrën e pacaktuar. Izolimi i Emergjencës u ruajt. |

## Regresioni dhe dëshmitë

**P03.04 — PASS** në fushëveprimin e autorizuar lokal. Regresioni u ekzekutua pas korrigjimeve të fundit në kod. Inventari JSON verifikoi të gjitha rastet paraprake duke krahasuar numrin e përsëritjeve të çdo emri testi brenda skedarit dhe suite-s.

| Suite | Skedarë | Paraprake | Të reja | Kaluar | Dështuar | Anashkaluar |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Unit | 10 | 120 | 14 | 134 | 0 | 0 |
| HTTP E2E | 5 | 59 | 13 | 72 | 0 | 0 |
| PostgreSQL 18 | 21 | 498 | 30 | 528 | 0 | 0 |
| **Gjithsej** | **36** | **677** | **57** | **734** | **0** | **0** |

Prova e integrimit përdori NestJS, Prisma Adapter PG, principalin runtime dhe ofruesin HTTPS në loopback. Certifikata u gjenerua për provën dhe u besua brenda procesit të testit. Prova përdori Node.js `24.22.1`, npm `11.19.1` dhe PostgreSQL `18.0`. Setup-i TLS kërkon OpenSSL. Kur instalimi përdor një vendndodhje tjetër, fixture-i lexon `HOSPITALFLOW_TEST_OPENSSL` dhe opsionalisht `HOSPITALFLOW_TEST_OPENSSL_CONFIG`.

Artefakti production ktheu `200` për aftësitë vetjake të recepsionit, `200` me listë bosh për subjektin pa role, `403` për spitalin e paautorizuar dhe `400` për header-in e munguar. Rruga e provës së autorizimit ktheu `404` nga artefakti. Me PostgreSQL të ndalur, `/health` ktheu `200`, ndërsa `/health/ready` dhe konteksti kthyen `503`. Startupi i artefaktit dhe integrimi i guard-it në provën HTTPS vërtetohen në mjedisin sintetik.

| Inventari | Para | Pas |
| --- | ---: | ---: |
| Migrime | 20 | 20 |
| Skema domeni | 17 | 17 |
| Tabela me RLS | 245 | 245 |
| Politika RLS | 261 | 261 |
| Foreign keys dhe indekse | 632 / 845 | 632 / 845 |
| Role IAM, leje dhe mapime | 23 / 338 / 776 | 23 / 338 / 776 |
| Funksione runtime, sync dhe worker | 407 / 5 / 9 | 407 / 5 / 9 |

Vendosja nga zero dhe Prisma migration diff kaluan. Të 20 checksum-et përputhen. Migrimi i fundit mbetet `20261205090000_integrate_own_hospital_membership_context` me SHA-256 `567803fd609b1762412529193b04ba17ab26e7f8c0cc17047327b2a93010842e`. Prisma CLI, Client dhe Adapter PG janë `7.10.1`. Hash-et e `schema.prisma`, skedarëve të varësive dhe skedarit kryesor të MVP-së përputhen me matjen para ndryshimeve.

### Komandat dhe daljet

Komandat e backend-it u ekzekutuan nga `backend/`. `$reports`, `$artifact` dhe `$smoke` shënojnë dosjet dhe skedarin e përkohshëm të provës.

| Verifikimi | Komanda | Dalja |
| --- | --- | ---: |
| Gjenerimi i identifikuesve | `node scripts/generate-permission-catalog.mjs` | 0 |
| Drift i katalogut | `node scripts/generate-permission-catalog.mjs --check` | 0 |
| Build dhe gjenerimi Prisma | `npm.cmd run build`, me `npm.cmd run prisma:generate` në `prebuild` | 0 |
| Lint | `npm.cmd run lint` | 0 |
| TypeScript | `node_modules/.bin/tsc.cmd --noEmit --incremental false` në backend dhe mobile | 0 për të dyja |
| Unit | `node_modules/.bin/vitest.cmd run --reporter=dot --reporter=json --outputFile $reports/unit.json` | 0 |
| HTTP | `node_modules/.bin/vitest.cmd run --config ./vitest.config.e2e.ts --reporter=dot --reporter=json --outputFile $reports/http.json` | 0 |
| PostgreSQL | `node_modules/.bin/vitest.cmd run --config ./vitest.config.db.ts --reporter=dot --reporter=json --outputFile $reports/postgresql.json` | 0 |
| Prisma validate | `npm.cmd run prisma:validate` | 0 |
| Vendosja e pastër | `node node_modules/prisma/build/index.js migrate deploy` në fixture | 0 |
| Prisma migration diff | `node node_modules/prisma/build/index.js migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | 0 |
| Historiku | `Get-FileHash -Algorithm SHA256` kundrejt regjistrit të migrimeve | 0 |
| Artefakti | `npm.cmd run prepare:runtime -- $artifact` | 0 |
| Instalimi production | `npm.cmd --prefix $artifact ci --omit=dev --offline --no-fund --loglevel=error` | 0 |
| Startup dhe HTTPS sintetik | `node $smoke` | 0 |
| Auditi i plotë | `npm.cmd audit --json --registry=https://registry.npmjs.org` | 0 |
| Auditi production | `npm.cmd audit --omit=dev --json --registry=https://registry.npmjs.org` | 0 |
| Git | `git diff --check`, `git status --short --branch` | 0 për të dyja |

Të dy auditimet npm raportuan zero gjetje. Në provat paraprake, tipat e UUID-ve dhe parametrave të testit kërkuan korrigjim. Mock-u unit ngatërronte metodën `Array.values` me fushën e kërkesës Prisma. Ai u korrigjua që t'i dallonte sipas `text`. Paralajmërimet e lint-it për referenca ndaj metodave u zgjidhën duke regjistruar referencën konkrete të handler-it përmes emrit të tipizuar. Regresioni përfundimtar përfshiu këto korrigjime.

### Skedarët e paketës dhe statusi lokal

| Lloji | Skedarët |
| --- | --- |
| Krijuar · Katalogu dhe moduli | `backend/scripts/generate-permission-catalog.mjs`. Te `backend/src/modules/authorization/` u krijuan `authorization-errors.ts`, `authorization.module.ts`, `authorization.service.ts`, `hospital-permissions.controller.ts`, `permission.guard.ts`, `permission-requirements.ts`, `permission-codes.generated.ts` dhe `route-authorization.ts`. |
| Krijuar · Provat | `authorization.service.spec.ts` dhe `permission-requirements.spec.ts` në modulin e autorizimit. `backend/test/authorization.e2e-spec.ts`, `backend/test/database/authorization.db-spec.ts` dhe `backend/test/support/synthetic-auth-tls.ts`. |
| Krijuar · Dokumentimi | Ky raport. |
| Përditësuar · Backend | `backend/src/modules/auth/auth.module.ts`, `backend/src/modules/database/database.service.ts`, `backend/src/modules/hospital-context/hospital-context.service.ts` dhe `hospital-context-errors.ts` në të njëjtën dosje. |
| Përditësuar · Fixture dhe regresion | `backend/test/auth.e2e-spec.ts`, `backend/test/hospital-context.e2e-spec.ts`, `backend/test/database/hospital-context.db-spec.ts`, `backend/test/database/emergency.db-spec.ts`, `backend/test/database/postgres-fixture.ts` dhe `backend/test/support/synthetic-auth-provider.ts`. |
| Përditësuar · Dokumentimi | `AGENTS.md`, `docs/architecture/overview.md` dhe `docs/architecture/backend-database-contracts.md`. |

Dega e kontrolluar është `feature/hospitalflow-one-architecture`. Statusi lokal përmban ndryshimet e paketës bashkë me punën e mëparshme të degës. Database, ofruesi dhe artefakti i provave u mbajtën në mjedise të përkohshme dhe të izoluara.
