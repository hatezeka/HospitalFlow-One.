BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

-- Revalidate the actual grant rows when a transaction uses a fixed MVCC snapshot.
CREATE OR REPLACE FUNCTION hospitalflow_iam.has_hospital_permission(target_hospital uuid, required_permission text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE authz record;
    fixed_snapshot boolean := current_setting('transaction_isolation') IN ('repeatable read','serializable');
BEGIN
    IF fixed_snapshot AND current_setting('transaction_read_only') = 'on' THEN
        RETURN false;
    END IF;

    SELECT p.id AS profile_id, m.id AS membership_id, a.role_id, rp.permission_id INTO authz
    FROM hospitalflow_iam.application_profiles p
    JOIN hospitalflow_iam.hospital_memberships m ON m.profile_id=p.id
    JOIN hospitalflow.hospitals h ON h.id=m.hospital_id
    JOIN hospitalflow_iam.membership_roles a ON a.membership_id=m.id
    JOIN hospitalflow_iam.roles r ON r.id=a.role_id AND r.scope=a.role_scope
    JOIN hospitalflow_iam.role_permissions rp ON rp.role_id=r.id
    JOIN hospitalflow_iam.permissions perm ON perm.id=rp.permission_id
    WHERE p.auth_user_id=hospitalflow_iam.auth_subject()
        AND p.status='ACTIVE' AND m.status='ACTIVE' AND h.status='ACTIVE'
        AND m.hospital_id=target_hospital AND a.revoked_at IS NULL
        AND r.scope='HOSPITAL' AND perm.code=required_permission
    ORDER BY a.role_id LIMIT 1;
    IF NOT FOUND THEN RETURN false; END IF;

    IF fixed_snapshot THEN
        PERFORM 1 FROM hospitalflow.hospitals h
        JOIN hospitalflow_iam.hospital_memberships m ON m.hospital_id=h.id AND m.id=authz.membership_id
        JOIN hospitalflow_iam.application_profiles p ON p.id=m.profile_id AND p.id=authz.profile_id
        JOIN hospitalflow_iam.membership_roles a ON a.membership_id=m.id AND a.role_id=authz.role_id
        JOIN hospitalflow_iam.role_permissions rp ON rp.role_id=a.role_id AND rp.permission_id=authz.permission_id
        WHERE h.id=target_hospital
        FOR SHARE OF h,m,p,a,rp;
        RETURN FOUND;
    END IF;
    RETURN true;
END;
$$;

-- Existing outbox identity is the handoff key. Publication and delivery are independent.
CREATE FUNCTION hospitalflow_communication.pending_event_handoffs(h uuid, max_rows integer)
RETURNS TABLE(event_id uuid, event_type text, schema_version integer, created_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_communication.worker(h);
    PERFORM hospitalflow_communication.require_state(max_rows BETWEEN 1 AND 100, 'Invalid handoff batch.');
    RETURN QUERY
        SELECT o.event_id, o.event_type::text, o.schema_version, o.created_at
        FROM hospitalflow_workflow.outbox o
        WHERE o.hospital_id=h AND NOT EXISTS (
            SELECT 1 FROM hospitalflow_communication.event_resolutions r
            WHERE r.hospital_id=h AND r.event_id=o.event_id
        )
        ORDER BY o.created_at, o.event_id LIMIT max_rows;
END;
$$;
REVOKE ALL ON FUNCTION hospitalflow_communication.pending_event_handoffs(uuid,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION hospitalflow_communication.pending_event_handoffs(uuid,integer) TO hospitalflow_notification_worker;

-- Nursing offers require a separate opt-in policy from existing operational offers.
CREATE FUNCTION hospitalflow_coordination.record_nursing_offer()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_workflow.service_requests%ROWTYPE;
BEGIN
    SELECT w.* INTO r FROM hospitalflow_workflow.tasks t
    JOIN hospitalflow_workflow.service_requests w ON w.hospital_id=t.hospital_id AND w.id=t.request_id
    JOIN hospitalflow_workflow.request_categories c ON c.id=w.category_id
    WHERE t.hospital_id=NEW.hospital_id AND t.id=NEW.task_id AND c.code='PATIENT_ASSISTANCE'
        AND NOT EXISTS (SELECT 1 FROM hospitalflow_coordination.reviews x
            WHERE x.hospital_id=t.hospital_id AND x.doctor_task_id=t.id);
    IF FOUND THEN
        PERFORM hospitalflow_coordination.event(r,NEW.id,'coordination.nursing.assigned');
    END IF;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION hospitalflow_coordination.record_nursing_offer() FROM PUBLIC;
CREATE TRIGGER coordination_nursing_offer AFTER INSERT ON hospitalflow_workflow.task_assignments
FOR EACH ROW WHEN (NEW.status='OFFERED') EXECUTE FUNCTION hospitalflow_coordination.record_nursing_offer();

INSERT INTO hospitalflow_communication.event_contracts(event_type,schema_version,source_domain,aggregate_kind,category,strategy,sensitive) VALUES
    ('coordination.nursing.assigned',1,'coordination','ASSIGNMENT','CLINICAL','WORKFLOW_ASSIGNEE',true),
    ('coordination.review.created',1,'coordination','REVIEW','CLINICAL','WORKFLOW_ASSIGNEE',true),
    ('coordination.response.submitted',1,'coordination','RESPONSE','CLINICAL','WORKFLOW_ASSIGNEE',true),
    ('coordination.response.amended',1,'coordination','RESPONSE','CLINICAL','WORKFLOW_ASSIGNEE',true);

CREATE FUNCTION hospitalflow_communication.coordination_task(h uuid, request_key uuid, resource_key uuid, event_name text)
RETURNS TABLE(task_id uuid,staff_id uuid,assignment_id uuid)
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT t.id,a.staff_id,a.id FROM hospitalflow_workflow.task_assignments a
    JOIN hospitalflow_workflow.tasks t ON t.hospital_id=a.hospital_id AND t.id=a.task_id
    JOIN hospitalflow_workflow.service_requests w ON w.hospital_id=t.hospital_id AND w.id=t.request_id
    JOIN hospitalflow_workflow.request_categories c ON c.id=w.category_id
    WHERE event_name='coordination.nursing.assigned' AND a.hospital_id=h AND a.id=resource_key
        AND t.request_id=request_key AND c.code='PATIENT_ASSISTANCE'
        AND NOT EXISTS (SELECT 1 FROM hospitalflow_coordination.reviews x WHERE x.hospital_id=h AND x.doctor_task_id=t.id)
    UNION ALL
    SELECT c.doctor_task_id,NULL::uuid,NULL::uuid FROM hospitalflow_coordination.reviews c
    WHERE event_name='coordination.review.created' AND c.hospital_id=h AND c.request_id=request_key AND c.id=resource_key
    UNION ALL
    SELECT c.nursing_task_id,c.staff_id,NULL::uuid FROM hospitalflow_coordination.responses v
    JOIN hospitalflow_coordination.reviews c ON c.hospital_id=v.hospital_id AND c.id=v.review_id
    WHERE event_name IN ('coordination.response.submitted','coordination.response.amended')
        AND v.hospital_id=h AND c.request_id=request_key AND v.id=resource_key
        AND ((event_name='coordination.response.submitted')=(v.ordinal=1));
$$;
REVOKE ALL ON FUNCTION hospitalflow_communication.coordination_task(uuid,uuid,uuid,text) FROM PUBLIC;

CREATE FUNCTION hospitalflow_communication.coordination_target_allowed(n hospitalflow_communication.notifications,
    r hospitalflow_workflow.service_requests,t hospitalflow_communication.recipient_target,event_name text)
RETURNS boolean LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE assignment hospitalflow_workflow.task_assignments%ROWTYPE;
    task_row hospitalflow_workflow.tasks%ROWTYPE;
    response_event boolean := event_name IN ('coordination.response.submitted','coordination.response.amended');
    permission_code text;
    role_codes text[];
BEGIN
    PERFORM 1 FROM hospitalflow_workflow.service_requests w
    WHERE w.hospital_id=r.hospital_id AND w.id=r.id AND w.status='OPEN' FOR SHARE;
    IF NOT FOUND THEN RETURN false; END IF;

    IF response_event AND NOT EXISTS (
        SELECT 1 FROM hospitalflow_coordination.responses v
        WHERE v.hospital_id=r.hospital_id AND v.id=n.resource_id AND
            v.id=(hospitalflow_coordination.latest(v.hospital_id,v.review_id)).id
    ) THEN
        RETURN false;
    END IF;

    SELECT a.* INTO assignment FROM hospitalflow_communication.coordination_task(r.hospital_id,r.id,n.resource_id,event_name) k
    JOIN hospitalflow_workflow.task_assignments a ON a.hospital_id=r.hospital_id AND a.task_id=k.task_id
        AND (k.staff_id IS NULL OR a.staff_id=k.staff_id) AND (k.assignment_id IS NULL OR a.id=k.assignment_id)
    JOIN hospitalflow_care.staff s ON s.hospital_id=a.hospital_id AND s.id=a.staff_id AND s.status='ACTIVE'
    WHERE a.id=t.context_id AND s.membership_id=t.membership_id AND a.ended_at IS NULL
        AND (a.status='ACCEPTED' OR (NOT response_event AND a.status='OFFERED'))
    FOR SHARE OF a,s;
    IF assignment.id IS NULL THEN RETURN false; END IF;

    SELECT * INTO STRICT task_row FROM hospitalflow_workflow.tasks x
    WHERE x.hospital_id=r.hospital_id AND x.request_id=r.id AND x.id=assignment.task_id FOR SHARE;
    IF event_name='coordination.review.created' THEN
        permission_code := 'doctor.review.accept';
        role_codes := ARRAY['DOCTOR'];
    ELSE
        permission_code := CASE WHEN response_event THEN 'nursing.response.acknowledge' ELSE 'workflow.task.execute' END;
        role_codes := ARRAY['NURSE','HEAD_NURSE'];
    END IF;

    RETURN hospitalflow_workflow.eligible_staff(r,task_row,assignment.staff_id)
        AND hospitalflow_communication.care_basis(r.hospital_id,r.patient_id,r.encounter_id,t.membership_id,permission_code) IS NOT NULL
        AND hospitalflow_communication.member_grant(r.hospital_id,t.membership_id,'notification.inbox.read',role_codes);
END;
$$;
REVOKE ALL ON FUNCTION hospitalflow_communication.coordination_target_allowed(
    hospitalflow_communication.notifications,hospitalflow_workflow.service_requests,hospitalflow_communication.recipient_target,text) FROM PUBLIC;


CREATE OR REPLACE FUNCTION hospitalflow_communication.event_shape(e hospitalflow_workflow.workflow_events,o hospitalflow_workflow.outbox,
    c hospitalflow_communication.event_contracts)
RETURNS boolean LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF e.hospital_id<>o.hospital_id OR e.event_type<>o.event_type
        OR hospitalflow_communication.uuid_value(o.payload->>'resourceId') IS DISTINCT FROM e.resource_id
        OR hospitalflow_communication.uuid_value(o.payload->>'requestId') IS DISTINCT FROM e.request_id THEN RETURN false; END IF;
    CASE c.strategy
        WHEN 'WORKFLOW_ASSIGNEE' THEN
            IF c.source_domain = 'coordination' THEN
                RETURN EXISTS (SELECT 1 FROM hospitalflow_communication.coordination_task(
                    e.hospital_id, e.request_id, e.resource_id, c.event_type));
            END IF;
            RETURN EXISTS (SELECT 1 FROM hospitalflow_workflow.task_assignments a
                JOIN hospitalflow_workflow.tasks t ON t.hospital_id=a.hospital_id AND t.id=a.task_id
                JOIN hospitalflow_workflow.service_requests w ON w.hospital_id=t.hospital_id AND w.id=t.request_id
                WHERE a.hospital_id=e.hospital_id AND a.id=e.resource_id AND t.request_id=e.request_id AND w.patient_id IS NULL);
        WHEN 'LINKED_PATIENT' THEN
            RETURN e.resource_id=e.request_id AND EXISTS (SELECT 1 FROM hospitalflow_workflow.service_requests w
                JOIN hospitalflow_workflow.request_categories x ON x.id=w.category_id
                WHERE w.hospital_id=e.hospital_id AND w.id=e.request_id AND x.code='PATIENT_ASSISTANCE' AND w.patient_id IS NOT NULL);
        WHEN 'CARE_TEAM' THEN
            RETURN e.resource_id=e.request_id AND EXISTS (SELECT 1 FROM hospitalflow_nutrition.requests r
                WHERE r.hospital_id=e.hospital_id AND r.id=e.request_id);
        WHEN 'LAB_RELEASE' THEN
            RETURN EXISTS (SELECT 1 FROM hospitalflow_laboratory.result_releases s
                JOIN hospitalflow_laboratory.results r ON r.hospital_id=s.hospital_id AND r.id=s.result_id
                WHERE s.hospital_id=e.hospital_id AND s.id=e.resource_id AND r.order_id=e.request_id
                    AND hospitalflow_communication.uuid_value(e.details->>'versionId')=s.version_id
                    AND (NOT c.human_important OR s.important));
        WHEN 'RADIOLOGY_RELEASE' THEN
            RETURN EXISTS (SELECT 1 FROM hospitalflow_radiology.report_releases s
                JOIN hospitalflow_radiology.reports r ON r.hospital_id=s.hospital_id AND r.id=s.report_id
                WHERE s.hospital_id=e.hospital_id AND s.id=e.resource_id AND r.request_id=e.request_id
                    AND hospitalflow_communication.uuid_value(o.payload->>'versionId')=s.version_id
                    AND (NOT c.human_important OR s.important));
        WHEN 'EMERGENCY_RECEIVER' THEN
            RETURN e.request_id IS NULL AND EXISTS (SELECT 1 FROM hospitalflow_emergency.messages m
                WHERE m.sender_hospital_id=e.hospital_id AND m.id=e.resource_id AND m.incoming_id IS NOT NULL AND m.audience='RECEIVING');
        ELSE
            RETURN false;
    END CASE;
END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_communication.candidate_targets(n hospitalflow_communication.notifications,
    strategy hospitalflow_communication.recipient_kind)
RETURNS SETOF hospitalflow_communication.recipient_target LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE c hospitalflow_communication.event_contracts%ROWTYPE;
BEGIN
    SELECT * INTO c FROM hospitalflow_communication.event_contracts WHERE id = n.contract_id;
    CASE strategy
        WHEN 'WORKFLOW_ASSIGNEE' THEN
            IF c.source_domain = 'coordination' THEN
                RETURN QUERY SELECT a.hospital_id, s.membership_id, a.id, NULL::uuid
                    FROM hospitalflow_communication.coordination_task(n.source_hospital_id,n.request_id,n.resource_id,c.event_type) k
                    JOIN hospitalflow_workflow.task_assignments a ON a.hospital_id=n.source_hospital_id AND a.task_id=k.task_id
                        AND (k.staff_id IS NULL OR a.staff_id=k.staff_id)
                        AND (k.assignment_id IS NULL OR a.id=k.assignment_id)
                    JOIN hospitalflow_care.staff s ON s.hospital_id=a.hospital_id AND s.id=a.staff_id
                    WHERE a.ended_at IS NULL AND a.status IN ('OFFERED','ACCEPTED');
            ELSE
                RETURN QUERY SELECT a.hospital_id,s.membership_id,a.id,NULL::uuid FROM hospitalflow_workflow.task_assignments a
                    JOIN hospitalflow_care.staff s ON s.hospital_id=a.hospital_id AND s.id=a.staff_id
                    WHERE a.hospital_id=n.source_hospital_id AND a.id=n.resource_id;
            END IF;
        WHEN 'LINKED_PATIENT' THEN
            RETURN QUERY SELECT r.hospital_id,r.originator_membership_id,l.id,NULL::uuid FROM hospitalflow_workflow.service_requests r
                JOIN hospitalflow_iam.hospital_memberships m ON m.hospital_id=r.hospital_id AND m.id=r.originator_membership_id
                JOIN hospitalflow_care.patient_account_links l ON l.hospital_id=r.hospital_id AND l.patient_id=r.patient_id
                    AND l.profile_id=m.profile_id AND l.ended_at IS NULL
                WHERE r.hospital_id=n.source_hospital_id AND r.id=n.request_id;
        WHEN 'CARE_TEAM','LAB_RELEASE','RADIOLOGY_RELEASE' THEN
            RETURN QUERY SELECT w.hospital_id,s.membership_id,a.id,NULL::uuid FROM hospitalflow_workflow.service_requests w
                JOIN hospitalflow_care.care_team_assignments a ON a.hospital_id=w.hospital_id AND a.encounter_id=w.encounter_id AND a.ended_at IS NULL
                JOIN hospitalflow_care.staff s ON s.hospital_id=a.hospital_id AND s.id=a.staff_id
                WHERE w.hospital_id=n.source_hospital_id AND w.id=n.request_id;
        WHEN 'EMERGENCY_RECEIVER' THEN
            RETURN QUERY SELECT i.hospital_id,s.membership_id,b.id,i.id FROM hospitalflow_emergency.messages m
                JOIN hospitalflow_emergency.incoming_cases i ON i.id=m.incoming_id AND i.sender_hospital_id=m.mission_hospital_id
                JOIN hospitalflow_emergency.team_assignments a ON a.hospital_id=i.hospital_id AND a.incoming_id=i.id AND a.released_at IS NULL
                JOIN hospitalflow_emergency.assigned_members b ON b.hospital_id=a.hospital_id AND b.assignment_id=a.id AND b.released_at IS NULL
                JOIN hospitalflow_care.staff s ON s.hospital_id=b.hospital_id AND s.id=b.staff_id
                WHERE m.sender_hospital_id=n.source_hospital_id AND m.id=n.resource_id AND m.audience='RECEIVING';
        ELSE
            RETURN;
    END CASE;
END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_communication.target_allowed(n hospitalflow_communication.notifications,
    strategy hospitalflow_communication.recipient_kind,t hospitalflow_communication.recipient_target)
RETURNS boolean LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_workflow.service_requests%ROWTYPE;
    task_row hospitalflow_workflow.tasks%ROWTYPE;
    staff_key uuid;
    c hospitalflow_communication.event_contracts%ROWTYPE;
BEGIN
    IF strategy='EMERGENCY_RECEIVER' THEN
        RETURN n.request_id IS NULL AND hospitalflow_communication.emergency_allowed(n,t)
            AND hospitalflow_communication.member_grant(t.hospital_id,t.membership_id,'notification.inbox.read');
    END IF;
    IF t.hospital_id<>n.source_hospital_id OR n.request_id IS NULL THEN RETURN false; END IF;
    SELECT * INTO r FROM hospitalflow_workflow.service_requests w WHERE w.hospital_id=n.source_hospital_id AND w.id=n.request_id;
    IF r.id IS NULL THEN RETURN false; END IF;
    IF strategy IN ('CARE_TEAM','LAB_RELEASE','RADIOLOGY_RELEASE') THEN
        RETURN hospitalflow_communication.care_target(t.hospital_id,r.patient_id,r.encounter_id,
            t.membership_id,t.context_id,hospitalflow_communication.care_permission(strategy))
            AND hospitalflow_communication.member_grant(t.hospital_id,t.membership_id,'notification.inbox.read');
    ELSIF strategy='LINKED_PATIENT' THEN
        IF r.originator_membership_id<>t.membership_id THEN RETURN false; END IF;
        PERFORM 1 FROM hospitalflow_care.encounters e
        JOIN hospitalflow_care.patients p ON p.hospital_id=e.hospital_id AND p.id=e.patient_id
        JOIN hospitalflow_care.patient_account_links l ON l.hospital_id=p.hospital_id AND l.patient_id=p.id AND l.ended_at IS NULL
        JOIN hospitalflow_iam.hospital_memberships m ON m.hospital_id=l.hospital_id AND m.profile_id=l.profile_id
        WHERE e.hospital_id=t.hospital_id AND e.id=r.encounter_id AND e.patient_id=r.patient_id AND e.status IN ('REGISTERED','ACTIVE')
            AND p.status='ACTIVE' AND p.identity_status='VERIFIED' AND m.id=t.membership_id AND l.id=t.context_id
        FOR SHARE OF e,p,l,m;
        RETURN FOUND AND hospitalflow_communication.member_grant(t.hospital_id,t.membership_id,'notification.inbox.read',ARRAY['PATIENT']);
    ELSIF strategy='WORKFLOW_ASSIGNEE' THEN
        IF r.patient_id IS NOT NULL THEN
            SELECT * INTO c FROM hospitalflow_communication.event_contracts WHERE id=n.contract_id;
            RETURN c.source_domain='coordination' AND hospitalflow_communication.coordination_target_allowed(n,r,t,c.event_type);
        END IF;
        IF t.context_id<>n.resource_id THEN RETURN false; END IF;
        PERFORM 1 FROM hospitalflow_workflow.service_requests w WHERE w.hospital_id=r.hospital_id AND w.id=r.id AND w.status='OPEN' FOR SHARE;
        IF NOT FOUND THEN RETURN false; END IF;
        SELECT a.staff_id INTO staff_key FROM hospitalflow_workflow.task_assignments a
        JOIN hospitalflow_workflow.tasks x ON x.hospital_id=a.hospital_id AND x.id=a.task_id
        JOIN hospitalflow_care.staff s ON s.hospital_id=a.hospital_id AND s.id=a.staff_id AND s.status='ACTIVE'
        WHERE a.hospital_id=t.hospital_id AND a.id=t.context_id AND a.ended_at IS NULL AND a.status IN ('OFFERED','ACCEPTED')
            AND x.request_id=r.id AND s.membership_id=t.membership_id FOR SHARE OF a,x,s;
        IF staff_key IS NULL THEN RETURN false; END IF;
        PERFORM a.role_id FROM hospitalflow_iam.membership_roles a WHERE a.membership_id=t.membership_id AND a.revoked_at IS NULL
            ORDER BY a.role_id FOR SHARE;
        PERFORM a.id FROM hospitalflow_care.staff_department_assignments a WHERE a.hospital_id=t.hospital_id AND a.staff_id=staff_key
            AND a.ended_at IS NULL ORDER BY a.id FOR SHARE;
        SELECT x.* INTO STRICT task_row FROM hospitalflow_workflow.tasks x JOIN hospitalflow_workflow.task_assignments a
            ON a.hospital_id=x.hospital_id AND a.task_id=x.id WHERE a.id=t.context_id;
        RETURN hospitalflow_workflow.eligible_staff(r,task_row,staff_key)
            AND hospitalflow_communication.member_grant(t.hospital_id,t.membership_id,'notification.inbox.read');
    END IF;
    RETURN false;
END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_communication.publish_policy(h uuid,policy_key uuid,template_key uuid,enabled_value boolean,
    priority_value hospitalflow_communication.notice_priority,mandatory_value boolean,deadline_seconds integer,escalate boolean,
    routes hospitalflow_communication.notice_channel[],max_attempts_value integer,retry_seconds_value integer,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_communication.member(h,'notification.policy.manage');
    p hospitalflow_communication.policies%ROWTYPE;
    c hospitalflow_communication.event_contracts%ROWTYPE;
    result uuid;
BEGIN
    SELECT * INTO p FROM hospitalflow_communication.policies s WHERE s.hospital_id=h AND s.id=policy_key FOR UPDATE;
    PERFORM hospitalflow_communication.authorize(p.id IS NOT NULL);
    result := hospitalflow_workflow.claim(h,'com_policy_publish',retry_key,jsonb_build_array(policy_key,template_key,enabled_value,
        priority_value,mandatory_value,deadline_seconds,escalate,routes,max_attempts_value,retry_seconds_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_communication.require_version(p.version,expected);
    SELECT * INTO STRICT c FROM hospitalflow_communication.event_contracts s WHERE s.id=p.contract_id;
    PERFORM hospitalflow_communication.require_state(cardinality(routes) BETWEEN 1 AND 5 AND 'IN_APP'=ANY(routes)
        AND (SELECT count(DISTINCT route) FROM unnest(routes) u(route))=cardinality(routes)
        AND ((c.strategy<>'EMERGENCY_RECEIVER' AND c.source_domain<>'coordination')
             OR routes=ARRAY['IN_APP']::hospitalflow_communication.notice_channel[])
        AND (priority_value<>'CRITICAL' OR c.human_important)
        AND (NOT escalate OR c.strategy IN ('CARE_TEAM','LAB_RELEASE','RADIOLOGY_RELEASE')),
        'Channels, priority and escalation must follow the reviewed event contract.');
    PERFORM hospitalflow_communication.authorize(EXISTS (
        SELECT 1 FROM hospitalflow_communication.message_templates m WHERE m.hospital_id=h AND m.id=template_key
    ));
    INSERT INTO hospitalflow_communication.policy_revisions(hospital_id,policy_id,contract_id,template_id,revision,
        enabled,priority,mandatory,ack_seconds,escalate_to_care_lead,max_attempts,retry_seconds,configured_by_membership_id)
    VALUES(h,p.id,p.contract_id,template_key,p.version+1,enabled_value,priority_value,mandatory_value,deadline_seconds,escalate,
        max_attempts_value,retry_seconds_value,actor) RETURNING id INTO result;
    INSERT INTO hospitalflow_communication.policy_channels(hospital_id,revision_id,channel)
    SELECT h,result,route FROM unnest(routes) u(route);
    UPDATE hospitalflow_communication.policies SET version=version+1 WHERE id=p.id;
    PERFORM hospitalflow_communication.audit(h,NULL,result,'policy.published',jsonb_build_object('policyId',p.id,'revision',p.version+1));
    RETURN hospitalflow_workflow.retain_result(h,'com_policy_publish',retry_key,result);
END;
$$;

COMMIT;
