# P15-D — Kontrata Realtime

SSE përdor HTTP-në ekzistuese për një drejtim, nga backend-i te klienti. Një projeksion i kufizuar PostgreSQL llogarit revizionin e inbox-it vetëm nga rreshtat që marrësi mund të lexojë aktualisht. Revizioni përfshin ID-në e marrësit dhe kohët e leximit, konfirmimit dhe arkivimit. Ndryshimet e qasjes ndryshojnë bashkësinë e dukshme. Kjo lejon zbulimin e shtesave, heqjeve dhe tranzicioneve të të njëjtit njoftim me një përgjigje minimale dhe pa broker shtesë.

## Protokolli

| Pjesa | Kontrata |
| --- | --- |
| Hapja | `GET /api/v1/hospitals/communication/notifications/realtime` me `Authorization: Bearer …` dhe `X-Hospital-Id`. `Accept: text/event-stream` i shpreh formatin klientit dhe proxy-t. Kërkohet `notification.inbox.read`. |
| Përgjigjja | `text/event-stream; charset=utf-8`, `Cache-Control: no-store, no-transform`, `X-Accel-Buffering: no`. Korniza e parë vendos `retry: 3000`. |
| Ndryshimi | Event-i `inbox.invalidate` bart vetëm `{"resource":"notification.inbox"}` dhe `id` opak. Hapja pa cursor dërgon një invalidim fillestar. |
| Rikthimi | Dërgo `Last-Event-ID` me ID-në e fundit të aplikuar. Krahasimi i revizionit kap ndryshimin gjatë shkëputjes. I njëjti revizion sjell heshtje deri në ndryshimin pasues ose heartbeat. Nënshkrimi lidh koleksionin, rendin, subjektin, anëtarësinë dhe spitalin. Token-i skadon pas 15 minutash. |
| Autorizimi aktiv | Çdo rreth 2 s shërbimi riprovon token-in te verifikuesi i besuar dhe ekzekuton me profilin, anëtarësinë, lejen dhe kontekstin aktual. Skadimi i token-it dhe kufiri prej 60 s mbyllin stream-in. Gabimi i verifikimit ose i databazës mbyll stream-in pas hapjes. |
| Kufijtë | Deri në 2 streams për subjekt dhe 64 për instancë. HTTP 429 përfshin `Retry-After`. Komentet heartbeat vijnë në rreth 10 s pa ndryshim. Një kanal me backpressure mbyllet para akumulimit të kornizave. Shutdown ndalon streams e hapur. |
| Metrika | `GET /api/v1/hospitals/communication/notifications/realtime/metrics` me `notification.worker.manage` numëron lidhjet aktive të spitalit vetëm për instancën. |

Rendi i sinjaleve në lidhje ndjek revizionet e vëzhguara. Disa commit-e brenda një intervali mund të bashkohen. Rikthimi sjell snapshot-in aktual nëpërmjet API-ve dhe ruan kuptimin e invalidimit edhe kur revizioni i dukshëm mbetet i njëjtë. Realtime nuk ofron replay të operacioneve: cursor-i merr vendim vetëm për rifreskimin. Përdor të njëjtin `API_CURSOR_SIGNING_KEY` të mbrojtur për instancat e të njëjtit mjedis. Rotacioni i çelësit i bën cursor-ët e mëparshëm të pavlefshëm.

## P16 — kontrata për frontend

- Në navigimin e autentikuar përdor badge nga `GET /notifications/unread`. Pas përzgjedhjes së spitalit ngarko inbox-in, historikun dhe detajet me të njëjtën anëtarësi. Në ekranin e një njoftimi shfaq veprime të veçanta për lexim, konfirmim dhe arkivim.
- Në cilësime shfaq kategoritë, preferencat aktuale dhe gjendjen e endpoint-it. Ruaj `Idempotency-Key` për riprovën identike. Pas konfliktit të versionit ngarko preferencën aktuale. Për endpoint-in kërko rifreskim të kontrolluar të gjendjes `PENDING`, `VERIFIED`, `REVOKED`.
- Në shtresën e transportit të P16, përdor `fetch` që lexon stream-in me header-at e autentikuar. Expo dokumenton `expo/fetch` me `ReadableStream` në mobile dhe web. Në web mund të përdoret `fetch` me lexim të trupit si stream dhe dekodim inkremental UTF-8. Vendos host të përbashkët ose CORS të miratuar për `Authorization`, `X-Hospital-Id` dhe `Last-Event-ID`. [Expo Fetch](https://docs.expo.dev/versions/latest/sdk/expo/) · [MDN SSE](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events)
- Pas `inbox.invalidate` bashko rifreskimet për inbox dhe unread dhe lexo detajin nëse ekrani përkatës është i hapur. Për një veprim të domenit ngarko burimin përmes API-së së laboratorit, radiologjisë, Workflow ose domenit përkatës. Kur ka leje, trace kthen `kind` për interpretim të referencës. Dedupliko kornizën me ID-në e fundit të aplikuar brenda kontekstit aktual.
- Abort-o stream-in kur ndryshon spitali, anëtarësia ose sesioni. Largo cursor-in dhe cache-in e kontekstit të mëparshëm. Pas humbjes së rrjetit provo nga 3 s me backoff deri në 30 s dhe zbato `Retry-After`. Pas `CURSOR_INVALID` rifresko burimet dhe hap stream të ri. Për 401 ose 403 rifresko sesionin ose përzgjedh një anëtarësi të vlefshme përpara lidhjes.
- Përputhe përzgjedhjen e spitalit me rrjedhën P16.06 të metadatave dhe lejeve. Varësia e UI-së është OpenAPI P15 dhe kontrolli i rregullt i regresionit në web, Expo dhe dy platformat mobile. [Kontratat e kontekstit të P16.06](shared-contract-integration-int-01.md) · [OpenAPI](openapi.json)

## Dorëzimi P17

Përdor skenarët O–Q për të verifikuar proxy-n, ndërprerjet e rrjetit, rifillimin e aplikacionit nga background, kalimin e spitalit, revokimin gjatë lidhjes, rotacionin e çelësit dhe ngarkesën në instanca të shumëfishta. Mat vonesën e refetch-it nga klienti dhe volumin e kërkesave te verifikuesi. Distanco konfirmimin e njoftimit nga konfirmimi klinik në UI dhe në provat e integrimit. Testet lokale përdorin HTTPS sintetik për autentikimin dhe Node HTTP streaming të artefaktit të kompiluar. Validimi me proxy dhe pajisje fizike i përket integrimit të sistemit.

[Implementimi SSE](../../backend/src/modules/communication-notifications/notification-realtime.service.ts) · [Provat e stream-it dhe të revokimit](../../backend/test/database/communication.db-spec.ts)
