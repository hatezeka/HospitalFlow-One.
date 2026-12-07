BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

CREATE FUNCTION hospitalflow_laboratory.read_api_catalog(
    h uuid,department_key uuid,after_at timestamptz,after_id uuid,max_rows integer
) RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_laboratory.require_state(max_rows BETWEEN 1 AND 101
        AND (after_at IS NULL)=(after_id IS NULL),'Invalid Laboratory page boundary.');
    PERFORM hospitalflow_laboratory.authorize(hospitalflow_care.current_staff(h) IS NOT NULL
        AND hospitalflow_iam.has_hospital_permission(h,'laboratory.catalog.read'));
    RETURN QUERY SELECT jsonb_build_object('testId',t.id,'code',t.code,'label',v.label,'testRevisionId',v.id,
        'revision',v.revision,'specimenTypeRevisionId',s.id,'specimenLabel',s.label,
        'equipmentCategory',v.equipment_category,'equipmentCapability',v.equipment_capability),
        hospitalflow_appointments.utc_text(t.created_at),t.id
    FROM hospitalflow_laboratory.tests t
    JOIN hospitalflow_org.departments d ON (d.hospital_id,d.id)=(t.hospital_id,t.department_id) AND d.status='ACTIVE'
    JOIN LATERAL (SELECT x.* FROM hospitalflow_laboratory.test_revisions x
        WHERE (x.hospital_id,x.test_id)=(t.hospital_id,t.id) ORDER BY x.revision DESC LIMIT 1) v ON true
    JOIN hospitalflow_laboratory.specimen_type_revisions s ON (s.hospital_id,s.id)=(v.hospital_id,v.specimen_type_revision_id)
    JOIN hospitalflow_laboratory.specimen_types st ON (st.hospital_id,st.id)=(s.hospital_id,s.type_id) AND st.active
    WHERE t.hospital_id=h AND t.department_id=department_key AND t.active AND (after_id IS NULL OR t.id>after_id)
    ORDER BY t.id LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.read_api_orders(
    h uuid,order_key uuid,department_key uuid,encounter_key uuid,after_at timestamptz,after_id uuid,max_rows integer
) RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_laboratory.require_state(max_rows BETWEEN 1 AND 101
        AND (after_at IS NULL)=(after_id IS NULL),'Invalid Laboratory page boundary.');
    IF order_key IS NOT NULL THEN
        PERFORM hospitalflow_laboratory.read_order_context(h,order_key,'laboratory.order.read');
    ELSE
        PERFORM hospitalflow_laboratory.authorize(hospitalflow_care.current_staff(h) IS NOT NULL
            AND hospitalflow_iam.has_hospital_permission(h,'laboratory.order.read'));
    END IF;
    RETURN QUERY SELECT jsonb_build_object('orderId',o.id,'patientId',o.patient_id,'encounterId',o.encounter_id,
        'requesterStaffId',o.ordered_by_staff_id,'departmentId',o.department_id,'sourceDepartmentId',o.source_department_id,
        'version',o.version,'orderedAt',hospitalflow_appointments.utc_text(o.ordered_at),'reviewedAt',hospitalflow_appointments.utc_text(o.reviewed_at),
        'status',r.status,'totalItems',n.total,'resolvedItems',n.resolved),hospitalflow_appointments.utc_text(o.ordered_at),o.id
    FROM hospitalflow_laboratory.orders o
    JOIN hospitalflow_workflow.service_requests r ON (r.hospital_id,r.id)=(o.hospital_id,o.id)
    CROSS JOIN LATERAL (
        SELECT count(*) AS total,count(*) FILTER (WHERE t.status IN ('COMPLETED','CANCELLED')) AS resolved
        FROM hospitalflow_laboratory.order_items i
        JOIN hospitalflow_workflow.tasks t ON (t.hospital_id,t.id)=(i.hospital_id,i.task_id)
        WHERE i.hospital_id=o.hospital_id AND i.order_id=o.id
    ) n
    WHERE o.hospital_id=h AND (order_key IS NULL OR o.id=order_key)
        AND (department_key IS NULL OR o.department_id=department_key)
        AND (encounter_key IS NULL OR o.encounter_id=encounter_key)
        AND (after_at IS NULL OR (o.ordered_at,o.id)<(after_at,after_id))
        AND (hospitalflow_laboratory.care_can_read(o,'laboratory.order.read') OR
             hospitalflow_laboratory.lab_permission(h,hospitalflow_care.current_staff(h),o.department_id,'laboratory.order.read'))
    ORDER BY o.ordered_at DESC,o.id DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.read_api_specimens(
    h uuid,order_key uuid,after_at timestamptz,after_id uuid,max_rows integer
) RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_laboratory.require_state(max_rows BETWEEN 1 AND 101
        AND (after_at IS NULL)=(after_id IS NULL),'Invalid Laboratory page boundary.');
    PERFORM hospitalflow_laboratory.read_order_context(h,order_key,'laboratory.order.read');
    RETURN QUERY SELECT jsonb_build_object('specimenId',s.id,'accession',s.accession,'stage',s.state,
        'replacesId',s.replaces_id,'typeRevisionId',s.type_revision_id,'registeredAt',hospitalflow_appointments.utc_text(s.registered_at)),
        hospitalflow_appointments.utc_text(s.registered_at),s.id
    FROM hospitalflow_laboratory.specimens s WHERE s.hospital_id=h AND s.order_id=order_key
        AND (after_at IS NULL OR (s.registered_at,s.id)<(after_at,after_id))
    ORDER BY s.registered_at DESC,s.id DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.read_api_custody(
    h uuid,specimen_key uuid,after_at timestamptz,after_id uuid,max_rows integer
) RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE s hospitalflow_laboratory.specimens := hospitalflow_laboratory.get_specimen(h,specimen_key);
BEGIN
    PERFORM hospitalflow_laboratory.require_state(max_rows BETWEEN 1 AND 101
        AND (after_at IS NULL)=(after_id IS NULL),'Invalid Laboratory page boundary.');
    PERFORM hospitalflow_laboratory.read_order_context(h,s.order_id,'laboratory.history.read');
    RETURN QUERY SELECT jsonb_build_object('eventId',e.id,'kind',e.kind,'actorStaffId',e.actor_staff_id,
        'sourceDepartmentId',e.source_department_id,'destinationDepartmentId',e.destination_department_id,
        'occurredAt',hospitalflow_appointments.utc_text(e.occurred_at),'recordedAt',hospitalflow_appointments.utc_text(e.recorded_at),
        'rejectionReason',e.rejection_reason,'processingId',e.processing_id),hospitalflow_appointments.utc_text(e.occurred_at),e.id
    FROM hospitalflow_laboratory.custody_events e WHERE e.hospital_id=h AND e.specimen_id=s.id
        AND (after_at IS NULL OR (e.occurred_at,e.id)<(after_at,after_id))
    ORDER BY e.occurred_at DESC,e.id DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.read_api_processing(
    h uuid,item_key uuid,after_at timestamptz,after_id uuid,max_rows integer
) RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_laboratory.order_items := hospitalflow_laboratory.get_item(h,item_key);
    o hospitalflow_laboratory.orders := hospitalflow_laboratory.read_order_context(h,i.order_id,'laboratory.order.read');
BEGIN
    PERFORM hospitalflow_laboratory.require_state(max_rows BETWEEN 1 AND 101
        AND (after_at IS NULL)=(after_id IS NULL),'Invalid Laboratory page boundary.');
    PERFORM hospitalflow_laboratory.authorize(
        hospitalflow_laboratory.lab_permission(h,hospitalflow_care.current_staff(h),o.department_id,'laboratory.order.read'));
    RETURN QUERY SELECT jsonb_build_object('processingId',p.id,'specimenId',p.specimen_id,'assetId',p.asset_id,
        'reservationId',p.reservation_id,'status',
        CASE WHEN p.state='RUNNING' AND p.asset_id IS NOT NULL AND (
            a.safety_generation<>p.safety_generation OR c.version<>p.equipment_category_version
            OR NOT hospitalflow_equipment.eligible(a)
        ) THEN 'INTERRUPTION_REQUIRED' ELSE p.state::text END,
        'preparedAt',hospitalflow_appointments.utc_text(p.prepared_at),'startedAt',hospitalflow_appointments.utc_text(p.started_at),'endedAt',hospitalflow_appointments.utc_text(p.ended_at)),
        hospitalflow_appointments.utc_text(p.prepared_at),p.id
    FROM hospitalflow_laboratory.processing_runs p
    LEFT JOIN hospitalflow_equipment.assets a ON (a.hospital_id,a.id)=(p.hospital_id,p.asset_id)
    LEFT JOIN hospitalflow_equipment.categories c ON (c.hospital_id,c.id)=(a.hospital_id,a.category_id)
    WHERE p.hospital_id=h AND p.item_id=i.id AND (after_at IS NULL OR (p.prepared_at,p.id)<(after_at,after_id))
    ORDER BY p.prepared_at DESC,p.id DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.read_api_versions(
    h uuid,item_key uuid,after_at timestamptz,after_id uuid,max_rows integer
) RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_laboratory.order_items := hospitalflow_laboratory.get_item(h,item_key);
    actor uuid := hospitalflow_care.current_staff(h);
    is_recorder boolean;
    after_number integer;
BEGIN
    PERFORM hospitalflow_laboratory.require_state(max_rows BETWEEN 1 AND 101
        AND (after_at IS NULL)=(after_id IS NULL),'Invalid Laboratory page boundary.');
    SELECT EXISTS (SELECT 1 FROM hospitalflow_workflow.task_assignments a WHERE a.hospital_id=h AND a.task_id=i.task_id
        AND a.staff_id=actor AND a.status IN ('ACCEPTED','FINISHED')) INTO is_recorder;
    PERFORM hospitalflow_laboratory.authorize(
        hospitalflow_laboratory.lab_permission(h,actor,i.department_id,'laboratory.result.record') AND (
        is_recorder OR EXISTS (SELECT 1 FROM hospitalflow_laboratory.test_revisions d
            JOIN hospitalflow_care.professional_specializations s ON (s.hospital_id,s.id)=(d.hospital_id,d.verifier_specialization_id) AND s.active
            JOIN hospitalflow_care.staff_specializations x ON (x.hospital_id,x.specialization_id)=(s.hospital_id,s.id)
            WHERE d.hospital_id=h AND d.id=i.test_revision_id AND x.staff_id=actor AND x.ended_at IS NULL)
    ));
    IF after_id IS NOT NULL THEN
        SELECT v.number INTO after_number FROM hospitalflow_laboratory.result_versions v
        JOIN hospitalflow_laboratory.results r ON (r.hospital_id,r.id)=(v.hospital_id,v.result_id)
        WHERE v.hospital_id=h AND r.item_id=i.id AND v.id=after_id;
        PERFORM hospitalflow_laboratory.require_state(after_number IS NOT NULL,'Invalid result cursor.');
    END IF;
    RETURN QUERY SELECT jsonb_build_object('versionId',v.id,'number',v.number,'submitted',s.version_id IS NOT NULL,
        'approved',x.approved,'rejectionReason',x.rejection_reason,'releaseId',e.id,'correctionReason',v.correction_reason,
        'componentValues',hospitalflow_laboratory.values_projection(h,v.id)),hospitalflow_appointments.utc_text(v.recorded_at),v.id
    FROM hospitalflow_laboratory.results r
    JOIN hospitalflow_laboratory.result_versions v ON (v.hospital_id,v.result_id)=(r.hospital_id,r.id)
    LEFT JOIN hospitalflow_laboratory.result_submissions s ON (s.hospital_id,s.version_id)=(v.hospital_id,v.id)
    LEFT JOIN hospitalflow_laboratory.result_verifications x ON (x.hospital_id,x.version_id)=(v.hospital_id,v.id)
    LEFT JOIN hospitalflow_laboratory.result_releases e ON (e.hospital_id,e.version_id)=(v.hospital_id,v.id)
    WHERE r.hospital_id=h AND r.item_id=i.id AND (is_recorder OR s.version_id IS NOT NULL)
        AND (after_number IS NULL OR v.number<after_number)
    ORDER BY v.number DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.read_api_releases(
    h uuid,order_key uuid,include_history boolean,after_at timestamptz,after_id uuid,max_rows integer
) RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE o hospitalflow_laboratory.orders%ROWTYPE;
BEGIN
    PERFORM hospitalflow_laboratory.require_state(max_rows BETWEEN 1 AND 101
        AND (after_at IS NULL)=(after_id IS NULL),'Invalid Laboratory page boundary.');
    SELECT * INTO o FROM hospitalflow_laboratory.orders WHERE hospital_id=h AND id=order_key;
    PERFORM hospitalflow_laboratory.authorize(o.id IS NOT NULL AND hospitalflow_laboratory.care_can_read(o,'laboratory.result.read.released'));
    RETURN QUERY SELECT jsonb_build_object('releaseId',e.id,'itemId',r.item_id,'versionId',e.version_id,'number',e.number,
        'effective',e.number=r.effective_number,'important',e.important,'releasedAt',hospitalflow_appointments.utc_text(e.released_at),
        'componentValues',hospitalflow_laboratory.values_projection(h,e.version_id),'acknowledgedAt',hospitalflow_appointments.utc_text(a.acknowledged_at)),
        hospitalflow_appointments.utc_text(e.released_at),e.id
    FROM hospitalflow_laboratory.results r
    JOIN hospitalflow_laboratory.result_releases e ON (e.hospital_id,e.result_id)=(r.hospital_id,r.id)
    LEFT JOIN hospitalflow_laboratory.acknowledgments a ON (a.hospital_id,a.release_id)=(e.hospital_id,e.id)
        AND a.acknowledged_by_staff_id=hospitalflow_care.current_staff(h)
    WHERE r.hospital_id=h AND r.order_id=o.id AND (include_history OR e.number=r.effective_number)
        AND (after_at IS NULL OR (e.released_at,e.id)<(after_at,after_id))
    ORDER BY e.released_at DESC,e.id DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.read_api_history(
    h uuid,order_key uuid,after_at timestamptz,after_id uuid,max_rows integer
) RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_laboratory.require_state(max_rows BETWEEN 1 AND 101
        AND (after_at IS NULL)=(after_id IS NULL),'Invalid Laboratory page boundary.');
    PERFORM hospitalflow_laboratory.read_order_context(h,order_key,'laboratory.history.read');
    RETURN QUERY SELECT jsonb_build_object('eventType',e.event_type,'resourceId',e.resource_id,
        'recordedAt',hospitalflow_appointments.utc_text(e.created_at)),hospitalflow_appointments.utc_text(e.created_at),e.id
    FROM hospitalflow_workflow.workflow_events e WHERE e.hospital_id=h AND e.request_id=order_key AND e.event_type LIKE 'laboratory.%'
        AND (after_at IS NULL OR (e.created_at,e.id)<(after_at,after_id))
    ORDER BY e.created_at DESC,e.id DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.cancel_api_item(
    h uuid,item_key uuid,reason hospitalflow_laboratory.cancellation_reason,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_laboratory.order_items := hospitalflow_laboratory.get_item(h,item_key);
    o hospitalflow_laboratory.orders := hospitalflow_laboratory.lock_order(h,i.order_id);
BEGIN
    PERFORM hospitalflow_laboratory.care_actor(h,o.encounter_id,o.source_department_id,ARRAY['DOCTOR'],'laboratory.order.cancel');
    PERFORM hospitalflow_laboratory.require_state(NOT EXISTS (
        SELECT 1 FROM hospitalflow_laboratory.specimen_items x
        JOIN hospitalflow_laboratory.specimens s ON (s.hospital_id,s.id)=(x.hospital_id,x.specimen_id)
        WHERE x.hospital_id=h AND x.item_id=i.id AND x.ended_at IS NULL
            AND s.state IN ('COLLECTED','HANDED_OVER','IN_TRANSIT','RECEIVED','ACCEPTED')
    ),'A specimen in custody requires authorized disposition before cancellation.');
    RETURN hospitalflow_laboratory.cancel_item(h,item_key,reason,expected,retry_key);
END;
$$;

REVOKE ALL ON FUNCTION
    hospitalflow_laboratory.read_api_catalog(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_laboratory.read_api_orders(uuid,uuid,uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_laboratory.read_api_specimens(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_laboratory.read_api_custody(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_laboratory.read_api_processing(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_laboratory.read_api_versions(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_laboratory.read_api_releases(uuid,uuid,boolean,timestamptz,uuid,integer),
    hospitalflow_laboratory.read_api_history(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_laboratory.cancel_api_item(uuid,uuid,hospitalflow_laboratory.cancellation_reason,integer,uuid)
FROM PUBLIC,anon,authenticated,hospitalflow_identity_sync,hospitalflow_notification_worker;

GRANT EXECUTE ON FUNCTION
    hospitalflow_laboratory.read_api_catalog(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_laboratory.read_api_orders(uuid,uuid,uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_laboratory.read_api_specimens(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_laboratory.read_api_custody(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_laboratory.read_api_processing(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_laboratory.read_api_versions(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_laboratory.read_api_releases(uuid,uuid,boolean,timestamptz,uuid,integer),
    hospitalflow_laboratory.read_api_history(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_laboratory.cancel_api_item(uuid,uuid,hospitalflow_laboratory.cancellation_reason,integer,uuid)
TO hospitalflow_runtime;

COMMIT;
