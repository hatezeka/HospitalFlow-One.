# Migrimet e backend-it

Prisma Migrate mban historikun e vetëm për skemën e administruar nga backend-i. Paketa 01 nuk përmban modele domeni ose migrime SQL. Tabela ekzistuese `kerkesat_pastrimit` mbetet në Supabase dhe jashtë këtij historiku.

Për ndryshimet e ardhshme, gjenero migrimin me `prisma migrate dev --create-only` në PostgreSQL të izoluar. Përfshi në të njëjtin `migration.sql` politikat RLS, kufizimet, indekset dhe çdo veçori PostgreSQL që kërkon SQL manual. Rishiko dhe testo migrimin nga fillimi në një databazë të boshatisur dhe në një kopje testuese me historikun paraprak. Verifiko RLS me role me privilegjet e aplikacionit. Pas aplikimit, ruaj skedarin e migrimit dhe bëj korrigjimet në migrime pasuese.

Përdor një lidhje direkte me rol migrimesh. Përdor rol me privilegje minimale për aplikacionin. Çdo aplikim në një mjedis të përbashkët kërkon autorizim për atë mjedis. Mos drejto komandat e migrimit të kësaj pakete në Supabase ekzistuese.


## P02.01 — migrimi i parë

Migrimi 20261130110000_create_hospital_foundation krijon skemën hospitalflow
dhe tabelën hospitals. Prisma CLI regjistron historikun në hospitalflow_meta.
Roli i migrimeve i zotëron të dyja skemat dhe përdor lidhje të dedikuar.
Verifiko migrimin me npm run test:db në PostgreSQL 18 të izoluar.
[Arkitektura dhe rolet](../../../docs/architecture/database-foundation.md).


## P02.02 — migrimi i identitetit

Migrimi 20261130120000_create_identity_authorization shton skemën hospitalflow_iam.
DBA përgatit login-et hospitalflow_runtime dhe hospitalflow_identity_sync me
CONNECT dhe pa anëtarësi në role të tjera, CREATE në databazë, pronësi ose
privilegje të ngritura. Migrimi verifikon kufijtë, cakton grantet e ngushta
dhe regjistron historikun në hospitalflow_meta me migrimin e parë.
`npm run test:db` mbulon instalimin nga zero dhe kalimin inkremental në PostgreSQL 18.
[Kontrata dhe matrica e sigurisë](../../../docs/architecture/identity-authorization.md).


## P02.03 — struktura organizative

Migrimi 20261130130000_create_hospital_organization shton hospitalflow_org
dhe zgjeron katalogun e lejeve në IAM. Përdor pronarin dhe rolin runtime
nga P02.02. Testet mbulojnë instalimin e pastër dhe përditësimin inkremental.
[Skema dhe autorizimi](../../../docs/architecture/hospital-organization.md).


## P02.04 — pacientët dhe personeli

Migrimi 20261130140000_create_patient_staff_foundation shton skemën
hospitalflow_care dhe dy çelësa kompozitë referencialë në IAM dhe Org.
Përdor rolet e dedikuara nga P02.02. Testet përdorin vetëm PostgreSQL 18 në loopback.
[Kontrata e databazës dhe testimit](../../../docs/architecture/patient-staff-foundation.md).


## P02.05 — workflow i përbashkët

Migrimi 20261130150000_create_shared_workflow shton hospitalflow_workflow
dhe zgjeron lejet në IAM. Historiku mbetet në hospitalflow_meta.
Përdor npm run test:db dhe PostgreSQL 18 në loopback për instalim dhe kalim inkremental.
[Kontrata e workflow-t](../../../docs/architecture/shared-workflow.md).


## P02.06 — koordinimi mjek–infermier

Migrimi `20261130160000_create_clinical_coordination` shton `hospitalflow_coordination`
dhe ripërdor ekipet e kujdesit, workflow-n, auditin dhe outbox-in. Përdor rolin e
dedikuar të migrimeve dhe `npm run test:db` në PostgreSQL 18 të izoluar.
[Kontrata e koordinimit dhe gjurmueshmëria](../../../docs/architecture/clinical-coordination.md).


## P02.07 — rezervimi i vizitave

Migrimi `20261130170000_create_appointment_scheduling` shton `hospitalflow_appointments`
dhe specializimet në `hospitalflow_care`. Kërkon modulin e besuar `btree_gist`, që
pronari e instalon në `hospitalflow_extensions` në databazën e izoluar.
Përdor `npm run test:db` për instalimin dhe verifikimin inkremental.
[Kontrata e planifikimit, autorizimit dhe testimit](../../../docs/architecture/appointment-scheduling.md).


## P02.08 — ambulanca dhe misionet

Migrimi `20261130180000_create_ambulance_foundation` shton `hospitalflow_ambulance`
dhe lidh misionet me IAM, Care, auditin, idempotencën dhe outbox-in ekzistues.
Përdor `npm run test:db` në PostgreSQL 18 të izoluar për instalim nga zero,
kalim nga P02.07 dhe përsëritje.
[Arkitektura, autorizimi dhe provat](../../../docs/architecture/ambulance-management.md).


## P02.09 — dispeçeria dhe ekipi pritës

Migrimi `20261201190000_create_emergency_coordination` shton skemën
`hospitalflow_emergency`, ndarjen e autorizuar sipas destinacionit dhe
dëshminë e transferimit për të mbyllur misionet e transportit P02.08.
`npm run test:db` verifikon instalimin nga zero dhe kalimin nga P02.08 në
PostgreSQL 18 të izoluar.
[Arkitektura dhe kontratat](../../../docs/architecture/emergency-coordination.md).


## P02.10.01 — pastrimi dhe higjiena

Migrimi `20261202100000_create_cleaning_and_hygiene` shton skemën
`hospitalflow_cleaning` dhe hyrje të autorizuara mbi workflow-n ekzistues.
`npm run test:db` verifikon instalimin nga zero dhe kalimin nga P02.09 në
PostgreSQL 18 të izoluar. Tabela historike e MVP-së mbetet pjesë e Supabase.
[Arkitektura dhe provat](../../../docs/architecture/cleaning-and-hygiene.md).


## P02.10.02 — transporti i brendshëm i pacientit

Migrimi `20261202110000_create_internal_patient_transport` shton
`hospitalflow_transport` dhe përdor kontratat ekzistuese të Care dhe
Workflow. `npm run test:db` verifikon vendosjen nga zero, kalimin nga
P02.10.01, integritetin e historikut dhe veprimet në PostgreSQL 18 në
loopback.
[Arkitektura, kontratat dhe provat](../../../docs/architecture/internal-patient-transport.md).


## P02.10.03 — pajisjet dhe mirëmbajtja

Migrimi `20261202120000_create_equipment_and_maintenance` shton skemën
`hospitalflow_equipment` dhe lidh referencat e rezervimet ekzistuese të
transportit me regjistrin kanonik. `npm run test:db` verifikon instalimin
nga zero, kalimin nga P02.10.02 dhe përsëritjen në PostgreSQL 18 në loopback.
[Arkitektura, mapimi dhe provat](../../../docs/architecture/equipment-and-maintenance.md).


## P02.10.04 — koordinimi laboratorik

Migrimi `20261202130000_create_laboratory_coordination` krijon skemën
`hospitalflow_laboratory` dhe shton qëllimin laboratorik në rezervimin
kanonik të pajisjeve. `npm run test:db` kontrollon instalimin nga zero,
kalimin nga P02.10.03, pavarësinë e domeneve dhe historikun në PostgreSQL 18
të izoluar. [Arkitektura dhe provat laboratorike](../../../docs/architecture/laboratory-coordination.md).


## P02.10.05 — radiologjia dhe rezervimet kohore të pajisjeve

Migrimi `20261202140000_create_radiology_and_temporal_reservations`
krijon `hospitalflow_radiology` dhe shton intervalet në rezervimin kanonik
të pajisjeve. Historiku i rezervimeve të menjëhershme ruan kohët e veta
dhe intervalet mbeten NULL. `npm run test:db` kontrollon vendosjen nga
zero, kalimin nga P02.10.04, përputhjen me Prisma dhe rezervimet konkurruese
në PostgreSQL 18 të izoluar. [Raporti i migrimit dhe i radiologjisë](../../../docs/architecture/radiology-coordination.md).


## P02.10.06 — farmacia dhe integriteti i inventarit

Migrimi `20261204110000_create_pharmacy_inventory` krijon skemën
`hospitalflow_pharmacy`, zgjerimin e kërkesës Workflow, sasitë e rezervuara
dhe regjistrin transaksional me historik të pandryshueshëm. `npm run test:db`
kontrollon vendosjen nga zero, kalimin nga P02.10.05, historikun e rezervimeve
kohore të pajisjeve, pavarësinë e domeneve dhe konkurrencën e stokut në
PostgreSQL 18 të izoluar. [Arkitektura, kontratat dhe provat](../../../docs/architecture/pharmacy-coordination.md).


## P02.10.07 — ushqyerja dhe koordinimi dietik

Migrimi `20261204120000_create_nutrition_services` krijon
`hospitalflow_nutrition`, autorizimin dhe ndjeshmëritë ushqimore, ofertat e
versionuara dhe regjistrin e porcioneve e kujdestarisë. `npm run test:db`
kontrollon vendosjen nga zero, kalimin nga P02.10.06, ruajtjen e historikut
dhe konkurencën e ndryshimeve klinike me dorëzimin në PostgreSQL 18 të izoluar.
[Arkitektura, kontratat dhe provat](../../../docs/architecture/nutrition-services.md).


## P02.11 — komunikimi, njoftimet dhe auditi

Migrimi i 17-të `20261204130000_create_communication_foundation` krijon skemën `hospitalflow_communication`. Ai përdor auditin dhe outbox-in ekzistues të Workflow dhe shton kufizime për politikën, marrësin, qiranë, evidencën, komunikimin dhe auditin e deleguar. Paraprovisiono principalin `hospitalflow_notification_worker` me privilegje minimale përpara `migrate deploy`. Fixture-a e integrimit krijon këtë rol vetëm në PostgreSQL 18 të përkohshëm në loopback.

`npm run test:db` kontrollon vendosjen nga zero, kalimin nga P02.10.07 me të dhëna historike, përsëritjen, checksum-et dhe modelin Prisma. [Arkitektura, kontratat dhe provat](../../../docs/architecture/communication-notifications-audit.md).


## P02.12 — integrimi dhe verifikimi i databazës

`20261204140000_integrate_database_foundation` shton korrigjimin e autorizimit IAM me snapshot të fiksuar, kontratën e leximit të kufizuar nga outbox-i dhe katër kontrata njoftimi për koordinimin klinik. Migrimi ruan modelin relacional të Prisma dhe përdor principalin ekzistues `hospitalflow_notification_worker`, të provisionuar nga administrimi i klasterit. Fixture-a lokale provisionon role sintetike dhe kontrollon 18 migrimet, 17 checksum-et historike, instalimin nga zero, kalimin e versionit, riekzekutimin dhe backup/restore. [Harta, provat dhe checksum-et](../../../docs/architecture/database-integration.md).


## P03.02.01 — lifecycle-i i qëndrueshëm i identitetit

`20261204190000_integrate_identity_lifecycle` shton regjistrin e eventeve dhe kontrollin e subjektit në IAM. Ai inicializon gjendjet nga profilet ekzistuese pa gjeneruar historik të ri për to. Funksionet historike të sync-it përdorin të njëjtën mbrojtje, ndërsa politika RLS e tabelës së profileve ruhet. SHA-256 `069f01d97d0fcbd8c1f3987c56331ca7a2f7a5aec258ff80a6460766783cfa83`. [Regjistri dhe evidenca](../../../docs/architecture/database-integration.md#regjistri-i-migrimit-p030201).


## P03.03.01 — anëtarësia vetjake spitalore

`20261205090000_integrate_own_hospital_membership_context` shton hyrjen `hospitalflow_iam.own_active_hospital_memberships(uuid)` me grant të kufizuar runtime. Provat përdorin PostgreSQL 18 të izoluar për vendosjen e pastër, kalimin nga migrimi 19 dhe përsëritjen. SHA-256 `567803fd609b1762412529193b04ba17ab26e7f8c0cc17047327b2a93010842e`. [Regjistri dhe evidenca](../../../docs/architecture/database-integration.md#regjistri-i-migrimit-p030301)


## P03.05.01 — Vetëqasja e pacientit

`20261205100000_integrate_patient_self_access_context` shton `hospitalflow_care.own_verified_patient_context(uuid, uuid)`. Pronari i migrimeve mban funksionin `SECURITY DEFINER` dhe `hospitalflow_runtime` merr vetëm `EXECUTE` për vetëqasjen. Mbrojtja Care nga RLS, lidhjet ekzistuese të pacientëve dhe 20 migrimet historike ruhen. SHA-256 `572c9b9591b859609a3174078c1179321672796537aa2843ecef08822378125d`. [Regjistri dhe provat](../../../docs/architecture/database-integration.md#regjistri-i-migrimit-p030501)

## P05.02.01 — Leximet e autorizuara Workflow

`20261205110000_integrate_workflow_authorized_read_contracts` i jep `hospitalflow_runtime` vetëm `EXECUTE` mbi `read_verifications`, `read_dependencies` dhe `read_escalations`. Rutinat e pronarit të migrimeve përdorin kontekstin e besuar, kyçjet IAM dhe RLS-në e burimit brenda kontratave SQL. SHA-256 `5409335e2ee2492b52dcaa4a21cc108785b9ef6c6c31c45bdf5c9061762bc20c`. [Regjistri dhe provat](../../../docs/architecture/database-integration.md#regjistri-i-migrimit-p050201)

## P06.01 — Vetëshërbimi dhe asistenca e pacientit

`20261205120000_integrate_patient_self_service_contracts` shton pesë funksione të kufizuara runtime dhe një tabelë private RLS të lidhur me kërkesën Workflow. Shkrimi i përshkrimit përdor kërkesën, idempotencën, auditin dhe outbox-in ekzistues. Tabela e detajit mbetet në pronësi të principalit të migrimit. Rutinat `SECURITY DEFINER` kanë `search_path` të fiksuar. SHA-256 `04110791a11024f13fc5f4d0cb9f6e0ed37bdcba055341e9319e88a21023a9ed`. [Regjistri dhe inventari](../../../docs/architecture/database-integration.md#regjistri-i-migrimit-p0601) · [Kontratat SQL](../../../docs/architecture/backend-database-contracts.md#p0601--rutinat-e-vetëshërbimit-dhe-asistencës)

## P06.02 — Kontaktet dhe historiku administrativ

`20261205130000_integrate_patient_contact_and_encounter_history` është migrimi 24. Ai shton `hospitalflow_care.patient_contacts`, katër rutina `SECURITY DEFINER` vetëm për runtime dhe dy leje të kufizuara te roli `PATIENT`. Vendosja ruan pacientët pa rekord kontakti dhe 23 migrimet historike. SHA-256 `11f588889b030107ab21a86a45f27be80411fcce211b11f7cd7b745bd7fc648e`. [Regjistri i migrimit dhe inventari](../../../docs/architecture/database-integration.md#regjistri-i-migrimit-p0602) · [Kontratat SQL](../../../docs/architecture/backend-database-contracts.md#p0602--kontaktet-dhe-historiku-administrativ)

## P07 — Kontratat e kufizuara të infermierisë

`20261205140000_integrate_nurse_management_contracts` shton pesë projeksione runtime me `EXECUTE` të kufizuar dhe një helper privat. Kontratat përdorin personelin aktual Care, lejet IAM dhe caktimet Workflow. SHA-256 `2850149b2f7fe425e06963523e5d611f87a5c76b697c95303e755474dd7f6857`. [Regjistri dhe inventari](../../../docs/architecture/database-integration.md#regjistri-i-migrimit-p07)

## P08 — Kontratat e kufizuara të mjekut

`20261206090000_integrate_doctor_management_contracts` shton tetë funksione runtime dhe katër funksione private për leximet e mjekut, veprimet e detyrës dhe mbrojtjen e përgjigjes efektive. Veprimet i delegohen rutinave ekzistuese të Clinical Coordination dhe Workflow. SHA-256 `8fb3733493db0b0879a9a305ce01d1e70f51ecbafddf988928d4f8ebd3fbaef7`. [Regjistri dhe inventari](../../../docs/architecture/database-integration.md#regjistri-i-migrimit-p08) · [API e mjekut](../../../docs/architecture/doctor-management-api.md)

## P09 — Kontratat e kufizuara të vizitave

`20261206094500_integrate_appointment_management_contracts` është migrimi 27. Shton pesë projeksione dhe një kontroll revizioni me `EXECUTE` vetëm për runtime. Vendosja ruan 26 migrimet e mëparshme dhe rezervimet ekzistuese. SHA-256 `9d7bb4351ecf0ecf016ed4e371b72410eb441c05d9adc2b63b5d6058a380545d`. [Regjistri dhe inventari](../../../docs/architecture/database-integration.md#regjistri-i-migrimit-p09) · [API-ja e vizitave](../../../docs/architecture/appointment-management-api.md)

## P10 — Kontratat e kufizuara të përdorimit të Hygiene

`20261206103000_integrate_cleaning_management_contracts` është migrimi 28. Ai shton një hyrje për krijimin nga episodi i autorizuar, 11 projeksione me `EXECUTE` të kufizuar dhe dy ndihmëse private. Vendosja ruan 27 migrimet historike dhe të dhënat e Hygiene, Care dhe Workflow. SHA-256 `f8b3625df660f0b2b15981bd2add7a5e99fbfcf9f20a44e5605c6abc1cadeab4`. [Regjistri dhe inventari](../../../docs/architecture/database-integration.md#regjistri-i-migrimit-p10) · [API-ja e pastrimit](../../../docs/architecture/cleaning-management-api.md)

## P11.01 — Kontratat e kufizuara të ambulancës

`20261206111500_integrate_ambulance_fleet_crew_mission_contracts` është migrimi 29. Ai shton 12 projeksione, gjashtë hyrje komandash me `EXECUTE` për runtime dhe katër funksione private. Rutinat përdorin lifecycle-in native të ambulancës dhe ruajnë kufijtë për misionet e lidhura me Emergency dhe rikuperimin. SHA-256 `f511b692413089a23ea7f90937a8390f4a81765a89cec675eba7406a15fe8f68`. [Regjistri dhe inventari](../../../docs/architecture/database-integration.md#regjistri-i-migrimit-p1101) · [API-ja e ambulancës](../../../docs/architecture/ambulance-fleet-crew-mission-api.md)

## P11.02 — Kontratat e kufizuara të transportit dhe dorëzimit

`20261206120000_integrate_ambulance_transport_handover_contracts` është migrimi 30. Ai lidh trajektoren, evidencën, dorëzimin dhe rikuperimin me kontratat native. Migrimi shton 12 hyrje me `EXECUTE` për runtime dhe katër funksione private. SHA-256 `a1eeb740b36c4e4d289991ef69ec804ed01cd12f6e45da24bb5245f8e2dc2be4`. [Regjistri dhe inventari](../../../docs/architecture/database-integration.md#regjistri-i-migrimit-p1102) · [API-ja P11.02](../../../docs/architecture/ambulance-transport-handover-api.md)


## P12 — Kontratat e Emergency Dispatch

`20261206130000_integrate_emergency_dispatch_contracts` është migrimi 31. Ai shton 11 kontrata të kufizuara runtime dhe dy funksione private, mbi tabelat dhe autorizimin ekzistues. SHA-256 `b101be3a04f8a1f6d966b78995ae1e33b02237dedbda8737a631c1aee5022cff`. [Regjistri dhe inventari](../../../docs/architecture/database-integration.md#regjistri-i-migrimit-p12) · [API-ja P12](../../../docs/architecture/emergency-dispatch-api.md)


## P13.01 — Kontratat e ekipit pritës dhe të gatishmërisë

`20261206140000_integrate_emergency_team_resource_readiness_contracts` është migrimi 32. Shton 11 hyrje runtime dhe pesë ndihmëse private mbi Emergency Coordination. Kontrolli i rezervimit përdor hartëzimin e dhomës dhe okupimin e Care, me zëvendësim atomik dhe audit/outbox vendas. SHA-256 `a8abb58077bf9fd4d016308ac1a38d7af49476969d3a7366dd98220cd9906402`. [Regjistri i databazës](../../../docs/architecture/database-integration.md#regjistri-i-migrimit-p1301) · [API-ja P13.01](../../../docs/architecture/emergency-team-resource-readiness-api.md)


## P13.02 — Kontratat e dorëzimit dhe përgjegjësisë

`20261206150000_integrate_emergency_handover_responsibility_transfer_contracts` është migrimi 33. Shton katër hyrje runtime për radhën pritëse, evidencën, revizionet dhe rishikimet dhe tri ndihmëse private. Pranimi dhe transferimi përdorin `accept_handover` ekzistues. SHA-256 `24d2a0d4c0edc785bebcbb10b1944700d5bccaca5a9acf363cba848cdca85de6`. [Regjistri dhe verifikimi](../../../docs/architecture/database-integration.md#regjistri-i-migrimit-p1302) · [API-ja P13.02](../../../docs/architecture/emergency-handover-responsibility-transfer-api.md)


## P14.01 — Projeksionet e kufizuara të transportit

`20261206160000_integrate_internal_patient_transport_contracts` është migrimi 34. Ai shton tetë lexime runtime për kërkesa, personel, destinacion, pajisje dhe historik, dhe katër funksione private për autorizimin, kufijtë e faqosjes dhe projeksionin. Përdor Care, Organization, Emergency, Hygiene, Equipment dhe Workflow përmes kontratave ekzistuese. SHA-256 `3f8c34ef022d0ca43fedac94604e9b6a613b42e819a05a23738860cf62e70236`. [Regjistri dhe verifikimi](../../../docs/architecture/database-integration.md#regjistri-i-migrimit-p1401) · [API-ja P14.01](../../../docs/architecture/internal-patient-transport-api.md)


## P14.01.01 — Rezervimi ekskluziv i shtratit Transport

`20261206170000_integrate_exclusive_transport_destination_reservations` është migrimi 35. Shton një regjistër rezervimesh të lidhura me planin, një tabelë kyçjeje për dhomën dhe dy funksione me `EXECUTE` të kufizuar. Gardat e Care dhe Emergency serializojnë pretendimet dhe ruajnë kufijtë e përgjegjësisë. SHA-256 `8b6bf3b7812a15559413190c45da96cf157a5d1544dccba9be2bf83f1bf04306`. [Cikli dhe provat](../../../docs/architecture/internal-patient-transport-api.md#p140101--rezervimi-ekskluziv-i-shtratit)


## INT-01 — Projektime të autorizuara dhe prioriteti i pastrimit

Migrimi 36 `20261206180000_integrate_shared_hospital_and_cleaning_context_contracts` shton dy projeksione vetëm për lexim dhe ruan kontrollin kontekstual të prioritetit edhe për rezultatet idempotente. SHA-256 `5a01345db97ed40e00c81c127316a7404a4f2e2057d8dcee4a80bd669954317f`. [Kontratat dhe evidenca](../../../docs/architecture/shared-contract-integration-int-01.md)


## P14.02 — Kontratat HTTP për pajisjet dhe mirëmbajtjen

Migrimi 37 `20261207100000_integrate_equipment_maintenance_management_contracts` shton shtatë projeksione me `EXECUTE` të kufizuar. Për një slot mirëmbajtjeje të planifikuar, inspektimi respekton caktimin e pranuar dhe ruan identitetin historik të planifikuesit. SHA-256 `323dda28e4d9c16a816f1cb5148c25c8867d4067cc8679684015800cba004e57`. [Kontratat dhe provat](../../../docs/architecture/equipment-maintenance-management-api.md)


## P14.03 — Kontratat e Laboratory me runtime të kufizuar

Migrimi 38 `20261207130000_integrate_laboratory_management_contracts` shton tetë projeksione të faqosura dhe kontrollin e kujdestarisë para anulimit të artikullit nga API. SHA-256 `e4cc90ca1799d5c0cdcb212fead5921a58e3310ec50d5c148d0a33b6b16369d0`. [Kontratat dhe validimi](../../../docs/architecture/laboratory-management-api.md)


## P14.03.02 — Konfirmimi i rezultatit efektiv

Migrimi 39 `20261207160000_enforce_laboratory_effective_result_acknowledgement` ruan deklaratën e zbatueshmërisë dhe origjinën në publikimin Laboratory, kontrollon konfirmimet në transaksionin e mbylljes dhe ruan politikën gjatë korrigjimit. SHA-256 `c59a266540c430beb03a79630253beeb50280e0640d97413d8e34357a31e90c0`. [Kontratat dhe evidenca](../../../docs/architecture/laboratory-management-api.md#p140302--politika-eksplicite-për-konfirmimin-e-publikimit-efektiv)


## P14.04 — Kontratat API Radiology me runtime të kufizuar

Migrimi 40 `20261207200000_integrate_radiology_management_contracts` shton dhjetë projeksione të autorizuara dhe një kontroll privat të faqes. Komandat native, skema Prisma, RLS dhe ndarja e principalëve ruhen. SHA-256 `8276faa35ffd7958b1e7ab1ea067cec0f05a167aa133e2d44658a01e1fd8a202`. [Kontratat dhe validimi](../../../docs/architecture/radiology-management-api.md)

## Migrimi 41 — kontratat Pharmacy

`20261207230000_integrate_pharmacy_management_contracts` jep katër projeksione të kufizuara për runtime. SHA-256 `2b93daf9fe5b4e7bee466006c9d6b0e05f042ff7e4a18a9dd7797a454ec107f4`. [Evidenca e migrimit](../../../docs/architecture/pharmacy-management-api.md#migrimi-dhe-inventari)

## Migrimi 42 — kontratat Nutrition

`20261208010000_integrate_nutrition_management_contracts` shton pesë projeksione të kufizuara për runtime. SHA-256 `7146e195fa9a03f8c850de96b0179dbfbfcc9b4b8ffd51c8258df62d9cd07e65`. [Evidenca e migrimit](../../../docs/architecture/nutrition-management-api.md#migrimi-dhe-inventari)
