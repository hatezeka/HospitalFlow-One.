BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;
CREATE SCHEMA hospitalflow_ambulance;

CREATE TYPE hospitalflow_ambulance.availability AS ENUM (
    'OFF_DUTY','INSPECTION_REQUIRED','AVAILABLE','RESERVED','ON_MISSION','RECOVERY_REQUIRED','UNAVAILABLE','MAINTENANCE'
);
CREATE TYPE hospitalflow_ambulance.capability_kind AS ENUM ('TRANSPORT','EQUIPMENT');
CREATE TYPE hospitalflow_ambulance.crew_duty AS ENUM ('DRIVER','CLINICIAN');
CREATE TYPE hospitalflow_ambulance.check_result AS ENUM ('PASS','FAILED','MISSING');
CREATE TYPE hospitalflow_ambulance.mission_status AS ENUM (
    'ASSIGNED','ACCEPTED','EN_ROUTE_TO_SCENE','AT_SCENE','PATIENT_ENCOUNTER','PICKED_UP','TRANSPORTING',
    'AT_HOSPITAL','HANDOVER_PENDING','DECLINED','CANCELLED','NO_TRANSPORT'
);
CREATE TYPE hospitalflow_ambulance.assignment_end AS ENUM ('DECLINED','CANCELLED','REASSIGNED','NO_TRANSPORT');
CREATE TYPE hospitalflow_ambulance.mission_reason AS ENUM ('CREW_UNAVAILABLE','RESOURCE_UNAVAILABLE','DISPATCH_WITHDRAWN','NO_PATIENT_ASSUMED');
CREATE TYPE hospitalflow_ambulance.scene_source AS ENUM ('DISPATCH_REPORT','CREW_REPORT','CREW_CONFIRMED');
CREATE TYPE hospitalflow_ambulance.care_record_kind AS ENUM ('ASSESSMENT','INTERVENTION');
CREATE TYPE hospitalflow_ambulance.support_kind AS ENUM ('AMBULANCE','CLINICAL_PERSONNEL','EQUIPMENT','RECEIVING_COORDINATION');
CREATE TYPE hospitalflow_ambulance.notice_kind AS ENUM ('PRE_ARRIVAL','NEARBY');

CREATE TABLE hospitalflow_ambulance.operating_revisions (
    hospital_id uuid PRIMARY KEY REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    revision bigint NOT NULL DEFAULT 0 CHECK (revision>=0)
);

CREATE TABLE hospitalflow_ambulance.fleet_types (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    code varchar(32) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
    label varchar(120) NOT NULL CHECK (label <> '' AND label !~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]'),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    retired_at timestamptz(3),
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,code),
    CHECK (retired_at IS NULL OR retired_at>=created_at)
);

CREATE TABLE hospitalflow_ambulance.capabilities (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    code varchar(32) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
    label varchar(120) NOT NULL CHECK (label <> '' AND label !~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]'),
    kind hospitalflow_ambulance.capability_kind NOT NULL,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    retired_at timestamptz(3),
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,code),
    CHECK (retired_at IS NULL OR retired_at>=created_at)
);

CREATE TABLE hospitalflow_ambulance.type_capabilities (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    type_id uuid NOT NULL,
    capability_id uuid NOT NULL,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (hospital_id,type_id) REFERENCES hospitalflow_ambulance.fleet_types(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,capability_id) REFERENCES hospitalflow_ambulance.capabilities(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    UNIQUE (hospital_id,type_id,capability_id)
);

CREATE TABLE hospitalflow_ambulance.equipment_requirements (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    type_id uuid NOT NULL,
    code varchar(32) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
    label varchar(120) NOT NULL CHECK (label <> '' AND label !~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]'),
    mandatory boolean NOT NULL,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (hospital_id,type_id) REFERENCES hospitalflow_ambulance.fleet_types(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    UNIQUE (hospital_id,type_id,id),
    UNIQUE (hospital_id,type_id,code)
);

CREATE TABLE hospitalflow_ambulance.vehicles (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    type_id uuid NOT NULL,
    fleet_code varchar(32) NOT NULL CHECK (fleet_code COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
    label varchar(120) NOT NULL CHECK (label <> '' AND label !~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]'),
    availability hospitalflow_ambulance.availability NOT NULL DEFAULT 'OFF_DUTY',
    inspection_after_version integer NOT NULL DEFAULT 0 CHECK (inspection_after_version>=0 AND inspection_after_version<=version),
    retired_at timestamptz(3),
    version integer NOT NULL DEFAULT 0 CHECK (version>=0),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP CHECK (updated_at>=created_at),
    FOREIGN KEY (hospital_id,type_id) REFERENCES hospitalflow_ambulance.fleet_types(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,type_id,id),
    UNIQUE (hospital_id,fleet_code),
    CHECK (retired_at IS NULL OR (retired_at>=created_at AND availability='OFF_DUTY')),
    CHECK (availability IN ('OFF_DUTY','MAINTENANCE') OR inspection_after_version>0)
);

CREATE TABLE hospitalflow_ambulance.crews (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    code varchar(32) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
    label varchar(120) NOT NULL CHECK (label <> '' AND label !~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]'),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    retired_at timestamptz(3),
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,code),
    CHECK (retired_at IS NULL OR retired_at>=created_at)
);

CREATE TABLE hospitalflow_ambulance.crew_members (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    crew_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    duty hospitalflow_ambulance.crew_duty NOT NULL,
    is_lead boolean NOT NULL DEFAULT false,
    joined_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ended_at timestamptz(3),
    FOREIGN KEY (hospital_id,crew_id) REFERENCES hospitalflow_ambulance.crews(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (NOT is_lead OR duty='CLINICIAN'),
    CHECK (ended_at IS NULL OR ended_at>=joined_at)
);
CREATE UNIQUE INDEX crew_members_open_staff ON hospitalflow_ambulance.crew_members(staff_id) WHERE ended_at IS NULL;
CREATE UNIQUE INDEX crew_members_open_lead ON hospitalflow_ambulance.crew_members(crew_id) WHERE ended_at IS NULL AND is_lead;

CREATE TABLE hospitalflow_ambulance.shifts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    vehicle_id uuid NOT NULL,
    crew_id uuid NOT NULL,
    opened_by_staff_id uuid NOT NULL,
    closed_by_staff_id uuid,
    opened_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    closed_at timestamptz(3),
    FOREIGN KEY (hospital_id,vehicle_id) REFERENCES hospitalflow_ambulance.vehicles(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,crew_id) REFERENCES hospitalflow_ambulance.crews(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,opened_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,closed_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    UNIQUE (hospital_id,vehicle_id,id),
    CHECK ((closed_at IS NULL)=(closed_by_staff_id IS NULL)),
    CHECK (closed_at IS NULL OR closed_at>=opened_at)
);
CREATE UNIQUE INDEX shifts_open_vehicle ON hospitalflow_ambulance.shifts(vehicle_id) WHERE closed_at IS NULL;
CREATE UNIQUE INDEX shifts_open_crew ON hospitalflow_ambulance.shifts(crew_id) WHERE closed_at IS NULL;

CREATE TABLE hospitalflow_ambulance.inspections (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    vehicle_id uuid NOT NULL,
    shift_id uuid NOT NULL,
    type_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    cleaned boolean NOT NULL,
    restocked boolean NOT NULL,
    vehicle_version integer NOT NULL CHECK (vehicle_version>0),
    recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (hospital_id,vehicle_id,shift_id) REFERENCES hospitalflow_ambulance.shifts(hospital_id,vehicle_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,type_id,vehicle_id) REFERENCES hospitalflow_ambulance.vehicles(hospital_id,type_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    UNIQUE (hospital_id,type_id,id),
    UNIQUE (hospital_id,vehicle_id,vehicle_version)
);

CREATE TABLE hospitalflow_ambulance.inspection_results (
    hospital_id uuid NOT NULL,
    type_id uuid NOT NULL,
    inspection_id uuid NOT NULL,
    requirement_id uuid NOT NULL,
    result hospitalflow_ambulance.check_result NOT NULL,
    PRIMARY KEY (inspection_id,requirement_id),
    FOREIGN KEY (hospital_id,type_id,inspection_id) REFERENCES hospitalflow_ambulance.inspections(hospital_id,type_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,type_id,requirement_id) REFERENCES hospitalflow_ambulance.equipment_requirements(hospital_id,type_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_ambulance.missions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    reference varchar(32) NOT NULL CHECK (reference COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
    created_by_staff_id uuid NOT NULL,
    status hospitalflow_ambulance.mission_status NOT NULL DEFAULT 'ASSIGNED',
    reason hospitalflow_ambulance.mission_reason,
    version integer NOT NULL DEFAULT 0 CHECK (version>=0),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP CHECK (updated_at>=created_at),
    closed_at timestamptz(3),
    FOREIGN KEY (hospital_id,created_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,reference),
    CHECK ((status IN ('DECLINED','CANCELLED','NO_TRANSPORT'))=(reason IS NOT NULL)),
    CHECK ((status IN ('CANCELLED','NO_TRANSPORT'))=(closed_at IS NOT NULL)),
    CHECK (closed_at IS NULL OR closed_at>=created_at),
    CHECK ((status='NO_TRANSPORT')=(reason IS NOT DISTINCT FROM 'NO_PATIENT_ASSUMED'))
);

CREATE TABLE hospitalflow_ambulance.mission_assignments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    mission_id uuid NOT NULL,
    vehicle_id uuid NOT NULL,
    shift_id uuid NOT NULL,
    assigned_by_staff_id uuid NOT NULL,
    assigned_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ended_at timestamptz(3),
    disposition hospitalflow_ambulance.assignment_end,
    reason hospitalflow_ambulance.mission_reason,
    FOREIGN KEY (hospital_id,mission_id) REFERENCES hospitalflow_ambulance.missions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,vehicle_id,shift_id) REFERENCES hospitalflow_ambulance.shifts(hospital_id,vehicle_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,assigned_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((ended_at IS NULL)=(disposition IS NULL)),
    CHECK (ended_at IS NULL OR ended_at>=assigned_at),
    CHECK ((disposition IS NOT NULL AND disposition<>'REASSIGNED')=(reason IS NOT NULL))
);
CREATE UNIQUE INDEX mission_assignments_open_vehicle ON hospitalflow_ambulance.mission_assignments(vehicle_id) WHERE ended_at IS NULL;
CREATE UNIQUE INDEX mission_assignments_open_mission ON hospitalflow_ambulance.mission_assignments(mission_id) WHERE ended_at IS NULL;

CREATE TABLE hospitalflow_ambulance.scene_locations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    mission_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    mission_version integer NOT NULL CHECK (mission_version>=0),
    source hospitalflow_ambulance.scene_source NOT NULL,
    latitude double precision,
    longitude double precision,
    accuracy_m double precision,
    address varchar(200),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (hospital_id,mission_id) REFERENCES hospitalflow_ambulance.missions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    UNIQUE (hospital_id,mission_id,mission_version),
    CHECK ((latitude IS NULL)=(longitude IS NULL)),
    CHECK (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180 OR latitude IS NULL),
    CHECK (accuracy_m IS NULL OR (latitude IS NOT NULL AND accuracy_m>0 AND accuracy_m<=10000)),
    CHECK (address IS NULL OR (address <> '' AND address !~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]')),
    CHECK (latitude IS NOT NULL OR address IS NOT NULL)
);

CREATE TABLE hospitalflow_ambulance.prehospital_encounters (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    mission_id uuid NOT NULL,
    patient_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (mission_id),
    UNIQUE (hospital_id,mission_id,id),
    FOREIGN KEY (hospital_id,mission_id) REFERENCES hospitalflow_ambulance.missions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,patient_id) REFERENCES hospitalflow_care.patients(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_ambulance.care_records (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    mission_id uuid NOT NULL,
    encounter_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    kind hospitalflow_ambulance.care_record_kind NOT NULL,
    occurred_at timestamptz(3) NOT NULL,
    recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    supersedes_id uuid UNIQUE,
    retracted boolean NOT NULL DEFAULT false,
    FOREIGN KEY (hospital_id,mission_id,encounter_id) REFERENCES hospitalflow_ambulance.prehospital_encounters(hospital_id,mission_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,encounter_id,kind,supersedes_id) REFERENCES hospitalflow_ambulance.care_records(hospital_id,encounter_id,kind,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    UNIQUE (hospital_id,encounter_id,kind,id),
    CHECK (isfinite(occurred_at) AND occurred_at<=recorded_at),
    CHECK (NOT retracted OR supersedes_id IS NOT NULL),
    CHECK (id<>supersedes_id)
);

CREATE TABLE hospitalflow_ambulance.destinations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    mission_id uuid NOT NULL,
    receiving_hospital_id uuid NOT NULL REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    staff_id uuid NOT NULL,
    mission_version integer NOT NULL CHECK (mission_version>0),
    selected_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (hospital_id,mission_id) REFERENCES hospitalflow_ambulance.missions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    UNIQUE (hospital_id,mission_id,id),
    UNIQUE (hospital_id,mission_id,mission_version)
);

CREATE TABLE hospitalflow_ambulance.gps_samples (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    mission_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    accuracy_m double precision NOT NULL CHECK (accuracy_m>0 AND accuracy_m<=10000),
    measured_at timestamptz(3) NOT NULL,
    received_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    source varchar(20) NOT NULL DEFAULT 'CREW_DEVICE' CHECK (source='CREW_DEVICE'),
    FOREIGN KEY (hospital_id,mission_id) REFERENCES hospitalflow_ambulance.missions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    UNIQUE (hospital_id,mission_id,id),
    UNIQUE (hospital_id,mission_id,staff_id,measured_at),
    CHECK (isfinite(measured_at) AND measured_at BETWEEN received_at-interval '24 hours' AND received_at+interval '2 minutes')
);

CREATE TABLE hospitalflow_ambulance.eta_estimates (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    mission_id uuid NOT NULL,
    destination_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    arrival_estimate timestamptz(3) NOT NULL,
    recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    mission_version integer NOT NULL CHECK (mission_version>0),
    uncertainty_seconds integer CHECK (uncertainty_seconds BETWEEN 0 AND 86400),
    source varchar(20) NOT NULL DEFAULT 'CREW_ESTIMATE' CHECK (source='CREW_ESTIMATE'),
    FOREIGN KEY (hospital_id,mission_id,destination_id) REFERENCES hospitalflow_ambulance.destinations(hospital_id,mission_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    UNIQUE (hospital_id,mission_id,destination_id,id),
    UNIQUE (hospital_id,mission_id,mission_version),
    CHECK (isfinite(arrival_estimate) AND arrival_estimate BETWEEN recorded_at AND recorded_at+interval '24 hours')
);

CREATE TABLE hospitalflow_ambulance.support_requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    mission_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    kind hospitalflow_ambulance.support_kind NOT NULL,
    reason hospitalflow_ambulance.mission_reason NOT NULL CHECK (reason='RESOURCE_UNAVAILABLE'),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    withdrawn_at timestamptz(3),
    withdrawn_by_staff_id uuid,
    FOREIGN KEY (hospital_id,mission_id) REFERENCES hospitalflow_ambulance.missions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,withdrawn_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((withdrawn_at IS NULL)=(withdrawn_by_staff_id IS NULL)),
    CHECK (withdrawn_at IS NULL OR withdrawn_at>=created_at)
);
CREATE UNIQUE INDEX support_requests_open_kind ON hospitalflow_ambulance.support_requests(mission_id,kind) WHERE withdrawn_at IS NULL;

CREATE TABLE hospitalflow_ambulance.prearrival_reports (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    mission_id uuid NOT NULL,
    destination_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    kind hospitalflow_ambulance.notice_kind NOT NULL,
    eta_id uuid,
    gps_sample_id uuid,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (hospital_id,mission_id,destination_id) REFERENCES hospitalflow_ambulance.destinations(hospital_id,mission_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,mission_id,destination_id,eta_id) REFERENCES hospitalflow_ambulance.eta_estimates(hospital_id,mission_id,destination_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,mission_id,gps_sample_id) REFERENCES hospitalflow_ambulance.gps_samples(hospital_id,mission_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    UNIQUE (hospital_id,mission_id,destination_id,kind),
    CHECK ((kind='NEARBY')=(gps_sample_id IS NOT NULL))
);

CREATE TABLE hospitalflow_ambulance.handovers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    mission_id uuid NOT NULL UNIQUE,
    encounter_id uuid NOT NULL,
    destination_id uuid NOT NULL,
    prepared_by_staff_id uuid NOT NULL,
    submitted_by_staff_id uuid,
    prepared_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    submitted_at timestamptz(3),
    FOREIGN KEY (hospital_id,mission_id,encounter_id) REFERENCES hospitalflow_ambulance.prehospital_encounters(hospital_id,mission_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,mission_id,destination_id) REFERENCES hospitalflow_ambulance.destinations(hospital_id,mission_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,prepared_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,submitted_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((submitted_at IS NULL)=(submitted_by_staff_id IS NULL)),
    CHECK (submitted_at IS NULL OR submitted_at>=prepared_at)
);

CREATE INDEX type_capabilities_hospital_id_capability_id_idx ON hospitalflow_ambulance.type_capabilities(hospital_id,capability_id);
CREATE INDEX crew_members_hospital_id_crew_id_idx ON hospitalflow_ambulance.crew_members(hospital_id,crew_id);
CREATE INDEX crew_members_hospital_id_staff_id_idx ON hospitalflow_ambulance.crew_members(hospital_id,staff_id);
CREATE INDEX shifts_hospital_id_crew_id_idx ON hospitalflow_ambulance.shifts(hospital_id,crew_id);
CREATE INDEX inspections_hospital_id_shift_id_vehicle_version_idx ON hospitalflow_ambulance.inspections(hospital_id,shift_id,vehicle_version DESC);
CREATE INDEX inspection_results_hospital_id_type_id_requirement_id_idx ON hospitalflow_ambulance.inspection_results(hospital_id,type_id,requirement_id);
CREATE INDEX missions_hospital_id_created_by_staff_id_idx ON hospitalflow_ambulance.missions(hospital_id,created_by_staff_id);
CREATE INDEX mission_assignments_hospital_id_mission_id_assigned_at_idx ON hospitalflow_ambulance.mission_assignments(hospital_id,mission_id,assigned_at);
CREATE INDEX mission_assignments_hospital_id_shift_id_idx ON hospitalflow_ambulance.mission_assignments(hospital_id,shift_id);
CREATE INDEX prehospital_encounters_hospital_id_patient_id_idx ON hospitalflow_ambulance.prehospital_encounters(hospital_id,patient_id);
CREATE INDEX care_records_hospital_id_mission_id_recorded_at_idx ON hospitalflow_ambulance.care_records(hospital_id,mission_id,recorded_at);
CREATE INDEX gps_samples_hospital_id_mission_id_measured_at_idx ON hospitalflow_ambulance.gps_samples(hospital_id,mission_id,measured_at DESC,received_at DESC,id DESC);
CREATE INDEX eta_estimates_hospital_id_destination_id_mission_version_idx ON hospitalflow_ambulance.eta_estimates(hospital_id,destination_id,mission_version DESC);
CREATE INDEX support_requests_hospital_id_mission_id_created_at_idx ON hospitalflow_ambulance.support_requests(hospital_id,mission_id,created_at);

ALTER TABLE hospitalflow_workflow.workflow_events DROP CONSTRAINT workflow_events_appointment_source_check;
ALTER TABLE hospitalflow_workflow.workflow_events ADD CONSTRAINT workflow_events_domain_source_check
    CHECK ((request_id IS NULL) = (event_type LIKE 'appointment.%' OR event_type LIKE 'ambulance.%'));

CREATE FUNCTION hospitalflow_ambulance.require_scope(allowed boolean)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF allowed IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'Ambulance operation denied.' USING ERRCODE='42501';
    END IF;
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.require_state(allowed boolean,message text)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF allowed IS DISTINCT FROM true THEN RAISE EXCEPTION '%',message USING ERRCODE='23514'; END IF;
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.require_version(actual integer,expected integer)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF expected IS NULL OR actual IS DISTINCT FROM expected THEN
        RAISE EXCEPTION 'Ambulance version conflict.' USING ERRCODE='40001';
    END IF;
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.enter_mutation(h uuid,permission_code text)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE staff_key uuid := hospitalflow_care.current_staff(h);
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(staff_key IS NOT NULL AND hospitalflow_iam.has_hospital_permission(h,permission_code));
    PERFORM 1 FROM hospitalflow.hospitals WHERE id=h AND status='ACTIVE' FOR SHARE;
    PERFORM hospitalflow_ambulance.require_scope(FOUND);
    -- Serialize fleet, shift, and mission writers, including callers with older snapshots.
    INSERT INTO hospitalflow_ambulance.operating_revisions AS r(hospital_id) VALUES(h)
    ON CONFLICT(hospital_id) DO UPDATE SET revision=r.revision+1;
    PERFORM hospitalflow_care.lock_active_staff(h,staff_key);
    PERFORM hospitalflow_ambulance.require_scope(hospitalflow_iam.has_hospital_permission(h,permission_code));
    RETURN staff_key;
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.event(h uuid,resource uuid,kind text,metadata jsonb,mission_key uuid DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE event_key uuid;
BEGIN
    INSERT INTO hospitalflow_workflow.workflow_events(hospital_id,resource_id,actor_auth_user_id,event_type,details,created_at)
    VALUES(h,resource,hospitalflow_iam.auth_subject(),'ambulance.'||kind,
           metadata||jsonb_strip_nulls(jsonb_build_object('transaction',pg_current_xact_id()::text,'missionId',mission_key)),clock_timestamp())
    RETURNING id INTO event_key;
    IF mission_key IS NOT NULL THEN
        INSERT INTO hospitalflow_workflow.outbox(event_id,hospital_id,event_type,payload)
        VALUES(event_key,h,'ambulance.'||kind,jsonb_build_object('missionId',mission_key,'resourceId',resource));
    END IF;
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.duty_permission(h uuid,staff_key uuid,duty hospitalflow_ambulance.crew_duty,permission_code text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN duty='DRIVER' THEN
        hospitalflow_coordination.has_staff_permission(h,staff_key,'AMBULANCE_DRIVER',permission_code)
    ELSE EXISTS (
        SELECT 1 FROM unnest(ARRAY['PARAMEDIC','EMERGENCY_DOCTOR','EMERGENCY_NURSE']) roles(code)
        WHERE hospitalflow_coordination.has_staff_permission(h,staff_key,roles.code,permission_code)
    ) END;
$$;

CREATE FUNCTION hospitalflow_ambulance.crew_has_actor(h uuid,crew_key uuid,permission_code text,lead_only boolean DEFAULT false)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (
        SELECT 1 FROM hospitalflow_ambulance.crew_members c
        WHERE c.hospital_id=h AND c.crew_id=crew_key AND c.ended_at IS NULL
          AND c.staff_id=hospitalflow_care.current_staff(h) AND (NOT lead_only OR c.is_lead)
          AND hospitalflow_ambulance.duty_permission(h,c.staff_id,c.duty,permission_code)
    );
$$;

CREATE FUNCTION hospitalflow_ambulance.crew_is_eligible(h uuid,crew_key uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (SELECT 1 FROM hospitalflow_ambulance.crews WHERE hospital_id=h AND id=crew_key AND retired_at IS NULL)
      AND EXISTS (SELECT 1 FROM hospitalflow_ambulance.crew_members
                  WHERE hospital_id=h AND crew_id=crew_key AND ended_at IS NULL AND duty='DRIVER')
      AND EXISTS (SELECT 1 FROM hospitalflow_ambulance.crew_members
                  WHERE hospital_id=h AND crew_id=crew_key AND ended_at IS NULL AND is_lead)
      AND NOT EXISTS (
          SELECT 1 FROM hospitalflow_ambulance.crew_members c
          WHERE c.hospital_id=h AND c.crew_id=crew_key AND c.ended_at IS NULL
            AND NOT hospitalflow_ambulance.duty_permission(h,c.staff_id,c.duty,'ambulance.crew.operate')
      );
$$;

CREATE FUNCTION hospitalflow_ambulance.mission_crew(h uuid,mission_key uuid,permission_code text,lead_only boolean DEFAULT false)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (
        SELECT 1 FROM hospitalflow_ambulance.mission_assignments a
        JOIN hospitalflow_ambulance.shifts s ON s.hospital_id=a.hospital_id AND s.id=a.shift_id
        WHERE a.hospital_id=h AND a.mission_id=mission_key AND a.ended_at IS NULL AND s.closed_at IS NULL
          AND hospitalflow_ambulance.crew_has_actor(h,s.crew_id,permission_code,lead_only)
    );
$$;

CREATE FUNCTION hospitalflow_ambulance.was_mission_crew(
    h uuid,mission_key uuid,permission_code text,lead_only boolean DEFAULT false,final_disposition hospitalflow_ambulance.assignment_end DEFAULT NULL
) RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (
        SELECT 1 FROM hospitalflow_ambulance.mission_assignments a
        JOIN hospitalflow_ambulance.shifts s ON s.hospital_id=a.hospital_id AND s.id=a.shift_id
        JOIN hospitalflow_ambulance.crew_members c ON c.hospital_id=s.hospital_id AND c.crew_id=s.crew_id
        WHERE a.hospital_id=h AND a.mission_id=mission_key AND a.ended_at IS NOT NULL
          AND (final_disposition IS NULL OR a.disposition=final_disposition)
          AND c.staff_id=hospitalflow_care.current_staff(h) AND c.joined_at<=a.assigned_at
          AND (c.ended_at IS NULL OR c.ended_at>=a.ended_at) AND (NOT lead_only OR c.is_lead)
          AND hospitalflow_ambulance.duty_permission(h,c.staff_id,c.duty,permission_code)
    );
$$;

CREATE FUNCTION hospitalflow_ambulance.dispatch_scope(m hospitalflow_ambulance.missions,permission_code text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT m.created_by_staff_id=hospitalflow_care.current_staff(m.hospital_id) AND
           hospitalflow_coordination.has_staff_permission(m.hospital_id,m.created_by_staff_id,'EMERGENCY_DISPATCHER',permission_code);
$$;

CREATE FUNCTION hospitalflow_ambulance.lock_mission(h uuid,mission_key uuid)
RETURNS hospitalflow_ambulance.missions LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE m hospitalflow_ambulance.missions%ROWTYPE;
BEGIN
    SELECT * INTO m FROM hospitalflow_ambulance.missions WHERE hospital_id=h AND id=mission_key FOR UPDATE;
    PERFORM hospitalflow_ambulance.require_scope(m.id IS NOT NULL);
    RETURN m;
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.current_assignment(h uuid,mission_key uuid)
RETURNS hospitalflow_ambulance.mission_assignments LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT a FROM hospitalflow_ambulance.mission_assignments a WHERE a.hospital_id=h AND a.mission_id=mission_key AND a.ended_at IS NULL;
$$;

CREATE FUNCTION hospitalflow_ambulance.current_destination(h uuid,mission_key uuid)
RETURNS hospitalflow_ambulance.destinations LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT d FROM hospitalflow_ambulance.destinations d WHERE d.hospital_id=h AND d.mission_id=mission_key
    ORDER BY d.mission_version DESC LIMIT 1;
$$;

CREATE FUNCTION hospitalflow_ambulance.destination_active(d hospitalflow_ambulance.destinations)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (SELECT 1 FROM hospitalflow.hospitals WHERE id=d.receiving_hospital_id AND status='ACTIVE');
$$;

CREATE FUNCTION hospitalflow_ambulance.utc_text(instant timestamptz)
RETURNS text LANGUAGE sql STABLE STRICT SET search_path = pg_catalog, pg_temp AS $$
    SELECT to_char(instant AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
$$;

CREATE FUNCTION hospitalflow_ambulance.ready(v hospitalflow_ambulance.vehicles,s hospitalflow_ambulance.shifts)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT v.retired_at IS NULL AND v.inspection_after_version>0 AND s.id IS NOT NULL AND s.closed_at IS NULL
      AND hospitalflow_ambulance.crew_is_eligible(v.hospital_id,s.crew_id)
      AND EXISTS (
        SELECT 1 FROM (
            SELECT i.id,i.cleaned,i.restocked,i.vehicle_version FROM hospitalflow_ambulance.inspections i
            WHERE i.hospital_id=v.hospital_id AND i.shift_id=s.id
            ORDER BY i.vehicle_version DESC LIMIT 1
        ) last_check
        WHERE last_check.cleaned AND last_check.restocked AND last_check.vehicle_version>v.inspection_after_version
          AND EXISTS (SELECT 1 FROM hospitalflow_ambulance.equipment_requirements r
                      WHERE r.hospital_id=v.hospital_id AND r.type_id=v.type_id AND r.mandatory)
          AND NOT EXISTS (
            SELECT 1 FROM hospitalflow_ambulance.equipment_requirements r
            WHERE r.hospital_id=v.hospital_id AND r.type_id=v.type_id AND r.mandatory
              AND NOT EXISTS (SELECT 1 FROM hospitalflow_ambulance.inspection_results a
                  WHERE a.inspection_id=last_check.id AND a.requirement_id=r.id AND a.result='PASS')
          )
      );
$$;

CREATE FUNCTION hospitalflow_ambulance.change_vehicle(
    v hospitalflow_ambulance.vehicles,desired hospitalflow_ambulance.availability,reset_inspection boolean DEFAULT false
) RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    UPDATE hospitalflow_ambulance.vehicles SET availability=desired,version=version+1,
        inspection_after_version=CASE WHEN reset_inspection THEN v.version+1 ELSE v.inspection_after_version END
    WHERE id=v.id;
    IF desired<>v.availability THEN
        PERFORM hospitalflow_ambulance.event(v.hospital_id,v.id,'vehicle.availability',
            jsonb_build_object('from',v.availability,'to',desired));
    END IF;
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.change_status(
    m hospitalflow_ambulance.missions,desired hospitalflow_ambulance.mission_status,
    cause hospitalflow_ambulance.mission_reason DEFAULT NULL
) RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    UPDATE hospitalflow_ambulance.missions SET status=desired,reason=cause,version=version+1,
        closed_at=CASE WHEN desired IN ('NO_TRANSPORT','CANCELLED') THEN clock_timestamp() END
    WHERE id=m.id;
    PERFORM hospitalflow_ambulance.event(m.hospital_id,m.id,'mission.'||lower(desired::text),
        jsonb_strip_nulls(jsonb_build_object('from',m.status,'to',desired,'version',m.version+1,'reason',cause)),m.id);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.reject_history_change()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RAISE EXCEPTION 'Ambulance history must be retained.' USING ERRCODE='23514';
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.close_history()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE fields text[] := TG_ARGV;
BEGIN
    IF to_jsonb(OLD)-fields IS DISTINCT FROM to_jsonb(NEW)-fields
       OR (to_jsonb(OLD)->>TG_ARGV[0]) IS NOT NULL OR (to_jsonb(NEW)->>TG_ARGV[0]) IS NULL THEN
        RAISE EXCEPTION 'Historical ambulance rows can be closed once.' USING ERRCODE='23514';
    END IF;
    IF TG_TABLE_NAME='shifts' AND EXISTS (
        SELECT 1 FROM hospitalflow_ambulance.mission_assignments a WHERE a.shift_id=OLD.id AND a.ended_at IS NULL
    ) THEN RAISE EXCEPTION 'Shift retains a mission responsibility.' USING ERRCODE='23514'; END IF;
    RETURN NEW;
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.protect_vehicle()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE mutable text[] := ARRAY['availability','inspection_after_version','retired_at','version','updated_at'];
BEGIN
    IF to_jsonb(OLD)-mutable IS DISTINCT FROM to_jsonb(NEW)-mutable OR OLD.retired_at IS NOT NULL
       OR NEW.version<>OLD.version+1 OR (NEW.retired_at IS NOT NULL AND OLD.availability<>'OFF_DUTY') OR NOT (
          OLD.availability=NEW.availability
          OR (OLD.availability='OFF_DUTY' AND NEW.availability IN ('INSPECTION_REQUIRED','MAINTENANCE'))
          OR (OLD.availability='MAINTENANCE' AND NEW.availability='OFF_DUTY')
          OR (OLD.availability IN ('INSPECTION_REQUIRED','RECOVERY_REQUIRED') AND NEW.availability IN ('AVAILABLE','UNAVAILABLE','OFF_DUTY'))
          OR (OLD.availability='AVAILABLE' AND NEW.availability IN ('RESERVED','OFF_DUTY','INSPECTION_REQUIRED','UNAVAILABLE'))
          OR (OLD.availability='UNAVAILABLE' AND NEW.availability IN ('INSPECTION_REQUIRED','OFF_DUTY'))
          OR (OLD.availability='RESERVED' AND NEW.availability IN ('AVAILABLE','INSPECTION_REQUIRED','ON_MISSION'))
          OR (OLD.availability='ON_MISSION' AND NEW.availability='RECOVERY_REQUIRED')
       ) THEN RAISE EXCEPTION 'Invalid vehicle transition or immutable ownership.' USING ERRCODE='23514'; END IF;
    NEW.updated_at := GREATEST(OLD.updated_at,clock_timestamp());
    RETURN NEW;
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.protect_mission()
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
       ) THEN RAISE EXCEPTION 'Invalid mission transition or immutable ownership.' USING ERRCODE='23514'; END IF;
    IF NEW.status IN ('NO_TRANSPORT','CANCELLED') AND (
        EXISTS (SELECT 1 FROM hospitalflow_ambulance.prehospital_encounters e WHERE e.mission_id=OLD.id)
        OR EXISTS (SELECT 1 FROM hospitalflow_ambulance.support_requests r WHERE r.mission_id=OLD.id AND r.withdrawn_at IS NULL)
    ) THEN RAISE EXCEPTION 'Mission retains outstanding responsibility.' USING ERRCODE='23514'; END IF;
    IF NEW.status='HANDOVER_PENDING' AND NOT EXISTS (
        SELECT 1 FROM hospitalflow_ambulance.handovers x WHERE x.mission_id=OLD.id AND x.submitted_at IS NOT NULL
    ) THEN RAISE EXCEPTION 'Submitted handover evidence is required.' USING ERRCODE='23514'; END IF;
    NEW.updated_at := GREATEST(OLD.updated_at,clock_timestamp());
    RETURN NEW;
END;
$$;

CREATE TRIGGER vehicles_protect BEFORE UPDATE ON hospitalflow_ambulance.vehicles
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_ambulance.protect_vehicle();
CREATE TRIGGER missions_protect BEFORE UPDATE ON hospitalflow_ambulance.missions
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_ambulance.protect_mission();
CREATE TRIGGER fleet_types_close BEFORE UPDATE ON hospitalflow_ambulance.fleet_types
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_ambulance.close_history('retired_at');
CREATE TRIGGER capabilities_close BEFORE UPDATE ON hospitalflow_ambulance.capabilities
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_ambulance.close_history('retired_at');
CREATE TRIGGER crews_close BEFORE UPDATE ON hospitalflow_ambulance.crews
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_ambulance.close_history('retired_at');
CREATE TRIGGER crew_members_close BEFORE UPDATE ON hospitalflow_ambulance.crew_members
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_ambulance.close_history('ended_at');
CREATE TRIGGER shifts_close BEFORE UPDATE ON hospitalflow_ambulance.shifts
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_ambulance.close_history('closed_at','closed_by_staff_id');
CREATE TRIGGER mission_assignments_close BEFORE UPDATE ON hospitalflow_ambulance.mission_assignments
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_ambulance.close_history('ended_at','disposition','reason');
CREATE TRIGGER support_requests_close BEFORE UPDATE ON hospitalflow_ambulance.support_requests
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_ambulance.close_history('withdrawn_at','withdrawn_by_staff_id');
CREATE TRIGGER handovers_submit BEFORE UPDATE ON hospitalflow_ambulance.handovers
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_ambulance.close_history('submitted_at','submitted_by_staff_id');

CREATE FUNCTION hospitalflow_ambulance.create_fleet_type(h uuid,code_value text,label_value text,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE result uuid;
BEGIN
    PERFORM hospitalflow_ambulance.enter_mutation(h,'ambulance.fleet.manage');
    result := hospitalflow_workflow.claim(h,'amb_create_fleet_type',retry_key,jsonb_build_array(code_value,label_value));
    IF result IS NOT NULL THEN RETURN result; END IF;
    INSERT INTO hospitalflow_ambulance.fleet_types(hospital_id,code,label)
    VALUES(h,code_value,label_value) RETURNING id INTO result;
    PERFORM hospitalflow_ambulance.event(h,result,'fleet.type_created','{}');
    RETURN hospitalflow_workflow.retain_result(h,'amb_create_fleet_type',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.create_capability(h uuid,code_value text,label_value text,capability hospitalflow_ambulance.capability_kind,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE result uuid;
BEGIN
    PERFORM hospitalflow_ambulance.enter_mutation(h,'ambulance.fleet.manage');
    result := hospitalflow_workflow.claim(h,'amb_create_capability',retry_key,jsonb_build_array(code_value,label_value,capability));
    IF result IS NOT NULL THEN RETURN result; END IF;
    INSERT INTO hospitalflow_ambulance.capabilities(hospital_id,code,label,kind)
    VALUES(h,code_value,label_value,capability) RETURNING id INTO result;
    PERFORM hospitalflow_ambulance.event(h,result,'fleet.capability_created','{}');
    RETURN hospitalflow_workflow.retain_result(h,'amb_create_capability',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.map_capability(h uuid,type_key uuid,capability_key uuid,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE result uuid;
BEGIN
    PERFORM hospitalflow_ambulance.enter_mutation(h,'ambulance.fleet.manage');
    result := hospitalflow_workflow.claim(h,'amb_map_capability',retry_key,jsonb_build_array(type_key,capability_key));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_ambulance.require_scope(EXISTS (
        SELECT 1 FROM hospitalflow_ambulance.fleet_types WHERE hospital_id=h AND id=type_key AND retired_at IS NULL
    ) AND EXISTS (SELECT 1 FROM hospitalflow_ambulance.capabilities WHERE hospital_id=h AND id=capability_key AND retired_at IS NULL));
    INSERT INTO hospitalflow_ambulance.type_capabilities(hospital_id,type_id,capability_id)
    VALUES(h,type_key,capability_key) RETURNING id INTO result;
    PERFORM hospitalflow_ambulance.event(h,result,'fleet.capability_mapped','{}');
    RETURN hospitalflow_workflow.retain_result(h,'amb_map_capability',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.create_requirement(h uuid,type_key uuid,code_value text,label_value text,required boolean,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE result uuid;
BEGIN
    PERFORM hospitalflow_ambulance.enter_mutation(h,'ambulance.fleet.manage');
    result := hospitalflow_workflow.claim(h,'amb_create_requirement',retry_key,jsonb_build_array(type_key,code_value,label_value,required));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_ambulance.require_scope(EXISTS (
        SELECT 1 FROM hospitalflow_ambulance.fleet_types WHERE hospital_id=h AND id=type_key AND retired_at IS NULL
    ));
    INSERT INTO hospitalflow_ambulance.equipment_requirements(hospital_id,type_id,code,label,mandatory)
    VALUES(h,type_key,code_value,label_value,required) RETURNING id INTO result;
    PERFORM hospitalflow_ambulance.event(h,result,'equipment.requirement_created','{}');
    RETURN hospitalflow_workflow.retain_result(h,'amb_create_requirement',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.register_vehicle(h uuid,type_key uuid,code_value text,label_value text,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE result uuid;
BEGIN
    PERFORM hospitalflow_ambulance.enter_mutation(h,'ambulance.fleet.manage');
    result := hospitalflow_workflow.claim(h,'amb_register_vehicle',retry_key,jsonb_build_array(type_key,code_value,label_value));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_ambulance.require_scope(EXISTS (
        SELECT 1 FROM hospitalflow_ambulance.fleet_types WHERE hospital_id=h AND id=type_key AND retired_at IS NULL
    ));
    INSERT INTO hospitalflow_ambulance.vehicles(hospital_id,type_id,fleet_code,label)
    VALUES(h,type_key,code_value,label_value) RETURNING id INTO result;
    PERFORM hospitalflow_ambulance.event(h,result,'fleet.vehicle_registered','{}');
    RETURN hospitalflow_workflow.retain_result(h,'amb_register_vehicle',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.register_crew(h uuid,code_value text,label_value text,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE result uuid;
BEGIN
    PERFORM hospitalflow_ambulance.enter_mutation(h,'ambulance.crew.manage');
    result := hospitalflow_workflow.claim(h,'amb_register_crew',retry_key,jsonb_build_array(code_value,label_value));
    IF result IS NOT NULL THEN RETURN result; END IF;
    INSERT INTO hospitalflow_ambulance.crews(hospital_id,code,label)
    VALUES(h,code_value,label_value) RETURNING id INTO result;
    PERFORM hospitalflow_ambulance.event(h,result,'crew.registered','{}');
    RETURN hospitalflow_workflow.retain_result(h,'amb_register_crew',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.retire_catalog(h uuid,kind text,entry_key uuid,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE result uuid;
BEGIN
    PERFORM hospitalflow_ambulance.enter_mutation(h,CASE WHEN kind='CREW' THEN 'ambulance.crew.manage' ELSE 'ambulance.fleet.manage' END);
    result := hospitalflow_workflow.claim(h,'amb_catalog_retire',retry_key,jsonb_build_array(kind,entry_key));
    IF result IS NOT NULL THEN RETURN result; END IF;
    CASE kind
      WHEN 'TYPE' THEN
        PERFORM hospitalflow_ambulance.require_state(NOT EXISTS (
            SELECT 1 FROM hospitalflow_ambulance.vehicles WHERE hospital_id=h AND type_id=entry_key AND retired_at IS NULL
        ),'Fleet type has active vehicles.');
        UPDATE hospitalflow_ambulance.fleet_types SET retired_at=clock_timestamp()
        WHERE hospital_id=h AND id=entry_key AND retired_at IS NULL RETURNING id INTO result;
      WHEN 'CAPABILITY' THEN
        UPDATE hospitalflow_ambulance.capabilities SET retired_at=clock_timestamp()
        WHERE hospital_id=h AND id=entry_key AND retired_at IS NULL RETURNING id INTO result;
      WHEN 'CREW' THEN
        PERFORM hospitalflow_ambulance.require_state(NOT EXISTS (
            SELECT 1 FROM hospitalflow_ambulance.crew_members WHERE hospital_id=h AND crew_id=entry_key AND ended_at IS NULL
        ),'Crew has active members.');
        UPDATE hospitalflow_ambulance.crews SET retired_at=clock_timestamp()
        WHERE hospital_id=h AND id=entry_key AND retired_at IS NULL RETURNING id INTO result;
      ELSE RAISE EXCEPTION 'Unsupported catalog entry.' USING ERRCODE='23514';
    END CASE;
    PERFORM hospitalflow_ambulance.require_scope(result IS NOT NULL);
    PERFORM hospitalflow_ambulance.event(h,result,'catalog.retired',jsonb_build_object('kind',kind));
    RETURN hospitalflow_workflow.retain_result(h,'amb_catalog_retire',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.retire_vehicle(h uuid,vehicle_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v hospitalflow_ambulance.vehicles%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_ambulance.enter_mutation(h,'ambulance.fleet.manage');
    SELECT * INTO v FROM hospitalflow_ambulance.vehicles WHERE hospital_id=h AND id=vehicle_key FOR UPDATE;
    PERFORM hospitalflow_ambulance.require_scope(v.id IS NOT NULL);
    result := hospitalflow_workflow.claim(h,'amb_vehicle_retire',retry_key,jsonb_build_array(vehicle_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_ambulance.require_version(v.version,expected);
    PERFORM hospitalflow_ambulance.require_state(v.retired_at IS NULL AND v.availability='OFF_DUTY' AND NOT EXISTS (
        SELECT 1 FROM hospitalflow_ambulance.shifts WHERE hospital_id=h AND vehicle_id=vehicle_key AND closed_at IS NULL
    ),'Vehicle must be off duty with no active shift.');
    UPDATE hospitalflow_ambulance.vehicles SET retired_at=clock_timestamp(),version=version+1 WHERE id=v.id;
    PERFORM hospitalflow_ambulance.event(h,v.id,'fleet.vehicle_retired','{}');
    RETURN hospitalflow_workflow.retain_result(h,'amb_vehicle_retire',retry_key,v.id);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.set_crew_member(
    h uuid,crew_key uuid,staff_key uuid,duty_value hospitalflow_ambulance.crew_duty,leader boolean,assign_member boolean,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE result uuid;
BEGIN
    PERFORM hospitalflow_ambulance.enter_mutation(h,'ambulance.crew.manage');
    PERFORM hospitalflow_ambulance.require_scope(EXISTS (
        SELECT 1 FROM hospitalflow_ambulance.crews WHERE hospital_id=h AND id=crew_key AND retired_at IS NULL));
    result := hospitalflow_workflow.claim(h,'amb_crew_member',retry_key,jsonb_build_array(crew_key,staff_key,duty_value,leader,assign_member));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_ambulance.require_state(NOT EXISTS (
        SELECT 1 FROM hospitalflow_ambulance.shifts WHERE hospital_id=h AND crew_id=crew_key AND closed_at IS NULL
    ),'Crew membership is fixed during an active shift.');
    IF assign_member IS TRUE THEN
        PERFORM hospitalflow_ambulance.require_scope(hospitalflow_ambulance.duty_permission(h,staff_key,duty_value,'ambulance.crew.operate'));
        PERFORM hospitalflow_care.lock_active_staff(h,staff_key);
        INSERT INTO hospitalflow_ambulance.crew_members(hospital_id,crew_id,staff_id,duty,is_lead,joined_at)
        VALUES(h,crew_key,staff_key,duty_value,leader,clock_timestamp()) RETURNING id INTO result;
    ELSIF assign_member IS FALSE THEN
        UPDATE hospitalflow_ambulance.crew_members SET ended_at=GREATEST(joined_at,clock_timestamp())
        WHERE hospital_id=h AND crew_id=crew_key AND staff_id=staff_key AND ended_at IS NULL RETURNING id INTO result;
        PERFORM hospitalflow_ambulance.require_scope(result IS NOT NULL);
    ELSE
        RAISE EXCEPTION 'Crew assignment decision is required.' USING ERRCODE='23514';
    END IF;
    PERFORM hospitalflow_ambulance.event(h,result,'crew.membership',jsonb_build_object('assigned',assign_member));
    RETURN hospitalflow_workflow.retain_result(h,'amb_crew_member',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.shift_scope(h uuid,crew_key uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_ambulance.crew_has_actor(h,crew_key,'ambulance.shift.manage',true)
      OR hospitalflow_coordination.has_staff_permission(h,hospitalflow_care.current_staff(h),'HOSPITAL_ADMIN','ambulance.shift.manage');
$$;

CREATE FUNCTION hospitalflow_ambulance.activate_shift(h uuid,vehicle_key uuid,crew_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    actor uuid := hospitalflow_ambulance.enter_mutation(h,'ambulance.shift.manage');
    v hospitalflow_ambulance.vehicles%ROWTYPE;
    result uuid;
BEGIN
    SELECT * INTO v FROM hospitalflow_ambulance.vehicles WHERE hospital_id=h AND id=vehicle_key FOR UPDATE;
    PERFORM hospitalflow_ambulance.require_scope(v.id IS NOT NULL AND hospitalflow_ambulance.shift_scope(h,crew_key));
    result := hospitalflow_workflow.claim(h,'amb_shift_open',retry_key,jsonb_build_array(vehicle_key,crew_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_ambulance.require_version(v.version,expected);
    PERFORM hospitalflow_ambulance.require_state(v.retired_at IS NULL AND v.availability='OFF_DUTY'
        AND hospitalflow_ambulance.crew_is_eligible(h,crew_key),'Vehicle or crew is ineligible for an active shift.');
    INSERT INTO hospitalflow_ambulance.shifts(hospital_id,vehicle_id,crew_id,opened_by_staff_id,opened_at)
    VALUES(h,vehicle_key,crew_key,actor,clock_timestamp()) RETURNING id INTO result;
    PERFORM hospitalflow_ambulance.change_vehicle(v,'INSPECTION_REQUIRED',true);
    PERFORM hospitalflow_ambulance.event(h,result,'shift.opened','{}');
    RETURN hospitalflow_workflow.retain_result(h,'amb_shift_open',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.complete_shift(h uuid,shift_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    actor uuid := hospitalflow_ambulance.enter_mutation(h,'ambulance.shift.manage');
    s hospitalflow_ambulance.shifts%ROWTYPE;
    v hospitalflow_ambulance.vehicles%ROWTYPE;
    result uuid;
BEGIN
    SELECT * INTO s FROM hospitalflow_ambulance.shifts WHERE hospital_id=h AND id=shift_key;
    PERFORM hospitalflow_ambulance.require_scope(s.id IS NOT NULL AND hospitalflow_ambulance.shift_scope(h,s.crew_id));
    result := hospitalflow_workflow.claim(h,'amb_shift_close',retry_key,jsonb_build_array(shift_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    SELECT * INTO STRICT v FROM hospitalflow_ambulance.vehicles WHERE id=s.vehicle_id FOR UPDATE;
    PERFORM hospitalflow_ambulance.require_version(v.version,expected);
    PERFORM hospitalflow_ambulance.require_state(s.closed_at IS NULL AND v.availability NOT IN ('RESERVED','ON_MISSION'),
        'Shift has ended or remains responsible for a mission.');
    UPDATE hospitalflow_ambulance.shifts SET closed_at=GREATEST(opened_at,clock_timestamp()),closed_by_staff_id=actor WHERE id=s.id;
    PERFORM hospitalflow_ambulance.change_vehicle(v,'OFF_DUTY');
    PERFORM hospitalflow_ambulance.event(h,s.id,'shift.closed','{}');
    RETURN hospitalflow_workflow.retain_result(h,'amb_shift_close',retry_key,s.id);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.record_inspection(
    h uuid,shift_key uuid,cleaned_value boolean,restocked_value boolean,checks jsonb,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    actor uuid := hospitalflow_ambulance.enter_mutation(h,'ambulance.equipment.inspect');
    s hospitalflow_ambulance.shifts%ROWTYPE;
    v hospitalflow_ambulance.vehicles%ROWTYPE;
    result uuid;
BEGIN
    SELECT * INTO s FROM hospitalflow_ambulance.shifts WHERE hospital_id=h AND id=shift_key;
    PERFORM hospitalflow_ambulance.require_scope(s.id IS NOT NULL AND
        hospitalflow_ambulance.crew_has_actor(h,s.crew_id,'ambulance.equipment.inspect'));
    result := hospitalflow_workflow.claim(h,'amb_inspection',retry_key,jsonb_build_array(shift_key,cleaned_value,restocked_value,checks,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    SELECT * INTO STRICT v FROM hospitalflow_ambulance.vehicles WHERE id=s.vehicle_id FOR UPDATE;
    PERFORM hospitalflow_ambulance.require_version(v.version,expected);
    PERFORM hospitalflow_ambulance.require_state(s.closed_at IS NULL AND v.retired_at IS NULL
        AND v.availability IN ('AVAILABLE','INSPECTION_REQUIRED','RECOVERY_REQUIRED') AND jsonb_typeof(checks)='object',
        'An eligible shift and a checklist object are required.');
    PERFORM hospitalflow_ambulance.require_state(NOT EXISTS (
        SELECT 1 FROM jsonb_each_text(checks) c
        WHERE c.value IS NULL OR c.value NOT IN ('PASS','FAILED','MISSING') OR NOT EXISTS (
            SELECT 1 FROM hospitalflow_ambulance.equipment_requirements r WHERE r.hospital_id=h AND r.type_id=v.type_id AND r.id::text=c.key)
    ),'Unknown checklist item or result.');
    INSERT INTO hospitalflow_ambulance.inspections(hospital_id,vehicle_id,shift_id,type_id,staff_id,cleaned,restocked,vehicle_version,recorded_at)
    VALUES(h,v.id,s.id,v.type_id,actor,cleaned_value,restocked_value,v.version+1,clock_timestamp()) RETURNING id INTO result;
    INSERT INTO hospitalflow_ambulance.inspection_results(hospital_id,type_id,inspection_id,requirement_id,result)
    SELECT h,v.type_id,result,r.id,COALESCE(checks->>r.id::text,'MISSING')::hospitalflow_ambulance.check_result
    FROM hospitalflow_ambulance.equipment_requirements r WHERE r.hospital_id=h AND r.type_id=v.type_id;
    PERFORM hospitalflow_ambulance.change_vehicle(v,CASE WHEN v.availability='AVAILABLE' THEN 'INSPECTION_REQUIRED'::hospitalflow_ambulance.availability ELSE v.availability END);
    PERFORM hospitalflow_ambulance.event(h,result,'equipment.inspected','{}');
    RETURN hospitalflow_workflow.retain_result(h,'amb_inspection',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.confirm_readiness(h uuid,shift_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    s hospitalflow_ambulance.shifts%ROWTYPE;
    v hospitalflow_ambulance.vehicles%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_ambulance.enter_mutation(h,'ambulance.readiness.confirm');
    SELECT * INTO s FROM hospitalflow_ambulance.shifts WHERE hospital_id=h AND id=shift_key;
    PERFORM hospitalflow_ambulance.require_scope(s.id IS NOT NULL AND
        hospitalflow_ambulance.crew_has_actor(h,s.crew_id,'ambulance.readiness.confirm',true));
    result := hospitalflow_workflow.claim(h,'amb_readiness',retry_key,jsonb_build_array(shift_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    SELECT * INTO STRICT v FROM hospitalflow_ambulance.vehicles WHERE id=s.vehicle_id FOR UPDATE;
    PERFORM hospitalflow_ambulance.require_version(v.version,expected);
    PERFORM hospitalflow_ambulance.require_state(v.availability IN ('INSPECTION_REQUIRED','RECOVERY_REQUIRED')
        AND hospitalflow_ambulance.ready(v,s),'Readiness requires passing mandatory checks, cleaning and restocking.');
    PERFORM hospitalflow_ambulance.change_vehicle(v,'AVAILABLE');
    PERFORM hospitalflow_ambulance.event(h,v.id,'vehicle.readiness_confirmed',jsonb_build_object('recovery',v.availability='RECOVERY_REQUIRED'));
    RETURN hospitalflow_workflow.retain_result(h,'amb_readiness',retry_key,v.id);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.set_vehicle_state(
    h uuid,vehicle_key uuid,desired hospitalflow_ambulance.availability,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v hospitalflow_ambulance.vehicles%ROWTYPE;
    s hospitalflow_ambulance.shifts%ROWTYPE;
    result uuid;
    maintenance boolean := desired IN ('MAINTENANCE','OFF_DUTY');
BEGIN
    PERFORM hospitalflow_ambulance.enter_mutation(h,CASE WHEN maintenance THEN 'ambulance.fleet.manage' ELSE 'ambulance.availability.manage' END);
    SELECT * INTO v FROM hospitalflow_ambulance.vehicles WHERE hospital_id=h AND id=vehicle_key FOR UPDATE;
    SELECT * INTO s FROM hospitalflow_ambulance.shifts WHERE hospital_id=h AND vehicle_id=vehicle_key AND closed_at IS NULL;
    PERFORM hospitalflow_ambulance.require_scope(v.id IS NOT NULL AND (maintenance OR
        hospitalflow_coordination.has_staff_permission(h,hospitalflow_care.current_staff(h),'HOSPITAL_ADMIN','ambulance.availability.manage')
        OR hospitalflow_ambulance.crew_has_actor(h,s.crew_id,'ambulance.availability.manage',true)));
    result := hospitalflow_workflow.claim(h,'amb_vehicle_state',retry_key,jsonb_build_array(vehicle_key,desired,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_ambulance.require_version(v.version,expected);
    PERFORM hospitalflow_ambulance.require_state(v.retired_at IS NULL AND (
        (s.id IS NULL AND ((desired='MAINTENANCE' AND v.availability='OFF_DUTY') OR (desired='OFF_DUTY' AND v.availability='MAINTENANCE')))
        OR (s.id IS NOT NULL AND ((desired='UNAVAILABLE' AND v.availability IN ('AVAILABLE','INSPECTION_REQUIRED','RECOVERY_REQUIRED'))
             OR (desired='INSPECTION_REQUIRED' AND v.availability='UNAVAILABLE')))
    ),'Vehicle state requires maintenance or an available shift context.');
    PERFORM hospitalflow_ambulance.change_vehicle(v,desired,desired='INSPECTION_REQUIRED');
    RETURN hospitalflow_workflow.retain_result(h,'amb_vehicle_state',retry_key,v.id);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.reserve_shift(h uuid,mission_key uuid,shift_key uuid,actor uuid)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    s hospitalflow_ambulance.shifts%ROWTYPE;
    v hospitalflow_ambulance.vehicles%ROWTYPE;
    result uuid;
BEGIN
    SELECT * INTO s FROM hospitalflow_ambulance.shifts WHERE hospital_id=h AND id=shift_key;
    PERFORM hospitalflow_ambulance.require_scope(s.id IS NOT NULL);
    SELECT * INTO STRICT v FROM hospitalflow_ambulance.vehicles WHERE hospital_id=h AND id=s.vehicle_id FOR UPDATE;
    PERFORM hospitalflow_ambulance.require_state(v.availability='AVAILABLE' AND hospitalflow_ambulance.ready(v,s),
        'Shift does not have a ready ambulance and eligible crew.');
    INSERT INTO hospitalflow_ambulance.mission_assignments(hospital_id,mission_id,vehicle_id,shift_id,assigned_by_staff_id,assigned_at)
    VALUES(h,mission_key,v.id,s.id,actor,clock_timestamp()) RETURNING id INTO result;
    PERFORM hospitalflow_ambulance.change_vehicle(v,'RESERVED');
    PERFORM hospitalflow_ambulance.event(h,result,'mission.assigned','{}',mission_key);
    RETURN result;
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.release_assignment(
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
        WHEN outcome='NO_TRANSPORT' THEN 'RECOVERY_REQUIRED'
        WHEN hospitalflow_ambulance.ready(v,s) THEN 'AVAILABLE'
        ELSE 'INSPECTION_REQUIRED'
    END;
    PERFORM hospitalflow_ambulance.change_vehicle(v,next_state,outcome='NO_TRANSPORT');
    PERFORM hospitalflow_ambulance.event(a.hospital_id,a.id,'assignment.ended',jsonb_build_object('disposition',outcome));
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.assign_mission(h uuid,reference_value text,shift_key uuid,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    actor uuid := hospitalflow_ambulance.enter_mutation(h,'ambulance.mission.assign');
    result uuid;
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(
        hospitalflow_coordination.has_staff_permission(h,actor,'EMERGENCY_DISPATCHER','ambulance.mission.assign'));
    result := hospitalflow_workflow.claim(h,'amb_mission_assign',retry_key,jsonb_build_array(reference_value,shift_key));
    IF result IS NOT NULL THEN RETURN result; END IF;
    INSERT INTO hospitalflow_ambulance.missions(hospital_id,reference,created_by_staff_id)
    VALUES(h,reference_value,actor) RETURNING id INTO result;
    PERFORM hospitalflow_ambulance.reserve_shift(h,result,shift_key,actor);
    RETURN hospitalflow_workflow.retain_result(h,'amb_mission_assign',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.reassign_mission(h uuid,mission_key uuid,shift_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    actor uuid := hospitalflow_ambulance.enter_mutation(h,'ambulance.mission.assign');
    m hospitalflow_ambulance.missions := hospitalflow_ambulance.lock_mission(h,mission_key);
    a hospitalflow_ambulance.mission_assignments;
    result uuid;
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(hospitalflow_ambulance.dispatch_scope(m,'ambulance.mission.assign'));
    result := hospitalflow_workflow.claim(h,'amb_mission_reassign',retry_key,jsonb_build_array(mission_key,shift_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_ambulance.require_version(m.version,expected);
    a := hospitalflow_ambulance.current_assignment(h,mission_key);
    PERFORM hospitalflow_ambulance.require_state(m.status IN ('ASSIGNED','DECLINED') AND a.shift_id IS DISTINCT FROM shift_key,
        'Reassignment must precede acceptance and target a different active shift.');
    IF a.id IS NOT NULL THEN PERFORM hospitalflow_ambulance.release_assignment(a,'REASSIGNED',NULL); END IF;
    PERFORM hospitalflow_ambulance.reserve_shift(h,mission_key,shift_key,actor);
    UPDATE hospitalflow_ambulance.missions SET status='ASSIGNED',reason=NULL,version=version+1 WHERE id=mission_key;
    RETURN hospitalflow_workflow.retain_result(h,'amb_mission_reassign',retry_key,mission_key);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.advance_mission(
    h uuid,mission_key uuid,desired hospitalflow_ambulance.mission_status,cause hospitalflow_ambulance.mission_reason,
    destination_key uuid,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    permission_code text := CASE
        WHEN desired='CANCELLED' THEN 'ambulance.mission.assign'
        WHEN desired IN ('ACCEPTED','DECLINED') THEN 'ambulance.mission.respond'
        WHEN desired='PICKED_UP' THEN 'ambulance.patient.register'
        WHEN desired='NO_TRANSPORT' THEN 'ambulance.mission.complete'
        WHEN desired IN ('EN_ROUTE_TO_SCENE','AT_SCENE','TRANSPORTING','AT_HOSPITAL') THEN 'ambulance.mission.execute'
    END;
    m hospitalflow_ambulance.missions;
    a hospitalflow_ambulance.mission_assignments;
    s hospitalflow_ambulance.shifts%ROWTYPE;
    v hospitalflow_ambulance.vehicles%ROWTYPE;
    d hospitalflow_ambulance.destinations;
    result uuid;
BEGIN
    PERFORM hospitalflow_ambulance.require_state(permission_code IS NOT NULL,'Unsupported mission transition.');
    PERFORM hospitalflow_ambulance.enter_mutation(h,permission_code);
    m := hospitalflow_ambulance.lock_mission(h,mission_key);
    PERFORM hospitalflow_ambulance.require_scope(CASE WHEN desired='CANCELLED'
        THEN hospitalflow_ambulance.dispatch_scope(m,permission_code)
        ELSE hospitalflow_ambulance.mission_crew(h,mission_key,permission_code,desired IN ('ACCEPTED','DECLINED','PICKED_UP','NO_TRANSPORT'))
            OR CASE WHEN m.status=desired AND desired IN ('DECLINED','NO_TRANSPORT') THEN
                hospitalflow_ambulance.was_mission_crew(h,mission_key,permission_code,true,desired::text::hospitalflow_ambulance.assignment_end)
              ELSE false END END);
    result := hospitalflow_workflow.claim(h,'amb_mission_advance',retry_key,jsonb_build_array(mission_key,desired,cause,destination_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_ambulance.require_version(m.version,expected);
    a := hospitalflow_ambulance.current_assignment(h,mission_key);
    PERFORM hospitalflow_ambulance.require_state(desired<>m.status AND (
          (desired IN ('ACCEPTED','DECLINED') AND m.status='ASSIGNED')
          OR (desired='CANCELLED' AND m.status IN ('ASSIGNED','ACCEPTED','DECLINED'))
          OR (desired='EN_ROUTE_TO_SCENE' AND m.status='ACCEPTED')
          OR (desired='AT_SCENE' AND m.status='EN_ROUTE_TO_SCENE')
          OR (desired='PICKED_UP' AND m.status='PATIENT_ENCOUNTER')
          OR (desired='TRANSPORTING' AND m.status='PICKED_UP')
          OR (desired='AT_HOSPITAL' AND m.status='TRANSPORTING')
          OR (desired='NO_TRANSPORT' AND m.status='AT_SCENE')
    ),'Invalid mission transition or unresolved patient responsibility.');
    PERFORM hospitalflow_ambulance.require_state(CASE
        WHEN desired='DECLINED' THEN cause IN ('CREW_UNAVAILABLE','RESOURCE_UNAVAILABLE')
        WHEN desired='CANCELLED' THEN cause IN ('DISPATCH_WITHDRAWN','RESOURCE_UNAVAILABLE')
        WHEN desired='NO_TRANSPORT' THEN cause='NO_PATIENT_ASSUMED'
        ELSE cause IS NULL END,'A valid departure or closure reason is required for this outcome.');
    IF desired IN ('ACCEPTED','EN_ROUTE_TO_SCENE') THEN
        SELECT * INTO STRICT v FROM hospitalflow_ambulance.vehicles WHERE id=a.vehicle_id FOR UPDATE;
        SELECT * INTO STRICT s FROM hospitalflow_ambulance.shifts WHERE id=a.shift_id;
        PERFORM hospitalflow_ambulance.require_state(v.availability='RESERVED' AND hospitalflow_ambulance.ready(v,s),
            'Reservation requires a ready vehicle and eligible crew.');
        IF desired='EN_ROUTE_TO_SCENE' THEN PERFORM hospitalflow_ambulance.change_vehicle(v,'ON_MISSION'); END IF;
    END IF;
    IF desired IN ('PICKED_UP','TRANSPORTING','AT_HOSPITAL') THEN
        d := hospitalflow_ambulance.current_destination(h,mission_key);
        PERFORM hospitalflow_ambulance.require_state(hospitalflow_ambulance.destination_active(d) AND EXISTS (
            SELECT 1 FROM hospitalflow_ambulance.prehospital_encounters WHERE hospital_id=h AND mission_id=mission_key
        ),'Transport requires a patient and an active destination.');
        IF desired='AT_HOSPITAL' THEN
            PERFORM hospitalflow_ambulance.require_state(d.id=destination_key,'Arrival must confirm the current destination.');
        END IF;
    END IF;
    PERFORM hospitalflow_ambulance.change_status(m,desired,cause);
    IF a.id IS NOT NULL AND desired IN ('DECLINED','CANCELLED','NO_TRANSPORT') THEN
        PERFORM hospitalflow_ambulance.release_assignment(a,desired::text::hospitalflow_ambulance.assignment_end,cause);
    END IF;
    RETURN hospitalflow_workflow.retain_result(h,'amb_mission_advance',retry_key,mission_key);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.record_scene(
    h uuid,mission_key uuid,lat double precision,lon double precision,accuracy double precision,
    address_value text,source_value hospitalflow_ambulance.scene_source,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    permission_code text := CASE WHEN source_value='DISPATCH_REPORT' THEN 'ambulance.mission.assign' ELSE 'ambulance.mission.execute' END;
    actor uuid := hospitalflow_ambulance.enter_mutation(h,permission_code);
    m hospitalflow_ambulance.missions := hospitalflow_ambulance.lock_mission(h,mission_key);
    result uuid;
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(CASE WHEN source_value='DISPATCH_REPORT'
        THEN hospitalflow_ambulance.dispatch_scope(m,permission_code)
        ELSE hospitalflow_ambulance.mission_crew(h,mission_key,permission_code) END);
    result := hospitalflow_workflow.claim(h,'amb_scene',retry_key,jsonb_build_array(mission_key,lat,lon,accuracy,address_value,source_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_ambulance.require_version(m.version,expected);
    PERFORM hospitalflow_ambulance.require_state(CASE source_value
        WHEN 'DISPATCH_REPORT' THEN m.status IN ('ASSIGNED','ACCEPTED','EN_ROUTE_TO_SCENE')
        WHEN 'CREW_REPORT' THEN m.status IN ('ACCEPTED','EN_ROUTE_TO_SCENE','AT_SCENE')
        WHEN 'CREW_CONFIRMED' THEN m.status='AT_SCENE' END,'Invalid scene location stage.');
    INSERT INTO hospitalflow_ambulance.scene_locations(
        hospital_id,mission_id,staff_id,mission_version,source,latitude,longitude,accuracy_m,address)
    VALUES(h,mission_key,actor,m.version+1,source_value,lat,lon,accuracy,address_value) RETURNING id INTO result;
    UPDATE hospitalflow_ambulance.missions SET version=version+1 WHERE id=m.id;
    PERFORM hospitalflow_ambulance.event(h,result,'scene.recorded',jsonb_build_object('source',source_value));
    RETURN hospitalflow_workflow.retain_result(h,'amb_scene',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.register_encounter(h uuid,mission_key uuid,patient_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    actor uuid := hospitalflow_ambulance.enter_mutation(h,'ambulance.patient.register');
    m hospitalflow_ambulance.missions := hospitalflow_ambulance.lock_mission(h,mission_key);
    chosen_patient uuid := patient_key;
    result uuid;
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(hospitalflow_ambulance.mission_crew(h,mission_key,'ambulance.patient.register')
        AND (patient_key IS NULL OR hospitalflow_care.may_read_patient(h,patient_key)));
    result := hospitalflow_workflow.claim(h,'amb_encounter',retry_key,jsonb_build_array(mission_key,patient_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_ambulance.require_version(m.version,expected);
    PERFORM hospitalflow_ambulance.require_state(m.status='AT_SCENE','Registration requires confirmed scene arrival.');
    IF chosen_patient IS NULL THEN
        -- Reuse the Care registry and its audit trigger without granting generic patient creation to crew.
        INSERT INTO hospitalflow_care.patients(hospital_id,record_code)
        VALUES(h,'AMB-'||upper(left(replace(gen_random_uuid()::text,'-',''),28))) RETURNING id INTO chosen_patient;
    ELSE
        PERFORM 1 FROM hospitalflow_care.patients WHERE hospital_id=h AND id=chosen_patient AND status='ACTIVE' FOR SHARE;
        PERFORM hospitalflow_ambulance.require_scope(FOUND);
    END IF;
    INSERT INTO hospitalflow_ambulance.prehospital_encounters(hospital_id,mission_id,patient_id,staff_id,created_at)
    VALUES(h,mission_key,chosen_patient,actor,clock_timestamp()) RETURNING id INTO result;
    PERFORM hospitalflow_ambulance.change_status(m,'PATIENT_ENCOUNTER');
    PERFORM hospitalflow_ambulance.event(h,result,'encounter.registered','{}');
    RETURN hospitalflow_workflow.retain_result(h,'amb_encounter',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.record_care(
    h uuid,mission_key uuid,category hospitalflow_ambulance.care_record_kind,occurred timestamptz,
    superseded_key uuid,retract_value boolean,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    permission_code text := CASE category WHEN 'ASSESSMENT' THEN 'ambulance.assessment.record'
        WHEN 'INTERVENTION' THEN 'ambulance.intervention.record' END;
    actor uuid := hospitalflow_ambulance.enter_mutation(h,permission_code);
    m hospitalflow_ambulance.missions := hospitalflow_ambulance.lock_mission(h,mission_key);
    e hospitalflow_ambulance.prehospital_encounters%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(hospitalflow_ambulance.mission_crew(h,mission_key,permission_code));
    result := hospitalflow_workflow.claim(h,'amb_care',retry_key,jsonb_build_array(mission_key,category,hospitalflow_ambulance.utc_text(occurred),superseded_key,retract_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_ambulance.require_version(m.version,expected);
    SELECT * INTO e FROM hospitalflow_ambulance.prehospital_encounters WHERE hospital_id=h AND mission_id=mission_key;
    PERFORM hospitalflow_ambulance.require_state(e.id IS NOT NULL AND m.status IN ('PATIENT_ENCOUNTER','PICKED_UP','TRANSPORTING','AT_HOSPITAL')
        AND isfinite(occurred) AND occurred>=e.created_at AND occurred<=clock_timestamp(),
        'Prehospital recording requires an active patient encounter and valid time.');
    IF superseded_key IS NOT NULL THEN
        PERFORM hospitalflow_ambulance.require_scope(EXISTS (
            SELECT 1 FROM hospitalflow_ambulance.care_records c WHERE c.hospital_id=h AND c.encounter_id=e.id
              AND c.id=superseded_key AND c.staff_id=actor AND c.kind=category));
    END IF;
    INSERT INTO hospitalflow_ambulance.care_records(
        hospital_id,mission_id,encounter_id,staff_id,kind,occurred_at,recorded_at,supersedes_id,retracted)
    VALUES(h,mission_key,e.id,actor,category,occurred,clock_timestamp(),superseded_key,retract_value) RETURNING id INTO result;
    UPDATE hospitalflow_ambulance.missions SET version=version+1 WHERE id=m.id;
    PERFORM hospitalflow_ambulance.event(h,result,'care.recorded',jsonb_build_object('correction',superseded_key IS NOT NULL));
    RETURN hospitalflow_workflow.retain_result(h,'amb_care',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.set_destination(h uuid,mission_key uuid,recipient uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    actor uuid := hospitalflow_ambulance.enter_mutation(h,'ambulance.destination.manage');
    m hospitalflow_ambulance.missions := hospitalflow_ambulance.lock_mission(h,mission_key);
    prior hospitalflow_ambulance.destinations;
    result uuid;
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(hospitalflow_ambulance.mission_crew(h,mission_key,'ambulance.destination.manage',true));
    result := hospitalflow_workflow.claim(h,'amb_destination',retry_key,jsonb_build_array(mission_key,recipient,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_ambulance.require_version(m.version,expected);
    prior := hospitalflow_ambulance.current_destination(h,mission_key);
    PERFORM hospitalflow_ambulance.require_state(m.status IN ('AT_SCENE','PATIENT_ENCOUNTER','PICKED_UP','TRANSPORTING')
        AND recipient IS DISTINCT FROM prior.receiving_hospital_id,'Destination must change before confirmed arrival.');
    PERFORM 1 FROM hospitalflow.hospitals WHERE id=recipient AND status='ACTIVE' FOR SHARE;
    PERFORM hospitalflow_ambulance.require_state(FOUND,'Destination must be an active hospital.');
    INSERT INTO hospitalflow_ambulance.destinations(hospital_id,mission_id,receiving_hospital_id,staff_id,mission_version)
    VALUES(h,mission_key,recipient,actor,m.version+1) RETURNING id INTO result;
    UPDATE hospitalflow_ambulance.missions SET version=version+1 WHERE id=m.id;
    PERFORM hospitalflow_ambulance.event(h,result,'destination.selected',jsonb_build_object('version',m.version+1),m.id);
    RETURN hospitalflow_workflow.retain_result(h,'amb_destination',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.publish_position(
    h uuid,mission_key uuid,lat double precision,lon double precision,accuracy double precision,measured timestamptz,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    actor uuid := hospitalflow_ambulance.enter_mutation(h,'ambulance.location.publish');
    m hospitalflow_ambulance.missions := hospitalflow_ambulance.lock_mission(h,mission_key);
    a hospitalflow_ambulance.mission_assignments;
    result uuid;
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(hospitalflow_ambulance.mission_crew(h,mission_key,'ambulance.location.publish'));
    result := hospitalflow_workflow.claim(h,'amb_position',retry_key,jsonb_build_array(
        mission_key,lat,lon,accuracy,hospitalflow_ambulance.utc_text(measured)));
    IF result IS NOT NULL THEN RETURN result; END IF;
    a := hospitalflow_ambulance.current_assignment(h,mission_key);
    PERFORM hospitalflow_ambulance.require_state(m.status IN ('EN_ROUTE_TO_SCENE','AT_SCENE','PATIENT_ENCOUNTER','PICKED_UP','TRANSPORTING')
        AND measured>=a.assigned_at-interval '2 minutes','Location is outside the active mission window.');
    INSERT INTO hospitalflow_ambulance.gps_samples(hospital_id,mission_id,staff_id,latitude,longitude,accuracy_m,measured_at,received_at)
    VALUES(h,mission_key,actor,lat,lon,accuracy,measured,clock_timestamp()) RETURNING id INTO result;
    RETURN hospitalflow_workflow.retain_result(h,'amb_position',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.set_eta(
    h uuid,mission_key uuid,destination_key uuid,arrival timestamptz,uncertainty integer,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    actor uuid := hospitalflow_ambulance.enter_mutation(h,'ambulance.eta.update');
    m hospitalflow_ambulance.missions := hospitalflow_ambulance.lock_mission(h,mission_key);
    d hospitalflow_ambulance.destinations;
    result uuid;
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(hospitalflow_ambulance.mission_crew(h,mission_key,'ambulance.eta.update'));
    result := hospitalflow_workflow.claim(h,'amb_eta',retry_key,jsonb_build_array(
        mission_key,destination_key,hospitalflow_ambulance.utc_text(arrival),uncertainty,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_ambulance.require_version(m.version,expected);
    d := hospitalflow_ambulance.current_destination(h,mission_key);
    PERFORM hospitalflow_ambulance.require_state(m.status='TRANSPORTING' AND d.id=destination_key AND hospitalflow_ambulance.destination_active(d),
        'ETA requires the current transport destination.');
    INSERT INTO hospitalflow_ambulance.eta_estimates(
        hospital_id,mission_id,destination_id,staff_id,arrival_estimate,recorded_at,mission_version,uncertainty_seconds)
    VALUES(h,mission_key,d.id,actor,arrival,clock_timestamp(),m.version+1,uncertainty) RETURNING id INTO result;
    UPDATE hospitalflow_ambulance.missions SET version=version+1 WHERE id=m.id;
    PERFORM hospitalflow_ambulance.event(h,result,'transport.eta_updated',jsonb_build_object('source','CREW_ESTIMATE'),m.id);
    RETURN hospitalflow_workflow.retain_result(h,'amb_eta',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.current_sample(h uuid,mission_key uuid,as_of timestamptz)
RETURNS hospitalflow_ambulance.gps_samples LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT s FROM hospitalflow_ambulance.gps_samples s WHERE s.hospital_id=h AND s.mission_id=mission_key AND s.measured_at<=as_of
    ORDER BY s.measured_at DESC,s.received_at DESC,s.id DESC LIMIT 1;
$$;

CREATE FUNCTION hospitalflow_ambulance.last_eta(h uuid,destination_key uuid)
RETURNS hospitalflow_ambulance.eta_estimates LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT e FROM hospitalflow_ambulance.eta_estimates e WHERE e.hospital_id=h AND e.destination_id=destination_key
    ORDER BY e.mission_version DESC LIMIT 1;
$$;

CREATE FUNCTION hospitalflow_ambulance.fresh_eta(e hospitalflow_ambulance.eta_estimates,as_of timestamptz)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT e.id IS NOT NULL AND e.recorded_at>=as_of-interval '5 minutes' AND e.arrival_estimate>=as_of;
$$;

CREATE FUNCTION hospitalflow_ambulance.submit_prearrival(
    h uuid,mission_key uuid,destination_key uuid,kind_value hospitalflow_ambulance.notice_kind,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    actor uuid := hospitalflow_ambulance.enter_mutation(h,'ambulance.prearrival.submit');
    m hospitalflow_ambulance.missions := hospitalflow_ambulance.lock_mission(h,mission_key);
    d hospitalflow_ambulance.destinations;
    e hospitalflow_ambulance.eta_estimates;
    sample hospitalflow_ambulance.gps_samples;
    checked_at timestamptz := clock_timestamp();
    result uuid;
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(hospitalflow_ambulance.mission_crew(h,mission_key,'ambulance.prearrival.submit',true));
    result := hospitalflow_workflow.claim(h,'amb_prearrival',retry_key,jsonb_build_array(mission_key,destination_key,kind_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_ambulance.require_version(m.version,expected);
    d := hospitalflow_ambulance.current_destination(h,mission_key);
    PERFORM hospitalflow_ambulance.require_state(m.status='TRANSPORTING' AND d.id=destination_key AND hospitalflow_ambulance.destination_active(d),
        'Pre-arrival requires the current transport destination.');
    e := hospitalflow_ambulance.last_eta(h,d.id);
    IF kind_value='NEARBY' THEN
        sample := hospitalflow_ambulance.current_sample(h,mission_key,checked_at);
        PERFORM hospitalflow_ambulance.require_state(sample.measured_at>=checked_at-interval '60 seconds'
            AND sample.accuracy_m<=100,'A fresh position of adequate reported accuracy is required for this declaration.');
    END IF;
    INSERT INTO hospitalflow_ambulance.prearrival_reports(hospital_id,mission_id,destination_id,staff_id,kind,eta_id,gps_sample_id)
    VALUES(h,mission_key,d.id,actor,kind_value,CASE WHEN hospitalflow_ambulance.fresh_eta(e,checked_at) THEN e.id END,sample.id)
    RETURNING id INTO result;
    UPDATE hospitalflow_ambulance.missions SET version=version+1 WHERE id=m.id;
    PERFORM hospitalflow_ambulance.event(h,result,'transport.'||lower(kind_value::text),jsonb_build_object('manual',true),m.id);
    RETURN hospitalflow_workflow.retain_result(h,'amb_prearrival',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.request_support(
    h uuid,mission_key uuid,kind_value hospitalflow_ambulance.support_kind,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    actor uuid := hospitalflow_ambulance.enter_mutation(h,'ambulance.support.request');
    m hospitalflow_ambulance.missions := hospitalflow_ambulance.lock_mission(h,mission_key);
    result uuid;
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(hospitalflow_ambulance.mission_crew(h,mission_key,'ambulance.support.request'));
    result := hospitalflow_workflow.claim(h,'amb_support',retry_key,jsonb_build_array(mission_key,kind_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_ambulance.require_version(m.version,expected);
    PERFORM hospitalflow_ambulance.require_state(m.status IN ('EN_ROUTE_TO_SCENE','AT_SCENE','PATIENT_ENCOUNTER','PICKED_UP','TRANSPORTING','AT_HOSPITAL'),
        'Support requires an active response.');
    INSERT INTO hospitalflow_ambulance.support_requests(hospital_id,mission_id,staff_id,kind,reason)
    VALUES(h,mission_key,actor,kind_value,'RESOURCE_UNAVAILABLE') RETURNING id INTO result;
    UPDATE hospitalflow_ambulance.missions SET version=version+1 WHERE id=m.id;
    PERFORM hospitalflow_ambulance.event(h,result,'support.requested',jsonb_build_object('kind',kind_value),m.id);
    RETURN hospitalflow_workflow.retain_result(h,'amb_support',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.withdraw_support(
    h uuid,request_key uuid,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    actor uuid := hospitalflow_ambulance.enter_mutation(h,'ambulance.support.request');
    r hospitalflow_ambulance.support_requests%ROWTYPE;
    m hospitalflow_ambulance.missions;
    result uuid;
BEGIN
    SELECT * INTO r FROM hospitalflow_ambulance.support_requests WHERE hospital_id=h AND id=request_key;
    m := hospitalflow_ambulance.lock_mission(h,r.mission_id);
    PERFORM hospitalflow_ambulance.require_scope(hospitalflow_ambulance.mission_crew(h,m.id,'ambulance.support.request',r.staff_id<>actor));
    result := hospitalflow_workflow.claim(h,'amb_support_withdraw',retry_key,jsonb_build_array(request_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_ambulance.require_version(m.version,expected);
    PERFORM hospitalflow_ambulance.require_state(r.withdrawn_at IS NULL AND m.closed_at IS NULL,'Support request is already closed.');
    UPDATE hospitalflow_ambulance.support_requests
    SET withdrawn_at=GREATEST(created_at,clock_timestamp()),withdrawn_by_staff_id=actor WHERE id=r.id;
    UPDATE hospitalflow_ambulance.missions SET version=version+1 WHERE id=m.id;
    PERFORM hospitalflow_ambulance.event(h,r.id,'support.withdrawn','{}',m.id);
    RETURN hospitalflow_workflow.retain_result(h,'amb_support_withdraw',retry_key,r.id);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.prepare_handover(h uuid,mission_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    actor uuid := hospitalflow_ambulance.enter_mutation(h,'ambulance.handover.submit');
    m hospitalflow_ambulance.missions := hospitalflow_ambulance.lock_mission(h,mission_key);
    d hospitalflow_ambulance.destinations;
    encounter_key uuid;
    result uuid;
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(hospitalflow_ambulance.mission_crew(h,mission_key,'ambulance.handover.submit',true));
    result := hospitalflow_workflow.claim(h,'amb_handover_prepare',retry_key,jsonb_build_array(mission_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_ambulance.require_version(m.version,expected);
    d := hospitalflow_ambulance.current_destination(h,mission_key);
    SELECT id INTO encounter_key FROM hospitalflow_ambulance.prehospital_encounters WHERE hospital_id=h AND mission_id=mission_key;
    PERFORM hospitalflow_ambulance.require_state(m.status='AT_HOSPITAL' AND encounter_key IS NOT NULL AND hospitalflow_ambulance.destination_active(d),
        'Handover preparation requires confirmed arrival and a transported patient.');
    INSERT INTO hospitalflow_ambulance.handovers(hospital_id,mission_id,encounter_id,destination_id,prepared_by_staff_id)
    VALUES(h,m.id,encounter_key,d.id,actor) RETURNING id INTO result;
    UPDATE hospitalflow_ambulance.missions SET version=version+1 WHERE id=m.id;
    PERFORM hospitalflow_ambulance.event(h,result,'handover.prepared','{}');
    RETURN hospitalflow_workflow.retain_result(h,'amb_handover_prepare',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.submit_handover(h uuid,mission_key uuid,handover_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    actor uuid := hospitalflow_ambulance.enter_mutation(h,'ambulance.handover.submit');
    m hospitalflow_ambulance.missions := hospitalflow_ambulance.lock_mission(h,mission_key);
    d hospitalflow_ambulance.destinations;
    x hospitalflow_ambulance.handovers%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(hospitalflow_ambulance.mission_crew(h,mission_key,'ambulance.handover.submit',true));
    result := hospitalflow_workflow.claim(h,'amb_handover_submit',retry_key,jsonb_build_array(mission_key,handover_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_ambulance.require_version(m.version,expected);
    d := hospitalflow_ambulance.current_destination(h,mission_key);
    SELECT * INTO x FROM hospitalflow_ambulance.handovers WHERE hospital_id=h AND mission_id=mission_key AND id=handover_key;
    PERFORM hospitalflow_ambulance.require_state(m.status='AT_HOSPITAL' AND x.id IS NOT NULL AND x.destination_id=d.id
        AND x.submitted_at IS NULL AND hospitalflow_ambulance.destination_active(d),'An unsubmitted handover for this arrival is required.');
    UPDATE hospitalflow_ambulance.handovers SET submitted_at=GREATEST(prepared_at,clock_timestamp()),submitted_by_staff_id=actor WHERE id=x.id;
    PERFORM hospitalflow_ambulance.change_status(m,'HANDOVER_PENDING');
    PERFORM hospitalflow_ambulance.event(h,x.id,'handover.submitted','{}',m.id);
    RETURN hospitalflow_workflow.retain_result(h,'amb_handover_submit',retry_key,x.id);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.can_read_vehicle(h uuid,vehicle_key uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (
        SELECT 1 FROM hospitalflow_ambulance.vehicles v WHERE v.hospital_id=h AND v.id=vehicle_key AND (
            hospitalflow_coordination.has_staff_permission(h,hospitalflow_care.current_staff(h),'HOSPITAL_ADMIN','ambulance.fleet.read')
            OR hospitalflow_coordination.has_staff_permission(h,hospitalflow_care.current_staff(h),'EMERGENCY_DISPATCHER','ambulance.fleet.read')
            OR EXISTS (SELECT 1 FROM hospitalflow_ambulance.shifts s WHERE s.hospital_id=h AND s.vehicle_id=v.id AND s.closed_at IS NULL
                AND hospitalflow_ambulance.crew_has_actor(h,s.crew_id,'ambulance.fleet.read'))
        )
    );
$$;

CREATE FUNCTION hospitalflow_ambulance.can_read_mission(h uuid,mission_key uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (SELECT 1 FROM hospitalflow_ambulance.missions m WHERE m.hospital_id=h AND m.id=mission_key AND (
        hospitalflow_ambulance.dispatch_scope(m,'ambulance.mission.read.assigned')
        OR hospitalflow_ambulance.mission_crew(h,mission_key,'ambulance.mission.read.assigned')
        OR (m.status IN ('DECLINED','CANCELLED','NO_TRANSPORT') AND
            hospitalflow_ambulance.was_mission_crew(h,mission_key,'ambulance.history.read'))
    ));
$$;

CREATE FUNCTION hospitalflow_ambulance.can_read_location(h uuid,mission_key uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (SELECT 1 FROM hospitalflow_ambulance.missions m WHERE m.hospital_id=h AND m.id=mission_key AND (
        hospitalflow_ambulance.dispatch_scope(m,'ambulance.location.read')
        OR hospitalflow_ambulance.mission_crew(h,mission_key,'ambulance.location.read')
    ));
$$;

CREATE FUNCTION hospitalflow_ambulance.vehicle_status(h uuid,vehicle_key uuid)
RETURNS TABLE(availability hospitalflow_ambulance.availability,shift_id uuid,mission_id uuid,retired boolean,version integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(hospitalflow_ambulance.can_read_vehicle(h,vehicle_key));
    RETURN QUERY
        SELECT CASE WHEN v.availability='AVAILABLE' AND NOT hospitalflow_ambulance.ready(v,s)
                  THEN 'INSPECTION_REQUIRED'::hospitalflow_ambulance.availability ELSE v.availability END,
            s.id,CASE WHEN hospitalflow_ambulance.can_read_mission(h,a.mission_id) THEN a.mission_id END,
            v.retired_at IS NOT NULL,v.version
        FROM hospitalflow_ambulance.vehicles v
        LEFT JOIN hospitalflow_ambulance.shifts s ON s.hospital_id=v.hospital_id AND s.vehicle_id=v.id AND s.closed_at IS NULL
        LEFT JOIN hospitalflow_ambulance.mission_assignments a ON a.hospital_id=v.hospital_id AND a.vehicle_id=v.id AND a.ended_at IS NULL
        WHERE v.hospital_id=h AND v.id=vehicle_key;
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.equipment_checklist(h uuid,shift_key uuid)
RETURNS TABLE(requirement_id uuid,code text,label text,mandatory boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE s hospitalflow_ambulance.shifts%ROWTYPE;
BEGIN
    SELECT * INTO s FROM hospitalflow_ambulance.shifts WHERE hospital_id=h AND id=shift_key AND closed_at IS NULL;
    PERFORM hospitalflow_ambulance.require_scope(s.id IS NOT NULL AND hospitalflow_ambulance.crew_has_actor(h,s.crew_id,'ambulance.equipment.inspect'));
    RETURN QUERY SELECT r.id,r.code::text,r.label::text,r.mandatory
        FROM hospitalflow_ambulance.vehicles v JOIN hospitalflow_ambulance.equipment_requirements r
          ON r.hospital_id=v.hospital_id AND r.type_id=v.type_id
        WHERE v.hospital_id=h AND v.id=s.vehicle_id ORDER BY r.code;
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.vehicle_capabilities(h uuid,vehicle_key uuid)
RETURNS TABLE(code text,label text,kind hospitalflow_ambulance.capability_kind)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(hospitalflow_ambulance.can_read_vehicle(h,vehicle_key));
    RETURN QUERY SELECT c.code::text,c.label::text,c.kind
        FROM hospitalflow_ambulance.vehicles v JOIN hospitalflow_ambulance.type_capabilities m
          ON m.hospital_id=v.hospital_id AND m.type_id=v.type_id
        JOIN hospitalflow_ambulance.capabilities c ON c.hospital_id=m.hospital_id AND c.id=m.capability_id
        WHERE v.hospital_id=h AND v.id=vehicle_key AND c.retired_at IS NULL ORDER BY c.code;
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.read_scene(h uuid,mission_key uuid)
RETURNS TABLE(location_id uuid,latitude double precision,longitude double precision,accuracy_m double precision,address text,
    source hospitalflow_ambulance.scene_source,recorded_at text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(hospitalflow_ambulance.can_read_location(h,mission_key));
    RETURN QUERY SELECT l.id,l.latitude,l.longitude,l.accuracy_m,l.address::text,l.source,hospitalflow_ambulance.utc_text(l.created_at)
        FROM hospitalflow_ambulance.scene_locations l WHERE l.hospital_id=h AND l.mission_id=mission_key
        ORDER BY l.mission_version DESC LIMIT 1;
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.read_position(h uuid,mission_key uuid)
RETURNS TABLE(sample_id uuid,latitude double precision,longitude double precision,accuracy_m double precision,
    measured_at text,received_at text,source text,stale boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE checked_at timestamptz := statement_timestamp();
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(hospitalflow_ambulance.can_read_location(h,mission_key));
    RETURN QUERY SELECT s.id,s.latitude,s.longitude,s.accuracy_m,hospitalflow_ambulance.utc_text(s.measured_at),
        hospitalflow_ambulance.utc_text(s.received_at),s.source::text,s.measured_at<checked_at-interval '60 seconds'
        FROM hospitalflow_ambulance.current_sample(h,mission_key,checked_at) s WHERE s.id IS NOT NULL;
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.position_history(h uuid,mission_key uuid,from_time timestamptz,to_time timestamptz,max_rows integer)
RETURNS TABLE(sample_id uuid,latitude double precision,longitude double precision,accuracy_m double precision,measured_at text,received_at text,source text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(hospitalflow_ambulance.can_read_location(h,mission_key));
    PERFORM hospitalflow_ambulance.require_state(isfinite(from_time) AND isfinite(to_time) AND from_time<to_time
        AND to_time-from_time<=interval '24 hours' AND max_rows BETWEEN 1 AND 200,'Position history requires a bounded window and row limit.');
    RETURN QUERY SELECT s.id,s.latitude,s.longitude,s.accuracy_m,hospitalflow_ambulance.utc_text(s.measured_at),
        hospitalflow_ambulance.utc_text(s.received_at),s.source::text
        FROM hospitalflow_ambulance.gps_samples s WHERE s.hospital_id=h AND s.mission_id=mission_key AND s.measured_at>=from_time AND s.measured_at<to_time
        ORDER BY s.measured_at DESC,s.received_at DESC,s.id DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.read_transport(h uuid,mission_key uuid)
RETURNS TABLE(selection_id uuid,destination_id uuid,eta_status text,arrival_estimate text,estimate_source text,
    estimated_at text,uncertainty_seconds integer,arrived boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    d hospitalflow_ambulance.destinations;
    e hospitalflow_ambulance.eta_estimates;
    phase hospitalflow_ambulance.mission_status;
    fresh boolean;
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(hospitalflow_ambulance.can_read_location(h,mission_key));
    SELECT status INTO phase FROM hospitalflow_ambulance.missions WHERE hospital_id=h AND id=mission_key;
    d := hospitalflow_ambulance.current_destination(h,mission_key);
    e := hospitalflow_ambulance.last_eta(h,d.id);
    fresh := phase='TRANSPORTING' AND hospitalflow_ambulance.destination_active(d)
        AND hospitalflow_ambulance.fresh_eta(e,statement_timestamp());
    RETURN QUERY SELECT d.id,d.receiving_hospital_id,
        CASE WHEN fresh THEN 'CURRENT' WHEN e.id IS NOT NULL THEN 'STALE' ELSE 'UNAVAILABLE' END,
        CASE WHEN fresh THEN hospitalflow_ambulance.utc_text(e.arrival_estimate) END,e.source::text,
        hospitalflow_ambulance.utc_text(e.recorded_at),e.uncertainty_seconds,phase IN ('AT_HOSPITAL','HANDOVER_PENDING');
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.read_encounter(h uuid,mission_key uuid)
RETURNS TABLE(encounter_id uuid,patient_id uuid,recorded_at text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(hospitalflow_ambulance.mission_crew(h,mission_key,'ambulance.clinical.read'));
    RETURN QUERY SELECT e.id,e.patient_id,hospitalflow_ambulance.utc_text(e.created_at)
        FROM hospitalflow_ambulance.prehospital_encounters e WHERE e.hospital_id=h AND e.mission_id=mission_key;
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.care_history(h uuid,mission_key uuid,max_rows integer)
RETURNS TABLE(record_id uuid,kind hospitalflow_ambulance.care_record_kind,occurred_at text,recorded_at text,supersedes_id uuid,retracted boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(hospitalflow_ambulance.mission_crew(h,mission_key,'ambulance.clinical.read'));
    PERFORM hospitalflow_ambulance.require_state(max_rows BETWEEN 1 AND 200,'Care history requires a row limit.');
    RETURN QUERY SELECT c.id,c.kind,hospitalflow_ambulance.utc_text(c.occurred_at),hospitalflow_ambulance.utc_text(c.recorded_at),c.supersedes_id,c.retracted
        FROM hospitalflow_ambulance.care_records c WHERE c.hospital_id=h AND c.mission_id=mission_key
        ORDER BY c.recorded_at DESC,c.id DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.read_handover(h uuid,mission_key uuid)
RETURNS TABLE(handover_id uuid,prepared_at text,submitted_at text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(hospitalflow_ambulance.mission_crew(h,mission_key,'ambulance.clinical.read'));
    RETURN QUERY SELECT x.id,hospitalflow_ambulance.utc_text(x.prepared_at),hospitalflow_ambulance.utc_text(x.submitted_at)
        FROM hospitalflow_ambulance.handovers x WHERE x.hospital_id=h AND x.mission_id=mission_key;
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.mission_history(h uuid,mission_key uuid,max_rows integer)
RETURNS TABLE(event_type text,occurred_at text,changes jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(hospitalflow_iam.has_hospital_permission(h,'ambulance.history.read')
        AND hospitalflow_ambulance.can_read_mission(h,mission_key));
    PERFORM hospitalflow_ambulance.require_state(max_rows BETWEEN 1 AND 200,'Mission history requires a row limit.');
    RETURN QUERY SELECT e.event_type::text,hospitalflow_ambulance.utc_text(e.created_at),e.details-ARRAY['transaction','missionId']
        FROM hospitalflow_workflow.workflow_events e
        WHERE e.hospital_id=h AND e.request_id IS NULL AND e.event_type LIKE 'ambulance.%'
          AND (e.resource_id=mission_key OR e.details->>'missionId'=mission_key::text)
        ORDER BY e.created_at DESC,e.id DESC LIMIT max_rows;
END;
$$;

CREATE INDEX workflow_events_ambulance_mission_idx ON hospitalflow_workflow.workflow_events
    (hospital_id,(details->>'missionId'),created_at) WHERE request_id IS NULL AND event_type LIKE 'ambulance.%';

DO $$
DECLARE relation record;
BEGIN
    FOR relation IN
        SELECT c.oid::regclass AS ref,c.relacl,c.relowner,c.relname
        FROM pg_class c WHERE c.relnamespace='hospitalflow_ambulance'::regnamespace AND c.relkind='r'
    LOOP
        EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',relation.ref);
        EXECUTE format('CREATE TRIGGER ambulance_retain_history BEFORE DELETE OR TRUNCATE ON %s
            FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_ambulance.reject_history_change()',relation.ref);
        IF relation.relname IN ('type_capabilities','equipment_requirements','inspections','inspection_results','scene_locations',
            'prehospital_encounters','care_records','destinations','gps_samples','eta_estimates','prearrival_reports') THEN
            EXECUTE format('CREATE TRIGGER ambulance_append_only BEFORE UPDATE ON %s
                FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_ambulance.reject_history_change()',relation.ref);
        END IF;
        EXECUTE format('REVOKE ALL ON TABLE %s FROM PUBLIC',relation.ref);
    END LOOP;
END;
$$;

CREATE POLICY vehicles_read ON hospitalflow_ambulance.vehicles FOR SELECT TO hospitalflow_runtime
    USING (hospitalflow_ambulance.can_read_vehicle(hospital_id,id));
CREATE POLICY missions_read ON hospitalflow_ambulance.missions FOR SELECT TO hospitalflow_runtime
    USING (hospitalflow_ambulance.can_read_mission(hospital_id,id));

REVOKE ALL ON SCHEMA hospitalflow_ambulance FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hospitalflow_ambulance FROM PUBLIC;
REVOKE ALL ON TYPE hospitalflow_ambulance.availability,hospitalflow_ambulance.capability_kind,
    hospitalflow_ambulance.crew_duty,hospitalflow_ambulance.check_result,hospitalflow_ambulance.mission_status,
    hospitalflow_ambulance.assignment_end,hospitalflow_ambulance.mission_reason,hospitalflow_ambulance.scene_source,
    hospitalflow_ambulance.care_record_kind,hospitalflow_ambulance.support_kind,hospitalflow_ambulance.notice_kind FROM PUBLIC;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM (
        SELECT nspacl AS acl FROM pg_namespace WHERE oid='hospitalflow_ambulance'::regnamespace
        UNION ALL SELECT relacl FROM pg_class WHERE relnamespace='hospitalflow_ambulance'::regnamespace
        UNION ALL SELECT proacl FROM pg_proc WHERE pronamespace='hospitalflow_ambulance'::regnamespace
        UNION ALL SELECT typacl FROM pg_type WHERE typnamespace='hospitalflow_ambulance'::regnamespace
    ) o CROSS JOIN LATERAL aclexplode(o.acl) a WHERE a.grantee<>CURRENT_USER::regrole::oid)
    THEN RAISE EXCEPTION 'Ambulance schema requires owner-only default privileges.' USING ERRCODE='23514'; END IF;
END;
$$;
GRANT USAGE ON SCHEMA hospitalflow_ambulance TO hospitalflow_runtime;
GRANT SELECT (id,hospital_id,type_id,fleet_code,label,retired_at) ON hospitalflow_ambulance.vehicles TO hospitalflow_runtime;
GRANT SELECT (id,hospital_id,reference,status,version,created_at,updated_at,closed_at) ON hospitalflow_ambulance.missions TO hospitalflow_runtime;

GRANT EXECUTE ON FUNCTION
    hospitalflow_ambulance.create_fleet_type(uuid,text,text,uuid),
    hospitalflow_ambulance.create_capability(uuid,text,text,hospitalflow_ambulance.capability_kind,uuid),
    hospitalflow_ambulance.map_capability(uuid,uuid,uuid,uuid),
    hospitalflow_ambulance.create_requirement(uuid,uuid,text,text,boolean,uuid),
    hospitalflow_ambulance.register_vehicle(uuid,uuid,text,text,uuid),
    hospitalflow_ambulance.register_crew(uuid,text,text,uuid),
    hospitalflow_ambulance.retire_catalog(uuid,text,uuid,uuid),
    hospitalflow_ambulance.retire_vehicle(uuid,uuid,integer,uuid),
    hospitalflow_ambulance.set_crew_member(uuid,uuid,uuid,hospitalflow_ambulance.crew_duty,boolean,boolean,uuid),
    hospitalflow_ambulance.activate_shift(uuid,uuid,uuid,integer,uuid),
    hospitalflow_ambulance.complete_shift(uuid,uuid,integer,uuid),
    hospitalflow_ambulance.record_inspection(uuid,uuid,boolean,boolean,jsonb,integer,uuid),
    hospitalflow_ambulance.confirm_readiness(uuid,uuid,integer,uuid),
    hospitalflow_ambulance.set_vehicle_state(uuid,uuid,hospitalflow_ambulance.availability,integer,uuid),
    hospitalflow_ambulance.assign_mission(uuid,text,uuid,uuid),
    hospitalflow_ambulance.reassign_mission(uuid,uuid,uuid,integer,uuid),
    hospitalflow_ambulance.advance_mission(uuid,uuid,hospitalflow_ambulance.mission_status,hospitalflow_ambulance.mission_reason,uuid,integer,uuid),
    hospitalflow_ambulance.record_scene(uuid,uuid,double precision,double precision,double precision,text,hospitalflow_ambulance.scene_source,integer,uuid),
    hospitalflow_ambulance.register_encounter(uuid,uuid,uuid,integer,uuid),
    hospitalflow_ambulance.record_care(uuid,uuid,hospitalflow_ambulance.care_record_kind,timestamptz,uuid,boolean,integer,uuid),
    hospitalflow_ambulance.set_destination(uuid,uuid,uuid,integer,uuid),
    hospitalflow_ambulance.publish_position(uuid,uuid,double precision,double precision,double precision,timestamptz,uuid),
    hospitalflow_ambulance.set_eta(uuid,uuid,uuid,timestamptz,integer,integer,uuid),
    hospitalflow_ambulance.submit_prearrival(uuid,uuid,uuid,hospitalflow_ambulance.notice_kind,integer,uuid),
    hospitalflow_ambulance.request_support(uuid,uuid,hospitalflow_ambulance.support_kind,integer,uuid),
    hospitalflow_ambulance.withdraw_support(uuid,uuid,integer,uuid),
    hospitalflow_ambulance.prepare_handover(uuid,uuid,integer,uuid),
    hospitalflow_ambulance.submit_handover(uuid,uuid,uuid,integer,uuid),
    hospitalflow_ambulance.can_read_vehicle(uuid,uuid),
    hospitalflow_ambulance.can_read_mission(uuid,uuid),
    hospitalflow_ambulance.vehicle_status(uuid,uuid),
    hospitalflow_ambulance.equipment_checklist(uuid,uuid),
    hospitalflow_ambulance.vehicle_capabilities(uuid,uuid),
    hospitalflow_ambulance.read_scene(uuid,uuid),
    hospitalflow_ambulance.read_position(uuid,uuid),
    hospitalflow_ambulance.position_history(uuid,uuid,timestamptz,timestamptz,integer),
    hospitalflow_ambulance.read_transport(uuid,uuid),
    hospitalflow_ambulance.read_encounter(uuid,uuid),
    hospitalflow_ambulance.care_history(uuid,uuid,integer),
    hospitalflow_ambulance.read_handover(uuid,uuid),
    hospitalflow_ambulance.mission_history(uuid,uuid,integer)
TO hospitalflow_runtime;

WITH grants(role_code,permission_code) AS (VALUES
    ('HOSPITAL_ADMIN','ambulance.fleet.read'),
    ('HOSPITAL_ADMIN','ambulance.fleet.manage'),
    ('HOSPITAL_ADMIN','ambulance.crew.manage'),
    ('HOSPITAL_ADMIN','ambulance.shift.manage'),
    ('HOSPITAL_ADMIN','ambulance.availability.manage'),
    ('EMERGENCY_DISPATCHER','ambulance.fleet.read'),
    ('EMERGENCY_DISPATCHER','ambulance.mission.assign'),
    ('EMERGENCY_DISPATCHER','ambulance.mission.read.assigned'),
    ('EMERGENCY_DISPATCHER','ambulance.location.read'),
    ('EMERGENCY_DISPATCHER','ambulance.history.read'),
    ('AMBULANCE_DRIVER','ambulance.crew.operate'),
    ('AMBULANCE_DRIVER','ambulance.fleet.read'),
    ('AMBULANCE_DRIVER','ambulance.equipment.inspect'),
    ('AMBULANCE_DRIVER','ambulance.mission.read.assigned'),
    ('AMBULANCE_DRIVER','ambulance.mission.execute'),
    ('AMBULANCE_DRIVER','ambulance.location.publish'),
    ('AMBULANCE_DRIVER','ambulance.location.read'),
    ('AMBULANCE_DRIVER','ambulance.eta.update'),
    ('AMBULANCE_DRIVER','ambulance.support.request'),
    ('AMBULANCE_DRIVER','ambulance.history.read'),
    ('PARAMEDIC','ambulance.crew.operate'),
    ('PARAMEDIC','ambulance.fleet.read'),
    ('PARAMEDIC','ambulance.equipment.inspect'),
    ('PARAMEDIC','ambulance.mission.read.assigned'),
    ('PARAMEDIC','ambulance.mission.execute'),
    ('PARAMEDIC','ambulance.location.publish'),
    ('PARAMEDIC','ambulance.location.read'),
    ('PARAMEDIC','ambulance.eta.update'),
    ('PARAMEDIC','ambulance.support.request'),
    ('PARAMEDIC','ambulance.history.read'),
    ('PARAMEDIC','ambulance.shift.manage'),
    ('PARAMEDIC','ambulance.readiness.confirm'),
    ('PARAMEDIC','ambulance.availability.manage'),
    ('PARAMEDIC','ambulance.mission.respond'),
    ('PARAMEDIC','ambulance.patient.register'),
    ('PARAMEDIC','ambulance.assessment.record'),
    ('PARAMEDIC','ambulance.intervention.record'),
    ('PARAMEDIC','ambulance.clinical.read'),
    ('PARAMEDIC','ambulance.destination.manage'),
    ('PARAMEDIC','ambulance.prearrival.submit'),
    ('PARAMEDIC','ambulance.handover.submit'),
    ('PARAMEDIC','ambulance.mission.complete'),
    ('EMERGENCY_DOCTOR','ambulance.crew.operate'),
    ('EMERGENCY_DOCTOR','ambulance.fleet.read'),
    ('EMERGENCY_DOCTOR','ambulance.equipment.inspect'),
    ('EMERGENCY_DOCTOR','ambulance.mission.read.assigned'),
    ('EMERGENCY_DOCTOR','ambulance.mission.execute'),
    ('EMERGENCY_DOCTOR','ambulance.location.publish'),
    ('EMERGENCY_DOCTOR','ambulance.location.read'),
    ('EMERGENCY_DOCTOR','ambulance.eta.update'),
    ('EMERGENCY_DOCTOR','ambulance.support.request'),
    ('EMERGENCY_DOCTOR','ambulance.history.read'),
    ('EMERGENCY_DOCTOR','ambulance.shift.manage'),
    ('EMERGENCY_DOCTOR','ambulance.readiness.confirm'),
    ('EMERGENCY_DOCTOR','ambulance.availability.manage'),
    ('EMERGENCY_DOCTOR','ambulance.mission.respond'),
    ('EMERGENCY_DOCTOR','ambulance.patient.register'),
    ('EMERGENCY_DOCTOR','ambulance.assessment.record'),
    ('EMERGENCY_DOCTOR','ambulance.intervention.record'),
    ('EMERGENCY_DOCTOR','ambulance.clinical.read'),
    ('EMERGENCY_DOCTOR','ambulance.destination.manage'),
    ('EMERGENCY_DOCTOR','ambulance.prearrival.submit'),
    ('EMERGENCY_DOCTOR','ambulance.handover.submit'),
    ('EMERGENCY_DOCTOR','ambulance.mission.complete'),
    ('EMERGENCY_NURSE','ambulance.crew.operate'),
    ('EMERGENCY_NURSE','ambulance.fleet.read'),
    ('EMERGENCY_NURSE','ambulance.equipment.inspect'),
    ('EMERGENCY_NURSE','ambulance.mission.read.assigned'),
    ('EMERGENCY_NURSE','ambulance.mission.execute'),
    ('EMERGENCY_NURSE','ambulance.location.publish'),
    ('EMERGENCY_NURSE','ambulance.location.read'),
    ('EMERGENCY_NURSE','ambulance.eta.update'),
    ('EMERGENCY_NURSE','ambulance.support.request'),
    ('EMERGENCY_NURSE','ambulance.history.read'),
    ('EMERGENCY_NURSE','ambulance.shift.manage'),
    ('EMERGENCY_NURSE','ambulance.readiness.confirm'),
    ('EMERGENCY_NURSE','ambulance.availability.manage'),
    ('EMERGENCY_NURSE','ambulance.mission.respond'),
    ('EMERGENCY_NURSE','ambulance.patient.register'),
    ('EMERGENCY_NURSE','ambulance.assessment.record'),
    ('EMERGENCY_NURSE','ambulance.intervention.record'),
    ('EMERGENCY_NURSE','ambulance.clinical.read'),
    ('EMERGENCY_NURSE','ambulance.destination.manage'),
    ('EMERGENCY_NURSE','ambulance.prearrival.submit'),
    ('EMERGENCY_NURSE','ambulance.handover.submit'),
    ('EMERGENCY_NURSE','ambulance.mission.complete')
), permissions AS (
    INSERT INTO hospitalflow_iam.permissions(code,description)
    SELECT DISTINCT permission_code,replace(permission_code,'.',' ')||' in the authorized ambulance context' FROM grants
    RETURNING id,code
)
INSERT INTO hospitalflow_iam.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM grants g
JOIN hospitalflow_iam.roles r ON r.code=g.role_code AND r.scope='HOSPITAL'
JOIN permissions p ON p.code=g.permission_code;

COMMIT;

