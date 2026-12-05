BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

INSERT INTO hospitalflow_iam.permissions (code, description) VALUES
    ('patient.contact.manage.self', 'Read and update the linked patient''s own optional telephone and contact email'),
    ('encounter.history.read.self', 'Read administrative history for the linked patient''s own encounters');

INSERT INTO hospitalflow_iam.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM hospitalflow_iam.roles r CROSS JOIN hospitalflow_iam.permissions p
WHERE r.code = 'PATIENT' AND r.scope = 'HOSPITAL'
    AND p.code IN ('patient.contact.manage.self', 'encounter.history.read.self');

CREATE FUNCTION hospitalflow_care.valid_patient_contact_email(candidate text)
RETURNS boolean LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog, pg_temp AS $$
    SELECT char_length(candidate) <= 254 AND char_length(split_part(candidate, '@', 1)) <= 64
        AND candidate COLLATE "C" ~
            '^[A-Za-z0-9_+''-]+([.][A-Za-z0-9_+''-]+)*@([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?[.])+[A-Za-z]{2,63}$';
$$;

-- Store patient-provided contact values separately from the Care registry.
CREATE TABLE hospitalflow_care.patient_contacts (
    hospital_id uuid NOT NULL,
    patient_id uuid NOT NULL,
    telephone varchar(16) CHECK (telephone COLLATE "C" ~ '^[+][1-9][0-9]{1,14}$'),
    email varchar(254) CHECK (hospitalflow_care.valid_patient_contact_email(email)),
    version integer NOT NULL CHECK (version >= 1),
    updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (hospital_id, patient_id),
    FOREIGN KEY (hospital_id, patient_id) REFERENCES hospitalflow_care.patients(hospital_id, id)
        ON DELETE RESTRICT ON UPDATE RESTRICT
);
ALTER TABLE hospitalflow_care.patient_contacts OWNER TO CURRENT_USER;
ALTER TABLE hospitalflow_care.patient_contacts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE hospitalflow_care.patient_contacts
    FROM PUBLIC, hospitalflow_runtime, hospitalflow_identity_sync, hospitalflow_notification_worker, anon, authenticated;
CREATE POLICY patient_contacts_deny_runtime ON hospitalflow_care.patient_contacts
    AS RESTRICTIVE FOR ALL TO hospitalflow_runtime USING (false) WITH CHECK (false);
CREATE TRIGGER patient_contacts_protect BEFORE UPDATE OR DELETE ON hospitalflow_care.patient_contacts
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_care.protect_rows('hospital_id', 'patient_id');
CREATE TRIGGER patient_contacts_no_truncate BEFORE TRUNCATE ON hospitalflow_care.patient_contacts
    FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_care.protect_rows();

CREATE INDEX encounters_hospital_id_patient_id_opened_at_id_idx
    ON hospitalflow_care.encounters(hospital_id, patient_id, opened_at DESC, id DESC);
CREATE INDEX care_events_hospital_id_entity_entity_id_created_at_idx
    ON hospitalflow_care.care_events(hospital_id, entity, entity_id, created_at);

CREATE FUNCTION hospitalflow_care.require_patient_information_permission(h uuid, patient_key uuid, permission_code text)
RETURNS uuid LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid;
    granted_codes integer;
BEGIN
    PERFORM hospitalflow_care.require_self_service_patient(h, patient_key);
    SELECT m.membership_id INTO actor FROM hospitalflow_iam.own_active_hospital_memberships(h) m;

    -- Keep effective grants live while a read or a versioned write waits on other rows.
    -- The self-service helper already locks the hospital, profile, membership, patient and link.
    SELECT count(DISTINCT held.code) INTO granted_codes
    FROM (
        SELECT p.code FROM hospitalflow_iam.membership_roles a
        JOIN hospitalflow_iam.roles r ON (r.id, r.scope) = (a.role_id, a.role_scope)
        JOIN hospitalflow_iam.role_permissions rp ON rp.role_id = r.id
        JOIN hospitalflow_iam.permissions p ON p.id = rp.permission_id
        WHERE a.membership_id = actor AND a.revoked_at IS NULL AND r.scope = 'HOSPITAL'
            AND p.code IN ('identity.membership.read.self', permission_code)
        ORDER BY p.code, a.role_id
        FOR SHARE OF a, r, rp, p
    ) held;
    IF granted_codes <> 2 THEN
        RAISE EXCEPTION 'Patient self-service denied.' USING ERRCODE = '42501';
    END IF;
    RETURN actor;
END;
$$;

CREATE FUNCTION hospitalflow_care.read_own_patient_contact(h uuid, patient_key uuid)
RETURNS TABLE(telephone text, email text, version integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_care.require_patient_information_permission(h, patient_key, 'patient.contact.manage.self');
    RETURN QUERY SELECT c.telephone::text, c.email::text, COALESCE(c.version, 0)
    FROM hospitalflow_care.patients p
    LEFT JOIN hospitalflow_care.patient_contacts c ON (c.hospital_id, c.patient_id) = (p.hospital_id, p.id)
    WHERE p.hospital_id = h AND p.id = patient_key;
END;
$$;

CREATE FUNCTION hospitalflow_care.update_own_patient_contact(
    h uuid, patient_key uuid, expected_version integer, set_telephone boolean, telephone_value text,
    set_email boolean, email_value text
)
RETURNS TABLE(telephone text, email text, version integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid;
    prior hospitalflow_care.patient_contacts%ROWTYPE;
    next_telephone text;
    next_email text;
    next_version integer;
    changed_fields text[] := ARRAY[]::text[];
BEGIN
    actor := hospitalflow_care.require_patient_information_permission(h, patient_key, 'patient.contact.manage.self');
    IF expected_version IS NULL OR expected_version < 0
        OR set_telephone IS NULL OR set_email IS NULL OR NOT (set_telephone OR set_email)
        OR (NOT set_telephone AND telephone_value IS NOT NULL)
        OR (NOT set_email AND email_value IS NOT NULL)
        OR (telephone_value IS NOT NULL AND
            (length(telephone_value) > 16 OR telephone_value COLLATE "C" !~ '^[+][1-9][0-9]{1,14}$'))
        OR (email_value IS NOT NULL AND NOT hospitalflow_care.valid_patient_contact_email(email_value))
    THEN
        RAISE EXCEPTION 'Invalid patient contact update.' USING ERRCODE = '22023';
    END IF;

    SELECT c.* INTO prior FROM hospitalflow_care.patient_contacts c
    WHERE c.hospital_id = h AND c.patient_id = patient_key FOR UPDATE;
    IF COALESCE(prior.version, 0) <> expected_version THEN
        RAISE EXCEPTION 'Patient contact version conflict.' USING ERRCODE = '40001';
    END IF;

    next_telephone := CASE WHEN set_telephone THEN telephone_value ELSE prior.telephone END;
    next_email := CASE WHEN set_email THEN email_value ELSE prior.email END;
    IF next_telephone IS DISTINCT FROM prior.telephone THEN
        changed_fields := array_append(changed_fields, 'telephone');
    END IF;
    IF next_email IS DISTINCT FROM prior.email THEN
        changed_fields := array_append(changed_fields, 'email');
    END IF;
    IF cardinality(changed_fields) = 0 THEN
        RETURN QUERY SELECT next_telephone, next_email, expected_version;
        RETURN;
    END IF;
    IF expected_version = 2147483647 THEN
        RAISE EXCEPTION 'Patient contact version limit reached.' USING ERRCODE = '23514';
    END IF;
    next_version := expected_version + 1;

    IF prior.version IS NULL THEN
        INSERT INTO hospitalflow_care.patient_contacts (hospital_id, patient_id, telephone, email, version)
        VALUES (h, patient_key, next_telephone, next_email, next_version)
        ON CONFLICT ON CONSTRAINT patient_contacts_pkey DO NOTHING;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Patient contact version conflict.' USING ERRCODE = '40001';
        END IF;
    ELSE
        UPDATE hospitalflow_care.patient_contacts c
        SET telephone = next_telephone, email = next_email, version = next_version
        WHERE c.hospital_id = h AND c.patient_id = patient_key;
    END IF;

    INSERT INTO hospitalflow_care.care_events (hospital_id, entity, entity_id, action, actor_auth_user_id, details)
    VALUES (h, 'patients', patient_key, 'UPDATE', hospitalflow_iam.auth_subject(),
        jsonb_build_object('operation', 'patient.contact.update.self', 'membership_id', actor,
            'version', next_version, 'changed_fields', changed_fields, 'transaction', pg_current_xact_id()::text));
    RETURN QUERY SELECT next_telephone, next_email, next_version;
END;
$$;

-- The API uses this internal value to sign cursors for the current link incarnation.
CREATE FUNCTION hospitalflow_care.own_encounter_history_cursor_binding(h uuid, patient_key uuid)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE binding uuid;
BEGIN
    PERFORM hospitalflow_care.require_patient_information_permission(h, patient_key, 'encounter.history.read.self');
    SELECT l.id INTO STRICT binding FROM hospitalflow_care.patient_account_links l
    WHERE l.hospital_id = h AND l.patient_id = patient_key AND l.ended_at IS NULL;
    RETURN binding;
END;
$$;

CREATE FUNCTION hospitalflow_care.read_own_encounter_history(
    h uuid, patient_key uuid, encounter_state text, before_at timestamptz, before_id uuid, max_rows integer
)
RETURNS TABLE(encounter_id uuid, encounter_type text, status text, opened_at_utc text,
    activation_recorded_at_utc text, closed_at_utc text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_care.require_patient_information_permission(h, patient_key, 'encounter.history.read.self');
    PERFORM hospitalflow_care.check_self_service_page(before_at, before_id, max_rows);
    IF encounter_state IS NOT NULL AND encounter_state NOT IN ('REGISTERED', 'ACTIVE', 'COMPLETED', 'CANCELLED') THEN
        RAISE EXCEPTION 'Unsupported patient encounter state.' USING ERRCODE = '22023';
    END IF;

    RETURN QUERY SELECT page.id, page.encounter_type::text, page.status::text,
        to_char(page.opened_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        to_char(activation.recorded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        to_char(page.closed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
    FROM (
        SELECT e.id, e.encounter_type, e.status, e.opened_at, e.closed_at
        FROM hospitalflow_care.encounters e
        WHERE e.hospital_id = h AND e.patient_id = patient_key
            AND (encounter_state IS NULL OR e.status = encounter_state::hospitalflow_care.encounter_status)
            AND (before_at IS NULL OR (e.opened_at, e.id) < (before_at, before_id))
        ORDER BY e.opened_at DESC, e.id DESC LIMIT max_rows
    ) page
    LEFT JOIN LATERAL (
        SELECT a.created_at AS recorded_at
        FROM hospitalflow_care.care_events a
        WHERE a.hospital_id = h AND a.entity = 'encounters' AND a.entity_id = page.id
            AND a.action = 'UPDATE' AND a.details->>'previous_status' = 'REGISTERED'
            AND a.details->>'current_status' = 'ACTIVE'
        ORDER BY a.created_at LIMIT 1
    ) activation ON true
    ORDER BY page.opened_at DESC, page.id DESC;
END;
$$;

ALTER FUNCTION hospitalflow_care.valid_patient_contact_email(text) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_care.require_patient_information_permission(uuid, uuid, text) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_care.read_own_patient_contact(uuid, uuid) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_care.update_own_patient_contact(uuid, uuid, integer, boolean, text, boolean, text) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_care.own_encounter_history_cursor_binding(uuid, uuid) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_care.read_own_encounter_history(uuid, uuid, text, timestamptz, uuid, integer) OWNER TO CURRENT_USER;

REVOKE ALL ON FUNCTION hospitalflow_care.valid_patient_contact_email(text),
    hospitalflow_care.require_patient_information_permission(uuid, uuid, text),
    hospitalflow_care.read_own_patient_contact(uuid, uuid),
    hospitalflow_care.update_own_patient_contact(uuid, uuid, integer, boolean, text, boolean, text),
    hospitalflow_care.own_encounter_history_cursor_binding(uuid, uuid),
    hospitalflow_care.read_own_encounter_history(uuid, uuid, text, timestamptz, uuid, integer)
FROM PUBLIC, hospitalflow_runtime, hospitalflow_identity_sync, hospitalflow_notification_worker, anon, authenticated;

GRANT EXECUTE ON FUNCTION hospitalflow_care.read_own_patient_contact(uuid, uuid),
    hospitalflow_care.update_own_patient_contact(uuid, uuid, integer, boolean, text, boolean, text),
    hospitalflow_care.own_encounter_history_cursor_binding(uuid, uuid),
    hospitalflow_care.read_own_encounter_history(uuid, uuid, text, timestamptz, uuid, integer)
TO hospitalflow_runtime;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
        WHERE c.oid = 'hospitalflow_care.patient_contacts'::regclass AND a.grantee <> c.relowner
    ) OR EXISTS (
        SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a
        WHERE p.oid IN (
            'hospitalflow_care.valid_patient_contact_email(text)'::regprocedure,
            'hospitalflow_care.require_patient_information_permission(uuid,uuid,text)'::regprocedure,
            'hospitalflow_care.read_own_patient_contact(uuid,uuid)'::regprocedure,
            'hospitalflow_care.update_own_patient_contact(uuid,uuid,integer,boolean,text,boolean,text)'::regprocedure,
            'hospitalflow_care.own_encounter_history_cursor_binding(uuid,uuid)'::regprocedure,
            'hospitalflow_care.read_own_encounter_history(uuid,uuid,text,timestamptz,uuid,integer)'::regprocedure
        )
        AND a.grantee <> p.proowner
        AND (a.grantee <> 'hospitalflow_runtime'::regrole OR a.is_grantable OR NOT p.prosecdef)
    ) THEN
        RAISE EXCEPTION 'Unexpected default grants on patient information contracts.' USING ERRCODE = '42501';
    END IF;
END;
$$;

COMMIT;
