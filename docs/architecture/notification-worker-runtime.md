# P15-C — Procesi i njoftimeve

Nisja e procesit prodhues përdor `npm run start:notifications` te [paketa e runtime-it](../../backend/scripts/prepare-runtime.mjs). Shtesa `-- --once` ekzekuton një cikël dhe kthen kodin 1 nëse shëndeti del `degraded`. Procesi i vazhdueshëm mund të rikthehet pasi databaza bëhet e arritshme. NestJS ka liveness dhe readiness të veçanta. Procesi i worker-it raporton shëndetin në stdout.

| Variabla | Kontrata |
| --- | --- |
| `NOTIFICATION_WORKER_DATABASE_URL` | Lidhje PostgreSQL 18 me login-in `hospitalflow_notification_worker`. Për instalimin përdor sekret të injektuar dhe TLS të verifikuar. |
| `NOTIFICATION_WORKER_HOSPITAL_IDS` | 1–16 UUID, të ndara me presje. `configure_worker` aktivizon çdo spital. Çdo thirrje kontrollon rolin, spitalin dhe konfigurimin aktual. |
| `NOTIFICATION_WORKER_POLL_MS` | 2 000 ms si parazgjedhje, 250–60 000 ms. |
| `NOTIFICATION_WORKER_BATCH_SIZE` | 20 artikuj si parazgjedhje, 1–50. |
| `NOTIFICATION_WORKER_CONCURRENCY` | 2 si parazgjedhje, 1–4. Kufizon lidhjet në pool dhe veprimet paralele. |
| `NOTIFICATION_PROVIDER` | `disabled` për materializim dhe eskalim. `synthetic` punon me `NODE_ENV=test` dhe PostgreSQL 18 sintetik në loopback me emër që përfundon në `_test`. |
| `NOTIFICATION_SYNTHETIC_ENDPOINTS` | Deri në 100 regjistrime sintetike me `hospitalId`, `membershipId`, `endpointReference` dhe `scenario`. Konfigurimi lihet bosh pa pajisje provash. |

## Autoriteti dhe përpunimi

Publiko politikat e versionuara përpara aktivizimit të worker-it. Rezoluta e parë për çdo ngjarje ruhet për riprovën e të njëjtit event. Politikat pasuese zbatohen për ngjarjet që presin vlerësim.

Worker-i sheh vetëm rezultate nga funksionet e autorizuara. Kontrolli i nisjes lexon metadata të katalogut me OID për RLS, rolin, mungesën e anëtarësive të deleguara dhe kufijtë e tabelave të outbox-it, endpoint-eve dhe punëve të dorëzimit. Dështimi jep metrikë `degraded`. Thirrjet përdorin parametra të tipizuar SQL dhe një timeout deklarate prej 3.5 s.

| Hapi | Funksioni PostgreSQL | Sjellja |
| --- | --- | --- |
| Përzgjedhja | `pending_event_handoffs(h,max_rows)` | Vetëm ngjarjet e komituara të spitalit pa rezolutë. Rendi `created_at,event_id`, pa payload në proces. |
| Materializimi | `materialize_event(h,event_id)` | Mban lock-un e ngjarjes, zgjidh politikën dhe marrësit aktualë, shkruan rezolutën, inbox-in, jobs dhe auditin në të njëjtin transaksion. |
| Verifikimi | `pending_endpoint_verifications`, `verify_endpoint` | Projekton endpoint-et PUSH në pritje, në faqe të radhitura sipas UUID. Prova lidhet me spitalin, anëtarësinë dhe endpoint-in. Regjistrimi HTTP krijon vetëm gjendjen `PENDING`. |
| Eskalimi | `due_escalations`, `escalate_due` | Përzgjedh detyrimet e maturuara të politikës vendase. Eskalimi i një detyrimi dhe konfirmimi konkurrojnë nën lock-un e rreshtit. |
| Marrja e punës | `claim_jobs` | `FOR UPDATE SKIP LOCKED`, lease 15 s, identitet batch-i, fence unik dhe numër tentative. `renew_lease` mbetet kontrata vendase për rinovim. Afati 1 s i adapterit futet brenda lease-it të këtij procesi. |
| Para dërgimit | `begin_submission` | Riverifikon autoritetin kontekstual të marrësit, preferencën dhe endpoint-in. Regjistron `STARTED` përpara thirrjes së adapterit. |
| Rezultati | `record_outcome`, `reject_invalid_endpoint` | Regjistron rezultatin nën fence-in aktual. Prova e adresës së pavlefshme përfundon tentativën dhe revokon adresën aktuale në një transaksion. |
| Evidenca e marrjes | `confirm_provider_receipt` | Kontrata vendase kërkon provë të pavarur pas pranimit. Në P15 adapteri prodhon pranimin sintetik. |
| Monitorimi | `worker_queue_metrics` | Numëron punët në pritje, riprovë, dështim dhe rezultat të pasigurt dhe raporton vonesën më të gjatë. Procesi raporton edhe ngjarjet, verifikimet, eskalimet, marrjen e punëve, rezultatet dhe gabimet e ciklit. Metrikat agregohen pa UUID, përmbajtje, provë zotërimi ose kredenciale. |

Ndërprerja normale ndalon marrjen e punëve të reja dhe pret tentativat aktuale deri në afatin e adapterit dhe kufijtë e databazës. Një restart gjen punët në databazë. Lease-i i skaduar pa `STARTED` mund të merret sërish nëse politika lejon tentativa. Lease-i i skaduar me `STARTED` dhe pa rezultat kalon në `UNKNOWN`. Shkrimi me fence të vjetër refuzohet. PostgreSQL ruan intervalin e përcaktuar në politikë dhe kufirin 1–20 tentativa. Humbja e përgjigjes së adapterit klasifikohet si `UNKNOWN`. Gabimi i konfirmuar i përkohshëm kalon në `RETRY_WAIT` ose `EXHAUSTED`. Dështimi permanent mbyll punën. Regjistrimi i revokimit sjell `BLOCKED` kur worker-i përzgjedh radhën.

## Rakordimi i rezultatit të pasigurt

`UNKNOWN` qëndron jashtë radhës së riprovës. Operatori me lejen `notification.delivery.retry` verifikon provën e mosdërgimit nga ofruesi dhe përdor rutinën `recover_unknown(h,job_id,proof_ref,expected_version,idempotency_key)` me kontekst të besuar runtime. Rutina shkruan `RECOVERED` me provë, aktor dhe tentativë dhe kërkon tentativa të mbetura. API-ja e përdoruesit ekspozon gjendjen e tij, ndërsa ky veprim i përket operatorit me evidencë. Në një rezultat ende të paqartë operatori ruan gjendjen dhe evidencën për hetim. Kontrata vendase rikthen në radhë vetëm mosdërgimin e provuar. Një pranim i zbuluar më vonë nga një ofrues real kërkon procedurë të aprovuar rakordimi.

Adapteri sintetik kthen rezultate të riprodhueshme për `ACCEPT`, `DUPLICATE`, `TRANSIENT_ONCE`, `TRANSIENT_ALWAYS`, `PERMANENT`, `INVALID_ENDPOINT`, `TIMEOUT` dhe `UNKNOWN`. Dy thirrje për të njëjtin job sintetik japin të njëjtën dëshmi pranimi. Për skenarin `TIMEOUT` prova dytësore e adapterit konfirmon mosdërgimin dhe ushtron rutinën e operatorit. Deduplikimi në PostgreSQL mbulon ngjarjen, marrësin dhe job-in. Rezultati real varet nga kontrata e ofruesit dhe mund të mbetet i pasigurt ndërmjet commit-it dhe efektit të jashtëm.

## Përmbajtja e jashtme dhe aktivizimi real

Adapteri merr vetëm titullin dhe tekstin e përgjithshëm nga modeli vendas për ekran të kyçur, plus referencat teknike të nevojshme për vetë dorëzimin. Identiteti i njoftimit dhe gjithë projeksioni i brendshëm qëndrojnë brenda sistemit. Ndryshimet e anëtarësisë, caktimit, departamentit, preferencës dhe revokimi i endpoint-it riverifikohen para dërgimit. Një efekt tashmë i pranuar nuk mund të tërhiqet nga radhët e PostgreSQL. Endpoint-i është pronë e anëtarësisë dhe nuk lidhet me një token sesioni të veçantë. Hapja e çdo përmbajtjeje kërkon autentikim të vlefshëm dhe autorizimin aktual. Klienti revokon ose çregjistron endpoint-in kur politika e aplikacionit kërkon ndërprerje pas logout-it.

Aktivizimi real kërkon adapter të miratuar, referenca të lidhura me një regjistër të mbrojtur token-ash, rotacion, prova të zotërimit, klasifikim të nënshkruar të dëshmive, kufij të ofruesit, rakordim të pasigurive dhe matje të jetëgjatësisë së radhës. Mbeten testet e pajisjeve reale, background-it, refuzimit të lejes së pajisjes dhe politikës së privatësisë për ekranin e kyçur. Çdo njoftim urgjent kërkon procedurë institucionale me përgjegjësi njerëzore.

[Implementimi i worker-it](../../backend/src/notification-worker/notification-worker.ts) · [Provat në PostgreSQL dhe artefakt](../../backend/test/database/communication.db-spec.ts) · [Katalogu P15](communication-notifications-api.md)
