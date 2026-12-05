BEGIN;
SET LOCAL search_path = pg_catalog;

CREATE TABLE hospitalflow_iam.identity_subject_lifecycle (
    auth_user_id uuid PRIMARY KEY CHECK (auth_user_id <> '00000000-0000-0000-0000-000000000000'),
    profile_id uuid UNIQUE REFERENCES hospitalflow_iam.application_profiles(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    status hospitalflow_iam.profile_status NOT NULL,
    disabled_locked boolean NOT NULL,
    CHECK (profile_id IS NOT NULL OR disabled_locked),
    CHECK (NOT disabled_locked OR status = 'DISABLED')
);

INSERT INTO hospitalflow_iam.identity_subject_lifecycle (auth_user_id, profile_id, status, disabled_locked)
SELECT auth_user_id, id, status, status = 'DISABLED' FROM hospitalflow_iam.application_profiles;

CREATE TABLE hospitalflow_iam.identity_sync_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    source varchar(64) NOT NULL CHECK (source IN (
        'hospitalflow.identity.admin', 'hospitalflow.identity.revocation', 'hospitalflow.identity.legacy')),
    source_event_id uuid NOT NULL CHECK (source_event_id <> '00000000-0000-0000-0000-000000000000'),
    auth_user_id uuid NOT NULL CHECK (auth_user_id <> '00000000-0000-0000-0000-000000000000'),
    operation varchar(16) NOT NULL CHECK (operation IN ('provision', 'disable', 'update')),
    fingerprint bytea NOT NULL CHECK (octet_length(fingerprint) = 32),
    source_revision bigint CHECK (source_revision BETWEEN 1 AND 9007199254740991),
    occurred_at timestamptz(3),
    received_at timestamptz(3) NOT NULL,
    processed_at timestamptz(3) NOT NULL,
    outcome varchar(32) NOT NULL CHECK (outcome IN (
        'PROFILE_PRESENT', 'PROFILE_DISABLED', 'PROFILE_ALREADY_DISABLED', 'PROFILE_BLOCKED',
        'PROFILE_UPDATED', 'PROFILE_UNCHANGED', 'PROFILE_MISSING', 'EVENT_STALE', 'ORDERING_REQUIRED')),
    profile_id uuid REFERENCES hospitalflow_iam.application_profiles(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    audit_id uuid UNIQUE REFERENCES hospitalflow_iam.authorization_events(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    UNIQUE (source, source_event_id),
    CHECK (processed_at >= received_at),
    CHECK (audit_id IS NULL OR audit_id = id)
);
CREATE INDEX identity_sync_events_subject_order_idx
    ON hospitalflow_iam.identity_sync_events (source, auth_user_id, source_revision);

ALTER TABLE hospitalflow_iam.identity_subject_lifecycle ENABLE ROW LEVEL SECURITY;
ALTER TABLE hospitalflow_iam.identity_sync_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE hospitalflow_iam.identity_subject_lifecycle, hospitalflow_iam.identity_sync_events
    FROM PUBLIC, hospitalflow_runtime, hospitalflow_identity_sync, hospitalflow_notification_worker;

CREATE TRIGGER identity_sync_events_history BEFORE UPDATE OR DELETE ON hospitalflow_iam.identity_sync_events
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_iam.protect_identity_rows();
CREATE TRIGGER identity_sync_events_no_truncate BEFORE TRUNCATE ON hospitalflow_iam.identity_sync_events
    FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_iam.protect_identity_rows();

ALTER TABLE hospitalflow_iam.authorization_events DROP CONSTRAINT authorization_events_action_check;
ALTER TABLE hospitalflow_iam.authorization_events ADD CONSTRAINT authorization_events_action_check CHECK (action IN (
    'profile.disabled', 'profile.enabled', 'membership.created', 'membership.activated',
    'membership.suspended', 'membership.revoked', 'role.assigned', 'role.revoked',
    'permission.mapped', 'permission.unmapped', 'profile.created', 'profile.name_updated', 'profile.blocked'
));

CREATE FUNCTION hospitalflow_iam.record_profile_lifecycle()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    correlation uuid;
BEGIN
    INSERT INTO hospitalflow_iam.identity_subject_lifecycle AS state (auth_user_id, profile_id, status, disabled_locked)
    VALUES (NEW.auth_user_id, NEW.id, NEW.status, false)
    ON CONFLICT (auth_user_id) DO UPDATE SET status = EXCLUDED.status
    WHERE state.profile_id = EXCLUDED.profile_id AND (NOT state.disabled_locked OR EXCLUDED.status = 'DISABLED');

    IF NOT FOUND THEN
        RAISE EXCEPTION 'An effective identity deactivation prevents this profile change.' USING ERRCODE = '23514';
    END IF;

    IF TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM NEW.status THEN
        correlation := nullif(current_setting('hospitalflow.profile_lifecycle_audit_id', true), '')::uuid;
        INSERT INTO hospitalflow_iam.authorization_events (id, action, actor_auth_user_id, subject_id)
        VALUES (
            coalesce(correlation, gen_random_uuid()),
            CASE WHEN NEW.status = 'DISABLED' THEN 'profile.disabled' ELSE 'profile.enabled' END,
            CASE WHEN correlation IS NULL THEN hospitalflow_iam.auth_subject() END,
            NEW.id
        );
    END IF;
    RETURN NULL;
END;
$$;

DROP TRIGGER profiles_audit ON hospitalflow_iam.application_profiles;
CREATE TRIGGER profiles_audit AFTER INSERT OR UPDATE OF status ON hospitalflow_iam.application_profiles
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_iam.record_profile_lifecycle();

CREATE FUNCTION hospitalflow_iam.process_profile_sync_event(
    event_source text, event_key uuid, subject uuid, event_operation text,
    event_name text, revision bigint, occurrence_epoch bigint
)
RETURNS TABLE (outcome text, profile_id uuid, replayed boolean)
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    content_hash bytea;
    prior hospitalflow_iam.identity_sync_events%ROWTYPE;
    profile hospitalflow_iam.application_profiles%ROWTYPE;
    lifecycle hospitalflow_iam.identity_subject_lifecycle%ROWTYPE;
    internal_event uuid := gen_random_uuid();
    receipt timestamptz(3) := clock_timestamp();
    latest_revision bigint;
    result text;
    matched_profile uuid;
    audit_key uuid;
    audit_action text;
    previous_correlation text;
BEGIN
    IF current_setting('transaction_isolation') <> 'read committed' THEN
        RAISE EXCEPTION 'Identity synchronization requires READ COMMITTED.' USING ERRCODE = '0A000';
    END IF;
    IF subject IS NULL OR subject = '00000000-0000-0000-0000-000000000000'
       OR event_operation IS NULL OR event_operation NOT IN ('provision', 'disable', 'update')
       OR revision NOT BETWEEN 1 AND 9007199254740991
       OR occurrence_epoch NOT BETWEEN 0 AND 253402300799
       OR (event_operation = 'disable' AND event_name IS NOT NULL)
       OR (event_operation <> 'disable' AND (
           event_name IS NULL OR char_length(event_name) NOT BETWEEN 1 AND 120
           OR event_name ~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]'
       )) THEN
        RAISE EXCEPTION 'Invalid identity event.' USING ERRCODE = '22023';
    END IF;

    content_hash := sha256(convert_to(
        jsonb_build_array(1, subject, event_operation, event_name, revision, occurrence_epoch)::text, 'UTF8'
    ));
    IF event_source = 'hospitalflow.identity.legacy' THEN
        event_key := substr(encode(content_hash, 'hex'), 1, 32)::uuid;
    END IF;
    IF event_key IS NULL OR event_key = '00000000-0000-0000-0000-000000000000' THEN
        RAISE EXCEPTION 'Invalid identity event identifier.' USING ERRCODE = '22023';
    END IF;

    -- Distinct advisory key spaces for source/event identity and subject authority.
    PERFORM pg_advisory_xact_lock(hashtext('hospitalflow.identity.event:' || event_source), hashtext(event_key::text));
    SELECT e.* INTO prior FROM hospitalflow_iam.identity_sync_events e
    WHERE e.source = event_source AND e.source_event_id = event_key;
    IF FOUND THEN
        IF prior.fingerprint <> content_hash THEN
            RAISE EXCEPTION 'Identity event identifier has a conflicting payload.' USING ERRCODE = 'HF001';
        END IF;
        RETURN QUERY SELECT prior.outcome::text, prior.profile_id, true;
        RETURN;
    END IF;

    PERFORM pg_advisory_xact_lock(hashtextextended('hospitalflow.profile.lifecycle:' || subject::text, 0));
    SELECT p.* INTO profile FROM hospitalflow_iam.application_profiles p WHERE p.auth_user_id = subject FOR UPDATE;
    SELECT s.* INTO lifecycle FROM hospitalflow_iam.identity_subject_lifecycle s WHERE s.auth_user_id = subject;
    IF (profile.id IS NOT NULL AND (
           lifecycle.profile_id IS DISTINCT FROM profile.id OR lifecycle.status IS DISTINCT FROM profile.status
       )) OR (profile.id IS NULL AND lifecycle.profile_id IS NOT NULL) THEN
        RAISE EXCEPTION 'Application profile mapping is inconsistent.' USING ERRCODE = 'HF002';
    END IF;
    matched_profile := profile.id;

    SELECT max(e.source_revision) INTO latest_revision FROM hospitalflow_iam.identity_sync_events e
    WHERE e.source = event_source AND e.auth_user_id = subject AND e.source_revision IS NOT NULL;

    IF revision <= latest_revision THEN
        result := 'EVENT_STALE';
    ELSIF event_operation = 'disable' THEN
        IF lifecycle.disabled_locked THEN
            result := 'PROFILE_ALREADY_DISABLED';
        ELSIF profile.id IS NULL THEN
            INSERT INTO hospitalflow_iam.identity_subject_lifecycle (auth_user_id, status, disabled_locked)
            VALUES (subject, 'DISABLED', true) ON CONFLICT (auth_user_id) DO NOTHING;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'The identity state changed concurrently.' USING ERRCODE = '40001';
            END IF;
            audit_action := 'profile.blocked';
            result := 'PROFILE_DISABLED';
        ELSE
            IF profile.status = 'ACTIVE' THEN
                previous_correlation := current_setting('hospitalflow.profile_lifecycle_audit_id', true);
                PERFORM set_config('hospitalflow.profile_lifecycle_audit_id', internal_event::text, true);
                UPDATE hospitalflow_iam.application_profiles p SET status = 'DISABLED' WHERE p.id = profile.id;
                PERFORM set_config('hospitalflow.profile_lifecycle_audit_id', coalesce(previous_correlation, ''), true);
                audit_key := internal_event;
                result := 'PROFILE_DISABLED';
            ELSE
                audit_action := 'profile.blocked';
                result := 'PROFILE_ALREADY_DISABLED';
            END IF;
            UPDATE hospitalflow_iam.identity_subject_lifecycle s SET disabled_locked = true
            WHERE s.auth_user_id = subject;
        END IF;
    ELSIF lifecycle.status = 'DISABLED' THEN
        result := 'PROFILE_BLOCKED';
    ELSIF event_operation = 'provision' THEN
        IF profile.id IS NOT NULL THEN
            result := 'PROFILE_PRESENT';
        ELSIF revision IS NULL AND latest_revision IS NOT NULL THEN
            result := 'ORDERING_REQUIRED';
        ELSE
            INSERT INTO hospitalflow_iam.application_profiles AS p (auth_user_id, display_name)
            VALUES (subject, event_name) ON CONFLICT (auth_user_id) DO NOTHING
            RETURNING p.id INTO matched_profile;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'The identity state changed concurrently.' USING ERRCODE = '40001';
            END IF;
            audit_action := 'profile.created';
            result := 'PROFILE_PRESENT';
        END IF;
    ELSIF revision IS NULL THEN
        result := 'ORDERING_REQUIRED';
    ELSIF profile.id IS NULL THEN
        result := 'PROFILE_MISSING';
    ELSIF profile.display_name = event_name THEN
        result := 'PROFILE_UNCHANGED';
    ELSE
        UPDATE hospitalflow_iam.application_profiles p SET display_name = event_name WHERE p.id = profile.id;
        audit_action := 'profile.name_updated';
        result := 'PROFILE_UPDATED';
    END IF;

    IF audit_action IS NOT NULL THEN
        INSERT INTO hospitalflow_iam.authorization_events (id, action, subject_id)
        VALUES (internal_event, audit_action, coalesce(matched_profile, subject));
        audit_key := internal_event;
    END IF;

    INSERT INTO hospitalflow_iam.identity_sync_events (
        id, source, source_event_id, auth_user_id, operation, fingerprint, source_revision, occurred_at,
        received_at, processed_at, outcome, profile_id, audit_id
    ) VALUES (
        internal_event, event_source, event_key, subject, event_operation, content_hash,
        revision, to_timestamp(occurrence_epoch::double precision), receipt,
        greatest(receipt, clock_timestamp()), result, matched_profile, audit_key
    );
    RETURN QUERY SELECT result, matched_profile, false;
END;
$$;

CREATE FUNCTION hospitalflow_iam.apply_profile_sync_event(
    event_source text, event_key uuid, subject uuid, event_operation text,
    event_name text, revision bigint, occurrence_epoch bigint
)
RETURNS TABLE (outcome text, profile_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF event_source IS NULL OR event_source NOT IN ('hospitalflow.identity.admin', 'hospitalflow.identity.revocation')
       OR (event_source = 'hospitalflow.identity.revocation' AND event_operation IS DISTINCT FROM 'disable') THEN
        RAISE EXCEPTION 'This source cannot apply the requested identity operation.' USING ERRCODE = '42501';
    END IF;
    RETURN QUERY
    SELECT applied.outcome, applied.profile_id
    FROM hospitalflow_iam.process_profile_sync_event(event_source, event_key, subject, event_operation,
        event_name, revision, occurrence_epoch) applied;
END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_iam.provision_verified_profile(subject uuid, name text)
RETURNS uuid LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT applied.profile_id FROM hospitalflow_iam.process_profile_sync_event(
        'hospitalflow.identity.legacy', NULL, subject, 'provision', name, NULL, NULL
    ) applied
$$;

CREATE OR REPLACE FUNCTION hospitalflow_iam.disable_verified_profile(subject uuid)
RETURNS boolean LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT applied.outcome = 'PROFILE_DISABLED' AND applied.profile_id IS NOT NULL AND NOT applied.replayed
    FROM hospitalflow_iam.process_profile_sync_event(
        'hospitalflow.identity.legacy', NULL, subject, 'disable', NULL, NULL, NULL
    ) applied
$$;

CREATE FUNCTION hospitalflow_iam.own_profile_status()
RETURNS TABLE (status text, profile_id uuid, display_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE
        WHEN p.id IS NULL AND s.auth_user_id IS NULL THEN 'MISSING'
        WHEN p.id IS NULL AND s.profile_id IS NULL AND s.status = 'DISABLED' AND s.disabled_locked THEN 'DISABLED'
        WHEN p.id IS DISTINCT FROM s.profile_id OR p.status IS DISTINCT FROM s.status THEN 'CONFLICT'
        ELSE p.status::text END,
        CASE WHEN p.status = 'ACTIVE' AND s.status = 'ACTIVE' AND p.id = s.profile_id THEN p.id END,
        CASE WHEN p.status = 'ACTIVE' AND s.status = 'ACTIVE' AND p.id = s.profile_id THEN p.display_name::text END
    FROM (SELECT hospitalflow_iam.auth_subject() AS id) actor
    LEFT JOIN hospitalflow_iam.application_profiles p ON p.auth_user_id = actor.id
    LEFT JOIN hospitalflow_iam.identity_subject_lifecycle s ON s.auth_user_id = actor.id
    WHERE actor.id IS NOT NULL
$$;

REVOKE ALL ON FUNCTION hospitalflow_iam.record_profile_lifecycle(),
    hospitalflow_iam.process_profile_sync_event(text, uuid, uuid, text, text, bigint, bigint),
    hospitalflow_iam.apply_profile_sync_event(text, uuid, uuid, text, text, bigint, bigint),
    hospitalflow_iam.own_profile_status() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION hospitalflow_iam.apply_profile_sync_event(text, uuid, uuid, text, text, bigint, bigint)
    TO hospitalflow_identity_sync;
GRANT EXECUTE ON FUNCTION hospitalflow_iam.own_profile_status() TO hospitalflow_runtime;

COMMIT;
