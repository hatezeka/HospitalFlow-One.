BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

CREATE FUNCTION hospitalflow_coordination.require_doctor_staff(h uuid, required_codes text[])
RETURNS uuid LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE member_key uuid;
    actor uuid;
    effective_count integer;
BEGIN
    IF current_setting('transaction_isolation') <> 'read committed' THEN
        RAISE EXCEPTION 'Doctor operations require read committed isolation.' USING ERRCODE = '40001';
    END IF;
    IF h IS NULL THEN
        RAISE EXCEPTION 'Doctor operation denied.' USING ERRCODE = '42501';
    END IF;

    SELECT m.membership_id INTO member_key
    FROM hospitalflow_iam.own_active_hospital_memberships(h) m;
    SELECT s.id INTO actor FROM hospitalflow_care.staff s
    WHERE s.hospital_id = h AND s.membership_id = member_key AND s.status = 'ACTIVE'
    FOR SHARE OF s;

    SELECT count(DISTINCT held.code) INTO effective_count
    FROM (
        SELECT p.code FROM hospitalflow_iam.membership_roles a
        JOIN hospitalflow_iam.roles r ON (r.id, r.scope) = (a.role_id, a.role_scope)
        JOIN hospitalflow_iam.role_permissions rp ON rp.role_id = r.id
        JOIN hospitalflow_iam.permissions p ON p.id = rp.permission_id
        WHERE a.membership_id = member_key AND a.revoked_at IS NULL AND r.scope = 'HOSPITAL'
            AND r.code = 'DOCTOR' AND p.code = ANY(required_codes)
        ORDER BY p.code, a.role_id
        FOR SHARE OF a, r, rp, p
    ) held;
    IF actor IS NULL OR effective_count <> cardinality(required_codes) THEN
        RAISE EXCEPTION 'Doctor operation denied.' USING ERRCODE = '42501';
    END IF;
    RETURN actor;
END;
$$;

CREATE FUNCTION hospitalflow_coordination.doctor_review_assignment(
    review_row hospitalflow_coordination.reviews, actor uuid, states text[]
)
RETURNS hospitalflow_workflow.task_assignments LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT a FROM hospitalflow_workflow.task_assignments a
    JOIN hospitalflow_workflow.service_requests r ON (r.hospital_id, r.id) = (review_row.hospital_id, review_row.request_id)
    WHERE a.hospital_id = review_row.hospital_id AND a.task_id = review_row.doctor_task_id
        AND a.staff_id = actor AND a.status::text = ANY(states)
        AND ((a.ended_at IS NULL AND a.status IN ('OFFERED', 'ACCEPTED')) OR a.status = 'FINISHED')
        AND hospitalflow_coordination.eligible_doctor(r, actor)
    ORDER BY a.ended_at NULLS FIRST, a.created_at DESC, a.id DESC LIMIT 1;
$$;

CREATE FUNCTION hospitalflow_coordination.lock_doctor_review_assignment(
    h uuid, review_key uuid, actor uuid, states text[], writing boolean
)
RETURNS hospitalflow_workflow.task_assignments LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE review_row hospitalflow_coordination.reviews%ROWTYPE;
    request_row hospitalflow_workflow.service_requests%ROWTYPE;
    assignment hospitalflow_workflow.task_assignments%ROWTYPE;
BEGIN
    SELECT c.* INTO review_row FROM hospitalflow_coordination.reviews c WHERE c.hospital_id = h AND c.id = review_key;
    assignment := hospitalflow_coordination.doctor_review_assignment(review_row, actor, states);
    IF assignment.id IS NULL THEN
        RAISE EXCEPTION 'Doctor operation denied.' USING ERRCODE = '42501';
    END IF;

    -- The same parent lock serializes every coordination and workflow writer.
    IF writing THEN
        request_row := hospitalflow_workflow.lock_request(h, review_row.request_id);
    ELSE
        SELECT r.* INTO request_row FROM hospitalflow_workflow.service_requests r
        WHERE r.hospital_id = h AND r.id = review_row.request_id FOR SHARE OF r;
    END IF;

    PERFORM 1
    FROM hospitalflow_care.encounters e
    JOIN hospitalflow_care.patients p ON (p.hospital_id, p.id) = (e.hospital_id, e.patient_id)
    JOIN hospitalflow_care.care_team_assignments team ON (team.hospital_id, team.encounter_id) = (e.hospital_id, e.id)
    WHERE e.hospital_id = h AND e.id = request_row.encounter_id AND p.id = request_row.patient_id
        AND p.status = 'ACTIVE' AND e.status IN ('REGISTERED', 'ACTIVE')
        AND team.staff_id = actor AND team.kind = 'PHYSICIAN' AND team.ended_at IS NULL
    FOR SHARE OF e, p, team;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Doctor operation denied.' USING ERRCODE = '42501';
    END IF;

    assignment := hospitalflow_coordination.doctor_review_assignment(review_row, actor, states);
    IF assignment.id IS NULL THEN
        RAISE EXCEPTION 'Doctor operation denied.' USING ERRCODE = '42501';
    END IF;
    RETURN assignment;
END;
$$;

CREATE FUNCTION hospitalflow_coordination.own_doctor_profile(h uuid)
RETURNS TABLE(staff_id uuid, staff_code text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_coordination.require_doctor_staff(h, ARRAY['encounter.read.assigned']);
BEGIN
    RETURN QUERY SELECT s.id, s.staff_code::text FROM hospitalflow_care.staff s
    WHERE s.hospital_id = h AND s.id = actor;
END;
$$;

CREATE FUNCTION hospitalflow_coordination.read_doctor_departments(
    h uuid, before_at timestamptz, before_id uuid, max_rows integer
)
RETURNS TABLE(assignment_id uuid, department_id uuid, ward_id uuid, started_at_utc text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_coordination.require_doctor_staff(h, ARRAY['encounter.read.assigned']);
BEGIN
    PERFORM hospitalflow_workflow.check_history_page(before_at, before_id, max_rows);
    RETURN QUERY SELECT a.id, a.department_id, a.ward_id, hospitalflow_appointments.utc_text(a.started_at)
    FROM hospitalflow_care.staff_department_assignments a
    JOIN hospitalflow_org.departments d ON (d.hospital_id, d.id) = (a.hospital_id, a.department_id)
    LEFT JOIN hospitalflow_org.wards w ON (w.hospital_id, w.id) = (a.hospital_id, a.ward_id)
    WHERE a.hospital_id = h AND a.staff_id = actor AND a.ended_at IS NULL
        AND d.status = 'ACTIVE' AND (a.ward_id IS NULL OR w.status = 'ACTIVE')
        AND (before_at IS NULL OR (a.started_at, a.id) < (before_at, before_id))
    ORDER BY a.started_at DESC, a.id DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_coordination.read_doctor_specializations(
    h uuid, before_at timestamptz, before_id uuid, max_rows integer
)
RETURNS TABLE(assignment_id uuid, specialization_id uuid, code text, name text, assigned_at_utc text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_coordination.require_doctor_staff(h, ARRAY['encounter.read.assigned']);
BEGIN
    PERFORM hospitalflow_workflow.check_history_page(before_at, before_id, max_rows);
    RETURN QUERY SELECT a.id, s.id, s.code::text, s.name::text, hospitalflow_appointments.utc_text(a.assigned_at)
    FROM hospitalflow_care.staff_specializations a
    JOIN hospitalflow_care.professional_specializations s ON (s.hospital_id, s.id) = (a.hospital_id, a.specialization_id)
    WHERE a.hospital_id = h AND a.staff_id = actor AND a.ended_at IS NULL AND s.active
        AND (before_at IS NULL OR (a.assigned_at, a.id) < (before_at, before_id))
    ORDER BY a.assigned_at DESC, a.id DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_coordination.read_doctor_review_assignments(
    h uuid, history boolean, before_at timestamptz, before_id uuid, max_rows integer
)
RETURNS TABLE(review_id uuid, request_id uuid, encounter_id uuid, doctor_task_id uuid, task_version integer,
    task_status text, assignment_id uuid, assignment_status text, assigned_at_utc text, ended_at_utc text, review_status text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid;
    permissions text[] := ARRAY['encounter.read.assigned', 'doctor.review.accept', 'doctor.review.execute'];
BEGIN
    IF history IS NULL THEN
        RAISE EXCEPTION 'Doctor review scope is required.' USING ERRCODE = '22023';
    END IF;
    IF history THEN permissions := permissions || ARRAY['clinical.coordination.history.read']; END IF;
    actor := hospitalflow_coordination.require_doctor_staff(h, permissions);
    PERFORM hospitalflow_workflow.check_history_page(before_at, before_id, max_rows);

    RETURN QUERY SELECT c.id, r.id, r.encounter_id, t.id, t.version, t.status::text, a.id, a.status::text,
        hospitalflow_appointments.utc_text(a.created_at), hospitalflow_appointments.utc_text(a.ended_at),
        CASE WHEN x.resolved_at IS NULL THEN 'OPEN' ELSE 'RESOLVED' END
    FROM hospitalflow_workflow.task_assignments a
    JOIN hospitalflow_coordination.reviews c ON (c.hospital_id, c.doctor_task_id) = (a.hospital_id, a.task_id)
    JOIN hospitalflow_workflow.tasks t ON (t.hospital_id, t.id) = (a.hospital_id, a.task_id)
    JOIN hospitalflow_workflow.service_requests r ON (r.hospital_id, r.id) = (c.hospital_id, c.request_id)
    JOIN hospitalflow_workflow.task_escalations x ON (x.hospital_id, x.id) = (c.hospital_id, c.escalation_id)
    WHERE a.hospital_id = h AND a.staff_id = actor
        AND ((history AND a.status = 'FINISHED' AND a.ended_at IS NOT NULL) OR
            (NOT history AND r.status = 'OPEN' AND a.ended_at IS NULL AND a.status IN ('OFFERED', 'ACCEPTED')))
        AND hospitalflow_coordination.eligible_doctor(r, actor)
        AND (before_at IS NULL OR (a.created_at, a.id) < (before_at, before_id))
    ORDER BY a.created_at DESC, a.id DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_coordination.doctor_response_projection(v hospitalflow_coordination.responses)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object(
        'responseId', v.id, 'ordinal', v.ordinal, 'outcome', v.outcome,
        'submittedAt', hospitalflow_appointments.utc_text(v.created_at),
        'clarification', CASE WHEN clarification.response_id IS NOT NULL THEN jsonb_build_object(
            'answer', clarification.answer, 'recordedAt', hospitalflow_appointments.utc_text(clarification.created_at)) END,
        'acknowledgedAt', hospitalflow_appointments.utc_text(acknowledgment.created_at))
    FROM (VALUES (v.hospital_id, v.id)) response(hospital_id, id)
    LEFT JOIN hospitalflow_coordination.clarifications clarification
        ON (clarification.hospital_id, clarification.response_id) = (response.hospital_id, response.id)
    LEFT JOIN hospitalflow_coordination.acknowledgments acknowledgment
        ON (acknowledgment.hospital_id, acknowledgment.response_id) = (response.hospital_id, response.id);
$$;

CREATE FUNCTION hospitalflow_coordination.read_doctor_review(h uuid, review_key uuid)
RETURNS TABLE(review_id uuid, request_id uuid, encounter_id uuid, nursing_task_id uuid, doctor_task_id uuid,
    task_version integer, task_status text, assignment_id uuid, assignment_status text, review_status text,
    response jsonb, follow_up jsonb)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_coordination.require_doctor_staff(h,
        ARRAY['encounter.read.assigned', 'doctor.review.accept', 'doctor.review.execute', 'clinical.coordination.history.read']);
    assignment hospitalflow_workflow.task_assignments%ROWTYPE;
BEGIN
    assignment := hospitalflow_coordination.lock_doctor_review_assignment(h, review_key, actor,
        ARRAY['OFFERED', 'ACCEPTED', 'FINISHED'], false);

    RETURN QUERY SELECT c.id, r.id, r.encounter_id, c.nursing_task_id, t.id, t.version, t.status::text,
        assignment.id, assignment.status::text,
        CASE WHEN x.resolved_at IS NULL THEN 'OPEN' ELSE 'RESOLVED' END,
        CASE WHEN v.id IS NOT NULL THEN hospitalflow_coordination.doctor_response_projection(v) END,
        CASE WHEN follow.id IS NOT NULL THEN jsonb_build_object('taskId', follow.id,
            'status', follow.status, 'version', follow.version) END
    FROM hospitalflow_coordination.reviews c
    JOIN hospitalflow_workflow.service_requests r ON (r.hospital_id, r.id) = (c.hospital_id, c.request_id)
    JOIN hospitalflow_workflow.tasks t ON (t.hospital_id, t.id) = (c.hospital_id, c.doctor_task_id)
    JOIN hospitalflow_workflow.task_escalations x ON (x.hospital_id, x.id) = (c.hospital_id, c.escalation_id)
    LEFT JOIN LATERAL hospitalflow_coordination.latest(c.hospital_id, c.id) effective ON true
    LEFT JOIN hospitalflow_coordination.responses v ON (v.hospital_id, v.id) = (c.hospital_id, effective.id)
    LEFT JOIN hospitalflow_coordination.follow_ups f
        ON (f.hospital_id, f.review_id, f.response_id) = (c.hospital_id, c.id, v.id)
    LEFT JOIN hospitalflow_workflow.tasks follow ON (follow.hospital_id, follow.id) = (f.hospital_id, f.task_id)
    WHERE c.hospital_id = h AND c.id = review_key;
END;
$$;

CREATE FUNCTION hospitalflow_coordination.read_doctor_response_history(
    h uuid, review_key uuid, before_at timestamptz, before_id uuid, max_rows integer
)
RETURNS TABLE(response_id uuid, submitted_at_utc text, response jsonb, effective boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_coordination.require_doctor_staff(h,
        ARRAY['encounter.read.assigned', 'doctor.review.accept', 'doctor.review.execute', 'clinical.coordination.history.read']);
    before_ordinal integer;
    effective_key uuid;
BEGIN
    PERFORM hospitalflow_coordination.lock_doctor_review_assignment(h, review_key, actor, ARRAY['ACCEPTED', 'FINISHED'], false);
    PERFORM hospitalflow_workflow.check_history_page(before_at, before_id, max_rows);
    IF before_at IS NOT NULL THEN
        SELECT v.ordinal INTO before_ordinal FROM hospitalflow_coordination.responses v
        WHERE v.hospital_id = h AND v.review_id = review_key AND v.id = before_id AND v.created_at = before_at;
        IF NOT FOUND THEN RETURN; END IF;
    END IF;
    SELECT v.id INTO effective_key FROM hospitalflow_coordination.latest(h, review_key) v;

    RETURN QUERY SELECT v.id, hospitalflow_appointments.utc_text(v.created_at),
        hospitalflow_coordination.doctor_response_projection(v), v.id = effective_key
    FROM hospitalflow_coordination.responses v
    WHERE v.hospital_id = h AND v.review_id = review_key AND (before_ordinal IS NULL OR v.ordinal < before_ordinal)
    ORDER BY v.ordinal DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_coordination.act_on_doctor_review(
    h uuid, review_key uuid, action text, expected integer, retry_key uuid
)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid;
    assignment hospitalflow_workflow.task_assignments%ROWTYPE;
BEGIN
    IF action IS NULL OR action NOT IN ('ACCEPT', 'START', 'COMPLETE') THEN
        RAISE EXCEPTION 'Invalid doctor review action.' USING ERRCODE = '22023';
    END IF;
    actor := hospitalflow_coordination.require_doctor_staff(h, ARRAY['encounter.read.assigned',
        'doctor.review.accept', 'doctor.review.execute',
        CASE WHEN action = 'ACCEPT' THEN 'workflow.task.accept' ELSE 'workflow.task.execute' END]);
    assignment := hospitalflow_coordination.lock_doctor_review_assignment(h, review_key, actor,
        ARRAY['OFFERED', 'ACCEPTED', 'FINISHED'], true);

    IF action = 'ACCEPT' THEN
        RETURN hospitalflow_workflow.respond_assignment(h, assignment.id, true, expected, retry_key);
    END IF;
    RETURN hospitalflow_workflow.advance_task(h, assignment.task_id, action, expected, retry_key);
END;
$$;

CREATE FUNCTION hospitalflow_coordination.submit_doctor_response(
    h uuid, review_key uuid, expected_response uuid, outcome hospitalflow_coordination.response_outcome,
    expected integer, retry_key uuid
)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid;
    permissions text[] := ARRAY['encounter.read.assigned', 'doctor.review.accept', 'doctor.review.execute',
        CASE WHEN expected_response IS NULL THEN 'doctor.response.create' ELSE 'doctor.response.amend' END];
    retained uuid;
    previous_key uuid;
BEGIN
    IF outcome IS NULL THEN RAISE EXCEPTION 'Doctor response outcome is required.' USING ERRCODE = '22023'; END IF;
    IF outcome = 'ADDITIONAL_INFORMATION_REQUIRED' THEN
        permissions := permissions || ARRAY['doctor.clarification.request'];
    END IF;
    actor := hospitalflow_coordination.require_doctor_staff(h, permissions);
    PERFORM hospitalflow_coordination.lock_doctor_review_assignment(h, review_key, actor, ARRAY['ACCEPTED'], true);

    -- A replay must refer to the predecessor of its retained result, not today's effective version.
    -- The native command still checks the outcome, task version and key and owns the only idempotency row.
    SELECT i.result_id INTO retained FROM hospitalflow_workflow.idempotency i
    WHERE i.hospital_id = h AND i.actor_auth_user_id = hospitalflow_iam.auth_subject()
        AND i.operation = 'coord_response' AND i.key = retry_key;
    IF retained IS NOT NULL THEN
        SELECT previous.id INTO previous_key
        FROM hospitalflow_coordination.responses v
        LEFT JOIN hospitalflow_coordination.responses previous
            ON (previous.hospital_id, previous.review_id, previous.ordinal) = (v.hospital_id, v.review_id, v.ordinal - 1)
        WHERE v.hospital_id = h AND v.review_id = review_key AND v.id = retained;
        IF NOT FOUND OR previous_key IS DISTINCT FROM expected_response THEN
            RAISE EXCEPTION 'Idempotency key conflicts with a different payload.' USING ERRCODE = '23505';
        END IF;
    ELSE
        SELECT v.id INTO previous_key FROM hospitalflow_coordination.latest(h, review_key) v;
        IF previous_key IS DISTINCT FROM expected_response THEN
            RAISE EXCEPTION 'Workflow version conflict.' USING ERRCODE = '40001';
        END IF;
    END IF;
    RETURN hospitalflow_coordination.submit_response(h, review_key, outcome, expected, retry_key);
END;
$$;

REVOKE ALL ON FUNCTION hospitalflow_coordination.require_doctor_staff(uuid, text[]),
    hospitalflow_coordination.doctor_review_assignment(hospitalflow_coordination.reviews, uuid, text[]),
    hospitalflow_coordination.lock_doctor_review_assignment(uuid, uuid, uuid, text[], boolean),
    hospitalflow_coordination.doctor_response_projection(hospitalflow_coordination.responses),
    hospitalflow_coordination.own_doctor_profile(uuid),
    hospitalflow_coordination.read_doctor_departments(uuid, timestamptz, uuid, integer),
    hospitalflow_coordination.read_doctor_specializations(uuid, timestamptz, uuid, integer),
    hospitalflow_coordination.read_doctor_review_assignments(uuid, boolean, timestamptz, uuid, integer),
    hospitalflow_coordination.read_doctor_review(uuid, uuid),
    hospitalflow_coordination.read_doctor_response_history(uuid, uuid, timestamptz, uuid, integer),
    hospitalflow_coordination.act_on_doctor_review(uuid, uuid, text, integer, uuid),
    hospitalflow_coordination.submit_doctor_response(uuid, uuid, uuid, hospitalflow_coordination.response_outcome, integer, uuid)
FROM PUBLIC, hospitalflow_runtime, hospitalflow_identity_sync, hospitalflow_notification_worker, anon, authenticated;

GRANT EXECUTE ON FUNCTION hospitalflow_coordination.own_doctor_profile(uuid),
    hospitalflow_coordination.read_doctor_departments(uuid, timestamptz, uuid, integer),
    hospitalflow_coordination.read_doctor_specializations(uuid, timestamptz, uuid, integer),
    hospitalflow_coordination.read_doctor_review_assignments(uuid, boolean, timestamptz, uuid, integer),
    hospitalflow_coordination.read_doctor_review(uuid, uuid),
    hospitalflow_coordination.read_doctor_response_history(uuid, uuid, timestamptz, uuid, integer),
    hospitalflow_coordination.act_on_doctor_review(uuid, uuid, text, integer, uuid),
    hospitalflow_coordination.submit_doctor_response(uuid, uuid, uuid, hospitalflow_coordination.response_outcome, integer, uuid)
TO hospitalflow_runtime;

COMMIT;
