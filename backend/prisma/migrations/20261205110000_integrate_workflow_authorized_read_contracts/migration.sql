BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

-- Private helpers share the existing scope evaluators with the runtime RLS policies.
CREATE FUNCTION hospitalflow_workflow.history_task_visible(h uuid, task_key uuid, purpose text)
RETURNS boolean LANGUAGE sql STABLE STRICT SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_workflow.read_task(h, task_key) AND CASE purpose
        WHEN 'verification' THEN EXISTS (
            SELECT 1 FROM hospitalflow_workflow.tasks t
            JOIN hospitalflow_workflow.service_requests r
              ON (r.hospital_id,r.id)=(t.hospital_id,t.request_id)
            WHERE t.hospital_id=h AND t.id=task_key
              AND hospitalflow_workflow.can_manage(r,'workflow.task.verify')
        )
        WHEN 'dependency' THEN true
        WHEN 'escalation' THEN
            hospitalflow_iam.has_hospital_permission(h,'workflow.task.escalate')
            OR hospitalflow_iam.has_hospital_permission(h,'workflow.task.escalation.resolve')
        ELSE false
    END;
$$;

CREATE FUNCTION hospitalflow_workflow.lock_history_task(h uuid, task_key uuid, purpose text)
RETURNS uuid LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE request_key uuid;
BEGIN
    -- Existing task visibility reads current assignment and Care relationships.
    -- Use a fresh statement snapshot after a wait on the parent lock.
    IF current_setting('transaction_isolation') <> 'read committed' THEN
        RAISE EXCEPTION 'Workflow history requires read committed isolation.' USING ERRCODE='40001';
    END IF;
    IF h IS NULL OR task_key IS NULL OR NOT EXISTS (
        SELECT 1 FROM hospitalflow_iam.own_active_hospital_memberships(h)
    ) THEN
        RAISE EXCEPTION 'Workflow read denied.' USING ERRCODE='42501';
    END IF;

    SELECT r.id INTO request_key
    FROM hospitalflow_workflow.tasks t
    JOIN hospitalflow_workflow.service_requests r
        ON (r.hospital_id,r.id)=(t.hospital_id,t.request_id)
    WHERE t.hospital_id=h AND t.id=task_key
      AND hospitalflow_workflow.history_task_visible(h,t.id,purpose)
    FOR SHARE OF r;

    IF request_key IS NULL OR NOT hospitalflow_workflow.history_task_visible(h,task_key,purpose) THEN
        RAISE EXCEPTION 'Workflow read denied.' USING ERRCODE='42501';
    END IF;
    RETURN request_key;
END;
$$;

CREATE FUNCTION hospitalflow_workflow.check_history_page(before_at timestamptz, before_id uuid, max_rows integer)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF max_rows IS NULL OR max_rows NOT BETWEEN 1 AND 101
        OR (before_at IS NULL) <> (before_id IS NULL)
        OR (before_at IS NOT NULL AND NOT isfinite(before_at)) THEN
        RAISE EXCEPTION 'Invalid Workflow history page.' USING ERRCODE='22023';
    END IF;
END;
$$;

CREATE FUNCTION hospitalflow_workflow.submitted_version(
    h uuid, request_key uuid, task_key uuid, verification_key uuid
)
RETURNS integer LANGUAGE sql STABLE STRICT SET search_path = pg_catalog, pg_temp AS $$
    -- The audit links SUBMIT and the pending transition by transaction and request.
    -- Return NULL if the existing evidence cannot identify a single task revision.
    SELECT CASE WHEN count(*)=1 THEN min((entered.details->>'version')::integer) END
    FROM hospitalflow_workflow.workflow_events submitted
    JOIN hospitalflow_workflow.workflow_events entered
      ON (entered.hospital_id,entered.request_id)=(submitted.hospital_id,submitted.request_id)
        AND entered.details->>'transaction'=submitted.details->>'transaction'
    WHERE submitted.hospital_id=h AND submitted.request_id=request_key
      AND submitted.resource_id=verification_key AND submitted.event_type='task_verifications.created'
      AND entered.resource_id=task_key AND entered.event_type='tasks.pending_verification';
$$;

REVOKE ALL ON FUNCTION
    hospitalflow_workflow.history_task_visible(uuid,uuid,text),
    hospitalflow_workflow.lock_history_task(uuid,uuid,text),
    hospitalflow_workflow.check_history_page(timestamptz,uuid,integer),
    hospitalflow_workflow.submitted_version(uuid,uuid,uuid,uuid)
    FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,hospitalflow_notification_worker,anon,authenticated;

CREATE FUNCTION hospitalflow_workflow.read_verifications(
    h uuid, task_key uuid, verification_key uuid, decision_status text,
    before_at timestamptz, before_id uuid, max_rows integer
)
RETURNS TABLE(verification_id uuid, task_id uuid, request_id uuid, status text,
    submitted_task_version integer, decided_by_membership_id uuid, created_at_utc text, decided_at_utc text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE target_task uuid := task_key;
        parent_request uuid;
BEGIN
    PERFORM hospitalflow_workflow.check_history_page(before_at,before_id,max_rows);
    IF (task_key IS NULL) = (verification_key IS NULL)
        OR decision_status NOT IN ('PENDING','APPROVED','REJECTED','VOIDED')
        OR (verification_key IS NOT NULL AND (decision_status IS NOT NULL OR before_id IS NOT NULL OR max_rows<>1)) THEN
        RAISE EXCEPTION 'Invalid Workflow verification selector.' USING ERRCODE='22023';
    END IF;
    IF verification_key IS NOT NULL THEN
        SELECT v.task_id INTO target_task FROM hospitalflow_workflow.task_verifications v
        WHERE v.hospital_id=h AND v.id=verification_key;
    END IF;
    parent_request := hospitalflow_workflow.lock_history_task(h,target_task,'verification');

    RETURN QUERY
    WITH page AS MATERIALIZED (
        SELECT v.id, v.task_id, v.status, v.decided_by_membership_id, v.created_at, v.decided_at
        FROM hospitalflow_workflow.task_verifications v
        WHERE v.hospital_id=h AND v.task_id=target_task
          AND (verification_key IS NULL OR v.id=verification_key)
          AND (decision_status IS NULL OR v.status=decision_status::hospitalflow_workflow.verification_status)
          AND (before_at IS NULL OR (v.created_at,v.id)<(before_at,before_id))
          AND hospitalflow_workflow.history_task_visible(h,target_task,'verification')
        ORDER BY v.created_at DESC,v.id DESC
        LIMIT max_rows
    )
    SELECT p.id, p.task_id, parent_request, p.status::text,
        hospitalflow_workflow.submitted_version(h,parent_request,p.task_id,p.id),
        p.decided_by_membership_id,
        to_char(p.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        to_char(p.decided_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
    FROM page p ORDER BY p.created_at DESC,p.id DESC;
END;
$$;

CREATE FUNCTION hospitalflow_workflow.read_dependencies(
    h uuid, task_key uuid, direction text, before_at timestamptz, before_id uuid, max_rows integer
)
RETURNS TABLE(request_id uuid, blocked_for_start boolean, blocked_for_finish boolean, edges jsonb)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE parent_request uuid;
BEGIN
    PERFORM hospitalflow_workflow.check_history_page(before_at,before_id,max_rows);
    IF direction IS NULL OR direction NOT IN ('prerequisites','dependents') THEN
        RAISE EXCEPTION 'Invalid Workflow dependency direction.' USING ERRCODE='22023';
    END IF;
    parent_request := hospitalflow_workflow.lock_history_task(h,task_key,'dependency');

    RETURN QUERY
    SELECT parent_request, hospitalflow_workflow.blocked(task_key,true),
        hospitalflow_workflow.blocked(task_key,false),
        COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'dependencyId',p.id,'taskId',p.task_id,'prerequisiteTaskId',p.predecessor_id,
                'kind',p.kind,'required',true,'prerequisiteStatus',p.prerequisite_status,
                'createdAt',to_char(p.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
            ) ORDER BY p.created_at DESC,p.id DESC)
            FROM (
                SELECT d.id,d.task_id,d.predecessor_id,d.kind,t.status AS prerequisite_status,d.created_at
                FROM hospitalflow_workflow.task_dependencies d
                JOIN hospitalflow_workflow.tasks t
                  ON (t.hospital_id,t.request_id,t.id)=(d.hospital_id,d.request_id,d.predecessor_id)
                WHERE d.hospital_id=h AND d.request_id=parent_request
                  AND (before_at IS NULL OR (d.created_at,d.id)<(before_at,before_id))
                  AND (CASE direction
                      WHEN 'prerequisites' THEN d.task_id=task_key AND hospitalflow_workflow.read_task(h,d.predecessor_id)
                      ELSE d.predecessor_id=task_key AND hospitalflow_workflow.read_task(h,d.task_id)
                  END)
                ORDER BY d.created_at DESC,d.id DESC
                LIMIT max_rows
            ) p
        ),'[]'::jsonb)
    WHERE hospitalflow_workflow.history_task_visible(h,task_key,'dependency');
END;
$$;

CREATE FUNCTION hospitalflow_workflow.read_escalations(
    h uuid, task_key uuid, escalation_key uuid, resolved boolean,
    before_at timestamptz, before_id uuid, max_rows integer
)
RETURNS TABLE(escalation_id uuid, task_id uuid, request_id uuid, status text, reason text,
    destination_department_id uuid, opened_by_membership_id uuid, resolved_by_membership_id uuid,
    created_at_utc text, resolved_at_utc text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE target_task uuid := task_key;
        parent_request uuid;
BEGIN
    PERFORM hospitalflow_workflow.check_history_page(before_at,before_id,max_rows);
    IF (task_key IS NULL) = (escalation_key IS NULL)
        OR (escalation_key IS NOT NULL AND (resolved IS NOT NULL OR before_id IS NOT NULL OR max_rows<>1)) THEN
        RAISE EXCEPTION 'Invalid Workflow escalation selector.' USING ERRCODE='22023';
    END IF;
    IF escalation_key IS NOT NULL THEN
        SELECT e.task_id INTO target_task FROM hospitalflow_workflow.task_escalations e
        WHERE e.hospital_id=h AND e.id=escalation_key;
    END IF;
    parent_request := hospitalflow_workflow.lock_history_task(h,target_task,'escalation');

    RETURN QUERY
    SELECT e.id,e.task_id,parent_request,
        CASE WHEN e.resolved_at IS NULL THEN 'OPEN' ELSE 'RESOLVED' END,
        e.reason::text,e.destination_department_id,e.opened_by_membership_id,e.resolved_by_membership_id,
        to_char(e.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        to_char(e.resolved_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
    FROM hospitalflow_workflow.task_escalations e
    WHERE e.hospital_id=h AND e.task_id=target_task
      AND (escalation_key IS NULL OR e.id=escalation_key)
      AND (resolved IS NULL OR (e.resolved_at IS NOT NULL)=resolved)
      AND (before_at IS NULL OR (e.created_at,e.id)<(before_at,before_id))
      AND hospitalflow_workflow.history_task_visible(h,target_task,'escalation')
    ORDER BY e.created_at DESC,e.id DESC
    LIMIT max_rows;
END;
$$;

-- The dedicated migration principal owns the qualified definers.
ALTER FUNCTION hospitalflow_workflow.read_verifications(uuid,uuid,uuid,text,timestamptz,uuid,integer) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_workflow.read_dependencies(uuid,uuid,text,timestamptz,uuid,integer) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_workflow.read_escalations(uuid,uuid,uuid,boolean,timestamptz,uuid,integer) OWNER TO CURRENT_USER;
REVOKE ALL ON FUNCTION
    hospitalflow_workflow.read_verifications(uuid,uuid,uuid,text,timestamptz,uuid,integer),
    hospitalflow_workflow.read_dependencies(uuid,uuid,text,timestamptz,uuid,integer),
    hospitalflow_workflow.read_escalations(uuid,uuid,uuid,boolean,timestamptz,uuid,integer)
    FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,hospitalflow_notification_worker,anon,authenticated;
GRANT EXECUTE ON FUNCTION
    hospitalflow_workflow.read_verifications(uuid,uuid,uuid,text,timestamptz,uuid,integer),
    hospitalflow_workflow.read_dependencies(uuid,uuid,text,timestamptz,uuid,integer),
    hospitalflow_workflow.read_escalations(uuid,uuid,uuid,boolean,timestamptz,uuid,integer)
    TO hospitalflow_runtime;

COMMIT;
