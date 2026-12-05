BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

CREATE SCHEMA hospitalflow_care;
CREATE TYPE hospitalflow_care.registry_status AS ENUM ('ACTIVE', 'INACTIVE');
CREATE TYPE hospitalflow_care.identity_status AS ENUM ('TEMPORARY', 'VERIFIED');
CREATE TYPE hospitalflow_care.encounter_type AS ENUM ('OUTPATIENT', 'INPATIENT', 'EMERGENCY');
CREATE TYPE hospitalflow_care.encounter_status AS ENUM ('REGISTERED', 'ACTIVE', 'COMPLETED', 'CANCELLED');
CREATE TYPE hospitalflow_care.care_team_kind AS ENUM ('PHYSICIAN', 'NURSE');

-- Existing IDs remain global. These keys make tenant membership and bed/room consistency enforceable by FKs.
ALTER TABLE hospitalflow_iam.hospital_memberships ADD CONSTRAINT hospital_memberships_hospital_id_id_key UNIQUE (hospital_id, id);
ALTER TABLE hospitalflow_org.beds ADD CONSTRAINT beds_hospital_id_room_id_id_key UNIQUE (hospital_id, room_id, id);

CREATE TABLE hospitalflow_care.patients (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    record_code varchar(32) NOT NULL CHECK (record_code COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
    identity_status hospitalflow_care.identity_status NOT NULL DEFAULT 'TEMPORARY',
    status hospitalflow_care.registry_status NOT NULL DEFAULT 'ACTIVE',
    verified_at timestamptz(3),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (created_at <= updated_at),
    CHECK ((identity_status = 'VERIFIED') = (verified_at IS NOT NULL)),
    FOREIGN KEY (hospital_id) REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    UNIQUE (hospital_id, id),
    UNIQUE (hospital_id, record_code)
);

CREATE TABLE hospitalflow_care.patient_account_links (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    patient_id uuid NOT NULL,
    profile_id uuid NOT NULL,
    started_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ended_at timestamptz(3),
    CHECK (ended_at IS NULL OR ended_at >= started_at),
    FOREIGN KEY (hospital_id, patient_id) REFERENCES hospitalflow_care.patients(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (profile_id) REFERENCES hospitalflow_iam.application_profiles(id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX patient_link_one_active_patient ON hospitalflow_care.patient_account_links(patient_id) WHERE ended_at IS NULL;
CREATE UNIQUE INDEX patient_link_one_active_profile_per_hospital ON hospitalflow_care.patient_account_links(hospital_id, profile_id) WHERE ended_at IS NULL;

CREATE TABLE hospitalflow_care.staff (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    membership_id uuid NOT NULL,
    staff_code varchar(32) NOT NULL CHECK (staff_code COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
    status hospitalflow_care.registry_status NOT NULL DEFAULT 'ACTIVE',
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (created_at <= updated_at),
    FOREIGN KEY (hospital_id, membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    UNIQUE (hospital_id, id),
    UNIQUE (hospital_id, membership_id),
    UNIQUE (hospital_id, staff_code)
);

CREATE TABLE hospitalflow_care.staff_department_assignments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    department_id uuid NOT NULL,
    ward_id uuid,
    started_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ended_at timestamptz(3),
    CHECK (ended_at IS NULL OR ended_at >= started_at),
    FOREIGN KEY (hospital_id, staff_id) REFERENCES hospitalflow_care.staff(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id, department_id) REFERENCES hospitalflow_org.departments(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id, department_id, ward_id) REFERENCES hospitalflow_org.wards(hospital_id, department_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX staff_department_one_active ON hospitalflow_care.staff_department_assignments(staff_id, department_id, ward_id) NULLS NOT DISTINCT WHERE ended_at IS NULL;

CREATE TABLE hospitalflow_care.encounters (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    patient_id uuid NOT NULL,
    registered_by_staff_id uuid NOT NULL,
    encounter_code varchar(32) NOT NULL CHECK (encounter_code COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
    encounter_type hospitalflow_care.encounter_type NOT NULL,
    status hospitalflow_care.encounter_status NOT NULL DEFAULT 'REGISTERED',
    opened_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    closed_at timestamptz(3),
    updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK ((status IN ('COMPLETED', 'CANCELLED')) = (closed_at IS NOT NULL)),
    CHECK (closed_at IS NULL OR closed_at >= opened_at),
    CHECK (updated_at >= opened_at),
    FOREIGN KEY (hospital_id, patient_id) REFERENCES hospitalflow_care.patients(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id, registered_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    UNIQUE (hospital_id, id),
    UNIQUE (hospital_id, encounter_code)
);

CREATE TABLE hospitalflow_care.encounter_locations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    encounter_id uuid NOT NULL,
    department_id uuid,
    ward_id uuid,
    room_id uuid,
    bed_id uuid,
    started_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ended_at timestamptz(3),
    CHECK (ended_at IS NULL OR ended_at >= started_at),
    CHECK (department_id IS NOT NULL OR room_id IS NOT NULL),
    CHECK (ward_id IS NULL OR department_id IS NOT NULL),
    CHECK (bed_id IS NULL OR room_id IS NOT NULL),
    FOREIGN KEY (hospital_id, encounter_id) REFERENCES hospitalflow_care.encounters(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id, department_id) REFERENCES hospitalflow_org.departments(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id, department_id, ward_id) REFERENCES hospitalflow_org.wards(hospital_id, department_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id, room_id) REFERENCES hospitalflow_org.rooms(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id, room_id, bed_id) REFERENCES hospitalflow_org.beds(hospital_id, room_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX encounter_location_one_active ON hospitalflow_care.encounter_locations(encounter_id) WHERE ended_at IS NULL;
CREATE UNIQUE INDEX encounter_location_one_active_bed ON hospitalflow_care.encounter_locations(bed_id) WHERE ended_at IS NULL AND bed_id IS NOT NULL;

CREATE TABLE hospitalflow_care.care_team_assignments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    encounter_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    kind hospitalflow_care.care_team_kind NOT NULL,
    started_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ended_at timestamptz(3),
    CHECK (ended_at IS NULL OR ended_at >= started_at),
    FOREIGN KEY (hospital_id, encounter_id) REFERENCES hospitalflow_care.encounters(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id, staff_id) REFERENCES hospitalflow_care.staff(hospital_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX care_team_one_active_staff ON hospitalflow_care.care_team_assignments(encounter_id, staff_id) WHERE ended_at IS NULL;
CREATE UNIQUE INDEX care_team_one_active_physician ON hospitalflow_care.care_team_assignments(encounter_id) WHERE ended_at IS NULL AND kind = 'PHYSICIAN';

CREATE TABLE hospitalflow_care.care_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    entity varchar(32) NOT NULL CHECK (entity IN ('patients', 'patient_account_links', 'staff', 'staff_department_assignments', 'encounters', 'encounter_locations', 'care_team_assignments')),
    entity_id uuid NOT NULL,
    action varchar(8) NOT NULL CHECK (action IN ('INSERT', 'UPDATE')),
    actor_auth_user_id uuid,
    details jsonb NOT NULL CHECK (jsonb_typeof(details) = 'object'),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX patient_account_links_hospital_id_patient_id_idx ON hospitalflow_care.patient_account_links(hospital_id, patient_id);
CREATE INDEX patient_account_links_profile_id_idx ON hospitalflow_care.patient_account_links(profile_id);
CREATE INDEX staff_department_assignments_hospital_id_staff_id_idx ON hospitalflow_care.staff_department_assignments(hospital_id, staff_id);
CREATE INDEX staff_department_assignments_hospital_id_department_id_ward_idx ON hospitalflow_care.staff_department_assignments(hospital_id, department_id, ward_id);
CREATE INDEX encounters_hospital_id_patient_id_idx ON hospitalflow_care.encounters(hospital_id, patient_id);
CREATE INDEX encounters_hospital_id_registered_by_staff_id_idx ON hospitalflow_care.encounters(hospital_id, registered_by_staff_id);
CREATE INDEX encounter_locations_hospital_id_encounter_id_started_at_idx ON hospitalflow_care.encounter_locations(hospital_id, encounter_id, started_at);
CREATE INDEX encounter_locations_hospital_id_department_id_ward_id_idx ON hospitalflow_care.encounter_locations(hospital_id, department_id, ward_id);
CREATE INDEX encounter_locations_hospital_id_room_id_bed_id_idx ON hospitalflow_care.encounter_locations(hospital_id, room_id, bed_id);
CREATE INDEX care_team_assignments_hospital_id_encounter_id_idx ON hospitalflow_care.care_team_assignments(hospital_id, encounter_id);
CREATE INDEX care_team_assignments_hospital_id_staff_id_idx ON hospitalflow_care.care_team_assignments(hospital_id, staff_id);
CREATE INDEX care_events_hospital_id_created_at_idx ON hospitalflow_care.care_events(hospital_id, created_at);

CREATE FUNCTION hospitalflow_care.protect_rows()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE col text;
BEGIN
    IF TG_OP IN ('DELETE', 'TRUNCATE') OR TG_TABLE_NAME = 'care_events' THEN
        RAISE EXCEPTION 'Care history must be retained.' USING ERRCODE = '23514';
    END IF;
    FOREACH col IN ARRAY TG_ARGV LOOP
        IF to_jsonb(OLD) -> col IS DISTINCT FROM to_jsonb(NEW) -> col THEN
            RAISE EXCEPTION 'Tenant and record identity are immutable.' USING ERRCODE = '23514';
        END IF;
    END LOOP;
    IF to_jsonb(NEW) ? 'ended_at' THEN
        IF OLD.ended_at IS NOT NULL OR NEW.ended_at IS NULL THEN
            RAISE EXCEPTION 'Historical assignments cannot be changed or reopened.' USING ERRCODE = '23514';
        END IF;
    ELSE
        NEW.updated_at := GREATEST(OLD.updated_at, statement_timestamp());
        IF TG_TABLE_NAME = 'encounters' THEN
            IF OLD.status IN ('COMPLETED', 'CANCELLED')
               OR (NEW.status <> OLD.status AND NOT (
                    (OLD.status = 'REGISTERED' AND NEW.status IN ('ACTIVE', 'CANCELLED'))
                    OR (OLD.status = 'ACTIVE' AND NEW.status IN ('COMPLETED', 'CANCELLED'))
               ))
               OR (NEW.status IN ('COMPLETED', 'CANCELLED') AND (
                    EXISTS (SELECT 1 FROM hospitalflow_care.encounter_locations WHERE encounter_id = OLD.id AND ended_at IS NULL)
                    OR EXISTS (SELECT 1 FROM hospitalflow_care.care_team_assignments WHERE encounter_id = OLD.id AND ended_at IS NULL)
               )) THEN
                RAISE EXCEPTION 'Invalid encounter lifecycle change.' USING ERRCODE = '23514';
            END IF;
        ELSIF TG_TABLE_NAME = 'patients' THEN
            IF OLD.identity_status = 'VERIFIED' AND (NEW.identity_status <> OLD.identity_status OR NEW.verified_at IS DISTINCT FROM OLD.verified_at) THEN
                RAISE EXCEPTION 'Verification evidence is immutable.' USING ERRCODE = '23514';
            END IF;
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER patients_protect BEFORE UPDATE OR DELETE ON hospitalflow_care.patients
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_care.protect_rows('id', 'hospital_id', 'record_code', 'created_at');
CREATE TRIGGER patients_no_truncate BEFORE TRUNCATE ON hospitalflow_care.patients
    FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_care.protect_rows();
CREATE TRIGGER patient_account_links_protect BEFORE UPDATE OR DELETE ON hospitalflow_care.patient_account_links
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_care.protect_rows('id', 'hospital_id', 'patient_id', 'profile_id', 'started_at');
CREATE TRIGGER patient_account_links_no_truncate BEFORE TRUNCATE ON hospitalflow_care.patient_account_links
    FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_care.protect_rows();
CREATE TRIGGER staff_protect BEFORE UPDATE OR DELETE ON hospitalflow_care.staff
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_care.protect_rows('id', 'hospital_id', 'membership_id', 'staff_code', 'created_at');
CREATE TRIGGER staff_no_truncate BEFORE TRUNCATE ON hospitalflow_care.staff
    FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_care.protect_rows();
CREATE TRIGGER staff_department_assignments_protect BEFORE UPDATE OR DELETE ON hospitalflow_care.staff_department_assignments
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_care.protect_rows('id', 'hospital_id', 'staff_id', 'department_id', 'ward_id', 'started_at');
CREATE TRIGGER staff_department_assignments_no_truncate BEFORE TRUNCATE ON hospitalflow_care.staff_department_assignments
    FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_care.protect_rows();
CREATE TRIGGER encounters_protect BEFORE UPDATE OR DELETE ON hospitalflow_care.encounters
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_care.protect_rows('id', 'hospital_id', 'patient_id', 'registered_by_staff_id', 'encounter_code', 'encounter_type', 'opened_at');
CREATE TRIGGER encounters_no_truncate BEFORE TRUNCATE ON hospitalflow_care.encounters
    FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_care.protect_rows();
CREATE TRIGGER encounter_locations_protect BEFORE UPDATE OR DELETE ON hospitalflow_care.encounter_locations
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_care.protect_rows('id', 'hospital_id', 'encounter_id', 'department_id', 'ward_id', 'room_id', 'bed_id', 'started_at');
CREATE TRIGGER encounter_locations_no_truncate BEFORE TRUNCATE ON hospitalflow_care.encounter_locations
    FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_care.protect_rows();
CREATE TRIGGER care_team_assignments_protect BEFORE UPDATE OR DELETE ON hospitalflow_care.care_team_assignments
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_care.protect_rows('id', 'hospital_id', 'encounter_id', 'staff_id', 'kind', 'started_at');
CREATE TRIGGER care_team_assignments_no_truncate BEFORE TRUNCATE ON hospitalflow_care.care_team_assignments
    FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_care.protect_rows();
CREATE TRIGGER care_events_protect BEFORE UPDATE OR DELETE ON hospitalflow_care.care_events
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_care.protect_rows();
CREATE TRIGGER care_events_no_truncate BEFORE TRUNCATE ON hospitalflow_care.care_events
    FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_care.protect_rows();

CREATE FUNCTION hospitalflow_care.record_event()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE prior jsonb;
        fresh jsonb := to_jsonb(NEW);
BEGIN
    IF TG_OP = 'UPDATE' THEN prior := to_jsonb(OLD); END IF;
    INSERT INTO hospitalflow_care.care_events (hospital_id, entity, entity_id, action, actor_auth_user_id, details)
    VALUES (NEW.hospital_id, TG_TABLE_NAME, NEW.id, TG_OP, hospitalflow_iam.auth_subject(),
      jsonb_strip_nulls(jsonb_build_object(
        'transaction', pg_current_xact_id()::text, 'login', session_user, 'previous_status', prior -> 'status',
        'current_status', fresh -> 'status', 'previous_verification', prior -> 'identity_status',
        'current_verification', fresh -> 'identity_status', 'ended_at', fresh -> 'ended_at')));
    RETURN NULL;
END;
$$;

CREATE TRIGGER patients_audit AFTER INSERT OR UPDATE ON hospitalflow_care.patients
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_care.record_event();
CREATE TRIGGER patient_account_links_audit AFTER INSERT OR UPDATE ON hospitalflow_care.patient_account_links
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_care.record_event();
CREATE TRIGGER staff_audit AFTER INSERT OR UPDATE ON hospitalflow_care.staff
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_care.record_event();
CREATE TRIGGER staff_department_assignments_audit AFTER INSERT OR UPDATE ON hospitalflow_care.staff_department_assignments
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_care.record_event();
CREATE TRIGGER encounters_audit AFTER INSERT OR UPDATE ON hospitalflow_care.encounters
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_care.record_event();
CREATE TRIGGER encounter_locations_audit AFTER INSERT OR UPDATE ON hospitalflow_care.encounter_locations
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_care.record_event();
CREATE TRIGGER care_team_assignments_audit AFTER INSERT OR UPDATE ON hospitalflow_care.care_team_assignments
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_care.record_event();

CREATE FUNCTION hospitalflow_care.staff_is_active(h uuid, staff_key uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (
        SELECT 1 FROM hospitalflow_care.staff s
        JOIN hospitalflow_iam.hospital_memberships m ON m.id = s.membership_id
        JOIN hospitalflow_iam.application_profiles p ON p.id = m.profile_id
        JOIN hospitalflow.hospitals hos ON hos.id = s.hospital_id
        WHERE s.hospital_id = h AND s.id = staff_key AND s.status = 'ACTIVE'
        AND m.status = 'ACTIVE' AND p.status = 'ACTIVE' AND hos.status = 'ACTIVE'
    );
$$;

CREATE FUNCTION hospitalflow_care.current_staff(h uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT s.id FROM hospitalflow_care.staff s
    JOIN hospitalflow_iam.hospital_memberships m ON m.id = s.membership_id
    JOIN hospitalflow_iam.application_profiles p ON p.id = m.profile_id
    WHERE s.hospital_id = h AND p.auth_user_id = hospitalflow_iam.auth_subject()
        AND hospitalflow_care.staff_is_active(h, s.id);
$$;

CREATE FUNCTION hospitalflow_care.is_eligible_for_team(h uuid, staff_key uuid, duty hospitalflow_care.care_team_kind)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_care.staff_is_active(h, staff_key) AND EXISTS (
        SELECT 1 FROM hospitalflow_care.staff s
        JOIN hospitalflow_iam.membership_roles mr ON mr.membership_id = s.membership_id
        JOIN hospitalflow_iam.roles r ON r.id = mr.role_id AND r.scope = 'HOSPITAL'
        WHERE s.hospital_id = h AND s.id = staff_key AND mr.revoked_at IS NULL
          AND ((duty = 'PHYSICIAN' AND r.code = 'DOCTOR')
            OR (duty = 'NURSE' AND r.code IN ('NURSE', 'HEAD_NURSE')))
    );
$$;

CREATE FUNCTION hospitalflow_care.can_care(h uuid, encounter_key uuid, permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_iam.has_hospital_permission(h, permission) AND EXISTS (
        SELECT 1 FROM hospitalflow_care.care_team_assignments team
        JOIN hospitalflow_care.encounters e ON e.id = team.encounter_id
        JOIN hospitalflow_care.patients p ON p.id = e.patient_id
        WHERE e.hospital_id = h AND e.id = encounter_key AND e.status IN ('REGISTERED','ACTIVE')
          AND p.status = 'ACTIVE' AND team.staff_id = hospitalflow_care.current_staff(h)
          AND team.ended_at IS NULL AND hospitalflow_care.is_eligible_for_team(h, team.staff_id, team.kind)
    );
$$;

CREATE FUNCTION hospitalflow_care.may_read_patient(h uuid, patient_key uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (
        SELECT 1 FROM hospitalflow_care.patient_account_links l
        JOIN hospitalflow_care.patients p ON p.id = l.patient_id
        JOIN hospitalflow_iam.application_profiles profile ON profile.id = l.profile_id
        JOIN hospitalflow.hospitals hos ON hos.id = l.hospital_id
        WHERE l.hospital_id = h AND l.patient_id = patient_key AND l.ended_at IS NULL
          AND p.status = 'ACTIVE' AND p.identity_status = 'VERIFIED'
          AND profile.auth_user_id = hospitalflow_iam.auth_subject()
          AND profile.status = 'ACTIVE' AND hos.status = 'ACTIVE'
    ) OR EXISTS (
        SELECT 1 FROM hospitalflow_care.encounters e
        WHERE e.hospital_id = h AND e.patient_id = patient_key
          AND hospitalflow_care.can_care(h, e.id, 'patient.record.read.assigned')
    );
$$;


CREATE FUNCTION hospitalflow_care.lock_active_staff(h uuid, staff_key uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM 1 FROM hospitalflow_care.staff s
    JOIN hospitalflow_iam.hospital_memberships m ON m.id = s.membership_id
    JOIN hospitalflow_iam.application_profiles p ON p.id = m.profile_id
    JOIN hospitalflow.hospitals hos ON hos.id = s.hospital_id
    WHERE s.hospital_id = h AND s.id = staff_key AND s.status = 'ACTIVE'
      AND m.status = 'ACTIVE' AND p.status = 'ACTIVE' AND hos.status = 'ACTIVE'
    FOR SHARE OF s, m, p, hos;
    IF NOT FOUND THEN RAISE EXCEPTION 'Assignment requires active staff.' USING ERRCODE = '23514'; END IF;
END;
$$;

CREATE FUNCTION hospitalflow_care.guard_assignment()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE mapped_department uuid;
        mapped_ward uuid;
BEGIN
    IF TG_TABLE_NAME = 'patient_account_links' THEN
        PERFORM 1 FROM hospitalflow_care.patients p JOIN hospitalflow_iam.application_profiles profile ON profile.id = NEW.profile_id
            JOIN hospitalflow.hospitals h ON h.id = p.hospital_id
        WHERE p.id = NEW.patient_id AND p.hospital_id = NEW.hospital_id AND p.identity_status = 'VERIFIED'
          AND p.status = 'ACTIVE' AND profile.status = 'ACTIVE' AND h.status = 'ACTIVE'
        FOR SHARE OF p, profile, h;
        IF NOT FOUND THEN RAISE EXCEPTION 'Account linking requires verified active records.' USING ERRCODE = '23514'; END IF;
    ELSIF TG_TABLE_NAME = 'encounters' THEN
        IF NEW.status <> 'REGISTERED' THEN
            RAISE EXCEPTION 'A new encounter must begin registered.' USING ERRCODE = '23514';
        END IF;
        PERFORM hospitalflow_care.lock_active_staff(NEW.hospital_id, NEW.registered_by_staff_id);
        PERFORM 1 FROM hospitalflow_care.patients p WHERE p.id = NEW.patient_id AND p.hospital_id = NEW.hospital_id
          AND p.status = 'ACTIVE' FOR SHARE;
        IF NOT FOUND THEN RAISE EXCEPTION 'An active patient in the same hospital is required.' USING ERRCODE = '23514'; END IF;
    ELSIF TG_TABLE_NAME = 'staff_department_assignments' THEN
        PERFORM hospitalflow_care.lock_active_staff(NEW.hospital_id, NEW.staff_id);
    ELSIF TG_TABLE_NAME = 'care_team_assignments' THEN
        PERFORM hospitalflow_care.lock_active_staff(NEW.hospital_id, NEW.staff_id);
        PERFORM 1 FROM hospitalflow_care.encounters e WHERE e.id = NEW.encounter_id AND e.hospital_id = NEW.hospital_id
          AND e.status IN ('REGISTERED', 'ACTIVE') FOR SHARE;
        IF NOT FOUND OR NOT hospitalflow_care.is_eligible_for_team(NEW.hospital_id, NEW.staff_id, NEW.kind) THEN
            RAISE EXCEPTION 'Care assignment requires eligible active staff and encounter.' USING ERRCODE = '23514';
        END IF;
    ELSIF TG_TABLE_NAME = 'encounter_locations' THEN
        PERFORM 1 FROM hospitalflow_care.encounters e JOIN hospitalflow_care.patients p ON p.id = e.patient_id
          JOIN hospitalflow.hospitals hos ON hos.id = e.hospital_id
        WHERE e.id = NEW.encounter_id AND e.hospital_id = NEW.hospital_id AND e.status = 'ACTIVE'
          AND p.status = 'ACTIVE' AND hos.status = 'ACTIVE' FOR SHARE OF e, p, hos;
        IF NOT FOUND THEN RAISE EXCEPTION 'Location requires an active encounter.' USING ERRCODE = '23514'; END IF;
        IF NEW.room_id IS NOT NULL THEN
            PERFORM 1 FROM hospitalflow_org.rooms r JOIN hospitalflow_org.floors f ON f.id = r.floor_id
              JOIN hospitalflow_org.buildings b ON b.id = f.building_id
            WHERE r.id = NEW.room_id AND r.hospital_id = NEW.hospital_id
              AND r.status = 'ACTIVE' AND f.status = 'ACTIVE' AND b.status = 'ACTIVE' FOR SHARE OF r, f, b;
            IF NOT FOUND THEN RAISE EXCEPTION 'Physical location is inactive or outside the hospital.' USING ERRCODE = '23514'; END IF;
            SELECT a.department_id, a.ward_id INTO mapped_department, mapped_ward
            FROM hospitalflow_org.room_assignments a
            WHERE a.room_id = NEW.room_id AND a.hospital_id = NEW.hospital_id FOR SHARE;
            IF (NEW.department_id, NEW.ward_id) IS DISTINCT FROM (mapped_department, mapped_ward) THEN
                RAISE EXCEPTION 'Organizational location does not match the room.' USING ERRCODE = '23514';
            END IF;
        END IF;
        IF NEW.bed_id IS NOT NULL THEN
            PERFORM 1 FROM hospitalflow_org.beds b
            WHERE b.id = NEW.bed_id AND b.hospital_id = NEW.hospital_id AND b.room_id = NEW.room_id
              AND b.status = 'ACTIVE' FOR SHARE;
            IF NOT FOUND THEN RAISE EXCEPTION 'Bed is inactive or outside the location.' USING ERRCODE = '23514'; END IF;
        END IF;
    END IF;

    IF TG_TABLE_NAME IN ('staff_department_assignments', 'encounter_locations') THEN
        IF NEW.department_id IS NOT NULL THEN
            PERFORM 1 FROM hospitalflow_org.departments d
            WHERE d.id = NEW.department_id AND d.hospital_id = NEW.hospital_id AND d.status = 'ACTIVE' FOR SHARE;
            IF NOT FOUND THEN RAISE EXCEPTION 'Department is inactive or outside the hospital.' USING ERRCODE = '23514'; END IF;
        END IF;
        IF NEW.ward_id IS NOT NULL THEN
            PERFORM 1 FROM hospitalflow_org.wards w WHERE w.id = NEW.ward_id AND w.hospital_id = NEW.hospital_id
                AND w.department_id = NEW.department_id AND w.status = 'ACTIVE' FOR SHARE;
            IF NOT FOUND THEN RAISE EXCEPTION 'Ward is inactive or outside the department.' USING ERRCODE = '23514'; END IF;
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER patient_account_links_guard_insert BEFORE INSERT ON hospitalflow_care.patient_account_links
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_care.guard_assignment();
CREATE TRIGGER encounters_guard_insert BEFORE INSERT ON hospitalflow_care.encounters
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_care.guard_assignment();
CREATE TRIGGER staff_department_assignments_guard_insert BEFORE INSERT ON hospitalflow_care.staff_department_assignments
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_care.guard_assignment();
CREATE TRIGGER care_team_assignments_guard_insert BEFORE INSERT ON hospitalflow_care.care_team_assignments
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_care.guard_assignment();
CREATE TRIGGER encounter_locations_guard_insert BEFORE INSERT ON hospitalflow_care.encounter_locations
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_care.guard_assignment();

CREATE FUNCTION hospitalflow_care.register_patient(h uuid, code text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE key uuid;
BEGIN
    IF NOT hospitalflow_iam.has_hospital_permission(h, 'patient.record.create') THEN
        RAISE EXCEPTION 'Care operation denied.' USING ERRCODE = '42501';
    END IF;
    INSERT INTO hospitalflow_care.patients (hospital_id, record_code) VALUES (h, code) RETURNING id INTO key;
    RETURN key;
END;
$$;

CREATE FUNCTION hospitalflow_care.verify_patient(h uuid, patient_key uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    -- A separately trusted verifier supplies proof outside the public HTTP runtime.
    PERFORM set_config('hospitalflow.auth_user_id', '', true);
    UPDATE hospitalflow_care.patients p SET identity_status = 'VERIFIED', verified_at = statement_timestamp()
    WHERE p.hospital_id = h AND p.id = patient_key AND p.status = 'ACTIVE' AND p.identity_status = 'TEMPORARY'
        AND EXISTS (SELECT 1 FROM hospitalflow.hospitals hos WHERE hos.id = h AND hos.status = 'ACTIVE');
    RETURN FOUND;
END;
$$;

CREATE FUNCTION hospitalflow_care.set_patient_account(h uuid, patient_key uuid, profile_key uuid, link_active boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM set_config('hospitalflow.auth_user_id', '', true);
    IF link_active = true THEN
        INSERT INTO hospitalflow_care.patient_account_links (hospital_id, patient_id, profile_id) VALUES (h, patient_key, profile_key);
    ELSIF link_active = false THEN
        UPDATE hospitalflow_care.patient_account_links l SET ended_at = GREATEST(clock_timestamp(), l.started_at)
        WHERE l.hospital_id = h AND l.patient_id = patient_key AND l.profile_id = profile_key AND l.ended_at IS NULL;
    ELSE
        RAISE EXCEPTION 'Link state is required.' USING ERRCODE = '23514';
    END IF;
    RETURN FOUND;
END;
$$;

CREATE FUNCTION hospitalflow_care.register_staff(h uuid, membership_key uuid, code text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE key uuid;
BEGIN
    IF NOT hospitalflow_iam.has_hospital_permission(h, 'staff.record.manage') THEN
        RAISE EXCEPTION 'Care operation denied.' USING ERRCODE = '42501';
    END IF;
    INSERT INTO hospitalflow_care.staff (hospital_id, membership_id, staff_code) VALUES (h, membership_key, code) RETURNING id INTO key;
    RETURN key;
END;
$$;

CREATE FUNCTION hospitalflow_care.set_staff_status(h uuid, staff_key uuid, desired hospitalflow_care.registry_status)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT hospitalflow_iam.has_hospital_permission(h, 'staff.record.manage') THEN
        RAISE EXCEPTION 'Care operation denied.' USING ERRCODE = '42501';
    END IF;
    UPDATE hospitalflow_care.staff s SET status = desired WHERE s.hospital_id = h AND s.id = staff_key AND s.status <> desired;
    RETURN FOUND;
END;
$$;

CREATE FUNCTION hospitalflow_care.set_department_assignment(h uuid, staff_key uuid, department_key uuid, ward_key uuid, assign boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT hospitalflow_iam.has_hospital_permission(h, 'staff.department.assignment.manage') OR assign IS NULL THEN
        RAISE EXCEPTION 'Care operation denied.' USING ERRCODE = '42501';
    END IF;
    IF assign THEN
        INSERT INTO hospitalflow_care.staff_department_assignments (hospital_id, staff_id, department_id, ward_id)
        VALUES (h, staff_key, department_key, ward_key);
    ELSE
        UPDATE hospitalflow_care.staff_department_assignments a SET ended_at = GREATEST(clock_timestamp(), a.started_at)
        WHERE a.hospital_id = h AND a.staff_id = staff_key AND a.department_id = department_key
          AND a.ward_id IS NOT DISTINCT FROM ward_key AND a.ended_at IS NULL;
    END IF;
    RETURN FOUND;
END;
$$;

CREATE FUNCTION hospitalflow_care.register_encounter(h uuid, patient_key uuid, code text, kind hospitalflow_care.encounter_type)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE key uuid;
        registrar uuid := hospitalflow_care.current_staff(h);
BEGIN
    IF registrar IS NULL OR NOT hospitalflow_iam.has_hospital_permission(h, 'encounter.create') THEN
        RAISE EXCEPTION 'Care operation denied.' USING ERRCODE = '42501';
    END IF;
    INSERT INTO hospitalflow_care.encounters (hospital_id, patient_id, registered_by_staff_id, encounter_code, encounter_type)
    VALUES (h, patient_key, registrar, code, kind) RETURNING id INTO key;
    RETURN key;
END;
$$;

CREATE FUNCTION hospitalflow_care.set_team_assignment(h uuid, encounter_key uuid, staff_key uuid, duty hospitalflow_care.care_team_kind, assign boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_care.current_staff(h);
        admission_context boolean;
BEGIN
    SELECT e.status = 'REGISTERED' AND e.registered_by_staff_id = actor
      INTO admission_context FROM hospitalflow_care.encounters e WHERE e.id = encounter_key AND e.hospital_id = h FOR UPDATE;
    IF actor IS NULL OR staff_key = actor OR assign IS NULL
      OR NOT hospitalflow_iam.has_hospital_permission(h, 'care.team.assignment.manage')
      OR NOT (COALESCE(admission_context, false) OR hospitalflow_care.can_care(h, encounter_key, 'care.team.assignment.manage')) THEN
        RAISE EXCEPTION 'Care operation denied.' USING ERRCODE = '42501';
    END IF;
    IF assign THEN
        INSERT INTO hospitalflow_care.care_team_assignments (hospital_id, encounter_id, staff_id, kind)
        VALUES (h, encounter_key, staff_key, duty);
    ELSE
        UPDATE hospitalflow_care.care_team_assignments a SET ended_at = GREATEST(clock_timestamp(), a.started_at)
        WHERE a.hospital_id = h AND a.encounter_id = encounter_key AND a.staff_id = staff_key AND a.kind = duty AND a.ended_at IS NULL;
    END IF;
    RETURN FOUND;
END;
$$;

CREATE FUNCTION hospitalflow_care.transition_encounter(h uuid, encounter_key uuid, desired hospitalflow_care.encounter_status)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE current_status hospitalflow_care.encounter_status;
        boundary timestamptz(3) := clock_timestamp();
BEGIN
    SELECT e.status INTO current_status FROM hospitalflow_care.encounters e
      WHERE e.id = encounter_key AND e.hospital_id = h FOR UPDATE;
    IF NOT hospitalflow_care.can_care(h, encounter_key, 'encounter.lifecycle.manage') THEN
        RAISE EXCEPTION 'Care operation denied.' USING ERRCODE = '42501';
    END IF;
    IF desired IS NULL OR desired = current_status OR desired = 'REGISTERED' THEN
        RAISE EXCEPTION 'Invalid encounter transition.' USING ERRCODE = '23514';
    END IF;
    IF desired IN ('COMPLETED','CANCELLED') THEN
        IF EXISTS (SELECT 1 FROM hospitalflow_care.encounter_locations l WHERE l.encounter_id = encounter_key AND l.ended_at IS NULL) THEN
            RAISE EXCEPTION 'Release the current location before closing the encounter.' USING ERRCODE = '23514';
        END IF;
        UPDATE hospitalflow_care.care_team_assignments a SET ended_at = GREATEST(boundary, a.started_at)
        WHERE a.encounter_id = encounter_key AND a.ended_at IS NULL;
    END IF;
    UPDATE hospitalflow_care.encounters e SET status = desired,
           closed_at = CASE WHEN desired IN ('COMPLETED','CANCELLED') THEN GREATEST(boundary, e.opened_at) END
    WHERE e.id = encounter_key AND e.hospital_id = h;
END;
$$;

CREATE FUNCTION hospitalflow_care.move_encounter(h uuid, encounter_key uuid, target_department uuid,
                          target_ward uuid, target_room uuid, target_bed uuid, expected_location uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE current_status hospitalflow_care.encounter_status;
        old_location hospitalflow_care.encounter_locations%ROWTYPE;
        bed_room uuid;
        mapped_department uuid;
        mapped_ward uuid;
        boundary timestamptz(3);
        key uuid;
BEGIN
    SELECT e.status INTO current_status FROM hospitalflow_care.encounters e
      WHERE e.id = encounter_key AND e.hospital_id = h FOR UPDATE;
    IF NOT hospitalflow_care.can_care(h, encounter_key, 'encounter.location.manage') OR current_status IS DISTINCT FROM 'ACTIVE' THEN
        RAISE EXCEPTION 'Care operation denied.' USING ERRCODE = '42501';
    END IF;

    SELECT l.* INTO old_location FROM hospitalflow_care.encounter_locations l
    WHERE l.encounter_id = encounter_key AND l.ended_at IS NULL;
    IF old_location.id IS DISTINCT FROM expected_location THEN
        RAISE EXCEPTION 'Current location changed. Read and confirm the intended operation.' USING ERRCODE = '40001';
    END IF;
    IF (target_bed IS NOT NULL OR old_location.bed_id IS NOT NULL)
       AND NOT hospitalflow_care.can_care(h, encounter_key, 'bed.assignment.manage') THEN
        RAISE EXCEPTION 'Care operation denied.' USING ERRCODE = '42501';
    END IF;
    -- Serialize releases and acquisitions on both beds in key order before choosing a boundary.
    PERFORM b.id FROM hospitalflow_org.beds b WHERE b.hospital_id = h
      AND b.id IN (old_location.bed_id, target_bed) ORDER BY b.id FOR UPDATE;
    IF target_bed IS NOT NULL THEN
        SELECT b.room_id INTO bed_room FROM hospitalflow_org.beds b
        WHERE b.hospital_id = h AND b.id = target_bed AND b.status = 'ACTIVE';
        IF NOT FOUND OR (target_room IS NOT NULL AND target_room <> bed_room) THEN
            RAISE EXCEPTION 'Bed does not match an active location in the hospital.' USING ERRCODE = '23514';
        END IF;
        target_room := bed_room;
    END IF;
    IF target_room IS NOT NULL THEN
        SELECT department_id, ward_id INTO mapped_department, mapped_ward
        FROM hospitalflow_org.room_assignments WHERE hospital_id = h AND room_id = target_room FOR SHARE;
        IF (target_department IS NOT NULL AND target_department IS DISTINCT FROM mapped_department)
           OR (target_ward IS NOT NULL AND target_ward IS DISTINCT FROM mapped_ward) THEN
            RAISE EXCEPTION 'Organizational location does not match the room.' USING ERRCODE = '23514';
        END IF;
        target_department := mapped_department;
        target_ward := mapped_ward;
    END IF;
    IF target_ward IS NOT NULL AND target_department IS NULL THEN
        RAISE EXCEPTION 'A ward requires a department.' USING ERRCODE = '23514';
    END IF;

    IF old_location.id IS NOT NULL AND
       (old_location.department_id, old_location.ward_id, old_location.room_id, old_location.bed_id)
          IS NOT DISTINCT FROM (target_department, target_ward, target_room, target_bed) THEN
        RETURN old_location.id;
    END IF;

    boundary := GREATEST(clock_timestamp(), old_location.started_at,
        (SELECT max(l.ended_at) FROM hospitalflow_care.encounter_locations l
         WHERE l.hospital_id = h AND l.encounter_id = encounter_key),
        (SELECT max(l.ended_at) FROM hospitalflow_care.encounter_locations l
         WHERE l.hospital_id = h AND l.room_id = target_room AND l.bed_id = target_bed));
    IF old_location.id IS NOT NULL THEN
        UPDATE hospitalflow_care.encounter_locations l SET ended_at = boundary WHERE l.id = old_location.id;
    END IF;
    IF target_department IS NOT NULL OR target_room IS NOT NULL THEN
        INSERT INTO hospitalflow_care.encounter_locations (hospital_id, encounter_id, department_id, ward_id, room_id, bed_id, started_at)
        VALUES (h, encounter_key, target_department, target_ward, target_room, target_bed, boundary) RETURNING id INTO key;
    END IF;
    RETURN key;
END;
$$;

ALTER TABLE hospitalflow_care.patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE hospitalflow_care.patient_account_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE hospitalflow_care.staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE hospitalflow_care.staff_department_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE hospitalflow_care.encounters ENABLE ROW LEVEL SECURITY;
ALTER TABLE hospitalflow_care.encounter_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE hospitalflow_care.care_team_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE hospitalflow_care.care_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY patients_read ON hospitalflow_care.patients FOR SELECT TO hospitalflow_runtime
    USING (hospitalflow_care.may_read_patient(hospital_id, id));
CREATE POLICY staff_read ON hospitalflow_care.staff FOR SELECT TO hospitalflow_runtime
    USING (hospitalflow_care.current_staff(hospital_id) = id OR hospitalflow_iam.has_hospital_permission(hospital_id, 'staff.record.read'));
CREATE POLICY departments_read ON hospitalflow_care.staff_department_assignments FOR SELECT TO hospitalflow_runtime
    USING (hospitalflow_care.current_staff(hospital_id) = staff_id OR hospitalflow_iam.has_hospital_permission(hospital_id, 'staff.record.read'));
CREATE POLICY encounters_read ON hospitalflow_care.encounters FOR SELECT TO hospitalflow_runtime
    USING (hospitalflow_care.can_care(hospital_id, id, 'encounter.read.assigned'));
CREATE POLICY encounter_locations_read ON hospitalflow_care.encounter_locations FOR SELECT TO hospitalflow_runtime
    USING (hospitalflow_care.can_care(hospital_id, encounter_id, 'encounter.read.assigned'));
CREATE POLICY care_team_assignments_read ON hospitalflow_care.care_team_assignments FOR SELECT TO hospitalflow_runtime
    USING (hospitalflow_care.can_care(hospital_id, encounter_id, 'encounter.read.assigned'));
CREATE POLICY patients_deny_insert ON hospitalflow_care.patients AS RESTRICTIVE FOR INSERT TO hospitalflow_runtime WITH CHECK (false);
CREATE POLICY patients_deny_update ON hospitalflow_care.patients AS RESTRICTIVE FOR UPDATE TO hospitalflow_runtime USING (false) WITH CHECK (false);
CREATE POLICY staff_deny_insert ON hospitalflow_care.staff AS RESTRICTIVE FOR INSERT TO hospitalflow_runtime WITH CHECK (false);
CREATE POLICY staff_deny_update ON hospitalflow_care.staff AS RESTRICTIVE FOR UPDATE TO hospitalflow_runtime USING (false) WITH CHECK (false);
CREATE POLICY encounters_deny_insert ON hospitalflow_care.encounters AS RESTRICTIVE FOR INSERT TO hospitalflow_runtime WITH CHECK (false);
CREATE POLICY encounters_deny_update ON hospitalflow_care.encounters AS RESTRICTIVE FOR UPDATE TO hospitalflow_runtime USING (false) WITH CHECK (false);
CREATE POLICY encounter_locations_deny_insert ON hospitalflow_care.encounter_locations AS RESTRICTIVE FOR INSERT TO hospitalflow_runtime WITH CHECK (false);
CREATE POLICY encounter_locations_deny_update ON hospitalflow_care.encounter_locations AS RESTRICTIVE FOR UPDATE TO hospitalflow_runtime USING (false) WITH CHECK (false);
CREATE POLICY staff_department_assignments_deny_insert ON hospitalflow_care.staff_department_assignments AS RESTRICTIVE FOR INSERT TO hospitalflow_runtime WITH CHECK (false);
CREATE POLICY staff_department_assignments_deny_update ON hospitalflow_care.staff_department_assignments AS RESTRICTIVE FOR UPDATE TO hospitalflow_runtime USING (false) WITH CHECK (false);
CREATE POLICY care_team_assignments_deny_insert ON hospitalflow_care.care_team_assignments AS RESTRICTIVE FOR INSERT TO hospitalflow_runtime WITH CHECK (false);
CREATE POLICY care_team_assignments_deny_update ON hospitalflow_care.care_team_assignments AS RESTRICTIVE FOR UPDATE TO hospitalflow_runtime USING (false) WITH CHECK (false);
CREATE POLICY patient_account_links_deny_insert ON hospitalflow_care.patient_account_links AS RESTRICTIVE FOR INSERT TO hospitalflow_runtime WITH CHECK (false);
CREATE POLICY patient_account_links_deny_update ON hospitalflow_care.patient_account_links AS RESTRICTIVE FOR UPDATE TO hospitalflow_runtime USING (false) WITH CHECK (false);
CREATE POLICY care_events_deny_insert ON hospitalflow_care.care_events AS RESTRICTIVE FOR INSERT TO hospitalflow_runtime WITH CHECK (false);
CREATE POLICY care_events_deny_update ON hospitalflow_care.care_events AS RESTRICTIVE FOR UPDATE TO hospitalflow_runtime USING (false) WITH CHECK (false);

REVOKE ALL ON SCHEMA hospitalflow_care FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA hospitalflow_care FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hospitalflow_care FROM PUBLIC;
REVOKE ALL ON TYPE hospitalflow_care.registry_status, hospitalflow_care.identity_status, hospitalflow_care.encounter_type, hospitalflow_care.encounter_status, hospitalflow_care.care_team_kind FROM PUBLIC;
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM (
            SELECT nspacl AS acl FROM pg_namespace WHERE oid = 'hospitalflow_care'::regnamespace
            UNION ALL SELECT relacl FROM pg_class WHERE relnamespace = 'hospitalflow_care'::regnamespace
            UNION ALL SELECT proacl FROM pg_proc WHERE pronamespace = 'hospitalflow_care'::regnamespace
            UNION ALL SELECT typacl FROM pg_type WHERE typnamespace = 'hospitalflow_care'::regnamespace
        ) o CROSS JOIN LATERAL aclexplode(o.acl) a
        WHERE a.grantee <> CURRENT_USER::regrole::oid
    ) THEN
        RAISE EXCEPTION 'Care schema requires owner-only default privileges.';
    END IF;
END;
$$;
GRANT USAGE ON SCHEMA hospitalflow_care TO hospitalflow_runtime, hospitalflow_identity_sync;
GRANT SELECT ON hospitalflow_care.patients,
    hospitalflow_care.staff,
    hospitalflow_care.staff_department_assignments,
    hospitalflow_care.encounters,
    hospitalflow_care.encounter_locations,
    hospitalflow_care.care_team_assignments
    TO hospitalflow_runtime;
GRANT EXECUTE ON FUNCTION hospitalflow_care.current_staff(uuid), hospitalflow_care.can_care(uuid, uuid, text), hospitalflow_care.may_read_patient(uuid, uuid),
    hospitalflow_care.register_patient(uuid, text),
    hospitalflow_care.register_staff(uuid, uuid, text),
    hospitalflow_care.set_staff_status(uuid, uuid, hospitalflow_care.registry_status),
    hospitalflow_care.set_department_assignment(uuid, uuid, uuid, uuid, boolean),
    hospitalflow_care.register_encounter(uuid, uuid, text, hospitalflow_care.encounter_type),
    hospitalflow_care.set_team_assignment(uuid, uuid, uuid, hospitalflow_care.care_team_kind, boolean),
    hospitalflow_care.transition_encounter(uuid, uuid, hospitalflow_care.encounter_status),
    hospitalflow_care.move_encounter(uuid, uuid, uuid, uuid, uuid, uuid, uuid)
    TO hospitalflow_runtime;
GRANT EXECUTE ON FUNCTION hospitalflow_care.verify_patient(uuid, uuid), hospitalflow_care.set_patient_account(uuid, uuid, uuid, boolean)
    TO hospitalflow_identity_sync;

INSERT INTO hospitalflow_iam.permissions (code, description) VALUES
    ('patient.record.create', 'patient record create in the authorized hospital context'),
    ('staff.record.manage', 'staff record manage in the authorized hospital context'),
    ('staff.department.assignment.manage', 'staff department assignment manage in the authorized hospital context'),
    ('encounter.create', 'encounter create in the authorized hospital context'),
    ('care.team.assignment.manage', 'care team assignment manage in the authorized hospital context'),
    ('encounter.lifecycle.manage', 'encounter lifecycle manage in the authorized hospital context'),
    ('encounter.location.manage', 'encounter location manage in the authorized hospital context'),
    ('patient.record.read.assigned', 'patient record read assigned in the authorized hospital context'),
    ('encounter.read.assigned', 'encounter read assigned in the authorized hospital context'),
    ('staff.record.read', 'staff record read in the authorized hospital context'),
    ('bed.assignment.manage', 'bed assignment manage in the authorized hospital context');

INSERT INTO hospitalflow_iam.role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM hospitalflow_iam.roles r CROSS JOIN hospitalflow_iam.permissions p
JOIN (VALUES
    ('patient.record.create', 'HOSPITAL_ADMIN'),
    ('patient.record.create', 'RECEPTIONIST'),
    ('staff.record.manage', 'HOSPITAL_ADMIN'),
    ('staff.department.assignment.manage', 'HOSPITAL_ADMIN'),
    ('encounter.create', 'RECEPTIONIST'),
    ('care.team.assignment.manage', 'RECEPTIONIST'),
    ('care.team.assignment.manage', 'DOCTOR'),
    ('care.team.assignment.manage', 'HEAD_NURSE'),
    ('encounter.lifecycle.manage', 'DOCTOR'),
    ('encounter.location.manage', 'DOCTOR'),
    ('encounter.location.manage', 'NURSE'),
    ('encounter.location.manage', 'HEAD_NURSE'),
    ('patient.record.read.assigned', 'DOCTOR'),
    ('patient.record.read.assigned', 'NURSE'),
    ('patient.record.read.assigned', 'HEAD_NURSE'),
    ('encounter.read.assigned', 'DOCTOR'),
    ('encounter.read.assigned', 'NURSE'),
    ('encounter.read.assigned', 'HEAD_NURSE'),
    ('staff.record.read', 'HOSPITAL_ADMIN'),
    ('bed.assignment.manage', 'DOCTOR'),
    ('bed.assignment.manage', 'NURSE'),
    ('bed.assignment.manage', 'HEAD_NURSE')
) AS grants(permission, role) ON p.code = grants.permission
WHERE r.code = grants.role AND r.scope = 'HOSPITAL';

COMMIT;
