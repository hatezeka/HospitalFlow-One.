BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;
CREATE SCHEMA hospitalflow_workflow;
CREATE TYPE hospitalflow_workflow.context_kind AS ENUM ('OPERATIONAL', 'PATIENT');
CREATE TYPE hospitalflow_workflow.priority AS ENUM ('LOW', 'NORMAL', 'HIGH', 'URGENT');
CREATE TYPE hospitalflow_workflow.request_status AS ENUM ('OPEN', 'COMPLETED', 'CANCELLED');
CREATE TYPE hospitalflow_workflow.task_status AS ENUM ('PENDING', 'ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'PENDING_VERIFICATION', 'VERIFIED', 'COMPLETED', 'CANCELLED');
CREATE TYPE hospitalflow_workflow.assignment_status AS ENUM ('OFFERED', 'ACCEPTED', 'REJECTED', 'REVOKED', 'FINISHED');
CREATE TYPE hospitalflow_workflow.dependency_kind AS ENUM ('FINISH_TO_START', 'FINISH_TO_FINISH');
CREATE TYPE hospitalflow_workflow.verification_status AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'VOIDED');
CREATE TYPE hospitalflow_workflow.escalation_reason AS ENUM ('ASSISTANCE', 'SUPERVISOR', 'BLOCKED', 'REASSIGNMENT');
ALTER TABLE hospitalflow_care.encounters ADD CONSTRAINT encounters_hospital_id_patient_id_id_key UNIQUE (hospital_id, patient_id, id);

CREATE TABLE hospitalflow_workflow.request_categories (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code varchar(32) NOT NULL,
    name varchar(100) NOT NULL,
    context_kind hospitalflow_workflow.context_kind NOT NULL,
    active boolean NOT NULL DEFAULT true,
    requires_verification boolean NOT NULL DEFAULT false,
    UNIQUE (code),
    CHECK (code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,31}$'),
    CHECK (btrim(name) <> '')
);

CREATE TABLE hospitalflow_workflow.service_requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    category_id uuid NOT NULL,
    originator_membership_id uuid NOT NULL,
    patient_id uuid,
    encounter_id uuid,
    source_department_id uuid,
    destination_department_id uuid,
    room_id uuid,
    priority hospitalflow_workflow.priority NOT NULL DEFAULT 'NORMAL',
    status hospitalflow_workflow.request_status NOT NULL DEFAULT 'OPEN',
    version integer NOT NULL DEFAULT 0,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id, id),
    FOREIGN KEY (hospital_id) REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (category_id) REFERENCES hospitalflow_workflow.request_categories(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id, originator_membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id, patient_id) REFERENCES hospitalflow_care.patients(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id, patient_id, encounter_id) REFERENCES hospitalflow_care.encounters(hospital_id, patient_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id, source_department_id) REFERENCES hospitalflow_org.departments(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id, destination_department_id) REFERENCES hospitalflow_org.departments(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id, room_id) REFERENCES hospitalflow_org.rooms(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (version >= 0),
    CHECK ((patient_id IS NULL) = (encounter_id IS NULL))
);

CREATE TABLE hospitalflow_workflow.tasks (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    request_id uuid NOT NULL,
    code varchar(32) NOT NULL,
    department_id uuid,
    required boolean NOT NULL DEFAULT true,
    requires_verification boolean NOT NULL DEFAULT false,
    priority hospitalflow_workflow.priority NOT NULL DEFAULT 'NORMAL',
    status hospitalflow_workflow.task_status NOT NULL DEFAULT 'PENDING',
    version integer NOT NULL DEFAULT 0,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id, id),
    UNIQUE (hospital_id, request_id, id),
    UNIQUE (hospital_id, request_id, code),
    FOREIGN KEY (hospital_id, request_id) REFERENCES hospitalflow_workflow.service_requests(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id, department_id) REFERENCES hospitalflow_org.departments(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,31}$'),
    CHECK (version >= 0)
);

CREATE TABLE hospitalflow_workflow.task_assignments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    task_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    status hospitalflow_workflow.assignment_status NOT NULL DEFAULT 'OFFERED',
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ended_at timestamptz(3),
    FOREIGN KEY (hospital_id, task_id) REFERENCES hospitalflow_workflow.tasks(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id, staff_id) REFERENCES hospitalflow_care.staff(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((status IN ('OFFERED','ACCEPTED')) = (ended_at IS NULL)),
    CHECK (ended_at IS NULL OR ended_at >= created_at)
);

CREATE TABLE hospitalflow_workflow.task_dependencies (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    request_id uuid NOT NULL,
    task_id uuid NOT NULL,
    predecessor_id uuid NOT NULL,
    kind hospitalflow_workflow.dependency_kind NOT NULL,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id, request_id, task_id, predecessor_id),
    FOREIGN KEY (hospital_id, request_id, task_id) REFERENCES hospitalflow_workflow.tasks(hospital_id, request_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id, request_id, predecessor_id) REFERENCES hospitalflow_workflow.tasks(hospital_id, request_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (task_id <> predecessor_id)
);

CREATE TABLE hospitalflow_workflow.task_verifications (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    task_id uuid NOT NULL,
    submitted_by_staff_id uuid NOT NULL,
    decided_by_membership_id uuid,
    status hospitalflow_workflow.verification_status NOT NULL DEFAULT 'PENDING',
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    decided_at timestamptz(3),
    FOREIGN KEY (hospital_id, task_id) REFERENCES hospitalflow_workflow.tasks(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id, submitted_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id, decided_by_membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((status = 'PENDING' AND decided_by_membership_id IS NULL AND decided_at IS NULL) OR (status <> 'PENDING' AND decided_by_membership_id IS NOT NULL AND decided_at IS NOT NULL)),
    CHECK (decided_at IS NULL OR decided_at >= created_at)
);

CREATE TABLE hospitalflow_workflow.task_escalations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    task_id uuid NOT NULL,
    destination_department_id uuid NOT NULL,
    opened_by_membership_id uuid NOT NULL,
    resolved_by_membership_id uuid,
    reason hospitalflow_workflow.escalation_reason NOT NULL,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    resolved_at timestamptz(3),
    FOREIGN KEY (hospital_id, task_id) REFERENCES hospitalflow_workflow.tasks(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id, destination_department_id) REFERENCES hospitalflow_org.departments(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id, opened_by_membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id, resolved_by_membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((resolved_at IS NULL) = (resolved_by_membership_id IS NULL)),
    CHECK (resolved_at IS NULL OR resolved_at >= created_at)
);

CREATE TABLE hospitalflow_workflow.workflow_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    request_id uuid NOT NULL,
    resource_id uuid NOT NULL,
    actor_auth_user_id uuid,
    event_type varchar(48) NOT NULL,
    details jsonb NOT NULL,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id, id),
    FOREIGN KEY (hospital_id, request_id) REFERENCES hospitalflow_workflow.service_requests(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (jsonb_typeof(details) = 'object')
);

CREATE TABLE hospitalflow_workflow.outbox (
    event_id uuid PRIMARY KEY,
    hospital_id uuid NOT NULL,
    event_type varchar(48) NOT NULL,
    schema_version integer NOT NULL DEFAULT 1,
    payload jsonb NOT NULL,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    published_at timestamptz(3),
    FOREIGN KEY (hospital_id, event_id) REFERENCES hospitalflow_workflow.workflow_events(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (schema_version = 1),
    CHECK (jsonb_typeof(payload) = 'object'),
    CHECK (published_at IS NULL OR published_at >= created_at)
);

CREATE TABLE hospitalflow_workflow.idempotency (
    hospital_id uuid NOT NULL,
    actor_auth_user_id uuid NOT NULL,
    operation varchar(32) NOT NULL,
    key uuid NOT NULL,
    payload_hash bytea NOT NULL,
    result_id uuid,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (hospital_id, actor_auth_user_id, operation, key),
    FOREIGN KEY (hospital_id) REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (octet_length(payload_hash) = 32)
);

CREATE INDEX service_requests_category_id_idx ON hospitalflow_workflow.service_requests(category_id);
CREATE INDEX service_requests_hospital_id_originator_membership_id_idx ON hospitalflow_workflow.service_requests(hospital_id, originator_membership_id);
CREATE INDEX service_requests_hospital_id_patient_id_encounter_id_idx ON hospitalflow_workflow.service_requests(hospital_id, patient_id, encounter_id);
CREATE INDEX service_requests_hospital_id_source_department_id_idx ON hospitalflow_workflow.service_requests(hospital_id, source_department_id);
CREATE INDEX service_requests_hospital_id_destination_department_id_idx ON hospitalflow_workflow.service_requests(hospital_id, destination_department_id);
CREATE INDEX service_requests_hospital_id_room_id_idx ON hospitalflow_workflow.service_requests(hospital_id, room_id);
CREATE INDEX tasks_hospital_id_department_id_idx ON hospitalflow_workflow.tasks(hospital_id, department_id);
CREATE INDEX task_assignments_hospital_id_task_id_idx ON hospitalflow_workflow.task_assignments(hospital_id, task_id);
CREATE INDEX task_assignments_hospital_id_staff_id_idx ON hospitalflow_workflow.task_assignments(hospital_id, staff_id);
CREATE INDEX task_dependencies_hospital_id_request_id_predecessor_id_idx ON hospitalflow_workflow.task_dependencies(hospital_id, request_id, predecessor_id);
CREATE INDEX task_verifications_hospital_id_task_id_idx ON hospitalflow_workflow.task_verifications(hospital_id, task_id);
CREATE INDEX task_verifications_hospital_id_submitted_by_staff_id_idx ON hospitalflow_workflow.task_verifications(hospital_id, submitted_by_staff_id);
CREATE INDEX task_verifications_hospital_id_decided_by_membership_id_idx ON hospitalflow_workflow.task_verifications(hospital_id, decided_by_membership_id);
CREATE INDEX task_escalations_hospital_id_task_id_idx ON hospitalflow_workflow.task_escalations(hospital_id, task_id);
CREATE INDEX task_escalations_hospital_id_destination_department_id_idx ON hospitalflow_workflow.task_escalations(hospital_id, destination_department_id);
CREATE INDEX task_escalations_hospital_id_opened_by_membership_id_idx ON hospitalflow_workflow.task_escalations(hospital_id, opened_by_membership_id);
CREATE INDEX task_escalations_hospital_id_resolved_by_membership_id_idx ON hospitalflow_workflow.task_escalations(hospital_id, resolved_by_membership_id);
CREATE INDEX workflow_events_hospital_id_request_id_created_at_idx ON hospitalflow_workflow.workflow_events(hospital_id, request_id, created_at);
CREATE UNIQUE INDEX task_assignment_one_active ON hospitalflow_workflow.task_assignments(task_id) WHERE ended_at IS NULL;
CREATE UNIQUE INDEX task_verification_one_pending ON hospitalflow_workflow.task_verifications(task_id) WHERE status = 'PENDING';
CREATE UNIQUE INDEX task_escalation_one_open ON hospitalflow_workflow.task_escalations(task_id) WHERE resolved_at IS NULL;
CREATE INDEX outbox_pending ON hospitalflow_workflow.outbox(created_at, event_id) WHERE published_at IS NULL;


CREATE FUNCTION hospitalflow_workflow.member(h uuid)
RETURNS uuid LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT m.id FROM hospitalflow_iam.hospital_memberships m
    JOIN hospitalflow_iam.application_profiles p ON p.id = m.profile_id
    JOIN hospitalflow.hospitals hos ON hos.id = m.hospital_id
    WHERE m.hospital_id = h AND m.status = 'ACTIVE' AND p.status = 'ACTIVE' AND hos.status = 'ACTIVE'
      AND p.auth_user_id = hospitalflow_iam.auth_subject();
$$;

CREATE FUNCTION hospitalflow_workflow.member_has_role(member_key uuid, codes text[])
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (
        SELECT 1 FROM hospitalflow_iam.membership_roles a JOIN hospitalflow_iam.roles r ON r.id = a.role_id
        WHERE a.membership_id = member_key AND a.revoked_at IS NULL AND r.scope = 'HOSPITAL' AND r.code = ANY(codes)
    );
$$;

CREATE FUNCTION hospitalflow_workflow.linked_patient(h uuid, patient_key uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (
        SELECT 1 FROM hospitalflow_care.patient_account_links l
        JOIN hospitalflow_care.patients p ON p.id = l.patient_id
        JOIN hospitalflow_iam.application_profiles profile ON profile.id = l.profile_id
        JOIN hospitalflow.hospitals hos ON hos.id = l.hospital_id
        WHERE l.hospital_id = h AND l.patient_id = patient_key AND l.ended_at IS NULL
          AND p.status = 'ACTIVE' AND p.identity_status = 'VERIFIED' AND profile.status = 'ACTIVE'
          AND hos.status = 'ACTIVE' AND profile.auth_user_id = hospitalflow_iam.auth_subject()
    );
$$;

CREATE FUNCTION hospitalflow_workflow.manage_scope(r hospitalflow_workflow.service_requests)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN r.patient_id IS NULL THEN
        hospitalflow_workflow.member_has_role(hospitalflow_workflow.member(r.hospital_id),
                                             ARRAY['HOSPITAL_ADMIN','CLEANING_SUPERVISOR'])
    ELSE hospitalflow_care.can_care(r.hospital_id, r.encounter_id, 'encounter.read.assigned') END;
$$;

CREATE FUNCTION hospitalflow_workflow.can_manage(r hospitalflow_workflow.service_requests, permission text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_iam.has_hospital_permission(r.hospital_id, permission)
       AND hospitalflow_workflow.manage_scope(r);
$$;

CREATE FUNCTION hospitalflow_workflow.eligible_staff(
    r hospitalflow_workflow.service_requests, t hospitalflow_workflow.tasks, staff_key uuid
)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_care.staff_is_active(r.hospital_id, staff_key)
       AND EXISTS (
          SELECT 1 FROM hospitalflow_care.staff s
          JOIN hospitalflow_iam.membership_roles a ON a.membership_id = s.membership_id
          JOIN hospitalflow_iam.roles role ON role.id = a.role_id
          JOIN hospitalflow_iam.role_permissions rp ON rp.role_id = role.id
          JOIN hospitalflow_iam.permissions p ON p.id = rp.permission_id
          WHERE s.hospital_id = r.hospital_id AND s.id = staff_key AND a.revoked_at IS NULL
            AND role.scope = 'HOSPITAL' AND p.code = 'workflow.task.execute'
            AND ((r.patient_id IS NULL AND role.code = 'CLEANER')
              OR (r.patient_id IS NOT NULL AND role.code IN ('NURSE', 'HEAD_NURSE')))
       )
       AND (t.department_id IS NULL OR EXISTS (
            SELECT 1 FROM hospitalflow_care.staff_department_assignments d
            JOIN hospitalflow_org.departments dept ON dept.id = d.department_id
            LEFT JOIN hospitalflow_org.wards w ON w.id = d.ward_id
            WHERE d.staff_id = staff_key AND d.hospital_id = r.hospital_id AND d.department_id = t.department_id
              AND d.ended_at IS NULL AND dept.status = 'ACTIVE' AND (d.ward_id IS NULL OR w.status = 'ACTIVE')
       ))
       AND (r.patient_id IS NULL OR EXISTS (
          SELECT 1 FROM hospitalflow_care.care_team_assignments a
          JOIN hospitalflow_care.encounters e ON e.id = a.encounter_id
          JOIN hospitalflow_care.patients p ON p.id = e.patient_id
          WHERE e.id = r.encounter_id AND e.hospital_id = r.hospital_id AND p.id = r.patient_id
            AND e.status IN ('REGISTERED','ACTIVE') AND p.status = 'ACTIVE'
            AND a.staff_id = staff_key AND a.kind = 'NURSE' AND a.ended_at IS NULL
            AND hospitalflow_care.is_eligible_for_team(r.hospital_id, staff_key, a.kind)
       ));
$$;

CREATE FUNCTION hospitalflow_workflow.assigned_actor(r hospitalflow_workflow.service_requests, t hospitalflow_workflow.tasks)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (
        SELECT 1 FROM hospitalflow_workflow.task_assignments a
        WHERE a.hospital_id = t.hospital_id AND a.task_id = t.id AND a.ended_at IS NULL
          AND a.staff_id = hospitalflow_care.current_staff(t.hospital_id)
          AND hospitalflow_workflow.eligible_staff(r, t, a.staff_id)
    );
$$;

CREATE FUNCTION hospitalflow_workflow.read_task(h uuid, task_key uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (SELECT 1 FROM hospitalflow_workflow.tasks t
      JOIN hospitalflow_workflow.service_requests r ON r.id = t.request_id
      WHERE t.hospital_id = h AND t.id = task_key
        AND hospitalflow_iam.has_hospital_permission(h, 'workflow.task.read.assigned')
        AND (hospitalflow_workflow.can_manage(r, 'workflow.task.assign') OR hospitalflow_workflow.assigned_actor(r, t)));
$$;

CREATE FUNCTION hospitalflow_workflow.read_request(h uuid, request_key uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (
        SELECT 1 FROM hospitalflow_workflow.service_requests r
        WHERE r.hospital_id = h AND r.id = request_key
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

CREATE FUNCTION hospitalflow_workflow.claim(h uuid, operation_name text, request_key uuid, data jsonb)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    actor uuid := hospitalflow_iam.auth_subject();
    hash bytea := sha256(convert_to(data::text, 'UTF8'));
    registered hospitalflow_workflow.idempotency%ROWTYPE;
BEGIN
    IF actor IS NULL OR request_key IS NULL THEN
        RAISE EXCEPTION 'Verified actor and idempotency key are required.' USING ERRCODE = '23514';
    END IF;
    INSERT INTO hospitalflow_workflow.idempotency (hospital_id, actor_auth_user_id, operation, key, payload_hash)
    VALUES (h, actor, operation_name, request_key, hash) ON CONFLICT DO NOTHING;
    SELECT i.* INTO STRICT registered FROM hospitalflow_workflow.idempotency i
    WHERE i.hospital_id = h AND i.actor_auth_user_id = actor AND i.operation = operation_name AND i.key = request_key FOR UPDATE;
    IF registered.payload_hash <> hash THEN
        RAISE EXCEPTION 'Idempotency key conflicts with a different payload.' USING ERRCODE = '23505';
    END IF;
    RETURN registered.result_id;
END;
$$;

CREATE FUNCTION hospitalflow_workflow.retain_result(h uuid, operation_name text, request_key uuid, result uuid)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    UPDATE hospitalflow_workflow.idempotency i SET result_id = result
    WHERE i.hospital_id = h AND i.actor_auth_user_id = hospitalflow_iam.auth_subject()
      AND i.operation = operation_name AND i.key = request_key AND i.result_id IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'No pending idempotency key.' USING ERRCODE = '23514'; END IF;
    RETURN result;
END;
$$;

CREATE FUNCTION hospitalflow_workflow.lock_request(h uuid, request_key uuid)
RETURNS hospitalflow_workflow.service_requests LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE row_data hospitalflow_workflow.service_requests%ROWTYPE;
BEGIN
    SELECT r.* INTO row_data FROM hospitalflow_workflow.service_requests r
    WHERE r.hospital_id = h AND r.id = request_key FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Workflow operation denied.' USING ERRCODE = '42501'; END IF;
    RETURN row_data;
END;
$$;

CREATE FUNCTION hospitalflow_workflow.task_parent(h uuid, task_key uuid)
RETURNS hospitalflow_workflow.service_requests LANGUAGE sql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_workflow.lock_request(h, (
        SELECT t.request_id FROM hospitalflow_workflow.tasks t WHERE t.hospital_id = h AND t.id = task_key));
$$;

CREATE FUNCTION hospitalflow_workflow.require_version(
    status hospitalflow_workflow.request_status, actual integer, expected integer
)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF expected IS NULL OR actual <> expected THEN
        RAISE EXCEPTION 'Workflow version conflict.' USING ERRCODE = '40001';
    END IF;
    IF status <> 'OPEN' THEN RAISE EXCEPTION 'Request is terminal.' USING ERRCODE = '23514'; END IF;
END;
$$;

CREATE FUNCTION hospitalflow_workflow.blocked(task_key uuid, start_only boolean)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (
        SELECT 1 FROM hospitalflow_workflow.task_dependencies d
        JOIN hospitalflow_workflow.tasks p ON p.id = d.predecessor_id
        WHERE d.task_id = task_key AND p.status <> 'COMPLETED'
          AND (NOT start_only OR d.kind = 'FINISH_TO_START')
    );
$$;

CREATE FUNCTION hospitalflow_workflow.guard_dependency()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    -- A write to the parent serializes graph writers, including older transaction snapshots.
    UPDATE hospitalflow_workflow.service_requests r SET version = version + 1
    WHERE r.hospital_id = NEW.hospital_id AND r.id = NEW.request_id AND r.status = 'OPEN';
    IF NOT FOUND OR NEW.task_id = NEW.predecessor_id OR NOT EXISTS (
        SELECT 1 FROM hospitalflow_workflow.tasks t WHERE t.hospital_id = NEW.hospital_id AND t.request_id = NEW.request_id
           AND t.id = NEW.task_id AND t.status IN ('PENDING','ASSIGNED','ACCEPTED')
    ) THEN
        RAISE EXCEPTION 'Dependency requires a non-started task in the same open request.' USING ERRCODE = '23514';
    END IF;
    IF EXISTS (
        WITH RECURSIVE parents(id) AS (
            SELECT NEW.predecessor_id
            UNION
            SELECT d.predecessor_id FROM hospitalflow_workflow.task_dependencies d JOIN parents p ON p.id = d.task_id
            WHERE d.hospital_id = NEW.hospital_id AND d.request_id = NEW.request_id
        )
        SELECT 1 FROM parents WHERE id = NEW.task_id
    ) THEN
        RAISE EXCEPTION 'Dependency cycle.' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER dependency_guard BEFORE INSERT ON hospitalflow_workflow.task_dependencies
FOR EACH ROW EXECUTE FUNCTION hospitalflow_workflow.guard_dependency();

CREATE FUNCTION hospitalflow_workflow.guard_task_creation()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    UPDATE hospitalflow_workflow.service_requests SET version = version + 1
    WHERE hospital_id = NEW.hospital_id AND id = NEW.request_id AND status = 'OPEN';
    IF NOT FOUND OR NEW.status <> 'PENDING' OR NEW.version <> 0 THEN
        RAISE EXCEPTION 'Task creation requires an open, matching request and initial state.' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER task_creation_guard BEFORE INSERT ON hospitalflow_workflow.tasks
FOR EACH ROW EXECUTE FUNCTION hospitalflow_workflow.guard_task_creation();

CREATE FUNCTION hospitalflow_workflow.guard_request_creation()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NEW.status <> 'OPEN' OR NEW.version <> 0 OR NEW.priority <> 'NORMAL' OR NOT EXISTS (
        SELECT 1 FROM hospitalflow_workflow.request_categories c WHERE c.id = NEW.category_id AND c.active
          AND ((c.code = 'CLEANING' AND c.context_kind = 'OPERATIONAL' AND NEW.patient_id IS NULL
                    AND NEW.encounter_id IS NULL AND NEW.room_id IS NOT NULL)
            OR (c.code = 'PATIENT_ASSISTANCE' AND c.context_kind = 'PATIENT' AND NEW.patient_id IS NOT NULL
                    AND NEW.encounter_id IS NOT NULL AND NEW.source_department_id IS NULL AND NEW.destination_department_id IS NULL))
    ) THEN RAISE EXCEPTION 'Invalid request category, context or initial state.' USING ERRCODE = '23514'; END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER request_creation_guard BEFORE INSERT ON hospitalflow_workflow.service_requests
FOR EACH ROW EXECUTE FUNCTION hospitalflow_workflow.guard_request_creation();

CREATE FUNCTION hospitalflow_workflow.ready_to_close(r hospitalflow_workflow.service_requests)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT (r.status = 'CANCELLED' OR EXISTS (
        SELECT 1 FROM hospitalflow_workflow.tasks t WHERE t.hospital_id = r.hospital_id AND t.request_id = r.id AND t.required
    )) AND NOT EXISTS (
        SELECT 1 FROM hospitalflow_workflow.tasks t WHERE t.hospital_id = r.hospital_id AND t.request_id = r.id AND
          (t.status NOT IN ('COMPLETED','CANCELLED') OR (r.status = 'COMPLETED' AND t.required AND t.status <> 'COMPLETED')
           OR EXISTS (SELECT 1 FROM hospitalflow_workflow.task_escalations x WHERE x.hospital_id = r.hospital_id AND x.task_id = t.id AND x.resolved_at IS NULL)
           OR EXISTS (SELECT 1 FROM hospitalflow_workflow.task_assignments a WHERE a.hospital_id = r.hospital_id AND a.task_id = t.id AND a.ended_at IS NULL)
           OR EXISTS (SELECT 1 FROM hospitalflow_workflow.task_verifications v WHERE v.hospital_id = r.hospital_id AND v.task_id = t.id AND v.status = 'PENDING'))
    );
$$;

CREATE FUNCTION hospitalflow_workflow.protect_rows()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE field text;
BEGIN
    IF TG_OP IN ('DELETE','TRUNCATE') OR TG_TABLE_NAME IN ('workflow_events','outbox','task_dependencies') THEN
        RAISE EXCEPTION 'Workflow history must be retained.' USING ERRCODE = '23514';
    END IF;
    FOREACH field IN ARRAY TG_ARGV LOOP
        IF to_jsonb(OLD) -> field IS DISTINCT FROM to_jsonb(NEW) -> field THEN
            RAISE EXCEPTION 'Workflow ownership and identity are immutable.' USING ERRCODE = '23514';
        END IF;
    END LOOP;
    IF TG_TABLE_NAME IN ('service_requests','tasks') THEN
        IF OLD.status IN ('COMPLETED','CANCELLED') OR NEW.version <> OLD.version + 1 THEN
            RAISE EXCEPTION 'Terminal state or invalid version.' USING ERRCODE = '23514';
        END IF;
        NEW.updated_at := GREATEST(OLD.updated_at, statement_timestamp());
    END IF;
    IF TG_TABLE_NAME = 'service_requests' THEN
        IF NEW.status IS DISTINCT FROM OLD.status AND NOT hospitalflow_workflow.ready_to_close(NEW) THEN
            RAISE EXCEPTION 'Request has unfinished work, verification or escalation.' USING ERRCODE = '23514';
        END IF;
    END IF;
    IF TG_TABLE_NAME = 'tasks' THEN
      IF OLD.status IS DISTINCT FROM NEW.status THEN
        IF NEW.status = 'IN_PROGRESS' AND OLD.status = 'ACCEPTED'
           AND hospitalflow_workflow.blocked(NEW.id, true) THEN
            RAISE EXCEPTION 'A mandatory predecessor must finish before execution.' USING ERRCODE = '23514';
        END IF;
        IF NEW.status = 'VERIFIED' AND NOT EXISTS (
          SELECT 1 FROM hospitalflow_workflow.task_verifications v WHERE v.task_id = NEW.id AND v.status = 'APPROVED'
        ) THEN RAISE EXCEPTION 'An approved verification is required.' USING ERRCODE = '23514'; END IF;
        IF NEW.status = 'COMPLETED' AND (
          hospitalflow_workflow.blocked(NEW.id, false)
          OR (NEW.requires_verification AND OLD.status <> 'VERIFIED')
          OR EXISTS (SELECT 1 FROM hospitalflow_workflow.task_escalations x WHERE x.task_id = NEW.id AND x.resolved_at IS NULL)
          OR NOT EXISTS (SELECT 1 FROM hospitalflow_workflow.task_assignments a WHERE a.task_id = NEW.id AND a.status = 'FINISHED')
        ) THEN RAISE EXCEPTION 'Task completion requires verified, assigned and unblocked work.' USING ERRCODE = '23514'; END IF;
        IF NOT (
            (OLD.status = 'PENDING' AND NEW.status IN ('ASSIGNED','CANCELLED')) OR
            (OLD.status = 'ASSIGNED' AND NEW.status IN ('ACCEPTED','PENDING','CANCELLED')) OR
            (OLD.status = 'ACCEPTED' AND NEW.status IN ('IN_PROGRESS','ASSIGNED','CANCELLED')) OR
            (OLD.status = 'IN_PROGRESS' AND NEW.status IN ('PENDING_VERIFICATION','ASSIGNED','COMPLETED','CANCELLED')) OR
            (OLD.status = 'PENDING_VERIFICATION' AND NEW.status IN ('VERIFIED','IN_PROGRESS','CANCELLED')) OR
            (OLD.status = 'VERIFIED' AND NEW.status IN ('COMPLETED','CANCELLED'))
        ) THEN RAISE EXCEPTION 'Invalid task transition.' USING ERRCODE = '23514'; END IF;
      END IF;
    END IF;
    IF TG_TABLE_NAME = 'task_assignments' THEN
        IF OLD.ended_at IS NOT NULL OR NOT (
            (OLD.status = 'OFFERED' AND NEW.status IN ('ACCEPTED','REJECTED','REVOKED')) OR
            (OLD.status = 'ACCEPTED' AND NEW.status IN ('REVOKED','FINISHED'))
        ) THEN RAISE EXCEPTION 'Invalid assignment transition.' USING ERRCODE = '23514'; END IF;
    ELSIF TG_TABLE_NAME = 'task_verifications' THEN
        IF OLD.status <> 'PENDING' OR NEW.status = 'PENDING' THEN
            RAISE EXCEPTION 'Verification is already decided.' USING ERRCODE = '23514';
        END IF;
    ELSIF TG_TABLE_NAME = 'task_escalations' THEN
        IF OLD.resolved_at IS NOT NULL OR NEW.resolved_at IS NULL THEN
            RAISE EXCEPTION 'Escalation can only be resolved once.' USING ERRCODE = '23514';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER service_requests_protect BEFORE UPDATE OR DELETE ON hospitalflow_workflow.service_requests
FOR EACH ROW EXECUTE FUNCTION hospitalflow_workflow.protect_rows('id', 'hospital_id', 'category_id', 'originator_membership_id', 'patient_id', 'encounter_id', 'source_department_id', 'destination_department_id', 'room_id', 'created_at');
CREATE TRIGGER service_requests_no_truncate BEFORE TRUNCATE ON hospitalflow_workflow.service_requests
FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_workflow.protect_rows();
CREATE TRIGGER tasks_protect BEFORE UPDATE OR DELETE ON hospitalflow_workflow.tasks
FOR EACH ROW EXECUTE FUNCTION hospitalflow_workflow.protect_rows('id', 'hospital_id', 'request_id', 'code', 'department_id', 'required', 'requires_verification', 'created_at');
CREATE TRIGGER tasks_no_truncate BEFORE TRUNCATE ON hospitalflow_workflow.tasks
FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_workflow.protect_rows();
CREATE TRIGGER task_assignments_protect BEFORE UPDATE OR DELETE ON hospitalflow_workflow.task_assignments
FOR EACH ROW EXECUTE FUNCTION hospitalflow_workflow.protect_rows('id', 'hospital_id', 'task_id', 'staff_id', 'created_at');
CREATE TRIGGER task_assignments_no_truncate BEFORE TRUNCATE ON hospitalflow_workflow.task_assignments
FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_workflow.protect_rows();
CREATE TRIGGER task_dependencies_protect BEFORE UPDATE OR DELETE ON hospitalflow_workflow.task_dependencies
FOR EACH ROW EXECUTE FUNCTION hospitalflow_workflow.protect_rows();
CREATE TRIGGER task_dependencies_no_truncate BEFORE TRUNCATE ON hospitalflow_workflow.task_dependencies
FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_workflow.protect_rows();
CREATE TRIGGER task_verifications_protect BEFORE UPDATE OR DELETE ON hospitalflow_workflow.task_verifications
FOR EACH ROW EXECUTE FUNCTION hospitalflow_workflow.protect_rows('id', 'hospital_id', 'task_id', 'submitted_by_staff_id', 'created_at');
CREATE TRIGGER task_verifications_no_truncate BEFORE TRUNCATE ON hospitalflow_workflow.task_verifications
FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_workflow.protect_rows();
CREATE TRIGGER task_escalations_protect BEFORE UPDATE OR DELETE ON hospitalflow_workflow.task_escalations
FOR EACH ROW EXECUTE FUNCTION hospitalflow_workflow.protect_rows('id', 'hospital_id', 'task_id', 'destination_department_id', 'opened_by_membership_id', 'reason', 'created_at');
CREATE TRIGGER task_escalations_no_truncate BEFORE TRUNCATE ON hospitalflow_workflow.task_escalations
FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_workflow.protect_rows();
CREATE TRIGGER workflow_events_protect BEFORE UPDATE OR DELETE ON hospitalflow_workflow.workflow_events
FOR EACH ROW EXECUTE FUNCTION hospitalflow_workflow.protect_rows();
CREATE TRIGGER workflow_events_no_truncate BEFORE TRUNCATE ON hospitalflow_workflow.workflow_events
FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_workflow.protect_rows();
CREATE TRIGGER outbox_protect BEFORE UPDATE OR DELETE ON hospitalflow_workflow.outbox
FOR EACH ROW EXECUTE FUNCTION hospitalflow_workflow.protect_rows();
CREATE TRIGGER outbox_no_truncate BEFORE TRUNCATE ON hospitalflow_workflow.outbox
FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_workflow.protect_rows();

CREATE FUNCTION hospitalflow_workflow.record_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    prior jsonb;
    current_row jsonb := to_jsonb(NEW);
    request_key uuid;
    event_key uuid;
    event_name text;
BEGIN
    IF TG_OP = 'UPDATE' THEN prior := to_jsonb(OLD); END IF;
    IF TG_TABLE_NAME = 'service_requests' THEN
        request_key := NEW.id;
    ELSIF current_row ? 'request_id' THEN
        request_key := (current_row ->> 'request_id')::uuid;
    ELSE
        SELECT t.request_id INTO STRICT request_key FROM hospitalflow_workflow.tasks t WHERE t.id = NEW.task_id;
    END IF;
    event_name := TG_TABLE_NAME || '.' || CASE
        WHEN TG_OP = 'INSERT' THEN 'created'
        WHEN prior -> 'status' IS DISTINCT FROM current_row -> 'status' THEN lower(current_row ->> 'status')
        WHEN prior -> 'priority' IS DISTINCT FROM current_row -> 'priority' THEN 'priority_changed'
        WHEN prior -> 'resolved_at' IS DISTINCT FROM current_row -> 'resolved_at' THEN 'resolved'
        ELSE 'revision_changed' END;
    INSERT INTO hospitalflow_workflow.workflow_events (hospital_id, request_id, resource_id, actor_auth_user_id, event_type, details)
    VALUES (NEW.hospital_id, request_key, NEW.id, hospitalflow_iam.auth_subject(), event_name,
      jsonb_strip_nulls(jsonb_build_object('old_status', prior -> 'status', 'new_status', current_row -> 'status',
        'old_priority', prior -> 'priority', 'new_priority', current_row -> 'priority',
        'version', current_row -> 'version', 'transaction', pg_current_xact_id()::text,
        'dependency_kind', current_row -> 'kind', 'escalation_reason', current_row -> 'reason')))
    RETURNING id INTO event_key;
    IF event_name NOT LIKE '%.revision_changed' THEN
        INSERT INTO hospitalflow_workflow.outbox(event_id, hospital_id, event_type, payload)
        VALUES (event_key, NEW.hospital_id, event_name, jsonb_build_object('requestId', request_key, 'resourceId', NEW.id));
    END IF;
    RETURN NULL;
END;
$$;
CREATE TRIGGER service_requests_audit AFTER INSERT OR UPDATE ON hospitalflow_workflow.service_requests
FOR EACH ROW EXECUTE FUNCTION hospitalflow_workflow.record_change();
CREATE TRIGGER tasks_audit AFTER INSERT OR UPDATE ON hospitalflow_workflow.tasks
FOR EACH ROW EXECUTE FUNCTION hospitalflow_workflow.record_change();
CREATE TRIGGER task_assignments_audit AFTER INSERT OR UPDATE ON hospitalflow_workflow.task_assignments
FOR EACH ROW EXECUTE FUNCTION hospitalflow_workflow.record_change();
CREATE TRIGGER task_dependencies_audit AFTER INSERT OR UPDATE ON hospitalflow_workflow.task_dependencies
FOR EACH ROW EXECUTE FUNCTION hospitalflow_workflow.record_change();
CREATE TRIGGER task_verifications_audit AFTER INSERT OR UPDATE ON hospitalflow_workflow.task_verifications
FOR EACH ROW EXECUTE FUNCTION hospitalflow_workflow.record_change();
CREATE TRIGGER task_escalations_audit AFTER INSERT OR UPDATE ON hospitalflow_workflow.task_escalations
FOR EACH ROW EXECUTE FUNCTION hospitalflow_workflow.record_change();


CREATE FUNCTION hospitalflow_workflow.create_request(
    h uuid, category_code text, patient_key uuid, encounter_key uuid, source_key uuid,
    destination_key uuid, room_key uuid, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    category hospitalflow_workflow.request_categories%ROWTYPE;
    origin uuid := hospitalflow_workflow.member(h);
    result uuid;
BEGIN
    IF origin IS NULL OR NOT hospitalflow_iam.has_hospital_permission(h, 'workflow.request.create') THEN
        RAISE EXCEPTION 'Workflow operation denied.' USING ERRCODE = '42501';
    END IF;
    SELECT c.* INTO category FROM hospitalflow_workflow.request_categories c
    WHERE c.code = category_code AND c.active
      AND ((c.code = 'CLEANING' AND c.context_kind = 'OPERATIONAL')
        OR (c.code = 'PATIENT_ASSISTANCE' AND c.context_kind = 'PATIENT'));
    IF NOT FOUND THEN RAISE EXCEPTION 'Unknown or inactive workflow category.' USING ERRCODE = '23514'; END IF;
    IF category.context_kind = 'PATIENT' THEN
        IF patient_key IS NULL OR encounter_key IS NULL OR source_key IS NOT NULL OR destination_key IS NOT NULL
        THEN RAISE EXCEPTION 'Patient and encounter context is required and direct routing is unavailable.' USING ERRCODE = '23514'; END IF;
        IF NOT hospitalflow_workflow.linked_patient(h, patient_key)
           AND NOT hospitalflow_care.can_care(h, encounter_key, 'encounter.read.assigned')
        THEN RAISE EXCEPTION 'Workflow operation denied.' USING ERRCODE = '42501'; END IF;
        IF NOT EXISTS (SELECT 1 FROM hospitalflow_care.encounters e
               JOIN hospitalflow_care.patients p ON p.id = e.patient_id
               WHERE e.hospital_id = h AND e.id = encounter_key AND p.id = patient_key
                 AND p.status = 'ACTIVE' AND e.status IN ('REGISTERED','ACTIVE'))
        THEN RAISE EXCEPTION 'An active, matching patient and encounter are required.' USING ERRCODE = '23514'; END IF;
        IF room_key IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM hospitalflow_care.encounter_locations l WHERE l.hospital_id = h
              AND l.encounter_id = encounter_key AND l.room_id = room_key AND l.ended_at IS NULL)
        THEN RAISE EXCEPTION 'Room does not match the encounter.' USING ERRCODE = '23514'; END IF;
    ELSE
        IF patient_key IS NOT NULL OR encounter_key IS NOT NULL OR room_key IS NULL THEN
            RAISE EXCEPTION 'Cleaning requires a room and prohibits patient context.' USING ERRCODE = '23514';
        END IF;
        IF NOT hospitalflow_workflow.member_has_role(origin, ARRAY['HOSPITAL_ADMIN','CLEANING_SUPERVISOR','CLEANER']) THEN
            RAISE EXCEPTION 'Workflow operation denied.' USING ERRCODE = '42501';
        END IF;
    END IF;
    IF room_key IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM hospitalflow_org.rooms r JOIN hospitalflow_org.floors f ON f.id = r.floor_id
        JOIN hospitalflow_org.buildings b ON b.id = f.building_id
        WHERE r.id = room_key AND r.hospital_id = h AND r.status = 'ACTIVE' AND f.status = 'ACTIVE' AND b.status = 'ACTIVE'
    ) THEN RAISE EXCEPTION 'Room is invalid or inactive.' USING ERRCODE = '23514'; END IF;
    IF EXISTS (
        SELECT 1 FROM unnest(ARRAY[source_key,destination_key]) key
        WHERE key IS NOT NULL AND NOT EXISTS (SELECT 1 FROM hospitalflow_org.departments d
            WHERE d.hospital_id = h AND d.id = key AND d.status = 'ACTIVE')
    ) THEN RAISE EXCEPTION 'Department is invalid or inactive.' USING ERRCODE = '23514'; END IF;

    result := hospitalflow_workflow.claim(h, 'create_request', retry_key,
        jsonb_build_array(category_code, patient_key, encounter_key, source_key, destination_key, room_key));
    IF result IS NOT NULL THEN RETURN result; END IF;
    INSERT INTO hospitalflow_workflow.service_requests
        (hospital_id, category_id, originator_membership_id, patient_id, encounter_id, source_department_id, destination_department_id, room_id)
    VALUES (h, category.id, origin, patient_key, encounter_key, source_key, destination_key, room_key) RETURNING id INTO result;
    RETURN hospitalflow_workflow.retain_result(h, 'create_request', retry_key, result);
END;
$$;

CREATE FUNCTION hospitalflow_workflow.create_task(
    h uuid, request_key uuid, task_code text, department_key uuid, is_required boolean,
    verification boolean, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    r hospitalflow_workflow.service_requests := hospitalflow_workflow.lock_request(h, request_key);
    result uuid;
BEGIN
    IF NOT hospitalflow_workflow.can_manage(r, 'workflow.task.create') THEN
        RAISE EXCEPTION 'Workflow operation denied.' USING ERRCODE = '42501';
    END IF;
    result := hospitalflow_workflow.claim(h,'create_task',retry_key,
        jsonb_build_array(request_key, task_code, department_key, is_required, verification, expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_workflow.require_version(r.status, r.version, expected);
    IF is_required IS NULL OR verification IS NULL OR (department_key IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM hospitalflow_org.departments d WHERE d.hospital_id = h AND d.id = department_key AND d.status = 'ACTIVE'
    )) THEN RAISE EXCEPTION 'Invalid task requirements or department.' USING ERRCODE = '23514'; END IF;
    INSERT INTO hospitalflow_workflow.tasks(hospital_id, request_id, code, department_id, required, requires_verification, priority)
    SELECT h, r.id, task_code, department_key, is_required, verification OR c.requires_verification, r.priority
    FROM hospitalflow_workflow.request_categories c WHERE c.id = r.category_id RETURNING id INTO result;

    RETURN hospitalflow_workflow.retain_result(h, 'create_task', retry_key, result);
END;
$$;

CREATE FUNCTION hospitalflow_workflow.assign_task(
    h uuid, task_key uuid, staff_key uuid, replace_active boolean, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    r hospitalflow_workflow.service_requests := hospitalflow_workflow.task_parent(h, task_key);
    t hospitalflow_workflow.tasks%ROWTYPE;
    result uuid;
BEGIN
    IF replace_active IS NULL OR NOT hospitalflow_workflow.can_manage(r,
        CASE WHEN replace_active THEN 'workflow.task.reassign' ELSE 'workflow.task.assign' END)
    THEN RAISE EXCEPTION 'Workflow operation denied.' USING ERRCODE = '42501'; END IF;
    SELECT * INTO STRICT t FROM hospitalflow_workflow.tasks WHERE id = task_key;
    IF NOT hospitalflow_workflow.eligible_staff(r, t, staff_key) THEN
        RAISE EXCEPTION 'Assignee is ineligible for this task.' USING ERRCODE = '23514';
    END IF;
    result := hospitalflow_workflow.claim(h,'assign_task',retry_key,
        jsonb_build_array(task_key, staff_key, replace_active, expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_workflow.require_version(r.status, t.version, expected);
    PERFORM hospitalflow_care.lock_active_staff(h, staff_key);
    IF NOT hospitalflow_workflow.eligible_staff(r, t, staff_key) THEN
        RAISE EXCEPTION 'Assignee is ineligible for this task.' USING ERRCODE = '23514';
    END IF;
    IF replace_active THEN
        IF t.status NOT IN ('ASSIGNED','ACCEPTED','IN_PROGRESS') THEN
            RAISE EXCEPTION 'Task cannot be reassigned in this state.' USING ERRCODE = '23514'; END IF;
        UPDATE hospitalflow_workflow.task_assignments a SET status = 'REVOKED', ended_at = GREATEST(clock_timestamp(), a.created_at)
        WHERE a.task_id = task_key AND a.ended_at IS NULL AND a.staff_id <> staff_key;
        IF NOT FOUND THEN RAISE EXCEPTION 'Reassignment requires a different active assignee.' USING ERRCODE = '23514'; END IF;
    ELSIF t.status <> 'PENDING' THEN
        RAISE EXCEPTION 'Only a pending task can receive an initial assignment.' USING ERRCODE = '23514';
    END IF;
    INSERT INTO hospitalflow_workflow.task_assignments(hospital_id, task_id, staff_id)
    VALUES (h, task_key, staff_key) RETURNING id INTO result;
    UPDATE hospitalflow_workflow.tasks SET status = 'ASSIGNED', version = version + 1 WHERE id = task_key;
    RETURN hospitalflow_workflow.retain_result(h, 'assign_task', retry_key, result);
END;
$$;

CREATE FUNCTION hospitalflow_workflow.respond_assignment(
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
    IF accept_offer IS NULL OR NOT hospitalflow_iam.has_hospital_permission(h,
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

CREATE FUNCTION hospitalflow_workflow.advance_task(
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
       OR NOT hospitalflow_iam.has_hospital_permission(h, 'workflow.task.execute')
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

CREATE FUNCTION hospitalflow_workflow.verify_task(
    h uuid, task_key uuid, approve boolean, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    r hospitalflow_workflow.service_requests := hospitalflow_workflow.task_parent(h, task_key);
    t hospitalflow_workflow.tasks%ROWTYPE;
    v hospitalflow_workflow.task_verifications%ROWTYPE;
    verifier uuid := hospitalflow_workflow.member(h);
    result uuid;
BEGIN
    IF approve IS NULL OR NOT hospitalflow_workflow.can_manage(r, 'workflow.task.verify') THEN
        RAISE EXCEPTION 'Workflow operation denied.' USING ERRCODE = '42501'; END IF;
    result := hospitalflow_workflow.claim(h,'verify_task',retry_key,jsonb_build_array(task_key, approve, expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    SELECT * INTO STRICT t FROM hospitalflow_workflow.tasks WHERE id = task_key;
    PERFORM hospitalflow_workflow.require_version(r.status, t.version, expected);
    SELECT * INTO v FROM hospitalflow_workflow.task_verifications WHERE task_id = task_key AND status = 'PENDING';
    IF t.status <> 'PENDING_VERIFICATION' OR v.id IS NULL THEN
        RAISE EXCEPTION 'No pending verification.' USING ERRCODE = '23514'; END IF;
    IF EXISTS (SELECT 1 FROM hospitalflow_care.staff s WHERE s.id = v.submitted_by_staff_id AND s.membership_id = verifier) THEN
        RAISE EXCEPTION 'Separation of duties prohibits self-verification.' USING ERRCODE = '42501'; END IF;
    UPDATE hospitalflow_workflow.task_verifications SET
        status = CASE WHEN approve THEN 'APPROVED'::hospitalflow_workflow.verification_status ELSE 'REJECTED' END,
        decided_by_membership_id = verifier, decided_at = GREATEST(clock_timestamp(), v.created_at) WHERE id = v.id;
    UPDATE hospitalflow_workflow.tasks SET
        status = CASE WHEN approve THEN 'VERIFIED'::hospitalflow_workflow.task_status ELSE 'IN_PROGRESS' END,
        version = version + 1 WHERE id = task_key;
    RETURN hospitalflow_workflow.retain_result(h, 'verify_task', retry_key, v.id);
END;
$$;


CREATE FUNCTION hospitalflow_workflow.add_dependency(
    h uuid, task_key uuid, predecessor_key uuid, rule hospitalflow_workflow.dependency_kind,
    expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    r hospitalflow_workflow.service_requests := hospitalflow_workflow.task_parent(h, task_key);
    t hospitalflow_workflow.tasks%ROWTYPE;
    result uuid;
BEGIN
    IF NOT hospitalflow_workflow.can_manage(r, 'workflow.task.dependency.manage') THEN
        RAISE EXCEPTION 'Workflow operation denied.' USING ERRCODE = '42501'; END IF;
    result := hospitalflow_workflow.claim(h,'add_dependency',retry_key,jsonb_build_array(task_key, predecessor_key, rule, expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    SELECT * INTO STRICT t FROM hospitalflow_workflow.tasks WHERE id = task_key;
    PERFORM hospitalflow_workflow.require_version(r.status,t.version,expected);
    INSERT INTO hospitalflow_workflow.task_dependencies(hospital_id,request_id,task_id,predecessor_id,kind)
    VALUES(h,r.id,task_key,predecessor_key,rule) RETURNING id INTO result;
    UPDATE hospitalflow_workflow.tasks SET version = version + 1 WHERE id = task_key;
    RETURN hospitalflow_workflow.retain_result(h,'add_dependency',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_workflow.set_priority(
    h uuid, request_key uuid, task_key uuid, desired hospitalflow_workflow.priority, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    r hospitalflow_workflow.service_requests := hospitalflow_workflow.lock_request(h, request_key);
    t hospitalflow_workflow.tasks%ROWTYPE;
    result uuid;
BEGIN
    IF desired IS NULL OR NOT hospitalflow_workflow.can_manage(r, CASE WHEN task_key IS NULL
        THEN 'workflow.request.priority.manage' ELSE 'workflow.task.priority.manage' END) THEN
        RAISE EXCEPTION 'Workflow operation denied.' USING ERRCODE = '42501'; END IF;
    result := hospitalflow_workflow.claim(h,'set_priority',retry_key,jsonb_build_array(request_key,task_key,desired,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    IF task_key IS NULL THEN
        PERFORM hospitalflow_workflow.require_version(r.status,r.version,expected);
        IF r.priority <> desired THEN UPDATE hospitalflow_workflow.service_requests SET priority = desired, version = version + 1 WHERE id = r.id; END IF;
        result := r.id;
    ELSE
        SELECT * INTO t FROM hospitalflow_workflow.tasks WHERE hospital_id = h AND request_id = r.id AND id = task_key;
        IF NOT FOUND THEN RAISE EXCEPTION 'Workflow operation denied.' USING ERRCODE = '42501'; END IF;
        PERFORM hospitalflow_workflow.require_version(r.status,t.version,expected);
        IF t.status IN ('COMPLETED','CANCELLED') THEN RAISE EXCEPTION 'Task is terminal.' USING ERRCODE = '23514'; END IF;
        IF t.priority <> desired THEN UPDATE hospitalflow_workflow.tasks SET priority = desired, version = version + 1 WHERE id = t.id; END IF;
        result := t.id;
    END IF;
    RETURN hospitalflow_workflow.retain_result(h,'set_priority',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_workflow.escalate_task(
    h uuid, task_key uuid, destination_key uuid, cause hospitalflow_workflow.escalation_reason, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    r hospitalflow_workflow.service_requests := hospitalflow_workflow.task_parent(h, task_key);
    t hospitalflow_workflow.tasks%ROWTYPE;
    result uuid;
BEGIN
    SELECT * INTO STRICT t FROM hospitalflow_workflow.tasks WHERE id = task_key;
    IF NOT hospitalflow_iam.has_hospital_permission(h,'workflow.task.escalate')
       OR NOT (hospitalflow_workflow.can_manage(r,'workflow.task.assign') OR hospitalflow_workflow.assigned_actor(r,t)) THEN
        RAISE EXCEPTION 'Workflow operation denied.' USING ERRCODE = '42501'; END IF;
    result := hospitalflow_workflow.claim(h,'escalate_task',retry_key,jsonb_build_array(task_key,destination_key,cause,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_workflow.require_version(r.status,t.version,expected);
    IF t.status IN ('COMPLETED','CANCELLED') OR NOT EXISTS (
        SELECT 1 FROM hospitalflow_org.departments d WHERE d.hospital_id = h AND d.id = destination_key AND d.status = 'ACTIVE'
    ) THEN RAISE EXCEPTION 'Invalid escalation state or destination.' USING ERRCODE = '23514'; END IF;
    INSERT INTO hospitalflow_workflow.task_escalations(hospital_id,task_id,destination_department_id,opened_by_membership_id,reason)
    VALUES(h,task_key,destination_key,hospitalflow_workflow.member(h),cause) RETURNING id INTO result;
    UPDATE hospitalflow_workflow.tasks SET version = version + 1 WHERE id = task_key;
    RETURN hospitalflow_workflow.retain_result(h,'escalate_task',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_workflow.resolve_escalation(h uuid, escalation_key uuid, expected integer, retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    x hospitalflow_workflow.task_escalations%ROWTYPE;
    t hospitalflow_workflow.tasks%ROWTYPE;
    r hospitalflow_workflow.service_requests%ROWTYPE;
    result uuid;
BEGIN
    SELECT * INTO x FROM hospitalflow_workflow.task_escalations WHERE hospital_id = h AND id = escalation_key;
    r := hospitalflow_workflow.task_parent(h,x.task_id);
    IF NOT hospitalflow_workflow.can_manage(r,'workflow.task.escalation.resolve') THEN
        RAISE EXCEPTION 'Workflow operation denied.' USING ERRCODE = '42501'; END IF;
    result := hospitalflow_workflow.claim(h,'resolve_escalation',retry_key,jsonb_build_array(escalation_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    SELECT * INTO STRICT t FROM hospitalflow_workflow.tasks WHERE id = x.task_id;
    PERFORM hospitalflow_workflow.require_version(r.status,t.version,expected);
    UPDATE hospitalflow_workflow.task_escalations e SET resolved_at = GREATEST(clock_timestamp(),e.created_at),
        resolved_by_membership_id = hospitalflow_workflow.member(h) WHERE id = escalation_key AND resolved_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Escalation is already resolved.' USING ERRCODE = '23514'; END IF;
    UPDATE hospitalflow_workflow.tasks SET version = version + 1 WHERE id = t.id;
    RETURN hospitalflow_workflow.retain_result(h,'resolve_escalation',retry_key,escalation_key);
END;
$$;

CREATE FUNCTION hospitalflow_workflow.finish_request(h uuid, request_key uuid, cancel_request boolean, expected integer, retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    r hospitalflow_workflow.service_requests := hospitalflow_workflow.lock_request(h,request_key);
    result uuid;
BEGIN
    IF cancel_request IS NULL OR NOT hospitalflow_workflow.can_manage(r,CASE WHEN cancel_request THEN 'workflow.request.cancel'
        ELSE 'workflow.request.complete' END) THEN
        RAISE EXCEPTION 'Workflow operation denied.' USING ERRCODE = '42501'; END IF;
    result := hospitalflow_workflow.claim(h,'finish_request',retry_key,jsonb_build_array(request_key,cancel_request,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_workflow.require_version(r.status,r.version,expected);
    UPDATE hospitalflow_workflow.service_requests SET
        status = CASE WHEN cancel_request THEN 'CANCELLED'::hospitalflow_workflow.request_status ELSE 'COMPLETED' END,
        version = version + 1 WHERE id = r.id;
    RETURN hospitalflow_workflow.retain_result(h,'finish_request',retry_key,r.id);
END;
$$;

ALTER TABLE hospitalflow_workflow.request_categories ENABLE ROW LEVEL SECURITY;
CREATE POLICY request_categories_deny_insert ON hospitalflow_workflow.request_categories AS RESTRICTIVE FOR INSERT TO hospitalflow_runtime WITH CHECK (false);
CREATE POLICY request_categories_deny_update ON hospitalflow_workflow.request_categories AS RESTRICTIVE FOR UPDATE TO hospitalflow_runtime USING (false) WITH CHECK (false);
ALTER TABLE hospitalflow_workflow.service_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY service_requests_deny_insert ON hospitalflow_workflow.service_requests AS RESTRICTIVE FOR INSERT TO hospitalflow_runtime WITH CHECK (false);
CREATE POLICY service_requests_deny_update ON hospitalflow_workflow.service_requests AS RESTRICTIVE FOR UPDATE TO hospitalflow_runtime USING (false) WITH CHECK (false);
ALTER TABLE hospitalflow_workflow.tasks ENABLE ROW LEVEL SECURITY;
CREATE POLICY tasks_deny_insert ON hospitalflow_workflow.tasks AS RESTRICTIVE FOR INSERT TO hospitalflow_runtime WITH CHECK (false);
CREATE POLICY tasks_deny_update ON hospitalflow_workflow.tasks AS RESTRICTIVE FOR UPDATE TO hospitalflow_runtime USING (false) WITH CHECK (false);
ALTER TABLE hospitalflow_workflow.task_assignments ENABLE ROW LEVEL SECURITY;
CREATE POLICY task_assignments_deny_insert ON hospitalflow_workflow.task_assignments AS RESTRICTIVE FOR INSERT TO hospitalflow_runtime WITH CHECK (false);
CREATE POLICY task_assignments_deny_update ON hospitalflow_workflow.task_assignments AS RESTRICTIVE FOR UPDATE TO hospitalflow_runtime USING (false) WITH CHECK (false);
ALTER TABLE hospitalflow_workflow.task_dependencies ENABLE ROW LEVEL SECURITY;
CREATE POLICY task_dependencies_deny_insert ON hospitalflow_workflow.task_dependencies AS RESTRICTIVE FOR INSERT TO hospitalflow_runtime WITH CHECK (false);
CREATE POLICY task_dependencies_deny_update ON hospitalflow_workflow.task_dependencies AS RESTRICTIVE FOR UPDATE TO hospitalflow_runtime USING (false) WITH CHECK (false);
ALTER TABLE hospitalflow_workflow.task_verifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY task_verifications_deny_insert ON hospitalflow_workflow.task_verifications AS RESTRICTIVE FOR INSERT TO hospitalflow_runtime WITH CHECK (false);
CREATE POLICY task_verifications_deny_update ON hospitalflow_workflow.task_verifications AS RESTRICTIVE FOR UPDATE TO hospitalflow_runtime USING (false) WITH CHECK (false);
ALTER TABLE hospitalflow_workflow.task_escalations ENABLE ROW LEVEL SECURITY;
CREATE POLICY task_escalations_deny_insert ON hospitalflow_workflow.task_escalations AS RESTRICTIVE FOR INSERT TO hospitalflow_runtime WITH CHECK (false);
CREATE POLICY task_escalations_deny_update ON hospitalflow_workflow.task_escalations AS RESTRICTIVE FOR UPDATE TO hospitalflow_runtime USING (false) WITH CHECK (false);
ALTER TABLE hospitalflow_workflow.workflow_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY workflow_events_deny_insert ON hospitalflow_workflow.workflow_events AS RESTRICTIVE FOR INSERT TO hospitalflow_runtime WITH CHECK (false);
CREATE POLICY workflow_events_deny_update ON hospitalflow_workflow.workflow_events AS RESTRICTIVE FOR UPDATE TO hospitalflow_runtime USING (false) WITH CHECK (false);
ALTER TABLE hospitalflow_workflow.outbox ENABLE ROW LEVEL SECURITY;
CREATE POLICY outbox_deny_insert ON hospitalflow_workflow.outbox AS RESTRICTIVE FOR INSERT TO hospitalflow_runtime WITH CHECK (false);
CREATE POLICY outbox_deny_update ON hospitalflow_workflow.outbox AS RESTRICTIVE FOR UPDATE TO hospitalflow_runtime USING (false) WITH CHECK (false);
ALTER TABLE hospitalflow_workflow.idempotency ENABLE ROW LEVEL SECURITY;
CREATE POLICY idempotency_deny_insert ON hospitalflow_workflow.idempotency AS RESTRICTIVE FOR INSERT TO hospitalflow_runtime WITH CHECK (false);
CREATE POLICY idempotency_deny_update ON hospitalflow_workflow.idempotency AS RESTRICTIVE FOR UPDATE TO hospitalflow_runtime USING (false) WITH CHECK (false);
CREATE POLICY requests_read ON hospitalflow_workflow.service_requests FOR SELECT TO hospitalflow_runtime
USING (hospitalflow_workflow.read_request(hospital_id,id));
CREATE POLICY tasks_read ON hospitalflow_workflow.tasks FOR SELECT TO hospitalflow_runtime
USING (hospitalflow_workflow.read_task(hospital_id,id));
CREATE POLICY assignments_read ON hospitalflow_workflow.task_assignments FOR SELECT TO hospitalflow_runtime
USING (hospitalflow_workflow.read_task(hospital_id,task_id));

REVOKE ALL ON SCHEMA hospitalflow_workflow FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA hospitalflow_workflow FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hospitalflow_workflow FROM PUBLIC;
REVOKE ALL ON TYPE hospitalflow_workflow.context_kind, hospitalflow_workflow.priority, hospitalflow_workflow.request_status, hospitalflow_workflow.task_status, hospitalflow_workflow.assignment_status, hospitalflow_workflow.dependency_kind, hospitalflow_workflow.verification_status, hospitalflow_workflow.escalation_reason FROM PUBLIC;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM (
            SELECT nspacl AS acl FROM pg_namespace WHERE oid = 'hospitalflow_workflow'::regnamespace
            UNION ALL SELECT relacl FROM pg_class WHERE relnamespace = 'hospitalflow_workflow'::regnamespace
            UNION ALL SELECT proacl FROM pg_proc WHERE pronamespace = 'hospitalflow_workflow'::regnamespace
            UNION ALL SELECT typacl FROM pg_type WHERE typnamespace = 'hospitalflow_workflow'::regnamespace
        ) o CROSS JOIN LATERAL aclexplode(o.acl) a WHERE a.grantee <> CURRENT_USER::regrole::oid
    ) THEN RAISE EXCEPTION 'Workflow requires owner-only default privileges.' USING ERRCODE = '23514'; END IF;
END;
$$;

GRANT USAGE ON SCHEMA hospitalflow_workflow TO hospitalflow_runtime;
GRANT SELECT ON hospitalflow_workflow.service_requests, hospitalflow_workflow.tasks, hospitalflow_workflow.task_assignments TO hospitalflow_runtime;
GRANT EXECUTE ON FUNCTION hospitalflow_workflow.read_request(uuid,uuid), hospitalflow_workflow.read_task(uuid,uuid),
    hospitalflow_workflow.create_request(uuid, text, uuid, uuid, uuid, uuid, uuid, uuid),
    hospitalflow_workflow.create_task(uuid, uuid, text, uuid, boolean, boolean, integer, uuid),
    hospitalflow_workflow.assign_task(uuid, uuid, uuid, boolean, integer, uuid),
    hospitalflow_workflow.respond_assignment(uuid, uuid, boolean, integer, uuid),
    hospitalflow_workflow.advance_task(uuid, uuid, text, integer, uuid),
    hospitalflow_workflow.verify_task(uuid, uuid, boolean, integer, uuid),
    hospitalflow_workflow.add_dependency(uuid, uuid, uuid, hospitalflow_workflow.dependency_kind, integer, uuid),
    hospitalflow_workflow.set_priority(uuid, uuid, uuid, hospitalflow_workflow.priority, integer, uuid),
    hospitalflow_workflow.escalate_task(uuid, uuid, uuid, hospitalflow_workflow.escalation_reason, integer, uuid),
    hospitalflow_workflow.resolve_escalation(uuid, uuid, integer, uuid),
    hospitalflow_workflow.finish_request(uuid, uuid, boolean, integer, uuid)
TO hospitalflow_runtime;

INSERT INTO hospitalflow_workflow.request_categories(code,name,context_kind) VALUES
    ('CLEANING','Room cleaning','OPERATIONAL'),
    ('PATIENT_ASSISTANCE','Patient assistance','PATIENT');

INSERT INTO hospitalflow_iam.permissions(code,description) VALUES
    ('workflow.request.create', 'request create in the authorized workflow context'),
    ('workflow.request.read.self', 'request read self in the authorized workflow context'),
    ('workflow.request.read.assigned', 'request read assigned in the authorized workflow context'),
    ('workflow.task.read.assigned', 'task read assigned in the authorized workflow context'),
    ('workflow.task.escalate', 'task escalate in the authorized workflow context'),
    ('workflow.request.cancel', 'request cancel in the authorized workflow context'),
    ('workflow.request.complete', 'request complete in the authorized workflow context'),
    ('workflow.request.priority.manage', 'request priority manage in the authorized workflow context'),
    ('workflow.task.create', 'task create in the authorized workflow context'),
    ('workflow.task.assign', 'task assign in the authorized workflow context'),
    ('workflow.task.reassign', 'task reassign in the authorized workflow context'),
    ('workflow.task.cancel', 'task cancel in the authorized workflow context'),
    ('workflow.task.priority.manage', 'task priority manage in the authorized workflow context'),
    ('workflow.task.dependency.manage', 'task dependency manage in the authorized workflow context'),
    ('workflow.task.verify', 'task verify in the authorized workflow context'),
    ('workflow.task.escalation.resolve', 'task escalation resolve in the authorized workflow context'),
    ('workflow.task.accept', 'task accept in the authorized workflow context'),
    ('workflow.task.reject', 'task reject in the authorized workflow context'),
    ('workflow.task.execute', 'task execute in the authorized workflow context');

INSERT INTO hospitalflow_iam.role_permissions (role_id,permission_id)
SELECT r.id,p.id FROM hospitalflow_iam.roles r CROSS JOIN hospitalflow_iam.permissions p
JOIN (VALUES
    ('workflow.request.create','HOSPITAL_ADMIN'),
    ('workflow.request.create','CLEANING_SUPERVISOR'),
    ('workflow.request.create','DOCTOR'),
    ('workflow.request.create','HEAD_NURSE'),
    ('workflow.request.create','CLEANER'),
    ('workflow.request.create','NURSE'),
    ('workflow.request.create','PATIENT'),
    ('workflow.request.read.self','HOSPITAL_ADMIN'),
    ('workflow.request.read.self','CLEANING_SUPERVISOR'),
    ('workflow.request.read.self','DOCTOR'),
    ('workflow.request.read.self','HEAD_NURSE'),
    ('workflow.request.read.self','CLEANER'),
    ('workflow.request.read.self','NURSE'),
    ('workflow.request.read.self','PATIENT'),
    ('workflow.request.read.assigned','HOSPITAL_ADMIN'),
    ('workflow.request.read.assigned','CLEANING_SUPERVISOR'),
    ('workflow.request.read.assigned','DOCTOR'),
    ('workflow.request.read.assigned','HEAD_NURSE'),
    ('workflow.request.read.assigned','CLEANER'),
    ('workflow.request.read.assigned','NURSE'),
    ('workflow.task.read.assigned','HOSPITAL_ADMIN'),
    ('workflow.task.read.assigned','CLEANING_SUPERVISOR'),
    ('workflow.task.read.assigned','DOCTOR'),
    ('workflow.task.read.assigned','HEAD_NURSE'),
    ('workflow.task.read.assigned','CLEANER'),
    ('workflow.task.read.assigned','NURSE'),
    ('workflow.task.escalate','HOSPITAL_ADMIN'),
    ('workflow.task.escalate','CLEANING_SUPERVISOR'),
    ('workflow.task.escalate','DOCTOR'),
    ('workflow.task.escalate','HEAD_NURSE'),
    ('workflow.task.escalate','CLEANER'),
    ('workflow.task.escalate','NURSE'),
    ('workflow.request.cancel','HOSPITAL_ADMIN'),
    ('workflow.request.cancel','CLEANING_SUPERVISOR'),
    ('workflow.request.cancel','DOCTOR'),
    ('workflow.request.cancel','HEAD_NURSE'),
    ('workflow.request.complete','HOSPITAL_ADMIN'),
    ('workflow.request.complete','CLEANING_SUPERVISOR'),
    ('workflow.request.complete','DOCTOR'),
    ('workflow.request.complete','HEAD_NURSE'),
    ('workflow.request.priority.manage','HOSPITAL_ADMIN'),
    ('workflow.request.priority.manage','CLEANING_SUPERVISOR'),
    ('workflow.request.priority.manage','DOCTOR'),
    ('workflow.request.priority.manage','HEAD_NURSE'),
    ('workflow.task.create','HOSPITAL_ADMIN'),
    ('workflow.task.create','CLEANING_SUPERVISOR'),
    ('workflow.task.create','DOCTOR'),
    ('workflow.task.create','HEAD_NURSE'),
    ('workflow.task.assign','HOSPITAL_ADMIN'),
    ('workflow.task.assign','CLEANING_SUPERVISOR'),
    ('workflow.task.assign','DOCTOR'),
    ('workflow.task.assign','HEAD_NURSE'),
    ('workflow.task.reassign','HOSPITAL_ADMIN'),
    ('workflow.task.reassign','CLEANING_SUPERVISOR'),
    ('workflow.task.reassign','DOCTOR'),
    ('workflow.task.reassign','HEAD_NURSE'),
    ('workflow.task.cancel','HOSPITAL_ADMIN'),
    ('workflow.task.cancel','CLEANING_SUPERVISOR'),
    ('workflow.task.cancel','DOCTOR'),
    ('workflow.task.cancel','HEAD_NURSE'),
    ('workflow.task.priority.manage','HOSPITAL_ADMIN'),
    ('workflow.task.priority.manage','CLEANING_SUPERVISOR'),
    ('workflow.task.priority.manage','DOCTOR'),
    ('workflow.task.priority.manage','HEAD_NURSE'),
    ('workflow.task.dependency.manage','HOSPITAL_ADMIN'),
    ('workflow.task.dependency.manage','CLEANING_SUPERVISOR'),
    ('workflow.task.dependency.manage','DOCTOR'),
    ('workflow.task.dependency.manage','HEAD_NURSE'),
    ('workflow.task.verify','HOSPITAL_ADMIN'),
    ('workflow.task.verify','CLEANING_SUPERVISOR'),
    ('workflow.task.verify','DOCTOR'),
    ('workflow.task.verify','HEAD_NURSE'),
    ('workflow.task.escalation.resolve','HOSPITAL_ADMIN'),
    ('workflow.task.escalation.resolve','CLEANING_SUPERVISOR'),
    ('workflow.task.escalation.resolve','DOCTOR'),
    ('workflow.task.escalation.resolve','HEAD_NURSE'),
    ('workflow.task.accept','CLEANER'),
    ('workflow.task.accept','NURSE'),
    ('workflow.task.accept','HEAD_NURSE'),
    ('workflow.task.reject','CLEANER'),
    ('workflow.task.reject','NURSE'),
    ('workflow.task.reject','HEAD_NURSE'),
    ('workflow.task.execute','CLEANER'),
    ('workflow.task.execute','NURSE'),
    ('workflow.task.execute','HEAD_NURSE')
) AS mapped(permission, role) ON p.code = mapped.permission
WHERE r.code = mapped.role AND r.scope = 'HOSPITAL';

COMMIT;
