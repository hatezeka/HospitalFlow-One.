# P15 — Communication, njoftimet dhe Realtime

## Katalogu inxhinierik

- NOT-API-01 — Production Communication and Notifications module.
- NOT-API-02 — Authorized notification inbox and history.
- NOT-API-03 — Unread state and explicit read transitions.
- NOT-API-04 — Notification acknowledgement and domain responsibility separation.
- NOT-API-05 — Authorized notification preferences.
- NOT-API-06 — Verified endpoint lifecycle and revocation.
- NOT-API-07 — Authoritative cross-domain event traceability.
- NOT-API-08 — Recipient resolution and contextual authorization.
- NOT-API-09 — Transactional outbox and rollback integrity.
- NOT-API-10 — Idempotent event materialization and deduplication.
- NOT-API-11 — Restricted production notification worker.
- NOT-API-12 — Concurrent claiming, leases and fencing integrity.
- NOT-API-13 — Retry, permanent failure and restart recovery.
- NOT-API-14 — Unknown external delivery-outcome reconciliation.
- NOT-API-15 — Provider-adapter integration and external payload privacy.
- NOT-API-16 — Authenticated realtime delivery and resource isolation.
- NOT-API-17 — Realtime reconnection, ordering and revocation safeguards.
- NOT-API-18 — Contextual security, privacy and operational limits.
- NOT-API-19 — Transactional, concurrency, audit and cross-domain integrity.
- NOT-API-20 — Production API, worker, complete regression and frontend integration handoff.

## Inventari HTTP dhe SQL

Prefiksi është `/api/v1/hospitals/communication`. Çdo rrugë përdor bearer të verifikuar dhe `X-Hospital-Id`. Për kërkesa versionale përgjigjja përmban `data` dhe `meta.requestId`, me `meta.pagination` për faqet. Çdo API e mbrojtur riverifikon lejet në transaksionin runtime përpara leximit ose replay-t të shkrimit.

| Metoda dhe rruga | Funksioni vendas | Leja |
| --- | --- | --- |
| GET `/notifications/inbox`, `/notifications/history` | `list_inbox` me cursor deri në 99 rreshta. Historiku përfshin statusin e arkivimit. | `notification.inbox.read` |
| GET `/notifications/inbox/{recipientId}` | `read_notification`. Përmbajtja e modelit, referencat e autorizuara dhe gjendja e marrësit. | `notification.inbox.read` |
| GET `/notifications/unread` | `unread_count`. Numër personal, i filtruar sipas autorizimit aktual. | `notification.inbox.read` |
| GET `/notifications/categories` | Kodet e DTO-së nga enum-et e kategorive dhe kanaleve. | `notification.inbox.read` |
| POST `/notifications/inbox/{recipientId}/read`, `/archive` | `mark_read`, `archive_notice`. Arkivimi kërkon plotësimin e detyrimeve të shfaqura. | `notification.inbox.update` |
| POST `/notifications/inbox/{recipientId}/acknowledge` | `acknowledge`. Kohë konfirmimi e qëndrueshme për detyrimin e njoftimit. | `notification.acknowledge` |
| GET, POST `/notifications/preferences` | `read_preferences`, `configure_preference`. Shkrimi kontrollon versionin dhe `Idempotency-Key`. | `notification.preference.manage` |
| GET `/notifications/endpoints`, `/notifications/endpoints/{endpointId}` | `read_own_endpoints` me faqosje ose identitet personal. Projekton verifikim dhe revokim. | `notification.channel.manage` |
| POST `/notifications/endpoints`, `/notifications/endpoints/{endpointId}/revoke` | `register_endpoint`, `revoke_endpoint` me `Idempotency-Key`. Kanali i regjistrimit është PUSH me referencë UUID opake. | `notification.channel.manage` |
| GET `/notifications/realtime` | `inbox_revision` dhe SSE i autentikuar. | `notification.inbox.read` |
| GET `/notifications/realtime/metrics` | Numër i lidhjeve aktive të instancës për spitalin aktual. | `notification.worker.manage` |
| POST `/threads`, GET `/threads/{threadId}` | `create_thread` me çelës idempotent dhe `read_thread` për Care. | `communication.thread.create`, `communication.thread.read` |
| POST `/threads/{threadId}/participants`, `/threads/{threadId}/participants/{participantId}/remove` | `add_participant`, `remove_participant` me version, çelës dhe marrëdhënie të vlefshme. | `communication.participant.manage` |
| GET, POST `/threads/{threadId}/messages` | `list_messages`, `send_message`. Histori e faqosur, tekst i thjeshtë deri në 1 000 shenja dhe çelës idempotent për dërgim. | `communication.message.read`, `communication.message.send` |
| POST `/threads/{threadId}/messages/{messageId}/receipt` | `confirm_message_receipt`. Dëshmi personale për një mesazh të dukshëm nga pjesëmarrës tjetër. | `communication.message.acknowledge` |
| GET `/audit/requests/{requestId}` | `read_audit` operacional me grant të deleguar. Projekton deri në 25 ngjarje për kërkesë operacionale. | `audit.history.read` |
| GET `/notifications/inbox/{recipientId}/trace` | `trace_inbox` dhe `read_trace`. Kthen gjurmë të filtruara të outbox-it, detyrës dhe punës së dorëzimit. | `notification.inbox.read`, `audit.trace.read` |

Në mungesë të një preference të ruajtur, `IN_APP` është aktiv. Politikat e detyrueshme të spitalit mund të krijojnë detyrime në inbox sipas SQL. Kodet `EMAIL`, `SMS` dhe `REALTIME` pasqyrojnë katalogun e preferencave vendase. Implementimi SSE sinkronizon inbox-in e autorizuar dhe përdor lejen aktuale të inbox-it. Verifikimin e kryen worker-i duke kontrolluar provën e lidhur me regjistrimin. Gjendjet `PENDING`, `VERIFIED` dhe `REVOKED` lexohen pa referencë ofruesi ose dëshmi zotërimi.

Politikat dhe template-et menaxhohen përmes rutinave vendase `configure_template`, `configure_policy`, `publish_policy` dhe `read_policy` me autorizimin e tyre. Auditi klinik dhe i sigurisë, retencioni, rikuperimi administrativ `recover_unknown` dhe konfirmimi i ofruesit `confirm_provider_receipt` mbeten veprime të roleve të kufizuara SQL. Përdoruesi ka API për arkivimin individual dhe historinë. [OpenAPI](openapi.json) · [Kontratat e databazës](database-operation-manifest.json) · [Worker-i](notification-worker-runtime.md)

## Gjurmueshmëria e kërkesave CN-01–CN-20

| Formulimi origjinal | Kontrata P15 dhe evidenca |
| --- | --- |
| CN-01 Gjenerimi i ngjarjes | Shkrimi vendas i ngjarjes dhe outbox-it në transaksionin burimor. G provon rollback-un dhe worker-in pas tij. |
| CN-02 Marrës të autorizuar | `materialize_event`, `target_allowed`, `recipient_allowed`. D, E dhe F mbulojnë marrësit, izolimin dhe revokimin. |
| CN-03 Njoftim në aplikacion | `pending_event_handoffs` dhe materializimi në inbox përmes politikës së publikuar. A, D, H. |
| CN-04 Inbox personal | Lista, detaji dhe numërimi me leje dhe cursor personal. A dhe E. |
| CN-05 Shënim si i lexuar | Veprim i shprehur dhe përsëritje me të njëjtën kohë. B. |
| CN-06 Konfirmim i rëndësishëm | `acknowledge` vetëm për detyrimin Communication, me prova të veçanta klinike në Laboratory dhe Radiology. B dhe R. |
| CN-07 Preferenca | Version, idempotencë, parazgjedhja IN_APP dhe përjashtimi i politikës së detyrueshme. C. |
| CN-08 Prioritet | Publikimi vendas i versionuar, përfshirë kufirin e ngjarjeve me rëndësi të deklaruar nga njeriu. Provat e publikimit dhe të domeneve. |
| CN-09 Kanal i autorizuar | Regjistrimi, prova e zotërimit të worker-it, gjendja dhe revokimi. C, F dhe L. |
| CN-10 Gjurmimi i dorëzimit | Job-i, `STARTED`, pranimi i ofruesit, konfirmimi i pavarur vendas dhe gjurma e sigurt. I–N. |
| CN-11 Retry | Maksimumi vendas, pritja, shtyrja e rezultatit të pasigurt dhe rikuperimi me dëshmi. J, K, M dhe N. |
| CN-12 Ndalim i dublikatave | Identiteti i ngjarjes, marrësi, job-i, batch-i dhe fence-i. H, I dhe J. |
| CN-13 Thread i autorizuar | Krijim, lexim dhe administrim pjesëmarrjeje me kontekst të vazhdueshëm Care. Prova HTTP e thread-it dhe revokimit. |
| CN-14 Dërgimi i mesazhit | Mesazh me tekst të thjeshtë me idempotencë dhe histori që nis pas hyrjes në thread. Provat native dhe HTTP. |
| CN-15 Marrja e mesazhit | `confirm_message_receipt` me konfirmim të pavarur dhe mbrojtje nga konfirmimi i mesazhit vetjak. Prova HTTP. |
| CN-16 Eskalimi | Scheduler i kufizuar `due_escalations` dhe eskalimi vendas. Provat e konkurrencës me konfirmimin në Laboratory. |
| CN-17 Historik njoftimesh | Lista historike dhe arkivimi i autorizuar. Prova HTTP A dhe mbrojtja e detyrimeve native. |
| CN-18 Historik auditimi | API e deleguar për kërkesat operacionale. Auditi klinik dhe i sigurisë përdorin kontratat e veçanta SQL. |
| CN-19 Gjurmë ndër-domenore | `trace_inbox`, ID-të e vërteta dhe metadata e punës së marrësit. Prova e trace në A dhe e projeksionit pritës në Emergency. |
| CN-20 Retencion | Arkivim me detyrime të zgjidhura dhe politika vendase `configure_retention` / `apply_inbox_retention`. Politika institucionale e fshirjes dhe eksporti kërkojnë autorizimin e tyre. |

## Regjistri i punës P15

| Paketa | Rezultati dhe evidenca |
| --- | --- |
| P15-A API | DTO të rrepta, kontrata HTTP, lexime dhe tranzicione nën RLS, projeksione personale, thread-et dhe historia operacionale. |
| P15-B Ngjarje | Matricë e katalogut v1, prodhuesve, marrëdhënieve dhe kufirit audit. Materializim në worker përmes outbox-it autoritativ. [Inventari](communication-event-coverage.md) |
| P15-C Worker | Proces i veçantë, principal i kufizuar, leases, provo/verifiko, monitorim, skenarë sintetikë dhe rakordim me evidencë. [Worker-i](notification-worker-runtime.md) |
| P15-D Realtime | SSE, invalidime pa payload të domenit, cursor i firmosur, rikthim, revokim dhe kufij. [Realtime dhe P16](realtime-integration-contracts.md) |
| P15-E Integrim | Regresioni i plotë, artefakti prodhues, migrimi, katalogu dhe dorëzimi P17. Provat e pranimit raportohen më poshtë. |

## Migrimi 43

Mangësitë u riprodhuan në PostgreSQL 18 me 42 migrime. Leximi direkt i tabelave të endpoint-it, marrësve, outbox-it dhe punëve u refuzua me `42501`. Thirrjet për projeksionin e endpoint-it dhe revizionin e inbox-it dhe përzgjedhjet e worker-it që mungonin kthyen `42883`. `pending_event_handoffs` ekzistonte në P02.12 dhe u ripërdor.

`20261208020000_integrate_communication_notification_realtime_contracts` shton dy funksione runtime (`read_own_endpoints` dhe `inbox_revision`) dhe katër worker (`pending_endpoint_verifications`, `due_escalations`, `reject_invalid_endpoint` dhe `worker_queue_metrics`). Secili ka `search_path=pg_catalog, pg_temp`, kontroll të brendshëm të autoritetit dhe grant vetëm për principalin e nevojshëm. SQL përdor tabelat dhe indekset ekzistuese. SHA-256 `20623c818b0ece2ec6fea40e93b2e082a1a8e7a6c8e3a68a6e83024fa196baf8`.

| Inventari | P14 | P15 |
| --- | ---: | ---: |
| Operacione HTTP / OpenAPI paths | 517 / 448 | 542 / 470 |
| Migrime | 42 | 43 |
| Skema / tabela RLS / politika | 17 / 249 / 265 | 17 / 249 / 265 |
| FK / kufizime të tjera / indekse | 639 / 3 175 / 856 | 639 / 3 175 / 856 |
| Role / leje / lidhje lejesh | 23 / 340 / 778 | 23 / 340 / 778 |
| Funksione runtime / sync / worker | 555 / 5 / 9 | 557 / 5 / 13 |
| Lidhje transaksionale runtime | 458 | 478 |

[Migrimi 43](../../backend/prisma/migrations/20261208020000_integrate_communication_notification_realtime_contracts/migration.sql) · [Manifesti live PostgreSQL](database-operation-manifest.json)

## Provat A–S

| Skenari | Evidenca e ekzekutimit |
| --- | --- |
| A — Inbox dhe unread | Artefakti HTTP liston, numëron, kthen detajin dhe historikun sipas autorizimit. Faqet ruajnë radhitjen. |
| B — Lexim, konfirmim dhe përgjegjësi | `readAt` dhe `acknowledgedAt` ndryshojnë veçmas. Detyra mbetet `ASSIGNED`, kërkesa `OPEN` dhe caktimi `OFFERED`. |
| C — Preferenca dhe verifikim | Provat e versionit, replay-t, trupit të panjohur, identitetit të gabuar, verifikimit të worker-it, leximit të pronarit dhe revokimit. |
| D — Prodhuesit realë | Opsionet Workflow dhe pacienti i lidhur, rishikimet Nurse/Doctor, Laboratory, Radiology, Nutrition dhe mesazhi pritës Emergency kanë prova në suite të domeneve. Worker-i i kompiluar materializon caktime të krijuara nga Workflow. |
| E — Izolimi | Pronari lexon detajet. Kërkesat e një përdoruesi të palidhur dhe të një spitali tjetër refuzohen. |
| F — Revokimi | RLS dhe funksionet native kontrollojnë anëtarësinë, Care, caktimin, ndarjen pritëse dhe endpoint-in. SSE rifreskon verifikimin e sesionit dhe mbyllet gjatë lidhjes. |
| G — Rollback i burimit | Pas një dështimi të injektuar mungojnë outbox-i, ngjarja dhe çelësi i provës. Worker-i i kompiluar lexon zero artikuj për kërkesën e kthyer mbrapsht. Gjurmët atomike të materializimit provohen veçmas. |
| H — Deduplikim | Dy procese worker për të njëjtin input krijojnë një njoftim dhe nga një identitet për marrës. |
| I — Claim paralel | Dy procese punojnë mbi të njëjtat radhë. Prova e `FOR UPDATE SKIP LOCKED` dhe regjistri `STARTED` konfirmojnë marrjen e vetme aktive. |
| J — Skadim dhe fence | Tentativa e skaduar pa dërgim merret me fence të ri. Dy thirrjet me fence të vjetër refuzohen. Native `renew_lease` dhe skadimi pas `STARTED` verifikohen në provat PostgreSQL. |
| K — Retry | Dështimi i përkohshëm rikthehet mbi orarin vendas. Politika me një tentativë përfundon `EXHAUSTED`. |
| L — Permanent dhe endpoint | Punët terminale ruajnë evidencë. Adresa e pavlefshme revokohet në të njëjtin transaksion. Permanent i zakonshëm ruan adresën aktive. |
| M — Rezultat i panjohur | Timeout-i dhe përgjigjja e pasigurt shkojnë në `UNKNOWN`. Vetëm skenari me provë të pavarur të mosdërgimit rikuperohet me aktor dhe evidencë. |
| N — Restart | Procesi i ri merr gjendjen vendase të punës dhe tentativave, me të njëjtin job dhe prova të qëndrueshme. |
| O — SSE me autentikim | Klienti me bearer dhe anëtarësi merr invalidim minimal gjatë një commiti të autorizuar. Çdo burim lexohet veçmas. |
| P — Reconnect | Cursor-i i manipuluar ose i një anëtarësie tjetër refuzohet. Snapshot-i i pandryshuar nuk ridërgohet. Leximi dhe konfirmimi japin revizione të vëzhguara të ndryshme. |
| Q — Revokim dhe limite | Prova e një sesioni të revokuar, anëtarësisë, kalimit të spitalit, kufirit 429 dhe skadimit të token-it gjatë pritjes për snapshot-in e parë. |
| R — ACK klinik | Rastet me release të vërtetë në Laboratory dhe Radiology përdorin API-në Communication të artefaktit P15. Testet ruajnë verifikimin e detyrimit të veçantë në API-në e domenit. |
| S — Regresion | Provat e auditimit, idempotencës dhe rollback-ut në domene, katalogu i granteve dhe krahasimi i identiteteve të plota të testeve dhe rrugëve. |

[P15 dhe kontrata vendase](../../backend/test/database/communication.db-spec.ts) · [Ndarja e konfirmimeve Laboratory](../../backend/test/database/laboratory.db-spec.ts) · [Ndarja e konfirmimeve Radiology](../../backend/test/database/radiology.db-spec.ts)

## Handoff P17

Përdor artefaktin me build dhe varësi të riprodhuara, OpenAPI P15, manifestin e lejeve dhe migrimin 43. Nis HTTP dhe worker si procese të ndara dhe verifiko shëndetin me etiketa agregate. Në mjedisin e izoluar të integrimit ushtro caktimin, materializimin, badge-in P16, rifreskimin, konfirmimin dhe gjurmën e auditimit për të njëjtën ngjarje. Provat e sistemit mbulojnë rifillimin pas dështimit, revokimin aktiv, testet e proxy-t, volum realist dhe rregullat e ofruesit të miratuar për identitet, pajisje dhe rakordim. Pranimi klinik, provat me pajisje fizike dhe dërgimi i jashtëm real janë hapa të veçantë të integrimit.

[Integrimi i klientit P16 dhe rikthimi](realtime-integration-contracts.md) · [Procedura operacionale e worker-it](notification-worker-runtime.md)

## Matrica e pranimit

Të gjitha statuset PASS i përkasin fushëveprimit inxhinierik lokal me PostgreSQL 18 në loopback, identitet sintetik HTTPS dhe adapter sintetik. Integrimi institucional dhe prova e pajisjeve reale kanë kriteret e tyre.

| ID | Kontrata dhe prova | Statusi |
| --- | --- | --- |
| NOT-API-01 | Moduli NestJS me 25 operacione të mbrojtura, secili i ushtruar përmes artefaktit. OpenAPI përputhet me inventarin. | PASS |
| NOT-API-02 | `list_inbox`, `read_notification` dhe historia. A, E. | PASS |
| NOT-API-03 | `unread_count` dhe `mark_read`. Read është idempotent dhe i veçantë nga konfirmimi. A, B. | PASS |
| NOT-API-04 | `acknowledge` ruan përgjegjësinë e kërkesës dhe konfirmimet klinike. B, R. | PASS |
| NOT-API-05 | `read_preferences` dhe `configure_preference` me version, leje dhe replay. C. | PASS |
| NOT-API-06 | Regjistrim, prova e lidhur e worker-it, revokimi dhe projeksioni vetjak. C, F, L. | PASS |
| NOT-API-07 | 15 kontrata v1 dhe indeksi i 273 thirrjeve burimore, me rrugëzim dhe kufij të shprehur auditimi. D. | PASS |
| NOT-API-08 | Autorizimi i kandidatit, i marrësit, i Care, caktimit dhe grantit pritës. D, E, F. | PASS |
| NOT-API-09 | Burimi, event-i, outbox-i dhe auditimi nën transaksionin vendas. G, S. | PASS |
| NOT-API-10 | Rezolutë për event, marrës unik dhe job unik sipas kanalit. H. | PASS |
| NOT-API-11 | Proces i kompiluar `start:notifications`, 13 rutina worker dhe grante të verifikuara. I–N. | PASS |
| NOT-API-12 | Claim me `SKIP LOCKED`, leasat dhe fence-i. Dy procese reale dhe rrjedha e skadimit. I, J. | PASS |
| NOT-API-13 | `RETRY_WAIT`, `EXHAUSTED`, dështimi permanent dhe rikthimi nga gjendja e qëndrueshme. K, L, N. | PASS |
| NOT-API-14 | Gjendja `UNKNOWN` dhe rikuperimi nga operatori vetëm me provë të pavarur të mosdërgimit. M. | PASS |
| NOT-API-15 | Adapteri sintetik ushtron pranimin, dublikatin, gabimet, timeout-in, rezultatin e pasigurt dhe adresën e pavlefshme. Teksti i jashtëm minimizohet. K, L, M. | PASS |
| NOT-API-16 | SSE në artefaktin HTTP, autentikim dhe invalidim personal. E, O. | PASS |
| NOT-API-17 | Resume HMAC, kufizim sipas anëtarësisë, rend i revizioneve dhe mbyllje gjatë skadimit ose revokimit. P, Q. | PASS |
| NOT-API-18 | Leje në transaksion, RLS, projeksione, metrika agregate dhe kufij lidhjesh. C, E, F, Q. | PASS |
| NOT-API-19 | Audit i materializimit dhe i dorëzimit, integriteti ndërmjet domeneve dhe rollback. D, G, H, I, R, S. | PASS |
| NOT-API-20 | Të tri suitat e plota, 25 operacionet në artefakt, shëndeti HTTP/worker dhe dorëzimet P16/P17. A–S. | PASS |

## Evidenca përfundimtare

| Komanda ose kontrolli | Rezultati |
| --- | --- |
| `npm run build` dhe `npm run prisma:validate` | 0. Prisma Client gjenerohet dhe skema validohet. |
| `npx tsc --noEmit --incremental false` në backend dhe `npx tsc --noEmit` në mobile | 0 dhe 0. |
| `npm run lint` | 0. |
| `node node_modules/vitest/vitest.mjs run` | 0. 293 teste unitare në 32 skedarë. |
| `node node_modules/vitest/vitest.mjs run --config ./vitest.config.e2e.ts` | 0. 258 teste HTTP në 23 skedarë. |
| `node node_modules/vitest/vitest.mjs run --config ./vitest.config.db.ts` | 0. 826 teste PostgreSQL në 42 skedarë, me artefaktin përfundimtar P15. |
| `prisma migrate deploy` dhe `migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | 0 për vendosjen e pastër, inkrementale, përsëritjen dhe diff-in bosh. |
| `npm run prepare:runtime`, `npm ci --omit=dev --offline` dhe `npm run start:notifications -- --once` | 0. Krahasimi i paketës dhe prova reale e worker-it në PostgreSQL 18. |
| `node scripts/openapi.mjs check`, `validate` dhe krahasimi i operacioneve | 0. Të 517 kontratat ekzistuese përputhen. |
| `node scripts/inspect-transaction-bindings.mjs` dhe katalogu live | 0. 478 lidhje transaksionale, 340 leje dhe grante të provuara për principalët. |
| `npm audit --json` dhe `npm audit --omit=dev --json` | 0 dhe 0. Zero gjetje në secilin audit. |
| `git fsck --full`, `git diff --check`, SHA-256 e migrimeve dhe kontrolli i mobile | 0. Krahasimi me blob-et Git konfirmoi 42 migrimet historike dhe direktivat e atributeve. |

**P15 PASS lokal.** 1 377 teste kaluan në 97 skedarë. Të 1 367 identitetet e checkpoint-it P14 u përputhën dhe u shtuan dhjetë skenarë PostgreSQL, me zero dështime dhe zero anashkalime. Të 25 operacionet P15 u ushtruan me HTTP të artefaktit dhe identitet sintetik HTTPS. Liveness vazhdoi të kthente 200 pas ndaljes së PostgreSQL. Readiness ktheu 503 dhe worker-i ktheu `degraded` me kod 1.

Artefakti përfshin `7303` skedarë dhe `1386` skedarë të build-it që përputhen byte për byte, duke përjashtuar cache-in inkremental lokal të TypeScript nga krahasimi. SHA-256 e inventarit të paketës është `b80ef4a843f19fcb00d7f009b457393415809b961206d6e5a83d051c6600c697`.

Provat paraprake zbuluan mospërputhje të projeksioneve objekt në OpenAPI dhe një kontroll të worker-it që përdorte emrin e skemës Workflow. Projeksionet u dokumentuan sipas formës së kthyer. Kontrolli i privilegjeve përdor OID të katalogut. Skenari i skadimit para projeksionit të parë SSE tani mbyll lidhjen brenda jetëgjatësisë së token-it. Provat e reja verifikojnë edhe gjendjen e detyrës vendase para arkivimit të njoftimit.

### Gjendja e Git-it dhe integrimi

Checkpoint-i i referencës është `2141964e2aa7fe7ad7720709a3245526aa1a35c5`, në degën `feature/hospitalflow-one-architecture`. P15 është në working tree. SHA-256 për `mobile/src/app/index.tsx` është `b045b50d9db963981e14382fd09edc2df07d180c22b174cb918c510f1b7b51f7`. SHA-256 për `mobile/src/services/api/client.ts` është `6db2063324df3d4ba51e1e6975c0d04aff06aff28d2d60fdd2425ad4c833635f`. Të dy krahasimet përputhen me gjendjen fillestare të P15. P16 merr kontratat për UI, ndërsa P17 merr evidencën dhe skenarët për integrimin e sistemit me autorizimin përkatës.

### Inventari i skedarëve P15

<details><summary>Skedarët e krijuar dhe të ndryshuar</summary>

- `AGENTS.md` (ndryshuar)
- `backend/package.json` (ndryshuar)
- `backend/scripts/inspect-transaction-bindings.mjs` (ndryshuar)
- `backend/scripts/prepare-runtime.mjs` (ndryshuar)
- `backend/src/app.module.ts` (ndryshuar)
- `backend/src/http/application-errors.ts` (ndryshuar)
- `backend/src/http/cursor-codec.ts` (ndryshuar)
- `backend/src/http/openapi-document.ts` (ndryshuar)
- `backend/src/http/openapi-operation.ts` (ndryshuar)
- `backend/src/modules/auth/auth.module.ts` (ndryshuar)
- `backend/src/modules/contextual-access/notification-inbox.dto.ts` (ndryshuar)
- `backend/src/modules/contextual-access/notification-inbox.service.ts` (ndryshuar)
- `backend/test/ambulance-management.e2e-spec.ts` (ndryshuar)
- `backend/test/ambulance-transport.e2e-spec.ts` (ndryshuar)
- `backend/test/appointment-management.e2e-spec.ts` (ndryshuar)
- `backend/test/cleaning-management.e2e-spec.ts` (ndryshuar)
- `backend/test/database/ambulance-management.db-spec.ts` (ndryshuar)
- `backend/test/database/ambulance-transport.db-spec.ts` (ndryshuar)
- `backend/test/database/ambulance.db-spec.ts` (ndryshuar)
- `backend/test/database/appointment-management.db-spec.ts` (ndryshuar)
- `backend/test/database/appointment.db-spec.ts` (ndryshuar)
- `backend/test/database/authorization.db-spec.ts` (ndryshuar)
- `backend/test/database/care.db-spec.ts` (ndryshuar)
- `backend/test/database/cleaning-management.db-spec.ts` (ndryshuar)
- `backend/test/database/communication.db-spec.ts` (ndryshuar)
- `backend/test/database/coordination.db-spec.ts` (ndryshuar)
- `backend/test/database/database-integration.db-spec.ts` (ndryshuar)
- `backend/test/database/doctor-management.db-spec.ts` (ndryshuar)
- `backend/test/database/emergency-dispatch.db-spec.ts` (ndryshuar)
- `backend/test/database/emergency-handover.db-spec.ts` (ndryshuar)
- `backend/test/database/emergency-team.db-spec.ts` (ndryshuar)
- `backend/test/database/equipment-management.db-spec.ts` (ndryshuar)
- `backend/test/database/hospital.db-spec.ts` (ndryshuar)
- `backend/test/database/identity-sync.db-spec.ts` (ndryshuar)
- `backend/test/database/laboratory.db-spec.ts` (ndryshuar)
- `backend/test/database/nursing.db-spec.ts` (ndryshuar)
- `backend/test/database/nutrition.db-spec.ts` (ndryshuar)
- `backend/test/database/patient-management.db-spec.ts` (ndryshuar)
- `backend/test/database/pharmacy.db-spec.ts` (ndryshuar)
- `backend/test/database/postgres-fixture.ts` (ndryshuar)
- `backend/test/database/radiology.db-spec.ts` (ndryshuar)
- `backend/test/database/shared-contract-integration.db-spec.ts` (ndryshuar)
- `backend/test/database/transport-destination.db-spec.ts` (ndryshuar)
- `backend/test/database/workflow.db-spec.ts` (ndryshuar)
- `backend/test/doctor-management.e2e-spec.ts` (ndryshuar)
- `backend/test/internal-transport.e2e-spec.ts` (ndryshuar)
- `backend/test/nursing.e2e-spec.ts` (ndryshuar)
- `backend/test/openapi.e2e-spec.ts` (ndryshuar)
- `backend/test/patient-management.e2e-spec.ts` (ndryshuar)
- `backend/test/support/compiled-api-runtime.ts` (ndryshuar)
- `backend/test/support/synthetic-auth-provider.ts` (ndryshuar)
- `docs/architecture/database-operation-manifest.json` (ndryshuar)
- `docs/architecture/openapi.json` (ndryshuar)
- `docs/architecture/overview.md` (ndryshuar)
- `backend/prisma/migrations/20261208020000_integrate_communication_notification_realtime_contracts/migration.sql` (krijuar)
- `backend/src/modules/communication-notifications/communication-audit.controller.ts` (krijuar)
- `backend/src/modules/communication-notifications/communication-notifications.module.ts` (krijuar)
- `backend/src/modules/communication-notifications/communication-thread.controller.ts` (krijuar)
- `backend/src/modules/communication-notifications/notification-contracts.ts` (krijuar)
- `backend/src/modules/communication-notifications/notification-inbox.controller.ts` (krijuar)
- `backend/src/modules/communication-notifications/notification-operations.service.ts` (krijuar)
- `backend/src/modules/communication-notifications/notification-preferences.controller.ts` (krijuar)
- `backend/src/modules/communication-notifications/notification-realtime.controller.ts` (krijuar)
- `backend/src/modules/communication-notifications/notification-realtime.service.ts` (krijuar)
- `backend/src/notification-worker/main.ts` (krijuar)
- `backend/src/notification-worker/notification-provider.ts` (krijuar)
- `backend/src/notification-worker/notification-worker.ts` (krijuar)
- `backend/src/notification-worker/synthetic-provider.ts` (krijuar)
- `backend/src/notification-worker/worker-config.ts` (krijuar)
- `backend/test/support/compiled-notification-ack.ts` (krijuar)
- `backend/test/support/notification-worker-runtime.ts` (krijuar)
- `docs/architecture/communication-event-coverage.md` (krijuar)
- `docs/architecture/communication-notifications-api.md` (krijuar)
- `docs/architecture/notification-worker-runtime.md` (krijuar)
- `docs/architecture/realtime-integration-contracts.md` (krijuar)

</details>
