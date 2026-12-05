BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

CREATE SCHEMA hospitalflow_equipment;
CREATE TYPE hospitalflow_equipment.category_code AS ENUM (
    'WHEELCHAIR','STRETCHER','TRANSPORT_BED','LABORATORY_EQUIPMENT','RADIOLOGY_EQUIPMENT','EMERGENCY_EQUIPMENT','GENERAL_HOSPITAL_EQUIPMENT'
);
CREATE TYPE hospitalflow_equipment.capability_code AS ENUM (
    'PATIENT_MOVEMENT','SPECIMEN_PROCESSING','IMAGING_SUPPORT','EMERGENCY_SUPPORT','GENERAL_USE'
);
CREATE TYPE hospitalflow_equipment.asset_lifecycle AS ENUM ('ACTIVE','INACTIVE','RETIRED');
CREATE TYPE hospitalflow_equipment.technical_condition AS ENUM (
    'UNKNOWN','DEFECT_REPORTED','OUT_OF_SERVICE','UNDER_MAINTENANCE','PENDING_VERIFICATION','VERIFIED','SERVICEABLE'
);
CREATE TYPE hospitalflow_equipment.reservation_purpose AS ENUM ('TRANSPORT','MAINTENANCE','INSPECTION','OPERATIONS');
CREATE TYPE hospitalflow_equipment.reservation_end AS ENUM ('RELEASED','CANCELLED','COMPLETED');
CREATE TYPE hospitalflow_equipment.defect_severity AS ENUM ('OBSERVED','URGENT');
CREATE TYPE hospitalflow_equipment.work_kind AS ENUM ('CORRECTIVE','PREVENTIVE','INSPECTION');
CREATE TYPE hospitalflow_equipment.check_outcome AS ENUM ('PASS','FAILED','NOT_TESTED','NOT_APPLICABLE');
CREATE TYPE hospitalflow_equipment.rejection_reason AS ENUM ('FAILED_INSPECTION','INCOMPLETE_WORK','STALE_EVIDENCE');
CREATE TYPE hospitalflow_equipment.restriction_reason AS ENUM ('SAFETY_CONCERN','INSPECTION_REQUIRED','PLANNED_WORK');

CREATE TABLE hospitalflow_equipment.categories (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    code hospitalflow_equipment.category_code NOT NULL,
    name varchar(120) NOT NULL CHECK (name<>'' AND name !~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]'),
    active boolean NOT NULL DEFAULT true,
    version integer NOT NULL DEFAULT 0 CHECK (version>=0),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,code)
);

CREATE TABLE hospitalflow_equipment.assets (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    category_id uuid NOT NULL,
    steward_department_id uuid,
    asset_code varchar(96) NOT NULL CHECK (asset_code COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_.:-]{0,95}$'),
    display_name varchar(120) NOT NULL CHECK (display_name<>'' AND display_name !~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]'),
    manufacturer varchar(100) CHECK (manufacturer<>'' AND manufacturer !~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]'),
    model varchar(100) CHECK (model<>'' AND model !~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]'),
    serial_number varchar(100) CHECK (serial_number<>'' AND serial_number !~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]'),
    lifecycle hospitalflow_equipment.asset_lifecycle NOT NULL DEFAULT 'ACTIVE',
    condition hospitalflow_equipment.technical_condition NOT NULL DEFAULT 'UNKNOWN',
    operational_enabled boolean NOT NULL DEFAULT true,
    safety_generation integer NOT NULL DEFAULT 0 CHECK (safety_generation>=0),
    version integer NOT NULL DEFAULT 0 CHECK (version>=0),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    retired_at timestamptz(3),
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,asset_code),
    UNIQUE (hospital_id,category_id,id),
    UNIQUE (hospital_id,id,asset_code),
    FOREIGN KEY (hospital_id,category_id) REFERENCES hospitalflow_equipment.categories(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,steward_department_id) REFERENCES hospitalflow_org.departments(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((lifecycle='RETIRED')=(retired_at IS NOT NULL)),
    CHECK (retired_at IS NULL OR retired_at>=created_at),
    CHECK (lifecycle='ACTIVE' OR NOT operational_enabled)
);
CREATE UNIQUE INDEX equipment_serial_identity ON hospitalflow_equipment.assets
    (hospital_id,upper(manufacturer COLLATE "C"),upper(model COLLATE "C"),upper(serial_number COLLATE "C"))
    WHERE manufacturer IS NOT NULL AND model IS NOT NULL AND serial_number IS NOT NULL;

CREATE TABLE hospitalflow_equipment.asset_capabilities (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    asset_id uuid NOT NULL,
    code hospitalflow_equipment.capability_code NOT NULL,
    FOREIGN KEY (hospital_id,asset_id) REFERENCES hospitalflow_equipment.assets(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    UNIQUE (hospital_id,asset_id,code)
);

CREATE TABLE hospitalflow_equipment.asset_locations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    asset_id uuid NOT NULL,
    building_id uuid,
    floor_id uuid,
    department_id uuid,
    ward_id uuid,
    room_id uuid,
    assigned_by_staff_id uuid NOT NULL,
    assigned_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ended_at timestamptz(3),
    FOREIGN KEY (hospital_id,asset_id) REFERENCES hospitalflow_equipment.assets(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,building_id) REFERENCES hospitalflow_org.buildings(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,floor_id) REFERENCES hospitalflow_org.floors(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,department_id) REFERENCES hospitalflow_org.departments(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,department_id,ward_id) REFERENCES hospitalflow_org.wards(hospital_id,department_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,room_id) REFERENCES hospitalflow_org.rooms(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,assigned_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (building_id IS NOT NULL OR department_id IS NOT NULL),
    CHECK (floor_id IS NULL OR building_id IS NOT NULL),
    CHECK (ward_id IS NULL OR department_id IS NOT NULL),
    CHECK (room_id IS NULL OR (floor_id IS NOT NULL AND department_id IS NOT NULL)),
    CHECK (ended_at IS NULL OR ended_at>=assigned_at)
);
CREATE UNIQUE INDEX equipment_one_current_location ON hospitalflow_equipment.asset_locations(hospital_id,asset_id) WHERE ended_at IS NULL;
CREATE INDEX equipment_location_history_idx ON hospitalflow_equipment.asset_locations(hospital_id,asset_id,assigned_at);

CREATE TABLE hospitalflow_equipment.reservations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    asset_id uuid NOT NULL,
    request_id uuid,
    purpose hospitalflow_equipment.reservation_purpose NOT NULL,
    reserved_by_staff_id uuid NOT NULL,
    reserved_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    started_at timestamptz(3),
    released_by_staff_id uuid,
    released_at timestamptz(3),
    end_reason hospitalflow_equipment.reservation_end,
    UNIQUE (hospital_id,asset_id,id),
    UNIQUE (hospital_id,asset_id,request_id,id),
    FOREIGN KEY (hospital_id,asset_id) REFERENCES hospitalflow_equipment.assets(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,request_id) REFERENCES hospitalflow_workflow.service_requests(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,reserved_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,released_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((purpose IN ('TRANSPORT','MAINTENANCE'))=(request_id IS NOT NULL)),
    CHECK ((released_at IS NULL)=(released_by_staff_id IS NULL) AND (released_at IS NULL)=(end_reason IS NULL)),
    CHECK (started_at IS NULL OR started_at>=reserved_at),
    CHECK (released_at IS NULL OR released_at>=GREATEST(reserved_at,started_at))
);
CREATE UNIQUE INDEX equipment_one_active_reservation ON hospitalflow_equipment.reservations(hospital_id,asset_id) WHERE released_at IS NULL;
CREATE INDEX equipment_reservation_history_idx ON hospitalflow_equipment.reservations(hospital_id,asset_id,reserved_at);

CREATE TABLE hospitalflow_equipment.defects (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    asset_id uuid NOT NULL,
    reported_by_staff_id uuid NOT NULL,
    severity hospitalflow_equipment.defect_severity NOT NULL,
    description varchar(240) NOT NULL CHECK (description<>'' AND description !~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]'),
    reported_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    resolved_by_staff_id uuid,
    resolved_at timestamptz(3),
    UNIQUE (hospital_id,asset_id,id),
    FOREIGN KEY (hospital_id,asset_id) REFERENCES hospitalflow_equipment.assets(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,reported_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,resolved_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((resolved_at IS NULL)=(resolved_by_staff_id IS NULL)),
    CHECK (resolved_at IS NULL OR resolved_at>=reported_at)
);
CREATE INDEX equipment_open_defect_idx ON hospitalflow_equipment.defects(hospital_id,asset_id) WHERE resolved_at IS NULL;

CREATE TABLE hospitalflow_equipment.maintenance_requests (
    request_id uuid PRIMARY KEY,
    hospital_id uuid NOT NULL,
    asset_id uuid NOT NULL,
    task_id uuid NOT NULL UNIQUE,
    department_id uuid NOT NULL,
    defect_id uuid,
    kind hospitalflow_equipment.work_kind NOT NULL,
    attempt integer NOT NULL DEFAULT 1 CHECK (attempt>0),
    version integer NOT NULL DEFAULT 0 CHECK (version>=0),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    closed_at timestamptz(3),
    UNIQUE (hospital_id,asset_id,request_id),
    UNIQUE (hospital_id,request_id,task_id),
    FOREIGN KEY (hospital_id,request_id) REFERENCES hospitalflow_workflow.service_requests(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,request_id,task_id) REFERENCES hospitalflow_workflow.tasks(hospital_id,request_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,asset_id) REFERENCES hospitalflow_equipment.assets(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,department_id) REFERENCES hospitalflow_org.departments(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,asset_id,defect_id) REFERENCES hospitalflow_equipment.defects(hospital_id,asset_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((kind='CORRECTIVE')=(defect_id IS NOT NULL)),
    CHECK (closed_at IS NULL OR closed_at>=created_at)
);
CREATE UNIQUE INDEX equipment_one_open_maintenance ON hospitalflow_equipment.maintenance_requests(hospital_id,asset_id) WHERE closed_at IS NULL;

CREATE TABLE hospitalflow_equipment.work_records (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    asset_id uuid NOT NULL,
    request_id uuid NOT NULL,
    attempt integer NOT NULL CHECK (attempt>0),
    recorded_by_staff_id uuid NOT NULL,
    description varchar(240) NOT NULL CHECK (description<>'' AND description !~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]'),
    recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (hospital_id,asset_id,request_id) REFERENCES hospitalflow_equipment.maintenance_requests(hospital_id,asset_id,request_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,recorded_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX equipment_work_request_idx ON hospitalflow_equipment.work_records(hospital_id,request_id,attempt);
CREATE TABLE hospitalflow_equipment.inspection_revisions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    category_id uuid NOT NULL,
    revision integer NOT NULL CHECK (revision>0),
    published_by_staff_id uuid NOT NULL,
    published_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,category_id,id),
    UNIQUE (hospital_id,category_id,revision),
    FOREIGN KEY (hospital_id,category_id) REFERENCES hospitalflow_equipment.categories(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,published_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_equipment.inspection_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    revision_id uuid NOT NULL,
    code varchar(32) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,31}$'),
    label varchar(120) NOT NULL CHECK (label<>'' AND label !~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]'),
    mandatory boolean NOT NULL,
    UNIQUE (hospital_id,revision_id,id),
    UNIQUE (hospital_id,revision_id,code),
    FOREIGN KEY (hospital_id,revision_id) REFERENCES hospitalflow_equipment.inspection_revisions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_equipment.inspections (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    asset_id uuid NOT NULL,
    category_id uuid NOT NULL,
    reservation_id uuid NOT NULL,
    revision_id uuid NOT NULL,
    inspector_staff_id uuid NOT NULL,
    safety_generation integer NOT NULL CHECK (safety_generation>=0),
    asset_version integer NOT NULL CHECK (asset_version>0),
    passed boolean NOT NULL,
    inspected_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,asset_id,id),
    UNIQUE (hospital_id,id,revision_id),
    UNIQUE (hospital_id,asset_id,asset_version),
    FOREIGN KEY (hospital_id,category_id,asset_id) REFERENCES hospitalflow_equipment.assets(hospital_id,category_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,asset_id,reservation_id) REFERENCES hospitalflow_equipment.reservations(hospital_id,asset_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,category_id,revision_id) REFERENCES hospitalflow_equipment.inspection_revisions(hospital_id,category_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,inspector_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_equipment.inspection_results (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    inspection_id uuid NOT NULL,
    revision_id uuid NOT NULL,
    item_id uuid NOT NULL,
    outcome hospitalflow_equipment.check_outcome NOT NULL,
    UNIQUE (hospital_id,inspection_id,item_id),
    FOREIGN KEY (hospital_id,inspection_id,revision_id) REFERENCES hospitalflow_equipment.inspections(hospital_id,id,revision_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,revision_id,item_id) REFERENCES hospitalflow_equipment.inspection_items(hospital_id,revision_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_equipment.maintenance_submissions (
    verification_id uuid PRIMARY KEY,
    hospital_id uuid NOT NULL,
    asset_id uuid NOT NULL,
    request_id uuid NOT NULL,
    task_id uuid NOT NULL,
    inspection_id uuid NOT NULL,
    attempt integer NOT NULL CHECK (attempt>0),
    rejection_reason hospitalflow_equipment.rejection_reason,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,request_id,attempt),
    FOREIGN KEY (hospital_id,asset_id,request_id) REFERENCES hospitalflow_equipment.maintenance_requests(hospital_id,asset_id,request_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,request_id,task_id) REFERENCES hospitalflow_equipment.maintenance_requests(hospital_id,request_id,task_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,task_id,verification_id) REFERENCES hospitalflow_workflow.task_verifications(hospital_id,task_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,asset_id,inspection_id) REFERENCES hospitalflow_equipment.inspections(hospital_id,asset_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_equipment.service_releases (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    asset_id uuid NOT NULL,
    inspection_id uuid NOT NULL,
    authorized_by_staff_id uuid NOT NULL,
    safety_generation integer NOT NULL CHECK (safety_generation>=0),
    authorized_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,asset_id,inspection_id),
    FOREIGN KEY (hospital_id,asset_id,inspection_id) REFERENCES hospitalflow_equipment.inspections(hospital_id,asset_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,authorized_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_equipment.preventive_schedules (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    asset_id uuid NOT NULL,
    version integer NOT NULL DEFAULT 0 CHECK (version>=0),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,asset_id),
    UNIQUE (hospital_id,asset_id,id),
    FOREIGN KEY (hospital_id,asset_id) REFERENCES hospitalflow_equipment.assets(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_equipment.schedule_revisions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    asset_id uuid NOT NULL,
    schedule_id uuid NOT NULL,
    revision integer NOT NULL CHECK (revision>0),
    department_id uuid NOT NULL,
    active boolean NOT NULL,
    start_date date NOT NULL,
    end_date date NOT NULL,
    interval_days integer NOT NULL CHECK (interval_days>0),
    time_zone varchar(64) NOT NULL,
    revised_by_staff_id uuid NOT NULL,
    revised_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,schedule_id,revision),
    UNIQUE (hospital_id,asset_id,schedule_id,id),
    FOREIGN KEY (hospital_id,asset_id,schedule_id) REFERENCES hospitalflow_equipment.preventive_schedules(hospital_id,asset_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,department_id) REFERENCES hospitalflow_org.departments(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,revised_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (isfinite(start_date) AND isfinite(end_date) AND start_date<end_date)
);

CREATE TABLE hospitalflow_equipment.preventive_occurrences (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    asset_id uuid NOT NULL,
    schedule_id uuid NOT NULL,
    revision_id uuid NOT NULL,
    request_id uuid NOT NULL UNIQUE,
    due_date date NOT NULL CHECK (isfinite(due_date)),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,schedule_id,due_date),
    FOREIGN KEY (hospital_id,asset_id,schedule_id,revision_id) REFERENCES hospitalflow_equipment.schedule_revisions(hospital_id,asset_id,schedule_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,asset_id,request_id) REFERENCES hospitalflow_equipment.maintenance_requests(hospital_id,asset_id,request_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);


CREATE FUNCTION hospitalflow_equipment.default_capability(code_value hospitalflow_equipment.category_code)
RETURNS hospitalflow_equipment.capability_code LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT (CASE code_value
        WHEN 'LABORATORY_EQUIPMENT' THEN 'SPECIMEN_PROCESSING'
        WHEN 'RADIOLOGY_EQUIPMENT' THEN 'IMAGING_SUPPORT'
        WHEN 'EMERGENCY_EQUIPMENT' THEN 'EMERGENCY_SUPPORT'
        WHEN 'GENERAL_HOSPITAL_EQUIPMENT' THEN 'GENERAL_USE'
        ELSE 'PATIENT_MOVEMENT'
    END)::hospitalflow_equipment.capability_code;
$$;

-- Preserve the physical identity and operational history of every legacy reference.
INSERT INTO hospitalflow_equipment.categories(hospital_id,code,name)
SELECT DISTINCT e.hospital_id,e.kind::text::hospitalflow_equipment.category_code,initcap(replace(e.kind::text,'_',' '))
FROM hospitalflow_transport.equipment_refs e;

INSERT INTO hospitalflow_equipment.assets(id,hospital_id,category_id,asset_code,display_name,lifecycle,operational_enabled,created_at)
SELECT e.id,e.hospital_id,c.id,e.reference,e.reference,
    (CASE WHEN e.active THEN 'ACTIVE' ELSE 'INACTIVE' END)::hospitalflow_equipment.asset_lifecycle,e.available,e.created_at
FROM hospitalflow_transport.equipment_refs e
JOIN hospitalflow_equipment.categories c ON c.hospital_id=e.hospital_id AND c.code::text=e.kind::text;

INSERT INTO hospitalflow_equipment.asset_capabilities(hospital_id,asset_id,code)
SELECT a.hospital_id,a.id,hospitalflow_equipment.default_capability(c.code)
FROM hospitalflow_equipment.assets a JOIN hospitalflow_equipment.categories c ON c.hospital_id=a.hospital_id AND c.id=a.category_id;

INSERT INTO hospitalflow_equipment.reservations(id,hospital_id,asset_id,request_id,purpose,reserved_by_staff_id,reserved_at,
    started_at,released_by_staff_id,released_at,end_reason)
SELECT x.id,x.hospital_id,x.equipment_id,x.request_id,'TRANSPORT',x.reserved_by_staff_id,x.reserved_at,
    p.recorded_at,x.released_by_staff_id,x.released_at,x.reason::text::hospitalflow_equipment.reservation_end
FROM hospitalflow_transport.equipment_reservations x
LEFT JOIN hospitalflow_transport.steps p ON p.hospital_id=x.hospital_id AND p.request_id=x.request_id
    AND p.phase='PICKUP_CONFIRMED' AND p.recorded_at>=x.reserved_at
    AND (x.released_at IS NULL OR p.recorded_at<=x.released_at);

ALTER TABLE hospitalflow_transport.equipment_refs ADD CONSTRAINT equipment_refs_canonical_asset_fk
    FOREIGN KEY (hospital_id,id,reference) REFERENCES hospitalflow_equipment.assets(hospital_id,id,asset_code)
    ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE hospitalflow_transport.equipment_reservations ADD CONSTRAINT equipment_reservations_canonical_fk
    FOREIGN KEY (hospital_id,equipment_id,request_id,id) REFERENCES hospitalflow_equipment.reservations(hospital_id,asset_id,request_id,id)
    ON DELETE RESTRICT ON UPDATE RESTRICT;

INSERT INTO hospitalflow_workflow.request_categories(code,name,context_kind,requires_verification)
VALUES ('EQUIPMENT_MAINTENANCE','Equipment maintenance','OPERATIONAL',true);

ALTER TABLE hospitalflow_workflow.workflow_events DROP CONSTRAINT workflow_events_domain_source_check;
ALTER TABLE hospitalflow_workflow.workflow_events ADD CONSTRAINT workflow_events_domain_source_check
    CHECK ((request_id IS NULL)=(event_type LIKE 'appointment.%' OR event_type LIKE 'ambulance.%'
        OR event_type LIKE 'emergency.%' OR event_type LIKE 'cleaning.config.%' OR event_type LIKE 'transport.config.%'
        OR event_type LIKE 'equipment.%'));

CREATE FUNCTION hospitalflow_equipment.authorize(allowed boolean)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF allowed IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'Equipment operation denied.' USING ERRCODE='42501';
    END IF;
END;
$$;

CREATE FUNCTION hospitalflow_equipment.require_state(allowed boolean,message text)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF allowed IS DISTINCT FROM true THEN
        RAISE EXCEPTION '%',message USING ERRCODE='23514';
    END IF;
END;
$$;

CREATE FUNCTION hospitalflow_equipment.require_version(actual integer,expected integer)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF actual IS NULL OR expected IS DISTINCT FROM actual THEN
        RAISE EXCEPTION 'Equipment version conflict.' USING ERRCODE='40001';
    END IF;
END;
$$;

CREATE FUNCTION hospitalflow_equipment.event(h uuid,r uuid,resource uuid,kind text,details jsonb DEFAULT '{}'::jsonb)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE event_key uuid;
    name text := CASE WHEN r IS NULL THEN 'equipment.' ELSE 'maintenance.' END||kind;
BEGIN
    INSERT INTO hospitalflow_workflow.workflow_events(hospital_id,request_id,resource_id,actor_auth_user_id,event_type,details)
    VALUES(h,r,resource,hospitalflow_iam.auth_subject(),name,details||jsonb_build_object('transaction',pg_current_xact_id()::text))
    RETURNING id INTO event_key;
    INSERT INTO hospitalflow_workflow.outbox(event_id,hospital_id,event_type,payload)
    VALUES(event_key,h,name,jsonb_strip_nulls(jsonb_build_object('requestId',r,'resourceId',resource)));
END;
$$;

CREATE FUNCTION hospitalflow_equipment.lock_department(h uuid,department_key uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM 1 FROM hospitalflow_org.departments d
    WHERE d.hospital_id=h AND d.id=department_key AND d.status='ACTIVE' FOR SHARE;
    PERFORM hospitalflow_equipment.require_state(FOUND,'An active local department is required.');
END;
$$;

CREATE FUNCTION hospitalflow_equipment.actor(h uuid,dept uuid,roles text[],permission_code text)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE staff_key uuid := hospitalflow_care.current_staff(h);
BEGIN
    IF 'HOSPITAL_ADMIN'=ANY(roles)
        AND hospitalflow_coordination.has_staff_permission(h,staff_key,'HOSPITAL_ADMIN',permission_code) THEN
        RETURN hospitalflow_cleaning.staff_actor(h,NULL,ARRAY['HOSPITAL_ADMIN'],permission_code);
    END IF;
    PERFORM hospitalflow_equipment.authorize(dept IS NOT NULL);
    RETURN hospitalflow_cleaning.staff_actor(h,dept,roles,permission_code);
END;
$$;

CREATE FUNCTION hospitalflow_equipment.lock_asset(h uuid,asset_key uuid)
RETURNS hospitalflow_equipment.assets LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE a hospitalflow_equipment.assets%ROWTYPE;
BEGIN
    PERFORM hospitalflow_equipment.authorize(hospitalflow_care.current_staff(h) IS NOT NULL);
    SELECT * INTO a FROM hospitalflow_equipment.assets WHERE hospital_id=h AND id=asset_key FOR UPDATE;
    PERFORM hospitalflow_equipment.authorize(a.id IS NOT NULL);
    RETURN a;
END;
$$;

CREATE FUNCTION hospitalflow_equipment.active_reservation(h uuid,asset_key uuid)
RETURNS hospitalflow_equipment.reservations LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT x FROM hospitalflow_equipment.reservations x
    WHERE x.hospital_id=h AND x.asset_id=asset_key AND x.released_at IS NULL;
$$;

CREATE FUNCTION hospitalflow_equipment.latest_revision(h uuid,category_key uuid)
RETURNS uuid LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT i.id FROM hospitalflow_equipment.inspection_revisions i
    WHERE i.hospital_id=h AND i.category_id=category_key ORDER BY i.revision DESC LIMIT 1;
$$;

CREATE FUNCTION hospitalflow_equipment.eligible(a hospitalflow_equipment.assets)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT a.lifecycle='ACTIVE' AND a.operational_enabled AND a.condition='SERVICEABLE'
        AND EXISTS (SELECT 1 FROM hospitalflow_equipment.categories c WHERE c.hospital_id=a.hospital_id AND c.id=a.category_id AND c.active)
        AND EXISTS (
            SELECT 1 FROM hospitalflow_equipment.service_releases v
            JOIN hospitalflow_equipment.inspections i ON i.hospital_id=v.hospital_id AND i.asset_id=v.asset_id AND i.id=v.inspection_id
            WHERE v.hospital_id=a.hospital_id AND v.asset_id=a.id AND v.safety_generation=a.safety_generation
                AND i.passed AND i.revision_id=hospitalflow_equipment.latest_revision(a.hospital_id,a.category_id)
        );
$$;

CREATE FUNCTION hospitalflow_equipment.lock_category(a hospitalflow_equipment.assets)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM 1 FROM hospitalflow_equipment.categories c WHERE c.hospital_id=a.hospital_id AND c.id=a.category_id AND c.active FOR SHARE;
    PERFORM hospitalflow_equipment.require_state(FOUND,'An active equipment category is required.');
END;
$$;

CREATE FUNCTION hospitalflow_equipment.acquire(
    a hospitalflow_equipment.assets,purpose_value hospitalflow_equipment.reservation_purpose,request_key uuid,
    staff_key uuid,reservation_key uuid,boundary timestamptz,begin_use boolean
) RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_equipment.lock_category(a);
    PERFORM hospitalflow_equipment.require_state(a.lifecycle='ACTIVE' AND (
        purpose_value IN ('INSPECTION','MAINTENANCE') OR hospitalflow_equipment.eligible(a)),
        'Ordinary equipment use requires current technical authorization.');
    INSERT INTO hospitalflow_equipment.reservations(id,hospital_id,asset_id,request_id,purpose,reserved_by_staff_id,reserved_at,started_at)
    VALUES(reservation_key,a.hospital_id,a.id,request_key,purpose_value,staff_key,boundary,CASE WHEN begin_use THEN boundary END);
    UPDATE hospitalflow_equipment.assets SET version=version+1 WHERE id=a.id;
    PERFORM hospitalflow_equipment.event(a.hospital_id,NULL,reservation_key,'reservation.created',
        jsonb_build_object('assetId',a.id,'purpose',purpose_value));
    RETURN reservation_key;
END;
$$;

CREATE FUNCTION hospitalflow_equipment.release_slot(
    a hospitalflow_equipment.assets,reservation_key uuid,staff_key uuid,
    cause hospitalflow_equipment.reservation_end,boundary timestamptz
) RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    UPDATE hospitalflow_equipment.reservations SET released_by_staff_id=staff_key,released_at=boundary,end_reason=cause
    WHERE hospital_id=a.hospital_id AND asset_id=a.id AND id=reservation_key AND released_at IS NULL;
    PERFORM hospitalflow_equipment.require_state(FOUND,'An active canonical reservation is required.');
    UPDATE hospitalflow_equipment.assets SET version=version+1 WHERE id=a.id;
    PERFORM hospitalflow_equipment.event(a.hospital_id,NULL,reservation_key,'reservation.released',
        jsonb_build_object('assetId',a.id,'reason',cause));
    RETURN reservation_key;
END;
$$;

CREATE FUNCTION hospitalflow_equipment.record_restriction(
    a hospitalflow_equipment.assets,desired hospitalflow_equipment.technical_condition,resource uuid,reason text
) RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_equipment.reservations := hospitalflow_equipment.active_reservation(a.hospital_id,a.id);
BEGIN
    UPDATE hospitalflow_equipment.assets SET condition=CASE WHEN condition IN ('UNDER_MAINTENANCE','PENDING_VERIFICATION')
        THEN condition ELSE desired END,safety_generation=safety_generation+1,version=version+1 WHERE id=a.id;
    PERFORM hospitalflow_equipment.event(a.hospital_id,NULL,resource,'restriction.recorded',jsonb_strip_nulls(
        jsonb_build_object('assetId',a.id,'reason',reason,'activeReservationId',r.id,
            'reservationState',CASE WHEN r.id IS NULL THEN 'NONE' WHEN r.started_at IS NULL THEN 'HELD' ELSE 'IN_USE' END,
            'attentionRequired',r.purpose='TRANSPORT' AND r.started_at IS NOT NULL)));
    IF r.purpose='TRANSPORT' AND r.started_at IS NOT NULL THEN
        PERFORM hospitalflow_equipment.event(a.hospital_id,NULL,r.id,'transport.attention_required',
            jsonb_build_object('assetId',a.id,'restrictionId',resource));
    END IF;
END;
$$;


CREATE FUNCTION hospitalflow_equipment.manage_actor(a hospitalflow_equipment.assets,permission_code text)
RETURNS uuid LANGUAGE sql SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_equipment.actor(a.hospital_id,a.steward_department_id,
        ARRAY['HOSPITAL_ADMIN','DEPARTMENT_ADMIN'],permission_code);
$$;

CREATE FUNCTION hospitalflow_equipment.require_unheld(a hospitalflow_equipment.assets)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_equipment.require_state(
        (hospitalflow_equipment.active_reservation(a.hospital_id,a.id)).id IS NULL
        AND NOT EXISTS (SELECT 1 FROM hospitalflow_equipment.maintenance_requests m WHERE m.hospital_id=a.hospital_id
            AND m.asset_id=a.id AND m.closed_at IS NULL),
        'Release active equipment use and close maintenance work first.');
END;
$$;

CREATE FUNCTION hospitalflow_equipment.configure_category(
    h uuid,code_value hospitalflow_equipment.category_code,label text,enabled boolean,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE c hospitalflow_equipment.categories%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_equipment.actor(h,NULL,ARRAY['HOSPITAL_ADMIN'],'equipment.catalog.manage');
    SELECT * INTO c FROM hospitalflow_equipment.categories WHERE hospital_id=h AND code=code_value FOR UPDATE;
    result := hospitalflow_workflow.claim(h,'equipment_category',retry_key,jsonb_build_array(code_value,label,enabled,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_equipment.require_version(COALESCE(c.version,0),expected);
    IF c.id IS NULL THEN
        INSERT INTO hospitalflow_equipment.categories(hospital_id,code,name,active)
        VALUES(h,code_value,label,enabled) RETURNING id INTO result;
    ELSE
        UPDATE hospitalflow_equipment.categories SET name=label,active=enabled,version=version+1
        WHERE id=c.id RETURNING id INTO result;
    END IF;
    PERFORM hospitalflow_equipment.event(h,NULL,result,'category.configured',jsonb_build_object('active',enabled));
    RETURN hospitalflow_workflow.retain_result(h,'equipment_category',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_equipment.register_asset(
    h uuid,category_key uuid,code_value text,label text,manufacturer_value text,model_value text,
    serial_value text,department_key uuid,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE c hospitalflow_equipment.categories%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_equipment.actor(h,department_key,ARRAY['HOSPITAL_ADMIN','DEPARTMENT_ADMIN'],'equipment.asset.register');
    IF department_key IS NOT NULL THEN PERFORM hospitalflow_equipment.lock_department(h,department_key); END IF;
    result := hospitalflow_workflow.claim(h,'equipment_register',retry_key,jsonb_build_array(category_key,code_value,label,
        manufacturer_value,model_value,serial_value,department_key));
    IF result IS NOT NULL THEN RETURN result; END IF;
    SELECT * INTO c FROM hospitalflow_equipment.categories WHERE hospital_id=h AND id=category_key AND active FOR SHARE;
    PERFORM hospitalflow_equipment.require_state(c.id IS NOT NULL,'Registration requires an active local category.');
    INSERT INTO hospitalflow_equipment.assets(hospital_id,category_id,steward_department_id,asset_code,display_name,
        manufacturer,model,serial_number)
    VALUES(h,category_key,department_key,code_value,label,manufacturer_value,model_value,serial_value)
    RETURNING id INTO result;
    INSERT INTO hospitalflow_equipment.asset_capabilities(hospital_id,asset_id,code)
    VALUES(h,result,hospitalflow_equipment.default_capability(c.code));
    PERFORM hospitalflow_equipment.event(h,NULL,result,'asset.registered',jsonb_build_object('categoryId',category_key));
    RETURN hospitalflow_workflow.retain_result(h,'equipment_register',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_equipment.assign_steward(h uuid,asset_key uuid,department_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE a hospitalflow_equipment.assets := hospitalflow_equipment.lock_asset(h,asset_key);
    result uuid;
BEGIN
    PERFORM hospitalflow_equipment.actor(h,NULL,ARRAY['HOSPITAL_ADMIN'],'equipment.asset.manage');
    result := hospitalflow_workflow.claim(h,'equipment_steward',retry_key,jsonb_build_array(asset_key,department_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_equipment.require_version(a.version,expected);
    PERFORM hospitalflow_equipment.require_state(a.lifecycle<>'RETIRED','Retired equipment is immutable.');
    PERFORM hospitalflow_equipment.require_unheld(a);
    PERFORM hospitalflow_equipment.lock_department(h,department_key);
    UPDATE hospitalflow_equipment.assets SET steward_department_id=department_key,version=version+1 WHERE id=a.id;
    PERFORM hospitalflow_equipment.event(h,NULL,a.id,'asset.steward_changed',jsonb_build_object('departmentId',department_key));
    RETURN hospitalflow_workflow.retain_result(h,'equipment_steward',retry_key,a.id);
END;
$$;

CREATE FUNCTION hospitalflow_equipment.relocate(
    h uuid,asset_key uuid,room_key uuid,floor_key uuid,building_key uuid,department_key uuid,ward_key uuid,
    expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE a hospitalflow_equipment.assets := hospitalflow_equipment.lock_asset(h,asset_key);
    by_staff uuid := hospitalflow_equipment.manage_actor(a,'equipment.location.manage');
    prev hospitalflow_equipment.asset_locations%ROWTYPE;
    topology hospitalflow_org.room_assignments%ROWTYPE;
    physical_floor uuid;
    physical_building uuid;
    result uuid;
    boundary timestamptz(3) := clock_timestamp();
BEGIN
    result := hospitalflow_workflow.claim(h,'equipment_relocate',retry_key,
        jsonb_build_array(asset_key,room_key,floor_key,building_key,department_key,ward_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_equipment.require_version(a.version,expected);
    PERFORM hospitalflow_equipment.require_state(a.lifecycle<>'RETIRED','Retired equipment is immutable.');
    PERFORM hospitalflow_equipment.require_unheld(a);
    IF room_key IS NOT NULL THEN
        topology := hospitalflow_transport.location(h,room_key);
        SELECT floor_id INTO STRICT physical_floor FROM hospitalflow_org.rooms WHERE hospital_id=h AND id=room_key;
        PERFORM hospitalflow_equipment.require_state(
            (floor_key IS NULL OR floor_key=physical_floor) AND (department_key IS NULL OR department_key=topology.department_id)
            AND (ward_key IS NULL OR ward_key IS NOT DISTINCT FROM topology.ward_id),'Room topology does not match the supplied location.');
        floor_key := physical_floor;
        department_key := topology.department_id;
        ward_key := topology.ward_id;
    END IF;
    IF floor_key IS NOT NULL THEN
        SELECT f.building_id INTO physical_building FROM hospitalflow_org.floors f
        WHERE f.hospital_id=h AND f.id=floor_key AND f.status='ACTIVE' FOR SHARE;
        PERFORM hospitalflow_equipment.require_state(physical_building IS NOT NULL
            AND (building_key IS NULL OR building_key=physical_building),'Floor does not match an active local building.');
        building_key := physical_building;
    END IF;
    IF building_key IS NOT NULL THEN
        PERFORM 1 FROM hospitalflow_org.buildings b WHERE b.hospital_id=h AND b.id=building_key AND b.status='ACTIVE' FOR SHARE;
        PERFORM hospitalflow_equipment.require_state(FOUND,'An active local building is required.');
    END IF;
    IF department_key IS NOT NULL THEN
        PERFORM hospitalflow_equipment.lock_department(h,department_key);
        PERFORM hospitalflow_equipment.actor(h,department_key,ARRAY['HOSPITAL_ADMIN','DEPARTMENT_ADMIN'],'equipment.location.manage');
    END IF;
    IF ward_key IS NOT NULL THEN
        PERFORM 1 FROM hospitalflow_org.wards w WHERE w.hospital_id=h AND w.department_id=department_key
            AND w.id=ward_key AND w.status='ACTIVE' FOR SHARE;
        PERFORM hospitalflow_equipment.require_state(FOUND,'Ward does not match the active local department.');
    END IF;
    SELECT * INTO prev FROM hospitalflow_equipment.asset_locations l WHERE l.hospital_id=h AND l.asset_id=a.id AND l.ended_at IS NULL;
    IF prev.id IS NOT NULL THEN
        boundary := GREATEST(boundary,prev.assigned_at);
        UPDATE hospitalflow_equipment.asset_locations SET ended_at=boundary WHERE id=prev.id;
    END IF;
    IF building_key IS NOT NULL OR department_key IS NOT NULL THEN
        INSERT INTO hospitalflow_equipment.asset_locations(hospital_id,asset_id,building_id,floor_id,department_id,ward_id,
            room_id,assigned_by_staff_id,assigned_at)
        VALUES(h,a.id,building_key,floor_key,department_key,ward_key,room_key,by_staff,boundary) RETURNING id INTO result;
    END IF;
    UPDATE hospitalflow_equipment.assets SET version=version+1 WHERE id=a.id;
    PERFORM hospitalflow_equipment.event(h,NULL,a.id,'asset.relocated',jsonb_strip_nulls(
        jsonb_build_object('locationId',result,'previousLocationId',prev.id)));
    RETURN hospitalflow_workflow.retain_result(h,'equipment_relocate',retry_key,COALESCE(result,a.id));
END;
$$;

CREATE FUNCTION hospitalflow_equipment.set_activation(h uuid,asset_key uuid,enabled boolean,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE a hospitalflow_equipment.assets := hospitalflow_equipment.lock_asset(h,asset_key);
    result uuid;
BEGIN
    PERFORM hospitalflow_equipment.manage_actor(a,'equipment.asset.manage');
    result := hospitalflow_workflow.claim(h,'equipment_activate',retry_key,jsonb_build_array(asset_key,enabled,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_equipment.require_version(a.version,expected);
    PERFORM hospitalflow_equipment.require_state(a.lifecycle<>'RETIRED' AND enabled IS NOT NULL,'An explicit nonterminal activation is required.');
    PERFORM hospitalflow_equipment.require_unheld(a);
    IF enabled THEN PERFORM hospitalflow_equipment.lock_category(a); END IF;
    UPDATE hospitalflow_equipment.assets SET lifecycle=CASE WHEN enabled THEN 'ACTIVE'::hospitalflow_equipment.asset_lifecycle ELSE 'INACTIVE' END,
        operational_enabled=enabled,version=version+1 WHERE id=a.id;
    PERFORM hospitalflow_equipment.event(h,NULL,a.id,'asset.activation_changed',jsonb_build_object('active',enabled));
    RETURN hospitalflow_workflow.retain_result(h,'equipment_activate',retry_key,a.id);
END;
$$;

CREATE FUNCTION hospitalflow_equipment.retire(h uuid,asset_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE a hospitalflow_equipment.assets := hospitalflow_equipment.lock_asset(h,asset_key);
    result uuid;
    boundary timestamptz(3) := clock_timestamp();
BEGIN
    PERFORM hospitalflow_equipment.manage_actor(a,'equipment.asset.retire');
    result := hospitalflow_workflow.claim(h,'equipment_retire',retry_key,jsonb_build_array(asset_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_equipment.require_version(a.version,expected);
    PERFORM hospitalflow_equipment.require_state(a.lifecycle<>'RETIRED','Equipment is already retired.');
    PERFORM hospitalflow_equipment.require_unheld(a);
    UPDATE hospitalflow_equipment.asset_locations SET ended_at=GREATEST(boundary,assigned_at)
    WHERE hospital_id=h AND asset_id=a.id AND ended_at IS NULL;
    UPDATE hospitalflow_equipment.assets SET lifecycle='RETIRED',operational_enabled=false,
        retired_at=GREATEST(boundary,a.created_at),version=version+1 WHERE id=a.id;
    PERFORM hospitalflow_equipment.event(h,NULL,a.id,'asset.retired');
    RETURN hospitalflow_workflow.retain_result(h,'equipment_retire',retry_key,a.id);
END;
$$;

CREATE FUNCTION hospitalflow_equipment.reserve(
    h uuid,asset_key uuid,purpose_value hospitalflow_equipment.reservation_purpose,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE a hospitalflow_equipment.assets := hospitalflow_equipment.lock_asset(h,asset_key);
    by_staff uuid;
    result uuid;
BEGIN
    IF purpose_value='INSPECTION' THEN
        by_staff := hospitalflow_equipment.actor(h,a.steward_department_id,ARRAY['MAINTENANCE_STAFF'],'equipment.inspection.record');
    ELSE
        by_staff := hospitalflow_equipment.manage_actor(a,'equipment.reservation.manage');
        PERFORM hospitalflow_equipment.require_state(purpose_value='OPERATIONS','The owning domain must authorize this reservation purpose.');
    END IF;
    result := hospitalflow_workflow.claim(h,'equipment_reserve',retry_key,jsonb_build_array(asset_key,purpose_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_equipment.require_version(a.version,expected);
    result := hospitalflow_equipment.acquire(a,purpose_value,NULL,by_staff,gen_random_uuid(),clock_timestamp(),true);
    RETURN hospitalflow_workflow.retain_result(h,'equipment_reserve',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_equipment.release(h uuid,asset_key uuid,reservation_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE a hospitalflow_equipment.assets := hospitalflow_equipment.lock_asset(h,asset_key);
    r hospitalflow_equipment.reservations%ROWTYPE;
    by_staff uuid;
    result uuid;
BEGIN
    SELECT * INTO r FROM hospitalflow_equipment.reservations
    WHERE hospital_id=h AND asset_id=a.id AND id=reservation_key AND purpose IN ('INSPECTION','OPERATIONS');
    PERFORM hospitalflow_equipment.authorize(r.id IS NOT NULL);
    IF r.purpose='INSPECTION' THEN
        by_staff := hospitalflow_equipment.actor(h,a.steward_department_id,ARRAY['MAINTENANCE_STAFF'],'equipment.inspection.record');
    ELSE
        by_staff := hospitalflow_equipment.manage_actor(a,'equipment.reservation.manage');
    END IF;
    PERFORM hospitalflow_equipment.authorize(r.reserved_by_staff_id=by_staff);
    result := hospitalflow_workflow.claim(h,'equipment_release',retry_key,jsonb_build_array(asset_key,reservation_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_equipment.require_version(a.version,expected);
    result := hospitalflow_equipment.release_slot(a,reservation_key,by_staff,'RELEASED',GREATEST(clock_timestamp(),r.reserved_at,r.started_at));
    RETURN hospitalflow_workflow.retain_result(h,'equipment_release',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_equipment.report_defect(
    h uuid,asset_key uuid,severity_value hospitalflow_equipment.defect_severity,description_value text,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE a hospitalflow_equipment.assets := hospitalflow_equipment.lock_asset(h,asset_key);
    by_staff uuid;
    result uuid;
BEGIN
    IF a.steward_department_id IS NULL THEN
        -- Legacy transport has hospital-level stewardship until a department is assigned.
        by_staff := hospitalflow_cleaning.staff_actor(h,NULL,ARRAY['HOSPITAL_ADMIN','TRANSPORT_COORDINATOR','TRANSPORT_STAFF'],
            'equipment.defect.report');
    ELSE
        by_staff := hospitalflow_equipment.actor(h,a.steward_department_id,ARRAY['HOSPITAL_ADMIN','DEPARTMENT_ADMIN',
            'MAINTENANCE_STAFF','TRANSPORT_COORDINATOR','TRANSPORT_STAFF','NURSE','HEAD_NURSE','DOCTOR','CLEANING_SUPERVISOR'],
            'equipment.defect.report');
    END IF;
    result := hospitalflow_workflow.claim(h,'equipment_defect',retry_key,jsonb_build_array(asset_key,severity_value,description_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_equipment.require_version(a.version,expected);
    PERFORM hospitalflow_equipment.require_state(a.lifecycle<>'RETIRED','A nonretired asset is required.');
    INSERT INTO hospitalflow_equipment.defects(hospital_id,asset_id,reported_by_staff_id,severity,description)
    VALUES(h,a.id,by_staff,severity_value,description_value) RETURNING id INTO result;
    PERFORM hospitalflow_equipment.record_restriction(a,'DEFECT_REPORTED',result,severity_value::text);
    PERFORM hospitalflow_equipment.event(h,NULL,result,'defect.reported',jsonb_build_object('assetId',a.id,'severity',severity_value));
    RETURN hospitalflow_workflow.retain_result(h,'equipment_defect',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_equipment.restrict_asset(
    h uuid,asset_key uuid,reason_value hospitalflow_equipment.restriction_reason,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE a hospitalflow_equipment.assets := hospitalflow_equipment.lock_asset(h,asset_key);
    result uuid;
BEGIN
    PERFORM hospitalflow_equipment.manage_actor(a,'equipment.restriction.manage');
    result := hospitalflow_workflow.claim(h,'equipment_restrict',retry_key,jsonb_build_array(asset_key,reason_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_equipment.require_version(a.version,expected);
    PERFORM hospitalflow_equipment.require_state(a.lifecycle<>'RETIRED' AND reason_value IS NOT NULL,'An explicit nonterminal restriction is required.');
    PERFORM hospitalflow_equipment.record_restriction(a,'OUT_OF_SERVICE',a.id,reason_value::text);
    RETURN hospitalflow_workflow.retain_result(h,'equipment_restrict',retry_key,a.id);
END;
$$;


CREATE FUNCTION hospitalflow_equipment.bridge_transport_reservation()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE a hospitalflow_equipment.assets := hospitalflow_equipment.lock_asset(NEW.hospital_id,NEW.equipment_id);
BEGIN
    IF TG_OP='INSERT' THEN
        PERFORM hospitalflow_equipment.acquire(a,'TRANSPORT',NEW.request_id,NEW.reserved_by_staff_id,NEW.id,NEW.reserved_at,false);
    ELSIF OLD.released_at IS NULL AND NEW.released_at IS NOT NULL THEN
        PERFORM hospitalflow_equipment.release_slot(a,NEW.id,NEW.released_by_staff_id,
            NEW.reason::text::hospitalflow_equipment.reservation_end,NEW.released_at);
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER equipment_transport_reservation_bridge
BEFORE INSERT OR UPDATE OF released_at ON hospitalflow_transport.equipment_reservations
FOR EACH ROW EXECUTE FUNCTION hospitalflow_equipment.bridge_transport_reservation();

CREATE FUNCTION hospitalflow_equipment.guard_transport_reference()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_equipment.require_state(EXISTS (
        SELECT 1 FROM hospitalflow_equipment.assets a
        JOIN hospitalflow_equipment.categories c ON c.hospital_id=a.hospital_id AND c.id=a.category_id
        WHERE a.hospital_id=NEW.hospital_id AND a.id=NEW.id AND c.code::text=NEW.kind::text
    ),'Transport equipment must match its canonical category.');
    RETURN NEW;
END;
$$;
CREATE TRIGGER equipment_transport_reference_guard BEFORE INSERT ON hospitalflow_transport.equipment_refs
FOR EACH ROW EXECUTE FUNCTION hospitalflow_equipment.guard_transport_reference();
CREATE OR REPLACE FUNCTION hospitalflow_transport.configure_equipment(
    h uuid,reference_value text,kind_value hospitalflow_transport.equipment_kind,
    enabled boolean,available_value boolean,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE e hospitalflow_transport.equipment_refs%ROWTYPE;
    a hospitalflow_equipment.assets%ROWTYPE;
    c hospitalflow_equipment.categories%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_cleaning.staff_actor(h,NULL,ARRAY['HOSPITAL_ADMIN'],'transport.equipment.manage');
    SELECT * INTO e FROM hospitalflow_transport.equipment_refs WHERE hospital_id=h AND reference=reference_value FOR UPDATE;
    result := hospitalflow_workflow.claim(h,'transport_equipment',retry_key,jsonb_build_array(reference_value,kind_value,enabled,available_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_transport.require_version(COALESCE(e.version,0),expected);
    PERFORM hospitalflow_equipment.require_state(enabled IS NOT NULL AND available_value IS NOT NULL
        AND (enabled OR NOT available_value),'A valid operational declaration is required.');
    SELECT * INTO a FROM hospitalflow_equipment.assets WHERE hospital_id=h AND asset_code=reference_value FOR UPDATE;
    IF a.id IS NULL THEN
        INSERT INTO hospitalflow_equipment.categories(hospital_id,code,name)
        VALUES(h,kind_value::text::hospitalflow_equipment.category_code,initcap(replace(kind_value::text,'_',' ')))
        ON CONFLICT(hospital_id,code) DO NOTHING;
        SELECT * INTO STRICT c FROM hospitalflow_equipment.categories
        WHERE hospital_id=h AND code=kind_value::text::hospitalflow_equipment.category_code FOR SHARE;
        PERFORM hospitalflow_equipment.require_state(c.active,'An active compatible category is required.');
        INSERT INTO hospitalflow_equipment.assets(hospital_id,category_id,asset_code,display_name,lifecycle,operational_enabled)
        VALUES(h,c.id,reference_value,reference_value,
            CASE WHEN enabled THEN 'ACTIVE'::hospitalflow_equipment.asset_lifecycle ELSE 'INACTIVE' END,available_value)
        RETURNING * INTO a;
        INSERT INTO hospitalflow_equipment.asset_capabilities(hospital_id,asset_id,code) VALUES(h,a.id,'PATIENT_MOVEMENT');
        PERFORM hospitalflow_equipment.event(h,NULL,a.id,'asset.registered',jsonb_build_object('categoryId',c.id));
    ELSE
        SELECT * INTO STRICT c FROM hospitalflow_equipment.categories WHERE hospital_id=h AND id=a.category_id FOR SHARE;
        PERFORM hospitalflow_equipment.require_state(a.lifecycle<>'RETIRED' AND c.code::text=kind_value::text,
            'The supplied code identifies a different category or retired asset.');
        IF a.lifecycle IS DISTINCT FROM (CASE WHEN enabled THEN 'ACTIVE'::hospitalflow_equipment.asset_lifecycle ELSE 'INACTIVE' END)
            OR a.operational_enabled IS DISTINCT FROM available_value THEN
            PERFORM hospitalflow_equipment.require_unheld(a);
            UPDATE hospitalflow_equipment.assets SET
                lifecycle=CASE WHEN enabled THEN 'ACTIVE'::hospitalflow_equipment.asset_lifecycle ELSE 'INACTIVE' END,
                operational_enabled=available_value,version=version+1 WHERE id=a.id;
        END IF;
    END IF;
    IF e.id IS NULL THEN
        INSERT INTO hospitalflow_transport.equipment_refs(id,hospital_id,reference,kind,active,available)
        VALUES(a.id,h,reference_value,kind_value,enabled,available_value) RETURNING id INTO result;
    ELSE
        PERFORM hospitalflow_equipment.require_state(e.id=a.id AND e.kind=kind_value,'The canonical equipment identity is immutable.');
        UPDATE hospitalflow_transport.equipment_refs SET active=enabled,available=available_value,version=version+1
        WHERE id=e.id RETURNING id INTO result;
    END IF;
    PERFORM hospitalflow_transport.event(h,NULL,result,'config.equipment',jsonb_build_object('active',enabled,'available',available_value));
    RETURN hospitalflow_workflow.retain_result(h,'transport_equipment',retry_key,result);
END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_transport.require_equipment(d hospitalflow_transport.requests)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE m hospitalflow_transport.modes%ROWTYPE;
    r hospitalflow_equipment.reservations%ROWTYPE;
    a hospitalflow_equipment.assets%ROWTYPE;
BEGIN
    SELECT * INTO m FROM hospitalflow_transport.modes WHERE hospital_id=d.hospital_id AND id=d.mode_id AND active FOR SHARE;
    PERFORM hospitalflow_transport.require_state(m.id IS NOT NULL,'The selected mode must be active.');
    IF m.equipment_kind IS NULL THEN RETURN; END IF;
    SELECT x.* INTO r FROM hospitalflow_equipment.reservations x
    JOIN hospitalflow_transport.equipment_reservations l ON l.hospital_id=x.hospital_id AND l.id=x.id
        AND l.request_id=x.request_id AND l.equipment_id=x.asset_id
    JOIN hospitalflow_transport.equipment_refs e ON e.hospital_id=l.hospital_id AND e.id=l.equipment_id
    WHERE x.hospital_id=d.hospital_id AND x.request_id=d.request_id AND x.purpose='TRANSPORT'
        AND x.released_at IS NULL AND l.released_at IS NULL AND e.kind=m.equipment_kind;
    PERFORM hospitalflow_transport.require_state(r.id IS NOT NULL,'The required transport equipment must be reserved.');
    a := hospitalflow_equipment.lock_asset(d.hospital_id,r.asset_id);
    PERFORM hospitalflow_equipment.lock_category(a);
    PERFORM hospitalflow_transport.require_state(hospitalflow_equipment.eligible(a),
        'The required transport equipment lacks current technical authorization.');
    IF d.phase='REQUESTED' THEN
        UPDATE hospitalflow_equipment.reservations SET started_at=GREATEST(clock_timestamp(),reserved_at)
        WHERE id=r.id AND started_at IS NULL AND released_at IS NULL;
        PERFORM hospitalflow_equipment.require_state(FOUND,'The reservation must establish active use exactly once.');
        UPDATE hospitalflow_equipment.assets SET version=version+1 WHERE id=a.id;
    ELSE
        PERFORM hospitalflow_equipment.require_state(r.started_at IS NOT NULL,'Equipment use must have a recorded pickup.');
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_transport.equipment(h uuid,max_rows integer)
RETURNS TABLE(equipment_id uuid,reference text,kind text,operationally_available boolean,reserved boolean,version integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_cleaning.staff_actor(h,NULL,ARRAY['HOSPITAL_ADMIN','TRANSPORT_COORDINATOR'],'transport.equipment.read');
    PERFORM hospitalflow_transport.require_state(max_rows BETWEEN 1 AND 100,'Invalid equipment page size.');
    RETURN QUERY SELECT e.id,e.reference::text,e.kind::text,hospitalflow_equipment.eligible(a),
        (hospitalflow_equipment.active_reservation(h,a.id)).id IS NOT NULL,e.version
    FROM hospitalflow_transport.equipment_refs e
    JOIN hospitalflow_equipment.assets a ON a.hospital_id=e.hospital_id AND a.id=e.id
    WHERE e.hospital_id=h ORDER BY e.reference LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_equipment.managed_request(h uuid,request_key uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (SELECT 1 FROM hospitalflow_workflow.service_requests r
        JOIN hospitalflow_workflow.request_categories c ON c.id=r.category_id
        WHERE r.hospital_id=h AND r.id=request_key AND c.code='EQUIPMENT_MAINTENANCE');
$$;

CREATE FUNCTION hospitalflow_equipment.worker_eligible(h uuid,staff_key uuid,dept uuid,permission_code text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_coordination.has_staff_permission(h,staff_key,'MAINTENANCE_STAFF',permission_code)
        AND hospitalflow_appointments.in_department(h,staff_key,dept);
$$;

CREATE FUNCTION hospitalflow_equipment.workflow_manager(r hospitalflow_workflow.service_requests,permission_code text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN permission_code='workflow.task.verify' THEN
        hospitalflow_equipment.worker_eligible(r.hospital_id,hospitalflow_care.current_staff(r.hospital_id),
            r.source_department_id,'maintenance.task.verify')
        ELSE EXISTS (
            SELECT 1 FROM unnest(ARRAY['HOSPITAL_ADMIN','DEPARTMENT_ADMIN']) AS role_list(code)
            WHERE hospitalflow_coordination.has_staff_permission(r.hospital_id,hospitalflow_care.current_staff(r.hospital_id),
                role_list.code,CASE permission_code
                    WHEN 'workflow.task.assign' THEN 'maintenance.task.assign'
                    WHEN 'workflow.task.reassign' THEN 'maintenance.task.assign'
                    WHEN 'workflow.request.priority.manage' THEN 'maintenance.priority.manage'
                    WHEN 'workflow.task.priority.manage' THEN 'maintenance.priority.manage'
                    WHEN 'workflow.task.cancel' THEN 'maintenance.request.close'
                    WHEN 'workflow.request.cancel' THEN 'maintenance.request.close'
                    WHEN 'workflow.request.complete' THEN 'maintenance.request.close'
                END)
            AND (role_list.code='HOSPITAL_ADMIN' OR hospitalflow_appointments.in_department(r.hospital_id,
                hospitalflow_care.current_staff(r.hospital_id),r.source_department_id))
        ) END;
$$;


CREATE OR REPLACE FUNCTION hospitalflow_transport.reserve_equipment(h uuid,request_key uuid,equipment_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_transport.requests := hospitalflow_transport.lock_request(h,request_key);
    p hospitalflow_transport.plans := hospitalflow_transport.plan(d);
    actor uuid := hospitalflow_transport.coordinator(p,'transport.equipment.reserve');
    m hospitalflow_transport.modes%ROWTYPE;
    e hospitalflow_transport.equipment_refs%ROWTYPE;
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'transport_reserve',retry_key,jsonb_build_array(request_key,equipment_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_transport.require_version(d.version,expected);
    PERFORM hospitalflow_transport.require_state(d.phase='REQUESTED','Equipment reservation must precede pickup.');
    PERFORM hospitalflow_transport.require_active(h,d.encounter_id,d.patient_id);
    SELECT * INTO m FROM hospitalflow_transport.modes WHERE hospital_id=h AND id=d.mode_id AND active FOR SHARE;
    SELECT * INTO e FROM hospitalflow_transport.equipment_refs WHERE hospital_id=h AND id=equipment_key FOR UPDATE;
    PERFORM hospitalflow_transport.require_state(e.id IS NOT NULL AND m.equipment_kind IS NOT NULL
        AND e.kind=m.equipment_kind,'Eligible available same-hospital equipment is required.');
    INSERT INTO hospitalflow_transport.equipment_reservations(hospital_id,request_id,equipment_id,reserved_by_staff_id)
    VALUES(h,d.request_id,e.id,actor) RETURNING id INTO result;
    UPDATE hospitalflow_transport.equipment_refs SET version=version+1 WHERE id=e.id;
    UPDATE hospitalflow_transport.requests SET version=version+1 WHERE request_id=d.request_id;
    PERFORM hospitalflow_transport.event(h,d.request_id,result,'equipment.reserved');
    RETURN hospitalflow_workflow.retain_result(h,'transport_reserve',retry_key,result);
END;
$$;


CREATE OR REPLACE FUNCTION hospitalflow_cleaning.require_generic_request(h uuid, request_key uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_cleaning.authorize(NOT hospitalflow_cleaning.managed_request(h,request_key)
        AND NOT hospitalflow_transport.managed_request(h,request_key)
        AND NOT hospitalflow_equipment.managed_request(h,request_key));
END;
$$;


CREATE OR REPLACE FUNCTION hospitalflow_workflow.guard_request_creation()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NEW.status <> 'OPEN' OR NEW.version <> 0 OR NEW.priority <> 'NORMAL' OR NOT EXISTS (
        SELECT 1 FROM hospitalflow_workflow.request_categories c WHERE c.id = NEW.category_id AND c.active
          AND ((c.code = 'CLEANING' AND c.context_kind = 'OPERATIONAL' AND NEW.patient_id IS NULL
                    AND NEW.encounter_id IS NULL AND NEW.room_id IS NOT NULL)
            OR (c.code = 'HYGIENE_CLEANING' AND c.context_kind = 'OPERATIONAL'
                    AND NEW.patient_id IS NULL AND NEW.encounter_id IS NULL AND NEW.room_id IS NOT NULL
                    AND NEW.source_department_id IS NULL AND NEW.destination_department_id IS NOT NULL)
            OR (c.code = 'INTERNAL_TRANSPORT' AND c.context_kind = 'PATIENT'
                    AND NEW.patient_id IS NOT NULL AND NEW.encounter_id IS NOT NULL AND NEW.room_id IS NOT NULL
                    AND NEW.source_department_id IS NOT NULL AND NEW.destination_department_id IS NULL)
            OR (c.code = 'EQUIPMENT_MAINTENANCE' AND c.context_kind = 'OPERATIONAL'
                    AND NEW.patient_id IS NULL AND NEW.encounter_id IS NULL AND NEW.room_id IS NULL
                    AND NEW.source_department_id IS NOT NULL AND NEW.destination_department_id IS NULL)
            OR (c.code = 'PATIENT_ASSISTANCE' AND c.context_kind = 'PATIENT' AND NEW.patient_id IS NOT NULL
                    AND NEW.encounter_id IS NOT NULL AND NEW.source_department_id IS NULL AND NEW.destination_department_id IS NULL))
    ) THEN RAISE EXCEPTION 'Invalid request category, context or initial state.' USING ERRCODE = '23514'; END IF;
    RETURN NEW;
END;
$$;


CREATE OR REPLACE FUNCTION hospitalflow_workflow.read_task(h uuid, task_key uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (SELECT 1 FROM hospitalflow_workflow.tasks t
      JOIN hospitalflow_workflow.service_requests r ON r.id = t.request_id
      WHERE t.hospital_id = h AND t.id = task_key
        AND NOT hospitalflow_cleaning.managed_request(h,r.id)
        AND NOT hospitalflow_transport.managed_request(h,r.id)
        AND NOT hospitalflow_equipment.managed_request(h,r.id)
        AND hospitalflow_iam.has_hospital_permission(h, 'workflow.task.read.assigned')
        AND (hospitalflow_workflow.can_manage(r, 'workflow.task.assign') OR hospitalflow_workflow.assigned_actor(r, t)));
$$;


CREATE OR REPLACE FUNCTION hospitalflow_workflow.read_request(h uuid, request_key uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (
        SELECT 1 FROM hospitalflow_workflow.service_requests r
        WHERE r.hospital_id = h AND r.id = request_key
          AND NOT hospitalflow_cleaning.managed_request(h,r.id)
          AND NOT hospitalflow_transport.managed_request(h,r.id)
          AND NOT hospitalflow_equipment.managed_request(h,r.id)
          AND (
            (r.originator_membership_id = hospitalflow_workflow.member(h)
              AND hospitalflow_iam.has_hospital_permission(h, 'workflow.request.read.self')
              AND (r.patient_id IS NULL OR hospitalflow_workflow.linked_patient(h, r.patient_id)
                   OR hospitalflow_care.can_care(h, r.encounter_id, 'encounter.read.assigned')))
            OR (hospitalflow_iam.has_hospital_permission(h, 'workflow.request.read.assigned')
                AND (hospitalflow_workflow.can_manage(r, 'workflow.task.assign')
                    OR EXISTS (SELECT 1 FROM hospitalflow_workflow.tasks t WHERE t.hospital_id = h AND t.request_id = r.id
                        AND hospitalflow_workflow.assigned_actor(r, t))))
          )
    );
$$;


CREATE OR REPLACE FUNCTION hospitalflow_workflow.can_manage(r hospitalflow_workflow.service_requests, permission text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN hospitalflow_transport.managed_request(r.hospital_id,r.id)
        THEN hospitalflow_transport.workflow_manager(r,permission)
        WHEN hospitalflow_equipment.managed_request(r.hospital_id,r.id)
        THEN hospitalflow_equipment.workflow_manager(r,permission)
        ELSE hospitalflow_iam.has_hospital_permission(r.hospital_id,permission) AND hospitalflow_workflow.manage_scope(r) END;
$$;


CREATE OR REPLACE FUNCTION hospitalflow_workflow.eligible_staff(
    r hospitalflow_workflow.service_requests,t hospitalflow_workflow.tasks,staff_key uuid
) RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN hospitalflow_transport.managed_request(r.hospital_id,r.id)
        THEN hospitalflow_transport.eligible_worker(r.hospital_id,staff_key,t.department_id)
        WHEN hospitalflow_equipment.managed_request(r.hospital_id,r.id)
        THEN hospitalflow_equipment.worker_eligible(r.hospital_id,staff_key,t.department_id,'maintenance.task.execute')
        WHEN EXISTS (SELECT 1 FROM hospitalflow_coordination.reviews c WHERE c.doctor_task_id=t.id)
        THEN hospitalflow_coordination.eligible_doctor(r,staff_key)
        ELSE hospitalflow_workflow.ordinary_eligible_staff(r,t,staff_key) AND (
            NOT EXISTS (SELECT 1 FROM hospitalflow_coordination.follow_ups f WHERE f.task_id=t.id)
            OR hospitalflow_coordination.has_staff_permission(r.hospital_id,staff_key,'NURSE','nursing.follow.up.execute')
            OR hospitalflow_coordination.has_staff_permission(r.hospital_id,staff_key,'HEAD_NURSE','nursing.follow.up.execute')
        ) END;
$$;


CREATE OR REPLACE FUNCTION hospitalflow_transport.worker_permission(
    r hospitalflow_workflow.service_requests,transport_permission text,generic_permission text
) RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN hospitalflow_transport.managed_request(r.hospital_id,r.id)
        THEN hospitalflow_coordination.has_staff_permission(r.hospital_id,hospitalflow_care.current_staff(r.hospital_id),
            'TRANSPORT_STAFF',transport_permission)
        WHEN hospitalflow_equipment.managed_request(r.hospital_id,r.id)
        THEN hospitalflow_equipment.worker_eligible(r.hospital_id,hospitalflow_care.current_staff(r.hospital_id),
            r.source_department_id,CASE WHEN generic_permission='workflow.task.execute' THEN 'maintenance.task.execute'
                ELSE 'maintenance.task.accept' END)
        ELSE hospitalflow_iam.has_hospital_permission(r.hospital_id,generic_permission) END;
$$;


CREATE FUNCTION hospitalflow_equipment.lock_work(h uuid,request_key uuid)
RETURNS hospitalflow_equipment.maintenance_requests LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_equipment.maintenance_requests%ROWTYPE;
BEGIN
    SELECT * INTO d FROM hospitalflow_equipment.maintenance_requests WHERE hospital_id=h AND request_id=request_key;
    PERFORM hospitalflow_equipment.authorize(d.request_id IS NOT NULL);
    PERFORM hospitalflow_equipment.lock_asset(h,d.asset_id);
    PERFORM hospitalflow_workflow.lock_request(h,d.request_id);
    SELECT * INTO STRICT d FROM hospitalflow_equipment.maintenance_requests WHERE hospital_id=h AND request_id=request_key FOR UPDATE;
    RETURN d;
END;
$$;

CREATE FUNCTION hospitalflow_equipment.work_manager(d hospitalflow_equipment.maintenance_requests,permission_code text)
RETURNS uuid LANGUAGE sql SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_equipment.actor(d.hospital_id,d.department_id,ARRAY['HOSPITAL_ADMIN','DEPARTMENT_ADMIN'],permission_code);
$$;

CREATE FUNCTION hospitalflow_equipment.work_task(d hospitalflow_equipment.maintenance_requests)
RETURNS hospitalflow_workflow.tasks LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT t FROM hospitalflow_workflow.tasks t WHERE t.hospital_id=d.hospital_id AND t.id=d.task_id;
$$;

CREATE FUNCTION hospitalflow_equipment.assigned_actor(d hospitalflow_equipment.maintenance_requests,permission_code text)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE by_staff uuid := hospitalflow_equipment.actor(d.hospital_id,d.department_id,ARRAY['MAINTENANCE_STAFF'],permission_code);
BEGIN
    PERFORM hospitalflow_equipment.authorize(EXISTS (
        SELECT 1 FROM hospitalflow_workflow.task_assignments a WHERE a.hospital_id=d.hospital_id AND a.task_id=d.task_id
            AND a.staff_id=by_staff AND ((a.status='ACCEPTED' AND a.ended_at IS NULL) OR (d.closed_at IS NOT NULL AND a.status='FINISHED'))
    ));
    RETURN by_staff;
END;
$$;

CREATE FUNCTION hospitalflow_equipment.open_work(
    a hospitalflow_equipment.assets,department_key uuid,kind_value hospitalflow_equipment.work_kind,defect_key uuid
) RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE request_key uuid;
    task_key uuid;
BEGIN
    PERFORM hospitalflow_equipment.require_state(a.lifecycle='ACTIVE'
        AND (a.steward_department_id IS NULL OR a.steward_department_id=department_key),
        'Maintenance requires active equipment in its authorized departmental context.');
    PERFORM hospitalflow_equipment.lock_department(a.hospital_id,department_key);
    PERFORM hospitalflow_equipment.lock_category(a);
    PERFORM hospitalflow_equipment.require_state(defect_key IS NULL OR EXISTS (
        SELECT 1 FROM hospitalflow_equipment.defects b WHERE b.hospital_id=a.hospital_id AND b.asset_id=a.id
            AND b.id=defect_key AND b.resolved_at IS NULL),'Corrective work requires an unresolved defect on this asset.');
    INSERT INTO hospitalflow_workflow.service_requests(hospital_id,category_id,originator_membership_id,source_department_id)
    SELECT a.hospital_id,c.id,hospitalflow_workflow.member(a.hospital_id),department_key
    FROM hospitalflow_workflow.request_categories c WHERE c.code='EQUIPMENT_MAINTENANCE' RETURNING id INTO request_key;
    INSERT INTO hospitalflow_workflow.tasks(hospital_id,request_id,code,department_id,requires_verification)
    VALUES(a.hospital_id,request_key,'EQUIPMENT_WORK',department_key,true) RETURNING id INTO task_key;
    INSERT INTO hospitalflow_equipment.maintenance_requests(request_id,hospital_id,asset_id,task_id,department_id,defect_id,kind)
    VALUES(request_key,a.hospital_id,a.id,task_key,department_key,defect_key,kind_value);
    UPDATE hospitalflow_equipment.assets SET version=version+1 WHERE id=a.id;
    PERFORM hospitalflow_equipment.event(a.hospital_id,request_key,request_key,'request.created',
        jsonb_strip_nulls(jsonb_build_object('assetId',a.id,'defectId',defect_key,'kind',kind_value)));
    RETURN request_key;
END;
$$;

CREATE FUNCTION hospitalflow_equipment.create_maintenance(
    h uuid,asset_key uuid,department_key uuid,kind_value hospitalflow_equipment.work_kind,defect_key uuid,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE a hospitalflow_equipment.assets := hospitalflow_equipment.lock_asset(h,asset_key);
    result uuid;
BEGIN
    PERFORM hospitalflow_equipment.actor(h,department_key,ARRAY['HOSPITAL_ADMIN','DEPARTMENT_ADMIN'],'maintenance.request.create');
    result := hospitalflow_workflow.claim(h,'maintenance_create',retry_key,jsonb_build_array(asset_key,department_key,kind_value,defect_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_equipment.require_version(a.version,expected);
    result := hospitalflow_equipment.open_work(a,department_key,kind_value,defect_key);
    RETURN hospitalflow_workflow.retain_result(h,'maintenance_create',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_equipment.assign_task(
    h uuid,request_key uuid,staff_key uuid,replace_active boolean,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_equipment.maintenance_requests := hospitalflow_equipment.lock_work(h,request_key);
    by_staff uuid := hospitalflow_equipment.work_manager(d,'maintenance.task.assign');
    t hospitalflow_workflow.tasks := hospitalflow_equipment.work_task(d);
    result uuid;
BEGIN
    PERFORM hospitalflow_equipment.authorize(staff_key IS DISTINCT FROM by_staff);
    PERFORM hospitalflow_equipment.require_state(hospitalflow_equipment.worker_eligible(h,staff_key,d.department_id,'maintenance.task.execute'),
        'An eligible local maintenance worker is required.');
    PERFORM hospitalflow_emergency.lock_role(h,staff_key,ARRAY['MAINTENANCE_STAFF'],'maintenance.task.execute');
    PERFORM hospitalflow_cleaning.lock_staff_department(h,staff_key,d.department_id);
    result := hospitalflow_workflow.claim(h,'maintenance_assign',retry_key,jsonb_build_array(request_key,staff_key,replace_active,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_equipment.require_version(d.version,expected);
    PERFORM hospitalflow_equipment.require_state(t.status IN ('PENDING','ASSIGNED','ACCEPTED'),'Assignment changes must precede equipment work.');
    result := hospitalflow_workflow.assign_task_internal(h,t.id,staff_key,replace_active,t.version,gen_random_uuid());
    UPDATE hospitalflow_equipment.maintenance_requests SET version=version+1 WHERE request_id=d.request_id;
    PERFORM hospitalflow_equipment.event(h,d.request_id,result,'task.assigned');
    RETURN hospitalflow_workflow.retain_result(h,'maintenance_assign',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_equipment.respond_assignment(
    h uuid,request_key uuid,assignment_key uuid,accept_offer boolean,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_equipment.maintenance_requests := hospitalflow_equipment.lock_work(h,request_key);
    by_staff uuid := hospitalflow_equipment.actor(h,d.department_id,ARRAY['MAINTENANCE_STAFF'],'maintenance.task.accept');
    t hospitalflow_workflow.tasks := hospitalflow_equipment.work_task(d);
    result uuid;
BEGIN
    PERFORM hospitalflow_equipment.authorize(EXISTS (
        SELECT 1 FROM hospitalflow_workflow.task_assignments a WHERE a.hospital_id=h AND a.task_id=t.id
            AND a.id=assignment_key AND a.staff_id=by_staff AND a.status<>'REVOKED'
    ));
    result := hospitalflow_workflow.claim(h,'maintenance_respond',retry_key,jsonb_build_array(request_key,assignment_key,accept_offer,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_equipment.require_version(d.version,expected);
    result := hospitalflow_workflow.respond_assignment_internal(h,assignment_key,accept_offer,t.version,gen_random_uuid());
    UPDATE hospitalflow_equipment.maintenance_requests SET version=version+1 WHERE request_id=d.request_id;
    PERFORM hospitalflow_equipment.event(h,d.request_id,result,CASE WHEN accept_offer THEN 'task.accepted' ELSE 'task.declined' END);
    RETURN hospitalflow_workflow.retain_result(h,'maintenance_respond',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_equipment.set_priority(
    h uuid,request_key uuid,priority_value hospitalflow_workflow.priority,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_equipment.maintenance_requests := hospitalflow_equipment.lock_work(h,request_key);
    t hospitalflow_workflow.tasks := hospitalflow_equipment.work_task(d);
    r hospitalflow_workflow.service_requests%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_equipment.work_manager(d,'maintenance.priority.manage');
    result := hospitalflow_workflow.claim(h,'maintenance_priority',retry_key,jsonb_build_array(request_key,priority_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_equipment.require_version(d.version,expected);
    SELECT * INTO STRICT r FROM hospitalflow_workflow.service_requests WHERE hospital_id=h AND id=d.request_id;
    PERFORM hospitalflow_workflow.set_priority_internal(h,r.id,NULL,priority_value,r.version,gen_random_uuid());
    PERFORM hospitalflow_workflow.set_priority_internal(h,r.id,t.id,priority_value,t.version,gen_random_uuid());
    UPDATE hospitalflow_equipment.maintenance_requests SET version=version+1 WHERE request_id=d.request_id;
    PERFORM hospitalflow_equipment.event(h,d.request_id,d.request_id,'priority.changed',jsonb_build_object('priority',priority_value));
    RETURN hospitalflow_workflow.retain_result(h,'maintenance_priority',retry_key,d.request_id);
END;
$$;

CREATE FUNCTION hospitalflow_equipment.start_maintenance(h uuid,request_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_equipment.maintenance_requests := hospitalflow_equipment.lock_work(h,request_key);
    by_staff uuid := hospitalflow_equipment.assigned_actor(d,'maintenance.task.execute');
    t hospitalflow_workflow.tasks := hospitalflow_equipment.work_task(d);
    a hospitalflow_equipment.assets := hospitalflow_equipment.lock_asset(h,d.asset_id);
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'maintenance_start',retry_key,jsonb_build_array(request_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_equipment.require_version(d.version,expected);
    PERFORM hospitalflow_equipment.require_state(t.status='ACCEPTED'
        AND a.condition IN ('UNKNOWN','DEFECT_REPORTED','OUT_OF_SERVICE','VERIFIED'),
        'Accepted maintenance requires an existing technical restriction.');
    result := hospitalflow_equipment.acquire(a,'MAINTENANCE',d.request_id,by_staff,gen_random_uuid(),clock_timestamp(),true);
    PERFORM hospitalflow_workflow.advance_task_internal(h,t.id,'START',t.version,gen_random_uuid());
    UPDATE hospitalflow_equipment.assets SET condition='UNDER_MAINTENANCE',safety_generation=safety_generation+1,version=version+1 WHERE id=a.id;
    UPDATE hospitalflow_equipment.maintenance_requests SET version=version+1 WHERE request_id=d.request_id;
    PERFORM hospitalflow_equipment.event(h,d.request_id,result,'work.started');
    RETURN hospitalflow_workflow.retain_result(h,'maintenance_start',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_equipment.require_work_slot(d hospitalflow_equipment.maintenance_requests)
RETURNS hospitalflow_equipment.reservations LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_equipment.reservations := hospitalflow_equipment.active_reservation(d.hospital_id,d.asset_id);
BEGIN
    PERFORM hospitalflow_equipment.require_state(r.id IS NOT NULL AND r.purpose='MAINTENANCE' AND r.request_id=d.request_id
        AND r.started_at IS NOT NULL,'The active maintenance reservation is required.');
    RETURN r;
END;
$$;

CREATE FUNCTION hospitalflow_equipment.record_work(
    h uuid,request_key uuid,description_value text,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_equipment.maintenance_requests := hospitalflow_equipment.lock_work(h,request_key);
    by_staff uuid := hospitalflow_equipment.assigned_actor(d,'maintenance.work.record');
    t hospitalflow_workflow.tasks := hospitalflow_equipment.work_task(d);
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'maintenance_record',retry_key,jsonb_build_array(request_key,description_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_equipment.require_version(d.version,expected);
    PERFORM hospitalflow_equipment.require_state(t.status='IN_PROGRESS','Technical work requires an in-progress task.');
    PERFORM hospitalflow_equipment.require_work_slot(d);
    INSERT INTO hospitalflow_equipment.work_records(hospital_id,asset_id,request_id,attempt,recorded_by_staff_id,description)
    VALUES(h,d.asset_id,d.request_id,d.attempt,by_staff,description_value) RETURNING id INTO result;
    UPDATE hospitalflow_equipment.maintenance_requests SET version=version+1 WHERE request_id=d.request_id;
    PERFORM hospitalflow_equipment.event(h,d.request_id,result,'work.recorded',jsonb_build_object('attempt',d.attempt));
    RETURN hospitalflow_workflow.retain_result(h,'maintenance_record',retry_key,result);
END;
$$;


CREATE FUNCTION hospitalflow_equipment.publish_checklist(
    h uuid,category_key uuid,items jsonb,expected_revision integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE by_staff uuid := hospitalflow_equipment.actor(h,NULL,ARRAY['HOSPITAL_ADMIN'],'equipment.catalog.manage');
    prior integer;
    result uuid;
BEGIN
    PERFORM 1 FROM hospitalflow_equipment.categories WHERE hospital_id=h AND id=category_key AND active FOR UPDATE;
    PERFORM hospitalflow_equipment.authorize(FOUND);
    result := hospitalflow_workflow.claim(h,'equipment_checklist',retry_key,jsonb_build_array(category_key,items,expected_revision));
    IF result IS NOT NULL THEN RETURN result; END IF;
    SELECT COALESCE(max(revision),0) INTO prior FROM hospitalflow_equipment.inspection_revisions
    WHERE hospital_id=h AND category_id=category_key;
    PERFORM hospitalflow_equipment.require_version(prior,expected_revision);
    PERFORM hospitalflow_equipment.require_state(jsonb_typeof(items)='array','Checklist items must be an array.');
    PERFORM hospitalflow_equipment.require_state(jsonb_array_length(items) BETWEEN 1 AND 64 AND NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(items) AS i(item)
        WHERE jsonb_typeof(item) IS DISTINCT FROM 'object' OR jsonb_typeof(item->'code') IS DISTINCT FROM 'string'
            OR jsonb_typeof(item->'label') IS DISTINCT FROM 'string'
            OR jsonb_typeof(item->'mandatory') IS DISTINCT FROM 'boolean'
            OR item-ARRAY['code','label','mandatory']<>'{}'::jsonb
    ) AND EXISTS (SELECT 1 FROM jsonb_array_elements(items) AS i(item) WHERE item->'mandatory'='true'::jsonb),
        'A checklist needs structured items and at least one mandatory item.');
    INSERT INTO hospitalflow_equipment.inspection_revisions(hospital_id,category_id,revision,published_by_staff_id)
    VALUES(h,category_key,prior+1,by_staff) RETURNING id INTO result;
    INSERT INTO hospitalflow_equipment.inspection_items(hospital_id,revision_id,code,label,mandatory)
    SELECT h,result,item->>'code',item->>'label',(item->>'mandatory')::boolean FROM jsonb_array_elements(items) AS i(item);
    UPDATE hospitalflow_equipment.categories SET version=version+1 WHERE id=category_key;
    PERFORM hospitalflow_equipment.event(h,NULL,result,'checklist.published',jsonb_build_object('categoryId',category_key,'revision',prior+1));
    RETURN hospitalflow_workflow.retain_result(h,'equipment_checklist',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_equipment.record_inspection(
    h uuid,asset_key uuid,reservation_key uuid,revision_key uuid,results jsonb,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE a hospitalflow_equipment.assets := hospitalflow_equipment.lock_asset(h,asset_key);
    r hospitalflow_equipment.reservations%ROWTYPE;
    d hospitalflow_equipment.maintenance_requests%ROWTYPE;
    by_staff uuid;
    pass boolean;
    result uuid;
BEGIN
    SELECT * INTO r FROM hospitalflow_equipment.reservations
    WHERE hospital_id=h AND asset_id=a.id AND id=reservation_key AND purpose IN ('INSPECTION','MAINTENANCE');
    PERFORM hospitalflow_equipment.authorize(r.id IS NOT NULL);
    IF r.purpose='MAINTENANCE' THEN
        d := hospitalflow_equipment.lock_work(h,r.request_id);
        by_staff := hospitalflow_equipment.assigned_actor(d,'equipment.inspection.record');
    ELSE
        by_staff := hospitalflow_equipment.actor(h,a.steward_department_id,ARRAY['MAINTENANCE_STAFF'],'equipment.inspection.record');
    END IF;
    PERFORM hospitalflow_equipment.authorize(by_staff=r.reserved_by_staff_id);
    result := hospitalflow_workflow.claim(h,'equipment_inspect',retry_key,jsonb_build_array(asset_key,reservation_key,revision_key,results,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_equipment.require_version(a.version,expected);
    PERFORM hospitalflow_equipment.require_state(a.lifecycle='ACTIVE' AND r.released_at IS NULL AND
        (r.purpose='INSPECTION' OR (hospitalflow_equipment.work_task(d)).status='IN_PROGRESS'),
        'Inspection requires exclusive active equipment custody.');
    PERFORM hospitalflow_equipment.lock_category(a);
    PERFORM hospitalflow_equipment.require_state(revision_key=hospitalflow_equipment.latest_revision(h,a.category_id),
        'Inspection requires the latest applicable checklist.');
    PERFORM hospitalflow_equipment.require_state(jsonb_typeof(results)='object','Inspection results must be a keyed object.');
    PERFORM hospitalflow_equipment.require_state(NOT EXISTS (
        SELECT 1 FROM jsonb_each(results) AS entry(code,outcome)
        WHERE jsonb_typeof(entry.outcome) IS DISTINCT FROM 'string'
            OR entry.outcome#>>'{}' NOT IN ('PASS','FAILED','NOT_TESTED','NOT_APPLICABLE')
            OR NOT EXISTS (SELECT 1 FROM hospitalflow_equipment.inspection_items i
                WHERE i.hospital_id=h AND i.revision_id=revision_key AND i.code=entry.code)
    ),'Inspection results must use known items and controlled outcomes.');
    pass := NOT EXISTS (
        SELECT 1 FROM hospitalflow_equipment.inspection_items i WHERE i.hospital_id=h AND i.revision_id=revision_key
            AND i.mandatory AND results->>i.code IS DISTINCT FROM 'PASS'
    );
    INSERT INTO hospitalflow_equipment.inspections(hospital_id,asset_id,category_id,reservation_id,revision_id,inspector_staff_id,
        safety_generation,asset_version,passed)
    VALUES(h,a.id,a.category_id,r.id,revision_key,by_staff,a.safety_generation,a.version+1,pass) RETURNING id INTO result;
    INSERT INTO hospitalflow_equipment.inspection_results(hospital_id,inspection_id,revision_id,item_id,outcome)
    SELECT h,result,revision_key,i.id,COALESCE(results->>i.code,'NOT_TESTED')::hospitalflow_equipment.check_outcome
    FROM hospitalflow_equipment.inspection_items i WHERE i.hospital_id=h AND i.revision_id=revision_key;
    IF pass THEN
        UPDATE hospitalflow_equipment.assets SET version=version+1 WHERE id=a.id;
    ELSE
        PERFORM hospitalflow_equipment.record_restriction(a,'OUT_OF_SERVICE',result,'INSPECTION_FAILED');
    END IF;
    IF d.request_id IS NOT NULL THEN
        UPDATE hospitalflow_equipment.maintenance_requests SET version=version+1 WHERE request_id=d.request_id;
    END IF;
    PERFORM hospitalflow_equipment.event(h,d.request_id,result,'inspection.recorded',jsonb_build_object('assetId',a.id,'passed',pass));
    RETURN hospitalflow_workflow.retain_result(h,'equipment_inspect',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_equipment.submit_maintenance(
    h uuid,request_key uuid,inspection_key uuid,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_equipment.maintenance_requests := hospitalflow_equipment.lock_work(h,request_key);
    by_staff uuid := hospitalflow_equipment.assigned_actor(d,'maintenance.task.submit');
    t hospitalflow_workflow.tasks := hospitalflow_equipment.work_task(d);
    a hospitalflow_equipment.assets := hospitalflow_equipment.lock_asset(h,d.asset_id);
    r hospitalflow_equipment.reservations%ROWTYPE;
    inspection hospitalflow_equipment.inspections%ROWTYPE;
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'maintenance_submit',retry_key,jsonb_build_array(request_key,inspection_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_equipment.require_version(d.version,expected);
    PERFORM hospitalflow_equipment.require_state(t.status='IN_PROGRESS' AND a.condition='UNDER_MAINTENANCE',
        'Submission requires equipment work in progress.');
    r := hospitalflow_equipment.require_work_slot(d);
    PERFORM hospitalflow_equipment.lock_category(a);
    SELECT * INTO inspection FROM hospitalflow_equipment.inspections
    WHERE hospital_id=h AND asset_id=a.id AND reservation_id=r.id ORDER BY asset_version DESC LIMIT 1;
    PERFORM hospitalflow_equipment.require_state(inspection.id=inspection_key
        AND inspection.inspector_staff_id=by_staff AND inspection.revision_id=hospitalflow_equipment.latest_revision(h,a.category_id)
        AND inspection.safety_generation=CASE WHEN inspection.passed THEN a.safety_generation ELSE a.safety_generation-1 END
        AND EXISTS (SELECT 1 FROM hospitalflow_equipment.work_records w WHERE w.hospital_id=h AND w.request_id=d.request_id
            AND w.attempt=d.attempt AND w.recorded_by_staff_id=by_staff),
        'Submission requires current inspection and recorded work for this attempt.');
    PERFORM hospitalflow_workflow.advance_task_internal(h,t.id,'SUBMIT',t.version,gen_random_uuid());
    SELECT id INTO STRICT result FROM hospitalflow_workflow.task_verifications
    WHERE hospital_id=h AND task_id=t.id AND status='PENDING';
    INSERT INTO hospitalflow_equipment.maintenance_submissions(verification_id,hospital_id,asset_id,request_id,task_id,inspection_id,attempt)
    VALUES(result,h,a.id,d.request_id,t.id,inspection.id,d.attempt);
    UPDATE hospitalflow_equipment.assets SET condition='PENDING_VERIFICATION',version=version+1 WHERE id=a.id;
    UPDATE hospitalflow_equipment.maintenance_requests SET version=version+1 WHERE request_id=d.request_id;
    PERFORM hospitalflow_equipment.event(h,d.request_id,result,'work.submitted',jsonb_build_object('attempt',d.attempt));
    RETURN hospitalflow_workflow.retain_result(h,'maintenance_submit',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_equipment.verify_repair(
    h uuid,request_key uuid,submission_key uuid,approve boolean,reason_value hospitalflow_equipment.rejection_reason,
    expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_equipment.maintenance_requests := hospitalflow_equipment.lock_work(h,request_key);
    by_staff uuid := hospitalflow_equipment.actor(h,d.department_id,ARRAY['MAINTENANCE_STAFF'],'maintenance.task.verify');
    a hospitalflow_equipment.assets := hospitalflow_equipment.lock_asset(h,d.asset_id);
    t hospitalflow_workflow.tasks := hospitalflow_equipment.work_task(d);
    s hospitalflow_equipment.maintenance_submissions%ROWTYPE;
    i hospitalflow_equipment.inspections%ROWTYPE;
    result uuid;
BEGIN
    SELECT * INTO s FROM hospitalflow_equipment.maintenance_submissions
    WHERE hospital_id=h AND request_id=d.request_id AND verification_id=submission_key;
    SELECT * INTO i FROM hospitalflow_equipment.inspections WHERE hospital_id=h AND id=s.inspection_id;
    PERFORM hospitalflow_equipment.authorize(s.verification_id IS NOT NULL AND i.inspector_staff_id<>by_staff);
    result := hospitalflow_workflow.claim(h,'maintenance_verify',retry_key,jsonb_build_array(request_key,submission_key,approve,reason_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_equipment.require_version(d.version,expected);
    PERFORM hospitalflow_equipment.require_state(t.status='PENDING_VERIFICATION' AND a.condition='PENDING_VERIFICATION'
        AND s.attempt=d.attempt AND approve=(reason_value IS NULL),'A pending submission and explicit verification decision are required.');
    PERFORM hospitalflow_equipment.require_work_slot(d);
    IF approve THEN
        PERFORM hospitalflow_equipment.lock_category(a);
        PERFORM hospitalflow_equipment.require_state(i.passed AND i.safety_generation=a.safety_generation
            AND i.revision_id=hospitalflow_equipment.latest_revision(h,a.category_id),
            'Current passing evidence is required to approve a repair.');
    ELSE
        UPDATE hospitalflow_equipment.maintenance_submissions SET rejection_reason=reason_value WHERE verification_id=s.verification_id;
    END IF;
    result := hospitalflow_workflow.verify_task_internal(h,t.id,approve,t.version,gen_random_uuid());
    IF approve AND d.defect_id IS NOT NULL THEN
        UPDATE hospitalflow_equipment.defects SET resolved_by_staff_id=by_staff,resolved_at=GREATEST(clock_timestamp(),reported_at)
        WHERE hospital_id=h AND asset_id=a.id AND id=d.defect_id AND resolved_at IS NULL;
        PERFORM hospitalflow_equipment.require_state(FOUND,'The associated defect must have a traceable resolution.');
        PERFORM hospitalflow_equipment.event(h,d.request_id,d.defect_id,'defect.resolved');
    END IF;
    UPDATE hospitalflow_equipment.assets SET
        condition=CASE WHEN approve THEN 'VERIFIED'::hospitalflow_equipment.technical_condition ELSE 'UNDER_MAINTENANCE' END,
        safety_generation=safety_generation+CASE WHEN approve THEN 0 ELSE 1 END,version=version+1 WHERE id=a.id;
    UPDATE hospitalflow_equipment.maintenance_requests SET
        attempt=attempt+CASE WHEN approve THEN 0 ELSE 1 END,version=version+1 WHERE request_id=d.request_id;
    PERFORM hospitalflow_equipment.event(h,d.request_id,result,CASE WHEN approve THEN 'repair.verified' ELSE 'repair.rejected' END,
        jsonb_strip_nulls(jsonb_build_object('attempt',d.attempt,'reason',reason_value)));
    IF NOT approve THEN
        PERFORM hospitalflow_equipment.event(h,d.request_id,d.request_id,'work.corrective_created',jsonb_build_object('attempt',d.attempt+1));
    END IF;
    RETURN hospitalflow_workflow.retain_result(h,'maintenance_verify',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_equipment.finish_maintenance(
    h uuid,request_key uuid,cancel_work boolean,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_equipment.maintenance_requests := hospitalflow_equipment.lock_work(h,request_key);
    by_staff uuid := hospitalflow_equipment.work_manager(d,'maintenance.request.close');
    t hospitalflow_workflow.tasks := hospitalflow_equipment.work_task(d);
    a hospitalflow_equipment.assets := hospitalflow_equipment.lock_asset(h,d.asset_id);
    r hospitalflow_workflow.service_requests%ROWTYPE;
    x hospitalflow_equipment.reservations%ROWTYPE;
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'maintenance_finish',retry_key,jsonb_build_array(request_key,cancel_work,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_equipment.require_version(d.version,expected);
    PERFORM hospitalflow_equipment.require_state(cancel_work IS NOT NULL,'An explicit closure action is required.');
    SELECT * INTO STRICT r FROM hospitalflow_workflow.service_requests WHERE hospital_id=h AND id=d.request_id;
    IF cancel_work THEN
        PERFORM hospitalflow_equipment.require_state(t.status IN ('PENDING','ASSIGNED','ACCEPTED'),
            'Work with active technical responsibility cannot be routinely cancelled.');
        PERFORM hospitalflow_workflow.advance_task_internal(h,t.id,'CANCEL',t.version,gen_random_uuid());
        UPDATE hospitalflow_equipment.assets SET version=version+1 WHERE id=a.id;
    ELSE
        PERFORM hospitalflow_equipment.require_state(t.status='VERIFIED','Independent positive verification is required.');
        x := hospitalflow_equipment.require_work_slot(d);
        UPDATE hospitalflow_workflow.task_assignments SET status='FINISHED',ended_at=GREATEST(clock_timestamp(),created_at)
        WHERE hospital_id=h AND task_id=t.id AND status='ACCEPTED' AND ended_at IS NULL;
        PERFORM hospitalflow_equipment.require_state(FOUND,'An accepted maintenance assignment is required.');
        UPDATE hospitalflow_workflow.tasks SET status='COMPLETED',version=version+1 WHERE id=t.id;
        PERFORM hospitalflow_equipment.release_slot(a,x.id,by_staff,'COMPLETED',GREATEST(clock_timestamp(),x.reserved_at,x.started_at));
    END IF;
    result := hospitalflow_workflow.finish_request_internal(h,d.request_id,cancel_work,r.version,gen_random_uuid());
    UPDATE hospitalflow_equipment.maintenance_requests SET closed_at=GREATEST(clock_timestamp(),created_at),version=version+1
    WHERE request_id=d.request_id;
    PERFORM hospitalflow_equipment.event(h,d.request_id,result,CASE WHEN cancel_work THEN 'request.cancelled' ELSE 'request.completed' END);
    RETURN hospitalflow_workflow.retain_result(h,'maintenance_finish',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_equipment.restore_service(
    h uuid,asset_key uuid,inspection_key uuid,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE a hospitalflow_equipment.assets := hospitalflow_equipment.lock_asset(h,asset_key);
    by_staff uuid := hospitalflow_equipment.manage_actor(a,'equipment.service.restore');
    i hospitalflow_equipment.inspections%ROWTYPE;
    x hospitalflow_equipment.reservations%ROWTYPE;
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'equipment_restore',retry_key,jsonb_build_array(asset_key,inspection_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_equipment.require_version(a.version,expected);
    PERFORM hospitalflow_equipment.require_unheld(a);
    PERFORM hospitalflow_equipment.lock_category(a);
    SELECT * INTO i FROM hospitalflow_equipment.inspections
    WHERE hospital_id=h AND asset_id=a.id ORDER BY asset_version DESC LIMIT 1;
    PERFORM hospitalflow_equipment.require_state(a.lifecycle='ACTIVE' AND i.id=inspection_key AND i.passed
        AND i.safety_generation=a.safety_generation AND i.revision_id=hospitalflow_equipment.latest_revision(h,a.category_id)
        AND NOT EXISTS (SELECT 1 FROM hospitalflow_equipment.defects b WHERE b.hospital_id=h AND b.asset_id=a.id AND b.resolved_at IS NULL),
        'Return to service requires current passing evidence and no unresolved blocking defects.');
    PERFORM hospitalflow_equipment.authorize(i.inspector_staff_id<>by_staff);
    SELECT * INTO STRICT x FROM hospitalflow_equipment.reservations
    WHERE hospital_id=h AND asset_id=a.id AND id=i.reservation_id;
    IF x.purpose='MAINTENANCE' THEN
        PERFORM hospitalflow_equipment.require_state(EXISTS (
            SELECT 1 FROM hospitalflow_equipment.maintenance_submissions s
            JOIN hospitalflow_workflow.task_verifications v ON v.hospital_id=s.hospital_id AND v.task_id=s.task_id AND v.id=s.verification_id
            JOIN hospitalflow_workflow.service_requests r ON r.hospital_id=s.hospital_id AND r.id=s.request_id
            WHERE s.hospital_id=h AND s.request_id=x.request_id AND s.inspection_id=i.id AND v.status='APPROVED' AND r.status='COMPLETED'
        ),'The applicable repair must be verified and completed.');
    END IF;
    INSERT INTO hospitalflow_equipment.service_releases(hospital_id,asset_id,inspection_id,authorized_by_staff_id,safety_generation)
    VALUES(h,a.id,i.id,by_staff,a.safety_generation) RETURNING id INTO result;
    UPDATE hospitalflow_equipment.assets SET condition='SERVICEABLE',version=version+1 WHERE id=a.id;
    PERFORM hospitalflow_equipment.event(h,NULL,result,'service.restored',jsonb_build_object('assetId',a.id,'inspectionId',i.id));
    RETURN hospitalflow_workflow.retain_result(h,'equipment_restore',retry_key,result);
END;
$$;


CREATE FUNCTION hospitalflow_equipment.configure_schedule(
    h uuid,asset_key uuid,department_key uuid,enabled boolean,starts_on date,ends_on date,interval_value integer,
    expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE a hospitalflow_equipment.assets := hospitalflow_equipment.lock_asset(h,asset_key);
    by_staff uuid := hospitalflow_equipment.actor(h,department_key,ARRAY['HOSPITAL_ADMIN','DEPARTMENT_ADMIN'],'maintenance.schedule.manage');
    s hospitalflow_equipment.preventive_schedules%ROWTYPE;
    prior_department uuid;
    zone_name text;
    result uuid;
BEGIN
    SELECT * INTO s FROM hospitalflow_equipment.preventive_schedules WHERE hospital_id=h AND asset_id=a.id FOR UPDATE;
    IF s.id IS NOT NULL THEN
        SELECT department_id INTO prior_department FROM hospitalflow_equipment.schedule_revisions
        WHERE hospital_id=h AND schedule_id=s.id AND revision=s.version;
        PERFORM hospitalflow_equipment.actor(h,prior_department,ARRAY['HOSPITAL_ADMIN','DEPARTMENT_ADMIN'],'maintenance.schedule.manage');
    END IF;
    result := hospitalflow_workflow.claim(h,'maintenance_schedule',retry_key,jsonb_build_array(asset_key,department_key,enabled,
        starts_on::text,ends_on::text,interval_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_equipment.require_version(COALESCE(s.version,0),expected);
    PERFORM hospitalflow_equipment.require_state(a.lifecycle='ACTIVE'
        AND (a.steward_department_id IS NULL OR a.steward_department_id=department_key)
        AND enabled IS NOT NULL AND interval_value>0 AND isfinite(starts_on) AND isfinite(ends_on) AND starts_on<ends_on,
        'An active asset, matching department and positive bounded calendar period are required.');
    PERFORM hospitalflow_equipment.lock_department(h,department_key);
    SELECT timezone INTO STRICT zone_name FROM hospitalflow.hospitals WHERE id=h;
    IF s.id IS NULL THEN
        INSERT INTO hospitalflow_equipment.preventive_schedules(hospital_id,asset_id)
        VALUES(h,a.id) RETURNING * INTO s;
    END IF;
    INSERT INTO hospitalflow_equipment.schedule_revisions(hospital_id,asset_id,schedule_id,revision,department_id,active,start_date,
        end_date,interval_days,time_zone,revised_by_staff_id)
    VALUES(h,a.id,s.id,s.version+1,department_key,enabled,starts_on,ends_on,interval_value,zone_name,by_staff)
    RETURNING id INTO result;
    UPDATE hospitalflow_equipment.preventive_schedules SET version=version+1 WHERE id=s.id;
    UPDATE hospitalflow_equipment.assets SET version=version+1 WHERE id=a.id;
    PERFORM hospitalflow_equipment.event(h,NULL,result,'schedule.revised',jsonb_build_object('assetId',a.id,'scheduleId',s.id,'revision',s.version+1));
    RETURN hospitalflow_workflow.retain_result(h,'maintenance_schedule',retry_key,s.id);
END;
$$;

CREATE FUNCTION hospitalflow_equipment.generate_due(
    h uuid,schedule_key uuid,due_day date,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE s hospitalflow_equipment.preventive_schedules%ROWTYPE;
    a hospitalflow_equipment.assets%ROWTYPE;
    v hospitalflow_equipment.schedule_revisions%ROWTYPE;
    result uuid;
BEGIN
    SELECT * INTO s FROM hospitalflow_equipment.preventive_schedules WHERE hospital_id=h AND id=schedule_key;
    PERFORM hospitalflow_equipment.authorize(s.id IS NOT NULL);
    a := hospitalflow_equipment.lock_asset(h,s.asset_id);
    SELECT * INTO STRICT s FROM hospitalflow_equipment.preventive_schedules WHERE hospital_id=h AND id=schedule_key FOR UPDATE;
    SELECT * INTO STRICT v FROM hospitalflow_equipment.schedule_revisions WHERE hospital_id=h AND schedule_id=s.id AND revision=s.version;
    PERFORM hospitalflow_equipment.actor(h,v.department_id,ARRAY['HOSPITAL_ADMIN','DEPARTMENT_ADMIN'],'maintenance.schedule.manage');
    result := hospitalflow_workflow.claim(h,'maintenance_generate',retry_key,jsonb_build_array(schedule_key,due_day::text,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_equipment.require_version(s.version,expected);
    SELECT request_id INTO result FROM hospitalflow_equipment.preventive_occurrences
    WHERE hospital_id=h AND schedule_id=s.id AND due_date=due_day;
    IF result IS NOT NULL THEN
        RETURN hospitalflow_workflow.retain_result(h,'maintenance_generate',retry_key,result);
    END IF;
    PERFORM hospitalflow_equipment.require_state(v.active AND isfinite(due_day)
        AND due_day>=v.start_date AND due_day<v.end_date AND due_day<=timezone(v.time_zone,statement_timestamp())::date,
        'The requested day is outside the active due interval.');
    PERFORM hospitalflow_equipment.require_state(mod(due_day-v.start_date,v.interval_days)=0,'The calendar day is not scheduled.');
    result := hospitalflow_equipment.open_work(a,v.department_id,'PREVENTIVE',NULL);
    INSERT INTO hospitalflow_equipment.preventive_occurrences(hospital_id,asset_id,schedule_id,revision_id,request_id,due_date)
    VALUES(h,a.id,s.id,v.id,result,due_day);
    PERFORM hospitalflow_equipment.event(h,result,s.id,'schedule.generated',jsonb_build_object('dueDate',due_day,'revision',v.revision));
    RETURN hospitalflow_workflow.retain_result(h,'maintenance_generate',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_equipment.can_read(h uuid,dept uuid,permission_code text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_coordination.has_staff_permission(h,hospitalflow_care.current_staff(h),'HOSPITAL_ADMIN',permission_code)
        OR (dept IS NOT NULL AND hospitalflow_appointments.in_department(h,hospitalflow_care.current_staff(h),dept)
            AND EXISTS (SELECT 1 FROM unnest(ARRAY['DEPARTMENT_ADMIN','MAINTENANCE_STAFF']) AS role_list(code)
                WHERE hospitalflow_coordination.has_staff_permission(h,hospitalflow_care.current_staff(h),role_list.code,permission_code)));
$$;

CREATE FUNCTION hospitalflow_equipment.discover(
    h uuid,category_code_value hospitalflow_equipment.category_code,only_available boolean,max_rows integer
) RETURNS TABLE(asset_id uuid,asset_code text,display_name text,category text,lifecycle text,technical_condition text,
    available boolean,reserved boolean,room_id uuid,department_id uuid,revision_id uuid,version integer,capabilities text[])
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_equipment.authorize(hospitalflow_care.current_staff(h) IS NOT NULL
        AND hospitalflow_iam.has_hospital_permission(h,'equipment.asset.read'));
    PERFORM hospitalflow_equipment.require_state(only_available IS NOT NULL AND max_rows BETWEEN 1 AND 100,'Invalid equipment filter.');
    RETURN QUERY SELECT a.id,a.asset_code::text,a.display_name::text,c.code::text,a.lifecycle::text,a.condition::text,
        hospitalflow_equipment.eligible(a) AND x.id IS NULL,x.id IS NOT NULL,l.room_id,a.steward_department_id,
        hospitalflow_equipment.latest_revision(h,c.id),a.version,ARRAY(
            SELECT g.code::text FROM hospitalflow_equipment.asset_capabilities g WHERE g.hospital_id=h AND g.asset_id=a.id ORDER BY g.code)
    FROM hospitalflow_equipment.assets a
    JOIN hospitalflow_equipment.categories c ON c.hospital_id=a.hospital_id AND c.id=a.category_id
    LEFT JOIN hospitalflow_equipment.reservations x ON x.hospital_id=a.hospital_id AND x.asset_id=a.id AND x.released_at IS NULL
    LEFT JOIN hospitalflow_equipment.asset_locations l ON l.hospital_id=a.hospital_id AND l.asset_id=a.id AND l.ended_at IS NULL
    WHERE a.hospital_id=h AND (category_code_value IS NULL OR c.code=category_code_value)
        AND hospitalflow_equipment.can_read(h,a.steward_department_id,'equipment.asset.read')
        AND (NOT only_available OR (x.id IS NULL AND hospitalflow_equipment.eligible(a)))
    ORDER BY a.asset_code LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_equipment.category_catalog(h uuid)
RETURNS TABLE(category_id uuid,code text,label text,active boolean,version integer,revision_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_equipment.authorize(hospitalflow_care.current_staff(h) IS NOT NULL
        AND hospitalflow_iam.has_hospital_permission(h,'equipment.asset.read'));
    RETURN QUERY SELECT c.id,c.code::text,c.name::text,c.active,c.version,hospitalflow_equipment.latest_revision(h,c.id)
    FROM hospitalflow_equipment.categories c WHERE c.hospital_id=h ORDER BY c.code;
END;
$$;

CREATE FUNCTION hospitalflow_equipment.checklist(h uuid,category_key uuid)
RETURNS TABLE(revision_id uuid,revision integer,item_code text,label text,mandatory boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_equipment.authorize(hospitalflow_care.current_staff(h) IS NOT NULL
        AND hospitalflow_iam.has_hospital_permission(h,'equipment.asset.read'));
    RETURN QUERY SELECT v.id,v.revision,i.code::text,i.label::text,i.mandatory
    FROM hospitalflow_equipment.inspection_revisions v
    JOIN hospitalflow_equipment.inspection_items i ON i.hospital_id=v.hospital_id AND i.revision_id=v.id
    WHERE v.hospital_id=h AND v.category_id=category_key AND v.id=hospitalflow_equipment.latest_revision(h,category_key)
    ORDER BY i.code;
END;
$$;

CREATE FUNCTION hospitalflow_equipment.maintenance_queue(h uuid,request_key uuid,max_rows integer)
RETURNS TABLE(request_id uuid,asset_id uuid,task_id uuid,task_status text,request_status text,priority text,version integer,
    attempt integer,assignment_id uuid,reservation_id uuid,inspection_id uuid,submission_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_equipment.authorize(hospitalflow_care.current_staff(h) IS NOT NULL
        AND hospitalflow_iam.has_hospital_permission(h,'maintenance.history.read'));
    PERFORM hospitalflow_equipment.require_state(max_rows BETWEEN 1 AND 100,'Invalid maintenance page size.');
    RETURN QUERY SELECT d.request_id,d.asset_id,d.task_id,t.status::text,r.status::text,r.priority::text,d.version,d.attempt,
        x.id,y.id,i.id,s.verification_id
    FROM hospitalflow_equipment.maintenance_requests d
    JOIN hospitalflow_workflow.service_requests r ON r.hospital_id=d.hospital_id AND r.id=d.request_id
    JOIN hospitalflow_workflow.tasks t ON t.hospital_id=d.hospital_id AND t.id=d.task_id
    LEFT JOIN hospitalflow_workflow.task_assignments x ON x.hospital_id=d.hospital_id AND x.task_id=d.task_id AND x.ended_at IS NULL
    LEFT JOIN hospitalflow_equipment.reservations y ON y.hospital_id=d.hospital_id AND y.request_id=d.request_id AND y.released_at IS NULL
    LEFT JOIN LATERAL (SELECT e.id FROM hospitalflow_equipment.inspections e WHERE e.hospital_id=d.hospital_id AND e.reservation_id=y.id
        ORDER BY e.asset_version DESC LIMIT 1) i ON true
    LEFT JOIN hospitalflow_equipment.maintenance_submissions s ON s.hospital_id=d.hospital_id AND s.request_id=d.request_id AND s.attempt=d.attempt
    WHERE d.hospital_id=h AND (request_key IS NULL OR d.request_id=request_key)
        AND hospitalflow_equipment.can_read(h,d.department_id,'maintenance.history.read')
    ORDER BY d.created_at DESC,d.request_id LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_equipment.history(h uuid,asset_key uuid,max_rows integer)
RETURNS TABLE(event_type text,resource_id uuid,recorded_at timestamptz,facts jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE a hospitalflow_equipment.assets%ROWTYPE;
BEGIN
    SELECT * INTO a FROM hospitalflow_equipment.assets WHERE hospital_id=h AND id=asset_key;
    PERFORM hospitalflow_equipment.authorize(a.id IS NOT NULL AND hospitalflow_equipment.can_read(h,a.steward_department_id,'maintenance.history.read'));
    PERFORM hospitalflow_equipment.require_state(max_rows BETWEEN 1 AND 100,'Invalid equipment history page size.');
    RETURN QUERY SELECT e.event_type::text,e.resource_id,e.created_at,e.details
    FROM hospitalflow_workflow.workflow_events e
    WHERE e.hospital_id=h AND (
        (e.event_type LIKE 'equipment.%' AND (e.resource_id=a.id OR e.details->>'assetId'=a.id::text))
        OR (e.event_type LIKE 'maintenance.%' AND EXISTS (SELECT 1 FROM hospitalflow_equipment.maintenance_requests d
            WHERE d.hospital_id=h AND d.asset_id=a.id AND d.request_id=e.request_id))
    ) ORDER BY e.created_at DESC,e.id DESC LIMIT max_rows;
END;
$$;


CREATE FUNCTION hospitalflow_equipment.protect_rows()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE prior jsonb;
    updated jsonb;
    allowed text[];
BEGIN
    IF TG_OP<>'UPDATE' OR TG_NARGS=0 THEN
        RAISE EXCEPTION 'Equipment history is retained.' USING ERRCODE='23514';
    END IF;
    prior := to_jsonb(OLD);
    updated := to_jsonb(NEW);
    allowed := string_to_array(TG_ARGV[0],',');
    PERFORM hospitalflow_equipment.require_state(prior-allowed=updated-allowed,'Equipment identity and evidence are immutable.');
    IF prior ? 'version' THEN
        PERFORM hospitalflow_equipment.require_state((updated->>'version')::integer=(prior->>'version')::integer+1,
            'Equipment revisions must advance once.');
    END IF;
    CASE TG_TABLE_NAME
        WHEN 'assets' THEN
            PERFORM hospitalflow_equipment.require_state(OLD.lifecycle<>'RETIRED'
                AND NEW.safety_generation BETWEEN OLD.safety_generation AND OLD.safety_generation+1,'Retired equipment and safety history are protected.');
        WHEN 'asset_locations' THEN
            PERFORM hospitalflow_equipment.require_state(OLD.ended_at IS NULL AND NEW.ended_at IS NOT NULL,'An assignment ends once.');
        WHEN 'reservations' THEN
            PERFORM hospitalflow_equipment.require_state(OLD.released_at IS NULL AND (
                (OLD.started_at IS NULL AND NEW.started_at IS NOT NULL AND NEW.released_at IS NULL)
                OR (NEW.started_at IS NOT DISTINCT FROM OLD.started_at AND NEW.released_at IS NOT NULL)
            ),'A reservation starts or releases at most once.');
        WHEN 'defects' THEN
            PERFORM hospitalflow_equipment.require_state(OLD.resolved_at IS NULL AND NEW.resolved_at IS NOT NULL,'A defect is resolved once.');
        WHEN 'maintenance_requests' THEN
            PERFORM hospitalflow_equipment.require_state(OLD.closed_at IS NULL AND NEW.attempt BETWEEN OLD.attempt AND OLD.attempt+1,
                'Completed maintenance and attempt history are protected.');
        WHEN 'maintenance_submissions' THEN
            PERFORM hospitalflow_equipment.require_state(OLD.rejection_reason IS NULL AND NEW.rejection_reason IS NOT NULL,
                'A rejection reason is recorded once.');
        ELSE NULL;
    END CASE;
    RETURN NEW;
END;
$$;

CREATE TRIGGER equipment_categories_protect BEFORE UPDATE OR DELETE ON hospitalflow_equipment.categories
FOR EACH ROW EXECUTE FUNCTION hospitalflow_equipment.protect_rows('name,active,version');
CREATE TRIGGER equipment_assets_protect BEFORE UPDATE OR DELETE ON hospitalflow_equipment.assets
FOR EACH ROW EXECUTE FUNCTION hospitalflow_equipment.protect_rows('steward_department_id,lifecycle,condition,operational_enabled,safety_generation,version,retired_at');
CREATE TRIGGER equipment_location_protect BEFORE UPDATE OR DELETE ON hospitalflow_equipment.asset_locations
FOR EACH ROW EXECUTE FUNCTION hospitalflow_equipment.protect_rows('ended_at');
CREATE TRIGGER equipment_reservation_protect BEFORE UPDATE OR DELETE ON hospitalflow_equipment.reservations
FOR EACH ROW EXECUTE FUNCTION hospitalflow_equipment.protect_rows('started_at,released_at,released_by_staff_id,end_reason');
CREATE TRIGGER equipment_defects_protect BEFORE UPDATE OR DELETE ON hospitalflow_equipment.defects
FOR EACH ROW EXECUTE FUNCTION hospitalflow_equipment.protect_rows('resolved_at,resolved_by_staff_id');
CREATE TRIGGER equipment_work_protect BEFORE UPDATE OR DELETE ON hospitalflow_equipment.maintenance_requests
FOR EACH ROW EXECUTE FUNCTION hospitalflow_equipment.protect_rows('attempt,version,closed_at');
CREATE TRIGGER equipment_submission_protect BEFORE UPDATE OR DELETE ON hospitalflow_equipment.maintenance_submissions
FOR EACH ROW EXECUTE FUNCTION hospitalflow_equipment.protect_rows('rejection_reason');
CREATE TRIGGER equipment_schedule_protect BEFORE UPDATE OR DELETE ON hospitalflow_equipment.preventive_schedules
FOR EACH ROW EXECUTE FUNCTION hospitalflow_equipment.protect_rows('version');

CREATE FUNCTION hospitalflow_equipment.guard_maintenance_task()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF hospitalflow_equipment.managed_request(NEW.hospital_id,NEW.request_id) THEN
        PERFORM hospitalflow_equipment.require_state(NEW.code='EQUIPMENT_WORK' AND NEW.required AND NEW.requires_verification
            AND EXISTS (SELECT 1 FROM hospitalflow_workflow.service_requests r WHERE r.hospital_id=NEW.hospital_id
                AND r.id=NEW.request_id AND r.source_department_id=NEW.department_id),
            'Maintenance has exactly one independently verified task in its own department.');
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER equipment_workflow_task_guard BEFORE INSERT OR UPDATE ON hospitalflow_workflow.tasks
FOR EACH ROW EXECUTE FUNCTION hospitalflow_equipment.guard_maintenance_task();

REVOKE ALL ON SCHEMA hospitalflow_equipment FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;
REVOKE ALL ON ALL TABLES IN SCHEMA hospitalflow_equipment FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hospitalflow_equipment FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;

DO $$
DECLARE relation regclass;
BEGIN
    FOR relation IN SELECT c.oid::regclass FROM pg_class c
        JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='hospitalflow_equipment' AND c.relkind='r'
    LOOP
        EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',relation);
        EXECUTE format('CREATE POLICY equipment_runtime_deny ON %s AS RESTRICTIVE TO hospitalflow_runtime USING (false) WITH CHECK (false)',relation);
        EXECUTE format('CREATE TRIGGER equipment_no_truncate BEFORE TRUNCATE ON %s FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_equipment.protect_rows()',relation);
    END LOOP;
    FOREACH relation IN ARRAY ARRAY['hospitalflow_equipment.asset_capabilities','hospitalflow_equipment.work_records',
        'hospitalflow_equipment.inspection_revisions','hospitalflow_equipment.inspection_items','hospitalflow_equipment.inspections',
        'hospitalflow_equipment.inspection_results','hospitalflow_equipment.service_releases','hospitalflow_equipment.schedule_revisions',
        'hospitalflow_equipment.preventive_occurrences']::regclass[]
    LOOP
        EXECUTE format('CREATE TRIGGER equipment_immutable BEFORE UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION hospitalflow_equipment.protect_rows()',relation);
    END LOOP;
END;
$$;

REVOKE ALL ON TYPE hospitalflow_equipment.category_code,hospitalflow_equipment.capability_code,hospitalflow_equipment.asset_lifecycle,
    hospitalflow_equipment.technical_condition,hospitalflow_equipment.reservation_purpose,hospitalflow_equipment.reservation_end,
    hospitalflow_equipment.defect_severity,hospitalflow_equipment.work_kind,hospitalflow_equipment.check_outcome,
    hospitalflow_equipment.rejection_reason,hospitalflow_equipment.restriction_reason
FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;
GRANT USAGE ON SCHEMA hospitalflow_equipment TO hospitalflow_runtime;
GRANT USAGE ON TYPE hospitalflow_equipment.category_code,hospitalflow_equipment.reservation_purpose,
    hospitalflow_equipment.defect_severity,hospitalflow_equipment.work_kind,hospitalflow_equipment.rejection_reason,
    hospitalflow_equipment.restriction_reason TO hospitalflow_runtime;

GRANT EXECUTE ON FUNCTION
    hospitalflow_equipment.configure_category(uuid,hospitalflow_equipment.category_code,text,boolean,integer,uuid),
    hospitalflow_equipment.register_asset(uuid,uuid,text,text,text,text,text,uuid,uuid),
    hospitalflow_equipment.assign_steward(uuid,uuid,uuid,integer,uuid),
    hospitalflow_equipment.relocate(uuid,uuid,uuid,uuid,uuid,uuid,uuid,integer,uuid),
    hospitalflow_equipment.set_activation(uuid,uuid,boolean,integer,uuid),
    hospitalflow_equipment.retire(uuid,uuid,integer,uuid),
    hospitalflow_equipment.reserve(uuid,uuid,hospitalflow_equipment.reservation_purpose,integer,uuid),
    hospitalflow_equipment.release(uuid,uuid,uuid,integer,uuid),
    hospitalflow_equipment.report_defect(uuid,uuid,hospitalflow_equipment.defect_severity,text,integer,uuid),
    hospitalflow_equipment.restrict_asset(uuid,uuid,hospitalflow_equipment.restriction_reason,integer,uuid),
    hospitalflow_equipment.create_maintenance(uuid,uuid,uuid,hospitalflow_equipment.work_kind,uuid,integer,uuid),
    hospitalflow_equipment.assign_task(uuid,uuid,uuid,boolean,integer,uuid),
    hospitalflow_equipment.respond_assignment(uuid,uuid,uuid,boolean,integer,uuid),
    hospitalflow_equipment.set_priority(uuid,uuid,hospitalflow_workflow.priority,integer,uuid),
    hospitalflow_equipment.start_maintenance(uuid,uuid,integer,uuid),
    hospitalflow_equipment.record_work(uuid,uuid,text,integer,uuid),
    hospitalflow_equipment.publish_checklist(uuid,uuid,jsonb,integer,uuid),
    hospitalflow_equipment.record_inspection(uuid,uuid,uuid,uuid,jsonb,integer,uuid),
    hospitalflow_equipment.submit_maintenance(uuid,uuid,uuid,integer,uuid),
    hospitalflow_equipment.verify_repair(uuid,uuid,uuid,boolean,hospitalflow_equipment.rejection_reason,integer,uuid),
    hospitalflow_equipment.finish_maintenance(uuid,uuid,boolean,integer,uuid),
    hospitalflow_equipment.restore_service(uuid,uuid,uuid,integer,uuid),
    hospitalflow_equipment.configure_schedule(uuid,uuid,uuid,boolean,date,date,integer,integer,uuid),
    hospitalflow_equipment.generate_due(uuid,uuid,date,integer,uuid),
    hospitalflow_equipment.discover(uuid,hospitalflow_equipment.category_code,boolean,integer),
    hospitalflow_equipment.category_catalog(uuid),
    hospitalflow_equipment.checklist(uuid,uuid),
    hospitalflow_equipment.maintenance_queue(uuid,uuid,integer),
    hospitalflow_equipment.history(uuid,uuid,integer)
TO hospitalflow_runtime;

WITH grants(role_code,permission_code) AS (VALUES
    ('HOSPITAL_ADMIN','equipment.catalog.manage'),
    ('HOSPITAL_ADMIN','equipment.asset.read'),
    ('HOSPITAL_ADMIN','equipment.asset.register'),
    ('HOSPITAL_ADMIN','equipment.asset.manage'),
    ('HOSPITAL_ADMIN','equipment.asset.retire'),
    ('HOSPITAL_ADMIN','equipment.location.manage'),
    ('HOSPITAL_ADMIN','equipment.reservation.manage'),
    ('HOSPITAL_ADMIN','equipment.defect.report'),
    ('HOSPITAL_ADMIN','equipment.restriction.manage'),
    ('HOSPITAL_ADMIN','equipment.service.restore'),
    ('HOSPITAL_ADMIN','maintenance.request.create'),
    ('HOSPITAL_ADMIN','maintenance.task.assign'),
    ('HOSPITAL_ADMIN','maintenance.priority.manage'),
    ('HOSPITAL_ADMIN','maintenance.request.close'),
    ('HOSPITAL_ADMIN','maintenance.schedule.manage'),
    ('HOSPITAL_ADMIN','maintenance.history.read'),
    ('DEPARTMENT_ADMIN','equipment.asset.read'),
    ('DEPARTMENT_ADMIN','equipment.asset.register'),
    ('DEPARTMENT_ADMIN','equipment.asset.manage'),
    ('DEPARTMENT_ADMIN','equipment.asset.retire'),
    ('DEPARTMENT_ADMIN','equipment.location.manage'),
    ('DEPARTMENT_ADMIN','equipment.reservation.manage'),
    ('DEPARTMENT_ADMIN','equipment.defect.report'),
    ('DEPARTMENT_ADMIN','equipment.restriction.manage'),
    ('DEPARTMENT_ADMIN','equipment.service.restore'),
    ('DEPARTMENT_ADMIN','maintenance.request.create'),
    ('DEPARTMENT_ADMIN','maintenance.task.assign'),
    ('DEPARTMENT_ADMIN','maintenance.priority.manage'),
    ('DEPARTMENT_ADMIN','maintenance.request.close'),
    ('DEPARTMENT_ADMIN','maintenance.schedule.manage'),
    ('DEPARTMENT_ADMIN','maintenance.history.read'),
    ('MAINTENANCE_STAFF','equipment.asset.read'),
    ('MAINTENANCE_STAFF','equipment.defect.report'),
    ('MAINTENANCE_STAFF','equipment.inspection.record'),
    ('MAINTENANCE_STAFF','maintenance.task.accept'),
    ('MAINTENANCE_STAFF','maintenance.task.execute'),
    ('MAINTENANCE_STAFF','maintenance.task.submit'),
    ('MAINTENANCE_STAFF','maintenance.task.verify'),
    ('MAINTENANCE_STAFF','maintenance.work.record'),
    ('MAINTENANCE_STAFF','maintenance.history.read'),
    ('TRANSPORT_COORDINATOR','equipment.defect.report'),
    ('TRANSPORT_STAFF','equipment.defect.report'),
    ('NURSE','equipment.defect.report'),
    ('HEAD_NURSE','equipment.defect.report'),
    ('DOCTOR','equipment.defect.report'),
    ('CLEANING_SUPERVISOR','equipment.defect.report')
), permissions AS (
    INSERT INTO hospitalflow_iam.permissions(code,description)
    SELECT DISTINCT permission_code,replace(permission_code,'.',' ')||' in the authorized equipment context' FROM grants
    RETURNING id,code
)
INSERT INTO hospitalflow_iam.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM grants g
JOIN hospitalflow_iam.roles r ON r.code=g.role_code AND r.scope='HOSPITAL'
JOIN permissions p ON p.code=g.permission_code;

COMMIT;
