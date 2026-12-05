BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

CREATE SCHEMA hospitalflow_org;
CREATE TYPE hospitalflow_org.organization_status AS ENUM ('ACTIVE', 'INACTIVE');
CREATE TYPE hospitalflow_org.room_type AS ENUM (
    'INPATIENT', 'EXAMINATION', 'EMERGENCY_TREATMENT', 'LABORATORY',
    'RADIOLOGY', 'ADMINISTRATIVE', 'STORAGE', 'OTHER'
);

CREATE TABLE hospitalflow_org.buildings (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    code varchar(32) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
    name varchar(160) NOT NULL CHECK (name <> '' AND name !~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]'),
    status hospitalflow_org.organization_status NOT NULL DEFAULT 'ACTIVE',
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (created_at <= updated_at),
    FOREIGN KEY (hospital_id) REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT buildings_hospital_id_id_key UNIQUE (hospital_id, id),
    CONSTRAINT buildings_hospital_id_code_key UNIQUE (hospital_id, code)
);

CREATE TABLE hospitalflow_org.floors (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    building_id uuid NOT NULL,
    floor_number smallint NOT NULL,
    name varchar(160) NOT NULL CHECK (name <> '' AND name !~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]'),
    status hospitalflow_org.organization_status NOT NULL DEFAULT 'ACTIVE',
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (created_at <= updated_at),
    FOREIGN KEY (hospital_id, building_id) REFERENCES hospitalflow_org.buildings(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT floors_hospital_id_id_key UNIQUE (hospital_id, id),
    CONSTRAINT floors_hospital_id_building_id_floor_number_key UNIQUE (hospital_id, building_id, floor_number)
);

CREATE TABLE hospitalflow_org.departments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    code varchar(32) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
    name varchar(160) NOT NULL CHECK (name <> '' AND name !~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]'),
    status hospitalflow_org.organization_status NOT NULL DEFAULT 'ACTIVE',
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (created_at <= updated_at),
    FOREIGN KEY (hospital_id) REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT departments_hospital_id_id_key UNIQUE (hospital_id, id),
    CONSTRAINT departments_hospital_id_code_key UNIQUE (hospital_id, code)
);

CREATE TABLE hospitalflow_org.wards (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    department_id uuid NOT NULL,
    code varchar(32) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
    name varchar(160) NOT NULL CHECK (name <> '' AND name !~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]'),
    status hospitalflow_org.organization_status NOT NULL DEFAULT 'ACTIVE',
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (created_at <= updated_at),
    FOREIGN KEY (hospital_id, department_id) REFERENCES hospitalflow_org.departments(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT wards_hospital_id_department_id_id_key UNIQUE (hospital_id, department_id, id),
    CONSTRAINT wards_hospital_id_department_id_code_key UNIQUE (hospital_id, department_id, code)
);

CREATE TABLE hospitalflow_org.rooms (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    floor_id uuid NOT NULL,
    code varchar(32) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
    room_type hospitalflow_org.room_type NOT NULL,
    status hospitalflow_org.organization_status NOT NULL DEFAULT 'ACTIVE',
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (created_at <= updated_at),
    FOREIGN KEY (hospital_id, floor_id) REFERENCES hospitalflow_org.floors(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT rooms_hospital_id_id_key UNIQUE (hospital_id, id),
    CONSTRAINT rooms_hospital_id_id_room_type_key UNIQUE (hospital_id, id, room_type),
    CONSTRAINT rooms_hospital_id_floor_id_code_key UNIQUE (hospital_id, floor_id, code)
);

CREATE TABLE hospitalflow_org.beds (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    room_id uuid NOT NULL,
    code varchar(32) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
    room_type hospitalflow_org.room_type NOT NULL DEFAULT 'INPATIENT' CHECK (room_type = 'INPATIENT'),
    status hospitalflow_org.organization_status NOT NULL DEFAULT 'ACTIVE',
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (created_at <= updated_at),
    FOREIGN KEY (hospital_id, room_id, room_type) REFERENCES hospitalflow_org.rooms(hospital_id, id, room_type) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT beds_hospital_id_room_id_code_key UNIQUE (hospital_id, room_id, code)
);

CREATE TABLE hospitalflow_org.room_assignments (
    room_id uuid PRIMARY KEY,
    hospital_id uuid NOT NULL,
    department_id uuid NOT NULL,
    ward_id uuid,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (created_at <= updated_at),
    FOREIGN KEY (hospital_id, room_id) REFERENCES hospitalflow_org.rooms(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id, department_id) REFERENCES hospitalflow_org.departments(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id, department_id, ward_id) REFERENCES hospitalflow_org.wards(hospital_id, department_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
-- Supports department and ward referential checks and reverse location lookups.
CREATE INDEX room_assignments_hospital_id_department_id_ward_id_idx
    ON hospitalflow_org.room_assignments(hospital_id, department_id, ward_id);

CREATE TABLE hospitalflow_org.organization_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    entity varchar(24) NOT NULL CHECK (entity IN ('buildings', 'floors', 'departments', 'wards', 'rooms', 'beds', 'room_assignments')),
    entity_id uuid NOT NULL,
    action varchar(8) NOT NULL CHECK (action IN ('INSERT', 'UPDATE', 'DELETE')),
    actor_auth_user_id uuid,
    details jsonb NOT NULL CHECK (jsonb_typeof(details) = 'object'),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX organization_events_hospital_id_created_at_idx
    ON hospitalflow_org.organization_events(hospital_id, created_at);

CREATE FUNCTION hospitalflow_org.maintain_record()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    fixed_column text;
BEGIN
    IF TG_OP = 'INSERT' THEN
        NEW.created_at := statement_timestamp();
        NEW.updated_at := NEW.created_at;
    ELSE
        FOREACH fixed_column IN ARRAY TG_ARGV LOOP
            IF (to_jsonb(OLD) -> fixed_column) IS DISTINCT FROM (to_jsonb(NEW) -> fixed_column) THEN
                RAISE EXCEPTION 'Organizational ownership and ancestry are immutable.' USING ERRCODE = '23514';
            END IF;
        END LOOP;
        NEW.created_at := OLD.created_at;
        NEW.updated_at := GREATEST(OLD.updated_at, statement_timestamp());
    END IF;
    RETURN NEW;
END;
$$;

CREATE FUNCTION hospitalflow_org.record_event()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    before_row jsonb;
    after_row jsonb;
    record_row jsonb;
    changes jsonb;
BEGIN
    IF TG_OP <> 'INSERT' THEN before_row := to_jsonb(OLD); END IF;
    IF TG_OP <> 'DELETE' THEN after_row := to_jsonb(NEW); END IF;
    record_row := COALESCE(after_row, before_row);
    changes := jsonb_strip_nulls(jsonb_build_object(
        'previous_status', before_row -> 'status',
        'current_status', after_row -> 'status',
        'previous_department', before_row -> 'department_id',
        'current_department', after_row -> 'department_id',
        'previous_ward', before_row -> 'ward_id',
        'current_ward', after_row -> 'ward_id',
        'previous_room_type', before_row -> 'room_type',
        'current_room_type', after_row -> 'room_type'
    ));

    INSERT INTO hospitalflow_org.organization_events (hospital_id, entity, entity_id, action, actor_auth_user_id, details)
    VALUES ((record_row ->> 'hospital_id')::uuid, TG_TABLE_NAME,
            COALESCE(record_row ->> 'id', record_row ->> 'room_id')::uuid, TG_OP,
            hospitalflow_iam.auth_subject(), changes);
    RETURN NULL;
END;
$$;

CREATE FUNCTION hospitalflow_org.protect_events()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RAISE EXCEPTION 'Organization events are append-only.' USING ERRCODE = '23514';
END;
$$;

CREATE TRIGGER organization_events_append_only
    BEFORE UPDATE OR DELETE OR TRUNCATE ON hospitalflow_org.organization_events
    FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_org.protect_events();

CREATE TRIGGER buildings_maintain
    BEFORE INSERT OR UPDATE ON hospitalflow_org.buildings FOR EACH ROW
    EXECUTE FUNCTION hospitalflow_org.maintain_record('id', 'hospital_id');
CREATE TRIGGER buildings_audit
    AFTER INSERT OR UPDATE OR DELETE ON hospitalflow_org.buildings FOR EACH ROW
    EXECUTE FUNCTION hospitalflow_org.record_event();

CREATE TRIGGER floors_maintain
    BEFORE INSERT OR UPDATE ON hospitalflow_org.floors FOR EACH ROW
    EXECUTE FUNCTION hospitalflow_org.maintain_record('id', 'hospital_id', 'building_id');
CREATE TRIGGER floors_audit
    AFTER INSERT OR UPDATE OR DELETE ON hospitalflow_org.floors FOR EACH ROW
    EXECUTE FUNCTION hospitalflow_org.record_event();

CREATE TRIGGER departments_maintain
    BEFORE INSERT OR UPDATE ON hospitalflow_org.departments FOR EACH ROW
    EXECUTE FUNCTION hospitalflow_org.maintain_record('id', 'hospital_id');
CREATE TRIGGER departments_audit
    AFTER INSERT OR UPDATE OR DELETE ON hospitalflow_org.departments FOR EACH ROW
    EXECUTE FUNCTION hospitalflow_org.record_event();

CREATE TRIGGER wards_maintain
    BEFORE INSERT OR UPDATE ON hospitalflow_org.wards FOR EACH ROW
    EXECUTE FUNCTION hospitalflow_org.maintain_record('id', 'hospital_id', 'department_id');
CREATE TRIGGER wards_audit
    AFTER INSERT OR UPDATE OR DELETE ON hospitalflow_org.wards FOR EACH ROW
    EXECUTE FUNCTION hospitalflow_org.record_event();

CREATE TRIGGER rooms_maintain
    BEFORE INSERT OR UPDATE ON hospitalflow_org.rooms FOR EACH ROW
    EXECUTE FUNCTION hospitalflow_org.maintain_record('id', 'hospital_id', 'floor_id');
CREATE TRIGGER rooms_audit
    AFTER INSERT OR UPDATE OR DELETE ON hospitalflow_org.rooms FOR EACH ROW
    EXECUTE FUNCTION hospitalflow_org.record_event();

CREATE TRIGGER beds_maintain
    BEFORE INSERT OR UPDATE ON hospitalflow_org.beds FOR EACH ROW
    EXECUTE FUNCTION hospitalflow_org.maintain_record('id', 'hospital_id', 'room_id', 'room_type');
CREATE TRIGGER beds_audit
    AFTER INSERT OR UPDATE OR DELETE ON hospitalflow_org.beds FOR EACH ROW
    EXECUTE FUNCTION hospitalflow_org.record_event();

CREATE TRIGGER room_assignments_maintain
    BEFORE INSERT OR UPDATE ON hospitalflow_org.room_assignments FOR EACH ROW
    EXECUTE FUNCTION hospitalflow_org.maintain_record('room_id', 'hospital_id');
CREATE TRIGGER room_assignments_audit
    AFTER INSERT OR UPDATE OR DELETE ON hospitalflow_org.room_assignments FOR EACH ROW
    EXECUTE FUNCTION hospitalflow_org.record_event();

ALTER TABLE hospitalflow_org.buildings ENABLE ROW LEVEL SECURITY;
ALTER TABLE hospitalflow_org.floors ENABLE ROW LEVEL SECURITY;
ALTER TABLE hospitalflow_org.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE hospitalflow_org.wards ENABLE ROW LEVEL SECURITY;
ALTER TABLE hospitalflow_org.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE hospitalflow_org.beds ENABLE ROW LEVEL SECURITY;
ALTER TABLE hospitalflow_org.room_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE hospitalflow_org.organization_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY buildings_read ON hospitalflow_org.buildings FOR SELECT TO hospitalflow_runtime
    USING (hospitalflow_iam.has_hospital_permission(hospital_id, 'organization.building.read'));
CREATE POLICY buildings_insert ON hospitalflow_org.buildings FOR INSERT TO hospitalflow_runtime
    WITH CHECK (hospitalflow_iam.has_hospital_permission(hospital_id, 'organization.building.manage'));
CREATE POLICY buildings_update ON hospitalflow_org.buildings FOR UPDATE TO hospitalflow_runtime
    USING (hospitalflow_iam.has_hospital_permission(hospital_id, 'organization.building.manage'))
    WITH CHECK (hospitalflow_iam.has_hospital_permission(hospital_id, 'organization.building.manage'));

CREATE POLICY floors_read ON hospitalflow_org.floors FOR SELECT TO hospitalflow_runtime
    USING (hospitalflow_iam.has_hospital_permission(hospital_id, 'organization.floor.read'));
CREATE POLICY floors_insert ON hospitalflow_org.floors FOR INSERT TO hospitalflow_runtime
    WITH CHECK (hospitalflow_iam.has_hospital_permission(hospital_id, 'organization.floor.manage'));
CREATE POLICY floors_update ON hospitalflow_org.floors FOR UPDATE TO hospitalflow_runtime
    USING (hospitalflow_iam.has_hospital_permission(hospital_id, 'organization.floor.manage'))
    WITH CHECK (hospitalflow_iam.has_hospital_permission(hospital_id, 'organization.floor.manage'));

CREATE POLICY departments_read ON hospitalflow_org.departments FOR SELECT TO hospitalflow_runtime
    USING (hospitalflow_iam.has_hospital_permission(hospital_id, 'organization.department.read'));
CREATE POLICY departments_insert ON hospitalflow_org.departments FOR INSERT TO hospitalflow_runtime
    WITH CHECK (hospitalflow_iam.has_hospital_permission(hospital_id, 'organization.department.manage'));
CREATE POLICY departments_update ON hospitalflow_org.departments FOR UPDATE TO hospitalflow_runtime
    USING (hospitalflow_iam.has_hospital_permission(hospital_id, 'organization.department.manage'))
    WITH CHECK (hospitalflow_iam.has_hospital_permission(hospital_id, 'organization.department.manage'));

CREATE POLICY wards_read ON hospitalflow_org.wards FOR SELECT TO hospitalflow_runtime
    USING (hospitalflow_iam.has_hospital_permission(hospital_id, 'organization.ward.read'));
CREATE POLICY wards_insert ON hospitalflow_org.wards FOR INSERT TO hospitalflow_runtime
    WITH CHECK (hospitalflow_iam.has_hospital_permission(hospital_id, 'organization.ward.manage'));
CREATE POLICY wards_update ON hospitalflow_org.wards FOR UPDATE TO hospitalflow_runtime
    USING (hospitalflow_iam.has_hospital_permission(hospital_id, 'organization.ward.manage'))
    WITH CHECK (hospitalflow_iam.has_hospital_permission(hospital_id, 'organization.ward.manage'));

CREATE POLICY rooms_read ON hospitalflow_org.rooms FOR SELECT TO hospitalflow_runtime
    USING (hospitalflow_iam.has_hospital_permission(hospital_id, 'organization.room.read'));
CREATE POLICY rooms_insert ON hospitalflow_org.rooms FOR INSERT TO hospitalflow_runtime
    WITH CHECK (hospitalflow_iam.has_hospital_permission(hospital_id, 'organization.room.manage'));
CREATE POLICY rooms_update ON hospitalflow_org.rooms FOR UPDATE TO hospitalflow_runtime
    USING (hospitalflow_iam.has_hospital_permission(hospital_id, 'organization.room.manage'))
    WITH CHECK (hospitalflow_iam.has_hospital_permission(hospital_id, 'organization.room.manage'));

CREATE POLICY beds_read ON hospitalflow_org.beds FOR SELECT TO hospitalflow_runtime
    USING (hospitalflow_iam.has_hospital_permission(hospital_id, 'organization.bed.read'));
CREATE POLICY beds_insert ON hospitalflow_org.beds FOR INSERT TO hospitalflow_runtime
    WITH CHECK (hospitalflow_iam.has_hospital_permission(hospital_id, 'organization.bed.manage'));
CREATE POLICY beds_update ON hospitalflow_org.beds FOR UPDATE TO hospitalflow_runtime
    USING (hospitalflow_iam.has_hospital_permission(hospital_id, 'organization.bed.manage'))
    WITH CHECK (hospitalflow_iam.has_hospital_permission(hospital_id, 'organization.bed.manage'));

CREATE POLICY room_assignments_read ON hospitalflow_org.room_assignments FOR SELECT TO hospitalflow_runtime
    USING (hospitalflow_iam.has_hospital_permission(hospital_id, 'organization.room.read') AND hospitalflow_iam.has_hospital_permission(hospital_id, 'organization.department.read'));
CREATE POLICY room_assignments_insert ON hospitalflow_org.room_assignments FOR INSERT TO hospitalflow_runtime
    WITH CHECK (hospitalflow_iam.has_hospital_permission(hospital_id, 'organization.location.assignment.manage'));
CREATE POLICY room_assignments_update ON hospitalflow_org.room_assignments FOR UPDATE TO hospitalflow_runtime
    USING (hospitalflow_iam.has_hospital_permission(hospital_id, 'organization.location.assignment.manage'))
    WITH CHECK (hospitalflow_iam.has_hospital_permission(hospital_id, 'organization.location.assignment.manage'));
CREATE POLICY room_assignments_delete ON hospitalflow_org.room_assignments FOR DELETE TO hospitalflow_runtime
    USING (hospitalflow_iam.has_hospital_permission(hospital_id, 'organization.location.assignment.manage'));

REVOKE ALL ON SCHEMA hospitalflow_org FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA hospitalflow_org FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hospitalflow_org FROM PUBLIC;
REVOKE ALL ON TYPE hospitalflow_org.organization_status, hospitalflow_org.room_type FROM PUBLIC;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM (
            SELECT nspacl AS acl FROM pg_namespace WHERE oid = 'hospitalflow_org'::regnamespace
            UNION ALL SELECT relacl FROM pg_class WHERE relnamespace = 'hospitalflow_org'::regnamespace
            UNION ALL SELECT proacl FROM pg_proc WHERE pronamespace = 'hospitalflow_org'::regnamespace
            UNION ALL SELECT typacl FROM pg_type WHERE typnamespace = 'hospitalflow_org'::regnamespace
        ) o CROSS JOIN LATERAL aclexplode(o.acl) a
        WHERE a.grantee <> CURRENT_USER::regrole::oid
    ) THEN
        RAISE EXCEPTION 'Organization schema requires owner-only default privileges.';
    END IF;
END;
$$;

GRANT USAGE ON SCHEMA hospitalflow_org TO hospitalflow_runtime;
GRANT SELECT, INSERT, UPDATE ON hospitalflow_org.buildings,
    hospitalflow_org.floors,
    hospitalflow_org.departments,
    hospitalflow_org.wards,
    hospitalflow_org.rooms,
    hospitalflow_org.beds,
    hospitalflow_org.room_assignments
    TO hospitalflow_runtime;
GRANT DELETE ON hospitalflow_org.room_assignments TO hospitalflow_runtime;

INSERT INTO hospitalflow_iam.permissions (code, description) VALUES
    ('organization.building.read', 'Read building within the authorized hospital'),
    ('organization.building.manage', 'Manage building within the authorized hospital'),
    ('organization.floor.read', 'Read floor within the authorized hospital'),
    ('organization.floor.manage', 'Manage floor within the authorized hospital'),
    ('organization.department.read', 'Read department within the authorized hospital'),
    ('organization.department.manage', 'Manage department within the authorized hospital'),
    ('organization.ward.read', 'Read ward within the authorized hospital'),
    ('organization.ward.manage', 'Manage ward within the authorized hospital'),
    ('organization.room.read', 'Read room within the authorized hospital'),
    ('organization.room.manage', 'Manage room within the authorized hospital'),
    ('organization.bed.read', 'Read bed within the authorized hospital'),
    ('organization.bed.manage', 'Manage bed within the authorized hospital'),
    ('organization.location.assignment.manage', 'Manage location assignment within the authorized hospital');

INSERT INTO hospitalflow_iam.role_permissions (role_id, permission_id)
SELECT role.id, permission.id
FROM hospitalflow_iam.roles role CROSS JOIN hospitalflow_iam.permissions permission
WHERE role.scope = 'HOSPITAL'
  AND permission.code IN (
      'organization.building.read',
      'organization.building.manage',
      'organization.floor.read',
      'organization.floor.manage',
      'organization.department.read',
      'organization.department.manage',
      'organization.ward.read',
      'organization.ward.manage',
      'organization.room.read',
      'organization.room.manage',
      'organization.bed.read',
      'organization.bed.manage',
      'organization.location.assignment.manage'
  )
  AND (
      role.code = 'HOSPITAL_ADMIN'
      OR (role.code IN ('CLEANER', 'CLEANING_SUPERVISOR')
          AND permission.code IN ('organization.building.read', 'organization.floor.read', 'organization.room.read'))
  );

COMMIT;
