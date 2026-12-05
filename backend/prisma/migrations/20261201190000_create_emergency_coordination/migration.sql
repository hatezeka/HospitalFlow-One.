BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

CREATE SCHEMA hospitalflow_emergency;

ALTER TYPE hospitalflow_ambulance.mission_status ADD VALUE 'COMPLETED';
ALTER TYPE hospitalflow_ambulance.assignment_end ADD VALUE 'COMPLETED';
ALTER TABLE hospitalflow_ambulance.destinations
    ADD CONSTRAINT destinations_recipient_key UNIQUE (hospital_id,mission_id,id,receiving_hospital_id);
ALTER TABLE hospitalflow_ambulance.handovers
    ADD CONSTRAINT handovers_destination_key UNIQUE (hospital_id,mission_id,destination_id,id,encounter_id);
ALTER TABLE hospitalflow_ambulance.prehospital_encounters
    ADD CONSTRAINT prehospital_encounters_patient_key UNIQUE (hospital_id,mission_id,id,patient_id);
ALTER TABLE hospitalflow_ambulance.prearrival_reports
    ADD CONSTRAINT prearrival_reports_destination_key UNIQUE (hospital_id,mission_id,destination_id,id);

CREATE TYPE hospitalflow_emergency.case_status AS ENUM ('REPORTED','COORDINATING','CLOSED','CANCELLED');
CREATE TYPE hospitalflow_emergency.case_outcome AS ENUM ('COORDINATION_FINISHED','REFERRED_EXTERNALLY','REPORT_WITHDRAWN');
CREATE TYPE hospitalflow_emergency.location_source AS ENUM ('UNKNOWN','REPORT','DISPATCH_VERIFICATION');
CREATE TYPE hospitalflow_emergency.clinical_attestation AS ENUM ('UNKNOWN','HUMAN_ASSESSMENT_RECORDED');
CREATE TYPE hospitalflow_emergency.incoming_status AS ENUM ('OFFERED','ACKNOWLEDGED','REVOKED','SUPERSEDED','TRANSFERRED');
CREATE TYPE hospitalflow_emergency.team_duty AS ENUM ('COORDINATOR','PHYSICIAN','NURSE');
CREATE TYPE hospitalflow_emergency.preparation_kind AS ENUM ('ROOM','EQUIPMENT');
CREATE TYPE hospitalflow_emergency.preparation_result AS ENUM ('PASS','FAILED','UNAVAILABLE');
CREATE TYPE hospitalflow_emergency.support_status AS ENUM ('REQUESTED','ASSIGNED','ACCEPTED','RESOLVED','CANCELLED');
CREATE TYPE hospitalflow_emergency.arrival_kind AS ENUM ('OBSERVED','DISCREPANCY');
CREATE TYPE hospitalflow_emergency.review_action AS ENUM ('REVIEWED','CLARIFICATION_REQUIRED','DEFERRED');
CREATE TYPE hospitalflow_emergency.review_reason AS ENUM ('INFORMATION_INCOMPLETE','EVIDENCE_INCONSISTENT','RECIPIENT_UNAVAILABLE');
CREATE TYPE hospitalflow_emergency.clarification_answer AS ENUM ('EVIDENCE_REVIEWED','UNABLE_TO_CLARIFY');
CREATE TYPE hospitalflow_emergency.message_kind AS ENUM ('CONTACT_REQUESTED','STATUS_REQUESTED','COORDINATION_UPDATE');
CREATE TYPE hospitalflow_emergency.message_audience AS ENUM ('DISPATCH','CREW','RECEIVING');

-- This revision row serializes local resource mutations and recipient access decisions.
CREATE TABLE hospitalflow_emergency.receiving_revisions (
    hospital_id uuid PRIMARY KEY REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    revision bigint NOT NULL DEFAULT 0 CHECK (revision>=0)
);

CREATE TABLE hospitalflow_emergency.cases (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    reference varchar(32) NOT NULL CHECK (reference COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
    opened_by_staff_id uuid NOT NULL,
    classifier_staff_id uuid,
    priority hospitalflow_workflow.priority NOT NULL DEFAULT 'NORMAL',
    status hospitalflow_emergency.case_status NOT NULL DEFAULT 'REPORTED',
    outcome hospitalflow_emergency.case_outcome,
    version integer NOT NULL DEFAULT 0 CHECK (version>=0),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP CHECK (updated_at>=created_at),
    closed_at timestamptz(3),
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,reference),
    FOREIGN KEY (hospital_id,opened_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,classifier_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((outcome IS NOT NULL)=(closed_at IS NOT NULL)),
    CHECK ((status IN ('CLOSED','CANCELLED'))=(closed_at IS NOT NULL)),
    CHECK ((status='CANCELLED')=(outcome IS NOT DISTINCT FROM 'REPORT_WITHDRAWN'))
);

CREATE TABLE hospitalflow_emergency.incident_locations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    case_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    revision integer NOT NULL CHECK (revision>=0),
    source hospitalflow_emergency.location_source NOT NULL,
    latitude decimal(9,6),
    longitude decimal(9,6),
    accuracy_meters integer CHECK (accuracy_meters BETWEEN 1 AND 100000),
    description varchar(200) CHECK (description<>'' AND description !~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]'),
    recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,case_id,id),
    UNIQUE (hospital_id,case_id,revision),
    FOREIGN KEY (hospital_id,case_id) REFERENCES hospitalflow_emergency.cases(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((latitude IS NULL)=(longitude IS NULL)),
    CHECK (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180),
    CHECK (accuracy_meters IS NULL OR latitude IS NOT NULL),
    CHECK ((source='UNKNOWN')=(latitude IS NULL AND description IS NULL))
);

CREATE TABLE hospitalflow_emergency.classifications (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    case_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    revision integer NOT NULL CHECK (revision>0),
    attestation hospitalflow_emergency.clinical_attestation NOT NULL,
    recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,case_id,revision),
    FOREIGN KEY (hospital_id,case_id) REFERENCES hospitalflow_emergency.cases(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_emergency.case_missions (
    mission_id uuid PRIMARY KEY,
    hospital_id uuid NOT NULL,
    case_id uuid NOT NULL,
    location_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    linked_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,case_id,mission_id),
    FOREIGN KEY (hospital_id,case_id,location_id) REFERENCES hospitalflow_emergency.incident_locations(hospital_id,case_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,mission_id) REFERENCES hospitalflow_ambulance.missions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_emergency.receiving_units (
    hospital_id uuid PRIMARY KEY,
    department_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    room_type hospitalflow_org.room_type,
    specialist_required boolean NOT NULL,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,department_id),
    FOREIGN KEY (hospital_id,department_id) REFERENCES hospitalflow_org.departments(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_emergency.incoming_cases (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    department_id uuid NOT NULL,
    sender_hospital_id uuid NOT NULL,
    case_id uuid NOT NULL,
    mission_id uuid NOT NULL,
    destination_id uuid NOT NULL,
    sender_staff_id uuid NOT NULL,
    acknowledged_by_staff_id uuid,
    acknowledged_at timestamptz(3),
    status hospitalflow_emergency.incoming_status NOT NULL DEFAULT 'OFFERED',
    sharing_scope varchar(32) NOT NULL DEFAULT 'EMERGENCY_COORDINATION_V1' CHECK (sharing_scope='EMERGENCY_COORDINATION_V1'),
    version integer NOT NULL DEFAULT 0 CHECK (version>=0),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ended_at timestamptz(3),
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,id,department_id),
    UNIQUE (sender_hospital_id,mission_id,destination_id),
    UNIQUE (id,sender_hospital_id,mission_id,destination_id),
    FOREIGN KEY (hospital_id,department_id) REFERENCES hospitalflow_emergency.receiving_units(hospital_id,department_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (sender_hospital_id,case_id,mission_id) REFERENCES hospitalflow_emergency.case_missions(hospital_id,case_id,mission_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (sender_hospital_id,mission_id,destination_id,hospital_id) REFERENCES hospitalflow_ambulance.destinations(hospital_id,mission_id,id,receiving_hospital_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (sender_hospital_id,sender_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,acknowledged_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((acknowledged_by_staff_id IS NULL)=(acknowledged_at IS NULL)),
    CHECK (status<>'OFFERED' OR acknowledged_at IS NULL),
    CHECK (status NOT IN ('ACKNOWLEDGED','TRANSFERRED') OR acknowledged_at IS NOT NULL),
    CHECK ((status IN ('REVOKED','SUPERSEDED','TRANSFERRED'))=(ended_at IS NOT NULL))
);

CREATE TABLE hospitalflow_emergency.teams (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    department_id uuid NOT NULL,
    code varchar(32) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    retired_at timestamptz(3),
    UNIQUE (hospital_id,department_id,id),
    UNIQUE (hospital_id,code),
    FOREIGN KEY (hospital_id,department_id) REFERENCES hospitalflow_emergency.receiving_units(hospital_id,department_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_emergency.team_members (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    department_id uuid NOT NULL,
    team_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    duty hospitalflow_emergency.team_duty NOT NULL,
    required boolean NOT NULL,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ended_at timestamptz(3),
    UNIQUE (hospital_id,team_id,id,staff_id),
    FOREIGN KEY (hospital_id,department_id,team_id) REFERENCES hospitalflow_emergency.teams(hospital_id,department_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX team_members_active_staff ON hospitalflow_emergency.team_members(team_id,staff_id) WHERE ended_at IS NULL;

CREATE TABLE hospitalflow_emergency.availability_declarations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    department_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    available_until timestamptz(3),
    revision bigint NOT NULL CHECK (revision>=0),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,staff_id,revision),
    FOREIGN KEY (hospital_id,department_id) REFERENCES hospitalflow_emergency.receiving_units(hospital_id,department_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (available_until IS NULL OR isfinite(available_until))
);

CREATE TABLE hospitalflow_emergency.team_assignments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    department_id uuid NOT NULL,
    incoming_id uuid NOT NULL,
    team_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    released_at timestamptz(3),
    UNIQUE (hospital_id,incoming_id,id),
    UNIQUE (hospital_id,id,team_id),
    FOREIGN KEY (hospital_id,incoming_id,department_id) REFERENCES hospitalflow_emergency.incoming_cases(hospital_id,id,department_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,department_id,team_id) REFERENCES hospitalflow_emergency.teams(hospital_id,department_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX team_assignments_open_case ON hospitalflow_emergency.team_assignments(incoming_id) WHERE released_at IS NULL;
CREATE UNIQUE INDEX team_assignments_open_team ON hospitalflow_emergency.team_assignments(team_id) WHERE released_at IS NULL;

CREATE TABLE hospitalflow_emergency.assigned_members (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    assignment_id uuid NOT NULL,
    team_id uuid NOT NULL,
    member_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    acknowledged_at timestamptz(3),
    released_at timestamptz(3),
    UNIQUE (hospital_id,assignment_id,staff_id),
    FOREIGN KEY (hospital_id,assignment_id,team_id) REFERENCES hospitalflow_emergency.team_assignments(hospital_id,id,team_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,team_id,member_id,staff_id) REFERENCES hospitalflow_emergency.team_members(hospital_id,team_id,id,staff_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX assigned_members_exclusive_staff ON hospitalflow_emergency.assigned_members(hospital_id,staff_id) WHERE released_at IS NULL;

CREATE TABLE hospitalflow_emergency.room_reservations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    incoming_id uuid NOT NULL,
    room_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    released_at timestamptz(3),
    UNIQUE (hospital_id,incoming_id,id),
    FOREIGN KEY (hospital_id,incoming_id) REFERENCES hospitalflow_emergency.incoming_cases(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,room_id) REFERENCES hospitalflow_org.rooms(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX room_reservations_open_case ON hospitalflow_emergency.room_reservations(incoming_id) WHERE released_at IS NULL;
CREATE UNIQUE INDEX room_reservations_open_room ON hospitalflow_emergency.room_reservations(room_id) WHERE released_at IS NULL;

CREATE TABLE hospitalflow_emergency.preparation_definitions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    department_id uuid NOT NULL,
    code varchar(32) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
    kind hospitalflow_emergency.preparation_kind NOT NULL,
    mandatory boolean NOT NULL,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,department_id,id),
    UNIQUE (hospital_id,department_id,code),
    FOREIGN KEY (hospital_id,department_id) REFERENCES hospitalflow_emergency.receiving_units(hospital_id,department_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_emergency.preparations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    department_id uuid NOT NULL,
    incoming_id uuid NOT NULL,
    definition_id uuid NOT NULL,
    assignment_id uuid NOT NULL,
    assigned_staff_id uuid NOT NULL,
    reservation_id uuid,
    assigned_by_staff_id uuid NOT NULL,
    version integer NOT NULL CHECK (version>0),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,incoming_id,definition_id,version),
    UNIQUE (hospital_id,incoming_id,id,assigned_staff_id),
    FOREIGN KEY (hospital_id,incoming_id,department_id) REFERENCES hospitalflow_emergency.incoming_cases(hospital_id,id,department_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,department_id,definition_id) REFERENCES hospitalflow_emergency.preparation_definitions(hospital_id,department_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,incoming_id,assignment_id) REFERENCES hospitalflow_emergency.team_assignments(hospital_id,incoming_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,assignment_id,assigned_staff_id) REFERENCES hospitalflow_emergency.assigned_members(hospital_id,assignment_id,staff_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,incoming_id,reservation_id) REFERENCES hospitalflow_emergency.room_reservations(hospital_id,incoming_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,assigned_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_emergency.preparation_results (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    incoming_id uuid NOT NULL,
    preparation_id uuid NOT NULL UNIQUE,
    staff_id uuid NOT NULL,
    result hospitalflow_emergency.preparation_result NOT NULL,
    recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (hospital_id,incoming_id,preparation_id,staff_id) REFERENCES hospitalflow_emergency.preparations(hospital_id,incoming_id,id,assigned_staff_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_emergency.specialist_requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    incoming_id uuid NOT NULL,
    specialization_id uuid NOT NULL,
    requested_by_staff_id uuid NOT NULL,
    assigned_staff_id uuid,
    status hospitalflow_emergency.support_status NOT NULL DEFAULT 'REQUESTED',
    version integer NOT NULL DEFAULT 0 CHECK (version>=0),
    accepted_at timestamptz(3),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (hospital_id,incoming_id) REFERENCES hospitalflow_emergency.incoming_cases(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,specialization_id) REFERENCES hospitalflow_care.professional_specializations(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,requested_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,assigned_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (status NOT IN ('ASSIGNED','ACCEPTED','RESOLVED') OR assigned_staff_id IS NOT NULL),
    CHECK (status NOT IN ('ACCEPTED','RESOLVED') OR accepted_at IS NOT NULL)
);
CREATE UNIQUE INDEX specialist_requests_open_kind ON hospitalflow_emergency.specialist_requests(incoming_id,specialization_id)
    WHERE status IN ('REQUESTED','ASSIGNED','ACCEPTED');

CREATE TABLE hospitalflow_emergency.readiness_attestations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    incoming_id uuid NOT NULL,
    assignment_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    incoming_version integer NOT NULL CHECK (incoming_version>0),
    prerequisite_hash varchar(64) NOT NULL CHECK (length(prerequisite_hash)=64),
    confirmed_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,incoming_id,incoming_version),
    FOREIGN KEY (hospital_id,incoming_id,assignment_id) REFERENCES hospitalflow_emergency.team_assignments(hospital_id,incoming_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_emergency.arrival_observations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    incoming_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    observed_version integer NOT NULL CHECK (observed_version>0),
    observation hospitalflow_emergency.arrival_kind NOT NULL,
    declared_phase hospitalflow_ambulance.mission_status NOT NULL,
    ready_at_observation boolean NOT NULL,
    observed_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,incoming_id,id),
    UNIQUE (hospital_id,incoming_id,observed_version),
    FOREIGN KEY (hospital_id,incoming_id) REFERENCES hospitalflow_emergency.incoming_cases(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_emergency.alert_receipts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    incoming_id uuid NOT NULL,
    sender_hospital_id uuid NOT NULL,
    mission_id uuid NOT NULL,
    destination_id uuid NOT NULL,
    report_id uuid NOT NULL,
    received_by_staff_id uuid NOT NULL,
    received_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    acknowledged_by_staff_id uuid,
    acknowledged_at timestamptz(3),
    UNIQUE (incoming_id,report_id),
    FOREIGN KEY (hospital_id,incoming_id) REFERENCES hospitalflow_emergency.incoming_cases(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (incoming_id,sender_hospital_id,mission_id,destination_id) REFERENCES hospitalflow_emergency.incoming_cases(id,sender_hospital_id,mission_id,destination_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (sender_hospital_id,mission_id,destination_id,report_id) REFERENCES hospitalflow_ambulance.prearrival_reports(hospital_id,mission_id,destination_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,received_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,acknowledged_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((acknowledged_at IS NULL)=(acknowledged_by_staff_id IS NULL))
);

CREATE TABLE hospitalflow_emergency.handover_versions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    incoming_id uuid NOT NULL,
    sender_hospital_id uuid NOT NULL,
    mission_id uuid NOT NULL,
    destination_id uuid NOT NULL,
    handover_id uuid NOT NULL,
    encounter_id uuid NOT NULL,
    version integer NOT NULL CHECK (version>0),
    staff_id uuid NOT NULL,
    answer hospitalflow_emergency.clarification_answer,
    recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (incoming_id,id),
    UNIQUE (incoming_id,version),
    UNIQUE (incoming_id,id,handover_id,encounter_id),
    FOREIGN KEY (incoming_id,sender_hospital_id,mission_id,destination_id) REFERENCES hospitalflow_emergency.incoming_cases(id,sender_hospital_id,mission_id,destination_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (sender_hospital_id,mission_id,destination_id,handover_id,encounter_id) REFERENCES hospitalflow_ambulance.handovers(hospital_id,mission_id,destination_id,id,encounter_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (sender_hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((version=1)=(answer IS NULL))
);

CREATE TABLE hospitalflow_emergency.handover_reviews (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    incoming_id uuid NOT NULL,
    handover_version_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    action hospitalflow_emergency.review_action NOT NULL,
    reason hospitalflow_emergency.review_reason,
    incoming_version integer NOT NULL CHECK (incoming_version>0),
    recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,incoming_id,incoming_version),
    FOREIGN KEY (hospital_id,incoming_id) REFERENCES hospitalflow_emergency.incoming_cases(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (incoming_id,handover_version_id) REFERENCES hospitalflow_emergency.handover_versions(incoming_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((action='REVIEWED')=(reason IS NULL))
);
CREATE UNIQUE INDEX handover_reviews_one_clarification ON hospitalflow_emergency.handover_reviews(handover_version_id) WHERE action='CLARIFICATION_REQUIRED';

CREATE TABLE hospitalflow_emergency.responsibility_transfers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    incoming_id uuid NOT NULL UNIQUE,
    sender_hospital_id uuid NOT NULL,
    mission_id uuid NOT NULL UNIQUE,
    destination_id uuid NOT NULL,
    handover_id uuid NOT NULL UNIQUE,
    handover_version_id uuid NOT NULL,
    source_encounter_id uuid NOT NULL,
    source_patient_id uuid NOT NULL,
    sending_staff_id uuid NOT NULL,
    receiving_staff_id uuid NOT NULL,
    patient_id uuid NOT NULL,
    encounter_id uuid NOT NULL UNIQUE,
    arrival_id uuid NOT NULL,
    transferred_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (hospital_id,incoming_id) REFERENCES hospitalflow_emergency.incoming_cases(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (incoming_id,sender_hospital_id,mission_id,destination_id) REFERENCES hospitalflow_emergency.incoming_cases(id,sender_hospital_id,mission_id,destination_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (incoming_id,handover_version_id,handover_id,source_encounter_id) REFERENCES hospitalflow_emergency.handover_versions(incoming_id,id,handover_id,encounter_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (sender_hospital_id,mission_id,source_encounter_id,source_patient_id) REFERENCES hospitalflow_ambulance.prehospital_encounters(hospital_id,mission_id,id,patient_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (sender_hospital_id,sending_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,receiving_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,patient_id,encounter_id) REFERENCES hospitalflow_care.encounters(hospital_id,patient_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,incoming_id,arrival_id) REFERENCES hospitalflow_emergency.arrival_observations(hospital_id,incoming_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (sender_hospital_id<>hospital_id OR source_patient_id=patient_id)
);

CREATE TABLE hospitalflow_emergency.messages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    sender_hospital_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    mission_hospital_id uuid NOT NULL,
    case_id uuid NOT NULL,
    mission_id uuid NOT NULL,
    incoming_id uuid,
    destination_id uuid,
    sender_context hospitalflow_emergency.message_audience NOT NULL,
    audience hospitalflow_emergency.message_audience NOT NULL,
    kind hospitalflow_emergency.message_kind NOT NULL,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (sender_hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (mission_hospital_id,case_id,mission_id) REFERENCES hospitalflow_emergency.case_missions(hospital_id,case_id,mission_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (incoming_id,mission_hospital_id,mission_id,destination_id) REFERENCES hospitalflow_emergency.incoming_cases(id,sender_hospital_id,mission_id,destination_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((incoming_id IS NULL)=(destination_id IS NULL)),
    CHECK (sender_context<>audience),
    CHECK ((incoming_id IS NOT NULL)=(sender_context='RECEIVING' OR audience='RECEIVING'))
);

CREATE TABLE hospitalflow_emergency.message_acknowledgments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    message_id uuid NOT NULL UNIQUE REFERENCES hospitalflow_emergency.messages(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    hospital_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    acknowledged_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE INDEX cases_dispatch_dashboard_idx ON hospitalflow_emergency.cases(hospital_id,opened_by_staff_id,status,created_at);
CREATE INDEX incoming_cases_dashboard_idx ON hospitalflow_emergency.incoming_cases(hospital_id,department_id,status,created_at);
CREATE INDEX case_missions_case_idx ON hospitalflow_emergency.case_missions(hospital_id,case_id,linked_at);
CREATE INDEX messages_mission_idx ON hospitalflow_emergency.messages(mission_hospital_id,mission_id,created_at);
CREATE INDEX workflow_events_emergency_timeline_idx ON hospitalflow_workflow.workflow_events
    (hospital_id,(details->>'caseId'),created_at,id) WHERE event_type LIKE 'emergency.%';


ALTER TABLE hospitalflow_workflow.workflow_events DROP CONSTRAINT workflow_events_domain_source_check;
ALTER TABLE hospitalflow_workflow.workflow_events ADD CONSTRAINT workflow_events_domain_source_check
    CHECK ((request_id IS NULL) =
        (event_type LIKE 'appointment.%' OR event_type LIKE 'ambulance.%' OR event_type LIKE 'emergency.%'));

CREATE FUNCTION hospitalflow_emergency.authorize(allowed boolean)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF allowed IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'Emergency coordination scope denied.' USING ERRCODE='42501';
    END IF;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.require_version(actual integer, expected integer)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF expected IS NULL OR actual IS DISTINCT FROM expected THEN
        RAISE EXCEPTION 'Emergency coordination version conflict.' USING ERRCODE='40001';
    END IF;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.require_state(allowed boolean, message text)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF allowed IS DISTINCT FROM true THEN RAISE EXCEPTION '%',message USING ERRCODE='23514'; END IF;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.event(
    h uuid, resource uuid, kind text, case_key uuid DEFAULT NULL, mission_key uuid DEFAULT NULL
) RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE event_key uuid;
BEGIN
    INSERT INTO hospitalflow_workflow.workflow_events(hospital_id,resource_id,actor_auth_user_id,event_type,details,created_at)
    VALUES(h,resource,hospitalflow_iam.auth_subject(),'emergency.'||kind,
           jsonb_strip_nulls(jsonb_build_object('transaction',pg_current_xact_id()::text,'caseId',case_key,'missionId',mission_key)),
           clock_timestamp()) RETURNING id INTO event_key;
    INSERT INTO hospitalflow_workflow.outbox(event_id,hospital_id,event_type,payload)
    VALUES(event_key,h,'emergency.'||kind,jsonb_build_object('version',1,'resourceId',resource));
END;
$$;

CREATE FUNCTION hospitalflow_emergency.sender_gate(h uuid, write_intent boolean)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM 1 FROM hospitalflow.hospitals WHERE id=h AND status='ACTIVE' FOR SHARE;
    PERFORM hospitalflow_emergency.authorize(FOUND);
    IF write_intent THEN
        INSERT INTO hospitalflow_ambulance.operating_revisions AS r(hospital_id) VALUES(h)
        ON CONFLICT(hospital_id) DO UPDATE SET revision=r.revision+1;
    ELSE
        PERFORM 1 FROM hospitalflow_ambulance.operating_revisions WHERE hospital_id=h FOR SHARE;
    END IF;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.receiving_gate(h uuid, write_intent boolean)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM 1 FROM hospitalflow.hospitals WHERE id=h AND status='ACTIVE' FOR SHARE;
    PERFORM hospitalflow_emergency.authorize(FOUND);
    IF write_intent THEN
        INSERT INTO hospitalflow_emergency.receiving_revisions AS r(hospital_id) VALUES(h)
        ON CONFLICT(hospital_id) DO UPDATE SET revision=r.revision+1;
    ELSE
        PERFORM 1 FROM hospitalflow_emergency.receiving_revisions WHERE hospital_id=h FOR SHARE;
    END IF;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.lock_role(h uuid, staff_key uuid, roles text[], permission_code text)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_emergency.authorize(staff_key IS NOT NULL AND
        hospitalflow_care.staff_is_active(h,staff_key));
    PERFORM hospitalflow_care.lock_active_staff(h,staff_key);
    PERFORM 1 FROM hospitalflow_care.staff s
    JOIN hospitalflow_iam.membership_roles a ON a.membership_id=s.membership_id
    JOIN hospitalflow_iam.roles r ON r.id=a.role_id
    JOIN hospitalflow_iam.role_permissions rp ON rp.role_id=r.id
    JOIN hospitalflow_iam.permissions p ON p.id=rp.permission_id
    WHERE s.hospital_id=h AND s.id=staff_key AND a.revoked_at IS NULL AND r.scope='HOSPITAL'
        AND r.code=ANY(roles) AND p.code=permission_code
    FOR SHARE OF a;
    PERFORM hospitalflow_emergency.authorize(FOUND);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.dispatch_actor(h uuid, permission_code text, write_intent boolean)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_care.current_staff(h);
BEGIN
    PERFORM hospitalflow_emergency.authorize(
        hospitalflow_coordination.has_staff_permission(h,actor,'EMERGENCY_DISPATCHER',permission_code));
    PERFORM hospitalflow_emergency.sender_gate(h,write_intent);
    PERFORM hospitalflow_emergency.lock_role(h,actor,ARRAY['EMERGENCY_DISPATCHER'],permission_code);
    RETURN actor;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.case_for_dispatch(h uuid, case_key uuid, actor uuid)
RETURNS hospitalflow_emergency.cases LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE c hospitalflow_emergency.cases%ROWTYPE;
BEGIN
    SELECT * INTO c FROM hospitalflow_emergency.cases WHERE hospital_id=h AND id=case_key AND opened_by_staff_id=actor;
    PERFORM hospitalflow_emergency.authorize(c.id IS NOT NULL);
    RETURN c;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.open_case(c hospitalflow_emergency.cases, expected integer)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_emergency.require_version(c.version,expected);
    PERFORM hospitalflow_emergency.require_state(c.closed_at IS NULL,'Emergency case is closed.');
END;
$$;

CREATE FUNCTION hospitalflow_emergency.register_case(
    h uuid, reference_value text, priority_value hospitalflow_workflow.priority, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    actor uuid := hospitalflow_emergency.dispatch_actor(h,'emergency.case.create',true);
    result uuid := hospitalflow_workflow.claim(h,'em_case_register',retry_key,jsonb_build_array(reference_value,priority_value));
BEGIN
    IF result IS NOT NULL THEN RETURN result; END IF;
    INSERT INTO hospitalflow_emergency.cases(hospital_id,reference,opened_by_staff_id,priority)
    VALUES(h,reference_value,actor,priority_value) RETURNING id INTO result;
    INSERT INTO hospitalflow_emergency.incident_locations(hospital_id,case_id,staff_id,revision,source)
    VALUES(h,result,actor,0,'UNKNOWN');
    PERFORM hospitalflow_emergency.event(h,result,'case.registered',result);
    RETURN hospitalflow_workflow.retain_result(h,'em_case_register',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.record_location(
    h uuid, case_key uuid, source_value hospitalflow_emergency.location_source, lat numeric, lon numeric,
    accuracy integer, description_value text, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    actor uuid := hospitalflow_emergency.dispatch_actor(h,'emergency.location.verify',true);
    c hospitalflow_emergency.cases := hospitalflow_emergency.case_for_dispatch(h,case_key,actor);
    result uuid := hospitalflow_workflow.claim(h,'em_location',retry_key,
        jsonb_build_array(case_key,source_value,lat,lon,accuracy,description_value,expected));
BEGIN
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_emergency.open_case(c,expected);
    PERFORM hospitalflow_emergency.require_state(
        (lat IS NULL OR lat BETWEEN -90 AND 90) AND (lon IS NULL OR lon BETWEEN -180 AND 180),'Invalid incident coordinates.');
    UPDATE hospitalflow_emergency.cases SET version=version+1,updated_at=clock_timestamp() WHERE id=c.id;
    INSERT INTO hospitalflow_emergency.incident_locations(
        hospital_id,case_id,staff_id,revision,source,latitude,longitude,accuracy_meters,description)
    VALUES(h,c.id,actor,expected+1,source_value,lat,lon,accuracy,description_value) RETURNING id INTO result;
    PERFORM hospitalflow_emergency.event(h,result,'location.'||lower(source_value::text),c.id);
    RETURN hospitalflow_workflow.retain_result(h,'em_location',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.manage_case(
    h uuid, case_key uuid, priority_value hospitalflow_workflow.priority, classifier uuid, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    actor uuid := hospitalflow_emergency.dispatch_actor(h,'emergency.case.manage',true);
    c hospitalflow_emergency.cases := hospitalflow_emergency.case_for_dispatch(h,case_key,actor);
    result uuid := hospitalflow_workflow.claim(h,'em_case_manage',retry_key,jsonb_build_array(case_key,priority_value,classifier,expected));
BEGIN
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_emergency.open_case(c,expected);
    IF classifier IS NOT NULL THEN
        PERFORM hospitalflow_emergency.lock_role(h,classifier,ARRAY['EMERGENCY_DOCTOR'],'emergency.classification.record');
    END IF;
    UPDATE hospitalflow_emergency.cases SET priority=priority_value,classifier_staff_id=classifier,version=version+1,
        updated_at=clock_timestamp() WHERE id=c.id;
    PERFORM hospitalflow_emergency.event(h,c.id,'case.coordination_updated',c.id);
    RETURN hospitalflow_workflow.retain_result(h,'em_case_manage',retry_key,c.id);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.record_classification(
    h uuid, case_key uuid, attestation_value hospitalflow_emergency.clinical_attestation, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_care.current_staff(h);
    c hospitalflow_emergency.cases%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_emergency.authorize(
        hospitalflow_coordination.has_staff_permission(h,actor,'EMERGENCY_DOCTOR','emergency.classification.record'));
    PERFORM hospitalflow_emergency.sender_gate(h,true);
    PERFORM hospitalflow_emergency.lock_role(h,actor,ARRAY['EMERGENCY_DOCTOR'],'emergency.classification.record');
    SELECT * INTO c FROM hospitalflow_emergency.cases WHERE hospital_id=h AND id=case_key AND classifier_staff_id=actor;
    PERFORM hospitalflow_emergency.authorize(c.id IS NOT NULL);
    result := hospitalflow_workflow.claim(h,'em_classification',retry_key,jsonb_build_array(case_key,attestation_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_emergency.open_case(c,expected);
    UPDATE hospitalflow_emergency.cases SET version=version+1,updated_at=clock_timestamp() WHERE id=c.id;
    INSERT INTO hospitalflow_emergency.classifications(hospital_id,case_id,staff_id,revision,attestation)
    VALUES(h,c.id,actor,expected+1,attestation_value) RETURNING id INTO result;
    PERFORM hospitalflow_emergency.event(h,result,'classification.recorded',c.id);
    RETURN hospitalflow_workflow.retain_result(h,'em_classification',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.has_capability(h uuid, type_key uuid, capability_key uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT capability_key IS NULL OR EXISTS (
        SELECT 1 FROM hospitalflow_ambulance.type_capabilities tc
        JOIN hospitalflow_ambulance.capabilities cp ON cp.hospital_id=tc.hospital_id AND cp.id=tc.capability_id
        WHERE tc.hospital_id=h AND tc.type_id=type_key AND cp.id=capability_key AND cp.retired_at IS NULL
    );
$$;

CREATE FUNCTION hospitalflow_emergency.check_shift_capability(h uuid, shift_key uuid, capability_key uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_emergency.require_state(capability_key IS NULL OR EXISTS (
        SELECT 1 FROM hospitalflow_ambulance.shifts s
        JOIN hospitalflow_ambulance.vehicles v ON v.hospital_id=s.hospital_id AND v.id=s.vehicle_id
        WHERE s.hospital_id=h AND s.id=shift_key AND hospitalflow_emergency.has_capability(h,v.type_id,capability_key)
    ),'The selected shift does not have the required capability.');
END;
$$;

CREATE FUNCTION hospitalflow_emergency.available_ambulances(h uuid, capability_key uuid, max_rows integer)
RETURNS TABLE(shift_id uuid,vehicle_id uuid,vehicle_code text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_emergency.dispatch_actor(h,'emergency.resource.read',false);
    PERFORM hospitalflow_emergency.require_state(max_rows BETWEEN 1 AND 100,'Invalid resource page size.');
    RETURN QUERY
    SELECT s.id,v.id,v.fleet_code::text FROM hospitalflow_ambulance.vehicles v
    JOIN hospitalflow_ambulance.shifts s ON s.hospital_id=h AND s.vehicle_id=v.id AND s.closed_at IS NULL
    JOIN hospitalflow_ambulance.fleet_types t ON t.hospital_id=h AND t.id=v.type_id AND t.retired_at IS NULL
    WHERE v.hospital_id=h AND v.availability='AVAILABLE' AND hospitalflow_ambulance.ready(v,s)
      AND NOT EXISTS (SELECT 1 FROM hospitalflow_ambulance.mission_assignments a WHERE a.vehicle_id=v.id AND a.ended_at IS NULL)
      AND hospitalflow_emergency.has_capability(h,v.type_id,capability_key)
    ORDER BY v.fleet_code,v.id LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.link_mission(
    h uuid, case_key uuid, mission_key uuid, expected_mission integer, expected_case integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    actor uuid := hospitalflow_emergency.dispatch_actor(h,'emergency.mission.assign',true);
    c hospitalflow_emergency.cases := hospitalflow_emergency.case_for_dispatch(h,case_key,actor);
    m hospitalflow_ambulance.missions := hospitalflow_ambulance.lock_mission(h,mission_key);
    result uuid;
BEGIN
    PERFORM hospitalflow_emergency.authorize(
        hospitalflow_ambulance.dispatch_scope(m,'ambulance.mission.assign'));
    result := hospitalflow_workflow.claim(h,'em_link_mission',retry_key,jsonb_build_array(case_key,mission_key,expected_mission,expected_case));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_emergency.open_case(c,expected_case);
    PERFORM hospitalflow_emergency.require_version(m.version,expected_mission);
    PERFORM hospitalflow_emergency.attach_mission(c,m.id,actor);
    RETURN hospitalflow_workflow.retain_result(h,'em_link_mission',retry_key,m.id);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.attach_mission(c hospitalflow_emergency.cases, mission_key uuid, actor uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    INSERT INTO hospitalflow_emergency.case_missions(hospital_id,case_id,mission_id,staff_id,location_id)
    SELECT c.hospital_id,c.id,mission_key,actor,l.id FROM hospitalflow_emergency.incident_locations l
    WHERE l.hospital_id=c.hospital_id AND l.case_id=c.id ORDER BY l.revision DESC LIMIT 1;
    UPDATE hospitalflow_emergency.cases SET status='COORDINATING',version=version+1,updated_at=clock_timestamp()
    WHERE id=c.id;
    PERFORM hospitalflow_emergency.event(c.hospital_id,mission_key,'mission.linked',c.id,mission_key);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.assign_mission(
    h uuid, case_key uuid, reference_value text, shift_key uuid, expected integer, retry_key uuid,
    capability_key uuid DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    actor uuid := hospitalflow_emergency.dispatch_actor(h,'emergency.mission.assign',true);
    c hospitalflow_emergency.cases := hospitalflow_emergency.case_for_dispatch(h,case_key,actor);
    result uuid := hospitalflow_workflow.claim(h,'em_assign_mission',retry_key,jsonb_build_array(case_key,reference_value,shift_key,expected,capability_key));
BEGIN
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_emergency.open_case(c,expected);
    PERFORM hospitalflow_emergency.check_shift_capability(h,shift_key,capability_key);
    result := hospitalflow_ambulance.assign_mission(h,reference_value,shift_key,gen_random_uuid());
    PERFORM hospitalflow_emergency.attach_mission(c,result,actor);
    PERFORM hospitalflow_emergency.event(h,result,'mission.assigned',c.id,result);
    RETURN hospitalflow_workflow.retain_result(h,'em_assign_mission',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.reassign_mission(
    h uuid, case_key uuid, mission_key uuid, shift_key uuid, expected_mission integer, expected_case integer, retry_key uuid,
    capability_key uuid DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    actor uuid := hospitalflow_emergency.dispatch_actor(h,'emergency.mission.assign',true);
    c hospitalflow_emergency.cases := hospitalflow_emergency.case_for_dispatch(h,case_key,actor);
    m hospitalflow_ambulance.missions := hospitalflow_ambulance.lock_mission(h,mission_key);
    result uuid;
BEGIN
    PERFORM hospitalflow_emergency.authorize(hospitalflow_ambulance.dispatch_scope(m,'ambulance.mission.assign') AND
        EXISTS (SELECT 1 FROM hospitalflow_emergency.case_missions l WHERE l.hospital_id=h AND l.case_id=c.id AND l.mission_id=m.id));
    result := hospitalflow_workflow.claim(h,'em_reassign_mission',retry_key,
        jsonb_build_array(case_key,mission_key,shift_key,expected_mission,expected_case,capability_key));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_emergency.open_case(c,expected_case);
    PERFORM hospitalflow_emergency.check_shift_capability(h,shift_key,capability_key);
    result := hospitalflow_ambulance.reassign_mission(h,m.id,shift_key,expected_mission,gen_random_uuid());
    UPDATE hospitalflow_emergency.cases SET version=version+1,updated_at=clock_timestamp() WHERE id=c.id;
    PERFORM hospitalflow_emergency.event(h,result,'mission.reassigned',c.id,m.id);
    RETURN hospitalflow_workflow.retain_result(h,'em_reassign_mission',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.coordinate_support(
    h uuid, case_key uuid, mission_key uuid, kind_value hospitalflow_ambulance.support_kind, resolve boolean,
    expected_case integer, expected_mission integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    actor uuid := hospitalflow_emergency.dispatch_actor(h,'emergency.support.coordinate',true);
    c hospitalflow_emergency.cases := hospitalflow_emergency.case_for_dispatch(h,case_key,actor);
    m hospitalflow_ambulance.missions := hospitalflow_ambulance.lock_mission(h,mission_key);
    result uuid;
BEGIN
    PERFORM hospitalflow_emergency.authorize(hospitalflow_ambulance.dispatch_scope(m,'ambulance.mission.assign') AND
        EXISTS (SELECT 1 FROM hospitalflow_emergency.case_missions l WHERE l.hospital_id=h AND l.case_id=c.id AND l.mission_id=m.id));
    result := hospitalflow_workflow.claim(h,'em_dispatch_support',retry_key,
        jsonb_build_array(case_key,mission_key,kind_value,resolve,expected_case,expected_mission));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_emergency.open_case(c,expected_case);
    PERFORM hospitalflow_emergency.require_version(m.version,expected_mission);
    PERFORM hospitalflow_emergency.require_state(resolve IS NOT NULL AND m.closed_at IS NULL,'Active support coordination required.');
    IF resolve THEN
        UPDATE hospitalflow_ambulance.support_requests SET withdrawn_at=GREATEST(created_at,clock_timestamp()),withdrawn_by_staff_id=actor
        WHERE hospital_id=h AND mission_id=m.id AND kind=kind_value AND withdrawn_at IS NULL RETURNING id INTO result;
        PERFORM hospitalflow_emergency.require_state(result IS NOT NULL,'No outstanding support of this kind.');
    ELSE
        PERFORM hospitalflow_emergency.require_state(m.status NOT IN ('DECLINED','HANDOVER_PENDING'),
            'Resolve outstanding assistance before completion or coordinate a new assignment.');
        INSERT INTO hospitalflow_ambulance.support_requests(hospital_id,mission_id,staff_id,kind,reason)
        VALUES(h,m.id,actor,kind_value,'RESOURCE_UNAVAILABLE') RETURNING id INTO result;
    END IF;
    UPDATE hospitalflow_ambulance.missions SET version=version+1 WHERE id=m.id;
    UPDATE hospitalflow_emergency.cases SET version=version+1,updated_at=clock_timestamp() WHERE id=c.id;
    PERFORM hospitalflow_emergency.event(h,result,CASE WHEN resolve THEN 'support.closed' ELSE 'support.requested' END,c.id,m.id);
    RETURN hospitalflow_workflow.retain_result(h,'em_dispatch_support',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.close_case(
    h uuid, case_key uuid, outcome_value hospitalflow_emergency.case_outcome, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    actor uuid := hospitalflow_emergency.dispatch_actor(h,'emergency.case.close',true);
    c hospitalflow_emergency.cases := hospitalflow_emergency.case_for_dispatch(h,case_key,actor);
    result uuid := hospitalflow_workflow.claim(h,'em_close_case',retry_key,jsonb_build_array(case_key,outcome_value,expected));
BEGIN
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_emergency.open_case(c,expected);
    PERFORM hospitalflow_emergency.require_state(outcome_value IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM hospitalflow_emergency.case_missions l JOIN hospitalflow_ambulance.missions m
            ON m.hospital_id=l.hospital_id AND m.id=l.mission_id
        WHERE l.hospital_id=h AND l.case_id=c.id AND (m.closed_at IS NULL OR EXISTS (
            SELECT 1 FROM hospitalflow_ambulance.support_requests r
            WHERE r.hospital_id=h AND r.mission_id=m.id AND r.withdrawn_at IS NULL
        ) OR (outcome_value='REPORT_WITHDRAWN' AND m.status<>'CANCELLED') OR EXISTS (
            SELECT 1 FROM hospitalflow_emergency.incoming_cases i
            JOIN hospitalflow_emergency.receiving_units u ON u.hospital_id=i.hospital_id AND u.specialist_required
            JOIN hospitalflow_emergency.specialist_requests s ON s.hospital_id=i.hospital_id AND s.incoming_id=i.id
            WHERE i.sender_hospital_id=h AND i.mission_id=m.id AND i.status='TRANSFERRED'
                AND s.status IN ('REQUESTED','ASSIGNED','ACCEPTED')
        ))
    ),'Case retains an unresolved mission or its history prevents cancellation.');
    UPDATE hospitalflow_emergency.cases SET status=CASE WHEN outcome_value='REPORT_WITHDRAWN'
        THEN 'CANCELLED'::hospitalflow_emergency.case_status ELSE 'CLOSED' END,
        outcome=outcome_value,closed_at=clock_timestamp(),version=version+1,updated_at=clock_timestamp() WHERE id=c.id;
    PERFORM hospitalflow_emergency.event(h,c.id,'case.closed',c.id);
    RETURN hospitalflow_workflow.retain_result(h,'em_close_case',retry_key,c.id);
END;
$$;


CREATE FUNCTION hospitalflow_emergency.configure_receiver(
    h uuid, department uuid, eligible_room hospitalflow_org.room_type, require_specialist boolean, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_care.current_staff(h);
    result uuid;
BEGIN
    PERFORM hospitalflow_emergency.authorize(
        hospitalflow_coordination.has_staff_permission(h,actor,'HOSPITAL_ADMIN','emergency.resources.configure'));
    PERFORM hospitalflow_emergency.receiving_gate(h,true);
    PERFORM hospitalflow_emergency.lock_role(h,actor,ARRAY['HOSPITAL_ADMIN'],'emergency.resources.configure');
    result := hospitalflow_workflow.claim(h,'em_receiver',retry_key,jsonb_build_array(department,eligible_room,require_specialist));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM 1 FROM hospitalflow_org.departments d WHERE d.hospital_id=h AND d.id=department AND d.status='ACTIVE' FOR SHARE;
    PERFORM hospitalflow_emergency.require_state(FOUND,'An active receiving department is required.');
    INSERT INTO hospitalflow_emergency.receiving_units(hospital_id,department_id,staff_id,room_type,specialist_required)
    VALUES(h,department,actor,eligible_room,require_specialist);
    PERFORM hospitalflow_emergency.event(h,department,'receiver.configured');
    RETURN hospitalflow_workflow.retain_result(h,'em_receiver',retry_key,department);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.receiving_eligible(h uuid, staff_key uuid, department uuid, permission_code text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_appointments.in_department(h,staff_key,department)
        AND (hospitalflow_coordination.has_staff_permission(h,staff_key,'EMERGENCY_DOCTOR',permission_code)
             OR hospitalflow_coordination.has_staff_permission(h,staff_key,'EMERGENCY_NURSE',permission_code));
$$;

CREATE FUNCTION hospitalflow_emergency.lock_department(h uuid, staff_key uuid, department uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM 1 FROM hospitalflow_care.staff_department_assignments a
    JOIN hospitalflow_org.departments d ON d.hospital_id=a.hospital_id AND d.id=a.department_id
    WHERE a.hospital_id=h AND a.staff_id=staff_key AND a.department_id=department
        AND a.ended_at IS NULL AND d.status='ACTIVE' AND (a.ward_id IS NULL OR EXISTS (
            SELECT 1 FROM hospitalflow_org.wards w
            WHERE w.hospital_id=h AND w.department_id=department AND w.id=a.ward_id AND w.status='ACTIVE'
            FOR SHARE
        ))
    FOR SHARE OF a,d;
    PERFORM hospitalflow_emergency.authorize(FOUND);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.receiving_actor(h uuid, department uuid, permission_code text)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_care.current_staff(h);
BEGIN
    PERFORM hospitalflow_emergency.lock_role(h,actor,ARRAY['EMERGENCY_DOCTOR','EMERGENCY_NURSE'],permission_code);
    PERFORM hospitalflow_emergency.lock_department(h,actor,department);
    RETURN actor;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.offer_incoming(
    h uuid, case_key uuid, mission_key uuid, destination_key uuid, expected_case integer, expected_mission integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    actor uuid := hospitalflow_emergency.dispatch_actor(h,'emergency.sharing.manage',true);
    c hospitalflow_emergency.cases := hospitalflow_emergency.case_for_dispatch(h,case_key,actor);
    m hospitalflow_ambulance.missions := hospitalflow_ambulance.lock_mission(h,mission_key);
    d hospitalflow_ambulance.destinations := hospitalflow_ambulance.current_destination(h,mission_key);
    unit hospitalflow_emergency.receiving_units%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_emergency.authorize(hospitalflow_ambulance.dispatch_scope(m,'ambulance.mission.assign') AND
        d.id=destination_key AND EXISTS (SELECT 1 FROM hospitalflow_emergency.case_missions l
            WHERE l.hospital_id=h AND l.case_id=c.id AND l.mission_id=m.id));
    PERFORM hospitalflow_emergency.receiving_gate(d.receiving_hospital_id,true);
    SELECT * INTO unit FROM hospitalflow_emergency.receiving_units WHERE hospital_id=d.receiving_hospital_id;
    PERFORM 1 FROM hospitalflow_org.departments dp
    WHERE dp.hospital_id=unit.hospital_id AND dp.id=unit.department_id AND dp.status='ACTIVE' FOR SHARE;
    PERFORM hospitalflow_emergency.require_state(FOUND,'Destination has no active configured receiving department.');
    result := hospitalflow_workflow.claim(h,'em_offer',retry_key,
        jsonb_build_array(case_key,mission_key,destination_key,expected_case,expected_mission));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_emergency.open_case(c,expected_case);
    PERFORM hospitalflow_emergency.require_version(m.version,expected_mission);
    PERFORM hospitalflow_emergency.require_state(m.closed_at IS NULL,'A closed mission cannot offer a new incoming case.');
    INSERT INTO hospitalflow_emergency.incoming_cases(
        hospital_id,department_id,sender_hospital_id,case_id,mission_id,destination_id,sender_staff_id)
    VALUES(unit.hospital_id,unit.department_id,h,c.id,m.id,d.id,actor) RETURNING id INTO result;
    UPDATE hospitalflow_emergency.cases SET version=version+1,updated_at=clock_timestamp() WHERE id=c.id;
    PERFORM hospitalflow_emergency.event(h,result,'sharing.authorized',c.id,m.id);
    PERFORM hospitalflow_emergency.event(unit.hospital_id,result,'incoming.offered',c.id,m.id);
    RETURN hospitalflow_workflow.retain_result(h,'em_offer',retry_key,result);
END;
$$;

-- No source row is returned by this helper until the recipient, both gates, and the effective destination are verified.
CREATE FUNCTION hospitalflow_emergency.incoming_scope(h uuid, incoming_key uuid, permission_code text, write_intent boolean)
RETURNS hospitalflow_emergency.incoming_cases LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases%ROWTYPE;
    d hospitalflow_ambulance.destinations;
BEGIN
    SELECT * INTO i FROM hospitalflow_emergency.incoming_cases WHERE hospital_id=h AND id=incoming_key;
    PERFORM hospitalflow_emergency.authorize(i.id IS NOT NULL AND hospitalflow_emergency.receiving_eligible(
        h,hospitalflow_care.current_staff(h),i.department_id,permission_code));
    PERFORM hospitalflow_emergency.sender_gate(i.sender_hospital_id,write_intent);
    PERFORM hospitalflow_emergency.receiving_gate(h,write_intent);
    PERFORM hospitalflow_emergency.receiving_actor(h,i.department_id,permission_code);
    SELECT * INTO STRICT i FROM hospitalflow_emergency.incoming_cases WHERE hospital_id=h AND id=incoming_key;
    d := hospitalflow_ambulance.current_destination(i.sender_hospital_id,i.mission_id);
    PERFORM hospitalflow_emergency.authorize(d.id=i.destination_id);
    RETURN i;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.require_sharing(i hospitalflow_emergency.incoming_cases)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_emergency.authorize(i.status='ACKNOWLEDGED');
END;
$$;

CREATE FUNCTION hospitalflow_emergency.require_incoming_operator(i hospitalflow_emergency.incoming_cases)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_care.current_staff(i.hospital_id);
BEGIN
    PERFORM hospitalflow_emergency.authorize(i.acknowledged_by_staff_id=actor OR EXISTS (
        SELECT 1 FROM hospitalflow_emergency.team_assignments a
        JOIN hospitalflow_emergency.assigned_members m ON m.hospital_id=a.hospital_id AND m.assignment_id=a.id
        JOIN hospitalflow_emergency.team_members tm ON tm.hospital_id=m.hospital_id AND tm.team_id=m.team_id AND tm.id=m.member_id
        WHERE a.hospital_id=i.hospital_id AND a.incoming_id=i.id AND a.released_at IS NULL
            AND m.staff_id=actor AND m.released_at IS NULL AND m.acknowledged_at IS NOT NULL
            AND hospitalflow_emergency.member_eligible(tm)
    ) OR (i.status='TRANSFERRED' AND EXISTS (
        SELECT 1 FROM hospitalflow_emergency.responsibility_transfers x
        WHERE x.hospital_id=i.hospital_id AND x.incoming_id=i.id AND x.receiving_staff_id=actor
    )));
END;
$$;

CREATE FUNCTION hospitalflow_emergency.change_incoming(
    h uuid, incoming_key uuid, accept_offer boolean, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    i hospitalflow_emergency.incoming_cases := hospitalflow_emergency.incoming_scope(h,incoming_key,'emergency.incoming.acknowledge',true);
    actor uuid := hospitalflow_care.current_staff(h);
    result uuid := hospitalflow_workflow.claim(h,'em_incoming_response',retry_key,jsonb_build_array(incoming_key,accept_offer,expected));
BEGIN
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_emergency.require_version(i.version,expected);
    PERFORM hospitalflow_emergency.require_state(accept_offer IS NOT NULL AND i.status='OFFERED','Only an open offer may be answered.');
    IF accept_offer THEN
        UPDATE hospitalflow_emergency.incoming_cases SET status='ACKNOWLEDGED',acknowledged_at=clock_timestamp(),
            acknowledged_by_staff_id=actor,version=version+1 WHERE id=i.id;
        PERFORM hospitalflow_emergency.event(h,i.id,'incoming.acknowledged',i.case_id,i.mission_id);
    ELSE
        PERFORM hospitalflow_emergency.end_sharing(i,'REVOKED');
    END IF;
    RETURN hospitalflow_workflow.retain_result(h,'em_incoming_response',retry_key,i.id);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.release_team(h uuid, assignment_key uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    UPDATE hospitalflow_emergency.assigned_members SET released_at=clock_timestamp()
    WHERE hospital_id=h AND assignment_id=assignment_key AND released_at IS NULL;
    UPDATE hospitalflow_emergency.team_assignments SET released_at=clock_timestamp()
    WHERE hospital_id=h AND id=assignment_key AND released_at IS NULL;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.end_sharing(i hospitalflow_emergency.incoming_cases, outcome hospitalflow_emergency.incoming_status)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE resource uuid;
BEGIN
    PERFORM hospitalflow_emergency.require_state(i.status IN ('OFFERED','ACKNOWLEDGED') AND outcome IN ('REVOKED','SUPERSEDED'),
        'Only effective untransferred sharing may be closed.');
    UPDATE hospitalflow_emergency.incoming_cases SET status=outcome,version=version+1,ended_at=clock_timestamp() WHERE id=i.id;
    SELECT a.id INTO resource FROM hospitalflow_emergency.team_assignments a
    WHERE a.hospital_id=i.hospital_id AND a.incoming_id=i.id AND a.released_at IS NULL;
    IF resource IS NOT NULL THEN
        PERFORM hospitalflow_emergency.release_team(i.hospital_id,resource);
        PERFORM hospitalflow_emergency.event(i.hospital_id,resource,'team.released',i.case_id,i.mission_id);
    END IF;
    UPDATE hospitalflow_emergency.room_reservations SET released_at=clock_timestamp()
    WHERE hospital_id=i.hospital_id AND incoming_id=i.id AND released_at IS NULL RETURNING id INTO resource;
    IF resource IS NOT NULL THEN
        PERFORM hospitalflow_emergency.event(i.hospital_id,resource,'room.released',i.case_id,i.mission_id);
    END IF;
    FOR resource IN
        UPDATE hospitalflow_emergency.specialist_requests SET status='CANCELLED',version=version+1
        WHERE hospital_id=i.hospital_id AND incoming_id=i.id AND status IN ('REQUESTED','ASSIGNED','ACCEPTED') RETURNING id
    LOOP
        PERFORM hospitalflow_emergency.event(i.hospital_id,resource,'specialist.cancelled',i.case_id,i.mission_id);
    END LOOP;
    PERFORM hospitalflow_emergency.event(i.sender_hospital_id,i.id,'sharing.'||lower(outcome::text),i.case_id,i.mission_id);
    IF i.hospital_id<>i.sender_hospital_id THEN
        PERFORM hospitalflow_emergency.event(i.hospital_id,i.id,'sharing.'||lower(outcome::text),i.case_id,i.mission_id);
    END IF;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.revoke_sharing(
    h uuid, incoming_key uuid, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    i hospitalflow_emergency.incoming_cases%ROWTYPE;
    actor uuid := hospitalflow_care.current_staff(h);
    result uuid;
BEGIN
    SELECT * INTO i FROM hospitalflow_emergency.incoming_cases WHERE id=incoming_key AND h IN (hospital_id,sender_hospital_id);
    IF i.sender_hospital_id=h AND i.sender_staff_id=actor THEN
        PERFORM hospitalflow_emergency.dispatch_actor(h,'emergency.sharing.manage',true);
        PERFORM hospitalflow_emergency.case_for_dispatch(h,i.case_id,actor);
        PERFORM hospitalflow_emergency.receiving_gate(i.hospital_id,true);
        SELECT * INTO STRICT i FROM hospitalflow_emergency.incoming_cases WHERE id=incoming_key;
    ELSE
        i := hospitalflow_emergency.incoming_scope(h,incoming_key,'emergency.sharing.revoke',true);
    END IF;
    result := hospitalflow_workflow.claim(h,'em_revoke',retry_key,jsonb_build_array(incoming_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_emergency.require_version(i.version,expected);
    PERFORM hospitalflow_emergency.end_sharing(i,'REVOKED');
    RETURN hospitalflow_workflow.retain_result(h,'em_revoke',retry_key,i.id);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.supersede_incoming()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases%ROWTYPE;
BEGIN
    FOR i IN SELECT * FROM hospitalflow_emergency.incoming_cases
        WHERE sender_hospital_id=NEW.hospital_id AND mission_id=NEW.mission_id AND destination_id<>NEW.id
            AND status IN ('OFFERED','ACKNOWLEDGED') ORDER BY hospital_id
    LOOP
        -- The previous hospital may have been suspended. Its resource gate still protects recorded releases.
        UPDATE hospitalflow_emergency.receiving_revisions SET revision=revision+1 WHERE hospital_id=i.hospital_id;
        PERFORM hospitalflow_emergency.end_sharing(i,'SUPERSEDED');
    END LOOP;
    RETURN NEW;
END;
$$;

CREATE TRIGGER emergency_supersede_incoming AFTER INSERT ON hospitalflow_ambulance.destinations
FOR EACH ROW EXECUTE FUNCTION hospitalflow_emergency.supersede_incoming();

CREATE FUNCTION hospitalflow_emergency.process_alert(
    h uuid, incoming_key uuid, report_key uuid, acknowledge boolean, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    i hospitalflow_emergency.incoming_cases := hospitalflow_emergency.incoming_scope(h,incoming_key,'emergency.incoming.acknowledge',true);
    actor uuid := hospitalflow_care.current_staff(h);
    report hospitalflow_ambulance.prearrival_reports%ROWTYPE;
    receipt hospitalflow_emergency.alert_receipts%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_emergency.require_sharing(i);
    PERFORM hospitalflow_emergency.require_incoming_operator(i);
    SELECT * INTO report FROM hospitalflow_ambulance.prearrival_reports
    WHERE hospital_id=i.sender_hospital_id AND mission_id=i.mission_id AND destination_id=i.destination_id AND id=report_key;
    PERFORM hospitalflow_emergency.authorize(report.id IS NOT NULL);
    result := hospitalflow_workflow.claim(h,'em_alert',retry_key,jsonb_build_array(incoming_key,report_key,acknowledge,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    SELECT * INTO receipt FROM hospitalflow_emergency.alert_receipts WHERE incoming_id=i.id AND report_id=report.id;
    PERFORM hospitalflow_emergency.require_state(acknowledge IS NOT NULL,'Explicit receipt action required.');
    IF (NOT acknowledge AND receipt.id IS NOT NULL) OR (acknowledge AND receipt.acknowledged_at IS NOT NULL) THEN
        RETURN hospitalflow_workflow.retain_result(h,'em_alert',retry_key,receipt.id);
    END IF;
    PERFORM hospitalflow_emergency.require_version(i.version,expected);
    IF acknowledge THEN
        PERFORM hospitalflow_emergency.require_state(receipt.id IS NOT NULL,'Record receipt before human acknowledgment.');
        UPDATE hospitalflow_emergency.alert_receipts SET acknowledged_at=clock_timestamp(),acknowledged_by_staff_id=actor
        WHERE id=receipt.id RETURNING id INTO result;
    ELSE
        INSERT INTO hospitalflow_emergency.alert_receipts(
            hospital_id,incoming_id,sender_hospital_id,mission_id,destination_id,report_id,received_by_staff_id)
        VALUES(h,i.id,i.sender_hospital_id,i.mission_id,i.destination_id,report.id,actor) RETURNING id INTO result;
    END IF;
    UPDATE hospitalflow_emergency.incoming_cases SET version=version+1 WHERE id=i.id;
    PERFORM hospitalflow_emergency.event(h,result,lower(report.kind::text)||
        CASE WHEN acknowledge THEN '.acknowledged' ELSE '.received' END,i.case_id,i.mission_id);
    RETURN hospitalflow_workflow.retain_result(h,'em_alert',retry_key,result);
END;
$$;


CREATE FUNCTION hospitalflow_emergency.config_actor(h uuid)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_care.current_staff(h);
BEGIN
    PERFORM hospitalflow_emergency.authorize(
        hospitalflow_coordination.has_staff_permission(h,actor,'HOSPITAL_ADMIN','emergency.resources.configure'));
    PERFORM hospitalflow_emergency.receiving_gate(h,true);
    PERFORM hospitalflow_emergency.lock_role(h,actor,ARRAY['HOSPITAL_ADMIN'],'emergency.resources.configure');
    RETURN actor;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.configure_team(h uuid, team_code text, retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_emergency.config_actor(h);
    result uuid := hospitalflow_workflow.claim(h,'em_team',retry_key,jsonb_build_array(team_code));
BEGIN
    IF result IS NOT NULL THEN RETURN result; END IF;
    INSERT INTO hospitalflow_emergency.teams(hospital_id,department_id,code)
    SELECT u.hospital_id,u.department_id,team_code FROM hospitalflow_emergency.receiving_units u
    JOIN hospitalflow_org.departments d ON d.hospital_id=u.hospital_id AND d.id=u.department_id
    WHERE u.hospital_id=h AND d.status='ACTIVE' RETURNING id INTO result;
    PERFORM hospitalflow_emergency.require_state(result IS NOT NULL,'An active receiving unit is required.');
    PERFORM hospitalflow_emergency.event(h,result,'team.configured');
    RETURN hospitalflow_workflow.retain_result(h,'em_team',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.member_roles(duty_value hospitalflow_emergency.team_duty)
RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE duty_value
      WHEN 'PHYSICIAN' THEN ARRAY['EMERGENCY_DOCTOR']
      WHEN 'NURSE' THEN ARRAY['EMERGENCY_NURSE']
      WHEN 'COORDINATOR' THEN ARRAY['EMERGENCY_DOCTOR','EMERGENCY_NURSE']
    END;
$$;

CREATE FUNCTION hospitalflow_emergency.member_eligible(m hospitalflow_emergency.team_members)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT m.ended_at IS NULL AND hospitalflow_appointments.in_department(m.hospital_id,m.staff_id,m.department_id)
    AND EXISTS (
        SELECT 1 FROM unnest(hospitalflow_emergency.member_roles(m.duty)) AS r(code)
        WHERE hospitalflow_coordination.has_staff_permission(m.hospital_id,m.staff_id,r.code,'emergency.team.acknowledge')
    );
$$;

CREATE FUNCTION hospitalflow_emergency.configure_member(
    h uuid, team_key uuid, staff_key uuid, duty_value hospitalflow_emergency.team_duty,
    required_value boolean, add_member boolean, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_emergency.config_actor(h);
    t hospitalflow_emergency.teams%ROWTYPE;
    result uuid;
BEGIN
    SELECT * INTO t FROM hospitalflow_emergency.teams WHERE hospital_id=h AND id=team_key AND retired_at IS NULL;
    PERFORM hospitalflow_emergency.authorize(t.id IS NOT NULL);
    result := hospitalflow_workflow.claim(h,'em_team_member',retry_key,
        jsonb_build_array(team_key,staff_key,duty_value,required_value,add_member));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_emergency.require_state(add_member IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM hospitalflow_emergency.team_assignments a WHERE a.team_id=t.id AND a.released_at IS NULL
    ),'Release the team before changing its roster.');
    IF add_member THEN
        PERFORM hospitalflow_emergency.lock_role(h,staff_key,hospitalflow_emergency.member_roles(duty_value),'emergency.team.acknowledge');
        PERFORM hospitalflow_emergency.lock_department(h,staff_key,t.department_id);
        INSERT INTO hospitalflow_emergency.team_members(hospital_id,department_id,team_id,staff_id,duty,required)
        VALUES(h,t.department_id,t.id,staff_key,duty_value,required_value) RETURNING id INTO result;
    ELSE
        UPDATE hospitalflow_emergency.team_members SET ended_at=clock_timestamp()
        WHERE hospital_id=h AND team_id=t.id AND staff_id=staff_key AND ended_at IS NULL RETURNING id INTO result;
        PERFORM hospitalflow_emergency.require_state(result IS NOT NULL,'No active team member to remove.');
    END IF;
    PERFORM hospitalflow_emergency.event(h,result,CASE WHEN add_member THEN 'team.member_added' ELSE 'team.member_removed' END);
    RETURN hospitalflow_workflow.retain_result(h,'em_team_member',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.declare_availability(h uuid, until_time timestamptz, retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE unit hospitalflow_emergency.receiving_units%ROWTYPE;
    actor uuid;
    result uuid;
BEGIN
    SELECT * INTO unit FROM hospitalflow_emergency.receiving_units WHERE hospital_id=h;
    PERFORM hospitalflow_emergency.authorize(hospitalflow_emergency.receiving_eligible(
        h,hospitalflow_care.current_staff(h),unit.department_id,'emergency.team.acknowledge'));
    PERFORM hospitalflow_emergency.receiving_gate(h,true);
    actor := hospitalflow_emergency.receiving_actor(h,unit.department_id,'emergency.team.acknowledge');
    result := hospitalflow_workflow.claim(h,'em_availability',retry_key,
        jsonb_build_array(hospitalflow_ambulance.utc_text(until_time)));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_emergency.require_state(until_time IS NULL OR
        (until_time>clock_timestamp() AND until_time<=clock_timestamp()+interval '24 hours'),
        'Availability must be an explicit short-lived declaration.');
    INSERT INTO hospitalflow_emergency.availability_declarations(hospital_id,department_id,staff_id,available_until,revision)
    SELECT h,unit.department_id,actor,until_time,r.revision FROM hospitalflow_emergency.receiving_revisions r
    WHERE r.hospital_id=h RETURNING id INTO result;
    PERFORM hospitalflow_emergency.event(h,result,'staff.availability_declared');
    RETURN hospitalflow_workflow.retain_result(h,'em_availability',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.latest_availability(h uuid, staff_key uuid)
RETURNS hospitalflow_emergency.availability_declarations LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT a FROM hospitalflow_emergency.availability_declarations a
    WHERE a.hospital_id=h AND a.staff_id=staff_key ORDER BY a.revision DESC LIMIT 1;
$$;

CREATE FUNCTION hospitalflow_emergency.active_assignment(h uuid, incoming_key uuid)
RETURNS hospitalflow_emergency.team_assignments LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT a FROM hospitalflow_emergency.team_assignments a
    WHERE a.hospital_id=h AND a.incoming_id=incoming_key AND a.released_at IS NULL;
$$;

CREATE FUNCTION hospitalflow_emergency.active_reservation(h uuid, incoming_key uuid)
RETURNS hospitalflow_emergency.room_reservations LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT r FROM hospitalflow_emergency.room_reservations r
    WHERE r.hospital_id=h AND r.incoming_id=incoming_key AND r.released_at IS NULL;
$$;

CREATE FUNCTION hospitalflow_emergency.assigned_actor(i hospitalflow_emergency.incoming_cases, permission_code text)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_emergency.receiving_actor(i.hospital_id,i.department_id,permission_code);
    a hospitalflow_emergency.team_assignments := hospitalflow_emergency.active_assignment(i.hospital_id,i.id);
    m hospitalflow_emergency.team_members%ROWTYPE;
BEGIN
    SELECT tm.* INTO m FROM hospitalflow_emergency.assigned_members am JOIN hospitalflow_emergency.team_members tm
        ON tm.hospital_id=am.hospital_id AND tm.team_id=am.team_id AND tm.id=am.member_id AND tm.staff_id=am.staff_id
    WHERE am.hospital_id=i.hospital_id AND am.assignment_id=a.id AND am.staff_id=actor
        AND am.released_at IS NULL AND am.acknowledged_at IS NOT NULL;
    PERFORM hospitalflow_emergency.authorize(m.id IS NOT NULL AND m.ended_at IS NULL);
    PERFORM hospitalflow_emergency.lock_role(i.hospital_id,actor,hospitalflow_emergency.member_roles(m.duty),permission_code);
    RETURN actor;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.assign_team(
    h uuid, incoming_key uuid, team_key uuid, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    i hospitalflow_emergency.incoming_cases := hospitalflow_emergency.incoming_scope(h,incoming_key,'emergency.team.assign',true);
    actor uuid := hospitalflow_care.current_staff(h);
    a hospitalflow_emergency.team_assignments := hospitalflow_emergency.active_assignment(h,i.id);
    result uuid;
    m hospitalflow_emergency.team_members%ROWTYPE;
    av hospitalflow_emergency.availability_declarations;
BEGIN
    PERFORM hospitalflow_emergency.require_sharing(i);
    PERFORM hospitalflow_emergency.require_incoming_operator(i);
    result := hospitalflow_workflow.claim(h,'em_assign_team',retry_key,jsonb_build_array(incoming_key,team_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_emergency.require_version(i.version,expected);
    PERFORM hospitalflow_emergency.require_state(team_key IS DISTINCT FROM a.team_id,'Select a different team or release explicitly.');
    PERFORM hospitalflow_emergency.authorize(EXISTS (SELECT 1 FROM hospitalflow_emergency.teams t
        WHERE t.hospital_id=h AND t.department_id=i.department_id AND t.id=team_key AND retired_at IS NULL));
    PERFORM hospitalflow_emergency.require_state(EXISTS (SELECT 1 FROM hospitalflow_emergency.team_members tm
        WHERE tm.hospital_id=h AND tm.team_id=team_key AND tm.ended_at IS NULL AND tm.required),
        'A receiving team requires explicitly configured responsibilities.');
    IF a.id IS NOT NULL THEN
        PERFORM hospitalflow_emergency.release_team(h,a.id);
        PERFORM hospitalflow_emergency.event(h,a.id,'team.released',i.case_id,i.mission_id);
    END IF;
    INSERT INTO hospitalflow_emergency.team_assignments(hospital_id,department_id,incoming_id,team_id,staff_id)
    VALUES(h,i.department_id,i.id,team_key,actor) RETURNING id INTO result;
    FOR m IN SELECT * FROM hospitalflow_emergency.team_members
        WHERE hospital_id=h AND team_id=team_key AND ended_at IS NULL ORDER BY staff_id
    LOOP
        av := hospitalflow_emergency.latest_availability(h,m.staff_id);
        IF hospitalflow_emergency.member_eligible(m) AND av.available_until>clock_timestamp() AND NOT EXISTS (
            SELECT 1 FROM hospitalflow_emergency.assigned_members am
            WHERE am.hospital_id=h AND am.staff_id=m.staff_id AND am.released_at IS NULL
        ) THEN
            PERFORM hospitalflow_emergency.lock_role(h,m.staff_id,hospitalflow_emergency.member_roles(m.duty),'emergency.team.acknowledge');
            PERFORM hospitalflow_emergency.lock_department(h,m.staff_id,i.department_id);
            INSERT INTO hospitalflow_emergency.assigned_members(hospital_id,assignment_id,team_id,member_id,staff_id)
            VALUES(h,result,team_key,m.id,m.staff_id);
        ELSE
            PERFORM hospitalflow_emergency.require_state(NOT m.required,'A required member is ineligible, unavailable, or assigned.');
        END IF;
    END LOOP;
    UPDATE hospitalflow_emergency.incoming_cases SET version=version+1 WHERE id=i.id;
    PERFORM hospitalflow_emergency.event(h,result,'team.assigned',i.case_id,i.mission_id);
    RETURN hospitalflow_workflow.retain_result(h,'em_assign_team',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.acknowledge_team(h uuid, incoming_key uuid, expected integer, retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    i hospitalflow_emergency.incoming_cases := hospitalflow_emergency.incoming_scope(h,incoming_key,'emergency.team.acknowledge',true);
    a hospitalflow_emergency.team_assignments := hospitalflow_emergency.active_assignment(h,i.id);
    actor uuid := hospitalflow_care.current_staff(h);
    m hospitalflow_emergency.team_members%ROWTYPE;
    am hospitalflow_emergency.assigned_members%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_emergency.require_sharing(i);
    SELECT * INTO am FROM hospitalflow_emergency.assigned_members b
    WHERE b.assignment_id=a.id AND b.staff_id=actor AND b.released_at IS NULL;
    SELECT * INTO m FROM hospitalflow_emergency.team_members WHERE id=am.member_id;
    PERFORM hospitalflow_emergency.authorize(am.id IS NOT NULL AND m.ended_at IS NULL);
    PERFORM hospitalflow_emergency.lock_role(h,actor,hospitalflow_emergency.member_roles(m.duty),'emergency.team.acknowledge');
    result := hospitalflow_workflow.claim(h,'em_ack_team',retry_key,jsonb_build_array(incoming_key,a.id,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_emergency.require_version(i.version,expected);
    PERFORM hospitalflow_emergency.require_state(am.acknowledged_at IS NULL,'Assignment already acknowledged.');
    UPDATE hospitalflow_emergency.assigned_members SET acknowledged_at=clock_timestamp() WHERE id=am.id;
    UPDATE hospitalflow_emergency.incoming_cases SET version=version+1 WHERE id=i.id;
    PERFORM hospitalflow_emergency.event(h,am.id,'team.acknowledged',i.case_id,i.mission_id);
    RETURN hospitalflow_workflow.retain_result(h,'em_ack_team',retry_key,am.id);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.room_eligible(h uuid, department uuid, room_key uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (
        SELECT 1 FROM hospitalflow_org.rooms r
        JOIN hospitalflow_org.floors f ON f.hospital_id=r.hospital_id AND f.id=r.floor_id
        JOIN hospitalflow_org.buildings b ON b.hospital_id=f.hospital_id AND b.id=f.building_id
        JOIN hospitalflow_org.room_assignments a ON a.hospital_id=r.hospital_id AND a.room_id=r.id
        JOIN hospitalflow_emergency.receiving_units u ON u.hospital_id=a.hospital_id AND u.department_id=a.department_id
        LEFT JOIN hospitalflow_org.wards w ON w.hospital_id=a.hospital_id AND w.department_id=a.department_id AND w.id=a.ward_id
        WHERE r.hospital_id=h AND r.id=room_key AND a.department_id=department AND r.room_type=u.room_type
            AND r.status='ACTIVE' AND f.status='ACTIVE' AND b.status='ACTIVE' AND (a.ward_id IS NULL OR w.status='ACTIVE')
    ) AND hospitalflow_appointments.active_department(h,department);
$$;

CREATE FUNCTION hospitalflow_emergency.reserve_room(
    h uuid, incoming_key uuid, room_key uuid, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases := hospitalflow_emergency.incoming_scope(h,incoming_key,'emergency.room.reserve',true);
    actor uuid := hospitalflow_care.current_staff(h);
    result uuid;
BEGIN
    PERFORM hospitalflow_emergency.require_sharing(i);
    PERFORM hospitalflow_emergency.require_incoming_operator(i);
    result := hospitalflow_workflow.claim(h,'em_room',retry_key,jsonb_build_array(incoming_key,room_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_emergency.require_version(i.version,expected);
    PERFORM 1 FROM hospitalflow_org.rooms r
    JOIN hospitalflow_org.floors f ON f.hospital_id=r.hospital_id AND f.id=r.floor_id
    JOIN hospitalflow_org.buildings b ON b.hospital_id=f.hospital_id AND b.id=f.building_id
    JOIN hospitalflow_org.room_assignments a ON a.hospital_id=r.hospital_id AND a.room_id=r.id
    WHERE r.hospital_id=h AND r.id=room_key AND a.department_id=i.department_id
        AND (a.ward_id IS NULL OR EXISTS (SELECT 1 FROM hospitalflow_org.wards w
            WHERE w.hospital_id=h AND w.department_id=i.department_id AND w.id=a.ward_id AND w.status='ACTIVE' FOR SHARE))
    FOR SHARE OF r,f,b,a;
    PERFORM hospitalflow_emergency.require_state(FOUND AND hospitalflow_emergency.room_eligible(h,i.department_id,room_key),
        'Room is outside the configured active emergency topology.');
    INSERT INTO hospitalflow_emergency.room_reservations(hospital_id,incoming_id,room_id,staff_id)
    VALUES(h,i.id,room_key,actor) RETURNING id INTO result;
    UPDATE hospitalflow_emergency.incoming_cases SET version=version+1 WHERE id=i.id;
    PERFORM hospitalflow_emergency.event(h,result,'room.reserved',i.case_id,i.mission_id);
    RETURN hospitalflow_workflow.retain_result(h,'em_room',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.release_resources(
    h uuid, incoming_key uuid, release_room boolean, release_members boolean, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases%ROWTYPE;
    a hospitalflow_emergency.team_assignments;
    r hospitalflow_emergency.room_reservations;
    result uuid;
BEGIN
    SELECT * INTO i FROM hospitalflow_emergency.incoming_cases WHERE hospital_id=h AND id=incoming_key;
    PERFORM hospitalflow_emergency.authorize(i.id IS NOT NULL AND hospitalflow_emergency.receiving_eligible(
        h,hospitalflow_care.current_staff(h),i.department_id,'emergency.team.assign'));
    PERFORM hospitalflow_emergency.receiving_gate(h,true);
    PERFORM hospitalflow_emergency.receiving_actor(h,i.department_id,'emergency.team.assign');
    SELECT * INTO STRICT i FROM hospitalflow_emergency.incoming_cases WHERE hospital_id=h AND id=incoming_key;
    PERFORM hospitalflow_emergency.require_incoming_operator(i);
    result := hospitalflow_workflow.claim(h,'em_resource_release',retry_key,jsonb_build_array(incoming_key,release_room,release_members,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_emergency.require_version(i.version,expected);
    PERFORM hospitalflow_emergency.require_state(
        release_room IS NOT NULL AND release_members IS NOT NULL AND (release_room OR release_members),
        'Select a resource to release.');
    IF release_room THEN
        PERFORM hospitalflow_emergency.receiving_actor(h,i.department_id,'emergency.room.reserve');
        r := hospitalflow_emergency.active_reservation(h,i.id);
        PERFORM hospitalflow_emergency.require_state(r.id IS NOT NULL,'No active reservation.');
        UPDATE hospitalflow_emergency.room_reservations SET released_at=clock_timestamp() WHERE id=r.id;
        PERFORM hospitalflow_emergency.event(h,r.id,'room.released',i.case_id,i.mission_id);
    END IF;
    IF release_members THEN
        a := hospitalflow_emergency.active_assignment(h,i.id);
        PERFORM hospitalflow_emergency.require_state(a.id IS NOT NULL,'No active assignment.');
        PERFORM hospitalflow_emergency.release_team(h,a.id);
        PERFORM hospitalflow_emergency.event(h,a.id,'team.released',i.case_id,i.mission_id);
    END IF;
    UPDATE hospitalflow_emergency.incoming_cases SET version=version+1 WHERE id=i.id;
    RETURN hospitalflow_workflow.retain_result(h,'em_resource_release',retry_key,i.id);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.configure_preparation(
    h uuid, definition_code text, kind_value hospitalflow_emergency.preparation_kind, mandatory_value boolean, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_emergency.config_actor(h);
    result uuid := hospitalflow_workflow.claim(h,'em_prep_definition',retry_key,jsonb_build_array(definition_code,kind_value,mandatory_value));
BEGIN
    IF result IS NOT NULL THEN RETURN result; END IF;
    INSERT INTO hospitalflow_emergency.preparation_definitions(hospital_id,department_id,code,kind,mandatory)
    SELECT u.hospital_id,u.department_id,definition_code,kind_value,mandatory_value
    FROM hospitalflow_emergency.receiving_units u WHERE u.hospital_id=h AND (kind_value<>'ROOM' OR u.room_type IS NOT NULL)
    RETURNING id INTO result;
    PERFORM hospitalflow_emergency.require_state(result IS NOT NULL,'Preparation requires a compatible configured receiving unit.');
    PERFORM hospitalflow_emergency.event(h,result,'preparation.configured');
    RETURN hospitalflow_workflow.retain_result(h,'em_prep_definition',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.assign_preparation(
    h uuid, incoming_key uuid, definition_key uuid, staff_key uuid, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases := hospitalflow_emergency.incoming_scope(h,incoming_key,'emergency.team.assign',true);
    a hospitalflow_emergency.team_assignments := hospitalflow_emergency.active_assignment(h,i.id);
    r hospitalflow_emergency.room_reservations := hospitalflow_emergency.active_reservation(h,i.id);
    actor uuid := hospitalflow_care.current_staff(h);
    d hospitalflow_emergency.preparation_definitions%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_emergency.require_sharing(i);
    PERFORM hospitalflow_emergency.require_incoming_operator(i);
    SELECT * INTO d FROM hospitalflow_emergency.preparation_definitions
    WHERE hospital_id=h AND department_id=i.department_id AND id=definition_key;
    PERFORM hospitalflow_emergency.authorize(d.id IS NOT NULL AND EXISTS (
        SELECT 1 FROM hospitalflow_emergency.assigned_members m
        WHERE m.hospital_id=h AND m.assignment_id=a.id AND m.staff_id=staff_key AND m.released_at IS NULL
    ));
    PERFORM hospitalflow_emergency.lock_department(h,staff_key,i.department_id);
    PERFORM hospitalflow_emergency.lock_role(h,staff_key,ARRAY['EMERGENCY_DOCTOR','EMERGENCY_NURSE'],
        'emergency.'||lower(d.kind::text)||'.prepare');
    result := hospitalflow_workflow.claim(h,'em_assign_prep',retry_key,jsonb_build_array(incoming_key,definition_key,staff_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_emergency.require_version(i.version,expected);
    PERFORM hospitalflow_emergency.require_state(d.kind<>'ROOM' OR r.id IS NOT NULL,'Room preparation requires a reservation.');
    INSERT INTO hospitalflow_emergency.preparations(
        hospital_id,department_id,incoming_id,definition_id,assignment_id,assigned_staff_id,reservation_id,assigned_by_staff_id,version)
    VALUES(h,i.department_id,i.id,d.id,a.id,staff_key,CASE WHEN d.kind='ROOM' THEN r.id END,actor,expected+1)
    RETURNING id INTO result;
    UPDATE hospitalflow_emergency.incoming_cases SET version=version+1 WHERE id=i.id;
    PERFORM hospitalflow_emergency.event(h,result,'preparation.assigned',i.case_id,i.mission_id);
    RETURN hospitalflow_workflow.retain_result(h,'em_assign_prep',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.record_preparation(
    h uuid, incoming_key uuid, preparation_key uuid, result_value hospitalflow_emergency.preparation_result, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases := hospitalflow_emergency.incoming_scope(h,incoming_key,'emergency.team.acknowledge',true);
    p hospitalflow_emergency.preparations%ROWTYPE;
    d hospitalflow_emergency.preparation_definitions%ROWTYPE;
    a hospitalflow_emergency.team_assignments := hospitalflow_emergency.active_assignment(h,i.id);
    r hospitalflow_emergency.room_reservations := hospitalflow_emergency.active_reservation(h,i.id);
    result uuid;
BEGIN
    PERFORM hospitalflow_emergency.require_sharing(i);
    SELECT * INTO p FROM hospitalflow_emergency.preparations WHERE hospital_id=h AND incoming_id=i.id AND id=preparation_key;
    SELECT * INTO d FROM hospitalflow_emergency.preparation_definitions WHERE id=p.definition_id;
    PERFORM hospitalflow_emergency.authorize(p.id IS NOT NULL AND p.assignment_id=a.id AND
        p.assigned_staff_id=hospitalflow_emergency.assigned_actor(i,'emergency.'||lower(d.kind::text)||'.prepare'));
    result := hospitalflow_workflow.claim(h,'em_prep_result',retry_key,jsonb_build_array(incoming_key,preparation_key,result_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_emergency.require_version(i.version,expected);
    PERFORM hospitalflow_emergency.require_state((d.kind<>'ROOM' OR r.id=p.reservation_id) AND NOT EXISTS (
        SELECT 1 FROM hospitalflow_emergency.preparations newer WHERE newer.hospital_id=h AND newer.incoming_id=i.id
            AND newer.definition_id=p.definition_id AND newer.version>p.version
    ),'The preparation assignment has been replaced.');
    INSERT INTO hospitalflow_emergency.preparation_results(hospital_id,incoming_id,preparation_id,staff_id,result)
    VALUES(h,i.id,p.id,p.assigned_staff_id,result_value) RETURNING id INTO result;
    UPDATE hospitalflow_emergency.incoming_cases SET version=version+1 WHERE id=i.id;
    PERFORM hospitalflow_emergency.event(h,result,'preparation.'||lower(result_value::text),i.case_id,i.mission_id);
    RETURN hospitalflow_workflow.retain_result(h,'em_prep_result',retry_key,result);
END;
$$;


CREATE FUNCTION hospitalflow_emergency.specialist_eligible(h uuid, staff_key uuid, department uuid, skill uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_emergency.receiving_eligible(h,staff_key,department,'emergency.specialist.respond')
      AND EXISTS (
        SELECT 1 FROM hospitalflow_care.staff_specializations ss
        JOIN hospitalflow_care.professional_specializations ps ON ps.hospital_id=ss.hospital_id AND ps.id=ss.specialization_id
        WHERE ss.hospital_id=h AND ss.staff_id=staff_key AND ss.specialization_id=skill AND ss.ended_at IS NULL AND ps.active
      );
$$;

CREATE FUNCTION hospitalflow_emergency.request_specialist(
    h uuid, incoming_key uuid, skill uuid, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases := hospitalflow_emergency.incoming_scope(h,incoming_key,'emergency.specialist.manage',true);
    actor uuid := hospitalflow_care.current_staff(h);
    result uuid;
BEGIN
    PERFORM hospitalflow_emergency.require_sharing(i);
    PERFORM hospitalflow_emergency.require_incoming_operator(i);
    result := hospitalflow_workflow.claim(h,'em_specialist',retry_key,jsonb_build_array(incoming_key,skill,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_emergency.require_version(i.version,expected);
    PERFORM 1 FROM hospitalflow_care.professional_specializations s WHERE s.hospital_id=h AND s.id=skill AND s.active FOR SHARE;
    PERFORM hospitalflow_emergency.require_state(FOUND,'An active local specialization is required.');
    INSERT INTO hospitalflow_emergency.specialist_requests(hospital_id,incoming_id,specialization_id,requested_by_staff_id)
    VALUES(h,i.id,skill,actor) RETURNING id INTO result;
    UPDATE hospitalflow_emergency.incoming_cases SET version=version+1 WHERE id=i.id;
    PERFORM hospitalflow_emergency.event(h,result,'specialist.requested',i.case_id,i.mission_id);
    RETURN hospitalflow_workflow.retain_result(h,'em_specialist',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.change_specialist(
    h uuid, incoming_key uuid, request_key uuid, desired hospitalflow_emergency.support_status, staff_key uuid,
    expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE permission_code text := CASE WHEN desired IN ('ACCEPTED','RESOLVED') THEN 'emergency.specialist.respond'
    ELSE 'emergency.specialist.manage' END;
    i hospitalflow_emergency.incoming_cases := hospitalflow_emergency.incoming_scope(h,incoming_key,permission_code,true);
    actor uuid := hospitalflow_care.current_staff(h);
    s hospitalflow_emergency.specialist_requests%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_emergency.authorize(i.status='ACKNOWLEDGED' OR
        (i.status='TRANSFERRED' AND desired IN ('RESOLVED','CANCELLED')));
    SELECT * INTO s FROM hospitalflow_emergency.specialist_requests WHERE hospital_id=h AND incoming_id=i.id AND id=request_key;
    PERFORM hospitalflow_emergency.authorize(s.id IS NOT NULL AND
        (desired NOT IN ('ACCEPTED','RESOLVED') OR s.assigned_staff_id=actor));
    IF desired IN ('ASSIGNED','CANCELLED') THEN
        PERFORM hospitalflow_emergency.require_incoming_operator(i);
    END IF;
    result := hospitalflow_workflow.claim(h,'em_specialist_change',retry_key,jsonb_build_array(incoming_key,request_key,desired,staff_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_emergency.require_version(s.version,expected);
    PERFORM hospitalflow_emergency.require_state(
        (desired='ASSIGNED' AND s.status='REQUESTED' AND staff_key IS NOT NULL)
        OR (desired='ACCEPTED' AND s.status='ASSIGNED' AND staff_key IS NULL)
        OR (desired='RESOLVED' AND s.status='ACCEPTED' AND staff_key IS NULL)
        OR (desired='CANCELLED' AND s.status IN ('REQUESTED','ASSIGNED','ACCEPTED') AND staff_key IS NULL),
        'Invalid specialist support transition.');
    IF desired IN ('ASSIGNED','ACCEPTED') THEN
        staff_key := COALESCE(staff_key,actor);
        PERFORM hospitalflow_emergency.lock_role(h,staff_key,ARRAY['EMERGENCY_DOCTOR','EMERGENCY_NURSE'],'emergency.specialist.respond');
        PERFORM hospitalflow_emergency.lock_department(h,staff_key,i.department_id);
        PERFORM 1 FROM hospitalflow_care.staff_specializations ss
        JOIN hospitalflow_care.professional_specializations ps ON ps.hospital_id=ss.hospital_id AND ps.id=ss.specialization_id
        WHERE ss.hospital_id=h AND ss.staff_id=staff_key AND ss.specialization_id=s.specialization_id
            AND ss.ended_at IS NULL AND ps.active FOR SHARE OF ss,ps;
        PERFORM hospitalflow_emergency.require_state(FOUND,'An actively qualified specialist is required.');
    END IF;
    UPDATE hospitalflow_emergency.specialist_requests SET status=desired,version=version+1,
        assigned_staff_id=COALESCE(staff_key,assigned_staff_id),
        accepted_at=CASE WHEN desired='ACCEPTED' THEN clock_timestamp() ELSE accepted_at END WHERE id=s.id;
    UPDATE hospitalflow_emergency.incoming_cases SET version=version+1 WHERE id=i.id;
    PERFORM hospitalflow_emergency.event(h,s.id,'specialist.'||lower(desired::text),i.case_id,i.mission_id);
    RETURN hospitalflow_workflow.retain_result(h,'em_specialist_change',retry_key,s.id);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.readiness_hash(i hospitalflow_emergency.incoming_cases, as_of timestamptz)
RETURNS text LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE a hospitalflow_emergency.team_assignments := hospitalflow_emergency.active_assignment(i.hospital_id,i.id);
    r hospitalflow_emergency.room_reservations := hospitalflow_emergency.active_reservation(i.hospital_id,i.id);
    unit hospitalflow_emergency.receiving_units%ROWTYPE;
    m record;
    d record;
    s record;
    inputs jsonb := jsonb_build_array(a.id,r.id);
    supported boolean := false;
BEGIN
    IF i.status<>'ACKNOWLEDGED' OR a.id IS NULL THEN RETURN NULL; END IF;
    SELECT * INTO STRICT unit FROM hospitalflow_emergency.receiving_units WHERE hospital_id=i.hospital_id;
    IF unit.room_type IS NOT NULL AND NOT hospitalflow_emergency.room_eligible(i.hospital_id,i.department_id,r.room_id) THEN
        RETURN NULL;
    END IF;
    FOR m IN
        SELECT tm AS member,am.id,am.acknowledged_at,av.id AS availability_id,av.available_until
        FROM hospitalflow_emergency.team_members tm
        LEFT JOIN hospitalflow_emergency.assigned_members am ON am.hospital_id=tm.hospital_id
            AND am.assignment_id=a.id AND am.member_id=tm.id AND am.released_at IS NULL
        LEFT JOIN LATERAL hospitalflow_emergency.latest_availability(tm.hospital_id,tm.staff_id) av ON true
        WHERE tm.hospital_id=i.hospital_id AND tm.team_id=a.team_id AND tm.required AND tm.ended_at IS NULL ORDER BY tm.id
    LOOP
        IF m.id IS NULL OR m.acknowledged_at IS NULL OR m.available_until IS NULL OR m.available_until<=as_of
            OR NOT hospitalflow_emergency.member_eligible(m.member) THEN RETURN NULL; END IF;
        inputs := inputs||jsonb_build_array(m.id,m.availability_id);
    END LOOP;
    FOR d IN
        SELECT def.kind,p.id,p.assignment_id,p.reservation_id,pr.result
        FROM hospitalflow_emergency.preparation_definitions def
        LEFT JOIN LATERAL (SELECT cp.* FROM hospitalflow_emergency.preparations cp
            WHERE cp.hospital_id=i.hospital_id AND cp.incoming_id=i.id AND cp.definition_id=def.id ORDER BY cp.version DESC LIMIT 1) p ON true
        LEFT JOIN hospitalflow_emergency.preparation_results pr ON pr.preparation_id=p.id
        WHERE def.hospital_id=i.hospital_id AND def.department_id=i.department_id AND def.mandatory ORDER BY def.id
    LOOP
        IF d.result IS DISTINCT FROM 'PASS' OR d.assignment_id IS DISTINCT FROM a.id OR
            (d.kind='ROOM' AND d.reservation_id IS DISTINCT FROM r.id) THEN RETURN NULL; END IF;
        inputs := inputs||jsonb_build_array(d.id);
    END LOOP;
    IF unit.specialist_required THEN
        FOR s IN SELECT sr.* FROM hospitalflow_emergency.specialist_requests sr
            WHERE sr.hospital_id=i.hospital_id AND sr.incoming_id=i.id AND sr.status<>'CANCELLED' ORDER BY sr.id
        LOOP
            IF s.status NOT IN ('ACCEPTED','RESOLVED') OR (s.status='ACCEPTED' AND NOT hospitalflow_emergency.specialist_eligible(
                i.hospital_id,s.assigned_staff_id,i.department_id,s.specialization_id)) THEN RETURN NULL; END IF;
            inputs := inputs||jsonb_build_array(s.id,s.version);
            supported := true;
        END LOOP;
        IF NOT supported THEN RETURN NULL; END IF;
    END IF;
    RETURN encode(sha256(convert_to(inputs::text,'UTF8')),'hex');
END;
$$;

CREATE FUNCTION hospitalflow_emergency.is_ready(i hospitalflow_emergency.incoming_cases, as_of timestamptz)
RETURNS boolean LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE proof text := hospitalflow_emergency.readiness_hash(i,as_of);
BEGIN
    RETURN proof IS NOT NULL AND proof=(SELECT r.prerequisite_hash FROM hospitalflow_emergency.readiness_attestations r
        WHERE r.hospital_id=i.hospital_id AND r.incoming_id=i.id ORDER BY r.incoming_version DESC LIMIT 1);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.confirm_readiness(h uuid, incoming_key uuid, expected integer, retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases := hospitalflow_emergency.incoming_scope(h,incoming_key,'emergency.readiness.confirm',true);
    actor uuid := hospitalflow_emergency.assigned_actor(i,'emergency.readiness.confirm');
    a hospitalflow_emergency.team_assignments := hospitalflow_emergency.active_assignment(h,i.id);
    result uuid;
    proof text;
BEGIN
    PERFORM hospitalflow_emergency.require_sharing(i);
    result := hospitalflow_workflow.claim(h,'em_ready',retry_key,jsonb_build_array(incoming_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_emergency.require_version(i.version,expected);
    proof := hospitalflow_emergency.readiness_hash(i,clock_timestamp());
    PERFORM hospitalflow_emergency.require_state(proof IS NOT NULL,'Required staff, preparation, or specialist evidence is missing.');
    INSERT INTO hospitalflow_emergency.readiness_attestations(
        hospital_id,incoming_id,assignment_id,staff_id,incoming_version,prerequisite_hash)
    VALUES(h,i.id,a.id,actor,expected+1,proof) RETURNING id INTO result;
    UPDATE hospitalflow_emergency.incoming_cases SET version=version+1 WHERE id=i.id;
    PERFORM hospitalflow_emergency.event(h,result,'readiness.confirmed',i.case_id,i.mission_id);
    RETURN hospitalflow_workflow.retain_result(h,'em_ready',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.observe_arrival(
    h uuid, incoming_key uuid, observation_value hospitalflow_emergency.arrival_kind, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases := hospitalflow_emergency.incoming_scope(h,incoming_key,'emergency.arrival.confirm',true);
    actor uuid := hospitalflow_care.current_staff(h);
    m hospitalflow_ambulance.missions%ROWTYPE;
    prior hospitalflow_emergency.arrival_kind;
    result uuid;
BEGIN
    PERFORM hospitalflow_emergency.require_sharing(i);
    PERFORM hospitalflow_emergency.require_incoming_operator(i);
    result := hospitalflow_workflow.claim(h,'em_arrival',retry_key,jsonb_build_array(incoming_key,observation_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_emergency.require_version(i.version,expected);
    SELECT * INTO STRICT m FROM hospitalflow_ambulance.missions WHERE hospital_id=i.sender_hospital_id AND id=i.mission_id;
    SELECT o.observation INTO prior FROM hospitalflow_emergency.arrival_observations o WHERE o.hospital_id=h AND o.incoming_id=i.id
    ORDER BY o.observed_version DESC LIMIT 1;
    PERFORM hospitalflow_emergency.require_state(m.status IN ('PICKED_UP','TRANSPORTING','AT_HOSPITAL','HANDOVER_PENDING')
        AND observation_value IS DISTINCT FROM prior,'An active approach or reception and new arrival evidence are required.');
    INSERT INTO hospitalflow_emergency.arrival_observations(hospital_id,incoming_id,staff_id,observed_version,
        observation,declared_phase,ready_at_observation)
    VALUES(h,i.id,actor,expected+1,observation_value,m.status,COALESCE(hospitalflow_emergency.is_ready(i,clock_timestamp()),false))
    RETURNING id INTO result;
    UPDATE hospitalflow_emergency.incoming_cases SET version=version+1 WHERE id=i.id;
    PERFORM hospitalflow_emergency.event(h,result,'arrival.'||lower(observation_value::text),i.case_id,i.mission_id);
    RETURN hospitalflow_workflow.retain_result(h,'em_arrival',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.submitted_handover(i hospitalflow_emergency.incoming_cases)
RETURNS hospitalflow_ambulance.handovers LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE handover hospitalflow_ambulance.handovers%ROWTYPE;
BEGIN
    SELECT ho.* INTO handover FROM hospitalflow_ambulance.handovers ho
    JOIN hospitalflow_ambulance.missions m ON m.hospital_id=ho.hospital_id AND m.id=ho.mission_id
    WHERE ho.hospital_id=i.sender_hospital_id AND ho.mission_id=i.mission_id AND ho.destination_id=i.destination_id
        AND ho.submitted_at IS NOT NULL AND m.status='HANDOVER_PENDING';
    PERFORM hospitalflow_emergency.require_state(handover.id IS NOT NULL,'A submitted handover for the effective destination is required.');
    RETURN handover;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.latest_handover(incoming_key uuid)
RETURNS hospitalflow_emergency.handover_versions LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT v FROM hospitalflow_emergency.handover_versions v WHERE v.incoming_id=incoming_key ORDER BY v.version DESC LIMIT 1;
$$;

CREATE FUNCTION hospitalflow_emergency.review_handover(
    h uuid, incoming_key uuid, action_value hospitalflow_emergency.review_action, reason_value hospitalflow_emergency.review_reason,
    handover_revision integer, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases := hospitalflow_emergency.incoming_scope(h,incoming_key,'emergency.handover.review',true);
    actor uuid := hospitalflow_emergency.assigned_actor(i,'emergency.handover.review');
    handover hospitalflow_ambulance.handovers;
    v hospitalflow_emergency.handover_versions;
    result uuid;
BEGIN
    PERFORM hospitalflow_emergency.require_sharing(i);
    result := hospitalflow_workflow.claim(h,'em_review',retry_key,
        jsonb_build_array(incoming_key,action_value,reason_value,handover_revision,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_emergency.require_version(i.version,expected);
    handover := hospitalflow_emergency.submitted_handover(i);
    v := hospitalflow_emergency.latest_handover(i.id);
    PERFORM hospitalflow_emergency.require_version(COALESCE(v.version,1),handover_revision);
    IF v.id IS NULL THEN
        INSERT INTO hospitalflow_emergency.handover_versions(incoming_id,sender_hospital_id,mission_id,destination_id,
            handover_id,encounter_id,version,staff_id,recorded_at)
        VALUES(i.id,i.sender_hospital_id,i.mission_id,i.destination_id,handover.id,handover.encounter_id,1,
            handover.submitted_by_staff_id,handover.submitted_at) RETURNING * INTO v;
    END IF;
    INSERT INTO hospitalflow_emergency.handover_reviews(hospital_id,incoming_id,handover_version_id,staff_id,
        action,reason,incoming_version)
    VALUES(h,i.id,v.id,actor,action_value,reason_value,expected+1) RETURNING id INTO result;
    UPDATE hospitalflow_emergency.incoming_cases SET version=version+1 WHERE id=i.id;
    PERFORM hospitalflow_emergency.event(h,result,'handover.'||lower(action_value::text),i.case_id,i.mission_id);
    RETURN hospitalflow_workflow.retain_result(h,'em_review',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.clarify_handover(
    h uuid, incoming_key uuid, handover_revision integer, answer_value hospitalflow_emergency.clarification_answer,
    expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases%ROWTYPE;
    actor uuid := hospitalflow_care.current_staff(h);
    v hospitalflow_emergency.handover_versions;
    d hospitalflow_ambulance.destinations;
    result uuid;
BEGIN
    SELECT * INTO i FROM hospitalflow_emergency.incoming_cases WHERE id=incoming_key AND sender_hospital_id=h;
    PERFORM hospitalflow_emergency.authorize(i.id IS NOT NULL AND
        hospitalflow_ambulance.mission_crew(h,i.mission_id,'ambulance.handover.submit',true));
    PERFORM hospitalflow_emergency.sender_gate(h,true);
    PERFORM hospitalflow_emergency.receiving_gate(i.hospital_id,true);
    PERFORM hospitalflow_emergency.lock_role(h,actor,ARRAY['PARAMEDIC','EMERGENCY_DOCTOR','EMERGENCY_NURSE'],'ambulance.handover.submit');
    SELECT * INTO STRICT i FROM hospitalflow_emergency.incoming_cases WHERE id=incoming_key;
    d := hospitalflow_ambulance.current_destination(h,i.mission_id);
    PERFORM hospitalflow_emergency.authorize(d.id=i.destination_id AND
        hospitalflow_ambulance.mission_crew(h,i.mission_id,'ambulance.handover.submit',true));
    PERFORM hospitalflow_emergency.require_sharing(i);
    result := hospitalflow_workflow.claim(h,'em_clarify',retry_key,jsonb_build_array(incoming_key,handover_revision,answer_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_emergency.require_version(i.version,expected);
    PERFORM hospitalflow_emergency.submitted_handover(i);
    v := hospitalflow_emergency.latest_handover(i.id);
    PERFORM hospitalflow_emergency.require_version(v.version,handover_revision);
    PERFORM hospitalflow_emergency.require_state(answer_value IS NOT NULL AND EXISTS (
        SELECT 1 FROM hospitalflow_emergency.handover_reviews r WHERE r.handover_version_id=v.id AND r.action='CLARIFICATION_REQUIRED'
    ),'A current clarification request is required.');
    INSERT INTO hospitalflow_emergency.handover_versions(incoming_id,sender_hospital_id,mission_id,destination_id,
        handover_id,encounter_id,version,staff_id,answer)
    VALUES(i.id,h,i.mission_id,i.destination_id,v.handover_id,v.encounter_id,v.version+1,actor,answer_value)
    RETURNING id INTO result;
    UPDATE hospitalflow_emergency.incoming_cases SET version=version+1 WHERE id=i.id;
    PERFORM hospitalflow_emergency.event(h,result,'handover.clarified',i.case_id,i.mission_id);
    IF h<>i.hospital_id THEN
        PERFORM hospitalflow_emergency.event(i.hospital_id,result,'handover.clarified',i.case_id,i.mission_id);
    END IF;
    RETURN hospitalflow_workflow.retain_result(h,'em_clarify',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.accept_handover(
    h uuid, incoming_key uuid, handover_revision integer, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases := hospitalflow_emergency.incoming_scope(h,incoming_key,'emergency.handover.accept',true);
    actor uuid := hospitalflow_emergency.assigned_actor(i,'emergency.handover.accept');
    ho hospitalflow_ambulance.handovers;
    v hospitalflow_emergency.handover_versions;
    a hospitalflow_emergency.arrival_observations%ROWTYPE;
    p hospitalflow_ambulance.prehospital_encounters%ROWTYPE;
    last_review hospitalflow_emergency.handover_reviews%ROWTYPE;
    patient_key uuid;
    encounter_key uuid;
    result uuid;
BEGIN
    PERFORM hospitalflow_emergency.lock_role(h,actor,ARRAY['EMERGENCY_DOCTOR'],'emergency.responsibility.transfer');
    PERFORM hospitalflow_emergency.authorize(i.status IN ('ACKNOWLEDGED','TRANSFERRED'));
    result := hospitalflow_workflow.claim(h,'em_transfer',retry_key,jsonb_build_array(incoming_key,handover_revision,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_emergency.require_version(i.version,expected);
    PERFORM hospitalflow_emergency.require_sharing(i);
    ho := hospitalflow_emergency.submitted_handover(i);
    v := hospitalflow_emergency.latest_handover(i.id);
    PERFORM hospitalflow_emergency.require_version(v.version,handover_revision);
    SELECT * INTO last_review FROM hospitalflow_emergency.handover_reviews r
    WHERE r.hospital_id=h AND r.incoming_id=i.id AND r.handover_version_id=v.id
    ORDER BY r.incoming_version DESC LIMIT 1;
    SELECT * INTO a FROM hospitalflow_emergency.arrival_observations o WHERE o.hospital_id=h AND o.incoming_id=i.id
    ORDER BY o.observed_version DESC LIMIT 1;
    PERFORM hospitalflow_emergency.require_state(last_review.staff_id=actor AND last_review.action='REVIEWED'
        AND a.observation='OBSERVED' AND v.answer IS DISTINCT FROM 'UNABLE_TO_CLARIFY' AND NOT EXISTS (
            SELECT 1 FROM hospitalflow_emergency.handover_reviews r
            WHERE r.handover_version_id=v.id AND r.action='CLARIFICATION_REQUIRED'
        ),'Current review, resolved clarification and observed arrival are required.');
    SELECT * INTO STRICT p FROM hospitalflow_ambulance.prehospital_encounters
    WHERE hospital_id=i.sender_hospital_id AND mission_id=i.mission_id AND id=v.encounter_id;
    IF h=i.sender_hospital_id THEN
        SELECT id INTO patient_key FROM hospitalflow_care.patients WHERE hospital_id=h AND id=p.patient_id AND status='ACTIVE' FOR SHARE;
        PERFORM hospitalflow_emergency.require_state(patient_key IS NOT NULL,'The source identity requires reconciliation.');
    ELSE
        INSERT INTO hospitalflow_care.patients(hospital_id,record_code)
        VALUES(h,'EDP-'||upper(left(replace(gen_random_uuid()::text,'-',''),28))) RETURNING id INTO patient_key;
    END IF;
    INSERT INTO hospitalflow_care.encounters(hospital_id,patient_id,registered_by_staff_id,encounter_code,encounter_type)
    VALUES(h,patient_key,actor,'EDE-'||upper(left(replace(gen_random_uuid()::text,'-',''),28)),'EMERGENCY')
    RETURNING id INTO encounter_key;
    INSERT INTO hospitalflow_emergency.responsibility_transfers(
        hospital_id,incoming_id,sender_hospital_id,mission_id,destination_id,handover_id,handover_version_id,
        source_encounter_id,source_patient_id,sending_staff_id,receiving_staff_id,patient_id,encounter_id,arrival_id,transferred_at)
    VALUES(h,i.id,i.sender_hospital_id,i.mission_id,i.destination_id,ho.id,v.id,p.id,p.patient_id,ho.submitted_by_staff_id,
        actor,patient_key,encounter_key,a.id,clock_timestamp()) RETURNING id INTO result;
    UPDATE hospitalflow_emergency.incoming_cases SET status='TRANSFERRED',ended_at=clock_timestamp(),version=version+1 WHERE id=i.id;
    PERFORM hospitalflow_emergency.event(h,result,'handover.accepted',i.case_id,i.mission_id);
    PERFORM hospitalflow_emergency.event(h,result,'responsibility.transferred',i.case_id,i.mission_id);
    IF h<>i.sender_hospital_id THEN
        PERFORM hospitalflow_emergency.event(i.sender_hospital_id,result,'responsibility.transferred',i.case_id,i.mission_id);
    END IF;
    RETURN hospitalflow_workflow.retain_result(h,'em_transfer',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.complete_transport(h uuid, mission_key uuid, expected integer, retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    actor uuid := hospitalflow_ambulance.enter_mutation(h,'ambulance.mission.complete');
    m hospitalflow_ambulance.missions := hospitalflow_ambulance.lock_mission(h,mission_key);
    a hospitalflow_ambulance.mission_assignments;
    x hospitalflow_emergency.responsibility_transfers%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_emergency.authorize(actor IS NOT NULL AND (
        hospitalflow_ambulance.mission_crew(h,m.id,'ambulance.mission.complete',true) OR (m.status='COMPLETED'
        AND hospitalflow_ambulance.was_mission_crew(h,m.id,'ambulance.mission.complete',true,'COMPLETED'))
    ));
    PERFORM hospitalflow_emergency.lock_role(h,actor,ARRAY['PARAMEDIC','EMERGENCY_DOCTOR','EMERGENCY_NURSE'],'ambulance.mission.complete');
    result := hospitalflow_workflow.claim(h,'em_complete_transport',retry_key,jsonb_build_array(mission_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_emergency.require_version(m.version,expected);
    SELECT * INTO x FROM hospitalflow_emergency.responsibility_transfers WHERE sender_hospital_id=h AND mission_id=m.id;
    PERFORM hospitalflow_emergency.require_state(m.status='HANDOVER_PENDING' AND x.id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM hospitalflow_ambulance.support_requests r WHERE r.hospital_id=h AND r.mission_id=m.id AND r.withdrawn_at IS NULL
    ),'Committed transfer and closed mission support are required.');
    a := hospitalflow_ambulance.current_assignment(h,m.id);
    PERFORM hospitalflow_emergency.require_state(a.id IS NOT NULL,'Transport must retain its ambulance assignment until completion.');
    PERFORM hospitalflow_ambulance.change_status(m,'COMPLETED',NULL);
    PERFORM hospitalflow_ambulance.release_assignment(a,'COMPLETED',NULL);
    PERFORM hospitalflow_emergency.event(h,m.id,'mission.completed',
        (SELECT l.case_id FROM hospitalflow_emergency.case_missions l WHERE l.hospital_id=h AND l.mission_id=m.id),m.id);
    RETURN hospitalflow_workflow.retain_result(h,'em_complete_transport',retry_key,m.id);
END;
$$;


CREATE FUNCTION hospitalflow_emergency.message_actor(
    h uuid, case_key uuid, mission_key uuid, i hospitalflow_emergency.incoming_cases,
    context_value hospitalflow_emergency.message_audience, write_intent boolean
) RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid;
    m hospitalflow_ambulance.missions%ROWTYPE;
BEGIN
    IF context_value='RECEIVING' THEN
        i := hospitalflow_emergency.incoming_scope(h,i.id,'emergency.communication',write_intent);
        PERFORM hospitalflow_emergency.require_sharing(i);
        PERFORM hospitalflow_emergency.authorize(i.case_id=case_key AND i.mission_id=mission_key);
        RETURN hospitalflow_emergency.assigned_actor(i,'emergency.communication');
    ELSIF context_value='DISPATCH' THEN
        actor := hospitalflow_emergency.dispatch_actor(h,'emergency.communication',write_intent);
        PERFORM hospitalflow_emergency.case_for_dispatch(h,case_key,actor);
        SELECT * INTO m FROM hospitalflow_ambulance.missions WHERE hospital_id=h AND id=mission_key;
        PERFORM hospitalflow_emergency.authorize(hospitalflow_ambulance.dispatch_scope(m,'ambulance.mission.read.assigned'));
    ELSE
        PERFORM hospitalflow_emergency.authorize(context_value='CREW' AND
            hospitalflow_ambulance.mission_crew(h,mission_key,'ambulance.mission.read.assigned'));
        PERFORM hospitalflow_emergency.sender_gate(h,write_intent);
        actor := hospitalflow_care.current_staff(h);
        PERFORM hospitalflow_emergency.lock_role(h,actor,
            ARRAY['AMBULANCE_DRIVER','PARAMEDIC','EMERGENCY_DOCTOR','EMERGENCY_NURSE'],'emergency.communication');
        PERFORM hospitalflow_emergency.authorize(hospitalflow_ambulance.mission_crew(h,mission_key,'ambulance.mission.read.assigned'));
    END IF;
    PERFORM hospitalflow_emergency.authorize(EXISTS (
        SELECT 1 FROM hospitalflow_emergency.case_missions l WHERE l.hospital_id=h AND l.case_id=case_key AND l.mission_id=mission_key
    ));
    IF i.id IS NOT NULL THEN
        PERFORM hospitalflow_emergency.authorize(i.sender_hospital_id=h AND i.case_id=case_key AND i.mission_id=mission_key);
        PERFORM hospitalflow_emergency.receiving_gate(i.hospital_id,write_intent);
        SELECT * INTO STRICT i FROM hospitalflow_emergency.incoming_cases WHERE id=i.id;
        PERFORM hospitalflow_emergency.authorize(i.destination_id=(hospitalflow_ambulance.current_destination(h,mission_key)).id);
        PERFORM hospitalflow_emergency.require_sharing(i);
    END IF;
    RETURN actor;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.send_message(
    h uuid, case_key uuid, mission_key uuid, incoming_key uuid, context_value hospitalflow_emergency.message_audience,
    recipient hospitalflow_emergency.message_audience, kind_value hospitalflow_emergency.message_kind,
    expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases%ROWTYPE;
    actor uuid;
    result uuid;
    origin uuid;
    recipient_h uuid;
BEGIN
    IF incoming_key IS NOT NULL THEN
        SELECT * INTO i FROM hospitalflow_emergency.incoming_cases WHERE id=incoming_key AND h IN (hospital_id,sender_hospital_id);
        PERFORM hospitalflow_emergency.authorize(i.id IS NOT NULL);
    END IF;
    actor := hospitalflow_emergency.message_actor(h,case_key,mission_key,i,context_value,true);
    origin := COALESCE(i.sender_hospital_id,h);
    recipient_h := CASE WHEN recipient='RECEIVING' THEN i.hospital_id ELSE origin END;
    result := hospitalflow_workflow.claim(h,'em_message_send',retry_key,
        jsonb_build_array(case_key,mission_key,incoming_key,context_value,recipient,kind_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_emergency.require_version(
        (SELECT m.version FROM hospitalflow_ambulance.missions m WHERE m.hospital_id=origin AND m.id=mission_key),expected);
    PERFORM hospitalflow_emergency.require_state(EXISTS (
        SELECT 1 FROM hospitalflow_ambulance.mission_assignments a
        WHERE a.hospital_id=origin AND a.mission_id=mission_key AND a.ended_at IS NULL
    ),'An active mission coordination context is required.');
    INSERT INTO hospitalflow_emergency.messages(
        sender_hospital_id,staff_id,mission_hospital_id,case_id,mission_id,incoming_id,destination_id,sender_context,audience,kind)
    VALUES(h,actor,origin,case_key,mission_key,i.id,i.destination_id,context_value,recipient,kind_value) RETURNING id INTO result;
    PERFORM hospitalflow_emergency.event(h,result,'communication.recorded',case_key,mission_key);
    IF h<>recipient_h THEN
        PERFORM hospitalflow_emergency.event(recipient_h,result,'communication.available',case_key,mission_key);
    END IF;
    RETURN hospitalflow_workflow.retain_result(h,'em_message_send',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.acknowledge_message(h uuid, message_key uuid, retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE m hospitalflow_emergency.messages%ROWTYPE;
    i hospitalflow_emergency.incoming_cases%ROWTYPE;
    actor uuid;
    result uuid;
BEGIN
    SELECT * INTO m FROM hospitalflow_emergency.messages WHERE id=message_key;
    SELECT * INTO i FROM hospitalflow_emergency.incoming_cases WHERE id=m.incoming_id;
    PERFORM hospitalflow_emergency.authorize(m.id IS NOT NULL AND h=
        CASE WHEN m.audience='RECEIVING' THEN i.hospital_id ELSE m.mission_hospital_id END);
    actor := hospitalflow_emergency.message_actor(h,m.case_id,m.mission_id,i,m.audience,true);
    result := hospitalflow_workflow.claim(h,'em_message_ack',retry_key,jsonb_build_array(message_key));
    IF result IS NOT NULL THEN RETURN result; END IF;
    INSERT INTO hospitalflow_emergency.message_acknowledgments(message_id,hospital_id,staff_id)
    VALUES(m.id,h,actor) RETURNING id INTO result;
    PERFORM hospitalflow_emergency.event(h,m.id,'communication.acknowledged',m.case_id,m.mission_id);
    RETURN hospitalflow_workflow.retain_result(h,'em_message_ack',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.read_messages(
    h uuid, case_key uuid, mission_key uuid, incoming_key uuid, context_value hospitalflow_emergency.message_audience, max_rows integer
) RETURNS TABLE(message_id uuid,origin text,audience text,kind text,recorded_at text,acknowledged_at text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases%ROWTYPE;
    actor uuid;
BEGIN
    IF incoming_key IS NOT NULL THEN
        SELECT * INTO i FROM hospitalflow_emergency.incoming_cases WHERE id=incoming_key AND h IN (hospital_id,sender_hospital_id);
        PERFORM hospitalflow_emergency.authorize(i.id IS NOT NULL);
    END IF;
    actor := hospitalflow_emergency.message_actor(h,case_key,mission_key,i,context_value,false);
    PERFORM hospitalflow_emergency.require_state(max_rows BETWEEN 1 AND 100,'Invalid communication page size.');
    RETURN QUERY SELECT m.id,m.sender_context::text,m.audience::text,m.kind::text,
        hospitalflow_ambulance.utc_text(m.created_at),hospitalflow_ambulance.utc_text(a.acknowledged_at)
    FROM hospitalflow_emergency.messages m LEFT JOIN hospitalflow_emergency.message_acknowledgments a ON a.message_id=m.id
    WHERE m.mission_hospital_id=COALESCE(i.sender_hospital_id,h) AND m.case_id=case_key AND m.mission_id=mission_key
        AND m.incoming_id IS NOT DISTINCT FROM i.id AND (m.audience=context_value OR
            (m.sender_context=context_value AND m.staff_id=actor))
    ORDER BY m.created_at DESC,m.id DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.dispatch_cases(h uuid, active_only boolean, max_rows integer)
RETURNS TABLE(case_id uuid,reference text,status text,priority text,version integer,created_at text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_emergency.dispatch_actor(h,'emergency.case.read',false);
BEGIN
    PERFORM hospitalflow_emergency.require_state(active_only IS NOT NULL AND max_rows BETWEEN 1 AND 100,'Invalid dispatch page.');
    RETURN QUERY SELECT c.id,c.reference::text,c.status::text,c.priority::text,c.version,hospitalflow_ambulance.utc_text(c.created_at)
    FROM hospitalflow_emergency.cases c WHERE c.hospital_id=h AND c.opened_by_staff_id=actor
        AND (NOT active_only OR c.closed_at IS NULL) ORDER BY c.created_at DESC,c.id DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.read_incident(h uuid, case_key uuid)
RETURNS TABLE(location_id uuid,revision integer,source text,latitude numeric,longitude numeric,accuracy_meters integer,
    description text,recorded_at text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_emergency.dispatch_actor(h,'emergency.case.read',false);
BEGIN
    PERFORM hospitalflow_emergency.case_for_dispatch(h,case_key,actor);
    RETURN QUERY SELECT l.id,l.revision,l.source::text,l.latitude,l.longitude,l.accuracy_meters,l.description::text,
        hospitalflow_ambulance.utc_text(l.recorded_at) FROM hospitalflow_emergency.incident_locations l
    WHERE l.hospital_id=h AND l.case_id=case_key ORDER BY l.revision DESC LIMIT 1;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.case_progress(h uuid, case_key uuid)
RETURNS TABLE(mission_id uuid,status text,version integer,destination_id uuid,incoming_id uuid,assigned_location_id uuid,
    open_support integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_emergency.dispatch_actor(h,'emergency.case.read',false);
BEGIN
    PERFORM hospitalflow_emergency.case_for_dispatch(h,case_key,actor);
    RETURN QUERY SELECT m.id,m.status::text,m.version,d.id,i.id,l.location_id,
        (SELECT count(*)::integer FROM hospitalflow_ambulance.support_requests s
            WHERE s.hospital_id=h AND s.mission_id=m.id AND s.withdrawn_at IS NULL)
    FROM hospitalflow_emergency.case_missions l
    JOIN hospitalflow_ambulance.missions m ON m.hospital_id=l.hospital_id AND m.id=l.mission_id
    LEFT JOIN LATERAL hospitalflow_ambulance.current_destination(h,m.id) d ON true
    LEFT JOIN hospitalflow_emergency.incoming_cases i ON i.sender_hospital_id=h AND i.mission_id=m.id AND i.destination_id=d.id
    WHERE l.hospital_id=h AND l.case_id=case_key ORDER BY l.linked_at,m.id;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.case_timeline(h uuid, case_key uuid, max_rows integer)
RETURNS TABLE(event_id uuid,event_type text,resource_id uuid,created_at text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_emergency.dispatch_actor(h,'emergency.audit.read',false);
BEGIN
    PERFORM hospitalflow_emergency.case_for_dispatch(h,case_key,actor);
    PERFORM hospitalflow_emergency.require_state(max_rows BETWEEN 1 AND 100,'Invalid timeline page size.');
    RETURN QUERY SELECT e.id,e.event_type::text,e.resource_id,hospitalflow_ambulance.utc_text(e.created_at)
    FROM hospitalflow_workflow.workflow_events e WHERE e.hospital_id=h AND (
        (e.event_type LIKE 'emergency.%' AND e.details->>'caseId'=case_key::text)
        OR (e.event_type LIKE 'ambulance.mission.%' AND EXISTS (
            SELECT 1 FROM hospitalflow_emergency.case_missions l
            WHERE l.hospital_id=h AND l.case_id=case_key AND l.mission_id::text=e.details->>'missionId'
        ))
    ) ORDER BY e.created_at DESC,e.id DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.receiving_dashboard(h uuid, active_only boolean, max_rows integer)
RETURNS TABLE(incoming_id uuid,status text,version integer,created_at text,acknowledged_at text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE unit hospitalflow_emergency.receiving_units%ROWTYPE;
BEGIN
    SELECT * INTO unit FROM hospitalflow_emergency.receiving_units WHERE hospital_id=h;
    PERFORM hospitalflow_emergency.authorize(hospitalflow_emergency.receiving_eligible(
        h,hospitalflow_care.current_staff(h),unit.department_id,'emergency.incoming.read'));
    PERFORM hospitalflow_emergency.receiving_gate(h,false);
    PERFORM hospitalflow_emergency.receiving_actor(h,unit.department_id,'emergency.incoming.read');
    PERFORM hospitalflow_emergency.require_state(active_only IS NOT NULL AND max_rows BETWEEN 1 AND 100,'Invalid incoming page.');
    RETURN QUERY SELECT i.id,i.status::text,i.version,hospitalflow_ambulance.utc_text(i.created_at),
        hospitalflow_ambulance.utc_text(i.acknowledged_at) FROM hospitalflow_emergency.incoming_cases i
    WHERE i.hospital_id=h AND i.department_id=unit.department_id
        AND (NOT active_only OR i.ended_at IS NULL) ORDER BY i.created_at DESC,i.id DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.receiving_resources(h uuid, max_rows integer)
RETURNS TABLE(staff_id uuid,available_until text,exclusive_assignment boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE unit hospitalflow_emergency.receiving_units%ROWTYPE;
BEGIN
    SELECT * INTO unit FROM hospitalflow_emergency.receiving_units WHERE hospital_id=h;
    PERFORM hospitalflow_emergency.authorize(hospitalflow_emergency.receiving_eligible(
        h,hospitalflow_care.current_staff(h),unit.department_id,'emergency.team.assign'));
    PERFORM hospitalflow_emergency.receiving_gate(h,false);
    PERFORM hospitalflow_emergency.receiving_actor(h,unit.department_id,'emergency.team.assign');
    PERFORM hospitalflow_emergency.require_state(max_rows BETWEEN 1 AND 100,'Invalid staff page size.');
    RETURN QUERY SELECT s.id,hospitalflow_ambulance.utc_text(av.available_until),am.id IS NOT NULL
    FROM hospitalflow_care.staff s
    JOIN LATERAL hospitalflow_emergency.latest_availability(h,s.id) av ON av.available_until>clock_timestamp()
    LEFT JOIN hospitalflow_emergency.assigned_members am ON am.hospital_id=h AND am.staff_id=s.id AND am.released_at IS NULL
    WHERE s.hospital_id=h AND hospitalflow_emergency.receiving_eligible(h,s.id,unit.department_id,'emergency.team.acknowledge')
    ORDER BY av.available_until,s.id LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.incoming_progress(h uuid, incoming_key uuid)
RETURNS TABLE(status text,version integer,mission_phase text,mission_version integer,team_assignment_id uuid,
    room_reservation_id uuid,ready boolean,arrival text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases := hospitalflow_emergency.incoming_scope(h,incoming_key,'emergency.incoming.acknowledge',false);
BEGIN
    PERFORM hospitalflow_emergency.require_sharing(i);
    PERFORM hospitalflow_emergency.require_incoming_operator(i);
    RETURN QUERY
    SELECT i.status::text,i.version,m.status::text,m.version,t.id,r.id,
        COALESCE(hospitalflow_emergency.is_ready(i,clock_timestamp()),false),
        (SELECT o.observation::text FROM hospitalflow_emergency.arrival_observations o WHERE o.hospital_id=h AND o.incoming_id=i.id
            ORDER BY o.observed_version DESC LIMIT 1)
    FROM hospitalflow_ambulance.missions m
    LEFT JOIN LATERAL hospitalflow_emergency.active_assignment(h,i.id) t ON true
    LEFT JOIN LATERAL hospitalflow_emergency.active_reservation(h,i.id) r ON true
    WHERE m.hospital_id=i.sender_hospital_id AND m.id=i.mission_id;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.track_incoming(h uuid, incoming_key uuid)
RETURNS TABLE(latitude double precision,longitude double precision,accuracy_m double precision,signal_source text,
    measured_at text,stale boolean,estimated_arrival text,estimate_source text,uncertainty_seconds integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases := hospitalflow_emergency.incoming_scope(h,incoming_key,'emergency.incoming.acknowledge',false);
    checked_at timestamptz := clock_timestamp();
    s hospitalflow_ambulance.gps_samples;
    e hospitalflow_ambulance.eta_estimates;
BEGIN
    PERFORM hospitalflow_emergency.require_sharing(i);
    PERFORM hospitalflow_emergency.require_incoming_operator(i);
    s := hospitalflow_ambulance.current_sample(i.sender_hospital_id,i.mission_id,checked_at);
    e := hospitalflow_ambulance.last_eta(i.sender_hospital_id,i.destination_id);
    IF NOT COALESCE(hospitalflow_ambulance.fresh_eta(e,checked_at),false) THEN e := NULL; END IF;
    RETURN QUERY SELECT s.latitude,s.longitude,s.accuracy_m,s.source::text,hospitalflow_ambulance.utc_text(s.measured_at),
        s.measured_at<checked_at-interval '60 seconds',hospitalflow_ambulance.utc_text(e.arrival_estimate),
        e.source::text,e.uncertainty_seconds;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.incoming_alerts(h uuid, incoming_key uuid)
RETURNS TABLE(report_id uuid,kind text,recorded_at text,received_at text,acknowledged_at text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases := hospitalflow_emergency.incoming_scope(h,incoming_key,'emergency.incoming.acknowledge',false);
BEGIN
    PERFORM hospitalflow_emergency.require_sharing(i);
    PERFORM hospitalflow_emergency.require_incoming_operator(i);
    RETURN QUERY SELECT p.id,p.kind::text,hospitalflow_ambulance.utc_text(p.created_at),
        hospitalflow_ambulance.utc_text(r.received_at),hospitalflow_ambulance.utc_text(r.acknowledged_at)
    FROM hospitalflow_ambulance.prearrival_reports p LEFT JOIN hospitalflow_emergency.alert_receipts r
        ON r.hospital_id=h AND r.incoming_id=i.id AND r.report_id=p.id
    WHERE p.hospital_id=i.sender_hospital_id AND p.mission_id=i.mission_id AND p.destination_id=i.destination_id
    ORDER BY p.created_at,p.id;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.prehospital_projection(h uuid, incoming_key uuid)
RETURNS TABLE(submitted_at text,handover_revision integer,clarification_required boolean,care_evidence jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases := hospitalflow_emergency.incoming_scope(h,incoming_key,'emergency.handover.review',false);
    v hospitalflow_emergency.handover_versions := hospitalflow_emergency.latest_handover(i.id);
BEGIN
    PERFORM hospitalflow_emergency.require_sharing(i);
    PERFORM hospitalflow_emergency.assigned_actor(i,'emergency.handover.review');
    RETURN QUERY SELECT hospitalflow_ambulance.utc_text(ho.submitted_at),
        CASE WHEN ho.submitted_at IS NOT NULL THEN COALESCE(v.version,1) END,
        EXISTS (SELECT 1 FROM hospitalflow_emergency.handover_reviews rv
            WHERE rv.handover_version_id=v.id AND rv.action='CLARIFICATION_REQUIRED'),
        COALESCE((SELECT jsonb_agg(jsonb_build_object('kind',c.kind,'occurredAt',hospitalflow_ambulance.utc_text(c.occurred_at))
            ORDER BY c.occurred_at DESC,c.id)
        FROM (
            SELECT cr.id,cr.kind,cr.occurred_at FROM hospitalflow_ambulance.care_records cr
            WHERE cr.hospital_id=i.sender_hospital_id AND cr.mission_id=i.mission_id AND NOT cr.retracted AND NOT EXISTS (
                SELECT 1 FROM hospitalflow_ambulance.care_records correction WHERE correction.supersedes_id=cr.id)
            ORDER BY cr.occurred_at DESC,cr.id LIMIT 40
        ) c),'[]'::jsonb)
    FROM hospitalflow_emergency.incoming_cases own
    LEFT JOIN hospitalflow_ambulance.handovers ho ON ho.hospital_id=i.sender_hospital_id
        AND ho.mission_id=i.mission_id AND ho.destination_id=i.destination_id
    WHERE own.hospital_id=h AND own.id=i.id;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.crew_coordination(h uuid, case_key uuid, mission_key uuid, incoming_key uuid)
RETURNS TABLE(incoming_version integer,handover_revision integer,clarification_required boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases%ROWTYPE;
    v hospitalflow_emergency.handover_versions;
BEGIN
    SELECT * INTO i FROM hospitalflow_emergency.incoming_cases WHERE id=incoming_key AND sender_hospital_id=h;
    PERFORM hospitalflow_emergency.authorize(i.id IS NOT NULL);
    PERFORM hospitalflow_emergency.message_actor(h,case_key,mission_key,i,'CREW',false);
    SELECT * INTO STRICT i FROM hospitalflow_emergency.incoming_cases WHERE id=incoming_key;
    v := hospitalflow_emergency.latest_handover(i.id);
    RETURN QUERY SELECT i.version,v.version,EXISTS (SELECT 1 FROM hospitalflow_emergency.handover_reviews r
        WHERE r.handover_version_id=v.id AND r.action='CLARIFICATION_REQUIRED');
END;
$$;

CREATE FUNCTION hospitalflow_emergency.receiving_transfer(h uuid, incoming_key uuid)
RETURNS TABLE(transfer_id uuid,patient_id uuid,encounter_id uuid,transferred_at text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases%ROWTYPE;
    actor uuid := hospitalflow_care.current_staff(h);
BEGIN
    SELECT * INTO i FROM hospitalflow_emergency.incoming_cases WHERE hospital_id=h AND id=incoming_key;
    PERFORM hospitalflow_emergency.authorize(i.id IS NOT NULL AND hospitalflow_emergency.receiving_eligible(
        h,actor,i.department_id,'emergency.handover.accept'));
    PERFORM hospitalflow_emergency.receiving_gate(h,false);
    PERFORM hospitalflow_emergency.receiving_actor(h,i.department_id,'emergency.handover.accept');
    RETURN QUERY SELECT x.id,x.patient_id,x.encounter_id,hospitalflow_ambulance.utc_text(x.transferred_at)
    FROM hospitalflow_emergency.responsibility_transfers x
    WHERE x.hospital_id=h AND x.incoming_id=i.id AND x.receiving_staff_id=actor;
END;
$$;


-- Cast to text for constraints compiled in the same transaction as the enum additions.
DO $$
DECLARE constraint_name text;
BEGIN
    SELECT conname INTO STRICT constraint_name FROM pg_constraint
    WHERE conrelid='hospitalflow_ambulance.missions'::regclass AND contype='c'
        AND pg_get_constraintdef(oid) LIKE '%CANCELLED%NO_TRANSPORT%closed_at IS NOT NULL%';
    EXECUTE format('ALTER TABLE hospitalflow_ambulance.missions DROP CONSTRAINT %I',constraint_name);
    SELECT conname INTO STRICT constraint_name FROM pg_constraint
    WHERE conrelid='hospitalflow_ambulance.mission_assignments'::regclass AND contype='c'
        AND pg_get_constraintdef(oid) LIKE '%REASSIGNED%reason IS NOT NULL%';
    EXECUTE format('ALTER TABLE hospitalflow_ambulance.mission_assignments DROP CONSTRAINT %I',constraint_name);
END;
$$;
ALTER TABLE hospitalflow_ambulance.missions ADD CONSTRAINT missions_terminal_close_check
    CHECK ((status::text IN ('CANCELLED','NO_TRANSPORT','COMPLETED'))=(closed_at IS NOT NULL));
ALTER TABLE hospitalflow_ambulance.mission_assignments ADD CONSTRAINT mission_assignments_disposition_reason_check
    CHECK ((disposition IS NOT NULL AND disposition::text NOT IN ('REASSIGNED','COMPLETED'))=(reason IS NOT NULL));

CREATE OR REPLACE FUNCTION hospitalflow_ambulance.change_status(
    m hospitalflow_ambulance.missions,desired hospitalflow_ambulance.mission_status,
    cause hospitalflow_ambulance.mission_reason DEFAULT NULL
) RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    UPDATE hospitalflow_ambulance.missions SET status=desired,reason=cause,version=version+1,
        closed_at=CASE WHEN desired::text IN ('NO_TRANSPORT','CANCELLED','COMPLETED') THEN clock_timestamp() END
    WHERE id=m.id;
    PERFORM hospitalflow_ambulance.event(m.hospital_id,m.id,'mission.'||lower(desired::text),
        jsonb_strip_nulls(jsonb_build_object('from',m.status,'to',desired,'version',m.version+1,'reason',cause)),m.id);
END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_ambulance.protect_mission()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE mutable text[] := ARRAY['status','reason','closed_at','version','updated_at'];
BEGIN
    IF to_jsonb(OLD)-mutable IS DISTINCT FROM to_jsonb(NEW)-mutable OR OLD.closed_at IS NOT NULL
       OR NEW.version<>OLD.version+1 OR NOT (
          (OLD.status=NEW.status AND OLD.reason IS NOT DISTINCT FROM NEW.reason)
          OR (OLD.status='ASSIGNED' AND NEW.status IN ('ACCEPTED','DECLINED','CANCELLED'))
          OR (OLD.status='ACCEPTED' AND NEW.status IN ('EN_ROUTE_TO_SCENE','CANCELLED'))
          OR (OLD.status='DECLINED' AND NEW.status IN ('ASSIGNED','CANCELLED'))
          OR (OLD.status='EN_ROUTE_TO_SCENE' AND NEW.status='AT_SCENE')
          OR (OLD.status='AT_SCENE' AND NEW.status IN ('PATIENT_ENCOUNTER','NO_TRANSPORT'))
          OR (OLD.status='PATIENT_ENCOUNTER' AND NEW.status='PICKED_UP')
          OR (OLD.status='PICKED_UP' AND NEW.status='TRANSPORTING')
          OR (OLD.status='TRANSPORTING' AND NEW.status='AT_HOSPITAL')
          OR (OLD.status='AT_HOSPITAL' AND NEW.status='HANDOVER_PENDING')
          OR (OLD.status='HANDOVER_PENDING' AND NEW.status::text='COMPLETED')
       ) THEN RAISE EXCEPTION 'Invalid mission transition or immutable ownership.' USING ERRCODE='23514'; END IF;
    IF NEW.status IN ('NO_TRANSPORT','CANCELLED') AND (
        EXISTS (SELECT 1 FROM hospitalflow_ambulance.prehospital_encounters e WHERE e.mission_id=OLD.id)
        OR EXISTS (SELECT 1 FROM hospitalflow_ambulance.support_requests r WHERE r.mission_id=OLD.id AND r.withdrawn_at IS NULL)
    ) THEN RAISE EXCEPTION 'Mission retains outstanding responsibility.' USING ERRCODE='23514'; END IF;
    IF NEW.status::text='COMPLETED' AND (
        NOT EXISTS (SELECT 1 FROM hospitalflow_emergency.responsibility_transfers x
            WHERE x.sender_hospital_id=OLD.hospital_id AND x.mission_id=OLD.id
                AND x.destination_id=(hospitalflow_ambulance.current_destination(OLD.hospital_id,OLD.id)).id)
        OR EXISTS (SELECT 1 FROM hospitalflow_ambulance.support_requests r
            WHERE r.hospital_id=OLD.hospital_id AND r.mission_id=OLD.id AND r.withdrawn_at IS NULL)
    ) THEN RAISE EXCEPTION 'Mission requires committed transfer and resolved support.' USING ERRCODE='23514'; END IF;
    IF NEW.status='HANDOVER_PENDING' AND NOT EXISTS (
        SELECT 1 FROM hospitalflow_ambulance.handovers x WHERE x.mission_id=OLD.id AND x.submitted_at IS NOT NULL
    ) THEN RAISE EXCEPTION 'Submitted handover evidence is required.' USING ERRCODE='23514'; END IF;
    NEW.updated_at := GREATEST(OLD.updated_at,clock_timestamp());
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_ambulance.release_assignment(
    a hospitalflow_ambulance.mission_assignments, outcome hospitalflow_ambulance.assignment_end,
    cause hospitalflow_ambulance.mission_reason
) RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v hospitalflow_ambulance.vehicles%ROWTYPE;
    s hospitalflow_ambulance.shifts%ROWTYPE;
    next_state hospitalflow_ambulance.availability;
BEGIN
    SELECT * INTO STRICT v FROM hospitalflow_ambulance.vehicles WHERE id=a.vehicle_id FOR UPDATE;
    SELECT * INTO STRICT s FROM hospitalflow_ambulance.shifts WHERE id=a.shift_id;
    UPDATE hospitalflow_ambulance.mission_assignments
    SET ended_at=GREATEST(assigned_at,clock_timestamp()),disposition=outcome,reason=cause WHERE id=a.id;
    next_state := CASE
        WHEN outcome::text IN ('NO_TRANSPORT','COMPLETED') THEN 'RECOVERY_REQUIRED'
        WHEN hospitalflow_ambulance.ready(v,s) THEN 'AVAILABLE'
        ELSE 'INSPECTION_REQUIRED'
    END;
    PERFORM hospitalflow_ambulance.change_vehicle(v,next_state,outcome::text IN ('NO_TRANSPORT','COMPLETED'));
    PERFORM hospitalflow_ambulance.event(a.hospital_id,a.id,'assignment.ended',jsonb_build_object('disposition',outcome));
END;
$$;

CREATE FUNCTION hospitalflow_emergency.revoke_closed_mission()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases%ROWTYPE;
BEGIN
    FOR i IN SELECT * FROM hospitalflow_emergency.incoming_cases
        WHERE sender_hospital_id=NEW.hospital_id AND mission_id=NEW.id AND status IN ('OFFERED','ACKNOWLEDGED')
        ORDER BY hospital_id
    LOOP
        UPDATE hospitalflow_emergency.receiving_revisions SET revision=revision+1 WHERE hospital_id=i.hospital_id;
        PERFORM hospitalflow_emergency.end_sharing(i,'REVOKED');
    END LOOP;
    RETURN NEW;
END;
$$;

CREATE TRIGGER emergency_revoke_closed_mission AFTER UPDATE OF status ON hospitalflow_ambulance.missions
FOR EACH ROW WHEN (OLD.closed_at IS NULL AND NEW.closed_at IS NOT NULL)
EXECUTE FUNCTION hospitalflow_emergency.revoke_closed_mission();

CREATE FUNCTION hospitalflow_emergency.receiving_plan(h uuid, incoming_key uuid)
RETURNS TABLE(teams jsonb,rooms jsonb,preparations jsonb,specialist_requests jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases := hospitalflow_emergency.incoming_scope(h,incoming_key,'emergency.team.assign',false);
BEGIN
    PERFORM hospitalflow_emergency.require_sharing(i);
    PERFORM hospitalflow_emergency.require_incoming_operator(i);
    RETURN QUERY SELECT
        COALESCE((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.code) FROM (
            SELECT et.id,et.code,EXISTS(SELECT 1 FROM hospitalflow_emergency.team_assignments a
                WHERE a.hospital_id=h AND a.team_id=et.id AND a.released_at IS NULL) AS reserved
            FROM hospitalflow_emergency.teams et WHERE et.hospital_id=h AND et.department_id=i.department_id AND et.retired_at IS NULL
            ORDER BY et.code,et.id LIMIT 100
        ) t),'[]'::jsonb),
        COALESCE((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.code,r.id) FROM (
            SELECT org.id,org.code,EXISTS(SELECT 1 FROM hospitalflow_emergency.room_reservations x
                WHERE x.hospital_id=h AND x.room_id=org.id AND x.released_at IS NULL) AS reserved
            FROM hospitalflow_org.rooms org WHERE org.hospital_id=h AND hospitalflow_emergency.room_eligible(h,i.department_id,org.id)
            ORDER BY org.code,org.id LIMIT 100
        ) r),'[]'::jsonb),
        COALESCE((SELECT jsonb_agg(to_jsonb(d) ORDER BY d.code) FROM (
            SELECT p.id,p.code,p.kind,p.mandatory,a.id AS assigned_preparation_id,pr.result
            FROM hospitalflow_emergency.preparation_definitions p
            LEFT JOIN LATERAL (
                SELECT x.id FROM hospitalflow_emergency.preparations x WHERE x.hospital_id=h AND x.incoming_id=i.id
                    AND x.definition_id=p.id
                    AND x.assignment_id=(hospitalflow_emergency.active_assignment(h,i.id)).id
                    AND (p.kind='EQUIPMENT' OR x.reservation_id=(hospitalflow_emergency.active_reservation(h,i.id)).id)
                ORDER BY x.version DESC LIMIT 1
            ) a ON true
            LEFT JOIN hospitalflow_emergency.preparation_results pr ON pr.preparation_id=a.id
            WHERE p.hospital_id=h AND p.department_id=i.department_id
            ORDER BY p.code,p.id LIMIT 100
        ) d),'[]'::jsonb),
        COALESCE((SELECT jsonb_agg(to_jsonb(s) ORDER BY s.id) FROM (
            SELECT sr.id,sr.specialization_id,sr.status,sr.version FROM hospitalflow_emergency.specialist_requests sr
            WHERE sr.hospital_id=h AND sr.incoming_id=i.id ORDER BY sr.created_at DESC,sr.id LIMIT 100
        ) s),'[]'::jsonb);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.protect_history()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    allowed text[];
    prior jsonb;
    next_row jsonb;
BEGIN
    IF TG_OP<>'UPDATE' THEN
        RAISE EXCEPTION 'Emergency history cannot be deleted.' USING ERRCODE='23514';
    END IF;
    allowed := CASE TG_TABLE_NAME
        WHEN 'receiving_revisions' THEN ARRAY['revision']
        WHEN 'cases' THEN ARRAY['classifier_staff_id','priority','status','outcome','version','updated_at','closed_at']
        WHEN 'incoming_cases' THEN ARRAY['acknowledged_by_staff_id','acknowledged_at','status','version','ended_at']
        WHEN 'teams' THEN ARRAY['retired_at']
        WHEN 'team_members' THEN ARRAY['ended_at']
        WHEN 'team_assignments' THEN ARRAY['released_at']
        WHEN 'assigned_members' THEN ARRAY['acknowledged_at','released_at']
        WHEN 'room_reservations' THEN ARRAY['released_at']
        WHEN 'specialist_requests' THEN ARRAY['assigned_staff_id','status','version','accepted_at']
        WHEN 'alert_receipts' THEN ARRAY['acknowledged_at','acknowledged_by_staff_id']
        ELSE ARRAY[]::text[]
    END;
    prior := to_jsonb(OLD);
    next_row := to_jsonb(NEW);
    IF cardinality(allowed)=0 OR prior-allowed IS DISTINCT FROM next_row-allowed
        OR (prior?'version' AND (next_row->>'version')::integer<>(prior->>'version')::integer+1)
        OR EXISTS (
            SELECT 1 FROM unnest(allowed) AS a(column_name)
            WHERE a.column_name IN ('acknowledged_at','closed_at','ended_at','retired_at','released_at','accepted_at')
                AND prior->>a.column_name IS NOT NULL
                AND prior->a.column_name IS DISTINCT FROM next_row->a.column_name
        )
    THEN RAISE EXCEPTION 'Emergency identity, context, or history is immutable.' USING ERRCODE='23514'; END IF;
    RETURN NEW;
END;
$$;

REVOKE ALL ON SCHEMA hospitalflow_emergency FROM PUBLIC, hospitalflow_runtime, hospitalflow_identity_sync, anon, authenticated;
REVOKE ALL ON ALL TABLES IN SCHEMA hospitalflow_emergency FROM PUBLIC, hospitalflow_runtime, hospitalflow_identity_sync, anon, authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hospitalflow_emergency FROM PUBLIC, hospitalflow_runtime, hospitalflow_identity_sync, anon, authenticated;

DO $$
DECLARE relation regclass;
BEGIN
    FOR relation IN SELECT c.oid::regclass FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='hospitalflow_emergency' AND c.relkind='r'
    LOOP
        EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',relation);
        EXECUTE format('CREATE POLICY emergency_runtime_deny ON %s AS RESTRICTIVE TO hospitalflow_runtime USING (false) WITH CHECK (false)',relation);
        EXECUTE format('CREATE TRIGGER protect_history BEFORE UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION hospitalflow_emergency.protect_history()',relation);
        EXECUTE format('CREATE TRIGGER protect_truncate BEFORE TRUNCATE ON %s FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_emergency.protect_history()',relation);
    END LOOP;
END;
$$;
GRANT USAGE ON SCHEMA hospitalflow_emergency TO hospitalflow_runtime;


GRANT EXECUTE ON FUNCTION
    hospitalflow_emergency.register_case(uuid,text,hospitalflow_workflow.priority,uuid),
    hospitalflow_emergency.record_location(uuid,uuid,hospitalflow_emergency.location_source,numeric,numeric,integer,text,integer,uuid),
    hospitalflow_emergency.manage_case(uuid,uuid,hospitalflow_workflow.priority,uuid,integer,uuid),
    hospitalflow_emergency.record_classification(uuid,uuid,hospitalflow_emergency.clinical_attestation,integer,uuid),
    hospitalflow_emergency.available_ambulances(uuid,uuid,integer),
    hospitalflow_emergency.link_mission(uuid,uuid,uuid,integer,integer,uuid),
    hospitalflow_emergency.assign_mission(uuid,uuid,text,uuid,integer,uuid,uuid),
    hospitalflow_emergency.reassign_mission(uuid,uuid,uuid,uuid,integer,integer,uuid,uuid),
    hospitalflow_emergency.coordinate_support(uuid,uuid,uuid,hospitalflow_ambulance.support_kind,boolean,integer,integer,uuid),
    hospitalflow_emergency.close_case(uuid,uuid,hospitalflow_emergency.case_outcome,integer,uuid),
    hospitalflow_emergency.configure_receiver(uuid,uuid,hospitalflow_org.room_type,boolean,uuid),
    hospitalflow_emergency.offer_incoming(uuid,uuid,uuid,uuid,integer,integer,uuid),
    hospitalflow_emergency.change_incoming(uuid,uuid,boolean,integer,uuid),
    hospitalflow_emergency.revoke_sharing(uuid,uuid,integer,uuid),
    hospitalflow_emergency.process_alert(uuid,uuid,uuid,boolean,integer,uuid),
    hospitalflow_emergency.configure_team(uuid,text,uuid),
    hospitalflow_emergency.configure_member(uuid,uuid,uuid,hospitalflow_emergency.team_duty,boolean,boolean,uuid),
    hospitalflow_emergency.declare_availability(uuid,timestamptz,uuid),
    hospitalflow_emergency.assign_team(uuid,uuid,uuid,integer,uuid),
    hospitalflow_emergency.acknowledge_team(uuid,uuid,integer,uuid),
    hospitalflow_emergency.reserve_room(uuid,uuid,uuid,integer,uuid),
    hospitalflow_emergency.release_resources(uuid,uuid,boolean,boolean,integer,uuid),
    hospitalflow_emergency.configure_preparation(uuid,text,hospitalflow_emergency.preparation_kind,boolean,uuid),
    hospitalflow_emergency.assign_preparation(uuid,uuid,uuid,uuid,integer,uuid),
    hospitalflow_emergency.record_preparation(uuid,uuid,uuid,hospitalflow_emergency.preparation_result,integer,uuid),
    hospitalflow_emergency.request_specialist(uuid,uuid,uuid,integer,uuid),
    hospitalflow_emergency.change_specialist(uuid,uuid,uuid,hospitalflow_emergency.support_status,uuid,integer,uuid),
    hospitalflow_emergency.confirm_readiness(uuid,uuid,integer,uuid),
    hospitalflow_emergency.observe_arrival(uuid,uuid,hospitalflow_emergency.arrival_kind,integer,uuid),
    hospitalflow_emergency.review_handover(uuid,uuid,hospitalflow_emergency.review_action,hospitalflow_emergency.review_reason,integer,integer,uuid),
    hospitalflow_emergency.clarify_handover(uuid,uuid,integer,hospitalflow_emergency.clarification_answer,integer,uuid),
    hospitalflow_emergency.accept_handover(uuid,uuid,integer,integer,uuid),
    hospitalflow_emergency.complete_transport(uuid,uuid,integer,uuid),
    hospitalflow_emergency.send_message(uuid,uuid,uuid,uuid,hospitalflow_emergency.message_audience,hospitalflow_emergency.message_audience,hospitalflow_emergency.message_kind,integer,uuid),
    hospitalflow_emergency.acknowledge_message(uuid,uuid,uuid),
    hospitalflow_emergency.read_messages(uuid,uuid,uuid,uuid,hospitalflow_emergency.message_audience,integer),
    hospitalflow_emergency.dispatch_cases(uuid,boolean,integer),
    hospitalflow_emergency.read_incident(uuid,uuid),
    hospitalflow_emergency.case_progress(uuid,uuid),
    hospitalflow_emergency.case_timeline(uuid,uuid,integer),
    hospitalflow_emergency.receiving_dashboard(uuid,boolean,integer),
    hospitalflow_emergency.receiving_resources(uuid,integer),
    hospitalflow_emergency.receiving_plan(uuid,uuid),
    hospitalflow_emergency.incoming_progress(uuid,uuid),
    hospitalflow_emergency.track_incoming(uuid,uuid),
    hospitalflow_emergency.incoming_alerts(uuid,uuid),
    hospitalflow_emergency.prehospital_projection(uuid,uuid),
    hospitalflow_emergency.crew_coordination(uuid,uuid,uuid,uuid),
    hospitalflow_emergency.receiving_transfer(uuid,uuid)
TO hospitalflow_runtime;

WITH grants(role_code,permission_code) AS (VALUES
    ('EMERGENCY_DISPATCHER','emergency.case.create'),
    ('EMERGENCY_DISPATCHER','emergency.case.read'),
    ('EMERGENCY_DISPATCHER','emergency.case.manage'),
    ('EMERGENCY_DISPATCHER','emergency.case.close'),
    ('EMERGENCY_DISPATCHER','emergency.location.verify'),
    ('EMERGENCY_DISPATCHER','emergency.resource.read'),
    ('EMERGENCY_DISPATCHER','emergency.mission.assign'),
    ('EMERGENCY_DISPATCHER','emergency.support.coordinate'),
    ('EMERGENCY_DISPATCHER','emergency.sharing.manage'),
    ('EMERGENCY_DISPATCHER','emergency.communication'),
    ('EMERGENCY_DISPATCHER','emergency.audit.read'),
    ('EMERGENCY_DOCTOR','emergency.incoming.read'),
    ('EMERGENCY_DOCTOR','emergency.incoming.acknowledge'),
    ('EMERGENCY_DOCTOR','emergency.sharing.revoke'),
    ('EMERGENCY_DOCTOR','emergency.team.assign'),
    ('EMERGENCY_DOCTOR','emergency.team.acknowledge'),
    ('EMERGENCY_DOCTOR','emergency.readiness.confirm'),
    ('EMERGENCY_DOCTOR','emergency.room.reserve'),
    ('EMERGENCY_DOCTOR','emergency.room.prepare'),
    ('EMERGENCY_DOCTOR','emergency.equipment.prepare'),
    ('EMERGENCY_DOCTOR','emergency.specialist.manage'),
    ('EMERGENCY_DOCTOR','emergency.specialist.respond'),
    ('EMERGENCY_DOCTOR','emergency.arrival.confirm'),
    ('EMERGENCY_DOCTOR','emergency.handover.review'),
    ('EMERGENCY_DOCTOR','emergency.communication'),
    ('EMERGENCY_DOCTOR','emergency.classification.record'),
    ('EMERGENCY_DOCTOR','emergency.handover.accept'),
    ('EMERGENCY_DOCTOR','emergency.responsibility.transfer'),
    ('EMERGENCY_NURSE','emergency.incoming.read'),
    ('EMERGENCY_NURSE','emergency.incoming.acknowledge'),
    ('EMERGENCY_NURSE','emergency.sharing.revoke'),
    ('EMERGENCY_NURSE','emergency.team.assign'),
    ('EMERGENCY_NURSE','emergency.team.acknowledge'),
    ('EMERGENCY_NURSE','emergency.readiness.confirm'),
    ('EMERGENCY_NURSE','emergency.room.reserve'),
    ('EMERGENCY_NURSE','emergency.room.prepare'),
    ('EMERGENCY_NURSE','emergency.equipment.prepare'),
    ('EMERGENCY_NURSE','emergency.specialist.manage'),
    ('EMERGENCY_NURSE','emergency.specialist.respond'),
    ('EMERGENCY_NURSE','emergency.arrival.confirm'),
    ('EMERGENCY_NURSE','emergency.handover.review'),
    ('EMERGENCY_NURSE','emergency.communication'),
    ('HOSPITAL_ADMIN','emergency.resources.configure'),
    ('PARAMEDIC','emergency.communication'),
    ('AMBULANCE_DRIVER','emergency.communication')
), permissions AS (
    INSERT INTO hospitalflow_iam.permissions(code,description)
    SELECT DISTINCT permission_code,replace(permission_code,'.',' ')||' in verified emergency coordination' FROM grants
    RETURNING id,code
)
INSERT INTO hospitalflow_iam.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM grants g
JOIN hospitalflow_iam.roles r ON r.code=g.role_code AND r.scope='HOSPITAL'
JOIN permissions p ON p.code=g.permission_code;

COMMIT;
