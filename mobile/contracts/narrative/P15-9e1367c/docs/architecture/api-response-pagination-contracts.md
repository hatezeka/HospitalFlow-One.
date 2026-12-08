# P04.02 — Gabimet, përgjigjet dhe faqosja e API-së

## Kufiri HTTP

Paketa përdor monolitin NestJS, adapterin Express dhe pipe-in global Standard Schema të P04.01. Rrjedha e kërkesës fillon me korrelacionin dhe parser-in, vazhdon me autentikimin, kontekstin e spitalit dhe lejet, pastaj validon DTO-në. Kontrolluesi delegon te shërbimi që përdor transaksionin e besuar. Projeksioni i përgjigjes kthen fushat e lejuara. [Arkitektura e P04.01](api-architecture-validation.md) · [Kontrata e sigurisë](backend-security-contracts.md)

`ApiExceptionFilter` regjistrohet globalisht nga bootstrap-i HTTP. `HospitalHttpAdapter` vazhdon të klasifikojë gabimet Express të parsing-ut dhe parametrave të URL-së. Filter-i përdor adresën me prefiksin e montimit të router-it, kështu që edhe një rrugë e panjohur nën `/api/v1` merr kontratën e versionuar. Fallback-u në rrënjë i trajton rrugët jashtë prefiksit me një `404` të kontrolluar dhe header korrelacioni. Ai ruan header-at ekzistues si `WWW-Authenticate` dhe `Retry-After` dhe vendos `Cache-Control: no-store` për gabimet. Gabimet e parser-it, guard-eve dhe shërbimeve provohen përmes HTTP. [Filter-i dhe adapteri](../../backend/src/http/api-exception.filter.ts) · [Exception filters në NestJS](https://docs.nestjs.com/exception-filters)

Tetë rrugët ekzistuese GET ruajnë adresat, statuset dhe strukturat e përgjigjeve. Gabimet legacy të autentikimit ruajnë fushat e tyre të sheshta dhe readiness ruan `{status,database}`. `X-Request-Id` përcillet si header në rrugët ekzistuese dhe në API-në e versionuar.

### Korrelacioni dhe diagnostika

Një `X-Request-Id` i vetëm pranohet nëse është UUID jozero me 36 shenja. Shkronjat normalizohen në të vogla. Header-at e munguar, të pavlefshëm ose të përsëritur zëvendësohen nga `crypto.randomUUID()`. Një `WeakMap` e lidh ID-në me objektin HTTP. Header-i, metadata dhe diagnostika marrin të njëjtën vlerë. Një klient mund ta ripërdorë qëllimisht një UUID dhe autoriteti i kërkesës vazhdon të kontrollohet veçmas në çdo thirrje. Përdorimi i ID-së është i kufizuar te korrelacioni i kërkesës aktuale.

Logger-i ekzistues i NestJS regjistron vetëm `requestId`, statusin HTTP dhe kodin e miratuar për gabimet e shërbimit. Logjet dhe përgjigjet përjashtojnë vlerat e kërkesës, query-n, tekstin e databazës, stack trace, kredencialet dhe të dhënat klinike. Parser-i HTTP mund të vendosë korrelacion pasi Express të ketë marrë një kërkesë nga serveri. [Implementimi i korrelacionit](../../backend/src/http/request-context.ts)

### Gabimi i versionuar

```json
{
  "error": {
    "code": "REQUEST_VALIDATION_FAILED",
    "message": "Fushat e kërkesës janë të pavlefshme.",
    "details": [{ "path": "query.limit", "code": "INVALID_FIELD" }]
  },
  "meta": { "requestId": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }
}
```

Mesazhi vjen nga katalogu statik `applicationErrors`. Vetëm gabimet e DTO-së mbajnë deri në tetë detaje të renditura dhe të deduplikuara. Path-i jep burimin `body`, `query` ose `params` dhe, kur dihet, emrin e një fushe rrënjë të skemës. Për pronat e panjohura ose path-et që skema s’i deklaron, përdoret vetëm burimi. Mesazhet e bibliotekës së validimit dhe çelësat e dërguar nga klienti qëndrojnë jashtë përgjigjes. [Katalogu i kodeve për klientin](../../backend/src/http/application-errors.ts)

| Statusi | Kodet dhe kontrata |
| --- | --- |
| 400 | `REQUEST_VALIDATION_FAILED`, `REQUEST_BODY_INVALID`, `REQUEST_PATH_INVALID`, `CURSOR_INVALID`, `RESOURCE_ID_INVALID`, `RESOURCE_VERSION_INVALID` dhe kodet për kontekst spitalor të munguar, të paqartë ose të pavlefshëm. |
| 401 | `AUTH_CREDENTIALS_MISSING`, `AUTH_CREDENTIALS_MALFORMED`, `AUTH_TOKEN_INVALID`, `AUTH_TOKEN_EXPIRED`, `AUTH_TOKEN_NOT_YET_VALID`, `AUTH_TOKEN_UNTRUSTED`, `AUTH_CONTEXT_MISSING`. Sfida `Bearer` ruhet. |
| 403 | `APPLICATION_PROFILE_MISSING`, `APPLICATION_PROFILE_DISABLED`, `HOSPITAL_ACCESS_DENIED` dhe `PERMISSION_DENIED`. |
| 404 | `RESOURCE_NOT_FOUND` për burim të padukshëm, jashtë kontekstit ose rrugë të panjohur. |
| 409 | `PROFILE_MAPPING_CONFLICT`, `HOSPITAL_CONTEXT_MISMATCH`, `HOSPITAL_TRANSACTION_CONFLICT`, `DATABASE_TRANSACTION_CONFLICT`, `EXPECTED_VERSION_CONFLICT`, `IDEMPOTENCY_CONFLICT` dhe `BUSINESS_STATE_CONFLICT`. |
| 413 / 415 | `REQUEST_BODY_TOO_LARGE` dhe `REQUEST_CONTENT_UNSUPPORTED`. Limiti ekzistues i trupit mbetet i konfigurueshëm me parazgjedhje 64 KiB. |
| 500 / 503 | `INTERNAL_ERROR`, `HOSPITAL_TRANSACTION_FAILED`, `AUTHORIZATION_CONFIGURATION_INVALID`, `AUTHORIZATION_UNAVAILABLE`, `HOSPITAL_CONTEXT_UNAVAILABLE`, `PROFILE_INFRASTRUCTURE_UNAVAILABLE`, `DATABASE_UNAVAILABLE`, `HTTP_SERVICE_FAILURE` dhe kodet e miratuara të disponueshmërisë së provider-it Auth. |

Mesazhi i një `HttpException` të panjohur zëvendësohet me mesazh të kontrolluar. Për ndalesa të tjera HTTP 4xx përdoret `HTTP_REQUEST_REJECTED` dhe ruhet statusi i vlefshëm i protokollit. `retryable: true` shfaqet vetëm te konfliktet teknike të identifikuara më poshtë dhe shërben si klasifikim i përgjigjes.

### Hartëzimi sipas kontekstit SQL

`databaseErrorCode` vazhdon të lexojë SQLSTATE nga `P2010` i Prisma-s, metadata e adapterit PG ose gabimi PostgreSQL. `databaseFailureKind` klasifikon evidencën. Kufiri i thirrjes vendos nëse ajo evidencë përfaqëson një gabim të domenit apo një dështim teknik. Mesazhet statike të rutinës krahasohen vetëm brenda adapterit Workflow dhe mbeten të brendshme. [Kodet SQLSTATE PostgreSQL 18](https://www.postgresql.org/docs/18/errcodes-appendix.html) · [Klasifikimi në kod](../../backend/src/modules/database/database-error.ts)

| Evidenca | Vendimi i kufirit të operacionit |
| --- | --- |
| `42501` nga një portë e burimit | Adapteri kontekstual kthen `404 RESOURCE_NOT_FOUND`. Refuzimi i shprehur i autorizimit të spitalit jep `403 HOSPITAL_ACCESS_DENIED`. |
| `42501` me evidencë ACL të PostgreSQL, `28xxx` ose mosdisponim i principalit teknik | `503`. Prova e inbox-it heq dhe rikthen grantin `EXECUTE` brenda klasterit të izoluar dhe verifikon dallimin në HTTP. |
| `23505` nga konflikti i payload-it të çelësit të `advance_task` | `409 IDEMPOTENCY_CONFLICT`. Një `23505` ose `P2002` i papritur mbetet dështim i brendshëm. |
| `40001` nga kontrolli i versionit Workflow | `409 EXPECTED_VERSION_CONFLICT`. |
| `23514` nga një gjendje e identifikuar e `START` | `409 BUSINESS_STATE_CONFLICT`. `23503`, `P2003`, `23514`, `P2004` dhe kufizimet e tjera pa kontratë domeni japin 500 brenda operacionit. |
| `40P01`, `P2034` dhe `40001` me evidencë vendase të dështimit të serializimit | `409` me `retryable: true`. Një `40001` pa nënkategori të verifikuar jep konflikt të përgjithshëm pa sinjal riprovimi. |
| `08xxx`, `57P0x`, `57014` dhe gabime të njohura të lidhjeve, pool-it ose afateve Prisma | `503` i sigurt. Gabimi i papritur i shërbimit jep 500 me kod të kontrolluar. |

Rregullat e sigurisë të P03 vazhdojnë të ndalojnë qasjen me principal të gabuar apo transaksion të papërshtatshëm. Vendimi për të riprovuar, kufijtë e riprovimit dhe efektet e qëndrueshme ruhen për paketën e autorizuar të transaksioneve. [Adapteri Workflow](../../backend/src/modules/contextual-access/workflow-context.service.ts) · [Kontratat SQL](backend-database-contracts.md)

## Përgjigjet e suksesshme

`successResponse(request, schema, value)` kthen `{data,meta:{requestId}}` për një burim ose një koleksion të kufizuar. Kontrolluesi cakton statusin HTTP, përfshirë `201` me `Location` kur burimi krijohet. `204` kthen `void` dhe mban vetëm header-at e aplikueshëm. `pageResponse` përdor një skemë projeksioni për secilin rresht dhe shton `meta.pagination` me `limit`, `hasMore` dhe `nextCursor`. `meta` përjashton fushat e gjendjes së autorizimit dhe numëruesit.

`serializeResponse` i P04.01 kontrollon fushat dhe zhvesh të dhënat e brendshme. UUID-të paraqiten me shkronja të vogla, instantet në UTC me milisekonda dhe vlerat e panjohura të receipt-it jepen si `null`. Për një kolonë `numeric(p,s)` të saktë, përdor tekstin SQL ose `Prisma.Decimal.toFixed()` dhe `decimalText(p,s)` për verifikimin e daljes. Serializimi i një rezultati të papajtueshëm jep 500 të përgjithshme. [Ndihmësit e përgjigjes](../../backend/src/http/response-dto.ts) · [Provat HTTP për 200, 201 dhe 204](../../backend/test/api-response-contracts.e2e-spec.ts)

## Faqosja, cursor-i dhe autorizimi

`paginationQuery()` përdor limitin 20 dhe tavanin 100 për një kontratë të përgjithshme. Rruga e provës së inbox-it pranon **1–99**, sepse `list_inbox` pranon deri në 100 rreshta dhe shërbimi kërkon `limit + 1` në një thirrje. Rreshti shtesë përdoret për `hasMore`. Kur ai ekziston, `nextCursor` lidhet me rreshtin e fundit të kthyer, e jo me rreshtin shtesë. Një faqe boshe ose përfundimtare kthen `hasMore=false` dhe `nextCursor=null`, edhe kur faqja përmban saktësisht limitin.

| Query i inbox-it | Vlerat e lejuara |
| --- | --- |
| `limit`, `cursor` | Integer i kontrolluar 1–99. Cursor me gjatësi deri në 300 karaktere. |
| `category`, `priority` | Enum-et e deklaruara në databazë. Mungesa heq filtrin përkatës. |
| `includeArchived` | `true` ose `false`, me parazgjedhje `false`. |
| `sort`, `direction` | `createdAt` dhe `desc`, me të njëjtat parazgjedhje. SQL shton `recipientId DESC` si kriter unik. |

Parametrat skalarë të dubluar, fushat e tjera dhe operatorët e dërguar nga klienti refuzohen. Domenet pasuese deklarojnë filtra të tyre në Zod dhe lidhin argumentet te thirrjet me emër fiks. Mund të ripërdorin `localDateInput`, `instantInput`, `uuidInput`, `integerQuery`, `decimalText` dhe `z.enum`. Aty ku kontrata SQL pranon një koleksion, DTO-ja deklaron llojin dhe maksimumin për secilin koleksion.

Cursor-i përmban vetëm versionin `1`, timestamp-in UTC të renditjes dhe UUID-në e marrësit. Forma është `base64url(payload).base64url(HMAC-SHA-256)` me maksimum 300 karaktere të koduara dhe 192 bajte të dekoduara. Payload-i ka skemë të rreptë, forma e koduar duhet të jetë kanonike dhe nënshkrimi krahasohet me kohë konstante. Fushat e brendshme të identitetit, spitalit e anëtarësisë, koleksioni, renditja dhe filtrat lidhen në nënshkrim, jashtë payload-it të lexueshëm. Limiti mund të ndryshojë gjatë vazhdimit të faqosjes. Refuzimet e formatit, nënshkrimit ose kontekstit mbajnë përgjigje të sigurt 400. [Codec-i i cursor-it](../../backend/src/http/cursor-codec.ts) · [HMAC dhe krahasimi i nënshkrimit në Node.js](https://nodejs.org/api/crypto.html#cryptotimingsafeequala-b)

`API_CURSOR_SIGNING_KEY` pranon 32 bajte rastësore në base64url pa padding, të dhëna nga konfigurimi i jashtëm. Proceset që duhet të pranojnë cursor-et e njëri-tjetrit përdorin të njëjtin çelës. Pa konfigurim, procesi krijon çelës efemer. Rinisja me çelës efemer ose ndërrimi i çelësit zhvlerëson cursor-et e mëparshme. Cursor-i mund të lexohet nga klienti si të dhëna të koduara, ndërsa HMAC kontrollon vetëm integritetin dhe fushën e përdorimit. Çdo kërkesë riverifikon subjektin, profilin, anëtarësinë, lejet dhe marrëdhënien aktuale të marrësit.

## Integrimi i provuar

Kontrolluesi më poshtë montohet vetëm në aplikacionin e testit. `NotificationInboxService` përdor `ContextualOperationService.execute`, që ripërdor `HospitalContextService.execute` dhe klientin e kufizuar transaksional. Rutina `list_inbox` kontrollon marrëdhënien e marrësit dhe zbaton filtrat, kufirin e keyset-it dhe limitin në PostgreSQL. SQL-ja e adapterit projekton vetëm të dhënat e receipt-it dhe ruan rendin e rutinës me `WITH ORDINALITY`. Runtime-i ruan ACL-të dhe RLS-në, ndërsa shërbimi përdor portën autoritative të listës. [Adapteri Inbox](../../backend/src/modules/contextual-access/notification-inbox.service.ts) · [Kontrata e komunikimit](communication-notifications-audit.md)

```typescript
@Get('contract-probe/inbox')
@RequireAllPermissions(...notificationContextPermissions)
async get(
  @Req() request: Request,
  @Query({ schema: notificationInboxQuery }) query: NotificationInboxQuery,
) {
  return pageResponse(
    request,
    notificationInboxItem,
    await this.inbox.list(request, query),
  );
}
```

Çdo faqe lexon gjendjen e autorizuar të momentit në `READ COMMITTED`. Keyset-i vazhdon me çiftin strikt më të vogël `(created_at,id)`. Rreshtat e shtuar mbi cursor nuk shfaqen në vazhdim. Rreshtat e rinj poshtë tij mund të shfaqen. Arkivimi, fshirja e lejuar nga një domen ose humbja e marrëdhënies së autorizuar ndryshojnë rezultatet e faqes së radhës. Inbox-i ka kohë krijimi dhe UUID të pandryshueshme. Për koleksione me çelësa renditjeje të ndryshueshëm, zhvendosjet mes faqeve mund të shkaktojnë përsëritje ose mungesa.

Provat përdorin fixture të kontrolluar me kohë identike renditjeje, njoftime të materializuara nga worker-i dhe profile sintetike. Ato kontrollojnë cursor të kopjuar mes përdoruesve, spitaleve dhe koleksioneve, ndryshimet e filtrave, revokimin e marrëdhënies, lejes ose anëtarësisë dhe pastrimin e identitetit në pool. Artefakti i prodhimit ruan vetëm tetë controller routes të dokumentuara të P03/P04.01. [Prova HTTP dhe PostgreSQL](../../backend/test/database/communication.db-spec.ts)

## Dorëzimi për P04.03

P04.03 merr kode të qëndrueshme për konfliktin e versionit, idempotencën dhe konfliktet teknike, projeksionet e kontrolluara, korrelacionin HTTP dhe mënyrën e provimit me principalin runtime. Vendimet për riprovimet e operacionit, transaksionet e kombinuara dhe lifecycle-in e çelësave të idempotencës kërkojnë kontratat e tyre të miratuara. Organizimi i moduleve funksionale, API-të publike të domeneve, OpenAPI dhe verifikimi klinik mbeten për paketat përkatëse.


## Matrica RES-01–RES-16

Këto janë kriteret inxhinierike të provës lokale P04.02. Rastet e MVP-së dhe kriteret AUTH, ID, HC, RBAC, CTX, SEC dhe API gjurmohen në dokumentet e paketave burimore. [Harta e MVP-së](../../HARTA.md) · [Gjurmueshmëria P03](security-integration-validation.md) · [Gjurmueshmëria P04.01](api-architecture-validation.md)

| Kriteri | Evidenca lokale | Statusi |
| --- | --- | --- |
| RES-01 · Gabimi i strukturuar | HTTP verifikon `error.code`, mesazhin nga katalogu dhe `meta.requestId` për guard-et, DTO-në, parser-in dhe shërbimin. | PASS |
| RES-02 · Hartëzimi i sigurt | Teste unit për SQLSTATE dhe Prisma. PostgreSQL provoi `42501` për ACL dhe refuzim të burimit, si dhe konfliktet reale të versionit, gjendjes dhe idempotencës Workflow. | PASS |
| RES-03 · Gabimet e validimit | Path-et rrënjë të skemës renditen dhe deduplikohen. DTO-ja refuzon vlerat e pavlefshme, fushat e panjohura dhe parametrat skalarë të përsëritur. | PASS |
| RES-04 · Diagnostika sensitive | Testet verifikojnë përgjigjen dhe logun e kontrolluar për përjashtime, fushat e dërguara dhe rrugët e panjohura. | PASS |
| RES-05 · Korrelacioni | Header-i i vlefshëm normalizohet. Header-at e dyfishtë dhe të pavlefshëm zëvendësohen. Thirrjet paralele ruajnë ID të izoluara. | PASS |
| RES-06 · Suksesi i kontrolluar | HTTP provon burimin, listën, `201` me `Location` dhe `204` pa trup. | PASS |
| RES-07 · Përputhshmëria | Inventari, E2E dhe smoke provojnë tetë rrugët ekzistuese, përfshirë gabimet Auth dhe readiness. | PASS |
| RES-08 · Faqosja e kufizuar | Parazgjedhja 20, kufiri inbox 99 dhe lookahead brenda 100 rreshtave në SQL. | PASS |
| RES-09 · Renditja deterministe | Prova PostgreSQL përdor timestamp-e të barabarta dhe verifikon UUID-në si kriter unik dhe sjelljen pas shtimit e arkivimit. | PASS |
| RES-10 · Integriteti i cursor-it | Validimi i strukturës, formatit, versionit, madhësisë dhe HMAC-ut, me refuzim të cursor-eve të ndryshuar ose jashtë kontekstit. | PASS |
| RES-11 · Filtrat dhe sortimi | Lejohen vetëm filtrat dhe rendi i deklaruar në kontratën e inbox-it. Operatori dhe parametri i panjohur refuzohen. | PASS |
| RES-12 · Faqosja me autorizim | PostgreSQL riverifikon marrësin dhe filtrat. Revokimet ndryshojnë rezultatin ose japin 403. Prova kontrollon edhe mungesën e numrit total. | PASS |
| RES-13 · Decimal dhe UTC | E2E ruan vlerën e saktë decimal dhe serializon UTC me milisekonda në projeksionin e kontrolluar. | PASS |
| RES-14 · Kontrata e sigurisë | Inventari i nisjes, ndarja e principalëve, RLS, lejet dhe pastrimi i identitetit lokal verifikohen pas përdorimit të pool-it. | PASS |
| RES-15 · Integrimi real | HTTP me provider sintetik HTTPS thërret rutinën reale `list_inbox` me principalin runtime. Artefakti përjashton rrugët e provës. | PASS |
| RES-16 · Dorëzimi | Kontratat, shembulli Workflow/Inbox, komandat, kufijtë dhe varësitë e P04.03 janë dokumentuar. | PASS |


## Raporti i verifikimit

| Suita | Baza P04.01 | Të reja | Kaluan | Dështuan | Kapërcyer |
| --- | ---: | ---: | ---: | ---: | ---: |
| Unit | 174 | 29 | 203 | 0 | 0 |
| HTTP E2E | 128 | 22 | 150 | 0 | 0 |
| PostgreSQL | 566 | 2 | 568 | 0 | 0 |
| Gjithsej | 868 | 53 | 921 | 0 | 0 |

Krahasimi i raporteve JSON sipas skedarit, grupit, titullit dhe numrit të paraqitjeve gjeti të 868 rastet paraprake. Pohimet e provave të versionuara P04.01 kontrollojnë kodet ekzistuese brenda formatit të ri dhe korrelacionin. Prova ekzistuese Workflow kontrollon gjithashtu kodet e reja të konfliktit. [Provat HTTP](../../backend/test/api-architecture.e2e-spec.ts) · [Prova Workflow](../../backend/test/database/workflow.db-spec.ts)

Klasteri i izoluar ruajti **17 skema, 245 tabela me RLS, 261 politika, 23 role IAM, 338 leje, 776 hartëzime**, 408 funksione runtime, 5 funksione sync dhe 9 funksione worker. Inventari përfshiu 632 FK, 3,146 kufizime dhe 845 indekse. Përputhen të 21 checksum-et. Migrimi i fundit `20261205100000_integrate_patient_self_access_context` ka SHA-256 `572c9b9591b859609a3174078c1179321672796537aa2843ecef08822378125d`. Hash-et e skemës Prisma, manifestit të varësive, lockfile-it dhe skedarit hyrës të MVP-së përputhen me P04.01. [Historiku i databazës](database-integration.md)

Të dy auditimet mbetën në zero gjetje. Varësitë mbetën në versionet e paketës paraprake, përfshirë Prisma CLI, Client dhe Adapter PG 7.10.1 dhe Zod 4.6.7. Artefakti i izoluar përdori 132 paketa runtime. Inventari i `dist` gjeti zero skedarë provash. Smoke iu lidh provider-it sintetik HTTPS dhe verifikoi tetë kontratat ekzistuese, `404` të kontrolluar për rrugë të panjohura dhe përjashtimin e endpoint-eve të provës. Kur PostgreSQL u ndal, liveness mbeti 200 dhe readiness ktheu 503 me trupin legacy.

### Komandat dhe kodet e daljes

`<prova>` shënon dosjen e përkohshme të raporteve JSON dhe `<runtime>` dosjen e artefaktit. Komandat npm dhe Vitest u ekzekutuan në `backend/`. Kontrolli TypeScript mobil u ekzekutua në `mobile/`. Provat PostgreSQL përdorën `NODE_ENV=test`, binarët PostgreSQL 18 dhe klasterë të veçantë të verifikuar në loopback.

| Komanda e ekzekutuar | Dalja | Evidenca |
| --- | ---: | --- |
| `npm.cmd run build` | 0 | `npm run prisma:generate` në prebuild gjeneroi Client 7.10.1. `nest build` kaloi. |
| `npm.cmd run lint` | 0 | Oxlint me analizë të tipeve. |
| `.\node_modules\.bin\tsc.cmd --noEmit --incremental false` | 0 | Backend TypeScript. |
| `.\node_modules\.bin\tsc.cmd --noEmit` | 0 | Mobile TypeScript. |
| `.\node_modules\.bin\vitest.cmd run --reporter=dot --reporter=json --outputFile <prova>/unit.json` | 0 | 203 në 17 skedarë. |
| `.\node_modules\.bin\vitest.cmd run --config ./vitest.config.e2e.ts --reporter=dot --reporter=json --outputFile <prova>/http.json` | 0 | 150 në 9 skedarë. |
| `.\node_modules\.bin\vitest.cmd run --config ./vitest.config.db.ts --reporter=dot --reporter=json --outputFile <prova>/postgresql.json` | 0 | 568 në 22 skedarë, përfshirë ACL, RLS dhe kontratat e DB-së. |
| `node <prova>/compare-inventory.mjs` | 0 | 868 raste të ruajtura dhe 53 të reja. |
| `npm.cmd run prisma:validate` | 0 | Skema e vlefshme. |
| `Get-FileHash -Algorithm SHA256` | 0 | 21 migrime të përputhura. |
| `node scripts/generate-permission-catalog.mjs --check` | 0 | Katalogu IAM i përputhur. |
| `npm.cmd run prepare:runtime -- <runtime>/artifact-live` | 0 | Artefakti me lockfile runtime. |
| `npm.cmd --prefix <runtime>/artifact-live ci --omit=dev --offline --no-fund --loglevel=error` | 0 | 132 paketa të instaluara në izolim. |
| `node <runtime>/smoke.mjs` | 0 | Nisja me `node --import <loopback-hook> dist/main.js` dhe provat HTTP/HTTPS për artefaktin. |
| `node node_modules/prisma/build/index.js migrate deploy`, nga smoke, dy herë | 0 / 0 | 21 migrime nga zero. Përsëritja gjeti zero migrime në pritje. |
| `node node_modules/prisma/build/index.js migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code`, nga smoke | 0 | Diff bosh në PostgreSQL 18 të sapomigruar. |
| `npm.cmd audit --json --registry=https://registry.npmjs.org` | 0 | 0 gjetje para dhe pas. |
| `npm.cmd audit --omit=dev --json --registry=https://registry.npmjs.org` | 0 | 0 gjetje runtime para dhe pas. |
| `git diff --check` dhe `git status --short --branch` | 0 / 0 | Dega e autorizuar dhe hyrjet ekzistuese lokale u ruajtën. |

### Korrigjimet e vëzhguara

- TypeScript identifikoi përplasjen me fushën private të `HttpException` dhe tipin e `retryable` në objektin e daljes. U riemërtua fusha e metadata-s dhe u kushtëzua vlera `true`.
- Provat HTTP identifikuan prefiksin e hequr nga Express gjatë `404` dhe një përputhje aksidentale mes payload-it numerik `3` dhe UUID-së së korrelacionit. Filter-i përdor adresën efektive të plotë. Prova e dytë përdor një UUID të caktuar pa atë shifër dhe vazhdon të kontrollojë tekstin e plotë.
- PostgreSQL verifikoi se materializuesi përdor `clock_timestamp()` për secilin njoftim. Fixture-i i renditjes tani krijon katër kohë të barabarta me shkrime sintetike që respektojnë kufizimet. Shkrimi pasues vazhdon të përdorë worker-in real.
- Një rishikim i adapterit gjeti `404` të Express jashtë prefiksit. U shtua fallback-u global i sigurt dhe prova përkatëse. Regresioni paraprak PostgreSQL u ndërpre me kod 1 gjatë këtij korrigjimi. Kontrolli lokal konfirmoi zero procese fixture të mbetura. Regresioni përfundimtar u ekzekutua nga fillimi.

### Skedarët e paketës

U krijuan 12 skedarë.

- Në `backend/src/http/`, `application-errors.ts`, `api-exception.filter.ts`, `request-context.ts`, `pagination.ts`, `pagination.spec.ts` dhe `cursor-codec.ts`.
- Në `backend/src/modules/`, `database/database-error.spec.ts`, `contextual-access/notification-inbox.dto.ts` dhe `contextual-access/notification-inbox.service.ts`.
- `backend/test/api-response-contracts.e2e-spec.ts`, `backend/test/support/inbox-http.ts` dhe ky raport.

U përditësuan 23 skedarë.

- `backend/.env.example`, `backend/src/config/app-config.ts` dhe `backend/src/config/app-config.spec.ts`.
- Në `backend/src/http/`, `http-application.ts`, `request-errors.ts`, `request-validation.pipe.ts`, `response-dto.ts` dhe `time-fields.ts`.
- Në `backend/src/modules/`, `auth/auth-errors.ts`, `authorization/authorization-errors.ts`, `contextual-access/contextual-access.module.ts`, `contextual-access/contextual-operation.service.ts`, `contextual-access/resource-input.ts`, `contextual-access/workflow-context.service.ts`, `database/database-error.ts`, `hospital-context/hospital-context-errors.ts` dhe `identity/application-profile.service.ts`.
- `backend/test/api-architecture.e2e-spec.ts`, `backend/test/support/api-http.ts`, `backend/test/database/communication.db-spec.ts` dhe `backend/test/database/workflow.db-spec.ts`.
- `AGENTS.md` dhe `docs/architecture/overview.md`.

P04.02 ka statusin **PASS në mjedisin lokal sintetik**. `git status --short --branch` konfirmoi `feature/hospitalflow-one-architecture` me ndryshimet lokale paraprake të ruajtura.
