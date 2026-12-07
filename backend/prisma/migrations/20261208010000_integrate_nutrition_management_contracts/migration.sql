BEGIN;

CREATE FUNCTION hospitalflow_nutrition.read_api_context(h uuid, patient_key uuid, encounter_key uuid)
RETURNS TABLE(context_version integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_nutrition.authorize(EXISTS (
        SELECT 1 FROM hospitalflow_care.encounters e WHERE e.hospital_id=h AND e.patient_id=patient_key AND e.id=encounter_key
    ) AND (hospitalflow_nutrition.self_allowed(h,patient_key,'nutrition.context.read')
        OR hospitalflow_nutrition.care_allowed(h,encounter_key,'nutrition.context.read')));
    RETURN QUERY SELECT COALESCE(hospitalflow_nutrition.context_version(h,patient_key),0);
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.read_api_service(h uuid, service_key uuid)
RETURNS TABLE(service_id uuid, service_date text, time_zone text, period_code text, starts_at text, ends_at text, version integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE s hospitalflow_nutrition.service_periods%ROWTYPE;
BEGIN
    SELECT * INTO s FROM hospitalflow_nutrition.service_periods p WHERE p.hospital_id=h AND p.id=service_key;
    PERFORM hospitalflow_nutrition.authorize(s.id IS NOT NULL AND (
        hospitalflow_nutrition.worker_permission(h,hospitalflow_care.current_staff(h),s.department_id,'nutrition.capacity.read')
        OR hospitalflow_coordination.has_staff_permission(h,hospitalflow_care.current_staff(h),'HOSPITAL_ADMIN','nutrition.capacity.read')
        OR (hospitalflow_coordination.has_staff_permission(h,hospitalflow_care.current_staff(h),'DEPARTMENT_ADMIN','nutrition.capacity.read')
            AND hospitalflow_appointments.in_department(h,hospitalflow_care.current_staff(h),s.department_id))));
    RETURN QUERY SELECT s.id,to_char(s.service_date,'YYYY-MM-DD'),s.hospital_timezone::text,s.period_code::text,
        hospitalflow_appointments.utc_text(s.starts_at),hospitalflow_appointments.utc_text(s.ends_at),s.version;
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.read_api_preparations(h uuid, request_key uuid, max_rows integer, page_offset integer)
RETURNS TABLE(preparation_id uuid, selection_id uuid, reservation_id uuid, revision integer, portions integer,
    context_version integer, prepared_by_staff_id uuid, prepared_at text, approved boolean, rejection_reason text,
    verified_by_staff_id uuid, verified_at text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_nutrition.requests := hospitalflow_nutrition.get_request(h,request_key,'nutrition.history.read');
BEGIN
    PERFORM hospitalflow_nutrition.require_state(max_rows BETWEEN 1 AND 100 AND page_offset>=0,'Invalid preparation page.');
    RETURN QUERY SELECT p.id,p.selection_id,p.reservation_id,p.revision,p.portions,p.context_version,p.prepared_by_staff_id,
        hospitalflow_appointments.utc_text(p.prepared_at),v.approved,v.rejection_reason::text,v.verified_by_staff_id,
        hospitalflow_appointments.utc_text(v.verified_at)
    FROM hospitalflow_nutrition.preparations p
    LEFT JOIN hospitalflow_nutrition.preparation_verifications v ON v.hospital_id=p.hospital_id AND v.preparation_id=p.id
    WHERE p.hospital_id=h AND p.request_id=r.id ORDER BY p.revision DESC LIMIT max_rows OFFSET page_offset;
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.read_api_custody(h uuid, request_key uuid)
RETURNS TABLE(issue_id uuid, preparation_id uuid, issued_by_staff_id uuid, issued_at text,
    delivery_id uuid, delivered_by_staff_id uuid, delivered_at text, accepted boolean, reported_portions integer,
    received_at text, received_by_staff_id uuid, receipt_source text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_nutrition.requests := hospitalflow_nutrition.get_request(h,request_key,'nutrition.history.read');
BEGIN
    RETURN QUERY SELECT i.id,i.preparation_id,i.issued_by_staff_id,hospitalflow_appointments.utc_text(i.issued_at),
        d.id,d.reported_by_staff_id,hospitalflow_appointments.utc_text(d.reported_at),c.accepted,c.reported_portions,
        hospitalflow_appointments.utc_text(c.received_at),c.received_by_staff_id,c.source::text
    FROM hospitalflow_nutrition.issues i
    LEFT JOIN hospitalflow_nutrition.deliveries d ON d.hospital_id=i.hospital_id AND d.issue_id=i.id
    LEFT JOIN hospitalflow_nutrition.receipts c ON c.hospital_id=d.hospital_id AND c.delivery_id=d.id
    WHERE i.hospital_id=h AND i.request_id=r.id;
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.read_api_requests(h uuid, dept uuid, encounter_key uuid, max_rows integer, page_offset integer)
RETURNS TABLE(request_id uuid, service_date text, period_code text, requester_source text, version integer, request_status text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_nutrition.authorize(hospitalflow_iam.has_hospital_permission(h,'nutrition.request.read'));
    PERFORM hospitalflow_nutrition.require_state(max_rows BETWEEN 1 AND 100 AND page_offset>=0,'Invalid request page.');
    RETURN QUERY SELECT r.id,to_char(r.service_date,'YYYY-MM-DD'),r.period_code::text,r.requester_source::text,r.version,w.status::text
    FROM hospitalflow_nutrition.requests r
    JOIN hospitalflow_workflow.service_requests w ON w.hospital_id=r.hospital_id AND w.id=r.id
    WHERE r.hospital_id=h AND (dept IS NULL OR r.department_id=dept) AND (encounter_key IS NULL OR r.encounter_id=encounter_key)
        AND (hospitalflow_nutrition.self_allowed(h,r.patient_id,'nutrition.request.read')
            OR hospitalflow_nutrition.care_allowed(h,r.encounter_id,'nutrition.request.read')
            OR hospitalflow_nutrition.worker_permission(h,hospitalflow_care.current_staff(h),r.department_id,'nutrition.request.read'))
    ORDER BY r.created_at DESC,r.id DESC LIMIT max_rows OFFSET page_offset;
END;
$$;

REVOKE ALL ON FUNCTION hospitalflow_nutrition.read_api_context(uuid,uuid,uuid),
    hospitalflow_nutrition.read_api_service(uuid,uuid),
    hospitalflow_nutrition.read_api_preparations(uuid,uuid,integer,integer),
    hospitalflow_nutrition.read_api_custody(uuid,uuid),
    hospitalflow_nutrition.read_api_requests(uuid,uuid,uuid,integer,integer)
FROM PUBLIC,anon,authenticated,hospitalflow_identity_sync,hospitalflow_notification_worker;

GRANT EXECUTE ON FUNCTION hospitalflow_nutrition.read_api_context(uuid,uuid,uuid),
    hospitalflow_nutrition.read_api_service(uuid,uuid),
    hospitalflow_nutrition.read_api_preparations(uuid,uuid,integer,integer),
    hospitalflow_nutrition.read_api_custody(uuid,uuid),
    hospitalflow_nutrition.read_api_requests(uuid,uuid,uuid,integer,integer)
TO hospitalflow_runtime;

COMMIT;

