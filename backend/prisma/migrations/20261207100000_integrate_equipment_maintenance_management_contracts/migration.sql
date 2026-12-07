BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

CREATE FUNCTION hospitalflow_equipment.read_management_assets(
    h uuid, asset_key uuid, category_filter hospitalflow_equipment.category_code,
    department_filter uuid, only_available boolean, after_id uuid, max_rows integer
) RETURNS TABLE(data jsonb, sort_at text, sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_equipment.authorize(hospitalflow_care.current_staff(h) IS NOT NULL
        AND hospitalflow_iam.has_hospital_permission(h,'equipment.asset.read'));
    IF max_rows IS NULL OR max_rows NOT BETWEEN 1 AND 101 OR only_available IS NULL THEN
        RAISE EXCEPTION 'Invalid equipment page.' USING ERRCODE='22023';
    END IF;
    IF department_filter IS NOT NULL THEN
        PERFORM hospitalflow_equipment.authorize(hospitalflow_equipment.can_read(h,department_filter,'equipment.asset.read'));
    END IF;

    RETURN QUERY
    SELECT jsonb_build_object(
        'assetId',a.id,'assetCode',a.asset_code,'displayName',a.display_name,'categoryId',c.id,'category',c.code,
        'categoryActive',c.active,'lifecycle',a.lifecycle,'technicalCondition',a.condition,
        'operationalEnabled',a.operational_enabled,'eligible',flags.eligible,'reserved',flags.reserved,
        'available',flags.eligible AND NOT flags.reserved,'stewardDepartmentId',a.steward_department_id,
        'checklistRevisionId',hospitalflow_equipment.latest_revision(h,c.id),'version',a.version,
        'transportReference',e.reference,
        'capabilities',ARRAY(SELECT g.code::text FROM hospitalflow_equipment.asset_capabilities g
            WHERE g.hospital_id=h AND g.asset_id=a.id ORDER BY g.code),
        'location',CASE WHEN l.id IS NOT NULL THEN jsonb_build_object(
            'locationId',l.id,'buildingId',l.building_id,'floorId',l.floor_id,'departmentId',l.department_id,
            'wardId',l.ward_id,'roomId',l.room_id,'assignedAt',hospitalflow_appointments.utc_text(l.assigned_at))
        END
    ) || CASE WHEN asset_key IS NULL THEN '{}'::jsonb ELSE jsonb_build_object(
        'manufacturer',a.manufacturer,'model',a.model,'serialNumber',a.serial_number,
        'createdAt',hospitalflow_appointments.utc_text(a.created_at),'retiredAt',hospitalflow_appointments.utc_text(a.retired_at))
    END,'1970-01-01T00:00:00.000Z'::text,a.id
    FROM hospitalflow_equipment.assets a
    JOIN hospitalflow_equipment.categories c ON (c.hospital_id,c.id)=(a.hospital_id,a.category_id)
    LEFT JOIN hospitalflow_equipment.asset_locations l ON l.hospital_id=h AND l.asset_id=a.id AND l.ended_at IS NULL
    LEFT JOIN hospitalflow_transport.equipment_refs e ON (e.hospital_id,e.id)=(a.hospital_id,a.id)
    CROSS JOIN LATERAL (SELECT hospitalflow_equipment.eligible(a) AS eligible,
        hospitalflow_equipment.outstanding_reservation(h,a.id) AS reserved) flags
    WHERE a.hospital_id=h AND hospitalflow_equipment.can_read(h,a.steward_department_id,'equipment.asset.read')
        AND (asset_key IS NULL OR a.id=asset_key)
        AND (category_filter IS NULL OR c.code=category_filter)
        AND (department_filter IS NULL OR a.steward_department_id=department_filter)
        AND (NOT only_available OR (flags.eligible AND NOT flags.reserved))
        AND (after_id IS NULL OR a.id>after_id)
    ORDER BY a.id LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_equipment.read_management_reservations(
    h uuid, asset_key uuid, before_at timestamptz, before_id uuid, max_rows integer
) RETURNS TABLE(data jsonb, sort_at text, sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_workflow.check_history_page(before_at,before_id,max_rows);
    PERFORM hospitalflow_equipment.authorize(EXISTS (
        SELECT 1 FROM hospitalflow_equipment.assets a WHERE a.hospital_id=h AND a.id=asset_key
            AND hospitalflow_equipment.can_read(h,a.steward_department_id,'equipment.asset.read')
    ));

    RETURN QUERY
    SELECT jsonb_build_object('reservationId',r.id,'purpose',r.purpose,'phase',hospitalflow_equipment.reservation_phase(r),
        'reservedAt',hospitalflow_appointments.utc_text(r.reserved_at),'startsAt',hospitalflow_appointments.utc_text(r.planned_start),
        'endsAt',hospitalflow_appointments.utc_text(r.planned_end),'confirmedAt',hospitalflow_appointments.utc_text(r.confirmed_at),
        'startedAt',hospitalflow_appointments.utc_text(r.started_at),'releasedAt',hospitalflow_appointments.utc_text(r.released_at),
        'heldByCaller',r.released_at IS NULL AND r.purpose IN ('OPERATIONS','INSPECTION')
            AND r.reserved_by_staff_id=hospitalflow_care.current_staff(h)
    ),hospitalflow_appointments.utc_text(r.reserved_at),r.id
    FROM hospitalflow_equipment.reservations r
    WHERE r.hospital_id=h AND r.asset_id=asset_key
        AND (before_at IS NULL OR (r.reserved_at,r.id)<(before_at,before_id))
    ORDER BY r.reserved_at DESC,r.id DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_equipment.read_management_asset_history(
    h uuid, asset_key uuid, collection text, before_at timestamptz, before_id uuid, max_rows integer
) RETURNS TABLE(data jsonb, sort_at text, sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_workflow.check_history_page(before_at,before_id,max_rows);
    PERFORM hospitalflow_equipment.authorize(EXISTS (
        SELECT 1 FROM hospitalflow_equipment.assets a WHERE a.hospital_id=h AND a.id=asset_key
            AND hospitalflow_equipment.can_read(h,a.steward_department_id,'maintenance.history.read')
    ));

    CASE collection
    WHEN 'defect' THEN
        RETURN QUERY SELECT jsonb_build_object('kind','defect','defectId',d.id,'severity',d.severity,'description',d.description,
            'reportedAt',hospitalflow_appointments.utc_text(d.reported_at),'resolvedAt',hospitalflow_appointments.utc_text(d.resolved_at)
        ),hospitalflow_appointments.utc_text(d.reported_at),d.id
        FROM hospitalflow_equipment.defects d
        WHERE d.hospital_id=h AND d.asset_id=asset_key
            AND (before_at IS NULL OR (d.reported_at,d.id)<(before_at,before_id))
        ORDER BY d.reported_at DESC,d.id DESC LIMIT max_rows;
    WHEN 'inspection' THEN
        RETURN QUERY SELECT jsonb_build_object('kind','inspection','inspectionId',i.id,'reservationId',i.reservation_id,
            'revisionId',i.revision_id,'passed',i.passed,'inspectedAt',hospitalflow_appointments.utc_text(i.inspected_at),
            'items',COALESCE((
                SELECT jsonb_agg(jsonb_build_object('code',q.code,'label',q.label,'mandatory',q.mandatory,'outcome',v.outcome) ORDER BY q.code)
                FROM hospitalflow_equipment.inspection_results v
                JOIN hospitalflow_equipment.inspection_items q ON (q.hospital_id,q.revision_id,q.id)=(v.hospital_id,v.revision_id,v.item_id)
                WHERE v.hospital_id=h AND v.inspection_id=i.id
            ),'[]'::jsonb)
        ),hospitalflow_appointments.utc_text(i.inspected_at),i.id
        FROM hospitalflow_equipment.inspections i
        JOIN hospitalflow_equipment.reservations r ON (r.hospital_id,r.id)=(i.hospital_id,i.reservation_id)
        LEFT JOIN hospitalflow_equipment.maintenance_requests d ON (d.hospital_id,d.request_id)=(r.hospital_id,r.request_id)
        WHERE i.hospital_id=h AND i.asset_id=asset_key
            AND (r.purpose='INSPECTION' OR hospitalflow_equipment.can_read(h,d.department_id,'maintenance.history.read'))
            AND (before_at IS NULL OR (i.inspected_at,i.id)<(before_at,before_id))
        ORDER BY i.inspected_at DESC,i.id DESC LIMIT max_rows;
    WHEN 'event' THEN
        RETURN QUERY SELECT jsonb_build_object('kind','event','eventId',e.id,'eventType',e.event_type,'resourceId',e.resource_id,
            'occurredAt',hospitalflow_appointments.utc_text(e.created_at),'facts',jsonb_strip_nulls(jsonb_build_object(
                'reason',e.details->>'reason','reservationState',e.details->>'reservationState',
                'attentionRequired',e.details->'attentionRequired'))
        ),hospitalflow_appointments.utc_text(e.created_at),e.id
        FROM hospitalflow_workflow.workflow_events e
        WHERE e.hospital_id=h AND (
            (e.request_id IS NULL AND e.event_type LIKE 'equipment.%'
                AND (e.resource_id=asset_key OR e.details->>'assetId'=asset_key::text))
            OR (e.event_type LIKE 'maintenance.%' AND EXISTS (
                SELECT 1 FROM hospitalflow_equipment.maintenance_requests d
                WHERE (d.hospital_id,d.request_id)=(e.hospital_id,e.request_id) AND d.asset_id=asset_key
                    AND hospitalflow_equipment.can_read(h,d.department_id,'maintenance.history.read')
            ))
        ) AND (before_at IS NULL OR (e.created_at,e.id)<(before_at,before_id))
        ORDER BY e.created_at DESC,e.id DESC LIMIT max_rows;
    ELSE
        RAISE EXCEPTION 'Invalid equipment history collection.' USING ERRCODE='22023';
    END CASE;
END;
$$;

CREATE FUNCTION hospitalflow_equipment.read_management_work(
    h uuid, request_key uuid, asset_filter uuid, department_filter uuid,
    before_at timestamptz, before_id uuid, max_rows integer
) RETURNS TABLE(data jsonb, sort_at text, sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_workflow.check_history_page(before_at,before_id,max_rows);
    PERFORM hospitalflow_equipment.authorize(hospitalflow_care.current_staff(h) IS NOT NULL
        AND hospitalflow_iam.has_hospital_permission(h,'maintenance.history.read'));
    IF department_filter IS NOT NULL THEN
        PERFORM hospitalflow_equipment.authorize(hospitalflow_equipment.can_read(h,department_filter,'maintenance.history.read'));
    END IF;

    RETURN QUERY SELECT jsonb_build_object(
        'requestId',d.request_id,'assetId',d.asset_id,'taskId',d.task_id,'departmentId',d.department_id,
        'defectId',d.defect_id,'kind',d.kind,'taskStatus',t.status,'requestStatus',r.status,'priority',r.priority,
        'version',d.version,'attempt',d.attempt,'assignmentId',x.id,'assignmentStatus',x.status,
        'assignedToCaller',COALESCE(x.staff_id=hospitalflow_care.current_staff(h),false),
        'reservationId',y.id,'inspectionId',i.id,'submissionId',s.verification_id,
        'createdAt',hospitalflow_appointments.utc_text(d.created_at),'closedAt',hospitalflow_appointments.utc_text(d.closed_at)
    ),hospitalflow_appointments.utc_text(d.created_at),d.request_id
    FROM hospitalflow_equipment.maintenance_requests d
    JOIN hospitalflow_workflow.service_requests r ON (r.hospital_id,r.id)=(d.hospital_id,d.request_id)
    JOIN hospitalflow_workflow.tasks t ON (t.hospital_id,t.id)=(d.hospital_id,d.task_id)
    LEFT JOIN hospitalflow_workflow.task_assignments x ON x.hospital_id=h AND x.task_id=d.task_id AND x.ended_at IS NULL
    LEFT JOIN LATERAL (
        SELECT r0.id FROM hospitalflow_equipment.reservations r0
        WHERE r0.hospital_id=h AND r0.asset_id=d.asset_id AND r0.request_id=d.request_id
            AND r0.purpose='MAINTENANCE' AND r0.released_at IS NULL
        ORDER BY r0.started_at DESC NULLS LAST,r0.reserved_at DESC,r0.id LIMIT 1
    ) y ON true
    LEFT JOIN LATERAL (
        SELECT e.id FROM hospitalflow_equipment.inspections e WHERE e.hospital_id=h AND e.reservation_id=y.id
            ORDER BY e.asset_version DESC LIMIT 1
    ) i ON true
    LEFT JOIN hospitalflow_equipment.maintenance_submissions s ON s.hospital_id=h AND s.request_id=d.request_id AND s.attempt=d.attempt
    WHERE d.hospital_id=h AND hospitalflow_equipment.can_read(h,d.department_id,'maintenance.history.read')
        AND (request_key IS NULL OR d.request_id=request_key)
        AND (asset_filter IS NULL OR d.asset_id=asset_filter)
        AND (department_filter IS NULL OR d.department_id=department_filter)
        AND (before_at IS NULL OR (d.created_at,d.request_id)<(before_at,before_id))
    ORDER BY d.created_at DESC,d.request_id DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_equipment.read_management_work_history(
    h uuid, request_key uuid, collection text, before_at timestamptz, before_id uuid, max_rows integer
) RETURNS TABLE(data jsonb, sort_at text, sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_workflow.check_history_page(before_at,before_id,max_rows);
    PERFORM hospitalflow_equipment.authorize(EXISTS (
        SELECT 1 FROM hospitalflow_equipment.maintenance_requests d WHERE (d.hospital_id,d.request_id)=(h,request_key)
            AND hospitalflow_equipment.can_read(h,d.department_id,'maintenance.history.read')
    ));

    CASE collection
    WHEN 'work' THEN
        RETURN QUERY SELECT jsonb_build_object('kind','work','workId',w.id,'attempt',w.attempt,'description',w.description,
            'recordedAt',hospitalflow_appointments.utc_text(w.recorded_at)),hospitalflow_appointments.utc_text(w.recorded_at),w.id
        FROM hospitalflow_equipment.work_records w
        WHERE w.hospital_id=h AND w.request_id=request_key
            AND (before_at IS NULL OR (w.recorded_at,w.id)<(before_at,before_id))
        ORDER BY w.recorded_at DESC,w.id DESC LIMIT max_rows;
    WHEN 'verification' THEN
        RETURN QUERY SELECT jsonb_build_object('kind','verification','submissionId',s.verification_id,
            'attempt',s.attempt,'inspectionId',s.inspection_id,'status',v.status,'rejectionReason',s.rejection_reason,
            'submittedAt',hospitalflow_appointments.utc_text(s.created_at),'decidedAt',hospitalflow_appointments.utc_text(v.decided_at)
        ),hospitalflow_appointments.utc_text(s.created_at),s.verification_id
        FROM hospitalflow_equipment.maintenance_submissions s
        JOIN hospitalflow_workflow.task_verifications v ON (v.hospital_id,v.task_id,v.id)=(s.hospital_id,s.task_id,s.verification_id)
        WHERE s.hospital_id=h AND s.request_id=request_key
            AND (before_at IS NULL OR (s.created_at,s.verification_id)<(before_at,before_id))
        ORDER BY s.created_at DESC,s.verification_id DESC LIMIT max_rows;
    ELSE
        RAISE EXCEPTION 'Invalid maintenance history collection.' USING ERRCODE='22023';
    END CASE;
END;
$$;

CREATE FUNCTION hospitalflow_equipment.read_management_preventive(
    h uuid, asset_key uuid, schedule_key uuid, collection text,
    before_at timestamptz, before_id uuid, max_rows integer
) RETURNS TABLE(data jsonb, sort_at text, sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE current_schedule hospitalflow_equipment.preventive_schedules;
    current_department uuid;
BEGIN
    PERFORM hospitalflow_workflow.check_history_page(before_at,before_id,max_rows);
    IF collection IS NULL OR collection NOT IN ('current','revision','occurrence')
        OR (asset_key IS NULL)=(schedule_key IS NULL) OR (collection='current')<>(asset_key IS NOT NULL) THEN
        RAISE EXCEPTION 'Invalid preventive maintenance scope.' USING ERRCODE='22023';
    END IF;
    SELECT s.* INTO current_schedule
    FROM hospitalflow_equipment.preventive_schedules s
    WHERE s.hospital_id=h AND (s.id=schedule_key OR s.asset_id=asset_key);
    SELECT v.department_id INTO current_department FROM hospitalflow_equipment.schedule_revisions v
    WHERE v.hospital_id=h AND v.schedule_id=current_schedule.id AND v.revision=current_schedule.version;
    PERFORM hospitalflow_equipment.authorize(current_schedule.id IS NOT NULL
        AND hospitalflow_equipment.can_read(h,current_department,'maintenance.schedule.manage'));

    IF collection='occurrence' THEN
        RETURN QUERY SELECT jsonb_build_object('occurrenceId',o.id,'requestId',o.request_id,'revisionId',o.revision_id,
            'dueDate',to_char(o.due_date,'YYYY-MM-DD'),'createdAt',hospitalflow_appointments.utc_text(o.created_at)
        ),hospitalflow_appointments.utc_text(o.created_at),o.id
        FROM hospitalflow_equipment.preventive_occurrences o
        JOIN hospitalflow_equipment.schedule_revisions v ON (v.hospital_id,v.id)=(o.hospital_id,o.revision_id)
        WHERE o.hospital_id=h AND o.schedule_id=current_schedule.id
            AND hospitalflow_equipment.can_read(h,v.department_id,'maintenance.schedule.manage')
            AND (before_at IS NULL OR (o.created_at,o.id)<(before_at,before_id))
        ORDER BY o.created_at DESC,o.id DESC LIMIT max_rows;
    ELSE
        RETURN QUERY SELECT jsonb_build_object(
            'scheduleId',v.schedule_id,'revisionId',v.id,'assetId',v.asset_id,'departmentId',v.department_id,
            'version',v.revision,'active',v.active,'startDate',to_char(v.start_date,'YYYY-MM-DD'),
            'endDate',to_char(v.end_date,'YYYY-MM-DD'),'intervalDays',v.interval_days,'timeZone',v.time_zone,
            'revisedAt',hospitalflow_appointments.utc_text(v.revised_at)
        ),hospitalflow_appointments.utc_text(v.revised_at),v.id
        FROM hospitalflow_equipment.schedule_revisions v
        WHERE v.hospital_id=h AND v.schedule_id=current_schedule.id
            AND (collection='revision' OR v.revision=current_schedule.version)
            AND hospitalflow_equipment.can_read(h,v.department_id,'maintenance.schedule.manage')
            AND (before_at IS NULL OR (v.revised_at,v.id)<(before_at,before_id))
        ORDER BY v.revised_at DESC,v.id DESC LIMIT max_rows;
    END IF;
END;
$$;

CREATE FUNCTION hospitalflow_equipment.read_management_workers(
    h uuid, department_key uuid, after_id uuid, max_rows integer
) RETURNS TABLE(data jsonb, sort_at text, sort_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor_key uuid;
BEGIN
    IF max_rows IS NULL OR max_rows NOT BETWEEN 1 AND 101 OR department_key IS NULL THEN
        RAISE EXCEPTION 'Invalid maintenance worker page.' USING ERRCODE='22023';
    END IF;
    actor_key := hospitalflow_equipment.actor(h,department_key,ARRAY['HOSPITAL_ADMIN','DEPARTMENT_ADMIN'],'maintenance.task.assign');
    PERFORM hospitalflow_equipment.lock_department(h,department_key);

    RETURN QUERY SELECT jsonb_build_object('staffId',s.id,'staffCode',s.staff_code),'1970-01-01T00:00:00.000Z'::text,s.id
    FROM hospitalflow_care.staff s
    WHERE s.hospital_id=h AND s.id<>actor_key AND (after_id IS NULL OR s.id>after_id)
        AND hospitalflow_equipment.worker_eligible(h,s.id,department_key,'maintenance.task.execute')
    ORDER BY s.id LIMIT max_rows;
END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_equipment.record_inspection(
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
    -- A planned maintenance reservation retains its planner as historical evidence.
    -- Its accepted assignment is the authority for the technician using the active slot.
    PERFORM hospitalflow_equipment.authorize(by_staff=r.reserved_by_staff_id
        OR (r.purpose='MAINTENANCE' AND r.planned_start IS NOT NULL));
    result := hospitalflow_workflow.claim(h,'equipment_inspect',retry_key,jsonb_build_array(asset_key,reservation_key,revision_key,results,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_equipment.require_version(a.version,expected);
    PERFORM hospitalflow_equipment.require_state(a.lifecycle='ACTIVE' AND r.released_at IS NULL AND r.started_at IS NOT NULL AND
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

ALTER FUNCTION hospitalflow_equipment.read_management_assets(uuid,uuid,hospitalflow_equipment.category_code,uuid,boolean,uuid,integer) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_equipment.read_management_reservations(uuid,uuid,timestamptz,uuid,integer) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_equipment.read_management_asset_history(uuid,uuid,text,timestamptz,uuid,integer) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_equipment.read_management_work(uuid,uuid,uuid,uuid,timestamptz,uuid,integer) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_equipment.read_management_work_history(uuid,uuid,text,timestamptz,uuid,integer) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_equipment.read_management_preventive(uuid,uuid,uuid,text,timestamptz,uuid,integer) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_equipment.read_management_workers(uuid,uuid,uuid,integer) OWNER TO CURRENT_USER;

REVOKE ALL ON FUNCTION
    hospitalflow_equipment.read_management_assets(uuid,uuid,hospitalflow_equipment.category_code,uuid,boolean,uuid,integer),
    hospitalflow_equipment.read_management_reservations(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_equipment.read_management_asset_history(uuid,uuid,text,timestamptz,uuid,integer),
    hospitalflow_equipment.read_management_work(uuid,uuid,uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_equipment.read_management_work_history(uuid,uuid,text,timestamptz,uuid,integer),
    hospitalflow_equipment.read_management_preventive(uuid,uuid,uuid,text,timestamptz,uuid,integer),
    hospitalflow_equipment.read_management_workers(uuid,uuid,uuid,integer)
FROM PUBLIC,hospitalflow_identity_sync,hospitalflow_notification_worker,anon,authenticated;

GRANT EXECUTE ON FUNCTION
    hospitalflow_equipment.read_management_assets(uuid,uuid,hospitalflow_equipment.category_code,uuid,boolean,uuid,integer),
    hospitalflow_equipment.read_management_reservations(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_equipment.read_management_asset_history(uuid,uuid,text,timestamptz,uuid,integer),
    hospitalflow_equipment.read_management_work(uuid,uuid,uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_equipment.read_management_work_history(uuid,uuid,text,timestamptz,uuid,integer),
    hospitalflow_equipment.read_management_preventive(uuid,uuid,uuid,text,timestamptz,uuid,integer),
    hospitalflow_equipment.read_management_workers(uuid,uuid,uuid,integer)
TO hospitalflow_runtime;

COMMIT;
