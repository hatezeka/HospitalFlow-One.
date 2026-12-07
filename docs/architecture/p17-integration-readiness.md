# P17 — Parakushtet e integrimit të sistemit

**Gjendja e portës** — P15 është pranuar në backend-in e izoluar. P17 pret checkpoint-in e pranuar të frontend-it dhe autorizimin e integrimit. Ky dokument përshkruan provat e ardhshme dhe evidencën që duhet të regjistrohet.

## Checkpoint-et dhe sinkronizimi

| Burimi | Identiteti |
| --- | --- |
| Backend | Commit-i dhe tree i checkpoint-it P15 nga `CONTRACT_MANIFEST.json`. Dega është `feature/hospitalflow-one-architecture`. Backup-i është Git bundle i rikuperueshëm dhe kontratat vijnë nga blob-et e verifikuara të commit-it. |
| Frontend i vëzhguar gjatë dorëzimit | Dega `feature/hospitalflow-one-frontend`, commit `77f09c19310b4394d7f66773379647ce7b363be1`, tree `e8e6192fcc0493be801354e53ecd7f858697bd1b`. Ky është checkpoint-i i P16.06.02. Puna e vëzhguar P16.07 ishte ende lokale gjatë dorëzimit. |
| Frontend i pranueshëm për P17 | Commit dhe tree i veçantë, me P16.07, zonat dhe 233 operacionet e P16.08, modulin e përbashkët të njoftimeve dhe adapterët HTTP/SSE të integrimit. |

Përpara P17, fikso çiftin e commit-eve, hash-in e ZIP-it dhe hash-in e OpenAPI-t që përdor klienti. Gjenero tipat, lejet dhe kodet e gabimeve nga kontratat e P15. Evidenca duhet të tregojë rishikimin e 542 operacioneve, konfigurimin e përbashkët të autentikimit, përzgjedhjen e spitalit, veprimet për 24 operacionet JSON P15 dhe transportin e veçantë SSE. Kontrollo build-in, TypeScript, lint, testet e klientit, navigimin, pastrimin e gjendjes dhe prezantimin e lejeve. Mocks shërbejnë si evidencë e rrjedhës së frontend-it. Pranimi i lidhjes kërkon prova nga klienti real drejt NestJS.

## Mjedisi i izoluar dhe konfigurimi

- Rikthe dy checkpoint-et në checkout-e të pavarura dhe verifiko commit-et, tree-t, paketat e kyçura dhe kontratat. Përdor një build të backend-it me varësi të verifikuara dhe vetëm konfigurime sintetike. Regjistro versionet dhe hash-et e artefakteve që u përdorën.
- Krijo PostgreSQL 18 në loopback dhe zbato 43 migrimet me principalin migrues. Kontrollo SHA-256, RLS dhe grantet. Procesi HTTP përdor `hospitalflow_runtime`. Worker-i përdor `hospitalflow_notification_worker` dhe një lidhje të veçantë. Përdor principalin identity-sync të kufizuar vetëm për rrjedhat që e kërkojnë.
- Përdor ofrues autentikimi HTTPS sintetik dhe një CA prove të besuar nga proceset që komunikojnë me të. `SUPABASE_URL` dhe `SUPABASE_PUBLISHABLE_KEY` drejtohen te ai mjedis. Injekto lidhjen runtime në `DATABASE_URL` ose `TEST_DATABASE_URL` sipas mënyrës së ekzekutimit. Ndaji konfigurimin dhe sekretet sipas principalit. Asnjë token nuk vendoset në URL ose në evidencën e përbashkët. Në një provë me disa instanca përdor të njëjtin `API_CURSOR_SIGNING_KEY` të mbrojtur për mjedisin.
- Nise worker-in veçmas me `npm run start:notifications`. Regjistro spitalet sintetike me konfigurimin vendas dhe publiko politikat përpara konsumimit të ngjarjeve. `NOTIFICATION_WORKER_DATABASE_URL` dhe `NOTIFICATION_WORKER_HOSPITAL_IDS` caktojnë lidhjen dhe shtrirjen. `NOTIFICATION_PROVIDER=synthetic` është për PostgreSQL 18 në loopback, në mënyrën `test` dhe databazë prove me prapashtesë `_test`. `disabled` zbaton materializimin dhe eskalimet. Kontrollo liveness, readiness dhe gjendjen e worker-it para skenarëve.
- Drejto klientin ose proxy-n lokal te NestJS. Për SSE mundëso stream-in dhe header-at `Authorization`, `X-Hospital-Id` dhe `Last-Event-ID`, me TLS dhe konfigurimin e origjinës së miratuar për mjedisin. Pajisjet fizike dhe topologjia e tyre kërkojnë provën e vet.

## Provat ndërmjet aktorëve

| Rrjedha | Evidenca e P17 |
| --- | --- |
| Klienti i lidhur me NestJS | Prova origjinale e HTTP dhe e `text/event-stream` nga frontend-i, me request ID, kod statusi dhe identitet sintetik. Mat login-in, përzgjedhjen e spitalit, 401, 403 dhe refresh-in pas ndryshimit të kontekstit. |
| Workflow deri te inbox-i | Aktori krijon kërkesën ose caktimin. Provo rreshtin e outbox-it, materializimin një herë, invalidimin SSE, rifreskimin e inbox-it dhe ndryshimin e leximit. Regjistro konfirmimin e njoftimit dhe gjendjen e veçantë të detyrës. |
| Spitalet dhe revokimi | Dy spitale me aktorë, ekipe dhe marrës të veçantë. Provo qasjen e mohuar ndërspitalore, cursor-in në kontekst të gabuar, pastrimin gjatë ndërrimit të spitalit dhe revokimin e anëtarësisë gjatë stream-it. |
| Rikthimi SSE | Ndërpre rrjetin, ripërdor një resume token të vlefshëm dhe kontrollo snapshot-in e rifreskuar. Provo token të skaduar para kornizës së parë, gjatë lidhjes, cursor të pavlefshëm, reset të sesionit dhe 429 me `Retry-After`. |
| Konfirmimi klinik | Publiko një release sintetik Laboratory dhe një Radiology. Konfirmo njoftimet dhe verifiko që përgjegjësia klinike vazhdon në komandën e veçantë të domenit, me versionin efektiv të release-it. |
| Dorëzimi dhe përgjegjësia | Provo aktorin dërgues të ambulancës, Emergency Team pritës dhe Care. Regjistro autoritetin e vlefshëm, sqarimin, pranimin, transferimin atomik të përgjegjësisë dhe qasjen pas revokimit. Provo edhe dorëzimin dhe kthimin në Transport të brendshëm ku zbatohet. |
| Endpoint-i dhe worker-i | Regjistro PUSH sintetik, verifiko pronësinë me worker, provo retry dhe revokim. Ushtro dy procese konkurruese, fence të vjetër, restart dhe rezultat `UNKNOWN` me evidencë. Bashkëngjit gjendjet vendase dhe metrikat pa përmbajtje personale. |

Pranimi P17 kërkon prova të riprodhueshme për frontend-in dhe backend-in real në mjedisin e izoluar, me identitetet, commit-et dhe OpenAPI-n e fiksuar. Evidenca P15 mbulon adapterin sintetik, RLS, versionimin dhe veprimet backend. Aktivizimi i ofruesit real, rakordimi institucional, njoftimet në pajisje fizike, delivery receipts të ofruesit, matjet në topologjinë reale dhe pranimi klinik kanë prova dhe autorizime të veçanta.

[Kontratat P15](communication-notifications-api.md) · [Protokolli SSE](realtime-integration-contracts.md) · [Worker-i dhe konfigurimi](notification-worker-runtime.md) · [Dorëzimi P14](p14-hospital-services-handoff.md)
