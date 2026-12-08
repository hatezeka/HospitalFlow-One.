# P14.05 — Menaxhimi i farmacisë

**Pranimi lokal inxhinierik — PASS, 20/20.** Kaluan 1,359 teste në tri suitat e plota. Të 45 operacionet Pharmacy u ushtruan me artefaktin final, PostgreSQL 18 të izoluar dhe autentikim sintetik HTTPS.

## Katalogu teknik i pranimit

- PH-API-01 — Production Pharmacy Management module.
- PH-API-02 — Authorized medication catalog and revision retrieval.
- PH-API-03 — Authorized stock, lot and inventory retrieval.
- PH-API-04 — Authorized medication request and request-item management.
- PH-API-05 — Patient, encounter and requesting-professional integrity.
- PH-API-06 — Exact quantity, unit and decimal precision integrity.
- PH-API-07 — Canonical stock reservation and lot-allocation integrity.
- PH-API-08 — Concurrent inventory allocation and negative-stock prevention.
- PH-API-09 — Authorized reservation release and cancellation integrity.
- PH-API-10 — Authorized medication preparation lifecycle.
- PH-API-11 — Independent verification and immutable preparation evidence.
- PH-API-12 — Authorized medication issue and exact verified-preparation protection.
- PH-API-13 — Authorized receipt and responsibility-transfer integrity.
- PH-API-14 — Medication return and quantity-reconciliation safeguards.
- PH-API-15 — Quarantine, recall and restricted-stock protection.
- PH-API-16 — Immutable inventory ledger and compensating-entry integrity.
- PH-API-17 — Authorized history, cancellation and final closure safeguards.
- PH-API-18 — Contextual authorization, privacy and hospital isolation.
- PH-API-19 — Transactional, concurrency, idempotency, audit and cross-domain integrity.
- PH-API-20 — Production API, OpenAPI, complete regression and P14.06 handoff.

## Kontrata operative

`PharmacyManagementModule` ekspozon 18 lexime dhe 27 komanda nën `/api/v1/hospitals/pharmacy`. Identiteti dhe lejet efektive verifikohen në çdo transaksion. Rutinat PostgreSQL verifikojnë profesionistin aktiv, departamentin, marrëdhënien Care dhe burimin ekzakt. POST-et përdorin UUID për `Idempotency-Key`, SQL të fiksuar me parametra, versione kur kërkohen nga rutina dhe idempotencë native. Shkrimet kryhen pa riprovim automatik. Përgjigjet projektohen në DTO strikte. [Udhëzuesi i API-së](domain-api-implementation-guide.md)

### Katalogu, sasitë dhe inventari

Njësia, produkti, revizioni, loti dhe vendndodhja identifikohen veçmas. Konvertimet e lejuara janë ato të revizionit ekzakt. Kërkesa fikson revizionin aktiv sipas rutinës native. Vlerat numerike të stokut, faktorët dhe sasitë e porosive mbeten vargje decimale. PostgreSQL kontrollon deri në 18 shifra të plota, deri në gjashtë dhjetore dhe precizionin specifik të njësisë. Leximi i gjendjes dallon sasinë fizike, të rezervuar, të pranueshme dhe të disponueshme. Pas një kufizimi, gjendja fizike ruhet dhe disponueshmëria e papërshtatshme bëhet zero.

Rezervimi FEFO, prishja e barazive, kontrolli i skadimit në zonën lokale, bllokimet, gjenerata e sigurisë dhe kushti `on_hand >= reserved >= 0` përdorin kontratën native. Rezervimi i pjesshëm kërkon kërkesë të shprehur. Përgatitja dhe lëshimi kërkojnë sasinë e plotë sipas lifecycle-it vendas. Lirimi kërkon aktorin e caktuar dhe ruan gjurmën e rezervimit.

### Përgatitja, lëshimi dhe përgjegjësia

Përgatitja referon rezervimet e sakta, sasinë e plotë dhe profesionistin e caktuar me specializimin aktiv. Refuzimi dhe ripërgatitja mbajnë historikun. Verifikuesi i pavarur vendos për versionin efektiv. Lëshimi fikson versionin e verifikuar dhe krijon debit në regjistrin e inventarit me marrës të emërtuar. Vetëm marrësi i autorizuar regjistron pranimin e saktë ose mospërputhjen. Pranimi evidencon transferimin e përgjegjësisë. Administrimi te pacienti kërkon kontratë klinike më vete.

### Kthimi, recall dhe rakordimi

Kthimi lidhet me linjën e lëshimit, produktin, lotin dhe sasinë e kthyeshme. Stoku i kthyer regjistrohet në karantinë. Kufizimi i lotit bllokon alokimet dhe veprimet e papajtueshme dhe ruan evidencën. Heqja e kufizimit kërkon aktor tjetër, gjeneratën aktuale dhe referencën e autorizimit. Numërimi dhe korrigjimi i miratuar regjistrojnë hyrje kompensuese në ledger. Historiku i lëvizjeve mbetet i pandryshueshëm. Anulimi dhe mbyllja përdorin kushtet native të dispozicionit dhe detyrimeve të pambyllura.

### Faqosja dhe privatësia

Kursori i nënshkruar lidh subjektin, anëtarësinë, spitalin, koleksionin dhe filtrat. Faqosja ruan renditjen native dhe përdor një pozicion të nënshkruar për rutinat ekzistuese me offset. Ndryshimet konkurruese mes faqeve mund të zhvendosin pozicionet. Maksimumi i faqes është 99, me një rresht shtesë për të përcaktuar faqen pasuese brenda kufirit SQL prej 100. Autoriteti kontrollohet përsëri në çdo faqe. Historiku publik i kërkesës projekton vetëm llojin, burimin dhe kohën e ngjarjes.

## Inventari HTTP–SQL

Prefix-i është `/api/v1/hospitals/pharmacy`. Rutinat i përkasin skemës `hospitalflow_pharmacy`.

| HTTP | OpenAPI operationId | SQL | Lejet |
| --- | --- | --- | --- |
| GET `/units` | `readPharmacyUnits` | `read_units` | `pharmacy.catalog.read` |
| GET `/products` | `readPharmacyCatalog` | `read_catalog` | `pharmacy.catalog.read` |
| GET `/revisions/{revisionId}` | `readPharmacyRevision` | `read_api_revision` | `pharmacy.catalog.read` |
| GET `/revisions/{revisionId}/conversions` | `readPharmacyConversions` | `read_conversions` | `pharmacy.catalog.read` |
| GET `/departments/{departmentId}/locations` | `readPharmacyLocations` | `read_locations` | `pharmacy.inventory.read` ose `pharmacy.stock.location.manage` |
| GET `/locations/{locationId}/availability` | `readPharmacyAvailability` | `read_availability` | `pharmacy.inventory.read` |
| GET `/locations/{locationId}/ledger` | `readPharmacyLedger` | `read_ledger` | `pharmacy.inventory.read` |
| GET `/locations/{locationId}/reconciliation` | `readPharmacyReconciliation` | `verify_inventory` | `pharmacy.inventory.read` |
| GET `/locations/{locationId}/counts` | `readPharmacyCounts` | `read_counts` | `pharmacy.inventory.read` |
| GET `/lots/{batchId}/restrictions` | `readPharmacyRestrictions` | `read_restrictions` | `pharmacy.inventory.read` |
| GET `/requests` | `readPharmacyRequests` | `read_api_requests` | `pharmacy.request.read` |
| GET `/requests/{requestId}` | `readPharmacyRequest` | `read_api_requests` | `pharmacy.request.read` |
| GET `/requests/{requestId}/items` | `readPharmacyItems` | `read_items` | `pharmacy.request.read` |
| GET `/items/{itemId}/allocations` | `readPharmacyAllocations` | `read_allocations` | `pharmacy.request.read` |
| GET `/items/{itemId}/preparations` | `readPharmacyPreparations` | `read_api_preparations` | `pharmacy.history.read` |
| GET `/handovers/{handoverId}` | `readPharmacyHandover` | `read_api_custody` | `pharmacy.history.read` |
| GET `/handovers/{handoverId}/lines` | `readPharmacyHandoverLines` | `read_handover` | `pharmacy.history.read` |
| GET `/requests/{requestId}/history` | `readPharmacyHistory` | `read_history` | `pharmacy.history.read` |
| POST `/units` | `configureUnitPharmacy` | `configure_unit` | `pharmacy.catalog.manage` |
| POST `/products` | `configureProductPharmacy` | `configure_product` | `pharmacy.catalog.manage` |
| POST `/products/{productId}/revisions` | `publishProductPharmacy` | `publish_product` | `pharmacy.catalog.manage` |
| POST `/departments/{departmentId}/locations` | `configureLocationPharmacy` | `configure_location` | `pharmacy.stock.location.manage` |
| POST `/departments/{departmentId}/lots` | `registerBatchPharmacy` | `register_batch` | `pharmacy.batch.register` |
| POST `/lots/{batchId}/receipts` | `receiveStockPharmacy` | `receive_stock` | `pharmacy.inventory.receive` |
| POST `/lots/{batchId}/transfers` | `transferStockPharmacy` | `transfer_stock` | `pharmacy.inventory.transfer` |
| POST `/lots/{batchId}/disposals` | `recordDisposalPharmacy` | `record_disposal` | `pharmacy.inventory.dispose` |
| POST `/lots/{batchId}/restrictions` | `restrictBatchPharmacy` | `restrict_batch` | `pharmacy.batch.restrict` |
| POST `/restrictions/{restrictionId}/clearance` | `clearRestrictionPharmacy` | `clear_restriction` | `pharmacy.batch.restriction.clear` |
| POST `/lots/{batchId}/counts` | `recordCountPharmacy` | `record_count` | `pharmacy.inventory.reconcile` |
| POST `/counts/{countId}/approval` | `approveCountPharmacy` | `approve_count` | `pharmacy.inventory.adjust` |
| POST `/requests` | `createRequestPharmacy` | `create_request` | `pharmacy.request.create` |
| POST `/items/{itemId}/review` | `reviewItemPharmacy` | `review_item` | `pharmacy.request.review` |
| POST `/items/{itemId}/correction` | `correctItemPharmacy` | `correct_item` | `pharmacy.request.create` + `pharmacy.request.cancel` |
| POST `/items/{itemId}/cancellation` | `cancelItemPharmacy` | `cancel_item` | `pharmacy.request.cancel` |
| POST `/items/{itemId}/dependencies` | `addDependencyPharmacy` | `add_dependency` | `pharmacy.request.review` |
| POST `/items/{itemId}/assignments` | `assignItemPharmacy` | `assign_item` | `pharmacy.request.assign` |
| POST `/items/{itemId}/assignments/{assignmentId}/response` | `respondAssignmentPharmacy` | `respond_assignment` | `pharmacy.request.accept` |
| POST `/items/{itemId}/reservations` | `reserveStockPharmacy` | `reserve_stock` | `pharmacy.stock.reserve` |
| POST `/items/{itemId}/reservation-release` | `releaseStockPharmacy` | `release_stock` | `pharmacy.stock.release` |
| POST `/items/{itemId}/preparations` | `prepareItemPharmacy` | `prepare_item` | `pharmacy.preparation.record` |
| POST `/preparations/{preparationId}/verification` | `verifyPreparationPharmacy` | `verify_preparation` | `pharmacy.preparation.verify` |
| POST `/preparations/{preparationId}/issue` | `issueItemPharmacy` | `issue_item` | `pharmacy.handover.issue` |
| POST `/handovers/{handoverId}/receipt` | `confirmHandoverPharmacy` | `confirm_handover` | `pharmacy.handover.receive` |
| POST `/handover-lines/{lineId}/returns` | `recordReturnPharmacy` | `record_return` | `pharmacy.return.record` |
| POST `/requests/{requestId}/completion` | `closeRequestPharmacy` | `close_request` | `pharmacy.request.complete` |

## Gjurmueshmëria burimore

Identifikuesit PH-01–PH-13 vijnë nga propozimi P02.10.06 i dokumentuar në projekt. [Kërkesat dhe provat e bazës](pharmacy-coordination.md#gjurmueshmëria-ph-01-deri-ph-13)

| PH | Kërkesa dhe kontrata | Prova |
| --- | --- | --- |
| PH-01 | Katalogu, revizionet dhe njësitë | A/C, PH-API-02 |
| PH-02 | Porosia e autorizuar dhe konteksti Care | B, PH-API-04/05 |
| PH-03 | Shqyrtimi dhe korrigjimi i artikullit | B, PH-API-04 |
| PH-04 | Disponueshmëria për vendndodhjen e autorizuar | A/C, J/K, PH-API-03 |
| PH-05 | Identiteti dhe përshtatshmëria e lotit | D/E, J/K, PH-API-07/15 |
| PH-06 | Rezervimi dhe lirimi i stokut | D/E/F, PH-API-07/08/09 |
| PH-07 | Evidenca e përgatitjes | G, PH-API-10 |
| PH-08 | Verifikimi i pavarur | G/H, PH-API-11 |
| PH-09 | Lëshimi dhe pranimi | I, PH-API-12/13 |
| PH-10 | Regjistri i stokut dhe rakordimi | K, PH-API-16 |
| PH-11 | Kthimi i autorizuar në karantinë | J, PH-API-14/15 |
| PH-12 | Anulimi dhe mbyllja me dispozicion | B/F/L, PH-API-17 |
| PH-13 | Historiku me autorizim kontekstual | B/M/N, PH-API-17/18/19 |

## Migrimi dhe inventari

Migrimi 41 `20261207230000_integrate_pharmacy_management_contracts` shton katër projeksione të kufizuara. Në bazën 40, principali runtime mori `42501` për lexim direkt të porosive, bilanceve, përgatitjeve, dorëzimeve dhe ledger-it. Thirrja e projeksionit të revizionit dha `42883`. Migrimi u vendos në PostgreSQL 18.0 në loopback. Vetëm runtime merr EXECUTE, funksionet janë SECURITY DEFINER me `search_path=pg_catalog, pg_temp`. SHA-256 `2b93daf9fe5b4e7bee466006c9d6b0e05f042ff7e4a18a9dd7797a454ec107f4`.

| Inventari | P14.04 | P14.05 |
| --- | ---: | ---: |
| Operacione HTTP / rrugë OpenAPI | 427 / 369 | 472 / 408 |
| Migrime / skema domeni | 40 / 17 | 41 / 17 |
| Tabela RLS / politika | 249 / 265 | 249 / 265 |
| FK / kufizime / indekse | 639 / 3,175 / 856 | 639 / 3,175 / 856 |
| Funksione runtime / identity-sync / worker | 546 / 5 / 9 | 550 / 5 / 9 |
| Lidhje transaksionale | 368 | 413 |
| Role / leje / lidhje rol–leje | 23 / 340 / 778 | 23 / 340 / 778 |

## Qeverisja dhe dorëzimi P14.06 Nutrition

Rikuperimi operacional pas mospërputhjes së kujdestarisë, rikthimi nga karantina në stok të zakonshëm dhe politikat për përgatitje të bllokuara kërkojnë vendime të autorizuara. Procedurat fizike dhe përdorimi institucional kërkojnë validimin e tyre. P14.06 mund të ripërdorë identitetin Care të pacientit dhe episodit, versionin e kërkesave klinike të autorizuara, rezervimin ekzakt të burimit, verifikimin e pavarur dhe konfirmimin e dorëzimit. Përgjegjësia klinike, inventari dhe dorëzimi kanë evidencë dhe autorë të veçantë. P14.06 kërkon autorizim të vetin.

## Matrica PH-API-01–20

Skenarët A–N përdorin kërkesa reale HTTP dhe databazë të izoluar. [Provat P14.05](../../backend/test/database/pharmacy.db-spec.ts#L3159)

| Kriteri | HTTP → SQL | Autoriteti | Skenari dhe prova pozitive / negative | Statusi |
| --- | --- | --- | --- | --- |
| PH-API-01 | Moduli Pharmacy, 45 operacione | Bearer i verifikuar, spital aktiv | Inventari i artefaktit dhe rrugët publike të përjashtuara | PASS |
| PH-API-02 | `/products`, `/revisions/{revisionId}` → `read_catalog`, `read_api_revision` | `pharmacy.catalog.read` dhe staf aktiv | A/C lexim i versionit të saktë dhe refuzim ndërspitalor | PASS |
| PH-API-03 | `/locations/{locationId}/availability` → `read_availability` | `pharmacy.inventory.read` në departament | A/C dhe J/K projektojnë lotin, skadimin dhe bilancin e kontrolluar | PASS |
| PH-API-04 | `/requests`, `/items/{itemId}/review`, `/correction` → `create_request`, `review_item`, `correct_item` | Mjeku Care, farmacisti i specializuar dhe autorizimet e krijimit/shqyrtimit/anulimit | B/L ruan artikullin e zëvendësuar dhe refuzon qasjen e mjekut pa kontekst | PASS |
| PH-API-05 | `/requests/{requestId}` → `read_api_requests` dhe `create_request` | `pharmacy.request.read` ose `request.create` me marrëdhënien përkatëse | B refuzon pacientin e papajtueshëm dhe kthen identitetet e sakta | PASS |
| PH-API-06 | `/lots/{batchId}/receipts` → `receive_stock`, `convert_quantity` | `pharmacy.inventory.receive` në vendndodhje | A/C ruan 3.703701 dhe refuzon njësinë e papajtueshme e vlerat JSON numerike | PASS |
| PH-API-07 | `/items/{itemId}/reservations`, `/allocations` → `reserve_stock`, `read_allocations` | Farmacisti i caktuar me `pharmacy.stock.reserve`, lexuesi në kontekst | D/E/F verifikon ndarjen 4 + 2 me rend FEFO | PASS |
| PH-API-08 | `/items/{itemId}/reservations` → `reserve_stock` | Farmacisti i caktuar dhe leja native | D/E/F verifikon një fitues dhe një konflikt pa debit të stokut | PASS |
| PH-API-09 | `/items/{itemId}/reservation-release` → `release_stock`, `cancel_item` | `pharmacy.stock.release` për farmacistin e caktuar dhe `request.cancel` për mjekun | D/E/F refuzon anulimin me rezervim aktiv, pastaj lejon lirimin dhe anulimin | PASS |
| PH-API-10 | `/items/{itemId}/preparations` → `prepare_item`, `read_api_preparations` | `pharmacy.preparation.record`, caktim dhe specializim | G/H ruan përgatitjen e refuzuar dhe përgatitjen korrigjuese | PASS |
| PH-API-11 | `/preparations/{preparationId}/verification` → `verify_preparation` | `pharmacy.preparation.verify` dhe verifikues i pavarur | G/H refuzon autorin, versionin e vjetër dhe përgatitjen e zëvendësuar | PASS |
| PH-API-12 | `/preparations/{preparationId}/issue` → `issue_item` | `pharmacy.handover.issue` për aktorin e caktuar | G/H/I refuzon lëshimin para verifikimit dhe fikson përgatitjen e miratuar | PASS |
| PH-API-13 | `/handovers/{handoverId}/receipt` → `confirm_handover`, `read_api_custody` | `pharmacy.handover.receive` për marrësin e emërtuar | I refuzon marrësin tjetër dhe regjistron sasinë, aktorin dhe kohën | PASS |
| PH-API-14 | `/handover-lines/{lineId}/returns` → `record_return` | `pharmacy.return.record` dhe vendndodhje karantine | J ruan kthimin 2 dhe refuzon 7 nga lëshimi 6 | PASS |
| PH-API-15 | `/lots/{batchId}/restrictions`, `/restrictions/{restrictionId}/clearance` → `restrict_batch`, `clear_restriction` | `pharmacy.batch.restrict` dhe autorizim i pavarur `pharmacy.batch.restriction.clear` | J/K bllokon rezervimin nën recall dhe ruan karantinën | PASS |
| PH-API-16 | `/ledger`, `/counts`, `/approval` → `read_ledger`, `record_count`, `approve_count` | `pharmacy.inventory.read`, `reconcile` dhe `adjust` në kontekst | K ruan hyrjen fillestare, regjistron kompensimin dhe refuzon vetëmiratimin | PASS |
| PH-API-17 | `/history`, `/cancellation`, `/completion` → `read_history`, `cancel_item`, `close_request` | Lejet native dhe konteksti Care ose Pharmacy | B/F/L refuzon përgjegjësinë e papërfunduar dhe autorizon mbylljen e zgjidhur | PASS |
| PH-API-18 | Projeksionet SQL, transaksioni kontekstual dhe RLS | IAM, pjesëmarrja aktive dhe lejet për burimin | M refuzon spitalin e huaj, revokimin dhe zëvendësimin e kursorit | PASS |
| PH-API-19 | `reserve_stock`, evidence Workflow dhe outbox në të njëjtin transaksion | Principal runtime, identiteti lokal dhe idempotenca native | E/M/N verifikojnë garën, rollback-un dhe riparaqitjen | PASS |
| PH-API-20 | Artefakti, OpenAPI, regresioni dhe dorëzimi Nutrition | PostgreSQL 18 në loopback dhe autentikim sintetik HTTPS | Inventari real, kontrollet e gatishmërisë dhe testet e plota | PASS |

## Regjistri i validimit

| Komanda ose kontrolli | Kodi | Rezultati |
| --- | ---: | --- |
| `npm.cmd run openapi:generate`, `npm.cmd run openapi:validate`, `node scripts/openapi.mjs check` | 0 | Prisma Client, build NestJS, validimi dhe drift-i kaluan. Rigjenerimi doli identik dhe 427 operacionet ekzistuese u ruajtën. |
| `npm.cmd test -- --reporter=json --outputFile=<raporti>` | 0 | 293 prova unitare. |
| `npm.cmd run test:e2e -- --reporter=json --outputFile=<raporti>` | 0 | 258 prova HTTP E2E. |
| `node node_modules/vitest/vitest.mjs run --config vitest.config.db.ts --reporter=dot --reporter=json --outputFile.json=<raporti>` | 0 | 808 prova në 42 skedarë, me tre worker. Kaluan të 40 provat Pharmacy, përfshirë tetë provat e reja. |
| `npm.cmd run lint`, `npx.cmd tsc --noEmit --incremental false` dhe `npm.cmd run prisma:validate` | 0 | Lint, tipet backend dhe skema Prisma kaluan. |
| `npx.cmd tsc --noEmit` në mobile | 0 | Tipet e aplikacionit mobile kaluan. |
| `node scripts/generate-permission-catalog.mjs --check`, `node scripts/inspect-transaction-bindings.mjs` | 0 | 340 leje dhe 413 lidhje të verifikuara. |
| `prisma migrate deploy` për bazën 40, përmirësimin dhe përsëritjen, pastaj `prisma migrate diff --exit-code` | 0 | PostgreSQL 18.0 i izoluar. Të 40 migrimet historike u ruajtën. Vetëm katër projeksione runtime u shtuan në katalog. Diff-i doli bosh. |
| `npm.cmd run prepare:runtime -- <artefakti>`, `npm.cmd ci --omit=dev --offline` | 0 | 132 paketa runtime. Të 1,326 skedarët `dist` të artefaktit përputhen bajt për bajt me build-in. |
| `npm.cmd audit --json`, `npm.cmd audit --omit=dev --json` | 0 | Zero gjetje në të dy auditimet. |
| `git diff --check`, `git fsck --full --strict --no-dangling` | 0 | 40 SHA-256 historike, 41 atribute të migrimeve dhe dy skedarët mobile të ruajtur. |

Raportet JSON ruajnë të 1,351 identitetet paraprake dhe regjistrojnë tetë prova të reja. Suitat përfunduan me zero dështime dhe zero anashkalime. Provat validuan të 45 operacionet kundrejt OpenAPI, liveness 200, readiness 200 dhe 503 pas ndaljes së databazës, si dhe 404 për Swagger, OpenAPI publik dhe rrugën e provës. Artefakti përmban 7,243 skedarë me SHA-256 të inventarit `b7e752ac1ab28c6e6b8013bb1042371ab48ed132eabc515605dfbd5126dec8af`.

Dega lokale `feature/hospitalflow-one-architecture` mbetet në `ea0aa30c6617146b0147b90ad844130cd399ea6e`, një commit përpara referencës lokale `origin`. Staging është bosh. Puna lokale Equipment, Laboratory, Radiology dhe mobile është ruajtur.

### Dështimet dhe korrigjimet

- Build-i fillestar gjeti emrin e pasaktë të dekoratorit ANY. Kontrollori tani përdor `RequireAnyPermission`.
- PostgreSQL refuzoi delimituesin fillestar të funksionit të kujdestarisë me `42601`. U korrigjua vetëm migrimi 41 dhe vendosja e izoluar kaloi.
- Prova e parë HTTP nuk u nis për shkak të importit të dyfishtë `validateConfig`. Pasi u hoq importi i tepërt, regresioni i synuar verifikoi konfliktin 409 për mospërputhjen pacient–episod. Miratimi i numërimit kthen identitetin e evidencës `countId`. Përgjigjja dhe OpenAPI u harmonizuan me këtë kontratë native.

- Prova e plotë me gjenerim paraprak u ndal në Windows me `EBUSY` gjatë shkrimit të `enums.ts`. U zhvendos vetëm klienti i gjeneruar, i injoruar nga Git, në një shteg të përkohshëm. `npm.cmd --prefix backend run prisma:generate` doli me kod 0 me qasje ekskluzive. Suitat u rinisën drejtpërdrejt me Vitest.
- Prova e artefaktit verifikoi readiness pas ndaljes së databazës dhe zbuloi një paralajmërim nga mbyllja e përsëritur e pool-it të testit. Teardown-i i suitës tani e mbyll fixture-in dhe pool-in vetëm një herë.

### Skedarët

- `backend/src/modules/pharmacy-management/`, regjistrimi në `backend/src/app.module.ts` dhe nënshkrimi i pozicionit në `backend/src/http/cursor-codec.ts`.
- Migrimi 41, regjistri i migrimeve, manifesti SQL, inventari transaksional dhe OpenAPI.
- `backend/test/database/pharmacy.db-spec.ts`, ndihmësi i artefaktit të kompiluar, fixture-i PostgreSQL dhe kontrollet ekzistuese të inventarëve HTTP, privilegjeve dhe migrimeve.
- Ky raport, `AGENTS.md`, `overview.md` dhe `backend-database-contracts.md`.
