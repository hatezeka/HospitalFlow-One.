
# P07 — Backend-i i menaxhimit infermieror

## Kërkesat dhe burimet

Kërkesa P07 përcakton 20 kriteret inxhinierike NUR dhe autorizon projeksione të kufizuara për infermierinë. Care P02.04 përcakton lidhjen profesionale, Workflow P02.05 ciklin e kërkesave dhe caktimeve, ndërsa P02.06 përcakton rishikimin mjekësor. P06 përcakton lidhjen vetjake dhe privatësinë e përshkrimit të asistencës. Kërkimi në projektin lokal dhe materialet e disponueshme nuk gjeti katalogun e veçantë të Use Cases, User Stories dhe kritereve funksionale origjinale. Identifikuesit NUR në këtë dokument janë ata të kërkesës P07. [Care](patient-staff-foundation.md) · [Workflow](shared-workflow-backend-acceptance.md) · [Koordinimi klinik](clinical-coordination.md) · [P06](patient-management-api.md)

Në migrimin 24, një infermier me detyrë të caktuar lexonte kërkesën përmes RLS-së, ndërsa leximi direkt i përshkrimit privat dhe ekzekutimi i helper-it të kualifikimit Care jepnin `42501`. Leximi i zakonshëm pas përfundimit të detyrës kthente zero caktime vetjake. RLS-ja lejonte leximin e rishikimit të vet, ndërsa statusi i detyrës së mjekut nuk ishte i lexueshëm drejtpërdrejt nga infermieri. Caktimet e veta të departamentit ishin të dukshme dhe katalogu i departamenteve ishte i mbrojtur. Provat u riprodhuan me login-in `hospitalflow_runtime` përpara aplikimit të migrimit 25. [Provat e bazës 24](../../backend/test/database/nursing.db-spec.ts)

## Rrugët e prodhimit dhe lidhjet SQL

Rrugët e reja janë nën `/api/v1/hospitals/nursing`. Çdo operacion përdor Bearer, `X-Hospital-Id`, kontratat Zod të kërkesës dhe projeksionit, `Cache-Control: no-store` dhe `X-Request-Id`. Gabimet përdorin formatin ekzistues. Klasifikimi i autorizimit është `ALL` për lejet e deklaruara në secilën metodë. [OpenAPI 3.1.2](openapi.json) · [Guida e aplikimit](domain-api-implementation-guide.md)

| Rruga relative | Operacioni autoritativ |
| --- | --- |
| `GET /me` | `hospitalflow_coordination.own_nursing_staff` dhe rekord personeli nën RLS. |
| `GET /me/departments` | `hospitalflow_coordination.read_nursing_departments` për caktimet vetjake me departament dhe repart aktiv. |
| `GET /patients` | Regjistri Care nën RLS me caktim infermieror aktual në një episod të pacientit. |
| `GET /patients/:patientId/encounters` | Projeksioni ekzistues Care për episode të hapura, i kufizuar te marrëdhënia `NURSE` e thirrësit. |
| `GET /assignments` | `hospitalflow_coordination.read_nursing_assignments` për caktimet aktuale ose historikun operacional të vetëpersonelit. |
| `GET /requests/:requestId/assistance` | `hospitalflow_coordination.read_assigned_patient_assistance` për përshkrimin dhe UUID-të e kërkesës dhe episodit. |
| `GET /reviews/:reviewId` | `hospitalflow_coordination.read_nursing_review` për statusin e detyrës së mjekut, përgjigjen efektive, sqarimin, konfirmimin dhe ndjekjen. |
| `POST /tasks/:taskId/doctor-review` | `hospitalflow_coordination.escalate_to_doctor`. Kthen `201`, `reviewId` dhe `Location`. |
| `POST /responses/:responseId/clarify` | `hospitalflow_coordination.supply_clarification` për sqarimin e strukturuar të versionit të kërkuar. |
| `POST /responses/:responseId/acknowledge` | `hospitalflow_coordination.acknowledge_response` për versionin efektiv të përgjigjes. |
| `POST /reviews/:reviewId/resolve` | `hospitalflow_coordination.resolve_review` pas plotësimit të detyrimeve. |

Detaji i pacientit, vendndodhja administrative aktuale dhe ekipi merren nga `GET /patients/:patientId`, `GET /encounters/:encounterId/locations?scope=current` dhe `GET /encounters/:encounterId/care-team?scope=current` nën prefiksin ekzistues `/api/v1/hospitals`. Këto rrugë përdorin kontratat profesionale të P06. [Kontrata Patient Management](patient-management-api.md)

Caktimi dhe ricaktimi përdorin `workflow.assign_task`. Pranimi dhe refuzimi përdorin `workflow.respond_assignment`. Nisja, dorëzimi për verifikim dhe përfundimi përdorin veprimet e veçanta të `workflow.advance_task`. Verifikimi dhe mbyllja e kërkesës vazhdojnë përmes komandave Workflow përkatëse dhe lejeve të tyre. Zgjidhja direkte e lejuar është përfundimi i detyrës pasi Workflow kontrollon caktimin, versionin, varësitë, verifikimin dhe eskalimet. Mbyllja e kërkesës është komandë e veçantë për një aktor me `workflow.request.complete` dhe kontekstin përkatës. [API Workflow](workflow-api-requests-tasks-assignments.md)

## Projeksioni, privatësia dhe autorizimi aktual

Konteksti i infermierisë lidh subjektin e verifikuar, profilin, anëtarësinë dhe spitalin aktiv me rekordin aktiv të personelit. Lejet për leximet e kufizuara verifikohen përmes rolit aktual `NURSE` ose `HEAD_NURSE`. Pamjet e pacientëve përdorin edhe marrëdhënien aktive `NURSE` në episodin konkret. Një përdorues me kontekst pacienti dhe profesionisti përdor marrëdhënien përkatëse për secilin projeksion.

Përshkrimi i asistencës lexohet vetëm për `PATIENT_ASSISTANCE` me kërkesë `OPEN`, episod të hapur, pacient aktiv dhe një caktim vetjak `OFFERED` ose `ACCEPTED`. Funksioni kërkon `encounter.read.assigned`, `workflow.request.read.assigned`, `workflow.task.read.assigned` dhe `workflow.task.execute` dhe ripërdor kriteret native të kualifikimit në departament dhe në ekipin Care. Kyçja e përbashkët e prindit Workflow dhe Care-s mbron leximin gjatë ricaktimit dhe revokimit. Kualifikimi kontrollohet përsëri pas pritjes. Roli `HEAD_NURSE` dhe qasja në pamjen e përgjithshme Workflow nuk japin përshkrimin pa caktimin vetjak. `patient_assistance_details` ruan RLS-në dhe kufirin e privilegjeve. Vlera projektohet vetëm nga rutina e dedikuar dhe mungon në listat e përgjithshme, audit dhe outbox.

Lista aktuale përfshin ofertat dhe caktimet e pranuara. Historiku operacional shfaq caktimet vetjake `FINISHED` dhe `REJECTED` sa kohë autoriteti Care dhe kualifikimi mbeten aktualë. Projeksioni përmban UUID-të e nevojshme, gjendjet, versionin e detyrës dhe kohët e caktimit e mbylljes. Çdo faqe është e kufizuar në databazë. Cursor-i i nënshkruar lidh spitalin, subjektin, anëtarësinë, personelin, renditjen dhe filtrat. Maksimumi HTTP është 100 rreshta me një rresht shtesë për kontrollin e faqes pasuese.

## Koordinimi infermier–mjek

`escalate_to_doctor` përdor mjekun dhe departamentin e zgjedhur nga aktori dhe kontrollon kualifikimin e tyre. Në një transaksion krijohen eskalimi, rishikimi, detyra e mjekut, caktimi dhe varësia `FINISH_TO_FINISH`. Përgjigjja e mjekut ruan `responseId` dhe rendin `ordinal`. Sqarimi lejohet vetëm kur kërkohet për përgjigjen efektive. Konfirmimi lidhet me UUID-në e asaj përgjigjeje. Versioni në komandat e infermierit është versioni i detyrës infermierore.

Kur përgjigjja efektive kërkon ndjekje, konfirmimi krijon detyrën e ndjekjes dhe varësitë native. Ndjekja pret përfundimin e detyrës së mjekut dhe zgjidhja e eskalimit pret plotësimin e ndjekjes së detyrueshme. Testet ushtrojnë komandat e mjekut në PostgreSQL të izoluar. Qasja në historikun e rishikimit kërkon `clinical.coordination.history.read`, infermierin origjinal me caktim të pranuar ose të përfunduar dhe autoritetin aktual Care. [Rrjedha autoritative P02.06](clinical-coordination.md)

Të katër komandat e reja përdorin `ContextualOperationService.mutate` me një transaksion `READ COMMITTED`, pa retry automatik për komandën e re. Çelësat native të operacioneve janë `coord_escalate`, `coord_clarify`, `coord_ack` dhe `coord_resolve`. SQL verifikon autoritetin gjatë ripërsëritjes dhe versionet kundrejt të dhënave aktuale. Konflikti i çelësit dhe i versionit përdorin përgjigjet 409 përkatëse. Rezultati i panjohur i commit-it përdor kontratën ekzistuese të transaksioneve. Prova e dështimit të vonë te outbox verifikon rollback-un e detyrës, varësisë, eskalimit, rishikimit, auditit dhe çelësit.

## Migrimi dhe dorëzimi për P08

Migrimi 25 `20261205140000_integrate_nurse_management_contracts` shton pesë rutina runtime dhe një helper privat në skemën ekzistuese të koordinimit. Inventari i lejeve, hartëzimeve, RLS-së, atribuimeve dhe tabelave u përputh me migrimin 24. Granti aplikativ për rutinat e reja është `EXECUTE` për `hospitalflow_runtime`. [Regjistri](database-integration.md#regjistri-i-migrimit-p07) · [Nënshkrimet dhe grantet](backend-database-contracts.md#p07--kontratat-e-kufizuara-të-infermierisë)

P08 mund të përdorë rishikimin, caktimin e doktorit dhe varësitë ekzistuese, rolet dhe lejet profesionale, `submit_response` me versionin e detyrës së mjekut, `ordinal` të përgjigjes dhe projektimin e sqarimit, konfirmimit dhe ndjekjes. Mbyllja e detyrave vazhdon të mbështetet në Workflow dhe guard-at e koordinimit. Qasja profesionale pas mbylljes, rezultatet e vonuara klinike, delegimi i korrigjimeve dhe rikuperimi i jashtëzakonshëm kërkojnë vendime të veçanta. Aftësitë e sistemit përshkruajnë autorizimin aplikativ dhe gjendjen operacionale të punës. Validimi përdor infrastrukturë të izoluar dhe identitete sintetike.

## Matrica e pranimit NUR

**P07 PASS në fushëveprimin inxhinierik lokal të miratuar.**

| Kriteri | Statusi | Prova |
| --- | --- | --- |
| NUR-01 | PASS | Moduli prodhoi 11 operacione të dokumentuara dhe të ushtruara nga `dist/main.js`. |
| NUR-02 | PASS | Profili i vet dhe caktimet aktive departamentale përdorin personelin, anëtarësinë dhe lejet aktuale. |
| NUR-03 | PASS | Lista e pacientëve është e faqosur dhe kufizohet nga detyra aktive `NURSE` në Care. |
| NUR-04 | PASS | Detaji, ekipi dhe vendndodhja përdorin kontratat profesionale të Care. |
| NUR-05 | PASS | Episodet e hapura për pacientin e zgjedhur kufizohen te i njëjti caktim infermieror. |
| NUR-06 | PASS | Inbox-i kthen oferta dhe caktime të pranuara me gjendjen e detyrës dhe kërkesës. |
| NUR-07 | PASS | Vetëm infermieri i autorizuar dhe i caktuar merr përshkrimin privat. |
| NUR-08 | PASS | Pranimi ushtron operacionin autoritativ Workflow. |
| NUR-09 | PASS | Refuzimi ruhet në historikun operacional dhe heq qasjen te përshkrimi. |
| NUR-10 | PASS | Nisja, dorëzimi, verifikimi i pavarur dhe përfundimi u ushtruan përmes Workflow. |
| NUR-11 | PASS | Infermieri përfundon drejtpërdrejt detyrën e lejuar. Mbyllja e kërkesës përdor autoritetin përkatës dhe përditëson progresin e pacientit. |
| NUR-12 | PASS | Infermieri i caktuar kërkon rishikim me mjekun dhe departamentin e zgjedhur. |
| NUR-13 | PASS | Detyra e mjekut, eskalimi, rishikimi, caktimi dhe varësia krijohen një herë në një transaksion. |
| NUR-14 | PASS | Projeksioni kthen statusin e detyrës së mjekut dhe përgjigjen efektive në kontekstin e miratuar. |
| NUR-15 | PASS | Konfirmimi lidhet me UUID-në e versionit efektiv dhe refuzon një version të zëvendësuar. |
| NUR-16 | PASS | Sqarimi i strukturuar dhe ndjekja respektojnë parakushtet dhe bllokojnë zgjidhjen e parakohshme. |
| NUR-17 | PASS | Historiku minimal i caktimeve dhe rishikimit kërkon autoritet aktual Care. |
| NUR-18 | PASS | Provat refuzuan identitetin e gabuar, spitalin tjetër, revokimin dhe leximin direkt të tabelës private. |
| NUR-19 | PASS | U verifikuan commit-i, rollback-u, auditi, outbox-i, idempotenca dhe konfliktet e versionit. |
| NUR-20 | PASS | Të 1 090 testet kaluan dhe 76 operacionet e artefaktit kaluan validimin OpenAPI. |

## Validimi i ekzekutuar

| Suita | Para | Shtuar | Kaluar | Dështuar | Anashkaluar |
| --- | ---: | ---: | ---: | ---: | ---: |
| Unit, 21 skedarë | 228 | 5 | 233 | 0 | 0 |
| HTTP E2E, 14 skedarë | 213 | 3 | 216 | 0 | 0 |
| PostgreSQL 18, 24 skedarë | 628 | 13 | 641 | 0 | 0 |
| **Gjithsej** | **1 069** | **21** | **1 090** | **0** | **0** |

Krahasimi i raporteve Vitest sipas skedarit, grupit, titullit dhe shumëfishësisë verifikoi të 1 069 rastet pararendëse. Skemës OpenAPI iu shtuan 11 rrugë dhe operacione, ndërsa 65 kontratat ekzistuese u përputhën saktësisht. Build-i, lint-i, TypeScript-i në backend dhe mobile, Prisma validate dhe generate, kontrolli i devijimit OpenAPI, katalogu i lejeve dhe 38 lidhjet transaksionale kaluan. [Unit](../../backend/src/modules/nursing/nursing-contracts.spec.ts) · [HTTP E2E](../../backend/test/nursing.e2e-spec.ts) · [PostgreSQL 18](../../backend/test/database/nursing.db-spec.ts)

U verifikuan të 25 migrimet nga fillimi, kalimi nga migrimi 24 me të dhëna të populluara, përsëritja pa migrime në pritje dhe `prisma migrate diff --exit-code` me kodin 0. RLS-ja, grantet e ekzistuara dhe 24 checksum-et historike përputheshin me snapshot-in paraprak.

Artefakti production me 132 paketa runtime u nis me PostgreSQL 18 dhe HTTPS sintetik. Të 76 operacionet dhanë përgjigje të suksesshme që kaluan skemat OpenAPI. Prova kontrolloi edhe refuzimet e infermierisë, lidhjen e autorizuar, konfliktet e versioneve, liveness dhe readiness. Me databazën të ndalur, readiness dha 503 dhe liveness 200. Rrugët e testit dhe Swagger-i publik dhanë 404. Të dy auditimet npm raportuan zero gjetje. [OpenAPI](openapi.json) · [Migrimi dhe katalogu](database-integration.md#regjistri-i-migrimit-p07)
