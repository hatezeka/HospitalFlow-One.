BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

CREATE FUNCTION hospitalflow_radiology.require_api_page(after_at timestamptz,after_id uuid,max_rows integer)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_radiology.require_state(max_rows BETWEEN 1 AND 101
        AND (after_at IS NULL)=(after_id IS NULL),'Invalid Radiology page boundary.');
END;
$$;

CREATE FUNCTION hospitalflow_radiology.read_api_catalog(h uuid,dept uuid,after_at timestamptz,after_id uuid,max_rows integer)
RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_radiology.authorize(hospitalflow_care.current_staff(h) IS NOT NULL
        AND hospitalflow_iam.has_hospital_permission(h,'radiology.catalog.read'));
    PERFORM hospitalflow_radiology.require_api_page(after_at,after_id,max_rows);
    RETURN QUERY SELECT jsonb_build_object(
        'typeId',t.id,'code',t.code,'version',t.version,'revisionId',v.id,'revision',v.revision,'label',v.label,
        'modality',v.modality,'durationSeconds',v.duration_seconds,'requiresStudy',v.requires_study
    ),hospitalflow_appointments.utc_text(t.created_at),t.id
    FROM hospitalflow_radiology.examination_types t
    JOIN hospitalflow_org.departments d ON (d.hospital_id,d.id)=(t.hospital_id,t.department_id) AND d.status='ACTIVE'
    JOIN LATERAL (
        SELECT x.* FROM hospitalflow_radiology.exam_revisions x
        WHERE x.hospital_id=t.hospital_id AND x.type_id=t.id ORDER BY x.revision DESC LIMIT 1
    ) v ON true
    WHERE t.hospital_id=h AND t.department_id=dept AND t.active
        AND (after_at IS NULL OR (t.created_at,t.id)<(after_at,after_id))
    ORDER BY t.created_at DESC,t.id DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_radiology.read_api_revision(h uuid,revision_key uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE result jsonb;
BEGIN
    PERFORM hospitalflow_radiology.authorize(hospitalflow_care.current_staff(h) IS NOT NULL
        AND hospitalflow_iam.has_hospital_permission(h,'radiology.catalog.read'));
    SELECT jsonb_build_object(
        'revisionId',v.id,'typeId',v.type_id,'departmentId',t.department_id,'code',t.code,
        'revision',v.revision,'label',v.label,'modality',v.modality,'durationSeconds',v.duration_seconds,
        'equipmentCategory',v.equipment_category,'equipmentCapability',v.equipment_capability,
        'specializationId',v.clinical_specialization_id,'requiresStudy',v.requires_study,
        'publishedAt',hospitalflow_appointments.utc_text(v.published_at),
        'requirements',COALESCE((SELECT jsonb_agg(jsonb_build_object(
            'requirementId',p.requirement_id,'code',p.code,'label',p.label,'required',p.required,'validityMinutes',p.validity_minutes
        ) ORDER BY p.code) FROM hospitalflow_radiology.read_requirements(h,v.id) p),'[]'::jsonb)
    ) INTO result
    FROM hospitalflow_radiology.exam_revisions v
    JOIN hospitalflow_radiology.examination_types t ON (t.hospital_id,t.id)=(v.hospital_id,v.type_id)
    WHERE v.hospital_id=h AND v.id=revision_key;
    PERFORM hospitalflow_radiology.authorize(result IS NOT NULL);
    RETURN result;
END;
$$;

CREATE FUNCTION hospitalflow_radiology.read_api_orders(h uuid,order_key uuid,dept uuid,encounter_key uuid,
    after_at timestamptz,after_id uuid,max_rows integer)
RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_radiology.require_api_page(after_at,after_id,max_rows);
    IF order_key IS NOT NULL THEN
        PERFORM hospitalflow_radiology.read_request_context(h,order_key,'radiology.request.read');
    ELSE
        PERFORM hospitalflow_radiology.authorize(hospitalflow_care.current_staff(h) IS NOT NULL
            AND hospitalflow_iam.has_hospital_permission(h,'radiology.request.read'));
    END IF;
    RETURN QUERY SELECT jsonb_build_object(
        'orderId',o.id,'patientId',o.patient_id,'encounterId',o.encounter_id,'sourceDepartmentId',o.source_department_id,
        'departmentId',o.department_id,'requesterStaffId',o.ordered_by_staff_id,'version',o.version,
        'orderedAt',hospitalflow_appointments.utc_text(o.ordered_at),'status',w.status,'priority',w.priority,
        'totalItems',n.total,'resolvedItems',n.resolved
    ),hospitalflow_appointments.utc_text(o.ordered_at),o.id
    FROM hospitalflow_radiology.requests o
    JOIN hospitalflow_workflow.service_requests w ON (w.hospital_id,w.id)=(o.hospital_id,o.id)
    CROSS JOIN LATERAL (
        SELECT count(*) AS total,count(*) FILTER (WHERE t.status IN ('COMPLETED','CANCELLED')) AS resolved
        FROM hospitalflow_workflow.tasks t WHERE t.hospital_id=o.hospital_id AND t.request_id=o.id
    ) n
    WHERE o.hospital_id=h AND (order_key IS NULL OR o.id=order_key)
        AND (dept IS NULL OR o.department_id=dept) AND (encounter_key IS NULL OR o.encounter_id=encounter_key)
        AND (after_at IS NULL OR (o.ordered_at,o.id)<(after_at,after_id))
        AND (hospitalflow_radiology.care_can_read(o,'radiology.request.read')
            OR hospitalflow_radiology.radiology_permission(h,hospitalflow_care.current_staff(h),o.department_id,'radiology.request.read'))
    ORDER BY o.ordered_at DESC,o.id DESC LIMIT max_rows;
END;
$$;

-- The same candidate predicates as discover_equipment with a stable asset key boundary.
-- Only write_schedule reserves resources and checks transaction-time eligibility.
CREATE FUNCTION hospitalflow_radiology.read_api_candidates(h uuid,item_key uuid,room_key uuid,start_value text,
    after_at timestamptz,after_id uuid,max_rows integer)
RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_radiology.request_items := hospitalflow_radiology.get_item(h,item_key);
    r hospitalflow_radiology.requests := hospitalflow_radiology.read_request_context(h,i.request_id,'radiology.equipment.reserve');
    v hospitalflow_radiology.exam_revisions%ROWTYPE;
    zone text;
    start_at timestamptz;
    end_at timestamptz;
BEGIN
    PERFORM hospitalflow_radiology.require_api_page(after_at,after_id,max_rows);
    SELECT * INTO STRICT v FROM hospitalflow_radiology.exam_revisions WHERE hospital_id=h AND id=i.exam_revision_id;
    SELECT timezone INTO STRICT zone FROM hospitalflow.hospitals WHERE id=h AND status='ACTIVE';
    start_at := hospitalflow_appointments.time_input(start_value,zone);
    end_at := start_at+make_interval(secs=>v.duration_seconds);
    PERFORM hospitalflow_radiology.require_state(start_at>=statement_timestamp(),'Discovery requires a future interval.');
    RETURN QUERY SELECT jsonb_build_object(
        'assetId',a.id,'assetCode',a.asset_code,'displayName',a.display_name,'category',c.code,'capability',g.code
    ),hospitalflow_appointments.utc_text(start_at),a.id
    FROM hospitalflow_equipment.assets a
    JOIN hospitalflow_equipment.categories c ON c.hospital_id=a.hospital_id AND c.id=a.category_id AND c.code=v.equipment_category
    JOIN hospitalflow_equipment.asset_capabilities g ON g.hospital_id=a.hospital_id AND g.asset_id=a.id AND g.code=v.equipment_capability
    JOIN hospitalflow_equipment.asset_locations l ON l.hospital_id=a.hospital_id AND l.asset_id=a.id AND l.ended_at IS NULL
        AND l.room_id=room_key AND l.department_id=r.department_id
    JOIN hospitalflow_org.rooms x ON x.hospital_id=l.hospital_id AND x.id=l.room_id AND x.status='ACTIVE' AND x.room_type='RADIOLOGY'
    JOIN hospitalflow_org.floors f ON f.hospital_id=x.hospital_id AND f.id=x.floor_id AND f.status='ACTIVE'
    JOIN hospitalflow_org.buildings b ON b.hospital_id=f.hospital_id AND b.id=f.building_id AND b.status='ACTIVE'
    JOIN hospitalflow_org.room_assignments m ON m.hospital_id=x.hospital_id AND m.room_id=x.id AND m.department_id=r.department_id
    WHERE a.hospital_id=h AND a.steward_department_id=r.department_id AND hospitalflow_equipment.eligible(a)
        AND (after_id IS NULL OR a.id>after_id)
        AND (hospitalflow_equipment.active_reservation(h,a.id)).id IS NULL AND NOT EXISTS (
            SELECT 1 FROM hospitalflow_equipment.reservations q WHERE q.hospital_id=h AND q.asset_id=a.id AND q.released_at IS NULL
                AND tstzrange(q.planned_start,q.planned_end,'[)') && tstzrange(start_at,end_at,'[)')
        )
    ORDER BY a.id LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_radiology.read_api_schedules(h uuid,item_key uuid,after_at timestamptz,after_id uuid,max_rows integer)
RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_radiology.request_items := hospitalflow_radiology.get_item(h,item_key);
BEGIN
    PERFORM hospitalflow_radiology.read_request_context(h,i.request_id,'radiology.history.read');
    PERFORM hospitalflow_radiology.require_api_page(after_at,after_id,max_rows);
    RETURN QUERY SELECT jsonb_build_object(
        'scheduleId',s.id,'revision',s.revision,'assetId',s.asset_id,'roomId',s.room_id,'operatorStaffId',s.operator_staff_id,
        'startsAt',hospitalflow_appointments.utc_text(s.starts_at),'endsAt',hospitalflow_appointments.utc_text(s.ends_at),
        'timeZone',s.time_zone,'endReason',s.end_reason,'reservationId',q.id,'reservationPhase',hospitalflow_equipment.reservation_phase(q),
        'confirmedAt',hospitalflow_appointments.utc_text(q.confirmed_at),'startedAt',hospitalflow_appointments.utc_text(q.started_at),
        'releasedAt',hospitalflow_appointments.utc_text(q.released_at),'executionId',x.id,'executionState',x.state,
        'executionEndedAt',hospitalflow_appointments.utc_text(x.ended_at)
    ),hospitalflow_appointments.utc_text(s.starts_at),s.id
    FROM hospitalflow_radiology.schedules s
    JOIN hospitalflow_equipment.reservations q ON (q.hospital_id,q.id)=(s.hospital_id,s.reservation_id)
    LEFT JOIN hospitalflow_radiology.executions x ON (x.hospital_id,x.schedule_id)=(s.hospital_id,s.id)
    WHERE s.hospital_id=h AND s.item_id=i.id AND (after_id IS NULL OR s.revision<(
        SELECT cursor_row.revision FROM hospitalflow_radiology.schedules cursor_row
        WHERE cursor_row.hospital_id=h AND cursor_row.item_id=i.id AND cursor_row.id=after_id
    ))
    ORDER BY s.revision DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_radiology.read_api_preparation(h uuid,schedule_key uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE s hospitalflow_radiology.schedules := hospitalflow_radiology.get_schedule(h,schedule_key);
    arrival jsonb;
    clearance jsonb;
    requirements jsonb;
BEGIN
    PERFORM hospitalflow_radiology.read_request_context(h,s.request_id,'radiology.request.read');
    SELECT jsonb_build_object(
        'arrivalId',a.id,'receivedByStaffId',a.received_by_staff_id,'arrivedAt',hospitalflow_appointments.utc_text(a.arrived_at)
    ) INTO arrival
    FROM hospitalflow_radiology.arrivals a WHERE a.hospital_id=h AND a.schedule_id=s.id;
    SELECT jsonb_build_object(
        'clearanceId',c.id,'approved',c.approved,'recordedByStaffId',c.recorded_by_staff_id,
        'recordedAt',hospitalflow_appointments.utc_text(c.recorded_at)
    ) INTO clearance
    FROM hospitalflow_radiology.clearances c WHERE c.hospital_id=h AND c.schedule_id=s.id
    ORDER BY c.request_version DESC LIMIT 1;
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'requirementId',p.id,'code',p.code,'label',p.label,'required',p.required,'validityMinutes',p.validity_minutes,
        'evidence',CASE WHEN e.id IS NOT NULL THEN jsonb_build_object(
            'evidenceId',e.id,'ready',e.ready,'recordedByStaffId',e.recorded_by_staff_id,
            'recordedAt',hospitalflow_appointments.utc_text(e.recorded_at),
            'expiresAt',hospitalflow_appointments.utc_text(e.recorded_at+make_interval(mins=>p.validity_minutes))
        ) END
    ) ORDER BY p.code),'[]'::jsonb) INTO requirements
    FROM hospitalflow_radiology.preparation_requirements p
    LEFT JOIN LATERAL (
        SELECT x.id,x.ready,x.recorded_at,x.recorded_by_staff_id FROM hospitalflow_radiology.preparation_evidence x
        WHERE x.hospital_id=p.hospital_id AND x.requirement_id=p.id AND x.schedule_id=s.id
        ORDER BY x.request_version DESC LIMIT 1
    ) e ON true
    WHERE p.hospital_id=h AND p.exam_revision_id=s.exam_revision_id;
    RETURN jsonb_build_object('scheduleId',s.id,'arrival',arrival,'clearance',clearance,'requirements',requirements);
END;
$$;

CREATE FUNCTION hospitalflow_radiology.read_api_studies(h uuid,execution_key uuid,after_at timestamptz,after_id uuid,max_rows integer)
RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE x hospitalflow_radiology.executions := hospitalflow_radiology.get_execution(h,execution_key);
    r hospitalflow_radiology.requests := hospitalflow_radiology.read_request_context(h,x.request_id,'radiology.study.register');
    i hospitalflow_radiology.request_items := hospitalflow_radiology.get_item(h,x.item_id);
    staff_key uuid := hospitalflow_care.current_staff(h);
BEGIN
    PERFORM hospitalflow_radiology.authorize(staff_key=x.operator_staff_id OR staff_key=i.reporter_staff_id
        OR hospitalflow_radiology.qualified(h,staff_key,i.exam_revision_id,r.department_id,'radiology.report.verify'));
    PERFORM hospitalflow_radiology.require_api_page(after_at,after_id,max_rows);
    RETURN QUERY SELECT jsonb_build_object(
        'studyId',s.id,'sourceSystem',s.source_system,'accession',s.accession,'registeredAt',hospitalflow_appointments.utc_text(s.registered_at)
    ),hospitalflow_appointments.utc_text(s.registered_at),s.id
    FROM hospitalflow_radiology.study_references s WHERE s.hospital_id=h AND s.execution_id=x.id
        AND (after_at IS NULL OR (s.registered_at,s.id)<(after_at,after_id))
    ORDER BY s.registered_at DESC,s.id DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_radiology.read_api_versions(h uuid,item_key uuid,after_at timestamptz,after_id uuid,max_rows integer)
RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_radiology.request_items := hospitalflow_radiology.get_item(h,item_key);
    staff_key uuid := hospitalflow_care.current_staff(h);
    assigned_author boolean := COALESCE(staff_key=i.reporter_staff_id
        AND hospitalflow_radiology.qualified(h,staff_key,i.exam_revision_id,i.department_id,'radiology.report.record'),false);
BEGIN
    PERFORM hospitalflow_radiology.authorize(assigned_author
        OR hospitalflow_radiology.qualified(h,staff_key,i.exam_revision_id,i.department_id,'radiology.report.verify'));
    PERFORM hospitalflow_radiology.require_api_page(after_at,after_id,max_rows);
    RETURN QUERY SELECT jsonb_build_object(
        'versionId',v.id,'number',v.number,'authorStaffId',v.recorded_by_staff_id,'recordedAt',hospitalflow_appointments.utc_text(v.recorded_at),
        'submitted',s.version_id IS NOT NULL,'approved',x.approved,'rejectionReason',x.rejection_reason,'releaseId',e.id,
        'replacesNumber',v.replaces_number,'correctionReason',v.correction_reason,'narrative',v.narrative,'studyId',v.study_reference_id
    ),hospitalflow_appointments.utc_text(v.recorded_at),v.id
    FROM hospitalflow_radiology.reports w JOIN hospitalflow_radiology.report_versions v
        ON (v.hospital_id,v.report_id)=(w.hospital_id,w.id)
    LEFT JOIN hospitalflow_radiology.report_submissions s ON (s.hospital_id,s.version_id)=(v.hospital_id,v.id)
    LEFT JOIN hospitalflow_radiology.report_verifications x ON (x.hospital_id,x.version_id)=(v.hospital_id,v.id)
    LEFT JOIN hospitalflow_radiology.report_releases e ON (e.hospital_id,e.version_id)=(v.hospital_id,v.id)
    WHERE w.hospital_id=h AND w.item_id=i.id AND (assigned_author OR s.version_id IS NOT NULL)
        AND (after_id IS NULL OR v.number<(
            SELECT cursor_row.number FROM hospitalflow_radiology.report_versions cursor_row
            WHERE cursor_row.hospital_id=h AND cursor_row.report_id=w.id AND cursor_row.id=after_id
        ))
    ORDER BY v.number DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_radiology.read_api_releases(h uuid,order_key uuid,include_history boolean,
    after_at timestamptz,after_id uuid,max_rows integer)
RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_radiology.requests%ROWTYPE;
BEGIN
    SELECT * INTO r FROM hospitalflow_radiology.requests WHERE hospital_id=h AND id=order_key;
    PERFORM hospitalflow_radiology.authorize(r.id IS NOT NULL AND hospitalflow_radiology.care_can_read(r,'radiology.report.read.released'));
    PERFORM hospitalflow_radiology.require_api_page(after_at,after_id,max_rows);
    RETURN QUERY SELECT jsonb_build_object(
        'releaseId',e.id,'itemId',w.item_id,'versionId',e.version_id,'number',e.number,'effective',e.number=w.effective_number,
        'important',e.important,'releasedAt',hospitalflow_appointments.utc_text(e.released_at),
        'narrative',v.narrative,'studyId',v.study_reference_id,'acknowledgedAt',hospitalflow_appointments.utc_text(a.acknowledged_at)
    ),hospitalflow_appointments.utc_text(e.released_at),e.id
    FROM hospitalflow_radiology.reports w JOIN hospitalflow_radiology.report_releases e
        ON (e.hospital_id,e.report_id)=(w.hospital_id,w.id)
    JOIN hospitalflow_radiology.report_versions v ON (v.hospital_id,v.id)=(e.hospital_id,e.version_id)
    LEFT JOIN hospitalflow_radiology.acknowledgments a ON (a.hospital_id,a.release_id)=(e.hospital_id,e.id)
        AND a.acknowledged_by_staff_id=hospitalflow_care.current_staff(h)
    WHERE w.hospital_id=h AND w.request_id=r.id AND (include_history OR e.number=w.effective_number)
        AND (after_at IS NULL OR (e.released_at,e.id)<(after_at,after_id))
    ORDER BY e.released_at DESC,e.id DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_radiology.read_api_history(h uuid,order_key uuid,after_at timestamptz,after_id uuid,max_rows integer)
RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_radiology.read_request_context(h,order_key,'radiology.history.read');
    PERFORM hospitalflow_radiology.require_api_page(after_at,after_id,max_rows);
    RETURN QUERY SELECT jsonb_build_object(
        'eventId',e.id,'eventType',e.event_type,'resourceId',e.resource_id,'recordedAt',hospitalflow_appointments.utc_text(e.created_at)
    ),hospitalflow_appointments.utc_text(e.created_at),e.id
    FROM hospitalflow_workflow.workflow_events e
    WHERE e.hospital_id=h AND e.request_id=order_key AND e.event_type LIKE 'radiology.%'
        AND (after_at IS NULL OR (e.created_at,e.id)<(after_at,after_id))
    ORDER BY e.created_at DESC,e.id DESC LIMIT max_rows;
END;
$$;

REVOKE ALL ON FUNCTION hospitalflow_radiology.require_api_page(timestamptz,uuid,integer)
FROM PUBLIC,anon,authenticated,hospitalflow_runtime,hospitalflow_identity_sync,hospitalflow_notification_worker;

REVOKE ALL ON FUNCTION
    hospitalflow_radiology.read_api_catalog(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_radiology.read_api_revision(uuid,uuid),
    hospitalflow_radiology.read_api_orders(uuid,uuid,uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_radiology.read_api_candidates(uuid,uuid,uuid,text,timestamptz,uuid,integer),
    hospitalflow_radiology.read_api_schedules(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_radiology.read_api_preparation(uuid,uuid),
    hospitalflow_radiology.read_api_studies(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_radiology.read_api_versions(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_radiology.read_api_releases(uuid,uuid,boolean,timestamptz,uuid,integer),
    hospitalflow_radiology.read_api_history(uuid,uuid,timestamptz,uuid,integer)
FROM PUBLIC,anon,authenticated,hospitalflow_identity_sync,hospitalflow_notification_worker;

GRANT EXECUTE ON FUNCTION
    hospitalflow_radiology.read_api_catalog(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_radiology.read_api_revision(uuid,uuid),
    hospitalflow_radiology.read_api_orders(uuid,uuid,uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_radiology.read_api_candidates(uuid,uuid,uuid,text,timestamptz,uuid,integer),
    hospitalflow_radiology.read_api_schedules(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_radiology.read_api_preparation(uuid,uuid),
    hospitalflow_radiology.read_api_studies(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_radiology.read_api_versions(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_radiology.read_api_releases(uuid,uuid,boolean,timestamptz,uuid,integer),
    hospitalflow_radiology.read_api_history(uuid,uuid,timestamptz,uuid,integer)
TO hospitalflow_runtime;

COMMIT;
