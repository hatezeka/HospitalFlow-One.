# P04.04 — Validimi i konsoliduar i Core Backend

**P04.04 — PASS. P04 e konsoliduar — PASS në fushëveprimin lokal.** Përfunduan 964 teste me zero dështime dhe zero anashkalime. Krahasimi i raporteve Vitest sipas skedarit, grupit, emrit dhe numrit të përsëritjeve verifikoi të 950 rastet e P04.03. U shtuan 14 raste HTTP OpenAPI dhe kontrolle skeme brenda provave ekzistuese PostgreSQL. [OpenAPI i gjeneruar](openapi.json) · [Kontratat HTTP](openapi-contracts.md) · [Udhëzuesi P05–P15](domain-api-implementation-guide.md)

| Suita | Pararendëse | Të reja | Kaluar | Dështuar | Anashkaluar | Skedarë |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Unit | 213 | 0 | 213 | 0 | 0 | 18 |
| HTTP E2E | 162 | 14 | 176 | 0 | 0 | 11 |
| PostgreSQL 18 | 575 | 0 | 575 | 0 | 0 | 22 |
| **Gjithsej** | **950** | **14** | **964** | **0** | **0** | **51** |

## Evidenca e integruar

Workflow `START`, hapja e kërkesës me detyrë fillestare, rezervimi Equipment dhe faqosja Inbox kaluan përmes NestJS, autentikimit sintetik HTTPS, guard-it, Zod, principalit të kufizuar dhe rutinës PostgreSQL. Testet krahasuan statusin, header-at dhe payload-in real me skemën e ndërtuar nga kontrolluesi i provës. Ato ruajtën kontrollet e autorizimit, refuzimit të DTO-së pa efekte, versionit, konfliktit të çelësit, riparaqitjes së autorizuar, rollback-ut, outbox-it dhe cursor-it. Prova e commit-it të pakonfirmuar krahasoi 503 real pas simulimit të humbjes së konfirmimit me kontratën e dokumentuar. [Workflow](../../backend/test/database/workflow.db-spec.ts) · [Equipment](../../backend/test/database/equipment.db-spec.ts) · [Inbox](../../backend/test/database/communication.db-spec.ts)

Artefakti u nis me `NODE_ENV=production`, principal të kufizuar, PostgreSQL 18 në loopback dhe provider sintetik HTTPS. U validuan trupat dhe header-at e të tetë operacioneve GET kundrejt OpenAPI. Gjendja e databazës provoi `/health=200` dhe `/health/ready=503` pas ndalimit. Rrugët e dokumentimit, proceset teknike dhe kontrolluesit e provës kthyen 404.

| Rruga reale | Statuset e validuara në smoke |
| --- | --- |
| `/` | 200 |
| `/auth/me` | 200, 401, 503 |
| `/health` | 200 |
| `/health/ready` | 200, 503 |
| `/hospitals/context` | 200, 400, 403, 503 |
| `/hospitals/permissions` | 200, 400, 403 |
| `/identity/hospitals` | 200 |
| `/identity/profile` | 200, 403 |

Specifikimi është OpenAPI **3.1.2**, version dokumenti **1.0.0**, me tetë operacione, tetë skema të ripërdorshme, tre parametra të përbashkët, katër header-a dhe dy komponentë përgjigjeje. SHA-256 i artefaktit final është `9a4830fae689ebc03de3a9aa7de50070586504675cc9077f4c14b6b5512e2a4f`. Pas redaktimit të përshkrimit u rigjenerua artefakti. Krahasimi strukturor konfirmoi identitetin e kontratave të përdorura nga smoke.

Katalogu i instaluar verifikoi 17 skema, 245 tabela domeni me RLS, 261 politika, 23 role IAM, 338 leje, 776 lidhje rol–leje, 408 rutina runtime, 5 identity sync dhe 9 worker. U verifikuan 632 foreign keys, 3,146 kufizime dhe 845 indekse. U provuan izolimi i tenant-it, vetëqasja e pacientit, grantet, kufijtë `SECURITY DEFINER`, rezistenca ndaj shkrimit direkt dhe pastrimi i identitetit të lidhjes. [Prova e integrimit të katalogut](../../backend/test/database/database-integration.db-spec.ts)

U verifikuan **21/21 SHA-256** dhe ruajtja e skemës Prisma. Migrimi i fundit `20261205100000_integrate_patient_self_access_context` ka SHA-256 `572c9b9591b859609a3174078c1179321672796537aa2843ecef08822378125d`. Vendosja e pastër përfundoi me 21 migrime. Përsëritja raportoi zero migrime në pritje dhe Prisma diff ishte bosh. Regresioni provoi përmirësimin inkremental të fixture-ve të populluara. [Regjistri i migrimeve](database-integration.md)

Varësitë e shtuara drejtpërdrejt në zhvillim janë `@readme/openapi-schemas@5.0.0`, `ajv@8.20.0` dhe `ajv-formats@3.0.1`. `@types/json-schema@7.0.15` vjen nga paketa e skemave. Dy validatorët Ajv ishin të pranishëm transitivisht. Krahasimi verifikoi versionet dhe integritetin e 132 paketave runtime ndaj artefaktit P04.03. Prisma CLI, Client dhe Adapter PG mbetën 7.10.1 dhe Zod 4.6.7. Të dy auditimet kaluan me **0 → 0 gjetje**.

## Komandat dhe daljet

Komandat u nisën nga `backend/` përveç rasteve të shënuara. `<prova>` dhe `<runtime>` përfaqësojnë direktoritë e përkohshme të validimit. Suita PostgreSQL përdori `POSTGRES_BIN=C:/Program Files/PostgreSQL/18/bin`.

| Komanda ose hapi | Kodi | Rezultati |
| --- | ---: | --- |
| `npm.cmd run openapi:generate` | 0 | Hook-u ekzekutoi `npm run build`, `npm run prisma:generate` dhe `nest build`. Prisma Client 7.10.1. |
| `.\node_modules\.bin\nest.cmd build` dhe `node scripts/openapi.mjs generate` | 0 / 0 | Rikompilim dhe rigjenerim pas redaktimit të përshkrimit. |
| `npm.cmd run openapi:validate` | 0 | Struktura zyrtare, skemat JSON dhe referencat lokale. |
| `node scripts/openapi.mjs check` | 0 | Mbulimi, autorizimi, DTO-të dhe përputhja e artefaktit me build-in. |
| `npm.cmd run lint` | 0 | Oxlint me analizë tipesh pa paralajmërime në ekzekutimin final. |
| `.\node_modules\.bin\tsc.cmd --noEmit --incremental false` | 0 | Backend TypeScript. |
| `.\node_modules\.bin\tsc.cmd --noEmit` nga `mobile/` | 0 | Mobile TypeScript. |
| `.\node_modules\.bin\vitest.cmd run --reporter=dot --reporter=json --outputFile <prova>/unit.json` | 0 | 213 teste në 18 skedarë. |
| `.\node_modules\.bin\vitest.cmd run --config ./vitest.config.e2e.ts --reporter=dot --reporter=json --outputFile <prova>/http.json` | 0 | 176 teste në 11 skedarë. |
| `.\node_modules\.bin\vitest.cmd run --config ./vitest.config.db.ts --reporter=dot --reporter=json --outputFile <prova>/postgresql.json` | 0 | 575 teste në 22 skedarë, 511.36 sekonda. |
| `node <prova>/compare-inventory.mjs` | 0 | 950 rastet e mëparshme dhe 14 rastet e reja. |
| `node scripts/generate-permission-catalog.mjs --check` | 0 | Katalogu i lejeve përputhet. |
| `node scripts/inspect-transaction-bindings.mjs` | 0 | Pesë nënshkrime, grantet dhe kontratat e lidhjes. |
| `npm.cmd run prisma:validate` | 0 | Skema Prisma e vlefshme. |
| `Get-FileHash -Algorithm SHA256` dhe krahasimi me regjistrin nga rrënja | 0 | 21/21 migrime, skema dhe hyrja mobile u verifikuan. |
| `npm.cmd run prepare:runtime -- <runtime>/artifact-live` | 0 | Lockfile runtime dhe `dist/`. |
| `npm.cmd --prefix <runtime>/artifact-live ci --omit=dev --offline --no-fund --loglevel=error` | 0 | 132 paketa runtime. |
| `node <runtime>/smoke.mjs` | 0 | Startup, TLS sintetik, OpenAPI kundrejt HTTP real dhe ndalimi i PostgreSQL. |
| `initdb`, `pg_ctl start`, `psql` dhe `pg_ctl stop` brenda smoke | 0 | Instanca dhe principalët e izoluar u kontrolluan. |
| `prisma migrate deploy` herën e parë dhe përsëritja, brenda smoke | 0 / 0 | 21 migrime të përfunduara, pastaj asnjë në pritje. |
| `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` brenda smoke | 0 | Diff bosh. |
| `npm.cmd audit --json --registry=https://registry.npmjs.org` | 0 | Zero gjetje. |
| `npm.cmd audit --omit=dev --json --registry=https://registry.npmjs.org` | 0 | Zero gjetje runtime. |
| `git diff --check` dhe `git status --short --branch` nga rrënja | 0 / 0 | Të 35 hyrjet pararendëse u ruajtën, 10 skedarë të modifikuar dhe 26 hyrje të paversionuara në statusin e shkurtër. |

## Dështimet e vëzhguara dhe korrigjimet

- Gjenerimi fillestar doli me kod 1 sepse skema paraprake e vitit 2021 refuzoi referencat relative të vlefshme. Paketa u zëvendësua me skemën zyrtare 2026-11-05. Një dështim i dytë identifikoi kufirin e Ajv për referencat dinamike. Lidhja e `#meta` me objektin e vet dhe validimi i veçantë i JSON Schema ruajtën kontrollet. Gjenerimi, validimi dhe provat negative kaluan.
- Një nga 14 provat e reja doli me kod 1 për pikësimin e diagnostikës së drift-it. Dalja u standardizua dhe të 14 rastet kaluan. Dy paralajmërime lint u korrigjuan me emërtimin e binding-ut të dialektit dhe `oneOf` për përputhjen e `hasMore` me `nextCursor`.
- Nisja e suitës PostgreSQL dha dy dalje 1 para ekzekutimit të rasteve. Ekzekutimi i parë nuk gjeti `initdb.exe`. Pasi u dha `POSTGRES_BIN`, sandbox-i i Windows refuzoi krijimin e token-it të kufizuar. Regresioni i plotë kaloi me autorizimin e mjedisit për nisjen e instancave sintetike në loopback.
- Qasja fillestare e npm registry nga sandbox-i dha `EACCES`. Leximi, instalimi i varësive dev dhe auditimet përfunduan me qasje të autorizuar te regjistri publik. Provat negative të CLI-së së identity sync dhanë 1 për nënshkrimin e pavlefshëm dhe 2 për eventin e vjetruar ose profilin e bllokuar. `git diff --check` dha vetëm njoftimet e konvertimit LF/CRLF për `AGENTS.md` dhe `mobile/src/app/index.tsx`.

## Matrica e konsoliduar e pranimit

63 kriteret teknike lidhen me katër paketat dhe me provat e tyre. Disa kritere përdorin të njëjtin rast testues. Identifikuesit e kërkesave të produktit mbeten në dokumentacionin historik.

### API-01–API-14 — Arkitektura, DTO dhe validimi

[Paketa burimore P04.01](api-architecture-validation.md)

| Kriteri | Paketa | Implementimi | Prova | Statusi | Kufiri |
| --- | --- | --- | --- | --- | --- |
| API-01 Versionimi URI | P04.01 | `api-routes.ts` dhe inventari i nisjes | E2E kontrolloi rrugën `/api/v1/hospitals`, kombinimet me prefikse të gabuar dhe ekskluzionet GET. | PASS | Rrugët funksionale sipas domeneve varen nga paketat e tyre. |
| API-02 Përputhshmëria | P04.01 | Kontrolluesit e `AppModule` dhe specifikimi OpenAPI | Inventari, E2E dhe smoke validuan tetë operacione GET me `200` dhe formatet përkatëse. | PASS | Prova e artefaktit përdori konfigurim lokal. |
| API-03 Kufiri i modulit | P04.01 | `HospitalApiController`, `WorkflowContextService` dhe `ContextualOperationService` | Provë HTTP e delegimit te Workflow dhe ekzekutimit në PostgreSQL. | PASS | Shembulli mbetet në kontrollues izolues. |
| API-04 DTO-të | P04.01 | `request-fields.ts`, `time-fields.ts` dhe DTO-të Workflow/Inbox | E2E për path, body e query. OpenAPI provoi fushat e detyrueshme, opsionale, enum dhe nullability. | PASS | Refinements mes fushave kontrollohen në runtime. |
| API-05 Validimi global | P04.01 | `RequestValidationPipe` dhe `requireRequestSchemas` | Hyrja e pavlefshme ndaloi operacionin. Nisja refuzoi binding-un e biznesit pa skemë. | PASS | Çdo DTO e re kërkon rastet e veta të skajeve. |
| API-06 Fushat e panjohura | P04.01 | Zod strict objects dhe kontrolli i strukturës | E2E refuzoi fusha të tepërta në query, trup dhe objekte të ndërthurura. | PASS | OpenAPI dokumenton formën e plotë të query-t me extension. |
| API-07 Autoriteti i përdoruesit | P04.01 | `SupabaseAuthGuard`, `HospitalContextGuard` dhe DTO-të | SQL/HTTP provuan refuzimin e autoritetit të deklaruar nga klienti dhe mungesën e efekteve pas refuzimit. | PASS | Çdo domen ka projeksione dhe marrëdhënie të veçanta. |
| API-08 Identifikuesit | P04.01 | `identifier.ts`, `uuidInput` dhe binding-et e path | E2E dhe skemat verifikuan normalizimin, UUID jozero dhe lidhjen e prindit. | PASS | Relacioni i burimit verifikohet në SQL. |
| API-09 Datat dhe koha | P04.01 | `time-fields.ts` dhe `utcTimestampOutput` | Unit dhe E2E mbuluan kalendarin, offset, DST dhe rendin pas normalizimit UTC. | PASS | Viti UTC dhe rendi mes fushave mbeten kontroll runtime. |
| API-10 Numrat dhe enum | P04.01 | `boundedInteger`, `integerQuery` dhe `decimalText` | E2E ruajti saktësinë `numeric(24,6)` dhe ndaloi konvertime të palejuara. | PASS | Kufijtë e tekstit numerik dokumentohen me extensions. |
| API-11 Transporti | P04.01 | `HospitalHttpAdapter` dhe parser-at | E2E provoi JSON të pavlefshëm, `413`, `415` dhe skalarët query të përsëritur. | PASS | Kufiri i trupit është konfigurim aplikacioni. |
| API-12 Serializimi | P04.01 | `serializeResponse` dhe projeksionet | HTTP validoi email nullable, UTC, decimalin dhe përjashtimin e fushave të brendshme. | PASS | Projeksioni për çdo rutinë të re kërkon provë. |
| API-13 Ruajtja e sigurisë | P04.01 | Guard-et, transaksioni kontekstual dhe `database-integration.db-spec.ts` | Regresioni verifikoi autentikimin, RLS, vetëqasjen e pacientit dhe identitetin lokal. | PASS | Provat përdorën identitete sintetike. |
| API-14 Shembulli i izoluar | P04.01 | `test/support/api-http.ts` dhe `dist/main.js` | Kontrolluesi i provës përdori infrastrukturën e njëjtë. Kontrolli i artefaktit konfirmoi 404 dhe përjashtimin fizik. | PASS | Integrimet e rinj kërkojnë prova të veçanta. |

### RES-01–RES-16 — Gabimet, projeksionet dhe faqosja

[Paketa burimore P04.02](api-response-pagination-contracts.md)

| Kriteri | Paketa | Implementimi | Prova | Statusi | Kufiri |
| --- | --- | --- | --- | --- | --- |
| RES-01 Envelope i gabimit | P04.02 | `ApiExceptionFilter` dhe katalogu i gabimeve | E2E verifikoi kodin, mesazhin dhe `meta.requestId` për gabimet e versionuara. | PASS | Rrugët ekzistuese GET kanë formatin e tyre. |
| RES-02 Hartëzimi kontekstual | P04.02 | `database-error.ts` dhe adapterët | Unit dhe PostgreSQL provuan ACL, 42501 dhe konfliktet reale të versionit, gjendjes dhe çelësit. | PASS | Kodet e rutinave të reja kërkojnë hartëzim të provuar. |
| RES-03 Detajet e validimit | P04.02 | `RequestValidationPipe` dhe `MAX_VALIDATION_DETAILS` | Path-et renditen, deduplikohen dhe kufizohen në tetë. Fushat e panjohura refuzohen. | PASS | Për disa gabime kthehet vetëm fusha rrënjë. |
| RES-04 Diagnostika e sigurt | P04.02 | `ApiExceptionFilter` dhe prova e përgjigjeve | HTTP/log provuan mungesën e inputeve të ndjeshme dhe diagnostikës së brendshme. | PASS | Diagnoza operacionale mbetet jashtë payload-it. |
| RES-05 Korrelacioni | P04.02 | `request-context.ts` dhe header-i OpenAPI | UUID-të e vlefshme normalizohen dhe të pavlefshmet ose të dyfishta zëvendësohen. Provat paralele izoluan ID-të. | PASS | Header-i është referencë korrelacioni e një kërkese. |
| RES-06 Projeksionet e suksesit | P04.02 | `response-dto.ts` dhe komponentët OpenAPI | E2E provoi burimin, listën, 201 me `Location` dhe 204 pa trup. | PASS | 201 dhe 204 janë kontrata të ripërdorshme nga shembujt. |
| RES-07 Format e trashëguara | P04.02 | Metadata pranë kontrolluesve ekzistues | Smoke verifikoi përgjigjet reale, çështjet Auth dhe formatin e veçantë të readiness. | PASS | Inventari përfshin rrugët e regjistruara nga kontrolluesit. |
| RES-08 Kufijtë e faqes | P04.02 | `pagination.ts` dhe `notification-inbox.dto.ts` | Parazgjedhja 20, maksimumi 100 dhe inbox `99` plus lookahead u verifikuan. | PASS | Operacionet mund të kenë kufij më të ulët. |
| RES-09 Renditja stabile | P04.02 | `NotificationInboxService` dhe `list_inbox` | PostgreSQL provoi timestamp-e të barabarta, UUID si kriter të dytë, futje dhe arkivim. | PASS | Gjendja mund të ndryshojë mes faqeve. |
| RES-10 Cursor-i i verifikueshëm | P04.02 | `CursorCodec` me HMAC-SHA-256 | Provat refuzuan modifikimin, scope-in tjetër, versionin dhe formatin e papajtueshëm. | PASS | Çelësi i papajtueshëm kërkon nisje nga faqja e parë. |
| RES-11 Filtrat e deklaruar | P04.02 | `notificationInboxQuery` dhe `x-query-schema` | E2E dhe PostgreSQL verifikuan filtrat e lejuar, përsëritjen dhe rendin determinist. | PASS | Shembulli mbulon filtrat e Inbox-it. |
| RES-12 Autorizimi i vazhdueshëm | P04.02 | `CommunicationContextService` dhe prova e Inbox-it | Marrësi, anëtarësia dhe filtrat u verifikuan sërish. Revokimi ndryshoi ose refuzoi përgjigjen. | PASS | Faqet pasuese përdorin snapshot-in e kërkesës së tyre. |
| RES-13 Decimal dhe UTC | P04.02 | `decimalText` dhe `utcTimestampOutput` | E2E ruajti decimalin ekzakt dhe timestamp-in UTC me milisekonda. | PASS | Precision dhe scale varen nga operacioni. |
| RES-14 Ndarja e privilegjeve | P04.02 | Route inventory, RLS dhe `DatabaseService` | PostgreSQL verifikoi ACL, principalët, kontrollet e lejeve dhe pastrimin e pool-it. | PASS | Privilegjet e rutinave të reja kërkojnë prova. |
| RES-15 Inbox real | P04.02 | `communication.db-spec.ts` dhe `documentedJsonResponse` | NestJS me Auth sintetik thirri `list_inbox`. Payload-et reale u krahasuan me skemën e provës. | PASS | Inbox-i i provës mbetet i izoluar. |
| RES-16 Dorëzimi i kontratave | P04.02 | `api-response-pagination-contracts.md` dhe `openapi-contracts.md` | Kontratat, shembujt dhe kufijtë u ripërdorën nga P04.03 dhe P04.04. | PASS | Zgjidhen projeksionet për çdo operacion të ardhshëm. |

### TX-01–TX-18 — Transaksionet dhe idempotenca

[Paketa burimore P04.03](transactional-domain-services.md)

| Kriteri | Paketa | Implementimi | Prova | Statusi | Kufiri |
| --- | --- | --- | --- | --- | --- |
| TX-01 Kontrata e shërbimit | P04.03 | `ContextualOperationService` dhe DTO-të Workflow/Equipment | HTTP validoi argumentet dhe rezultatet e tipizuara para dhe pas rutinës. | PASS | Shembujt operativë mbulojnë rutinat e zgjedhura. |
| TX-02 Ekzekutimi i besuar | P04.03 | `HospitalContextService.execute` dhe `runtimeTransactionAs` | Regresioni verifikoi profilin, anëtarësinë, principalin e kufizuar dhe READ ONLY. | PASS | Çdo shërbim e lidh rutinën e vet. |
| TX-03 Përcjellja e klientit | P04.03 | `withinTransaction` dhe `WorkflowIntakeService` | Hapi i dytë pa rreshtin e parë në transaksionin e përbashkët. Scope-i i mbyllur ose i spitalit tjetër u refuzua. | PASS | Scope-i jeton brenda callback-ut përkatës. |
| TX-04 Rutina fikse | P04.03 | Adapterët Workflow, Equipment dhe inventari i lidhjeve | U verifikuan pesë nënshkrime me grante dhe argumente të parametrizuara. | PASS | Inventari mbulon veprimet e integruara. |
| TX-05 Formati dhe scope-i | P04.03 | `requireIdempotencyKey` dhe regjistri Workflow | Provat refuzuan header të dyfishtë ose të keqformuar dhe ndanë çelësat sipas aktorit, spitalit dhe operacionit. | PASS | Çelësat kërkohen në kontratat native të deklaruara. |
| TX-06 Riparaqitja e qëndrueshme | P04.03 | Rezultatet e mbajtura nga Workflow dhe Equipment | Riparaqitja e autorizuar ktheu identifikuesin origjinal dhe korrelacionin aktual. | PASS | Vlefshmëria varet nga autorizimi i momentit. |
| TX-07 Përplasja e çelësit | P04.03 | Fingerprint-i SQL dhe `IDEMPOTENCY_CONFLICT` | Ndryshimi i versionit ose argumentit me të njëjtin çelës dha 409. | PASS | Fingerprint-i përcaktohet nga rutina. |
| TX-08 Konkurrenca identike | P04.03 | `equipment.db-spec.ts` dhe `workflow.db-spec.ts` | Kërkesat identike sollën një efekt dhe një audit/outbox për operacionin përkatës. | PASS | Garancia vlen për efektet e transaksionit të provuar. |
| TX-09 Versioni i pritshëm | P04.03 | `advance_task`, `reserve` dhe testet konkurruese | Dy lidhje `START` dhanë 200 dhe 409. Rezervimi provoi version të vjetruar dhe ruajtje të historikut. | PASS | Versioni i burimit përcaktohet nga SQL. |
| TX-10 Riprovimi i kufizuar | P04.03 | `mutation-retry.ts` dhe testi i deadlock-ut | Deadlock real `40P01` dhe një tentativë e re. Unit provoi dy tentativa, dritaren dhe pritjen. | PASS | `40001` u injektua për abort real. Buxheti është konfigurim lokal. |
| TX-11 Commit i pakonfirmuar | P04.03 | `UnknownTransactionOutcome` dhe prova Workflow | Pas commit-it real, simulimi ktheu `503 TRANSACTION_OUTCOME_UNKNOWN` dhe u riparaqit me çelësin origjinal. | PASS | Simulimi u bë në aplikacion pas commit-it. |
| TX-12 Kompozimi atomik | P04.03 | `WorkflowIntakeService` dhe provat e rollback-ut | Dështimi në detyrë anuloi kërkesën, auditin, outbox-in dhe çelësat. Kërkesa e korrigjuar kaloi. | PASS | Hapat e miratimit të pavarur kanë kufijtë e tyre. |
| TX-13 Audit dhe outbox | P04.03 | SQL Workflow/Equipment dhe kontrolli i efekteve | Commit ruajti aktorin, spitalin dhe UUID-në e përbashkët. Rollback dhe riparaqitja shmangën ngjarjet e tepërta. | PASS | Publikimi i jashtëm i outbox-it mbetet punë pasuese. |
| TX-14 Autorizimi i freskët | P04.03 | Guard-et, scope-i aktiv dhe provat e revokimit | Ndryshimi i rolit, anëtarësisë ose marrëdhënies me detyrën refuzoi riparaqitjen ose tentativën e re. | PASS | Akseset specifike varen nga burimi. |
| TX-15 Izolimi i pool-it | P04.03 | `hospital-context.db-spec.ts` dhe identiteti transaksional | I njëjti backend PostgreSQL ripërdori lidhjen pa identitet të mbetur pas commit, rollback dhe timeout. | PASS | Provat matën sjelljen lokale. |
| TX-16 Konflikti i dokumentuar | P04.03 | Katalogu, envelope dhe OpenAPI E2E | U verifikuan 400, 409, 503, korrelacioni dhe `no-store`. | PASS | Riprovueshmëria varet nga klasifikimi teknik. |
| TX-17 Integrimi real | P04.03 | Workflow START/intake dhe rezervimi Equipment | Suita PostgreSQL validoi përgjigjet HTTP kundrejt skemave të izoluara dhe efektet përkatëse. | PASS | Rrugët e provës përjashtohen nga artefakti i prodhimit. |
| TX-18 Modeli i ripërdorshëm | P04.03 | Dokumentet e transaksionit dhe checklist-a P05–P15 | Janë dokumentuar adapterët, kompozimi, testet dhe kriteret e çdo API-je. | PASS | Rutinat e tjera kërkojnë prova specifike. |

### DOC-01–DOC-15 — OpenAPI dhe validimi i Core Backend

[Paketa burimore P04.04](openapi-contracts.md)

| Kriteri | Paketa | Implementimi | Prova | Statusi | Kufiri |
| --- | --- | --- | --- | --- | --- |
| DOC-01 OpenAPI i vlefshëm | P04.04 | `openapi.json` dhe validuesi me Ajv Draft 2020-12 | Gjenerimi, validimi strukturor, skemat dhe referencat lokale kaluan. Provat negative refuzuan dokumente të pavlefshme. | PASS | Dalja përdor OpenAPI 3.1.2 dhe subset-in e skemave të gjeneruara. |
| DOC-02 Mbulimi i rrugëve | P04.04 | Inventari i autorizimit dhe `buildOpenApiDocument` | U verifikuan tetë nga tetë operacione. Drift-i i rrugës që mungon ose të tepërt u provua. | PASS | Specifikimi dokumenton operacionet e regjistruara. |
| DOC-03 Përputhja e kërkesës | P04.04 | Binding-et NestJS dhe `schemaForWire` | E2E kontrolloi path, header, strict body/query, nullable, enum, kufijtë dhe konvertimin. | PASS | Kufijtë semantikë përdorin runtime dhe metadata shtesë. |
| DOC-04 Përputhja e përgjigjes | P04.04 | Projeksionet dhe `createResponseValidator` | Të tetë përgjigjet reale kaluan në smoke. Mutacionet dhe Inbox-i u kontrolluan në PostgreSQL. | PASS | Shembujt për 201/204 përdorin kontratat e versionuara. |
| DOC-05 Autentikimi | P04.04 | `BearerAuth` dhe klasifikimi `public` | Specifikimi dhe E2E konfirmuan Bearer për rrugët e mbrojtura dhe `401` me challenge. | PASS | Provider-i HTTPS i provave ishte sintetik. |
| DOC-06 Autorizimi | P04.04 | `x-authorization`, `X-Hospital-Id` dhe inventari i nisjes | Testet lidhën klasifikimin aktual dhe grupet ALL/ANY. Provat PostgreSQL verifikuan RLS dhe tenant-et. | PASS | Marrëdhëniet e burimit kërkojnë kontrolle të domenit. |
| DOC-07 Gabimet e strukturuara | P04.04 | Katalogu i aplikacionit dhe dy formatet HTTP | U verifikuan gabimet legacy, versioned, readiness dhe klasat 400–503 të aplikueshme. | PASS | Fushat dhe retryable janë opsionale sipas kodit. |
| DOC-08 Faqosja | P04.04 | `pagination.ts`, `CursorCodec` dhe dokumentimi i Inbox-it | U provuan kufijtë 20/100/99, cursor-i i lidhur dhe faqet bosh ose të fundit. | PASS | Autorizimi dhe gjendja rishikohen për çdo faqe. |
| DOC-09 Konkurrenca dhe idempotenca | P04.04 | `transactional-domain-services.md` dhe OpenAPI i provave | U verifikuan header-i, konflikti, riparaqitja, rollback, versioni dhe commit-i i pakonfirmuar. | PASS | Riprovimi automatik zbatohet për START në kushtet e deklaruara. |
| DOC-10 Ekspozimi i dokumentimit | P04.04 | Gjenerimi pa listener dhe artefakti i përgatitur | HTTP dhe runtime dhanë 404 për dokumentimin, UI, provat dhe operacionet teknike. | PASS | Skedari përdoret nga mjedisi i zhvillimit. |
| DOC-11 Kontrolli i drift-it | P04.04 | `openapi:check`, `assertOpenApiMatches` dhe testet negative | U provuan rrugët që mungojnë, rrugët e tepërta, ID-të e dyfishta, referencat dhe ndryshimet e skemës ose autorizimit. | PASS | Përditësimi bëhet me gjenerim të shprehur dhe rishikim. |
| DOC-12 Validimi i integruar | P04.04 | Workflow, Equipment dhe Communication | HTTP real deri në PostgreSQL verifikoi autorizimin, efektet dhe skemat. Regresioni ruajti inventarin pararendës. | PASS | Provat përdorën identitete dhe të dhëna sintetike. |
| DOC-13 Artefakti runtime | P04.04 | `prepare:runtime`, PostgreSQL 18 dhe smoke HTTPS | Artefakti nisi, verifikoi tetë kontratat, dështimin e provider-it, readiness dhe liveness. | PASS | Prova lokale përdori konfigurimin e prodhimit. |
| DOC-14 Dorëzimi funksional | P04.04 | `domain-api-implementation-guide.md` | 15 hapa lidhin kërkesën, bindjen SQL, testet, dokumentimin dhe kontrollin automatik. | PASS | P05.01 varet nga miratimi dhe scope-i i operacioneve të tij. |
| DOC-15 Gjurmueshmëria P04 | P04.04 | Ky dokument dhe matricat historike | U lidhën 63 kriteret e katër paketave me zbatim, prova dhe kufij. | PASS | Kriteret teknike dhe kërkesat e produktit ruajnë identifikuesit e tyre. |

## Skedarët e paketës

**12 të krijuar**

- `backend/src/http/openapi-document.ts`
- `backend/src/http/openapi-operation.ts`
- `backend/src/http/openapi-schemas.ts`
- `backend/scripts/openapi.mjs`
- `backend/scripts/openapi-validation.mjs`
- `backend/scripts/openapi-validation.d.mts`
- `backend/test/openapi.e2e-spec.ts`
- `backend/test/support/openapi-http.ts`
- `docs/architecture/openapi.json`
- `docs/architecture/openapi-contracts.md`
- `docs/architecture/domain-api-implementation-guide.md`
- `docs/architecture/core-backend-validation.md`

**25 të modifikuar**

- `AGENTS.md`
- `docs/architecture/overview.md`
- `backend/package.json`
- `backend/package-lock.json`
- `backend/src/app.controller.ts`
- `backend/src/http/request-fields.ts`
- `backend/src/http/response-dto.ts`
- `backend/src/http/pagination.ts`
- `backend/src/http/request-validation.pipe.ts`
- `backend/src/http/time-fields.ts`
- `backend/src/shared/identifier.ts`
- `backend/src/modules/auth/auth.controller.ts`
- `backend/src/modules/health/health.controller.ts`
- `backend/src/modules/identity/application-profile.controller.ts`
- `backend/src/modules/hospital-context/hospital-context.controller.ts`
- `backend/src/modules/hospital-context/hospital-context.service.ts`
- `backend/src/modules/authorization/hospital-permissions.controller.ts`
- `backend/src/modules/authorization/http-route-inventory.ts`
- `backend/src/modules/contextual-access/notification-inbox.dto.ts`
- `backend/test/support/api-http.ts`
- `backend/test/support/inbox-http.ts`
- `backend/test/support/transaction-http.ts`
- `backend/test/database/workflow.db-spec.ts`
- `backend/test/database/equipment.db-spec.ts`
- `backend/test/database/communication.db-spec.ts`

## Kufijtë dhe dorëzimi për P05.01

OpenAPI përshkruan operacionet e regjistruara dhe kontratat e ripërdorshme. Rrjedhat e Workflow, Equipment dhe Inbox-it përdorën vetëm kontrollues të izoluar në prova. Përsëritja e header-ave, rangjet numerike pas transformimit, disa refinements kohore dhe qasja sipas kontekstit vazhdojnë të verifikohen në runtime. Riprovimi, rezultatet e mbajtura dhe pajtimi i rezultatit varen nga kontrata native e rutinës dhe autorizimi i momentit. Provat përdorën provider sintetik HTTPS dhe PostgreSQL 18 lokal. Qeverisja e ruajtjes së çelësave, publikimi i outbox-it dhe validimi me provider real mbeten punë pasuese.

P05.01 merr specifikimin, katalogun e lejeve, inventarin SQL, ekzekutuesin transaksional, format e përgjigjeve dhe checklist-ën e 15 kontrolleve. Para implementimit kërkohen miratimi i paketës, rastet e përdorimit dhe kriteret përkatëse, lidhjet me rutinat reale, autorizimi sipas burimit dhe projeksionet e çdo operacioni. [Udhëzuesi i implementimit](domain-api-implementation-guide.md)
