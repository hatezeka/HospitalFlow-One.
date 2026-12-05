BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

CREATE FUNCTION hospitalflow_care.own_verified_patient_context(target_hospital uuid, target_patient uuid)
RETURNS TABLE (patient_id uuid)
LANGUAGE plpgsql VOLATILE STRICT SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    membership_key uuid;
    patient_key uuid;
BEGIN
    -- Lock eligibility in the established IAM path before touching Care rows.
    -- The membership routine returns no rows in a read-only transaction.
    SELECT own.membership_id INTO membership_key
    FROM hospitalflow_iam.own_active_hospital_memberships(target_hospital) own;

    IF membership_key IS NULL OR NOT hospitalflow_iam.has_hospital_permission(
        target_hospital, 'identity.membership.read.self'
    ) THEN
        RETURN;
    END IF;

    SELECT p.id INTO patient_key
    FROM hospitalflow_care.patients p
    JOIN hospitalflow_care.patient_account_links l
        ON l.hospital_id = p.hospital_id AND l.patient_id = p.id
    JOIN hospitalflow_iam.hospital_memberships m
        ON m.id = membership_key AND m.hospital_id = l.hospital_id AND m.profile_id = l.profile_id
    WHERE p.hospital_id = target_hospital AND p.id = target_patient
        AND p.status = 'ACTIVE' AND p.identity_status = 'VERIFIED'
        AND l.ended_at IS NULL
    FOR SHARE OF p, l;

    -- At READ COMMITTED the grant can change while waiting for the Care locks.
    -- Check it with the link and patient locked before returning the projection.
    IF patient_key IS NOT NULL AND hospitalflow_iam.has_hospital_permission(
        target_hospital, 'identity.membership.read.self'
    ) THEN
        RETURN QUERY SELECT patient_key;
    END IF;
END;
$$;

ALTER FUNCTION hospitalflow_care.own_verified_patient_context(uuid, uuid) OWNER TO CURRENT_USER;
REVOKE ALL ON FUNCTION hospitalflow_care.own_verified_patient_context(uuid, uuid)
    FROM PUBLIC, hospitalflow_runtime, hospitalflow_identity_sync, hospitalflow_notification_worker, anon, authenticated;
GRANT EXECUTE ON FUNCTION hospitalflow_care.own_verified_patient_context(uuid, uuid)
    TO hospitalflow_runtime;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM pg_catalog.pg_proc p
        CROSS JOIN LATERAL pg_catalog.aclexplode(p.proacl) entry
        WHERE p.oid = 'hospitalflow_care.own_verified_patient_context(uuid,uuid)'::pg_catalog.regprocedure
            AND entry.grantee NOT IN (p.proowner, 'hospitalflow_runtime'::pg_catalog.regrole)
    ) THEN
        RAISE EXCEPTION 'Unexpected default grants on patient self-access.' USING ERRCODE = '42501';
    END IF;
END;
$$;

COMMIT;
