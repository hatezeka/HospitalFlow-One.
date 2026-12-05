BEGIN;
SET LOCAL search_path = pg_catalog;

DO $$
BEGIN
    IF (SELECT count(*) FROM pg_roles
        WHERE rolname IN ('hospitalflow_runtime', 'hospitalflow_identity_sync')
          AND rolcanlogin
          AND NOT has_database_privilege(oid, current_database(), 'CREATE')
          AND NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication)
          AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member = pg_roles.oid)
          AND NOT pg_has_role(oid, CURRENT_USER::regrole, 'MEMBER')
          AND NOT pg_has_role(oid, (SELECT datdba FROM pg_database WHERE datname = current_database()), 'MEMBER')) <> 2
       OR pg_has_role('hospitalflow_runtime', 'hospitalflow_identity_sync', 'MEMBER')
       OR pg_has_role('hospitalflow_identity_sync', 'hospitalflow_runtime', 'MEMBER') THEN
        RAISE EXCEPTION 'Provision two independent, least-privilege HospitalFlow roles before deploying IAM.';
    END IF;
END;
$$;

CREATE SCHEMA hospitalflow_iam;
CREATE TYPE hospitalflow_iam.profile_status AS ENUM ('ACTIVE', 'DISABLED');
CREATE TYPE hospitalflow_iam.membership_status AS ENUM ('PENDING', 'ACTIVE', 'SUSPENDED', 'REVOKED');
CREATE TYPE hospitalflow_iam.role_scope AS ENUM ('HOSPITAL', 'PLATFORM');

CREATE TABLE hospitalflow_iam.application_profiles (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    auth_user_id uuid NOT NULL UNIQUE CHECK (auth_user_id <> '00000000-0000-0000-0000-000000000000'),
    display_name varchar(120) NOT NULL CHECK (display_name <> '' AND display_name !~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]'),
    status hospitalflow_iam.profile_status NOT NULL DEFAULT 'ACTIVE',
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (created_at <= updated_at)
);

CREATE TABLE hospitalflow_iam.roles (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code varchar(48) NOT NULL UNIQUE CHECK (code COLLATE "C" ~ '^[A-Z][A-Z0-9_]+$'),
    description varchar(160) NOT NULL CHECK (btrim(description) <> ''),
    scope hospitalflow_iam.role_scope NOT NULL,
    CONSTRAINT roles_id_scope_key UNIQUE (id, scope)
);

CREATE TABLE hospitalflow_iam.permissions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code varchar(96) NOT NULL UNIQUE CHECK (code COLLATE "C" ~ '^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)+$'),
    description varchar(160) NOT NULL CHECK (btrim(description) <> '')
);

CREATE TABLE hospitalflow_iam.role_permissions (
    role_id uuid NOT NULL,
    permission_id uuid NOT NULL,
    PRIMARY KEY (role_id, permission_id),
    FOREIGN KEY (role_id) REFERENCES hospitalflow_iam.roles(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (permission_id) REFERENCES hospitalflow_iam.permissions(id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX role_permissions_permission_id_idx ON hospitalflow_iam.role_permissions(permission_id);

CREATE TABLE hospitalflow_iam.hospital_memberships (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    profile_id uuid NOT NULL REFERENCES hospitalflow_iam.application_profiles(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    status hospitalflow_iam.membership_status NOT NULL DEFAULT 'PENDING',
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT hospital_memberships_hospital_id_profile_id_key UNIQUE (hospital_id, profile_id),
    CHECK (created_at <= updated_at)
);
CREATE INDEX hospital_memberships_profile_id_idx ON hospitalflow_iam.hospital_memberships(profile_id);

CREATE TABLE hospitalflow_iam.membership_roles (
    membership_id uuid NOT NULL REFERENCES hospitalflow_iam.hospital_memberships(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    role_id uuid NOT NULL,
    role_scope hospitalflow_iam.role_scope NOT NULL DEFAULT 'HOSPITAL' CHECK (role_scope = 'HOSPITAL'),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    revoked_at timestamptz(3),
    PRIMARY KEY (membership_id, role_id),
    FOREIGN KEY (role_id, role_scope) REFERENCES hospitalflow_iam.roles(id, scope) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (revoked_at IS NULL OR revoked_at >= created_at)
);
CREATE INDEX membership_roles_role_id_role_scope_idx ON hospitalflow_iam.membership_roles(role_id, role_scope);

CREATE TABLE hospitalflow_iam.authorization_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    action varchar(48) NOT NULL CHECK (action IN (
        'profile.disabled', 'profile.enabled', 'membership.created', 'membership.activated',
        'membership.suspended', 'membership.revoked', 'role.assigned', 'role.revoked',
        'permission.mapped', 'permission.unmapped')),
    actor_auth_user_id uuid,
    hospital_id uuid,
    subject_id uuid NOT NULL,
    related_id uuid,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX authorization_events_hospital_id_created_at_idx
    ON hospitalflow_iam.authorization_events(hospital_id, created_at);

CREATE FUNCTION hospitalflow_iam.auth_subject()
RETURNS uuid LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN subject ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
                THEN subject::uuid END
    FROM (SELECT current_setting('hospitalflow.auth_user_id', true) AS subject) AS context;
$$;

CREATE FUNCTION hospitalflow_iam.protect_identity_rows()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
        RAISE EXCEPTION 'Authorization history must be retained.' USING ERRCODE = '23514';
    END IF;

    IF TG_TABLE_NAME = 'role_permissions' THEN
        RAISE EXCEPTION 'Replace role-permission mappings with audited delete and insert operations.' USING ERRCODE = '23514';
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF TG_TABLE_NAME = 'hospital_memberships' THEN
            IF NEW.status NOT IN ('PENDING', 'ACTIVE') THEN
                RAISE EXCEPTION 'New membership must be pending or active.' USING ERRCODE = '23514';
            END IF;
        ELSIF NEW.revoked_at IS NOT NULL THEN
            RAISE EXCEPTION 'New role assignment cannot start revoked.' USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
    END IF;

    IF TG_TABLE_NAME = 'application_profiles' THEN
        IF (OLD.id, OLD.auth_user_id) IS DISTINCT FROM (NEW.id, NEW.auth_user_id) THEN
            RAISE EXCEPTION 'Application identity is immutable.' USING ERRCODE = '23514';
        END IF;
    ELSIF TG_TABLE_NAME = 'hospital_memberships' THEN
        IF (OLD.id, OLD.hospital_id, OLD.profile_id) IS DISTINCT FROM (NEW.id, NEW.hospital_id, NEW.profile_id)
           OR (OLD.status <> NEW.status AND NOT (
                (OLD.status = 'PENDING' AND NEW.status IN ('ACTIVE', 'REVOKED')) OR
                (OLD.status = 'ACTIVE' AND NEW.status IN ('SUSPENDED', 'REVOKED')) OR
                (OLD.status = 'SUSPENDED' AND NEW.status IN ('ACTIVE', 'REVOKED'))
           )) THEN
            RAISE EXCEPTION 'Invalid membership transition or identity change.' USING ERRCODE = '23514';
        END IF;
    ELSIF TG_TABLE_NAME = 'membership_roles' THEN
        IF (OLD.membership_id, OLD.role_id, OLD.role_scope, OLD.created_at)
            IS DISTINCT FROM (NEW.membership_id, NEW.role_id, NEW.role_scope, NEW.created_at) THEN
            RAISE EXCEPTION 'Role assignment identity is immutable.' USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
    ELSE
        RAISE EXCEPTION 'Authorization events are append-only.' USING ERRCODE = '23514';
    END IF;

    NEW.created_at := OLD.created_at;
    NEW.updated_at := GREATEST(OLD.updated_at, statement_timestamp());
    RETURN NEW;
END;
$$;

CREATE TRIGGER profiles_protect BEFORE UPDATE OR DELETE ON hospitalflow_iam.application_profiles
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_iam.protect_identity_rows();
CREATE TRIGGER memberships_protect BEFORE INSERT OR UPDATE OR DELETE ON hospitalflow_iam.hospital_memberships
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_iam.protect_identity_rows();
CREATE TRIGGER assignments_protect BEFORE INSERT OR UPDATE OR DELETE ON hospitalflow_iam.membership_roles
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_iam.protect_identity_rows();
CREATE TRIGGER permission_mapping_requires_replacement
    BEFORE UPDATE OR TRUNCATE ON hospitalflow_iam.role_permissions
    FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_iam.protect_identity_rows();
CREATE TRIGGER audit_protect BEFORE UPDATE OR DELETE ON hospitalflow_iam.authorization_events
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_iam.protect_identity_rows();
CREATE TRIGGER audit_no_truncate BEFORE TRUNCATE ON hospitalflow_iam.authorization_events
    FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_iam.protect_identity_rows();

CREATE FUNCTION hospitalflow_iam.record_authorization_event()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    event_action text;
    event_hospital uuid;
    event_subject uuid;
    event_related uuid;
BEGIN
    CASE TG_TABLE_NAME
    WHEN 'application_profiles' THEN
        IF OLD.status = NEW.status THEN RETURN NULL; END IF;
        event_action := CASE WHEN NEW.status = 'DISABLED' THEN 'profile.disabled' ELSE 'profile.enabled' END;
        event_subject := NEW.id;
    WHEN 'hospital_memberships' THEN
        IF TG_OP = 'UPDATE' AND OLD.status = NEW.status THEN RETURN NULL; END IF;
        event_action := CASE NEW.status
            WHEN 'ACTIVE' THEN 'membership.activated'
            WHEN 'SUSPENDED' THEN 'membership.suspended'
            WHEN 'REVOKED' THEN 'membership.revoked'
            ELSE 'membership.created' END;
        event_hospital := NEW.hospital_id;
        event_subject := NEW.id;
        event_related := NEW.profile_id;
    WHEN 'membership_roles' THEN
        IF TG_OP = 'UPDATE' AND (OLD.revoked_at IS NULL) = (NEW.revoked_at IS NULL) THEN RETURN NULL; END IF;
        event_action := CASE WHEN NEW.revoked_at IS NULL THEN 'role.assigned' ELSE 'role.revoked' END;
        SELECT hospital_id INTO event_hospital FROM hospitalflow_iam.hospital_memberships WHERE id = NEW.membership_id;
        event_subject := NEW.membership_id;
        event_related := NEW.role_id;
    WHEN 'role_permissions' THEN
        IF TG_OP = 'DELETE' THEN
            event_action := 'permission.unmapped';
            event_subject := OLD.role_id;
            event_related := OLD.permission_id;
        ELSE
            event_action := 'permission.mapped';
            event_subject := NEW.role_id;
            event_related := NEW.permission_id;
        END IF;
    END CASE;
    INSERT INTO hospitalflow_iam.authorization_events (action, actor_auth_user_id, hospital_id, subject_id, related_id)
    VALUES (event_action, hospitalflow_iam.auth_subject(), event_hospital, event_subject, event_related);
    RETURN NULL;
END;
$$;

CREATE TRIGGER profiles_audit AFTER UPDATE ON hospitalflow_iam.application_profiles
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_iam.record_authorization_event();
CREATE TRIGGER memberships_audit AFTER INSERT OR UPDATE ON hospitalflow_iam.hospital_memberships
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_iam.record_authorization_event();
CREATE TRIGGER assignments_audit AFTER INSERT OR UPDATE ON hospitalflow_iam.membership_roles
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_iam.record_authorization_event();
CREATE TRIGGER permissions_audit AFTER INSERT OR DELETE ON hospitalflow_iam.role_permissions
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_iam.record_authorization_event();

CREATE FUNCTION hospitalflow_iam.has_hospital_permission(target_hospital uuid, required_permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (
        SELECT 1
        FROM hospitalflow_iam.application_profiles p
        JOIN hospitalflow_iam.hospital_memberships m ON m.profile_id = p.id
        JOIN hospitalflow.hospitals h ON h.id = m.hospital_id
        JOIN hospitalflow_iam.membership_roles a ON a.membership_id = m.id
        JOIN hospitalflow_iam.roles r ON r.id = a.role_id AND r.scope = a.role_scope
        JOIN hospitalflow_iam.role_permissions rp ON rp.role_id = r.id
        JOIN hospitalflow_iam.permissions perm ON perm.id = rp.permission_id
        WHERE p.auth_user_id = hospitalflow_iam.auth_subject()
          AND p.status = 'ACTIVE' AND m.status = 'ACTIVE' AND h.status = 'ACTIVE'
          AND m.hospital_id = target_hospital AND a.revoked_at IS NULL
          AND r.scope = 'HOSPITAL' AND perm.code = required_permission
    );
$$;

CREATE FUNCTION hospitalflow_iam.provision_verified_profile(subject uuid, name text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE profile uuid;
BEGIN
    INSERT INTO hospitalflow_iam.application_profiles (auth_user_id, display_name)
    VALUES (subject, name) ON CONFLICT (auth_user_id) DO NOTHING;
    SELECT id INTO STRICT profile FROM hospitalflow_iam.application_profiles WHERE auth_user_id = subject;
    RETURN profile;
END;
$$;

CREATE FUNCTION hospitalflow_iam.disable_verified_profile(subject uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    -- The sync role represents a trusted service, never a client-supplied actor.
    PERFORM set_config('hospitalflow.auth_user_id', '', true);
    UPDATE hospitalflow_iam.application_profiles SET status = 'DISABLED'
    WHERE auth_user_id = subject AND status = 'ACTIVE';
    RETURN FOUND;
END;
$$;

CREATE FUNCTION hospitalflow_iam.set_membership_role(target_membership uuid, requested_role text, make_active boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    target_hospital uuid;
    target_subject uuid;
    target_role uuid;
BEGIN
    SELECT m.hospital_id, p.auth_user_id INTO target_hospital, target_subject
    FROM hospitalflow_iam.hospital_memberships m
    JOIN hospitalflow_iam.application_profiles p ON p.id = m.profile_id
    JOIN hospitalflow.hospitals h ON h.id = m.hospital_id
    WHERE m.id = target_membership AND h.status = 'ACTIVE'
      AND (make_active = false OR (m.status = 'ACTIVE' AND p.status = 'ACTIVE'))
    FOR SHARE OF m, p, h;

    SELECT id INTO target_role FROM hospitalflow_iam.roles
    WHERE code = requested_role AND scope = 'HOSPITAL' AND code <> 'HOSPITAL_ADMIN';

    IF target_role IS NULL OR make_active IS NULL
       OR hospitalflow_iam.auth_subject() IS NOT DISTINCT FROM target_subject
       OR NOT hospitalflow_iam.has_hospital_permission(target_hospital,
           CASE WHEN make_active THEN 'identity.role.assign' ELSE 'identity.role.revoke' END) THEN
        RAISE EXCEPTION 'Role operation denied.' USING ERRCODE = '42501';
    END IF;

    IF make_active THEN
        INSERT INTO hospitalflow_iam.membership_roles (membership_id, role_id)
        VALUES (target_membership, target_role)
        ON CONFLICT (membership_id, role_id) DO UPDATE SET revoked_at = NULL
        WHERE membership_roles.revoked_at IS NOT NULL;
    ELSE
        UPDATE hospitalflow_iam.membership_roles SET revoked_at = GREATEST(created_at, statement_timestamp())
        WHERE membership_id = target_membership AND role_id = target_role AND revoked_at IS NULL;
    END IF;
    RETURN FOUND;
END;
$$;

ALTER TABLE hospitalflow_iam.application_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE hospitalflow_iam.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE hospitalflow_iam.permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE hospitalflow_iam.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE hospitalflow_iam.hospital_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE hospitalflow_iam.membership_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE hospitalflow_iam.authorization_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY profiles_read_self ON hospitalflow_iam.application_profiles
    FOR SELECT TO hospitalflow_runtime
    USING (auth_user_id = hospitalflow_iam.auth_subject() AND status = 'ACTIVE');

CREATE POLICY memberships_read_authorized ON hospitalflow_iam.hospital_memberships
    FOR SELECT TO hospitalflow_runtime
    USING (
        hospitalflow_iam.has_hospital_permission(hospital_id, 'identity.membership.read')
        OR (hospitalflow_iam.has_hospital_permission(hospital_id, 'identity.membership.read.self')
            AND EXISTS (SELECT 1 FROM hospitalflow_iam.application_profiles p WHERE p.id = profile_id))
    );

REVOKE ALL ON SCHEMA hospitalflow_iam FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA hospitalflow_iam FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hospitalflow_iam FROM PUBLIC;
REVOKE ALL ON TYPE hospitalflow_iam.profile_status, hospitalflow_iam.membership_status, hospitalflow_iam.role_scope FROM PUBLIC;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM (
            SELECT nspacl AS acl FROM pg_namespace WHERE oid = 'hospitalflow_iam'::regnamespace
            UNION ALL SELECT relacl FROM pg_class WHERE relnamespace = 'hospitalflow_iam'::regnamespace
            UNION ALL SELECT proacl FROM pg_proc WHERE pronamespace = 'hospitalflow_iam'::regnamespace
            UNION ALL SELECT typacl FROM pg_type WHERE typnamespace = 'hospitalflow_iam'::regnamespace
        ) o CROSS JOIN LATERAL aclexplode(o.acl) a
        WHERE a.grantee <> CURRENT_USER::regrole::oid
    ) THEN
        RAISE EXCEPTION 'IAM requires owner-only default privileges.';
    END IF;
END;
$$;

GRANT USAGE ON SCHEMA hospitalflow_iam TO hospitalflow_runtime, hospitalflow_identity_sync;
GRANT SELECT ON hospitalflow_iam.application_profiles, hospitalflow_iam.hospital_memberships TO hospitalflow_runtime;
GRANT EXECUTE ON FUNCTION hospitalflow_iam.auth_subject(), hospitalflow_iam.has_hospital_permission(uuid, text),
    hospitalflow_iam.set_membership_role(uuid, text, boolean) TO hospitalflow_runtime;
GRANT EXECUTE ON FUNCTION hospitalflow_iam.provision_verified_profile(uuid, text),
    hospitalflow_iam.disable_verified_profile(uuid) TO hospitalflow_identity_sync;

INSERT INTO hospitalflow_iam.roles (code, description, scope) VALUES
    ('PATIENT', 'Patient', 'HOSPITAL'),
    ('DOCTOR', 'Doctor', 'HOSPITAL'),
    ('NURSE', 'Nurse', 'HOSPITAL'),
    ('HEAD_NURSE', 'Head nurse', 'HOSPITAL'),
    ('RECEPTIONIST', 'Receptionist', 'HOSPITAL'),
    ('CLEANER', 'Cleaner', 'HOSPITAL'),
    ('CLEANING_SUPERVISOR', 'Cleaning supervisor', 'HOSPITAL'),
    ('AMBULANCE_DRIVER', 'Ambulance driver', 'HOSPITAL'),
    ('PARAMEDIC', 'Paramedic', 'HOSPITAL'),
    ('EMERGENCY_DISPATCHER', 'Emergency dispatcher', 'HOSPITAL'),
    ('EMERGENCY_DOCTOR', 'Emergency doctor', 'HOSPITAL'),
    ('EMERGENCY_NURSE', 'Emergency nurse', 'HOSPITAL'),
    ('TRANSPORT_COORDINATOR', 'Transport coordinator', 'HOSPITAL'),
    ('TRANSPORT_STAFF', 'Transport staff', 'HOSPITAL'),
    ('LABORATORY_STAFF', 'Laboratory staff', 'HOSPITAL'),
    ('RADIOLOGY_STAFF', 'Radiology staff', 'HOSPITAL'),
    ('PHARMACIST', 'Pharmacist', 'HOSPITAL'),
    ('NUTRITION_STAFF', 'Nutrition staff', 'HOSPITAL'),
    ('MAINTENANCE_STAFF', 'Maintenance staff', 'HOSPITAL'),
    ('DEPARTMENT_ADMIN', 'Department admin', 'HOSPITAL'),
    ('HOSPITAL_ADMIN', 'Hospital admin', 'HOSPITAL'),
    ('SUPER_ADMIN', 'Super admin', 'PLATFORM'),
    ('AUDITOR', 'Auditor', 'PLATFORM');

INSERT INTO hospitalflow_iam.permissions (code, description) VALUES
    ('identity.profile.read.self', 'Read own active profile'),
    ('identity.profile.update.self', 'Update own display name'),
    ('identity.membership.read.self', 'Read own hospital membership'),
    ('identity.membership.read', 'Read membership in the current hospital'),
    ('identity.membership.manage', 'Manage hospital membership lifecycle'),
    ('identity.role.read', 'Read role definitions'),
    ('identity.role.assign', 'Assign a delegable hospital role'),
    ('identity.role.revoke', 'Revoke a delegable hospital role'),
    ('identity.permission.read', 'Read permission definitions'),
    ('organization.hospital.read', 'Read the current hospital'),
    ('organization.hospital.manage', 'Manage the hospital organization'),
    ('audit.authorization.read', 'Read authorization history');

-- Seed only foundation permissions. Platform roles have no assignments or grants.
INSERT INTO hospitalflow_iam.role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM hospitalflow_iam.roles r CROSS JOIN hospitalflow_iam.permissions p
WHERE r.scope = 'HOSPITAL' AND (
    p.code IN ('identity.profile.read.self', 'identity.membership.read.self', 'organization.hospital.read')
    OR (r.code = 'HOSPITAL_ADMIN' AND p.code IN ('identity.membership.read', 'identity.role.assign', 'identity.role.revoke'))
);

COMMIT;
