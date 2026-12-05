BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

CREATE SCHEMA hospitalflow_transport;

CREATE TYPE hospitalflow_transport.mode_code AS ENUM ('WALKING_ASSISTANCE','WHEELCHAIR','STRETCHER','BED_TRANSPORT');
CREATE TYPE hospitalflow_transport.equipment_kind AS ENUM ('WHEELCHAIR','STRETCHER','TRANSPORT_BED');
CREATE TYPE hospitalflow_transport.transport_kind AS ENUM ('TEMPORARY','PERMANENT');
CREATE TYPE hospitalflow_transport.purpose AS ENUM ('EXAMINATION','INTERNAL_SERVICE','CARE_RELOCATION','RETURN');
CREATE TYPE hospitalflow_transport.phase AS ENUM (
    'REQUESTED','PICKUP_CONFIRMED','IN_TRANSIT','ARRIVED','HANDOVER_PENDING','HANDED_OVER','COMPLETED','CANCELLED'
);
CREATE TYPE hospitalflow_transport.release_reason AS ENUM ('RELEASED','CANCELLED','COMPLETED');

ALTER TABLE hospitalflow_care.encounter_locations ADD CONSTRAINT encounter_locations_transport_context_key
    UNIQUE (hospital_id,encounter_id,id);
ALTER TABLE hospitalflow_workflow.service_requests ADD CONSTRAINT service_requests_transport_context_key
    UNIQUE (hospital_id,patient_id,encounter_id,id);

CREATE TABLE hospitalflow_transport.modes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    code hospitalflow_transport.mode_code NOT NULL,
    equipment_kind hospitalflow_transport.equipment_kind,
    active boolean NOT NULL DEFAULT true,
    version integer NOT NULL DEFAULT 0 CHECK (version>=0),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,code),
    CHECK (equipment_kind IS NOT DISTINCT FROM CASE code
        WHEN 'WHEELCHAIR' THEN 'WHEELCHAIR'::hospitalflow_transport.equipment_kind
        WHEN 'STRETCHER' THEN 'STRETCHER'::hospitalflow_transport.equipment_kind
        WHEN 'BED_TRANSPORT' THEN 'TRANSPORT_BED'::hospitalflow_transport.equipment_kind END)
);

CREATE TABLE hospitalflow_transport.equipment_refs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    reference varchar(96) NOT NULL CHECK (reference COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_.:-]{0,95}$'),
    kind hospitalflow_transport.equipment_kind NOT NULL,
    active boolean NOT NULL DEFAULT true,
    available boolean NOT NULL,
    version integer NOT NULL DEFAULT 0 CHECK (version>=0),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,reference),
    CHECK (active OR NOT available)
);

CREATE TABLE hospitalflow_transport.journeys (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    patient_id uuid NOT NULL,
    encounter_id uuid NOT NULL,
    allocated_location_id uuid NOT NULL,
    taken_at timestamptz(3),
    released_at timestamptz(3),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,patient_id,encounter_id,id),
    FOREIGN KEY (hospital_id,patient_id,encounter_id) REFERENCES hospitalflow_care.encounters(hospital_id,patient_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,encounter_id,allocated_location_id) REFERENCES hospitalflow_care.encounter_locations(hospital_id,encounter_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (released_at IS NULL OR (taken_at IS NOT NULL AND released_at>=taken_at))
);
CREATE UNIQUE INDEX transport_one_physical_journey ON hospitalflow_transport.journeys(hospital_id,patient_id)
    WHERE taken_at IS NOT NULL AND released_at IS NULL;
CREATE INDEX transport_journey_encounter_idx ON hospitalflow_transport.journeys(hospital_id,encounter_id);

CREATE TABLE hospitalflow_transport.requests (
    request_id uuid PRIMARY KEY,
    hospital_id uuid NOT NULL,
    patient_id uuid NOT NULL,
    encounter_id uuid NOT NULL,
    journey_id uuid NOT NULL,
    task_id uuid NOT NULL UNIQUE,
    mode_id uuid NOT NULL,
    kind hospitalflow_transport.transport_kind NOT NULL,
    purpose hospitalflow_transport.purpose NOT NULL,
    return_of_id uuid,
    worker_staff_id uuid,
    applied_location_id uuid UNIQUE,
    phase hospitalflow_transport.phase NOT NULL DEFAULT 'REQUESTED',
    plan_revision integer NOT NULL DEFAULT 1 CHECK (plan_revision>0),
    version integer NOT NULL DEFAULT 0 CHECK (version>=0),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,request_id),
    UNIQUE (hospital_id,journey_id,request_id),
    FOREIGN KEY (hospital_id,patient_id,encounter_id,request_id) REFERENCES hospitalflow_workflow.service_requests(hospital_id,patient_id,encounter_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,request_id,task_id) REFERENCES hospitalflow_workflow.tasks(hospital_id,request_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,patient_id,encounter_id,journey_id) REFERENCES hospitalflow_transport.journeys(hospital_id,patient_id,encounter_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,journey_id,return_of_id) REFERENCES hospitalflow_transport.requests(hospital_id,journey_id,request_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,mode_id) REFERENCES hospitalflow_transport.modes(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,worker_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,encounter_id,applied_location_id) REFERENCES hospitalflow_care.encounter_locations(hospital_id,encounter_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((purpose='RETURN')=(return_of_id IS NOT NULL)),
    CHECK ((kind='PERMANENT')=(purpose='CARE_RELOCATION')),
    CHECK (return_of_id IS NULL OR return_of_id<>request_id),
    CHECK (applied_location_id IS NULL OR (kind='PERMANENT' AND phase IN ('HANDED_OVER','COMPLETED')))
);
CREATE UNIQUE INDEX transport_one_root_leg ON hospitalflow_transport.requests(journey_id) WHERE return_of_id IS NULL;
CREATE UNIQUE INDEX transport_one_effective_return ON hospitalflow_transport.requests(return_of_id)
    WHERE return_of_id IS NOT NULL AND phase<>'CANCELLED';
CREATE UNIQUE INDEX transport_one_open_worker ON hospitalflow_transport.requests(hospital_id,worker_staff_id)
    WHERE worker_staff_id IS NOT NULL AND phase NOT IN ('COMPLETED','CANCELLED');

CREATE TABLE hospitalflow_transport.plans (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    request_id uuid NOT NULL,
    revision integer NOT NULL CHECK (revision>0),
    pickup_department_id uuid NOT NULL,
    pickup_ward_id uuid,
    pickup_room_id uuid NOT NULL,
    destination_department_id uuid NOT NULL,
    destination_ward_id uuid,
    destination_room_id uuid NOT NULL,
    destination_bed_id uuid,
    requested_at timestamptz(3) CHECK (isfinite(requested_at)),
    planned_by_staff_id uuid NOT NULL,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,request_id,revision),
    FOREIGN KEY (hospital_id,request_id) REFERENCES hospitalflow_transport.requests(hospital_id,request_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,pickup_department_id) REFERENCES hospitalflow_org.departments(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,pickup_department_id,pickup_ward_id) REFERENCES hospitalflow_org.wards(hospital_id,department_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,pickup_room_id) REFERENCES hospitalflow_org.rooms(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,destination_department_id) REFERENCES hospitalflow_org.departments(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,destination_department_id,destination_ward_id) REFERENCES hospitalflow_org.wards(hospital_id,department_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,destination_room_id) REFERENCES hospitalflow_org.rooms(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,destination_room_id,destination_bed_id) REFERENCES hospitalflow_org.beds(hospital_id,room_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,planned_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (pickup_room_id<>destination_room_id)
);

CREATE TABLE hospitalflow_transport.steps (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    request_id uuid NOT NULL,
    plan_revision integer NOT NULL,
    phase hospitalflow_transport.phase NOT NULL CHECK (phase<>'REQUESTED'),
    staff_id uuid NOT NULL,
    recipient_staff_id uuid,
    recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,request_id,phase),
    FOREIGN KEY (hospital_id,request_id,plan_revision) REFERENCES hospitalflow_transport.plans(hospital_id,request_id,revision) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,recipient_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((phase='HANDOVER_PENDING')=(recipient_staff_id IS NOT NULL)),
    CHECK (staff_id<>recipient_staff_id)
);

CREATE TABLE hospitalflow_transport.equipment_reservations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    request_id uuid NOT NULL,
    equipment_id uuid NOT NULL,
    reserved_by_staff_id uuid NOT NULL,
    reserved_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    released_by_staff_id uuid,
    released_at timestamptz(3),
    reason hospitalflow_transport.release_reason,
    FOREIGN KEY (hospital_id,request_id) REFERENCES hospitalflow_transport.requests(hospital_id,request_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,equipment_id) REFERENCES hospitalflow_transport.equipment_refs(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,reserved_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,released_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((released_at IS NULL)=(released_by_staff_id IS NULL) AND (released_at IS NULL)=(reason IS NULL)),
    CHECK (released_at IS NULL OR released_at>=reserved_at)
);
CREATE UNIQUE INDEX transport_one_equipment_holder ON hospitalflow_transport.equipment_reservations(hospital_id,equipment_id)
    WHERE released_at IS NULL;
CREATE UNIQUE INDEX transport_one_active_equipment ON hospitalflow_transport.equipment_reservations(hospital_id,request_id)
    WHERE released_at IS NULL;

CREATE TABLE hospitalflow_transport.destination_policies (
    room_id uuid PRIMARY KEY,
    hospital_id uuid NOT NULL,
    cleaning_category_id uuid NOT NULL,
    validity_seconds integer NOT NULL CHECK (validity_seconds>0),
    effective_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    version integer NOT NULL DEFAULT 0 CHECK (version>=0),
    FOREIGN KEY (hospital_id,room_id) REFERENCES hospitalflow_org.rooms(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,cleaning_category_id) REFERENCES hospitalflow_cleaning.categories(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_transport.prerequisite_checks (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    request_id uuid NOT NULL,
    plan_revision integer NOT NULL,
    checked_by_staff_id uuid NOT NULL,
    policy_version integer CHECK (policy_version>=0),
    satisfied boolean NOT NULL,
    cleaning_request_id uuid,
    checked_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (hospital_id,request_id,plan_revision) REFERENCES hospitalflow_transport.plans(hospital_id,request_id,revision) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,checked_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,cleaning_request_id) REFERENCES hospitalflow_cleaning.request_details(hospital_id,request_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (policy_version IS NOT NULL OR (satisfied AND cleaning_request_id IS NULL)),
    CHECK (cleaning_request_id IS NULL OR (satisfied AND policy_version IS NOT NULL)),
    CHECK (NOT satisfied OR policy_version IS NULL OR cleaning_request_id IS NOT NULL)
);
CREATE INDEX transport_checks_history_idx ON hospitalflow_transport.prerequisite_checks(hospital_id,request_id,checked_at);


INSERT INTO hospitalflow_workflow.request_categories(code,name,context_kind)
VALUES ('INTERNAL_TRANSPORT','Internal patient transport','PATIENT');

ALTER TABLE hospitalflow_workflow.workflow_events DROP CONSTRAINT workflow_events_domain_source_check;
ALTER TABLE hospitalflow_workflow.workflow_events ADD CONSTRAINT workflow_events_domain_source_check
    CHECK ((request_id IS NULL)=(event_type LIKE 'appointment.%' OR event_type LIKE 'ambulance.%'
        OR event_type LIKE 'emergency.%' OR event_type LIKE 'cleaning.config.%' OR event_type LIKE 'transport.config.%'));

CREATE FUNCTION hospitalflow_transport.authorize(allowed boolean)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF allowed IS DISTINCT FROM true THEN RAISE EXCEPTION 'Transport operation denied.' USING ERRCODE='42501'; END IF;
END;
$$;

CREATE FUNCTION hospitalflow_transport.require_state(allowed boolean,message text)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF allowed IS DISTINCT FROM true THEN RAISE EXCEPTION '%',message USING ERRCODE='23514'; END IF;
END;
$$;

CREATE FUNCTION hospitalflow_transport.require_version(actual integer,expected integer)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF expected IS NULL OR actual IS DISTINCT FROM expected THEN
        RAISE EXCEPTION 'Transport version conflict.' USING ERRCODE='40001';
    END IF;
END;
$$;

CREATE FUNCTION hospitalflow_transport.managed_request(h uuid,request_key uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (SELECT 1 FROM hospitalflow_workflow.service_requests r
        JOIN hospitalflow_workflow.request_categories c ON c.id=r.category_id
        WHERE r.hospital_id=h AND r.id=request_key AND c.code='INTERNAL_TRANSPORT');
$$;

CREATE OR REPLACE FUNCTION hospitalflow_cleaning.require_generic_request(h uuid, request_key uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_cleaning.authorize(NOT hospitalflow_cleaning.managed_request(h,request_key)
        AND NOT hospitalflow_transport.managed_request(h,request_key));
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

CREATE FUNCTION hospitalflow_transport.workflow_manager(r hospitalflow_workflow.service_requests, permission_code text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_appointments.in_department(r.hospital_id,hospitalflow_care.current_staff(r.hospital_id),r.source_department_id)
        AND hospitalflow_coordination.has_staff_permission(r.hospital_id,hospitalflow_care.current_staff(r.hospital_id),
            'TRANSPORT_COORDINATOR',CASE permission_code
                WHEN 'workflow.task.assign' THEN 'transport.task.assign'
                WHEN 'workflow.task.reassign' THEN 'transport.task.assign'
                WHEN 'workflow.task.cancel' THEN 'transport.request.cancel'
                WHEN 'workflow.request.cancel' THEN 'transport.request.cancel'
                WHEN 'workflow.request.complete' THEN 'transport.task.complete'
                WHEN 'workflow.task.escalation.resolve' THEN 'transport.escalation.manage'
            END);
$$;

CREATE FUNCTION hospitalflow_transport.eligible_worker(h uuid,worker uuid,dept uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_coordination.has_staff_permission(h,worker,'TRANSPORT_STAFF','transport.task.execute')
        AND hospitalflow_appointments.in_department(h,worker,dept);
$$;

CREATE FUNCTION hospitalflow_transport.worker_permission(
    r hospitalflow_workflow.service_requests,transport_permission text,generic_permission text
) RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN hospitalflow_transport.managed_request(r.hospital_id,r.id)
        THEN hospitalflow_coordination.has_staff_permission(r.hospital_id,hospitalflow_care.current_staff(r.hospital_id),
            'TRANSPORT_STAFF',transport_permission)
        ELSE hospitalflow_iam.has_hospital_permission(r.hospital_id,generic_permission) END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_workflow.can_manage(r hospitalflow_workflow.service_requests, permission text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN hospitalflow_transport.managed_request(r.hospital_id,r.id)
        THEN hospitalflow_transport.workflow_manager(r,permission)
        ELSE hospitalflow_iam.has_hospital_permission(r.hospital_id,permission) AND hospitalflow_workflow.manage_scope(r) END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_workflow.eligible_staff(
    r hospitalflow_workflow.service_requests,t hospitalflow_workflow.tasks,staff_key uuid
) RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN hospitalflow_transport.managed_request(r.hospital_id,r.id)
        THEN hospitalflow_transport.eligible_worker(r.hospital_id,staff_key,t.department_id)
        WHEN EXISTS (SELECT 1 FROM hospitalflow_coordination.reviews c WHERE c.doctor_task_id=t.id)
        THEN hospitalflow_coordination.eligible_doctor(r,staff_key)
        ELSE hospitalflow_workflow.ordinary_eligible_staff(r,t,staff_key) AND (
            NOT EXISTS (SELECT 1 FROM hospitalflow_coordination.follow_ups f WHERE f.task_id=t.id)
            OR hospitalflow_coordination.has_staff_permission(r.hospital_id,staff_key,'NURSE','nursing.follow.up.execute')
            OR hospitalflow_coordination.has_staff_permission(r.hospital_id,staff_key,'HEAD_NURSE','nursing.follow.up.execute')
        ) END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_workflow.respond_assignment_internal(
    h uuid, assignment_key uuid, accept_offer boolean, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    a hospitalflow_workflow.task_assignments%ROWTYPE;
    t hospitalflow_workflow.tasks%ROWTYPE;
    r hospitalflow_workflow.service_requests%ROWTYPE;
    result uuid;
BEGIN
    SELECT * INTO a FROM hospitalflow_workflow.task_assignments WHERE hospital_id = h AND id = assignment_key;
    r := hospitalflow_workflow.task_parent(h, a.task_id);
    SELECT * INTO STRICT a FROM hospitalflow_workflow.task_assignments WHERE id = assignment_key;
    SELECT * INTO STRICT t FROM hospitalflow_workflow.tasks WHERE id = a.task_id;
    IF accept_offer IS NULL OR NOT hospitalflow_transport.worker_permission(r,'transport.task.accept',
            CASE WHEN accept_offer THEN 'workflow.task.accept' ELSE 'workflow.task.reject' END)
       OR a.staff_id IS DISTINCT FROM hospitalflow_care.current_staff(h)
       OR NOT hospitalflow_workflow.eligible_staff(r, t, a.staff_id)
    THEN RAISE EXCEPTION 'Workflow operation denied.' USING ERRCODE = '42501'; END IF;
    result := hospitalflow_workflow.claim(h,'respond_assignment',retry_key,jsonb_build_array(assignment_key, accept_offer, expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_workflow.require_version(r.status, t.version, expected);
    IF a.status <> 'OFFERED' OR t.status <> 'ASSIGNED' THEN
        RAISE EXCEPTION 'Assignment is no longer awaiting a response.' USING ERRCODE = '23514';
    END IF;
    UPDATE hospitalflow_workflow.task_assignments SET
        status = CASE WHEN accept_offer THEN 'ACCEPTED'::hospitalflow_workflow.assignment_status ELSE 'REJECTED' END,
        ended_at = CASE WHEN NOT accept_offer THEN GREATEST(clock_timestamp(), a.created_at) END
    WHERE id = assignment_key;
    UPDATE hospitalflow_workflow.tasks SET
        status = CASE WHEN accept_offer THEN 'ACCEPTED'::hospitalflow_workflow.task_status ELSE 'PENDING' END,
        version = version + 1 WHERE id = t.id;
    RETURN hospitalflow_workflow.retain_result(h, 'respond_assignment', retry_key, assignment_key);
END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_workflow.advance_task_internal(
    h uuid, task_key uuid, action text, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    r hospitalflow_workflow.service_requests := hospitalflow_workflow.task_parent(h, task_key);
    t hospitalflow_workflow.tasks%ROWTYPE;
    a hospitalflow_workflow.task_assignments%ROWTYPE;
    next_status hospitalflow_workflow.task_status;
    answer uuid;
BEGIN
    SELECT * INTO STRICT t FROM hospitalflow_workflow.tasks WHERE id = task_key;
    SELECT * INTO a FROM hospitalflow_workflow.task_assignments
    WHERE task_id = task_key AND (ended_at IS NULL OR status = 'FINISHED')
    ORDER BY ended_at NULLS FIRST LIMIT 1;
    IF action = 'CANCEL' THEN
        IF NOT hospitalflow_workflow.can_manage(r, 'workflow.task.cancel') THEN
            RAISE EXCEPTION 'Workflow operation denied.' USING ERRCODE = '42501'; END IF;
    ELSIF action IS NULL OR action NOT IN ('START','SUBMIT','COMPLETE')
       OR NOT hospitalflow_transport.worker_permission(r,'transport.task.execute','workflow.task.execute')
       OR a.staff_id IS DISTINCT FROM hospitalflow_care.current_staff(h)
       OR NOT hospitalflow_workflow.eligible_staff(r, t, a.staff_id)
    THEN RAISE EXCEPTION 'Workflow operation denied.' USING ERRCODE = '42501'; END IF;

    answer := hospitalflow_workflow.claim(h,'advance_task',retry_key,jsonb_build_array(task_key, action, expected));
    IF answer IS NOT NULL THEN RETURN answer; END IF;
    PERFORM hospitalflow_workflow.require_version(r.status, t.version, expected);
    IF action <> 'CANCEL' AND a.status IS DISTINCT FROM 'ACCEPTED' THEN
        RAISE EXCEPTION 'An accepted assignment is required.' USING ERRCODE = '23514'; END IF;
    IF action = 'START' AND t.status = 'ACCEPTED' AND NOT hospitalflow_workflow.blocked(task_key,true) THEN
        next_status := 'IN_PROGRESS';
    ELSIF action = 'SUBMIT' AND t.status = 'IN_PROGRESS' AND t.requires_verification
          AND NOT hospitalflow_workflow.blocked(task_key,false) THEN
        INSERT INTO hospitalflow_workflow.task_verifications(hospital_id, task_id, submitted_by_staff_id)
        VALUES (h, task_key, a.staff_id);
        next_status := 'PENDING_VERIFICATION';
    ELSIF action = 'COMPLETE' AND (t.status = 'VERIFIED' OR (t.status = 'IN_PROGRESS' AND NOT t.requires_verification))
          AND NOT hospitalflow_workflow.blocked(task_key,false)
          AND NOT EXISTS (SELECT 1 FROM hospitalflow_workflow.task_escalations x WHERE x.task_id = task_key AND x.resolved_at IS NULL) THEN
        UPDATE hospitalflow_workflow.task_assignments SET status = 'FINISHED', ended_at = GREATEST(clock_timestamp(), a.created_at)
        WHERE id = a.id;
        next_status := 'COMPLETED';
    ELSIF action = 'CANCEL' AND t.status NOT IN ('COMPLETED','CANCELLED')
          AND NOT EXISTS (SELECT 1 FROM hospitalflow_workflow.task_escalations x WHERE x.task_id = task_key AND x.resolved_at IS NULL) THEN
        UPDATE hospitalflow_workflow.task_assignments x SET status = 'REVOKED', ended_at = GREATEST(clock_timestamp(), x.created_at)
        WHERE x.task_id = task_key AND x.ended_at IS NULL;
        UPDATE hospitalflow_workflow.task_verifications v SET status = 'VOIDED',
          decided_by_membership_id = hospitalflow_workflow.member(h), decided_at = GREATEST(clock_timestamp(), v.created_at)
        WHERE v.task_id = task_key AND v.status = 'PENDING';
        next_status := 'CANCELLED';
    ELSE
        RAISE EXCEPTION 'Task action is blocked by state, dependency, verification or escalation.' USING ERRCODE = '23514';
    END IF;
    UPDATE hospitalflow_workflow.tasks SET status = next_status, version = version + 1 WHERE id = task_key;
    RETURN hospitalflow_workflow.retain_result(h, 'advance_task', retry_key, task_key);
END;
$$;

CREATE FUNCTION hospitalflow_transport.encounter_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NEW.status IN ('COMPLETED','CANCELLED') AND OLD.status IS DISTINCT FROM NEW.status
        AND EXISTS (SELECT 1 FROM hospitalflow_transport.journeys j WHERE j.hospital_id=OLD.hospital_id
            AND j.encounter_id=OLD.id AND j.taken_at IS NOT NULL AND j.released_at IS NULL)
    THEN RAISE EXCEPTION 'Resolve outstanding internal transport responsibility before closing the encounter.' USING ERRCODE='23514'; END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER transport_encounter_guard BEFORE UPDATE OF status ON hospitalflow_care.encounters
FOR EACH ROW EXECUTE FUNCTION hospitalflow_transport.encounter_guard();

ALTER FUNCTION hospitalflow_care.move_encounter(uuid,uuid,uuid,uuid,uuid,uuid,uuid) RENAME TO move_encounter_internal;
REVOKE ALL ON FUNCTION hospitalflow_care.move_encounter_internal(uuid,uuid,uuid,uuid,uuid,uuid,uuid)
FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;

CREATE FUNCTION hospitalflow_care.move_encounter(
    h uuid,encounter_key uuid,target_department uuid,target_ward uuid,target_room uuid,target_bed uuid,expected_location uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM 1 FROM hospitalflow_care.encounters e WHERE e.hospital_id=h AND e.id=encounter_key FOR UPDATE;
    IF hospitalflow_care.can_care(h,encounter_key,'encounter.location.manage') AND EXISTS (
        SELECT 1 FROM hospitalflow_transport.journeys j
        WHERE j.hospital_id=h AND j.encounter_id=encounter_key AND j.taken_at IS NOT NULL AND j.released_at IS NULL
    ) THEN RAISE EXCEPTION 'An active internal transport protects the allocated care location.' USING ERRCODE='23514'; END IF;
    RETURN hospitalflow_care.move_encounter_internal(h,encounter_key,target_department,target_ward,target_room,target_bed,expected_location);
END;
$$;
REVOKE ALL ON FUNCTION hospitalflow_care.move_encounter(uuid,uuid,uuid,uuid,uuid,uuid,uuid)
FROM PUBLIC,hospitalflow_identity_sync,anon,authenticated;
GRANT EXECUTE ON FUNCTION hospitalflow_care.move_encounter(uuid,uuid,uuid,uuid,uuid,uuid,uuid) TO hospitalflow_runtime;

CREATE OR REPLACE FUNCTION hospitalflow_coordination.participant(
    r hospitalflow_workflow.service_requests, task_key uuid, permission_code text, doctor boolean
) RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    actor uuid := hospitalflow_care.current_staff(r.hospital_id);
    t hospitalflow_workflow.tasks%ROWTYPE;
BEGIN
    SELECT * INTO t FROM hospitalflow_workflow.tasks WHERE hospital_id=r.hospital_id AND request_id=r.id AND id=task_key;
    IF actor IS NULL OR t.id IS NULL OR r.patient_id IS NULL
        OR hospitalflow_transport.managed_request(r.hospital_id,r.id) THEN
        RAISE EXCEPTION 'Clinical coordination operation denied.' USING ERRCODE='42501';
    END IF;
    PERFORM hospitalflow_coordination.lock_encounter(r);
    PERFORM hospitalflow_care.lock_active_staff(r.hospital_id,actor);
    IF NOT hospitalflow_iam.has_hospital_permission(r.hospital_id,permission_code)
       OR NOT hospitalflow_care.can_care(r.hospital_id,r.encounter_id,'encounter.read.assigned')
       OR NOT hospitalflow_workflow.eligible_staff(r,t,actor)
       OR (doctor AND NOT hospitalflow_coordination.has_staff_permission(r.hospital_id,actor,'DOCTOR',permission_code))
       OR (NOT doctor AND NOT (
          hospitalflow_coordination.has_staff_permission(r.hospital_id,actor,'NURSE',permission_code)
          OR hospitalflow_coordination.has_staff_permission(r.hospital_id,actor,'HEAD_NURSE',permission_code)))
       OR NOT EXISTS (SELECT 1 FROM hospitalflow_workflow.task_assignments a WHERE a.task_id=task_key
           AND a.hospital_id=r.hospital_id AND a.staff_id=actor AND a.status='ACCEPTED' AND a.ended_at IS NULL)
    THEN RAISE EXCEPTION 'Clinical coordination operation denied.' USING ERRCODE='42501'; END IF;
    RETURN actor;
END;
$$;


CREATE FUNCTION hospitalflow_transport.event(
    h uuid, request_key uuid, resource uuid, kind text, facts jsonb DEFAULT '{}'::jsonb
) RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE event_key uuid;
BEGIN
    INSERT INTO hospitalflow_workflow.workflow_events(hospital_id,request_id,resource_id,actor_auth_user_id,event_type,details)
    VALUES(h,request_key,resource,hospitalflow_iam.auth_subject(),'transport.'||kind,
        facts||jsonb_build_object('transaction',pg_current_xact_id()::text)) RETURNING id INTO event_key;
    INSERT INTO hospitalflow_workflow.outbox(event_id,hospital_id,event_type,payload)
    VALUES(event_key,h,'transport.'||kind,jsonb_strip_nulls(jsonb_build_object('requestId',request_key,'resourceId',resource)));
END;
$$;

CREATE FUNCTION hospitalflow_transport.lock_encounter(h uuid,encounter_key uuid,patient_key uuid)
RETURNS hospitalflow_care.encounters LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE e hospitalflow_care.encounters%ROWTYPE;
BEGIN
    PERFORM hospitalflow_transport.authorize(hospitalflow_care.current_staff(h) IS NOT NULL);
    SELECT * INTO e FROM hospitalflow_care.encounters WHERE hospital_id=h AND id=encounter_key AND patient_id=patient_key FOR UPDATE;
    PERFORM hospitalflow_transport.authorize(e.id IS NOT NULL);
    RETURN e;
END;
$$;

CREATE FUNCTION hospitalflow_transport.lock_request(h uuid,request_key uuid)
RETURNS hospitalflow_transport.requests LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_transport.requests%ROWTYPE;
BEGIN
    SELECT * INTO d FROM hospitalflow_transport.requests WHERE hospital_id=h AND request_id=request_key;
    PERFORM hospitalflow_transport.authorize(d.request_id IS NOT NULL);
    PERFORM hospitalflow_transport.lock_encounter(h,d.encounter_id,d.patient_id);
    PERFORM hospitalflow_workflow.lock_request(h,d.request_id);
    SELECT * INTO STRICT d FROM hospitalflow_transport.requests WHERE hospital_id=h AND request_id=request_key FOR UPDATE;
    RETURN d;
END;
$$;

CREATE FUNCTION hospitalflow_transport.plan(d hospitalflow_transport.requests)
RETURNS hospitalflow_transport.plans LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT p FROM hospitalflow_transport.plans p
    WHERE p.hospital_id=d.hospital_id AND p.request_id=d.request_id AND p.revision=d.plan_revision;
$$;

CREATE FUNCTION hospitalflow_transport.task(d hospitalflow_transport.requests)
RETURNS hospitalflow_workflow.tasks LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT t FROM hospitalflow_workflow.tasks t WHERE t.hospital_id=d.hospital_id AND t.id=d.task_id;
$$;

CREATE FUNCTION hospitalflow_transport.journey(d hospitalflow_transport.requests)
RETURNS hospitalflow_transport.journeys LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT j FROM hospitalflow_transport.journeys j WHERE j.hospital_id=d.hospital_id AND j.id=d.journey_id;
$$;

CREATE FUNCTION hospitalflow_transport.require_active(h uuid,encounter_key uuid,patient_key uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM 1 FROM hospitalflow_care.encounters e
    JOIN hospitalflow_care.patients p ON p.hospital_id=e.hospital_id AND p.id=e.patient_id
    WHERE e.hospital_id=h AND e.id=encounter_key AND e.patient_id=patient_key AND e.status='ACTIVE' AND p.status='ACTIVE'
    FOR SHARE OF p;
    PERFORM hospitalflow_transport.require_state(FOUND,'An active matching patient and encounter are required.');
END;
$$;

CREATE FUNCTION hospitalflow_transport.allocation(h uuid,encounter_key uuid,expected_location uuid)
RETURNS hospitalflow_care.encounter_locations LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE l hospitalflow_care.encounter_locations%ROWTYPE;
BEGIN
    SELECT * INTO l FROM hospitalflow_care.encounter_locations WHERE hospital_id=h AND encounter_id=encounter_key AND ended_at IS NULL;
    IF l.id IS DISTINCT FROM expected_location THEN
        RAISE EXCEPTION 'Allocated pickup context has changed.' USING ERRCODE='40001';
    END IF;
    PERFORM hospitalflow_transport.require_state(l.id IS NOT NULL AND l.room_id IS NOT NULL AND l.department_id IS NOT NULL,
        'Transport requires an allocated room and department.');
    RETURN l;
END;
$$;

CREATE FUNCTION hospitalflow_transport.location(h uuid,room_key uuid,bed_key uuid DEFAULT NULL)
RETURNS hospitalflow_org.room_assignments LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE map hospitalflow_org.room_assignments%ROWTYPE;
BEGIN
    SELECT a.* INTO map FROM hospitalflow_org.room_assignments a
    JOIN hospitalflow_org.rooms r ON r.hospital_id=a.hospital_id AND r.id=a.room_id
    JOIN hospitalflow_org.floors f ON f.hospital_id=r.hospital_id AND f.id=r.floor_id
    JOIN hospitalflow_org.buildings b ON b.hospital_id=f.hospital_id AND b.id=f.building_id
    JOIN hospitalflow_org.departments d ON d.hospital_id=a.hospital_id AND d.id=a.department_id
    WHERE a.hospital_id=h AND a.room_id=room_key AND r.status='ACTIVE' AND f.status='ACTIVE'
        AND b.status='ACTIVE' AND d.status='ACTIVE'
        AND (a.ward_id IS NULL OR EXISTS (SELECT 1 FROM hospitalflow_org.wards w
            WHERE w.hospital_id=h AND w.department_id=d.id AND w.id=a.ward_id AND w.status='ACTIVE' FOR SHARE))
    FOR SHARE OF a,r,f,b,d;
    PERFORM hospitalflow_transport.require_state(map.room_id IS NOT NULL AND (bed_key IS NULL OR EXISTS (
        SELECT 1 FROM hospitalflow_org.beds b WHERE b.hospital_id=h AND b.room_id=room_key
            AND b.id=bed_key AND b.status='ACTIVE'
    )),'Transport location requires active matching hospital topology.');
    RETURN map;
END;
$$;

CREATE FUNCTION hospitalflow_transport.clinician(h uuid,dept uuid,encounter_key uuid,permission_code text,care_permission text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_cleaning.staff_actor(h,dept,ARRAY['DOCTOR','NURSE','HEAD_NURSE'],permission_code);
BEGIN
    IF care_permission IS NOT NULL THEN
        PERFORM hospitalflow_transport.authorize(hospitalflow_care.can_care(h,encounter_key,care_permission));
        PERFORM 1 FROM hospitalflow_care.care_team_assignments a
        WHERE a.hospital_id=h AND a.encounter_id=encounter_key AND a.staff_id=actor AND a.ended_at IS NULL FOR SHARE;
        PERFORM hospitalflow_transport.authorize(FOUND);
        PERFORM hospitalflow_transport.authorize(hospitalflow_care.can_care(h,encounter_key,care_permission));
    END IF;
    RETURN actor;
END;
$$;

CREATE FUNCTION hospitalflow_transport.coordinator(p hospitalflow_transport.plans,permission_code text)
RETURNS uuid LANGUAGE sql SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_cleaning.staff_actor(p.hospital_id,p.pickup_department_id,ARRAY['TRANSPORT_COORDINATOR'],permission_code);
$$;

CREATE FUNCTION hospitalflow_transport.worker(d hospitalflow_transport.requests,p hospitalflow_transport.plans,permission_code text)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_cleaning.staff_actor(d.hospital_id,p.pickup_department_id,ARRAY['TRANSPORT_STAFF'],permission_code);
BEGIN
    PERFORM hospitalflow_transport.authorize(d.worker_staff_id=actor AND EXISTS (
        SELECT 1 FROM hospitalflow_workflow.task_assignments a WHERE a.hospital_id=d.hospital_id AND a.task_id=d.task_id
            AND a.staff_id=actor AND (a.status='ACCEPTED' AND a.ended_at IS NULL OR d.phase='COMPLETED' AND a.status='FINISHED')
    ));
    RETURN actor;
END;
$$;

CREATE FUNCTION hospitalflow_transport.configure_mode(h uuid,code_value hospitalflow_transport.mode_code,enabled boolean,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE m hospitalflow_transport.modes%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_cleaning.staff_actor(h,NULL,ARRAY['HOSPITAL_ADMIN'],'transport.mode.manage');
    SELECT * INTO m FROM hospitalflow_transport.modes WHERE hospital_id=h AND code=code_value FOR UPDATE;
    result := hospitalflow_workflow.claim(h,'transport_mode',retry_key,jsonb_build_array(code_value,enabled,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_transport.require_version(COALESCE(m.version,0),expected);
    IF m.id IS NULL THEN
        INSERT INTO hospitalflow_transport.modes(hospital_id,code,equipment_kind,active)
        VALUES(h,code_value,CASE code_value
            WHEN 'WHEELCHAIR' THEN 'WHEELCHAIR'::hospitalflow_transport.equipment_kind
            WHEN 'STRETCHER' THEN 'STRETCHER'::hospitalflow_transport.equipment_kind
            WHEN 'BED_TRANSPORT' THEN 'TRANSPORT_BED'::hospitalflow_transport.equipment_kind END,
            enabled) RETURNING id INTO result;
    ELSE
        PERFORM hospitalflow_transport.require_state(enabled OR NOT EXISTS (
            SELECT 1 FROM hospitalflow_transport.requests d WHERE d.hospital_id=h AND d.mode_id=m.id
                AND d.phase NOT IN ('REQUESTED','COMPLETED','CANCELLED')
        ),'Mode cannot be disabled during active physical transport.');
        UPDATE hospitalflow_transport.modes SET active=enabled,version=version+1 WHERE id=m.id RETURNING id INTO result;
    END IF;
    PERFORM hospitalflow_transport.event(h,NULL,result,'config.mode',jsonb_build_object('active',enabled));
    RETURN hospitalflow_workflow.retain_result(h,'transport_mode',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_transport.configure_equipment(
    h uuid,reference_value text,kind_value hospitalflow_transport.equipment_kind,
    enabled boolean,available_value boolean,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE e hospitalflow_transport.equipment_refs%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_cleaning.staff_actor(h,NULL,ARRAY['HOSPITAL_ADMIN'],'transport.equipment.manage');
    SELECT * INTO e FROM hospitalflow_transport.equipment_refs WHERE hospital_id=h AND reference=reference_value FOR UPDATE;
    result := hospitalflow_workflow.claim(h,'transport_equipment',retry_key,jsonb_build_array(reference_value,kind_value,enabled,available_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_transport.require_version(COALESCE(e.version,0),expected);
    IF e.id IS NULL THEN
        INSERT INTO hospitalflow_transport.equipment_refs(hospital_id,reference,kind,active,available)
        VALUES(h,reference_value,kind_value,enabled,available_value) RETURNING id INTO result;
    ELSE
        PERFORM hospitalflow_transport.require_state(e.kind=kind_value AND (enabled AND available_value OR NOT EXISTS (
            SELECT 1 FROM hospitalflow_transport.equipment_reservations x
            WHERE x.hospital_id=h AND x.equipment_id=e.id AND x.released_at IS NULL
        )),'An active reservation protects the equipment reference.');
        UPDATE hospitalflow_transport.equipment_refs SET active=enabled,available=available_value,version=version+1
        WHERE id=e.id RETURNING id INTO result;
    END IF;
    PERFORM hospitalflow_transport.event(h,NULL,result,'config.equipment',jsonb_build_object('active',enabled,'available',available_value));
    RETURN hospitalflow_workflow.retain_result(h,'transport_equipment',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_transport.configure_destination(
    h uuid,room_key uuid,category_key uuid,valid_seconds integer,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE policy hospitalflow_transport.destination_policies%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_cleaning.staff_actor(h,NULL,ARRAY['HOSPITAL_ADMIN'],'transport.readiness.manage');
    PERFORM hospitalflow_transport.location(h,room_key);
    SELECT * INTO policy FROM hospitalflow_transport.destination_policies WHERE hospital_id=h AND room_id=room_key FOR UPDATE;
    result := hospitalflow_workflow.claim(h,'transport_policy',retry_key,jsonb_build_array(room_key,category_key,valid_seconds,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_transport.require_version(COALESCE(policy.version,0),expected);
    PERFORM 1 FROM hospitalflow_cleaning.categories c WHERE c.hospital_id=h AND c.id=category_key AND c.active AND c.code='ROOM_CLEANING' FOR SHARE;
    PERFORM hospitalflow_transport.require_state(FOUND,'Destination policy requires an active local room-cleaning category.');
    IF policy.room_id IS NULL THEN
        INSERT INTO hospitalflow_transport.destination_policies(room_id,hospital_id,cleaning_category_id,validity_seconds)
        VALUES(room_key,h,category_key,valid_seconds);
    ELSE
        UPDATE hospitalflow_transport.destination_policies SET cleaning_category_id=category_key,validity_seconds=valid_seconds,
            effective_at=clock_timestamp(),version=version+1 WHERE hospital_id=h AND room_id=room_key;
    END IF;
    PERFORM hospitalflow_transport.event(h,NULL,room_key,'config.destination',
        jsonb_build_object('categoryId',category_key,'validitySeconds',valid_seconds));
    RETURN hospitalflow_workflow.retain_result(h,'transport_policy',retry_key,room_key);
END;
$$;


CREATE FUNCTION hospitalflow_transport.record_prerequisite(d hospitalflow_transport.requests,p hospitalflow_transport.plans,actor uuid)
RETURNS hospitalflow_transport.prerequisite_checks LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE policy hospitalflow_transport.destination_policies%ROWTYPE;
    category hospitalflow_cleaning.categories%ROWTYPE;
    template hospitalflow_cleaning.checklist_templates%ROWTYPE;
    proof uuid;
    result hospitalflow_transport.prerequisite_checks%ROWTYPE;
    boundary timestamptz := clock_timestamp();
BEGIN
    SELECT * INTO policy FROM hospitalflow_transport.destination_policies dp
    WHERE dp.hospital_id=d.hospital_id AND dp.room_id=p.destination_room_id FOR SHARE;
    IF policy.room_id IS NOT NULL THEN
        SELECT * INTO category FROM hospitalflow_cleaning.categories
        WHERE hospital_id=d.hospital_id AND id=policy.cleaning_category_id AND active FOR SHARE;
        SELECT * INTO template FROM hospitalflow_cleaning.checklist_templates
        WHERE hospital_id=d.hospital_id AND category_id=category.id FOR SHARE;
        SELECT CASE WHEN v.status='APPROVED' AND wr.status='COMPLETED' AND t.status='COMPLETED'
                    THEN cd.request_id END INTO proof
        FROM hospitalflow_cleaning.request_details cd
        JOIN hospitalflow_cleaning.checklist_revisions cr ON cr.hospital_id=cd.hospital_id AND cr.id=cd.revision_id
        JOIN hospitalflow_workflow.service_requests wr ON wr.hospital_id=cd.hospital_id AND wr.id=cd.request_id
        JOIN hospitalflow_workflow.tasks t ON t.hospital_id=cd.hospital_id AND t.id=cd.task_id
        JOIN hospitalflow_cleaning.submissions s ON s.hospital_id=cd.hospital_id AND s.task_id=t.id
        JOIN hospitalflow_workflow.task_verifications v ON v.hospital_id=s.hospital_id AND v.task_id=s.task_id AND v.id=s.verification_id
        WHERE cd.hospital_id=d.hospital_id AND cd.room_id=p.destination_room_id AND cd.department_id=p.destination_department_id
            AND cd.category_id=category.id AND cr.template_id=template.id AND cr.revision=template.version
            AND v.status IN ('APPROVED','REJECTED')
            AND v.decided_at BETWEEN GREATEST(policy.effective_at,boundary-make_interval(secs=>policy.validity_seconds)) AND boundary
        ORDER BY v.decided_at DESC,(v.status='APPROVED' AND wr.status='COMPLETED' AND t.status='COMPLETED'),cd.request_id
        LIMIT 1;
    END IF;
    INSERT INTO hospitalflow_transport.prerequisite_checks(
        hospital_id,request_id,plan_revision,checked_by_staff_id,policy_version,satisfied,cleaning_request_id)
    VALUES(d.hospital_id,d.request_id,p.revision,actor,policy.version,policy.room_id IS NULL OR proof IS NOT NULL,proof)
    RETURNING * INTO result;
    PERFORM hospitalflow_transport.event(d.hospital_id,d.request_id,result.id,'prerequisite.evaluated',
        jsonb_build_object('satisfied',result.satisfied,'policyVersion',policy.version));
    RETURN result;
END;
$$;

CREATE FUNCTION hospitalflow_transport.require_destination(d hospitalflow_transport.requests,p hospitalflow_transport.plans,actor uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE map hospitalflow_org.room_assignments := hospitalflow_transport.location(d.hospital_id,p.destination_room_id,p.destination_bed_id);
    proof hospitalflow_transport.prerequisite_checks;
BEGIN
    PERFORM hospitalflow_transport.require_state(
        map.department_id=p.destination_department_id AND map.ward_id IS NOT DISTINCT FROM p.destination_ward_id,
        'Destination topology changed.');
    PERFORM hospitalflow_transport.require_state(NOT EXISTS (
        SELECT 1 FROM hospitalflow_emergency.room_reservations x WHERE x.hospital_id=d.hospital_id
          AND x.room_id=p.destination_room_id AND x.released_at IS NULL
    ),'Destination is reserved by emergency coordination.');
    PERFORM hospitalflow_transport.require_state(d.kind<>'PERMANENT' OR NOT EXISTS (
        SELECT 1 FROM hospitalflow_care.encounter_locations l WHERE l.hospital_id=d.hospital_id
          AND l.bed_id=p.destination_bed_id AND l.ended_at IS NULL AND l.encounter_id<>d.encounter_id
    ),'Destination bed is occupied.');
    proof := hospitalflow_transport.record_prerequisite(d,p,actor);
    PERFORM hospitalflow_transport.require_state(proof.satisfied,'Configured destination cleaning evidence is missing or invalid.');
END;
$$;

CREATE FUNCTION hospitalflow_transport.write_plan(
    d hospitalflow_transport.requests,pickup hospitalflow_org.room_assignments,destination hospitalflow_org.room_assignments,
    bed_key uuid,requested_time timestamptz,actor uuid,revision_value integer
) RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE result uuid;
BEGIN
    INSERT INTO hospitalflow_transport.plans(hospital_id,request_id,revision,pickup_department_id,pickup_ward_id,pickup_room_id,
        destination_department_id,destination_ward_id,destination_room_id,destination_bed_id,requested_at,planned_by_staff_id)
    VALUES(d.hospital_id,d.request_id,revision_value,pickup.department_id,pickup.ward_id,pickup.room_id,
        destination.department_id,destination.ward_id,destination.room_id,bed_key,requested_time,actor)
    RETURNING id INTO result;
    RETURN result;
END;
$$;

CREATE FUNCTION hospitalflow_transport.open_transport(
    j hospitalflow_transport.journeys,pickup hospitalflow_org.room_assignments,destination hospitalflow_org.room_assignments,
    bed_key uuid,mode_key uuid,kind_value hospitalflow_transport.transport_kind,purpose_value hospitalflow_transport.purpose,
    return_key uuid,requested_time timestamptz,actor uuid
) RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_transport.requests%ROWTYPE;
    request_key uuid;
    task_key uuid;
BEGIN
    PERFORM 1 FROM hospitalflow_transport.modes m WHERE m.hospital_id=j.hospital_id AND m.id=mode_key AND m.active FOR SHARE;
    PERFORM hospitalflow_transport.require_state(FOUND,'A configured active local transport mode is required.');
    INSERT INTO hospitalflow_workflow.service_requests(hospital_id,category_id,originator_membership_id,patient_id,
        encounter_id,source_department_id,room_id)
    SELECT j.hospital_id,c.id,hospitalflow_workflow.member(j.hospital_id),j.patient_id,j.encounter_id,pickup.department_id,pickup.room_id
    FROM hospitalflow_workflow.request_categories c WHERE c.code='INTERNAL_TRANSPORT' RETURNING id INTO request_key;
    INSERT INTO hospitalflow_workflow.tasks(hospital_id,request_id,code,department_id)
    VALUES(j.hospital_id,request_key,'INTERNAL_MOVE',pickup.department_id) RETURNING id INTO task_key;
    INSERT INTO hospitalflow_transport.requests(request_id,hospital_id,patient_id,encounter_id,journey_id,task_id,mode_id,kind,purpose,return_of_id)
    VALUES(request_key,j.hospital_id,j.patient_id,j.encounter_id,j.id,task_key,mode_key,kind_value,purpose_value,return_key)
    RETURNING * INTO d;
    PERFORM hospitalflow_transport.write_plan(d,pickup,destination,bed_key,requested_time,actor,1);
    -- Closing or relocating from an older snapshot must retry after a request is opened.
    UPDATE hospitalflow_care.encounters SET updated_at=GREATEST(updated_at,clock_timestamp())
    WHERE hospital_id=j.hospital_id AND id=j.encounter_id;
    PERFORM hospitalflow_transport.event(j.hospital_id,request_key,request_key,
        CASE WHEN return_key IS NULL THEN 'request.created' ELSE 'return.created' END);
    RETURN request_key;
END;
$$;

CREATE FUNCTION hospitalflow_transport.create_request(
    h uuid,patient_key uuid,encounter_key uuid,expected_location uuid,destination_room uuid,destination_bed uuid,
    mode_key uuid,kind_value hospitalflow_transport.transport_kind,purpose_value hospitalflow_transport.purpose,
    requested_time timestamptz,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE e hospitalflow_care.encounters := hospitalflow_transport.lock_encounter(h,encounter_key,patient_key);
    l hospitalflow_care.encounter_locations%ROWTYPE;
    j hospitalflow_transport.journeys%ROWTYPE;
    pickup hospitalflow_org.room_assignments;
    destination hospitalflow_org.room_assignments;
    actor uuid;
    result uuid;
BEGIN
    SELECT * INTO l FROM hospitalflow_care.encounter_locations WHERE hospital_id=h AND encounter_id=e.id AND id=expected_location;
    PERFORM hospitalflow_transport.authorize(l.id IS NOT NULL AND l.department_id IS NOT NULL);
    actor := hospitalflow_transport.clinician(h,l.department_id,e.id,'transport.request.create','encounter.read.assigned');
    PERFORM hospitalflow_transport.require_state(requested_time IS NULL OR isfinite(requested_time),'Requested time must be finite.');
    result := hospitalflow_workflow.claim(h,'transport_create',retry_key,jsonb_build_array(patient_key,encounter_key,expected_location,
        destination_room,destination_bed,mode_key,kind_value,purpose_value,hospitalflow_ambulance.utc_text(requested_time)));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_transport.require_active(h,e.id,e.patient_id);
    PERFORM hospitalflow_transport.require_state(kind_value IS NOT NULL AND purpose_value IS NOT NULL AND purpose_value<>'RETURN'
       AND (kind_value='PERMANENT' OR destination_bed IS NULL),'The transport type, purpose and destination must agree.');
    l := hospitalflow_transport.allocation(h,e.id,expected_location);
    pickup := hospitalflow_transport.location(h,l.room_id,l.bed_id);
    destination := hospitalflow_transport.location(h,destination_room,destination_bed);
    PERFORM hospitalflow_transport.require_state(pickup.department_id=l.department_id AND pickup.ward_id IS NOT DISTINCT FROM l.ward_id
        AND (kind_value<>'PERMANENT' OR l.bed_id IS NULL OR destination_bed IS NOT NULL),
        'Allocated context differs or a permanent bed transfer needs a destination bed.');
    INSERT INTO hospitalflow_transport.journeys(hospital_id,patient_id,encounter_id,allocated_location_id)
    VALUES(h,e.patient_id,e.id,l.id) RETURNING * INTO j;
    result := hospitalflow_transport.open_transport(j,pickup,destination,destination_bed,mode_key,kind_value,purpose_value,NULL,requested_time,actor);
    RETURN hospitalflow_workflow.retain_result(h,'transport_create',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_transport.reschedule(
    h uuid,request_key uuid,destination_room uuid,destination_bed uuid,new_time timestamptz,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_transport.requests := hospitalflow_transport.lock_request(h,request_key);
    p hospitalflow_transport.plans := hospitalflow_transport.plan(d);
    actor uuid := hospitalflow_transport.coordinator(p,'transport.request.reschedule');
    j hospitalflow_transport.journeys := hospitalflow_transport.journey(d);
    l hospitalflow_care.encounter_locations;
    pickup hospitalflow_org.room_assignments;
    destination hospitalflow_org.room_assignments;
    revision_key uuid;
    result uuid;
BEGIN
    PERFORM hospitalflow_transport.require_state(new_time IS NULL OR isfinite(new_time),'Requested time must be finite.');
    result := hospitalflow_workflow.claim(h,'transport_reschedule',retry_key,
        jsonb_build_array(request_key,destination_room,destination_bed,hospitalflow_ambulance.utc_text(new_time),expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_transport.require_version(d.version,expected);
    PERFORM hospitalflow_transport.require_state(d.phase='REQUESTED' AND (new_time IS NULL OR new_time>=statement_timestamp())
        AND (d.return_of_id IS NULL OR destination_room=p.destination_room_id AND destination_bed IS NOT DISTINCT FROM p.destination_bed_id)
        AND (d.kind='PERMANENT' OR destination_bed IS NULL OR d.return_of_id IS NOT NULL),
        'Rescheduling is limited to planned work and the original return destination.');
    PERFORM hospitalflow_transport.require_active(h,d.encounter_id,d.patient_id);
    l := hospitalflow_transport.allocation(h,d.encounter_id,j.allocated_location_id);
    PERFORM hospitalflow_transport.require_state(d.kind<>'PERMANENT' OR l.bed_id IS NULL OR destination_bed IS NOT NULL,
        'A permanent bed transfer needs a destination bed.');
    pickup := hospitalflow_transport.location(h,p.pickup_room_id);
    destination := hospitalflow_transport.location(h,destination_room,destination_bed);
    PERFORM hospitalflow_transport.require_state(pickup.department_id=p.pickup_department_id AND pickup.ward_id IS NOT DISTINCT FROM p.pickup_ward_id,
        'Pickup topology changed.');
    revision_key := hospitalflow_transport.write_plan(d,pickup,destination,destination_bed,new_time,actor,d.plan_revision+1);
    UPDATE hospitalflow_transport.requests SET plan_revision=plan_revision+1,version=version+1 WHERE request_id=d.request_id;
    PERFORM hospitalflow_transport.event(h,d.request_id,revision_key,'request.rescheduled',jsonb_build_object('revision',d.plan_revision+1));
    RETURN hospitalflow_workflow.retain_result(h,'transport_reschedule',retry_key,d.request_id);
END;
$$;

CREATE FUNCTION hospitalflow_transport.create_return(h uuid,original_key uuid,mode_key uuid,requested_time timestamptz,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_transport.requests := hospitalflow_transport.lock_request(h,original_key);
    p hospitalflow_transport.plans := hospitalflow_transport.plan(d);
    j hospitalflow_transport.journeys := hospitalflow_transport.journey(d);
    actor uuid := hospitalflow_transport.clinician(h,p.destination_department_id,d.encounter_id,'transport.return.create');
    l hospitalflow_care.encounter_locations;
    pickup hospitalflow_org.room_assignments;
    destination hospitalflow_org.room_assignments;
    result uuid;
BEGIN
    PERFORM hospitalflow_transport.authorize(EXISTS (
        SELECT 1 FROM hospitalflow_transport.steps s WHERE s.hospital_id=h AND s.request_id=d.request_id
            AND s.phase='HANDED_OVER' AND s.staff_id=actor
    ));
    PERFORM hospitalflow_transport.require_state(requested_time IS NULL OR isfinite(requested_time),'Requested time must be finite.');
    result := hospitalflow_workflow.claim(h,'transport_return',retry_key,
        jsonb_build_array(original_key,mode_key,hospitalflow_ambulance.utc_text(requested_time),expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_transport.require_version(d.version,expected);
    PERFORM hospitalflow_transport.require_state(d.phase='COMPLETED' AND d.kind='TEMPORARY' AND d.return_of_id IS NULL
        AND j.taken_at IS NOT NULL AND j.released_at IS NULL,'Only an outstanding temporary outbound transport supports return.');
    PERFORM hospitalflow_transport.require_active(h,d.encounter_id,d.patient_id);
    l := hospitalflow_transport.allocation(h,d.encounter_id,j.allocated_location_id);
    pickup := hospitalflow_transport.location(h,p.destination_room_id);
    destination := hospitalflow_transport.location(h,l.room_id,l.bed_id);
    PERFORM hospitalflow_transport.require_state(pickup.department_id=p.destination_department_id
        AND pickup.ward_id IS NOT DISTINCT FROM p.destination_ward_id
        AND destination.department_id=l.department_id AND destination.ward_id IS NOT DISTINCT FROM l.ward_id,
        'Return route must match the effective received location and original allocated location.');
    result := hospitalflow_transport.open_transport(j,pickup,destination,l.bed_id,mode_key,'TEMPORARY','RETURN',d.request_id,requested_time,actor);
    RETURN hospitalflow_workflow.retain_result(h,'transport_return',retry_key,result);
END;
$$;


CREATE FUNCTION hospitalflow_transport.lock_worker_target(h uuid,worker uuid,dept uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_transport.require_state(hospitalflow_transport.eligible_worker(h,worker,dept),
        'The assigned transport worker must be active and eligible in the pickup department.');
    PERFORM hospitalflow_care.lock_active_staff(h,worker);
    PERFORM hospitalflow_cleaning.lock_staff_department(h,worker,dept);
    PERFORM 1 FROM hospitalflow_care.staff s
    JOIN hospitalflow_iam.membership_roles a ON a.membership_id=s.membership_id
    JOIN hospitalflow_iam.roles r ON r.id=a.role_id
    WHERE s.hospital_id=h AND s.id=worker AND r.scope='HOSPITAL' AND r.code='TRANSPORT_STAFF' AND a.revoked_at IS NULL
    FOR SHARE OF a;
    PERFORM hospitalflow_transport.require_state(FOUND,'An effective transport staff role is required.');
END;
$$;

CREATE FUNCTION hospitalflow_transport.assign_task(
    h uuid,request_key uuid,worker_key uuid,replace_active boolean,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_transport.requests := hospitalflow_transport.lock_request(h,request_key);
    p hospitalflow_transport.plans := hospitalflow_transport.plan(d);
    actor uuid := hospitalflow_transport.coordinator(p,'transport.task.assign');
    t hospitalflow_workflow.tasks := hospitalflow_transport.task(d);
    result uuid;
BEGIN
    PERFORM hospitalflow_transport.authorize(worker_key IS DISTINCT FROM actor);
    PERFORM hospitalflow_transport.lock_worker_target(h,worker_key,p.pickup_department_id);
    result := hospitalflow_workflow.claim(h,'transport_assign',retry_key,jsonb_build_array(request_key,worker_key,replace_active,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_transport.require_version(d.version,expected);
    PERFORM hospitalflow_transport.require_state(d.phase='REQUESTED','Staff assignment changes must precede pickup.');
    PERFORM hospitalflow_transport.require_active(h,d.encounter_id,d.patient_id);
    result := hospitalflow_workflow.assign_task_internal(h,d.task_id,worker_key,replace_active,t.version,gen_random_uuid());
    UPDATE hospitalflow_transport.requests SET worker_staff_id=worker_key,version=version+1 WHERE request_id=d.request_id;
    PERFORM hospitalflow_transport.event(h,d.request_id,result,'task.assigned',jsonb_build_object('replacement',replace_active));
    RETURN hospitalflow_workflow.retain_result(h,'transport_assign',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_transport.respond_assignment(
    h uuid,request_key uuid,assignment_key uuid,accept_offer boolean,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_transport.requests := hospitalflow_transport.lock_request(h,request_key);
    p hospitalflow_transport.plans := hospitalflow_transport.plan(d);
    actor uuid := hospitalflow_cleaning.staff_actor(h,p.pickup_department_id,ARRAY['TRANSPORT_STAFF'],'transport.task.accept');
    t hospitalflow_workflow.tasks := hospitalflow_transport.task(d);
    a hospitalflow_workflow.task_assignments%ROWTYPE;
    result uuid;
BEGIN
    SELECT * INTO a FROM hospitalflow_workflow.task_assignments WHERE hospital_id=h AND task_id=d.task_id AND id=assignment_key;
    PERFORM hospitalflow_transport.authorize(a.staff_id=actor AND a.status<>'REVOKED');
    result := hospitalflow_workflow.claim(h,'transport_respond',retry_key,jsonb_build_array(request_key,assignment_key,accept_offer,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_transport.require_version(d.version,expected);
    PERFORM hospitalflow_transport.require_state(d.phase='REQUESTED' AND actor=d.worker_staff_id,'Only the effective offer can be answered.');
    PERFORM hospitalflow_transport.require_active(h,d.encounter_id,d.patient_id);
    result := hospitalflow_workflow.respond_assignment_internal(h,a.id,accept_offer,t.version,gen_random_uuid());
    UPDATE hospitalflow_transport.requests SET worker_staff_id=CASE WHEN accept_offer THEN actor END,version=version+1
    WHERE request_id=d.request_id;
    PERFORM hospitalflow_transport.event(h,d.request_id,result,CASE WHEN accept_offer THEN 'task.accepted' ELSE 'task.declined' END);
    RETURN hospitalflow_workflow.retain_result(h,'transport_respond',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_transport.reserve_equipment(h uuid,request_key uuid,equipment_key uuid,expected integer,retry_key uuid)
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
        AND e.active AND e.available AND e.kind=m.equipment_kind,'Eligible available same-hospital equipment is required.');
    INSERT INTO hospitalflow_transport.equipment_reservations(hospital_id,request_id,equipment_id,reserved_by_staff_id)
    VALUES(h,d.request_id,e.id,actor) RETURNING id INTO result;
    UPDATE hospitalflow_transport.equipment_refs SET version=version+1 WHERE id=e.id;
    UPDATE hospitalflow_transport.requests SET version=version+1 WHERE request_id=d.request_id;
    PERFORM hospitalflow_transport.event(h,d.request_id,result,'equipment.reserved');
    RETURN hospitalflow_workflow.retain_result(h,'transport_reserve',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_transport.end_reservation(
    d hospitalflow_transport.requests,actor uuid,cause hospitalflow_transport.release_reason
) RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE x hospitalflow_transport.equipment_reservations%ROWTYPE;
BEGIN
    SELECT * INTO x FROM hospitalflow_transport.equipment_reservations
    WHERE hospital_id=d.hospital_id AND request_id=d.request_id AND released_at IS NULL;
    IF x.id IS NULL THEN RETURN NULL; END IF;
    UPDATE hospitalflow_transport.equipment_refs SET version=version+1
    WHERE hospital_id=d.hospital_id AND id=x.equipment_id;
    UPDATE hospitalflow_transport.equipment_reservations SET released_at=GREATEST(clock_timestamp(),x.reserved_at),
        released_by_staff_id=actor,reason=cause WHERE id=x.id;
    PERFORM hospitalflow_transport.event(d.hospital_id,d.request_id,x.id,'equipment.released',jsonb_build_object('reason',cause));
    RETURN x.id;
END;
$$;

CREATE FUNCTION hospitalflow_transport.release_equipment(h uuid,request_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_transport.requests := hospitalflow_transport.lock_request(h,request_key);
    p hospitalflow_transport.plans := hospitalflow_transport.plan(d);
    actor uuid := hospitalflow_transport.coordinator(p,'transport.equipment.reserve');
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'transport_release',retry_key,jsonb_build_array(request_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_transport.require_version(d.version,expected);
    PERFORM hospitalflow_transport.require_state(d.phase='REQUESTED','Equipment in physical transport must remain reserved.');
    result := hospitalflow_transport.end_reservation(d,actor,'RELEASED');
    PERFORM hospitalflow_transport.require_state(result IS NOT NULL,'No active equipment reservation.');
    UPDATE hospitalflow_transport.requests SET version=version+1 WHERE request_id=d.request_id;
    RETURN hospitalflow_workflow.retain_result(h,'transport_release',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_transport.require_equipment(d hospitalflow_transport.requests)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE m hospitalflow_transport.modes%ROWTYPE;
BEGIN
    SELECT * INTO m FROM hospitalflow_transport.modes WHERE hospital_id=d.hospital_id AND id=d.mode_id AND active FOR SHARE;
    PERFORM hospitalflow_transport.require_state(m.id IS NOT NULL,'The selected mode must be active.');
    IF m.equipment_kind IS NOT NULL THEN
        PERFORM 1 FROM hospitalflow_transport.equipment_reservations r
        JOIN hospitalflow_transport.equipment_refs e ON e.hospital_id=r.hospital_id AND e.id=r.equipment_id
        WHERE r.hospital_id=d.hospital_id AND r.request_id=d.request_id AND r.released_at IS NULL
            AND e.active AND e.available AND e.kind=m.equipment_kind FOR SHARE OF e;
        PERFORM hospitalflow_transport.require_state(FOUND,'The required transport equipment must be reserved and available.');
    END IF;
END;
$$;

CREATE FUNCTION hospitalflow_transport.evaluate_destination(h uuid,request_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_transport.requests := hospitalflow_transport.lock_request(h,request_key);
    p hospitalflow_transport.plans := hospitalflow_transport.plan(d);
    actor uuid := hospitalflow_transport.coordinator(p,'transport.readiness.evaluate');
    check_row hospitalflow_transport.prerequisite_checks;
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'transport_evaluate',retry_key,jsonb_build_array(request_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_transport.require_version(d.version,expected);
    PERFORM hospitalflow_transport.require_state(d.phase NOT IN ('COMPLETED','CANCELLED'),'A live transport is required for prerequisite evaluation.');
    PERFORM hospitalflow_transport.location(h,p.destination_room_id,p.destination_bed_id);
    check_row := hospitalflow_transport.record_prerequisite(d,p,actor);
    RETURN hospitalflow_workflow.retain_result(h,'transport_evaluate',retry_key,check_row.id);
END;
$$;


CREATE FUNCTION hospitalflow_transport.record_step(
    d hospitalflow_transport.requests,actor uuid,next_phase hospitalflow_transport.phase,recipient uuid DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE result uuid;
    event_kind text := CASE next_phase
        WHEN 'PICKUP_CONFIRMED' THEN 'pickup.confirmed'
        WHEN 'IN_TRANSIT' THEN 'movement.started'
        WHEN 'ARRIVED' THEN 'destination.arrived'
        WHEN 'HANDOVER_PENDING' THEN 'handover.submitted'
        WHEN 'HANDED_OVER' THEN 'handover.confirmed'
        WHEN 'COMPLETED' THEN 'request.completed'
        WHEN 'CANCELLED' THEN 'request.cancelled'
    END;
BEGIN
    INSERT INTO hospitalflow_transport.steps(hospital_id,request_id,plan_revision,phase,staff_id,recipient_staff_id,recorded_at)
    VALUES(d.hospital_id,d.request_id,d.plan_revision,next_phase,actor,recipient,clock_timestamp()) RETURNING id INTO result;
    UPDATE hospitalflow_transport.requests SET phase=next_phase,version=version+1 WHERE request_id=d.request_id;
    PERFORM hospitalflow_transport.event(d.hospital_id,d.request_id,result,event_kind,jsonb_build_object('phase',next_phase,'version',d.version+1));
    RETURN result;
END;
$$;

CREATE FUNCTION hospitalflow_transport.confirm_pickup(h uuid,request_key uuid,plan_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_transport.requests := hospitalflow_transport.lock_request(h,request_key);
    p hospitalflow_transport.plans := hospitalflow_transport.plan(d);
    j hospitalflow_transport.journeys := hospitalflow_transport.journey(d);
    actor uuid := hospitalflow_transport.clinician(h,p.pickup_department_id,d.encounter_id,'transport.patient.pickup',
        CASE WHEN d.return_of_id IS NULL THEN 'encounter.read.assigned' END);
    t hospitalflow_workflow.tasks := hospitalflow_transport.task(d);
    l hospitalflow_care.encounter_locations;
    map hospitalflow_org.room_assignments;
    result uuid;
BEGIN
    IF d.return_of_id IS NOT NULL THEN
        PERFORM hospitalflow_transport.authorize(EXISTS (
            SELECT 1 FROM hospitalflow_transport.steps s WHERE s.hospital_id=h AND s.request_id=d.return_of_id
                AND s.phase='HANDED_OVER' AND s.staff_id=actor
        ));
    END IF;
    result := hospitalflow_workflow.claim(h,'transport_pickup',retry_key,jsonb_build_array(request_key,plan_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_transport.require_version(d.version,expected);
    PERFORM hospitalflow_transport.require_state(d.phase='REQUESTED' AND t.status='ACCEPTED' AND p.id=plan_key
        AND (p.requested_at IS NULL OR p.requested_at<=clock_timestamp()),'Pickup requires an accepted, due transport and the effective plan.');
    PERFORM hospitalflow_transport.lock_worker_target(h,d.worker_staff_id,p.pickup_department_id);
    PERFORM hospitalflow_transport.require_active(h,d.encounter_id,d.patient_id);
    l := hospitalflow_transport.allocation(h,d.encounter_id,j.allocated_location_id);
    map := hospitalflow_transport.location(h,p.pickup_room_id,CASE WHEN d.return_of_id IS NULL THEN l.bed_id END);
    PERFORM hospitalflow_transport.require_state(map.department_id=p.pickup_department_id
        AND map.ward_id IS NOT DISTINCT FROM p.pickup_ward_id
        AND (d.return_of_id IS NOT NULL OR (l.room_id=p.pickup_room_id AND l.department_id=p.pickup_department_id AND l.ward_id IS NOT DISTINCT FROM p.pickup_ward_id)),
        'The effective pickup topology is no longer valid.');
    PERFORM hospitalflow_transport.require_equipment(d);
    PERFORM hospitalflow_transport.require_destination(d,p,actor);
    IF d.return_of_id IS NULL THEN
        UPDATE hospitalflow_transport.journeys SET taken_at=clock_timestamp()
        WHERE id=j.id AND taken_at IS NULL;
        PERFORM hospitalflow_transport.require_state(FOUND,'Pickup must establish a new physical journey.');
    ELSE
        PERFORM hospitalflow_transport.require_state(j.taken_at IS NOT NULL AND j.released_at IS NULL
            AND l.room_id=p.destination_room_id AND l.bed_id IS NOT DISTINCT FROM p.destination_bed_id,
            'Return requires an outstanding journey and unchanged allocated destination.');
    END IF;
    -- A writer with an older snapshot must not miss physical custody when it locks this encounter.
    UPDATE hospitalflow_care.encounters SET updated_at=GREATEST(updated_at,clock_timestamp()) WHERE hospital_id=h AND id=d.encounter_id;
    result := hospitalflow_transport.record_step(d,actor,'PICKUP_CONFIRMED');
    RETURN hospitalflow_workflow.retain_result(h,'transport_pickup',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_transport.start_transport(h uuid,request_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_transport.requests := hospitalflow_transport.lock_request(h,request_key);
    p hospitalflow_transport.plans := hospitalflow_transport.plan(d);
    actor uuid := hospitalflow_transport.worker(d,p,'transport.task.execute');
    t hospitalflow_workflow.tasks := hospitalflow_transport.task(d);
    j hospitalflow_transport.journeys := hospitalflow_transport.journey(d);
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'transport_start',retry_key,jsonb_build_array(request_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_transport.require_version(d.version,expected);
    PERFORM hospitalflow_transport.require_state(d.phase='PICKUP_CONFIRMED' AND j.taken_at IS NOT NULL AND j.released_at IS NULL,
        'Explicit pickup and outstanding physical transport responsibility are required.');
    PERFORM hospitalflow_transport.require_active(h,d.encounter_id,d.patient_id);
    PERFORM hospitalflow_transport.require_equipment(d);
    PERFORM hospitalflow_transport.require_destination(d,p,actor);
    result := hospitalflow_transport.record_step(d,actor,'IN_TRANSIT');
    PERFORM hospitalflow_workflow.advance_task_internal(h,d.task_id,'START',t.version,gen_random_uuid());
    RETURN hospitalflow_workflow.retain_result(h,'transport_start',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_transport.confirm_arrival(h uuid,request_key uuid,plan_key uuid,room_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_transport.requests := hospitalflow_transport.lock_request(h,request_key);
    p hospitalflow_transport.plans := hospitalflow_transport.plan(d);
    actor uuid := hospitalflow_transport.worker(d,p,'transport.destination.arrive');
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'transport_arrive',retry_key,jsonb_build_array(request_key,plan_key,room_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_transport.require_version(d.version,expected);
    PERFORM hospitalflow_transport.require_state(d.phase='IN_TRANSIT' AND p.id=plan_key AND p.destination_room_id=room_key,
        'Arrival must name the effective in-transit destination.');
    -- Record what occurred even when preparation became incomplete after departure.
    result := hospitalflow_transport.record_step(d,actor,'ARRIVED');
    RETURN hospitalflow_workflow.retain_result(h,'transport_arrive',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_transport.submit_handover(h uuid,request_key uuid,recipient uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_transport.requests := hospitalflow_transport.lock_request(h,request_key);
    p hospitalflow_transport.plans := hospitalflow_transport.plan(d);
    actor uuid := hospitalflow_transport.worker(d,p,'transport.handover.submit');
    result uuid;
BEGIN
    PERFORM hospitalflow_transport.authorize(actor IS DISTINCT FROM recipient AND
        hospitalflow_appointments.in_department(h,recipient,p.destination_department_id));
    PERFORM hospitalflow_emergency.lock_role(h,recipient,ARRAY['DOCTOR','NURSE','HEAD_NURSE'],'transport.handover.confirm');
    PERFORM hospitalflow_cleaning.lock_staff_department(h,recipient,p.destination_department_id);
    result := hospitalflow_workflow.claim(h,'transport_handover_send',retry_key,jsonb_build_array(request_key,recipient,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_transport.require_version(d.version,expected);
    PERFORM hospitalflow_transport.require_state(d.phase='ARRIVED','Physical arrival must be recorded before handover submission.');
    result := hospitalflow_transport.record_step(d,actor,'HANDOVER_PENDING',recipient);
    RETURN hospitalflow_workflow.retain_result(h,'transport_handover_send',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_transport.confirm_handover(h uuid,request_key uuid,submission_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_transport.requests := hospitalflow_transport.lock_request(h,request_key);
    p hospitalflow_transport.plans := hospitalflow_transport.plan(d);
    actor uuid := hospitalflow_transport.clinician(h,p.destination_department_id,d.encounter_id,'transport.handover.confirm');
    result uuid;
BEGIN
    PERFORM hospitalflow_transport.authorize(EXISTS (
        SELECT 1 FROM hospitalflow_transport.steps s WHERE s.hospital_id=h AND s.request_id=d.request_id
            AND s.id=submission_key AND s.plan_revision=p.revision AND s.phase='HANDOVER_PENDING' AND s.recipient_staff_id=actor
    ));
    result := hospitalflow_workflow.claim(h,'transport_handover_ack',retry_key,jsonb_build_array(request_key,submission_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_transport.require_version(d.version,expected);
    PERFORM hospitalflow_transport.require_state(d.phase='HANDOVER_PENDING','A pending handover is required.');
    result := hospitalflow_transport.record_step(d,actor,'HANDED_OVER');
    RETURN hospitalflow_workflow.retain_result(h,'transport_handover_ack',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_transport.apply_transfer(h uuid,request_key uuid,expected_location uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_transport.requests := hospitalflow_transport.lock_request(h,request_key);
    p hospitalflow_transport.plans := hospitalflow_transport.plan(d);
    j hospitalflow_transport.journeys := hospitalflow_transport.journey(d);
    actor uuid := hospitalflow_transport.clinician(h,p.destination_department_id,d.encounter_id,
        'transport.care.transfer','encounter.location.manage');
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'transport_transfer',retry_key,jsonb_build_array(request_key,expected_location,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_transport.require_version(d.version,expected);
    PERFORM hospitalflow_transport.require_state(d.kind='PERMANENT' AND d.phase='HANDED_OVER' AND d.applied_location_id IS NULL
        AND j.taken_at IS NOT NULL AND j.released_at IS NULL AND expected_location=j.allocated_location_id,
        'Permanent allocation requires confirmed handover and the original Care allocation.');
    PERFORM hospitalflow_transport.require_active(h,d.encounter_id,d.patient_id);
    PERFORM hospitalflow_transport.allocation(h,d.encounter_id,expected_location);
    PERFORM hospitalflow_transport.require_destination(d,p,actor);
    result := hospitalflow_care.move_encounter_internal(h,d.encounter_id,p.destination_department_id,p.destination_ward_id,
        p.destination_room_id,p.destination_bed_id,expected_location);
    PERFORM hospitalflow_transport.require_state(result IS NOT NULL,'Care allocation must complete atomically.');
    UPDATE hospitalflow_transport.requests SET applied_location_id=result,version=version+1 WHERE request_id=d.request_id;
    PERFORM hospitalflow_transport.event(h,d.request_id,d.request_id,'location.transferred');
    RETURN hospitalflow_workflow.retain_result(h,'transport_transfer',retry_key,result);
END;
$$;


CREATE FUNCTION hospitalflow_transport.finish_transport(h uuid,request_key uuid,cancel_work boolean,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_transport.requests := hospitalflow_transport.lock_request(h,request_key);
    p hospitalflow_transport.plans := hospitalflow_transport.plan(d);
    actor uuid := hospitalflow_transport.coordinator(p,CASE WHEN cancel_work THEN 'transport.request.cancel' ELSE 'transport.task.complete' END);
    t hospitalflow_workflow.tasks := hospitalflow_transport.task(d);
    r hospitalflow_workflow.service_requests%ROWTYPE;
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'transport_finish',retry_key,jsonb_build_array(request_key,cancel_work,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_transport.require_version(d.version,expected);
    PERFORM hospitalflow_transport.require_state(cancel_work IS NOT NULL,'An explicit transport closure action is required.');
    SELECT * INTO STRICT r FROM hospitalflow_workflow.service_requests WHERE hospital_id=h AND id=d.request_id;
    IF cancel_work THEN
        PERFORM hospitalflow_transport.require_state(d.phase='REQUESTED','Ordinary cancellation cannot remove responsibility after pickup.');
        PERFORM hospitalflow_transport.record_step(d,actor,'CANCELLED');
        PERFORM hospitalflow_workflow.advance_task_internal(h,d.task_id,'CANCEL',t.version,gen_random_uuid());
        PERFORM hospitalflow_transport.end_reservation(d,actor,'CANCELLED');
    ELSE
        PERFORM hospitalflow_transport.require_state(d.phase='HANDED_OVER'
            AND (d.kind='TEMPORARY' OR d.applied_location_id IS NOT NULL),'Completion requires handover and any permanent Care transfer.');
        PERFORM hospitalflow_transport.record_step(d,actor,'COMPLETED');
        UPDATE hospitalflow_workflow.task_assignments a SET status='FINISHED',ended_at=GREATEST(clock_timestamp(),a.created_at)
        WHERE a.hospital_id=h AND a.task_id=d.task_id AND a.staff_id=d.worker_staff_id AND a.status='ACCEPTED' AND a.ended_at IS NULL;
        PERFORM hospitalflow_transport.require_state(FOUND,'The effective accepted assignment must be closed.');
        UPDATE hospitalflow_workflow.tasks SET status='COMPLETED',version=version+1 WHERE id=d.task_id;
        PERFORM hospitalflow_transport.end_reservation(d,actor,'COMPLETED');
        IF d.kind='PERMANENT' OR d.return_of_id IS NOT NULL THEN
            UPDATE hospitalflow_transport.journeys SET released_at=GREATEST(clock_timestamp(),taken_at)
            WHERE hospital_id=h AND id=d.journey_id AND taken_at IS NOT NULL AND released_at IS NULL;
            PERFORM hospitalflow_transport.require_state(FOUND,'The active physical journey must be resolved.');
            UPDATE hospitalflow_care.encounters SET updated_at=GREATEST(updated_at,clock_timestamp())
            WHERE hospital_id=h AND id=d.encounter_id;
        END IF;
    END IF;
    result := hospitalflow_workflow.finish_request_internal(h,d.request_id,cancel_work,r.version,gen_random_uuid());
    RETURN hospitalflow_workflow.retain_result(h,'transport_finish',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_transport.escalate(h uuid,request_key uuid,reason_value hospitalflow_workflow.escalation_reason,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_transport.requests := hospitalflow_transport.lock_request(h,request_key);
    p hospitalflow_transport.plans := hospitalflow_transport.plan(d);
    actor uuid := hospitalflow_care.current_staff(h);
    result uuid;
BEGIN
    IF hospitalflow_coordination.has_staff_permission(h,actor,'TRANSPORT_COORDINATOR','transport.escalation.manage') THEN
        PERFORM hospitalflow_transport.coordinator(p,'transport.escalation.manage');
    ELSE
        PERFORM hospitalflow_transport.worker(d,p,'transport.escalation.report');
    END IF;
    result := hospitalflow_workflow.claim(h,'transport_escalate',retry_key,jsonb_build_array(request_key,reason_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_transport.require_version(d.version,expected);
    PERFORM hospitalflow_transport.require_state(d.phase NOT IN ('COMPLETED','CANCELLED'),'Only live transport can be escalated.');
    INSERT INTO hospitalflow_workflow.task_escalations(hospital_id,task_id,destination_department_id,opened_by_membership_id,reason)
    VALUES(h,d.task_id,p.pickup_department_id,hospitalflow_workflow.member(h),reason_value) RETURNING id INTO result;
    UPDATE hospitalflow_workflow.tasks SET version=version+1 WHERE id=d.task_id;
    UPDATE hospitalflow_transport.requests SET version=version+1 WHERE request_id=d.request_id;
    PERFORM hospitalflow_transport.event(h,d.request_id,result,'condition.escalated',jsonb_build_object('reason',reason_value));
    RETURN hospitalflow_workflow.retain_result(h,'transport_escalate',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_transport.resolve_escalation(h uuid,request_key uuid,escalation_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_transport.requests := hospitalflow_transport.lock_request(h,request_key);
    p hospitalflow_transport.plans := hospitalflow_transport.plan(d);
    t hospitalflow_workflow.tasks := hospitalflow_transport.task(d);
    result uuid;
BEGIN
    PERFORM hospitalflow_transport.coordinator(p,'transport.escalation.manage');
    PERFORM hospitalflow_transport.authorize(EXISTS (SELECT 1 FROM hospitalflow_workflow.task_escalations x
        WHERE x.hospital_id=h AND x.task_id=d.task_id AND x.id=escalation_key));
    result := hospitalflow_workflow.claim(h,'transport_resolve',retry_key,jsonb_build_array(request_key,escalation_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_transport.require_version(d.version,expected);
    result := hospitalflow_workflow.resolve_escalation_internal(h,escalation_key,t.version,gen_random_uuid());
    UPDATE hospitalflow_transport.requests SET version=version+1 WHERE request_id=d.request_id;
    PERFORM hospitalflow_transport.event(h,d.request_id,result,'condition.resolved');
    RETURN hospitalflow_workflow.retain_result(h,'transport_resolve',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_transport.can_view(d hospitalflow_transport.requests,p hospitalflow_transport.plans,permission_code text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_care.current_staff(d.hospital_id) IS NOT NULL AND (
        hospitalflow_appointments.in_department(d.hospital_id,hospitalflow_care.current_staff(d.hospital_id),p.pickup_department_id)
        AND (
            hospitalflow_coordination.has_staff_permission(d.hospital_id,hospitalflow_care.current_staff(d.hospital_id),
                'TRANSPORT_COORDINATOR',permission_code)
            OR (d.worker_staff_id=hospitalflow_care.current_staff(d.hospital_id)
                AND d.phase<>'CANCELLED' AND hospitalflow_coordination.has_staff_permission(d.hospital_id,d.worker_staff_id,
                    'TRANSPORT_STAFF',permission_code))
        )
        OR (hospitalflow_care.can_care(d.hospital_id,d.encounter_id,'encounter.read.assigned')
            AND (hospitalflow_appointments.in_department(d.hospital_id,hospitalflow_care.current_staff(d.hospital_id),p.pickup_department_id)
                OR hospitalflow_appointments.in_department(d.hospital_id,hospitalflow_care.current_staff(d.hospital_id),p.destination_department_id))
            AND EXISTS (SELECT 1 FROM unnest(ARRAY['NURSE','HEAD_NURSE','DOCTOR']) AS roles(code)
                WHERE hospitalflow_coordination.has_staff_permission(d.hospital_id,hospitalflow_care.current_staff(d.hospital_id),
                    roles.code,permission_code)))
        OR (hospitalflow_appointments.in_department(d.hospital_id,hospitalflow_care.current_staff(d.hospital_id),p.destination_department_id)
            AND EXISTS (SELECT 1 FROM hospitalflow_transport.steps s
                WHERE s.hospital_id=d.hospital_id AND s.request_id=d.request_id AND s.phase='HANDOVER_PENDING'
                    AND s.recipient_staff_id=hospitalflow_care.current_staff(d.hospital_id))
            AND EXISTS (SELECT 1 FROM unnest(ARRAY['NURSE','HEAD_NURSE','DOCTOR']) AS roles(code)
                WHERE hospitalflow_coordination.has_staff_permission(d.hospital_id,hospitalflow_care.current_staff(d.hospital_id),
                    roles.code,permission_code)))
    );
$$;

CREATE FUNCTION hospitalflow_transport.work_queue(h uuid,request_key uuid,max_rows integer)
RETURNS TABLE(request_id uuid,assignment_id uuid,plan_id uuid,plan_revision integer,version integer,phase text,task_status text,
    transport_type text,purpose text,mode text,pickup_room_id uuid,destination_room_id uuid,destination_bed_id uuid,
    requested_at text,patient_reference text,return_of_id uuid,awaiting_return boolean,handover_submission_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_care.current_staff(h);
BEGIN
    PERFORM hospitalflow_transport.authorize(actor IS NOT NULL AND hospitalflow_iam.has_hospital_permission(h,'transport.request.read'));
    PERFORM hospitalflow_transport.require_state(max_rows BETWEEN 1 AND 100,'Invalid transport page size.');
    RETURN QUERY SELECT d.request_id,a.id,p.id,p.revision,d.version,d.phase::text,t.status::text,d.kind::text,d.purpose::text,
        m.code::text,p.pickup_room_id,p.destination_room_id,p.destination_bed_id,hospitalflow_ambulance.utc_text(p.requested_at),
        CASE WHEN a.staff_id=actor AND a.status='ACCEPTED' THEN pat.record_code::text END,d.return_of_id,
        d.kind='TEMPORARY' AND d.return_of_id IS NULL AND d.phase='COMPLETED' AND j.released_at IS NULL,s.id
    FROM hospitalflow_transport.requests d
    JOIN hospitalflow_transport.plans p ON p.hospital_id=d.hospital_id AND p.request_id=d.request_id AND p.revision=d.plan_revision
    JOIN hospitalflow_transport.modes m ON m.hospital_id=d.hospital_id AND m.id=d.mode_id
    JOIN hospitalflow_transport.journeys j ON j.hospital_id=d.hospital_id AND j.id=d.journey_id
    JOIN hospitalflow_care.patients pat ON pat.hospital_id=d.hospital_id AND pat.id=d.patient_id
    JOIN hospitalflow_workflow.tasks t ON t.hospital_id=d.hospital_id AND t.id=d.task_id
    LEFT JOIN hospitalflow_workflow.task_assignments a ON a.hospital_id=d.hospital_id AND a.task_id=d.task_id AND a.ended_at IS NULL
    LEFT JOIN hospitalflow_transport.steps s ON s.hospital_id=d.hospital_id AND s.request_id=d.request_id AND s.phase='HANDOVER_PENDING'
    WHERE d.hospital_id=h AND (request_key IS NULL OR d.request_id=request_key) AND hospitalflow_transport.can_view(d,p,'transport.request.read')
    ORDER BY d.created_at DESC,d.request_id LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_transport.history(h uuid,request_key uuid,max_rows integer)
RETURNS TABLE(event_type text,resource_id uuid,recorded_at text,facts jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_transport.requests%ROWTYPE;
    p hospitalflow_transport.plans;
BEGIN
    SELECT * INTO d FROM hospitalflow_transport.requests WHERE hospital_id=h AND request_id=request_key;
    p := hospitalflow_transport.plan(d);
    PERFORM hospitalflow_transport.authorize(d.request_id IS NOT NULL AND hospitalflow_transport.can_view(d,p,'transport.history.read'));
    PERFORM hospitalflow_transport.require_state(max_rows BETWEEN 1 AND 100,'Invalid transport history page size.');
    RETURN QUERY SELECT e.event_type::text,e.resource_id,hospitalflow_ambulance.utc_text(e.created_at),e.details
    FROM hospitalflow_workflow.workflow_events e WHERE e.hospital_id=h AND e.request_id=d.request_id
    ORDER BY e.created_at DESC,e.id DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_transport.equipment(h uuid,max_rows integer)
RETURNS TABLE(equipment_id uuid,reference text,kind text,operationally_available boolean,reserved boolean,version integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_cleaning.staff_actor(h,NULL,ARRAY['HOSPITAL_ADMIN','TRANSPORT_COORDINATOR'],'transport.equipment.read');
    PERFORM hospitalflow_transport.require_state(max_rows BETWEEN 1 AND 100,'Invalid equipment page size.');
    RETURN QUERY SELECT e.id,e.reference::text,e.kind::text,e.active AND e.available,
        EXISTS (SELECT 1 FROM hospitalflow_transport.equipment_reservations r
            WHERE r.hospital_id=h AND r.equipment_id=e.id AND r.released_at IS NULL),e.version
    FROM hospitalflow_transport.equipment_refs e WHERE e.hospital_id=h ORDER BY e.reference LIMIT max_rows;
END;
$$;


CREATE FUNCTION hospitalflow_transport.plan_history(h uuid,request_key uuid,max_rows integer)
RETURNS TABLE(plan_id uuid,revision integer,pickup_room_id uuid,destination_room_id uuid,destination_bed_id uuid,
    scheduled_at text,recorded_at text,planner_staff_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_transport.requests%ROWTYPE;
BEGIN
    SELECT * INTO d FROM hospitalflow_transport.requests WHERE hospital_id=h AND request_id=request_key;
    PERFORM hospitalflow_transport.authorize(d.request_id IS NOT NULL AND
        hospitalflow_transport.can_view(d,hospitalflow_transport.plan(d),'transport.history.read'));
    PERFORM hospitalflow_transport.require_state(max_rows BETWEEN 1 AND 100,'Invalid transport history page size.');
    RETURN QUERY SELECT p.id,p.revision,p.pickup_room_id,p.destination_room_id,p.destination_bed_id,
        hospitalflow_ambulance.utc_text(p.requested_at),hospitalflow_ambulance.utc_text(p.created_at),p.planned_by_staff_id
    FROM hospitalflow_transport.plans p WHERE p.hospital_id=h AND p.request_id=request_key
    ORDER BY p.revision DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_transport.mode_catalog(h uuid)
RETURNS TABLE(mode_id uuid,code text,equipment_kind text,active boolean,version integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_cleaning.staff_actor(h,NULL,ARRAY['HOSPITAL_ADMIN','TRANSPORT_COORDINATOR',
        'TRANSPORT_STAFF','DOCTOR','NURSE','HEAD_NURSE'],
        CASE WHEN hospitalflow_iam.has_hospital_permission(h,'transport.mode.manage') THEN 'transport.mode.manage'
             ELSE 'transport.request.read' END);
    RETURN QUERY SELECT m.id,m.code::text,m.equipment_kind::text,m.active,m.version
    FROM hospitalflow_transport.modes m WHERE m.hospital_id=h ORDER BY m.code;
END;
$$;

ALTER TABLE hospitalflow_transport.requests ADD CONSTRAINT transport_current_plan_fk
    FOREIGN KEY (hospital_id,request_id,plan_revision) REFERENCES hospitalflow_transport.plans(hospital_id,request_id,revision)
    ON DELETE RESTRICT ON UPDATE RESTRICT DEFERRABLE INITIALLY DEFERRED;

CREATE FUNCTION hospitalflow_transport.protect_request()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Transport requests are retained.' USING ERRCODE='23514'; END IF;
    PERFORM hospitalflow_transport.require_state(OLD.phase NOT IN ('COMPLETED','CANCELLED')
        AND NEW.version=OLD.version+1
        AND (to_jsonb(NEW)-ARRAY['phase','version','plan_revision','worker_staff_id','applied_location_id'])
            =(to_jsonb(OLD)-ARRAY['phase','version','plan_revision','worker_staff_id','applied_location_id']),
        'Transport ownership and terminal records are immutable.');
    PERFORM hospitalflow_transport.require_state(
        (NEW.plan_revision=OLD.plan_revision OR (OLD.phase='REQUESTED' AND NEW.phase='REQUESTED' AND NEW.plan_revision=OLD.plan_revision+1))
        AND (NEW.worker_staff_id IS NOT DISTINCT FROM OLD.worker_staff_id OR (OLD.phase='REQUESTED' AND NEW.phase='REQUESTED'))
        AND (NEW.applied_location_id IS NOT DISTINCT FROM OLD.applied_location_id
            OR (OLD.applied_location_id IS NULL AND NEW.applied_location_id IS NOT NULL
                AND OLD.phase='HANDED_OVER' AND NEW.phase='HANDED_OVER')),
        'The active plan, worker or clinical allocation cannot be reassigned.');
    IF NEW.phase=OLD.phase THEN RETURN NEW; END IF;
    PERFORM hospitalflow_transport.require_state(
        CASE OLD.phase WHEN 'REQUESTED' THEN NEW.phase IN ('PICKUP_CONFIRMED','CANCELLED')
            WHEN 'PICKUP_CONFIRMED' THEN NEW.phase='IN_TRANSIT' WHEN 'IN_TRANSIT' THEN NEW.phase='ARRIVED'
            WHEN 'ARRIVED' THEN NEW.phase='HANDOVER_PENDING' WHEN 'HANDOVER_PENDING' THEN NEW.phase='HANDED_OVER'
            WHEN 'HANDED_OVER' THEN NEW.phase='COMPLETED' AND (NEW.kind='TEMPORARY' OR NEW.applied_location_id IS NOT NULL)
            ELSE false END AND EXISTS (
                SELECT 1 FROM hospitalflow_transport.steps s
                WHERE s.hospital_id=NEW.hospital_id AND s.request_id=NEW.request_id
                    AND s.plan_revision=NEW.plan_revision AND s.phase=NEW.phase
                    AND (NEW.phase<>'HANDED_OVER' OR s.staff_id=(
                        SELECT prev.recipient_staff_id FROM hospitalflow_transport.steps prev
                        WHERE prev.hospital_id=s.hospital_id AND prev.request_id=s.request_id AND prev.phase='HANDOVER_PENDING'
                    ))
            ),'A matching transport transition and immutable evidence are required.');
    RETURN NEW;
END;
$$;
CREATE TRIGGER transport_request_guard BEFORE UPDATE OR DELETE ON hospitalflow_transport.requests
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_transport.protect_request();

CREATE FUNCTION hospitalflow_transport.guard_workflow_task()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_workflow.service_requests%ROWTYPE;
    current_phase hospitalflow_transport.phase;
BEGIN
    SELECT * INTO r FROM hospitalflow_workflow.service_requests WHERE hospital_id=NEW.hospital_id AND id=NEW.request_id;
    IF NOT EXISTS (SELECT 1 FROM hospitalflow_workflow.request_categories c
        WHERE c.id=r.category_id AND c.code='INTERNAL_TRANSPORT') THEN RETURN NEW; END IF;
    PERFORM hospitalflow_transport.require_state(NEW.code='INTERNAL_MOVE' AND NEW.required
        AND NOT NEW.requires_verification AND NEW.department_id=r.source_department_id,'The linked transport work shape is fixed.');
    IF TG_OP='INSERT' THEN
        PERFORM hospitalflow_transport.require_state(NEW.status='PENDING','New transport work starts pending.');
    ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
        SELECT d.phase INTO current_phase FROM hospitalflow_transport.requests d
        WHERE d.hospital_id=NEW.hospital_id AND d.request_id=NEW.request_id AND d.task_id=NEW.id;
        PERFORM hospitalflow_transport.require_state(CASE NEW.status
            WHEN 'PENDING' THEN current_phase='REQUESTED' WHEN 'ASSIGNED' THEN current_phase='REQUESTED'
            WHEN 'ACCEPTED' THEN current_phase='REQUESTED' WHEN 'IN_PROGRESS' THEN current_phase='IN_TRANSIT'
            WHEN 'COMPLETED' THEN current_phase='COMPLETED' WHEN 'CANCELLED' THEN current_phase='CANCELLED'
            ELSE false END,'Transport work requires a matching domain state.');
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER transport_workflow_task_guard BEFORE INSERT OR UPDATE ON hospitalflow_workflow.tasks
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_transport.guard_workflow_task();

CREATE FUNCTION hospitalflow_transport.protect_history()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE previous jsonb;
    updated jsonb;
BEGIN
    IF TG_OP<>'UPDATE' OR TG_NARGS=0 THEN
        RAISE EXCEPTION 'Transport history is retained.' USING ERRCODE='23514';
    END IF;
    previous := to_jsonb(OLD);
    updated := to_jsonb(NEW);
    PERFORM hospitalflow_transport.require_state(previous-string_to_array(TG_ARGV[0],',')=updated-string_to_array(TG_ARGV[0],','),
        'Transport history ownership is immutable.');
    IF previous ? 'version' THEN
        PERFORM hospitalflow_transport.require_version((updated->>'version')::integer,(previous->>'version')::integer+1);
    END IF;
    IF TG_TABLE_NAME='journeys' THEN
        PERFORM hospitalflow_transport.require_state(OLD.released_at IS NULL AND
            ((OLD.taken_at IS NULL AND NEW.taken_at IS NOT NULL AND NEW.released_at IS NULL)
             OR (OLD.taken_at IS NOT NULL AND NEW.taken_at=OLD.taken_at AND NEW.released_at IS NOT NULL)),
            'Physical custody changes only at pickup or release.');
    ELSIF TG_TABLE_NAME='equipment_reservations' THEN
        PERFORM hospitalflow_transport.require_state(OLD.released_at IS NULL AND NEW.released_at IS NOT NULL,
            'A reservation can only be released once.');
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER transport_modes_history BEFORE UPDATE OR DELETE ON hospitalflow_transport.modes
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_transport.protect_history('active,version');
CREATE TRIGGER transport_equipment_history BEFORE UPDATE OR DELETE ON hospitalflow_transport.equipment_refs
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_transport.protect_history('active,available,version');
CREATE TRIGGER transport_policy_history BEFORE UPDATE OR DELETE ON hospitalflow_transport.destination_policies
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_transport.protect_history('cleaning_category_id,validity_seconds,effective_at,version');
CREATE TRIGGER transport_journey_history BEFORE UPDATE OR DELETE ON hospitalflow_transport.journeys
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_transport.protect_history('taken_at,released_at');
CREATE TRIGGER transport_reservation_history BEFORE UPDATE OR DELETE ON hospitalflow_transport.equipment_reservations
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_transport.protect_history('released_by_staff_id,released_at,reason');

REVOKE ALL ON SCHEMA hospitalflow_transport FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;
REVOKE ALL ON ALL TABLES IN SCHEMA hospitalflow_transport FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hospitalflow_transport FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;
DO $$
DECLARE relation regclass;
BEGIN
    FOR relation IN SELECT c.oid::regclass FROM pg_class c
        JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='hospitalflow_transport' AND c.relkind='r'
    LOOP
        EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',relation);
        EXECUTE format('CREATE POLICY transport_runtime_deny ON %s AS RESTRICTIVE TO hospitalflow_runtime USING (false) WITH CHECK (false)',relation);
        EXECUTE format('CREATE TRIGGER transport_no_truncate BEFORE TRUNCATE ON %s FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_transport.protect_history()',relation);
    END LOOP;
    FOREACH relation IN ARRAY ARRAY['hospitalflow_transport.plans','hospitalflow_transport.steps',
        'hospitalflow_transport.prerequisite_checks']::regclass[]
    LOOP
        EXECUTE format('CREATE TRIGGER transport_immutable BEFORE UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION hospitalflow_transport.protect_history()',relation);
    END LOOP;
END;
$$;

REVOKE ALL ON TYPE hospitalflow_transport.mode_code,hospitalflow_transport.equipment_kind,hospitalflow_transport.transport_kind,
    hospitalflow_transport.purpose,hospitalflow_transport.phase,hospitalflow_transport.release_reason
FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;
GRANT USAGE ON SCHEMA hospitalflow_transport TO hospitalflow_runtime;
GRANT USAGE ON TYPE hospitalflow_transport.mode_code,hospitalflow_transport.equipment_kind,
    hospitalflow_transport.transport_kind,hospitalflow_transport.purpose TO hospitalflow_runtime;

GRANT EXECUTE ON FUNCTION
    hospitalflow_transport.configure_mode(uuid,hospitalflow_transport.mode_code,boolean,integer,uuid),
    hospitalflow_transport.configure_equipment(uuid,text,hospitalflow_transport.equipment_kind,boolean,boolean,integer,uuid),
    hospitalflow_transport.configure_destination(uuid,uuid,uuid,integer,integer,uuid),
    hospitalflow_transport.create_request(uuid,uuid,uuid,uuid,uuid,uuid,uuid,hospitalflow_transport.transport_kind,hospitalflow_transport.purpose,timestamptz,uuid),
    hospitalflow_transport.reschedule(uuid,uuid,uuid,uuid,timestamptz,integer,uuid),
    hospitalflow_transport.create_return(uuid,uuid,uuid,timestamptz,integer,uuid),
    hospitalflow_transport.assign_task(uuid,uuid,uuid,boolean,integer,uuid),
    hospitalflow_transport.respond_assignment(uuid,uuid,uuid,boolean,integer,uuid),
    hospitalflow_transport.reserve_equipment(uuid,uuid,uuid,integer,uuid),
    hospitalflow_transport.release_equipment(uuid,uuid,integer,uuid),
    hospitalflow_transport.evaluate_destination(uuid,uuid,integer,uuid),
    hospitalflow_transport.confirm_pickup(uuid,uuid,uuid,integer,uuid),
    hospitalflow_transport.start_transport(uuid,uuid,integer,uuid),
    hospitalflow_transport.confirm_arrival(uuid,uuid,uuid,uuid,integer,uuid),
    hospitalflow_transport.submit_handover(uuid,uuid,uuid,integer,uuid),
    hospitalflow_transport.confirm_handover(uuid,uuid,uuid,integer,uuid),
    hospitalflow_transport.apply_transfer(uuid,uuid,uuid,integer,uuid),
    hospitalflow_transport.finish_transport(uuid,uuid,boolean,integer,uuid),
    hospitalflow_transport.escalate(uuid,uuid,hospitalflow_workflow.escalation_reason,integer,uuid),
    hospitalflow_transport.resolve_escalation(uuid,uuid,uuid,integer,uuid),
    hospitalflow_transport.work_queue(uuid,uuid,integer),
    hospitalflow_transport.history(uuid,uuid,integer),
    hospitalflow_transport.equipment(uuid,integer),
    hospitalflow_transport.plan_history(uuid,uuid,integer),
    hospitalflow_transport.mode_catalog(uuid)
TO hospitalflow_runtime;

WITH grants(role_code,permission_code) AS (VALUES
    ('HOSPITAL_ADMIN','transport.mode.manage'),
    ('HOSPITAL_ADMIN','transport.equipment.manage'),
    ('HOSPITAL_ADMIN','transport.equipment.read'),
    ('HOSPITAL_ADMIN','transport.readiness.manage'),
    ('TRANSPORT_COORDINATOR','transport.request.read'),
    ('TRANSPORT_COORDINATOR','transport.history.read'),
    ('TRANSPORT_COORDINATOR','transport.task.assign'),
    ('TRANSPORT_COORDINATOR','transport.request.reschedule'),
    ('TRANSPORT_COORDINATOR','transport.request.cancel'),
    ('TRANSPORT_COORDINATOR','transport.task.complete'),
    ('TRANSPORT_COORDINATOR','transport.equipment.reserve'),
    ('TRANSPORT_COORDINATOR','transport.equipment.read'),
    ('TRANSPORT_COORDINATOR','transport.readiness.evaluate'),
    ('TRANSPORT_COORDINATOR','transport.escalation.manage'),
    ('TRANSPORT_STAFF','transport.request.read'),
    ('TRANSPORT_STAFF','transport.history.read'),
    ('TRANSPORT_STAFF','transport.task.accept'),
    ('TRANSPORT_STAFF','transport.task.execute'),
    ('TRANSPORT_STAFF','transport.destination.arrive'),
    ('TRANSPORT_STAFF','transport.handover.submit'),
    ('TRANSPORT_STAFF','transport.escalation.report'),
    ('NURSE','transport.request.create'),
    ('NURSE','transport.patient.pickup'),
    ('NURSE','transport.handover.confirm'),
    ('NURSE','transport.care.transfer'),
    ('NURSE','transport.return.create'),
    ('NURSE','transport.request.read'),
    ('NURSE','transport.history.read'),
    ('HEAD_NURSE','transport.request.create'),
    ('HEAD_NURSE','transport.patient.pickup'),
    ('HEAD_NURSE','transport.handover.confirm'),
    ('HEAD_NURSE','transport.care.transfer'),
    ('HEAD_NURSE','transport.return.create'),
    ('HEAD_NURSE','transport.request.read'),
    ('HEAD_NURSE','transport.history.read'),
    ('DOCTOR','transport.request.create'),
    ('DOCTOR','transport.patient.pickup'),
    ('DOCTOR','transport.handover.confirm'),
    ('DOCTOR','transport.care.transfer'),
    ('DOCTOR','transport.return.create'),
    ('DOCTOR','transport.request.read'),
    ('DOCTOR','transport.history.read')
), permissions AS (
    INSERT INTO hospitalflow_iam.permissions(code,description)
    SELECT DISTINCT permission_code,replace(permission_code,'.',' ')||' in the authorized transport context' FROM grants
    RETURNING id,code
)
INSERT INTO hospitalflow_iam.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM grants g
JOIN hospitalflow_iam.roles r ON r.code=g.role_code AND r.scope='HOSPITAL'
JOIN permissions p ON p.code=g.permission_code;

COMMIT;
