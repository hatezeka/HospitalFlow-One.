# INT-01 — Integrimi i kontratave të përbashkëta të backend-it

## Gjetjet e verifikuara

INT-01 nis nga checkpoint-i lokal P13 `c55a95b3afc0c4579aa1a655d743c0b6d9aba867` dhe baza e P14.01.01 me 35 migrime. Provat e riprodhimit përdorin artefaktin e kompiluar të P14.01.01, PostgreSQL 18 të izoluar në loopback dhe identitete sintetike të autentikuara me HTTPS.

- SD-P16.06-03. `getHospitalContext` dhe `listOwnHospitalMemberships` kthejnë vetëm identifikuesit e anëtarësisë dhe të spitalit. `hospitalflow.hospitals` ka tashmë `name varchar(200) NOT NULL` dhe `timezone varchar(64) NOT NULL`. Trigger-i ekzistues kontrollon emrat te `pg_catalog.pg_timezone_names`. Runtime nuk ka qasje direkte në këto kolona.
- SD-P16.06-02. Një anëtar i stafit me rolin e vetëm `CLEANING_SUPERVISOR` ka qasje në oraret e departamentit përmes P10. `listOwnCleaningWorkerContext` kërkon rolin `CLEANER` dhe lejen `cleaning.task.read.assigned`, ndaj refuzon të njëjtin mbikëqyrës.
- SD-P16.06-01. Autorizimi HTTP dhe OpenAPI deklaronin vetëm `cleaning.priority.manage`. SQL kontrollon këtë leje në departament dhe përdor `set_priority_internal` për të kontrolluar veçmas lejen e prioritetit të kërkesës dhe atë të detyrës. Prova me aktorë të veçantë refuzoi secilën nga katër kombinimet e paplota për shkrimet e reja. Pas një shkrimi të autorizuar, thirrja SQL me të njëjtin çelës kthente përgjigjen e ruajtur edhe pasi revokohej leja e prioritetit të detyrës.
- Koleksionet e vizitave dhe të pastrimit tashmë japin `meta.pagination.nextCursor` me kufi `100`. Leximi vetëm i faqes së parë është sjellje e klientit.

## Kriteret origjinale

- INT-CON-01 — Authorized hospital metadata contract.
- INT-CON-02 — Authoritative hospital timezone and Appointment availability association.
- INT-CON-03 — Cleaning supervisor context independent of cleaning-worker identity.
- INT-CON-04 — Department-scoped supervisor authorization.
- INT-CON-05 — Priority-operation permission consistency.
- INT-CON-06 — Existing API compatibility and security preservation.
- INT-CON-07 — Complete regression and verified frontend contract handoff.


## Kontratat e korrigjuara

| HTTP dhe operationId | Autoriteti në PostgreSQL | Qasja efektive | Përgjigjja dhe përputhshmëria |
| --- | --- | --- | --- |
| `GET /hospitals/context/metadata` · `getHospitalContextMetadata` | `hospitalflow_iam.own_hospital_metadata(uuid)` ripërdor `own_active_hospital_memberships(uuid)` | Bearer i verifikuar, profil dhe anëtarësi aktive për `X-Hospital-Id`. Guard-i dhe transaksioni verifikojnë përsëri të njëjtin subjekt dhe të njëjtën anëtarësi. | `{ hospital: { hospitalId, name, timeZone } }`, `Cache-Control: no-store`. `/identity/hospitals` dhe `/hospitals/context` ruajnë skemat strikte me identifikues. |
| `GET /api/v1/hospitals/cleaning/supervisors/me/departments` · `listOwnCleaningSupervisorDepartments` | `hospitalflow_cleaning.read_supervisor_departments(uuid,uuid,integer)` përdor `staff_actor` dhe predikatin ekzistues të departamentit që përdor edhe `read_management_staff` | `cleaning.schedule.manage`, anëtarësi spitalore aktive, `CLEANING_SUPERVISOR`, rekord aktiv i stafit dhe caktim i vlefshëm në departament. Caktimet e përfunduara dhe repartet joaktive përjashtohen. | `data: [{ departmentId, code, name }]` me `meta.pagination`. API kthen deri në 100 rreshta. SQL lexon deri në 101 për të përcaktuar nëse ka një faqe tjetër. Kursori nënshkruhet për koleksionin, spitalin, anëtarësinë dhe subjektin. `/workers/me` ruan kontratën e vet. |
| `POST /api/v1/hospitals/cleaning/tasks/{taskId}/priority` · `changeCleaningPriority` | `hospitalflow_cleaning.set_priority(uuid,uuid,hospitalflow_workflow.priority,integer,integer,uuid)` dhe dy shkrime nga `hospitalflow_workflow.set_priority_internal` | Të tria `cleaning.priority.manage`, `workflow.request.priority.manage`, `workflow.task.priority.manage`. PostgreSQL kontrollon mbikëqyrësin, departamentin e detyrës dhe kontekstin Workflow të kërkesës para çelësit idempotent dhe para shkrimit. | Trupi, versionet, përgjigjja dhe kuptimi i `Idempotency-Key` mbeten të njëjtë. Metadata `ALL` tani pasqyron SQL. Riprovimi pas humbjes së një lejeje refuzohet edhe kur SQL thirret me principalin runtime. |

Migrimi `20261206180000_integrate_shared_hospital_and_cleaning_context_contracts` është i 36-ti. Dy projeksionet `SECURITY DEFINER` përdorin `search_path` fiks dhe `EXECUTE` për runtime. Llogaritë e sinkronizimit, worker-i i njoftimeve, `anon`, `authenticated` dhe `PUBLIC` përjashtohen. Migrimi ruan signaturën, privilegjet dhe shkrimet atomike të `set_priority`. Ai shton kontrollin e dy lejeve Workflow para konsultimit të çelësit për një rezultat të ruajtur. Autorizimet e roleve, skema Prisma dhe tabelat mbeten sipas P14.01.01. SHA-256 `5a01345db97ed40e00c81c127316a7404a4f2e2057d8dcee4a80bd669954317f`.

## Integrimi i frontend-it

1. **MOB-OPS-04 dhe SD-P16.06-03.** Pas zbulimit të anëtarësive me `GET /identity/hospitals`, përdor identifikuesin e spitalit të zgjedhur si `X-Hospital-Id` në `GET /hospitals/context/metadata` dhe në të gjitha thirrjet `/api/v1/hospitals/appointments/*`. Mbaj `hospital.name` dhe `hospital.timeZone` me të njëjtin subjekt dhe `hospital.hospitalId`. Pastro kontekstin dhe faqet e ruajtura kur ndryshon spitali ose sesioni. Refuzimi i kontekstit kërkon përzgjedhje të re të autorizuar. Kalendari dhe kërkimi i vizitave përdorin zonën e spitalit në PostgreSQL. Instanti `startsAt` ose `endsAt` në UTC ruhet për rezervim dhe renditje. Paraqite në `hospital.timeZone` dhe mbaj datat lokale dhe orët lokale të rregullave si vlera të veçanta. Për një orë të përsëritur dallohen offset-et, p.sh. `2027-10-31T02:00:00+02:00` dhe `2027-10-31T02:00:00+01:00`. Ndërfaqja duhet të tregojë gabimin për një orë lokale që mungon. Kalimi i datës ose ripërdorimi i `calendarRevision` së vjetër i nënshtrohen kontratës së P09.
2. **MOB-OPS-16 dhe SD-P16.06-02.** Për përzgjedhjen e departamentit të mbikëqyrësit përdor `GET /api/v1/hospitals/cleaning/supervisors/me/departments` me lejen efektive `cleaning.schedule.manage`. Prej rreshtit të zgjedhur merr `departmentId` për oraret `GET /departments/{departmentId}/schedules` dhe për listat e detyrave ose inspektimeve me lejet përkatëse. Pas zgjedhjes së orarit përdor `GET /schedules/{scheduleId}/occurrences`. Checklistën e detyrës lexoje me `perspective=supervisor` dhe `cleaning.task.read.department`. Katalogu dhe publikimi i checklistave i përkasin rolit `HOSPITAL_ADMIN` me `cleaning.checklist.manage`. Një përdorues me të dy rolet ruan autorizimin e veçantë për secilën metodë. Për punëtorët përdor `GET /workers/me`.
3. **SD-P16.06-01.** Gjenero kushtin e prioritetit nga `x-authorization.requirements[0]` i operacionit `changeCleaningPriority`. Me `GET /hospitals/permissions` konfirmo të tria lejet dhe përdor vetëm detyrën e departamentit të autorizuar. Për një riprovë ruaj çelësin idempotent dhe trupin e njëjtë. Pas konfliktit të versionit rilexo kërkesën dhe detyrën para ndryshimit të ardhshëm.
4. **Faqosja.** Për thirrjet e drejtorisë dhe disponueshmërisë së vizitave, kontekstin e punëtorit dhe mbikëqyrësit, oraret dhe shfaqjet periodike, përdor `data` dhe `meta.pagination.nextCursor` të çdo përgjigjeje. Nëse kursori ka vlerë, dërgo `?cursor=<url-encoded>` me `limit` nga 1 në 100, të njëjtin spital, sesion dhe filtra. Shto `data` në listë dhe ndalo kur kursori është `null`. Kur ndryshon kërkimi, perspektiva, burimi, spitali ose sesioni, fillo nga faqja pa kursor. Pas një gabimi kursori, pastro faqet e atij kërkimi dhe kërko faqen e parë. Ruaj gjendjen e ngarkimit të faqes pasuese dhe dedupliko sipas identifikuesit të burimit, ose `startsAt` dhe `endsAt` për slotet.
5. **Sinkronizimi.** Nxirr ZIP-in në një direktori lokale. Përdor atë rrënjë si burim për `mobile/scripts/sync-contract-snapshots.mjs`. Artefaktet në `docs/architecture/openapi.json` dhe `backend/src/modules/authorization/permission-codes.generated.ts` ruajnë shtigjet që lexon skripti. Verifiko `CONTRACT_MANIFEST.json` dhe `SHA256SUMS.txt` dhe përdor checkout-in e frontend-it për gjenerimin dhe provat e klientit.

Statusi i kritereve të frontend-it mbetet i hapur deri në konsumimin e kontratave dhe testimin e tyre nga frontend-i. Publikimi i checkpoint-it në GitHub mbetet `PENDING_NETWORK`, me SHA të fundit të verifikuar `974448236df38211f291b32618c1d18f4d2878e2`. Transferimi lokal përdor drejtpërdrejt objektet Git të checkpoint-it.


## Pranimi teknik INT-CON-01–07

Pikat A–H janë skenarët teknikë të paketës. Për skenarët e rinj, i njëjti test ekzekuton NestJS, verifikuesin sintetik HTTPS, PostgreSQL 18 dhe principalin runtime. Lidhjet te provat identifikojnë testet pozitive dhe refuzimet përkatëse.

| Kriteri origjinal | Implementimi, HTTP dhe SQL | Lejet dhe konteksti | Prova pozitive | Prova negative dhe kufiri | Statusi |
| --- | --- | --- | --- | --- | --- | --- |
| INT-CON-01 — Authorized hospital metadata contract. | `HospitalContextController.metadata` dhe `HospitalContextService.metadata`. `GET /hospitals/context/metadata` → `hospitalflow_iam.own_hospital_metadata`. | Profil, lifecycle dhe anëtarësi aktive. Identifikuesi vjen nga `X-Hospital-Id` dhe konteksti riverifikohet në transaksion. | Spitali i zgjedhur jep vetëm identifikuesin, emrin dhe zonën. Dy spitale sintetike japin vlera të ndryshme. [A](../../backend/test/database/shared-contract-integration.db-spec.ts#L256) | Anëtarësia e pezulluar, spitali i paautorizuar dhe ID-ja e injektuar refuzohen. SQL me `NULL` ose spital të huaj jep zero rreshta. Qasja direkte te kolonat refuzohet. [A/H](../../backend/test/database/shared-contract-integration.db-spec.ts#L180) | PASS |
| INT-CON-02 — Authoritative hospital timezone and Appointment availability association. | `getHospitalContextMetadata` dhe operacionet P09 për departamente, mjekë, lloje, kalendar dhe `searchAppointmentAvailability`. `hospitalflow_appointments.read_appointment_departments`, `directory`, `list_types`, `read_appointment_calendars` dhe `availability`. | I njëjti kontekst spitalor për të gjitha thirrjet. `appointment.directory.read` për drejtorinë dhe `appointment.availability.read` për slotet. Kalendari përdor `appointment.schedule.manage.self` për mjekun e vet ose `appointment.schedule.manage` në kontekstin e autorizuar. | Drejtoria dhe kalendari shoqërohen me `Europe/Berlin`. Ora e dyfishtë ruan dy instante UTC. Faqja pasuese dhe revizioni i ri verifikohen. [B](../../backend/test/database/shared-contract-integration.db-spec.ts#L342) | Refuzohet ora lokale që mungon, revizioni i vjetër, spitali tjetër dhe kursori i subjektit tjetër. Projekti ruan formatet P09 të datës dhe orës. | PASS |
| INT-CON-03 — Cleaning supervisor context independent of cleaning-worker identity. | `CleaningReadsService.supervisorDepartments`, `GET /api/v1/hospitals/cleaning/supervisors/me/departments` → `hospitalflow_cleaning.read_supervisor_departments`. Ripërdoren `read_management_checklist`, `save_schedule` dhe `generate_scheduled`. | Mbikëqyrës aktiv me `cleaning.schedule.manage` dhe caktim real. Checklistat e detyrës përdorin `cleaning.task.read.department`. Publikimi kërkon `HOSPITAL_ADMIN` dhe `cleaning.checklist.manage`. | Mbikëqyrësi pa rol punëtori lexon departamentin, checklistën dhe shfaqjet periodike. Aktori me dy role publikon versionin pasues, ndërsa detyra ruan revisionin e saj. [C](../../backend/test/database/shared-contract-integration.db-spec.ts#L510) | Mbikëqyrësi pa rol administrativ refuzohet te katalogu dhe publikimi. Kontrata e veçantë `/workers/me` funksionon për punëtorin. | PASS |
| INT-CON-04 — Department-scoped supervisor authorization. | Endpoint-i i mbikëqyrësit dhe `GET /departments/{departmentId}/schedules`, `GET /schedules/{scheduleId}/occurrences`. `staff_actor`, predikati i departamentit dhe `management_schedule_department`. | Spital i verifikuar, rol efektiv, staf aktiv dhe caktim i vlefshëm. Kursori lidhet me koleksionin, subjektin dhe anëtarësinë. | Faqosja kthen saktësisht departamentet e caktuara. Përfundimi i një caktimi heq departamentin nga rezultati i ri. [D](../../backend/test/database/shared-contract-integration.db-spec.ts#L666) | Refuzohen departamenti i palidhur, revokimi i lejes, pezullimi, kursori i një aktori tjetër dhe kufijtë jashtë intervalit. Provat përfshijnë thirrje të drejtpërdrejtë me runtime. | PASS |
| INT-CON-05 — Priority-operation permission consistency. | `changeCleaningPriority`, `POST /api/v1/hospitals/cleaning/tasks/{taskId}/priority` → `hospitalflow_cleaning.set_priority` dhe dy `set_priority_internal`. | `ALL` për `cleaning.priority.manage`, `workflow.request.priority.manage`, `workflow.task.priority.manage`. Kërkohet departamenti dhe konteksti i kërkesës. | Aktori i autorizuar ndryshon prioritetin e kërkesës dhe të detyrës një herë. Riprovimi identik merr rezultatin. [E](../../backend/test/database/shared-contract-integration.db-spec.ts#L796) | Katër kombinimet e paplota dhe Workflow gjenerik refuzohen. Revokimi bllokon riprovën në HTTP dhe SQL. Dështimi i shkrimit të dytë kthen prioritetin, versionet, evidencën dhe çelësin. [H](../../backend/test/database/shared-contract-integration.db-spec.ts#L890) | PASS |
| INT-CON-06 — Existing API compatibility and security preservation. | Krahasimi i dy artefakteve OpenAPI dhe i katalogëve PostgreSQL. GET-et e hershme të identitetit, operacionet P06–P14, përfshirë rezervimin, lëvizjen, transferimin dhe kthimin e Transport, ruajnë kontratat e tyre SQL. | Autoritetet ekzistuese të pacientit, infermierit, mjekut, punëtorit, recepsionistit dhe administratorit. RLS, konteksti, privilegjet dhe ndarja e principalëve verifikohen në PostgreSQL. | Të 311 operacionet e trashëguara u krahasuan me specifikimin P14.01.01. Lista e ruajtur e testeve përfshin të 1,310 identitetet. Rezervimi i shtratit dhe transferimi i vetëm Care verifikohen me konkurencë. [G](../../backend/test/database/transport-destination.db-spec.ts#L502) | Vetëm metadata e autorizimit të prioritetit ndryshon në operacionet e vjetra. Provat G ruajnë refuzimet Care/Emergency, rollback-un dhe vendosjen origjinale për transport të përkohshëm. [Rikthimi dhe RLS](../../backend/test/database/database-integration.db-spec.ts#L613) | PASS |
| INT-CON-07 — Complete regression and verified frontend contract handoff. | Suitat e plota, migrimet, build-i dhe artefakti production. Git bundle nga checkpoint-i dhe ZIP nga blob-et e tij, me inventar dhe SHA-256. | HTTP production përdor runtime të kufizuar. Backup dhe restore kontrollohen në klasterë të izoluar. Arkivi përmban vetëm artefaktet e kontratës. | 1,318 teste të kaluara dhe dy auditime pa gjetje. OpenAPI 3.1.2 ka 313 operacione në 273 rrugë dhe katalogu ka 340 kode. Manifesti i dorëzimit regjistron SHA-n e burimit dhe verifikimin e anëtarëve të arkivit. | Liveness mbetet 200 pas ndalimit të databazës dhe readiness jep 503. Swagger, OpenAPI publik dhe rrugët provë japin 404. Publikimi mbetet `PENDING_NETWORK` dhe verifikimi i klientit mbetet detyrë e frontend-it. [Prova production](../../backend/test/database/shared-contract-integration.db-spec.ts#L934) | PASS |


## Skedarët dhe korrigjimet e provave

| Lloji | Skedarët INT-01 |
| --- | --- |
| Krijuar | [Migrimi 36](../../backend/prisma/migrations/20261206180000_integrate_shared_hospital_and_cleaning_context_contracts/migration.sql), [provat PostgreSQL dhe HTTP](../../backend/test/database/shared-contract-integration.db-spec.ts) dhe ky dokument. |
| Kontratat HTTP | `api-routes.ts`, `route-authorization.ts`, `hospital-context.controller.ts`, `hospital-context.service.ts`, `cleaning-contracts.ts`, `cleaning-reads.controller.ts` dhe `cleaning-reads.service.ts`. |
| Inventarët dhe dokumentimi | `inspect-transaction-bindings.mjs`, `openapi.json`, `database-operation-manifest.json`, `AGENTS.md`, `backend/prisma/migrations/README.md`, `overview.md`, `database-integration.md`, `backend-database-contracts.md`, `hospital-transaction-context.md`, `openapi-contracts.md`, `appointment-management-api.md` dhe `cleaning-management-api.md`. Dokumenti i Transport përdor `%TEMP%` për tri shtigje lokale. |
| Provat e ruajtura | Asercionet ekzistuese të inventarit HTTP, historikut të migrimeve dhe katalogut Cleaning kontrollojnë inventarin me shtesat INT-01. `postgres-fixture.ts` përfshin bazën e fiksuar me 35 migrime. `compiled-api-runtime.ts` mbështet artefaktin INT-01 në loopback. |

Kompilimi fillestar evidentoi `TS4053` për tipin e projeksionit. Kontrollori përdor serializuesin e përgjigjeve të projektit për ta kontrolluar formën dhe për të nxjerrë tipin. Prova e riprodhimit zëvendësoi një referencë prove te një tabelë e paqenë me anëtarësitë dhe rolet IAM. Raundi i parë i plotë HTTP dha 255 kalime dhe tre dështime në inventarët e rrugëve. Asercionet mbetën ekzakte dhe u shtuan rrugët e autorizuara të reja.

Raundi i parë i plotë PostgreSQL dha 762 kalime, tetë dështime dhe zero prova të anashkaluara. Shtatë teste kërkonin listën e mëparshme të migrimeve ose funksioneve. Korrigjimet ruajnë listën e saktë dhe përfshijnë shtesat. Prova e rikthimit pati një dështim në nisjen e instancës së dytë të izoluar. Fixture-i tani zgjedh portën pas inicializimit dhe riprovon vetëm kur PostgreSQL konfirmon konfliktin e portës. Asnjë kufi autorizimi ose test i regresionit nuk u hoq.


## Validimi përfundimtar

| Matja | P14.01.01 | INT-01 |
| --- | ---: | ---: |
| Teste unitare | 290 | 290 |
| Teste HTTP E2E | 258 | 258 |
| Teste PostgreSQL | 762 | 770 |
| Gjithsej të kaluara | 1,310 | 1,318 |
| Dështime dhe të anashkaluara | 0 | 0 |
| HTTP operacione / OpenAPI paths | 311 / 271 | 313 / 273 |
| Migrime | 35 | 36 |
| Skema / tabela me RLS / politika | 17 / 249 / 265 | 17 / 249 / 265 |
| FK / kufizime të tjera / indekse | 638 / 3,174 / 856 | 638 / 3,174 / 856 |
| Role / leje / lidhje | 23 / 340 / 778 | 23 / 340 / 778 |
| Funksione runtime / sync / worker | 517 / 5 / 9 | 519 / 5 / 9 |
| Lidhje transaksionale | 252 | 254 |
| Gjetje npm të plota / prodhim | 0 / 0 | 0 / 0 |

Krahasimi sipas skedarit dhe emrit të plotë të testit ruajti 1,310 identitete. Krahasimi i katalogut nga PostgreSQL 18.0 ruajti skemat, tabelat, kufizimet, indekset, politikat dhe lejet. Vendosja nga bazë e zbrazët, kalimi nga migrimi 35 me të dhëna sintetike, përsëritja dhe `prisma migrate diff` kaluan. Funksionet e mëparshme ruajnë signaturat dhe grantet. Regresioni PostgreSQL përfshin kopjen dhe rikthimin e plotë në një klaster të veçantë.

| Komanda ose kontrolli i ekzekutuar | Exit code |
| --- | ---: |
| `npm.cmd run build` me `prisma generate` | 0 |
| `npm.cmd run prisma:validate` dhe `npm.cmd run lint` | 0 secila |
| `node node_modules/typescript/bin/tsc --noEmit --incremental false` në backend dhe `node node_modules/typescript/bin/tsc --noEmit` në mobile | 0 secila |
| `node node_modules/vitest/vitest.mjs run --maxWorkers 2 --reporter json` | 0 |
| `node node_modules/vitest/vitest.mjs run --config vitest.config.e2e.ts --maxWorkers 2 --reporter json` | 0 |
| `node node_modules/vitest/vitest.mjs run --config vitest.config.db.ts --maxWorkers 5 --reporter dot --reporter json` me PostgreSQL 18 dhe artefaktin INT-01 | 0 |
| `prisma migrate deploy` dhe `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` në fixture-et e izoluara | 0 |
| `node scripts/openapi.mjs generate`, `validate` dhe `check` | 0 secila |
| `node scripts/generate-permission-catalog.mjs --check` dhe `node scripts/inspect-transaction-bindings.mjs` | 0 secila |
| `npm.cmd run prepare:runtime` dhe `npm.cmd ci --omit=dev --offline --no-audit --no-fund` në artefaktin e përkohshëm | 0 secila |
| `npm.cmd audit --json` dhe `npm.cmd audit --omit=dev --json` kundrejt regjistrit zyrtar | 0 secila |
| `git diff --check` dhe `git fsck --full --strict --no-dangling` | 0 secila |

Artefakti production instaloi 132 paketa dhe ruajti zgjidhjet e `package-lock.json`. Inventari me 1,239 skedarë të kompiluar përputhet me build-in përfundimtar. SHA-256 e inventarit të kompiluar është `0e59a13f4208d26c8de9c753f6c4c1ba1c514b6256b16bbf5be4f7f7f62bd89c`.

## Dorëzimi dhe kufijtë

Checkpoint-i lokal përfshin P14.01, P14.01.01 dhe INT-01. Dorëzimi përmban një Git bundle për rikthim dhe 24 artefakte burimi në ZIP, plus `CONTRACT_MANIFEST.json` dhe `SHA256SUMS.txt`. Rrugët relative të OpenAPI dhe katalogut të lejeve ruhen për sinkronizimin mobile. Digjestet e skedarëve dhe inventari i operacioneve gjenden në manifestin e arkivit. Verifikimi i pavarur i bundle-it kontrollon HEAD-in, prindin dhe të 36 skedarët SQL.

Rezultatet përshkruajnë verifikimin inxhinierik në mjedis të izoluar me të dhëna sintetike. Konsumimi dhe pranimi i kontratave nga frontend-i mbeten të hapura. Ky checkpoint përbën bazën e verifikuar për P14.02 pas miratimit të saj.
