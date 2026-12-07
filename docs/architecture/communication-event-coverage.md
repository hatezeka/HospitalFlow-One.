# P15-B — Prodhuesit dhe rrugëzimi i ngjarjeve

## Kontrata e përbashkët

Prodhuesi shkruan ngjarjen dhe outbox-in v1 në të njëjtin transaksion me veprimin e domenit. ID-ja e outbox-it është ID-ja e ngjarjes. Worker-i i spitalit thërret `materialize_event` me ngjarjen e komituar. `event_shape` verifikon identitetin e kërkesës dhe burimit kur janë pjesë e strategjisë. `candidate_targets` zgjedh kandidatë nga marrëdhëniet vendase. `target_allowed` verifikon marrëdhënien e saktë dhe lejet efektive. `recipient_allowed` riverifikon kontekstin për çdo lexim, tranzicion dhe dërgim të jashtëm.

Deduplikimi përdor `event_resolutions.event_id`, një njoftim për ngjarjen, `(notification_id,membership_id)` për marrësin dhe `(recipient_id,channel)` për job-in. Një riprovë kthen rezolutën ekzistuese. Çdo vlerësim ruan audit dhe rezultatin për materializimin. Rezolutat përfshijnë `UNSUPPORTED`, `NO_POLICY`, `INVALID_CONTEXT`, `NO_RECIPIENT`, `SUPPRESSED` dhe `MATERIALIZED`. Një rollback i shkrimit burimor heq dhe ngjarjen e dorëzueshme.

## Katalogu i rrugëzimit

Të 15 kontratat e regjistruara kanë versionin 1. Të gjitha strategjitë e lexueshme kërkojnë `notification.inbox.read` te marrësi. Bashkimi me kontekst plotëson lejen e inbox-it. Përmbajtja e inbox-it përbëhet nga modele fikse dhe referencat e mbrojtura të burimit. Kanali sintetik PUSH merr tekst të përgjithshëm. Për politikën e lejuar që kërkon konfirmim, `notification.acknowledge` kontrollon zotërimin dhe regjistron vetëm detyrimin Communication. Kjo zbatohet në kolonën e konfirmimit për të gjithë rreshtat routable.

| Event v1 | Prodhuesi SQL, burimi dhe spitali | Marrësi dhe kategoria | Përmbajtja dhe konfirmimi |
| --- | --- | --- | --- |
| `task_assignments.created` | `workflow.assign_task` dhe trigger-i `workflow.record_change`. Caktim dhe kërkesë operacionale në të njëjtin spital. | `WORKFLOW_ASSIGNEE`, WORKFLOW. Staf i caktuar, caktim i hapur dhe `eligible_staff`, përfshirë skopet e departamentit dhe lejet e detyrës. | Tekst operativ i modelit dhe ID caktimi. Pranimi i detyrës përdor Workflow. Caktimet e Cleaning dhe Equipment mund të kualifikohen këtu përmes të njëjtit caktim kanonik. |
| `service_requests.created` | `workflow.create_request` dhe shkruesi i asistencës së pacientit me `workflow.record_change`. Burimi është kërkesa `PATIENT_ASSISTANCE`. | `LINKED_PATIENT`, WORKFLOW. Origjinuesi i kërkesës, lidhja aktive, identiteti i verifikuar i pacientit dhe episod i vlefshëm. | Referencë e kërkesës personale. Gjendja e kërkesës përdor Workflow. |
| `coordination.nursing.assigned` | Trigger-i `coordination.record_nursing_offer` pas ofertës Workflow për asistencë të pacientit. Burimi është caktimi. | `WORKFLOW_ASSIGNEE`, CLINICAL. Infermier i caktuar, Care aktiv dhe `workflow.task.execute`. | Referencë të caktimit. Konfirmimi nuk pranon ofertën e Workflow. Politikë vetëm IN_APP. |
| `coordination.review.created` | `coordination.escalate_to_doctor`. Burimi është review i lidhur me kërkesën dhe detyrën e mjekut. | `WORKFLOW_ASSIGNEE`, CLINICAL. Mjek i caktuar me marrëdhënie aktive Care dhe `doctor.review.accept`. | Referencë e review-t. Pranimi i review-t mbetet veprim vendas. Politikë vetëm IN_APP. |
| `coordination.response.submitted` | `coordination.submit_response`. Përgjigjja e parë dhe detyra e infermierit për kërkesën në spital. | `WORKFLOW_ASSIGNEE`, CLINICAL. Përgjigje ende aktuale, caktim i pranuar dhe Care me `nursing.response.acknowledge`. | Referencë e përgjigjes. Konfirmimi klinik kërkon komandën e përgjigjes. Politikë vetëm IN_APP. |
| `coordination.response.amended` | `coordination.submit_response`. Versioni pasues i përgjigjes për të njëjtën marrëdhënie. | I njëjti kufi Care dhe caktim i pranuar për versionin aktual. CLINICAL. | Referencë e versionit. Konfirmimi i përgjigjes vazhdon në domen. Politikë vetëm IN_APP. |
| `laboratory.result.released` | `laboratory.release_result_with_acknowledgement`, edhe përmes `release_result`. ID e release-it dhe versioni i saktë për porosinë e spitalit. | `LAB_RELEASE`, CLINICAL. Caktim Care me `laboratory.result.read.released`. | Model, release dhe version. Vlerat laboratorike dhe konfirmimi klinik trajtohen në Laboratory. |
| `laboratory.result.important_notice` | I njëjti transaksion release-i kur deklarohet `important` nga përdoruesi i autorizuar. | I njëjti caktim Care dhe leje e rezultatit. CLINICAL. | Detyrimi Communication i politikës. Konfirmimi i detyrueshëm klinik mbetet i lidhur me release-in efektiv. |
| `radiology.report.released` | `radiology.release_report`. ID e release-it dhe versioni i raportit në spitalin e porosisë. | `RADIOLOGY_RELEASE`, CLINICAL. Caktim Care me `radiology.report.read.released`. | Model, release dhe version. Raporti dhe konfirmimi klinik lexohen në Radiology. |
| `radiology.report.important_notice` | I njëjti `release_report` me deklarim njerëzor `important`. | I njëjti caktim Care dhe leje e raportit. CLINICAL. | Detyrimi i njoftimit. Konfirmimi klinik i Radiology mbetet i ndarë. |
| `nutrition.request.context_changed` | `nutrition.change_context` nën transaksionin e ndryshimit të kontekstit, për çdo kërkesë Nutrition të hapur. | `CARE_TEAM`, CLINICAL. Caktim aktiv i episodit me `nutrition.request.read`. | Referencë e kërkesës. Kufizimet, alergjitë dhe pranimi i vaktit trajtohen në Nutrition. |
| `emergency.communication.recorded` | `emergency.send_message`. Mesazhi `RECEIVING` i rastit dhe misionit aktual. Burimi është spitali dërgues. | `EMERGENCY_RECEIVER`, EMERGENCY. Grant i vlefshëm ndërspitalor, destinacion aktual, anëtar i konfirmuar i ekipit të rastit, departament aktiv dhe `emergency.communication`. | Projeksion minimal i marrësit në spitalin pritës. Asnjë job i jashtëm ndërspitalor. Konfirmimi i dorëzimit ose transferimit mbetet vendas. |
| `emergency.communication.available` | `emergency.send_message`, evidenca e spitalit pritës për të njëjtin mesazh. | `AUDIT_ONLY`, EMERGENCY. | Pa marrës Communication. |
| `emergency.incoming.offered` | `emergency.offer_incoming`, ID e rastit pritës sipas transaksionit të ofertës. | `AUDIT_ONLY`, EMERGENCY. | Pa marrës Communication. Pranimi i rastit është veprim autoritativ i Emergency. |
| `pharmacy.inventory.batch_restricted` | `pharmacy.restrict_batch`, ID e kufizimit të lotit në spitalin e stokut. | `AUDIT_ONLY`, CLINICAL. | Pa marrës Communication. Stoku, karantina dhe çlirimi përdorin Pharmacy. |

## Domenet dhe kufijtë e mbulimit

- **Patient dhe Care.** `care.record_event` shkruan në `care_events` për pacientë, lidhje llogarie, episode, pozicione, personel dhe caktime. Këto shërbejnë për auditin Care. `service_requests.created` përdoret vetëm për asistencën me lidhjen e autorizuar.
- **Nurse dhe Doctor.** Katër kontratat `coordination.*` të tabelës kanë rrugëzim specifik. Sqarimi, konfirmimi i përgjigjes dhe përfundimi i review-t kanë histori vendase. Nuk ka strategji të regjistruar për ngjarjet e tjera të koordinimit.
- **Shared Workflow.** Trigger-i `record_change` shkruan shprehjen `TG_TABLE_NAME || '.' || suffix` për kërkesa, detyra, caktime, varësi, verifikime dhe eskalime. `created`, statusi, `priority_changed` dhe `resolved` prodhojnë outbox sipas degës aktuale. `revision_changed` mbetet vetëm në audit. `tasks.created` dhe ngjarjet e tjera pa kontratë nuk krijojnë marrës.
- **Appointment.** `appointments.event` shkruan audit dhe përdor parametrin `publish` për outbox, përfshirë ngjarjet `appointment.booking.created`, `appointment.booking.rescheduled` dhe `appointment.booking.replacement` të rezervimit dhe riplanifikimit. Katalogu P15 nuk përcakton marrës apo afat kujtese për këto.
- **Cleaning.** `cleaning.event` shënon `cleaning.request.created` dhe eventet vendase të checklistave, verifikimit dhe orareve. Caktimi operativ mbulohet vetëm kur krijohet vërtet `task_assignments.created` dhe marrësi kalon autorizimin Workflow.
- **Ambulance.** `ambulance.event` shton outbox kur prodhuesi ka `mission_key`. `ambulance.mission.assigned`, `ambulance.destination.selected` dhe `ambulance.handover.submitted` janë prodhime vendase të misionit. Kalimi në Emergency përdor kontratën e posaçme të mesazhit pritës.
- **Emergency Dispatch dhe Team.** Evidenca e dispeçerisë, gatishmërisë, ekipit dhe transferimit mbetet në `emergency.event`. Për shembull `emergency.team.assigned`, `emergency.readiness.confirmed` dhe `emergency.responsibility.transferred` nuk kanë strategji Communication të regjistruar. Tri format e katalogut paraqiten më lart.
- **Internal Transport.** `transport.event` shkruan p.sh. `transport.request.rescheduled` dhe `transport.task.assigned` me kërkesën dhe rishikimin e planit përkatës. Klinika dhe kujdestaria kualifikohen vetëm në API-në e Transport. Strategjia operative Workflow refuzon një caktim me pacient.
- **Equipment dhe Maintenance.** `equipment.event` shkruan `equipment.defect.reported`, `equipment.reservation.planned` dhe `equipment.service.restored`. Caktimet operative kanë vetëm mundësinë e përbashkët Workflow të përshkruar më lart. Incidentet e rezervimit ruajnë evidencën e pajisjes.
- **Laboratory, Radiology, Pharmacy dhe Nutrition.** Release-et dhe ndryshimi Nutrition kalojnë vetëm për rreshtat e katalogut. Marrja e mostrës, terminet, pranimi i barnave dhe i vaktit ruajnë evidencën vendase. Pharmacy ka një kontratë të shprehur audit-only. Ngjarjet e tjera përpunohen si `UNSUPPORTED` kur kanë outbox.

[Workflow](../../backend/prisma/migrations/20261130150000_create_shared_workflow/migration.sql) · [Katalogu dhe kriteret e materializimit P02.11](../../backend/prisma/migrations/20261204130000_create_communication_foundation/migration.sql) · [Rregullat aktuale të Care dhe Emergency P02.12](../../backend/prisma/migrations/20261204140000_integrate_database_foundation/migration.sql) · [Provat për skenarët e domeneve](communication-notifications-api.md)

## Indeksi i prodhuesve SQL

Më poshtë janë 273 thirrje të rutinave të ngjarjeve në funksionet e instaluara. Indeksi ndjek përkufizimin e fundit të çdo nënshkrimi SQL. Dega dinamike ruan shprehjen burimore kur lloji varet nga rezultati i komandës. Vetëm 15 llojet e katalogut të mësipërm kanë kontratë Communication. Prodhuesit me trigger në Workflow dhe Care përshkruhen te kufijtë e mbulimit.

### ambulance

| Komanda SQL | Event-i ose shprehja vendase | Rruga | Burimi |
| --- | --- | --- | --- |
| `hospitalflow_ambulance.activate_shift` | `ambulance.shift.opened` | Vetëm audit | [SQL](../../backend/prisma/migrations/20261130180000_create_ambulance_foundation/migration.sql#L885) |
| `hospitalflow_ambulance.change_status` | `ambulance. + 'mission.'\|\|lower(desired::text)` | Outbox me mision · pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L2255) |
| `hospitalflow_ambulance.change_vehicle` | `ambulance.vehicle.availability` | Vetëm audit | [SQL](../../backend/prisma/migrations/20261130180000_create_ambulance_foundation/migration.sql#L576) |
| `hospitalflow_ambulance.complete_shift` | `ambulance.shift.closed` | Vetëm audit | [SQL](../../backend/prisma/migrations/20261130180000_create_ambulance_foundation/migration.sql#L908) |
| `hospitalflow_ambulance.confirm_readiness` | `ambulance.vehicle.readiness_confirmed` | Vetëm audit | [SQL](../../backend/prisma/migrations/20261130180000_create_ambulance_foundation/migration.sql#L966) |
| `hospitalflow_ambulance.create_capability` | `ambulance.fleet.capability_created` | Vetëm audit | [SQL](../../backend/prisma/migrations/20261130180000_create_ambulance_foundation/migration.sql#L710) |
| `hospitalflow_ambulance.create_fleet_type` | `ambulance.fleet.type_created` | Vetëm audit | [SQL](../../backend/prisma/migrations/20261130180000_create_ambulance_foundation/migration.sql#L696) |
| `hospitalflow_ambulance.create_requirement` | `ambulance.equipment.requirement_created` | Vetëm audit | [SQL](../../backend/prisma/migrations/20261130180000_create_ambulance_foundation/migration.sql#L744) |
| `hospitalflow_ambulance.map_capability` | `ambulance.fleet.capability_mapped` | Vetëm audit | [SQL](../../backend/prisma/migrations/20261130180000_create_ambulance_foundation/migration.sql#L727) |
| `hospitalflow_ambulance.prepare_handover` | `ambulance.handover.prepared` | Vetëm audit | [SQL](../../backend/prisma/migrations/20261130180000_create_ambulance_foundation/migration.sql#L1435) |
| `hospitalflow_ambulance.record_care` | `ambulance.care.recorded` | Vetëm audit | [SQL](../../backend/prisma/migrations/20261130180000_create_ambulance_foundation/migration.sql#L1240) |
| `hospitalflow_ambulance.record_inspection` | `ambulance.equipment.inspected` | Vetëm audit | [SQL](../../backend/prisma/migrations/20261130180000_create_ambulance_foundation/migration.sql#L943) |
| `hospitalflow_ambulance.record_scene` | `ambulance.scene.recorded` | Vetëm audit | [SQL](../../backend/prisma/migrations/20261130180000_create_ambulance_foundation/migration.sql#L1176) |
| `hospitalflow_ambulance.register_crew` | `ambulance.crew.registered` | Vetëm audit | [SQL](../../backend/prisma/migrations/20261130180000_create_ambulance_foundation/migration.sql#L775) |
| `hospitalflow_ambulance.register_encounter` | `ambulance.encounter.registered` | Vetëm audit | [SQL](../../backend/prisma/migrations/20261130180000_create_ambulance_foundation/migration.sql#L1206) |
| `hospitalflow_ambulance.register_vehicle` | `ambulance.fleet.vehicle_registered` | Vetëm audit | [SQL](../../backend/prisma/migrations/20261130180000_create_ambulance_foundation/migration.sql#L761) |
| `hospitalflow_ambulance.release_assignment` | `ambulance.assignment.ended` | Vetëm audit | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L2316) |
| `hospitalflow_ambulance.request_support` | `ambulance.support.requested` | Outbox me mision · pa kontratë | [SQL](../../backend/prisma/migrations/20261130180000_create_ambulance_foundation/migration.sql#L1386) |
| `hospitalflow_ambulance.reserve_shift` | `ambulance.mission.assigned` | Outbox me mision · pa kontratë | [SQL](../../backend/prisma/migrations/20261130180000_create_ambulance_foundation/migration.sql#L1014) |
| `hospitalflow_ambulance.retire_catalog` | `ambulance.catalog.retired` | Vetëm audit | [SQL](../../backend/prisma/migrations/20261130180000_create_ambulance_foundation/migration.sql#L806) |
| `hospitalflow_ambulance.retire_vehicle` | `ambulance.fleet.vehicle_retired` | Vetëm audit | [SQL](../../backend/prisma/migrations/20261130180000_create_ambulance_foundation/migration.sql#L827) |
| `hospitalflow_ambulance.set_crew_member` | `ambulance.crew.membership` | Vetëm audit | [SQL](../../backend/prisma/migrations/20261130180000_create_ambulance_foundation/migration.sql#L857) |
| `hospitalflow_ambulance.set_destination` | `ambulance.destination.selected` | Outbox me mision · pa kontratë | [SQL](../../backend/prisma/migrations/20261130180000_create_ambulance_foundation/migration.sql#L1265) |
| `hospitalflow_ambulance.set_eta` | `ambulance.transport.eta_updated` | Outbox me mision · pa kontratë | [SQL](../../backend/prisma/migrations/20261130180000_create_ambulance_foundation/migration.sql#L1313) |
| `hospitalflow_ambulance.submit_handover` | `ambulance.handover.submitted` | Outbox me mision · pa kontratë | [SQL](../../backend/prisma/migrations/20261130180000_create_ambulance_foundation/migration.sql#L1459) |
| `hospitalflow_ambulance.submit_prearrival` | `ambulance. + 'transport.'\|\|lower(kind_value::text)` | Outbox me mision · pa kontratë | [SQL](../../backend/prisma/migrations/20261130180000_create_ambulance_foundation/migration.sql#L1364) |
| `hospitalflow_ambulance.withdraw_support` | `ambulance.support.withdrawn` | Outbox me mision · pa kontratë | [SQL](../../backend/prisma/migrations/20261130180000_create_ambulance_foundation/migration.sql#L1410) |

### appointments

| Komanda SQL | Event-i ose shprehja vendase | Rruga | Burimi |
| --- | --- | --- | --- |
| `hospitalflow_appointments.book` | `appointment.booking.created` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261130170000_create_appointment_scheduling/migration.sql#L951) |
| `hospitalflow_appointments.create_exception` | `appointment.exception.created` | Vetëm audit | [SQL](../../backend/prisma/migrations/20261130170000_create_appointment_scheduling/migration.sql#L737) |
| `hospitalflow_appointments.create_schedule` | `appointment.schedule.created` | Vetëm audit | [SQL](../../backend/prisma/migrations/20261130170000_create_appointment_scheduling/migration.sql#L661) |
| `hospitalflow_appointments.join_waiting` | `appointment.waiting.joined` | Vetëm audit | [SQL](../../backend/prisma/migrations/20261130170000_create_appointment_scheduling/migration.sql#L1117) |
| `hospitalflow_appointments.reschedule` | `appointment.booking.replacement` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261130170000_create_appointment_scheduling/migration.sql#L1080) |
| `hospitalflow_appointments.reschedule` | `appointment.booking.rescheduled` | Vetëm audit | [SQL](../../backend/prisma/migrations/20261130170000_create_appointment_scheduling/migration.sql#L1078) |
| `hospitalflow_appointments.reserve` | `appointment.booking.expired` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261130170000_create_appointment_scheduling/migration.sql#L919) |
| `hospitalflow_appointments.retire_exception` | `appointment.exception.retired` | Vetëm audit | [SQL](../../backend/prisma/migrations/20261130170000_create_appointment_scheduling/migration.sql#L764) |
| `hospitalflow_appointments.retire_schedule` | `appointment.schedule.retired` | Vetëm audit | [SQL](../../backend/prisma/migrations/20261130170000_create_appointment_scheduling/migration.sql#L690) |
| `hospitalflow_appointments.save_specialization` | `appointment.specialization.changed` | Vetëm audit | [SQL](../../backend/prisma/migrations/20261130170000_create_appointment_scheduling/migration.sql#L538) |
| `hospitalflow_appointments.save_type` | `appointment.type.changed` | Vetëm audit | [SQL](../../backend/prisma/migrations/20261130170000_create_appointment_scheduling/migration.sql#L638) |
| `hospitalflow_appointments.set_provider` | `appointment.provider.changed` | Vetëm audit | [SQL](../../backend/prisma/migrations/20261130170000_create_appointment_scheduling/migration.sql#L600) |
| `hospitalflow_appointments.set_staff_specialization` | `appointment.staff_specialization.changed` | Vetëm audit | [SQL](../../backend/prisma/migrations/20261130170000_create_appointment_scheduling/migration.sql#L568) |
| `hospitalflow_appointments.transition` | `appointment. + 'booking.'\|\|CASE desired WHEN 'CHECKED_IN' THEN 'checked_in' WHEN 'IN_PROGRESS' THEN 'started' ELSE lower(desired::text) END` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261130170000_create_appointment_scheduling/migration.sql#L1036) |
| `hospitalflow_appointments.withdraw_waiting` | `appointment.waiting.withdrawn` | Vetëm audit | [SQL](../../backend/prisma/migrations/20261130170000_create_appointment_scheduling/migration.sql#L1138) |

### cleaning

| Komanda SQL | Event-i ose shprehja vendase | Rruga | Burimi |
| --- | --- | --- | --- |
| `hospitalflow_cleaning.configure_category` | `cleaning.config.category.created` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202100000_create_cleaning_and_hygiene/migration.sql#L590) |
| `hospitalflow_cleaning.configure_checklist` | `cleaning.config.checklist.created` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202100000_create_cleaning_and_hygiene/migration.sql#L624) |
| `hospitalflow_cleaning.configure_location` | `cleaning.config.location.created` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202100000_create_cleaning_and_hygiene/migration.sql#L574) |
| `hospitalflow_cleaning.create_work` | `cleaning.request.created` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202100000_create_cleaning_and_hygiene/migration.sql#L723) |
| `hospitalflow_cleaning.generate_scheduled` | `cleaning.schedule.generated` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202100000_create_cleaning_and_hygiene/migration.sql#L1240) |
| `hospitalflow_cleaning.publish_checklist` | `cleaning.config.checklist.published` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202100000_create_cleaning_and_hygiene/migration.sql#L657) |
| `hospitalflow_cleaning.record_check` | `cleaning.checklist.recorded` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202100000_create_cleaning_and_hygiene/migration.sql#L1001) |
| `hospitalflow_cleaning.save_schedule` | `cleaning.config.schedule.revised` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202100000_create_cleaning_and_hygiene/migration.sql#L1200) |
| `hospitalflow_cleaning.set_category_active` | `cleaning.config.category.activity` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202100000_create_cleaning_and_hygiene/migration.sql#L608) |
| `hospitalflow_cleaning.verify_completion` | `cleaning.work.corrective_created` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202100000_create_cleaning_and_hygiene/migration.sql#L1064) |

### coordination

| Komanda SQL | Event-i ose shprehja vendase | Rruga | Burimi |
| --- | --- | --- | --- |
| `hospitalflow_coordination.acknowledge_response` | `coordination.followup.created` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261130160000_create_clinical_coordination/migration.sql#L553) |
| `hospitalflow_coordination.acknowledge_response` | `coordination.response.acknowledged` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261130160000_create_clinical_coordination/migration.sql#L541) |
| `hospitalflow_coordination.escalate_to_doctor` | `coordination.escalation.created` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261130160000_create_clinical_coordination/migration.sql#L434) |
| `hospitalflow_coordination.escalate_to_doctor` | `coordination.review.created` | Rrugëzim P15 | [SQL](../../backend/prisma/migrations/20261130160000_create_clinical_coordination/migration.sql#L435) |
| `hospitalflow_coordination.guard_escalation` | `coordination.review.resolved` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261130160000_create_clinical_coordination/migration.sql#L349) |
| `hospitalflow_coordination.guard_task` | `CASE WHEN NEW.status='IN_PROGRESS' THEN 'coordination.followup.started' ELSE 'coordination.followup.completed' END` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261130160000_create_clinical_coordination/migration.sql#L268) |
| `hospitalflow_coordination.guard_task` | `coordination.review.accepted` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261130160000_create_clinical_coordination/migration.sql#L259) |
| `hospitalflow_coordination.record_nursing_offer` | `coordination.nursing.assigned` | Rrugëzim P15 | [SQL](../../backend/prisma/migrations/20261204140000_integrate_database_foundation/migration.sql#L75) |
| `hospitalflow_coordination.submit_response` | `CASE WHEN prior.id IS NULL THEN 'coordination.response.submitted' ELSE 'coordination.response.amended' END` | Rrugëzim sipas degës së katalogut | [SQL](../../backend/prisma/migrations/20261130160000_create_clinical_coordination/migration.sql#L473) |
| `hospitalflow_coordination.submit_response` | `coordination.clarification.requested` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261130160000_create_clinical_coordination/migration.sql#L476) |
| `hospitalflow_coordination.submit_response` | `coordination.response.superseded` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261130160000_create_clinical_coordination/migration.sql#L472) |
| `hospitalflow_coordination.supply_clarification` | `coordination.clarification.supplied` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261130160000_create_clinical_coordination/migration.sql#L509) |

### emergency

| Komanda SQL | Event-i ose shprehja vendase | Rruga | Burimi |
| --- | --- | --- | --- |
| `hospitalflow_emergency.accept_handover` | `emergency.handover.accepted` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L1849) |
| `hospitalflow_emergency.accept_handover` | `emergency.responsibility.transferred` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L1850) |
| `hospitalflow_emergency.accept_handover` | `emergency.responsibility.transferred` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L1852) |
| `hospitalflow_emergency.acknowledge_message` | `emergency.communication.acknowledged` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L1984) |
| `hospitalflow_emergency.acknowledge_team` | `emergency.team.acknowledged` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L1338) |
| `hospitalflow_emergency.assign_mission` | `emergency.mission.assigned` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L753) |
| `hospitalflow_emergency.assign_preparation` | `emergency.preparation.assigned` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L1473) |
| `hospitalflow_emergency.assign_team` | `emergency.team.assigned` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L1311) |
| `hospitalflow_emergency.assign_team` | `emergency.team.released` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L1290) |
| `hospitalflow_emergency.attach_mission` | `emergency.mission.linked` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L735) |
| `hospitalflow_emergency.cancel_dispatch_mission` | `emergency.mission.cancelled` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261206130000_integrate_emergency_dispatch_contracts/migration.sql#L204) |
| `hospitalflow_emergency.change_incoming` | `emergency.incoming.acknowledged` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L997) |
| `hospitalflow_emergency.change_specialist` | `emergency. + 'specialist.'\|\|lower(desired::text)` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L1583) |
| `hospitalflow_emergency.clarify_handover` | `emergency.handover.clarified` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L1790) |
| `hospitalflow_emergency.clarify_handover` | `emergency.handover.clarified` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L1792) |
| `hospitalflow_emergency.close_case` | `emergency.case.closed` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L844) |
| `hospitalflow_emergency.complete_transport` | `emergency.mission.completed` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L1883) |
| `hospitalflow_emergency.configure_member` | `emergency. + CASE WHEN add_member THEN 'team.member_added' ELSE 'team.member_removed' END` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L1202) |
| `hospitalflow_emergency.configure_preparation` | `emergency.preparation.configured` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L1438) |
| `hospitalflow_emergency.configure_receiver` | `emergency.receiver.configured` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L866) |
| `hospitalflow_emergency.configure_team` | `emergency.team.configured` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L1153) |
| `hospitalflow_emergency.confirm_readiness` | `emergency.readiness.confirmed` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L1670) |
| `hospitalflow_emergency.coordinate_support` | `emergency. + CASE WHEN resolve THEN 'support.closed' ELSE 'support.requested' END` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L812) |
| `hospitalflow_emergency.declare_availability` | `emergency.staff.availability_declared` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L1227) |
| `hospitalflow_emergency.end_sharing` | `emergency. + 'sharing.'\|\|lower(outcome::text)` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L1039) |
| `hospitalflow_emergency.end_sharing` | `emergency. + 'sharing.'\|\|lower(outcome::text)` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L1041) |
| `hospitalflow_emergency.end_sharing` | `emergency.room.released` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L1031) |
| `hospitalflow_emergency.end_sharing` | `emergency.specialist.cancelled` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L1037) |
| `hospitalflow_emergency.end_sharing` | `emergency.team.released` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L1026) |
| `hospitalflow_emergency.manage_case` | `emergency.case.coordination_updated` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L641) |
| `hospitalflow_emergency.observe_arrival` | `emergency. + 'arrival.'\|\|lower(observation_value::text)` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L1699) |
| `hospitalflow_emergency.offer_incoming` | `emergency.incoming.offered` | Katalog · vetëm audit | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L934) |
| `hospitalflow_emergency.offer_incoming` | `emergency.sharing.authorized` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L933) |
| `hospitalflow_emergency.process_alert` | `emergency. + lower(report.kind::text)\|\| CASE WHEN acknowledge THEN '.acknowledged' ELSE '.received' END` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L1123) |
| `hospitalflow_emergency.reassign_mission` | `emergency.mission.reassigned` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L777) |
| `hospitalflow_emergency.record_classification` | `emergency.classification.recorded` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L665) |
| `hospitalflow_emergency.record_location` | `emergency. + 'location.'\|\|lower(source_value::text)` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L621) |
| `hospitalflow_emergency.record_preparation` | `emergency. + 'preparation.'\|\|lower(result_value::text)` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L1503) |
| `hospitalflow_emergency.register_case` | `emergency.case.registered` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L598) |
| `hospitalflow_emergency.release_resources` | `emergency.room.released` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L1413) |
| `hospitalflow_emergency.release_resources` | `emergency.team.released` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L1419) |
| `hospitalflow_emergency.request_specialist` | `emergency.specialist.requested` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L1536) |
| `hospitalflow_emergency.reserve_room` | `emergency.room.reserved` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L1382) |
| `hospitalflow_emergency.review_handover` | `emergency. + 'handover.'\|\|lower(action_value::text)` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L1750) |
| `hospitalflow_emergency.send_message` | `emergency.communication.available` | Katalog · vetëm audit | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L1962) |
| `hospitalflow_emergency.send_message` | `emergency.communication.recorded` | Rrugëzim P15 | [SQL](../../backend/prisma/migrations/20261201190000_create_emergency_coordination/migration.sql#L1960) |

### equipment

| Komanda SQL | Event-i ose shprehja vendase | Rruga | Burimi |
| --- | --- | --- | --- |
| `hospitalflow_equipment.acquire` | `equipment.reservation.created` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql#L85) |
| `hospitalflow_equipment.activate_slot` | `equipment.reservation.activated` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql#L222) |
| `hospitalflow_equipment.assign_steward` | `equipment.asset.steward_changed` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202120000_create_equipment_and_maintenance/migration.sql#L608) |
| `hospitalflow_equipment.assign_task` | `equipment.task.assigned` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202120000_create_equipment_and_maintenance/migration.sql#L1210) |
| `hospitalflow_equipment.configure_category` | `equipment.category.configured` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202120000_create_equipment_and_maintenance/migration.sql#L565) |
| `hospitalflow_equipment.configure_schedule` | `equipment.schedule.revised` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202120000_create_equipment_and_maintenance/migration.sql#L1610) |
| `hospitalflow_equipment.confirm_slot` | `equipment.reservation.confirmed` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql#L202) |
| `hospitalflow_equipment.finish_maintenance` | `equipment. + CASE WHEN cancel_work THEN 'request.cancelled' ELSE 'request.completed' END` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql#L444) |
| `hospitalflow_equipment.generate_due` | `equipment.schedule.generated` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202120000_create_equipment_and_maintenance/migration.sql#L1644) |
| `hospitalflow_equipment.open_work` | `equipment.request.created` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202120000_create_equipment_and_maintenance/migration.sql#L1170) |
| `hospitalflow_equipment.plan_slot` | `equipment.reservation.planned` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql#L189) |
| `hospitalflow_equipment.publish_checklist` | `equipment.checklist.published` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202120000_create_equipment_and_maintenance/migration.sql#L1341) |
| `hospitalflow_equipment.record_inspection` | `equipment.inspection.recorded` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261207100000_integrate_equipment_maintenance_management_contracts/migration.sql#L345) |
| `hospitalflow_equipment.record_restriction` | `equipment.laboratory.attention_required` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql#L254) |
| `hospitalflow_equipment.record_restriction` | `equipment.radiology.attention_required` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql#L257) |
| `hospitalflow_equipment.record_restriction` | `equipment.restriction.recorded` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql#L246) |
| `hospitalflow_equipment.record_restriction` | `equipment.transport.attention_required` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql#L251) |
| `hospitalflow_equipment.record_work` | `equipment.work.recorded` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202120000_create_equipment_and_maintenance/migration.sql#L1307) |
| `hospitalflow_equipment.register_asset` | `equipment.asset.registered` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202120000_create_equipment_and_maintenance/migration.sql#L590) |
| `hospitalflow_equipment.release_slot` | `equipment.reservation.released` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202120000_create_equipment_and_maintenance/migration.sql#L505) |
| `hospitalflow_equipment.relocate` | `equipment.asset.relocated` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202120000_create_equipment_and_maintenance/migration.sql#L673) |
| `hospitalflow_equipment.report_defect` | `equipment.defect.reported` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202120000_create_equipment_and_maintenance/migration.sql#L787) |
| `hospitalflow_equipment.respond_assignment` | `equipment. + CASE WHEN accept_offer THEN 'task.accepted' ELSE 'task.declined' END` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261202120000_create_equipment_and_maintenance/migration.sql#L1232) |
| `hospitalflow_equipment.restore_service` | `equipment.service.restored` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202120000_create_equipment_and_maintenance/migration.sql#L1567) |
| `hospitalflow_equipment.retire` | `equipment.asset.retired` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202120000_create_equipment_and_maintenance/migration.sql#L714) |
| `hospitalflow_equipment.set_activation` | `equipment.asset.activation_changed` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202120000_create_equipment_and_maintenance/migration.sql#L693) |
| `hospitalflow_equipment.set_priority` | `equipment.priority.changed` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202120000_create_equipment_and_maintenance/migration.sql#L1253) |
| `hospitalflow_equipment.start_maintenance` | `equipment.work.started` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql#L401) |
| `hospitalflow_equipment.submit_maintenance` | `equipment.work.submitted` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202120000_create_equipment_and_maintenance/migration.sql#L1439) |
| `hospitalflow_equipment.verify_repair` | `equipment. + CASE WHEN approve THEN 'repair.verified' ELSE 'repair.rejected' END` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261202120000_create_equipment_and_maintenance/migration.sql#L1486) |
| `hospitalflow_equipment.verify_repair` | `equipment.defect.resolved` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202120000_create_equipment_and_maintenance/migration.sql#L1479) |
| `hospitalflow_equipment.verify_repair` | `equipment.work.corrective_created` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202120000_create_equipment_and_maintenance/migration.sql#L1489) |
| `hospitalflow_transport.configure_equipment` | `equipment.asset.registered` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202120000_create_equipment_and_maintenance/migration.sql#L868) |

### laboratory

| Komanda SQL | Event-i ose shprehja vendase | Rruga | Burimi |
| --- | --- | --- | --- |
| `hospitalflow_laboratory.acknowledge_result` | `laboratory.result.acknowledged` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202130000_create_laboratory_coordination/migration.sql#L1644) |
| `hospitalflow_laboratory.add_dependency` | `laboratory.order.dependency_added` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202130000_create_laboratory_coordination/migration.sql#L962) |
| `hospitalflow_laboratory.assign_processing` | `laboratory.processing.assigned` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202130000_create_laboratory_coordination/migration.sql#L990) |
| `hospitalflow_laboratory.cancel_item` | `laboratory.order.item_cancelled` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202130000_create_laboratory_coordination/migration.sql#L1192) |
| `hospitalflow_laboratory.close_order` | `laboratory. + CASE WHEN cancel_all THEN 'order.cancelled' ELSE 'order.completed' END` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261207160000_enforce_laboratory_effective_result_acknowledgement/migration.sql#L124) |
| `hospitalflow_laboratory.configure_specimen_type` | `laboratory.catalog.specimen_type` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202130000_create_laboratory_coordination/migration.sql#L741) |
| `hospitalflow_laboratory.configure_test` | `laboratory.catalog.test_config` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202130000_create_laboratory_coordination/migration.sql#L764) |
| `hospitalflow_laboratory.create_order` | `laboratory.order.created` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202130000_create_laboratory_coordination/migration.sql#L896) |
| `hospitalflow_laboratory.custody` | `laboratory. + 'specimen.'\|\|lower(kind_value::text)` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261202130000_create_laboratory_coordination/migration.sql#L1034) |
| `hospitalflow_laboratory.execute_processing` | `laboratory.equipment.released` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202130000_create_laboratory_coordination/migration.sql#L1326) |
| `hospitalflow_laboratory.execute_processing` | `laboratory.equipment.released` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202130000_create_laboratory_coordination/migration.sql#L1334) |
| `hospitalflow_laboratory.execute_processing` | `laboratory.processing.completed` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202130000_create_laboratory_coordination/migration.sql#L1329) |
| `hospitalflow_laboratory.execute_processing` | `laboratory.processing.interrupted` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202130000_create_laboratory_coordination/migration.sql#L1340) |
| `hospitalflow_laboratory.execute_processing` | `laboratory.processing.preparation_cancelled` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202130000_create_laboratory_coordination/migration.sql#L1336) |
| `hospitalflow_laboratory.execute_processing` | `laboratory.processing.started` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202130000_create_laboratory_coordination/migration.sql#L1319) |
| `hospitalflow_laboratory.insert_item` | `laboratory.order.item_added` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202130000_create_laboratory_coordination/migration.sql#L865) |
| `hospitalflow_laboratory.prepare_processing` | `laboratory.equipment.reserved` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202130000_create_laboratory_coordination/migration.sql#L1269) |
| `hospitalflow_laboratory.prepare_processing` | `laboratory.processing.prepared` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202130000_create_laboratory_coordination/migration.sql#L1267) |
| `hospitalflow_laboratory.publish_test_revision` | `laboratory.catalog.test_published` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202130000_create_laboratory_coordination/migration.sql#L840) |
| `hospitalflow_laboratory.release_result_with_acknowledgement` | `laboratory.result.important_notice` | Rrugëzim P15 | [SQL](../../backend/prisma/migrations/20261207160000_enforce_laboratory_effective_result_acknowledgement/migration.sql#L86) |
| `hospitalflow_laboratory.release_result_with_acknowledgement` | `laboratory.result.released` | Rrugëzim P15 | [SQL](../../backend/prisma/migrations/20261207160000_enforce_laboratory_effective_result_acknowledgement/migration.sql#L82) |
| `hospitalflow_laboratory.replace_specimen` | `laboratory.specimen.replacement_registered` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202130000_create_laboratory_coordination/migration.sql#L1108) |
| `hospitalflow_laboratory.respond_assignment` | `laboratory. + CASE WHEN accept_offer THEN 'processing.accepted' ELSE 'processing.declined' END` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261202130000_create_laboratory_coordination/migration.sql#L1013) |
| `hospitalflow_laboratory.review_order` | `laboratory.order.reviewed` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202130000_create_laboratory_coordination/migration.sql#L938) |
| `hospitalflow_laboratory.submit_result` | `laboratory.result.submitted` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202130000_create_laboratory_coordination/migration.sql#L1543) |
| `hospitalflow_laboratory.verify_result` | `laboratory. + CASE WHEN approve THEN 'result.verified' ELSE 'result.rejected' END` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261202130000_create_laboratory_coordination/migration.sql#L1576) |
| `hospitalflow_laboratory.write_result_version` | `laboratory. + CASE WHEN prior_release IS NULL THEN 'result.recorded' ELSE 'result.correction_recorded' END` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261202130000_create_laboratory_coordination/migration.sql#L1471) |

### nutrition

| Komanda SQL | Event-i ose shprehja vendase | Rruga | Burimi |
| --- | --- | --- | --- |
| `hospitalflow_nutrition.assign_task` | `nutrition.task.assigned` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204120000_create_nutrition_services/migration.sql#L1749) |
| `hospitalflow_nutrition.authorize_diet` | `nutrition.clinical.diet_authorized` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204120000_create_nutrition_services/migration.sql#L1242) |
| `hospitalflow_nutrition.cancel_request` | `nutrition.request.cancel_pending` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204120000_create_nutrition_services/migration.sql#L2156) |
| `hospitalflow_nutrition.cancel_request` | `nutrition.request.cancelled` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204120000_create_nutrition_services/migration.sql#L2152) |
| `hospitalflow_nutrition.change_context` | `nutrition.request.context_changed` | Rrugëzim P15 | [SQL](../../backend/prisma/migrations/20261204120000_create_nutrition_services/migration.sql#L710) |
| `hospitalflow_nutrition.complete_request` | `nutrition.request.completed` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204120000_create_nutrition_services/migration.sql#L2181) |
| `hospitalflow_nutrition.configure_allergen` | `nutrition.config.allergen` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204120000_create_nutrition_services/migration.sql#L982) |
| `hospitalflow_nutrition.configure_diet` | `nutrition.config.diet` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204120000_create_nutrition_services/migration.sql#L1057) |
| `hospitalflow_nutrition.configure_ingredient` | `nutrition.config.ingredient` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204120000_create_nutrition_services/migration.sql#L996) |
| `hospitalflow_nutrition.configure_meal` | `nutrition.config.meal` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204120000_create_nutrition_services/migration.sql#L1078) |
| `hospitalflow_nutrition.configure_offer` | `nutrition.config.offer_revision` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204120000_create_nutrition_services/migration.sql#L1200) |
| `hospitalflow_nutrition.configure_period` | `nutrition.config.period` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204120000_create_nutrition_services/migration.sql#L1157) |
| `hospitalflow_nutrition.configure_policy` | `nutrition.config.policy` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204120000_create_nutrition_services/migration.sql#L968) |
| `hospitalflow_nutrition.confirm_delivery` | `nutrition. + CASE WHEN accepted THEN 'meal.received' ELSE 'meal.receipt_disputed' END` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261204120000_create_nutrition_services/migration.sql#L2040) |
| `hospitalflow_nutrition.create_request` | `nutrition.request.created` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204120000_create_nutrition_services/migration.sql#L1634) |
| `hospitalflow_nutrition.decide_sensitivity` | `nutrition.clinical.sensitivity_decided` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204120000_create_nutrition_services/migration.sql#L1398) |
| `hospitalflow_nutrition.issue_meal` | `nutrition.meal.issued` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204120000_create_nutrition_services/migration.sql#L1961) |
| `hospitalflow_nutrition.modify_request` | `nutrition.request.modified` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204120000_create_nutrition_services/migration.sql#L1722) |
| `hospitalflow_nutrition.open_exception` | `nutrition.delivery.exception_reported` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204120000_create_nutrition_services/migration.sql#L2009) |
| `hospitalflow_nutrition.prepare_meal` | `nutrition.meal.prepared` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204120000_create_nutrition_services/migration.sql#L1856) |
| `hospitalflow_nutrition.publish_ingredient` | `nutrition.config.ingredient_revision` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204120000_create_nutrition_services/migration.sql#L1043) |
| `hospitalflow_nutrition.publish_meal` | `nutrition.config.meal_revision` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204120000_create_nutrition_services/migration.sql#L1121) |
| `hospitalflow_nutrition.record_delivery` | `nutrition.meal.delivery_reported` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204120000_create_nutrition_services/migration.sql#L1991) |
| `hospitalflow_nutrition.record_preference` | `nutrition.clinical.preference_recorded` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204120000_create_nutrition_services/migration.sql#L1417) |
| `hospitalflow_nutrition.record_restriction` | `nutrition.clinical.restriction_recorded` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204120000_create_nutrition_services/migration.sql#L1285) |
| `hospitalflow_nutrition.release_portions` | `nutrition.portions.released` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204120000_create_nutrition_services/migration.sql#L1817) |
| `hospitalflow_nutrition.report_sensitivity` | `nutrition.clinical.sensitivity_reported` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204120000_create_nutrition_services/migration.sql#L1366) |
| `hospitalflow_nutrition.reserve_portions` | `nutrition.portions.reserved` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204120000_create_nutrition_services/migration.sql#L1797) |
| `hospitalflow_nutrition.resolve_exception` | `nutrition.delivery.exception_resolved` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204120000_create_nutrition_services/migration.sql#L2135) |
| `hospitalflow_nutrition.respond_assignment` | `nutrition. + CASE WHEN accepted THEN 'task.accepted' ELSE 'task.declined' END` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261204120000_create_nutrition_services/migration.sql#L1774) |
| `hospitalflow_nutrition.review_request` | `nutrition.request.reviewed` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204120000_create_nutrition_services/migration.sql#L1659) |
| `hospitalflow_nutrition.revoke_restriction` | `nutrition.clinical.restriction_revoked` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204120000_create_nutrition_services/migration.sql#L1311) |
| `hospitalflow_nutrition.verify_preparation` | `nutrition. + CASE WHEN approve THEN 'meal.verified' ELSE 'meal.rejected' END` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261204120000_create_nutrition_services/migration.sql#L1893) |

### pharmacy

| Komanda SQL | Event-i ose shprehja vendase | Rruga | Burimi |
| --- | --- | --- | --- |
| `hospitalflow_pharmacy.add_dependency` | `pharmacy.request.dependency_added` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204110000_create_pharmacy_inventory/migration.sql#L1676) |
| `hospitalflow_pharmacy.approve_count` | `pharmacy.inventory.count_resolved` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204110000_create_pharmacy_inventory/migration.sql#L1476) |
| `hospitalflow_pharmacy.assign_item` | `pharmacy.request.assigned` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204110000_create_pharmacy_inventory/migration.sql#L1704) |
| `hospitalflow_pharmacy.cancel_item` | `pharmacy.request.item_cancelled` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204110000_create_pharmacy_inventory/migration.sql#L1638) |
| `hospitalflow_pharmacy.clear_restriction` | `pharmacy.inventory.restriction_cleared` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204110000_create_pharmacy_inventory/migration.sql#L1401) |
| `hospitalflow_pharmacy.close_request` | `pharmacy. + CASE WHEN cancel_all THEN 'request.cancelled' ELSE 'request.completed' END` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261204110000_create_pharmacy_inventory/migration.sql#L2120) |
| `hospitalflow_pharmacy.configure_location` | `pharmacy.inventory.location_configured` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204110000_create_pharmacy_inventory/migration.sql#L1009) |
| `hospitalflow_pharmacy.configure_product` | `pharmacy.catalog.product_configured` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204110000_create_pharmacy_inventory/migration.sql#L927) |
| `hospitalflow_pharmacy.configure_unit` | `pharmacy.catalog.unit_configured` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204110000_create_pharmacy_inventory/migration.sql#L904) |
| `hospitalflow_pharmacy.confirm_handover` | `pharmacy. + CASE WHEN accept_value THEN 'handover.received' ELSE 'handover.discrepancy' END` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261204110000_create_pharmacy_inventory/migration.sql#L2038) |
| `hospitalflow_pharmacy.correct_item` | `pharmacy.request.item_corrected` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204110000_create_pharmacy_inventory/migration.sql#L1620) |
| `hospitalflow_pharmacy.create_request` | `pharmacy.request.created` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204110000_create_pharmacy_inventory/migration.sql#L1553) |
| `hospitalflow_pharmacy.insert_item` | `pharmacy.request.item_added` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204110000_create_pharmacy_inventory/migration.sql#L1507) |
| `hospitalflow_pharmacy.issue_item` | `pharmacy.handover.issued` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204110000_create_pharmacy_inventory/migration.sql#L1988) |
| `hospitalflow_pharmacy.prepare_item` | `pharmacy.preparation.recorded` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204110000_create_pharmacy_inventory/migration.sql#L1886) |
| `hospitalflow_pharmacy.publish_product` | `pharmacy.catalog.revision_published` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204110000_create_pharmacy_inventory/migration.sql#L974) |
| `hospitalflow_pharmacy.receive_stock` | `pharmacy.inventory.stock_received` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204110000_create_pharmacy_inventory/migration.sql#L1292) |
| `hospitalflow_pharmacy.record_count` | `pharmacy.inventory.count_recorded` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204110000_create_pharmacy_inventory/migration.sql#L1436) |
| `hospitalflow_pharmacy.record_disposal` | `pharmacy.inventory.disposal_reported` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204110000_create_pharmacy_inventory/migration.sql#L1355) |
| `hospitalflow_pharmacy.record_return` | `pharmacy.return.quarantined` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204110000_create_pharmacy_inventory/migration.sql#L2090) |
| `hospitalflow_pharmacy.register_batch` | `pharmacy.inventory.batch_registered` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204110000_create_pharmacy_inventory/migration.sql#L1029) |
| `hospitalflow_pharmacy.release_stock` | `pharmacy.stock.released` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204110000_create_pharmacy_inventory/migration.sql#L1829) |
| `hospitalflow_pharmacy.reserve_stock` | `pharmacy.stock.reserved` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204110000_create_pharmacy_inventory/migration.sql#L1777) |
| `hospitalflow_pharmacy.respond_assignment` | `pharmacy. + CASE WHEN accepted THEN 'request.assignment_accepted' ELSE 'request.assignment_declined' END` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261204110000_create_pharmacy_inventory/migration.sql#L1727) |
| `hospitalflow_pharmacy.restrict_batch` | `pharmacy.inventory.batch_restricted` | Katalog · vetëm audit | [SQL](../../backend/prisma/migrations/20261204110000_create_pharmacy_inventory/migration.sql#L1376) |
| `hospitalflow_pharmacy.review_item` | `pharmacy.request.item_reviewed` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204110000_create_pharmacy_inventory/migration.sql#L1598) |
| `hospitalflow_pharmacy.transfer_stock` | `pharmacy.inventory.stock_transferred` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261204110000_create_pharmacy_inventory/migration.sql#L1328) |
| `hospitalflow_pharmacy.verify_preparation` | `pharmacy. + CASE WHEN approve THEN 'preparation.verified' ELSE 'preparation.rejected' END` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261204110000_create_pharmacy_inventory/migration.sql#L1919) |

### radiology

| Komanda SQL | Event-i ose shprehja vendase | Rruga | Burimi |
| --- | --- | --- | --- |
| `hospitalflow_radiology.acknowledge_report` | `radiology.report.acknowledged` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql#L2220) |
| `hospitalflow_radiology.assign_operator` | `radiology.examination.operator_assigned` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql#L1432) |
| `hospitalflow_radiology.assign_reporter` | `radiology.report.author_assigned` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql#L1479) |
| `hospitalflow_radiology.cancel_item` | `radiology.request.item_cancelled` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql#L1405) |
| `hospitalflow_radiology.cancel_schedule` | `radiology. + CASE WHEN missed THEN 'schedule.missed' ELSE 'schedule.cancelled' END` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql#L1668) |
| `hospitalflow_radiology.close_request` | `radiology. + CASE WHEN cancel_all THEN 'request.cancelled' ELSE 'request.completed' END` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql#L2262) |
| `hospitalflow_radiology.configure_examination` | `radiology.catalog.configured` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql#L1242) |
| `hospitalflow_radiology.confirm_arrival` | `radiology.examination.arrived` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql#L1823) |
| `hospitalflow_radiology.create_request` | `radiology.request.created` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql#L1349) |
| `hospitalflow_radiology.end_exam` | `radiology. + CASE WHEN interrupted THEN 'examination.interrupted' ELSE 'examination.completed' END` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql#L1940) |
| `hospitalflow_radiology.end_schedule` | `radiology.equipment.reservation_resolved` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql#L1566) |
| `hospitalflow_radiology.insert_item` | `radiology.request.item_added` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql#L1314) |
| `hospitalflow_radiology.link_transport` | `radiology.transport.linked` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql#L1764) |
| `hospitalflow_radiology.publish_examination` | `radiology.catalog.published` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql#L1293) |
| `hospitalflow_radiology.record_clearance` | `radiology.examination.clearance_recorded` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql#L1729) |
| `hospitalflow_radiology.record_preparation` | `radiology.preparation.recorded` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql#L1708) |
| `hospitalflow_radiology.register_study` | `radiology.study.registered` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql#L1969) |
| `hospitalflow_radiology.release_report` | `radiology.report.important_notice` | Rrugëzim P15 | [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql#L2192) |
| `hospitalflow_radiology.release_report` | `radiology.report.released` | Rrugëzim P15 | [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql#L2189) |
| `hospitalflow_radiology.respond_assignment` | `radiology. + CASE WHEN accepted THEN 'examination.operator_accepted' ELSE 'examination.operator_declined' END` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql#L1455) |
| `hospitalflow_radiology.review_item` | `radiology. + CASE WHEN accepted THEN 'request.item_accepted' ELSE 'request.item_rejected' END` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql#L1380) |
| `hospitalflow_radiology.start_exam` | `radiology.examination.started` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql#L1897) |
| `hospitalflow_radiology.submit_report` | `radiology.report.submitted` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql#L2120) |
| `hospitalflow_radiology.verify_report` | `radiology. + CASE WHEN approve THEN 'report.verified' ELSE 'report.rejected' END` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql#L2152) |
| `hospitalflow_radiology.write_report_version` | `radiology. + CASE WHEN prior_release IS NULL THEN 'report.recorded' ELSE 'report.correction_recorded' END` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql#L2042) |
| `hospitalflow_radiology.write_schedule` | `radiology. + CASE WHEN previous_schedule IS NULL THEN 'schedule.confirmed' ELSE 'schedule.rescheduled' END` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261202140000_create_radiology_and_temporal_reservations/migration.sql#L1627) |

### transport

| Komanda SQL | Event-i ose shprehja vendase | Rruga | Burimi |
| --- | --- | --- | --- |
| `hospitalflow_transport.apply_transfer` | `transport.location.transferred` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261206170000_integrate_exclusive_transport_destination_reservations/migration.sql#L438) |
| `hospitalflow_transport.assign_task` | `transport.task.assigned` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202110000_create_internal_patient_transport/migration.sql#L971) |
| `hospitalflow_transport.configure_destination` | `transport.config.destination` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202110000_create_internal_patient_transport/migration.sql#L714) |
| `hospitalflow_transport.configure_equipment` | `transport.config.equipment` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202120000_create_equipment_and_maintenance/migration.sql#L889) |
| `hospitalflow_transport.configure_mode` | `transport.config.mode` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202110000_create_internal_patient_transport/migration.sql#L660) |
| `hospitalflow_transport.end_destination_hold` | `transport. + 'destination.reservation.'\|\|lower(reason::text)` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261206170000_integrate_exclusive_transport_destination_reservations/migration.sql#L237) |
| `hospitalflow_transport.end_reservation` | `transport.equipment.released` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202110000_create_internal_patient_transport/migration.sql#L1040) |
| `hospitalflow_transport.escalate` | `transport.condition.escalated` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202110000_create_internal_patient_transport/migration.sql#L1339) |
| `hospitalflow_transport.hold_destination` | `transport.destination.reservation.acquired` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261206170000_integrate_exclusive_transport_destination_reservations/migration.sql#L206) |
| `hospitalflow_transport.open_transport` | `transport. + CASE WHEN return_key IS NULL THEN 'request.created' ELSE 'return.created' END` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261202110000_create_internal_patient_transport/migration.sql#L822) |
| `hospitalflow_transport.record_prerequisite` | `transport.prerequisite.evaluated` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202110000_create_internal_patient_transport/migration.sql#L756) |
| `hospitalflow_transport.record_step` | `transport. + event_kind` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261202110000_create_internal_patient_transport/migration.sql#L1115) |
| `hospitalflow_transport.reschedule` | `transport.request.rescheduled` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261206170000_integrate_exclusive_transport_destination_reservations/migration.sql#L320) |
| `hospitalflow_transport.reserve_equipment` | `transport.equipment.reserved` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202120000_create_equipment_and_maintenance/migration.sql#L997) |
| `hospitalflow_transport.resolve_escalation` | `transport.condition.resolved` | Outbox · pa kontratë | [SQL](../../backend/prisma/migrations/20261202110000_create_internal_patient_transport/migration.sql#L1359) |
| `hospitalflow_transport.respond_assignment` | `transport. + CASE WHEN accept_offer THEN 'task.accepted' ELSE 'task.declined' END` | Outbox · sipas degës SQL, pa kontratë | [SQL](../../backend/prisma/migrations/20261202110000_create_internal_patient_transport/migration.sql#L996) |
