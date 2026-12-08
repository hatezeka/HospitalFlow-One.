# P15 — Dorëzimi i kontratave për frontend

Ky është udhëzuesi për Claude Code në workspace-in frontend. Përdor commit-in dhe tree-n e fiksuar në `CONTRACT_MANIFEST.json` dhe verifiko `SHA256SUMS.txt` para gjenerimit të klientit. OpenAPI 3.1.2 është burimi i operacioneve, DTO-ve, media types, statusit dhe `x-authorization`. Katalogu TypeScript i lejeve dhe `ERROR_CODES.json` japin kodet e klientit.

## Vendosja në P16

P16.08 merr të 233 operacionet e shërbimeve spitalore të P14. Inventari i gjashtë zonave mbetet pjesë e ndarjes së plotë të operacioneve të frontend-it.

| Zona P16.08 | Operacione |
| --- | ---: |
| Transporti i brendshëm | 29 |
| Pajisjet dhe mirëmbajtja | 39 |
| Laboratori | 37 |
| Radiologjia | 38 |
| Farmacia | 45 |
| Ushqyerja | 45 |

Vendose Communication në shtresën e përbashkët të veçorive të autentikuara pas P16.08. Inbox-i dhe numri i njoftimeve të palexuara i përkasin navigimit të autentikuar. Preferencat dhe endpoint-et i përkasin cilësimeve të anëtarësisë aktive. Thread-et mund të hapen nga konteksti i kërkesës. Lidhe SSE me të njëjtin session controller dhe përzgjedhje spitali që përdor API-ja e përbashkët. P16.10 ka në plan lidhjen e adapterëve HTTP me backend-in dhe është pika e verifikimit të transportit të përbashkët. Mbuloji të 25 operacionet P15 në inventarin e klientit, përfshirë auditin e deleguar dhe metrikën për operatorët me leje. Ruaji ndarjet ekzistuese të P16.06, P16.07 dhe P16.08.

## Operacionet JSON

Rrugët P15 përdorin prefiksin `/api/v1/hospitals/communication`. Vendos `Authorization: Bearer …` dhe `X-Hospital-Id` nga konteksti aktual. Apliko lejet e gjeneruara në navigim dhe veprime. Prano rezultatin e autorizimit të serverit si autoritativ edhe kur prezantimi lokal e shfaq një veprim.

- Ngarko `/notifications/inbox`, `/notifications/history`, detajin dhe `/notifications/unread` me API-në ekzistuese JSON. Ruaj cursor-in e faqes si vlerë opake brenda filtrit dhe anëtarësisë. Mbaji refresh-in, loading-un, boshllëkun dhe gabimet e rikuperueshme në të njëjtin model gjendjesh të klientit.
- Ekspozo leximin, konfirmimin dhe arkivimin si veprime të veçanta. Përdor gjendjen e kthyer nga serveri. Rifresko numrin e palexuar dhe faqet përkatëse pas suksesit. Konfirmimi i Communication përfundon detyrimin e njoftimit. Konfirmimi klinik i release-it në Laboratory ose Radiology përdor komandën dhe versionin e domenit.
- Shfaq kategoritë dhe preferencat aktuale. Për shkrimet e versionuara përdor versionin e lexuar dhe `Idempotency-Key` sipas OpenAPI-t. Pas konfliktit të versionit rifresko konfigurimin përpara vendimit pasues.
- Regjistrimi PUSH pranon referencën UUID opake të endpoint-it dhe krijon `PENDING`. Worker-i kontrollon provën dhe serveri ekspozon `VERIFIED` ose `REVOKED`. Pas regjistrimit ose revokimit rifresko gjendjen e endpoint-it me API-në personale. Provat e zotërimit dhe adresat e ofruesit qëndrojnë në kufirin e worker-it. Adapteri sintetik mbulon verifikimin dhe sjelljet e provës. Dërgimi real dhe konfigurimi i pajisjes kërkojnë pranimin e tyre.
- Thread-et, pjesëmarrësit, mesazhet, dëshmia personale e marrjes dhe trace-i ndjekin kontekstin aktual. Ruaj kufirin e Care dhe objektin e autorizuar te burimi përpara navigimit. Kërko rifreskim kur kërkesa ose pjesëmarrësi humb autoritetin. Auditi operacional përdor grantet e deleguara dhe metrika e stream-it i përket operatorit me `notification.worker.manage`.

## Operacioni SSE

`GET /api/v1/hospitals/communication/notifications/realtime` kthen `text/event-stream`. Përdor një adapter streaming që pranon header-at e autentikuar dhe konsumon trupin me dekodim inkremental UTF-8, p.sh. `expo/fetch` me lexues stream-i në Expo. Ripërdor session controller-in, përzgjedhjen e spitalit, politikat e abortimit dhe cache-in e klientit aktual. Parser-i JSON vazhdon të shërbejë për 24 operacionet e tjera P15.

1. Përcill `Accept: text/event-stream`, bearer-in dhe spitalin me header-a. Jep vetëm ID-në e fundit të aplikuar të të njëjtit kontekst në `Last-Event-ID`. Lëri token-at e sesionit në header. Cursor-i SSE është i firmosur, ka afat 15 minuta dhe përdoret vetëm si resume token.
2. Trajto `inbox.invalidate` si sinjal minimal. Bashko rifreskimet e inbox-it dhe unread badge-it dhe rifresko detajin që është ende i hapur. Lexo burimin klinik përmes API-së përkatëse. Korniza `id` përdoret për deduplikim dhe resume. Disa commit-e mund të bashkohen në një sinjal.
3. Pas mbylljes së lidhjes, nis nga udhëzimi `retry` ose `Retry-After` dhe përdor backoff të kufizuar. Pas `CURSOR_INVALID` pastro token-in e stream-it dhe rifresko snapshot-in. Me 401, 403 ose mbyllje për shkak të sesionit, rikontrollo autentikimin dhe anëtarësinë para rilidhjes. Serveri rivlerëson autorizimin gjatë lidhjes dhe zbaton afatin 60 s ose skadimin më të hershëm të token-it, përfshirë pritjen para kornizës së parë.
4. Kur ndryshon spitali, anëtarësia ose sesioni, aborto lidhjen dhe kërkesat e vjetra. Largo cursor-ët dhe cache-in e kontekstit të mëparshëm. Në sign-out pastro gjendjen lokale të sesionit dhe invalidimeve. Verifiko gjendjen e endpoint-it sipas politikës së lejuar të pajisjes.

Përdor kontratat `docs/architecture/p14-hospital-services-handoff.md`, `docs/architecture/communication-notifications-api.md`, `docs/architecture/realtime-integration-contracts.md` dhe `docs/architecture/p17-integration-readiness.md` për kriteret dhe rastet e provës.
