BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

CREATE FUNCTION hospitalflow_iam.own_active_hospital_memberships(target_hospital uuid)
RETURNS TABLE (hospital_id uuid, membership_id uuid)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF pg_catalog.current_setting('transaction_read_only') = 'on' THEN
        RETURN;
    END IF;

    -- Match the active profile and its authoritative lifecycle row for the transaction subject.
    -- Share locks let callers keep the eligibility decision through the protected transaction.
    RETURN QUERY
    SELECT h.id, m.id
    FROM hospitalflow.hospitals h
    JOIN hospitalflow_iam.hospital_memberships m ON m.hospital_id = h.id
    JOIN hospitalflow_iam.application_profiles p ON p.id = m.profile_id
    JOIN hospitalflow_iam.identity_subject_lifecycle s
        ON s.auth_user_id = p.auth_user_id AND s.profile_id = p.id
    WHERE p.auth_user_id = hospitalflow_iam.auth_subject()
        AND p.status = 'ACTIVE' AND s.status = 'ACTIVE'
        AND h.status = 'ACTIVE' AND m.status = 'ACTIVE'
        AND (target_hospital IS NULL OR h.id = target_hospital)
    ORDER BY h.id
    FOR SHARE OF h, m, p, s;
END;
$$;

-- The migration owner has the existing write and row-lock privileges on these tables.
ALTER FUNCTION hospitalflow_iam.own_active_hospital_memberships(uuid) OWNER TO CURRENT_USER;
REVOKE ALL ON FUNCTION hospitalflow_iam.own_active_hospital_memberships(uuid)
    FROM PUBLIC, hospitalflow_identity_sync, hospitalflow_notification_worker;
GRANT EXECUTE ON FUNCTION hospitalflow_iam.own_active_hospital_memberships(uuid)
    TO hospitalflow_runtime;

COMMIT;
