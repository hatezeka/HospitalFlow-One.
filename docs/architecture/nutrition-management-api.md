# P14.06 — Menaxhimi i shërbimeve të ushqyerjes

**Pranimi lokal inxhinierik — PASS, 20/20.** Kaluan 1,367 teste në tri suitat e plota. Të 45 operacionet Nutrition u ushtruan në artefaktin final me PostgreSQL 18 në loopback dhe autentikim sintetik HTTPS.

## Katalogu i pranimit

- NT-API-01 — Production Nutrition Management module.
- NT-API-02 — Authorized nutrition catalog and revision retrieval.
- NT-API-03 — Authorized nutrition requests and requirement management.
- NT-API-04 — Patient, encounter and requesting-professional integrity.
- NT-API-05 — Dietary restriction and allergy provenance integrity.
- NT-API-06 — Menu, ingredient and meal revision integrity.
- NT-API-07 — Meal planning, service-date and timezone integrity.
- NT-API-08 — Capacity reservation and concurrent allocation protection.
- NT-API-09 — Authorized meal preparation lifecycle.
- NT-API-10 — Independent verification and immutable preparation evidence.
- NT-API-11 — Allergy and dietary-restriction compatibility protection.
- NT-API-12 — Effective requirement revision and stale-evidence invalidation.
- NT-API-13 — Authorized exact verified-meal issue.
- NT-API-14 — Delivery and patient-identity integrity.
- NT-API-15 — Receipt and responsibility-transfer integrity.
- NT-API-16 — Cancellation, replacement and corrective-work safeguards.
- NT-API-17 — Authorized history and final closure safeguards.
- NT-API-18 — Contextual authorization, privacy and hospital isolation.
- NT-API-19 — Transactional, concurrency, idempotency, audit and cross-domain integrity.
- NT-API-20 — Production API, OpenAPI, complete regression and P15 handoff.

## Kontrata operative

Moduli NestJS ekspozon 14 lexime dhe 31 komanda nën `/api/v1/hospitals/nutrition`. Mutacionet përdorin `Idempotency-Key`, DTO strikte, SQL të parametrizuar dhe transaksione të kufizuara. Autorizimi në SQL dallon pacientin e lidhur, profesionistin Care, administratorin, punonjësin e caktuar dhe verifikuesin e pavarur. API-ja riverifikon anëtarësinë dhe lejet efektive brenda transaksionit. [Udhëzuesi i implementimit](domain-api-implementation-guide.md)

### Kërkesat dhe konteksti dietik

Dieta, kufizimi dhe sensibiliteti kanë cikle dhe histori të veçanta. Dieta kërkon autoritetin klinik ekzistues në episodin aktiv. Raportimi mund të vijë nga pacienti i lidhur ose Care. Burimi, statusi, koha dhe lidhja me evidencën e mëparshme ruhen. Raportimi i një sensibiliteti pa alergjen të identifikuar mbetet i pazgjidhur. Mungesa e një rreshti alergjie nuk shndërrohet në deklaratë të mungesës së alergjive. `NO_KNOWN_CONFLICT` përshkruan rezultatin e kontrollit të të dhënave të deklaruara për ofertën ekzakte. [Baza Nutrition](nutrition-services.md)

### Menuja, kapaciteti dhe përgatitja

Oferta fikson revizionin e menysë dhe të vaktit. Përbërësit dhe deklaratat kanë revizionet e veta. Periudha fikson datën lokale, zonën IANA të spitalit dhe intervalin UTC. `time_input` refuzon offset-in e papajtueshëm. Sasive u takon tipi i porcioneve të plota. PostgreSQL kyç ofertën gjatë rezervimit dhe ruan kufirin e kapacitetit. Ndryshimi i suksesshëm i përzgjedhjes liron rezervimin paraprak dhe kërkon shqyrtim të ri sipas lifecycle-it vendas.

Përgatitja lidhet me përzgjedhjen dhe rezervimin ekzakt, kontekstin e pacientit, aktorin dhe kohën. Verifikuesi i pavarur vendos mbi provën ekzakte. Përgatitja e refuzuar ruhet në histori. Lëshimi dhe dorëzimi rivlerësojnë kohën e shërbimit, statusin dietik, revizionet dhe destinacionin Care. Ndryshimi i kontekstit pengon përdorimin e verifikimit të vjetër dhe ruan evidencën e stokut, përgatitjes ose kujdestarisë.

### Lëshimi, dorëzimi, pranimi dhe përjashtimet

Lëshimi, dorëzimi fizik i raportuar dhe pranimi regjistrohen me operacione dhe kohë të veçanta. Destinacioni duhet të përputhet me vendosjen aktuale të episodit. Vetëm pacienti i lidhur ose anëtari i autorizuar Care regjistron pranimin. Konsumi kërkon kontratë tjetër. Anulimi i punës së përgatitur ose të lëshuar mund të hapë përjashtim me përgjegjësi të mbajtur. Mbyllja ose vazhdimi pas përjashtimit kërkon evidencën dhe autoritetin ekzistues. Politikat për dispozicionin fizik, ushqimin zëvendësues dhe kontaktin e kryqëzuar kërkojnë vendime institucionale.

### Faqosja dhe privatësia

Kërkesat, historiku dhe përgatitjet përdorin kursor të nënshkruar me pozicion, të lidhur me subjektin, anëtarësinë, spitalin, koleksionin dhe filtrat. Faqet marrin deri në 99 rreshta dhe një rresht verifikimi. Ndryshimet konkurruese mund të zhvendosin pozicionin mes faqeve. Katalogu ditor dhe historitë klinike native kthejnë deri në 100 rreshta sipas rendit dhe kufirit të rutinave ekzistuese. Leximi i përgjegjësisë përdor kontekstin native dhe projekton aktorët dhe kohët e evidencës, me fushat e destinacionit të kontrolluara veçmas nga leximi i kërkesës.

## Inventari HTTP–SQL

Prefix-i është `/api/v1/hospitals/nutrition` dhe funksionet janë në `hospitalflow_nutrition`.

| HTTP | OpenAPI operationId | SQL | Lejet |
| --- | --- | --- | --- |
| GET `/departments/{departmentId}/catalog/{serviceDate}` | `readNutritionCatalog` | `read_catalog` | `nutrition.catalog.read` |
| GET `/meal-revisions/{mealRevisionId}` | `readNutritionMeal` | `read_meal` | `nutrition.catalog.read` |
| GET `/patients/{patientId}/encounters/{encounterId}/context` | `readNutritionContext` | `read_api_context` | `nutrition.context.read` |
| GET `/patients/{patientId}/encounters/{encounterId}/diet-authorizations` | `readNutritionDiets` | `read_diets` | `nutrition.context.read` |
| GET `/patients/{patientId}/encounters/{encounterId}/sensitivities` | `readNutritionSensitivities` | `read_sensitivities` | `nutrition.context.read` |
| GET `/patients/{patientId}/encounters/{encounterId}/restrictions` | `readNutritionRestrictions` | `read_restrictions` | `nutrition.context.read` |
| GET `/periods/{serviceId}` | `readNutritionService` | `read_api_service` | `nutrition.capacity.read` |
| GET `/offers/{offerId}/capacity` | `readNutritionCapacity` | `read_capacity` | `nutrition.capacity.read` |
| GET `/patients/{patientId}/encounters/{encounterId}/offers/{offerId}/eligibility` | `readNutritionEligibility` | `evaluate_offer` | `nutrition.request.read` |
| GET `/requests` | `readNutritionRequests` | `read_api_requests` | `nutrition.request.read` |
| GET `/requests/{requestId}` | `readNutritionRequest` | `read_request` | `nutrition.request.read` |
| GET `/requests/{requestId}/preparations` | `readNutritionPreparations` | `read_api_preparations` | `nutrition.history.read` |
| GET `/requests/{requestId}/custody` | `readNutritionCustody` | `read_api_custody` | `nutrition.history.read` |
| GET `/requests/{requestId}/history` | `readNutritionHistory` | `read_history` | `nutrition.history.read` |
| POST `/policy` | `configurePolicyNutrition` | `configure_policy` | `nutrition.policy.manage` |
| POST `/allergens` | `configureAllergenNutrition` | `configure_allergen` | `nutrition.allergen.manage` |
| POST `/ingredients` | `configureIngredientNutrition` | `configure_ingredient` | `nutrition.ingredient.manage` |
| POST `/ingredients/{ingredientId}/revisions` | `publishIngredientNutrition` | `publish_ingredient` | `nutrition.ingredient.manage` |
| POST `/diets` | `configureDietNutrition` | `configure_diet` | `nutrition.catalog.manage` |
| POST `/meals` | `configureMealNutrition` | `configure_meal` | `nutrition.catalog.manage` |
| POST `/meals/{mealId}/revisions` | `publishMealNutrition` | `publish_meal` | `nutrition.catalog.manage` |
| POST `/departments/{departmentId}/periods` | `configurePeriodNutrition` | `configure_period` | `nutrition.menu.manage` |
| POST `/periods/{serviceId}/offers` | `configureOfferNutrition` | `configure_offer` | `nutrition.menu.manage` + `nutrition.capacity.manage` |
| POST `/patients/{patientId}/encounters/{encounterId}/diet-authorizations` | `authorizeDietNutrition` | `authorize_diet` | `nutrition.diet.authorize` |
| POST `/patients/{patientId}/encounters/{encounterId}/restrictions` | `recordRestrictionNutrition` | `record_restriction` | `nutrition.restriction.manage` |
| POST `/patients/{patientId}/encounters/{encounterId}/restrictions/{restrictionId}/revocation` | `revokeRestrictionNutrition` | `revoke_restriction` | `nutrition.restriction.manage` |
| POST `/patients/{patientId}/encounters/{encounterId}/sensitivities` | `reportSensitivityNutrition` | `report_sensitivity` | `nutrition.allergy.report` |
| POST `/patients/{patientId}/encounters/{encounterId}/sensitivities/{sensitivityId}/decisions` | `decideSensitivityNutrition` | `decide_sensitivity` | `nutrition.allergy.verify` |
| POST `/patients/{patientId}/encounters/{encounterId}/preferences` | `recordPreferenceNutrition` | `record_preference` | `nutrition.preference.manage` |
| POST `/requests` | `createRequestNutrition` | `create_request` | `nutrition.request.create.self` ose `nutrition.request.create.assisted` |
| POST `/requests/{requestId}/review` | `reviewRequestNutrition` | `review_request` | `nutrition.request.review` |
| POST `/requests/{requestId}/selections` | `modifyRequestNutrition` | `modify_request` | `nutrition.request.modify` |
| POST `/requests/{requestId}/assignments` | `assignTaskNutrition` | `assign_task` | `nutrition.task.assign` |
| POST `/requests/{requestId}/assignments/{assignmentId}/response` | `respondAssignmentNutrition` | `respond_assignment` | `nutrition.task.accept` |
| POST `/requests/{requestId}/reservation` | `reservePortionsNutrition` | `reserve_portions` | `nutrition.allocation.reserve` |
| POST `/requests/{requestId}/reservation-release` | `releasePortionsNutrition` | `release_portions` | `nutrition.allocation.release` |
| POST `/requests/{requestId}/preparations` | `prepareMealNutrition` | `prepare_meal` | `nutrition.preparation.record` |
| POST `/requests/{requestId}/preparations/{preparationId}/verification` | `verifyPreparationNutrition` | `verify_preparation` | `nutrition.preparation.verify` |
| POST `/requests/{requestId}/issues` | `issueMealNutrition` | `issue_meal` | `nutrition.delivery.issue` |
| POST `/requests/{requestId}/deliveries` | `recordDeliveryNutrition` | `record_delivery` | `nutrition.delivery.record` |
| POST `/requests/{requestId}/deliveries/{deliveryId}/receipt` | `confirmDeliveryNutrition` | `confirm_delivery` | `nutrition.delivery.confirm` |
| POST `/requests/{requestId}/exceptions` | `reportExceptionNutrition` | `report_exception` | `nutrition.exception.report` |
| POST `/requests/{requestId}/exceptions/{exceptionId}/resolution` | `resolveExceptionNutrition` | `resolve_exception` | `nutrition.exception.resolve` |
| POST `/requests/{requestId}/cancellation` | `cancelRequestNutrition` | `cancel_request` | `nutrition.request.cancel` |
| POST `/requests/{requestId}/completion` | `completeRequestNutrition` | `complete_request` | `nutrition.request.complete` |

## Gjurmueshmëria burimore

NT-01–NT-12 vijnë nga propozimi i P02.10.07 i ruajtur në projekt. [Kërkesat burimore](nutrition-services.md#gjurmueshmëria-nt-01-deri-nt-12)

| NT | Kërkesa | Kontrata dhe prova |
| --- | --- | --- |
| NT-01 | Katalogu | `read_catalog`, `read_meal`, publikimi i revizionit. A. |
| NT-02 | Dieta dhe kufizimet | `authorize_diet`, `record_restriction`, `report_sensitivity`, `decide_sensitivity`. C/H. |
| NT-03 | Kërkesa | `create_request`, `read_request`. B/N. |
| NT-04 | Përzgjedhshmëria | `evaluate_offer` dhe kontrollet native të shkrimeve. C/H/I. |
| NT-05 | Caktimi | `assign_task`, `respond_assignment`. E. |
| NT-06 | Përgatitja | `reserve_portions`, `prepare_meal`. E/F. |
| NT-07 | Verifikimi | `verify_preparation`, `read_api_preparations`. F/G. |
| NT-08 | Dorëzimi | `issue_meal`, `record_delivery`. I/J/K. |
| NT-09 | Pranimi | `confirm_delivery`, `read_api_custody`. K/L. |
| NT-10 | Përjashtimi | `report_exception`, `resolve_exception`. I/M. |
| NT-11 | Ndryshimi dhe anulimi | `modify_request`, `cancel_request`, `complete_request`. E/M. |
| NT-12 | Historiku | `read_history`, `read_api_requests`, historitë dietike. C/L/N. |

## Migrimi dhe inventari

Në bazën me 41 migrime, runtime mori `42501` për akses direkt në kërkesa, kontekst, përgatitje, lëshime dhe pranime. Thirrja e projeksionit të kontekstit dha `42883`. Migrimi 42 `20261208010000_integrate_nutrition_management_contracts` shton pesë projeksione të kufizuara vetëm për runtime. Funksionet janë SECURITY DEFINER me `search_path = pg_catalog, pg_temp`. SHA-256 `7146e195fa9a03f8c850de96b0179dbfbfcc9b4b8ffd51c8258df62d9cd07e65`.

| Inventari | P14.05 | P14.06 |
| --- | ---: | ---: |
| Operacione HTTP / rrugë OpenAPI | 472 / 408 | 517 / 448 |
| Migrime / skema | 41 / 17 | 42 / 17 |
| Tabela RLS / politika | 249 / 265 | 249 / 265 |
| FK / kufizime të tjera / indekse | 639 / 3,175 / 856 | 639 / 3,175 / 856 |
| Rutina runtime / identity-sync / worker | 550 / 5 / 9 | 555 / 5 / 9 |
| Lidhje transaksionale | 413 | 458 |
| Role / leje / lidhje rol–leje | 23 / 340 / 778 | 23 / 340 / 778 |

## Matrica NT-API-01–20

| Kriteri | Kontrata | Autoriteti dhe evidenca | Statusi |
| --- | --- | --- | --- |
| NT-API-01 | NutritionManagementModule dhe inventari HTTP | Bearer, anëtarësi dhe lejet e metodës. Testi i artefaktit mbulon inventarin dhe sipërfaqet publike. | PASS |
| NT-API-02 | Katalogu dhe revizioni → `read_catalog`, `read_meal` | `nutrition.catalog.read`. A kontrollon revizionin dhe refuzon spitalin tjetër. | PASS |
| NT-API-03 | Krijimi dhe autorizimi dietik → `create_request`, `authorize_diet` | Pacienti i lidhur ose Care për kërkesën. Vetëm klinicisti i autorizuar vendos dietën. B/C. | PASS |
| NT-API-04 | Kërkesa → `create_request`, `read_request` | Lidhja e pacientit me episodin dhe stafin Care. B refuzon episodin e huaj. | PASS |
| NT-API-05 | Evidenca dhe historiku → `report_sensitivity`, `decide_sensitivity`, `read_sensitivities`, `read_restrictions` | Raportim i autorizuar dhe vendim klinik. C ruan origjinën, rishikimet dhe dallimin mes deklarimit dhe verifikimit. | PASS |
| NT-API-06 | Përbërës dhe vakt → `publish_ingredient`, `publish_meal`, `read_meal` | Lejet e katalogut. A projekton revizionin ekzakt dhe deklaratën UNKNOWN. | PASS |
| NT-API-07 | Periudha dhe oferta → `configure_period`, `configure_offer`, `read_api_service` | Administratori në kontekstin e departamentit. D ruan datën Berlin dhe refuzon offset të gabuar. | PASS |
| NT-API-08 | Rezervim/lirim → `reserve_portions`, `release_portions`, `read_capacity` | Punonjësi i caktuar, lejet përkatëse. E verifikon një fitues dhe bilanc të qëndrueshëm. | PASS |
| NT-API-09 | Përgatitja → `prepare_meal`, `read_api_preparations` | I caktuari me leje. F ruan porcionet, përzgjedhjen, rezervimin dhe aktorin. | PASS |
| NT-API-10 | Verifikimi → `verify_preparation` | Verifikues i pavarur. G refuzon vetëverifikimin dhe provën e zëvendësuar. | PASS |
| NT-API-11 | Përzgjedhshmëria → `evaluate_offer` dhe kontrollet native | Pacienti ose Care. H kontrollon konfliktin, deklaratën e munguar dhe sensibilitetin e paidentifikuar. | PASS |
| NT-API-12 | Revizion dhe invalidim → `authorize_diet`, `record_restriction`, `report_sensitivity`, `check_dispatch` | Aktor klinik ose raportim i autorizuar. I bllokon lëshimin/dorëzimin pas ndryshimit dhe ruan evidencën. | PASS |
| NT-API-13 | Lëshimi → `issue_meal` | I caktuari dhe përgatitja ekzakte e verifikuar. J refuzon provën e pavlefshme dhe dhomën e gabuar. | PASS |
| NT-API-14 | Dorëzimi → `record_delivery`, `destination` | I caktuari dhe vendosja aktive Care. K refuzon destinacionin e gabuar. Regresioni provon edhe lëvizjen e përkohshme. | PASS |
| NT-API-15 | Pranimi → `confirm_delivery`, `read_api_custody` | Pacienti i lidhur ose infermieri i autorizuar. L ruan evidencën e veçantë dhe refuzon marrësin e huaj. | PASS |
| NT-API-16 | Ndryshimi/anulimi → `modify_request`, `cancel_request`, `report_exception`, `resolve_exception` | Pacient/Care ose Nutrition sipas përgjegjësisë. E/M ruan historikun dhe nuk liron automatikisht përgatitjen. | PASS |
| NT-API-17 | Historiku/mbyllja → `read_history`, `complete_request` | Lexuesi i autorizuar dhe Nutrition përgjegjës. L/M refuzon mbylljen gjatë detyrimit aktiv. | PASS |
| NT-API-18 | Projeksione dhe transaksion i kufizuar | N refuzon spitalin, departamentin, revokimin dhe zëvendësimin e kursorit. | PASS |
| NT-API-19 | Kapacitet, idempotencë, audit dhe outbox | E/N/O provojnë garën dhe rikthimin atomik. Regresioni ushtron Care, Workflow, Communication, Transport dhe domenet e tjera. | PASS |
| NT-API-20 | OpenAPI, artefakt, regresion dhe dorëzim P15 | Inventar ekzakt, përgjigjet ndaj skemës, liveness/readiness dhe politika e rrugëve publike. | PASS |

[Provat e integrimit Nutrition](../../backend/test/database/nutrition.db-spec.ts) · [Dorëzimi P14 dhe P15](p14-hospital-services-handoff.md)

## Regjistri i validimit

| Komanda ose kontrolli | Kodi | Rezultati |
| --- | ---: | --- |
| `npm.cmd run openapi:generate`, `node scripts/openapi.mjs validate`, `node scripts/openapi.mjs check` | 0 | Build NestJS dhe Prisma generation kaluan. Gjenerimi përsërit ruan SHA-256 të OpenAPI. U ruajtën 472 operacionet paraprake. |
| `node node_modules/vitest/vitest.mjs run --reporter=json` | 0 | 293 teste unitare. |
| `node node_modules/vitest/vitest.mjs run --config vitest.config.e2e.ts --reporter=json` | 0 | 258 teste HTTP E2E. |
| `node node_modules/vitest/vitest.mjs run --config vitest.config.db.ts --reporter=dot --reporter=json --outputFile.json=<raporti>` | 0 | 816 prova në 42 skedarë, me tre worker. Të 43 provat Nutrition kaluan, përfshirë tetë provat e reja. |
| `npm.cmd run lint`, `npx.cmd tsc --noEmit --incremental false`, `npm.cmd run prisma:validate` | 0 | Lint, TypeScript backend dhe Prisma. |
| `npx.cmd tsc --noEmit` në mobile | 0 | Kontrolli TypeScript i mobile. |
| `prisma migrate deploy` në bazën 41, përmirësimi, ripërsëritja dhe `migrate diff --exit-code` | 0 | PostgreSQL 18.0 në loopback. Historiku dhe katalogu paraprak ruhen. Pesë projeksione të kufizuara dhe diff bosh. |
| `node scripts/generate-permission-catalog.mjs --check` dhe `node scripts/inspect-transaction-bindings.mjs` | 0 | 340 leje, 458 lidhje transaksionale. |
| `npm.cmd run prepare:runtime -- <artefakti>`, `npm.cmd ci --omit=dev --offline` | 0 | Instalimi i 132 paketave runtime për provat e artefaktit. |
| `npm.cmd audit --json`, `npm.cmd audit --omit=dev --json` | 0 | Zero gjetje në të dy auditimet. |
| `git diff --check`, `git fsck --full --strict --no-dangling` | 0 | SHA-256 e 41 migrimeve historike dhe dy skedarëve mobile përputhen. Të 42 atributet e migrimeve u verifikuan. |

Raportet JSON ruajnë të 1,359 identitetet paraprake dhe regjistrojnë tetë prova të reja. Suitat përfunduan me zero dështime dhe zero anashkalime. Provat validuan të 45 operacionet ndaj OpenAPI, liveness 200, readiness 200 dhe 503 pas ndaljes së PostgreSQL, si edhe 404 për Swagger, OpenAPI publik dhe rrugën e provës së kontekstit. Të 1,344 skedarët e kompiluar përputheshin bajt për bajt me build-in. Artefakti përmban 7,261 skedarë me SHA-256 të inventarit `aa6d7aa266f2f8c7694f7c86b1ca482d97887bdc4d305e8a74ccfac66d033bb5`.

### Dështimet dhe korrigjimet

Build-i fillestar raportoi me kod 1 një referencë ndaj kufirit të faqosjes që mungonte. Kontrata u harmonizua me 99 artikuj plus një rresht për verifikimin e faqes pasuese. Funksioni native kthen `REVIEW_REQUIRED` për sensibilitet të paidentifikuar dhe `MISSING_INFORMATION` për evidencë të paplotë të përbërësit. Prova e parë doli me kod 1 për pritshmërinë e pasaktë. Prova e korrigjuar mbulon veçmas të dyja gjendjet dhe ruan kontrollin e paprekur PostgreSQL.

Regresioni i parë i plotë PostgreSQL përfundoi me 814 kalime dhe dy dështime, kod 1. Të 43 provat Nutrition kaluan. Një fixture Pharmacy supozonte se FEFO do të lëshonte lotin e sapokrijuar edhe kur një lot tjetër i të njëjtit produkt ishte i disponueshëm. Kthimi u refuzua me `23514` dhe testi pasues i mbulimit të operacioneve raportoi mungesën e dispozicionit. Fixture-i tani përdor `batch_id` të linjës së lëshuar për kthimin dhe dispozicionin. Logjika Pharmacy dhe pohimet e testeve ruhen.

### Skedarët

- `backend/src/modules/nutrition-management/`, `backend/src/app.module.ts` dhe inventari i lidhjeve.
- Migrimi 42, regjistri i migrimeve, manifesti SQL dhe OpenAPI.
- `backend/test/database/nutrition.db-spec.ts`, fixture-i, ndihmësi i artefaktit dhe kontrollet e inventarit të prekur.
- Ky raport, dorëzimi P14/P15, manifesti selektiv, `overview.md`, `backend-database-contracts.md` dhe `AGENTS.md`.
