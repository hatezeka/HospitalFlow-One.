# HospitalFlow One - Architecture V1

## Project identity
HospitalFlow One is a mobile-first hospital workflow application.
It is independent from HospitalFlow Enterprise.

## Technology
- Mobile: Expo, React Native, TypeScript, Expo Router
- Backend: NestJS
- Authentication: Supabase Auth
- Database: PostgreSQL hosted by Supabase
- ORM: Prisma, after version compatibility verification
- Authorization: server-side RBAC and contextual permissions
- Notifications: push and in-app notifications

## Main modules
1. Identity and access
2. Hospital organization
3. Patient assistance
4. Nursing coordination
5. Doctor coordination
6. Task management
7. Cleaning and hygiene
8. Ambulance and emergency coordination
9. Internal patient transport
10. Laboratory
11. Radiology
12. Pharmacy
13. Nutrition
14. Maintenance
15. Notifications and audit

## Core workflow
Request -> Validate -> Assign -> Accept -> Execute
-> Verify when required -> Complete -> Audit

## Architecture rules
- One mobile application with role-specific screens.
- One shared task engine for operational workflows.
- Clinical decisions require dedicated authorization.
- Sensitive operations must be validated on the server.
- Every important state transition must be auditable.
- Patient information follows least-privilege access.
- Urgent clinical communication must not rely on push alone.
- Existing cleaning functionality remains operational
  until its migration is tested.
- Database changes must use reviewed migrations.
- Never commit secrets or real patient data.
- All development occurs on feature branches.

## Initial implementation order
1. Architecture documentation
2. Backend foundation and health endpoint
3. Authentication verification
4. Roles and permissions
5. Shared task engine
6. Cleaning workflow
7. Patient-nurse-doctor workflow
8. Notifications and QR
9. Internal transport
10. Ambulance workflow
11. Additional hospital services


## Database foundation

Engineering Package 02.01 implements the first organization entity, the hospital.
See the [database foundation](database-foundation.md) for schema ownership,
migration history, access boundaries, and the future Supabase Auth contract.


## Identity and authorization

Engineering Package 02.02 adds the application identity, hospital-scoped grants,
and authorization event model. See the [identity and authorization foundation](identity-authorization.md)
for the synchronization contract, RLS, and tested tenant boundaries.


## Hospital organizational structure

Engineering Package 02.03 adds the physical and organizational hierarchies,
room assignments, hospital-scoped RLS, and organizational audit events.
See the [hospital organization architecture](hospital-organization.md).


## Patient and staff database foundation

Engineering Package 02.04 introduces the care registry, encounters,
contextual care teams and transactional patient placement.
See the [patient and staff foundation](patient-staff-foundation.md).


## Shared task and workflow foundation

Engineering Package 02.05 adds separate requests, tasks, assignments, graph
dependencies, verification, escalation and the transactional outbox.
See the [shared workflow architecture](shared-workflow.md).


## Doctor and nurse coordination

Engineering Package 02.06 connects patient assistance, medical review and
nursing follow-up in the shared workflow database. See the
[clinical coordination architecture](clinical-coordination.md) for the lifecycle,
authorization, migration and verification.


## Appointment scheduling

Engineering Package 02.07 adds provider eligibility, calendars and transactional
appointments. See the [appointment scheduling architecture](appointment-scheduling.md).


## Ambulance management

Engineering Package 02.08 adds fleet readiness, crew shifts, ambulance missions,
prehospital records and the sender side of handover.
See the [ambulance database architecture](ambulance-management.md) and the
[P02.09 emergency coordination contract](emergency-coordination-contract.md).


## Emergency Dispatch Connect and Emergency Team Connect

Engineering Package 02.09 links existing ambulance missions to dispatch cases
and receiving hospitals. It adds revocable destination-scoped sharing, resource
preparation, handover review, and atomic responsibility transfer. See the
[emergency coordination architecture](emergency-coordination.md) and
[EM, ETC, and AM traceability](emergency-coordination-traceability.md).


## Cleaning and hygiene

Engineering Package P02.10.01 extends the shared workflow with protected
cleaning requests, versioned checklists, independent verification, corrective
work, and deterministic schedule generation. See the
[cleaning and hygiene architecture](cleaning-and-hygiene.md) and the
[legacy compatibility and future integration contracts](cleaning-compatibility.md).


## Internal patient transport

Engineering Package P02.10.02 adds the internal transport lifecycle, scoped
staff assignments, exclusive equipment reservations, temporary return legs,
and authorized permanent transfers through Care. The
[transport architecture](internal-patient-transport.md) documents the data
model, migration evidence, access boundaries, and integration contracts.


## Equipment and maintenance

Engineering Package P02.10.03 adds canonical equipment identity, shared
exclusive reservations, technical restrictions, independently verified
maintenance and preventive schedules. See the
[equipment and maintenance architecture](equipment-and-maintenance.md) for
the transport migration, lifecycle, validation and future domain contracts.


## Laboratory coordination

Engineering Package P02.10.04 adds versioned laboratory catalogs, orders with
independent workflow items, specimen custody, canonical equipment reservations,
and immutable result verification, release, correction and acknowledgment. See the
[laboratory database architecture](laboratory-coordination.md) for the data
dictionary, authorization matrix, migration evidence and future integration contracts.


## Radiology and shared temporal equipment reservations

Engineering Package P02.10.05 adds radiology examination requests,
scheduling, preparation, transport linkage, execution and report versioning.
The canonical equipment gate now supports scheduled intervals for radiology
and planned maintenance while retaining actual occupancy until release.
See the [radiology architecture and validation report](radiology-coordination.md).


## Pharmacy coordination and inventory integrity

Engineering Package P02.10.06 adds a versioned product catalog, exact stock
units, batch and location controls, an authoritative inventory ledger, quantity
reservations, independently verified preparation and recorded custody. The
[pharmacy architecture and validation report](pharmacy-coordination.md) documents
the database contracts, contextual authorization, migration and test evidence.


## Nutrition services and dietary coordination

Engineering Package P02.10.07 adds contextual dietary authorization, food
allergy evidence, versioned meal composition and service capacity, and verified
portion custody through receipt. The [Nutrition Services architecture](nutrition-services.md)
documents the database contracts, validation and P02.11 event dependencies.


## P02.11 — Komunikimi, njoftimet dhe auditi

P02.11 lidh outbox-in autoritativ me politika spitalore të versionuara, inbox të mbrojtur, punë dorëzimi me qira dhe evidencë, komunikim kontekstual dhe audit të deleguar. Skema `hospitalflow_communication` përdor identitetin IAM, kontekstin Care dhe grant-et e Emergjencës. Kontratat SQL dhe provat udhëzojnë kufirin e integrimit për P02.12 dhe P15. [Arkitektura, fjalori i të dhënave dhe validimi](communication-notifications-audit.md).


## P02.12 — Integrimi përfundimtar i databazës

P02.12 shton verifikimin ndër-domenor, forcimin e revokimit IAM nën snapshot të fiksuar dhe handoff-in e kufizuar nga outbox-i te Communication. Katalogu i instaluar dhe provat e ciklit të pacientit, Emergjencës, punëve të njoftimit dhe rikthimit të izoluar përcaktojnë bazën e integrimit. [Raporti i P02.12](database-integration.md), [kontratat për backend-in](backend-database-contracts.md).


## P03.01 — Autentikimi dhe identiteti i verifikuar

NestJS verifikon token-in me Supabase Auth për projektin e konfiguruar dhe ruan një identitet të pandryshueshëm për kërkesën. Guard-i është global. Rruga rrënjë, health dhe readiness janë publike me metadata të shprehura. `/auth/me` ruan projeksionin e përdoruesit. Profili, anëtarësia dhe autorizimi në databazë ndiqen në paketat pasuese. [Kufiri i autentikimit, provat dhe kontratat e P03](authentication.md)


## P03.02 — Identiteti i aplikacionit dhe lifecycle-i i profilit

`/identity/profile` lidh subjektin e verifikuar me profilin vetjak aktiv përmes RLS ekzistuese. Krijimi i shprehur dhe çaktivizimi kalojnë nga procesi i brendshëm i sinkronizimit me komandë të nënshkruar dhe principal të veçantë. Evidenca e qëndrueshme sipas eventit, renditja përpara krijimit dhe diagnostikimi i veçantë i profilit të munguar ose të çaktivizuar kërkojnë kontrata të miratuara të databazës. [Arkitektura, provat dhe kufijtë](identity-synchronization.md)


## P03.02.01 — Eventet e qëndrueshme dhe lifecycle-i i profilit

Migrimi i 19-të regjistron komandat e besuara në IAM dhe ruan çaktivizimin e subjektit edhe përpara krijimit të profilit. Krijimi, përditësimi i emrit dhe çaktivizimi përdorin të njëjtin transaksion me historikun përkatës. Leximi vetjak dallon gjendjet e munguar, aktive dhe të çaktivizuar përmes një funksioni të kufizuar SQL. [Kontratat dhe pranimi i konsoliduar](identity-synchronization.md#p030201--integriteti-i-lifecycle-it-dhe-eventet-e-qëndrueshme)


## P03.03 — Konteksti spitalor dhe identiteti në transaksion

`/identity/hospitals` zbulon anëtarësitë e dukshme vetjake. Rrugët `/hospitals` kontrollojnë `X-Hospital-Id` pas autentikimit. Ekzekutuesi riverifikon spitalin dhe anëtarësinë në transaksionin që përdor principalin runtime dhe subjektin lokal. Në migrimin 19, RLS kërkonte edhe leje leximi për ta bërë anëtarësinë të dukshme. [Kontrata, gjurmueshmëria dhe provat](hospital-transaction-context.md)


## P03.03.01 — Anëtarësia vetjake dhe pranueshmëria e kontekstit

Migrimi 20 u mundëson profileve aktive të zbulojnë dhe të zgjedhin anëtarësinë e tyre aktive, përfshirë rastin pa rol spitalor. Funksioni i kufizuar IAM mban kyçjet deri në përfundim të transaksionit. Leja për operacionin dhe konteksti i burimit verifikohen nga portat ekzistuese SQL. P03.04 merr kontekstin e riverifikuar të këtij ekzekutuesi. [Kontrata dhe raporti](hospital-transaction-context.md)


## P03.04 — RBAC dhe kontrollet e lejeve

Guard-i i lejeve vlerëson deklaratën e metodës pasi autentikimi dhe konteksti spitalor verifikohen. Ekzekutuesi riverifikon grupet `ALL` dhe `ANY` përmes IAM në transaksionin e operacionit. `/hospitals/permissions` jep vetëm aftësitë vetjake për spitalin e zgjedhur. Kontrolli i burimeve mbetet te funksionet dhe RLS i domenit. [Kontrata, gjurmueshmëria dhe validimi](rbac-permission-guards.md)

## P03.05 — Autorizimi kontekstual dhe RLS

Adapterët e burimeve ripërdorin kontekstin e spitalit dhe lejet e P03.04 brenda transaksionit runtime. Leximet Care dhe Workflow kalojnë përmes RLS. Cleaning, Laboratory, Emergency dhe Communication përdorin porta të kufizuara SQL dhe projeksione të përcaktuara. START i Workflow përdor funksionin autoritativ me version dhe retry. P03.05 me migrimin 20 dokumentoi kufizimin fillestar të CTX-02. [Arkitektura, gjurmueshmëria dhe provat](contextual-authorization-rls.md)

## P03.05.01 — Vetëqasja e izoluar e pacientit

Migrimi 21 shton një vetëqasje të dedikuar sipas subjektit, profilit aktiv, anëtarësisë dhe lidhjes së verifikuar. Adapteri Care e zgjedh kontratën vetjake në kodin e serverit. Autorizimi profesional i episodit vazhdon përmes RLS dhe ekipit Care. [Arkitektura, matrica CTX dhe validimi](contextual-authorization-rls.md)

## P03.06 — Integrimi dhe validimi i sigurisë

P03.06 verifikon zinxhirin nga token-i deri te burimi i autorizuar, forcon readiness me kontrollin e principalit runtime dhe vendos `no-store` në kufirin e autentikimit. Inventari i nisjes dhe guard-i përdorin të njëjtin klasifikim për rrugët NestJS. Regresioni lokal mbulon revokimin, izolimin e pool-it, shkrimet atomike dhe artefaktin me provider sintetik HTTPS. [Validimi dhe kriteret e P03](security-integration-validation.md) · [Kontrata për P04–P15](backend-security-contracts.md)


## P04.01 — Arkitektura e API-së dhe validimi i kërkesave

P04.01 përcakton konventën `/api/v1/hospitals/<domeni>`, ruan adresat e tetë rrugëve ekzistuese dhe lidh skemat DTO me pipe-in global të NestJS. Guard-et e P03, konteksti në transaksion dhe operacionet autoritative SQL mbeten baza e autorizimit. Kontrolluesi sintetik i Workflow provon kufirin HTTP deri te rutina e databazës. [Arkitektura, kriteret dhe provat](api-architecture-validation.md)


## P04.02 — Gabimet, përgjigjet dhe faqosja e API-së

P04.02 shton kontratat e versionuara të gabimeve dhe të suksesit, korrelacionin e kërkesës dhe faqosjen me cursor të nënshkruar. Inbox-i i izoluar provon kufirin e SQL për rreshtat, renditjen dhe riverifikimin e autorizimit nga HTTP deri te PostgreSQL. Tetë kontratat ekzistuese HTTP ruhen. [Kontratat, kriteret dhe provat](api-response-pagination-contracts.md)


## P04.03 — Shërbimet transaksionale dhe idempotenca

P04.03 lidh `Idempotency-Key` me rutinat native të Workflow dhe rezervimit të pajisjes. Një scope aktiv përcjell klientin e autorizuar te hapat e përbërë. Riprovimi i kufizuar i `START` hap një transaksion të ri pas abortit teknik. Rezultati i pakonfirmuar ruan mundësinë e ripërdorimit të autorizuar të çelësit ekzistues. [Kontratat, kriteret dhe provat](transactional-domain-services.md)

## P04.04 — OpenAPI dhe validimi i konsoliduar i backend-it

Inventari i nisjes dhe metadata e DTO-ve prodhojnë OpenAPI 3.1.2 për tetë operacionet GET. Komponentët e dokumentuar mbulojnë sigurinë, gabimet, faqosjen dhe përgjigjet e versionuara. Validimi i P04 konsolidon kriteret API, RES, TX dhe DOC dhe lidh provat HTTP me PostgreSQL 18 të izoluar. [OpenAPI](openapi.json) · [Kontratat](openapi-contracts.md) · [Validimi P04](core-backend-validation.md) · [Udhëzuesi P05–P15](domain-api-implementation-guide.md)

## P05.01 — Kërkesat, detyrat dhe caktimet Workflow

P05.01 regjistron operacione Workflow nën `/api/v1/hospitals/workflow` dhe i dokumenton në OpenAPI. Kërkesat dhe detyrat përdorin rutinat SQL ekzistuese. Caktimet ruajnë ofertën, pranimin personal, refuzimin, ricaktimin dhe historikun nën RLS. [Kontratat, provat dhe dorëzimi për P05.02](workflow-api-requests-tasks-assignments.md) · [OpenAPI](openapi.json)

## P05.02 — Verifikimi, varësitë dhe eskalimet Workflow

P05.02 lidh verifikimin e pavarur, korrigjimin, shtimin e varësive dhe hapjen e zgjidhjen e eskalimeve me rutinat ekzistuese SQL. Radha e detyrave në pritje përdor RLS dhe faqosje UTC. Bashkë me P05.01 dhe operacionet bazë, OpenAPI përmban 33 operacione në 30 rrugë. Pranimi i konsoliduar është i pjesshëm për shkak të leximeve të detajeve dhe të historikut të bllokuara nga grantet SQL. [Kontratat dhe dorëzimi P06–P14](workflow-api-verifications-dependencies-escalations.md) · [Pranimi dhe provat P05](shared-workflow-backend-acceptance.md) · [OpenAPI](openapi.json)

## P05.02.01 — Leximet e autorizuara dhe pranimi i P05

Migrimi 22 shton tri rutina të kufizuara për historikun e verifikimeve, varësitë dhe eskalimet. Pesë rrugët GET përdorin scope-in aktual, projeksione të minimizuara dhe faqosje të nënshkruar në UTC. API-ja ka 38 operacione në 33 rrugë, me të 33 kontratat pararendëse të ruajtura. [Kontratat Workflow](workflow-api-verifications-dependencies-escalations.md) · [Pranimi i konsoliduar](shared-workflow-backend-acceptance.md) · [OpenAPI](openapi.json)

## P06 — Menaxhimi i pacientëve

API-ja shton 20 operacione të versionuara për regjistrin, vetëprofilin, episodet, vendndodhjet, ekipin Care dhe asistencën përmes Workflow. Vetëqasja përdor lidhjen e verifikuar të migrimit 21. Qasja profesionale përdor RLS dhe një caktim aktiv. Integrimi ruan 22 migrimet ekzistuese. Projeksionet klinike vetjake, përshkrimi dhe progresi i asistencës dhe përditësimi demografik kërkojnë kontratat shtesë të dokumentuara. [Kontrata dhe provat P06](patient-management-api.md) · [OpenAPI](openapi.json)

## P06.01 — Vetëshërbimi i pacientit

Migrimi 23 shton leximet e kufizuara për episodet e hapura, alokimin e përhershëm, ekipin aktiv dhe progresin e asistencës për pacientin e lidhur e të verifikuar. Tabela private e detajit ruan përshkrimin brenda të njëjtit transaksion Workflow. OpenAPI 3.1.2 ka 62 operacione në 53 rrugë. `description` është fushë opsionale e komandës ekzistuese të asistencës. Përditësimi demografik dhe qasja pas mbylljes mbeten vendime të qeverisjes. [Kontrata dhe matrica P06.01](patient-management-api.md#p0601--kontrata-aktuale) · [OpenAPI](openapi.json)

## P06.02 — Kontaktet dhe historiku administrativ

Migrimi 24 shton një tabelë Care private për telefonin dhe email-in e kontaktit të deklaruar nga pacienti. Kontaktet përdorin kontroll versioni dhe audit me emrat e fushave të ndryshuara. Projekcioni administrativ i episodeve përfshin gjendjet terminale me faqosje të lidhur me lidhjen aktive të pacientit. API-ja ka 65 operacione në 55 rrugë OpenAPI 3.1.2, përfshirë 27 operacione të pacientëve dhe episodeve. Rrugët e reja përdorin dy leje specifike të rolit `PATIENT`. [Kontrata P06.02](patient-management-api.md#p0602--kontaktet-dhe-historiku-administrativ) · [OpenAPI](openapi.json)

## P07 — Backend-i i infermierisë

P07 shton 11 operacione të versionuara për kontekstin infermieror, pacientët dhe episodet e caktuara, caktimet, përshkrimin privat të asistencës dhe koordinimin me mjekun. Leximet e migrimit 25 përdorin lidhjet aktuale Care, kualifikimin Workflow dhe role të dedikuara. Komandat përdorin ciklin autoritativ P02.06 dhe rutinat Workflow ekzistuese. OpenAPI 3.1.2 ka 76 operacione në 66 rrugë. [Kontrata dhe dorëzimi](nurse-management-api.md) · [OpenAPI](openapi.json)

## P08 — Backend-i i menaxhimit të mjekut

P08 shton kontekstin e mjekut, pacientët dhe episodet e caktuara, radhën e rishikimeve dhe historikun e autorizuar, pranimin dhe ekzekutimin e detyrës, përgjigjet e versionuara dhe sqarimet. Migrimi 26 lidh këto operacione me Care, Workflow dhe Clinical Coordination. API-ja ka 91 operacione në 80 rrugë. Konfirmimi i infermierit dhe ndjekja përdorin kontratat ekzistuese. [Kontrata dhe provat P08](doctor-management-api.md) · [OpenAPI](openapi.json)

P08 ka statusin **PASS** në fushëveprimin e autorizuar lokal. Të 20 kriteret inxhinierike u verifikuan me provat e ruajtura, të cilat dokumentojnë 1 109 teste të kaluara, 76 kontratat HTTP të P07 dhe 25 migrimet historike të ruajtura. Katalogu origjinal i kërkesave të produktit dhe miratimet klinike e institucionale mbeten të hapura. [Matrica e pranimit P08](doctor-management-api.md#matrica-e-pranimit-doc-mgt-01-deri-doc-mgt-20)

## P09 — Backend-i i menaxhimit të vizitave

P09 shton 26 operacione për katalogun dhe specializimet, kalendarin dhe revizionin, disponueshmërinë, rezervimin vetjak dhe të asistuar, check-in, konsultën dhe historikun. PostgreSQL vazhdon të vendosë mbi rezervimet, konfliktet, mbajtjet dhe lifecycle-in. API-ja ka 117 operacione në 104 rrugë. [Kontrata dhe provat P09](appointment-management-api.md) · [OpenAPI](openapi.json)

Migrimi 27 ekspozon gjashtë funksione të kufizuara për runtime. Vizita administrative ruan kufijtë e Care dhe koordinimit klinik. [Regjistri i migrimit P09](database-integration.md#regjistri-i-migrimit-p09)

P09 ka statusin **PASS** në fushëveprimin e autorizuar lokal. Regresioni përfundoi me 1 134 teste të kaluara dhe artefakti i kompiluar verifikoi të 26 operacionet e reja. Ruajtja e 91 kontratave HTTP dhe e 26 migrimeve të mëparshme u kontrollua ndaj inventarit P08. [Matrica e pranimit](appointment-management-api.md#matrica-e-pranimit-inxhinierik) · [Regjistri i validimit](appointment-management-api.md#regjistri-i-validimit)

## P10 — Backend-i i menaxhimit të pastrimit dhe higjienës

P10 shton 35 operacione për kërkesat e pacientit dhe personelit, prioritetin, caktimin, checklistën, ekzekutimin, inspektimin, korrigjimin dhe oraret. Hygiene dhe Shared Workflow vazhdojnë të zotërojnë gjendjen, historikun dhe vendimet. Inventari i API-së është 152 operacione në 134 rrugë. [Kontratat dhe provat P10](cleaning-management-api.md) · [OpenAPI](openapi.json)

Migrimi 28 shton 12 hyrje për runtime dhe dy ndihmëse private. P10 ruan ndarjen e dëshmisë së pastrimit nga okupimi Care, rezervimi i urgjencës dhe gatishmëria e pajisjeve ose ambulancës. [Regjistri i migrimit](database-integration.md#regjistri-i-migrimit-p10)

P10 ka statusin **PASS** në fushëveprimin e autorizuar lokal. Regresioni kaloi me 1 163 teste dhe artefakti verifikoi 35 operacione të reja. Ruhen 117 kontratat HTTP dhe 27 migrimet pararendëse. [Matrica P10](cleaning-management-api.md#matrica-e-pranimit-inxhinierik) · [Regjistri i validimit](cleaning-management-api.md#regjistri-i-validimit)

## P11.01 — Flota, ekuipazhet, turnet dhe misionet e ambulancës

P11.01 shton 35 operacione të autorizuara në API për regjistrimin dhe disponueshmërinë e flotës, personelin, ekuipazhet, turnet, listat e kontrollit, inspektimin, gatishmërinë dhe fazat e para të misionit. Inventari arrin 187 operacione në 162 rrugë. Rezervimi dhe kalimet ruhen nga kontratat native të Ambulance. [Inventari HTTP–SQL dhe matrica](ambulance-fleet-crew-mission-api.md) · [OpenAPI](openapi.json)

Migrimi 29 shton 12 projeksione të kufizuara, gjashtë hyrje komandash dhe katër funksione private. Ricaktimi ose anulimi i një misioni të lidhur ruan autoritetin e Emergency. Pastrimi i përfunduar ruan lifecycle-in e vet. GPS, transporti, kujdestaria, dorëzimi dhe rikuperimi vazhdojnë te P11.02. [Regjistri i migrimit](database-integration.md#regjistri-i-migrimit-p1101)

P11.01 ka statusin **PASS** në fushëveprimin lokal. Regresioni kaloi me 1 192 raste dhe artefakti i kompiluar verifikoi 35 operacione. Krahasimi ruajti 1 163 teste, 152 kontrata HTTP dhe 28 migrime nga P10. [Regjistri i validimit](ambulance-fleet-crew-mission-api.md#regjistri-i-validimit)

## P11.02 — GPS, transporti, dorëzimi dhe rikuperimi i ambulancës

API-ja shton 31 operacione për ekuipazhin, me lexime të autorizuara të pozicionit, evidencës dhe gjendjes operative. Inventari arrin 218 operacione në 190 rrugë. Kalimet e transportit, kujdestaria dhe rikuperimi përdorin Ambulance dhe kontratat ekzistuese Emergency. P12 mbulon API-në e Dispatch dhe P13 kontratat HTTP të ekipit pritës. [API-ja P11.02](ambulance-transport-handover-api.md) · [Pranimi P11](ambulance-backend-acceptance.md)

P11.02 dhe P11 i konsoliduar kanë statusin **PASS** në fushëveprimin lokal. Regresioni verifikoi 1 217 teste, ruajti 1 192 rastet ekzistuese, 187 kontratat HTTP dhe 29 migrimet historike. [Regjistri i validimit](ambulance-transport-handover-api.md#regjistri-i-validimit)


## P12 — Emergency Dispatch Connect

P12 shton 25 operacione të autorizuara për intake, vendndodhje dhe klasifikim njerëzor, radhën dhe historikun e rasteve, disponueshmërinë, alokimin e ambulancës, mesazhet e strukturuara dhe mbylljen e rastit. Granti ndërspitalor ndjek destinacionin e zgjedhur nga ekuipazhi në P11.02. GPS dhe ETA përdorin evidencën e misionit të lidhur. Kalimet e kujdestarisë dhe transferimit mbeten të pavarura. Inventari arrin 243 operacione në 210 shtigje OpenAPI. [API-ja P12](emergency-dispatch-api.md) · [OpenAPI](openapi.json)

P12 kaloi validimin lokal me 1 236 teste dhe 25 operacione të ushtruara nga artefakti runtime. U ruajtën të 1 217 testet e P11, 218 kontratat HTTP paraprake dhe 30 migrimet historike. [Regjistri i validimit](emergency-dispatch-api.md#regjistri-i-validimit)


## P13.01 — Emergency Team Connect

Spitali pritës merr radhën dhe kontekstin minimal të misionit nën grantin aktual. Ekipet i caktohen departamentit me konfirmime individuale. Dhoma rezervohen në mënyrë ekskluzive dhe kontrollohen kundrejt okupimit të Care. Përgatitja, specialistët, gatishmëria dhe regjistrimi i mbërritjes përdorin lifecycle-in ekzistues të Emergency Coordination. Inventari lokal arrin 275 operacione në 239 shtigje OpenAPI, me 32 operacione të shtuara. Dorëzimi klinik, pranimi dhe transferimi i përgjegjësisë mbeten në P13.02. [API-ja dhe kriteret P13.01](emergency-team-resource-readiness-api.md) · [OpenAPI](openapi.json)


## P13.02 — Pranimi i dorëzimit dhe transferimi

P13.02 shton shtatë operacione të radhës, evidencës, historikut, rishikimit dhe transferimit në `emergency-team`. Inventari lokal arrin 282 operacione në 245 shtigje OpenAPI. Ekuipazhi përdor sqarimin e versionuar të P11.02. Mjeku pritës i autorizuar pranon revizionin efektiv përmes kontratës atomike Emergency. Care mban identitetin dhe episodin lokal. P11 dhe P12 ruajnë përfundimin, mbylljen dhe rikuperimin si veprime të pavarura. [API-ja P13.02](emergency-handover-responsibility-transfer-api.md) · [Pranimi i konsoliduar P13](emergency-team-backend-acceptance.md)


## P14.01 — Transporti i brendshëm i pacientit

P14.01 mbulon kërkesat, planet, caktimet, marrjen, lëvizjen, dorëzimin dhe kthimin në `internal-transport`. P14.01.01 shton rezervimin ekskluziv të shtratit përpara lëvizjes së përhershme dhe serializon konfliktet me Care dhe Emergency. Care ruan vendosjen gjatë lëvizjes së përkohshme dhe e ndryshon në mënyrë atomike pas dorëzimit të përhershëm. Inventari arrin 311 operacione në 271 shtigje OpenAPI dhe 35 migrime. [Kontratat dhe gjurmueshmëria](internal-patient-transport-api.md) · [OpenAPI](openapi.json)


## INT-01 — Integrimi i kontratave për frontend-in

INT-01 shton qasjen e autorizuar te emri dhe zona IANA e spitalit dhe te departamentet e mbikëqyrësit të pastrimit. Kontrata e prioritetit përfshin tri lejet efektive që kontrollon PostgreSQL. Kërkimi i vizitave, siguria e rezervimit të shtratit të P14.01.01 dhe faqosja me kursor ripërdorin kontratat ekzistuese. [Integrimi dhe provat INT-01](shared-contract-integration-int-01.md)


## P14.02 — API-ja e pajisjeve dhe mirëmbajtjes

Moduli lexon regjistrin kanonik dhe zbaton rezervimet, kufizimet, riparimin, verifikimin e pavarur dhe rikthimin në shërbim përmes rutinave PostgreSQL. Pajisja ruan identitetin kur përdoret nga Transport dhe domenet e tjera. Orari parandalues gjeneron shfaqje me kërkesë të autorizuar dhe me datën lokale të spitalit. [Arkitektura, kontratat dhe dorëzimi Laboratory](equipment-maintenance-management-api.md)


## P14.03 — API-ja laboratorike

`LaboratoryManagementModule` përdor kontratat autoritative për porositë, kujdestarinë, rezervimin e pajisjeve dhe versionet e rezultateve. Rrugët ndodhen nën `/api/v1/hospitals/laboratory`. [Inventari dhe gjurmueshmëria](laboratory-management-api.md)


## P14.04 — API-ja e menaxhimit radiologjik

API-ja Radiology përdor katalogun dhe porositë native, orarin me zonën e spitalit, identitetin kanonik Equipment dhe kontratat Transport dhe Care. Ekzaminimi, kthimi, raporti, verifikimi dhe konfirmimi mbajnë evidencë të veçantë. Migrimi 40 shton projeksione të kufizuara dhe ruan kushtet ekzistuese të mbylljes. Pranimi lokal inxhinierik kaloi 20/20 kritere me 1,351 teste. [Kriteret dhe provat](radiology-management-api.md)

## P14.05 — API-ja e menaxhimit të farmacisë

Pharmacy përdor katalogun, sasitë decimale, rezervimin FEFO dhe ledger-in vendas. Përgatitja, verifikimi i pavarur, lëshimi, pranimi dhe kthimi regjistrohen me aktorë dhe evidencë të veçantë. Pranimi lokal inxhinierik kaloi 20/20 kritere me 1,359 teste. [Kontratat dhe kriteret](pharmacy-management-api.md)

## P14.06 — API-ja e menaxhimit të ushqyerjes

Nutrition përdor dietën e autorizuar, sensibilitetet, revizionet e menysë dhe kapacitetin vendas. Përgatitja, verifikimi, lëshimi, dorëzimi dhe pranimi regjistrohen veçmas. Pranimi lokal inxhinierik kaloi 20/20 kritere me 1,367 teste. [Kontratat P14.06](nutrition-management-api.md) · [Dorëzimi i konsoliduar P14](p14-hospital-services-handoff.md)

## P15 — Communication, njoftimet dhe Realtime

P15 lidh inbox-in personal, konfirmimin dhe preferencat me funksionet e autorizuara PostgreSQL. Worker-i konsumon ngjarjet e komituara dhe përdor kontratat vendase të dorëzimit. SSE sinjalizon ndryshime në inbox-in aktual të marrësit. Katalogu v1 përshkruan ngjarjet e routueshme, ngjarjet e auditit dhe burimet pa kontratë njoftimi. [API-ja P15](communication-notifications-api.md) · [Inventari i ngjarjeve](communication-event-coverage.md) · [Worker-i dhe kufijtë e ofruesit](notification-worker-runtime.md) · [Kontrata P16 dhe P17](realtime-integration-contracts.md)
