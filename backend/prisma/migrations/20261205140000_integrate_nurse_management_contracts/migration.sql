BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

-- Keep current nursing authority stable while a protected read waits on its resources.
CREATE FUNCTION hospitalflow_coordination.require_nursing_staff(h uuid, required_codes text[])
RETURNS TABLE(staff_id uuid, nursing_roles text[])
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE member_key uuid;
    actor uuid;
    effective_count integer;
    active_roles text[];
BEGIN
    IF current_setting('transaction_isolation') <> 'read committed' THEN
        RAISE EXCEPTION 'Nursing reads require read committed isolation.' USING ERRCODE = '40001';
    END IF;

    IF h IS NULL THEN
        RAISE EXCEPTION 'Nursing operation denied.' USING ERRCODE = '42501';
    END IF;
    SELECT m.membership_id INTO member_key FROM hospitalflow_iam.own_active_hospital_memberships(h) m;
    SELECT s.id INTO actor FROM hospitalflow_care.staff s
    WHERE s.hospital_id = h AND s.membership_id = member_key AND s.status = 'ACTIVE'
    FOR SHARE OF s;

    SELECT count(DISTINCT held.code), array_agg(DISTINCT held.role_code::text ORDER BY held.role_code::text)
    INTO effective_count, active_roles
    FROM (
        SELECT p.code, r.code AS role_code
        FROM hospitalflow_iam.membership_roles a
        JOIN hospitalflow_iam.roles r ON (r.id, r.scope) = (a.role_id, a.role_scope)
        JOIN hospitalflow_iam.role_permissions rp ON rp.role_id = r.id
        JOIN hospitalflow_iam.permissions p ON p.id = rp.permission_id
        WHERE a.membership_id = member_key AND a.revoked_at IS NULL AND r.scope = 'HOSPITAL'
            AND r.code IN ('NURSE', 'HEAD_NURSE') AND p.code = ANY(required_codes)
        ORDER BY p.code, a.role_id
        FOR SHARE OF a, r, rp, p
    ) held;
    IF actor IS NULL OR effective_count <> cardinality(required_codes) THEN
        RAISE EXCEPTION 'Nursing operation denied.' USING ERRCODE = '42501';
    END IF;
    RETURN QUERY SELECT actor, active_roles;
END;
$$;

CREATE FUNCTION hospitalflow_coordination.own_nursing_staff(h uuid)
RETURNS TABLE(staff_id uuid, nursing_roles text[])
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT staff_id, nursing_roles
    FROM hospitalflow_coordination.require_nursing_staff(h, ARRAY['encounter.read.assigned']);
$$;

CREATE FUNCTION hospitalflow_coordination.read_nursing_departments(
    h uuid, before_at timestamptz, before_id uuid, max_rows integer
)
RETURNS TABLE(assignment_id uuid, department_id uuid, ward_id uuid, started_at_utc text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid;
BEGIN
    SELECT n.staff_id INTO actor FROM hospitalflow_coordination.require_nursing_staff(h,
        ARRAY['encounter.read.assigned']) n;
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

CREATE FUNCTION hospitalflow_coordination.read_nursing_assignments(
    h uuid, history boolean, request_key uuid, before_at timestamptz, before_id uuid, max_rows integer
)
RETURNS TABLE(assignment_id uuid, request_id uuid, encounter_id uuid, task_id uuid, review_id uuid,
    assignment_status text, request_status text, task_status text, task_version integer,
    assigned_at_utc text, ended_at_utc text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid;
BEGIN
    SELECT n.staff_id INTO actor FROM hospitalflow_coordination.require_nursing_staff(h,
        ARRAY['encounter.read.assigned', 'workflow.request.read.assigned', 'workflow.task.read.assigned', 'workflow.task.execute']) n;
    PERFORM hospitalflow_workflow.check_history_page(before_at, before_id, max_rows);
    IF history IS NULL THEN
        RAISE EXCEPTION 'Nursing assignment scope is required.' USING ERRCODE = '22023';
    END IF;

    RETURN QUERY SELECT a.id, r.id, r.encounter_id, t.id, review.id,
        a.status::text, r.status::text, t.status::text, t.version,
        hospitalflow_appointments.utc_text(a.created_at), hospitalflow_appointments.utc_text(a.ended_at)
    FROM hospitalflow_workflow.task_assignments a
    JOIN hospitalflow_workflow.tasks t ON (t.hospital_id, t.id) = (a.hospital_id, a.task_id)
    JOIN hospitalflow_workflow.service_requests r ON (r.hospital_id, r.id) = (t.hospital_id, t.request_id)
    JOIN hospitalflow_workflow.request_categories c ON c.id = r.category_id AND c.code = 'PATIENT_ASSISTANCE'
    LEFT JOIN hospitalflow_coordination.reviews review ON (review.hospital_id, review.nursing_task_id) = (t.hospital_id, t.id)
        AND review.staff_id = actor
    WHERE a.hospital_id = h AND a.staff_id = actor
        AND (request_key IS NULL OR r.id = request_key)
        AND ((history AND a.ended_at IS NOT NULL AND a.status IN ('FINISHED', 'REJECTED'))
            OR (NOT history AND r.status = 'OPEN' AND a.ended_at IS NULL AND a.status IN ('OFFERED', 'ACCEPTED')))
        AND NOT EXISTS (SELECT 1 FROM hospitalflow_coordination.reviews d
            WHERE d.hospital_id = h AND d.doctor_task_id = t.id)
        AND hospitalflow_workflow.eligible_staff(r, t, actor)
        AND (before_at IS NULL OR (a.created_at, a.id) < (before_at, before_id))
    ORDER BY a.created_at DESC, a.id DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_coordination.read_assigned_patient_assistance(h uuid, request_key uuid)
RETURNS TABLE(request_id uuid, encounter_id uuid, description text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid;
    request_row hospitalflow_workflow.service_requests%ROWTYPE;
BEGIN
    SELECT n.staff_id INTO actor FROM hospitalflow_coordination.require_nursing_staff(h,
        ARRAY['encounter.read.assigned', 'workflow.request.read.assigned', 'workflow.task.read.assigned', 'workflow.task.execute']) n;

    -- Lock the same parent that serializes Workflow reassignment, acceptance and completion.
    SELECT r.* INTO request_row
    FROM hospitalflow_workflow.service_requests r
    JOIN hospitalflow_workflow.request_categories c ON c.id = r.category_id AND c.code = 'PATIENT_ASSISTANCE'
    WHERE r.hospital_id = h AND r.id = request_key AND r.status = 'OPEN'
        AND EXISTS (
            SELECT 1 FROM hospitalflow_workflow.tasks t
            JOIN hospitalflow_workflow.task_assignments a ON (a.hospital_id, a.task_id) = (t.hospital_id, t.id)
            WHERE t.hospital_id = h AND t.request_id = r.id AND a.staff_id = actor
                AND a.ended_at IS NULL AND a.status IN ('OFFERED', 'ACCEPTED')
                AND NOT EXISTS (SELECT 1 FROM hospitalflow_coordination.reviews d
                    WHERE d.hospital_id = h AND d.doctor_task_id = t.id)
                AND hospitalflow_workflow.eligible_staff(r, t, actor)
        )
    FOR SHARE OF r;
    IF NOT FOUND THEN RETURN; END IF;

    PERFORM 1
    FROM hospitalflow_care.encounters e
    JOIN hospitalflow_care.patients p ON (p.hospital_id, p.id) = (e.hospital_id, e.patient_id)
    JOIN hospitalflow_care.care_team_assignments team ON (team.hospital_id, team.encounter_id) = (e.hospital_id, e.id)
    WHERE e.hospital_id = h AND e.id = request_row.encounter_id AND p.id = request_row.patient_id
        AND p.status = 'ACTIVE' AND e.status IN ('REGISTERED', 'ACTIVE')
        AND team.staff_id = actor AND team.kind = 'NURSE' AND team.ended_at IS NULL
    FOR SHARE OF e, p, team;
    IF NOT FOUND THEN RETURN; END IF;

    -- Recheck assignment and department eligibility after waiting on either relationship.
    RETURN QUERY SELECT request_row.id, request_row.encounter_id, detail.description::text
    FROM (VALUES (request_row.id)) entry(id)
    LEFT JOIN hospitalflow_workflow.patient_assistance_details detail
        ON detail.hospital_id = h AND detail.request_id = entry.id
    WHERE EXISTS (
        SELECT 1 FROM hospitalflow_workflow.tasks t
        JOIN hospitalflow_workflow.task_assignments a ON (a.hospital_id, a.task_id) = (t.hospital_id, t.id)
        WHERE t.hospital_id = h AND t.request_id = entry.id AND a.staff_id = actor
            AND a.ended_at IS NULL AND a.status IN ('OFFERED', 'ACCEPTED')
            AND NOT EXISTS (SELECT 1 FROM hospitalflow_coordination.reviews d
                WHERE d.hospital_id = h AND d.doctor_task_id = t.id)
            AND hospitalflow_workflow.eligible_staff(request_row, t, actor)
    );
END;
$$;

CREATE FUNCTION hospitalflow_coordination.read_nursing_review(h uuid, review_key uuid)
RETURNS TABLE(review_id uuid, request_id uuid, encounter_id uuid, nursing_task_id uuid, nursing_task_version integer,
    doctor_task_id uuid, doctor_task_status text, review_status text, response jsonb, follow_up jsonb)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid;
BEGIN
    SELECT n.staff_id INTO actor FROM hospitalflow_coordination.require_nursing_staff(h,
        ARRAY['encounter.read.assigned', 'clinical.coordination.history.read']) n;

    RETURN QUERY
    SELECT review.id, r.id, r.encounter_id, nursing.id, nursing.version, doctor.id, doctor.status::text,
        CASE WHEN escalation.resolved_at IS NULL THEN 'OPEN' ELSE 'RESOLVED' END,
        CASE WHEN effective.id IS NOT NULL THEN jsonb_build_object(
            'responseId', effective.id, 'ordinal', effective.ordinal, 'outcome', effective.outcome,
            'submittedAt', hospitalflow_appointments.utc_text(effective.created_at),
            'clarification', CASE WHEN clarification.response_id IS NOT NULL THEN jsonb_build_object(
                'answer', clarification.answer, 'recordedAt', hospitalflow_appointments.utc_text(clarification.created_at)) END,
            'acknowledgedAt', hospitalflow_appointments.utc_text(acknowledgment.created_at)
        ) END,
        CASE WHEN follow.id IS NOT NULL THEN jsonb_build_object(
            'taskId', follow.id, 'status', follow.status, 'version', follow.version
        ) END
    FROM hospitalflow_coordination.reviews review
    JOIN hospitalflow_workflow.service_requests r ON (r.hospital_id, r.id) = (review.hospital_id, review.request_id)
    JOIN hospitalflow_workflow.tasks nursing ON (nursing.hospital_id, nursing.id) = (review.hospital_id, review.nursing_task_id)
    JOIN hospitalflow_workflow.tasks doctor ON (doctor.hospital_id, doctor.id) = (review.hospital_id, review.doctor_task_id)
    JOIN hospitalflow_workflow.task_escalations escalation ON (escalation.hospital_id, escalation.id) = (review.hospital_id, review.escalation_id)
    LEFT JOIN LATERAL hospitalflow_coordination.latest(review.hospital_id, review.id) effective ON true
    LEFT JOIN hospitalflow_coordination.clarifications clarification
        ON (clarification.hospital_id, clarification.response_id) = (review.hospital_id, effective.id)
    LEFT JOIN hospitalflow_coordination.acknowledgments acknowledgment
        ON (acknowledgment.hospital_id, acknowledgment.response_id) = (review.hospital_id, effective.id)
    LEFT JOIN hospitalflow_coordination.follow_ups f
        ON (f.hospital_id, f.review_id, f.response_id) = (review.hospital_id, review.id, effective.id)
    LEFT JOIN hospitalflow_workflow.tasks follow ON (follow.hospital_id, follow.id) = (f.hospital_id, f.task_id)
    WHERE review.hospital_id = h AND review.id = review_key AND review.staff_id = actor
        AND hospitalflow_coordination.read_review(h, review.id)
        AND hospitalflow_workflow.eligible_staff(r, nursing, actor)
        AND EXISTS (
            SELECT 1 FROM hospitalflow_workflow.task_assignments a
            WHERE a.hospital_id = h AND a.task_id = nursing.id AND a.staff_id = actor
                AND a.status IN ('ACCEPTED', 'FINISHED')
        );
END;
$$;

ALTER FUNCTION hospitalflow_coordination.require_nursing_staff(uuid, text[]) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_coordination.own_nursing_staff(uuid) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_coordination.read_nursing_departments(uuid, timestamptz, uuid, integer) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_coordination.read_nursing_assignments(uuid, boolean, uuid, timestamptz, uuid, integer) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_coordination.read_assigned_patient_assistance(uuid, uuid) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_coordination.read_nursing_review(uuid, uuid) OWNER TO CURRENT_USER;

REVOKE ALL ON FUNCTION hospitalflow_coordination.require_nursing_staff(uuid, text[]),
    hospitalflow_coordination.own_nursing_staff(uuid),
    hospitalflow_coordination.read_nursing_departments(uuid, timestamptz, uuid, integer),
    hospitalflow_coordination.read_nursing_assignments(uuid, boolean, uuid, timestamptz, uuid, integer),
    hospitalflow_coordination.read_assigned_patient_assistance(uuid, uuid),
    hospitalflow_coordination.read_nursing_review(uuid, uuid)
FROM PUBLIC, hospitalflow_runtime, hospitalflow_identity_sync, hospitalflow_notification_worker, anon, authenticated;

GRANT EXECUTE ON FUNCTION hospitalflow_coordination.own_nursing_staff(uuid),
    hospitalflow_coordination.read_nursing_departments(uuid, timestamptz, uuid, integer),
    hospitalflow_coordination.read_nursing_assignments(uuid, boolean, uuid, timestamptz, uuid, integer),
    hospitalflow_coordination.read_assigned_patient_assistance(uuid, uuid),
    hospitalflow_coordination.read_nursing_review(uuid, uuid)
TO hospitalflow_runtime;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a
        WHERE p.oid IN (
            'hospitalflow_coordination.require_nursing_staff(uuid,text[])'::regprocedure,
            'hospitalflow_coordination.own_nursing_staff(uuid)'::regprocedure,
            'hospitalflow_coordination.read_nursing_departments(uuid,timestamptz,uuid,integer)'::regprocedure,
            'hospitalflow_coordination.read_nursing_assignments(uuid,boolean,uuid,timestamptz,uuid,integer)'::regprocedure,
            'hospitalflow_coordination.read_assigned_patient_assistance(uuid,uuid)'::regprocedure,
            'hospitalflow_coordination.read_nursing_review(uuid,uuid)'::regprocedure
        )
        AND a.grantee <> p.proowner
        AND (a.grantee <> 'hospitalflow_runtime'::regrole OR a.is_grantable OR NOT p.prosecdef)
    ) THEN
        RAISE EXCEPTION 'Unexpected default grants on Nursing contracts.' USING ERRCODE = '42501';
    END IF;
END;
$$;

COMMIT;
