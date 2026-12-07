# Kontratat e databazës për backend-in — P02.12

## Inventari i thirrjeve

Manifesti gjenerohet nga `pg_proc`, `pg_class`, `pg_constraint`, `pg_policy` dhe katalogu IAM në PostgreSQL 18 të migruar. Për çdo overload ai ruan skemën, emrin, argumentet me tipat dhe parazgjedhjet, strukturën e rezultatit, pronarin, `search_path` dhe `EXECUTE` për runtime, worker dhe sync. Fushat `referencedPermissions.direct` dhe `viaHelpers` nxirren nga referencat e kodit. Ato përfshijnë degë kushtëzuese dhe overload-e të mundshme. Vendimi efektiv për çdo veprim qëndron në implementimin SQL dhe në kontratën përkatëse të domenit. Fushat `idempotency` dhe `auditsOrPublishes` sinjalizojnë thirrjet e drejtpërdrejta nga trupi i rutinës. Wrapper-at mund të trashëgojnë këto sjellje përmes funksioneve të brendshme. [Manifesti i ekzekutueshëm dhe katalogu i roleve](database-operation-manifest.json).

| Domeni | Thirrje për wrapper-in e shërbimit | Kriteret dhe efekti i transaksionit |
| --- | --- | --- |
| Hospital | Administrimi i kontrolluar i `hospitalflow.hospitals` | Pronari administron rrënjën me identitet spitali dhe timezone. Funksionet e domeneve e përdorin statusin aktiv. [Kontrata](database-foundation.md) |
| IAM | `has_hospital_permission`, `set_membership_role` dhe `own_profile_status()` | Subjekti i verifikuar, roli spitalor, grant-i aktual dhe auditimi i ndryshimit. `apply_profile_sync_event`, `provision_verified_profile` dhe `disable_verified_profile` përdorin principalin sync. [Kontratat IAM dhe lifecycle](identity-synchronization.md#p030201--integriteti-i-lifecycle-it-dhe-eventet-e-qëndrueshme) |
| IAM · P03.03.01 | `own_active_hospital_memberships(target_hospital uuid)` | `TABLE(hospital_id uuid, membership_id uuid)` nga subjekti lokal. `NULL` zbulon anëtarësitë e veta dhe UUID-ja zgjedh një spital. Rezultatet aktive kyçen me `FOR SHARE` në transaksion të shkrueshëm. `EXECUTE` vetëm për `hospitalflow_runtime` dhe pronarin e migrimeve. [Kontrata e kontekstit](hospital-transaction-context.md) |
| Organization | Operacione të strukturuara me Prisma në tabelat e lejuara nga RLS | Spitali, struktura dhe FK-të e përbëra. Trigger-at regjistrojnë veprimet e administruara. [Kontrata](hospital-organization.md) |
| Care | `register_patient`, `register_staff`, `register_encounter`, `move_encounter`, `set_team_assignment`, `transition_encounter` | Akses sipas anëtarësisë dhe kujdesit. `move_encounter` kërkon vendndodhjen e pritshme. Verifikimi dhe lidhja e pacientit janë operacione sync të besuara. [Kontrata](patient-staff-foundation.md) |
| Workflow | `create_request`, `create_task`, `assign_task`, `respond_assignment`, `advance_task`, `verify_task`, `finish_request` | Kategoria, aktori, detyra, versioni dhe idempotenca. Kategoritë e menaxhuara kalojnë te domeni përkatës. [Kontrata](shared-workflow.md) |
| Koordinimi | `escalate_to_doctor`, `submit_response`, `supply_clarification`, `acknowledge_response`, `resolve_review` | Detyrë e pranuar, Care aktiv, rol dhe version. Përgjigjja dhe konfirmimi lidhen me të njëjtin review. Audit dhe outbox atomik. [Kontrata](clinical-coordination.md) |
| Appointment | Katalogu, oraret, booking-u, reschedule, check-in dhe lista e pritjes | Pacient i lidhur, recepsion i departamentit ose mjek i autorizuar. Instanti dhe timezone, versioni dhe intervali kontrollohen në databazë. [Kontrata](appointment-scheduling.md) |
| Ambulance | Flota, turni dhe ekuipazhi, `advance_mission`, `set_destination`, `submit_prearrival`, `submit_handover` | Aktori, turni dhe revizioni i misionit. Lifecycle-i ruan gatishmërinë dhe provat e veçanta. [Kontrata](ambulance-management.md) |
| Emergency | `register_case`, `assign_mission`, `offer_incoming`, `process_alert`, `assign_team`, `review_handover`, `accept_handover`, `complete_transport` | Dërgues, pritës, grant dhe destinacion efektiv. Transferimi atomik është detyrim për përfundimin e misionit. [Kontrata](emergency-coordination-contract.md) |
| Cleaning | Konfigurimi i checklistës dhe kërkesës, tentativa, prova dhe vendimi | Kërkesë, vendndodhje, aktor operativ dhe version checklist. Eksplorimi i statusit gjenerik nuk zëvendëson provën e domenit. [Kontrata](cleaning-and-hygiene.md) |
| Transport | Kërkesë, caktim, pickup, handover, kthim dhe transferim | Episod, kërkesë, vendndodhje, pastrim i vlefshëm dhe përgjegjësi për lëvizjen. Transferimi autorizohet veçmas në Care. [Kontrata](internal-patient-transport.md) |
| Equipment | Pajisja, gjendja dhe rezervimi, defekti dhe mirëmbajtja | Caktim teknik, interval kanonik, kusht efektiv dhe okupim aktual. Shkrimet dhe lirimet ruajnë aktorin. [Kontrata](equipment-and-maintenance.md) |
| Laboratory | `create_order`, kujdestaria, përpunimi, `record_result`, `verify_result`, `release_result`, `correct_result`, `acknowledge_result` | Profesionist i autorizuar, porosi dhe version dhe provë verifikimi e saktë. [Kontrata](laboratory-coordination.md) |
| Radiology | Orari, përgatitja, ekzaminimi, studimi, raporti dhe korrigjimi | Ora UTC dhe konteksti Care. Verifikimi i pavarur kontrollon versionin. [Kontrata](radiology-coordination.md) |
| Pharmacy | Kërkesa, provat e alokimit, përgatitja, verifikimi, custody, kthimi dhe rakordimi | Sasia dhe njësia ekzakte, revizioni i produktit dhe stoku. Ledger-i dhe balanca ndryshojnë bashkë. [Kontrata](pharmacy-coordination.md) |
| Nutrition | Dieta dhe ndjeshmëria, menuja, kërkesa, alokimi, përgatitja, verifikimi, transporti dhe pranimi | Care aktiv ose pacient i lidhur, program dhe kapacitet efektiv. Evidenca ushqimore ruhet te burimi. [Kontrata](nutrition-services.md) |
| Communication | Politika, preferencat, inbox, endpoint, konfirmim, thread, audit dhe role | Akses sipas pronësisë dhe lidhjes aktuale. Worker-i merr handoff dhe kontratat e delivery me lease. [Kontrata](communication-notifications-audit.md) |

## Identiteti, mutacionet dhe retry

1. Guard-i i backend-it verifikon identitetin e ofruesit. `DatabaseService.runtimeTransactionAs` verifikon principalin runtime dhe vendos subjektin me `set_config(..., true)` në transaksionin e klientit Prisma. Leximi vetjak dhe kontrolli paraprak i spitalit përdorin `READ COMMITTED`. Ekzekutuesi spitalor përdor `REPEATABLE READ` të shkrueshëm për ta mbajtur autorizimin e riverifikuar gjatë operacionit. [Kontrata e P03.03](hospital-transaction-context.md)
2. Përdor thirrje me parametra të lidhur, emër të fiksuar të funksionit dhe caste të qarta PostgreSQL. `SELECT namespace.function($1::uuid, ...)` përdoret për rezultat skalar. `SELECT * FROM namespace.function(...)` përdoret për rezultat tabular. Nënshkrimet e sakta dhe tipat e rezultatit janë në manifest.
3. Backend-i e merr `hospital_id` nga anëtarësia vetjake e riverifikuar në transaksion. Funksioni i P03.03.01 vendos pranueshmërinë e kontekstit sipas lifecycle-it. Funksionet dhe RLS të domenit verifikojnë lejen dhe marrëdhënien me burimin. ID-të e kërkesës, pacientit, episodit dhe asetit referojnë rreshta. Grant-i i Emergjencës autorizon vetëm projeksionin e misionit dhe destinacionit.
4. Për mutacionet që pretendojnë çelës retry, ruaj të njëjtin çelës dhe të njëjtat argumente pas dështimit teknik. `hospitalflow_workflow.idempotency` e shtrin çelësin mbi spitalin, subjektin dhe operacionin. Të njëjtat argumente japin rezultatin ekzistues kur autorizimi vazhdon. Çelës i njëjtë me payload tjetër jep konflikt. Përdor versionin e fundit për vendim të ri.
5. Kontrollo klasën SQLSTATE nga adapter-i i Prisma edhe kur gabimi mbështillet. `40001` rimerr të gjithë transaksionin dhe kontrollon versionin. `40P01` kërkon retry të kufizuar kur operacioni është idempotent. `42501`, `23503`, `23514` dhe `23P01` kërkojnë trajtim të autorizimit, referencës, tranzicionit ose konfliktit. `23505` dallon përplasjen e identitetit dhe përplasjen e një çelësi me payload tjetër. Mesazhet e databazës transformohen në gabime të përshtatshme pa rrjedhje PII.
6. Shkrimi, auditi, outbox-i dhe rezultati idempotent komitohen bashkë aty ku prodhuesi i domenit i jep këto prova. Komitet e roleve, kujdestarisë dhe konfirmimit pas aktit fizik ndjekin operacionet e tyre. Auditi i aksesit projekton metadata dhe kontrollon grant-in. Correlation ID dhe Causation ID projektohen vetëm kur burimi i ka.
7. Funksionet e `SECURITY DEFINER` dhe grant-et e skemës janë kufiri SQL. Helper-at e pabotuar internë, identiteti i sinkronizimit, trigger-at dhe pronari i migrimeve qëndrojnë jashtë controller-ave dhe klientit mobil.

## Handoff për P15

| Kontrata | Principal | Rezultati dhe kufiri transaksional |
| --- | --- | --- |
| `hospitalflow_communication.pending_event_handoffs(h uuid, max_rows integer)` | `hospitalflow_notification_worker` në spitalin e lejuar | `event_id uuid`, `event_type text`, `schema_version integer`, `created_at timestamptz`. Zgjedh rreshtat e pazgjidhur në rend `(created_at,event_id)`. Batch 1–100. Vetëm metadata. |
| `hospitalflow_communication.materialize_event(h uuid, event_key uuid)` | Worker me grant për spitalin burim | `event_id uuid`, `outcome text`, `recipient_count integer`. Rruga kontrollon kontekstin aktual dhe fiksimin e politikës. Dy konsumatorë mund të marrin të njëjtën kandidaturë. Materializimi dhe radhitja deduplikohen. |
| `claim_jobs`, `begin_submission`, `renew_lease`, `record_outcome` | Worker | Qiraja, token-i dhe autorizimi valid. Commit para ndërveprimit me transportin. Dështimet e përkohshme, të përhershme dhe të paqarta kanë prova të ndryshme. |
| `confirm_provider_receipt`, `escalate_due`, `verify_endpoint` | Worker | Prova e konfirmimit kërkon evidencë të veçantë. Eskalimi kërkon detyrim dhe afat të vlefshëm. Endpoint-i ruan referencë opake. |

Marrja e kandidaturës nga outbox-i, materializimi, `published_at`, pranimi i ofruesit dhe dorëzimi përfundimtar kanë përgjegjësi të ndryshme. `pending_event_handoffs` nuk cakton qira mbi outbox-in. Publisher-i në P15 merr kontratë të veçantë nëse i duhet shkrimi i `published_at`. Pas `begin_submission` dhe përpara rrjetit mbetet një dritare për revokim ose humbje përgjigjeje. Rakordimi, deduplikimi i ofruesit dhe kufijtë at-least-once duhen trajtuar te adapter-i real. Dështimi i paqartë qëndron `UNKNOWN` deri te prova e autorizuar.

## Varësitë e P03

- Formalizimi i verifikimit të token-it real të Supabase në backend dhe identiteti i shërbimit sync. Ndërfaqja e përdoruesit nuk merr principalin e databazës.
- Mapimi i lifecycle-it të profilit dhe anëtarësisë, çaktivizimi, ndërprerja e lidhjeve dhe kontrolli i roleve në secilën rrugë të shërbimit.
- Wrapper-a NestJS të tipizuar me validim inputi dhe rezultate të lejuara për çdo kontratë. Çelësat e klientit dhe kontrolli i versionit lidhen me operacionin e saktë.
- Teste të munguara të integrimit të identitetit real, mjedis i autorizuar i provës, kontrolle të aksesit në API dhe trajtim i RLS në lidhjet e ripërdorura.
- Akses operacional për administratorët e autorizuar, sekrete jashtë kodit, actor mapping me gjurmë auditi dhe provisionim i ndarë i principalëve teknikë.

Fushëveprimi i këtij dokumenti përfundon te kontrata e databazës. Rrugët e shërbimit, DTO-të, UI-ja dhe ofruesit e jashtëm dokumentohen si varësi për fazat përkatëse.


## P03.04 — Lejet e operacionit në ekzekutuesin e backend-it

`has_hospital_permission(uuid, text)` vlerëson lejet aktuale të subjektit për spitalin e verifikuar. Guard-i i aplikacionit lidh deklaratat e metodës me kërkesën. `HospitalContextService.execute` i riverifikon në transaksionin e shkrueshëm që furnizon klientin Prisma dhe argumentin e spitalit për operacionin e mbrojtur. Funksioni SQL i domenit kryen edhe autorizimin e burimit. [Kontrata e RBAC dhe kthimit të aftësive vetjake](rbac-permission-guards.md)


## P03.05 — Operacionet me kontekst burimi

`ContextualOperationService.execute` merr kontratën e deklaruar të operacionit, kontekstin e riverifikuar të spitalit dhe klientin runtime të të njëjtit transaksion. Adapteri fiks i domenit lidh spitalin dhe çelësat e burimit me parametrat SQL. Leximet përdorin RLS ku runtime ka grant dhe projeksionin `SECURITY DEFINER` të miratuar në rastet e tjera. Mutacionet përdorin funksionin e domenit për marrëdhënien, lifecycle-in, versionin, retry, auditin dhe outbox-in.

Adapterët e P03.05 përdorin `READ COMMITTED` të shkrueshëm për të vlerësuar marrëdhëniet aktuale në query terminal. Ekzekutuesi spitalor i përdorur nga P03.03 dhe P03.04 ruan `REPEATABLE READ` si parazgjedhje. Kontratat që kyçin rreshta mbeten të varura nga një transaksion i shkrueshëm. Zgjedhja e izolimit për një operacion të ri varet nga predikatet dhe kyçjet reale SQL. [Kufijtë, adapterët dhe provat](contextual-authorization-rls.md)


## P03.05.01 — Kontrata SQL e vetëqasjes

`hospitalflow_care.own_verified_patient_context(target_hospital uuid, target_patient uuid)` kthen një ose zero rreshta me `patient_id uuid`. Runtime lidh spitalin nga transaksioni dhe pacientin nga parametri i validuar. Funksioni kontrollon profilin, lifecycle-in, anëtarësinë dhe grantin `identity.membership.read.self` dhe kyç pacientin e verifikuar dhe lidhjen aktive të atij profili. Në `READ COMMITTED` leja riverifikohet pas pritjes së mundshme për kyçje. RLS e përgjithshme `may_read_patient` ruan qasjen e kombinuar. `readEncounter` mbetet rruga profesionale. [Nënshkrimi dhe grantet në manifest](database-operation-manifest.json) · [Provat e izolimit](contextual-authorization-rls.md#kufizimi-historik-dhe-korrigjimi-i-ctx-02)

## P05.02.01 — Leximet e kufizuara të Workflow

Tre rutinat `SECURITY DEFINER` në `hospitalflow_workflow` zotërohen nga principali i dedikuar i migrimeve. Vetëm `hospitalflow_runtime` merr `EXECUTE` për përdorim nga aplikacioni. Helper-at mbeten privatë. Tabelat, grantet direkte, politikat RLS, katalogu IAM dhe kufijtë e identity sync dhe notification worker ruhen.

| Funksioni | Nënshkrimi i argumenteve | Projekcioni i autorizuar |
| --- | --- | --- |
| `read_verifications` | `(uuid, uuid, uuid, text, timestamptz, uuid, integer)` | Spitali, një detyrë ose një verifikim, statusi opsional, çifti i cursor-it dhe kufiri. Vendimi, versioni i provueshëm, aktori minimal dhe kohët UTC. |
| `read_dependencies` | `(uuid, uuid, text, timestamptz, uuid, integer)` | Spitali, detyra, drejtimi dhe faqja. Skaje vetëm mes detyrave të dukshme. Bllokimi i detyrës së zgjedhur nga rutina `blocked`. |
| `read_escalations` | `(uuid, uuid, uuid, boolean, timestamptz, uuid, integer)` | Spitali, një detyrë ose një eskalim, zgjidhja opsionale dhe faqja. Statusi, destinacioni, anëtarësitë e aktorëve dhe kronologjia UTC. |

Leximi ekzekutohet në `READ COMMITTED` pas kyçjes ekzistuese të kontekstit IAM. Kyçi i përbashkët mbi prindin dhe riverifikimi kufizojnë përdorimin e marrëdhënieve të vjetëruara. `42501` dallon qasjen e mohuar nën kontekst, ndërsa `40001` mbyll thirrjen në izolim me snapshot të fiksuar. Kodet HTTP përdorin hartëzimin ekzistues. [Manifesti i funksioneve dhe privilegjeve](database-operation-manifest.json) · [API dhe autorizimi](workflow-api-verifications-dependencies-escalations.md#leximet-e-autorizuara-p050201)

## P06.01 — Rutinat e vetëshërbimit dhe asistencës

| Funksioni i ri | Kthimi |
| --- | --- |
| `hospitalflow_care.read_own_encounters(uuid, uuid, text, timestamptz, uuid, integer)` | `TABLE(encounter_id uuid, encounter_type text, status text, opened_at_utc text, closed_at_utc text)`. |
| `hospitalflow_care.read_own_encounter_location(uuid, uuid, uuid)` | `TABLE(location_id uuid, room_id uuid, bed_id uuid, started_at_utc text)`. |
| `hospitalflow_care.read_own_care_team(uuid, uuid, uuid, timestamptz, uuid, integer)` | `TABLE(assignment_id uuid, duty text, started_at_utc text)`. |
| `hospitalflow_workflow.create_patient_assistance(uuid, uuid, uuid, text, uuid)` | UUID e kërkesës Workflow. |
| `hospitalflow_workflow.read_own_patient_request_progress(uuid, uuid, uuid)` | `TABLE(request_id uuid, encounter_id uuid, status text, description text, created_at_utc text, updated_at_utc text, tasks jsonb, verifications jsonb, escalations jsonb)`. |

Pronari i migrimeve mban pesë funksionet `SECURITY DEFINER` me `SET search_path = pg_catalog, pg_temp`. Për secilin nënshkrim migrimi revokon privilegjet nga `PUBLIC`, `anon`, `authenticated`, runtime, sync dhe worker. Vetëm `hospitalflow_runtime` rimerr `EXECUTE`. Katër funksionet ndihmëse `hospitalflow_care.require_self_service_patient(uuid,uuid)`, `hospitalflow_care.check_self_service_page(timestamptz,uuid,integer)`, `hospitalflow_workflow.valid_patient_assistance_description(text)` dhe `hospitalflow_workflow.create_request_internal(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,text)` mbeten të pronarit.

Kontrolli përdor lidhjen e kyçur dhe të verifikuar nga migrimi 21. Rutinat pranojnë `READ COMMITTED`, njësoj si adapteri kontekstual dhe leximet e kufizuara të Workflow. Për projeksionin e progresit kërkohet edhe `workflow.request.read.self`, anëtarësia që krijoi kërkesën, kategoria `PATIENT_ASSISTANCE` dhe filtrimi ekzistues `read_request`. Për krijimin kërkohet `workflow.request.create` dhe episodi duhet t'i përkasë të njëjtit pacient aktiv në spitalin e përzgjedhur.

Rutina e mëparshme `hospitalflow_workflow.create_request(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid)` ruan nënshkrimin dhe grantet. Të dy hyrjet përdorin shkruesin privat me të njëjtën rezervë native të çelësit. Përshkrimi hyn në fingerprint vetëm kur dërgohet. Detaji ruhet me FK `(hospital_id,request_id)` drejt `service_requests`, me RLS dhe pa `SELECT` ose DML për principalët e aplikacionit. Auditi dhe outbox-i vazhdojnë të përdorin trigger-at mbi kërkesën ekzistuese. [Migrimi 23](../../backend/prisma/migrations/20261205120000_integrate_patient_self_service_contracts/migration.sql) · [Manifesti i privilegjeve](database-operation-manifest.json)

## P06.02 — Kontaktet dhe historiku administrativ

| Funksioni i `hospitalflow_care` | Rezultati dhe përdorimi |
| --- | --- |
| `read_own_patient_contact(uuid, uuid)` | `TABLE(telephone text, email text, version integer)`. Leximi i vetëkontaktit me vlerat fillestare `null`, `null`, `0` pa rresht të ruajtur. |
| `update_own_patient_contact(uuid, uuid, integer, boolean, text, boolean, text)` | I njëjti projeksion. Argumentet janë spitali, pacienti, versioni i pritur dhe nga një çift prani–vlerë për telefonin dhe email-in. |
| `own_encounter_history_cursor_binding(uuid, uuid)` | UUID e lidhjes aktive për nënshkrimin e cursor-it nga backend-i. UUID-ja e lidhjes nuk është fushë e përgjigjes ose e payload-it të cursor-it. |
| `read_own_encounter_history(uuid, uuid, text, timestamptz, uuid, integer)` | `TABLE(encounter_id uuid, encounter_type text, status text, opened_at_utc text, activation_recorded_at_utc text, closed_at_utc text)`. Argumentet shtesë janë statusi, çifti çelës i faqes dhe kufiri maksimal 101. |

Katër rutinat `SECURITY DEFINER` kanë pronarin e migrimit dhe `search_path = pg_catalog, pg_temp`. `hospitalflow_runtime` merr vetëm `EXECUTE` mbi këto katër nënshkrime. `PUBLIC`, `anon`, `authenticated`, identity sync dhe notification worker përjashtohen nga grantet. Rutinat `valid_patient_contact_email(text)` dhe `require_patient_information_permission(uuid, uuid, text)` mbeten private për pronarin.

Funksionet ripërdorin `require_self_service_patient` nga migrimi 23 dhe kërkojnë `READ COMMITTED`. Kyçjet e IAM dhe Care mbajnë profilin, lifecycle-in, spitalin, anëtarësinë dhe lidhjen e verifikuar brenda vendimit. Kyçjet e përbashkëta mbi caktimin e rolit dhe hartëzimin e lejeve në përdorim mbrojnë nga revokimi konkurrues. Të dy lejet e reja u hartëzuan vetëm te roli ekzistues spitalor `PATIENT`.

Kodi `42501` refuzon kontekstin ose lejen e munguar. Kodi `22023` refuzon vlera të pavlefshme, kombinime të gabuara të pranisë ose faqosje të pakufizuar. Mesazhi i saktë i konfliktit të versionit me `40001` hartëzohet në `409 EXPECTED_VERSION_CONFLICT`. Futja e parë përdor unikësinë e çiftit spital–pacient dhe ndryshimet pasuese kyçin rreshtin aktual. Shkrimi dhe auditi Care janë atomikë. Identiteti i auditit vjen nga subjekti i transaksionit dhe anëtarësia e autorizuar. Auditi mbart emrat e fushave dhe versionin. `patient_contacts` ka RLS, politikë kufizuese, FK të përbërë, kontrolle formati dhe zero grante direkte për principalët e aplikacionit. [Migrimi 24](../../backend/prisma/migrations/20261205130000_integrate_patient_contact_and_encounter_history/migration.sql) · [Manifesti](database-operation-manifest.json)

## P07 — Kontratat e kufizuara të infermierisë

| Funksioni i `hospitalflow_coordination` | Projekcioni |
| --- | --- |
| `own_nursing_staff(uuid)` | `staff_id` dhe rolet e autorizuara infermierore të subjektit aktual. |
| `read_nursing_departments(uuid,timestamptz,uuid,integer)` | Caktimi i vet, departamenti, reparti dhe fillimi në UTC. |
| `read_nursing_assignments(uuid,boolean,uuid,timestamptz,uuid,integer)` | Caktimi, kërkesa, episodi, detyra, rishikimi opsional, gjendjet, versioni i detyrës dhe kohët UTC. |
| `read_assigned_patient_assistance(uuid,uuid)` | Kërkesa, episodi dhe përshkrimi i lejuar pas verifikimit të përgjegjësisë aktuale. |
| `read_nursing_review(uuid,uuid)` | Rishikimi i infermierit origjinal, statusi i detyrës së mjekut, përgjigjja efektive, sqarimi, konfirmimi dhe ndjekja. |

Të pesë funksionet `SECURITY DEFINER` kanë pronarin e migrimit dhe `search_path = pg_catalog, pg_temp`. Granti i aplikacionit është `EXECUTE` për `hospitalflow_runtime`. `require_nursing_staff(uuid,text[])` është i pronarit. Rutinat kërkojnë `READ COMMITTED` dhe kontrollojnë rreshtat aktualë të IAM dhe Care. Leximi i asistencës kyç prindin Workflow dhe kontekstin Care dhe riverifikon kualifikimin e caktimit përpara projeksionit.

Komandat e prodhimit thërrasin nënshkrimet ekzistuese `escalate_to_doctor(uuid,uuid,uuid,uuid,hospitalflow_workflow.escalation_reason,integer,uuid)`, `supply_clarification(uuid,uuid,hospitalflow_coordination.clarification_answer,integer,uuid)`, `acknowledge_response(uuid,uuid,integer,uuid)` dhe `resolve_review(uuid,uuid,integer,uuid)`. Versioni është i detyrës infermierore. Identifikuesi i përgjigjes lidh versionin efektiv. [Migrimi](../../backend/prisma/migrations/20261205140000_integrate_nurse_management_contracts/migration.sql) · [P07](nurse-management-api.md)

## P08 — Kontratat e kufizuara të menaxhimit të mjekut

| Funksioni i `hospitalflow_coordination` | Projekcioni ose komanda |
| --- | --- |
| `own_doctor_profile(uuid)` | Personeli aktiv dhe kodi vetjak pas kontrollit të rolit `DOCTOR`. |
| `read_doctor_departments(uuid,timestamptz,uuid,integer)` | Caktimet e veta aktive në departament dhe repart. |
| `read_doctor_specializations(uuid,timestamptz,uuid,integer)` | Caktimet e veta në specializimet aktive. |
| `read_doctor_review_assignments(uuid,boolean,timestamptz,uuid,integer)` | Radha ose historiku i rishikimeve. Kërkohet caktim Workflow i vet dhe Care aktual. |
| `read_doctor_review(uuid,uuid)` | Detaji i autorizuar me përgjigjen efektive, konfirmimin dhe ndjekjen. |
| `read_doctor_response_history(uuid,uuid,timestamptz,uuid,integer)` | Faqja me ordinalin, përgjigjen efektive dhe evidencën për secilin version. |
| `act_on_doctor_review(uuid,uuid,text,integer,uuid)` | Pranimi, nisja ose përfundimi i detyrës përmes `respond_assignment` ose `advance_task`. |
| `submit_doctor_response(uuid,uuid,uuid,hospitalflow_coordination.response_outcome,integer,uuid)` | Versioni i radhës i përgjigjes përmes `submit_response`, duke verifikuar paraardhësin efektiv dhe çelësin e kërkesës. |

Migrimi 26 u jep tetë hyrjeve të mësipërme `EXECUTE` për runtime dhe `search_path` të fiksuar. Katër funksionet private ruajnë kufijtë e autorizimit dhe të projeksionit. Leximet e pacientit përdorin grantet dhe RLS-në Care me predikatin kontekstual `can_care`. Idempotenca, versionet, auditimi dhe outbox-i i komandave mbeten përgjegjësi e rutinave autoritative. [Kontrata HTTP dhe provat](doctor-management-api.md) · [Manifesti SQL](database-operation-manifest.json)

## P09 — Kontratat e kufizuara të menaxhimit të vizitave

Funksionet e migrimit 27 janë në `hospitalflow_appointments` dhe ekzekutohen nga roli runtime për spitalin e besuar. Çdo funksion verifikon kontekstin përpara leximit ose kyçjes. [Migrimi SQL](../../backend/prisma/migrations/20261206094500_integrate_appointment_management_contracts/migration.sql)

| Funksioni | Kontrata |
| --- | --- |
| `read_appointment_departments` | Katalog i kufizuar i departamenteve të dukshme për pacientin e verifikuar ose recepsionin e caktuar. |
| `read_appointment_calendars` | Lexim vetjak me kontekstin e mjekut ose lexim i një kalendari konkret me lejen ekzistuese të administrimit. |
| `lookup_appointment_patient` | Kërkim me kod të saktë për një pacient aktiv brenda spitalit dhe lejes së rezervimit të asistuar në departament. |
| `read_appointment_bookings` | Lista e detaji i kufizuar për pacientin, mjekun ose recepsionin. Perspektiva dhe marrëdhënia verifikohen për çdo thirrje. |
| `read_appointment_events` | Projeksion i lejuar i eventeve të vizitës. Kufiri, renditja dhe konteksti kontrollohen në SQL. |
| `check_calendar_revision` | Kontrollon ofruesin, departamentin, rekordin e tërhequr dhe revizionin nën kyç. Shkruesi native verifikon riprovën në të njëjtin transaksion. |

Rezervimi dhe kalimet e gjendjes delegohen te rutinat ekzistuese. Klienti përdor kohë me offset, versionin e pritshëm dhe `Idempotency-Key` sipas OpenAPI. [Kontratat HTTP dhe SQL](appointment-management-api.md#inventari-http-dhe-sql) · [Manifesti PostgreSQL](database-operation-manifest.json)

## P10 — Kontratat e kufizuara të API-së Hygiene

`hospitalflow_cleaning.create_encounter_request` merr spitalin, episodin, burimin e fiksuar dhe çelësin idempotent. Ai zgjidh kategorinë dhe vendndodhjen aktuale dhe thërret `create_request`, e cila verifikon e kyç marrëdhënien aktuale të Care dhe burimin përpara efektit ose riprovës.

| Leximet e migrimit | Kufiri |
| --- | --- |
| `read_management_requests`, `read_management_history` | Progres vetjak ose nga nismëtari me lidhje aktuale. Historiku i auditit kërkon mbikëqyrës me departament aktiv dhe `cleaning.audit.read`. |
| `read_management_staff`, `read_management_catalog` | Profili operativ dhe kandidatë aktivë për caktim, vendndodhje dhe kategori të autorizuara. |
| `read_management_tasks`, `read_management_checklist`, `read_management_attempts`, `read_management_assignments` | Radha dhe evidenca e departamentit ose caktimit aktual. Projeksioni i inspektimit kërkon edhe lejen e verifikimit. |
| `read_management_schedules`, `read_management_occurrences` | Revizione dhe raste të kufizuara nga departamenti i orarit. |
| `read_management_checklist_catalog` | Shabllone dhe revizione të publikuara për administrimin e autorizuar. |

Komandat e tjera ripërdorin funksionet e migrimit 10. `set_priority` dhe `finish_request` kontrollojnë të dy versionet e pritshme. Vetëm runtime merr `EXECUTE` te hyrjet shtesë. `management_task_reader` dhe `management_schedule_department` kryejnë kontrollet private të burimit. [Inventari HTTP dhe SQL](cleaning-management-api.md#inventari-http-dhe-sql) · [Manifesti PostgreSQL](database-operation-manifest.json)

## P11.01 — Kontratat e kufizuara të Ambulance

Projeksionet `read_management_*` në `hospitalflow_ambulance` prodhojnë një rresht të kontrolluar për detajet ose faqe me `data`, `sort_at` dhe `sort_id`. Filtrat, autorizimi, renditja dhe kufiri deri në 101 rreshta zbatohen brenda SQL-së. Dëshmitë e inspektimit, historia e misionit dhe lidhja e ekipit verifikojnë marrëdhëniet e burimit. [Operacionet dhe autorizimi](ambulance-fleet-crew-mission-api.md#inventari-http-dhe-sql)

`reassign_management_mission` dhe `cancel_management_mission` përdorin revision-in operacional dhe kyçjen e misionit përpara se të kërkojnë mision autonom. `inspect_management_shift`, `confirm_management_readiness`, `complete_management_shift` dhe `set_management_restriction` ruajnë kufirin e rikuperimit dhe ia delegojnë mutacionin kontratës native. Pretendimi idempotent, krahasimi i versionit dhe auditimi lidhen me atë kontratë. Grantet e migrimit janë vetëm për nënshkrimet e shtuar të runtime. [SQL dhe manifesti](database-operation-manifest.json)

## P11.02 — Kontratat e transportit dhe dorëzimit

`read_transport_position` dhe `read_transport_scene` kufizojnë rutinat native te misionet me caktim dhe turn aktiv. `read_transport_trajectory` lexon intervalin e çastit të matjes dhe zgjidh ankorën e marrë nga kursori brenda misionit të autorizuar. Rendi ruan çastin e matjes, marrjes dhe UUID-në. Projeksionet e evidencës, ngjarjeve dhe revizioneve kthejnë `data`, `sort_at` dhe `sort_id`. [Operacionet dhe lejet](ambulance-transport-handover-api.md#inventari-http-dhe-sql)

`clarify_transport_handover` identifikon ofertën e pranuar të destinacionit aktual dhe delegon sqarimin te Emergency, e cila mbron autoritetin dhe versionet e ofertës dhe të dorëzimit. `complete_transport` kontrollon transferimin dhe detyrimet e hapura përpara lirimit. `inspect_transport_recovery` dhe `confirm_transport_recovery` delegojnë te inspektimi dhe vendimi native, me kyçjen operative dhe regjistrin idempotent Workflow. Migrimi përdor `EXECUTE` të kufizuar për 12 hyrje runtime. [Manifesti SQL](database-operation-manifest.json)


## P12 — Kontratat e autorizuara të dispeçerisë së emergjencave

Migrimi 31 shton tetë funksione leximi dhe tri hyrje komandash për `hospitalflow_runtime`. Funksionet përdorin kufijtë e `dispatch_actor` dhe `case_for_dispatch`. `dispatch_read_mission` lidh leximet e P11.02 me rastin dhe misionin e saktë brenda të njëjtit transaksion. Leximet e vendndodhjes së incidentit ndjekin numrin e revizionit. `cancel_dispatch_mission` delegon lifecycle-in e ambulancës dhe verifikon versionet e rastit dhe të misionit. `revoke_dispatch_grant` dhe `acknowledge_dispatch_message` verifikojnë lidhjet e dërguesit dhe delegojnë regjistrin idempotent native. Tabelat e Emergency mbeten të mbyllura ndaj qasjes direkte runtime. [Kontratat HTTP–SQL](emergency-dispatch-api.md) · [Manifesti](database-operation-manifest.json)


## P13.01 — Emergency Team Connect

32 lidhjet e reja për leximet pritëse dhe komandat kalojnë nga autorizimi efektiv në transaksionin kontekstual te `hospitalflow_emergency`. Leximet e faqosura kontrollojnë spitalin, departamentin, grantin aktiv dhe hapësirën e kursorit. Shkrimet përdorin idempotencën vendase dhe versionin e burimit përkatës. `reserve_receiving_room` përmbledh kontrollin e okupimit dhe operacionet ekzistuese të zëvendësimit në të njëjtin transaksion. Regjistrimi i mbërritjes nuk ndryshon kujdestarinë. Kontrolli i lidhjeve përfshin 216 hyrje. [Hartëzimi HTTP–SQL P13.01](emergency-team-resource-readiness-api.md#kontratat-http-dhe-postgresql)


## P13.02 — Dorëzimi dhe transferimi i përgjegjësisë

Shtatë lidhjet P13.02 përdorin kufirin e besuar të `emergency-team` dhe e çojnë inventarin në 223. Radha dhe historiku përdorin kursoret e nënshkruar me kontekst të rivlerësuar. `review_handover` dhe `accept_handover` marrin versionin e hyrjes dhe revizionin e evidencës krahas çelësit të retry-t. Komanda `accept_handover` lidh në një transaksion regjistrin e pacientit, episodin Care, kujdestarinë, auditin, outbox-in dhe rezultatin e idempotencës. [Kontratat HTTP–SQL dhe lejet](emergency-handover-responsibility-transfer-api.md#api-ja-e-prodhimit)


## P14.01 — Transporti i brendshëm

18 komandat Transport thërrasin rutinat native nga `hospitalflow_transport` në transaksionin e spitalit. Komandat përdorin claim dhe receipt të Workflow, versionin aktual dhe autorizimin kontekstual të operacionit. `confirm_handover` regjistron pranimin operativ. `apply_transfer` thërret `move_encounter_internal` dhe ruan në të njëjtin transaksion vendosjen, auditin, outbox-in dhe rezultatin e komandës. Tetë projeksionet e reja dhe `mode_catalog` japin lexime të kufizuara me faqosje të nënshkruar kur ka koleksion. Në total verifikohen 250 lidhje transaksionale. [Hartëzimi i plotë HTTP–SQL dhe lejet](internal-patient-transport-api.md#kontrata-http-dhe-operacionet-postgresql) · [Manifesti](database-operation-manifest.json)


## P14.01.01 — Kontrata transaksionale e shtratit

`reserve_destination` përdor claim dhe receipt në çelësin vendas `transport_destination_reserve`. Caktimi fizik dhe statusi i vendosjes zotërohen nga Care. Trigger-at e Care dhe Emergency hyjnë në të njëjtën kyçje të dhomës si Transport, para kontrollit të rezervimeve. Konsumimi i rezervimit në `apply_transfer` dhe ndryshimi Care janë në një transaksion. `read_destination_reservation` rikontrollon kontekstin e rastit dhe kthen projeksionin për planin efektiv. Katalogu përfshin 252 lidhje transaksionale. [Harta HTTP–SQL](internal-patient-transport-api.md#kontrata-http-dhe-operacionet-postgresql)


## INT-01 — Hyrjet e kufizuara për kontekstet

`HospitalContextService.metadata` thërret `hospitalflow_iam.own_hospital_metadata(uuid)` nën identitetin e verifikuar dhe anëtarësinë e spitalit. `CleaningReadsService.supervisorDepartments` thërret `hospitalflow_cleaning.read_supervisor_departments(uuid,uuid,integer)` pas riverifikimit të `cleaning.schedule.manage`. `hospitalflow_cleaning.set_priority` riverifikon të dy autorizimet e Workflow para konsultimit të rezultatit të ruajtur. [Kontratat, pozicioni i kursorit dhe provat](shared-contract-integration-int-01.md#kontratat-e-korrigjuara)


## P14.02 — Kontratat e pajisjeve me runtime të kufizuar

`EquipmentCommandsService` lidh komandat me funksionet native, versionet dhe idempotencën ekzistuese. `EquipmentReadsService` përdor projeksionet e autorizuara me kursore për regjistrin, rezervimet, historikun, punën, teknikët dhe oraret. Inspektimi i mirëmbajtjes mbështetet në slotin aktiv dhe caktimin e pranuar. [Inventari HTTP–SQL](equipment-maintenance-management-api.md#inventari-http-dhe-sql) · [Manifesti PostgreSQL](database-operation-manifest.json)


## P14.03 — Kontratat e Laboratory

`hospitalflow_laboratory.read_api_*` projektojnë vetëm burimet e autorizuara me kufij të faqes dhe kohë UTC. `cancel_api_item` e mbron zinxhirin e kujdestarisë nën kyçjen e porosisë dhe delegon te shkrimi native. Rutinat e mëparshme mbeten autoriteti i versionimit, verifikimit, publikimit, idempotencës dhe rezervimit. [Harta HTTP–SQL](laboratory-management-api.md#inventari-httpsql-dhe-lejet)


## P14.04 — Kontratat API Radiology

`RadiologyCommandsService` delegon te rutinat native me versionin dhe idempotencën ekzistuese. `RadiologyReadsService` përdor dhjetë projeksione runtime të migrimit 40 dhe rutinat native `read_items` e `read_transport`. Leximi i publikimeve kontrollon ekipin aktual Care. Autori i caktuar dhe verifikuesi i specializuar kanë projeksione versionesh me të drejtën përkatëse. Autoriteti i planifikimit dhe i ndërprerjes mbetet te Radiology dhe Equipment. [Inventari HTTP–SQL](radiology-management-api.md#inventari-httpsql)

## P14.05 — Kontratat API Pharmacy

API-ja Pharmacy shton 45 lidhje me rutinat e autorizuara. Migrimi 41 shton projeksionet për revizionin, kërkesat, përgatitjet dhe kujdestarinë. [Inventari HTTP–SQL](pharmacy-management-api.md#inventari-httpsql)

## P14.06 — Kontratat API Nutrition

API-ja Nutrition shton 45 lidhje. Migrimi 42 shton projeksionet e kufizuara të kontekstit, periudhës, përgatitjes, kujdestarisë dhe kërkesave. [Inventari HTTP–SQL](nutrition-management-api.md#inventari-httpsql)
