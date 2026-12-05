# P03.06 — Integrimi dhe validimi përfundimtar i sigurisë

P03.06 integron dhe verifikon kufirin lokal nga autentikimi HTTP deri te operacioni SQL. Paketa forcon përgjigjet e mbrojtura ndaj ruajtjes në cache, kontrollon principalin e databazës në readiness dhe klasifikon rrugët përpara nisjes së listener-it. Kontratat e P03.01–P03.05.01 mbeten baza e autorizimit. Provat përdorin PostgreSQL 18 në loopback, llogari sintetike dhe ofrues sintetik HTTPS.

## Zinxhiri i zbatuar

1. `SupabaseAuthGuard` lexon vetëm header-in Bearer. `SupabaseTokenVerifier` kontrollon formatin, issuer-in, audiencën dhe kohën dhe kërkon vendimin e ofruesit për token-in. Përputh subjektin e kthyer me `sub` dhe ruan identitetin e pandryshueshëm në kërkesë. Përgjigjet e mbrojtura marrin `Cache-Control: no-store` para çdo mohimi.
2. `ApplicationProfileService` zgjidh profilin aktiv me `own_profile_status()`. `IdentitySyncService` përpunon vetëm komanda të nënshkruara të burimeve të lejuara përmes `apply_profile_sync_event` me principalin sync. Vendimi terminal, revizioni i burimit dhe deduplikimi vazhdojnë në databazë pas rinisjes.
3. `HospitalContextGuard` zgjedh spitalin nga `X-Hospital-Id` dhe kontrollon `own_active_hospital_memberships(uuid)`. Anëtarësia aktive mund të japë kontekst bosh nga lejet. `PermissionGuard` kompozon grupet `ALL` dhe `ANY` dhe kontrollon `has_hospital_permission(uuid,text)` për subjektin dhe spitalin aktual.
4. `HospitalContextService.execute` riverifikon kontekstin dhe lejet para callback-ut. `DatabaseService.runtimeTransactionAs` verifikon login-in runtime, RLS-në efektive në IAM dhe mënyrën e shkrueshme dhe vendos `hospitalflow.auth_user_id` vetëm në transaksion. `useHospitalTransaction` jep klientin e njëjtë dhe spitalin e riverifikuar deri te adapteri.
5. Adapteri zgjedh query-n ose funksionin SQL dhe lidh parametrat. PostgreSQL autorizon burimin, prindin, marrëdhënien, lifecycle-in dhe grant-in e posaçëm kur zbatohet. Për mutacionet e provuara, versioni, auditi, outbox-i dhe rezultati idempotent rrjedhin nga operacioni ekzistues atomik.
6. Përgjigjja projekton fushat e miratuara. Gabimet e klasifikuara kthejnë kode të sigurta. Commit, rollback dhe dështimet pasuese pastrojnë identitetin lokal të lidhjes.

[Autentikimi](authentication.md) · [Identiteti](identity-synchronization.md) · [Konteksti spitalor](hospital-transaction-context.md) · [RBAC](rbac-permission-guards.md) · [Adapterët dhe RLS](contextual-authorization-rls.md)

## Inventari i rrugëve NestJS

Këto janë deklarimet e zbuluara nga `AppModule` i prodhimit. `inspectHttpRouteAuthorization` inspekton grafikun e kontrollorëve me DiscoveryService dhe metadatat e metodës dhe rrugës. Klasifikuesi është i përbashkët me `PermissionGuard`. Kur një metodë nuk deklaron kërkesat e operacionit ose bie jashtë kufirit të nevojshëm të spitalit, kontrolli e ndal nisjen. Familjet me leje funksionale dhe burime kontekstuale provohen në kontrollorët e montuar nga testet. Inventari numëron deklarimet NestJS dhe jo metodat ndihmëse që mund të trajtojë adapteri HTTP për to. [DiscoveryService](https://docs.nestjs.com/fundamentals/discovery-service) · [Cikli i kërkesës në NestJS](https://docs.nestjs.com/faq/request-lifecycle) · [Prova e inventarit](../../backend/test/security-routes.e2e-spec.ts)

| Metoda | Rruga | Kufiri | Kontrollori |
| --- | --- | --- | --- |
| GET | `/` | Publike e deklaruar | `AppController.getHello` |
| GET | `/auth/me` | Identitet i autentikuar | `AuthController.getMe` |
| GET | `/health` | Liveness publike | `HealthController.getHealth` |
| GET | `/health/ready` | Readiness publike | `HealthController.getReadiness` |
| GET | `/hospitals/context` | Kontekst minimal i anëtarësisë së zgjedhur | `HospitalContextController.current` |
| GET | `/hospitals/permissions` | Aftësitë vetjake të spitalit | `HospitalPermissionsController.own` |
| GET | `/identity/hospitals` | Anëtarësitë aktive vetjake | `OwnHospitalMembershipsController.discover` |
| GET | `/identity/profile` | Profili aktiv vetjak | `ApplicationProfileController.getOwnProfile` |

Për ta riprodhuar inventarin, ekzekuto suitën `test/security-routes.e2e-spec.ts` me konfigurimin HTTP E2E. Prova printon deklarimet e zbuluara dhe kontrollon përputhjen e tyre. Rastet e tjera verifikojnë metodën pa deklaratë, alias-et me `ALL` dhe `ANY` dhe kërkesën e spitalit për rrugët funksionale. Rendi i guard-eve provohet nga kërkesat që ndalen te autentikimi, profili, anëtarësia ose leja përpara se të hyjnë në operacion.

## Adapterët e provuar

| Adapteri | Autorizimi dhe projeksioni | Prova PostgreSQL me NestJS |
| --- | --- | --- |
| `CareContextService.readPatient` | `own_verified_patient_context` vërteton lidhjen personale të verifikuar dhe kthen UUID-në. | `patient-self-access.db-spec.ts` provon identitetin e dyfishtë, spitalin dhe revokimin me të njëjtin token. |
| `CareContextService.readEncounter` | `encounters` dhe `can_care` lidhin prindin pacient, episodin dhe caktimin. | `care.db-spec.ts` dhe `patient-self-access.db-spec.ts` provojnë caktimin, prindin e gabuar dhe ndarjen nga vetëqasja. |
| `CareContextService.readDepartmentAssignments` | RLS në `staff_department_assignments` lidh personelin aktual dhe departamentin. | `care.db-spec.ts` provon departamentin, repartin dhe personelin aktiv. |
| `WorkflowContextService.readTask` | `tasks` nën RLS, e lidhur me kërkesën e saktë. | `workflow.db-spec.ts` provon detyrën e caktuar dhe kërkesën ose punëtorin tjetër. |
| `WorkflowContextService.readAssignment` | `task_assignments` nën RLS, e lidhur me detyrën dhe kërkesën. | `workflow.db-spec.ts` provon mohimin për caktim në detyrë tjetër. |
| `WorkflowContextService.startTask` | `advance_task` me veprimin fiks START, version dhe çelës të deduplikimit. | `workflow.db-spec.ts` provon kufijtë e bashkuar, konkurrencën, revokimin dhe efektet atomike. |
| `DomainProjectionService.readCleaningQueue` | `task_queue` kthen vetëm detyrat operative të caktuara dhe një faqe të kufizuar. | `cleaning.db-spec.ts` provon departamentin dhe ndarjen nga ndryshimi gjenerik Workflow. |
| `DomainProjectionService.readLaboratoryOrder` | `read_order` kontrollon porosinë dhe kontekstin e lejuar. | `laboratory.db-spec.ts` provon lidhjen me porosinë. |
| `DomainProjectionService.readLaboratoryReleases` | `read_released` kthen metadata të publikimeve të lejuara. | `laboratory.db-spec.ts` provon filtrimin para publikimit dhe mohimin e aktorit të palidhur. |
| `DomainProjectionService.readEmergencyHandover` | `prehospital_projection` kontrollon grantin, misionin, destinacionin dhe aktorin pritës. | `emergency.db-spec.ts` provon grantin aktual, misionin tjetër, revokimin dhe ndarjen nga identiteti vetjak. |
| `CommunicationContextService.readNotification` | `read_notification` kontrollon marrësin dhe burimin aktual. | `communication.db-spec.ts` provon pronësinë dhe revokimin. |
| `CommunicationContextService.readThread` | `read_thread` kontrollon pjesëmarrjen dhe marrëdhënien e burimit. | `communication.db-spec.ts` provon heqjen e pjesëmarrësit. |
| `CommunicationContextService.readOperationalAudit` | `read_audit` kërkon lejen dhe delegimin operacional. | `communication.db-spec.ts` provon përjashtimin e kërkesës klinike dhe spitalit tjetër. |

Transport, Equipment dhe Nutrition ruajnë projeksionet, filtrat dhe kufijtë e lejeve të provave në SQL. Modeli i P03.06 mban shprehimisht këtë evidencë në shtresën përkatëse të databazës. [Transport](internal-patient-transport.md) · [Equipment](equipment-and-maintenance.md) · [Nutrition](nutrition-services.md)

## Korrigjimet e verifikuara

| Sjellja e vëzhguar në bazë | Shkaku | Korrigjimi dhe prova |
| --- | --- | --- |
| HTTP 401 nga guard-i nuk kishte `Cache-Control: no-store`. | Header-at e kontrollerit nuk mbulonin përgjigjen e autentikimit para kontrollerit. | Guard-i vendos header-in përpara verifikimit. Rastet HTTP kontrollojnë 401 dhe 503, ndërsa prova e integruar mbulon mohimin pas profilit, anëtarësisë, lejes dhe burimit. |
| `/health/ready` ktheu 200 kur lidhja sintetike përdorte pronarin e migrimeve. | `SELECT 1` verifikonte vetëm arritshmërinë e databazës. | Readiness dhe transaksioni i mbrojtur përdorin të njëjtin predikat për login-in runtime, rolet, RLS në IAM dhe shkrueshmërinë. Prova me dy principalë kërkon 200 me runtime dhe 503 me konfigurimin e gabuar, ndërsa liveness mbetet 200. |

Klasifikimi i rrugëve në nisje është një kontroll shtesë i konfigurimit. Guard-i vazhdon ta zbatojë kontratën në çdo kërkesë. [Rregulli HTTP për no-store](https://www.rfc-editor.org/rfc/rfc9111.html#name-no-store) · [RLS në PostgreSQL 18](https://www.postgresql.org/docs/18/ddl-rowsecurity.html)

## Revokimi, konkurrenca dhe rikuperimi

- Provat e reja Workflow çaktivizojnë profilin, revokojnë anëtarësinë ose heqin rolin pasi guard-et kanë lejuar kërkesën. Transaksioni e ndal START. Statusi i detyrës, caktimi, ngjarjet Workflow, outbox-i dhe regjistri i deduplikimit mbeten në gjendjen para kërkesës së refuzuar.
- Provat e kontekstit dhe RBAC kontrollojnë rendet e kyçjes, ndryshimin e grantit dhe revokimet e komituara. Prova e vetëqasjes së pacientit vëzhgon pritjen te `pg_blocking_pids()` dhe `40001` në `REPEATABLE READ` dhe `SERIALIZABLE`. Heqja e ekipit Care, departamentit, caktimit Workflow, pjesëmarrësit të thread-it dhe grantit të Emergjencës ka edhe prova të vlerësimit aktual të adapterit.
- Ripërdorimi fizik dhe PID-i i ri pas humbjes së lidhjes provohen në `hospital-context.db-spec.ts`. Regresioni mbulon commit, rollback, përjashtime, timeout, anulim statement-i, humbje dhe zëvendësim lidhjeje. `auth_subject()` kthehet bosh para se lidhja e ripërdorur të marrë identitetin vijues.
- Dy kërkesa të përputhura Workflow për START mbajnë një ndryshim, një ngjarje, një outbox dhe një regjistrim idempotence. Payload-i konfliktues merr 409. Riprovimi me rol ose anëtarësi të revokuar mohohet. Provat e sync mbulojnë eventin e nënshkruar pas rinisjes dhe kthimin e lifecycle-it, profilit, eventit dhe auditit kur commit dështon.
- Kontrolli i vërtetë PostgreSQL mbulon garat e provuara në secilën suitë. `40P01` verifikohet në mapping-un HTTP të gabimit. Çdo operacion i ardhshëm kërkon provën e vet për kombinimet e kyçjeve dhe revokimit.

[Izolimi dhe kyçjet PostgreSQL 18](https://www.postgresql.org/docs/18/transaction-iso.html) · [Provat Workflow](../../backend/test/database/workflow.db-spec.ts) · [Provat e kontekstit](../../backend/test/database/hospital-context.db-spec.ts)

## Ndarja e të dhënave dhe principalëve

Runtime merr grantet e 408 rutinave të instaluara, sync merr 5 dhe worker merr 9. Kontrollet verifikojnë rolet, anëtarësitë, atributet e login-it, grantet e `PUBLIC`, tabelat dhe 261 politikat RLS. Rutinat e teknike dhe privilegjet e owner-it mbeten jashtë kërkesave të zakonshme. Leximet direkte të provuara nën runtime mbajnë filtrat RLS. Mutacionet e Workflow dhe Care ruajnë kontratat autoritative të SQL. Emergjenca ruan anëtarësinë e zakonshme në spitalin pritës dhe grantin e kufizuar te misioni.

Përgjigjet 400, 401, 403, 404, 409 dhe 503 kontrollohen për formatin e sigurt. Identiteti, profili, zbulimi vetjak dhe aftësitë projektojnë vetëm kontratat e miratuara. `404` ka të njëjtën përgjigje për mungesë ose kontekst të papranueshëm në operacionet e provuara. Asnjë çelës, token, credential databaze, gabim SQL apo stack trace nuk bën pjesë në projeksionet e verifikuara. [Gabimet e kontekstit](../../backend/src/modules/hospital-context/hospital-context-errors.ts) · [Katalogu](database-operation-manifest.json)

## Matrica e konsoliduar AUTH, ID, HC, RBAC dhe CTX

Këto janë 68 kriteret inxhinierike të paketave paraprake. Tabela përdor kriteret e përditësuara të lifecycle-it dhe të anëtarësisë. Rastet e modelit MVP mbajnë fushëveprimin e dokumentuar. Kufizimet e përbashkëta të provave lokale janë më poshtë. [Modeli i projektit](../../MODELI.md)

### AUTH

| Kriteri | Burimi | Zbatimi dhe kontrata | Evidenca | Statusi |
| --- | --- | --- | --- | --- |
| AUTH-01 Token i pranuar dhe subjekt i verifikuar | P03.01 | `SupabaseTokenVerifier.verify` dhe `getUser` përputhin `sub`. | `auth.e2e-spec.ts` dhe smoke HTTPS. | PASS |
| AUTH-02 Bearer i vetëm dhe i vlefshëm | P03.01 | `bearerToken` kontrollon header-in, kufirin dhe dublikatat. | `access-token.spec.ts` dhe dy header-a realë në `auth.e2e-spec.ts`. | PASS |
| AUTH-03 Kredencial i pavlefshëm | P03.01 | Kontrolli lokal i algoritmit dhe subjektit dhe vendimi i ofruesit. | `access-token.spec.ts` dhe nënshkrimet sintetike të refuzuara në `auth.e2e-spec.ts`. | PASS |
| AUTH-04 Afati kohor | P03.01 | `accessTokenClaims` dhe `ensureUnexpired` zbatojnë `exp` dhe `nbf`. | `auth.e2e-spec.ts` dhe skadimi midis kërkesës dhe përgjigjes në `supabase-auth.guard.spec.ts`. | PASS |
| AUTH-05 Issuer-i dhe audienca | P03.01 | Konfigurimi fikson issuer-in dhe audiencën `authenticated`. | Issuer dhe audience të pavlefshme në `auth.e2e-spec.ts` dhe shkalla e mohimit në `workflow.db-spec.ts`. | PASS |
| AUTH-06 Identitet i pandryshueshëm | P03.01 | Objekti i ngrirë dhe `WeakMap` për kërkesën. | `supabase-auth.guard.spec.ts` dhe kërkesat paralele në `auth.e2e-spec.ts`. | PASS |
| AUTH-07 Guard para kontrollorit | P03.01 | `SupabaseAuthGuard` ekzekutohet i pari nga guard-et globale. | Numëruesi i kontrollorit në `auth.e2e-spec.ts` dhe hyrjet Workflow të refuzuara. | PASS |
| AUTH-08 Rrugët publike | P03.01 | `Public` dhe kontratat eksplicite të `/` dhe health. | `security-routes.e2e-spec.ts` dhe smoke me provider të padisponueshëm. | PASS |
| AUTH-09 Timeout dhe dështim i ofruesit | P03.01 | `AbortSignal.timeout` dhe `verificationUnavailable`. | `auth.e2e-spec.ts` provon timeout, ridrejtim dhe dështime. Smoke përdor HTTPS sintetik. | PASS |
| AUTH-10 Përgjigje të sigurta dhe të pakta | P03.01 | `auth-errors` dhe `no-store` në guard. | 401 dhe 503 pa diagnostikë te `auth.e2e-spec.ts`. | PASS |
| AUTH-11 Kontratat ekzistuese HTTP | P03.01 | `AuthController.getMe` jep vetëm `id` dhe `email`. `HealthController` ruan kontratën e statusit. | `auth.e2e-spec.ts`, `app.e2e-spec.ts` dhe smoke. | PASS |
| AUTH-12 Subjekti UUID dhe ndarja teknike | P03.01 | `runtimeTransactionAs` pranon identitet verifikuar dhe login runtime. | `hospital-context.db-spec.ts`, `authorization.db-spec.ts` dhe katalogu i instaluar. | PASS |

### ID

| Kriteri | Burimi | Zbatimi dhe kontrata | Evidenca | Statusi |
| --- | --- | --- | --- | --- |
| ID-01 Subjekti i aplikacionit | P03.02 / P03.02.01 | `own_profile_status()` lidhet me `auth_subject()` në transaksion. | `identity-profile.e2e-spec.ts` dhe `identity-sync.db-spec.ts`. | PASS |
| ID-02 Provisioning i autorizuar | P03.02 / P03.02.01 | `IdentitySyncService` verifikon komandën dhe subjektin. `apply_profile_sync_event` ruan UUID të brendshme. | Provisioning i nënshkruar me SDK në `identity-sync.db-spec.ts`. | PASS |
| ID-03 Përditësim vetëm i emrit | P03.02 / P03.02.01 | Eventi i autorizuar me revizion përditëson emrin e lejuar. | `identity-sync.service.spec.ts` dhe renditje në `identity-sync.db-spec.ts`. | PASS |
| ID-04 Provisioning konkurent | P03.02 / P03.02.01 | Kontrata IAM serializon vendimin për subjektin. | Dy krijime paralele në `identity-sync.db-spec.ts` ruajnë një profil. | PASS |
| ID-05 Burimi i besuar | P03.02 / P03.02.01 | Nënshkrimi i komandës dhe përputhja e subjektit kontrollohen para ndryshimit. | Nënshkruesi dhe subjekti i papranueshëm në `identity-sync.db-spec.ts`. | PASS |
| ID-06 Çaktivizim i qëndrueshëm | P03.02 / P03.02.01 | Lifecycle-i terminal dhe rreshti i profilit ndryshojnë atomikisht. | Çaktivizimi para e pas provisioning në `identity-sync.db-spec.ts` dhe Workflow. | PASS |
| ID-07 Deduplikim i qëndrueshëm | P03.02 / P03.02.01 | `apply_profile_sync_event` lidh eventin me përmbajtjen e miratuar dhe rezultatin. | Replay pas rinisjes dhe payload konfliktues në `identity-sync.db-spec.ts`. | PASS |
| ID-08 Revizion dhe renditje | P03.02 / P03.02.01 | Lifecycle-i mban revizionet sipas burimit. | Revizioni i vjetër dhe të dy rendet e garës në `identity-sync.db-spec.ts`. | PASS |
| ID-09 Gjendje terminale | P03.02 / P03.02.01 | Krijimi i vonuar dhe ndryshimi pas çaktivizimit respektojnë lifecycle-in. | Provat e mbrojtjes terminale në `identity-sync.db-spec.ts`. | PASS |
| ID-10 Projeksioni i profilit aktiv | P03.02 / P03.02.01 | `own_profile_status` dallon gjendjet pa përmbajtje të profilit joaktiv. | `identity-profile.e2e-spec.ts` dhe SDK/SQL real në `identity-sync.db-spec.ts`. | PASS |
| ID-11 Audit dhe rollback | P03.02 / P03.02.01 | Eventi, profili, lifecycle-i dhe auditi komitohen së bashku. | Dështim në commit dhe riprovim në `identity-sync.db-spec.ts`. | PASS |
| ID-12 Principali i sinkronizimit | P03.02 / P03.02.01 | `hospitalflow_identity_sync` ka pesë rutina të posaçme. | Provat e katalogut, login-eve teknike dhe pool-it në `identity-sync.db-spec.ts`. | PASS |

### HC

| Kriteri | Burimi | Zbatimi dhe kontrata | Evidenca | Statusi |
| --- | --- | --- | --- | --- |
| HC-01 Zbulimi vetjak | P03.03 / P03.03.01 | `own_active_hospital_memberships(NULL)` kthen anëtarësitë aktive, përfshirë ato pa rol. | Prova 19→20 dhe zbulimi HTTP në `hospital-context.db-spec.ts`. | PASS |
| HC-02 Përzgjedhja e spitalit | P03.03 / P03.03.01 | `X-Hospital-Id` unik dhe `own_active_hospital_memberships(uuid)`. | Ndërrimi A–B dhe mohimi i spitalit të huaj në `hospital-context.db-spec.ts`. | PASS |
| HC-03 Spitali aktiv | P03.03 / P03.03.01 | Kontrata IAM filtron `hospitals.status`. | Çaktivizimi i spitalit me token ekzistues në `hospital-context.db-spec.ts`. | PASS |
| HC-04 Anëtarësia aktive | P03.03 / P03.03.01 | IAM verifikon anëtarësinë, profilin dhe lifecycle-in. | `PENDING`, `SUSPENDED`, `REVOKED` në `hospital-context.db-spec.ts` dhe Workflow. | PASS |
| HC-05 Izolimi i zgjedhjes | P03.03 / P03.03.01 | Vetëm subjekti nga guard-i dhe spitali i kërkuar hyjnë te funksioni IAM. | Subjekt, profil dhe ID anëtarësie të pretenduara në `hospital-context.db-spec.ts`. | PASS |
| HC-06 Subjekti lokal në transaksion | P03.03 / P03.03.01 | `runtimeTransactionAs` vendos GUC-in lokal. | `auth_subject()` dhe klienti i njëjtë në `hospital-context.db-spec.ts`. | PASS |
| HC-07 Konteksti i riverifikuar | P03.03 / P03.03.01 | `HospitalContextService.execute` krahason profilin, anëtarësinë dhe kufirin e klientit të transaksionit. | Scope i skaduar, spital tjetër dhe revokim pas guard-it në `hospital-context.db-spec.ts`. | PASS |
| HC-08 Pastrimi në pool | P03.03 / P03.03.01 | Transaksioni mbyll subjektin lokal dhe scope-in. | PID i ripërdorur për subjekte të ndryshme në `hospital-context.db-spec.ts`. | PASS |
| HC-09 Principali i kufizuar | P03.03 / P03.03.01 | Runtime verifikohet para bindimit të subjektit. RLS mbetet efektiv. | Login-et alternative, atributet dhe grantet në `hospital-context.db-spec.ts`. | PASS |
| HC-10 Revokimi | P03.03 / P03.03.01 | Kyçjet IAM dhe riverifikimi vendosin rendin e operacionit. | Revokimi midis guard-it dhe shkrimit, pritja dhe `40001` në `hospital-context.db-spec.ts`. | PASS |
| HC-11 Rollback dhe rikuperimi | P03.03 / P03.03.01 | Kufiri i transaksionit dhe pool-i mbrojnë efektet dhe identitetin. | Rollback, timeout dhe zëvendësim lidhjeje në `hospital-context.db-spec.ts`. | PASS |
| HC-12 Handoff për leje dhe burime | P03.03 / P03.03.01 | Konteksti i anëtarësisë mbështet autorizimin e veçantë të operacionit te RLS dhe rutinat SQL. | Roli bosh dhe konteksti i kufizuar në `authorization.db-spec.ts` dhe Emergjencë. | PASS |

### RBAC

| Kriteri | Burimi | Zbatimi dhe kontrata | Evidenca | Statusi |
| --- | --- | --- | --- | --- |
| RBAC-01 Lejet efektive | P03.04 | `has_hospital_permission(uuid,text)` kontrollon lejen dhe spitalin. | `authorization.db-spec.ts` verifikon hartëzimin real. | PASS |
| RBAC-02 Leja para operacionit | P03.04 | `PermissionGuard` dhe `AuthorizationService` ndalojnë përpara callback-ut. | `authorization.e2e-spec.ts` dhe `workflow.db-spec.ts`. | PASS |
| RBAC-03 Bashkimi i roleve | P03.04 | SQL projekton lejet efektive dhe `AuthorizationService` deduplikon kodet. | Dy role aktive në `authorization.db-spec.ts`. | PASS |
| RBAC-04 ALL i deklaruar | P03.04 | `RequireAllPermissions` kërkon të gjitha lejet e grupit. | Leja e munguar dhe kushti i klasës në `authorization.e2e-spec.ts`. | PASS |
| RBAC-05 ANY i deklaruar | P03.04 | `RequireAnyPermission` kërkon së paku një leje të vlefshme. | Rastet pozitive dhe negative në `authorization.e2e-spec.ts`. | PASS |
| RBAC-06 Kodi i njohur | P03.04 | `PermissionCode`, validimi runtime dhe manifesti fiksojnë lejet. | Kodi i panjohur në `authorization.db-spec.ts` dhe kontrolli i katalogut të gjeneruar. | PASS |
| RBAC-07 Pretendimet e klientit | P03.04 | Roli dhe leja dalin nga IAM aktual. | JWT sintetik, header-at, trupi dhe metadata e provider-it në `authorization.e2e-spec.ts` dhe Workflow. | PASS |
| RBAC-08 Leje të ndara sipas spitalit | P03.04 | Leja lidhet me anëtarësinë e zgjedhur. | Role të ndryshme, role bosh dhe kërkesa paralele në `authorization.db-spec.ts`. | PASS |
| RBAC-09 Revokimi i grantit | P03.04 | SQL dhe transaksioni rivlerësojnë rolin dhe hartëzimin. | Revokimi pas guard-it dhe riprovimi në `authorization.db-spec.ts` dhe Workflow. | PASS |
| RBAC-10 Riverifikimi i operacionit | P03.04 | Guard-i lidh kontrollin dhe ekzekutuesi e përsërit me klientin e operacionit. | Kyçjet, scope-i dhe `40001` në `authorization.db-spec.ts`. | PASS |
| RBAC-11 Ndarja e privilegjeve | P03.04 | Katalogu dallon rolet klinike, administrative, platformë dhe principalët teknikë. | Mbrojtja e Care dhe katalogu runtime/sync/worker në `authorization.db-spec.ts`. | PASS |
| RBAC-12 Projeksioni i aftësive vetjake | P03.04 | `/hospitals/permissions` jep kodet për anëtarësinë e verifikuar. | Listë bosh pa role dhe `no-store` në `authorization.e2e-spec.ts`. | PASS |
| RBAC-13 Kontrata e metodës | P03.04 | Klasifikuesi i përbashkët kërkon metadata valide para nisjes dhe gjatë kërkesës. | `security-routes.e2e-spec.ts` dhe metadatat e kundërta në `authorization.e2e-spec.ts`. | PASS |
| RBAC-14 RLS dhe autorizimi i burimit | P03.04 | Care, Workflow dhe Emergjenca përdorin portat e tyre SQL. | Rreshtat e palidhur dhe grantet e kufizuara në `authorization.db-spec.ts` dhe `emergency.db-spec.ts`. | PASS |

### CTX

| Kriteri | Burimi | Zbatimi dhe kontrata | Evidenca | Statusi |
| --- | --- | --- | --- | --- |
| CTX-01 Konteksti i burimit | P03.05 / P03.05.01 | Adapteri merr scope-in dhe spitalin nga transaksioni runtime. | `contextual-operation.service.spec.ts` dhe klienti i njëjtë në `hospital-context.db-spec.ts`. | PASS |
| CTX-02 Vetëqasja e pacientit | P03.05 / P03.05.01 | `own_verified_patient_context(uuid,uuid)` vërteton lidhjen e verifikuar. | I njëjti subjekt pacient dhe mjek në `patient-self-access.db-spec.ts`. | PASS |
| CTX-03 Episodi dhe Care | P03.05 / P03.05.01 | `encounters` nën RLS dhe `can_care` kërkojnë prindin dhe caktimin. | `care.db-spec.ts` provon mjekun, infermierin dhe heqjen e caktimit. | PASS |
| CTX-04 Personeli dhe departamenti | P03.05 / P03.05.01 | `current_staff` dhe `staff_department_assignments` kufizojnë caktimin. | Departamenti, reparti, revokimi dhe personeli joaktiv në `care.db-spec.ts`. | PASS |
| CTX-05 Caktimi Workflow | P03.05 / P03.05.01 | `tasks`, `task_assignments` dhe `advance_task` verifikojnë caktimin. | Punëtori i caktuar dhe i pacaktuar në `workflow.db-spec.ts`. | PASS |
| CTX-06 Integriteti prind–burim | P03.05 / P03.05.01 | Adapterët lidhin ID-të e kërkesës, detyrës dhe pacientit me spitalin. | Zëvendësime të vlefshme sintaksisht në `patient-self-access.db-spec.ts` dhe `workflow.db-spec.ts`. | PASS |
| CTX-07 Izolimi ndërspitalor | P03.05 / P03.05.01 | Scope dhe SQL lidhin tenant-in e zgjedhur me burimin. | `hospital-context.db-spec.ts`, `authorization.db-spec.ts` dhe Workflow. | PASS |
| CTX-08 Ndarja e Emergjencës | P03.05 / P03.05.01 | `prehospital_projection` kufizon misionin dhe grantin në spitalin pritës. | Aktori, destinacioni, revokimi dhe vetëqasja e pavarur në `emergency.db-spec.ts`. | PASS |
| CTX-09 Thirrja e kufizuar SQL | P03.05 / P03.05.01 | Adapteri përdor rutinë fikse, argumente të lidhura dhe runtime. | Katalogu `database-integration.db-spec.ts` dhe thirrjet reale të adapterëve. | PASS |
| CTX-10 Leximi nën RLS | P03.05 / P03.05.01 | Care dhe Workflow marrin vetëm rreshtat e autorizuar. | Rreshta të filtruar dhe 404 e njëjtë në Care, Workflow dhe `contextual-access.e2e-spec.ts`. | PASS |
| CTX-11 Shkrimi i autorizuar | P03.05 / P03.05.01 | START përdor `advance_task` dhe versionin. RLS e ACL kufizojnë shkrimet direkte. | Provat e START dhe RLS në `workflow.db-spec.ts`. | PASS |
| CTX-12 Riverifikimi i marrëdhënies | P03.05 / P03.05.01 | Leja dhe lidhjet verifikohen brenda operacionit. | Heqja e Care ose e rolit pas guard-it në `care.db-spec.ts` dhe `workflow.db-spec.ts`. | PASS |
| CTX-13 Revokimi i burimit | P03.05 / P03.05.01 | Operacioni pas ndryshimit të komituar kërkon lidhjen aktuale. | `patient-self-access`, `care`, `workflow`, `emergency` dhe `communication` në suitën PostgreSQL. | PASS |
| CTX-14 Projeksioni i kufizuar | P03.05 / P03.05.01 | Radhët, episodet, publikimet, inbox-i dhe auditi kthejnë fushat e përzgjedhura. | Provat HTTP të adapterëve në `cleaning`, `laboratory`, `emergency` dhe `communication`. | PASS |
| CTX-15 Ndarja klinike dhe operative | P03.05 / P03.05.01 | Rutina operative dhe autorizimi klinik verifikojnë kontekste të veçanta. | `cleaning`, `laboratory`, `transport`, `equipment` dhe `nutrition` në PostgreSQL. | PASS |
| CTX-16 Kufiri i Workflow gjenerik | P03.05 / P03.05.01 | Kërkesat e menaxhuara përdorin tranzicionet e domenit përkatës. | Mohimi i START gjenerik mbi një detyrë pastrimi në `cleaning.db-spec.ts`. | PASS |
| CTX-17 Deklarata e operacionit | P03.05 / P03.05.01 | Lejet fikse të adapterit dhe metadata e metodës zbatohen bashkë. | `security-routes.e2e-spec.ts`, Workflow dhe mungesa e probe-ve në artefakt. | PASS |
| CTX-18 Kontrata e shërbimit | P03.05 / P03.05.01 | `ContextualAccessModule` eksporton adapterët dhe ekzekutuesin. | 13 metoda të provuara dhe kontrata për P04–P15. | PASS |

## Matrica e integruar SEC-01 deri SEC-20

SEC-01–SEC-20 janë kriteret teknike të P03.06. Një provë mund të japë evidencë për disa kritere dhe një kriter mund të kërkojë disa prova. Rezultatet vlejnë për fushëveprimin lokal sintetik.

| Kriteri | Burimi | Zbatimi dhe kontrata | Evidenca | Statusi |
| --- | --- | --- | --- | --- |
| SEC-01 Kufiri i autentikimit | P03.06 | Guard-i global vërteton token-in para profilit dhe tenant-it. | `auth.e2e-spec.ts`, Workflow me HTTPS dhe smoke. | PASS |
| SEC-02 Lifecycle-i i identitetit | P03.06 | `own_profile_status` dhe `apply_profile_sync_event` zbatojnë profilin dhe gjendjen terminale. | `identity-sync.db-spec.ts` dhe Workflow pas çaktivizimit. | PASS |
| SEC-03 Izolimi i kontekstit | P03.06 | Spitali zgjidhet përmes anëtarësisë aktive IAM. | `hospital-context.db-spec.ts` dhe shkalla HTTP Workflow. | PASS |
| SEC-04 Lejet efektive | P03.06 | IAM verifikon `PermissionCode`, kompozimin dhe grantet aktive. | `authorization.db-spec.ts`, `authorization.e2e-spec.ts` dhe Workflow. | PASS |
| SEC-05 Autorizimi sipas burimit | P03.06 | RLS dhe funksionet e domenit verifikojnë marrëdhënien në transaksion. | 13 adapterët në tabelën e provave. | PASS |
| SEC-06 Identitet vetjak dhe profesional | P03.06 | Vetëqasja dhe episodi Care kanë porta SQL të ndara. | `patient-self-access.db-spec.ts` me të njëjtin token. | PASS |
| SEC-07 Izolimi ndërspitalor | P03.06 | Konteksti i zakonshëm dhe burimi lidhen me tenant-in. | Kërkesat paralele dhe zëvendësimi i tenant-it në provat e kontekstit, RBAC dhe Workflow. | PASS |
| SEC-08 Granti i Emergjencës | P03.06 | Rutinat pritëse kufizojnë misionin, destinacionin, aktorin dhe projeksionin. | `emergency.db-spec.ts` provon grantin, revokimin dhe zëvendësimin e destinacionit. | PASS |
| SEC-09 Kufiri horizontal | P03.06 | ID-të dhe lidhjet prind–fëmijë vlerësohen në kontekstin e aktorit. | Mohimet në Care, Workflow, Laboratory, Emergency dhe Communication. | PASS |
| SEC-10 Kufiri vertikal | P03.06 | IAM refuzon lejet e pretenduara dhe ndan login-et teknike. | Metadata sintetike, roli bosh, PATIENT pa leje administrimi në `organization.db-spec.ts` dhe ACL-të SQL në RBAC. | PASS |
| SEC-11 Revokimi | P03.06 | Transaksioni e riverifikon marrëdhënien dhe lejen para veprimit. | Profile, anëtarësi dhe role të revokuara pas guard-it në Workflow plus CTX-13. | PASS |
| SEC-12 Konkurrenca | P03.06 | Rendi i kyçjeve, snapshot-i dhe konfliktet menaxhohen nga kontratat PostgreSQL. | `authorization`, `hospital-context`, `patient-self-access`, `communication` dhe `emergency` në PostgreSQL. `40P01` provohet në mapping HTTP. | PASS |
| SEC-13 Izolimi i pool-it | P03.06 | Subjekti është lokal për transaksionin. PID-i i ripërdorur ose i ri merret i pastër. | `hospital-context.db-spec.ts` dhe `patient-self-access.db-spec.ts`. | PASS |
| SEC-14 Atomiciteti | P03.06 | Veprimi Workflow dhe lifecycle-i IAM komitojnë së bashku me efektet e tyre. | Audit, outbox, deduplikim dhe rollback në `workflow.db-spec.ts` dhe `identity-sync.db-spec.ts`. | PASS |
| SEC-15 Deduplikimi dhe replay | P03.06 | Çelësi i riprovimit respekton përmbajtjen, versionin dhe autorizimin aktual. | POST paralel, payload konfliktues dhe replay pas revokimit në Workflow/RBAC. Evente të nënshkruara në sync. | PASS |
| SEC-16 Kontrata e rrugëve | P03.06 | Klasifikuesi i nisjes dhe guard-i zbatojnë të njëjtat metadata. | Tetë rrugët reale dhe rastet e refuzuara në `security-routes.e2e-spec.ts`. | PASS |
| SEC-17 Principalët dhe RLS | P03.06 | Atributet dhe grantet SQL kufizojnë runtime, sync, worker dhe owner. | `database-integration`, `authorization`, `identity-sync` dhe readiness me principal të gabuar. | PASS |
| SEC-18 Minimizimi dhe siguria e gabimeve | P03.06 | Adapterët projektojnë fushat e lejuara. Guard-i vendos `no-store`. | 401/503 në `auth.e2e-spec.ts`, statuset Workflow, konfliktet e sigurta dhe projeksionet e domeneve. | PASS |
| SEC-19 Artefakti i prodhimit | P03.06 | Build-i përdor varësitë runtime dhe inspekton kontratat në nisje. | Smoke në loopback me PostgreSQL 18, HTTPS sintetik, health, readiness dhe 404 për probe/rrugët teknike. | PASS |
| SEC-20 Regresioni dhe handoff | P03.06 | Inventari stabil i testeve, katalogu, hash-et dhe kontrata për shërbimet pasuese. | Raporti përfundimtar dhe `backend-security-contracts.md`. | PASS |

## Kufijtë e provave dhe kërkesat e shtyra

Provat PostgreSQL përdorën burime dhe identitete sintetike. Garat u provuan për operacionet e emërtuara në suitë. Për shembull, kyçja e anëtarësisë dhe e lidhjes së pacientit, snapshot-i i vjetër dhe revokimi para START kanë skenarët përkatës. Mohimet pas ndryshimit të departamentit, ekipit, pjesëmarrësit ose grantit vërtetojnë riverifikimin e gjendjes në operacionet e provuara. Çdo skenar i ri konkurrues varet nga SQL dhe kyçjet e domenit të tij. Provat e Transport, Maintenance dhe Nutrition në këtë fazë janë në kufirin SQL.

| Kërkesa e shtyrë | Varësia |
| --- | --- |
| Supabase real dhe ngjarjet reale të lifecycle-it | Mjedis dhe burime të miratuara, transport dhe prova me ofruesin. |
| Restaurimi i autorizuar, qeverisja e roleve të platformës dhe licenca profesionale | Politikë dhe proces i miratuar përpara ndryshimit të lifecycle-it ose grantëve. |
| Validimi klinik dhe operacional | Personel, pajisje dhe procedura të autorizuara. |
| Sekretet e prodhimit dhe validimi i vendosjes | Mjedis i miratuar, menaxhim e rotacion kredencialesh, monitorim dhe prova të prodhimit. |
| Njoftimet e jashtme dhe API-të funksionale | Integrimi i ofruesve dhe paketat e domeneve të miratuara. |
| Mobile, migrimi i MVP-së dhe validimi i plotë i produktit | Integrimi i ndërfaqes, migrim i miratuar, testet e P17 dhe P18. |

## Raporti përfundimtar

**P03.06 dhe P03 e konsoliduar kanë status PASS në fushëveprimin lokal.** Matrica ruan 68 kriteret paraprake dhe verifikon SEC-01 deri SEC-20. P04.01 merr një kontratë të dokumentuar të sigurisë, 21 migrimet e instaluara dhe katalogun e verifikuar të runtime-it. Kërkesa e ardhshme për P04.01 mund të përdorë [kontratën për shërbimet backend](backend-security-contracts.md).

### Inventari i regjistruar

| Suita | Para | Shtuar | Kaluar | Dështuar | Kapërcyer | Skedarë |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Unit | 147 | 0 | 147 | 0 | 0 | 13 |
| HTTP E2E | 80 | 7 | 87 | 0 | 0 | 7 |
| Integrim PostgreSQL | 560 | 5 | 565 | 0 | 0 | 22 |
| **Gjithsej** | **787** | **12** | **799** | **0** | **0** | **42** |

Krahasimi i JSON-it verifikoi 787 testet paraprake sipas skedarit, hierarkisë, emrit dhe shumëfishësisë së rasteve të parametrizuara. Pilotët e korrigjuar kaluan 55 raste HTTP dhe 56 PostgreSQL përpara regresionit. Edicioni përfundimtar përfshin të gjitha suitët pas korrigjimit të fundit të kodit. Pas rregullimit të fixture-ve unit dhe HTTP, këto suita u ekzekutuan sërish plotësisht. Suita PostgreSQL e plotë përdori kodin e fundit dhe fixture-t e saj ishin të pavarura nga ato ndryshime.

| Databaza dhe IAM | Para | Pas |
| --- | ---: | ---: |
| Migrime | 21 | 21 |
| Skema | 17 | 17 |
| Tabela me RLS | 245 | 245 |
| Politika RLS | 261 | 261 |
| Role | 23 | 23 |
| Leje | 338 | 338 |
| Hartëzime rol–leje | 776 | 776 |
| Foreign keys | 632 | 632 |
| Indekse | 845 | 845 |
| Funksione runtime / sync / worker | 408 / 5 / 9 | 408 / 5 / 9 |

Përputhen të 21 checksum-et. Migrimi i fundit është `20261205100000_integrate_patient_self_access_context`, me SHA-256 `572c9b9591b859609a3174078c1179321672796537aa2843ecef08822378125d`. U verifikuan katalogu, ACL-të, RLS, deploy nga zero dhe krahasimi Prisma në PostgreSQL 18. Skema Prisma, manifesti i varësive, lockfile dhe skedari hyrës mobil përputhen me hash-et bazë. [Regjistri historik](database-integration.md)

### Artefakti dhe kodet e daljes

Artefakti i kompiluar përdori 131 paketa runtime të instaluara offline. Liveness, readiness me principal të saktë, `/auth/me`, profili aktiv, zbulimi vetjak, konteksti dhe aftësitë vetjake dhanë 200. Autentikimi i munguar dha 401 me `no-store`. Spitali i paautorizuar dhe profili i çaktivizuar dhanë 403 në rrugët përkatëse të aplikacionit. Një token sintetik i vlefshëm ruajti qasjen e autentikimit te `/auth/me` sipas kontratës së tij. Timeout-i dhe dështimi i provider-it sintetik dhanë 503. Pas ndalimit të databazës, readiness dhe konteksti dhanë 503, ndërsa liveness mbeti 200. Probe-t, rruga arbitrare dhe rrugët teknike të kontrolluara dhanë 404.

| Komanda | Exit | Rezultati |
| --- | ---: | --- |
| `npm.cmd run build`, me `npm run prisma:generate` dhe `nest build` | 0 | Prisma Client 7.10.1 u gjenerua për 7.14 s. Build-i kaloi. |
| `npm.cmd run prisma:validate` | 0 | Skemë valide. |
| `npm.cmd run lint` | 0 | Oxlint i backend-it, 3.71 s. |
| `.\node_modules\.bin\tsc.cmd --noEmit --incremental false` nga `backend/` | 0 | TypeScript i backend-it, 12.33 s. |
| `.\node_modules\.bin\tsc.cmd --noEmit` nga `mobile/` | 0 | TypeScript mobile, 3.82 s. |
| `node scripts/generate-permission-catalog.mjs --check` | 0 | Përputhje e 338 lejeve. |
| `.\node_modules\.bin\vitest.cmd run --reporter=dot --reporter=json --outputFile <validation>/unit.json` | 0 | 147 unit. Kohëzgjatja 5.75 s. |
| `.\node_modules\.bin\vitest.cmd run --config ./vitest.config.e2e.ts --reporter=dot --reporter=json --outputFile <validation>/http.json` | 0 | 87 HTTP. Kohëzgjatja 8.31 s. |
| `.\node_modules\.bin\vitest.cmd run --config ./vitest.config.db.ts --reporter=dot --reporter=json --outputFile <validation>/postgresql.json` | 0 | 565 PostgreSQL. Kohëzgjatja 505.45 s. |
| `node <validation>/compare-inventory.mjs` | 0 | 787 të ruajtura dhe 12 të reja. |
| `node node_modules/prisma/build/index.js migrate deploy` në fixture dhe smoke | 0 | Deploy nga zero dhe prova të përsëritjes vetëm në loopback. |
| `node node_modules/prisma/build/index.js migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | 0 | Pa diferencë të skemës në fixture. |
| `Get-FileHash -Algorithm SHA256` kundrejt regjistrit | 0 | 21 nga 21 checksum-e. |
| `npm.cmd run prepare:runtime -- <runtime>/artifact-live` | 0 | Artefakt i izoluar. |
| `npm.cmd --prefix <runtime>/artifact-live ci --omit=dev --offline --no-fund --loglevel=error` | 0 | Instalimi i varësive të prodhimit, 7.01 s. |
| `node <runtime>/smoke.mjs` duke nisur `node dist/main.js` | 0 | PostgreSQL 18, HTTPS, route, health dhe readiness. |
| `npm.cmd audit --json --registry=https://registry.npmjs.org` | 0 | 0 gjetje para dhe 0 pas. |
| `npm.cmd audit --omit=dev --json --registry=https://registry.npmjs.org` | 0 | 0 gjetje para dhe 0 pas. |
| `git diff --check` | 0 | Pa gabime whitespace. Git dha njoftime për LF/CRLF në skedarë lokalë. |
| `git status --short --branch` | 0 | `feature/hospitalflow-one-architecture` me ndryshimet ekzistuese dhe ato të P03.06. |

`<validation>` dhe `<runtime>` janë dosjet e përkohshme të raportit dhe artefaktit. Testet PostgreSQL dhe prova e artefaktit përdorën databaza të dedikuara në loopback. Daljet 1 dhe 2 të komandave të brendshme sync në smoke ishin të pritshme për komandat e paautorizuara, stale ose të bllokuara, ndërsa prova përfundoi me 0.

### Dështimet fillestare dhe korrigjimet

Provat e izoluara të defekteve dolën me kod 1 para korrigjimeve. Rasti HTTP evidentoi mungesën e `no-store` dhe rasti PostgreSQL evidentoi statusin 200 me principalin e migrimeve. Kontrolli TypeScript nxori edhe tipin e papërshtatshëm të metadatës së kontrollorëve të zbuluar; klasifikuesi përdor objektet reale të funksioneve të NestJS. Në nisjen e parë të regresionit të plotë, 17 raste unit dhe një E2E kishin fixture që pasqyronin kontratat e vjetra. Fixture-t u përshtatën për përgjigjen HTTP dhe provën runtime, duke ruajtur asertimet e autorizimit dhe titujt e rasteve. Suitat përfundimtare kaluan me zero dështime dhe zero kapërcime.

### Skedarët e krijuar dhe të modifikuar

| Veprimi | Skedarët |
| --- | --- |
| Krijuar | `backend/src/modules/authorization/http-route-inventory.ts`, `backend/test/security-routes.e2e-spec.ts`, `docs/architecture/security-integration-validation.md` dhe `docs/architecture/backend-security-contracts.md`. |
| Modifikuar hyrja dhe siguria | `backend/src/main.ts`, `backend/src/modules/auth/supabase-auth.guard.ts`, `backend/src/modules/authorization/authorization.module.ts`, `permission.guard.ts` dhe `route-authorization.ts` në të njëjtin modul. |
| Modifikuar konteksti dhe readiness | `backend/src/modules/hospital-context/hospital-context.guard.ts` dhe `backend/src/modules/database/database.service.ts`. |
| Modifikuar fixture-t unit | `backend/src/modules/authorization/authorization.service.spec.ts`, `backend/src/modules/hospital-context/hospital-context.service.spec.ts` dhe `backend/src/modules/identity/application-profile.service.spec.ts`. |
| Modifikuar provat HTTP | `backend/test/app.e2e-spec.ts`, `backend/test/auth.e2e-spec.ts`, `backend/test/contextual-access.e2e-spec.ts`, `backend/test/support/contextual-http.ts` dhe `backend/test/support/synthetic-auth-provider.ts`. |
| Modifikuar provat PostgreSQL | `backend/test/database/hospital-context.db-spec.ts` dhe `backend/test/database/workflow.db-spec.ts`. |
| Modifikuar dokumentimi | `AGENTS.md` §43 dhe `docs/architecture/overview.md`. |

Shtrirja lokale e P03.06 është verifikuar. P04.01 mbetet në pritje të autorizimit të paketës përkatëse.
