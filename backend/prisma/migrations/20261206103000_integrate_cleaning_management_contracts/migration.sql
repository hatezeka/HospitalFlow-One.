BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

CREATE FUNCTION hospitalflow_cleaning.create_encounter_request(
    h uuid, encounter_key uuid, source_value hospitalflow_cleaning.request_source, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE category_key uuid;
    location_key uuid;
BEGIN
    CASE source_value
        WHEN 'PATIENT' THEN
            PERFORM hospitalflow_cleaning.lock_member(h, ARRAY['PATIENT'], 'cleaning.request.create.self');
        WHEN 'ASSISTED' THEN
            PERFORM hospitalflow_cleaning.lock_member(h, ARRAY['NURSE','HEAD_NURSE'], 'cleaning.request.create.assisted');
        ELSE
            PERFORM hospitalflow_cleaning.authorize(false);
    END CASE;

    SELECT place.id, category.id INTO location_key, category_key
    FROM hospitalflow_care.encounters e
    JOIN hospitalflow_care.encounter_locations el ON el.hospital_id=h AND el.encounter_id=e.id AND el.ended_at IS NULL
    JOIN hospitalflow_cleaning.locations place ON place.hospital_id=h AND place.room_id=el.room_id
        AND place.department_id=el.department_id AND place.kind='ROOM'
    JOIN hospitalflow_cleaning.categories category ON category.hospital_id=h AND category.code='ROOM_CLEANING'
    WHERE e.hospital_id=h AND e.id=encounter_key AND e.status='ACTIVE' AND (
        (source_value='PATIENT' AND hospitalflow_workflow.linked_patient(h,e.patient_id))
        OR (source_value='ASSISTED' AND hospitalflow_care.can_care(h,e.id,'encounter.read.assigned'))
    );
    PERFORM hospitalflow_cleaning.authorize(location_key IS NOT NULL);
    -- The native command locks and rechecks the encounter, verified link, room, and staff before replay or creation.
    RETURN hospitalflow_cleaning.create_request(h,category_key,location_key,source_value,encounter_key,retry_key);
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.management_task_reader(h uuid, task_key uuid, perspective text)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE detail hospitalflow_cleaning.request_details := hospitalflow_cleaning.detail_for_task(h,task_key);
    actor uuid;
    assignment_key uuid;
BEGIN
    CASE perspective
        WHEN 'worker' THEN
            actor := hospitalflow_cleaning.staff_actor(h, detail.department_id, ARRAY['CLEANER'], 'cleaning.task.read.assigned');
            SELECT a.id INTO assignment_key FROM hospitalflow_workflow.task_assignments a
            WHERE a.hospital_id=h AND a.task_id=task_key AND a.staff_id=actor AND a.ended_at IS NULL
            FOR SHARE;
            PERFORM hospitalflow_cleaning.authorize(assignment_key IS NOT NULL);
        WHEN 'supervisor' THEN
            PERFORM hospitalflow_cleaning.staff_actor(h,detail.department_id,ARRAY['CLEANING_SUPERVISOR'],'cleaning.task.read.department');
        ELSE
            RAISE EXCEPTION 'Invalid Cleaning task perspective.' USING ERRCODE='22023';
    END CASE;
    RETURN assignment_key;
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.management_schedule_department(h uuid, schedule_key uuid)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE department_key uuid;
BEGIN
    SELECT loc.department_id INTO department_key FROM hospitalflow_cleaning.schedules s
    JOIN hospitalflow_cleaning.locations loc ON loc.hospital_id=h AND loc.id=s.location_id
    WHERE s.hospital_id=h AND s.id=schedule_key;
    PERFORM hospitalflow_cleaning.authorize(department_key IS NOT NULL);
    PERFORM hospitalflow_cleaning.staff_actor(h,department_key,ARRAY['CLEANING_SUPERVISOR'],'cleaning.schedule.manage');
    RETURN department_key;
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.read_management_requests(
    h uuid, perspective text, request_key uuid, status_filter hospitalflow_workflow.request_status,
    before_at timestamptz, before_id uuid, max_rows integer
) RETURNS TABLE(data jsonb, sort_at text, sort_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE member_key uuid;
    actor uuid;
BEGIN
    PERFORM hospitalflow_workflow.check_history_page(before_at,before_id,max_rows);
    CASE perspective
        WHEN 'patient' THEN
            member_key := hospitalflow_cleaning.lock_member(h,ARRAY['PATIENT'],'cleaning.request.read.self');
        WHEN 'originator' THEN
            actor := hospitalflow_cleaning.staff_actor(h,NULL,
                ARRAY['NURSE','HEAD_NURSE','CLEANER','CLEANING_SUPERVISOR'],'cleaning.request.read.self');
            member_key := hospitalflow_workflow.member(h);
        ELSE
            RAISE EXCEPTION 'Invalid Cleaning request perspective.' USING ERRCODE='22023';
    END CASE;
    RETURN QUERY SELECT jsonb_build_object(
        'requestId',r.id,'status',r.status,'taskStatus',t.status,'priority',r.priority,
        'category',c.code,'locationCode',loc.code,'createdAt',hospitalflow_ambulance.utc_text(r.created_at)
    ),hospitalflow_ambulance.utc_text(r.created_at),r.id
    FROM hospitalflow_cleaning.request_details d
    JOIN hospitalflow_workflow.service_requests r ON r.hospital_id=h AND r.id=d.request_id
    JOIN hospitalflow_workflow.tasks t ON t.hospital_id=h AND t.id=d.task_id
    JOIN hospitalflow_cleaning.categories c ON c.hospital_id=h AND c.id=d.category_id
    JOIN hospitalflow_cleaning.locations loc ON loc.hospital_id=h AND loc.id=d.location_id
    LEFT JOIN hospitalflow_care.encounter_locations el ON el.hospital_id=h AND el.id=d.encounter_location_id
    LEFT JOIN hospitalflow_care.encounters e ON e.hospital_id=h AND e.id=el.encounter_id
    WHERE d.hospital_id=h AND (request_key IS NULL OR r.id=request_key)
        AND (status_filter IS NULL OR r.status=status_filter)
        AND ((perspective='patient' AND d.source IN ('PATIENT','ASSISTED')
              AND hospitalflow_workflow.linked_patient(h,e.patient_id))
          OR (perspective='originator' AND r.originator_membership_id=member_key
              AND d.source IN ('ASSISTED','OPERATIONAL')
              AND hospitalflow_appointments.in_department(h,actor,d.department_id)
              AND (d.source='OPERATIONAL' OR hospitalflow_care.can_care(h,e.id,'encounter.read.assigned'))))
        AND (before_at IS NULL OR (r.created_at,r.id)<(before_at,before_id))
    ORDER BY r.created_at DESC,r.id DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.read_management_staff(h uuid, department_key uuid, after_id uuid, max_rows integer)
RETURNS TABLE(data jsonb, sort_at text, sort_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE own_staff uuid;
BEGIN
    IF max_rows IS NULL OR max_rows NOT BETWEEN 1 AND 101 THEN
        RAISE EXCEPTION 'Invalid Cleaning page limit.' USING ERRCODE='22023';
    END IF;
    IF department_key IS NULL THEN
        own_staff := hospitalflow_cleaning.staff_actor(h,NULL,ARRAY['CLEANER'],'cleaning.task.read.assigned');
    ELSE
        PERFORM hospitalflow_cleaning.staff_actor(h,department_key,ARRAY['CLEANING_SUPERVISOR'],'cleaning.task.assign');
    END IF;
    RETURN QUERY
    SELECT jsonb_build_object('staffId',s.id,'staffCode',s.staff_code,'departmentId',d.id,'departmentName',d.name),
        '1970-01-01T00:00:00.000Z'::text,CASE WHEN department_key IS NULL THEN d.id ELSE s.id END
    FROM hospitalflow_care.staff s
    JOIN hospitalflow_org.departments d ON d.hospital_id=h
    WHERE s.hospital_id=h AND hospitalflow_appointments.in_department(h,s.id,d.id) AND (
        (department_key IS NULL AND s.id=own_staff AND (after_id IS NULL OR d.id>after_id))
        OR (department_key IS NOT NULL AND d.id=department_key AND (after_id IS NULL OR s.id>after_id)
            AND hospitalflow_coordination.has_staff_permission(h,s.id,'CLEANER','cleaning.task.execute'))
    )
    ORDER BY 3 LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.read_management_catalog(
    h uuid, department_key uuid, catalog_kind text, after_id uuid, max_rows integer
) RETURNS TABLE(data jsonb, sort_at text, sort_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF max_rows IS NULL OR max_rows NOT BETWEEN 1 AND 101 OR catalog_kind IS NULL OR catalog_kind NOT IN ('locations','categories') THEN
        RAISE EXCEPTION 'Invalid Cleaning catalog page.' USING ERRCODE='22023';
    END IF;
    PERFORM hospitalflow_cleaning.authorize(department_key IS NOT NULL);
    PERFORM hospitalflow_cleaning.staff_actor(h,department_key,
        ARRAY['NURSE','HEAD_NURSE','CLEANER','CLEANING_SUPERVISOR'],'cleaning.request.create.operational');

    RETURN QUERY
    WITH places AS (
        SELECT loc.id,loc.code,loc.kind,r.id AS room_id,r.code AS room_code
        FROM hospitalflow_cleaning.locations loc
        JOIN hospitalflow_org.rooms r ON r.hospital_id=h AND r.id=loc.room_id AND r.status='ACTIVE'
        JOIN hospitalflow_org.floors f ON f.hospital_id=h AND f.id=r.floor_id AND f.status='ACTIVE'
        JOIN hospitalflow_org.buildings b ON b.hospital_id=h AND b.id=f.building_id AND b.status='ACTIVE'
        JOIN hospitalflow_org.room_assignments a ON a.hospital_id=h AND a.room_id=r.id AND a.department_id=loc.department_id
        LEFT JOIN hospitalflow_org.wards w ON w.hospital_id=h AND w.department_id=loc.department_id AND w.id=a.ward_id
        WHERE loc.hospital_id=h AND loc.department_id=department_key AND (a.ward_id IS NULL OR w.status='ACTIVE')
    )
    SELECT jsonb_build_object('locationId',p.id,'code',p.code,'kind',p.kind,'roomId',p.room_id,'roomCode',p.room_code),
        '1970-01-01T00:00:00.000Z'::text,p.id
    FROM places p WHERE catalog_kind='locations' AND (after_id IS NULL OR p.id>after_id)
    UNION ALL
    SELECT jsonb_build_object('categoryId',c.id,'code',c.code,'name',c.name,'kind',c.location_kind),
        '1970-01-01T00:00:00.000Z'::text,c.id
    FROM hospitalflow_cleaning.categories c
    JOIN hospitalflow_cleaning.checklist_templates t ON t.hospital_id=h AND t.category_id=c.id AND t.version>0
    WHERE catalog_kind='categories' AND c.hospital_id=h AND c.active AND (after_id IS NULL OR c.id>after_id)
        AND EXISTS (SELECT 1 FROM places p WHERE p.kind=c.location_kind)
    ORDER BY 3 LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.read_management_tasks(
    h uuid, perspective text, department_key uuid, task_key uuid, status_filter hospitalflow_workflow.task_status,
    before_at timestamptz, before_id uuid, max_rows integer
) RETURNS TABLE(data jsonb, sort_at text, sort_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid;
    assignment_key uuid;
BEGIN
    PERFORM hospitalflow_workflow.check_history_page(before_at,before_id,max_rows);
    IF (department_key IS NULL)=(task_key IS NULL) THEN
        RAISE EXCEPTION 'A Cleaning department or task is required.' USING ERRCODE='22023';
    END IF;
    IF task_key IS NOT NULL THEN
        assignment_key := hospitalflow_cleaning.management_task_reader(h,task_key,perspective);
    ELSE
        CASE perspective
            WHEN 'worker' THEN
                actor := hospitalflow_cleaning.staff_actor(h,department_key,ARRAY['CLEANER'],'cleaning.task.read.assigned');
            WHEN 'supervisor' THEN
                PERFORM hospitalflow_cleaning.staff_actor(h,department_key,ARRAY['CLEANING_SUPERVISOR'],'cleaning.task.read.department');
            WHEN 'inspection' THEN
                PERFORM hospitalflow_cleaning.staff_actor(h,department_key,ARRAY['CLEANING_SUPERVISOR'],'cleaning.task.read.department');
                PERFORM hospitalflow_cleaning.lock_member(h,ARRAY['CLEANING_SUPERVISOR'],'cleaning.task.verify');
            ELSE
                RAISE EXCEPTION 'Invalid Cleaning task perspective.' USING ERRCODE='22023';
        END CASE;
    END IF;

    RETURN QUERY SELECT jsonb_build_object(
        'requestId',r.id,'requestStatus',r.status,'requestVersion',r.version,
        'taskId',t.id,'taskStatus',t.status,'taskVersion',t.version,'priority',t.priority,
        'departmentId',d.department_id,'category',c.code,'locationCode',loc.code,'roomId',room.id,'roomCode',room.code,
        'assignmentId',a.id,'attemptId',attempt.id,'pendingVerificationId',pending.id,
        'createdAt',hospitalflow_ambulance.utc_text(d.created_at)
    ),hospitalflow_ambulance.utc_text(d.created_at),t.id
    FROM hospitalflow_cleaning.request_details d
    JOIN hospitalflow_workflow.service_requests r ON r.hospital_id=h AND r.id=d.request_id
    JOIN hospitalflow_workflow.tasks t ON t.hospital_id=h AND t.id=d.task_id
    JOIN hospitalflow_cleaning.categories c ON c.hospital_id=h AND c.id=d.category_id
    JOIN hospitalflow_cleaning.locations loc ON loc.hospital_id=h AND loc.id=d.location_id
    JOIN hospitalflow_org.rooms room ON room.hospital_id=h AND room.id=d.room_id
    LEFT JOIN hospitalflow_workflow.task_assignments a ON a.hospital_id=h AND a.task_id=t.id AND a.ended_at IS NULL
    LEFT JOIN LATERAL (
        SELECT e.id FROM hospitalflow_cleaning.execution_attempts e
        WHERE e.hospital_id=h AND e.task_id=t.id AND (perspective<>'worker' OR e.assignment_id=a.id)
        ORDER BY e.attempt_number DESC LIMIT 1
    ) attempt ON true
    LEFT JOIN LATERAL (
        SELECT v.id FROM hospitalflow_workflow.task_verifications v
        JOIN hospitalflow_cleaning.submissions s ON s.hospital_id=h AND s.verification_id=v.id
        WHERE v.hospital_id=h AND v.task_id=t.id AND v.status='PENDING'
    ) pending ON true
    WHERE d.hospital_id=h
        AND (task_key IS NULL OR t.id=task_key)
        AND (department_key IS NULL OR d.department_id=department_key)
        AND (perspective<>'worker' OR a.id=assignment_key OR a.staff_id=actor)
        AND (perspective<>'inspection' OR (t.status='PENDING_VERIFICATION' AND pending.id IS NOT NULL))
        AND (status_filter IS NULL OR t.status=status_filter)
        AND (before_at IS NULL OR (d.created_at,t.id)<(before_at,before_id))
    ORDER BY d.created_at DESC,t.id DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.read_management_checklist(h uuid, task_key uuid, perspective text, attempt_key uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE assignment_key uuid := hospitalflow_cleaning.management_task_reader(h,task_key,perspective);
    detail hospitalflow_cleaning.request_details := hospitalflow_cleaning.detail_for_task(h,task_key);
    selected_attempt uuid;
    output jsonb;
BEGIN
    SELECT e.id INTO selected_attempt FROM hospitalflow_cleaning.execution_attempts e
    WHERE e.hospital_id=h AND e.task_id=task_key AND (assignment_key IS NULL OR e.assignment_id=assignment_key)
        AND (attempt_key IS NULL OR e.id=attempt_key)
    ORDER BY e.attempt_number DESC LIMIT 1;
    PERFORM hospitalflow_cleaning.authorize(attempt_key IS NULL OR selected_attempt IS NOT NULL);

    SELECT jsonb_build_object('taskId',task_key,'revisionId',rev.id,'revision',rev.revision,
        'attemptId',selected_attempt,'items',jsonb_agg(jsonb_build_object(
            'itemId',i.id,'code',i.code,'label',i.label,'position',i.position,'mandatory',i.mandatory,
            'outcome',r.outcome,'recordedAt',hospitalflow_ambulance.utc_text(r.recorded_at)
        ) ORDER BY i.position))
    INTO output
    FROM hospitalflow_cleaning.checklist_revisions rev
    JOIN hospitalflow_cleaning.checklist_items i ON i.hospital_id=h AND i.revision_id=rev.id
    LEFT JOIN hospitalflow_cleaning.item_results r ON r.hospital_id=h AND r.revision_id=rev.id
        AND r.item_id=i.id AND r.attempt_id=selected_attempt
    WHERE rev.hospital_id=h AND rev.id=detail.revision_id GROUP BY rev.id;
    RETURN output;
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.read_management_attempts(
    h uuid, task_key uuid, perspective text, before_at timestamptz, before_id uuid, max_rows integer
) RETURNS TABLE(data jsonb, sort_at text, sort_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE assignment_key uuid := hospitalflow_cleaning.management_task_reader(h,task_key,perspective);
BEGIN
    PERFORM hospitalflow_workflow.check_history_page(before_at,before_id,max_rows);
    RETURN QUERY SELECT jsonb_build_object(
        'attemptId',e.id,'attemptNumber',e.attempt_number,'assignmentId',e.assignment_id,
        'revisionId',e.revision_id,'openedAt',hospitalflow_ambulance.utc_text(e.opened_at),
        'correctsVerificationId',e.corrects_verification_id,'verificationId',v.id,'inspectionStatus',v.status,
        'submittedAt',hospitalflow_ambulance.utc_text(s.submitted_at),'decidedAt',hospitalflow_ambulance.utc_text(v.decided_at),
        'rejectionReason',r.reason
    ),hospitalflow_ambulance.utc_text(e.opened_at),e.id
    FROM hospitalflow_cleaning.execution_attempts e
    LEFT JOIN hospitalflow_cleaning.submissions s ON s.hospital_id=h AND s.attempt_id=e.id
    LEFT JOIN hospitalflow_workflow.task_verifications v ON v.hospital_id=h AND v.id=s.verification_id
    LEFT JOIN hospitalflow_cleaning.verification_rejections r ON r.hospital_id=h AND r.verification_id=v.id
    WHERE e.hospital_id=h AND e.task_id=task_key AND (assignment_key IS NULL OR e.assignment_id=assignment_key)
        AND (before_at IS NULL OR (e.opened_at,e.id)<(before_at,before_id))
    ORDER BY e.opened_at DESC,e.id DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.read_management_assignments(
    h uuid, task_key uuid, perspective text, before_at timestamptz, before_id uuid, max_rows integer
) RETURNS TABLE(data jsonb, sort_at text, sort_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE assignment_key uuid := hospitalflow_cleaning.management_task_reader(h,task_key,perspective);
BEGIN
    PERFORM hospitalflow_workflow.check_history_page(before_at,before_id,max_rows);
    RETURN QUERY SELECT jsonb_build_object(
        'assignmentId',a.id,'staffId',a.staff_id,'status',a.status,
        'createdAt',hospitalflow_ambulance.utc_text(a.created_at),'endedAt',hospitalflow_ambulance.utc_text(a.ended_at)
    ),hospitalflow_ambulance.utc_text(a.created_at),a.id
    FROM hospitalflow_workflow.task_assignments a
    WHERE a.hospital_id=h AND a.task_id=task_key AND (assignment_key IS NULL OR a.id=assignment_key)
        AND (before_at IS NULL OR (a.created_at,a.id)<(before_at,before_id))
    ORDER BY a.created_at DESC,a.id DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.read_management_history(
    h uuid, request_key uuid, before_at timestamptz, before_id uuid, max_rows integer
) RETURNS TABLE(data jsonb, sort_at text, sort_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE department_key uuid;
BEGIN
    PERFORM hospitalflow_workflow.check_history_page(before_at,before_id,max_rows);
    SELECT d.department_id INTO department_key FROM hospitalflow_cleaning.request_details d
    WHERE d.hospital_id=h AND d.request_id=request_key;
    PERFORM hospitalflow_cleaning.authorize(department_key IS NOT NULL);
    PERFORM hospitalflow_cleaning.staff_actor(h,department_key,ARRAY['CLEANING_SUPERVISOR'],'cleaning.audit.read');
    RETURN QUERY SELECT jsonb_build_object(
        'eventId',e.id,'eventType',e.event_type,'resourceId',e.resource_id,
        'occurredAt',hospitalflow_ambulance.utc_text(e.created_at)
    ),hospitalflow_ambulance.utc_text(e.created_at),e.id
    FROM hospitalflow_workflow.workflow_events e
    WHERE e.hospital_id=h AND e.request_id=request_key
        AND (before_at IS NULL OR (e.created_at,e.id)<(before_at,before_id))
    ORDER BY e.created_at DESC,e.id DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.read_management_schedules(
    h uuid, department_key uuid, schedule_key uuid, include_history boolean,
    before_at timestamptz, before_id uuid, max_rows integer
) RETURNS TABLE(data jsonb, sort_at text, sort_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE authorized_department uuid;
BEGIN
    PERFORM hospitalflow_workflow.check_history_page(before_at,before_id,max_rows);
    IF (department_key IS NULL)=(schedule_key IS NULL) OR include_history IS NULL
        OR (include_history AND schedule_key IS NULL) THEN
        RAISE EXCEPTION 'Invalid Cleaning schedule scope.' USING ERRCODE='22023';
    END IF;
    IF schedule_key IS NULL THEN
        PERFORM hospitalflow_cleaning.staff_actor(h,department_key,ARRAY['CLEANING_SUPERVISOR'],'cleaning.schedule.manage');
        authorized_department := department_key;
    ELSE
        authorized_department := hospitalflow_cleaning.management_schedule_department(h,schedule_key);
    END IF;

    RETURN QUERY SELECT jsonb_build_object(
        'scheduleId',s.id,'revisionId',r.id,'version',r.revision,'active',r.active,'departmentId',loc.department_id,
        'locationId',s.location_id,'categoryId',s.category_id,'effectiveFrom',to_char(r.effective_from,'YYYY-MM-DD'),
        'effectiveTo',to_char(r.effective_to,'YYYY-MM-DD'),'localTime',r.local_time::text,
        'weekday',r.weekday,'timeZone',r.time_zone,'createdAt',hospitalflow_ambulance.utc_text(r.created_at)
    ),hospitalflow_ambulance.utc_text(r.created_at),r.id
    FROM hospitalflow_cleaning.schedules s
    JOIN hospitalflow_cleaning.locations loc ON loc.hospital_id=h AND loc.id=s.location_id
    JOIN hospitalflow_cleaning.schedule_revisions r ON r.hospital_id=h AND r.schedule_id=s.id
        AND (include_history OR r.revision=s.version)
    WHERE s.hospital_id=h AND loc.department_id=authorized_department AND (schedule_key IS NULL OR s.id=schedule_key)
        AND (before_at IS NULL OR (r.created_at,r.id)<(before_at,before_id))
    ORDER BY r.created_at DESC,r.id DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.read_management_occurrences(
    h uuid, schedule_key uuid, before_at timestamptz, before_id uuid, max_rows integer
) RETURNS TABLE(data jsonb, sort_at text, sort_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_workflow.check_history_page(before_at,before_id,max_rows);
    PERFORM hospitalflow_cleaning.management_schedule_department(h,schedule_key);
    RETURN QUERY SELECT jsonb_build_object(
        'occurrenceId',o.id,'requestId',o.request_id,'scheduleVersion',o.schedule_revision,
        'localDate',to_char(o.local_date,'YYYY-MM-DD'),'dueAt',hospitalflow_ambulance.utc_text(o.due_at)
    ),hospitalflow_ambulance.utc_text(o.due_at),o.id
    FROM hospitalflow_cleaning.schedule_occurrences o WHERE o.hospital_id=h AND o.schedule_id=schedule_key
        AND (before_at IS NULL OR (o.due_at,o.id)<(before_at,before_id))
    ORDER BY o.due_at DESC,o.id DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_cleaning.read_management_checklist_catalog(
    h uuid, template_key uuid, before_at timestamptz, before_id uuid, max_rows integer
) RETURNS TABLE(data jsonb, sort_at text, sort_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_workflow.check_history_page(before_at,before_id,max_rows);
    PERFORM hospitalflow_cleaning.staff_actor(h,NULL,ARRAY['HOSPITAL_ADMIN'],'cleaning.checklist.manage');
    IF template_key IS NULL THEN
        RETURN QUERY SELECT jsonb_build_object(
            'categoryId',c.id,'category',c.code,'templateId',t.id,'code',t.code,'name',t.name,'version',COALESCE(t.version,0)
        ),hospitalflow_ambulance.utc_text(c.created_at),c.id
        FROM hospitalflow_cleaning.categories c
        LEFT JOIN hospitalflow_cleaning.checklist_templates t ON t.hospital_id=h AND t.category_id=c.id
        WHERE c.hospital_id=h AND (before_at IS NULL OR (c.created_at,c.id)<(before_at,before_id))
        ORDER BY c.created_at DESC,c.id DESC LIMIT max_rows;
    ELSE
        PERFORM hospitalflow_cleaning.authorize(EXISTS(
            SELECT 1 FROM hospitalflow_cleaning.checklist_templates t WHERE t.hospital_id=h AND t.id=template_key
        ));
        RETURN QUERY SELECT jsonb_build_object(
            'revisionId',r.id,'version',r.revision,'publishedAt',hospitalflow_ambulance.utc_text(r.published_at),'items',(
                SELECT jsonb_agg(jsonb_build_object('itemId',i.id,'code',i.code,'label',i.label,
                    'position',i.position,'mandatory',i.mandatory) ORDER BY i.position)
                FROM hospitalflow_cleaning.checklist_items i WHERE i.hospital_id=h AND i.revision_id=r.id
            )
        ),hospitalflow_ambulance.utc_text(r.published_at),r.id
        FROM hospitalflow_cleaning.checklist_revisions r WHERE r.hospital_id=h AND r.template_id=template_key
            AND (before_at IS NULL OR (r.published_at,r.id)<(before_at,before_id))
        ORDER BY r.published_at DESC,r.id DESC LIMIT max_rows;
    END IF;
END;
$$;

ALTER FUNCTION hospitalflow_cleaning.management_task_reader(uuid,uuid,text) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_cleaning.management_schedule_department(uuid,uuid) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_cleaning.create_encounter_request(uuid,uuid,hospitalflow_cleaning.request_source,uuid) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_cleaning.read_management_requests(uuid,text,uuid,hospitalflow_workflow.request_status,timestamptz,uuid,integer) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_cleaning.read_management_staff(uuid,uuid,uuid,integer) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_cleaning.read_management_catalog(uuid,uuid,text,uuid,integer) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_cleaning.read_management_tasks(uuid,text,uuid,uuid,hospitalflow_workflow.task_status,timestamptz,uuid,integer) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_cleaning.read_management_checklist(uuid,uuid,text,uuid) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_cleaning.read_management_attempts(uuid,uuid,text,timestamptz,uuid,integer) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_cleaning.read_management_assignments(uuid,uuid,text,timestamptz,uuid,integer) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_cleaning.read_management_history(uuid,uuid,timestamptz,uuid,integer) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_cleaning.read_management_schedules(uuid,uuid,uuid,boolean,timestamptz,uuid,integer) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_cleaning.read_management_occurrences(uuid,uuid,timestamptz,uuid,integer) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_cleaning.read_management_checklist_catalog(uuid,uuid,timestamptz,uuid,integer) OWNER TO CURRENT_USER;

REVOKE ALL ON FUNCTION
    hospitalflow_cleaning.management_task_reader(uuid,uuid,text),
    hospitalflow_cleaning.management_schedule_department(uuid,uuid),
    hospitalflow_cleaning.create_encounter_request(uuid,uuid,hospitalflow_cleaning.request_source,uuid),
    hospitalflow_cleaning.read_management_requests(uuid,text,uuid,hospitalflow_workflow.request_status,timestamptz,uuid,integer),
    hospitalflow_cleaning.read_management_staff(uuid,uuid,uuid,integer),
    hospitalflow_cleaning.read_management_catalog(uuid,uuid,text,uuid,integer),
    hospitalflow_cleaning.read_management_tasks(uuid,text,uuid,uuid,hospitalflow_workflow.task_status,timestamptz,uuid,integer),
    hospitalflow_cleaning.read_management_checklist(uuid,uuid,text,uuid),
    hospitalflow_cleaning.read_management_attempts(uuid,uuid,text,timestamptz,uuid,integer),
    hospitalflow_cleaning.read_management_assignments(uuid,uuid,text,timestamptz,uuid,integer),
    hospitalflow_cleaning.read_management_history(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_cleaning.read_management_schedules(uuid,uuid,uuid,boolean,timestamptz,uuid,integer),
    hospitalflow_cleaning.read_management_occurrences(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_cleaning.read_management_checklist_catalog(uuid,uuid,timestamptz,uuid,integer)
FROM PUBLIC, hospitalflow_runtime, hospitalflow_identity_sync, hospitalflow_notification_worker, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    hospitalflow_cleaning.create_encounter_request(uuid,uuid,hospitalflow_cleaning.request_source,uuid),
    hospitalflow_cleaning.read_management_requests(uuid,text,uuid,hospitalflow_workflow.request_status,timestamptz,uuid,integer),
    hospitalflow_cleaning.read_management_staff(uuid,uuid,uuid,integer),
    hospitalflow_cleaning.read_management_catalog(uuid,uuid,text,uuid,integer),
    hospitalflow_cleaning.read_management_tasks(uuid,text,uuid,uuid,hospitalflow_workflow.task_status,timestamptz,uuid,integer),
    hospitalflow_cleaning.read_management_checklist(uuid,uuid,text,uuid),
    hospitalflow_cleaning.read_management_attempts(uuid,uuid,text,timestamptz,uuid,integer),
    hospitalflow_cleaning.read_management_assignments(uuid,uuid,text,timestamptz,uuid,integer),
    hospitalflow_cleaning.read_management_history(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_cleaning.read_management_schedules(uuid,uuid,uuid,boolean,timestamptz,uuid,integer),
    hospitalflow_cleaning.read_management_occurrences(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_cleaning.read_management_checklist_catalog(uuid,uuid,timestamptz,uuid,integer)
TO hospitalflow_runtime;

COMMIT;
