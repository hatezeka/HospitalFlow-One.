# P03.05 — Autorizimi kontekstual dhe integrimi me RLS

P03.05 lidh autentikimin, anëtarësinë dhe RBAC ekzistues me operacione konkrete të PostgreSQL. Kontrollet e lejeve të metodës përcaktojnë operacionin e lejueshëm. RLS ose funksioni SQL i domenit vendos nëse aktori aktual mund ta përdorë burimin e kërkuar. Integrimi përfshin Care, Workflow, Cleaning, Laboratory, Emergency, Communication dhe auditin operacional. Hyrjet e provës montohen vetëm nga modulet e testimit.

P03.05.01 shton një operacion të dedikuar SQL për lidhjen vetjake të pacientit. Qasja profesionale Care ruan politikën e vet, përfshirë rastin kur një subjekt ka të dyja marrëdhëniet.

## Kufiri i ekzekutimit

1. `AuthModule` verifikon token-in dhe mban identitetin e verifikuar të kërkesës. Profili aktiv vjen nga IAM. `X-Hospital-Id` zgjedh një anëtarësi aktive vetjake përmes `own_active_hospital_memberships(uuid)`. Caktimi i një roli dhe konteksti i anëtarësisë kontrollohen veçmas.
2. `PermissionGuard` kërkon kontratën e metodës për rrugët e mbrojtura. Deklaratat e klasës dhe metodës zbatohen bashkë. Kontrolli paraprak lidh kontratën me kërkesën për riverifikim. Rrugët publike dhe rrugët ekzistuese të identitetit, anëtarësisë dhe aftësive ruajnë kontratat e P03.04.
3. Adapteri validon çdo UUID dhe version. UUID-ja normalizohet në shkronja të vogla. Shkrimi pranon versionin e plotë jo negativ të tipit PostgreSQL `integer` dhe UUID-në e çelësit retry. Metoda e adapterit dhe kontrata e lejeve janë të përcaktuara në kodin e serverit. Parametrat e kërkesës përmbajnë referencat e burimit.
4. `ContextualOperationService.execute` hyn në `HospitalContextService.execute`, riverifikon të njëjtin profil dhe anëtarësi dhe kontrollon si kërkesat e lidhura nga guard-i, ashtu edhe lejet e deklaruara nga adapteri. `useHospitalTransaction` jep klientin Prisma dhe UUID-në e spitalit vetëm gjatë transaksionit aktiv. Një objekt me të njëjtën formë nuk merr qasje te klienti i transaksionit.
5. `DatabaseService.runtimeTransactionAs` verifikon principalin `hospitalflow_runtime` dhe vendos subjektin me `set_config(..., true)` në lidhjen fizike. Query me parametra të lidhur zbaton filtrin e spitalit dhe prindit. RLS ose funksioni i miratuar SQL kontrollon marrëdhënien dhe lifecycle-in brenda operacionit. Adapteri kthen projeksionin e lejuar.
6. Mbyllja e transaksionit shfuqizon scope-in dhe subjektin lokal. Ndryshimi i gjendjes, auditi, outbox-i i justifikuar dhe idempotenca komitohen bashkë nga funksioni ekzistues i domenit.

[Autentikimi](authentication.md) · [Konteksti spitalor](hospital-transaction-context.md) · [RBAC](rbac-permission-guards.md) · [Kontratat SQL](backend-database-contracts.md)

## Operacionet me adapter NestJS

Në tabelë, `h` është gjithmonë spitali i riverifikuar. Të gjithë adapterët përdorin emra të fiksuar SQL, parametra të lidhur dhe klientin e të njëjtit transaksion. Mungesa e rreshtit dhe mohimi kontekstual mbajnë të njëjtën përgjigje. Listat e autorizuara mund të jenë bosh.

| Adapter dhe leja e operacionit | SQL autoritativ dhe konteksti i burimit | Projeksioni |
| --- | --- | --- |
| `CareContextService.readPatient` · `identity.membership.read.self` | `care.own_verified_patient_context(uuid,uuid)` me spitalin e riverifikuar dhe pacientin e kërkuar. Funksioni kyç anëtarësinë dhe rreshtat Care, lidh profilin me pacientin aktiv të verifikuar dhe kontrollon grantin efektiv. | UUID e pacientit të lidhur. |
| `CareContextService.readEncounter` · `encounter.read.assigned` | `encounters` me `(h,patient_id,id)`. `can_care(uuid,uuid,text)` kontrollon personelin, pacientin aktiv, ekipin dhe episodin `REGISTERED` ose `ACTIVE`. | UUID-të e episodit dhe pacientit, statusi i episodit. |
| `CareContextService.readDepartmentAssignments` · `identity.membership.read.self` | `staff_department_assignments` me `(h,department_id)`, `current_staff(uuid)` dhe `ended_at IS NULL`. Mban identifikuesin e repartit të caktuar në rresht. Aksesi operacional vlerëson rregullat shtesë të domenit. | Deri në 25 caktime vetjake me UUID personeli, departamenti dhe reparti kur ka. |
| `WorkflowContextService.readTask` dhe `readAssignment` · `workflow.task.read.assigned` | `tasks` dhe `task_assignments`. `read_task(uuid,uuid)` zbaton autorizimin e Workflow dhe përjashtimet e domeneve të menaxhuara. Lidhjet e plota janë `(h,request_id,task_id)` dhe `(h,task_id,assignment_id)`. Leximi i caktimit kërkon personelin vetjak dhe caktim të pa përfunduar. | ID, status dhe version i detyrës. Për caktimin, ID e detyrës, ID e caktimit dhe status. |
| `WorkflowContextService.startTask` · `workflow.task.read.assigned` dhe `workflow.task.execute` | `advance_task(uuid,uuid,text,integer,uuid)` me `START` të fiksuar. SELECT me RLS verifikon prindin ndërsa funksioni kontrollon kategorinë, caktimin, stafin, lifecycle-in, versionin dhe varësitë. `task_parent` kyç kërkesën. Autoriteti kontrollohet para rezultatit retry. | UUID e detyrës. Ndryshimi, auditi dhe outbox-i i Workflow shkruhen në një transaksion. |
| `DomainProjectionService.readCleaningQueue` · `cleaning.task.read.assigned` | `task_queue(uuid,uuid,boolean,integer)` me `only_assigned=true`. Porta autorizon CLEANER aktiv në departamentin e kërkuar. Rezultati varet nga kërkesa e hapur dhe caktimi i aktorit. | Deri në 25 detyra. ID-të e kërkesës, detyrës dhe caktimit, kodi i vendndodhjes, prioriteti dhe statusi. |
| `DomainProjectionService.readLaboratoryOrder` · `laboratory.order.read` | `read_order(uuid,uuid)` me rol dhe kontekst Care ose departament laboratorik sipas SQL. | ID e porosisë, departamenti, versioni dhe statusi. |
| `DomainProjectionService.readLaboratoryReleases` · `laboratory.result.read.released` | `read_released(uuid,uuid,boolean,integer,integer)` kërkon Care për porosinë dhe zgjedh revizionet efektive të publikuara. | Deri në 25 ID publikimi dhe elementi, numri i revizionit dhe koha UTC e publikimit. |
| `DomainProjectionService.readEmergencyHandover` · `emergency.handover.review` | `prehospital_projection(uuid,uuid)` merr spitalin pritës dhe ID-në e rastit hyrës. Kontrollon misionin, destinacionin efektiv, ndarjen e konfirmuar dhe anëtarin e ekipit të caktuar që e ka pranuar detyrën. | Koha e dorëzimit, revizioni, sinjali për sqarim dhe deri në 40 lloje/çaste provash të përzgjedhura nga SQL. |
| `CommunicationContextService.readNotification` · `notification.inbox.read` | `read_notification(uuid,uuid)` merr ID-në e rreshtit marrës dhe kontrollon anëtarësinë, pronësinë dhe lidhjen e burimit me aktorin aktual. | ID e marrësit, kategoria, prioriteti dhe datat e leximit e pranimit. |
| `CommunicationContextService.readThread` · `communication.thread.read` | `read_thread(uuid,uuid)` verifikon pjesëmarrjen aktuale në thread dhe lidhjen e ekipit Care për kërkesën. | ID e thread-it dhe kërkesës, versioni. |
| `CommunicationContextService.readOperationalAudit` · `audit.history.read` | `read_audit(uuid,hospitalflow_communication.audit_scope,uuid,timestamptz,uuid,integer)` me `OPERATIONAL` dhe një kërkesë të po atij spitali. SQL kontrollon delegimin aktiv dhe përjashton kërkesat klinike. | Deri në 25 ngjarje me ID, origjinë, tip, burim dhe çast. Identiteti i plotë i aktorit dhe përmbajtja klinike përjashtohen nga projeksioni. |

## Inventari kontekstual i domeneve

Manifesti i instaluar i P02.12 është burimi për nënshkrimet e plota, llojet e rezultateve, argumentet, lejet dhe ACL-të. Përzgjedhja më poshtë shpjegon porta dhe marrëdhënie të rëndësishme. Lejet e referuara nga një overload mund të jenë të kushtëzuara nga operacioni apo lifecycle-i. Kontrolli i përdorur vjen nga dega e funksionit SQL përkatës. [Manifesti](database-operation-manifest.json)

| Domeni | Rutinë ose politikë e manifestit | Konteksti, mohimi dhe rezultati |
| --- | --- | --- |
| Hospital Foundation | `hospitalflow.hospitals` dhe `iam.own_active_hospital_memberships(uuid)` | Spitali aktiv dhe anëtarësia aktive vendosin kontekstin. Runtime merr vetëm UUID spitali/anëtarësie nga IAM. Statusi joaktiv e përjashton spitalin nga zgjedhja. |
| Identity and Authorization | `iam.has_hospital_permission(uuid,text)` dhe `own_active_hospital_memberships(uuid)` | Subjekti lokal, profili aktiv, anëtarësia, roli spitalor dhe hartëzimi efektiv. Kyçje `FOR SHARE`. Leximi vetjak i anëtarësisë mund të lejojë rol bosh. |
| Hospital Organization | Politika `departments_read` në `org.departments` dhe `wards_read` në `org.wards` | `organization.department.read` ose `organization.ward.read` dhe spitali i zgjedhur. FK-të e përbëra lidhin nivelet. ACL kufizon kolonat e shkrimit. |
| Patient and Staff | `care.may_read_patient(uuid,uuid)`, `can_care(uuid,uuid,text)`, `current_staff(uuid)` dhe `set_department_assignment(uuid,uuid,uuid,uuid,boolean)` | Lidhja vetjake ose ekipi i caktuar, pacienti, episodi dhe statusi i personelit. Ndryshimi i caktimit kërkon `staff.department.assignment.manage`. Verifikimi i identitetit dhe lidhjes i takon sync. |
| Shared Workflow | `workflow.read_task(uuid,uuid)`, `assign_task(uuid,uuid,uuid,boolean,integer,uuid)`, `verify_task(uuid,uuid,boolean,integer,uuid)` dhe `advance_task` | `workflow.task.read.assigned`, lejet për caktim ose ricaktim, verifikim dhe ekzekutim. Leximi dhe shkrimi ndjekin kërkesën, departamentin, mbikëqyrësin ose caktimin e vlefshëm, versionin, varësitë dhe eskalimin. Kërkesat e menaxhuara kalojnë në domenin e tyre. |
| Doctor and Nurse Coordination | `coordination.escalate_to_doctor` dhe `acknowledge_response(uuid,uuid,integer,uuid)` | `nursing.review.escalate` ose `nursing.response.acknowledge` sipas veprimit. SQL lidh punën e pranuar, ekipin Care, përgjigjen dhe revizionin e rishikimit. |
| Appointments | `appointments.booking_history(uuid,uuid)` dhe `can_read_appointment(uuid,uuid)` | `appointment.booking.read.self`, `appointment.booking.read.assigned` ose `appointment.booking.read.reception` sipas degës. SQL kontrollon pacientin e lidhur, mjekun ose recepsionin përkatës. Historiku kthen gjendjen dhe ndryshimet e vizitës së lejuar. |
| Ambulance Management | `ambulance.can_read_mission(uuid,uuid)` dhe `advance_mission` | `ambulance.mission.read.assigned` ose `ambulance.history.read` sipas leximit. Tranzicioni kontrollon ekipin e turnit, tipin e veprimit, vendmbërritjen dhe versionin. Detyra e shoferit dhe trajtimi klinik kanë kontrata të veçanta. |
| Emergency Coordination | `emergency.prehospital_projection(uuid,uuid)` dhe `revoke_sharing(uuid,uuid,integer,uuid)` | `emergency.handover.review`, anët dërguese dhe pritëse, rasti, misioni, destinacioni aktiv dhe ekipi. Revokimi, zëvendësimi i destinacionit dhe transferimi përfundojnë qasjen nga projeksioni pritës sipas lifecycle-it ekzistues. |
| Cleaning and Hygiene | `cleaning.task_queue(uuid,uuid,boolean,integer)` dhe `read_checklist(uuid,uuid,uuid)` | `cleaning.task.read.assigned` ose `cleaning.task.read.department`. Caktimi dhe departamenti vlejnë për punëtorin ose mbikëqyrësin. Checklist-a lidhet me tentativën e autorizuar dhe versionin e vet. |
| Internal Patient Transport | `transport.work_queue(uuid,uuid,integer)` dhe `confirm_pickup(uuid,uuid,uuid,integer,uuid)` | `transport.request.read` ose `transport.patient.pickup` dhe Care i kërkuar për aktin. Kërkesa, vendndodhjet, plani aktiv, caktimi dhe prova e marrjes kontrollohen nga domeni. Radha kthen projeksion operativ. |
| Equipment and Maintenance | `equipment.maintenance_queue(uuid,uuid,integer)` dhe `read_reservation_schedule(uuid,uuid,integer)` | `maintenance.history.read` ose `equipment.asset.read`. Domeni kontrollon kërkesën teknike, asetin, aktorin, rezervimin dhe gjendjen efektive. Orari kthen intervale dhe faza të rezervimit. |
| Laboratory Coordination | `laboratory.read_order(uuid,uuid)` dhe `read_released(uuid,uuid,boolean,integer,integer)` | `laboratory.order.read` për Care/departamentin dhe `laboratory.result.read.released` për Care aktual. Kufiri i publikimit mbron draftet dhe vlerat. Rutinat e mostrës dhe përpunimit kontrollojnë lidhjet e veta me porosinë. |
| Radiology Coordination | `radiology.read_request(uuid,uuid)` dhe `read_released(uuid,uuid,boolean,integer,integer)` | `radiology.request.read` ose `radiology.report.read.released`, konteksti Care ose njësia sipas porosisë. Raporti i publikuar lidhet me ekzaminimin dhe revizionin. |
| Pharmacy Coordination | `pharmacy.read_request(uuid,uuid)` | `pharmacy.request.read`, Care ose konteksti farmacistik sipas operacionit. Kërkesa dhe rreshti i artikullit kushtëzojnë zinxhirin e alokimit, stokut, verifikimit dhe dorëzimit. |
| Nutrition Services | `nutrition.read_request(uuid,uuid)` | `nutrition.request.read` dhe kontrolli i pacientit/episodit ose caktimit operativ. Kërkesa lidhet me zgjedhjen, porcionin, përgatitjen dhe provën e pranimit. Evidenca e ndjeshme vjen nga porta e posaçme klinike. |
| Communication, Notifications and Audit | `communication.read_notification`, `read_thread`, `acknowledge(uuid,uuid)`, `read_audit` dhe `read_trace(uuid,uuid)` | Pronësia e marrësit, pjesëmarrja me Care aktual, ose delegimi i auditit. `notification.acknowledge` dhe `audit.trace.read` janë leje të veçanta. Trace kontrollon lidhjen me ngjarjen, marrësin ose historikun e lejuar dhe regjistron aksesin sipas degës. |

Prefikset e shkurtra në inventar i referohen skemave `hospitalflow_<domeni>`. `hospitalflow` është skema bazë e spitalit. Emrat dhe nënshkrimet e plota janë të disponueshme te `routines` dhe `policies` e manifestit.

## Transaksionet, revokimi dhe konkurrenca

| Kufiri | Çasti i autorizimit dhe prova |
| --- | --- |
| Profili, spitali, anëtarësia dhe grant-i RBAC | Funksionet IAM lexojnë dhe kyçin rreshtat përkatës. Guard-i hyn në rrugën ekzistuese `REPEATABLE READ`. Adapteri hyn në një transaksion të ri vetëm për operacionin dhe ripërsërit kontrollet e lidhura me kërkesën. Provat ekzistuese mbulojnë çaktivizimin e spitalit dhe profilit, pezullimin e anëtarësisë, heqjen e rolit ose të hartëzimit, `READ ONLY` dhe `40001` me snapshot të fiksuar, përfshirë `SERIALIZABLE`. |
| Pacient, ekip Care dhe caktim departamenti | Vetëqasja kyç pacientin dhe lidhjen e verifikuar dhe riverifikon grantin. Leximet e episodit dhe të caktimit vazhdojnë me `READ COMMITTED` dhe snapshot-in terminal të query. Provat e Care verifikojnë revokimin e marrëdhënies dhe pastrimin e subjektit në lidhjen fizike. |
| START në Workflow | Filtri me RLS verifikon çiftin prind–detyrë. Funksioni SQL kyç kërkesën me `FOR UPDATE`, kontrollon caktimin e përshtatshëm pas kyçjes dhe pastaj hyn te çelësi retry dhe kontrolli i versionit. Ricaktimi përdor të njëjtën kyçje të kërkesës. Provat mbulojnë revokimin mes guard-it dhe shkrimit, konfliktin e versionit me rollback, retry pa efekte të dyfishta dhe mohimin e replay-it pas pezullimit ose ricaktimit. |
| Cleaning dhe Laboratory | Porta e radhës së pastrimit kyç aktorin dhe departamentin. Leximi i porosisë dhe publikimeve të laboratorit përdor snapshot-in e query dhe kontrollon Care ose departamentin sipas operacionit. Prova HTTP kontrollon edhe projeksionin operativ dhe draftin laboratorik para publikimit. |
| Emergjenca | `incoming_scope` kalon portat e spitalit dërgues dhe pritës me kyçje mbi rreshtat e revizioneve. Rilexon rastin e lidhur me destinacionin efektiv. Provat mbulojnë ndarjen aktive, revokimin, destinacionin e zëvendësuar dhe konkurrencën e historikut SQL. |
| Inbox, thread dhe audit | `own_recipient` verifikon pronësinë dhe burimin aktual. `thread_participant` kontrollon Care dhe kyç thread-in dhe pjesëmarrësin në mënyrën e duhur për lexim. `read_audit` kontrollon grant-in e deleguar dhe kufirin operacional ose klinik. Kthimi pas revokimit është mohuar në provat HTTP. Provat SQL mbulojnë konkurrencën e ricaktimit dhe heqjes së pjesëmarrësit. |

`READ COMMITTED` jep një snapshot të ri për çdo statement. Funksionet `STABLE` përdorin snapshot-in e query thirrës. Shkrimet me kyçje ruajnë kontratën e tyre të databazës. Operacionet që mbivendosen mund ta kenë marrë vendimin para commit-it të revokimit. Garancia për revokimin zbatohet për vlerësimin pas commit-it. Nuk është provuar linearizim i përgjithshëm për çdo predikat dhe overload të manifestit. [Izolimi transaksional i PostgreSQL 18](https://www.postgresql.org/docs/18/transaction-iso.html) · [Kategoritë e volatilitetit](https://www.postgresql.org/docs/18/xfunc-volatility.html)

## Kufijtë e roleve dhe principalëve

- PATIENT ka vetëqasje sipas lidhjes së verifikuar. DOCTOR, NURSE dhe HEAD_NURSE varen nga ekipe dhe detyra aktuale. RECEPTIONIST përdor administrimin e Care dhe vizitat nën kontratat e tij. Role specifike të një spitali mbeten të lidhura me anëtarësinë në atë spital.
- CLEANER dhe CLEANING_SUPERVISOR përdorin radhën e caktuar ose të departamentit. TRANSPORT_COORDINATOR dhe TRANSPORT_STAFF marrin projeksionin operativ të planit. MAINTENANCE_STAFF përdor asetet dhe detyrat teknike. NUTRITION_STAFF përdor përgatitjen dhe dorëzimin sipas caktimit. Leximet klinike kalojnë përmes kontratës së tyre.
- AMBULANCE_DRIVER dhe PARAMEDIC kanë përgjegjësi të veçanta për misionin. EMERGENCY_DISPATCHER, EMERGENCY_DOCTOR dhe EMERGENCY_NURSE varen nga rasti, spitali dhe caktimi efektiv. Qasja pritëse ruan spitalin e zakonshëm të aktorit dhe grant-in me shtrirje të rastit/misionit.
- LABORATORY_STAFF, RADIOLOGY_STAFF dhe PHARMACIST përdorin kontekstet e domenit të tyre. Përmbajtja e publikuar klinike, porosia mjekësore dhe administrimi i kufizimeve dietike kanë porta të veçanta sipas Care.
- DEPARTMENT_ADMIN dhe HOSPITAL_ADMIN kanë autorizime të përcaktuara administrative. Historiku operacional kërkon delegim kur rutina e auditit e kërkon. AUDITOR dhe SUPER_ADMIN janë role platforme me zero hartëzime në katalogun e instaluar. Qeverisja e tyre mbetet për fazën e miratuar përkatëse.
- Backend-i HTTP përdor `hospitalflow_runtime`. Revokimi i punës teknike, eventet e lifecycle-it të identitetit dhe dorëzimi te ofruesi kanë kontrata të kufizuara të sync dhe worker-it. Owner-i përdoret në migrimet dhe fixture-t lokale të administrimit. Provat e aksesit ekzekutohen me login-in runtime ose principalin teknik përkatës.

[Rolet dhe lejet e instaluara](database-operation-manifest.json) · [Provat e principalëve](database-integration.md)

## Përgjigjet e sigurta

| Shtresa | Sjellja HTTP |
| --- | --- |
| Identifikues ose version i pavlefshëm | 400 me `RESOURCE_ID_INVALID` ose `RESOURCE_VERSION_INVALID`. Ruhet 400 për kontekst spitalor të munguar, të pavlefshëm ose të paqartë. |
| Autentikim i munguar ose i pavlefshëm | 401 sipas kontratës së Auth. |
| Profil, anëtarësi, spital ose leje e papranueshme | 403 sipas kontratave ekzistuese. Kërkesa ndalet para operacionit të burimit. |
| Rresht i padukshëm ose kontekst SQL i mohuar | 404 `RESOURCE_NOT_FOUND`, e njëjtë për rresht të munguar, parent të gabuar dhe `42501` nga query i mbrojtur. |
| Konflikt transaksioni ose gjendjeje | 409 `HOSPITAL_TRANSACTION_CONFLICT` për versionin, serializimin, deadlock-un dhe kufizimet e integritetit të trajtuara. Versioni dhe idempotenca rivlerësohen në çdo provë të autorizuar. |
| Dështim infrastrukture ose konfigurimi të panjohur | 503 për principal, lidhje ose autorizim të padisponueshëm sipas shtresës. Gabimi i papritur i punës jep 500 të përgjithshëm. Përgjigjja jashtë procesit përmban vetëm kodin dhe mesazhin e sigurt. |

Mohimi i funksioneve SQL dhe klasifikimi i gabimeve lexojnë SQLSTATE nga adapteri Prisma. Detajet e databazës, subjektet e auditit dhe të dhënat e ndjeshme qëndrojnë jashtë përgjigjes.

## Gjurmueshmëria e konsoliduar CTX-01 deri CTX-18

| Kriteri | Statusi në fushëveprimin lokal | Implementimi dhe prova pozitive / negative |
| --- | --- | --- |
| CTX-01 | PASS | Scope nga identiteti, profili, spitali dhe anëtarësia e riverifikuar. Provat mbulojnë kontekst aktiv, kontekst të munguar, rol bosh dhe objekt transaksioni të fabrikuar. |
| CTX-02 | PASS | Funksioni i dedikuar vërteton vetëm lidhjen aktive vetjake. I njëjti token me rol të dyfishtë merr pacientin e vet, merr 404 për pacientin e caktuar në rrugën vetjake dhe 200 për episodin e tij në rrugën profesionale. Revokimi i njërës marrëdhënie ruan tjetrën. |
| CTX-03 | PASS | `can_care` lejon mjekun dhe infermierin e caktuar. Testohen i palidhuri, heqja prej ekipit dhe statusi i episodit sipas Care. |
| CTX-04 | PASS | Personeli aktiv sheh caktimin e vet të departamentit/repartit. Testohen departamenti tjetër, caktimi i përfunduar dhe personeli joaktiv. |
| CTX-05 | PASS | Leximi i detyrës/caktimit dhe START për punëtorin e caktuar, me mohime për punëtorin tjetër, infermierin e palidhur dhe ricaktimin. |
| CTX-06 | PASS | Validimi i UUID-së, filtrat e prindit, hospital binding dhe rruga fikse e START. Testohen çiftet pacient–episod, kërkesë–detyrë dhe detyrë–caktim me identifikues të vlefshëm. |
| CTX-07 | PASS | Konteksti varet nga anëtarësia e zgjedhur. Provat P03.04 dhe P03.05 mbulojnë shumë spitale, role të ndryshme, rol bosh, UUID të huaja dhe pretendimin pa anëtarësi. |
| CTX-08 | PASS | Projeksion Emergjence nga rasti, misioni, destinacioni dhe ndarja efektive. HTTP provon grant-in aktual, rastin tjetër, aktorin e gabuar, spitalin burim dhe revokimin. |
| CTX-09 | PASS | Thirrje SQL të përcaktuara në server me parametra të lidhur nën `hospitalflow_runtime`. Katalogu verifikon grant-et dhe kufijtë teknikë. |
| CTX-10 | PASS | Lexime Care dhe Workflow kalojnë nëpër RLS. Rreshtat e filtruar dhe mohimet japin përgjigjen e njëjtë. |
| CTX-11 | PASS | START përdor funksionin e miratuar. Regresioni verifikon mohimin e shkrimeve direkte dhe të ndryshimit të roleve të principalit. |
| CTX-12 | PASS | RBAC dhe marrëdhënia rivlerësohen brenda operacionit. Prova revokon Care pasi vetë transaksioni ka kaluar kontrollet e lejeve. |
| CTX-13 | PASS | Revokimi i komituar zbatohet në vlerësimin pasues. Provat mbulojnë lidhjen e pacientit, ekipin, departamentin, caktimin, anëtarësinë, grant-in dhe pjesëmarrjen. |
| CTX-14 | PASS | Projeksionet e pastrimit, publikimit laboratorik, handover-it, njoftimit, thread-it dhe auditit përmbajnë vetëm kolonat e kontratës së adapterit. |
| CTX-15 | PASS | Worker-i i pastrimit merr vetëm punën operative. Laboratori mbron draftin dhe publikimin nga marrësit e palidhur. Studimet, barnat dhe dietat mbeten nën kontratat e tyre ekzistuese. |
| CTX-16 | PASS | RLS dhe wrapper-at SQL mbrojnë kërkesat e domeneve të menaxhuara. Testi HTTP provon se detyra e pastrimit mbetet e pandryshuar nga START i Workflow. |
| CTX-17 | PASS | Çdo metodë testuese deklaron lejet e operacionit. Adapterët kontrollojnë deklaratën e vet dhe zgjedhin SQL të fiksuar. Artefakti verifikon mungesën e rrugëve të provës dhe të thirrjeve arbitrare. |
| CTX-18 | PASS | `ContextualAccessModule` eksporton adapterët dhe ekzekutuesin. Shërbimet pasuese mund të përdorin modelin e dokumentuar dhe transaksionin me identitet lokal. |

### Kufizimi historik dhe korrigjimi i CTX-02

Me migrimin 20, prova me principalin real `hospitalflow_runtime` dhe një subjekt sintetik PATIENT/DOCTOR ktheu dy UUID nga `patients`. Njëra vinte nga lidhja vetjake e verifikuar, tjetra nga caktimi Care për një episod të pacientit tjetër. Leximi profesional i episodit dha UUID-në e pacientit të caktuar. Ishin dy lexime të autorizuara nga politika e kombinuar `may_read_patient(uuid,uuid)`. Projeksioni i përbashkët kthente UUID-në pa identifikuar bazën e autorizimit. Runtime nuk mund të lexonte `patient_account_links` ose të ekzekutonte `workflow.linked_patient(uuid,uuid)` dhe katalogu nuk kishte rutinë përkatëse vetëm për vetëqasje.

Me migrimin `20261205100000_integrate_patient_self_access_context`, funksioni `hospitalflow_care.own_verified_patient_context(target_hospital uuid, target_patient uuid) RETURNS TABLE(patient_id uuid)` përdor subjektin lokal dhe anëtarësinë aktive të autorizuar për spitalin. Kontrollon lejen ekzistuese `identity.membership.read.self` dhe bashkon anëtarësinë, profilin, lidhjen aktive, pacientin aktiv të verifikuar dhe spitalin. Kthen një ose zero rreshta. Argumentet UUID janë `STRICT` dhe vlerat null japin zero rreshta. `readPatient` e thërret këtë funksion për çdo kërkesë vetjake. `readEncounter` ruan filtrin e çiftit pacient–episod dhe autorizimin profesional Care.

Pronari është roli i migrimeve që krijon skemat, `hf_test_migration` në provat lokale. Funksioni `VOLATILE SECURITY DEFINER` fikson `search_path=pg_catalog, pg_temp` dhe përdor objekte të kualifikuara. Vetëm `hospitalflow_runtime` merr `EXECUTE` përveç pronarit dhe granti nuk delegohet. SQL verifikon ACL-në para commit-it të migrimit. `PUBLIC`, `anon`, `authenticated`, sync dhe worker mbeten jashtë grantit. Lidhjet ekzistuese, grantet e tabelave, RLS, `verify_patient` dhe `set_patient_account` ruhen.

Leximi vetjak kyç fillimisht rreshtat aktivë të IAM për spitalin, anëtarësinë, profilin dhe lifecycle-in përmes `own_active_hospital_memberships`. Kontrollon grantin efektiv dhe merr `FOR SHARE` mbi pacientin dhe lidhjen. `READ COMMITTED` riverifikon grantin efektiv pas pritjes së mundshme për këto kyçje. Kur rutina mban kyçjen e lidhjes, një revokim i njëkohshëm pret përfundimin e transaksionit. Kur revokimi i pari kryen commit, leximi që pret rreshtin riverifikon lidhjen dhe kthen zero rreshta. Nëse revokimi kthehet prapa, lidhja mbetet e vlefshme. Një snapshot i fiksuar `REPEATABLE READ` ose `SERIALIZABLE` merr `40001` kur përpiqet të kyçë rreshtin e revokuar pas fillimit të snapshot-it. Në `READ ONLY` porta IAM kthen zero rreshta. Konflikti SQL mban përgjigjen e sigurt 409 të backend-it. [Izolimi transaksional në PostgreSQL 18](https://www.postgresql.org/docs/18/transaction-iso.html) · [Kyçjet e rreshtave](https://www.postgresql.org/docs/18/explicit-locking.html)

Appointment përdor `for_patient` për degën vetjake, me leje të domenit dhe `linked_patient`. Cleaning `own_requests` e lidh degën PATIENT me pacientin e verifikuar dhe kontrollon veçmas krijuesin operativ me departamentin dhe Care kur zbatohet. Nutrition `self_allowed` dhe `lock_self` e lidhin operacionin vetjak me pacientin, rolin PATIENT dhe lejen e domenit. Këto kontrata dhe degët profesionale vazhdojnë sipas rregullave të tyre. Granti aktiv i emergjencës ruan projeksionin e vet dhe është provuar veçmas kundrejt vetëqasjes Care.

## Modelet për shërbimet P04–P15

1. Prano kërkesën e autentikuar me guard-in dhe `X-Hospital-Id`. Deklaro lejen e metodës me metadatat ekzistuese. Etiketat e roleve të dërguara nga klienti qëndrojnë jashtë vendimit.
2. Zgjidh një metodë konkrete në adapterin e domenit. Kalo parametrat e burimit me emër. Kontrollo UUID, parent të saktë, version dhe çelës retry sipas kontratës.
3. Kalo përmes `ContextualOperationService` për operacionet që përdorin këtë model. SQL terminal merr `h` nga anëtarësia e riverifikuar dhe përdor lidhjet reale të databazës. RLS ose funksioni i miratuar vlerëson marrëdhënien aktuale. Autoriteti i nxjerrë nga një lexim ose funksion i mëparshëm nuk përdoret si kredencial.
4. Projekto vetëm kolonat e autorizuara nga rezultati. Respekto kufirin e listës dhe cursor-in e përcaktuar. Për rastet e mbrojtura ruaj mohimin e njëjtë për rreshtin e padukshëm dhe atë të munguar.
5. Për shkrim, ruaj autorizimin para rezultatit retry, versionin dhe kufirin atomik të funksionit SQL. Për `40001` dhe `40P01`, trajto konfliktin sipas kontratës, përfshirë rifillimin e transaksionit dhe verifikimin e autoritetit. Trajto dështimin e lidhjes veçmas.
6. Mbaj jashtë rrugës së HTTP klientin root, kredencialet e owner-it, rolet teknike, zgjedhjen e funksionit nga klienti dhe shkrimin direkt në tabelat e mbrojtura. Leximi i prindit, cache-i dhe tipi TypeScript nuk japin qasje te fëmija.

Shembull nga kontrolleri i izoluar që provon integrimin me metodën ekzistuese të Care.

```typescript
@Get('patients/:patientId/encounters/:encounterId')
@RequireAllPermissions(...encounterContextPermissions)
encounter(
  @Req() req: Request,
  @Param() ids: { patientId: string; encounterId: string },
) {
  return this.care.readEncounter(req, ids);
}
```

Për një adapter tjetër ruhet deklarata e autorizimit e metodës dhe vlerësohet kontrata e vet e SQL. Pastaj verifikohen me PostgreSQL real role të lidhura dhe të palidhura, referenca prind–fëmijë, tenant i ndryshëm, revokimi dhe retry kur zbatohet. [Adapteri Care](../../backend/src/modules/contextual-access/care-context.service.ts) · [Kontrolleri i izoluar](../../backend/test/support/contextual-http.ts)

## Varësitë për P03.06 dhe punët e shtyra

P03.06, Complete Security Integration and Validation, merr si hyrje katalogun e lejeve, kontratën e dedikuar të vetëqasjes, kufirin transaksional, artefaktin e izoluar dhe provat e roleve teknike. Artefakti që përdor kontratën vetjake varet nga instalimi i migrimit 21 në mjedisin e miratuar. Verifikimi i ndërveprimit me një projekt real identiteti dhe rotacioni apo rikuperimi i kredencialeve kërkojnë mjedis të miratuar dhe kontratat e tyre. Çdo domen i P04–P15 shton rrugët e miratuara, DTO-të, cursor-at dhe provat e roleve për operacionet e tij. Integrimet me ofrues realë, licencimi profesional, operacionet fizike, qeverisja platformë dhe pranimi klinik mbeten në paketat përkatëse.

## Raporti historik i P03.05 me migrimin 20

**P03.05 me migrimin 20 përfundoi PARTIAL për CTX-02.** Katër shërbimet ofrojnë 13 metoda kontekstuale. Regresioni përfundimtar ruajti 734 testet paraprake dhe kaloi 30 testet e reja. Gjurmueshmëria shënon 17 kritere PASS dhe një PARTIAL. Verifikimi përdori vetëm PostgreSQL 18 në loopback, identitete sintetike dhe artefakt prodhimi të izoluar.

| Suita | Teste para | Shtesa | Kaluar | Dështuar | Kapërcyer | Skedarë |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Unit | 134 | 11 | 145 | 0 | 0 | 12 |
| HTTP E2E | 72 | 6 | 78 | 0 | 0 | 6 |
| Integrim PostgreSQL | 528 | 13 | 541 | 0 | 0 | 21 |
| **Gjithsej** | **734** | **30** | **764** | **0** | **0** | **39** |

Krahasimi i raporteve JSON verifikoi çdo rast të P03.04 sipas skedarit, hierarkisë së suitës dhe emrit, përfshirë shumëfishësinë e rasteve me të njëjtin emër. HTTP E2E vlerësoi guard-et reale, hyrjet dhe gabimet me databazë të simuluar. Brenda suitës PostgreSQL, 12 nga 13 rastet e reja përdorën aplikacionin NestJS, provider-in sintetik HTTPS dhe login-in runtime real. Rasti i 13-të verifikoi ACL-të dhe politikën e pacientit në katalog. Të dy pilotët, Care/Workflow dhe katër domenet e tjera, kaluan përkatësisht 41 dhe 102 teste përpara regresionit të plotë.

### Databaza dhe artefakti

Katalogu verifikoi 17 skema, 245 tabela me RLS, 261 politika, 632 FK dhe 845 indekse. Ruhen 23 role IAM, 338 leje dhe 776 hartëzime, me 407 funksione runtime, 5 sync dhe 9 worker. Ndryshimet e databazës në këtë paketë janë zero. Regresioni përfshiu deploy inkremental e përsëritje, pg_dump/pg_restore në një cluster tjetër të izoluar, krahasimin Prisma dhe kufijtë e tabelave e rutinave për secilin principal.

Krahasimi SHA-256 përputhi të 20 migrimet e punës lokale me regjistrin e arkitekturës. Migrimi i 20-të është `20261205090000_integrate_own_hospital_membership_context` me hash `567803fd609b1762412529193b04ba17ab26e7f8c0cc17047327b2a93010842e`. Skema Prisma, skedari i varësive, lockfile dhe hyrja mobile e kontrolluar përputhen me hash-et e fillimit. [Regjistri i 20 migrimeve](database-integration.md)

Artefakti NestJS u përgatit me Prisma Client/Adapter PG 7.10.1 dhe 131 paketa runtime të instaluara offline. Skripti vendosi 20 migrimet në një instancë bosh të izoluar dhe nisi aplikacionin me principalin e kufizuar. `/health` dhe `/health/ready` dhanë 200 me PostgreSQL aktiv. Autentikimi sintetik HTTPS, zgjedhja e spitalit dhe aftësitë vetjake dhanë 200. Kërkesa pa token dha 401. Kërkesa jashtë spitalit dhe anëtarësia e pezulluar dhanë 403. Rrugët e provës dhe ajo arbitrare e kontrolluar dhanë 404. Pas ndalimit të PostgreSQL, gatishmëria dhe kërkesa kontekstuale dhanë 503, ndërsa liveness vazhdoi me 200. Çaktivizimi i ofruesit sintetik dha 503 të sigurt.

### Komandat dhe kodet e daljes

Komandat e backend-it u nisën nga `backend/`, TypeScript i aplikacionit nga `mobile/` dhe komandat Git nga rrënja e degës. `<validation>` dhe `<runtime>` shënojnë dosjet e përkohshme `hospitalflow-p0305-validation-*` dhe `hospitalflow-p0305-runtime-*` të këtij ekzekutimi. Databazat e provave krijuan portat dhe kredencialet e tyre vetëm në loopback.

| Komanda | Exit | Rezultati |
| --- | ---: | --- |
| `npm.cmd run build`, me `npm run prisma:generate` dhe `nest build` | 0 | Gjenerimi i Client 7.10.1 dhe build-i përfunduan. |
| `npm.cmd run prisma:validate` | 0 | Skema Prisma valide. |
| `npm.cmd run lint` | 0 | Oxlint me kontroll tipesh. |
| `.\node_modules\.bin\tsc.cmd --noEmit --incremental false` | 0 | TypeScript i backend-it. |
| `.\node_modules\.bin\tsc.cmd --noEmit` nga `mobile/` | 0 | TypeScript mobil. |
| `node scripts/generate-permission-catalog.mjs --check` | 0 | Katalogu TypeScript përputhet me manifestin. |
| `.\node_modules\.bin\vitest.cmd run --reporter=dot --reporter=json --outputFile <validation>/unit.json` | 0 | 145 nga 145. |
| `.\node_modules\.bin\vitest.cmd run --config ./vitest.config.e2e.ts --reporter=dot --reporter=json --outputFile <validation>/http.json` | 0 | 78 nga 78. |
| `.\node_modules\.bin\vitest.cmd run --config ./vitest.config.db.ts --reporter=dot --reporter=json --outputFile <validation>/postgresql.json` | 0 | 541 nga 541 në PostgreSQL 18. Kohëzgjatja 481.39 s. |
| `node <validation>/compare-inventory.mjs` | 0 | 734 raste të ruajtura, 30 të shtuara. |
| `node node_modules/prisma/build/index.js migrate deploy` në fixture-t lokale | 0 | Deploy nga zero, inkremental dhe i përsëritur për migrimet ekzistuese. |
| `node node_modules/prisma/build/index.js migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | 0 | Krahasim pa diferencë në fixture-n e rikthyer. |
| `pg_dump` dhe `pg_restore` në suitën e integrimit | 0, 0 | 11 krahasime të normalizuara pas rikthimit. |
| `Get-FileHash -Algorithm SHA256` me regjistrin historik | 0 | 20 nga 20 hash-e. |
| `npm.cmd run prepare:runtime -- <runtime>/artifact-live` | 0 | Artefakti i prodhimit dhe lockfile i runtime-it. |
| `npm.cmd --prefix <runtime>/artifact-live ci --omit=dev --offline --no-fund --loglevel=error` | 0 | Instalim vetëm për prodhim, me 0 gjetje të raportuara nga instalimi. |
| `node <runtime>/smoke.mjs` | 0 | Prova e startup-it, vetëm loopback, përfshirë nisjen me `node dist/main.js`. |
| `npm.cmd audit --json --registry=https://registry.npmjs.org` | 0 | 0 gjetje para dhe 0 pas. |
| `npm.cmd audit --omit=dev --json --registry=https://registry.npmjs.org` | 0 | 0 gjetje para dhe 0 pas. |
| `git diff --check` | 0 | Pa gabime whitespace. Git shfaqi njoftime LF/CRLF për `AGENTS.md` dhe hyrjen mobile. Kontrolli i veçantë verifikoi edhe skedarët e rinj të paketës. |
| `git status --short --branch` | 0 | Dega `feature/hospitalflow-one-architecture` me punën lokale ekzistuese dhe ndryshimet e P03.05. |

Suita përfundimtare dhe smoke përfunduan pa dështime të papritura. Daljet 1 dhe 2 të CLI-së sync brenda smoke ishin rezultatet e pritura për komandën e paautorizuar, eventin e vjetruar dhe profilin e bllokuar. Testi Workflow verifikoi që konflikti i versionit 409 ruan statusin e mëparshëm dhe kthen prapa idempotencën, auditin dhe outbox-in e transaksionit të dështuar. Të njëjtat argumente të autorizuara kthejnë të njëjtin rezultat pa ngjarje shtesë. Pas revokimit, i njëjti çelës nuk kthen rezultatin e mbajtur.

### Skedarët e paketës

| Veprimi | Skedarët |
| --- | --- |
| Krijuar, shërbimet dhe kontratat | `backend/src/modules/contextual-access/care-context.service.ts`, `communication-context.service.ts`, `contextual-access.module.ts`, `contextual-operation.service.ts`, `domain-projection.service.ts`, `resource-input.ts`, `workflow-context.service.ts` |
| Krijuar, SQLSTATE | `backend/src/modules/database/database-error.ts` |
| Krijuar, testet | `backend/src/modules/contextual-access/contextual-operation.service.spec.ts`, `backend/src/modules/contextual-access/resource-input.spec.ts`, `backend/test/contextual-access.e2e-spec.ts`, `backend/test/support/contextual-http.ts` |
| Modifikuar, backend | `backend/src/app.module.ts`, `backend/src/modules/hospital-context/hospital-context.service.ts`, `backend/src/modules/hospital-context/hospital-context-errors.ts` |
| Modifikuar, regresioni PostgreSQL | `backend/test/database/care.db-spec.ts`, `workflow.db-spec.ts`, `cleaning.db-spec.ts`, `laboratory.db-spec.ts`, `emergency.db-spec.ts`, `communication.db-spec.ts` në të njëjtën dosje |
| Krijuar, dokumentimi | `docs/architecture/contextual-authorization-rls.md` |
| Modifikuar, dokumentimi | `AGENTS.md` (§41), `docs/architecture/overview.md`, `docs/architecture/backend-database-contracts.md` |

## Raporti i verifikimit P03.05.01

**P03.05.01 dhe P03.05 e konsoliduar kanë status PASS në fushëveprimin lokal.** CTX-02 plotësohet nga kontrata vetjake e migrimit 21. Të gjitha kriteret CTX-01 deri CTX-18 janë verifikuar në mjediset sintetike të paketave. Numri i metodave kontekstuale NestJS mbetet 13.

### Rezultati i izolimit

Me migrimin 20, testimi si runtime vërtetoi dy lexime të ligjshme për subjektin me role PATIENT dhe DOCTOR. ID-të vinin nga lidhja vetjake dhe nga episodi i caktuar në Care. Projeksioni i kombinuar nuk dallonte bazën e secilit lexim. Me migrimin 21, adapteri i vetëqasjes ktheu vetëm UUID-në e pacientit të lidhur. I njëjti token dha 404 për vetëqasjen me UUID të pacientit profesional dhe 200 kur përdori rrugën profesionale të episodit. Furnizimi i ID-së së profilit të një pacienti tjetër dhe i një mënyre autorizimi nga klienti nuk ndryshoi operacionin. Pas revokimit të lidhjes, i njëjti token mori 404 në vetëqasje dhe 200 në leximin profesional. Në skenarin tjetër, përfundimi i caktimit Care mohoi leximin e episodit profesional dhe ruajti vetëqasjen.

Provës së revokimit pas guard-it iu shtuan pritjet e vëzhguara me `pg_blocking_pids`. Kur leximi mbajti kyçjen, revokimi priti commit-in. Kur revokimi mbajti kyçjen dhe komitoi, leximi u filtrua. Kur u kthye prapa, leximi rifitoi rezultatin e vlefshëm. Heqja e rolit ndërsa leximi priste u zbatua nga kontrolli përfundimtar i lejes. Snapshot-et e vjetra `REPEATABLE READ` dhe `SERIALIZABLE` dhanë `40001` dhe prova HTTP verifikoi 409 të sanitizuar. Provat konfirmuan identitetin të pastruar në të njëjtin PID pas përfundimit të transaksioneve dhe historikun pa efekte të paautorizuara.

### Databaza dhe regresioni

| Inventari | Migrimi 20 | Migrimi 21 |
| --- | ---: | ---: |
| Migrime të aplikuara | 20 | 21 |
| Skema | 17 | 17 |
| Tabela me RLS | 245 | 245 |
| Politika RLS | 261 | 261 |
| Role IAM | 23 | 23 |
| Leje | 338 | 338 |
| Hartëzime rol–leje | 776 | 776 |
| Foreign keys | 632 | 632 |
| Indekse | 845 | 845 |
| Funksione runtime | 407 | 408 |
| Funksione sync | 5 | 5 |
| Funksione worker | 9 | 9 |

Ndryshimi i vetëm i katalogut është rutina `hospitalflow_care.own_verified_patient_context(uuid, uuid)` dhe ACL-ja e saj. Migrimi `20261205100000_integrate_patient_self_access_context` ka SHA-256 `572c9b9591b859609a3174078c1179321672796537aa2843ecef08822378125d`. Përputhen 20 nga 20 checksum-et historike. Testi inkremental krahasoi të dhënat e pacientëve, të lidhjeve, episodeve, caktimeve Care dhe auditit para dhe pas migrimit. Testet krahasuan ACL-të dhe politikat e instaluara. Deploy nga zero, përsëritja dhe `prisma migrate diff --exit-code` kaluan. [Manifesti](database-operation-manifest.json) · [Regjistri i migrimeve](database-integration.md#regjistri-i-migrimit-p030501)

| Suita | Para | Shtuar | Kaluar | Dështuar | Kapërcyer | Skedarë |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Unit | 145 | 2 | 147 | 0 | 0 | 13 |
| HTTP E2E | 78 | 2 | 80 | 0 | 0 | 6 |
| Integrim PostgreSQL | 541 | 19 | 560 | 0 | 0 | 22 |
| **Gjithsej** | **764** | **23** | **787** | **0** | **0** | **41** |

Krahasimi i raporteve JSON përputhi të gjitha 764 rastet ekzistuese sipas skedarit, hierarkisë, titullit dhe shumëfishësisë. Prova fillestare e migrimit 20 kaloi 1 rast. Prova e përqendruar në Care, spital dhe emergjencë kaloi 104 raste në 4 skedarë. Gjenerimi i manifestit nga PostgreSQL kaloi 9 raste. Regresioni përfundimtar u ekzekutua pas ndryshimit të fundit të kodit dhe testeve.

### Komandat dhe kodet e daljes

Komandat e backend-it u nisën nga `backend/`, kontrolli mobil nga `mobile/` dhe ato Git nga rrënja e projektit. `<validation>` dhe `<runtime>` tregojnë dosjet e përkohshme të këtij ekzekutimi. Çdo databazë kishte portë dhe kredenciale të dedikuara në loopback.

| Komanda | Exit | Evidenca |
| --- | ---: | --- |
| `npm.cmd run build`, me `npm run prisma:generate` dhe `nest build` | 0 | Prisma Client 7.10.1 dhe build i backend-it. |
| `npm.cmd run prisma:validate` | 0 | Skema valide. |
| `npm.cmd run lint` | 0 | Oxlint me kontroll tipesh. |
| `.\node_modules\.bin\tsc.cmd --noEmit --incremental false` | 0 | TypeScript backend. |
| `.\node_modules\.bin\tsc.cmd --noEmit` nga `mobile/` | 0 | TypeScript mobile. |
| `node scripts/generate-permission-catalog.mjs --check` | 0 | 338 lejet e gjeneruara përputhen me katalogun. |
| `.\node_modules\.bin\vitest.cmd run --reporter=dot --reporter=json --outputFile <validation>/unit.json` | 0 | 147 unit. |
| `.\node_modules\.bin\vitest.cmd run --config ./vitest.config.e2e.ts --reporter=dot --reporter=json --outputFile <validation>/http.json` | 0 | 80 HTTP E2E. |
| `.\node_modules\.bin\vitest.cmd run --config ./vitest.config.db.ts --reporter=dot --reporter=json --outputFile <validation>/postgresql.json` | 0 | 560 PostgreSQL. Kohëzgjatja 490.88 s. |
| `node <validation>/compare-inventory.mjs` | 0 | 764 raste të ruajtura dhe 23 të shtuara. |
| `node node_modules/prisma/build/index.js migrate deploy`, përfshirë `--config` për fixture-t historike | 0 | Instalim nga zero, vendosje 20→21 dhe përsëritje. |
| `node node_modules/prisma/build/index.js migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | 0 | Pa diferencë të skemës. |
| `Get-FileHash -Algorithm SHA256` kundrejt regjistrit | 0 | Të 20 migrimet historike dhe migrimi 21. |
| `npm.cmd run prepare:runtime -- <runtime>/artifact-live` | 0 | Artefakt i izoluar. |
| `npm.cmd --prefix <runtime>/artifact-live ci --omit=dev --offline --no-fund --loglevel=error` | 0 | 131 paketa runtime. |
| `node <runtime>/smoke.mjs`, duke nisur `node dist/main.js` | 0 | Startup, migrimi 21, grantet e pritura, provider sintetik HTTPS, konteksti dhe readiness. |
| `npm.cmd audit --json --registry=https://registry.npmjs.org` | 0 | 0 gjetje para dhe 0 pas. |
| `npm.cmd audit --omit=dev --json --registry=https://registry.npmjs.org` | 0 | 0 gjetje para dhe 0 pas. |
| `git diff --check` | 0 | Pa gabime whitespace. Git raportoi normalizimin LF/CRLF për `AGENTS.md` dhe hyrjen ekzistuese mobile. |
| `git status --short --branch` | 0 | Dega `feature/hospitalflow-one-architecture` me punën lokale ekzistuese dhe ndryshimet e kësaj pakete. |

Artefakti verifikoi leximin e kontekstit spitalor dhe aftësive vetjake përmes autentikimit sintetik, me status 200. Rrugët e provës dhe rruga arbitrare e kontrolluar dhanë 404. Pas ndalimit të PostgreSQL, `/health/ready` dhe konteksti dhanë 503 ndërsa `/health` mbeti 200. Daljet negative të pritshme të CLI-së sync u verifikuan brenda provës, me kod përfundimtar 0. Kufizimi i migrimit 20 u korrigjua me rutinën e dedikuar dhe me eliminimin e leximit të kombinuar nga adapteri vetjak. Regresioni nuk pati dështime të papritura.

### Skedarët e ndryshuar

Paketa krijoi 3 skedarë dhe modifikoi 31 skedarë ekzistues.

| Veprimi | Skedarët |
| --- | --- |
| Krijuar migrimi | `backend/prisma/migrations/20261205100000_integrate_patient_self_access_context/migration.sql` |
| Krijuar testet | `backend/src/modules/contextual-access/care-context.service.spec.ts` dhe `backend/test/database/patient-self-access.db-spec.ts` |
| Modifikuar adapteri dhe provat HTTP | `backend/src/modules/contextual-access/care-context.service.ts`, `backend/test/contextual-access.e2e-spec.ts` dhe `backend/test/support/contextual-http.ts` |
| Modifikuar fixture dhe regresioni i databazës | Në `backend/test/database/`, `postgres-fixture.ts` dhe skedarët `*.db-spec.ts` të ambulance, appointment, authorization, care, cleaning, communication, coordination, database-integration, emergency, equipment, hospital, hospital-context, identity-sync, laboratory, nutrition, pharmacy, radiology, transport dhe workflow. |
| Modifikuar dokumentimi dhe inventari | `AGENTS.md` §42, `backend/prisma/migrations/README.md` dhe, në `docs/architecture/`, `contextual-authorization-rls.md`, `backend-database-contracts.md`, `database-operation-manifest.json`, `database-integration.md`, `patient-staff-foundation.md` dhe `overview.md`. |

P03.06 merr kontratën e verifikuar SQL, migrimin 21, adapterin Care dhe inventarin e principalëve. Provat përdorën vetëm PostgreSQL 18 të izoluar dhe një provider sintetik HTTPS. Verifikimi me identitet të jashtëm dhe përdorimi klinik mbeten për mjediset dhe paketat e miratuara përkatëse.
