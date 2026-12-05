BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

CREATE FUNCTION hospitalflow_workflow.valid_patient_assistance_description(candidate text)
RETURNS boolean LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog, pg_temp AS $$
    SELECT char_length(candidate) BETWEEN 1 AND 500
        AND btrim(candidate, U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF') <> ''
        AND candidate COLLATE "C" !~ U&'[\0001-\001F\007F-\009F]';
$$;

-- The existing request table is readable under RLS by Workflow staff. Store the
-- new text in a private, one-to-one detail of the same authoritative request.
CREATE TABLE hospitalflow_workflow.patient_assistance_details (
    hospital_id uuid NOT NULL,
    request_id uuid NOT NULL,
    description varchar(500) NOT NULL,
    PRIMARY KEY (hospital_id, request_id),
    FOREIGN KEY (hospital_id, request_id) REFERENCES hospitalflow_workflow.service_requests(hospital_id, id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (hospitalflow_workflow.valid_patient_assistance_description(description))
);
ALTER TABLE hospitalflow_workflow.patient_assistance_details OWNER TO CURRENT_USER;
ALTER TABLE hospitalflow_workflow.patient_assistance_details ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE hospitalflow_workflow.patient_assistance_details
    FROM PUBLIC, hospitalflow_runtime, hospitalflow_identity_sync, hospitalflow_notification_worker, anon, authenticated;
CREATE POLICY patient_assistance_details_deny_runtime ON hospitalflow_workflow.patient_assistance_details
    AS RESTRICTIVE FOR ALL TO hospitalflow_runtime USING (false) WITH CHECK (false);
CREATE TRIGGER patient_assistance_details_protect BEFORE UPDATE OR DELETE ON hospitalflow_workflow.patient_assistance_details
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_workflow.protect_rows('hospital_id', 'request_id', 'description');
CREATE TRIGGER patient_assistance_details_no_truncate BEFORE TRUNCATE ON hospitalflow_workflow.patient_assistance_details
    FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_workflow.protect_rows();

CREATE FUNCTION hospitalflow_care.require_self_service_patient(h uuid, patient_key uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    -- The API and restricted Workflow history use READ COMMITTED so a protected
    -- projection can use a fresh snapshot after waiting for authorization locks.
    IF current_setting('transaction_isolation') <> 'read committed' THEN
        RAISE EXCEPTION 'Patient self-service requires read committed isolation.' USING ERRCODE='40001';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM hospitalflow_care.own_verified_patient_context(h, patient_key)) THEN
        RAISE EXCEPTION 'Patient self-service denied.' USING ERRCODE='42501';
    END IF;
END;
$$;

CREATE FUNCTION hospitalflow_care.check_self_service_page(before_at timestamptz, before_id uuid, max_rows integer)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF max_rows IS NULL OR max_rows NOT BETWEEN 1 AND 101
        OR (before_at IS NULL) <> (before_id IS NULL)
        OR (before_at IS NOT NULL AND NOT isfinite(before_at)) THEN
        RAISE EXCEPTION 'Invalid patient self-service page.' USING ERRCODE='22023';
    END IF;
END;
$$;

CREATE FUNCTION hospitalflow_care.read_own_encounters(
    h uuid, patient_key uuid, encounter_state text, before_at timestamptz, before_id uuid, max_rows integer
)
RETURNS TABLE(encounter_id uuid, encounter_type text, status text, opened_at_utc text, closed_at_utc text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_care.require_self_service_patient(h, patient_key);
    PERFORM hospitalflow_care.check_self_service_page(before_at, before_id, max_rows);
    IF encounter_state IS NOT NULL AND encounter_state NOT IN ('REGISTERED','ACTIVE') THEN
        RAISE EXCEPTION 'Unsupported patient encounter state.' USING ERRCODE='22023';
    END IF;

    -- Post-closure access still needs an approved policy.
    RETURN QUERY SELECT e.id, e.encounter_type::text, e.status::text,
        to_char(e.opened_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        to_char(e.closed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
    FROM hospitalflow_care.encounters e
    WHERE e.hospital_id=h AND e.patient_id=patient_key AND e.status IN ('REGISTERED','ACTIVE')
        AND (encounter_state IS NULL OR e.status=encounter_state::hospitalflow_care.encounter_status)
        AND (before_at IS NULL OR (e.opened_at,e.id) < (before_at,before_id))
    ORDER BY e.opened_at DESC,e.id DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_care.read_own_encounter_location(h uuid, patient_key uuid, encounter_key uuid)
RETURNS TABLE(location_id uuid, room_id uuid, bed_id uuid, started_at_utc text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_care.require_self_service_patient(h, patient_key);
    RETURN QUERY SELECT l.id, l.room_id, l.bed_id,
        to_char(l.started_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
    FROM hospitalflow_care.encounter_locations l
    JOIN hospitalflow_care.encounters e ON (e.hospital_id,e.id)=(l.hospital_id,l.encounter_id)
    WHERE e.hospital_id=h AND e.patient_id=patient_key AND e.id=encounter_key
        AND e.status='ACTIVE' AND l.ended_at IS NULL;
END;
$$;

CREATE FUNCTION hospitalflow_care.read_own_care_team(
    h uuid, patient_key uuid, encounter_key uuid, before_at timestamptz, before_id uuid, max_rows integer
)
RETURNS TABLE(assignment_id uuid, duty text, started_at_utc text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_care.require_self_service_patient(h, patient_key);
    PERFORM hospitalflow_care.check_self_service_page(before_at, before_id, max_rows);

    PERFORM 1 FROM hospitalflow_care.encounters e
    WHERE e.hospital_id=h AND e.patient_id=patient_key AND e.id=encounter_key
        AND e.status IN ('REGISTERED','ACTIVE')
    FOR SHARE OF e;
    IF NOT FOUND THEN RAISE EXCEPTION 'Patient self-service denied.' USING ERRCODE='42501'; END IF;

    RETURN QUERY SELECT a.id, a.kind::text,
        to_char(a.started_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
    FROM hospitalflow_care.care_team_assignments a
    WHERE a.hospital_id=h AND a.encounter_id=encounter_key AND a.ended_at IS NULL
        AND hospitalflow_care.is_eligible_for_team(h, a.staff_id, a.kind)
        AND (before_at IS NULL OR (a.started_at,a.id) < (before_at,before_id))
    ORDER BY a.started_at DESC,a.id DESC LIMIT max_rows;
END;
$$;

-- Both entry points use the original validation, event and idempotency machinery.
-- Requests without a description retain the historical six-element fingerprint.
CREATE FUNCTION hospitalflow_workflow.create_request_internal(
    h uuid, category_code text, patient_key uuid, encounter_key uuid, source_key uuid,
    destination_key uuid, room_key uuid, retry_key uuid, assistance_description text
) RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    category hospitalflow_workflow.request_categories%ROWTYPE;
    origin uuid := hospitalflow_workflow.member(h);
    result uuid;
    fingerprint jsonb;
BEGIN
    IF origin IS NULL OR NOT hospitalflow_iam.has_hospital_permission(h, 'workflow.request.create') THEN
        RAISE EXCEPTION 'Workflow operation denied.' USING ERRCODE = '42501';
    END IF;
    SELECT c.* INTO category FROM hospitalflow_workflow.request_categories c
    WHERE c.code = category_code AND c.active
      AND ((c.code = 'CLEANING' AND c.context_kind = 'OPERATIONAL')
        OR (c.code = 'PATIENT_ASSISTANCE' AND c.context_kind = 'PATIENT'));
    IF NOT FOUND THEN RAISE EXCEPTION 'Unknown or inactive workflow category.' USING ERRCODE = '23514'; END IF;
    IF category.context_kind = 'PATIENT' THEN
        IF patient_key IS NULL OR encounter_key IS NULL OR source_key IS NOT NULL OR destination_key IS NOT NULL
        THEN RAISE EXCEPTION 'Patient and encounter context is required and direct routing is unavailable.' USING ERRCODE = '23514'; END IF;
        IF NOT hospitalflow_workflow.linked_patient(h, patient_key)
           AND NOT hospitalflow_care.can_care(h, encounter_key, 'encounter.read.assigned')
        THEN RAISE EXCEPTION 'Workflow operation denied.' USING ERRCODE = '42501'; END IF;
        IF NOT EXISTS (SELECT 1 FROM hospitalflow_care.encounters e
               JOIN hospitalflow_care.patients p ON p.id = e.patient_id
               WHERE e.hospital_id = h AND e.id = encounter_key AND p.id = patient_key
                 AND p.status = 'ACTIVE' AND e.status IN ('REGISTERED','ACTIVE'))
        THEN RAISE EXCEPTION 'An active, matching patient and encounter are required.' USING ERRCODE = '23514'; END IF;
        IF room_key IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM hospitalflow_care.encounter_locations l WHERE l.hospital_id = h
              AND l.encounter_id = encounter_key AND l.room_id = room_key AND l.ended_at IS NULL)
        THEN RAISE EXCEPTION 'Room does not match the encounter.' USING ERRCODE = '23514'; END IF;
    ELSE
        IF patient_key IS NOT NULL OR encounter_key IS NOT NULL OR room_key IS NULL THEN
            RAISE EXCEPTION 'Cleaning requires a room and prohibits patient context.' USING ERRCODE = '23514';
        END IF;
        IF NOT hospitalflow_workflow.member_has_role(origin, ARRAY['HOSPITAL_ADMIN','CLEANING_SUPERVISOR','CLEANER']) THEN
            RAISE EXCEPTION 'Workflow operation denied.' USING ERRCODE = '42501';
        END IF;
    END IF;
    IF room_key IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM hospitalflow_org.rooms r JOIN hospitalflow_org.floors f ON f.id = r.floor_id
        JOIN hospitalflow_org.buildings b ON b.id = f.building_id
        WHERE r.id = room_key AND r.hospital_id = h AND r.status = 'ACTIVE' AND f.status = 'ACTIVE' AND b.status = 'ACTIVE'
    ) THEN RAISE EXCEPTION 'Room is invalid or inactive.' USING ERRCODE = '23514'; END IF;
    IF EXISTS (
        SELECT 1 FROM unnest(ARRAY[source_key,destination_key]) key
        WHERE key IS NOT NULL AND NOT EXISTS (SELECT 1 FROM hospitalflow_org.departments d
            WHERE d.hospital_id = h AND d.id = key AND d.status = 'ACTIVE')
    ) THEN RAISE EXCEPTION 'Department is invalid or inactive.' USING ERRCODE = '23514'; END IF;

    fingerprint := jsonb_build_array(category_code, patient_key, encounter_key, source_key, destination_key, room_key);
    IF assistance_description IS NOT NULL THEN
        IF category_code <> 'PATIENT_ASSISTANCE'
            OR NOT hospitalflow_workflow.valid_patient_assistance_description(assistance_description) THEN
            RAISE EXCEPTION 'Invalid patient assistance description.' USING ERRCODE='23514';
        END IF;
        fingerprint := fingerprint || jsonb_build_array(assistance_description);
    END IF;
    result := hospitalflow_workflow.claim(h, 'create_request', retry_key, fingerprint);
    IF result IS NOT NULL THEN RETURN result; END IF;
    INSERT INTO hospitalflow_workflow.service_requests
        (hospital_id, category_id, originator_membership_id, patient_id, encounter_id, source_department_id, destination_department_id, room_id)
    VALUES (h, category.id, origin, patient_key, encounter_key, source_key, destination_key, room_key) RETURNING id INTO result;
    IF assistance_description IS NOT NULL THEN
        INSERT INTO hospitalflow_workflow.patient_assistance_details (hospital_id, request_id, description)
        VALUES (h, result, assistance_description);
    END IF;
    RETURN hospitalflow_workflow.retain_result(h, 'create_request', retry_key, result);
END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_workflow.create_request(
    h uuid, category_code text, patient_key uuid, encounter_key uuid, source_key uuid,
    destination_key uuid, room_key uuid, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN hospitalflow_workflow.create_request_internal(
        h, category_code, patient_key, encounter_key, source_key, destination_key, room_key, retry_key, NULL
    );
END;
$$;

CREATE FUNCTION hospitalflow_workflow.create_patient_assistance(
    h uuid, patient_key uuid, encounter_key uuid, assistance_description text, retry_key uuid
)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_care.require_self_service_patient(h, patient_key);
    RETURN hospitalflow_workflow.create_request_internal(
        h, 'PATIENT_ASSISTANCE', patient_key, encounter_key, NULL, NULL, NULL, retry_key, assistance_description
    );
END;
$$;

CREATE FUNCTION hospitalflow_workflow.read_own_patient_request_progress(h uuid, patient_key uuid, request_key uuid)
RETURNS TABLE(request_id uuid, encounter_id uuid, status text, description text,
    created_at_utc text, updated_at_utc text, tasks jsonb, verifications jsonb, escalations jsonb)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_care.require_self_service_patient(h, patient_key);

    RETURN QUERY
    WITH own_request AS (
        SELECT r.id, r.hospital_id, r.encounter_id, r.status, r.created_at, r.updated_at
        FROM hospitalflow_workflow.service_requests r
        JOIN hospitalflow_workflow.request_categories c ON c.id=r.category_id
        WHERE r.hospital_id=h AND r.id=request_key AND r.patient_id=patient_key
            AND r.originator_membership_id=hospitalflow_workflow.member(h)
            AND c.code='PATIENT_ASSISTANCE'
            AND hospitalflow_iam.has_hospital_permission(h, 'workflow.request.read.self')
            AND hospitalflow_workflow.read_request(h,r.id)
    ),
    own_tasks AS (
        SELECT t.id, t.hospital_id, t.status FROM own_request r
        JOIN hospitalflow_workflow.tasks t ON (t.hospital_id,t.request_id)=(r.hospital_id,r.id)
    )
    SELECT r.id, r.encounter_id, r.status::text, d.description::text,
        to_char(r.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        to_char(r.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        (SELECT jsonb_build_object(
            'pending', count(*) FILTER (WHERE t.status='PENDING'),
            'assigned', count(*) FILTER (WHERE t.status='ASSIGNED'),
            'accepted', count(*) FILTER (WHERE t.status='ACCEPTED'),
            'inProgress', count(*) FILTER (WHERE t.status='IN_PROGRESS'),
            'pendingVerification', count(*) FILTER (WHERE t.status='PENDING_VERIFICATION'),
            'verified', count(*) FILTER (WHERE t.status='VERIFIED'),
            'completed', count(*) FILTER (WHERE t.status='COMPLETED'),
            'cancelled', count(*) FILTER (WHERE t.status='CANCELLED')
        ) FROM own_tasks t),
        (SELECT jsonb_build_object(
            'pending', count(*) FILTER (WHERE v.status='PENDING'),
            'approved', count(*) FILTER (WHERE v.status='APPROVED'),
            'rejected', count(*) FILTER (WHERE v.status='REJECTED'),
            'voided', count(*) FILTER (WHERE v.status='VOIDED')
        ) FROM own_tasks t
        JOIN hospitalflow_workflow.task_verifications v ON (v.hospital_id,v.task_id)=(t.hospital_id,t.id)),
        (SELECT jsonb_build_object(
            'open', count(*) FILTER (WHERE x.resolved_at IS NULL),
            'resolved', count(*) FILTER (WHERE x.resolved_at IS NOT NULL)
        ) FROM own_tasks t
        JOIN hospitalflow_workflow.task_escalations x ON (x.hospital_id,x.task_id)=(t.hospital_id,t.id))
    FROM own_request r
    LEFT JOIN hospitalflow_workflow.patient_assistance_details d
        ON (d.hospital_id,d.request_id)=(r.hospital_id,r.id);
END;
$$;

ALTER FUNCTION hospitalflow_workflow.valid_patient_assistance_description(text) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_care.require_self_service_patient(uuid, uuid) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_care.check_self_service_page(timestamptz, uuid, integer) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_workflow.create_request_internal(uuid, text, uuid, uuid, uuid, uuid, uuid, uuid, text)
    OWNER TO CURRENT_USER;
REVOKE ALL ON FUNCTION
    hospitalflow_workflow.valid_patient_assistance_description(text),
    hospitalflow_care.require_self_service_patient(uuid, uuid),
    hospitalflow_care.check_self_service_page(timestamptz, uuid, integer),
    hospitalflow_workflow.create_request_internal(uuid, text, uuid, uuid, uuid, uuid, uuid, uuid, text)
    FROM PUBLIC, hospitalflow_runtime, hospitalflow_identity_sync, hospitalflow_notification_worker, anon, authenticated;

ALTER FUNCTION hospitalflow_care.read_own_encounters(uuid, uuid, text, timestamptz, uuid, integer) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_care.read_own_encounter_location(uuid, uuid, uuid) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_care.read_own_care_team(uuid, uuid, uuid, timestamptz, uuid, integer) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_workflow.create_patient_assistance(uuid, uuid, uuid, text, uuid) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_workflow.read_own_patient_request_progress(uuid, uuid, uuid) OWNER TO CURRENT_USER;
REVOKE ALL ON FUNCTION
    hospitalflow_care.read_own_encounters(uuid, uuid, text, timestamptz, uuid, integer),
    hospitalflow_care.read_own_encounter_location(uuid, uuid, uuid),
    hospitalflow_care.read_own_care_team(uuid, uuid, uuid, timestamptz, uuid, integer),
    hospitalflow_workflow.create_patient_assistance(uuid, uuid, uuid, text, uuid),
    hospitalflow_workflow.read_own_patient_request_progress(uuid, uuid, uuid)
    FROM PUBLIC, hospitalflow_runtime, hospitalflow_identity_sync, hospitalflow_notification_worker, anon, authenticated;
GRANT EXECUTE ON FUNCTION
    hospitalflow_care.read_own_encounters(uuid, uuid, text, timestamptz, uuid, integer),
    hospitalflow_care.read_own_encounter_location(uuid, uuid, uuid),
    hospitalflow_care.read_own_care_team(uuid, uuid, uuid, timestamptz, uuid, integer),
    hospitalflow_workflow.create_patient_assistance(uuid, uuid, uuid, text, uuid),
    hospitalflow_workflow.read_own_patient_request_progress(uuid, uuid, uuid)
    TO hospitalflow_runtime;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_catalog.pg_proc p
        CROSS JOIN LATERAL pg_catalog.aclexplode(p.proacl) a
        WHERE p.oid IN (
            'hospitalflow_workflow.valid_patient_assistance_description(text)'::regprocedure,
            'hospitalflow_care.require_self_service_patient(uuid,uuid)'::regprocedure,
            'hospitalflow_care.check_self_service_page(timestamptz,uuid,integer)'::regprocedure,
            'hospitalflow_workflow.create_request_internal(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,text)'::regprocedure,
            'hospitalflow_care.read_own_encounters(uuid,uuid,text,timestamptz,uuid,integer)'::regprocedure,
            'hospitalflow_care.read_own_encounter_location(uuid,uuid,uuid)'::regprocedure,
            'hospitalflow_care.read_own_care_team(uuid,uuid,uuid,timestamptz,uuid,integer)'::regprocedure,
            'hospitalflow_workflow.create_patient_assistance(uuid,uuid,uuid,text,uuid)'::regprocedure,
            'hospitalflow_workflow.read_own_patient_request_progress(uuid,uuid,uuid)'::regprocedure
        ) AND a.grantee <> p.proowner
          AND NOT (p.prosecdef AND a.grantee='hospitalflow_runtime'::regrole AND a.privilege_type='EXECUTE' AND NOT a.is_grantable)
    ) OR EXISTS (
        SELECT 1 FROM pg_catalog.pg_class c
        CROSS JOIN LATERAL pg_catalog.aclexplode(c.relacl) a
        WHERE c.oid='hospitalflow_workflow.patient_assistance_details'::regclass AND a.grantee<>c.relowner
    ) THEN
        RAISE EXCEPTION 'Unexpected patient self-service privileges.' USING ERRCODE='42501';
    END IF;
END;
$$;

COMMIT;
