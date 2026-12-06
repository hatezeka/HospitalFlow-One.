# P04.04 — OpenAPI dhe kontratat HTTP

Artefakti i zhvillimit përdor **OpenAPI 3.1.2**. Zod 4.6.7 gjeneron JSON Schema Draft 2020-12 për skemat që përdor NestJS. Inventari i nisjes jep metodën, adresën dhe autorizimin. Metadata `DocumentHttpOperation` pranë metodës jep identifikuesin e qëndrueshëm, përshkrimin dhe projeksionin e suksesit. Gjeneruesi lexon binding-et reale `@Param`, `@Query` dhe `@Body` nga metadata e NestJS. Katalogu SQL vazhdon të shërbejë si referencë e adapterëve. [openapi.json](openapi.json) · [OpenAPI 3.1.2](https://spec.openapis.org/oas/v3.1.2.html) · [Konvertimi Zod](https://zod.dev/json-schema)

## Gjenerimi dhe verifikimi

Ekzekutimi nga `backend/` përdor këto komanda.

```powershell
npm.cmd run openapi:generate
npm.cmd run openapi:validate
npm.cmd run openapi:check
```

`generate` dhe `check` kompilojnë kodin me hook-un npm. Pas një build-i të verifikuar mund të përdoret `node scripts/openapi.mjs check` mbi të njëjtin `dist/`. Gjeneruesi inicializon `AppModule` me konfigurimin normal HTTP, pa listener dhe me databazën e verifikuesin e identitetit të zëvendësuar nga objekte inerte. Verifikimi i autorizimit në nisje mbetet aktiv. Dalja është JSON UTF-8 me rend të përcaktuar dhe pa timestamp gjenerimi. `check` raporton operacionet që mungojnë, ato të tepërta dhe drift-in e skemës ose të autorizimit. Skedari shkruhet nga komanda `generate`. [Gjeneruesi](../../backend/scripts/openapi.mjs)

`validate` kontrollon strukturën me skemën zyrtare OpenAPI 3.1 të datës 5 nëntor 2026. Ajv kontrollon veçmas skemat Draft 2020-12, identifikuesit unikë dhe referencat lokale. Për skemën zyrtare të përdorur më vete, referenca dinamike `#meta` lidhet me përkufizimin e saj `#/$defs/schema`. Ky përshtatim trajton kufirin e Ajv për anchor-at dinamikë jashtë rrënjës. Kontrolli i strukturës dhe kontrolli i skemave të payload-it mbeten aktivë. Bllokohen referencat jashtë artefaktit. [Skema zyrtare](https://spec.openapis.org/oas/3.1/schema/2026-11-05.html) · [Kufizimet e referencave dinamike në Ajv](https://ajv.js.org/guide/combining-schemas.html) · [Validuesi lokal](../../backend/scripts/openapi-validation.mjs)

Paketat e zhvillimit janë `@readme/openapi-schemas@5.0.0`, `ajv@8.20.0` dhe `ajv-formats@3.0.1`. Versionet Ajv ekzistonin transitivisht dhe tani deklarohen drejtpërdrejt pasi përdoren nga validuesi. Artefakti shërbehet si skedar në repository. Nisja e serverit përdor tetë operacionet e kontrolluesve të listuar më poshtë. Provat verifikojnë 404 për `/openapi.json`, `/docs`, `/api/docs`, `/swagger` dhe `/swagger-json`. [Provat E2E OpenAPI](../../backend/test/openapi.e2e-spec.ts)

## Inventari i prodhimit

| Metoda dhe rruga | operationId | Kushti | Përgjigjja e suksesit |
| --- | --- | --- | --- |
| `GET /` | `getServiceGreeting` | Publik | `text/html`, tekst |
| `GET /health` | `getLiveness` | Publik | `{ status, service, timestamp }` |
| `GET /health/ready` | `getReadiness` | Publik | `{ status, database }` |
| `GET /auth/me` | `getOwnIdentity` | Bearer i verifikuar | `{ user: { id, email } }`, `email` mund të jetë `null` |
| `GET /identity/profile` | `getOwnProfile` | Bearer dhe profil aktiv | `{ profile: { id, displayName, status } }` |
| `GET /identity/hospitals` | `listOwnHospitalMemberships` | Bearer dhe profil aktiv | `{ hospitals: [{ hospitalId, membershipId }] }` |
| `GET /hospitals/context` | `getHospitalContext` | Profil aktiv dhe anëtarësi për `X-Hospital-Id` | `{ context: { hospitalId, membershipId } }` |
| `GET /hospitals/context/metadata` | `getHospitalContextMetadata` | Profil aktiv dhe anëtarësi për `X-Hospital-Id` | `{ hospital: { hospitalId, name, timeZone } }` |
| `GET /hospitals/permissions` | `listOwnEffectivePermissions` | Profil aktiv dhe anëtarësi për `X-Hospital-Id` | `{ permissions: [...] }`, përfshirë listën bosh |

Rrugët e biznesit përdorin `/api/v1/hospitals/<domain>`. Për operacionet e klasifikuara, `x-authorization` riprodhon kërkesat e kontrolluara nga guard-et. Çdo grup duhet plotësuar. `ALL` kërkon të gjitha kodet e grupit. `ANY` kërkon të paktën një. Për secilin burim zbatohen marrëdhëniet dhe lifecycle-i nga PostgreSQL. `X-Hospital-Id` zgjedh një spital dhe guard-i verifikon anëtarësinë. Header-at e dyfishtë dhe identifikuesit alternativë në trup, query ose path refuzohen. Identiteti dhe principali i kufizuar vijnë nga konteksti dhe konfigurimi i serverit. [Kufijtë e sigurisë](backend-security-contracts.md) · [Inventari i nisjes](../../backend/src/modules/authorization/http-route-inventory.ts)

## Skemat e kërkesave dhe përgjigjeve

- Konvertimi i kërkesave përdor `io: input`. Objektet strikte ruajnë `additionalProperties: false`. Për query, parametrat prodhohen nga fushat, ndërsa `x-query-schema` mban formën e plotë të objektit dhe kufirin për fushat e panjohura. Lista, fushat opsionale, nullability dhe enum-et rrjedhin nga DTO-ja.
- UUID-ja ka 36 karaktere, modelin e përbashkët jozero dhe normalizim në shkronja të vogla. Versionet JSON janë integer me kufij të shprehur. Query-t numerike përdorin tekst kanonik dhe `x-integer-range` për vlerën pas konvertimit. `x-decimal` përshkruan precision dhe scale të decimalit si tekst, pa humbje saktësie.
- Datat lokale kanë formatin `date`. Instantet verifikojnë kalendarin, offset-in, vitin pas normalizimit në UTC dhe rendin mes fillimit dhe mbarimit. Konvertimi i daljes dokumenton tekstin UTC me milisekonda. Marrëdhëniet mes fushave, kufiri numerik mbi tekstin, zonat IANA të njohura nga serveri dhe përsëritja e header-ave vazhdojnë të verifikohen në Zod, në guard ose nga transporti. [DTO dhe provat P04.01](api-architecture-validation.md)
- Për versionet e biznesit, komponentët dokumentojnë `{ data, meta: { requestId } }` për burimin dhe listën, metadata e faqosjes dhe `201` me `Location`. `204` përshkruhet pa `content`. Komponentët kombinohen me projeksionin specifik të metodës. Rrugët e tabelës ruajnë format e tyre të trashëguara dhe readiness përdor `{ status: "unavailable", database: "unavailable" }` në 503.
- Përgjigjet marrin `X-Request-Id`. Serveri normalizon një UUID të vetëm të vlefshëm dhe zëvendëson vlerat e pavlefshme ose të dyfishta. Përgjigjet e mbrojtura dhe gabimet marrin `Cache-Control: no-store`. `401` përdor `WWW-Authenticate: Bearer`. [Kontratat e përgjigjeve](api-response-pagination-contracts.md)

## Gabimet

Rrugët e trashëguara përdorin `{ statusCode, code, message, error? }` dhe statusin special të readiness. Biznesi i versionuar përdor `{ error: { code, message, details?, retryable? }, meta: { requestId } }`. Për secilin status, kodet e operacionit vijnë nga katalogu i aplikacionit. `details` shfaqet kur validimi mund të japë fusha të lejuara dhe kufizohet në tetë hyrje me kodin `INVALID_FIELD`. `retryable: true` sinjalizon vetëm klasifikimet teknike që e vendosin atë.

| Statusi | Shembuj nga katalogu |
| --- | --- |
| 400 | `REQUEST_VALIDATION_FAILED`, `REQUEST_BODY_INVALID`, `REQUEST_PATH_INVALID`, `HOSPITAL_CONTEXT_REQUIRED`, `CURSOR_INVALID`, `IDEMPOTENCY_KEY_REQUIRED`, `IDEMPOTENCY_KEY_INVALID` |
| 401 | `AUTH_CREDENTIALS_MISSING`, `AUTH_TOKEN_INVALID`, `AUTH_TOKEN_EXPIRED` |
| 403 | `APPLICATION_PROFILE_DISABLED`, `HOSPITAL_ACCESS_DENIED`, `PERMISSION_DENIED` |
| 404 | `RESOURCE_NOT_FOUND` për burim të padisponueshëm për thirrësin |
| 409 | `BUSINESS_STATE_CONFLICT`, `EXPECTED_VERSION_CONFLICT`, `IDEMPOTENCY_CONFLICT`, `HOSPITAL_TRANSACTION_CONFLICT` |
| 413 / 415 | `REQUEST_BODY_TOO_LARGE` / `REQUEST_CONTENT_UNSUPPORTED` |
| 500 | `INTERNAL_ERROR`, `HOSPITAL_TRANSACTION_FAILED` |
| 503 | `AUTH_PROVIDER_TIMEOUT`, `HOSPITAL_CONTEXT_UNAVAILABLE`, `TRANSACTION_OUTCOME_UNKNOWN` |

Kufiri i trupit konfigurohet nga `HTTP_BODY_LIMIT_BYTES`, me parazgjedhje 65,536 bajte. Përgjigjet e diagnostikës përmbajnë kodin dhe mesazhin e kontrolluar. [Katalogu i kodeve](../../backend/src/http/application-errors.ts) · [Filtri global](../../backend/src/http/api-exception.filter.ts)

## Faqosja dhe filtrat

Kufiri i zakonshëm është **20** sipas parazgjedhjes dhe maksimumi **100**. Inbox-i i provës ka maksimumin **99**, duke lënë një rresht shtesë brenda kufirit SQL. Pranohen `category` me `WORKFLOW`, `CLINICAL`, `EMERGENCY`, `OPERATIONS`, `priority` me `LOW`, `NORMAL`, `HIGH`, `CRITICAL`, dhe `includeArchived` me `true` ose `false`, parazgjedhje `false`. Renditja është `createdAt DESC, recipientId DESC`. Parametrat e renditjes pranojnë vetëm `sort=createdAt` dhe `direction=desc`.

Cursor-i është i patejdukshëm për klientin, i versionuar dhe i lidhur me koleksionin, aktorin, spitalin, anëtarësinë, filtrat dhe renditjen. HMAC-SHA-256 kontrollon integritetin. Kur rreshti shtesë ekziston, `hasMore=true` dhe `nextCursor` është pozicioni i fundit i kthyer. Në faqen finale ose bosh `hasMore=false` dhe `nextCursor=null`. Çdo kërkesë faqosjeje riverifikon autorizimin dhe lexon gjendjen aktuale me kufi keyset. Ndryshimet e autorizimit dhe të gjendjes mund të ndikojnë në faqet pasuese.

Për vazhdimësi mes proceseve, `API_CURSOR_SIGNING_KEY` duhet të jetë një çelës i përbashkët prej 32 bajtesh në format kanonik base64url. Në mungesë të konfigurimit procesi ka çelës efemer. Ndryshimi i papajtueshëm i çelësit i bën cursor-at e mëparshëm të pavlefshëm dhe lista rifillohet nga faqja e parë. [Kontrata e faqosjes](api-response-pagination-contracts.md) · [DTO i inbox-it](../../backend/src/modules/contextual-access/notification-inbox.dto.ts)

## Transaksionet dhe idempotenca

Metodat e shërbimit marrin `HospitalTransaction`, përdorin klientin e autorizuar dhe thërrasin SQL me emër fiks. Workflow `START` verifikon versionin e detyrës dhe përdor idempotencën native. Hapja e kërkesës me detyrë fillestare kompozon `create_request` dhe `create_task`. Rezervimi i pajisjes me `OPERATIONS` verifikon versionin e asetit. Për këto rutina PostgreSQL ruan regjistrimin e çelësit, gjendjen, auditin dhe outbox-in në kufirin atomik përkatës. [Inventari i lidhjeve](../../backend/scripts/inspect-transaction-bindings.mjs) · [Kontratat transaksionale](transactional-domain-services.md)

Kur rutina e mbështet idempotencën, `Idempotency-Key` është një UUID i vetëm me 36 karaktere, jozero, i normalizuar me shkronja të vogla. Vlerat e bashkuara ose të përsëritura refuzohen. Çelësi dhe fingerprint-i operojnë në scope të spitalit, aktorit dhe operacionit. Argumente të ndryshme me të njëjtin çelës japin `409 IDEMPOTENCY_CONFLICT`. Riparaqitja e autorizuar kthen identifikuesin e komituar me korrelacionin e kërkesës aktuale. Versioni i vjetruar dhe konflikti i gjendjes kanë kodet e tyre.

Vetëm Workflow `START` aktivizon riprovimin automatik pas abortit teknik të konfirmuar. Maksimumi është **dy tentativa** në **6,500 ms**, pritje **25 ms**, me të paktën **150 ms** për tentativën e dytë. Secila tentativë ka transaksion dhe autorizim të freskët me çelësin dhe argumentet origjinale. `503 TRANSACTION_OUTCOME_UNKNOWN` tregon mungesë konfirmimi të commit-it dhe ndal riprovimin automatik. Riverifikimi i rezultatit me po atë çelës është i mundur për kontratat e provuara me rezultat të mbajtur, sipas autorizimit aktual. Kufijtë e retry janë konfigurim inxhinierik për ekzekutimin. [Kufijtë në kod](../../backend/src/modules/contextual-access/mutation-retry.ts) · [Provat e commit-it dhe revokimit](../../backend/test/database/workflow.db-spec.ts)
