# P03.03 — Konteksti spitalor dhe identiteti i transaksionit

## Rezultati dhe kufiri i paketës

Backend-i NestJS verifikon subjektin, gjen profilin vetjak aktiv dhe kontrollon anëtarësinë në spitalin e zgjedhur. Ai e përsërit kontrollin në transaksionin që lexon ose ndryshon të dhënat. Raporti paraprak i P03.03 regjistroi HC-01 dhe HC-02 si **PARTIAL** në migrimin 19. P03.03.01 shton hyrjen e kufizuar IAM për anëtarësitë aktive, përfshirë anëtarët pa rol. Gjurmueshmëria e konsoliduar jepet pas raportit historik.

P03.03 ripërdor guard-in e autentikimit të P03.01, `requireVerifiedIdentity`, `hospitalflow_iam.own_profile_status()` nga P03.02.01, `DatabaseService`, Prisma 7.10.1 me Adapter PG dhe RLS-në e 19 migrimeve të miratuara. Rastet M1–M3 të MVP-së, kontratat operative të regjistruara në P02.12 dhe identifikuesit ekzistues të kërkesave vazhdojnë të zbatohen në fushat e tyre. HC-01–HC-12 janë katalogu teknik i propozuar për këtë paketë. [Inventari dhe gjurmueshmëria P02.12](database-integration.md)

## Kontrata HTTP

| Rruga | Parakushtet | Përgjigjja |
| --- | --- | --- |
| `GET /identity/hospitals` | Token i verifikuar dhe profil aktiv | `{ hospitals: [{ hospitalId, membershipId }] }`, renditur sipas spitalit. Lista mund të jetë bosh. |
| `GET /hospitals/context` | Token i verifikuar, profil aktiv dhe saktësisht një `X-Hospital-Id` me UUID të autorizuar | `{ context: { hospitalId, membershipId } }` nga operacioni i mbrojtur. |
| `GET /auth/me`, `GET /identity/profile` | Autentikimi i verifikuar, plus profili aktiv për rrugën e profilit | Kontratat ekzistuese të identitetit dhe profilit. |
| `GET /`, `GET /health`, `GET /health/ready` | Metadata publike ekzistuese | Rruga publike, liveness dhe readiness i lidhjes PostgreSQL. |

Dy leximet e reja kthejnë `Cache-Control: no-store`. Çdo kërkesë spitalore deklaron UUID-në e saj, me formë standarde me 36 shenja. Shkronjat e mëdha normalizohen. Vlerat e përsëritura fizike, vlerat e bashkuara me presje dhe deklarimet paralele të `hospitalId`, `hospital_id` ose `X-Hospital-Id` në parametrat e rrugës, query apo trup dështojnë me `400`. Përdoruesi mund të kalojë midis spitaleve të autorizuara duke dërguar header-in përkatës në çdo kërkesë.

`SupabaseAuthGuard` ekzekutohet përpara `HospitalContextGuard`. I dyti mbulon automatikisht rrugët e regjistruara nën `/hospitals`, pavarësisht metadata-s së handler-it. Vendosni rrugët e zakonshme spitalore në këtë namespace dhe përdorni ekzekutuesin e kontekstit për operacionet e tyre. Çdo rrugë autentikimi jashtë namespace-it ndjek parakushtet e veta. Metadata publike e bazës ruan kuptimin e P03.01. [Kufiri i autentikimit](authentication.md)

## Identiteti dhe transaksioni

Guard-i i autentikimit regjistron objektin e verifikuar në një `WeakMap` për kërkesën. `runtimeTransactionAs` pranon vetëm objektin që lëshoi guard-i dhe kontrollon afatin e token-it. Pas kontrollit të profilit dhe anëtarësisë, `HospitalContextService` regjistron një `TrustedHospitalContext` të ngrirë për të njëjtën kërkesë. Ai përmban vetëm `subject`, `profileId`, `hospitalId` dhe `membershipId`. `requireContext(request)` përdor identitetin autentik dhe kontekstin e regjistruar nga shërbimi. Pretendimet për rol, subject, profil dhe anëtarësi nga klienti nuk krijojnë kontekst.

Identiteti në SQL vendoset me `pg_catalog.set_config('hospitalflow.auth_user_id', subject, true)` me parametër të lidhur në klientin Prisma të transaksionit. Funksioni i vendosur `hospitalflow_iam.auth_subject()` e lexon atë. Vlera është transporti i brendshëm i subjektit pas verifikimit nga NestJS. `statement_timeout` vendoset po ashtu lokalisht në transaksion. PostgreSQL i heq këto vlera efektive në commit ose rollback. [PostgreSQL 18 për set_config](https://www.postgresql.org/docs/18/functions-admin.html)

`discover` dhe verifikimi paraprak i guard-it përdorin `READ COMMITTED`. Shërbimi lexon profilin me `own_profile_status()` dhe thërret `hospitalflow_iam.own_active_hospital_memberships(uuid)`. Argumenti `NULL` zbulon anëtarësitë vetjake të pranueshme. UUID-ja filtron listën te spitali i kërkuar. Funksioni e nxjerr subjektin nga `auth_subject()` dhe kontrollon gjendjen aktive të profilit, të rekordit të lifecycle-it, të spitalit dhe të anëtarësisë. Leximet direkte të tabelës vazhdojnë të përdorin politikën `memberships_read_authorized` me lejet `identity.membership.read` dhe `identity.membership.read.self`.

`HospitalContextService.execute` nis një transaksion të shkrueshëm `REPEATABLE READ`, vendos subjektin, riverifikon profilin, spitalin dhe anëtarësinë dhe krahason identifikuesit me kontekstin e guard-it. `HospitalTransaction` është një objekt i ngrirë që shërbimi e lidh me klientin real vetëm gjatë callback-ut. `useHospitalTransaction(scope, operationHospitalId, work)` kërkon të njëjtin objekt të regjistruar dhe të njëjtin spital, pastaj përcjell `tx` dhe UUID-në e verifikuar. Ky është konteksti spitalor i transaksionit. SQL ekzistues merr spitalin si argument të lidhur dhe zbaton RLS dhe portat sipas operacionit.

Shërbimet e ndërthurura trashëgojnë `scope` shprehimisht dhe përdorin të njëjtin klient Prisma dhe lidhje PostgreSQL. Konteksti i huazuar humbet sapo përfundon callback-u dhe përdorimi me një spital tjetër dështon. Një punë e pavarur nis me kufi transaksional të deklaruar. Operacionet e një njësie atomike përdorin ekzekutuesin e përbashkët dhe shmangin klientin Prisma rrënjë. Helper-i historik `transactionAs` mbetet kontratë e brendshme për thirrësit ekzistues. Rrugët HTTP të profilit dhe kontekstit përdorin `runtimeTransactionAs`. [Kontratat SQL të backend-it](backend-database-contracts.md)

## Revokimi, paralelizmi dhe gabimet

Në një transaksion të shkrueshëm, funksioni i kontekstit merr `FOR SHARE` mbi spitalin, anëtarësinë, profilin dhe rekordin e lifecycle-it. Marrja e kyçjeve është pika e renditjes me pezullimin, çaktivizimin dhe revokimin. Një ndryshim i komituar para kontrollit ndalon qasjen. Kur konteksti merr kyçjet i pari, ndryshimi pret dhe bëhet i dukshëm për kërkesën pasuese. Në `READ COMMITTED` PostgreSQL riverifikon kushtet pas pritjes së kyçjes. Në `REPEATABLE READ` dhe `SERIALIZABLE` një snapshot i vjetruar që ndesh ndryshim të komituar jep `40001`. Porta e lejes së operacionit ruan kyçjet e P02.12 mbi spitalin, anëtarësinë, profilin, caktimin dhe mapimin rol–leje në izolim me snapshot të fiksuar. [Izolimi transaksional i PostgreSQL 18](https://www.postgresql.org/docs/18/transaction-iso.html)

| HTTP | Kodi dhe trajtimi |
| --- | --- |
| 401 | Gabimet ekzistuese të autentikimit, përfshirë token-in e pavlefshëm, të skaduar ose mungesën e kontekstit autentik. |
| 400 | `HOSPITAL_CONTEXT_REQUIRED`, `HOSPITAL_CONTEXT_INVALID`, `HOSPITAL_CONTEXT_AMBIGUOUS`. |
| 403 | `APPLICATION_PROFILE_MISSING`, `APPLICATION_PROFILE_DISABLED`. `HOSPITAL_ACCESS_DENIED` mbulon spital të panjohur ose joaktiv, anëtarësi të padukshme ose joaktive dhe refuzim SQL `42501`. |
| 409 | `PROFILE_MAPPING_CONFLICT`, `HOSPITAL_CONTEXT_MISMATCH` ose `HOSPITAL_TRANSACTION_CONFLICT` për konflikt izolimi, deadlock ose integriteti. |
| 503 | Gabimet ekzistuese të ofruesit, ose `HOSPITAL_CONTEXT_UNAVAILABLE` për principal të papranueshëm, timeout ose lidhje të padisponueshme. |
| 500 | `HOSPITAL_TRANSACTION_FAILED` për gabim të papritur gjatë operacionit. |

Për `40001`, `40P01` dhe `P2034`, përsëritja e mundshme fillon me transaksion të ri dhe autorizim të freskët. Politikën e përsëritjes e përcakton operacioni dhe kontrata e tij e idempotencës. Pas humbjes së lidhjes pranë commit-it, një mutacion kërkon kontroll të rezultatit me kontratën e domenit. Paketa nuk bën retry automatik dhe nuk e rikthen një vendim pozitiv nga cache-i.

## Principalët dhe konfigurimi

`DATABASE_URL` për procesin HTTP përcakton login-in `hospitalflow_runtime`. `TEST_DATABASE_URL` në mode test pranon vetëm një databazë testuese loopback. Çdo transaksion i besuar verifikon `current_user`, `session_user`, atributet, mungesën e anëtarësive PostgreSQL, mungesën e privilegjit `CREATE` në databazë dhe RLS efektive në profil dhe anëtarësi. Kontrolli ndalon ekzekutimin e callback-ut me lidhje pronari, sinkronizimi ose worker-i. Readiness publik vazhdon të verifikojë lidhjen me databazën.

`DATABASE_POOL_MAX` pranon 1–30 (parazgjedhja 10). `DATABASE_TRANSACTION_TIMEOUT_MS` pranon 100–30,000 ms (parazgjedhja 5,000). Marrja nga pool-i dhe `maxWait` i transaksionit kanë kufi 1,500 ms. Parametrat e transaksionit përdoren edhe për `statement_timeout` lokal. Procesi i sinkronizimit përdor `IDENTITY_SYNC_DATABASE_URL`, worker-i principalin e tij dhe migrimet një lidhje të autorizuar të pronarit. Sekretet jepen nga mjedisi i procesit. Gabimet e konfigurimit dhe HTTP raportojnë kategori pa vlerat e lidhjes.

| Principal | Kufiri i katalogut |
| --- | --- |
| `hospitalflow_runtime` | 407 funksione të autorizuara pas P03.03.01. RLS efektive për leximet direkte IAM. |
| `hospitalflow_identity_sync` | 5 funksione të autorizuara, përfshirë `apply_profile_sync_event`, `provision_verified_profile` dhe `disable_verified_profile`. |
| `hospitalflow_notification_worker` | 9 funksione të autorizuara, përfshirë `claim_jobs`. |
| Pronari i migrimeve | I ndarë nga proceset e mësipërme, me `CREATE` vetëm sipas konfigurimit të migrimit. |

## Kufiri i Emergjencës dhe evidenca historike e migrimit 19

P02.09 ruan kontekstin e zakonshëm të spitalit pritës dhe grantin eksplicit në `hospitalflow_emergency.incoming_cases` për misionin dhe revizionin e destinacionit. `prehospital_projection(h uuid, incoming_key uuid)` dhe `receiving_transfer(h uuid, incoming_key uuid)` vazhdojnë të përdorin portat, rolet dhe evidencën e tyre. P03.05 duhet të furnizojë UUID-në e kontekstit pritës dhe referencën e misionit, duke lënë projeksionin ndërspitalor te funksioni i autorizuar. Granti i misionit nuk krijon anëtarësi të zakonshme dhe nuk ndryshon kontekstin gjatë transaksionit. [Kontrata e Emergjencës](emergency-coordination-contract.md)

Në provën sintetike të PostgreSQL 18, administratori i fixture-it pa një spital, profil dhe anëtarësi me status `ACTIVE` dhe asnjë caktim roli. Me të njëjtin subjekt, web runtime ktheu profilin aktiv, `{ hospitals: [] }` dhe `403 HOSPITAL_ACCESS_DENIED` për spitalin. Leximi i drejtpërdrejtë i tabelës së spitaleve nga runtime u refuzua me `42501`. Kjo përcakton kufirin e HC-01 dhe HC-02 me kontratat aktuale.

Migrimi 20 zbaton korrigjimin e miratuar me `own_active_hospital_memberships(uuid)`. Raporti i P03.03.01 më poshtë regjistron kontratën, ndryshimin e saktë të privilegjeve dhe provat e krahasuara me migrimin 19.

## Gjurmueshmëria historike e P03.03 me 19 migrime

| Kriteri | Statusi | Implementimi dhe prova |
| --- | --- | --- |
| HC-01 · Zbulimi vetjak | PARTIAL | `/identity/hospitals`, prova për subjekte të ndryshme dhe lista e filtruar. Anëtarësia aktive pa rol provohet si e padukshme. |
| HC-02 · Përzgjedhja | PARTIAL | Header unik, kalim A–B–A dhe refuzim i grantit të pamjaftueshëm. Rasti pozitiv pa rol kërkon kontratë shtesë IAM. |
| HC-03 · Spitali aktiv | PASS | RLS dhe prova e çaktivizimit të spitalit me të njëjtin token. |
| HC-04 · Anëtarësia aktive | PASS | Pranohet anëtarësia efektive. Refuzohen `PENDING`, `SUSPENDED`, `REVOKED` dhe profili i çaktivizuar. |
| HC-05 · Mohimi ndërspitalor | PASS | E2E dhe PostgreSQL mbulojnë subjekt tjetër, role, deklarime të paqarta dhe anëtarësi të huaj. |
| HC-06 · Identiteti në transaksion | PASS | Guard real, `set_config` i lidhur dhe `auth_subject()` në lidhjen fizike të operacionit. |
| HC-07 · Konteksti në transaksion | PASS | Riverifikim në `REPEATABLE READ`, klient i përbashkët, scope i skaduar i refuzuar dhe konflikt për spital tjetër. |
| HC-08 · Izolimi i pool-it | PASS | Me pool një lidhje, i njëjti PID për subjekte e spitale të ndryshme, pa subjekt ose autorizim efektiv midis kërkesave. |
| HC-09 · Izolimi i principalit | PASS | Katalog, atributet e roleve, lidhjet alternative të refuzuara dhe ACL e runtime kundër operacioneve teknike. |
| HC-10 · Revokimi | PASS | Ndryshime profili, spitali, anëtarësie dhe caktimi, garë me revokimin para dhe pas marrjes së kyçjeve, `40001` nën snapshot të fiksuar. |
| HC-11 · Rollback dhe pastrimi | PASS | Efektet e operacionit dhe auditit komitohen ose anulohen së bashku. Prova të dështimit, timeout-it dhe rilidhjes. |
| HC-12 · Kontrata pasuese | PASS | Accessor dhe ekzekutues i tipizuar, autorizimi i SQL sipas operacionit dhe kufiri i grantit të Emergjencës. |

P03.04 mund të përdorë accessor-in dhe ekzekutuesin për lejet e operacioneve. Pranimi historik i anëtarësisë pa rol varej nga kontrata IAM, e zbatuar në P03.03.01. P03.05 duhet të lidhë lejet e roleve me kontekstin e departamentit, episodit, pronësisë së të dhënave, RLS dhe grantet e Emergjencës. Validimi me mjedis real të ofruesit, integrimi i plotë RBAC dhe përdorimi klinik kanë kritere dhe autorizime të veçanta.


## Raporti historik i validimit të P03.03 për 5 dhjetor 2026

Regresioni përfundimtar ekzekutoi versionin e korrigjuar me Node.js 24.22.1, npm 11.19.1, PostgreSQL 18.0 dhe Prisma CLI, Client e Adapter PG 7.10.1. U përdorën databaza të përkohshme në loopback dhe identitete sintetike.

| Suite | Skedarë testesh | P03.02.01 | Shtuar | Kaluar | Dështuar | Anashkaluar |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Unit | 8 | 87 | 33 | 120 | 0 | 0 |
| HTTP E2E | 4 | 40 | 19 | 59 | 0 | 0 |
| PostgreSQL | 20 | 464 | 26 | 490 | 0 | 0 |
| Gjithsej | 32 | 591 | 78 | **669** | **0** | **0** |

Suite-a e re PostgreSQL kontrolloi `pg_backend_pid()` me pool prej një lidhjeje. Kërkesat e subjekteve dhe spitaleve të ndryshme, përfshirë kërkesa paralele, përdorën të njëjtin PID. Pas commit-it, rollback-ut, përjashtimit dhe timeout-it, i njëjti PID kishte `auth_subject() = NULL` dhe kontrolli i lejes kthente `false`. Radha e një pool-i të zënë përfundoi me `503` para se të hynte handler-i i dytë. Humbja e lidhjes ktheu `503` dhe lidhja zëvendësuese filloi me subjektin bosh.

Operacioni sintetik i Care verifikoi shkrimin dhe auditin me të njëjtin subjekt e spital. Commit-i ruajti të dy efektet. Rollback-u dhe timeout-i i anuluan të dyja. Një anëtar me rol pastrimi e verifikoi kontekstin e vet, ndërsa funksioni i regjistrimit e refuzoi shkrimin me `42501`. Revokimi midis guard-it dhe ekzekutuesit ndaloi callback-un. Në rendin e kundërt, `pg_locks` konfirmoi pritjen e revokimit derisa operacioni të komitohej. PostgreSQL dha `40001` për snapshot-in e vjetruar si në `REPEATABLE READ`, ashtu edhe në `SERIALIZABLE`. `40P01` u kontrollua në hartëzimin unit.

Artefakti production u përgatit në dosje të përkohshme, me 131 paketa të instaluara dhe 132 të audituara. Smoke test-i nisi kodin e kompiluar dhe përdori ofrues sintetik HTTPS me certifikatë të besuar vetëm nga procesi i provës. Dy subjekte u autorizuan në tri spitale. Zbulimi dhe kalimi i autorizuar kthyen `200`, mungesa e header-it `400` dhe spitali i paautorizuar ose anëtarësia e pezulluar `403`. Mungesa e token-it ktheu `401`. Me ofruesin e padisponueshëm autentikimi ktheu `503`. Me PostgreSQL të ndalur, liveness ktheu `200`, readiness `503` dhe konteksti `503`.

### Inventari i verifikuar para dhe pas

| Matja | P03.02.01 | P03.03 |
| --- | ---: | ---: |
| Migrime të përfunduara | 19 | 19 |
| Skema domeni | 17 | 17 |
| Tabela domeni | 245 | 245 |
| Tabela të reja | 0 | 0 |
| Role IAM | 23 | 23 |
| Leje | 338 | 338 |
| Mapime rol–leje | 776 | 776 |
| Foreign keys | 632 | 632 |
| Indekse PostgreSQL | 845 | 845 |
| Politika RLS | 261 | 261 |
| Tabela me RLS | 245 | 245 |
| Funksione të lejuara për runtime | 406 | 406 |
| Funksione të lejuara për sinkronizim | 5 | 5 |
| Funksione të lejuara për worker-in | 9 | 9 |

Katalogu i instaluar verifikoi ndarjen e login-eve, atributet pa privilegje administrative dhe mungesën e anëtarësive mes principalëve. Runtime-i mori `42501` për shkrim direkt të anëtarësisë, veprime sync e worker dhe `SET ROLE` drejt principalëve teknikë ose pronarit. Krahasimi i skemës doli me kod `0`. Të 19 vlerat SHA-256 përputhen me regjistrin e migrimeve. Migrimi i fundit është `20261204190000_integrate_identity_lifecycle` me SHA-256 `069f01d97d0fcbd8c1f3987c56331ca7a2f7a5aec258ff80a6460766783cfa83`. [Regjistri i migrimeve](database-integration.md)

### Komandat dhe kodet e daljes

Komandat e backend-it u ekzekutuan në `backend/`. `$report`, `$artifact` dhe `$smoke` më poshtë përfaqësojnë shtigjet e përkohshme lokale. Prisma për gjenerim dhe validim mori konfigurim sintetik testimi.

| Verifikimi | Komanda | Dalja |
| --- | --- | ---: |
| Prisma validate | `npm.cmd run prisma:validate` | 0 |
| Prisma Client | `npm.cmd run prisma:generate`, përfshirë në `prebuild` | 0 |
| Backend build | `npm.cmd run build` | 0 |
| Backend lint | `npm.cmd run lint` | 0 |
| Backend TypeScript | `node_modules/.bin/tsc.cmd --noEmit --incremental false` | 0 |
| Mobile TypeScript | `node_modules/.bin/tsc.cmd --noEmit --incremental false` në `mobile/` | 0 |
| Unit | `node_modules/.bin/vitest.cmd run --reporter=dot --reporter=json --outputFile $report/unit.json` | 0 |
| HTTP E2E | `node_modules/.bin/vitest.cmd run --config ./vitest.config.e2e.ts --reporter=dot --reporter=json --outputFile $report/http.json` | 0 |
| PostgreSQL | `node_modules/.bin/vitest.cmd run --config ./vitest.config.db.ts --reporter=dot --reporter=json --outputFile $report/postgresql.json` | 0 |
| Migrimi i pastër, inkremental dhe i përsëritur | `node node_modules/prisma/build/index.js migrate deploy`, përfshirë konfigurimet e staging-ut të fixture-ve | 0 |
| Prisma migration diff | `node node_modules/prisma/build/index.js migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | 0 |
| Historiku | `Get-FileHash -Algorithm SHA256` mbi secilin migrim dhe `schema.prisma` | 0 |
| Përgatitja e artefaktit | `npm.cmd run prepare:runtime -- $artifact` | 0 |
| Instalimi për production | `npm.cmd --prefix $artifact ci --omit=dev --offline --no-fund --loglevel=error` | 0 |
| Startup, HTTPS sintetik dhe outage | `node $smoke` | 0 |
| Audit i plotë | `npm.cmd audit --json` | 0 |
| Audit production | `npm.cmd audit --omit=dev --json` | 0 |
| Kontrolli Git | `git diff --check` dhe `git status --short --branch` | 0 |

### Gjetjet gjatë provave dhe korrigjimet

- Auditimi i parë që arriti regjistrin ktheu dy gjetje `low` për të njëjtin advisory. Rruga ishte `@nestjs/cli@12.0.15 → minimatch@11.0.9`. U vendos override vetëm për këtë varësi zhvillimi në `minimatch@11.0.10`, me versionin, tarball-in dhe integritetin e ri në një hyrje të lockfile-it. Auditi i plotë kaloi nga 2 në 0 (dalja 1 → 0) dhe auditi production nga 0 në 0 (dalja 0 → 0). [GHSA-3924-r96c-gp9w](https://github.com/advisories/GHSA-3924-r96c-gp9w)
- Sandbox-i fillestar pengoi kërkesën e auditimit dhe `initdb` në Windows. Ekzekutimet e autorizuara jashtë sandbox-it u kufizuan te regjistri npm dhe fixture-t loopback.
- Pohimet e reja unit kishin një matcher të pasaktë për fushat e përgjigjes NestJS dhe mock-u HTTP kishte një tip UUID tepër të ngushtë. U ndreqën matcher-i i fushave dhe tipi i hartës testuese. Provat e PostgreSQL ekspozuan kodet sintetike me shkronja të vogla që shkelën CHECK të Care. Fixture-i përdor kode të vlefshme sipas kontratës ekzistuese.
- Humbja e lidhjes solli një `Error` të driver-it `pg` pa SQLSTATE. Hartëzimi i kufizuar i këtij gabimi jep `503` dhe provat konfirmuan zëvendësimin e lidhjes. Smoke test-i fillestar mori një reset HTTP pas ndaljes së PostgreSQL. Përsëritja me lidhje të freskët HTTP për çdo kërkesë regjistroi daljen `0` dhe gjendjet e pritshme `200/503/503`.

### Skedarët dhe statusi lokal

U krijuan gjashtë skedarë në `backend/src/modules/hospital-context/`: `hospital-context.module.ts`, `hospital-context.controller.ts`, `hospital-context.guard.ts`, `hospital-context.service.ts`, `hospital-context-errors.ts` dhe `hospital-context.service.spec.ts`. U krijuan edhe `backend/test/hospital-context.e2e-spec.ts`, `backend/test/database/hospital-context.db-spec.ts` dhe ky dokument.

| Vendndodhja | Skedarët e përditësuar |
| --- | --- |
| Rrënja dhe konfigurimi | `AGENTS.md`, `backend/.env.example`, `backend/package.json`, `backend/package-lock.json` |
| Config dhe auth | `backend/src/config/app-config.ts`, `backend/src/config/app-config.spec.ts`, `backend/src/modules/auth/auth.module.ts`, `backend/src/modules/auth/supabase-auth.guard.ts` |
| Databaza dhe profili | `backend/src/modules/database/database.service.ts`, `backend/src/modules/identity/application-profile.service.ts`, `backend/src/modules/identity/application-profile.service.spec.ts` |
| Testet ekzistuese | `backend/test/identity-profile.e2e-spec.ts`, `backend/test/database/postgres-fixture.ts` |
| Arkitektura | `docs/architecture/overview.md`, `docs/architecture/authentication.md`, `docs/architecture/backend-database-contracts.md` |

Dega lokale është `feature/hospitalflow-one-architecture`. Statusi përmban ndryshimet e paketës dhe punën lokale paraprake. Provat janë të vlefshme për instalimin sintetik të përshkruar këtu.


## P03.03.01 — Kontrata e miratuar e anëtarësisë vetjake

### Evidenca dhe shkaku

Fixture-i kaloi fillimisht deri në `20261204190000_integrate_identity_lifecycle`. Pronari verifikoi `ACTIVE` për profilin, spitalin dhe anëtarësinë dhe gjeti zero caktime rolesh për subjektin. I njëjti subjekt, i vendosur lokalisht me login-in e kufizuar `hospitalflow_runtime`, mori `false` nga `has_hospital_permission` për të dyja lejet `identity.membership.read` dhe `identity.membership.read.self`. SQL-ja historike e listës dhe e përzgjedhjes dha zero rreshta. Në P03.03 kjo prodhoi listën bosh dhe refuzimin `403 HOSPITAL_ACCESS_DENIED`.

Pas migrimit 20, i njëjti profil zbuloi dhe zgjodhi anëtarësinë vetjake nën të njëjtin principal të kufizuar. Leximi i drejtpërdrejtë i `hospitalflow_iam.hospital_memberships` vazhdoi të jepte zero rreshta për subjektin pa rol. Kjo e verifikon dallimin midis lejes së vjetër për lexim tabele dhe pranueshmërisë së kontekstit vetjak. [Testet e kalimit dhe autorizimit](../../backend/test/database/hospital-context.db-spec.ts)

### Hyrja SQL dhe kufiri i privilegjeve

```sql
hospitalflow_iam.own_active_hospital_memberships(target_hospital uuid)
RETURNS TABLE (hospital_id uuid, membership_id uuid)
```

Funksioni `VOLATILE SECURITY DEFINER` ka `search_path = pg_catalog, pg_temp`, referenca të kualifikuara dhe pronar principalin e migrimeve. Pronari siguron privilegjet ekzistuese të leximit dhe të kyçjes së rreshtave. `EXECUTE` i shtohet vetëm `hospitalflow_runtime`. ACL-ja e instaluar përmban pronarin dhe runtime-in. `PUBLIC`, sync, worker, `anon`, `authenticated` dhe login-i outsider mbeten jashtë grantit. RLS dhe grantet e tabelave përputhen me katalogun e migrimit 19. [Përkufizimi i migrimit](../../backend/prisma/migrations/20261205090000_integrate_own_hospital_membership_context/migration.sql) · [PostgreSQL 18 për SECURITY DEFINER](https://www.postgresql.org/docs/18/sql-createfunction.html)

Një funksion mbulon listën me argument `NULL` dhe verifikimin e një spitali me UUID. Subjekti vjen nga `auth_subject()`. Profili duhet të përputhet me rekordin aktiv të `identity_subject_lifecycle` dhe me anëtarësinë aktive në një spital aktiv. Funksioni nuk pranon subjekt, ID profili ose ID anëtarësie nga thirrësi. Projeksioni kufizohet te dy UUID-të. NestJS ruan sjelljen e profilit `MISSING` dhe `DISABLED` përmes `own_profile_status()` dhe riverifikon të njëjtën anëtarësi në ekzekutuesin ekzistues. Lejet e operacionit dhe të burimit vazhdojnë të vendosen nga funksionet dhe RLS përkatëse.

Të dy përdorimet marrin `FOR SHARE` mbi spitalin, anëtarësinë, profilin dhe rreshtin e lifecycle-it. Zgjedhja e një funksioni dhe të njëjtave kyçje ruan kontratën e revokimit edhe në thirrjen e drejtpërdrejtë nga runtime. Në transaksion `READ ONLY` hyrja kthen zero rreshta. Endpoint-et përdorin transaksionet e shkrueshme të ekzekutuesit ekzistues. Në `READ COMMITTED`, një pritje mbi një pezullim paralel përfundoi me zero rreshta pasi pezullimi u komitua. Në snapshot të fiksuar, `40001` ndërpret transaksionin kur rreshti ka ndryshuar. [Rendi dhe kyçjet e PostgreSQL 18](https://www.postgresql.org/docs/18/explicit-locking.html)

Gjatë provës me anëtarësi pa rol, leximi i pacientëve, episodeve dhe departamenteve u filtrua. Regjistrimi në Care, administrimi i roleve e lejeve, mutacioni Workflow, leximi i auditit, sinkronizimi teknik dhe puna e worker-it u refuzuan. Revokimi i rolit la të vlefshëm kontekstin e anëtarësisë aktive dhe hoqi mundësinë e operacionit që kërkonte atë rol. Revokimi i anëtarësisë, pezullimi, çaktivizimi i spitalit dhe i profilit ndikuan te kërkesat pasuese me të njëjtin token.

Për Emergjencën, hyrja e re është vetëm për anëtarësitë e zakonshme. Shtrirja e grantit të misionit mbetet në `prehospital_projection` dhe portat përkatëse. Një grant i hyrjes nuk shfaqet si anëtarësi në spitalin burim. [Kontrata e Emergjencës](emergency-coordination-contract.md)

Kërkesa e miratuar është pranueshmëria e anëtarësisë aktive pavarësisht rolit. Përdorimi i një nënshkrimi me filtër të lejueshëm `NULL` dhe kyçja në të dyja rrugët janë vendime implementimi. P03.04 mund të përdorë kontekstin e verifikuar për vlerësimin e lejes së operacionit pasi migrimi 20 të vendoset në mjedisin përkatës të autorizuar. P03.05 merr kufijtë e burimit dhe të projeksioneve ndërspitalore. Verifikimi me Supabase real dhe kriteret e sigurisë klinike i përkasin integrimeve të autorizuara veçmas.


### Regresioni përfundimtar i P03.03.01

**P03.03.01 — PASS. P03.03 i konsoliduar — PASS**, brenda mjedisit lokal të autorizuar. Regresioni përfshiu 669 provat paraprake dhe tetë prova të reja PostgreSQL. Inventari JSON u krahasua me regresionin e P03.03 sipas skedarit, titullit dhe numrit të rasteve me të njëjtin titull. Dy rastet e riemërtuara u lidhën me provat përkatëse të kontratës së korrigjuar dhe të sjelljes së migrimit 19.

| Suite | Skedarë | Paraprake | Të reja | Kaluar | Dështuar | Anashkaluar |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Unit | 8 | 120 | 0 | 120 | 0 | 0 |
| HTTP E2E | 4 | 59 | 0 | 59 | 0 | 0 |
| PostgreSQL 18 | 20 | 490 | 8 | 498 | 0 | 0 |
| **Gjithsej** | **32** | **669** | **8** | **677** | **0** | **0** |

Smoke test-i u ekzekutua nga artefakti production me ofrues sintetik HTTPS. Profili pa rol mori `200` në listë dhe `200` në përzgjedhje. Një kontroll i veçuar me principalin runtime verifikoi refuzimin `42501` nga `hospitalflow_care.register_patient`. Pezullimi i anëtarësisë bëri që i njëjti token të merrte `403`. Me databazën aktive, `/health` dhe `/health/ready` kthyen `200`. Pas ndaljes së PostgreSQL, ato kthyen përkatësisht `200` dhe `503`, ndërsa konteksti ktheu `503`. Provat PostgreSQL të Emergjencës verifikuan projeksionin e lejuar dhe revokimin e tij, ndërsa lista vetjake vazhdoi të përmbante vetëm anëtarësinë e spitalit pritës.

### Inventari i instalimit

| Matja | Migrimi 19 | Migrimi 20 |
| --- | ---: | ---: |
| Migrime të përfunduara | 19 | 20 |
| Skema domeni | 17 | 17 |
| Tabela domeni | 245 | 245 |
| Tabela me RLS | 245 | 245 |
| Politika RLS | 261 | 261 |
| Role IAM | 23 | 23 |
| Leje IAM | 338 | 338 |
| Mapime rol–leje | 776 | 776 |
| Foreign keys | 632 | 632 |
| Indekse | 845 | 845 |
| Funksione runtime | 406 | 407 |
| Funksione sync | 5 | 5 |
| Funksione worker | 9 | 9 |

Kalimi inkremental ruajti profilet, anëtarësitë, rolet e caktuara, auditin IAM, rekordet e lifecycle-it, eventet sync, pacientët, episodet dhe kërkesën operative të fixture-it. Vendosja nga zero dhe deploy-i i përsëritur kaluan. Katalogu i instaluar përputhej me manifestin e versionuar dhe tregoi vetëm shtimin e hyrjes së re runtime. `schema.prisma`, skedarët e varësive dhe skedari kryesor i MVP-së mobile përputheshin me vlerat SHA-256 të marra në fillim.

Migrimi `20261205090000_integrate_own_hospital_membership_context` ka SHA-256 `567803fd609b1762412529193b04ba17ab26e7f8c0cc17047327b2a93010842e`. Të 19 checksum-et paraprake përputhen me regjistrin. Migrimi i 19-të ruan `069f01d97d0fcbd8c1f3987c56331ca7a2f7a5aec258ff80a6460766783cfa83`. [Regjistri i migrimeve](database-integration.md#regjistri-i-migrimit-p030301)

### Komandat dhe kodet e daljes

Komandat u ekzekutuan nga `backend/`, përveç TypeScript-it mobile, checksum-eve dhe Git. `$report`, `$artifact` dhe `$smoke` shënojnë dosjet ose skedarin e përkohshëm të provës.

| Verifikimi | Komanda | Dalja |
| --- | --- | ---: |
| Backend build | `npm.cmd run build` | 0 |
| Backend lint | `npm.cmd run lint` | 0 |
| Backend dhe mobile TypeScript | `node_modules/.bin/tsc.cmd --noEmit --incremental false` në secilën dosje | 0 për të dyja |
| Prisma validate | `npm.cmd run prisma:validate` | 0 |
| Prisma generate | `npm.cmd run prisma:generate` në `prebuild` | 0 |
| Unit | `node_modules/.bin/vitest.cmd run --reporter=dot --reporter=json --outputFile $report/unit.json` | 0 |
| HTTP E2E | `node_modules/.bin/vitest.cmd run --config ./vitest.config.e2e.ts --reporter=dot --reporter=json --outputFile $report/http.json` | 0 |
| PostgreSQL | `node_modules/.bin/vitest.cmd run --config ./vitest.config.db.ts --reporter=dot --reporter=json --outputFile $report/postgresql.json` | 0 |
| Manifesti | `node_modules/.bin/vitest.cmd run --config ./vitest.config.db.ts database-integration.db-spec.ts -t 'exact backend operation inventory' --reporter=dot` me `HOSPITALFLOW_WRITE_DB_MANIFEST=1` | 0 |
| Deploy i pastër, inkremental, i përsëritur | `node node_modules/prisma/build/index.js migrate deploy`, me konfigurimet e fixture-ve për fazat | 0 |
| Krahasimi Prisma | `node node_modules/prisma/build/index.js migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | 0 |
| Checksum-et | `Get-FileHash -Algorithm SHA256` dhe verifikimi i regjistrit | 0 |
| Artefakti production | `npm.cmd run prepare:runtime -- $artifact` | 0 |
| Instalimi production | `npm.cmd --prefix $artifact ci --omit=dev --offline --no-fund --loglevel=error` | 0 |
| Startup, HTTPS, autorizimi dhe gjendjet health | `node $smoke` | 0 |
| Audit i plotë | `npm.cmd audit --json --registry=https://registry.npmjs.org` | 0 |
| Audit production | `npm.cmd audit --omit=dev --json --registry=https://registry.npmjs.org` | 0 |
| Git | `git diff --check` dhe `git status --short --branch` | 0 për të dyja |

Të dy auditimet npm raportuan zero gjetje dhe ruajtën konfigurimin ekzistues me `minimatch@11.0.10`. Prova paraprake e katalogut zgjodhi me filtër një rast për gjenerimin e manifestit. Tetë rastet e tjera në atë ekzekutim të përqendruar u përfshinë në regresionin e plotë. Dështimi funksional i riprodhuar ishte mungesa e anëtarësisë së vlefshme në rezultatet e migrimit 19. Verifikimi i migrimit 20 kaloi me të njëjtën fixture dhe kontrollet ekzistuese të lejeve. Krahasuesi paraprak i inventarit trajtoi titujt si unikë. U korrigjua për të numëruar rastet e parametrizuara me titull të përbashkët dhe verifikoi të 669 rastet.

### Gjurmueshmëria e konsoliduar

| Kriteri | Statusi | Evidenca |
| --- | --- | --- |
| HC-01 · Zbulimi vetjak | PASS | I njëjti subjekt pa rol mori anëtarësinë e vet pas migrimit 20. Listimi, profili pa anëtarësi dhe mosdukja e anëtarësive të të tjerëve u provuan me runtime të kufizuar. |
| HC-02 · Konteksti spitalor | PASS | `200` për anëtarësinë aktive pa rol, kalimi mes spitaleve të autorizuara dhe refuzimi i header-it të paqartë ose spitalit të huaj. |
| HC-03 · Spitali aktiv | PASS | Gjendja `hospitals.status` verifikohet në SQL. Çaktivizimi e hoqi qasjen me të njëjtin token. |
| HC-04 · Anëtarësia aktive | PASS | `PENDING`, `SUSPENDED`, `REVOKED` dhe profili i çaktivizuar mbeten të papranueshëm. |
| HC-05 · Mohimi i kontekstit të huaj | PASS | Subjekti, profili dhe anëtarësia e dhënë nga klienti s’ndryshuan kontekstin e provuar. |
| HC-06 · Identiteti lokal i transaksionit | PASS | Guard real, identitet i verifikuar, `auth_subject()` dhe i njëjti klient Prisma deri te operacioni. |
| HC-07 · Riverifikimi në transaksion | PASS | Hyrja e njëjtë IAM u përdor në `READ COMMITTED` dhe në operacionin `REPEATABLE READ`. Spitali i ndryshëm në scope dha konflikt. |
| HC-08 · Izolimi i pool-it | PASS | PID i ripërdorur, identitet bosh dhe zero anëtarësi nga hyrja e re midis kërkesave. |
| HC-09 · Ndarja e principalëve | PASS | Rutinë e re vetëm për pronarin dhe runtime. Prova efektive e refuzimit për login-et e tjera dhe e ACL-së kundër `PUBLIC`. |
| HC-10 · Revokimi | PASS | Provat mbulojnë revokimin para përzgjedhjes dhe midis guard-it e operacionit, pritjen në `READ COMMITTED` dhe `40001` në snapshot të fiksuar. |
| HC-11 · Rollback dhe pastrimi | PASS | Commit dhe rollback ruajtën atomicitetin e të dhënave dhe auditit. Timeout-i dhe humbja e lidhjes ruajtën pastrimin. |
| HC-12 · Kontrata për RBAC dhe RLS | PASS | Anëtarësia mbulon përzgjedhjen. Operacionet pa leje mbeten të refuzuara dhe granti i Emergjencës mbetet i kufizuar te misioni. |

### Skedarët dhe dega

| Lloji | Shtigjet |
| --- | --- |
| Krijuar | `backend/prisma/migrations/20261205090000_integrate_own_hospital_membership_context/migration.sql` |
| Integrimi NestJS | `backend/src/modules/hospital-context/hospital-context.service.ts` |
| Testet unit dhe HTTP | `backend/src/modules/hospital-context/hospital-context.service.spec.ts`, `backend/test/hospital-context.e2e-spec.ts` |
| Fixture dhe provat e korrigjimit | `backend/test/database/postgres-fixture.ts`, `backend/test/database/hospital-context.db-spec.ts` |
| Testet e historikut, inventarit dhe Emergjencës | Suite-at `ambulance`, `appointment`, `care`, `cleaning`, `communication`, `coordination`, `database-integration`, `emergency`, `equipment`, `hospital`, `identity-sync`, `laboratory`, `nutrition`, `pharmacy`, `radiology`, `transport` dhe `workflow` te `backend/test/database/` |
| Dokumentimi | `AGENTS.md`, `backend/prisma/migrations/README.md`, ky dokument, `backend-database-contracts.md`, `database-operation-manifest.json`, `database-integration.md` dhe `overview.md` te `docs/architecture/` |

Dega e verifikuar është `feature/hospitalflow-one-architecture`. Statusi lokal përmban punën paraprake dhe skedarët e P03.03.01. Bazat testuese dhe artefakti production u krijuan në mjedise të përkohshme dhe të izoluara.


## INT-01 — Metadatat e spitalit të zgjedhur

`GET /hospitals/context/metadata` përdor të njëjtin guard dhe kontekst transaksional si `GET /hospitals/context`. `hospitalflow_iam.own_hospital_metadata(uuid)` kthen vetëm identifikuesin, emrin dhe zonën IANA të spitalit të zgjedhur, brenda anëtarësisë aktive. UTC dhe zona IANA përfaqësojnë vlera të ndryshme në kontratat e vizitave. `GET /identity/hospitals` dhe `GET /hospitals/context` ruajnë projeksionet ekzistuese me identifikues. [Kontrata INT-01](shared-contract-integration-int-01.md#kontratat-e-korrigjuara)
