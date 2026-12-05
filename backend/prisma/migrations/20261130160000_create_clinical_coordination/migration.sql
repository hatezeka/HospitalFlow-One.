BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;
CREATE SCHEMA hospitalflow_coordination;
CREATE TYPE hospitalflow_coordination.response_outcome AS ENUM ('REVIEW_COMPLETED', 'ADDITIONAL_INFORMATION_REQUIRED', 'NURSING_FOLLOW_UP_REQUIRED');
CREATE TYPE hospitalflow_coordination.clarification_answer AS ENUM ('INFORMATION_PROVIDED', 'NO_CHANGE_REPORTED');
ALTER TABLE hospitalflow_workflow.task_escalations ADD CONSTRAINT task_escalations_hospital_id_task_id_id_key UNIQUE (hospital_id, task_id, id);

CREATE TABLE hospitalflow_coordination.reviews (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    request_id uuid NOT NULL,
    nursing_task_id uuid NOT NULL,
    doctor_task_id uuid NOT NULL,
    escalation_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id, id),
    UNIQUE (hospital_id, request_id, id),
    UNIQUE (nursing_task_id),
    UNIQUE (doctor_task_id),
    UNIQUE (escalation_id),
    FOREIGN KEY (hospital_id, request_id, nursing_task_id) REFERENCES hospitalflow_workflow.tasks(hospital_id, request_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id, request_id, doctor_task_id) REFERENCES hospitalflow_workflow.tasks(hospital_id, request_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id, nursing_task_id, escalation_id) REFERENCES hospitalflow_workflow.task_escalations(hospital_id, task_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id, staff_id) REFERENCES hospitalflow_care.staff(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (nursing_task_id <> doctor_task_id)
);

CREATE TABLE hospitalflow_coordination.responses (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    review_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    ordinal integer NOT NULL CHECK (ordinal > 0),
    outcome hospitalflow_coordination.response_outcome NOT NULL,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id, review_id, id),
    UNIQUE (hospital_id, review_id, ordinal),
    FOREIGN KEY (hospital_id, review_id) REFERENCES hospitalflow_coordination.reviews(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id, staff_id) REFERENCES hospitalflow_care.staff(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_coordination.clarifications (
    response_id uuid PRIMARY KEY,
    hospital_id uuid NOT NULL,
    review_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    answer hospitalflow_coordination.clarification_answer NOT NULL,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (hospital_id, review_id, response_id) REFERENCES hospitalflow_coordination.responses(hospital_id, review_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id, staff_id) REFERENCES hospitalflow_care.staff(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_coordination.acknowledgments (
    response_id uuid PRIMARY KEY,
    hospital_id uuid NOT NULL,
    review_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id, review_id, response_id),
    FOREIGN KEY (hospital_id, review_id, response_id) REFERENCES hospitalflow_coordination.responses(hospital_id, review_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id, staff_id) REFERENCES hospitalflow_care.staff(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_coordination.follow_ups (
    review_id uuid PRIMARY KEY,
    hospital_id uuid NOT NULL,
    request_id uuid NOT NULL,
    response_id uuid NOT NULL,
    task_id uuid NOT NULL,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (task_id),
    FOREIGN KEY (hospital_id, request_id, review_id) REFERENCES hospitalflow_coordination.reviews(hospital_id, request_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id, review_id, response_id) REFERENCES hospitalflow_coordination.acknowledgments(hospital_id, review_id, response_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id, request_id, task_id) REFERENCES hospitalflow_workflow.tasks(hospital_id, request_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX reviews_hospital_id_staff_id_idx ON hospitalflow_coordination.reviews(hospital_id, staff_id);
CREATE INDEX service_requests_hospital_id_encounter_id_status_idx
    ON hospitalflow_workflow.service_requests(hospital_id, encounter_id, status);
CREATE INDEX responses_hospital_id_staff_id_idx ON hospitalflow_coordination.responses(hospital_id, staff_id);
CREATE INDEX clarifications_hospital_id_staff_id_idx ON hospitalflow_coordination.clarifications(hospital_id, staff_id);
CREATE INDEX acknowledgments_hospital_id_staff_id_idx ON hospitalflow_coordination.acknowledgments(hospital_id, staff_id);


CREATE FUNCTION hospitalflow_coordination.prevent_history_mutation()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RAISE EXCEPTION 'Clinical coordination history is immutable.' USING ERRCODE = '23514';
END;
$$;

CREATE FUNCTION hospitalflow_coordination.has_staff_permission(h uuid, staff_key uuid, role_code text, permission_code text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_care.staff_is_active(h,staff_key) AND EXISTS (
      SELECT 1 FROM hospitalflow_care.staff s JOIN hospitalflow_iam.membership_roles ma ON ma.membership_id=s.membership_id
      JOIN hospitalflow_iam.roles role ON role.id=ma.role_id JOIN hospitalflow_iam.role_permissions rp ON rp.role_id=role.id
      JOIN hospitalflow_iam.permissions p ON p.id=rp.permission_id
      WHERE s.hospital_id=h AND s.id=staff_key AND ma.revoked_at IS NULL AND role.scope='HOSPITAL'
        AND role.code=role_code AND p.code=permission_code
    );
$$;

CREATE FUNCTION hospitalflow_coordination.eligible_doctor(r hospitalflow_workflow.service_requests, staff_key uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT r.patient_id IS NOT NULL
      AND hospitalflow_coordination.has_staff_permission(r.hospital_id,staff_key,'DOCTOR','doctor.review.accept')
      AND hospitalflow_coordination.has_staff_permission(r.hospital_id,staff_key,'DOCTOR','doctor.review.execute')
      AND hospitalflow_coordination.has_staff_permission(r.hospital_id,staff_key,'DOCTOR','encounter.read.assigned')
      AND EXISTS (
        SELECT 1 FROM hospitalflow_care.care_team_assignments a JOIN hospitalflow_care.encounters e ON e.id=a.encounter_id
        JOIN hospitalflow_care.patients p ON p.id=e.patient_id
        WHERE e.hospital_id=r.hospital_id AND e.id=r.encounter_id AND p.id=r.patient_id AND p.status='ACTIVE'
          AND e.status IN ('REGISTERED','ACTIVE') AND a.staff_id=staff_key AND a.kind='PHYSICIAN' AND a.ended_at IS NULL
      );
$$;

ALTER FUNCTION hospitalflow_workflow.eligible_staff(hospitalflow_workflow.service_requests,hospitalflow_workflow.tasks,uuid)
    RENAME TO ordinary_eligible_staff;

CREATE FUNCTION hospitalflow_workflow.eligible_staff(
    r hospitalflow_workflow.service_requests,t hospitalflow_workflow.tasks,staff_key uuid
) RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN EXISTS (SELECT 1 FROM hospitalflow_coordination.reviews c WHERE c.doctor_task_id=t.id)
        THEN hospitalflow_coordination.eligible_doctor(r,staff_key)
        ELSE hospitalflow_workflow.ordinary_eligible_staff(r,t,staff_key) AND (
            NOT EXISTS (SELECT 1 FROM hospitalflow_coordination.follow_ups f WHERE f.task_id=t.id)
            OR hospitalflow_coordination.has_staff_permission(r.hospital_id,staff_key,'NURSE','nursing.follow.up.execute')
            OR hospitalflow_coordination.has_staff_permission(r.hospital_id,staff_key,'HEAD_NURSE','nursing.follow.up.execute')
        ) END;
$$;
REVOKE ALL ON FUNCTION hospitalflow_workflow.eligible_staff(hospitalflow_workflow.service_requests,hospitalflow_workflow.tasks,uuid) FROM PUBLIC;

CREATE FUNCTION hospitalflow_coordination.lock_encounter(r hospitalflow_workflow.service_requests)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM 1 FROM hospitalflow_care.encounters e
    WHERE e.hospital_id=r.hospital_id AND e.id=r.encounter_id AND e.status IN ('REGISTERED','ACTIVE')
    FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Encounter is closed.' USING ERRCODE='23514'; END IF;
END;
$$;

CREATE FUNCTION hospitalflow_coordination.participant(
    r hospitalflow_workflow.service_requests, task_key uuid, permission_code text, doctor boolean
) RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    actor uuid := hospitalflow_care.current_staff(r.hospital_id);
    t hospitalflow_workflow.tasks%ROWTYPE;
BEGIN
    SELECT * INTO t FROM hospitalflow_workflow.tasks WHERE hospital_id=r.hospital_id AND request_id=r.id AND id=task_key;
    IF actor IS NULL OR t.id IS NULL OR r.patient_id IS NULL THEN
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

CREATE FUNCTION hospitalflow_coordination.event(
    r hospitalflow_workflow.service_requests, resource uuid, event_name text
) RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE key uuid;
BEGIN
    INSERT INTO hospitalflow_workflow.workflow_events(hospital_id,request_id,resource_id,actor_auth_user_id,event_type,details)
    VALUES(r.hospital_id,r.id,resource,hospitalflow_iam.auth_subject(),event_name,
      jsonb_build_object('transaction',pg_current_xact_id()::text)) RETURNING id INTO key;
    INSERT INTO hospitalflow_workflow.outbox(event_id,hospital_id,event_type,payload)
    VALUES(key,r.hospital_id,event_name,jsonb_build_object('requestId',r.id,'resourceId',resource));
END;
$$;

CREATE FUNCTION hospitalflow_coordination.latest(h uuid, review_key uuid)
RETURNS hospitalflow_coordination.responses LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT v FROM hospitalflow_coordination.responses v WHERE v.hospital_id=h AND v.review_id=review_key ORDER BY v.ordinal DESC LIMIT 1;
$$;

CREATE FUNCTION hospitalflow_coordination.review_ready(h uuid, review_key uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (
      SELECT 1 FROM hospitalflow_coordination.latest(h,review_key) v
      JOIN hospitalflow_coordination.acknowledgments a ON a.response_id=v.id AND a.hospital_id=h
      WHERE v.id IS NOT NULL AND v.outcome <> 'ADDITIONAL_INFORMATION_REQUIRED'
      AND (v.outcome <> 'NURSING_FOLLOW_UP_REQUIRED' OR EXISTS (
        SELECT 1 FROM hospitalflow_coordination.follow_ups f WHERE f.hospital_id=h AND f.review_id=review_key AND f.response_id=v.id
      ))
    );
$$;

CREATE FUNCTION hospitalflow_coordination.guard_encounter()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NEW.status IN ('COMPLETED','CANCELLED') AND OLD.status IS DISTINCT FROM NEW.status
       AND EXISTS (SELECT 1 FROM hospitalflow_workflow.service_requests r
          WHERE r.hospital_id=OLD.hospital_id AND r.encounter_id=OLD.id AND r.status='OPEN') THEN
        RAISE EXCEPTION 'Open patient workflow must be resolved before closing the encounter.' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER coordination_encounter_guard BEFORE UPDATE OF status ON hospitalflow_care.encounters
FOR EACH ROW EXECUTE FUNCTION hospitalflow_coordination.guard_encounter();

CREATE FUNCTION hospitalflow_coordination.lock_encounter_on_request()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NEW.encounter_id IS NOT NULL THEN
        -- Make a concurrent closure with an older snapshot retry instead of missing the new request.
        UPDATE hospitalflow_care.encounters e SET updated_at=GREATEST(e.updated_at,statement_timestamp())
        WHERE e.hospital_id=NEW.hospital_id AND e.id=NEW.encounter_id
          AND e.patient_id=NEW.patient_id AND e.status IN ('REGISTERED','ACTIVE');
        IF NOT FOUND THEN RAISE EXCEPTION 'Patient workflow requires an open encounter.' USING ERRCODE='23514'; END IF;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER coordination_request_encounter BEFORE INSERT ON hospitalflow_workflow.service_requests
FOR EACH ROW EXECUTE FUNCTION hospitalflow_coordination.lock_encounter_on_request();

CREATE FUNCTION hospitalflow_coordination.guard_task()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    c hospitalflow_coordination.reviews%ROWTYPE;
    f hospitalflow_coordination.follow_ups%ROWTYPE;
    r hospitalflow_workflow.service_requests%ROWTYPE;
    assignee uuid;
BEGIN
    SELECT * INTO c FROM hospitalflow_coordination.reviews WHERE doctor_task_id=OLD.id;
    SELECT * INTO f FROM hospitalflow_coordination.follow_ups WHERE task_id=OLD.id;
    IF (c.id IS NOT NULL OR f.review_id IS NOT NULL) AND NEW.status IS DISTINCT FROM OLD.status
       AND ((NEW.status='IN_PROGRESS' AND OLD.status='ACCEPTED') OR NEW.status='PENDING_VERIFICATION') THEN
        SELECT * INTO STRICT r FROM hospitalflow_workflow.service_requests WHERE id=OLD.request_id;
        SELECT staff_id INTO assignee FROM hospitalflow_workflow.task_assignments
        WHERE task_id=OLD.id AND ended_at IS NULL AND status='ACCEPTED';
        PERFORM hospitalflow_coordination.lock_encounter(r);
        PERFORM hospitalflow_care.lock_active_staff(r.hospital_id,assignee);
        IF NOT hospitalflow_workflow.eligible_staff(r,NEW,assignee) THEN
            RAISE EXCEPTION 'Clinical task operation denied.' USING ERRCODE='42501';
        END IF;
    END IF;
    IF c.id IS NOT NULL THEN
      IF NEW.status IN ('PENDING_VERIFICATION','COMPLETED') AND NOT hospitalflow_coordination.review_ready(c.hospital_id,c.id) THEN
          RAISE EXCEPTION 'Response, clarification or exact acknowledgment is unresolved.' USING ERRCODE='23514';
      ELSIF NEW.status='CANCELLED' THEN
          RAISE EXCEPTION 'Clinical review requires explicit recovery before cancellation.' USING ERRCODE='23514';
      END IF;
      IF NEW.status='ACCEPTED' AND OLD.status IS DISTINCT FROM NEW.status THEN
        SELECT * INTO STRICT r FROM hospitalflow_workflow.service_requests WHERE id=c.request_id;
        PERFORM hospitalflow_coordination.event(r,c.id,'coordination.review.accepted');
      END IF;
    END IF;
    IF f.review_id IS NOT NULL THEN
      IF NEW.status='CANCELLED' OR NOT EXISTS (
         SELECT 1 FROM hospitalflow_coordination.latest(f.hospital_id,f.review_id) v WHERE v.id=f.response_id
      ) THEN RAISE EXCEPTION 'Follow-up requires the effective acknowledged response.' USING ERRCODE='23514'; END IF;
      IF (NEW.status='IN_PROGRESS' AND OLD.status='ACCEPTED') OR (NEW.status='COMPLETED' AND OLD.status <> NEW.status) THEN
        SELECT * INTO STRICT r FROM hospitalflow_workflow.service_requests WHERE id=f.request_id;
        PERFORM hospitalflow_coordination.event(r,f.task_id,
          CASE WHEN NEW.status='IN_PROGRESS' THEN 'coordination.followup.started' ELSE 'coordination.followup.completed' END);
      END IF;
    END IF;
    IF NEW.status='CANCELLED' AND EXISTS (
        SELECT 1 FROM hospitalflow_coordination.reviews q JOIN hospitalflow_workflow.task_escalations e ON e.id=q.escalation_id
        WHERE q.nursing_task_id=OLD.id AND e.resolved_at IS NULL
    ) THEN RAISE EXCEPTION 'Open clinical escalation cannot be cancelled.' USING ERRCODE='23514'; END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER coordination_task_guard BEFORE UPDATE ON hospitalflow_workflow.tasks
FOR EACH ROW EXECUTE FUNCTION hospitalflow_coordination.guard_task();

CREATE FUNCTION hospitalflow_coordination.guard_assignment()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    c hospitalflow_coordination.reviews%ROWTYPE;
    f hospitalflow_coordination.follow_ups%ROWTYPE;
    r hospitalflow_workflow.service_requests%ROWTYPE;
    t hospitalflow_workflow.tasks%ROWTYPE;
BEGIN
    SELECT * INTO c FROM hospitalflow_coordination.reviews WHERE doctor_task_id=NEW.task_id;
    SELECT * INTO f FROM hospitalflow_coordination.follow_ups WHERE task_id=NEW.task_id;
    IF (c.id IS NOT NULL OR f.review_id IS NOT NULL) AND NEW.status IN ('OFFERED','ACCEPTED','FINISHED') THEN
      SELECT * INTO STRICT t FROM hospitalflow_workflow.tasks WHERE id=NEW.task_id;
      SELECT * INTO STRICT r FROM hospitalflow_workflow.service_requests WHERE id=t.request_id;
      PERFORM hospitalflow_coordination.lock_encounter(r);
      PERFORM hospitalflow_care.lock_active_staff(r.hospital_id,NEW.staff_id);
      IF NOT hospitalflow_workflow.eligible_staff(r,t,NEW.staff_id) THEN
          RAISE EXCEPTION 'Clinical assignment operation denied.' USING ERRCODE='42501';
      END IF;
    END IF;
    IF TG_OP='INSERT' THEN
      IF c.id IS NOT NULL AND NEW.staff_id=c.staff_id THEN
        RAISE EXCEPTION 'The originating nurse cannot accept the doctor review.' USING ERRCODE='42501';
      END IF;
      IF c.id IS NOT NULL AND EXISTS (SELECT 1 FROM hospitalflow_workflow.task_assignments a WHERE a.task_id=NEW.task_id)
         AND NOT hospitalflow_iam.has_hospital_permission(NEW.hospital_id,'doctor.review.route')
      THEN RAISE EXCEPTION 'Clinical review reassignment denied.' USING ERRCODE='42501'; END IF;
      IF f.review_id IS NOT NULL AND NEW.staff_id IS DISTINCT FROM (
        SELECT a.staff_id FROM hospitalflow_coordination.acknowledgments a WHERE a.response_id=f.response_id
      ) THEN RAISE EXCEPTION 'Follow-up is reserved for the acknowledging nurse.' USING ERRCODE='42501'; END IF;
    ELSIF NEW.status='REVOKED' AND OLD.status IS DISTINCT FROM NEW.status THEN
      IF (c.id IS NOT NULL AND EXISTS (SELECT 1 FROM hospitalflow_coordination.responses v WHERE v.review_id=c.id))
        OR f.review_id IS NOT NULL OR EXISTS (
          SELECT 1 FROM hospitalflow_coordination.reviews q JOIN hospitalflow_workflow.task_escalations e ON e.id=q.escalation_id
          WHERE q.nursing_task_id=NEW.task_id AND e.resolved_at IS NULL
        ) THEN RAISE EXCEPTION 'Clinical reconciliation is required before revocation.' USING ERRCODE='23514'; END IF;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER coordination_assignment_guard BEFORE INSERT OR UPDATE ON hospitalflow_workflow.task_assignments
FOR EACH ROW EXECUTE FUNCTION hospitalflow_coordination.guard_assignment();

CREATE FUNCTION hospitalflow_coordination.guard_escalation()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    c hospitalflow_coordination.reviews%ROWTYPE;
    r hospitalflow_workflow.service_requests%ROWTYPE;
BEGIN
    IF TG_OP='INSERT' THEN
        IF EXISTS (SELECT 1 FROM hospitalflow_coordination.reviews WHERE doctor_task_id=NEW.task_id)
           OR EXISTS (SELECT 1 FROM hospitalflow_coordination.follow_ups WHERE task_id=NEW.task_id) THEN
            RAISE EXCEPTION 'Clinical child tasks require explicit recovery.' USING ERRCODE='23514';
        END IF;
        RETURN NEW;
    END IF;
    SELECT * INTO c FROM hospitalflow_coordination.reviews WHERE escalation_id=OLD.id;
    IF c.id IS NULL OR NEW.resolved_at IS NULL THEN RETURN NEW; END IF;
    SELECT * INTO STRICT r FROM hospitalflow_workflow.service_requests WHERE id=c.request_id;
    IF hospitalflow_coordination.participant(r,c.nursing_task_id,'nursing.response.acknowledge',false) <> c.staff_id THEN
        RAISE EXCEPTION 'Clinical delegation is not authorized.' USING ERRCODE='42501';
    END IF;
    IF NOT hospitalflow_coordination.review_ready(c.hospital_id,c.id)
        OR NOT EXISTS (SELECT 1 FROM hospitalflow_workflow.tasks t WHERE t.id=c.doctor_task_id AND t.status='COMPLETED')
        OR EXISTS (SELECT 1 FROM hospitalflow_coordination.follow_ups f JOIN hospitalflow_workflow.tasks t ON t.id=f.task_id
                   WHERE f.review_id=c.id AND t.status <> 'COMPLETED') THEN
        RAISE EXCEPTION 'Clinical review, acknowledgment or follow-up is unresolved.' USING ERRCODE='23514';
    END IF;
    PERFORM hospitalflow_coordination.event(r,c.id,'coordination.review.resolved');
    RETURN NEW;
END;
$$;
CREATE TRIGGER coordination_escalation_guard BEFORE INSERT OR UPDATE ON hospitalflow_workflow.task_escalations
FOR EACH ROW EXECUTE FUNCTION hospitalflow_coordination.guard_escalation();

CREATE TRIGGER reviews_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON hospitalflow_coordination.reviews
FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_coordination.prevent_history_mutation();
CREATE TRIGGER responses_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON hospitalflow_coordination.responses
FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_coordination.prevent_history_mutation();
CREATE TRIGGER clarifications_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON hospitalflow_coordination.clarifications
FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_coordination.prevent_history_mutation();
CREATE TRIGGER acknowledgments_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON hospitalflow_coordination.acknowledgments
FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_coordination.prevent_history_mutation();
CREATE TRIGGER follow_ups_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON hospitalflow_coordination.follow_ups
FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_coordination.prevent_history_mutation();


CREATE OR REPLACE FUNCTION hospitalflow_workflow.guard_dependency()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    UPDATE hospitalflow_workflow.service_requests r SET version=version+1
    WHERE r.hospital_id=NEW.hospital_id AND r.id=NEW.request_id AND r.status='OPEN';
    IF NOT FOUND OR NEW.task_id=NEW.predecessor_id OR NOT EXISTS (
        SELECT 1 FROM hospitalflow_workflow.tasks t WHERE t.hospital_id=NEW.hospital_id AND t.request_id=NEW.request_id AND t.id=NEW.task_id
         AND (t.status IN ('PENDING','ASSIGNED','ACCEPTED') OR (t.status='IN_PROGRESS' AND NEW.kind='FINISH_TO_FINISH' AND (
             EXISTS (SELECT 1 FROM hospitalflow_coordination.reviews c WHERE c.hospital_id=NEW.hospital_id AND c.request_id=NEW.request_id
                 AND c.nursing_task_id=NEW.task_id AND c.doctor_task_id=NEW.predecessor_id)
             OR EXISTS (SELECT 1 FROM hospitalflow_coordination.follow_ups f JOIN hospitalflow_coordination.reviews c ON c.id=f.review_id
                WHERE c.hospital_id=NEW.hospital_id AND c.request_id=NEW.request_id AND c.nursing_task_id=NEW.task_id
                  AND f.task_id=NEW.predecessor_id)
         )))
    ) THEN RAISE EXCEPTION 'Dependency requires an eligible task in the same open request.' USING ERRCODE='23514'; END IF;
    IF EXISTS (
      WITH RECURSIVE parents(id) AS (
        SELECT NEW.predecessor_id UNION
        SELECT d.predecessor_id FROM hospitalflow_workflow.task_dependencies d JOIN parents p ON p.id=d.task_id
        WHERE d.hospital_id=NEW.hospital_id AND d.request_id=NEW.request_id
      )
      SELECT 1 FROM parents WHERE id=NEW.task_id
    ) THEN RAISE EXCEPTION 'Dependency cycle.' USING ERRCODE='23514'; END IF;
    RETURN NEW;
END;
$$;

CREATE FUNCTION hospitalflow_coordination.escalate_to_doctor(
    h uuid, nursing_key uuid, doctor_key uuid, department_key uuid, reason hospitalflow_workflow.escalation_reason,
    expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    r hospitalflow_workflow.service_requests := hospitalflow_workflow.task_parent(h,nursing_key);
    actor uuid := hospitalflow_coordination.participant(r,nursing_key,'nursing.review.escalate',false);
    t hospitalflow_workflow.tasks%ROWTYPE;
    review_key uuid := gen_random_uuid();
    new_task uuid;
    escalation_key uuid;
    replay uuid;
BEGIN
    IF doctor_key=actor OR NOT hospitalflow_coordination.eligible_doctor(r,doctor_key) THEN
        RAISE EXCEPTION 'Doctor is ineligible for this encounter.' USING ERRCODE='23514'; END IF;
    replay := hospitalflow_workflow.claim(h,'coord_escalate',retry_key,jsonb_build_array(nursing_key,doctor_key,department_key,reason,expected));
    IF replay IS NOT NULL THEN RETURN replay; END IF;
    SELECT * INTO STRICT t FROM hospitalflow_workflow.tasks WHERE id=nursing_key;
    PERFORM hospitalflow_workflow.require_version(r.status,t.version,expected);
    PERFORM 1 FROM hospitalflow_org.departments d WHERE d.hospital_id=h AND d.id=department_key AND d.status='ACTIVE' FOR SHARE;
    IF NOT FOUND OR t.status <> 'IN_PROGRESS'
       OR EXISTS (SELECT 1 FROM hospitalflow_coordination.reviews c WHERE nursing_key IN (c.doctor_task_id,c.nursing_task_id))
       OR EXISTS (SELECT 1 FROM hospitalflow_coordination.follow_ups f WHERE f.task_id=nursing_key)
    THEN RAISE EXCEPTION 'Escalation requires an active nursing task, valid department and no prior review.' USING ERRCODE='23514'; END IF;
    PERFORM hospitalflow_care.lock_active_staff(h,doctor_key);
    IF doctor_key=actor OR NOT hospitalflow_coordination.eligible_doctor(r,doctor_key) THEN
        RAISE EXCEPTION 'Doctor is ineligible for this encounter.' USING ERRCODE='23514'; END IF;
    INSERT INTO hospitalflow_workflow.task_escalations(hospital_id,task_id,destination_department_id,opened_by_membership_id,reason)
    VALUES(h,nursing_key,department_key,hospitalflow_workflow.member(h),reason) RETURNING id INTO escalation_key;
    INSERT INTO hospitalflow_workflow.tasks(hospital_id,request_id,code,required,requires_verification,priority)
    SELECT h,r.id,'R'||upper(left(replace(review_key::text,'-',''),31)),true,c.requires_verification,t.priority
    FROM hospitalflow_workflow.request_categories c WHERE c.id=r.category_id RETURNING id INTO new_task;
    INSERT INTO hospitalflow_coordination.reviews(id,hospital_id,request_id,nursing_task_id,doctor_task_id,escalation_id,staff_id)
    VALUES(review_key,h,r.id,nursing_key,new_task,escalation_key,actor);
    INSERT INTO hospitalflow_workflow.task_assignments(hospital_id,task_id,staff_id) VALUES(h,new_task,doctor_key);
    UPDATE hospitalflow_workflow.tasks SET status='ASSIGNED',version=version+1 WHERE id=new_task;
    INSERT INTO hospitalflow_workflow.task_dependencies(hospital_id,request_id,task_id,predecessor_id,kind)
    VALUES(h,r.id,nursing_key,new_task,'FINISH_TO_FINISH');
    UPDATE hospitalflow_workflow.tasks SET version=version+1 WHERE id=nursing_key;
    PERFORM hospitalflow_coordination.event(r,escalation_key,'coordination.escalation.created');
    PERFORM hospitalflow_coordination.event(r,review_key,'coordination.review.created');
    RETURN hospitalflow_workflow.retain_result(h,'coord_escalate',retry_key,review_key);
END;
$$;

CREATE FUNCTION hospitalflow_coordination.submit_response(h uuid, review_key uuid, outcome hospitalflow_coordination.response_outcome, expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    c hospitalflow_coordination.reviews%ROWTYPE;
    r hospitalflow_workflow.service_requests%ROWTYPE;
    prior hospitalflow_coordination.responses%ROWTYPE;
    t hospitalflow_workflow.tasks%ROWTYPE;
    actor uuid;
    answer uuid;
BEGIN
    SELECT * INTO c FROM hospitalflow_coordination.reviews WHERE hospital_id=h AND id=review_key;
    r := hospitalflow_workflow.lock_request(h,c.request_id);
    prior := hospitalflow_coordination.latest(h,review_key);
    actor := hospitalflow_coordination.participant(r,c.doctor_task_id,
      CASE WHEN prior.id IS NULL THEN 'doctor.response.create' ELSE 'doctor.response.amend' END,true);
    IF outcome='ADDITIONAL_INFORMATION_REQUIRED' AND
       NOT hospitalflow_coordination.has_staff_permission(h,actor,'DOCTOR','doctor.clarification.request')
    THEN RAISE EXCEPTION 'Clinical coordination operation denied.' USING ERRCODE='42501'; END IF;
    answer := hospitalflow_workflow.claim(h,'coord_response',retry_key,jsonb_build_array(review_key,outcome,expected));
    IF answer IS NOT NULL THEN RETURN answer; END IF;
    SELECT * INTO STRICT t FROM hospitalflow_workflow.tasks WHERE id=c.doctor_task_id;
    PERFORM hospitalflow_workflow.require_version(r.status,t.version,expected);
    IF t.status <> 'IN_PROGRESS' OR EXISTS (SELECT 1 FROM hospitalflow_coordination.follow_ups WHERE review_id=c.id)
      OR (prior.outcome='ADDITIONAL_INFORMATION_REQUIRED' AND NOT EXISTS (
        SELECT 1 FROM hospitalflow_coordination.clarifications x WHERE x.response_id=prior.id AND x.hospital_id=h
      ))
    THEN RAISE EXCEPTION 'Resolve clarification or follow-up before submitting another response.' USING ERRCODE='23514'; END IF;
    INSERT INTO hospitalflow_coordination.responses(hospital_id,review_id,staff_id,ordinal,outcome)
    VALUES(h,c.id,actor,COALESCE(prior.ordinal,0)+1,outcome) RETURNING id INTO answer;
    UPDATE hospitalflow_workflow.tasks SET version=version+1 WHERE id=t.id;
    -- Synchronize changes read by operations on different tasks, including older snapshots.
    UPDATE hospitalflow_workflow.service_requests SET version=version+1 WHERE id=r.id;
    IF prior.id IS NOT NULL THEN PERFORM hospitalflow_coordination.event(r,prior.id,'coordination.response.superseded'); END IF;
    PERFORM hospitalflow_coordination.event(r,answer,CASE
      WHEN prior.id IS NULL THEN 'coordination.response.submitted' ELSE 'coordination.response.amended' END);
    IF outcome='ADDITIONAL_INFORMATION_REQUIRED' THEN
        PERFORM hospitalflow_coordination.event(r,answer,'coordination.clarification.requested');
    END IF;
    RETURN hospitalflow_workflow.retain_result(h,'coord_response',retry_key,answer);
END;
$$;

CREATE FUNCTION hospitalflow_coordination.supply_clarification(h uuid,response_key uuid,answer hospitalflow_coordination.clarification_answer,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    c hospitalflow_coordination.reviews%ROWTYPE;
    r hospitalflow_workflow.service_requests%ROWTYPE;
    current_response hospitalflow_coordination.responses%ROWTYPE;
    t hospitalflow_workflow.tasks%ROWTYPE;
    actor uuid;
    replay uuid;
BEGIN
    SELECT review.* INTO c FROM hospitalflow_coordination.reviews review JOIN hospitalflow_coordination.responses v ON v.review_id=review.id
    WHERE review.hospital_id=h AND v.id=response_key;
    r := hospitalflow_workflow.lock_request(h,c.request_id);
    actor := hospitalflow_coordination.participant(r,c.nursing_task_id,'nursing.clarification.respond',false);
    IF actor <> c.staff_id THEN RAISE EXCEPTION 'Clinical delegation is not authorized.' USING ERRCODE='42501'; END IF;
    replay := hospitalflow_workflow.claim(h,'coord_clarify',retry_key,jsonb_build_array(response_key,answer,expected));
    IF replay IS NOT NULL THEN RETURN replay; END IF;
    current_response := hospitalflow_coordination.latest(h,c.id);
    SELECT * INTO STRICT t FROM hospitalflow_workflow.tasks WHERE id=c.nursing_task_id;
    PERFORM hospitalflow_workflow.require_version(r.status,t.version,expected);
    IF t.status <> 'IN_PROGRESS' OR current_response.id IS DISTINCT FROM response_key
        OR current_response.outcome <> 'ADDITIONAL_INFORMATION_REQUIRED'
    THEN RAISE EXCEPTION 'No matching current clarification.' USING ERRCODE='23514'; END IF;
    INSERT INTO hospitalflow_coordination.clarifications(response_id,hospital_id,review_id,staff_id,answer)
    VALUES(response_key,h,c.id,actor,answer);
    UPDATE hospitalflow_workflow.tasks SET version=version+1 WHERE id=c.nursing_task_id;
    UPDATE hospitalflow_workflow.service_requests SET version=version+1 WHERE id=r.id;
    PERFORM hospitalflow_coordination.event(r,response_key,'coordination.clarification.supplied');
    RETURN hospitalflow_workflow.retain_result(h,'coord_clarify',retry_key,response_key);
END;
$$;

CREATE FUNCTION hospitalflow_coordination.acknowledge_response(h uuid,response_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    c hospitalflow_coordination.reviews%ROWTYPE;
    r hospitalflow_workflow.service_requests%ROWTYPE;
    v hospitalflow_coordination.responses%ROWTYPE;
    t hospitalflow_workflow.tasks%ROWTYPE;
    f hospitalflow_workflow.tasks%ROWTYPE;
    actor uuid;
    replay uuid;
BEGIN
    SELECT review.* INTO c FROM hospitalflow_coordination.reviews review JOIN hospitalflow_coordination.responses candidate ON candidate.review_id=review.id
    WHERE review.hospital_id=h AND candidate.id=response_key;
    r := hospitalflow_workflow.lock_request(h,c.request_id);
    actor := hospitalflow_coordination.participant(r,c.nursing_task_id,'nursing.response.acknowledge',false);
    IF actor <> c.staff_id THEN RAISE EXCEPTION 'Clinical delegation is not authorized.' USING ERRCODE='42501'; END IF;
    v := hospitalflow_coordination.latest(h,c.id);
    IF v.id IS DISTINCT FROM response_key OR v.outcome='ADDITIONAL_INFORMATION_REQUIRED' THEN
        RAISE EXCEPTION 'Only the effective response may be acknowledged.' USING ERRCODE='23514'; END IF;
    replay := hospitalflow_workflow.claim(h,'coord_ack',retry_key,jsonb_build_array(response_key,expected));
    IF replay IS NOT NULL THEN RETURN replay; END IF;
    SELECT * INTO STRICT t FROM hospitalflow_workflow.tasks WHERE id=c.nursing_task_id;
    PERFORM hospitalflow_workflow.require_version(r.status,t.version,expected);
    IF t.status <> 'IN_PROGRESS' THEN RAISE EXCEPTION 'Nursing execution is not active.' USING ERRCODE='23514'; END IF;
    IF EXISTS (SELECT 1 FROM hospitalflow_coordination.acknowledgments a WHERE a.response_id=response_key) THEN
        RETURN hospitalflow_workflow.retain_result(h,'coord_ack',retry_key,response_key); END IF;
    INSERT INTO hospitalflow_coordination.acknowledgments(response_id,hospital_id,review_id,staff_id) VALUES(response_key,h,c.id,actor);
    PERFORM hospitalflow_coordination.event(r,response_key,'coordination.response.acknowledged');
    IF v.outcome='NURSING_FOLLOW_UP_REQUIRED' THEN
        INSERT INTO hospitalflow_workflow.tasks(hospital_id,request_id,code,required,requires_verification,priority)
        SELECT h,r.id,'F'||upper(left(replace(c.id::text,'-',''),31)),true,cat.requires_verification,t.priority
        FROM hospitalflow_workflow.request_categories cat WHERE cat.id=r.category_id RETURNING * INTO f;
        INSERT INTO hospitalflow_coordination.follow_ups(review_id,hospital_id,request_id,response_id,task_id) VALUES(c.id,h,r.id,response_key,f.id);
        IF NOT hospitalflow_workflow.eligible_staff(r,f,actor) THEN
            RAISE EXCEPTION 'Nurse is ineligible for required follow-up.' USING ERRCODE='23514'; END IF;
        INSERT INTO hospitalflow_workflow.task_assignments(hospital_id,task_id,staff_id) VALUES(h,f.id,actor);
        UPDATE hospitalflow_workflow.tasks SET status='ASSIGNED',version=version+1 WHERE id=f.id;
        INSERT INTO hospitalflow_workflow.task_dependencies(hospital_id,request_id,task_id,predecessor_id,kind)
        VALUES(h,r.id,c.nursing_task_id,f.id,'FINISH_TO_FINISH'),(h,r.id,f.id,c.doctor_task_id,'FINISH_TO_START');
        PERFORM hospitalflow_coordination.event(r,f.id,'coordination.followup.created');
    ELSE
        UPDATE hospitalflow_workflow.service_requests SET version=version+1 WHERE id=r.id;
    END IF;
    UPDATE hospitalflow_workflow.tasks SET version=version+1 WHERE id=c.nursing_task_id;
    RETURN hospitalflow_workflow.retain_result(h,'coord_ack',retry_key,response_key);
END;
$$;

CREATE FUNCTION hospitalflow_coordination.resolve_review(h uuid,review_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    c hospitalflow_coordination.reviews%ROWTYPE;
    r hospitalflow_workflow.service_requests%ROWTYPE;
    t hospitalflow_workflow.tasks%ROWTYPE;
    actor uuid;
    replay uuid;
BEGIN
    SELECT * INTO c FROM hospitalflow_coordination.reviews WHERE hospital_id=h AND id=review_key;
    r := hospitalflow_workflow.lock_request(h,c.request_id);
    actor := hospitalflow_coordination.participant(r,c.nursing_task_id,'nursing.response.acknowledge',false);
    IF actor <> c.staff_id THEN RAISE EXCEPTION 'Clinical delegation is not authorized.' USING ERRCODE='42501'; END IF;
    replay := hospitalflow_workflow.claim(h,'coord_resolve',retry_key,jsonb_build_array(review_key,expected));
    IF replay IS NOT NULL THEN RETURN replay; END IF;
    SELECT * INTO STRICT t FROM hospitalflow_workflow.tasks WHERE id=c.nursing_task_id;
    PERFORM hospitalflow_workflow.require_version(r.status,t.version,expected);
    UPDATE hospitalflow_workflow.task_escalations e SET resolved_at=GREATEST(clock_timestamp(),e.created_at),
      resolved_by_membership_id=hospitalflow_workflow.member(h) WHERE id=c.escalation_id AND resolved_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Clinical escalation is already resolved.' USING ERRCODE='23514'; END IF;
    UPDATE hospitalflow_workflow.tasks SET version=version+1 WHERE id=t.id;
    RETURN hospitalflow_workflow.retain_result(h,'coord_resolve',retry_key,c.id);
END;
$$;

CREATE FUNCTION hospitalflow_coordination.read_review(h uuid,review_key uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_iam.has_hospital_permission(h,'clinical.coordination.history.read') AND EXISTS (
      SELECT 1 FROM hospitalflow_coordination.reviews c JOIN hospitalflow_workflow.service_requests r ON r.id=c.request_id
      JOIN hospitalflow_workflow.task_assignments a ON a.task_id IN (c.nursing_task_id,c.doctor_task_id)
      WHERE c.hospital_id=h AND c.id=review_key AND a.staff_id=hospitalflow_care.current_staff(h)
        AND a.status IN ('ACCEPTED','FINISHED')
        AND hospitalflow_care.can_care(h,r.encounter_id,'encounter.read.assigned')
        AND (a.task_id=c.nursing_task_id OR hospitalflow_coordination.eligible_doctor(r,a.staff_id))
    );
$$;
ALTER TABLE hospitalflow_coordination.reviews ENABLE ROW LEVEL SECURITY;
CREATE POLICY reviews_read ON hospitalflow_coordination.reviews FOR SELECT TO hospitalflow_runtime USING (hospitalflow_coordination.read_review(hospital_id,id));
CREATE POLICY reviews_deny_insert ON hospitalflow_coordination.reviews AS RESTRICTIVE FOR INSERT TO hospitalflow_runtime WITH CHECK (false);
CREATE POLICY reviews_deny_update ON hospitalflow_coordination.reviews AS RESTRICTIVE FOR UPDATE TO hospitalflow_runtime USING (false) WITH CHECK (false);
ALTER TABLE hospitalflow_coordination.responses ENABLE ROW LEVEL SECURITY;
CREATE POLICY responses_read ON hospitalflow_coordination.responses FOR SELECT TO hospitalflow_runtime USING (hospitalflow_coordination.read_review(hospital_id,review_id));
CREATE POLICY responses_deny_insert ON hospitalflow_coordination.responses AS RESTRICTIVE FOR INSERT TO hospitalflow_runtime WITH CHECK (false);
CREATE POLICY responses_deny_update ON hospitalflow_coordination.responses AS RESTRICTIVE FOR UPDATE TO hospitalflow_runtime USING (false) WITH CHECK (false);
ALTER TABLE hospitalflow_coordination.clarifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY clarifications_read ON hospitalflow_coordination.clarifications FOR SELECT TO hospitalflow_runtime USING (hospitalflow_coordination.read_review(hospital_id,review_id));
CREATE POLICY clarifications_deny_insert ON hospitalflow_coordination.clarifications AS RESTRICTIVE FOR INSERT TO hospitalflow_runtime WITH CHECK (false);
CREATE POLICY clarifications_deny_update ON hospitalflow_coordination.clarifications AS RESTRICTIVE FOR UPDATE TO hospitalflow_runtime USING (false) WITH CHECK (false);
ALTER TABLE hospitalflow_coordination.acknowledgments ENABLE ROW LEVEL SECURITY;
CREATE POLICY acknowledgments_read ON hospitalflow_coordination.acknowledgments FOR SELECT TO hospitalflow_runtime USING (hospitalflow_coordination.read_review(hospital_id,review_id));
CREATE POLICY acknowledgments_deny_insert ON hospitalflow_coordination.acknowledgments AS RESTRICTIVE FOR INSERT TO hospitalflow_runtime WITH CHECK (false);
CREATE POLICY acknowledgments_deny_update ON hospitalflow_coordination.acknowledgments AS RESTRICTIVE FOR UPDATE TO hospitalflow_runtime USING (false) WITH CHECK (false);
ALTER TABLE hospitalflow_coordination.follow_ups ENABLE ROW LEVEL SECURITY;
CREATE POLICY follow_ups_read ON hospitalflow_coordination.follow_ups FOR SELECT TO hospitalflow_runtime USING (hospitalflow_coordination.read_review(hospital_id,review_id));
CREATE POLICY follow_ups_deny_insert ON hospitalflow_coordination.follow_ups AS RESTRICTIVE FOR INSERT TO hospitalflow_runtime WITH CHECK (false);
CREATE POLICY follow_ups_deny_update ON hospitalflow_coordination.follow_ups AS RESTRICTIVE FOR UPDATE TO hospitalflow_runtime USING (false) WITH CHECK (false);

REVOKE ALL ON SCHEMA hospitalflow_coordination FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA hospitalflow_coordination FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hospitalflow_coordination FROM PUBLIC;
REVOKE ALL ON TYPE hospitalflow_coordination.response_outcome,hospitalflow_coordination.clarification_answer FROM PUBLIC;
DO $$
BEGIN
    IF EXISTS (
      SELECT 1 FROM (
        SELECT nspacl AS acl FROM pg_namespace WHERE oid='hospitalflow_coordination'::regnamespace
        UNION ALL SELECT relacl FROM pg_class WHERE relnamespace='hospitalflow_coordination'::regnamespace
        UNION ALL SELECT proacl FROM pg_proc WHERE pronamespace='hospitalflow_coordination'::regnamespace
        UNION ALL SELECT typacl FROM pg_type WHERE typnamespace='hospitalflow_coordination'::regnamespace
      ) o CROSS JOIN LATERAL aclexplode(o.acl) a WHERE a.grantee <> CURRENT_USER::regrole::oid
    ) THEN RAISE EXCEPTION 'Coordination requires owner-only default privileges.' USING ERRCODE='23514'; END IF;
END;
$$;
GRANT USAGE ON SCHEMA hospitalflow_coordination TO hospitalflow_runtime;
GRANT SELECT ON hospitalflow_coordination.reviews, hospitalflow_coordination.responses, hospitalflow_coordination.clarifications, hospitalflow_coordination.acknowledgments, hospitalflow_coordination.follow_ups TO hospitalflow_runtime;
GRANT EXECUTE ON FUNCTION hospitalflow_coordination.escalate_to_doctor(uuid,uuid,uuid,uuid,hospitalflow_workflow.escalation_reason,integer,uuid),
    hospitalflow_coordination.submit_response(uuid,uuid,hospitalflow_coordination.response_outcome,integer,uuid),
    hospitalflow_coordination.supply_clarification(uuid,uuid,hospitalflow_coordination.clarification_answer,integer,uuid),
    hospitalflow_coordination.acknowledge_response(uuid,uuid,integer,uuid),
    hospitalflow_coordination.resolve_review(uuid,uuid,integer,uuid),
    hospitalflow_coordination.read_review(uuid,uuid) TO hospitalflow_runtime;

INSERT INTO hospitalflow_iam.permissions(code,description) VALUES
    ('nursing.review.escalate','nursing review escalate in the assigned clinical context'),
    ('nursing.clarification.respond','nursing clarification respond in the assigned clinical context'),
    ('nursing.response.acknowledge','nursing response acknowledge in the assigned clinical context'),
    ('nursing.follow.up.execute','nursing follow up execute in the assigned clinical context'),
    ('doctor.review.accept','doctor review accept in the assigned clinical context'),
    ('doctor.review.execute','doctor review execute in the assigned clinical context'),
    ('doctor.review.route','doctor review route in the assigned clinical context'),
    ('doctor.response.create','doctor response create in the assigned clinical context'),
    ('doctor.response.amend','doctor response amend in the assigned clinical context'),
    ('doctor.clarification.request','doctor clarification request in the assigned clinical context'),
    ('clinical.coordination.history.read','clinical coordination history read in the assigned clinical context');
INSERT INTO hospitalflow_iam.role_permissions (role_id,permission_id)
SELECT r.id,p.id FROM hospitalflow_iam.roles r CROSS JOIN hospitalflow_iam.permissions p
JOIN (VALUES
    ('nursing.review.escalate','NURSE'),
    ('nursing.review.escalate','HEAD_NURSE'),
    ('nursing.clarification.respond','NURSE'),
    ('nursing.clarification.respond','HEAD_NURSE'),
    ('nursing.response.acknowledge','NURSE'),
    ('nursing.response.acknowledge','HEAD_NURSE'),
    ('nursing.follow.up.execute','NURSE'),
    ('nursing.follow.up.execute','HEAD_NURSE'),
    ('doctor.review.accept','DOCTOR'),
    ('doctor.review.execute','DOCTOR'),
    ('doctor.review.route','HEAD_NURSE'),
    ('doctor.response.create','DOCTOR'),
    ('doctor.response.amend','DOCTOR'),
    ('doctor.clarification.request','DOCTOR'),
    ('clinical.coordination.history.read','DOCTOR'),
    ('clinical.coordination.history.read','NURSE'),
    ('clinical.coordination.history.read','HEAD_NURSE'),
    ('workflow.task.execute','DOCTOR'),
    ('workflow.task.accept','DOCTOR'),
    ('workflow.task.reject','DOCTOR')
) AS mapping(permission,role) ON p.code=mapping.permission
WHERE r.code=mapping.role AND r.scope='HOSPITAL' ON CONFLICT DO NOTHING;
COMMIT;
