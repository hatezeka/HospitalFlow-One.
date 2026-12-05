BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

CREATE SCHEMA hospitalflow_cleaning;

CREATE TYPE hospitalflow_cleaning.location_kind AS ENUM ('ROOM','BATHROOM','COMMON_AREA');
CREATE TYPE hospitalflow_cleaning.category_code AS ENUM (
    'ROOM_CLEANING','BATHROOM_CLEANING','COMMON_AREA_CLEANING','LINEN_REPLACEMENT','WASTE_COLLECTION'
);
CREATE TYPE hospitalflow_cleaning.request_source AS ENUM ('OPERATIONAL','PATIENT','ASSISTED','SCHEDULED');
CREATE TYPE hospitalflow_cleaning.check_outcome AS ENUM ('PASS','FAILED','NOT_APPLICABLE');
CREATE TYPE hospitalflow_cleaning.rejection_reason AS ENUM ('CHECKLIST_FAILED','WORK_INCOMPLETE','AREA_UNAVAILABLE');

ALTER TABLE hospitalflow_care.encounter_locations
    ADD CONSTRAINT encounter_locations_room_evidence_key UNIQUE (hospital_id,room_id,id);
ALTER TABLE hospitalflow_workflow.task_assignments
    ADD CONSTRAINT task_assignments_execution_key UNIQUE (hospital_id,task_id,id,staff_id);
ALTER TABLE hospitalflow_workflow.task_verifications
    ADD CONSTRAINT task_verifications_context_key UNIQUE (hospital_id,task_id,id);

CREATE TABLE hospitalflow_cleaning.locations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    room_id uuid NOT NULL,
    department_id uuid NOT NULL,
    kind hospitalflow_cleaning.location_kind NOT NULL,
    code varchar(32) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,id,department_id,room_id),
    UNIQUE (hospital_id,code),
    UNIQUE (hospital_id,room_id,kind),
    FOREIGN KEY (hospital_id,room_id) REFERENCES hospitalflow_org.rooms(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,department_id) REFERENCES hospitalflow_org.departments(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_cleaning.categories (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    code hospitalflow_cleaning.category_code NOT NULL,
    name varchar(120) NOT NULL CHECK (name<>'' AND name !~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]'),
    location_kind hospitalflow_cleaning.location_kind NOT NULL,
    active boolean NOT NULL DEFAULT true,
    version integer NOT NULL DEFAULT 0 CHECK (version>=0),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP CHECK (updated_at>=created_at),
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,code),
    CHECK (code='WASTE_COLLECTION'
           OR (code IN ('ROOM_CLEANING','LINEN_REPLACEMENT') AND location_kind='ROOM')
           OR (code='BATHROOM_CLEANING' AND location_kind='BATHROOM')
           OR (code='COMMON_AREA_CLEANING' AND location_kind='COMMON_AREA'))
);

CREATE TABLE hospitalflow_cleaning.checklist_templates (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    category_id uuid NOT NULL,
    code varchar(32) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
    name varchar(120) NOT NULL CHECK (name<>'' AND name !~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]'),
    version integer NOT NULL DEFAULT 0 CHECK (version>=0),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,category_id),
    UNIQUE (hospital_id,category_id,id),
    FOREIGN KEY (hospital_id,category_id) REFERENCES hospitalflow_cleaning.categories(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_cleaning.checklist_revisions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    category_id uuid NOT NULL,
    template_id uuid NOT NULL,
    revision integer NOT NULL CHECK (revision>0),
    published_by_staff_id uuid NOT NULL,
    published_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,category_id,id),
    UNIQUE (hospital_id,category_id,template_id,revision),
    FOREIGN KEY (hospital_id,category_id,template_id) REFERENCES hospitalflow_cleaning.checklist_templates(hospital_id,category_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,published_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_cleaning.checklist_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    revision_id uuid NOT NULL,
    code varchar(32) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
    label varchar(160) NOT NULL CHECK (label<>'' AND label !~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]'),
    position integer NOT NULL CHECK (position BETWEEN 1 AND 64),
    mandatory boolean NOT NULL,
    UNIQUE (hospital_id,revision_id,id),
    UNIQUE (hospital_id,revision_id,code),
    UNIQUE (hospital_id,revision_id,position),
    FOREIGN KEY (hospital_id,revision_id) REFERENCES hospitalflow_cleaning.checklist_revisions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_cleaning.request_details (
    request_id uuid PRIMARY KEY,
    hospital_id uuid NOT NULL,
    task_id uuid NOT NULL UNIQUE,
    category_id uuid NOT NULL,
    location_id uuid NOT NULL,
    department_id uuid NOT NULL,
    room_id uuid NOT NULL,
    revision_id uuid NOT NULL,
    source hospitalflow_cleaning.request_source NOT NULL,
    encounter_location_id uuid,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,request_id),
    UNIQUE (hospital_id,task_id,revision_id),
    FOREIGN KEY (hospital_id,request_id,task_id) REFERENCES hospitalflow_workflow.tasks(hospital_id,request_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,category_id,revision_id) REFERENCES hospitalflow_cleaning.checklist_revisions(hospital_id,category_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,location_id,department_id,room_id) REFERENCES hospitalflow_cleaning.locations(hospital_id,id,department_id,room_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,room_id,encounter_location_id) REFERENCES hospitalflow_care.encounter_locations(hospital_id,room_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((source IN ('PATIENT','ASSISTED'))=(encounter_location_id IS NOT NULL))
);

CREATE TABLE hospitalflow_cleaning.execution_attempts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    task_id uuid NOT NULL,
    revision_id uuid NOT NULL,
    assignment_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    attempt_number integer NOT NULL CHECK (attempt_number>0),
    corrects_verification_id uuid UNIQUE,
    opened_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,task_id,id),
    UNIQUE (hospital_id,id,revision_id,staff_id),
    UNIQUE (hospital_id,task_id,attempt_number),
    FOREIGN KEY (hospital_id,task_id,revision_id) REFERENCES hospitalflow_cleaning.request_details(hospital_id,task_id,revision_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,task_id,assignment_id,staff_id) REFERENCES hospitalflow_workflow.task_assignments(hospital_id,task_id,id,staff_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,task_id,corrects_verification_id) REFERENCES hospitalflow_workflow.task_verifications(hospital_id,task_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_cleaning.item_results (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    attempt_id uuid NOT NULL,
    revision_id uuid NOT NULL,
    item_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    outcome hospitalflow_cleaning.check_outcome NOT NULL,
    recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,attempt_id,item_id),
    FOREIGN KEY (hospital_id,attempt_id,revision_id,staff_id) REFERENCES hospitalflow_cleaning.execution_attempts(hospital_id,id,revision_id,staff_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,revision_id,item_id) REFERENCES hospitalflow_cleaning.checklist_items(hospital_id,revision_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_cleaning.submissions (
    verification_id uuid PRIMARY KEY,
    hospital_id uuid NOT NULL,
    task_id uuid NOT NULL,
    attempt_id uuid NOT NULL UNIQUE,
    submitted_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,task_id,verification_id),
    FOREIGN KEY (hospital_id,task_id,attempt_id) REFERENCES hospitalflow_cleaning.execution_attempts(hospital_id,task_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,task_id,verification_id) REFERENCES hospitalflow_workflow.task_verifications(hospital_id,task_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_cleaning.verification_rejections (
    verification_id uuid PRIMARY KEY,
    hospital_id uuid NOT NULL,
    task_id uuid NOT NULL,
    reason hospitalflow_cleaning.rejection_reason NOT NULL,
    recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (hospital_id,task_id,verification_id) REFERENCES hospitalflow_cleaning.submissions(hospital_id,task_id,verification_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_cleaning.schedules (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    location_id uuid NOT NULL,
    category_id uuid NOT NULL,
    version integer NOT NULL DEFAULT 0 CHECK (version>=0),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    FOREIGN KEY (hospital_id,location_id) REFERENCES hospitalflow_cleaning.locations(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,category_id) REFERENCES hospitalflow_cleaning.categories(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_cleaning.schedule_revisions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    schedule_id uuid NOT NULL,
    revision integer NOT NULL CHECK (revision>0),
    active boolean NOT NULL,
    effective_from date NOT NULL CHECK (isfinite(effective_from)),
    effective_to date NOT NULL CHECK (isfinite(effective_to) AND effective_to>=effective_from),
    local_time time(0) NOT NULL CHECK (local_time<'24:00:00'::time),
    weekday smallint CHECK (weekday BETWEEN 1 AND 7),
    time_zone varchar(64) NOT NULL,
    created_by_staff_id uuid NOT NULL,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,schedule_id,revision),
    FOREIGN KEY (hospital_id,schedule_id) REFERENCES hospitalflow_cleaning.schedules(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,created_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_cleaning.schedule_occurrences (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    schedule_id uuid NOT NULL,
    schedule_revision integer NOT NULL,
    request_id uuid NOT NULL UNIQUE,
    local_date date NOT NULL CHECK (isfinite(local_date)),
    due_at timestamptz(3) NOT NULL CHECK (isfinite(due_at)),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,schedule_id,local_date),
    FOREIGN KEY (hospital_id,schedule_id,schedule_revision) REFERENCES hospitalflow_cleaning.schedule_revisions(hospital_id,schedule_id,revision) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,request_id) REFERENCES hospitalflow_cleaning.request_details(hospital_id,request_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE INDEX cleaning_requests_department_idx ON hospitalflow_cleaning.request_details(hospital_id,department_id,created_at);
CREATE INDEX cleaning_requests_encounter_idx ON hospitalflow_cleaning.request_details(hospital_id,encounter_location_id);
CREATE INDEX cleaning_attempts_assignment_idx ON hospitalflow_cleaning.execution_attempts(hospital_id,assignment_id,attempt_number);


-- Keep existing generic CLEANING requests and their public contract available to existing callers.
INSERT INTO hospitalflow_workflow.request_categories(code,name,context_kind,requires_verification)
VALUES ('HYGIENE_CLEANING','Cleaning and hygiene','OPERATIONAL',true);

ALTER TABLE hospitalflow_workflow.workflow_events DROP CONSTRAINT workflow_events_domain_source_check;
ALTER TABLE hospitalflow_workflow.workflow_events ADD CONSTRAINT workflow_events_domain_source_check
    CHECK ((request_id IS NULL) = (event_type LIKE 'appointment.%' OR event_type LIKE 'ambulance.%'
        OR event_type LIKE 'emergency.%' OR event_type LIKE 'cleaning.config.%'));

CREATE FUNCTION hospitalflow_cleaning.authorize(allowed boolean)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF allowed IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'Cleaning operation denied.' USING ERRCODE='42501';
    END IF;
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.require_state(allowed boolean, message text)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF allowed IS DISTINCT FROM true THEN RAISE EXCEPTION '%',message USING ERRCODE='23514'; END IF;
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.verify_version(actual integer, expected integer)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF actual IS DISTINCT FROM expected OR expected IS NULL THEN
        RAISE EXCEPTION 'Cleaning version conflict.' USING ERRCODE='40001';
    END IF;
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.managed_request(h uuid, request_key uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (
        SELECT 1 FROM hospitalflow_workflow.service_requests r
        JOIN hospitalflow_workflow.request_categories c ON c.id=r.category_id
        WHERE r.hospital_id=h AND r.id=request_key AND c.code='HYGIENE_CLEANING'
    );
$$;

CREATE FUNCTION hospitalflow_cleaning.require_generic_request(h uuid, request_key uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_cleaning.authorize(NOT hospitalflow_cleaning.managed_request(h,request_key));
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.require_generic_task(h uuid, task_key uuid)
RETURNS void LANGUAGE sql SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_cleaning.require_generic_request(h,
        (SELECT t.request_id FROM hospitalflow_workflow.tasks t WHERE t.hospital_id=h AND t.id=task_key));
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
        AND hospitalflow_iam.has_hospital_permission(h, 'workflow.task.read.assigned')
        AND (hospitalflow_workflow.can_manage(r, 'workflow.task.assign') OR hospitalflow_workflow.assigned_actor(r, t)));
$$;

CREATE OR REPLACE FUNCTION hospitalflow_workflow.read_request(h uuid, request_key uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (
        SELECT 1 FROM hospitalflow_workflow.service_requests r
        WHERE r.hospital_id = h AND r.id = request_key
          AND NOT hospitalflow_cleaning.managed_request(h,r.id)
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

-- The old state machine is shared. Its unchecked entry points are available only to the migration owner.
ALTER FUNCTION hospitalflow_workflow.create_task(uuid,uuid,text,uuid,boolean,boolean,integer,uuid) RENAME TO create_task_internal;
REVOKE ALL ON FUNCTION hospitalflow_workflow.create_task_internal(uuid,uuid,text,uuid,boolean,boolean,integer,uuid)
FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;

CREATE FUNCTION hospitalflow_workflow.create_task(
    h uuid, request_key uuid, task_code text, department_key uuid, is_required boolean, verification boolean, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_cleaning.require_generic_request(h,request_key);
    RETURN hospitalflow_workflow.create_task_internal(h,request_key,task_code,department_key,is_required,verification,expected,retry_key);
END;
$$;
REVOKE ALL ON FUNCTION hospitalflow_workflow.create_task(uuid,uuid,text,uuid,boolean,boolean,integer,uuid)
FROM PUBLIC,hospitalflow_identity_sync,anon,authenticated;
GRANT EXECUTE ON FUNCTION hospitalflow_workflow.create_task(uuid,uuid,text,uuid,boolean,boolean,integer,uuid) TO hospitalflow_runtime;

ALTER FUNCTION hospitalflow_workflow.assign_task(uuid,uuid,uuid,boolean,integer,uuid) RENAME TO assign_task_internal;
REVOKE ALL ON FUNCTION hospitalflow_workflow.assign_task_internal(uuid,uuid,uuid,boolean,integer,uuid)
FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;

CREATE FUNCTION hospitalflow_workflow.assign_task(
    h uuid, task_key uuid, staff_key uuid, replace_active boolean, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_cleaning.require_generic_task(h,task_key);
    RETURN hospitalflow_workflow.assign_task_internal(h,task_key,staff_key,replace_active,expected,retry_key);
END;
$$;
REVOKE ALL ON FUNCTION hospitalflow_workflow.assign_task(uuid,uuid,uuid,boolean,integer,uuid)
FROM PUBLIC,hospitalflow_identity_sync,anon,authenticated;
GRANT EXECUTE ON FUNCTION hospitalflow_workflow.assign_task(uuid,uuid,uuid,boolean,integer,uuid) TO hospitalflow_runtime;

ALTER FUNCTION hospitalflow_workflow.respond_assignment(uuid,uuid,boolean,integer,uuid) RENAME TO respond_assignment_internal;
REVOKE ALL ON FUNCTION hospitalflow_workflow.respond_assignment_internal(uuid,uuid,boolean,integer,uuid)
FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;

CREATE FUNCTION hospitalflow_workflow.respond_assignment(
    h uuid, assignment_key uuid, accept_offer boolean, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_cleaning.require_generic_task(h,(SELECT a.task_id FROM hospitalflow_workflow.task_assignments a WHERE a.hospital_id=h AND a.id=assignment_key));
    RETURN hospitalflow_workflow.respond_assignment_internal(h,assignment_key,accept_offer,expected,retry_key);
END;
$$;
REVOKE ALL ON FUNCTION hospitalflow_workflow.respond_assignment(uuid,uuid,boolean,integer,uuid)
FROM PUBLIC,hospitalflow_identity_sync,anon,authenticated;
GRANT EXECUTE ON FUNCTION hospitalflow_workflow.respond_assignment(uuid,uuid,boolean,integer,uuid) TO hospitalflow_runtime;

ALTER FUNCTION hospitalflow_workflow.advance_task(uuid,uuid,text,integer,uuid) RENAME TO advance_task_internal;
REVOKE ALL ON FUNCTION hospitalflow_workflow.advance_task_internal(uuid,uuid,text,integer,uuid)
FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;

CREATE FUNCTION hospitalflow_workflow.advance_task(
    h uuid, task_key uuid, action text, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_cleaning.require_generic_task(h,task_key);
    RETURN hospitalflow_workflow.advance_task_internal(h,task_key,action,expected,retry_key);
END;
$$;
REVOKE ALL ON FUNCTION hospitalflow_workflow.advance_task(uuid,uuid,text,integer,uuid)
FROM PUBLIC,hospitalflow_identity_sync,anon,authenticated;
GRANT EXECUTE ON FUNCTION hospitalflow_workflow.advance_task(uuid,uuid,text,integer,uuid) TO hospitalflow_runtime;

ALTER FUNCTION hospitalflow_workflow.verify_task(uuid,uuid,boolean,integer,uuid) RENAME TO verify_task_internal;
REVOKE ALL ON FUNCTION hospitalflow_workflow.verify_task_internal(uuid,uuid,boolean,integer,uuid)
FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;

CREATE FUNCTION hospitalflow_workflow.verify_task(
    h uuid, task_key uuid, approve boolean, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_cleaning.require_generic_task(h,task_key);
    RETURN hospitalflow_workflow.verify_task_internal(h,task_key,approve,expected,retry_key);
END;
$$;
REVOKE ALL ON FUNCTION hospitalflow_workflow.verify_task(uuid,uuid,boolean,integer,uuid)
FROM PUBLIC,hospitalflow_identity_sync,anon,authenticated;
GRANT EXECUTE ON FUNCTION hospitalflow_workflow.verify_task(uuid,uuid,boolean,integer,uuid) TO hospitalflow_runtime;

ALTER FUNCTION hospitalflow_workflow.add_dependency(uuid,uuid,uuid,hospitalflow_workflow.dependency_kind,integer,uuid) RENAME TO add_dependency_internal;
REVOKE ALL ON FUNCTION hospitalflow_workflow.add_dependency_internal(uuid,uuid,uuid,hospitalflow_workflow.dependency_kind,integer,uuid)
FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;

CREATE FUNCTION hospitalflow_workflow.add_dependency(
    h uuid, task_key uuid, predecessor_key uuid, rule hospitalflow_workflow.dependency_kind, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_cleaning.require_generic_task(h,task_key);
    RETURN hospitalflow_workflow.add_dependency_internal(h,task_key,predecessor_key,rule,expected,retry_key);
END;
$$;
REVOKE ALL ON FUNCTION hospitalflow_workflow.add_dependency(uuid,uuid,uuid,hospitalflow_workflow.dependency_kind,integer,uuid)
FROM PUBLIC,hospitalflow_identity_sync,anon,authenticated;
GRANT EXECUTE ON FUNCTION hospitalflow_workflow.add_dependency(uuid,uuid,uuid,hospitalflow_workflow.dependency_kind,integer,uuid) TO hospitalflow_runtime;

ALTER FUNCTION hospitalflow_workflow.set_priority(uuid,uuid,uuid,hospitalflow_workflow.priority,integer,uuid) RENAME TO set_priority_internal;
REVOKE ALL ON FUNCTION hospitalflow_workflow.set_priority_internal(uuid,uuid,uuid,hospitalflow_workflow.priority,integer,uuid)
FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;
CREATE FUNCTION hospitalflow_workflow.set_priority(
    h uuid, request_key uuid, task_key uuid, desired hospitalflow_workflow.priority, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_cleaning.require_generic_request(h,request_key);
    RETURN hospitalflow_workflow.set_priority_internal(h,request_key,task_key,desired,expected,retry_key);
END;
$$;
REVOKE ALL ON FUNCTION hospitalflow_workflow.set_priority(uuid,uuid,uuid,hospitalflow_workflow.priority,integer,uuid)
FROM PUBLIC,hospitalflow_identity_sync,anon,authenticated;
GRANT EXECUTE ON FUNCTION hospitalflow_workflow.set_priority(uuid,uuid,uuid,hospitalflow_workflow.priority,integer,uuid) TO hospitalflow_runtime;

ALTER FUNCTION hospitalflow_workflow.escalate_task(uuid,uuid,uuid,hospitalflow_workflow.escalation_reason,integer,uuid) RENAME TO escalate_task_internal;
REVOKE ALL ON FUNCTION hospitalflow_workflow.escalate_task_internal(uuid,uuid,uuid,hospitalflow_workflow.escalation_reason,integer,uuid)
FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;

CREATE FUNCTION hospitalflow_workflow.escalate_task(
    h uuid, task_key uuid, destination_key uuid, cause hospitalflow_workflow.escalation_reason, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_cleaning.require_generic_task(h,task_key);
    RETURN hospitalflow_workflow.escalate_task_internal(h,task_key,destination_key,cause,expected,retry_key);
END;
$$;
REVOKE ALL ON FUNCTION hospitalflow_workflow.escalate_task(uuid,uuid,uuid,hospitalflow_workflow.escalation_reason,integer,uuid)
FROM PUBLIC,hospitalflow_identity_sync,anon,authenticated;
GRANT EXECUTE ON FUNCTION hospitalflow_workflow.escalate_task(uuid,uuid,uuid,hospitalflow_workflow.escalation_reason,integer,uuid) TO hospitalflow_runtime;

ALTER FUNCTION hospitalflow_workflow.resolve_escalation(uuid,uuid,integer,uuid) RENAME TO resolve_escalation_internal;
REVOKE ALL ON FUNCTION hospitalflow_workflow.resolve_escalation_internal(uuid,uuid,integer,uuid)
FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;

CREATE FUNCTION hospitalflow_workflow.resolve_escalation(
    h uuid, escalation_key uuid, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_cleaning.require_generic_task(h,(SELECT x.task_id FROM hospitalflow_workflow.task_escalations x WHERE x.hospital_id=h AND x.id=escalation_key));
    RETURN hospitalflow_workflow.resolve_escalation_internal(h,escalation_key,expected,retry_key);
END;
$$;
REVOKE ALL ON FUNCTION hospitalflow_workflow.resolve_escalation(uuid,uuid,integer,uuid)
FROM PUBLIC,hospitalflow_identity_sync,anon,authenticated;
GRANT EXECUTE ON FUNCTION hospitalflow_workflow.resolve_escalation(uuid,uuid,integer,uuid) TO hospitalflow_runtime;

ALTER FUNCTION hospitalflow_workflow.finish_request(uuid,uuid,boolean,integer,uuid) RENAME TO finish_request_internal;
REVOKE ALL ON FUNCTION hospitalflow_workflow.finish_request_internal(uuid,uuid,boolean,integer,uuid)
FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;

CREATE FUNCTION hospitalflow_workflow.finish_request(
    h uuid, request_key uuid, cancel_request boolean, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_cleaning.require_generic_request(h,request_key);
    RETURN hospitalflow_workflow.finish_request_internal(h,request_key,cancel_request,expected,retry_key);
END;
$$;
REVOKE ALL ON FUNCTION hospitalflow_workflow.finish_request(uuid,uuid,boolean,integer,uuid)
FROM PUBLIC,hospitalflow_identity_sync,anon,authenticated;
GRANT EXECUTE ON FUNCTION hospitalflow_workflow.finish_request(uuid,uuid,boolean,integer,uuid) TO hospitalflow_runtime;


CREATE FUNCTION hospitalflow_cleaning.lock_member(h uuid, role_codes text[], permission_code text)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE member_key uuid := hospitalflow_workflow.member(h);
BEGIN
    PERFORM hospitalflow_cleaning.authorize(member_key IS NOT NULL
        AND hospitalflow_iam.has_hospital_permission(h,permission_code));
    PERFORM 1 FROM hospitalflow_iam.hospital_memberships m
    JOIN hospitalflow_iam.application_profiles p ON p.id=m.profile_id
    JOIN hospitalflow.hospitals org ON org.id=m.hospital_id
    JOIN hospitalflow_iam.membership_roles a ON a.membership_id=m.id
    JOIN hospitalflow_iam.roles r ON r.id=a.role_id
    JOIN hospitalflow_iam.role_permissions rp ON rp.role_id=r.id
    JOIN hospitalflow_iam.permissions pe ON pe.id=rp.permission_id
    WHERE m.hospital_id=h AND m.id=member_key AND m.status='ACTIVE' AND p.status='ACTIVE'
      AND org.status='ACTIVE' AND p.auth_user_id=hospitalflow_iam.auth_subject()
      AND a.revoked_at IS NULL AND r.scope='HOSPITAL' AND r.code=ANY(role_codes) AND pe.code=permission_code
    FOR SHARE OF org,m,p,a;
    PERFORM hospitalflow_cleaning.authorize(FOUND);
    RETURN member_key;
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.lock_staff_department(h uuid, staff_key uuid, dept uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM 1 FROM hospitalflow_care.staff_department_assignments a
    JOIN hospitalflow_org.departments d ON d.hospital_id=a.hospital_id AND d.id=a.department_id
    WHERE a.hospital_id=h AND a.staff_id=staff_key AND a.department_id=dept AND a.ended_at IS NULL AND d.status='ACTIVE'
        AND (a.ward_id IS NULL OR EXISTS (SELECT 1 FROM hospitalflow_org.wards w
            WHERE w.hospital_id=h AND w.department_id=dept AND w.id=a.ward_id AND w.status='ACTIVE' FOR SHARE))
    FOR SHARE OF a,d;
    PERFORM hospitalflow_cleaning.authorize(FOUND);
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.staff_actor(h uuid, dept uuid, role_codes text[], permission_code text)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE staff_key uuid;
BEGIN
    PERFORM hospitalflow_cleaning.lock_member(h,role_codes,permission_code);
    staff_key := hospitalflow_care.current_staff(h);
    PERFORM hospitalflow_cleaning.authorize(staff_key IS NOT NULL);
    PERFORM hospitalflow_care.lock_active_staff(h,staff_key);
    IF dept IS NOT NULL THEN PERFORM hospitalflow_cleaning.lock_staff_department(h,staff_key,dept); END IF;
    RETURN staff_key;
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.lock_active_location(place hospitalflow_cleaning.locations)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM 1 FROM hospitalflow_org.rooms r
    JOIN hospitalflow_org.floors f ON f.hospital_id=r.hospital_id AND f.id=r.floor_id
    JOIN hospitalflow_org.buildings b ON b.hospital_id=f.hospital_id AND b.id=f.building_id
    JOIN hospitalflow_org.room_assignments a ON a.hospital_id=r.hospital_id AND a.room_id=r.id
    JOIN hospitalflow_org.departments d ON d.hospital_id=a.hospital_id AND d.id=a.department_id
    WHERE r.hospital_id=place.hospital_id AND r.id=place.room_id AND d.id=place.department_id
        AND r.status='ACTIVE' AND f.status='ACTIVE' AND b.status='ACTIVE' AND d.status='ACTIVE'
        AND (a.ward_id IS NULL OR EXISTS (SELECT 1 FROM hospitalflow_org.wards w
            WHERE w.hospital_id=a.hospital_id AND w.department_id=a.department_id AND w.id=a.ward_id
                AND w.status='ACTIVE' FOR SHARE))
    FOR SHARE OF r,f,b,a,d;
    PERFORM hospitalflow_cleaning.require_state(FOUND,'A cleaning location requires active, matching hospital topology.');
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.event(h uuid, request_key uuid, resource uuid, kind text, facts jsonb DEFAULT '{}'::jsonb)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE event_key uuid;
BEGIN
    INSERT INTO hospitalflow_workflow.workflow_events(hospital_id,request_id,resource_id,actor_auth_user_id,event_type,details)
    VALUES(h,request_key,resource,hospitalflow_iam.auth_subject(),'cleaning.'||kind,
        facts||jsonb_build_object('transaction',pg_current_xact_id()::text)) RETURNING id INTO event_key;
    INSERT INTO hospitalflow_workflow.outbox(event_id,hospital_id,event_type,payload)
    VALUES(event_key,h,'cleaning.'||kind,jsonb_strip_nulls(jsonb_build_object('requestId',request_key,'resourceId',resource)));
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.configure_location(
    h uuid, room_key uuid, kind_value hospitalflow_cleaning.location_kind, code_value text, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE place hospitalflow_cleaning.locations%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_cleaning.staff_actor(h,NULL,ARRAY['HOSPITAL_ADMIN'],'cleaning.location.manage');
    result := hospitalflow_workflow.claim(h,'clean_location',retry_key,jsonb_build_array(room_key,kind_value,code_value));
    IF result IS NOT NULL THEN RETURN result; END IF;
    INSERT INTO hospitalflow_cleaning.locations(hospital_id,room_id,department_id,kind,code)
    SELECT a.hospital_id,a.room_id,a.department_id,kind_value,code_value
    FROM hospitalflow_org.room_assignments a WHERE a.hospital_id=h AND a.room_id=room_key RETURNING * INTO place;
    PERFORM hospitalflow_cleaning.require_state(place.id IS NOT NULL,'Room is outside the configured hospital topology.');
    PERFORM hospitalflow_cleaning.lock_active_location(place);
    PERFORM hospitalflow_cleaning.event(h,NULL,place.id,'config.location.created');
    RETURN hospitalflow_workflow.retain_result(h,'clean_location',retry_key,place.id);
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.configure_category(
    h uuid, code_value hospitalflow_cleaning.category_code, name_value text,
    kind_value hospitalflow_cleaning.location_kind, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE result uuid;
BEGIN
    PERFORM hospitalflow_cleaning.staff_actor(h,NULL,ARRAY['HOSPITAL_ADMIN'],'cleaning.category.manage');
    result := hospitalflow_workflow.claim(h,'clean_category',retry_key,jsonb_build_array(code_value,name_value,kind_value));
    IF result IS NOT NULL THEN RETURN result; END IF;
    INSERT INTO hospitalflow_cleaning.categories(hospital_id,code,name,location_kind)
    VALUES(h,code_value,name_value,kind_value) RETURNING id INTO result;
    PERFORM hospitalflow_cleaning.event(h,NULL,result,'config.category.created');
    RETURN hospitalflow_workflow.retain_result(h,'clean_category',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.set_category_active(h uuid, category_key uuid, enable boolean, expected integer, retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE c hospitalflow_cleaning.categories%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_cleaning.staff_actor(h,NULL,ARRAY['HOSPITAL_ADMIN'],'cleaning.category.manage');
    SELECT * INTO c FROM hospitalflow_cleaning.categories WHERE hospital_id=h AND id=category_key FOR UPDATE;
    PERFORM hospitalflow_cleaning.authorize(c.id IS NOT NULL);
    result := hospitalflow_workflow.claim(h,'clean_category_active',retry_key,jsonb_build_array(category_key,enable,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_cleaning.verify_version(c.version,expected);
    PERFORM hospitalflow_cleaning.require_state(enable IS NOT NULL AND enable<>c.active,'An explicit different category state is required.');
    UPDATE hospitalflow_cleaning.categories SET active=enable,version=version+1,updated_at=clock_timestamp() WHERE id=c.id;
    PERFORM hospitalflow_cleaning.event(h,NULL,c.id,'config.category.activity',jsonb_build_object('active',enable));
    RETURN hospitalflow_workflow.retain_result(h,'clean_category_active',retry_key,c.id);
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.configure_checklist(h uuid, category_key uuid, code_value text, name_value text, retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE result uuid;
BEGIN
    PERFORM hospitalflow_cleaning.staff_actor(h,NULL,ARRAY['HOSPITAL_ADMIN'],'cleaning.checklist.manage');
    PERFORM 1 FROM hospitalflow_cleaning.categories WHERE hospital_id=h AND id=category_key FOR SHARE;
    PERFORM hospitalflow_cleaning.authorize(FOUND);
    result := hospitalflow_workflow.claim(h,'clean_template',retry_key,jsonb_build_array(category_key,code_value,name_value));
    IF result IS NOT NULL THEN RETURN result; END IF;
    INSERT INTO hospitalflow_cleaning.checklist_templates(hospital_id,category_id,code,name)
    VALUES(h,category_key,code_value,name_value) RETURNING id INTO result;
    PERFORM hospitalflow_cleaning.event(h,NULL,result,'config.checklist.created');
    RETURN hospitalflow_workflow.retain_result(h,'clean_template',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.publish_checklist(h uuid, template_key uuid, items jsonb, expected integer, retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_cleaning.staff_actor(h,NULL,ARRAY['HOSPITAL_ADMIN'],'cleaning.checklist.manage');
    t hospitalflow_cleaning.checklist_templates%ROWTYPE;
    result uuid;
BEGIN
    SELECT * INTO t FROM hospitalflow_cleaning.checklist_templates WHERE hospital_id=h AND id=template_key FOR UPDATE;
    PERFORM hospitalflow_cleaning.authorize(t.id IS NOT NULL);
    result := hospitalflow_workflow.claim(h,'clean_checklist_publish',retry_key,jsonb_build_array(template_key,items,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_cleaning.verify_version(t.version,expected);
    PERFORM hospitalflow_cleaning.require_state(jsonb_typeof(items)='array','Checklist items must be an array.');
    PERFORM hospitalflow_cleaning.require_state(jsonb_array_length(items) BETWEEN 1 AND 64 AND NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(items) AS i(item)
        WHERE jsonb_typeof(item)<>'object' OR jsonb_typeof(item->'code') IS DISTINCT FROM 'string'
            OR jsonb_typeof(item->'label') IS DISTINCT FROM 'string'
            OR jsonb_typeof(item->'mandatory') IS DISTINCT FROM 'boolean'
            OR item-ARRAY['code','label','mandatory']<>'{}'::jsonb
    ),'Checklist must contain up to 64 structured items.');
    PERFORM hospitalflow_cleaning.require_state(EXISTS (
        SELECT 1 FROM jsonb_array_elements(items) AS i(item) WHERE item->'mandatory'='true'::jsonb
    ),'At least one mandatory checklist item is required.');
    UPDATE hospitalflow_cleaning.checklist_templates SET version=version+1 WHERE id=t.id;
    INSERT INTO hospitalflow_cleaning.checklist_revisions(hospital_id,category_id,template_id,revision,published_by_staff_id)
    VALUES(h,t.category_id,t.id,expected+1,actor) RETURNING id INTO result;
    INSERT INTO hospitalflow_cleaning.checklist_items(hospital_id,revision_id,code,label,position,mandatory)
    SELECT h,result,i.item->>'code',i.item->>'label',i.position,(i.item->>'mandatory')::boolean
    FROM jsonb_array_elements(items) WITH ORDINALITY AS i(item,position);
    PERFORM hospitalflow_cleaning.event(h,NULL,result,'config.checklist.published',jsonb_build_object('revision',expected+1));
    RETURN hospitalflow_workflow.retain_result(h,'clean_checklist_publish',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.encounter_evidence(
    h uuid, encounter_key uuid, place hospitalflow_cleaning.locations, source_value hospitalflow_cleaning.request_source
) RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE e hospitalflow_care.encounters%ROWTYPE;
    patient_key uuid;
    location_key uuid;
    actor uuid := hospitalflow_care.current_staff(h);
BEGIN
    SELECT * INTO e FROM hospitalflow_care.encounters WHERE hospital_id=h AND id=encounter_key AND status='ACTIVE' FOR SHARE;
    PERFORM hospitalflow_cleaning.authorize(e.id IS NOT NULL);
    IF source_value='PATIENT' THEN
        PERFORM hospitalflow_cleaning.authorize(hospitalflow_workflow.linked_patient(h,e.patient_id));
        PERFORM 1 FROM hospitalflow_care.patient_account_links l
        JOIN hospitalflow_iam.application_profiles p ON p.id=l.profile_id
        WHERE l.hospital_id=h AND l.patient_id=e.patient_id AND l.ended_at IS NULL
            AND p.auth_user_id=hospitalflow_iam.auth_subject() AND p.status='ACTIVE' FOR SHARE OF l,p;
    ELSE
        PERFORM hospitalflow_cleaning.authorize(hospitalflow_care.can_care(h,e.id,'encounter.read.assigned'));
        PERFORM 1 FROM hospitalflow_care.care_team_assignments a
        WHERE a.hospital_id=h AND a.encounter_id=e.id AND a.staff_id=actor AND a.kind='NURSE' AND a.ended_at IS NULL FOR SHARE;
    END IF;
    PERFORM hospitalflow_cleaning.authorize(FOUND);
    SELECT id INTO patient_key FROM hospitalflow_care.patients WHERE hospital_id=h AND id=e.patient_id AND status='ACTIVE'
        AND (source_value<>'PATIENT' OR identity_status='VERIFIED') FOR SHARE;
    PERFORM hospitalflow_cleaning.authorize(patient_key IS NOT NULL);
    SELECT l.id INTO location_key FROM hospitalflow_care.encounter_locations l
    WHERE l.hospital_id=h AND l.encounter_id=e.id AND l.room_id=place.room_id
        AND l.department_id=place.department_id AND l.ended_at IS NULL FOR SHARE;
    PERFORM hospitalflow_cleaning.authorize(location_key IS NOT NULL AND place.kind='ROOM');
    RETURN location_key;
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.create_work(
    h uuid, category_key uuid, place hospitalflow_cleaning.locations, origin uuid,
    source_value hospitalflow_cleaning.request_source, evidence uuid
) RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE c hospitalflow_cleaning.categories%ROWTYPE;
    template hospitalflow_cleaning.checklist_templates%ROWTYPE;
    revision_key uuid;
    request_key uuid;
    task_key uuid;
BEGIN
    SELECT * INTO c FROM hospitalflow_cleaning.categories WHERE hospital_id=h AND id=category_key AND active FOR SHARE;
    PERFORM hospitalflow_cleaning.require_state(c.id IS NOT NULL AND c.location_kind=place.kind,
        'The active cleaning category must match the configured location.');
    PERFORM hospitalflow_cleaning.require_state(source_value NOT IN ('PATIENT','ASSISTED') OR c.code='ROOM_CLEANING',
        'Encounter-linked cleaning is limited to room cleaning.');
    SELECT * INTO template FROM hospitalflow_cleaning.checklist_templates WHERE hospital_id=h AND category_id=c.id FOR SHARE;
    SELECT r.id INTO revision_key FROM hospitalflow_cleaning.checklist_revisions r
    WHERE r.hospital_id=h AND r.category_id=c.id AND r.template_id=template.id AND r.revision=template.version;
    PERFORM hospitalflow_cleaning.require_state(revision_key IS NOT NULL,'Cleaning work requires a published checklist revision.');
    PERFORM hospitalflow_cleaning.lock_active_location(place);
    INSERT INTO hospitalflow_workflow.service_requests(hospital_id,category_id,originator_membership_id,destination_department_id,room_id)
    SELECT h,catalog.id,origin,place.department_id,place.room_id FROM hospitalflow_workflow.request_categories catalog
    WHERE catalog.code='HYGIENE_CLEANING' RETURNING id INTO request_key;
    INSERT INTO hospitalflow_workflow.tasks(hospital_id,request_id,code,department_id,requires_verification)
    VALUES(h,request_key,'CLEANING_WORK',place.department_id,true) RETURNING id INTO task_key;
    INSERT INTO hospitalflow_cleaning.request_details(
        request_id,hospital_id,task_id,category_id,location_id,department_id,room_id,revision_id,source,encounter_location_id)
    VALUES(request_key,h,task_key,c.id,place.id,place.department_id,place.room_id,revision_key,source_value,evidence);
    PERFORM hospitalflow_cleaning.event(h,request_key,request_key,'request.created');
    RETURN request_key;
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.create_request(
    h uuid, category_key uuid, location_key uuid, source_value hospitalflow_cleaning.request_source, encounter_key uuid, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE origin uuid;
    evidence uuid;
    place hospitalflow_cleaning.locations%ROWTYPE;
    result uuid;
BEGIN
    SELECT * INTO place FROM hospitalflow_cleaning.locations WHERE hospital_id=h AND id=location_key;
    PERFORM hospitalflow_cleaning.authorize(place.id IS NOT NULL);
    CASE source_value
        WHEN 'PATIENT' THEN
            origin := hospitalflow_cleaning.lock_member(h,ARRAY['PATIENT'],'cleaning.request.create.self');
            evidence := hospitalflow_cleaning.encounter_evidence(h,encounter_key,place,source_value);
        WHEN 'ASSISTED' THEN
            PERFORM hospitalflow_cleaning.staff_actor(h,place.department_id,ARRAY['NURSE','HEAD_NURSE'],'cleaning.request.create.assisted');
            evidence := hospitalflow_cleaning.encounter_evidence(h,encounter_key,place,source_value);
        WHEN 'OPERATIONAL' THEN
            PERFORM hospitalflow_cleaning.staff_actor(h,place.department_id,ARRAY['NURSE','HEAD_NURSE','CLEANING_SUPERVISOR','CLEANER'],
                'cleaning.request.create.operational');
            PERFORM hospitalflow_cleaning.require_state(encounter_key IS NULL,'Operational cleaning has no encounter.');
        ELSE
            PERFORM hospitalflow_cleaning.authorize(false);
    END CASE;
    origin := hospitalflow_workflow.member(h);
    result := hospitalflow_workflow.claim(h,'clean_create_request',retry_key,jsonb_build_array(category_key,location_key,source_value,encounter_key));
    IF result IS NOT NULL THEN RETURN result; END IF;
    result := hospitalflow_cleaning.create_work(h,category_key,place,origin,source_value,evidence);
    RETURN hospitalflow_workflow.retain_result(h,'clean_create_request',retry_key,result);
END;
$$;


CREATE FUNCTION hospitalflow_cleaning.detail_for_task(h uuid, task_key uuid)
RETURNS hospitalflow_cleaning.request_details LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_cleaning.request_details%ROWTYPE;
BEGIN
    SELECT * INTO d FROM hospitalflow_cleaning.request_details WHERE hospital_id=h AND task_id=task_key;
    PERFORM hospitalflow_cleaning.authorize(d.task_id IS NOT NULL);
    RETURN d;
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.lock_task(d hospitalflow_cleaning.request_details)
RETURNS hospitalflow_workflow.tasks LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE t hospitalflow_workflow.tasks%ROWTYPE;
BEGIN
    PERFORM hospitalflow_workflow.lock_request(d.hospital_id,d.request_id);
    SELECT * INTO STRICT t FROM hospitalflow_workflow.tasks WHERE hospital_id=d.hospital_id AND id=d.task_id;
    RETURN t;
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.assignee(d hospitalflow_cleaning.request_details, actor uuid)
RETURNS hospitalflow_workflow.task_assignments LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE a hospitalflow_workflow.task_assignments%ROWTYPE;
BEGIN
    SELECT * INTO a FROM hospitalflow_workflow.task_assignments
    WHERE hospital_id=d.hospital_id AND task_id=d.task_id AND (ended_at IS NULL OR status='FINISHED')
    ORDER BY ended_at NULLS FIRST LIMIT 1;
    PERFORM hospitalflow_cleaning.authorize(a.id IS NOT NULL AND a.staff_id=actor);
    RETURN a;
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.current_attempt(h uuid, task_key uuid, assignment_key uuid)
RETURNS hospitalflow_cleaning.execution_attempts LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT e FROM hospitalflow_cleaning.execution_attempts e
    WHERE e.hospital_id=h AND e.task_id=task_key AND e.assignment_id=assignment_key
    ORDER BY e.attempt_number DESC LIMIT 1;
$$;

CREATE FUNCTION hospitalflow_cleaning.evidence_complete(
    attempt hospitalflow_cleaning.execution_attempts, must_pass boolean
) RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT attempt.id IS NOT NULL AND EXISTS (
        SELECT 1 FROM hospitalflow_cleaning.checklist_items i
        WHERE i.hospital_id=attempt.hospital_id AND i.revision_id=attempt.revision_id AND i.mandatory
    ) AND NOT EXISTS (
        SELECT 1 FROM hospitalflow_cleaning.checklist_items i
        LEFT JOIN hospitalflow_cleaning.item_results r ON r.hospital_id=i.hospital_id
            AND r.revision_id=i.revision_id AND r.item_id=i.id AND r.attempt_id=attempt.id
        WHERE i.hospital_id=attempt.hospital_id AND i.revision_id=attempt.revision_id AND i.mandatory
          AND (r.outcome IS NULL OR r.outcome='NOT_APPLICABLE' OR (must_pass AND r.outcome<>'PASS'))
    );
$$;

CREATE FUNCTION hospitalflow_cleaning.open_attempt(
    d hospitalflow_cleaning.request_details, a hospitalflow_workflow.task_assignments, rejection uuid DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE result uuid;
BEGIN
    INSERT INTO hospitalflow_cleaning.execution_attempts(
        hospital_id,task_id,revision_id,assignment_id,staff_id,attempt_number,corrects_verification_id)
    SELECT d.hospital_id,d.task_id,d.revision_id,a.id,a.staff_id,COALESCE(max(e.attempt_number),0)+1,rejection
    FROM hospitalflow_cleaning.execution_attempts e WHERE e.hospital_id=d.hospital_id AND e.task_id=d.task_id
    RETURNING id INTO result;
    RETURN result;
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.guard_request_detail()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_cleaning.require_state(EXISTS (
        SELECT 1 FROM hospitalflow_workflow.service_requests r
        JOIN hospitalflow_workflow.tasks t ON t.hospital_id=r.hospital_id AND t.request_id=r.id
        JOIN hospitalflow_cleaning.categories c ON c.hospital_id=r.hospital_id AND c.id=NEW.category_id
        JOIN hospitalflow_cleaning.locations l ON l.hospital_id=r.hospital_id AND l.id=NEW.location_id
        WHERE r.hospital_id=NEW.hospital_id AND r.id=NEW.request_id AND t.id=NEW.task_id
            AND r.room_id=NEW.room_id AND r.destination_department_id=NEW.department_id
            AND t.department_id=NEW.department_id AND t.required AND t.requires_verification AND t.status='PENDING'
            AND c.location_kind=l.kind AND hospitalflow_cleaning.managed_request(r.hospital_id,r.id)
            AND (NEW.encounter_location_id IS NULL OR (c.code='ROOM_CLEANING' AND EXISTS (
                SELECT 1 FROM hospitalflow_care.encounter_locations el
                WHERE el.hospital_id=r.hospital_id AND el.id=NEW.encounter_location_id AND el.department_id=NEW.department_id
                    AND el.room_id=NEW.room_id AND el.ended_at IS NULL
            )))
    ),'Cleaning detail must match the workflow task, local category and physical evidence.');
    RETURN NEW;
END;
$$;

CREATE TRIGGER cleaning_request_context BEFORE INSERT ON hospitalflow_cleaning.request_details
FOR EACH ROW EXECUTE FUNCTION hospitalflow_cleaning.guard_request_detail();

CREATE FUNCTION hospitalflow_cleaning.guard_task_progress()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_cleaning.request_details%ROWTYPE;
    a hospitalflow_workflow.task_assignments%ROWTYPE;
    attempt hospitalflow_cleaning.execution_attempts;
BEGIN
    IF NOT hospitalflow_cleaning.managed_request(NEW.hospital_id,NEW.request_id) OR OLD.status=NEW.status THEN RETURN NEW; END IF;
    SELECT * INTO d FROM hospitalflow_cleaning.request_details WHERE hospital_id=NEW.hospital_id
        AND request_id=NEW.request_id AND task_id=NEW.id;
    PERFORM hospitalflow_cleaning.require_state(d.task_id IS NOT NULL AND NEW.requires_verification,
        'Hygiene tasks require a bound checklist and verification.');
    IF NEW.status NOT IN ('PENDING_VERIFICATION','VERIFIED','COMPLETED') AND OLD.status<>'PENDING_VERIFICATION' THEN RETURN NEW; END IF;
    IF NEW.status='CANCELLED' THEN RETURN NEW; END IF;
    SELECT * INTO a FROM hospitalflow_workflow.task_assignments WHERE hospital_id=d.hospital_id AND task_id=d.task_id
        AND ((NEW.status='COMPLETED' AND status='FINISHED') OR (NEW.status<>'COMPLETED' AND status='ACCEPTED' AND ended_at IS NULL))
    ORDER BY ended_at DESC LIMIT 1;
    attempt := hospitalflow_cleaning.current_attempt(d.hospital_id,d.task_id,a.id);
    PERFORM hospitalflow_cleaning.require_state(
        hospitalflow_cleaning.evidence_complete(attempt,NEW.status IN ('VERIFIED','COMPLETED')),
        'Cleaning status requires the applicable mandatory checklist results.');
    IF NEW.status='PENDING_VERIFICATION' THEN
        PERFORM hospitalflow_cleaning.require_state(NOT EXISTS (
            SELECT 1 FROM hospitalflow_cleaning.submissions s WHERE s.attempt_id=attempt.id
        ) AND EXISTS (SELECT 1 FROM hospitalflow_workflow.task_verifications v
            WHERE v.hospital_id=d.hospital_id AND v.task_id=d.task_id AND v.status='PENDING' AND v.submitted_by_staff_id=a.staff_id),
        'An unsubmitted attempt and matching pending verification are required.');
    ELSIF NEW.status IN ('VERIFIED','COMPLETED') THEN
        PERFORM hospitalflow_cleaning.require_state(EXISTS (
            SELECT 1 FROM hospitalflow_cleaning.submissions s
            JOIN hospitalflow_workflow.task_verifications v ON v.hospital_id=s.hospital_id AND v.task_id=s.task_id AND v.id=s.verification_id
            WHERE s.hospital_id=d.hospital_id AND s.attempt_id=attempt.id AND v.status='APPROVED'
        ),'Only the approved submission for this attempt can finish cleaning work.');
    ELSE
        PERFORM hospitalflow_cleaning.require_state(NEW.status='IN_PROGRESS' AND EXISTS (
            SELECT 1 FROM hospitalflow_cleaning.submissions s
            JOIN hospitalflow_cleaning.verification_rejections x ON x.verification_id=s.verification_id
            JOIN hospitalflow_workflow.task_verifications v ON v.id=s.verification_id AND v.hospital_id=s.hospital_id AND v.task_id=s.task_id
            WHERE s.hospital_id=d.hospital_id AND s.attempt_id=attempt.id AND v.status='REJECTED'
        ),'Corrective work requires evidence of a rejected submission.');
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER cleaning_task_progress_guard BEFORE UPDATE OF status ON hospitalflow_workflow.tasks
FOR EACH ROW EXECUTE FUNCTION hospitalflow_cleaning.guard_task_progress();

CREATE FUNCTION hospitalflow_cleaning.assign_task(
    h uuid, task_key uuid, worker uuid, replace_active boolean, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_cleaning.request_details := hospitalflow_cleaning.detail_for_task(h,task_key);
    actor uuid := hospitalflow_cleaning.staff_actor(h,d.department_id,ARRAY['CLEANING_SUPERVISOR'],'cleaning.task.assign');
    t hospitalflow_workflow.tasks := hospitalflow_cleaning.lock_task(d);
    result uuid;
BEGIN
    PERFORM hospitalflow_cleaning.authorize(worker IS DISTINCT FROM actor);
    PERFORM hospitalflow_cleaning.require_state(hospitalflow_coordination.has_staff_permission(
        h,worker,'CLEANER','cleaning.task.execute'),'Assignee must be an active cleaner.');
    PERFORM hospitalflow_care.lock_active_staff(h,worker);
    PERFORM hospitalflow_cleaning.lock_staff_department(h,worker,d.department_id);
    PERFORM 1 FROM hospitalflow_care.staff s JOIN hospitalflow_iam.membership_roles a ON a.membership_id=s.membership_id
    JOIN hospitalflow_iam.roles r ON r.id=a.role_id
    WHERE s.hospital_id=h AND s.id=worker AND r.scope='HOSPITAL' AND r.code='CLEANER' AND a.revoked_at IS NULL FOR SHARE OF a;
    PERFORM hospitalflow_cleaning.require_state(FOUND,'Assignee cleaning role must be current.');
    result := hospitalflow_workflow.claim(h,'clean_assign',retry_key,jsonb_build_array(task_key,worker,replace_active,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_cleaning.verify_version(t.version,expected);
    result := hospitalflow_workflow.assign_task_internal(h,task_key,worker,replace_active,expected,gen_random_uuid());
    RETURN hospitalflow_workflow.retain_result(h,'clean_assign',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.respond_assignment(
    h uuid, assignment_key uuid, accept_offer boolean, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE a hospitalflow_workflow.task_assignments%ROWTYPE;
    d hospitalflow_cleaning.request_details;
    t hospitalflow_workflow.tasks;
    actor uuid;
    result uuid;
BEGIN
    SELECT * INTO a FROM hospitalflow_workflow.task_assignments WHERE hospital_id=h AND id=assignment_key;
    d := hospitalflow_cleaning.detail_for_task(h,a.task_id);
    actor := hospitalflow_cleaning.staff_actor(h,d.department_id,ARRAY['CLEANER'],'cleaning.task.accept');
    t := hospitalflow_cleaning.lock_task(d);
    SELECT * INTO STRICT a FROM hospitalflow_workflow.task_assignments WHERE hospital_id=h AND id=assignment_key;
    PERFORM hospitalflow_cleaning.authorize(a.staff_id=actor AND a.status<>'REVOKED');
    result := hospitalflow_workflow.claim(h,'clean_respond',retry_key,jsonb_build_array(assignment_key,accept_offer,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_cleaning.verify_version(t.version,expected);
    result := hospitalflow_workflow.respond_assignment_internal(h,assignment_key,accept_offer,expected,gen_random_uuid());
    RETURN hospitalflow_workflow.retain_result(h,'clean_respond',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.start_task(h uuid, task_key uuid, expected integer, retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_cleaning.request_details := hospitalflow_cleaning.detail_for_task(h,task_key);
    actor uuid := hospitalflow_cleaning.staff_actor(h,d.department_id,ARRAY['CLEANER'],'cleaning.task.execute');
    t hospitalflow_workflow.tasks := hospitalflow_cleaning.lock_task(d);
    a hospitalflow_workflow.task_assignments := hospitalflow_cleaning.assignee(d,actor);
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'clean_start',retry_key,jsonb_build_array(task_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_cleaning.verify_version(t.version,expected);
    PERFORM hospitalflow_cleaning.lock_task_location(d);
    PERFORM hospitalflow_workflow.advance_task_internal(h,task_key,'START',expected,gen_random_uuid());
    result := hospitalflow_cleaning.open_attempt(d,a);
    RETURN hospitalflow_workflow.retain_result(h,'clean_start',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.lock_task_location(d hospitalflow_cleaning.request_details)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE place hospitalflow_cleaning.locations%ROWTYPE;
BEGIN
    SELECT * INTO STRICT place FROM hospitalflow_cleaning.locations WHERE hospital_id=d.hospital_id AND id=d.location_id;
    PERFORM hospitalflow_cleaning.lock_active_location(place);
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.record_check(
    h uuid, task_key uuid, attempt_key uuid, item_key uuid, answer hospitalflow_cleaning.check_outcome,
    expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_cleaning.request_details := hospitalflow_cleaning.detail_for_task(h,task_key);
    actor uuid := hospitalflow_cleaning.staff_actor(h,d.department_id,ARRAY['CLEANER'],'cleaning.checklist.record');
    t hospitalflow_workflow.tasks := hospitalflow_cleaning.lock_task(d);
    a hospitalflow_workflow.task_assignments := hospitalflow_cleaning.assignee(d,actor);
    attempt hospitalflow_cleaning.execution_attempts := hospitalflow_cleaning.current_attempt(h,task_key,a.id);
    item hospitalflow_cleaning.checklist_items%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_cleaning.authorize(attempt.id=attempt_key);
    result := hospitalflow_workflow.claim(h,'clean_item',retry_key,jsonb_build_array(task_key,attempt_key,item_key,answer,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_cleaning.verify_version(t.version,expected);
    PERFORM hospitalflow_cleaning.lock_task_location(d);
    SELECT * INTO item FROM hospitalflow_cleaning.checklist_items WHERE hospital_id=h AND revision_id=d.revision_id AND id=item_key;
    PERFORM hospitalflow_cleaning.require_state(t.status='IN_PROGRESS' AND a.status='ACCEPTED' AND item.id IS NOT NULL
        AND answer IS NOT NULL AND (NOT item.mandatory OR answer<>'NOT_APPLICABLE')
        AND NOT EXISTS (SELECT 1 FROM hospitalflow_cleaning.submissions s WHERE s.attempt_id=attempt.id),
        'Checklist evidence requires the applicable unsubmitted attempt and an eligible result.');
    INSERT INTO hospitalflow_cleaning.item_results(hospital_id,attempt_id,revision_id,item_id,staff_id,outcome)
    VALUES(h,attempt.id,d.revision_id,item.id,actor,answer) RETURNING id INTO result;
    UPDATE hospitalflow_workflow.tasks SET version=version+1 WHERE id=task_key;
    PERFORM hospitalflow_cleaning.event(h,d.request_id,result,'checklist.recorded',jsonb_build_object('outcome',answer));
    RETURN hospitalflow_workflow.retain_result(h,'clean_item',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.submit_completion(h uuid, task_key uuid, expected integer, retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_cleaning.request_details := hospitalflow_cleaning.detail_for_task(h,task_key);
    actor uuid := hospitalflow_cleaning.staff_actor(h,d.department_id,ARRAY['CLEANER'],'cleaning.task.completion.submit');
    t hospitalflow_workflow.tasks := hospitalflow_cleaning.lock_task(d);
    a hospitalflow_workflow.task_assignments := hospitalflow_cleaning.assignee(d,actor);
    attempt hospitalflow_cleaning.execution_attempts := hospitalflow_cleaning.current_attempt(h,task_key,a.id);
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'clean_submit',retry_key,jsonb_build_array(task_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_cleaning.verify_version(t.version,expected);
    PERFORM hospitalflow_cleaning.lock_task_location(d);
    PERFORM hospitalflow_cleaning.require_state(hospitalflow_cleaning.evidence_complete(attempt,false),
        'Every mandatory item requires a recorded result before submission.');
    PERFORM hospitalflow_workflow.advance_task_internal(h,task_key,'SUBMIT',expected,gen_random_uuid());
    SELECT id INTO STRICT result FROM hospitalflow_workflow.task_verifications WHERE hospital_id=h AND task_id=task_key AND status='PENDING';
    INSERT INTO hospitalflow_cleaning.submissions(verification_id,hospital_id,task_id,attempt_id) VALUES(result,h,task_key,attempt.id);
    RETURN hospitalflow_workflow.retain_result(h,'clean_submit',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.verify_completion(
    h uuid, task_key uuid, approve boolean, reason_value hospitalflow_cleaning.rejection_reason, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_cleaning.request_details := hospitalflow_cleaning.detail_for_task(h,task_key);
    actor uuid := hospitalflow_cleaning.staff_actor(h,d.department_id,ARRAY['CLEANING_SUPERVISOR'],'cleaning.task.verify');
    t hospitalflow_workflow.tasks := hospitalflow_cleaning.lock_task(d);
    attempt hospitalflow_cleaning.execution_attempts%ROWTYPE;
    a hospitalflow_workflow.task_assignments%ROWTYPE;
    v uuid;
    result uuid;
    correction uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'clean_verify',retry_key,jsonb_build_array(task_key,approve,reason_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_cleaning.verify_version(t.version,expected);
    SELECT verification.id INTO v FROM hospitalflow_workflow.task_verifications verification
    JOIN hospitalflow_cleaning.submissions s ON s.hospital_id=verification.hospital_id AND s.task_id=verification.task_id AND s.verification_id=verification.id
    WHERE verification.hospital_id=h AND verification.task_id=task_key AND verification.status='PENDING';
    PERFORM hospitalflow_cleaning.require_state(t.status='PENDING_VERIFICATION' AND v IS NOT NULL AND approve IS NOT NULL
        AND approve=(reason_value IS NULL),'A pending submission and explicit verification decision are required.');
    SELECT e.* INTO STRICT attempt FROM hospitalflow_cleaning.submissions s
    JOIN hospitalflow_cleaning.execution_attempts e ON e.hospital_id=s.hospital_id AND e.task_id=s.task_id AND e.id=s.attempt_id
    WHERE s.hospital_id=h AND s.task_id=task_key AND s.verification_id=v;
    PERFORM hospitalflow_cleaning.authorize(actor<>attempt.staff_id);
    IF approve THEN
        PERFORM hospitalflow_cleaning.lock_task_location(d);
        PERFORM hospitalflow_cleaning.require_state(hospitalflow_cleaning.evidence_complete(attempt,true),
            'A failed mandatory item blocks approval.');
    ELSE
        INSERT INTO hospitalflow_cleaning.verification_rejections(verification_id,hospital_id,task_id,reason)
        VALUES(v,h,task_key,reason_value);
    END IF;
    result := hospitalflow_workflow.verify_task_internal(h,task_key,approve,expected,gen_random_uuid());
    IF NOT approve THEN
        SELECT * INTO STRICT a FROM hospitalflow_workflow.task_assignments WHERE hospital_id=h AND id=attempt.assignment_id;
        correction := hospitalflow_cleaning.open_attempt(d,a,v);
        PERFORM hospitalflow_cleaning.event(h,d.request_id,correction,'work.corrective_created',jsonb_build_object('reason',reason_value));
    END IF;
    RETURN hospitalflow_workflow.retain_result(h,'clean_verify',retry_key,result);
END;
$$;


CREATE FUNCTION hospitalflow_cleaning.finish_request(
    h uuid, request_key uuid, cancel_request boolean, expected_request integer, expected_task integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_cleaning.request_details%ROWTYPE;
    r hospitalflow_workflow.service_requests;
    t hospitalflow_workflow.tasks%ROWTYPE;
    result uuid;
BEGIN
    SELECT * INTO d FROM hospitalflow_cleaning.request_details WHERE hospital_id=h AND request_id=request_key;
    PERFORM hospitalflow_cleaning.authorize(d.request_id IS NOT NULL);
    PERFORM hospitalflow_cleaning.staff_actor(h,d.department_id,ARRAY['CLEANING_SUPERVISOR'],'cleaning.task.assign');
    r := hospitalflow_workflow.lock_request(h,d.request_id);
    SELECT * INTO STRICT t FROM hospitalflow_workflow.tasks WHERE hospital_id=h AND id=d.task_id;
    result := hospitalflow_workflow.claim(h,'clean_finish',retry_key,jsonb_build_array(request_key,cancel_request,expected_request,expected_task));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_workflow.require_version(r.status,r.version,expected_request);
    PERFORM hospitalflow_cleaning.verify_version(t.version,expected_task);
    PERFORM hospitalflow_cleaning.require_state(cancel_request IS NOT NULL,'An explicit closure decision is required.');
    IF cancel_request THEN
        PERFORM hospitalflow_workflow.advance_task_internal(h,t.id,'CANCEL',expected_task,gen_random_uuid());
    ELSE
        PERFORM hospitalflow_cleaning.require_state(t.status='VERIFIED','Cleaning can close only after independent approval.');
        -- The supervisor closes already-verified work even if the submitting worker is no longer on duty.
        UPDATE hospitalflow_workflow.task_assignments a SET status='FINISHED',ended_at=GREATEST(clock_timestamp(),a.created_at)
        WHERE a.hospital_id=h AND a.task_id=t.id AND a.status='ACCEPTED' AND a.ended_at IS NULL;
        PERFORM hospitalflow_cleaning.require_state(FOUND,'An accepted assignment for the approved work is required.');
        UPDATE hospitalflow_workflow.tasks SET status='COMPLETED',version=version+1 WHERE id=t.id;
    END IF;
    result := hospitalflow_workflow.finish_request_internal(h,r.id,cancel_request,expected_request,gen_random_uuid());
    RETURN hospitalflow_workflow.retain_result(h,'clean_finish',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.set_priority(
    h uuid, task_key uuid, desired hospitalflow_workflow.priority, expected_request integer, expected_task integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_cleaning.request_details := hospitalflow_cleaning.detail_for_task(h,task_key);
    t hospitalflow_workflow.tasks;
    result uuid;
BEGIN
    PERFORM hospitalflow_cleaning.staff_actor(h,d.department_id,ARRAY['CLEANING_SUPERVISOR'],'cleaning.priority.manage');
    t := hospitalflow_cleaning.lock_task(d);
    result := hospitalflow_workflow.claim(h,'clean_priority',retry_key,jsonb_build_array(task_key,desired,expected_request,expected_task));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_cleaning.verify_version(t.version,expected_task);
    PERFORM hospitalflow_workflow.set_priority_internal(h,d.request_id,NULL,desired,expected_request,gen_random_uuid());
    PERFORM hospitalflow_workflow.set_priority_internal(h,d.request_id,task_key,desired,expected_task,gen_random_uuid());
    RETURN hospitalflow_workflow.retain_result(h,'clean_priority',retry_key,task_key);
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.escalate_task(
    h uuid, task_key uuid, cause hospitalflow_workflow.escalation_reason, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_cleaning.request_details := hospitalflow_cleaning.detail_for_task(h,task_key);
    actor uuid := hospitalflow_cleaning.staff_actor(h,d.department_id,ARRAY['CLEANER','CLEANING_SUPERVISOR'],'cleaning.task.escalate');
    t hospitalflow_workflow.tasks := hospitalflow_cleaning.lock_task(d);
    result uuid;
BEGIN
    IF NOT hospitalflow_coordination.has_staff_permission(h,actor,'CLEANING_SUPERVISOR','cleaning.task.escalate') THEN
        PERFORM hospitalflow_cleaning.assignee(d,actor);
    END IF;
    result := hospitalflow_workflow.claim(h,'clean_escalate',retry_key,jsonb_build_array(task_key,cause,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_cleaning.verify_version(t.version,expected);
    result := hospitalflow_workflow.escalate_task_internal(h,task_key,d.department_id,cause,expected,gen_random_uuid());
    RETURN hospitalflow_workflow.retain_result(h,'clean_escalate',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.resolve_escalation(h uuid, escalation_key uuid, expected integer, retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_cleaning.request_details;
    t hospitalflow_workflow.tasks;
    result uuid;
BEGIN
    d := hospitalflow_cleaning.detail_for_task(h,(SELECT e.task_id FROM hospitalflow_workflow.task_escalations e
        WHERE e.hospital_id=h AND e.id=escalation_key));
    PERFORM hospitalflow_cleaning.staff_actor(h,d.department_id,ARRAY['CLEANING_SUPERVISOR'],'cleaning.task.escalation.resolve');
    t := hospitalflow_cleaning.lock_task(d);
    result := hospitalflow_workflow.claim(h,'clean_resolve',retry_key,jsonb_build_array(escalation_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_cleaning.verify_version(t.version,expected);
    result := hospitalflow_workflow.resolve_escalation_internal(h,escalation_key,expected,gen_random_uuid());
    RETURN hospitalflow_workflow.retain_result(h,'clean_resolve',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.save_schedule(
    h uuid, schedule_key uuid, location_key uuid, category_key uuid, active_value boolean, first_day date, last_day date,
    clock_time time, weekday_value smallint, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE place hospitalflow_cleaning.locations%ROWTYPE;
    s hospitalflow_cleaning.schedules%ROWTYPE;
    actor uuid;
    zone text;
    result uuid;
    revision_key uuid;
BEGIN
    SELECT * INTO place FROM hospitalflow_cleaning.locations WHERE hospital_id=h AND id=location_key;
    PERFORM hospitalflow_cleaning.authorize(place.id IS NOT NULL);
    actor := hospitalflow_cleaning.staff_actor(h,place.department_id,ARRAY['CLEANING_SUPERVISOR'],'cleaning.schedule.manage');
    IF schedule_key IS NOT NULL THEN
        SELECT * INTO s FROM hospitalflow_cleaning.schedules WHERE hospital_id=h AND id=schedule_key
            AND location_id=place.id AND category_id=category_key FOR UPDATE;
        PERFORM hospitalflow_cleaning.authorize(s.id IS NOT NULL);
    END IF;
    result := hospitalflow_workflow.claim(h,'clean_schedule_save',retry_key,
        jsonb_build_array(schedule_key,location_key,category_key,active_value,first_day,clock_time,last_day,weekday_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_cleaning.verify_version(COALESCE(s.version,0),expected);
    PERFORM hospitalflow_cleaning.require_state(active_value IS NOT NULL AND isfinite(first_day) AND isfinite(last_day)
        AND last_day>=first_day AND clock_time<'24:00:00'::time
        AND (weekday_value IS NULL OR weekday_value BETWEEN 1 AND 7),'Invalid cleaning schedule or recurrence boundaries.');
    SELECT timezone INTO STRICT zone FROM hospitalflow.hospitals WHERE id=h;
    PERFORM hospitalflow_cleaning.require_state(EXISTS (SELECT 1 FROM pg_timezone_names WHERE name=zone),
        'The hospital time zone must be a recognized zone.');
    PERFORM 1 FROM hospitalflow_cleaning.categories c WHERE c.hospital_id=h AND c.id=category_key
        AND c.location_kind=place.kind AND (NOT active_value OR c.active) FOR SHARE;
    PERFORM hospitalflow_cleaning.require_state(FOUND,'Schedule requires an eligible local cleaning category.');
    IF active_value THEN PERFORM hospitalflow_cleaning.lock_active_location(place); END IF;
    IF s.id IS NULL THEN
        INSERT INTO hospitalflow_cleaning.schedules(hospital_id,location_id,category_id)
        VALUES(h,place.id,category_key) RETURNING * INTO s;
    END IF;
    UPDATE hospitalflow_cleaning.schedules SET version=version+1 WHERE id=s.id;
    INSERT INTO hospitalflow_cleaning.schedule_revisions(
        hospital_id,schedule_id,revision,active,effective_from,effective_to,local_time,weekday,time_zone,created_by_staff_id)
    VALUES(h,s.id,expected+1,active_value,first_day,last_day,clock_time,weekday_value,zone,actor) RETURNING id INTO revision_key;
    PERFORM hospitalflow_cleaning.event(h,NULL,revision_key,'config.schedule.revised',
        jsonb_build_object('revision',expected+1,'active',active_value));
    RETURN hospitalflow_workflow.retain_result(h,'clean_schedule_save',retry_key,s.id);
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.generate_scheduled(
    h uuid, schedule_key uuid, service_day date, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE s hospitalflow_cleaning.schedules%ROWTYPE;
    revision hospitalflow_cleaning.schedule_revisions%ROWTYPE;
    place hospitalflow_cleaning.locations%ROWTYPE;
    local_slot timestamp;
    due timestamptz;
    result uuid;
    occurrence uuid;
BEGIN
    SELECT * INTO s FROM hospitalflow_cleaning.schedules WHERE hospital_id=h AND id=schedule_key;
    SELECT * INTO place FROM hospitalflow_cleaning.locations WHERE hospital_id=h AND id=s.location_id;
    PERFORM hospitalflow_cleaning.authorize(place.id IS NOT NULL);
    PERFORM hospitalflow_cleaning.staff_actor(h,place.department_id,ARRAY['CLEANING_SUPERVISOR'],'cleaning.schedule.manage');
    SELECT * INTO STRICT s FROM hospitalflow_cleaning.schedules WHERE hospital_id=h AND id=schedule_key FOR UPDATE;
    result := hospitalflow_workflow.claim(h,'clean_schedule_generate',retry_key,jsonb_build_array(schedule_key,service_day,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_cleaning.verify_version(s.version,expected);
    SELECT * INTO STRICT revision FROM hospitalflow_cleaning.schedule_revisions sr
    WHERE sr.hospital_id=h AND sr.schedule_id=s.id AND sr.revision=s.version;
    PERFORM hospitalflow_cleaning.require_state(revision.active AND isfinite(service_day)
        AND service_day BETWEEN revision.effective_from AND revision.effective_to
        AND (revision.weekday IS NULL OR extract(isodow FROM service_day)=revision.weekday),'Date is outside the active cleaning schedule.');
    SELECT o.request_id INTO result FROM hospitalflow_cleaning.schedule_occurrences o
    WHERE o.hospital_id=h AND o.schedule_id=s.id AND o.local_date=service_day;
    IF result IS NOT NULL THEN RETURN hospitalflow_workflow.retain_result(h,'clean_schedule_generate',retry_key,result); END IF;
    local_slot := service_day+revision.local_time;
    due := local_slot AT TIME ZONE revision.time_zone;
    PERFORM hospitalflow_cleaning.require_state((due AT TIME ZONE revision.time_zone)=local_slot AND due<=clock_timestamp(),
        'The cleaning occurrence must be due at an existing local time.');
    result := hospitalflow_cleaning.create_work(h,s.category_id,place,hospitalflow_workflow.member(h),'SCHEDULED',NULL);
    INSERT INTO hospitalflow_cleaning.schedule_occurrences(hospital_id,schedule_id,schedule_revision,request_id,local_date,due_at)
    VALUES(h,s.id,s.version,result,service_day,due) RETURNING id INTO occurrence;
    PERFORM hospitalflow_cleaning.event(h,result,occurrence,'schedule.generated');
    RETURN hospitalflow_workflow.retain_result(h,'clean_schedule_generate',retry_key,result);
END;
$$;


CREATE FUNCTION hospitalflow_cleaning.own_requests(h uuid, request_key uuid, max_rows integer)
RETURNS TABLE(request_id uuid,category text,location_code text,status text,priority text,created_at text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE member_key uuid := hospitalflow_cleaning.lock_member(
    h,ARRAY['PATIENT','NURSE','HEAD_NURSE','CLEANING_SUPERVISOR','CLEANER'],'cleaning.request.read.self');
    is_patient boolean := hospitalflow_workflow.member_has_role(member_key,ARRAY['PATIENT']);
BEGIN
    PERFORM hospitalflow_cleaning.require_state(max_rows BETWEEN 1 AND 100,'Invalid request page size.');
    RETURN QUERY SELECT r.id,c.code::text,loc.code::text,r.status::text,r.priority::text,hospitalflow_ambulance.utc_text(r.created_at)
    FROM hospitalflow_cleaning.request_details d JOIN hospitalflow_workflow.service_requests r ON r.hospital_id=d.hospital_id AND r.id=d.request_id
    JOIN hospitalflow_cleaning.categories c ON c.hospital_id=d.hospital_id AND c.id=d.category_id
    JOIN hospitalflow_cleaning.locations loc ON loc.hospital_id=d.hospital_id AND loc.id=d.location_id
    LEFT JOIN hospitalflow_care.encounter_locations el ON el.hospital_id=d.hospital_id AND el.id=d.encounter_location_id
    LEFT JOIN hospitalflow_care.encounters e ON e.hospital_id=el.hospital_id AND e.id=el.encounter_id
    WHERE d.hospital_id=h AND (request_key IS NULL OR r.id=request_key) AND (
        (is_patient AND d.source IN ('PATIENT','ASSISTED') AND hospitalflow_workflow.linked_patient(h,e.patient_id))
        OR (r.originator_membership_id=member_key AND d.source IN ('OPERATIONAL','ASSISTED')
            AND hospitalflow_appointments.in_department(h,hospitalflow_care.current_staff(h),d.department_id)
            AND (d.source='OPERATIONAL' OR hospitalflow_care.can_care(h,e.id,'encounter.read.assigned')))
    ) ORDER BY r.created_at DESC,r.id LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.task_queue(h uuid, department_key uuid, only_assigned boolean, max_rows integer)
RETURNS TABLE(request_id uuid,task_id uuid,assignment_id uuid,category text,location_code text,room_id uuid,
    priority text,request_version integer,task_version integer,request_status text,task_status text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid;
BEGIN
    PERFORM hospitalflow_cleaning.require_state(only_assigned IS NOT NULL AND max_rows BETWEEN 1 AND 100,'Invalid task queue parameters.');
    PERFORM hospitalflow_cleaning.authorize(department_key IS NOT NULL);
    IF only_assigned THEN
        actor := hospitalflow_cleaning.staff_actor(h,department_key,ARRAY['CLEANER'],'cleaning.task.read.assigned');
    ELSE
        PERFORM hospitalflow_cleaning.staff_actor(h,department_key,ARRAY['CLEANING_SUPERVISOR'],'cleaning.task.read.department');
    END IF;
    RETURN QUERY SELECT d.request_id,t.id,a.id,c.code::text,loc.code::text,d.room_id,
        t.priority::text,r.version,t.version,r.status::text,t.status::text
    FROM hospitalflow_cleaning.request_details d
    JOIN hospitalflow_workflow.service_requests r ON r.hospital_id=d.hospital_id AND r.id=d.request_id
    JOIN hospitalflow_workflow.tasks t ON t.hospital_id=d.hospital_id AND t.id=d.task_id
    JOIN hospitalflow_cleaning.categories c ON c.hospital_id=d.hospital_id AND c.id=d.category_id
    JOIN hospitalflow_cleaning.locations loc ON loc.hospital_id=d.hospital_id AND loc.id=d.location_id
    LEFT JOIN hospitalflow_workflow.task_assignments a ON a.hospital_id=d.hospital_id AND a.task_id=d.task_id AND a.ended_at IS NULL
    WHERE d.hospital_id=h AND d.department_id=department_key AND r.status='OPEN'
        AND (NOT only_assigned OR a.staff_id=actor)
    ORDER BY t.priority DESC,d.created_at,d.task_id LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.read_checklist(h uuid, task_key uuid, attempt_key uuid)
RETURNS TABLE(revision_id uuid,attempt_id uuid,item_id uuid,code text,label text,mandatory boolean,outcome text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_cleaning.request_details := hospitalflow_cleaning.detail_for_task(h,task_key);
    actor uuid := hospitalflow_care.current_staff(h);
    a hospitalflow_workflow.task_assignments;
    attempt hospitalflow_cleaning.execution_attempts%ROWTYPE;
    supervisor boolean := hospitalflow_coordination.has_staff_permission(h,actor,'CLEANING_SUPERVISOR','cleaning.task.read.department');
BEGIN
    IF supervisor THEN
        PERFORM hospitalflow_cleaning.staff_actor(h,d.department_id,ARRAY['CLEANING_SUPERVISOR'],'cleaning.task.read.department');
        SELECT e.* INTO attempt FROM hospitalflow_cleaning.execution_attempts e
        WHERE e.hospital_id=h AND e.task_id=task_key AND (attempt_key IS NULL OR e.id=attempt_key)
        ORDER BY e.attempt_number DESC LIMIT 1;
    ELSE
        actor := hospitalflow_cleaning.staff_actor(h,d.department_id,ARRAY['CLEANER'],'cleaning.task.read.assigned');
        a := hospitalflow_cleaning.assignee(d,actor);
        SELECT e.* INTO attempt FROM hospitalflow_cleaning.execution_attempts e
        WHERE e.hospital_id=h AND e.task_id=task_key AND e.assignment_id=a.id AND (attempt_key IS NULL OR e.id=attempt_key)
        ORDER BY e.attempt_number DESC LIMIT 1;
    END IF;
    PERFORM hospitalflow_cleaning.authorize(attempt_key IS NULL OR attempt.id=attempt_key);
    RETURN QUERY SELECT i.revision_id,attempt.id,i.id,i.code::text,i.label::text,i.mandatory,r.outcome::text
    FROM hospitalflow_cleaning.checklist_items i
    LEFT JOIN hospitalflow_cleaning.item_results r ON r.hospital_id=i.hospital_id AND r.revision_id=i.revision_id
        AND r.item_id=i.id AND r.attempt_id=attempt.id
    WHERE i.hospital_id=h AND i.revision_id=d.revision_id ORDER BY i.position;
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.read_history(h uuid, request_key uuid, max_rows integer)
RETURNS TABLE(event_type text,resource_id uuid,recorded_at text,facts jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_cleaning.request_details%ROWTYPE;
BEGIN
    SELECT * INTO d FROM hospitalflow_cleaning.request_details WHERE hospital_id=h AND request_id=request_key;
    PERFORM hospitalflow_cleaning.authorize(d.request_id IS NOT NULL);
    PERFORM hospitalflow_cleaning.staff_actor(h,d.department_id,ARRAY['CLEANING_SUPERVISOR'],'cleaning.audit.read');
    PERFORM hospitalflow_cleaning.require_state(max_rows BETWEEN 1 AND 100,'Invalid history page size.');
    RETURN QUERY SELECT e.event_type::text,e.resource_id,hospitalflow_ambulance.utc_text(e.created_at),e.details
    FROM hospitalflow_workflow.workflow_events e WHERE e.hospital_id=h AND e.request_id=d.request_id
    ORDER BY e.created_at DESC,e.id DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.schedule_history(h uuid, schedule_key uuid, max_rows integer)
RETURNS TABLE(revision integer,active boolean,effective_from text,effective_to text,local_time text,weekday smallint,time_zone text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE department_key uuid;
BEGIN
    SELECT loc.department_id INTO department_key FROM hospitalflow_cleaning.schedules s
    JOIN hospitalflow_cleaning.locations loc ON loc.hospital_id=s.hospital_id AND loc.id=s.location_id
    WHERE s.hospital_id=h AND s.id=schedule_key;
    PERFORM hospitalflow_cleaning.authorize(department_key IS NOT NULL);
    PERFORM hospitalflow_cleaning.staff_actor(h,department_key,ARRAY['CLEANING_SUPERVISOR'],'cleaning.schedule.manage');
    PERFORM hospitalflow_cleaning.require_state(max_rows BETWEEN 1 AND 100,'Invalid schedule history page size.');
    RETURN QUERY SELECT r.revision,r.active,r.effective_from::text,r.effective_to::text,r.local_time::text,r.weekday,r.time_zone::text
    FROM hospitalflow_cleaning.schedule_revisions r WHERE r.hospital_id=h AND r.schedule_id=schedule_key
    ORDER BY r.revision DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.protect_history()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE mutable text[];
BEGIN
    IF TG_OP='UPDATE' THEN
        mutable := CASE TG_TABLE_NAME
            WHEN 'categories' THEN ARRAY['active','version','updated_at']
            WHEN 'checklist_templates' THEN ARRAY['version']
            WHEN 'schedules' THEN ARRAY['version']
            ELSE ARRAY[]::text[]
        END;
        IF cardinality(mutable)>0 AND to_jsonb(OLD)-mutable=to_jsonb(NEW)-mutable
            AND (to_jsonb(NEW)->>'version')::integer=(to_jsonb(OLD)->>'version')::integer+1 THEN
            RETURN NEW;
        END IF;
    END IF;
    RAISE EXCEPTION 'Cleaning identity, context and history must be retained.' USING ERRCODE='23514';
END;
$$;

REVOKE ALL ON SCHEMA hospitalflow_cleaning FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;
REVOKE ALL ON ALL TABLES IN SCHEMA hospitalflow_cleaning FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hospitalflow_cleaning FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;
REVOKE ALL ON TYPE hospitalflow_cleaning.location_kind,hospitalflow_cleaning.category_code,hospitalflow_cleaning.request_source,
    hospitalflow_cleaning.check_outcome,hospitalflow_cleaning.rejection_reason FROM PUBLIC,hospitalflow_identity_sync,anon,authenticated;

DO $$
DECLARE relation regclass;
BEGIN
    FOR relation IN SELECT c.oid::regclass FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='hospitalflow_cleaning' AND c.relkind='r'
    LOOP
        EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',relation);
        EXECUTE format('CREATE POLICY cleaning_runtime_deny ON %s AS RESTRICTIVE TO hospitalflow_runtime USING (false) WITH CHECK (false)',relation);
        EXECUTE format('CREATE TRIGGER protect_history BEFORE UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION hospitalflow_cleaning.protect_history()',relation);
        EXECUTE format('CREATE TRIGGER protect_truncate BEFORE TRUNCATE ON %s FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_cleaning.protect_history()',relation);
    END LOOP;
END;
$$;

GRANT USAGE ON SCHEMA hospitalflow_cleaning TO hospitalflow_runtime;
GRANT USAGE ON TYPE hospitalflow_cleaning.location_kind,hospitalflow_cleaning.category_code,hospitalflow_cleaning.request_source,
    hospitalflow_cleaning.check_outcome,hospitalflow_cleaning.rejection_reason TO hospitalflow_runtime;

GRANT EXECUTE ON FUNCTION
    hospitalflow_cleaning.configure_location(uuid,uuid,hospitalflow_cleaning.location_kind,text,uuid),
    hospitalflow_cleaning.configure_category(uuid,hospitalflow_cleaning.category_code,text,hospitalflow_cleaning.location_kind,uuid),
    hospitalflow_cleaning.set_category_active(uuid,uuid,boolean,integer,uuid),
    hospitalflow_cleaning.configure_checklist(uuid,uuid,text,text,uuid),
    hospitalflow_cleaning.publish_checklist(uuid,uuid,jsonb,integer,uuid),
    hospitalflow_cleaning.create_request(uuid,uuid,uuid,hospitalflow_cleaning.request_source,uuid,uuid),
    hospitalflow_cleaning.assign_task(uuid,uuid,uuid,boolean,integer,uuid),
    hospitalflow_cleaning.respond_assignment(uuid,uuid,boolean,integer,uuid),
    hospitalflow_cleaning.start_task(uuid,uuid,integer,uuid),
    hospitalflow_cleaning.record_check(uuid,uuid,uuid,uuid,hospitalflow_cleaning.check_outcome,integer,uuid),
    hospitalflow_cleaning.submit_completion(uuid,uuid,integer,uuid),
    hospitalflow_cleaning.verify_completion(uuid,uuid,boolean,hospitalflow_cleaning.rejection_reason,integer,uuid),
    hospitalflow_cleaning.finish_request(uuid,uuid,boolean,integer,integer,uuid),
    hospitalflow_cleaning.set_priority(uuid,uuid,hospitalflow_workflow.priority,integer,integer,uuid),
    hospitalflow_cleaning.escalate_task(uuid,uuid,hospitalflow_workflow.escalation_reason,integer,uuid),
    hospitalflow_cleaning.resolve_escalation(uuid,uuid,integer,uuid),
    hospitalflow_cleaning.save_schedule(uuid,uuid,uuid,uuid,boolean,date,date,time,smallint,integer,uuid),
    hospitalflow_cleaning.generate_scheduled(uuid,uuid,date,integer,uuid),
    hospitalflow_cleaning.own_requests(uuid,uuid,integer),
    hospitalflow_cleaning.task_queue(uuid,uuid,boolean,integer),
    hospitalflow_cleaning.read_checklist(uuid,uuid,uuid),
    hospitalflow_cleaning.read_history(uuid,uuid,integer),
    hospitalflow_cleaning.schedule_history(uuid,uuid,integer)
TO hospitalflow_runtime;

WITH grants(role_code,permission_code) AS (VALUES
    ('HOSPITAL_ADMIN','cleaning.location.manage'),
    ('HOSPITAL_ADMIN','cleaning.category.manage'),
    ('HOSPITAL_ADMIN','cleaning.checklist.manage'),
    ('CLEANING_SUPERVISOR','cleaning.request.create.operational'),
    ('CLEANING_SUPERVISOR','cleaning.request.read.self'),
    ('CLEANING_SUPERVISOR','cleaning.task.read.department'),
    ('CLEANING_SUPERVISOR','cleaning.task.assign'),
    ('CLEANING_SUPERVISOR','cleaning.task.verify'),
    ('CLEANING_SUPERVISOR','cleaning.priority.manage'),
    ('CLEANING_SUPERVISOR','cleaning.task.escalate'),
    ('CLEANING_SUPERVISOR','cleaning.task.escalation.resolve'),
    ('CLEANING_SUPERVISOR','cleaning.schedule.manage'),
    ('CLEANING_SUPERVISOR','cleaning.audit.read'),
    ('CLEANER','cleaning.request.create.operational'),
    ('CLEANER','cleaning.request.read.self'),
    ('CLEANER','cleaning.task.read.assigned'),
    ('CLEANER','cleaning.task.accept'),
    ('CLEANER','cleaning.task.execute'),
    ('CLEANER','cleaning.checklist.record'),
    ('CLEANER','cleaning.task.completion.submit'),
    ('CLEANER','cleaning.task.escalate'),
    ('NURSE','cleaning.request.create.assisted'),
    ('NURSE','cleaning.request.create.operational'),
    ('NURSE','cleaning.request.read.self'),
    ('HEAD_NURSE','cleaning.request.create.assisted'),
    ('HEAD_NURSE','cleaning.request.create.operational'),
    ('HEAD_NURSE','cleaning.request.read.self'),
    ('PATIENT','cleaning.request.create.self'),
    ('PATIENT','cleaning.request.read.self')
), permissions AS (
    INSERT INTO hospitalflow_iam.permissions(code,description)
    SELECT DISTINCT permission_code,replace(permission_code,'.',' ')||' in the authorized cleaning context' FROM grants
    RETURNING id,code
)
INSERT INTO hospitalflow_iam.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM grants g
JOIN hospitalflow_iam.roles r ON r.code=g.role_code AND r.scope='HOSPITAL'
JOIN permissions p ON p.code=g.permission_code;

COMMIT;
