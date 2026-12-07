BEGIN;

CREATE FUNCTION hospitalflow_pharmacy.read_api_revision(h uuid, revision_key uuid)
RETURNS TABLE(revision_id uuid, product_id uuid, base_unit_id uuid, revision integer,
    display_name text, form_code text, strength_label text, active boolean, product_version integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_pharmacy.authorize(hospitalflow_care.current_staff(h) IS NOT NULL
        AND hospitalflow_iam.has_hospital_permission(h, 'pharmacy.catalog.read'));
    RETURN QUERY SELECT v.id, p.id, p.base_unit_id, v.revision, v.display_name::text,
        v.form_code::text, v.strength_label::text, p.active, p.version
    FROM hospitalflow_pharmacy.product_revisions v
    JOIN hospitalflow_pharmacy.products p ON p.hospital_id = v.hospital_id AND p.id = v.product_id
    WHERE v.hospital_id = h AND v.id = revision_key;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.read_api_requests(h uuid, request_key uuid, dept uuid, encounter_key uuid,
    max_rows integer, page_offset integer)
RETURNS TABLE(request_id uuid, patient_id uuid, encounter_id uuid, department_id uuid, source_department_id uuid,
    ordered_by_staff_id uuid, ordered_at text, version integer, status text, priority text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_pharmacy.authorize(hospitalflow_care.current_staff(h) IS NOT NULL
        AND hospitalflow_iam.has_hospital_permission(h, 'pharmacy.request.read'));
    PERFORM hospitalflow_pharmacy.require_state(max_rows BETWEEN 1 AND 100 AND page_offset >= 0, 'Invalid request page.');
    RETURN QUERY SELECT r.id, r.patient_id, r.encounter_id, r.department_id, r.source_department_id,
        r.ordered_by_staff_id, hospitalflow_appointments.utc_text(r.ordered_at), r.version, w.status::text, w.priority::text
    FROM hospitalflow_pharmacy.requests r
    JOIN hospitalflow_workflow.service_requests w ON w.hospital_id = r.hospital_id AND w.id = r.id
    WHERE r.hospital_id = h
        AND (request_key IS NULL OR r.id = request_key)
        AND (dept IS NULL OR r.department_id = dept)
        AND (encounter_key IS NULL OR r.encounter_id = encounter_key)
        AND (hospitalflow_pharmacy.care_can_read(r, 'pharmacy.request.read')
            OR hospitalflow_pharmacy.pharmacy_permission(h, hospitalflow_care.current_staff(h), r.department_id, 'pharmacy.request.read'))
    ORDER BY r.ordered_at DESC, r.id DESC
    LIMIT max_rows OFFSET page_offset;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.read_api_preparations(h uuid, item_key uuid, max_rows integer, page_offset integer)
RETURNS TABLE(preparation_id uuid, revision integer, quantity text, prepared_by_staff_id uuid, prepared_at text,
    approved boolean, rejection_reason text, verified_by_staff_id uuid, verified_at text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_pharmacy.request_items := hospitalflow_pharmacy.get_item(h, item_key);
BEGIN
    PERFORM hospitalflow_pharmacy.read_request_context(h, i.request_id, 'pharmacy.history.read');
    PERFORM hospitalflow_pharmacy.require_state(max_rows BETWEEN 1 AND 100 AND page_offset >= 0, 'Invalid preparation page.');
    RETURN QUERY SELECT p.id, p.revision, p.quantity::text, p.prepared_by_staff_id,
        hospitalflow_appointments.utc_text(p.prepared_at), v.approved, v.rejection_reason::text, v.verified_by_staff_id,
        hospitalflow_appointments.utc_text(v.verified_at)
    FROM hospitalflow_pharmacy.preparations p
    LEFT JOIN hospitalflow_pharmacy.preparation_verifications v ON v.hospital_id = p.hospital_id AND v.preparation_id = p.id
    WHERE p.hospital_id = h AND p.item_id = i.id
    ORDER BY p.revision DESC LIMIT max_rows OFFSET page_offset;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.read_api_custody(h uuid, handover_key uuid)
RETURNS TABLE(handover_id uuid, preparation_id uuid, issued_quantity text, issued_by_staff_id uuid, receiver_staff_id uuid,
    issued_at text, accepted boolean, received_quantity text, received_at text, received_by_staff_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $custody$
DECLARE x hospitalflow_pharmacy.handovers := hospitalflow_pharmacy.get_handover(h, handover_key);
BEGIN
    PERFORM hospitalflow_pharmacy.read_request_context(h, x.request_id, 'pharmacy.history.read');
    RETURN QUERY SELECT x.id, x.preparation_id, x.quantity::text, x.issued_by_staff_id, x.receiver_staff_id,
        hospitalflow_appointments.utc_text(x.issued_at), r.accepted, r.received_quantity::text,
        hospitalflow_appointments.utc_text(r.received_at), r.received_by_staff_id
    FROM (SELECT 1) AS custody
    LEFT JOIN hospitalflow_pharmacy.handover_receipts r ON r.hospital_id = h AND r.handover_id = x.id;
END;
$custody$;

REVOKE ALL ON FUNCTION hospitalflow_pharmacy.read_api_custody(uuid, uuid),
     hospitalflow_pharmacy.read_api_revision(uuid, uuid),
    hospitalflow_pharmacy.read_api_requests(uuid, uuid, uuid, uuid, integer, integer),
    hospitalflow_pharmacy.read_api_preparations(uuid, uuid, integer, integer)
FROM PUBLIC, anon, authenticated, hospitalflow_identity_sync, hospitalflow_notification_worker;

GRANT EXECUTE ON FUNCTION hospitalflow_pharmacy.read_api_custody(uuid, uuid),
    hospitalflow_pharmacy.read_api_revision(uuid, uuid),
    hospitalflow_pharmacy.read_api_requests(uuid, uuid, uuid, uuid, integer, integer),
    hospitalflow_pharmacy.read_api_preparations(uuid, uuid, integer, integer)
TO hospitalflow_runtime;

COMMIT;
