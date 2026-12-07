# P14.03 — Menaxhimi laboratorik

## Katalogu teknik i pranimit

- LAB-API-01 — Production Laboratory Management module.
- LAB-API-02 — Authorized Laboratory catalog and test-definition retrieval.
- LAB-API-03 — Authorized Laboratory order and order-item management.
- LAB-API-04 — Patient, encounter and requesting-professional integrity.
- LAB-API-05 — Authorized specimen collection and identity integrity.
- LAB-API-06 — Specimen chain-of-custody and transfer integrity.
- LAB-API-07 — Specimen acceptance, rejection and replacement lifecycle.
- LAB-API-08 — Canonical Equipment eligibility and reservation integration.
- LAB-API-09 — Authorized Laboratory processing lifecycle.
- LAB-API-10 — Equipment interruption and active-use responsibility safeguards.
- LAB-API-11 — Authorized result registration and numeric precision integrity.
- LAB-API-12 — Immutable result-version and historical evidence integrity.
- LAB-API-13 — Independent result verification and unauthorized self-verification prevention.
- LAB-API-14 — Authorized exact-version result release.
- LAB-API-15 — Result correction and re-verification integrity.
- LAB-API-16 — Clinical acknowledgement and effective-result version protection.
- LAB-API-17 — Authorized Laboratory history, order completion and cancellation safeguards.
- LAB-API-18 — Contextual authorization, privacy and hospital isolation.
- LAB-API-19 — Transactional, concurrency, idempotency, audit and cross-domain integrity.
- LAB-API-20 — Production API, OpenAPI, complete regression and P14.04 handoff.

Këto janë kriteret inxhinierike të P14.03. Gjurmueshmëria historike `LB-01` deri `LB-13` bazohet te [koordinimi laboratorik i P02.10.04](laboratory-coordination.md#gjurmueshmëria-lb-01lb-13).


## Kontratat dhe migrimi 38

P14.03 regjistrohet në `AppModule` përmes `LaboratoryManagementModule`. Moduli përmban kontrollorët e porosisë dhe kujdestarisë, të përpunimit dhe rezultateve, dhe të leximeve. Adapterët përdorin SQL të fiksuar me parametra dhe shërbimin ekzistues `ContextualOperationService`. Rruga rrënjë është `/api/v1/hospitals/laboratory`.

Në instancën e izoluar me 37 migrime, principali `hospitalflow_runtime` mori `42501` për leximin direkt të tabelave `orders`, `specimens`, `processing_runs`, `result_versions` dhe `result_verifications`. Katalogu i runtime kishte `read_order` dhe leximet e vendosura të kontekstit, por i mungonin lista e porosive dhe projeksioni i përpunimit. Disa nga leximet pranonin offset dhe kufi 100. Prova native e anulimit gjithashtu ekzekutoi anulimin e artikullit me një mostër të pranuar duke mbyllur lidhjen e saj. Këto prova përcaktuan projeksionet e P14.03 dhe rojën transaksionale të kujdestarisë në API.

Migrimi `20261207130000_integrate_laboratory_management_contracts` shton tetë projeksione dhe një rutinë hyrëse për anulim. Funksionet shtesë kanë `SECURITY DEFINER`, `search_path = pg_catalog, pg_temp` dhe grant `EXECUTE` për principalin e kufizuar. Nuk ndryshohen RLS, grantet e tabelave, rolet, indekset, përkufizimet e rutinave historike apo Prisma Schema. SHA-256 `e4cc90ca1799d5c0cdcb212fead5921a58e3310ec50d5c148d0a33b6b16369d0`.

Porosia ruan pacientin, episodin, departamentin burimor, laboratorin dhe mjekun urdhërues. Mjeku duhet të ketë rolin klinik në Care dhe caktimin aktual në episod e departament. Testi dhe tipi i mostrës lidhen me revizionet e tyre. Shqyrtimi nga laboratori dhe varësitë përdorin Shared Workflow. Shtimi i artikullit kërkon porosi para shqyrtimit. Anulimi përdor artikullin e papërpunuar dhe lë të mbrojtur përgjegjësinë mbi mostrën fizike. `cancel_api_item` kyç porosinë, kontrollon Care dhe refuzon mostrat e lidhura në fazat `COLLECTED` deri te `ACCEPTED`. Rutinat e laboratorit nuk ofrojnë prioritet ose eskalim të porosisë. Kontrata e përgjithshme Workflow përjashton kërkesat që zotërohen nga Laboratory.

## Mostra, përpunimi dhe rezultatet

Regjistrimi kontrollon pacientin, episodin, identifikuesin `accession`, revizionin e tipit, porosinë dhe artikujt. `COLLECTED`, `HANDED_OVER`, `IN_TRANSIT`, `RECEIVED` dhe `ACCEPTED` ose `REJECTED` regjistrohen si veprime të veçanta. Pranimi në laborator vjen pas marrjes së identifikuesit të saktë. Zëvendësimi lidh mostrën e re me origjinalin e refuzuar dhe ruan aktorët, arsyen, kohët dhe ngjarjet e origjinalit. Kohët UTC normalizohen në hyrje dhe dalje.

`prepare_processing` përdor `equipment_version` për kategorinë, aftësinë, departamentin kujdestar dhe autorizimin teknik. Me aset, kërkohet edhe `laboratory.equipment.reserve`. `assets.id` dhe rezervimi `LABORATORY` janë kanonikë. `start_processing`, `finish_processing` dhe `record_interruption` ruajnë kufijtë e caktimit dhe të rezervimit. Një kufizim sigurie gjatë përdorimit jep `INTERRUPTION_REQUIRED` dhe bllokon përfundimin. Regjistrimi i ndërprerjes ruan përgjegjësinë dhe rezervimin aktiv. Anulimi teknik zbatohet vetëm para fillimit. Rrjedha pas ndërprerjes që do të ndryshonte përgjegjësinë fizike kërkon një kontratë të miratuar.

Rezultatet pranojnë vlera tekstuale të çelësuara sipas komponentit. Rregullat e revizionit SQL zgjedhin `NUMERIC`, `CODED`, `QUALITATIVE` ose `TEXT` dhe verifikojnë njësinë, vlerat ose tekstin. Për `NUMERIC` PostgreSQL përdor `DECIMAL(38,18)` dhe jep tekst me 18 shifra dhjetore. Aplikacioni nuk i kthen vlerat në `number`. Drafti i përgatitësit mbetet i ndarë nga versioni i dorëzuar dhe nga ai i publikuar.

`submit_result`, `verify_result` dhe `release_result` veprojnë mbi versionin ekzakt. Verifikuesi dhe publikuesi duhet të jenë specialistë aktivë në kontekstin përkatës dhe aktorë të ndryshëm nga autori. Refuzimi dhe arsyeja ruhen. Korrigjimi lidhet me publikimin efektiv, shton një version dhe kërkon dorëzim, verifikim dhe publikim më vete. Publikimet e mëparshme dhe evidenca e tyre mbeten të lexueshme për ekipin e autorizuar Care me `includeHistory=true`.

Konfirmimi klinik `acknowledge_result` është shkrim i posaçëm i aktorit Care për publikimin efektiv. Leximi nuk krijon konfirmim. Një version i zëvendësuar refuzohet. `close_order` kërkon çdo artikull të publikuar ose të anuluar dhe zgjidhjen e korrigjimeve pezull. Kontrata native nuk ka politikë që e bën konfirmimin klinik parakusht të përgjithshëm të mbylljes. Konfirmimi i njoftimit ekzistues në Communication ka lifecycle më vete. Një politikë që bllokon mbylljen sipas marrësit, rëndësisë ose afatit kërkon miratim të veçantë. Episodet e mbyllura vazhdojnë të mbrohen nga kontratat Care.

## Autorizimi, privatësia dhe faqosja

Moduli ripërdor autentikimin Bearer, anëtarësinë aktive, `X-Hospital-Id`, guard-et e lejeve dhe riverifikimin e lejeve efektive me transaksionin. PostgreSQL ruan kontrollin e episodit, rolit klinik, departamentit, specializimit, caktimit dhe pronësisë së rezervimit. `hospitalflow_runtime` përdor RLS dhe rutinat e kufizuara. DTO-të Zod strikte kontrollojnë parametrat, query-n, trupin dhe përgjigjen. Projeksionet nuk nxjerrin kontaktet e pacientit, të dhëna private të personelit ose fakte arbitrare të auditit. Vlerat e publikuara kufizohen te Care dhe draftet te përgatitësi i autorizuar. Verifikuesi merr vetëm versionet e dorëzuara sipas specializimit, përveç kur është përgatitësi i caktuar.

Faqet janë 1–100 rreshta. SQL lexon deri në 101 për të përcaktuar vazhdimin. Cursor-i i nënshkruar përfshin spitalin, subjektin, anëtarësinë, koleksionin, filtrat dhe rendin. Për shumicën e koleksioneve kufiri është çifti kohë/UUID. Katalogu renditet me UUID dhe versionet me numrin e revizionit. Komandat kërkojnë `Idempotency-Key` dhe versionin e porosisë, me përjashtim të krijimit. Idempotenca, versionet, auditi dhe outbox-i mbeten pronë e rutinave të domenit. Adapteri përdor `mutate(request, 'none', ...)` dhe përçon `TRANSACTION_OUTCOME_UNKNOWN` pa riprovim automatik.

## Dorëzimi për P14.04 Radiology

Identiteti kanonik për pajisjet është `hospitalflow_equipment.assets.id`. `hospitalflow_radiology.schedule_exam` dhe `reschedule_exam` përdorin rezervimet temporale në të njëjtën tabelë me mbajtjet e menjëhershme Laboratory. `start_exam` kontrollon përgatitjen, mbërritjen dhe vlefshmërinë e pajisjes. Kur ka ndryshim sigurie duhet të projektohet `INTERRUPTION_REQUIRED`. `end_exam` me ndërprerje ruan mbajtjen e pajisjes, dhomën, operatorin dhe përgjegjësinë për pacientin. `record_report`, `submit_report`, `verify_report`, `release_report`, `correct_report` dhe `acknowledge_report` ruajnë versionin ekzakt dhe specializimin e miratuar. `link_transport` ruan kontratën e kthimit pavarësisht publikimit të raportit. `close_request` dhe guard-et Care mbrojnë rezervimet, përgjegjësinë dhe korrigjimet pezull. [Baza Radiology](radiology-coordination.md) · [Kontratat Equipment](equipment-maintenance-management-api.md)


## Inventari HTTP–SQL dhe lejet

Rrugët janë relative ndaj `/api/v1/hospitals/laboratory` dhe rutinat janë në skemën `hospitalflow_laboratory`. Kur `prepare_processing` merr aset, SQL kërkon edhe `laboratory.equipment.reserve`. `cancel_api_item` kontrollon kujdestarinë dhe delegon në `cancel_item`.

| HTTP | OperationId | PostgreSQL | Leja efektive |
| --- | --- | --- | --- |
| `GET /departments/{departmentId}/catalog` | `readLaboratoryCatalog` | `read_api_catalog` | `laboratory.catalog.read` |
| `GET /catalog/revisions/{testRevisionId}/components` | `readLaboratoryComponents` | `read_components` | `laboratory.catalog.read` |
| `GET /orders` | `readLaboratoryOrders` | `read_api_orders` | `laboratory.order.read` |
| `GET /orders/{orderId}` | `readLaboratoryOrder` | `read_api_orders` | `laboratory.order.read` |
| `GET /orders/{orderId}/items` | `readLaboratoryItems` | `read_items` | `laboratory.order.read` |
| `GET /orders/{orderId}/specimens` | `readLaboratorySpecimens` | `read_api_specimens` | `laboratory.order.read` |
| `GET /specimens/{specimenId}/custody` | `readLaboratoryCustody` | `read_api_custody` | `laboratory.history.read` |
| `GET /items/{itemId}/processing` | `readLaboratoryProcessing` | `read_api_processing` | `laboratory.order.read` |
| `GET /items/{itemId}/results` | `readLaboratoryVersions` | `read_api_versions` | `laboratory.result.record` |
| `GET /orders/{orderId}/releases` | `readLaboratoryReleases` | `read_api_releases` | `laboratory.result.read.released` |
| `GET /orders/{orderId}/history` | `readLaboratoryHistory` | `read_api_history` | `laboratory.history.read` |
| `POST /orders` | `createOrderLaboratory` | `create_order` | `laboratory.order.create` |
| `POST /orders/{orderId}/items` | `addItemLaboratory` | `add_order_item` | `laboratory.order.create` |
| `POST /orders/{orderId}/review` | `reviewOrderLaboratory` | `review_order` | `laboratory.order.review` |
| `POST /items/{itemId}/dependencies` | `addDependencyLaboratory` | `add_dependency` | `laboratory.order.review` |
| `POST /items/{itemId}/assignments` | `assignProcessingLaboratory` | `assign_processing` | `laboratory.processing.assign` |
| `POST /items/{itemId}/assignments/{assignmentId}/response` | `respondAssignmentLaboratory` | `respond_assignment` | `laboratory.processing.accept` |
| `POST /orders/{orderId}/specimens` | `registerSpecimenLaboratory` | `register_specimen` | `laboratory.specimen.register` |
| `POST /specimens/{specimenId}/replacement` | `replaceSpecimenLaboratory` | `replace_specimen` | `laboratory.specimen.replace` |
| `POST /specimens/{specimenId}/collection` | `collectSpecimenLaboratory` | `transition_specimen` | `laboratory.specimen.collect` |
| `POST /specimens/{specimenId}/handover` | `handoverSpecimenLaboratory` | `transition_specimen` | `laboratory.specimen.handover` |
| `POST /specimens/{specimenId}/transfer` | `transferSpecimenLaboratory` | `transition_specimen` | `laboratory.specimen.handover` |
| `POST /specimens/{specimenId}/receipt` | `receiveSpecimenLaboratory` | `transition_specimen` | `laboratory.specimen.receive` |
| `POST /specimens/{specimenId}/evaluation` | `evaluateSpecimenLaboratory` | `transition_specimen` | `laboratory.specimen.evaluate` |
| `POST /items/{itemId}/processing` | `prepareProcessingLaboratory` | `prepare_processing` | `laboratory.processing.execute` |
| `POST /processing/{processingId}/start` | `startProcessingLaboratory` | `start_processing` | `laboratory.processing.execute` |
| `POST /processing/{processingId}/finish` | `finishProcessingLaboratory` | `finish_processing` | `laboratory.processing.execute` |
| `POST /processing/{processingId}/cancellation` | `cancelPreparationLaboratory` | `cancel_preparation` | `laboratory.processing.execute` |
| `POST /processing/{processingId}/interruption` | `recordInterruptionLaboratory` | `record_interruption` | `laboratory.processing.execute` |
| `POST /items/{itemId}/results` | `recordResultLaboratory` | `record_result` | `laboratory.result.record` |
| `POST /items/{itemId}/corrections` | `correctResultLaboratory` | `correct_result` | `laboratory.result.correct` |
| `POST /result-versions/{versionId}/submission` | `submitResultLaboratory` | `submit_result` | `laboratory.result.record` |
| `POST /result-versions/{versionId}/verification` | `verifyResultLaboratory` | `verify_result` | `laboratory.result.verify` |
| `POST /result-versions/{versionId}/release` | `releaseResultLaboratory` | `release_result` | `laboratory.result.release` |
| `POST /releases/{releaseId}/acknowledgement` | `acknowledgeResultLaboratory` | `acknowledge_result` | `laboratory.result.acknowledge` |
| `POST /orders/{orderId}/completion` | `completeOrderLaboratory` | `close_order` | `laboratory.order.complete` |
| `POST /items/{itemId}/cancellation` | `cancelItemLaboratory` | `cancel_api_item` | `laboratory.order.cancel` |

## Kërkesat origjinale LB-01–LB-13

| Kërkesa P02.10.04 | HTTP | PostgreSQL | Prova P14.03 |
| --- | --- | --- | --- |
| LB-01 — View Laboratory Test Catalog. | `GET /departments/{departmentId}/catalog, GET /catalog/revisions/{testRevisionId}/components` | `read_api_catalog, read_components` | A |
| LB-02 — Create Authorized Laboratory Order. | `POST /orders` | `create_order` | A, I |
| LB-03 — Review Laboratory Order. | `POST /orders/{orderId}/review` | `review_order` | A |
| LB-04 — Register Specimen Collection. | `POST /specimens/{specimenId}/collection` | `transition_specimen (COLLECTED)` | B |
| LB-05 — Identify Laboratory Specimen. | `POST /orders/{orderId}/specimens, POST /specimens/{specimenId}/replacement` | `register_specimen, replace_specimen` | B, I |
| LB-06 — Confirm Specimen Receipt. | `POST /specimens/{specimenId}/receipt` | `transition_specimen (RECEIVED)` | B |
| LB-07 — Accept or Reject Specimen. | `POST /specimens/{specimenId}/evaluation` | `transition_specimen (ACCEPTED ose REJECTED)` | B |
| LB-08 — Start Laboratory Processing. | `POST /items/{itemId}/processing, POST /processing/{processingId}/start` | `prepare_processing, start_processing` | C, D |
| LB-09 — Record Laboratory Result. | `POST /items/{itemId}/results, POST /result-versions/{versionId}/submission` | `record_result, submit_result` | E |
| LB-10 — Verify Laboratory Result. | `POST /result-versions/{versionId}/verification` | `verify_result` | F |
| LB-11 — Release Verified Result. | `POST /result-versions/{versionId}/release` | `release_result` | F, G |
| LB-12 — Correct Previously Released Result. | `POST /items/{itemId}/corrections` | `correct_result` | G, H |
| LB-13 — Review Laboratory Order History. | `GET /orders/{orderId}/history, GET /specimens/{specimenId}/custody` | `read_api_history, read_api_custody` | B, H, I |

## Matrica LAB-API-01–20

| Kriteri origjinal | Implementimi, HTTP dhe SQL | Lejet dhe konteksti | Prova pozitive | Prova negative, garancia dhe kufizimet | Statusi |
| --- | --- | --- | --- | --- | --- |
| LAB-API-01 — Production Laboratory Management module. | `LaboratoryManagementModule` dhe kontrollorët e rinj HTTP. Rutinat autoritative janë në inventarin HTTP–SQL. | Bearer, anëtarësi aktive, kontekst spitalor dhe lejet individuale të metodave. | Artefakti i kompiluar shërben të 37 operacionet. [J](../../backend/test/database/laboratory.db-spec.ts#L4470) | Swagger, JSON publik dhe rrugët e provave kthyen 404. | PASS |
| LAB-API-02 — Authorized Laboratory catalog and test-definition retrieval. | `GET /departments/{departmentId}/catalog`, `GET /catalog/revisions/{testRevisionId}/components` → `read_api_catalog`, `read_components`. | `laboratory.catalog.read`, staf aktiv në spital, katalog i departamentit dhe revizion i publikuar. | Faqe me katalog, komponentë dhe njësi të konfiguruara. [A](../../backend/test/database/laboratory.db-spec.ts#L3269) | Rezultatet e katalogut përjashtojnë testet joaktive dhe dimensionet e huaja. [Katalogu native](../../backend/test/database/laboratory.db-spec.ts#L1115) | PASS |
| LAB-API-03 — Authorized Laboratory order and order-item management. | `POST /orders`, `POST /orders/{orderId}/items`, `POST /orders/{orderId}/review` → `create_order`, `add_order_item`, `review_order`. | `laboratory.order.create` për mjekun Care dhe `laboratory.order.review` për laboratorin e porosisë. | Porosia, artikulli shtesë, varësia dhe shqyrtimi mbajnë versionet. [A](../../backend/test/database/laboratory.db-spec.ts#L3269) | Çelësi i njëjtë me ngarkesë të ndryshuar refuzohet. Artikujt pas shqyrtimit kontrollohen nga SQL. | PASS |
| LAB-API-04 — Patient, encounter and requesting-professional integrity. | `POST /orders`, `GET /orders/{orderId}` → `create_order`, `read_api_orders`. | Mjeku i caktuar, departamenti burimor dhe episodi aktual. `laboratory.order.create` dhe `laboratory.order.read`. | Identitetet e pacientit, episodit dhe mjekut përputhen në përgjigje. [A](../../backend/test/database/laboratory.db-spec.ts#L3269) | Administratori klinikisht i paautorizuar dhe spitali i huaj refuzohen. [I](../../backend/test/database/laboratory.db-spec.ts#L3777) | PASS |
| LAB-API-05 — Authorized specimen collection and identity integrity. | `POST /orders/{orderId}/specimens` dhe `POST /specimens/{specimenId}/collection` → `register_specimen` dhe `transition_specimen`. | `laboratory.specimen.register` dhe `laboratory.specimen.collect` me Care aktual të departamentit burimor. | Identifikuesi dhe aktori i koleksionit ruhen. [B](../../backend/test/database/laboratory.db-spec.ts#L3353) | Pacienti i gabuar, mostra e një porosie tjetër dhe faza paraardhëse e gabuar refuzohen. [C–D](../../backend/test/database/laboratory.db-spec.ts#L3688) | PASS |
| LAB-API-06 — Specimen chain-of-custody and transfer integrity. | `POST /specimens/{specimenId}/handover`, `/transfer`, `GET /specimens/{specimenId}/custody` → `transition_specimen`, `read_api_custody`. | `laboratory.specimen.handover` për transferimin, `laboratory.history.read` në Care ose laborator. | Historiku ruan fazat, kohët, aktorin dhe departamentet. [B](../../backend/test/database/laboratory.db-spec.ts#L3353) | Marrja përpara transferimit dhe accession-i i ndryshuar refuzohen. | PASS |
| LAB-API-07 — Specimen acceptance, rejection and replacement lifecycle. | `POST .../receipt`, `POST .../evaluation`, `POST .../replacement` → `transition_specimen`, `replace_specimen`. | `laboratory.specimen.receive` dhe `laboratory.specimen.evaluate` për laboratorin. `laboratory.specimen.replace` për Care. | Origjinali i refuzuar dhe lidhja e zëvendësimit mbeten të dukshme. [B](../../backend/test/database/laboratory.db-spec.ts#L3353) | Mostra e refuzuar nuk përgatitet për përpunim. Zëvendësimi kërkon një refuzim të vlefshëm. | PASS |
| LAB-API-08 — Canonical Equipment eligibility and reservation integration. | `POST /items/{itemId}/processing` → `prepare_processing`, `equipment_version` dhe `hospitalflow_equipment.acquire`. | `laboratory.processing.execute`, `laboratory.equipment.reserve` me aset dhe caktim aktual në laborator. | Rezervimi përdor ID-në dhe mbajtjen kanonike LABORATORY. [C–D](../../backend/test/database/laboratory.db-spec.ts#L3688) | Aseti UNKNOWN dhe alokimi i dytë i papajtueshëm refuzohen. | PASS |
| LAB-API-09 — Authorized Laboratory processing lifecycle. | `POST /items/{itemId}/assignments`, `/response`, `POST /processing/{processingId}/start`, `/finish` → `assign_processing`, `respond_assignment`, `start_processing`, `finish_processing`. | `laboratory.processing.assign`, `laboratory.processing.accept` dhe `laboratory.processing.execute` sipas metodës. Teknik aktual dhe mostër e pranuar. | Puna manuale dhe puna me rezervim përdorin lifecycle-in native. [A](../../backend/test/database/laboratory.db-spec.ts#L3269) [C–D](../../backend/test/database/laboratory.db-spec.ts#L3688) | Oferta e revokuar dhe përpunimi i mostrës së gabuar refuzohen. [I](../../backend/test/database/laboratory.db-spec.ts#L3777) | PASS |
| LAB-API-10 — Equipment interruption and active-use responsibility safeguards. | `GET /items/{itemId}/processing` dhe `POST /processing/{processingId}/interruption` → `read_api_processing`, `record_interruption`. | `laboratory.order.read` për laboratorin. `laboratory.processing.execute` për teknikun me mbajtjen e vet. | Kufizimi përmes Equipment shfaq INTERRUPTION_REQUIRED. Ndërprerja mban rezervimin. [C–D](../../backend/test/database/laboratory.db-spec.ts#L3688) | Përfundimi, anulimi i përgatitjes dhe regjistrimi i rezultatit refuzohen gjatë përgjegjësisë së papërfunduar. | PASS |
| LAB-API-11 — Authorized result registration and numeric precision integrity. | `POST /items/{itemId}/results` dhe `GET /items/{itemId}/results` → `record_result`, `read_api_versions`. | `laboratory.result.record` me caktim për përgatitësin dhe specializim për leximin verifikues. | DECIMAL(38,18) ruan të 38 shifrat si tekst. Prova përfshin tipat e tjerë të katalogut. [E](../../backend/test/database/laboratory.db-spec.ts#L3467) | Numri JSON, shkalla me 19 dhjetore dhe njësia e gabuar refuzohen. | PASS |
| LAB-API-12 — Immutable result-version and historical evidence integrity. | `GET /items/{itemId}/results` dhe `GET /orders/{orderId}/releases?includeHistory=true` → `read_api_versions`, `read_api_releases`. | `laboratory.result.record` për evidencën e autorizuar të laboratorit. `laboratory.result.read.released` dhe Care për publikimet. | Versionet, refuzimet dhe publikimet historike ruajnë identifikuesit dhe vlerat. [G](../../backend/test/database/laboratory.db-spec.ts#L3550) | Drafti i padorëzuar i përgatitësit nuk shfaqet për verifikuesin. [F](../../backend/test/database/laboratory.db-spec.ts#L3500) | PASS |
| LAB-API-13 — Independent result verification and unauthorized self-verification prevention. | `POST /result-versions/{versionId}/verification` → `verify_result` dhe verifikimi native Workflow. | `laboratory.result.verify`, specialist aktiv i testit i ndryshëm nga autori. | Refuzimi ruhet dhe versioni i korrigjuar verifikohet veçmas. [F](../../backend/test/database/laboratory.db-spec.ts#L3500) | Vetëverifikimi, verifikimi i versionit të vjetruar dhe publikimi para verifikimit refuzohen. | PASS |
| LAB-API-14 — Authorized exact-version result release. | `POST /result-versions/{versionId}/release` → `release_result_with_acknowledgement`. | `laboratory.result.release`, specialist në kontekst, aktor i ndryshëm nga autori dhe miratimi ekzakt. | Publikimi lidhet me versionin verifikuar dhe shfaqet për Care. [G](../../backend/test/database/laboratory.db-spec.ts#L3550) | Publikimi pa vendim pozitiv dhe leximi nga mjeku i palidhur refuzohen. | PASS |
| LAB-API-15 — Result correction and re-verification integrity. | `POST /items/{itemId}/corrections` dhe dorëzimi, verifikimi e publikimi ekzakt → `correct_result`, `submit_result`, `verify_result`, `release_result_with_acknowledgement`. | `laboratory.result.correct` dhe përgatitësi i caktuar. Role të pavarura për vendimin dhe botimin. | Korrigjimi ruan versionin e mëparshëm dhe publikimin e tij. [G](../../backend/test/database/laboratory.db-spec.ts#L3550) | Korrigjimi i paverifikuar nuk publikohet. Mbyllja refuzohet me korrigjim pezull. Ripublikimi ruan politikën dhe refuzon heqjen e saj. [Prova](../../backend/test/database/laboratory.db-spec.ts#L4355) | PASS |
| LAB-API-16 — Clinical acknowledgement and effective-result version protection. | `POST /releases/{releaseId}/acknowledgement` dhe `GET /orders/{orderId}/releases` → `acknowledge_result`, `read_api_releases`. `close_order` kontrollon detyrimet efektive në transaksion. | `laboratory.result.acknowledge`, Care aktual dhe publikim efektiv ekzakt. Specialisti i publikimit deklaron politikën. | Mbyllja kalon pasi çdo publikim i detyrueshëm ka konfirmimin e vet. Publikimi me deklaratë `false` mbyllet sipas kushteve native. [Provat HTTP](../../backend/test/database/laboratory.db-spec.ts#L4156) | Leximi dhe konfirmimi Communication nuk plotësojnë detyrimin Laboratory. Refuzohen mbyllja me detyrime pezull, konfirmimi i versionit të zëvendësuar dhe heqja e politikës gjatë korrigjimit. Historiku i riprodhimit P14.03.01 ruhet. [Evidenca P14.03.02](#evidenca-aj-dhe-lab-api-16) | PASS |
| LAB-API-17 — Authorized Laboratory history, order completion and cancellation safeguards. | `GET /orders/{orderId}/history`, `POST /orders/{orderId}/completion`, `POST /items/{itemId}/cancellation` → `read_api_history`, `close_order`, `cancel_api_item`. | `laboratory.history.read`, `laboratory.order.complete`, `laboratory.order.cancel` dhe konteksti përkatës. | Porosia me artikuj të zgjidhur mbyllet. Anulimi i papërpunuar ruan historinë. [A](../../backend/test/database/laboratory.db-spec.ts#L3269) [H](../../backend/test/database/laboratory.db-spec.ts#L3616) | Detyrat, korrigjimet, kujdestaria e pazgjidhur dhe konfirmimet e detyrueshme pezull refuzohen. Episodi ruan mbrojtjen Care. [Mbyllja native](../../backend/test/database/laboratory.db-spec.ts#L2593) | PASS |
| LAB-API-18 — Contextual authorization, privacy and hospital isolation. | `LaboratoryReadsService`, `LaboratoryCommandsService` dhe SQL i mbrojtur. | Beareri, anëtarësia, lejet, departamenti, Care, specializimi dhe caktimi sipas burimit. | Projeksioni autorizon aktorin e duhur dhe kufizon fushat. [I](../../backend/test/database/laboratory.db-spec.ts#L3777) | Spitali i huaj, anëtarësia e pezulluar, caktimi i revokuar dhe cursor-i i subjektit tjetër refuzohen. | PASS |
| LAB-API-19 — Transactional, concurrency, idempotency, audit and cross-domain integrity. | Mutacionet e `ContextualOperationService`, idempotenca native dhe kufijtë e rezervimit të Equipment. | Riverifikim në transaksion, version dhe aktor i autorizuar para riprovimit. | Gara e shkrimit pranon vetëm një komandë. Riprovimi me të njëjtin çelës kthen rezultatin. [I](../../backend/test/database/laboratory.db-spec.ts#L3777) [C–D](../../backend/test/database/laboratory.db-spec.ts#L3688) | Konflikti i versionit ose ngarkesës refuzohet. Dështimi i outbox-it rikthen shkrimet dhe çelësin. [Rollback](../../backend/test/database/laboratory.db-spec.ts#L3863) | PASS |
| LAB-API-20 — Production API, OpenAPI, complete regression and P14.04 handoff. | OpenAPI 3.1.2, 37 operacionet e artefaktit, regjistri i migrimeve dhe dorëzimi Radiology. | Artefakt runtime-only, role sintetike, instalim i izoluar dhe filtrat realë HTTP. | Regresioni, katalogu dhe kontratat OpenAPI verifikohen. [J](../../backend/test/database/laboratory.db-spec.ts#L4470) | Readiness refuzon databazën e ndalur. Validimi fizik, klinik dhe LIS mbeten jashtë evidencës. | PASS |

## Evidenca e validimit

| Inventari | P14.02 | P14.03 |
| --- | ---: | ---: |
| Teste unitare të kaluara | 291 | 293 |
| Teste HTTP E2E të kaluara | 258 | 258 |
| Teste PostgreSQL të kaluara | 781 | 786 |
| Totali i testeve të kaluara | 1,330 | 1,337 |
| Teste të dështuara / të anashkaluara | 0 / 0 | 0 / 0 |
| Operacione HTTP / rrugë OpenAPI | 352 / 306 | 389 / 338 |
| Migrime / skema të domenit | 37 / 17 | 38 / 17 |
| Tabela me RLS / politika | 249 / 265 | 249 / 265 |
| FK / kufizime të tjera / indekse | 638 / 3,174 / 856 | 638 / 3,174 / 856 |
| Role IAM / leje / lidhje rol–leje | 23 / 340 / 778 | 23 / 340 / 778 |
| Funksione runtime / identity-sync / worker | 526 / 5 / 9 | 535 / 5 / 9 |
| Lidhje transaksionale | 293 | 330 |
| Gjetje npm të gjitha / runtime | 0 / 0 | 0 / 0 |

Krahasimi i rezultateve Vitest sipas skedarit, suitës dhe emrit verifikoi 1,330 identitetet historike. OpenAPI 3.1.2 ruan të 352 operacionet, rrugët paraprake, skemat dhe autorizimin. Nga 37 operacionet shtesë, 11 janë GET dhe 26 POST në 32 rrugë.

Krahasimi live i PostgreSQL 18 ruan tetë struktura të katalogut, përfshirë politikat, kufizimet dhe indekset. Manifesti ruan 540 hyrjet e funksioneve paraprake me të njëjtat signatura dhe privilegje. U verifikuan bajtët e 37 migrimeve paraprake dhe atributi Git `-text` për 38 migrimet. SHA-256 i migrimit 37 është `323dda28e4d9c16a816f1cb5148c25c8867d4067cc8679684015800cba004e57`. SHA-256 i migrimit 38 është `e4cc90ca1799d5c0cdcb212fead5921a58e3310ec50d5c148d0a33b6b16369d0`.

Artefakti përmban 132 pako runtime dhe 1,281 skedarë të kompiluar identikë me `backend/dist`. SHA-256 i inventarit të skedarëve është `3f8ca245a595f474cf54bda3c447b4dca81410bc78ceeceae698c39af2977ed7`. Provat A–J nisën `dist/main.js` me `NODE_ENV=production`, me principalin e kufizuar, PostgreSQL në loopback dhe autentikim sintetik HTTPS. Një përgjigje e suksesshme për çdo operacion u verifikua kundrejt OpenAPI. Liveness dhe readiness dhanë 200 me databazën aktive. Pas ndalimit të instancës sintetike, readiness dha 503 dhe liveness vazhdoi me 200. Rrugët publike të Swagger, OpenAPI dhe probe dhanë 404.

### Komandat dhe kodet përfundimtare

Komandat e backend-it u ekzekutuan nga `backend`. Argumentet e path-eve më poshtë shënojnë skedarë të raportimit ose artefakte të izoluara në temp. Komanda mobile u ekzekutua nga `mobile` dhe komandat Git nga rrënja. `POSTGRES_BIN` tregonte PostgreSQL 18 dhe `HOSPITALFLOW_P1403_RUNTIME_ARTIFACT` tregonte kopjen finale runtime.

| Komanda | Kodi | Rezultati |
| --- | ---: | --- |
| `npm.cmd run build` | 0 | NestJS dhe prebuild `npm run prisma:generate`, Prisma Client 7.10.1. |
| `npm.cmd run lint` | 0 | Lint backend me kontroll tipesh. |
| `node node_modules/typescript/bin/tsc --noEmit --incremental false` | 0 | TypeScript backend. |
| `node node_modules/typescript/bin/tsc --noEmit` | 0 | TypeScript mobile. |
| `npm.cmd run prisma:validate` | 0 | Schema Prisma. |
| `node scripts/openapi.mjs generate`, `validate` dhe `check` | 0 secila | Gjenerim, validim dhe përputhja me burimin. |
| `node scripts/generate-permission-catalog.mjs --check` | 0 | 340 leje. |
| `node scripts/inspect-transaction-bindings.mjs` | 0 | 330 lidhje, 37 të reja. |
| `npm.cmd run prepare:runtime -- <artifact>` | 0 | Përgatitja e artefaktit final. |
| `npm.cmd ci --omit=dev --offline --no-audit --no-fund --cache <npm-cache>` | 0 | 132 pako runtime. |
| `node node_modules/vitest/vitest.mjs run --maxWorkers 2 --reporter json --outputFile <reports>/unit-final.json` | 0 | 293 teste. |
| `node node_modules/vitest/vitest.mjs run --config vitest.config.e2e.ts --maxWorkers 2 --reporter json --outputFile <reports>/http-final.json` | 0 | 258 teste. |
| `node node_modules/vitest/vitest.mjs run --config vitest.config.db.ts --maxWorkers 5 --reporter dot --reporter json --outputFile <reports>/postgres-final.json` | 0 | 786 teste. |
| `node node_modules/prisma/build/index.js migrate deploy` dhe `migrate deploy --config <stage>` | 0 secila | Instalimi i pastër, përmirësimi nga 37 në 38 dhe përsëritja pa ndryshime. |
| `node node_modules/prisma/build/index.js migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | 0 | Skema e instancës sintetike përputhet me Prisma. |
| `npm.cmd audit --json --registry https://registry.npmjs.org` dhe `npm.cmd audit --omit=dev --json --registry https://registry.npmjs.org` | 0 secila | 0 gjetje në të gjitha kategoritë. |
| `node <reports>/catalog.mjs <reports>/catalog.json` | 0 | Katalogu live para/pas, përmirësimi 37 → 38, përsëritja dhe diff-i. |
| `node <reports>/verify-final.mjs <reports> <p14.02-reports> <artifact> final` | 0 | Identitetet e testeve dhe krahasimet e kontratave, migrimeve, katalogut dhe artefaktit. |
| `git --no-optional-locks diff --check`, `git fsck --full --strict --no-dangling` dhe `git --no-optional-locks status --short --branch --untracked-files=all` | 0 secila | Kontrolli i ndryshimeve dhe integriteti Git. |

### Dështimet e vërejtura dhe korrigjimet

- Nisja fillestare e `initdb` në sandbox u refuzua nga Windows. Ekzekutimi i autorizuar jashtë sandbox-it përdori vetëm instanca në loopback dhe të dhëna sintetike. Dy auditimet npm u riprovuan pas refuzimit fillestar të rrjetit. Të dyja përfunduan me kod 0.
- Prova e parë e synuar doli me kod 1 me 11 kalime dhe 3 dështime në testet e përzgjedhura. Eventi i konfirmimit i referohej ID-së së konfirmimit, ndërsa prova priste ID-në e publikimit. Anëtarësia e pezulluar ktheu 403 për anëtarësinë e pezulluar. Prova e inventarit pa 36 operacione pasi prova e lifecycle-it ndaloi para mbylljes. U korrigjuan pritshmëritë dhe u përdor `close()` për mbylljen e ofruesit sintetik. Riprovimi i synuar kaloi 5 nga 5 dhe ekzekutoi 37 nga 37 operacionet.
- Regresioni i parë HTTP kaloi 257 teste dhe dështoi në listën ekzakte të rrugëve OpenAPI. Lista u zgjerua me 32 rrugët e regjistruara Laboratory. Testi për rrugët e padokumentuara dhe të provave vazhdon të përdorë listë të mbyllur. Për artefaktin final, përgatitja fillestare kërkoi krijimin e direktorisë së përkohshme prind dhe u riprovua me sukses.
- Regresioni i parë i plotë PostgreSQL kaloi 785 teste dhe dështoi në kontrollin ekzakt të rutinave `SECURITY DEFINER`. Ai ende priste 35 funksione. Në listë u shtuan tetë projeksionet dhe rutina e re e anulimit, me të njëjtat kontrolle për runtime, aksesin anonim, identity-sync dhe `search_path`. U ekzekutua sërish suita e plotë.

## Skedarët e paketës dhe gjendja Git

| Fusha | Skedarët |
| --- | --- |
| Moduli i ri në `backend/src/modules/laboratory-management` | `laboratory-commands.service.spec.ts`, `laboratory-commands.service.ts`, `laboratory-contracts.ts`, `laboratory-management.module.ts`, `laboratory-order-commands.controller.ts`, `laboratory-processing-commands.controller.ts`, `laboratory-reads.controller.ts`, `laboratory-reads.service.ts` |
| Migrimi dhe kontrata e re | `backend/prisma/migrations/20261207130000_integrate_laboratory_management_contracts/migration.sql` dhe `docs/architecture/laboratory-management-api.md` |
| Integrimi dhe ndihmësit | `backend/src/app.module.ts`, `backend/scripts/inspect-transaction-bindings.mjs`, `backend/test/database/postgres-fixture.ts`, `backend/test/support/compiled-api-runtime.ts` |
| `backend/test` me prapashtesë `.e2e-spec.ts` | `ambulance-management`, `ambulance-transport`, `appointment-management`, `cleaning-management`, `doctor-management`, `internal-transport`, `nursing`, `openapi`, `patient-management` |
| `backend/test/database` me prapashtesë `.db-spec.ts` | `ambulance`, `ambulance-management`, `ambulance-transport`, `appointment`, `appointment-management`, `authorization`, `care`, `cleaning-management`, `communication`, `coordination`, `database-integration`, `doctor-management`, `emergency-dispatch`, `emergency-handover`, `emergency-team`, `equipment-management`, `hospital`, `identity-sync`, `laboratory`, `nursing`, `nutrition`, `patient-management`, `pharmacy`, `radiology`, `shared-contract-integration`, `transport-destination`, `workflow` |
| Dokumentacioni dhe kontratat | `AGENTS.md`, `backend/prisma/migrations/README.md`, `overview.md`, `laboratory-coordination.md`, `backend-database-contracts.md`, `database-integration.md`, `openapi.json` dhe `database-operation-manifest.json` |

`feature/hospitalflow-one-architecture` mbetet në checkpoint-in `ea0aa30c6617146b0147b90ad844130cd399ea6e`, `ahead 1` ndaj referencës lokale origin. Staging është bosh. Ndryshimet e P14.02 dhe P14.03 ruhen në working tree. SHA-256 i `mobile/src/app/index.tsx` dhe `mobile/src/services/api/client.ts` përputhen me bazën fillestare. Publikimi GitHub është `PENDING_NETWORK`.

## Kufizimet

Politika për konfirmim të detyrueshëm para mbylljes, trajtimi i rezultateve pas mbylljes së episodit dhe dispozicioni i kujdestarisë pas një ndërprerjeje teknike kërkojnë kontrata të miratuara. Evidenca laboratorike është sintetike. Integrimi LIS, pajisjet fizike, procedurat institucionale dhe pranimi klinik mbeten fusha të validimit të veçantë.

## P14.03.01 — Politika e konfirmimit dhe pranimi

Ky seksion dokumenton gjendjen historike me 38 migrime. Vendimi dhe sjellja e migrimit 39 përshkruhen te [P14.03.02](#p140302--politika-eksplicite-për-konfirmimin-e-publikimit-efektiv).

### Boshllëku i riprodhuar

Me 38 migrime në PostgreSQL 18 dhe principalin `hospitalflow_runtime`, `close_order` ktheu porosinë në `COMPLETED` kur rezultati efektiv ende kishte `acknowledged_at = NULL`. Kjo ndodhi edhe për një publikim të shënuar `important=true`, me politikë aktive Communication që kishte `mandatory=true` dhe `ack_seconds`. Të dy marrësit e njoftimit kishin afat konfirmimi dhe asnjëri ende nuk e kishte konfirmuar njoftimin. Prova e mbylljes në këtë rast u krye brenda një transaksioni të rikthyer për ta ruajtur skenarin e njoftimeve. Prova HTTP e mbylljes pa konfirmim persisti `COMPLETED` në porosinë sintetike. [Prova me politikën e njoftimeve](../../backend/test/database/laboratory.db-spec.ts#L2176) · [Mbyllja përmes HTTP](../../backend/test/database/laboratory.db-spec.ts#L3908)

Fusha `result_releases.important` sinjalizon rëndësinë e deklaruar nga specialisti dhe mundëson ngjarjen `laboratory.result.important_notice`. `policy_revisions.mandatory` dhe `ack_seconds` rregullojnë detyrimet e marrësit të njoftimit. `hospitalflow_communication.acknowledge` shkruan `recipients.acknowledged_at`. `hospitalflow_laboratory.acknowledge_result` shkruan në `laboratory.acknowledgments` sipas `release_id` dhe aktorit klinik. Njoftimi mund të materializohet në mënyrë asinkrone dhe politika e tij mund të ndryshojë veçmas nga versioni i rezultatit. Testet konfirmojnë se konfirmimi i njoftimit nuk krijon konfirmim klinik. [Kontrata Laboratory](../../backend/prisma/migrations/20261202130000_create_laboratory_coordination/migration.sql#L1582) · [Kontrata Communication](../../backend/prisma/migrations/20261204130000_create_communication_foundation/migration.sql#L1339)

### Sjellja autoritative dhe zbatueshmëria

Baza aktuale nuk identifikon cilat publikime i nënshtrohen një kushti klinik për mbylljen. Një portë e bazuar në `important`, në afatin e njoftimit ose në të gjitha publikimet do të kthente një zgjedhje tjetër operative në një rregull të ri klinik. P14.03.01 ruan rutinat dhe kontratat aktuale. Ndryshimet e paketës janë testet e regresionit dhe dokumentimi i vendimit që mungon. Inventari përfundon në migrimin 38.

| Veprimi | Kontrata dhe autorizimi |
| --- | --- |
| Publikimi | `POST /result-versions/{versionId}/release` → `release_result`. Kërkon `laboratory.result.release`, specialist të autorizuar dhe miratim të versionit ekzakt. |
| Leximi | `GET /orders/{orderId}/releases` → `read_api_releases`. Kërkon `laboratory.result.read.released` dhe Care aktual. Nuk ndryshon evidencën e konfirmimit. |
| Konfirmimi klinik | `POST /releases/{releaseId}/acknowledgement` → `acknowledge_result`. Kërkon `laboratory.result.acknowledge`, rol dhe caktim Care aktual dhe publikimin efektiv ekzakt. Një kërkesë e re për publikim të zëvendësuar jep `409`. Riprova e një konfirmimi të kryer ruan rezultatin e tij historik dhe nuk konfirmon publikimin e ri. |
| Mbyllja e koordinimit | `POST /orders/{orderId}/completion` → `close_order`. Kërkon `laboratory.order.complete` dhe laboratorin e porosisë, version aktual, artikuj të publikuar ose të anuluar dhe korrigjime të zgjidhura. Konfirmimi klinik nuk është parakusht në këtë kontratë. |
| Përfundimi teknik dhe Care | `finish_processing` zgjidh përpunimin dhe, kur zbatohet, liron pajisjen sipas rezervimit. `lock_order` kyç episodin, kërkesën dhe porosinë. Care mbron mbylljen e episodit kur ka përgjegjësi të hapura ose korrigjim pezull. |

Rrugët më lart përdorin prefiksin `/api/v1/hospitals/laboratory`. OpenAPI, statuset, formatet e përgjigjeve dhe privilegjet janë identike me P14.03. Frontend-i vazhdon të shfaqë konfirmimin nga fusha e publikimit efektiv dhe të përdorë komandën e posaçme për ta regjistruar.

Vendimi që kërkohet duhet të përcaktojë **burimin autoritativ të detyrimit për çdo publikim efektiv** dhe **aktorin ose grupin që e plotëson**. Kjo përfshin mënyrën e ruajtjes së zbatueshmërisë kur politika ndryshon, sjelljen për porositë historike dhe zbatimin te versionet e korrigjuara. Konfirmimi historik mbetet i lidhur me publikimin e vet. Trajtimi pas mbylljes së episodit, rezultatet e vonuara dhe dispozicioni fizik mbeten tema të veçanta të qeverisjes.

### Skenarët A–J

| Skenari | Evidenca dhe statusi |
| --- | --- |
| A | `PASS`. Specialisti publikoi rezultatin e verifikuar ndërsa konfirmimi ishte bosh. |
| B | `PASS`. Leximi nuk shkroi konfirmim dhe nuk rriti versionin. |
| C | `BLOCKED`. Mbyllja u riprodhua, por një rast me detyrim klinik për mbyllje nuk mund të konfigurohet përmes kontratës aktuale. |
| D | `PASS`. Aktori Care konfirmoi publikimin efektiv dhe u ruajt lidhja ekzakte. |
| E | `BLOCKED` për kushtin e detyrueshëm. Mbyllja sipas parakushteve native dhe pas konfirmimit është e provuar. |
| F | `PASS`. Publikimi i ri mbeti i pakonfirmuar edhe kur publikimi pararendës kishte konfirmim. |
| G | `PASS`. U refuzuan mjeku i palidhur, infermieri me caktim të përfunduar, laboratori i gabuar dhe anëtari i pezulluar. |
| H | `PASS`. Korrigjimi, konfirmimi dhe mbyllja me të njëjtin version pranuan vetëm një komandë. Korrigjimi pezull dhe konfirmimi i vjetruar respektuan kufijtë native. |
| I | `PASS`. Dështimi i vonë i outbox-it për konfirmim dhe mbyllje riktheu versionin, statusin, konfirmimin, auditin dhe çelësat. Riprovat ruajtën përgjigjet. |
| J | `PASS`. Provat ruajtën përpunimin, lirimin e pajisjes, kujdestarinë, publikimin, korrigjimet dhe kontratat Care. |

[Provat HTTP A, B, G dhe J](../../backend/test/database/laboratory.db-spec.ts#L3908) · [Provat D, F dhe H](../../backend/test/database/laboratory.db-spec.ts#L3992) · [Prova e rollback-ut I](../../backend/test/database/laboratory.db-spec.ts#L4074)

P14.03.01 dhe pranimi i konsoliduar P14.03 mbeten `PARTIAL` me `LAB-API-16` të hapur. Katalogu origjinal i 20 kritereve dhe hartëzimi historik `LB-01`–`LB-13` ruhen më sipër. Dorëzimi teknik për Radiology mbetet i vlefshëm me kufizimin e dokumentuar.

### Regresioni dhe inventari përfundimtar

| Inventari | Para | Pas |
| --- | ---: | ---: |
| Teste unitare të kaluara | 293 | 293 |
| Teste HTTP E2E të kaluara | 258 | 258 |
| Teste PostgreSQL të kaluara | 786 | 789 |
| Gjithsej të kaluara | 1,337 | 1,340 |
| Dështime / anashkalime | 0 / 0 | 0 / 0 |
| Operacione HTTP / rrugë OpenAPI | 389 / 338 | 389 / 338 |
| Migrime / skema të domenit | 38 / 17 | 38 / 17 |
| Tabela me RLS / politika | 249 / 265 | 249 / 265 |
| FK / kufizime të tjera / indekse | 638 / 3,174 / 856 | 638 / 3,174 / 856 |
| Role / leje / lidhje rol–leje | 23 / 340 / 778 | 23 / 340 / 778 |
| Funksione runtime / identity-sync / worker | 535 / 5 / 9 | 535 / 5 / 9 |
| Lidhje transaksionale | 330 | 330 |
| Gjetje npm, të gjitha / runtime | 0 / 0 | 0 / 0 |

Të 1,337 identitetet paraprake ruhen sipas skedarit, suitës dhe titullit. Shtesat përbëhen nga tre skenarë HTTP me PostgreSQL, të numëruar vetëm te suita PostgreSQL. U zgjerua edhe prova ekzistuese e njoftimit pa ndryshuar identitetin ose pohimet e saj. Të 389 kontratat HTTP dhe manifesti i databazës ruajnë të njëjtët bajtë. U verifikuan të gjitha 38 gjurmët SHA-256 dhe atributi Git `-text`. Migrimi i fundit është `20261207130000_integrate_laboratory_management_contracts` me SHA-256 `e4cc90ca1799d5c0cdcb212fead5921a58e3310ec50d5c148d0a33b6b16369d0`.

Artefakti runtime ka 132 pako dhe 1,281 skedarë. SHA-256 i inventarit të artefaktit është `3f8ca245a595f474cf54bda3c447b4dca81410bc78ceeceae698c39af2977ed7` dhe përputhet me P14.03. Testet me të dhëna sintetike nisën `dist/main.js` me `NODE_ENV=production`, PostgreSQL 18 në loopback dhe autentikim sintetik HTTPS. Operacionet Laboratory vazhduan të verifikohen kundrejt OpenAPI 3.1.2. Provat e prodhimit ruajnë kontrollet e readiness, liveness dhe përjashtimit të rrugëve të provave.

| Komandat e ekzekutuara | Kodi |
| --- | ---: |
| `npm.cmd run build` dhe `prisma generate` nga prebuild | 0 |
| `npm.cmd run lint` | 0 |
| `node node_modules/typescript/bin/tsc --noEmit --incremental false` në backend dhe `node node_modules/typescript/bin/tsc --noEmit` në mobile | 0 secila |
| `npm.cmd run prisma:validate` | 0 |
| `node scripts/openapi.mjs generate`, `validate` dhe `check` | 0 secila |
| `node scripts/generate-permission-catalog.mjs --check` dhe `node scripts/inspect-transaction-bindings.mjs` | 0 secila |
| `npm.cmd run prepare:runtime -- <artifact>` dhe `npm.cmd ci --omit=dev --offline --no-audit --no-fund --cache <npm-cache>` në artefakt | 0 secila |
| `node node_modules/vitest/vitest.mjs run --maxWorkers 2 --reporter json --outputFile <reports>/unit-final.json` | 0 |
| `node node_modules/vitest/vitest.mjs run --config vitest.config.e2e.ts --maxWorkers 2 --reporter json --outputFile <reports>/http-final.json` | 0 |
| `node node_modules/vitest/vitest.mjs run --config vitest.config.db.ts --maxWorkers 5 --reporter dot --reporter json --outputFile <reports>/postgres-final.json` | 0 |
| `node node_modules/prisma/build/index.js migrate deploy` në instalimin nga zero, përmirësimin 37 → 38 dhe përsëritjen në loopback | 0 secila |
| `node node_modules/prisma/build/index.js migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | 0 |
| `npm.cmd audit --json --registry https://registry.npmjs.org` dhe `npm.cmd audit --omit=dev --json --registry https://registry.npmjs.org` | 0 secila |
| `node <P14.03-reports>/catalog.mjs <reports>/catalog.json` dhe `node <reports>/verify.mjs <reports> <P14.03-reports> <artifact> final` | 0 secila |
| `git --no-optional-locks diff --check`, `git fsck --full --strict --no-dangling` dhe `git --no-optional-locks status --short --branch --untracked-files=all` | 0 secila |

Për PostgreSQL, `POSTGRES_BIN` tregonte PostgreSQL 18, `HOSPITALFLOW_P1403_RUNTIME_ARTIFACT` tregonte artefaktin final dhe `HOSPITALFLOW_P1402_RUNTIME_ARTIFACT` tregonte artefaktin e verifikuar të Equipment. Raportet dhe artefaktet u krijuan në direktori të përkohshme të izoluara.

Riprodhimi fillestar me tre teste paraprake doli me kod 0. Provat e para të synuara përfunduan me tre kalime dhe një dështim me kod 1. Numërimi i fundit i testit të rollback-ut priste `bigint` JavaScript nga `pg`. Prova u bë eksplicite me `count(*)::integer` dhe krahasimin numerik të rezultatit. Verifikuesi fillestar i inventarit gjithashtu hoqi hapësirën e kolonës së parë të `git status --porcelain` gjatë normalizimit. Krahasimi përfundimtar përdor rreshtat e paprekur.

P14.03.01 përditëson `backend/test/database/laboratory.db-spec.ts` dhe këtë dokument. Checkpoint-i `ea0aa30c6617146b0147b90ad844130cd399ea6e` dhe statusi `ahead 1` ndaj referencës lokale origin ruhen në degën `feature/hospitalflow-one-architecture`. Të dy skedarët lokalë mobile dhe staging përputhen me gjendjen fillestare. Publikimi mbetet `PENDING_NETWORK`.


## P14.03.02 — Politika eksplicite për konfirmimin e publikimit efektiv

Publikimi mund të deklarojë `acknowledgementRequired: true` për detyrim ose `false` për vendimin që konfirmimi nuk kërkohet. Mungesa e fushës te një publikim pa vendim pararendës ruan klasifikimin e paspecifikuar (`NULL`). `important` kontrollon njoftimin e rëndësisë. `ack_seconds` llogarit afatin brenda Communication. Detyrimi për mbyllje buron vetëm nga deklarata Laboratory.

### Autoriteti dhe ruajtja

Specialisti me `laboratory.result.release`, specializim aktiv për testin dhe kontekstin e laboratorit, i ndryshëm nga autori i rezultatit, deklaron politikën gjatë publikimit të versionit të verifikuar. PostgreSQL ruan `acknowledgement_required` dhe `acknowledgement_policy_number` në rreshtin ekzistues të pandryshueshëm `result_releases`. Numri i politikës referon publikimin e deklaratës brenda të njëjtit spital dhe rezultat. Ai publikim ruan versionin, specialistin dhe kohën. Auditi i publikimit përmban klasifikimin dhe referencën. Migrimi nuk shton rol, leje apo tabelë.

Një aktor me `laboratory.result.acknowledge`, marrëdhënie aktive Care dhe autorizimin ekzistues mbi burimin e spitalin përdor `acknowledge_result` për publikimin efektiv ekzakt. Evidenca ekzistuese ruan aktorin, publikimin dhe kohën. Një konfirmim i autorizuar mjafton për secilin publikim të detyrueshëm. Leximi dhe konfirmimi i njoftimit në Communication përdorin evidencën e tyre.

### Mbyllja, korrigjimet dhe historiku

`close_order` kontrollon brenda transaksionit dhe nën kyçjen ekzistuese të porosisë çdo publikim efektiv. Kthen konflikt 409 kur mbetet një detyrim i pakonfirmuar. Parakushtet native për artikujt, korrigjimet dhe Workflow zbatohen gjithashtu. Publikimi, përpunimi, lirimi i pajisjes dhe kujdestaria e mostrës ecin sipas cikleve të tyre.

Ripublikimi pas korrigjimit trashëgon politikën dhe origjinën e saj. Një deklaratë që bie ndesh me vendimin pararendës refuzohet. Konfirmimi i mëparshëm ruhet në historik dhe publikimi efektiv i ri ka evidencën e vet. Migrimi lë të paspecifikuara publikimet historike. Një porosi e hapur historike mund të marrë klasifikim eksplicit kur specialisti publikon një version të ri të verifikuar në rrjedhën e autorizuar të korrigjimit. Nuk ka operacion për rishkrimin e publikimit ekzistues. Një korrigjim pas mbylljes ruan klasifikimin ekzistues dhe gjendjen e përfunduar të porosisë. Nuk krijohen evidenca retrospektive dhe nuk rihapen porosi ose episode automatikisht.

### SQL, HTTP dhe migrimi

- Migrimi 39 `20261207160000_enforce_laboratory_effective_result_acknowledgement` ka SHA-256 `c59a266540c430beb03a79630253beeb50280e0640d97413d8e34357a31e90c0`. Shton një kontroll forme dhe një FK për origjinën. Përdor indekset ekzistuese. Prisma pasqyron fushat dhe relacionin.
- Runtime ekzekuton `release_result_with_acknowledgement`. Nënshkrimi i mëparshëm `release_result` delegon me deklaratë të munguar, duke ruajtur gjurmën ekzistuese të idempotencës. `pending_result_acknowledgements` mbetet rutinë private. Kontrollet ekzistuese autorizojnë publikimin dhe projeksionet.
- POST-i ekzistues i publikimit pranon deklaratën opsionale. GET-i i publikimeve jep `acknowledgementRequired`, `acknowledgementPolicyNumber` dhe `acknowledgementSatisfied`. `acknowledgedAt` vazhdon të përfaqësojë aktorin që lexon. GET-et e porosive japin `pendingRequiredAcknowledgements`. Lista e 389 operacioneve në 338 rrugë OpenAPI ruhet.

### Evidenca A–J dhe LAB-API-16

| Skenari | Evidenca P14.03.02 |
| --- | --- |
| A, B | Specialisti publikon para konfirmimit. GET-i lexon dy publikime efektive pa ndryshuar versionin ose krijuar konfirmim. |
| C, E | Mbyllja refuzohet me dy detyrime pezull dhe pas plotësimit të vetëm njërit. Pas konfirmimit të dytë mbyllja kalon. Deklarata `false` me `important=true` lejon mbylljen sipas kushteve native. |
| D, F | Aktori Care konfirmon publikimin ekzakt. Pas korrigjimit detyrimi mbetet, ndërsa konfirmimi i vjetër është historik. Publikimi i ri kërkon konfirmimin e vet. |
| G | Refuzohen aktori i palidhur, aktori Care me caktim të përfunduar dhe spitali i huaj. Korrigjimi që kërkon heqjen e detyrimit refuzohet. |
| H | Ripublikimi, konfirmimi dhe mbyllja provohen me të njëjtin version në paralel. Mbyllja refuzohet dhe vetëm një nga dy shkrimet e tjera kalon. Riprovimi identik ruan përgjigjen dhe ngarkesa e ndryshuar refuzohet. |
| I | Mbyllja e refuzuar dhe ndryshimi i ndaluar i politikës nuk lënë pretendim idempotence. Provat e dështimit të vonë të outbox-it të P14.03.01 ruajnë kontrollin e rollback-ut për konfirmim dhe mbyllje. |
| J | Provat ekzistuese ruajnë përpunimin, lirimin e pajisjes, kujdestarinë dhe kufijtë Care. Prova Communication konfirmon njoftimin dhe verifikon se porosia me detyrim ende nuk mbyllet deri te konfirmimi Laboratory. |

Prova historike e P14.03.01 për mbylljen pa konfirmim ruhet me klasifikim të paspecifikuar. Provat e reja mbulojnë veçmas sjelljen e ndryshuar për publikimet me detyrim. [Skenarët HTTP me PostgreSQL](../../backend/test/database/laboratory.db-spec.ts#L4156) · [Ndarja nga Communication](../../backend/test/database/laboratory.db-spec.ts#L2117)

Institucioni duhet të përcaktojë kur zbatohet detyrimi, si kontrollohen deklarimet dhe si trajtohen korrigjimet pas përfundimit. Provat përdorin të dhëna sintetike dhe mbulojnë sjelljen e softuerit. Përdorimi klinik, integrimet fizike ose LIS dhe P14.04 kërkojnë miratimet përkatëse.

### Inventari para dhe pas

| Inventari | P14.03.01 | P14.03.02 |
| --- | ---: | ---: |
| Operacione HTTP / rrugë OpenAPI | 389 / 338 | 389 / 338 |
| Migrime / skema domeni | 38 / 17 | 39 / 17 |
| Tabela RLS / politika | 249 / 265 | 249 / 265 |
| FK / kufizime të tjera / indekse | 638 / 3,174 / 856 | 639 / 3,175 / 856 |
| Funksione runtime / identity-sync / worker | 535 / 5 / 9 | 536 / 5 / 9 |
| Lidhje transaksionale | 330 | 330 |
| Role / leje / lidhje rol–leje | 23 / 340 / 778 | 23 / 340 / 778 |
| Gjetje npm gjithsej / runtime | 0 / 0 | 0 / 0 |

Instalimi i bazës me 38 migrime, aplikimi i migrimit 39, riaplikimi pa migrime pezull dhe Prisma diff dhanë secili kodin 0 në PostgreSQL 18.0 të izoluar. Krahasimi me bazën lokale paraprake verifikoi SHA-256 për të 38 migrimet historike dhe të dy skedarët mobile. Përmbajtja e kompiluar në artefaktin me të cilin u kryen provat përputhet me përmbajtjen e rindërtuar.

### Korrigjimi gjatë regresionit

Ekzekutimi i parë në sandbox u ndal me kod 1 gjatë nisjes së `initdb` në Windows. Ekzekutimi në loopback jashtë sandbox-it përfundoi me 791 kalime dhe një dështim me kod 1. Testi historik i migrimit 21 aplikonte projeksionin e skemës aktuale pa hequr kolonat dhe relacionet e migrimit 39. Projeksioni tani heq vetëm katër deklaratat e reja Prisma. Kontrolli i drift-it dhe identiteti i testit ruhen. [Prova historike](../../backend/test/database/patient-self-access.db-spec.ts#L307)

Ekzekutimi i dytë kaloi testin historik, por dha kodin 1 me 781 kalime dhe 11 prova të panisura. Shtegu i artefaktit të rindërtuar nuk plotësonte konventën ekzistuese `hospitalflow-p1403-*/artifact-verified`. Riprova e plotë përdor shtegun e verifikuar dhe përmbajtjen `dist` të krahasuar bajt për bajt me artefaktin e rindërtuar.

Me shtegun e verifikuar dhe pesë worker, të 792 provat u nisën. Përfunduan 790 me sukses dhe dy dështuan, me kod 1. Prova Radiology RD-06 tejkaloi afatin e transaksionit prej 5 sekondash dhe prova e garës së porosisë Laboratory mori 503 në vend të konfliktit 409. Riprova përdor tre worker sipas konfigurimit të projektit, me të njëjtat pohime dhe afate.

### Pranimi përfundimtar

**P14.03.02 dhe P14.03 i konsoliduar — PASS inxhinierik, 20/20.** LAB-API-16 kalon me provat e deklarimit, konfirmimit ekzakt dhe mbylljes. Formulimet origjinale LAB-API-01–20 dhe gjurmueshmëria LB-01–LB-13 ruhen në matricën më sipër.

| Suita e plotë | Para | Pas | Dështime / anashkalime | Kodi |
| --- | ---: | ---: | ---: | ---: |
| Unit | 293 | 293 | 0 / 0 | 0 |
| HTTP E2E | 258 | 258 | 0 / 0 | 0 |
| PostgreSQL 18 me tre worker | 789 | 792 | 0 / 0 | 0 |
| Gjithsej | 1,340 | 1,343 | 0 / 0 | |

Krahasimi i raporteve JSON sipas skedarit, suitës dhe titullit konfirmoi ruajtjen e të 1,340 identiteteve. U shtuan tre prova PostgreSQL me rrjedha reale NestJS HTTP dhe autentikim sintetik HTTPS. Build, gjenerimi dhe validimi Prisma, lint, TypeScript backend dhe mobile, gjenerimi, validimi dhe drift-i OpenAPI, katalogu i lejeve, inventari i lidhjeve, ndërtimi dhe instalimi offline i artefaktit runtime, të dy auditimet npm dhe kontrollet Git dolën me kodin 0.

Dega lokale `feature/hospitalflow-one-architecture` mbetet në `ea0aa30c6617146b0147b90ad844130cd399ea6e`, një commit përpara referencës lokale `origin`. Staging është bosh dhe puna e paketave mbetet lokale. P14.04 ka dorëzim teknik dhe kërkon miratim të veçantë.
