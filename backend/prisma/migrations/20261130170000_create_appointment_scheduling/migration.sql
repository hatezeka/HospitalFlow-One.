BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

CREATE SCHEMA hospitalflow_extensions;
REVOKE ALL ON SCHEMA hospitalflow_extensions FROM PUBLIC;
CREATE EXTENSION btree_gist WITH SCHEMA hospitalflow_extensions;
CREATE SCHEMA hospitalflow_appointments;

CREATE TYPE hospitalflow_appointments.exception_kind AS ENUM ('UNAVAILABLE', 'ADDITIONAL');
CREATE TYPE hospitalflow_appointments.appointment_status AS ENUM (
    'REQUESTED', 'CONFIRMED', 'CHECKED_IN', 'IN_PROGRESS', 'COMPLETED',
    'CANCELLED', 'REJECTED', 'NO_SHOW', 'RESCHEDULED', 'EXPIRED'
);
CREATE TYPE hospitalflow_appointments.change_reason AS ENUM (
    'PATIENT_REQUEST', 'SCHEDULING_CHANGE', 'PROVIDER_UNAVAILABLE', 'HOLD_EXPIRED'
);
CREATE TYPE hospitalflow_appointments.waiting_status AS ENUM ('WAITING', 'WITHDRAWN');

CREATE TABLE hospitalflow_care.professional_specializations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    code varchar(32) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
    name varchar(120) NOT NULL CHECK (name <> '' AND name !~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]'),
    active boolean NOT NULL DEFAULT true,
    version integer NOT NULL DEFAULT 0 CHECK (version >= 0),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP CHECK (updated_at >= created_at),
    UNIQUE (hospital_id, id),
    UNIQUE (hospital_id, code)
);

CREATE TABLE hospitalflow_care.staff_specializations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    specialization_id uuid NOT NULL,
    assigned_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ended_at timestamptz(3),
    FOREIGN KEY (hospital_id, staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id, specialization_id) REFERENCES hospitalflow_care.professional_specializations(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (ended_at IS NULL OR ended_at >= assigned_at)
);
CREATE UNIQUE INDEX staff_specializations_one_active
    ON hospitalflow_care.staff_specializations(hospital_id,staff_id,specialization_id) WHERE ended_at IS NULL;
CREATE INDEX staff_specializations_hospital_id_staff_id_idx
    ON hospitalflow_care.staff_specializations(hospital_id,staff_id);
CREATE INDEX staff_specializations_hospital_id_specialization_id_idx
    ON hospitalflow_care.staff_specializations(hospital_id,specialization_id);

CREATE TABLE hospitalflow_appointments.scheduling_revisions (
    hospital_id uuid PRIMARY KEY REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0)
);

CREATE TABLE hospitalflow_appointments.providers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    public_name varchar(120) NOT NULL CHECK (public_name <> '' AND public_name !~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]'),
    enabled boolean NOT NULL DEFAULT true,
    version integer NOT NULL DEFAULT 0 CHECK (version >= 0),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP CHECK (updated_at >= created_at),
    FOREIGN KEY (hospital_id, staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,staff_id)
);

CREATE TABLE hospitalflow_appointments.appointment_types (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    department_id uuid NOT NULL,
    specialization_id uuid,
    code varchar(32) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
    name varchar(120) NOT NULL CHECK (name <> '' AND name !~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]'),
    duration_minutes integer NOT NULL CHECK (duration_minutes BETWEEN 5 AND 480),
    requires_confirmation boolean NOT NULL DEFAULT false,
    active boolean NOT NULL DEFAULT true,
    version integer NOT NULL DEFAULT 0 CHECK (version >= 0),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP CHECK (updated_at >= created_at),
    FOREIGN KEY (hospital_id, department_id) REFERENCES hospitalflow_org.departments(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id, specialization_id) REFERENCES hospitalflow_care.professional_specializations(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    UNIQUE (hospital_id,code),
    UNIQUE (hospital_id,department_id,id)
);
CREATE INDEX appointment_types_hospital_id_specialization_id_idx
    ON hospitalflow_appointments.appointment_types(hospital_id,specialization_id);

CREATE TABLE hospitalflow_appointments.working_schedules (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    provider_id uuid NOT NULL,
    department_id uuid NOT NULL,
    weekday integer NOT NULL CHECK (weekday BETWEEN 1 AND 7),
    start_minute integer NOT NULL CHECK (start_minute BETWEEN 0 AND 1439),
    end_minute integer NOT NULL CHECK (end_minute BETWEEN 1 AND 1440),
    valid_from date NOT NULL,
    valid_until date NOT NULL,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    retired_at timestamptz(3),
    FOREIGN KEY (hospital_id,provider_id) REFERENCES hospitalflow_appointments.providers(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,department_id) REFERENCES hospitalflow_org.departments(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (start_minute < end_minute),
    CHECK (isfinite(valid_from) AND isfinite(valid_until) AND valid_from < valid_until),
    CHECK (retired_at IS NULL OR retired_at >= created_at),
    CONSTRAINT working_schedules_no_overlap EXCLUDE USING gist (
        provider_id hospitalflow_extensions.gist_uuid_ops WITH =,
        weekday hospitalflow_extensions.gist_int4_ops WITH =,
        daterange(valid_from,valid_until,'[)') WITH &&,
        int4range(start_minute,end_minute,'[)') WITH &&
    ) WHERE (retired_at IS NULL)
);
CREATE INDEX working_schedules_hospital_id_provider_id_idx
    ON hospitalflow_appointments.working_schedules(hospital_id,provider_id);
CREATE INDEX working_schedules_hospital_id_department_id_idx
    ON hospitalflow_appointments.working_schedules(hospital_id,department_id);

CREATE TABLE hospitalflow_appointments.schedule_exceptions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    provider_id uuid,
    department_id uuid,
    kind hospitalflow_appointments.exception_kind NOT NULL,
    starts_at timestamptz(3) NOT NULL,
    ends_at timestamptz(3) NOT NULL,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    retired_at timestamptz(3),
    FOREIGN KEY (hospital_id,provider_id) REFERENCES hospitalflow_appointments.providers(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,department_id) REFERENCES hospitalflow_org.departments(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (isfinite(starts_at) AND isfinite(ends_at) AND starts_at < ends_at),
    CHECK (retired_at IS NULL OR retired_at >= created_at),
    CHECK ((kind='UNAVAILABLE' AND department_id IS NULL) OR
           (kind='ADDITIONAL' AND provider_id IS NOT NULL AND department_id IS NOT NULL))
);
CREATE INDEX schedule_exceptions_hospital_id_provider_id_starts_at_idx
    ON hospitalflow_appointments.schedule_exceptions(hospital_id,provider_id,starts_at);
CREATE INDEX schedule_exceptions_hospital_id_department_id_idx
    ON hospitalflow_appointments.schedule_exceptions(hospital_id,department_id);

CREATE TABLE hospitalflow_appointments.appointments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    patient_id uuid NOT NULL,
    provider_id uuid NOT NULL,
    department_id uuid NOT NULL,
    appointment_type_id uuid NOT NULL,
    originator_membership_id uuid NOT NULL,
    rescheduled_from_id uuid UNIQUE,
    starts_at timestamptz(3) NOT NULL,
    ends_at timestamptz(3) NOT NULL,
    duration_minutes integer NOT NULL CHECK (duration_minutes BETWEEN 5 AND 480),
    time_zone varchar(64) NOT NULL,
    status hospitalflow_appointments.appointment_status NOT NULL,
    hold_until timestamptz(3),
    reason hospitalflow_appointments.change_reason,
    checked_in_at timestamptz(3),
    started_at timestamptz(3),
    finished_at timestamptz(3),
    version integer NOT NULL DEFAULT 0 CHECK (version >= 0),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP CHECK (updated_at >= created_at),
    UNIQUE (hospital_id,patient_id,id),
    FOREIGN KEY (hospital_id,patient_id) REFERENCES hospitalflow_care.patients(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,provider_id) REFERENCES hospitalflow_appointments.providers(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,department_id,appointment_type_id)
        REFERENCES hospitalflow_appointments.appointment_types(hospital_id,department_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,originator_membership_id)
        REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,patient_id,rescheduled_from_id)
        REFERENCES hospitalflow_appointments.appointments(hospital_id,patient_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (id <> rescheduled_from_id),
    CHECK (isfinite(starts_at) AND isfinite(ends_at) AND starts_at < ends_at AND
           ends_at - starts_at = make_interval(mins => duration_minutes)),
    CHECK (hold_until IS NULL OR (hold_until > created_at AND hold_until <= starts_at)),
    CHECK (status NOT IN ('REQUESTED','EXPIRED','REJECTED') OR hold_until IS NOT NULL),
    CHECK ((status IN ('CANCELLED','REJECTED','RESCHEDULED','EXPIRED')) = (reason IS NOT NULL)),
    CHECK ((status='EXPIRED') = (reason IS NOT DISTINCT FROM 'HOLD_EXPIRED')),
    CHECK ((status IN ('CHECKED_IN','IN_PROGRESS','COMPLETED')) = (checked_in_at IS NOT NULL) OR status='CANCELLED'),
    CHECK ((status IN ('IN_PROGRESS','COMPLETED')) = (started_at IS NOT NULL)),
    CHECK ((status='COMPLETED') = (finished_at IS NOT NULL)),
    CHECK ((checked_in_at IS NULL OR checked_in_at >= created_at) AND
           (started_at IS NULL OR started_at >= checked_in_at) AND
           (finished_at IS NULL OR finished_at >= started_at)),
    CONSTRAINT appointments_provider_no_overlap EXCLUDE USING gist (
        provider_id hospitalflow_extensions.gist_uuid_ops WITH =,
        tstzrange(starts_at,ends_at,'[)') WITH &&
    ) WHERE (status IN ('REQUESTED','CONFIRMED','CHECKED_IN','IN_PROGRESS'))
);
CREATE UNIQUE INDEX appointments_one_consultation_per_provider
    ON hospitalflow_appointments.appointments(provider_id) WHERE status='IN_PROGRESS';
CREATE INDEX appointments_hospital_id_provider_id_starts_at_idx
    ON hospitalflow_appointments.appointments(hospital_id,provider_id,starts_at);
CREATE INDEX appointments_hospital_id_department_id_appointment_type_id_idx
    ON hospitalflow_appointments.appointments(hospital_id,department_id,appointment_type_id);
CREATE INDEX appointments_hospital_id_originator_membership_id_idx
    ON hospitalflow_appointments.appointments(hospital_id,originator_membership_id);
CREATE INDEX appointments_hospital_id_starts_at_idx
    ON hospitalflow_appointments.appointments(hospital_id,starts_at);

CREATE TABLE hospitalflow_appointments.waiting_entries (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    department_id uuid NOT NULL,
    patient_id uuid NOT NULL,
    appointment_type_id uuid NOT NULL,
    preferred_provider_id uuid,
    originator_membership_id uuid NOT NULL,
    valid_from date NOT NULL,
    valid_until date NOT NULL,
    status hospitalflow_appointments.waiting_status NOT NULL DEFAULT 'WAITING',
    version integer NOT NULL DEFAULT 0 CHECK (version >= 0),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP CHECK (updated_at >= created_at),
    FOREIGN KEY (hospital_id,patient_id) REFERENCES hospitalflow_care.patients(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,department_id,appointment_type_id)
        REFERENCES hospitalflow_appointments.appointment_types(hospital_id,department_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,preferred_provider_id) REFERENCES hospitalflow_appointments.providers(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,originator_membership_id)
        REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (isfinite(valid_from) AND isfinite(valid_until) AND valid_from < valid_until)
);
CREATE UNIQUE INDEX waiting_entries_one_active ON hospitalflow_appointments.waiting_entries(hospital_id,patient_id,appointment_type_id)
    WHERE status='WAITING';
CREATE INDEX waiting_entries_hospital_id_patient_id_idx ON hospitalflow_appointments.waiting_entries(hospital_id,patient_id);
CREATE INDEX waiting_entries_hospital_id_department_id_appointment_type_idx
    ON hospitalflow_appointments.waiting_entries(hospital_id,department_id,appointment_type_id,created_at,id);
CREATE INDEX waiting_entries_hospital_id_preferred_provider_id_idx
    ON hospitalflow_appointments.waiting_entries(hospital_id,preferred_provider_id);
CREATE INDEX waiting_entries_hospital_id_originator_membership_id_idx
    ON hospitalflow_appointments.waiting_entries(hospital_id,originator_membership_id);

-- The existing event envelope and outbox serve both domains. Appointment events have no workflow request.
ALTER TABLE hospitalflow_workflow.workflow_events ALTER COLUMN request_id DROP NOT NULL;
ALTER TABLE hospitalflow_workflow.workflow_events ADD CONSTRAINT workflow_events_appointment_source_check
    CHECK ((request_id IS NULL) = (event_type LIKE 'appointment.%'));
ALTER TABLE hospitalflow_workflow.workflow_events ADD CONSTRAINT workflow_events_hospital_id_fkey
    FOREIGN KEY (hospital_id) REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT;
CREATE INDEX workflow_events_hospital_id_resource_id_created_at_idx
    ON hospitalflow_workflow.workflow_events(hospital_id,resource_id,created_at);

CREATE FUNCTION hospitalflow_appointments.require_scope(allowed boolean)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF allowed IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'Appointment operation denied.' USING ERRCODE='42501';
    END IF;
END;
$$;

CREATE FUNCTION hospitalflow_appointments.has_permission(h uuid, permissions text[])
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (SELECT 1 FROM unnest(permissions) p(code)
        WHERE hospitalflow_iam.has_hospital_permission(h,p.code));
$$;

CREATE FUNCTION hospitalflow_appointments.enter_mutation(h uuid, permissions text[])
RETURNS text LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE zone text;
BEGIN
    PERFORM hospitalflow_appointments.require_scope(hospitalflow_appointments.has_permission(h,permissions));
    SELECT timezone INTO zone FROM hospitalflow.hospitals WHERE id=h AND status='ACTIVE' FOR SHARE;
    PERFORM hospitalflow_appointments.require_scope(zone IS NOT NULL);
    -- A write serializes calendar and booking changes even for an older snapshot.
    INSERT INTO hospitalflow_appointments.scheduling_revisions AS g (hospital_id) VALUES(h)
    ON CONFLICT (hospital_id) DO UPDATE SET revision=g.revision+1;
    PERFORM hospitalflow_appointments.require_scope(hospitalflow_appointments.has_permission(h,permissions));
    RETURN zone;
END;
$$;

CREATE FUNCTION hospitalflow_appointments.active_department(h uuid, dept uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (SELECT 1 FROM hospitalflow_org.departments d
        WHERE d.hospital_id=h AND d.id=dept AND d.status='ACTIVE');
$$;

CREATE FUNCTION hospitalflow_appointments.in_department(h uuid, staff_key uuid, dept uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_appointments.active_department(h,dept) AND EXISTS (
        SELECT 1 FROM hospitalflow_care.staff_department_assignments a
        LEFT JOIN hospitalflow_org.wards w ON w.id=a.ward_id AND w.hospital_id=h
        WHERE a.hospital_id=h AND a.staff_id=staff_key AND a.department_id=dept AND a.ended_at IS NULL
            AND (a.ward_id IS NULL OR w.status='ACTIVE'));
$$;

CREATE FUNCTION hospitalflow_appointments.for_reception(h uuid, dept uuid, permission_code text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_coordination.has_staff_permission(
        h,hospitalflow_care.current_staff(h),'RECEPTIONIST',permission_code)
    AND hospitalflow_appointments.in_department(h,hospitalflow_care.current_staff(h),dept);
$$;

CREATE FUNCTION hospitalflow_appointments.provider_eligible(h uuid, provider uuid, dept uuid, specialization uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (
        SELECT 1 FROM hospitalflow_appointments.providers p
        WHERE p.hospital_id=h AND p.id=provider AND p.enabled
            AND hospitalflow_coordination.has_staff_permission(h,p.staff_id,'DOCTOR','appointment.execute')
            AND hospitalflow_appointments.in_department(h,p.staff_id,dept)
            AND (specialization IS NULL OR EXISTS (
                SELECT 1 FROM hospitalflow_care.staff_specializations a
                JOIN hospitalflow_care.professional_specializations s
                  ON s.hospital_id=a.hospital_id AND s.id=a.specialization_id
                WHERE a.hospital_id=h AND a.staff_id=p.staff_id AND a.specialization_id=specialization
                  AND a.ended_at IS NULL AND s.active)));
$$;

CREATE FUNCTION hospitalflow_appointments.is_provider(h uuid, provider uuid, dept uuid, permission_code text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (
        SELECT 1 FROM hospitalflow_appointments.providers p
        WHERE p.hospital_id=h AND p.id=provider AND p.staff_id=hospitalflow_care.current_staff(h)
          AND hospitalflow_coordination.has_staff_permission(h,p.staff_id,'DOCTOR',permission_code)
          AND hospitalflow_appointments.in_department(h,p.staff_id,dept));
$$;

CREATE FUNCTION hospitalflow_appointments.can_schedule(h uuid, provider uuid, dept uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_iam.has_hospital_permission(h,'appointment.schedule.manage')
        OR hospitalflow_appointments.is_provider(h,provider,dept,'appointment.schedule.manage.self');
$$;

CREATE FUNCTION hospitalflow_appointments.for_patient(h uuid, patient uuid, permission_code text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_iam.has_hospital_permission(h,permission_code)
        AND hospitalflow_workflow.linked_patient(h,patient);
$$;

CREATE FUNCTION hospitalflow_appointments.can_discover(h uuid, dept uuid, permission_code text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_appointments.active_department(h,dept) AND (
        hospitalflow_appointments.for_reception(h,dept,permission_code)
        OR (hospitalflow_iam.has_hospital_permission(h,permission_code)
          AND hospitalflow_workflow.member_has_role(hospitalflow_workflow.member(h),ARRAY['PATIENT'])
          AND EXISTS (
            SELECT 1 FROM hospitalflow_care.patient_account_links l
            JOIN hospitalflow_iam.application_profiles p ON p.id=l.profile_id
            WHERE p.auth_user_id=hospitalflow_iam.auth_subject() AND l.hospital_id=h AND l.ended_at IS NULL
              AND hospitalflow_workflow.linked_patient(h,l.patient_id))));
$$;

CREATE FUNCTION hospitalflow_appointments.time_input(value text, zone text)
RETURNS timestamptz LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE instant timestamptz;
BEGIN
    IF value IS NULL OR value COLLATE "C" !~
        '^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](\.[0-9]{1,3})?(Z|[+-](0[0-9]|1[0-4]):[0-5][0-9])$'
    THEN RAISE EXCEPTION 'Use an ISO timestamp with Z or an explicit hospital offset.' USING ERRCODE='22007'; END IF;
    instant := value::timestamptz;
    IF right(value,1) <> 'Z' AND instant AT TIME ZONE zone <> left(value,length(value)-6)::timestamp THEN
        RAISE EXCEPTION 'The wall time and offset do not match the hospital time zone.' USING ERRCODE='22007';
    END IF;
    RETURN instant;
END;
$$;

-- Return wire timestamps with their UTC offset, independent of session display rules and drivers.
CREATE FUNCTION hospitalflow_appointments.utc_text(instant timestamptz)
RETURNS text LANGUAGE sql STABLE STRICT SET search_path = pg_catalog, pg_temp AS $$
    SELECT to_char(instant AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
$$;

CREATE FUNCTION hospitalflow_appointments.reserves(
    status hospitalflow_appointments.appointment_status, hold_until timestamptz, checked_at timestamptz
) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT status IN ('CONFIRMED','CHECKED_IN','IN_PROGRESS') OR (status='REQUESTED' AND hold_until>checked_at);
$$;

CREATE FUNCTION hospitalflow_appointments.schedule_covers(
    s hospitalflow_appointments.working_schedules, local_start timestamp, local_end timestamp
) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT local_start::date >= s.valid_from AND local_start::date < s.valid_until
        AND extract(isodow FROM local_start)=s.weekday
        AND local_start >= local_start::date + make_interval(mins=>s.start_minute)
        AND local_end <= local_start::date + make_interval(mins=>s.end_minute);
$$;

CREATE FUNCTION hospitalflow_appointments.slot_is_open(
    h uuid, provider uuid, dept uuid, start_at timestamptz, end_at timestamptz, zone text,
    checked_at timestamptz, ignore_appointment uuid
) RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    WITH local_clock AS (
        SELECT start_at AT TIME ZONE zone AS local_start,end_at AT TIME ZONE zone AS local_end
    )
    SELECT start_at>checked_at AND start_at<end_at
        AND local_end-local_start=end_at-start_at
        AND local_start=date_trunc('minute',local_start)
        AND mod(extract(minute FROM local_start)::integer,5)=0
        AND (EXISTS (
            SELECT 1 FROM hospitalflow_appointments.working_schedules s
            WHERE s.hospital_id=h AND s.provider_id=provider AND s.department_id=dept AND s.retired_at IS NULL
              AND hospitalflow_appointments.schedule_covers(s,local_start,local_end)
        ) OR EXISTS (
            SELECT 1 FROM hospitalflow_appointments.schedule_exceptions x
            WHERE x.hospital_id=h AND x.provider_id=provider AND x.department_id=dept
              AND x.retired_at IS NULL AND x.kind='ADDITIONAL' AND x.starts_at<=start_at AND x.ends_at>=end_at
        )) AND NOT EXISTS (
            SELECT 1 FROM hospitalflow_appointments.schedule_exceptions x
            WHERE x.hospital_id=h AND (x.provider_id=provider OR x.provider_id IS NULL)
              AND x.retired_at IS NULL AND x.kind='UNAVAILABLE' AND x.starts_at<end_at AND x.ends_at>start_at
        ) AND NOT EXISTS (
            SELECT 1 FROM hospitalflow_appointments.appointments a
            WHERE a.hospital_id=h AND a.provider_id=provider AND a.id IS DISTINCT FROM ignore_appointment
              AND a.starts_at<end_at AND a.ends_at>start_at
              AND hospitalflow_appointments.reserves(a.status,a.hold_until,checked_at))
    FROM local_clock;
$$;

CREATE FUNCTION hospitalflow_appointments.event(
    h uuid, resource uuid, kind text, metadata jsonb, publish boolean DEFAULT false
) RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE event_key uuid;
BEGIN
    INSERT INTO hospitalflow_workflow.workflow_events(hospital_id,resource_id,actor_auth_user_id,event_type,details)
    VALUES (h,resource,hospitalflow_iam.auth_subject(),'appointment.'||kind,
            metadata||jsonb_build_object('transaction',pg_current_xact_id()::text))
    RETURNING id INTO event_key;
    IF publish THEN
        INSERT INTO hospitalflow_workflow.outbox(event_id,hospital_id,event_type,payload)
        VALUES (event_key,h,'appointment.'||kind,jsonb_build_object('appointmentId',resource));
    END IF;
END;
$$;

CREATE FUNCTION hospitalflow_appointments.require_version(actual integer, expected integer)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF expected IS NULL OR actual IS DISTINCT FROM expected THEN
        RAISE EXCEPTION 'Appointment version conflict.' USING ERRCODE='40001';
    END IF;
END;
$$;

CREATE FUNCTION hospitalflow_appointments.protect_history()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RAISE EXCEPTION 'Appointment history must be retained.' USING ERRCODE='23514';
END;
$$;

CREATE FUNCTION hospitalflow_appointments.protect_catalog()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE mutable text[] := ARRAY['name','active','enabled','public_name','duration_minutes','requires_confirmation','version','updated_at'];
BEGIN
    IF to_jsonb(OLD)-mutable IS DISTINCT FROM to_jsonb(NEW)-mutable OR NEW.version<>OLD.version+1 THEN
        RAISE EXCEPTION 'Catalog ownership and identity are immutable.' USING ERRCODE='23514';
    END IF;
    NEW.updated_at := GREATEST(OLD.updated_at,statement_timestamp());
    RETURN NEW;
END;
$$;

CREATE FUNCTION hospitalflow_appointments.end_history()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF to_jsonb(NEW)-TG_ARGV[0] IS DISTINCT FROM to_jsonb(OLD)-TG_ARGV[0]
        OR to_jsonb(OLD)->>TG_ARGV[0] IS NOT NULL OR to_jsonb(NEW)->>TG_ARGV[0] IS NULL THEN
        RAISE EXCEPTION 'Historical scheduling records can only be ended once.' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE FUNCTION hospitalflow_appointments.protect_appointment()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE mutable text[] := ARRAY['status','reason','checked_in_at','started_at','finished_at','version','updated_at'];
BEGIN
    IF to_jsonb(NEW)-mutable IS DISTINCT FROM to_jsonb(OLD)-mutable OR NEW.version<>OLD.version+1
      OR (OLD.checked_in_at IS NOT NULL AND OLD.checked_in_at IS DISTINCT FROM NEW.checked_in_at)
      OR (OLD.started_at IS NOT NULL AND OLD.started_at IS DISTINCT FROM NEW.started_at)
      OR NOT (
        (OLD.status='REQUESTED' AND NEW.status IN ('CONFIRMED','CANCELLED','REJECTED','RESCHEDULED','EXPIRED'))
        OR (OLD.status='CONFIRMED' AND NEW.status IN ('CHECKED_IN','CANCELLED','NO_SHOW','RESCHEDULED'))
        OR (OLD.status='CHECKED_IN' AND NEW.status IN ('IN_PROGRESS','CANCELLED'))
        OR (OLD.status='IN_PROGRESS' AND NEW.status='COMPLETED')
      ) THEN RAISE EXCEPTION 'Invalid appointment transition or immutable history.' USING ERRCODE='23514'; END IF;
    NEW.updated_at := GREATEST(OLD.updated_at,statement_timestamp());
    RETURN NEW;
END;
$$;

CREATE FUNCTION hospitalflow_appointments.protect_waiting()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE mutable text[] := ARRAY['status','version','updated_at'];
BEGIN
    IF to_jsonb(NEW)-mutable IS DISTINCT FROM to_jsonb(OLD)-mutable OR NEW.version<>OLD.version+1
        OR OLD.status<>'WAITING' OR NEW.status<>'WITHDRAWN' THEN
        RAISE EXCEPTION 'Invalid waiting list transition.' USING ERRCODE='23514';
    END IF;
    NEW.updated_at := GREATEST(OLD.updated_at,statement_timestamp());
    RETURN NEW;
END;
$$;

CREATE TRIGGER professional_specializations_protect BEFORE UPDATE ON hospitalflow_care.professional_specializations
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_appointments.protect_catalog();
CREATE TRIGGER staff_specializations_end BEFORE UPDATE ON hospitalflow_care.staff_specializations
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_appointments.end_history('ended_at');
CREATE TRIGGER providers_protect BEFORE UPDATE ON hospitalflow_appointments.providers
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_appointments.protect_catalog();
CREATE TRIGGER appointment_types_protect BEFORE UPDATE ON hospitalflow_appointments.appointment_types
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_appointments.protect_catalog();
CREATE TRIGGER working_schedules_end BEFORE UPDATE ON hospitalflow_appointments.working_schedules
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_appointments.end_history('retired_at');
CREATE TRIGGER schedule_exceptions_end BEFORE UPDATE ON hospitalflow_appointments.schedule_exceptions
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_appointments.end_history('retired_at');
CREATE TRIGGER appointments_protect BEFORE UPDATE ON hospitalflow_appointments.appointments
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_appointments.protect_appointment();
CREATE TRIGGER waiting_entries_protect BEFORE UPDATE ON hospitalflow_appointments.waiting_entries
    FOR EACH ROW EXECUTE FUNCTION hospitalflow_appointments.protect_waiting();

CREATE FUNCTION hospitalflow_appointments.save_specialization(
    h uuid, specialization_key uuid, specialization_code text, label text,
    enabled boolean, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    prior hospitalflow_care.professional_specializations%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_appointments.enter_mutation(h,ARRAY['appointment.catalog.manage']);
    result := hospitalflow_workflow.claim(h,'appt_specialization',retry_key,
        jsonb_build_array(specialization_key,specialization_code,label,enabled,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    IF specialization_key IS NULL THEN
        INSERT INTO hospitalflow_care.professional_specializations(hospital_id,code,name,active)
        VALUES(h,specialization_code,label,enabled) RETURNING id INTO result;
    ELSE
        SELECT * INTO prior FROM hospitalflow_care.professional_specializations WHERE hospital_id=h AND id=specialization_key;
        PERFORM hospitalflow_appointments.require_scope(prior.id IS NOT NULL);
        PERFORM hospitalflow_appointments.require_version(prior.version,expected);
        IF prior.code IS DISTINCT FROM specialization_code THEN
            RAISE EXCEPTION 'Specialization code is immutable.' USING ERRCODE='23514';
        END IF;
        UPDATE hospitalflow_care.professional_specializations SET name=label,active=enabled,version=version+1
        WHERE id=prior.id RETURNING id INTO result;
    END IF;
    PERFORM hospitalflow_appointments.event(h,result,'specialization.changed',jsonb_build_object('active',enabled));
    RETURN hospitalflow_workflow.retain_result(h,'appt_specialization',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_appointments.set_staff_specialization(
    h uuid, staff_key uuid, specialization_key uuid, assigned boolean, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE result uuid;
BEGIN
    PERFORM hospitalflow_appointments.enter_mutation(h,ARRAY['appointment.catalog.manage']);
    result := hospitalflow_workflow.claim(h,'appt_staff_specialization',retry_key,
        jsonb_build_array(staff_key,specialization_key,assigned));
    IF result IS NOT NULL THEN RETURN result; END IF;
    IF assigned IS TRUE THEN
        PERFORM hospitalflow_appointments.require_scope(
            hospitalflow_care.is_eligible_for_team(h,staff_key,'PHYSICIAN') AND EXISTS (
            SELECT 1 FROM hospitalflow_care.professional_specializations
            WHERE hospital_id=h AND id=specialization_key AND active));
        INSERT INTO hospitalflow_care.staff_specializations(hospital_id,staff_id,specialization_id)
        VALUES(h,staff_key,specialization_key) RETURNING id INTO result;
    ELSIF assigned IS FALSE THEN
        UPDATE hospitalflow_care.staff_specializations
        SET ended_at=GREATEST(assigned_at,clock_timestamp())
        WHERE hospital_id=h AND staff_id=staff_key AND specialization_id=specialization_key AND ended_at IS NULL
        RETURNING id INTO result;
        PERFORM hospitalflow_appointments.require_scope(result IS NOT NULL);
    ELSE
        RAISE EXCEPTION 'Specify whether to assign the specialization.' USING ERRCODE='23514';
    END IF;
    PERFORM hospitalflow_appointments.event(h,result,'staff_specialization.changed',jsonb_build_object('assigned',assigned));
    RETURN hospitalflow_workflow.retain_result(h,'appt_staff_specialization',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_appointments.set_provider(
    h uuid, staff_key uuid, label text, enable_provider boolean, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    prior hospitalflow_appointments.providers%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_appointments.enter_mutation(h,ARRAY['appointment.catalog.manage']);
    result := hospitalflow_workflow.claim(h,'appt_provider',retry_key,jsonb_build_array(staff_key,label,enable_provider,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    IF enable_provider THEN
        PERFORM hospitalflow_appointments.require_scope(hospitalflow_care.is_eligible_for_team(h,staff_key,'PHYSICIAN'));
    END IF;
    SELECT * INTO prior FROM hospitalflow_appointments.providers WHERE hospital_id=h AND staff_id=staff_key;
    IF prior.id IS NULL AND enable_provider IS TRUE THEN
        INSERT INTO hospitalflow_appointments.providers(hospital_id,staff_id,public_name)
        VALUES(h,staff_key,label) RETURNING id INTO result;
    ELSE
        PERFORM hospitalflow_appointments.require_scope(prior.id IS NOT NULL);
        PERFORM hospitalflow_appointments.require_version(prior.version,expected);
        IF NOT enable_provider AND EXISTS (
            SELECT 1 FROM hospitalflow_appointments.appointments a WHERE a.hospital_id=h AND a.provider_id=prior.id
              AND a.ends_at>clock_timestamp() AND hospitalflow_appointments.reserves(a.status,a.hold_until,clock_timestamp())
        ) THEN RAISE EXCEPTION 'Provider has active reservations.' USING ERRCODE='23514'; END IF;
        UPDATE hospitalflow_appointments.providers SET public_name=label,enabled=enable_provider,version=version+1
        WHERE id=prior.id RETURNING id INTO result;
    END IF;
    PERFORM hospitalflow_appointments.event(h,result,'provider.changed',jsonb_build_object('enabled',enable_provider));
    RETURN hospitalflow_workflow.retain_result(h,'appt_provider',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_appointments.save_type(
    h uuid, type_key uuid, dept uuid, specialization_key uuid, type_code text, label text, duration integer,
    confirmation boolean, enabled boolean, expected integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    prior hospitalflow_appointments.appointment_types%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_appointments.enter_mutation(h,ARRAY['appointment.catalog.manage']);
    result := hospitalflow_workflow.claim(h,'appt_type',retry_key,
        jsonb_build_array(type_key,dept,specialization_key,type_code,label,duration,confirmation,enabled,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    IF type_key IS NULL OR enabled THEN
        PERFORM hospitalflow_appointments.require_scope(hospitalflow_appointments.active_department(h,dept)
            AND (specialization_key IS NULL OR EXISTS (
                SELECT 1 FROM hospitalflow_care.professional_specializations
                WHERE hospital_id=h AND id=specialization_key AND active)));
    END IF;
    IF type_key IS NULL THEN
        INSERT INTO hospitalflow_appointments.appointment_types
            (hospital_id,department_id,specialization_id,code,name,duration_minutes,requires_confirmation,active)
        VALUES(h,dept,specialization_key,type_code,label,duration,confirmation,enabled) RETURNING id INTO result;
    ELSE
        SELECT * INTO prior FROM hospitalflow_appointments.appointment_types WHERE hospital_id=h AND id=type_key;
        PERFORM hospitalflow_appointments.require_scope(prior.id IS NOT NULL);
        PERFORM hospitalflow_appointments.require_version(prior.version,expected);
        IF (prior.department_id,prior.specialization_id,prior.code) IS DISTINCT FROM (dept,specialization_key,type_code) THEN
            RAISE EXCEPTION 'Appointment type ownership and applicability are immutable.' USING ERRCODE='23514';
        END IF;
        UPDATE hospitalflow_appointments.appointment_types SET name=label,duration_minutes=duration,
            requires_confirmation=confirmation,active=enabled,version=version+1
        WHERE id=prior.id RETURNING id INTO result;
    END IF;
    PERFORM hospitalflow_appointments.event(h,result,'type.changed',jsonb_build_object(
        'active',enabled,'previousDuration',prior.duration_minutes,'durationMinutes',duration,'requiresConfirmation',confirmation));
    RETURN hospitalflow_workflow.retain_result(h,'appt_type',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_appointments.create_schedule(
    h uuid, provider uuid, dept uuid, day_of_week integer, first_minute integer, last_minute integer,
    first_date date, last_date date, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE result uuid;
BEGIN
    PERFORM hospitalflow_appointments.enter_mutation(h,ARRAY['appointment.schedule.manage','appointment.schedule.manage.self']);
    PERFORM hospitalflow_appointments.require_scope(hospitalflow_appointments.can_schedule(h,provider,dept));
    result := hospitalflow_workflow.claim(h,'appt_schedule_create',retry_key,
        jsonb_build_array(provider,dept,day_of_week,first_minute,last_minute,first_date,last_date));
    IF result IS NOT NULL THEN RETURN result; END IF;
    IF NOT hospitalflow_appointments.provider_eligible(h,provider,dept,NULL) THEN
        RAISE EXCEPTION 'Provider is ineligible for this department.' USING ERRCODE='23514';
    END IF;
    INSERT INTO hospitalflow_appointments.working_schedules
        (hospital_id,provider_id,department_id,weekday,start_minute,end_minute,valid_from,valid_until)
    VALUES(h,provider,dept,day_of_week,first_minute,last_minute,first_date,last_date) RETURNING id INTO result;
    PERFORM hospitalflow_appointments.event(h,result,'schedule.created',jsonb_build_object(
        'weekday',day_of_week,'startMinute',first_minute,'endMinute',last_minute,'validFrom',first_date,'validUntil',last_date));
    RETURN hospitalflow_workflow.retain_result(h,'appt_schedule_create',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_appointments.retire_schedule(h uuid,schedule_key uuid,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    s hospitalflow_appointments.working_schedules%ROWTYPE;
    result uuid;
    zone text;
    checked_at timestamptz;
BEGIN
    zone := hospitalflow_appointments.enter_mutation(h,ARRAY['appointment.schedule.manage','appointment.schedule.manage.self']);
    SELECT * INTO s FROM hospitalflow_appointments.working_schedules WHERE hospital_id=h AND id=schedule_key;
    PERFORM hospitalflow_appointments.require_scope(s.id IS NOT NULL AND
        hospitalflow_appointments.can_schedule(h,s.provider_id,s.department_id));
    result := hospitalflow_workflow.claim(h,'appt_schedule_retire',retry_key,jsonb_build_array(schedule_key));
    IF result IS NOT NULL THEN RETURN result; END IF;
    checked_at := clock_timestamp();
    IF s.retired_at IS NOT NULL OR EXISTS (
        SELECT 1 FROM hospitalflow_appointments.appointments a
        WHERE a.hospital_id=h AND a.provider_id=s.provider_id AND a.department_id=s.department_id
          AND a.ends_at>checked_at AND hospitalflow_appointments.reserves(a.status,a.hold_until,checked_at)
          AND (hospitalflow_appointments.schedule_covers(s,a.starts_at AT TIME ZONE zone,a.ends_at AT TIME ZONE zone)
            OR hospitalflow_appointments.schedule_covers(s,a.starts_at AT TIME ZONE a.time_zone,a.ends_at AT TIME ZONE a.time_zone))
    ) THEN RAISE EXCEPTION 'Schedule is retired or has active reservations.' USING ERRCODE='23514'; END IF;
    UPDATE hospitalflow_appointments.working_schedules SET retired_at=GREATEST(created_at,checked_at) WHERE id=s.id;
    PERFORM hospitalflow_appointments.event(h,s.id,'schedule.retired',jsonb_build_object('retiredAt',checked_at));
    RETURN hospitalflow_workflow.retain_result(h,'appt_schedule_retire',retry_key,s.id);
END;
$$;

CREATE FUNCTION hospitalflow_appointments.can_change_exception(h uuid, provider uuid, dept uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_appointments.can_schedule(h,provider,dept) OR (
        provider IS NOT NULL AND dept IS NULL AND EXISTS (
            SELECT 1 FROM hospitalflow_care.staff_department_assignments d
            WHERE d.hospital_id=h AND d.staff_id=hospitalflow_care.current_staff(h) AND d.ended_at IS NULL
              AND hospitalflow_appointments.is_provider(h,provider,d.department_id,'appointment.schedule.manage.self')));
$$;

CREATE FUNCTION hospitalflow_appointments.create_exception(
    h uuid, provider uuid, dept uuid, exception hospitalflow_appointments.exception_kind,
    first_time text, last_time text, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET TimeZone = 'UTC' AS $$
DECLARE
    result uuid;
    zone text;
    start_at timestamptz;
    end_at timestamptz;
    checked_at timestamptz;
BEGIN
    zone := hospitalflow_appointments.enter_mutation(h,ARRAY['appointment.schedule.manage','appointment.schedule.manage.self']);
    PERFORM hospitalflow_appointments.require_scope(hospitalflow_appointments.can_change_exception(h,provider,dept));
    result := hospitalflow_workflow.claim(h,'appt_exception_create',retry_key,
        jsonb_build_array(provider,dept,exception,first_time,last_time));
    IF result IS NOT NULL THEN RETURN result; END IF;
    start_at := hospitalflow_appointments.time_input(first_time,zone);
    end_at := hospitalflow_appointments.time_input(last_time,zone);
    checked_at := clock_timestamp();
    IF end_at<=checked_at OR end_at<=start_at THEN
        RAISE EXCEPTION 'Exception requires a valid interval ending in the future.' USING ERRCODE='23514';
    END IF;
    IF exception='UNAVAILABLE' AND EXISTS (
        SELECT 1 FROM hospitalflow_appointments.appointments a WHERE a.hospital_id=h
          AND (provider IS NULL OR a.provider_id=provider)
          AND a.starts_at<end_at AND a.ends_at>GREATEST(start_at,checked_at)
          AND hospitalflow_appointments.reserves(a.status,a.hold_until,checked_at)
    ) THEN RAISE EXCEPTION 'The exception conflicts with an active reservation.' USING ERRCODE='23514'; END IF;
    IF exception='ADDITIONAL' AND NOT hospitalflow_appointments.provider_eligible(h,provider,dept,NULL) THEN
        RAISE EXCEPTION 'Provider is ineligible for this department.' USING ERRCODE='23514';
    END IF;
    INSERT INTO hospitalflow_appointments.schedule_exceptions(hospital_id,provider_id,department_id,kind,starts_at,ends_at)
    VALUES(h,provider,dept,exception,start_at,end_at) RETURNING id INTO result;
    PERFORM hospitalflow_appointments.event(h,result,'exception.created',jsonb_build_object(
        'kind',exception,'startsAt',start_at,'endsAt',end_at));
    RETURN hospitalflow_workflow.retain_result(h,'appt_exception_create',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_appointments.retire_exception(h uuid,exception_key uuid,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET TimeZone = 'UTC' AS $$
DECLARE
    x hospitalflow_appointments.schedule_exceptions%ROWTYPE;
    result uuid;
    checked_at timestamptz;
BEGIN
    PERFORM hospitalflow_appointments.enter_mutation(h,ARRAY['appointment.schedule.manage','appointment.schedule.manage.self']);
    SELECT * INTO x FROM hospitalflow_appointments.schedule_exceptions WHERE hospital_id=h AND id=exception_key;
    PERFORM hospitalflow_appointments.require_scope(x.id IS NOT NULL AND
        hospitalflow_appointments.can_change_exception(h,x.provider_id,x.department_id));
    result := hospitalflow_workflow.claim(h,'appt_exception_retire',retry_key,jsonb_build_array(exception_key));
    IF result IS NOT NULL THEN RETURN result; END IF;
    checked_at := clock_timestamp();
    IF x.retired_at IS NOT NULL OR (x.kind='ADDITIONAL' AND EXISTS (
        SELECT 1 FROM hospitalflow_appointments.appointments a WHERE a.hospital_id=h
          AND a.provider_id=x.provider_id AND a.department_id=x.department_id
          AND a.starts_at<x.ends_at AND a.ends_at>GREATEST(x.starts_at,checked_at)
          AND hospitalflow_appointments.reserves(a.status,a.hold_until,checked_at)
    )) THEN RAISE EXCEPTION 'Exception is retired or has active reservations.' USING ERRCODE='23514'; END IF;
    UPDATE hospitalflow_appointments.schedule_exceptions SET retired_at=GREATEST(created_at,checked_at) WHERE id=x.id;
    PERFORM hospitalflow_appointments.event(h,x.id,'exception.retired',jsonb_build_object('retiredAt',checked_at));
    RETURN hospitalflow_workflow.retain_result(h,'appt_exception_retire',retry_key,x.id);
END;
$$;

CREATE FUNCTION hospitalflow_appointments.directory(h uuid,dept uuid,specialization_code text DEFAULT NULL)
RETURNS TABLE(provider_id uuid,professional_name text,department_id uuid,specializations text[])
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_appointments.require_scope(hospitalflow_appointments.can_discover(h,dept,'appointment.directory.read'));
    RETURN QUERY
        SELECT p.id,p.public_name::text,dept,visible.codes
        FROM hospitalflow_appointments.providers p
        CROSS JOIN LATERAL (
            SELECT COALESCE(array_agg(spec.code::text ORDER BY spec.code),ARRAY[]::text[]) AS codes
            FROM hospitalflow_care.staff_specializations a
            JOIN hospitalflow_care.professional_specializations spec ON spec.hospital_id=a.hospital_id AND spec.id=a.specialization_id
            WHERE a.hospital_id=h AND a.staff_id=p.staff_id AND a.ended_at IS NULL AND spec.active
        ) visible
        WHERE p.hospital_id=h AND hospitalflow_appointments.provider_eligible(h,p.id,dept,NULL)
            AND (specialization_code IS NULL OR specialization_code=ANY(visible.codes))
        ORDER BY p.public_name,p.id;
END;
$$;

CREATE FUNCTION hospitalflow_appointments.list_types(h uuid,dept uuid)
RETURNS TABLE(type_id uuid,code text,label text,duration_minutes integer,requires_confirmation boolean,specialization text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_appointments.require_scope(hospitalflow_appointments.can_discover(h,dept,'appointment.directory.read'));
    RETURN QUERY
        SELECT t.id,t.code::text,t.name::text,t.duration_minutes,t.requires_confirmation,s.code::text
        FROM hospitalflow_appointments.appointment_types t
        LEFT JOIN hospitalflow_care.professional_specializations s ON s.hospital_id=t.hospital_id AND s.id=t.specialization_id
        WHERE t.hospital_id=h AND t.department_id=dept AND t.active AND (t.specialization_id IS NULL OR s.active)
        ORDER BY t.code;
END;
$$;

CREATE FUNCTION hospitalflow_appointments.list_schedules(h uuid,provider uuid,dept uuid)
RETURNS TABLE(schedule_id uuid,weekday integer,start_minute integer,end_minute integer,valid_from date,valid_until date,retired_at text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_appointments.require_scope(hospitalflow_appointments.can_schedule(h,provider,dept));
    RETURN QUERY
        SELECT s.id,s.weekday,s.start_minute,s.end_minute,s.valid_from,s.valid_until,hospitalflow_appointments.utc_text(s.retired_at)
        FROM hospitalflow_appointments.working_schedules s WHERE s.hospital_id=h AND s.provider_id=provider AND s.department_id=dept
        ORDER BY s.valid_from,s.weekday,s.start_minute,s.id;
END;
$$;

CREATE FUNCTION hospitalflow_appointments.list_exceptions(h uuid,provider uuid,dept uuid)
RETURNS TABLE(exception_id uuid,kind hospitalflow_appointments.exception_kind,starts_at text,ends_at text,retired_at text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_appointments.require_scope(hospitalflow_appointments.can_change_exception(h,provider,dept));
    RETURN QUERY
        SELECT x.id,x.kind,hospitalflow_appointments.utc_text(x.starts_at),
            hospitalflow_appointments.utc_text(x.ends_at),hospitalflow_appointments.utc_text(x.retired_at)
        FROM hospitalflow_appointments.schedule_exceptions x
        WHERE x.hospital_id=h AND x.provider_id IS NOT DISTINCT FROM provider AND x.department_id IS NOT DISTINCT FROM dept
        ORDER BY x.starts_at,x.id;
END;
$$;

CREATE FUNCTION hospitalflow_appointments.availability(
    h uuid,provider uuid,type_key uuid,first_time text,last_time text
) RETURNS TABLE(starts_at text,ends_at text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET TimeZone = 'UTC' AS $$
DECLARE
    t hospitalflow_appointments.appointment_types%ROWTYPE;
    zone text;
    start_at timestamptz;
    end_at timestamptz;
    checked_at timestamptz := statement_timestamp();
    length_of_visit interval;
BEGIN
    SELECT * INTO t FROM hospitalflow_appointments.appointment_types WHERE hospital_id=h AND id=type_key;
    PERFORM hospitalflow_appointments.require_scope(t.id IS NOT NULL AND
        (hospitalflow_appointments.can_discover(h,t.department_id,'appointment.availability.read')
        OR hospitalflow_appointments.is_provider(h,provider,t.department_id,'appointment.availability.read')));
    SELECT timezone INTO STRICT zone FROM hospitalflow.hospitals WHERE id=h AND status='ACTIVE';
    start_at := hospitalflow_appointments.time_input(first_time,zone);
    end_at := hospitalflow_appointments.time_input(last_time,zone);
    IF end_at<=start_at OR end_at-start_at>interval '31 days' THEN
        RAISE EXCEPTION 'Availability requires a positive interval of at most 31 days.' USING ERRCODE='23514';
    END IF;
    IF NOT t.active OR NOT hospitalflow_appointments.provider_eligible(h,provider,t.department_id,t.specialization_id) THEN RETURN; END IF;
    length_of_visit := make_interval(mins=>t.duration_minutes);
    RETURN QUERY
        SELECT hospitalflow_appointments.utc_text(slot_start),hospitalflow_appointments.utc_text(slot_start+length_of_visit)
        FROM generate_series(
            date_bin(interval '5 minutes',GREATEST(start_at,checked_at),TIMESTAMPTZ '2000-01-01T00:00:00Z'),
            end_at-length_of_visit,interval '5 minutes'
        ) AS slots(slot_start)
        WHERE slot_start>=start_at AND hospitalflow_appointments.slot_is_open(
            h,provider,t.department_id,slot_start,slot_start+length_of_visit,zone,checked_at,NULL)
        ORDER BY slot_start;
END;
$$;

CREATE FUNCTION hospitalflow_appointments.change_scope(
    a hospitalflow_appointments.appointments, patient_permission text, reception_permission text
) RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_appointments.for_patient(a.hospital_id,a.patient_id,patient_permission)
        OR hospitalflow_appointments.for_reception(a.hospital_id,a.department_id,reception_permission);
$$;

CREATE FUNCTION hospitalflow_appointments.ensure_provider(
    h uuid,provider uuid,dept uuid,specialization uuid
) RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE staff_key uuid;
BEGIN
    IF NOT hospitalflow_appointments.provider_eligible(h,provider,dept,specialization) THEN
        RAISE EXCEPTION 'Provider is ineligible for this appointment.' USING ERRCODE='23514';
    END IF;
    SELECT p.staff_id INTO STRICT staff_key FROM hospitalflow_appointments.providers p WHERE p.hospital_id=h AND p.id=provider;
    PERFORM hospitalflow_care.lock_active_staff(h,staff_key);
    PERFORM 1 FROM hospitalflow_care.staff_department_assignments a
    JOIN hospitalflow_org.departments d ON d.id=a.department_id AND d.hospital_id=a.hospital_id
    WHERE a.hospital_id=h AND a.staff_id=staff_key AND a.department_id=dept AND a.ended_at IS NULL
      AND d.status='ACTIVE' FOR SHARE OF a,d;
    IF NOT FOUND OR NOT hospitalflow_appointments.provider_eligible(h,provider,dept,specialization) THEN
        RAISE EXCEPTION 'Provider is ineligible for this appointment.' USING ERRCODE='23514';
    END IF;
END;
$$;

CREATE FUNCTION hospitalflow_appointments.reserve(
    h uuid, patient uuid, provider uuid, t hospitalflow_appointments.appointment_types,
    start_at timestamptz, zone text, replaces uuid
) RETURNS hospitalflow_appointments.appointments LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    checked_at timestamptz;
    end_at timestamptz := start_at + make_interval(mins=>t.duration_minutes);
    result hospitalflow_appointments.appointments%ROWTYPE;
    expired uuid;
BEGIN
    IF NOT t.active THEN RAISE EXCEPTION 'Appointment type is inactive.' USING ERRCODE='23514'; END IF;
    PERFORM 1 FROM hospitalflow_care.patients p WHERE p.hospital_id=h AND p.id=patient AND p.status='ACTIVE' FOR SHARE;
    PERFORM hospitalflow_appointments.require_scope(FOUND);
    PERFORM hospitalflow_appointments.ensure_provider(h,provider,t.department_id,t.specialization_id);
    checked_at := date_trunc('milliseconds',clock_timestamp());
    IF hospitalflow_appointments.slot_is_open(h,provider,t.department_id,start_at,end_at,zone,checked_at,NULL)
       IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'Appointment interval is unavailable.' USING ERRCODE='23514';
    END IF;
    -- The exclusion index keeps expired holds until the next overlapping booking releases them atomically.
    FOR expired IN
        UPDATE hospitalflow_appointments.appointments a
        SET status='EXPIRED',reason='HOLD_EXPIRED',version=a.version+1
        WHERE a.hospital_id=h AND a.provider_id=provider AND a.status='REQUESTED' AND a.hold_until<=checked_at
          AND a.starts_at<end_at AND a.ends_at>start_at
        RETURNING a.id
    LOOP
        PERFORM hospitalflow_appointments.event(h,expired,'booking.expired',
            jsonb_build_object('from','REQUESTED','to','EXPIRED'),true);
    END LOOP;
    INSERT INTO hospitalflow_appointments.appointments(
        hospital_id,patient_id,provider_id,department_id,appointment_type_id,originator_membership_id,
        rescheduled_from_id,starts_at,ends_at,duration_minutes,time_zone,status,hold_until,created_at,updated_at
    ) VALUES(
        h,patient,provider,t.department_id,t.id,hospitalflow_workflow.member(h),replaces,start_at,end_at,t.duration_minutes,zone,
        CASE WHEN t.requires_confirmation THEN 'REQUESTED'::hospitalflow_appointments.appointment_status ELSE 'CONFIRMED' END,
        CASE WHEN t.requires_confirmation THEN LEAST(start_at,checked_at+interval '15 minutes') END,checked_at,checked_at
    ) RETURNING * INTO result;
    RETURN result;
END;
$$;

CREATE FUNCTION hospitalflow_appointments.book(
    h uuid,patient uuid,provider uuid,type_key uuid,first_time text,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET TimeZone = 'UTC' AS $$
DECLARE
    t hospitalflow_appointments.appointment_types%ROWTYPE;
    a hospitalflow_appointments.appointments%ROWTYPE;
    zone text;
    result uuid;
BEGIN
    zone := hospitalflow_appointments.enter_mutation(h,ARRAY['appointment.booking.create.self','appointment.booking.create.assisted']);
    SELECT * INTO t FROM hospitalflow_appointments.appointment_types WHERE hospital_id=h AND id=type_key;
    PERFORM hospitalflow_appointments.require_scope(t.id IS NOT NULL AND (
        hospitalflow_appointments.for_patient(h,patient,'appointment.booking.create.self')
        OR hospitalflow_appointments.for_reception(h,t.department_id,'appointment.booking.create.assisted')));
    result := hospitalflow_workflow.claim(h,'appt_book',retry_key,jsonb_build_array(patient,provider,type_key,first_time));
    IF result IS NOT NULL THEN RETURN result; END IF;
    a := hospitalflow_appointments.reserve(h,patient,provider,t,hospitalflow_appointments.time_input(first_time,zone),zone,NULL);
    PERFORM hospitalflow_appointments.event(h,a.id,'booking.created',jsonb_build_object(
        'to',a.status,'startsAt',a.starts_at,'endsAt',a.ends_at),true);
    RETURN hospitalflow_workflow.retain_result(h,'appt_book',retry_key,a.id);
END;
$$;

CREATE FUNCTION hospitalflow_appointments.transition(
    h uuid, appointment_key uuid, desired hospitalflow_appointments.appointment_status,
    selected_reason hospitalflow_appointments.change_reason, expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET TimeZone = 'UTC' AS $$
DECLARE
    a hospitalflow_appointments.appointments%ROWTYPE;
    t hospitalflow_appointments.appointment_types%ROWTYPE;
    zone text;
    checked_at timestamptz;
    result uuid;
    permissions text[] := CASE
        WHEN desired IN ('CONFIRMED','REJECTED') THEN ARRAY['appointment.booking.confirm']
        WHEN desired IN ('CANCELLED','EXPIRED') THEN ARRAY['appointment.booking.cancel.self','appointment.booking.cancel.manage']
        WHEN desired='CHECKED_IN' THEN ARRAY['appointment.check.in']
        WHEN desired IN ('IN_PROGRESS','COMPLETED') THEN ARRAY['appointment.execute']
        WHEN desired='NO_SHOW' THEN ARRAY['appointment.no.show']
    END;
BEGIN
    zone := hospitalflow_appointments.enter_mutation(h,permissions);
    SELECT * INTO a FROM hospitalflow_appointments.appointments WHERE hospital_id=h AND id=appointment_key FOR UPDATE;
    PERFORM hospitalflow_appointments.require_scope(a.id IS NOT NULL AND CASE
        WHEN desired IN ('IN_PROGRESS','COMPLETED') THEN hospitalflow_appointments.is_provider(h,a.provider_id,a.department_id,'appointment.execute')
        WHEN desired IN ('CANCELLED','EXPIRED') THEN hospitalflow_appointments.change_scope(
            a,'appointment.booking.cancel.self','appointment.booking.cancel.manage')
        ELSE hospitalflow_appointments.for_reception(h,a.department_id,permissions[1]) END);
    result := hospitalflow_workflow.claim(h,'appt_transition',retry_key,
        jsonb_build_array(appointment_key,desired,selected_reason,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_appointments.require_version(a.version,expected);
    IF (desired IN ('CANCELLED','REJECTED')) <> (selected_reason IS NOT NULL)
       OR selected_reason='HOLD_EXPIRED' THEN
        RAISE EXCEPTION 'Supply a scheduling reason only for cancellation or rejection.' USING ERRCODE='23514';
    END IF;
    checked_at := date_trunc('milliseconds',clock_timestamp());
    CASE desired
      WHEN 'CONFIRMED' THEN
        SELECT * INTO STRICT t FROM hospitalflow_appointments.appointment_types WHERE hospital_id=h AND id=a.appointment_type_id;
        IF a.status<>'REQUESTED' OR a.hold_until<=checked_at OR NOT t.active THEN
            RAISE EXCEPTION 'Confirmation requires a live request and active type.' USING ERRCODE='23514';
        END IF;
        PERFORM hospitalflow_appointments.ensure_provider(h,a.provider_id,a.department_id,t.specialization_id);
        IF NOT hospitalflow_appointments.slot_is_open(h,a.provider_id,a.department_id,a.starts_at,a.ends_at,zone,checked_at,a.id) THEN
            RAISE EXCEPTION 'Requested interval is unavailable.' USING ERRCODE='23514';
        END IF;
      WHEN 'REJECTED' THEN
        IF a.status<>'REQUESTED' OR a.hold_until<=checked_at THEN
            RAISE EXCEPTION 'Rejection requires a live request.' USING ERRCODE='23514';
        END IF;
      WHEN 'CANCELLED' THEN
        IF NOT ((a.status IN ('REQUESTED','CONFIRMED') AND a.starts_at>checked_at
            AND hospitalflow_appointments.reserves(a.status,a.hold_until,checked_at))
            OR (a.status='CHECKED_IN' AND hospitalflow_appointments.for_reception(h,a.department_id,'appointment.booking.cancel.manage')))
        THEN RAISE EXCEPTION 'Appointment is past the cancellation boundary.' USING ERRCODE='23514'; END IF;
      WHEN 'CHECKED_IN' THEN
        IF a.status<>'CONFIRMED' OR checked_at<a.starts_at-interval '30 minutes' OR checked_at>=a.ends_at THEN
            RAISE EXCEPTION 'Appointment is outside the check-in window.' USING ERRCODE='23514';
        END IF;
      WHEN 'IN_PROGRESS' THEN
        IF a.status<>'CHECKED_IN' OR checked_at<a.starts_at THEN
            RAISE EXCEPTION 'Consultation requires check-in and the scheduled start.' USING ERRCODE='23514';
        END IF;
      WHEN 'COMPLETED' THEN
        IF a.status<>'IN_PROGRESS' THEN RAISE EXCEPTION 'Consultation has not started.' USING ERRCODE='23514'; END IF;
      WHEN 'NO_SHOW' THEN
        IF a.status<>'CONFIRMED' OR checked_at<a.ends_at THEN
            RAISE EXCEPTION 'No-show requires an elapsed confirmed appointment.' USING ERRCODE='23514';
        END IF;
      WHEN 'EXPIRED' THEN
        IF a.status<>'REQUESTED' OR a.hold_until>checked_at THEN
            RAISE EXCEPTION 'Hold has not expired.' USING ERRCODE='23514';
        END IF;
      ELSE RAISE EXCEPTION 'Unsupported appointment transition.' USING ERRCODE='23514';
    END CASE;
    UPDATE hospitalflow_appointments.appointments SET status=desired,version=version+1,
        reason=CASE WHEN desired='EXPIRED' THEN 'HOLD_EXPIRED' ELSE selected_reason END,
        checked_in_at=CASE WHEN desired='CHECKED_IN' THEN checked_at ELSE a.checked_in_at END,
        started_at=CASE WHEN desired='IN_PROGRESS' THEN checked_at ELSE a.started_at END,
        finished_at=CASE WHEN desired='COMPLETED' THEN checked_at ELSE a.finished_at END
    WHERE id=a.id;
    PERFORM hospitalflow_appointments.event(h,a.id,'booking.'||CASE desired
        WHEN 'CHECKED_IN' THEN 'checked_in' WHEN 'IN_PROGRESS' THEN 'started' ELSE lower(desired::text) END,
        jsonb_strip_nulls(jsonb_build_object('from',a.status,'to',desired,'at',checked_at,
            'reason',CASE WHEN desired='EXPIRED' THEN 'HOLD_EXPIRED' ELSE selected_reason END)),true);
    RETURN hospitalflow_workflow.retain_result(h,'appt_transition',retry_key,a.id);
END;
$$;

CREATE FUNCTION hospitalflow_appointments.reschedule(
    h uuid,appointment_key uuid,new_provider uuid,first_time text,
    selected_reason hospitalflow_appointments.change_reason,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET TimeZone = 'UTC' AS $$
DECLARE
    a hospitalflow_appointments.appointments%ROWTYPE;
    replacement hospitalflow_appointments.appointments%ROWTYPE;
    t hospitalflow_appointments.appointment_types%ROWTYPE;
    zone text;
    start_at timestamptz;
    checked_at timestamptz;
    result uuid;
BEGIN
    zone := hospitalflow_appointments.enter_mutation(h,ARRAY['appointment.booking.reschedule.self','appointment.booking.reschedule.manage']);
    SELECT * INTO a FROM hospitalflow_appointments.appointments WHERE hospital_id=h AND id=appointment_key FOR UPDATE;
    PERFORM hospitalflow_appointments.require_scope(a.id IS NOT NULL AND hospitalflow_appointments.change_scope(
        a,'appointment.booking.reschedule.self','appointment.booking.reschedule.manage'));
    result := hospitalflow_workflow.claim(h,'appt_reschedule',retry_key,
        jsonb_build_array(appointment_key,new_provider,first_time,selected_reason,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_appointments.require_version(a.version,expected);
    checked_at := clock_timestamp();
    IF a.status NOT IN ('REQUESTED','CONFIRMED') OR a.starts_at<=checked_at
       OR NOT hospitalflow_appointments.reserves(a.status,a.hold_until,checked_at)
       OR selected_reason IS NULL OR selected_reason='HOLD_EXPIRED' THEN
        RAISE EXCEPTION 'Appointment cannot be rescheduled without a live reservation and reason.' USING ERRCODE='23514';
    END IF;
    start_at := hospitalflow_appointments.time_input(first_time,zone);
    IF (a.provider_id,a.starts_at) IS NOT DISTINCT FROM (new_provider,start_at) THEN
        RAISE EXCEPTION 'Rescheduling requires a different interval or provider.' USING ERRCODE='23514';
    END IF;
    SELECT * INTO STRICT t FROM hospitalflow_appointments.appointment_types WHERE hospital_id=h AND id=a.appointment_type_id;
    UPDATE hospitalflow_appointments.appointments SET status='RESCHEDULED',reason=selected_reason,version=version+1 WHERE id=a.id;
    replacement := hospitalflow_appointments.reserve(h,a.patient_id,new_provider,t,start_at,zone,a.id);
    PERFORM hospitalflow_appointments.event(h,a.id,'booking.rescheduled',jsonb_build_object(
        'from',a.status,'to','RESCHEDULED','reason',selected_reason,'replacementId',replacement.id,'startsAt',a.starts_at,'endsAt',a.ends_at));
    PERFORM hospitalflow_appointments.event(h,replacement.id,'booking.replacement',jsonb_build_object(
        'previousId',a.id,'to',replacement.status,'startsAt',replacement.starts_at,'endsAt',replacement.ends_at),true);
    RETURN hospitalflow_workflow.retain_result(h,'appt_reschedule',retry_key,replacement.id);
END;
$$;

CREATE FUNCTION hospitalflow_appointments.join_waiting(
    h uuid,patient uuid,type_key uuid,preferred_provider uuid,first_date date,last_date date,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    t hospitalflow_appointments.appointment_types%ROWTYPE;
    zone text;
    result uuid;
BEGIN
    zone := hospitalflow_appointments.enter_mutation(h,ARRAY['appointment.waiting.manage.self','appointment.waiting.manage']);
    SELECT * INTO t FROM hospitalflow_appointments.appointment_types WHERE hospital_id=h AND id=type_key;
    PERFORM hospitalflow_appointments.require_scope(t.id IS NOT NULL AND (
        hospitalflow_appointments.for_patient(h,patient,'appointment.waiting.manage.self')
        OR hospitalflow_appointments.for_reception(h,t.department_id,'appointment.waiting.manage')));
    result := hospitalflow_workflow.claim(h,'appt_wait_join',retry_key,
        jsonb_build_array(patient,type_key,preferred_provider,first_date,last_date));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM 1 FROM hospitalflow_care.patients p WHERE p.hospital_id=h AND p.id=patient AND p.status='ACTIVE' FOR SHARE;
    PERFORM hospitalflow_appointments.require_scope(FOUND);
    IF NOT t.active OR NOT hospitalflow_appointments.active_department(h,t.department_id)
       OR first_date<(clock_timestamp() AT TIME ZONE zone)::date
       OR (t.specialization_id IS NOT NULL AND NOT EXISTS (
           SELECT 1 FROM hospitalflow_care.professional_specializations s
           WHERE s.hospital_id=h AND s.id=t.specialization_id AND s.active))
       OR (preferred_provider IS NOT NULL AND NOT hospitalflow_appointments.provider_eligible(
           h,preferred_provider,t.department_id,t.specialization_id)) THEN
        RAISE EXCEPTION 'Waiting entry requires an active type, applicable provider and current date range.' USING ERRCODE='23514';
    END IF;
    INSERT INTO hospitalflow_appointments.waiting_entries(
        hospital_id,department_id,patient_id,appointment_type_id,preferred_provider_id,originator_membership_id,valid_from,valid_until
    ) VALUES(h,t.department_id,patient,t.id,preferred_provider,hospitalflow_workflow.member(h),first_date,last_date)
    RETURNING id INTO result;
    PERFORM hospitalflow_appointments.event(h,result,'waiting.joined',jsonb_build_object(
        'to','WAITING','validFrom',first_date,'validUntil',last_date));
    RETURN hospitalflow_workflow.retain_result(h,'appt_wait_join',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_appointments.withdraw_waiting(h uuid,entry_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    entry hospitalflow_appointments.waiting_entries%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_appointments.enter_mutation(h,ARRAY['appointment.waiting.manage.self','appointment.waiting.manage']);
    SELECT * INTO entry FROM hospitalflow_appointments.waiting_entries WHERE hospital_id=h AND id=entry_key FOR UPDATE;
    PERFORM hospitalflow_appointments.require_scope(entry.id IS NOT NULL AND (
        hospitalflow_appointments.for_patient(h,entry.patient_id,'appointment.waiting.manage.self')
        OR hospitalflow_appointments.for_reception(h,entry.department_id,'appointment.waiting.manage')));
    result := hospitalflow_workflow.claim(h,'appt_wait_withdraw',retry_key,jsonb_build_array(entry_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_appointments.require_version(entry.version,expected);
    UPDATE hospitalflow_appointments.waiting_entries SET status='WITHDRAWN',version=version+1 WHERE id=entry.id;
    PERFORM hospitalflow_appointments.event(h,entry.id,'waiting.withdrawn',jsonb_build_object('from','WAITING','to','WITHDRAWN'));
    RETURN hospitalflow_workflow.retain_result(h,'appt_wait_withdraw',retry_key,entry.id);
END;
$$;

CREATE FUNCTION hospitalflow_appointments.can_read_appointment(h uuid,appointment_key uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (
        SELECT 1 FROM hospitalflow_appointments.appointments a WHERE a.hospital_id=h AND a.id=appointment_key
        AND (hospitalflow_appointments.for_patient(h,a.patient_id,'appointment.booking.read.self')
          OR hospitalflow_appointments.for_reception(h,a.department_id,'appointment.booking.read.reception')
          OR hospitalflow_appointments.is_provider(h,a.provider_id,a.department_id,'appointment.booking.read.assigned')));
$$;

CREATE FUNCTION hospitalflow_appointments.can_read_waiting(h uuid,entry_key uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (
        SELECT 1 FROM hospitalflow_appointments.waiting_entries w WHERE w.hospital_id=h AND w.id=entry_key
        AND (hospitalflow_appointments.for_patient(h,w.patient_id,'appointment.waiting.manage.self')
          OR hospitalflow_appointments.for_reception(h,w.department_id,'appointment.waiting.manage')));
$$;

CREATE FUNCTION hospitalflow_appointments.booking_history(h uuid,appointment_key uuid)
RETURNS TABLE(event_type text,occurred_at text,changes jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_appointments.require_scope(hospitalflow_appointments.can_read_appointment(h,appointment_key));
    RETURN QUERY
        SELECT e.event_type::text,hospitalflow_appointments.utc_text(e.created_at),e.details-'transaction'
        FROM hospitalflow_workflow.workflow_events e
        WHERE e.hospital_id=h AND e.resource_id=appointment_key AND e.request_id IS NULL AND e.event_type LIKE 'appointment.booking.%'
        ORDER BY e.created_at,e.id;
END;
$$;

DO $$
DECLARE relation regclass;
BEGIN
    FOREACH relation IN ARRAY ARRAY[
        'hospitalflow_care.professional_specializations'::regclass,
        'hospitalflow_care.staff_specializations'::regclass,
        'hospitalflow_appointments.scheduling_revisions'::regclass,
        'hospitalflow_appointments.providers'::regclass,
        'hospitalflow_appointments.appointment_types'::regclass,
        'hospitalflow_appointments.working_schedules'::regclass,
        'hospitalflow_appointments.schedule_exceptions'::regclass,
        'hospitalflow_appointments.appointments'::regclass,
        'hospitalflow_appointments.waiting_entries'::regclass
    ] LOOP
        EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',relation);
        EXECUTE format('CREATE TRIGGER retain_scheduling_history BEFORE DELETE OR TRUNCATE ON %s
            FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_appointments.protect_history()',relation);
        EXECUTE format('REVOKE ALL ON TABLE %s FROM PUBLIC',relation);
        IF EXISTS (SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
            WHERE c.oid=relation AND a.grantee<>c.relowner) THEN
            RAISE EXCEPTION 'Appointment tables require owner-only default privileges.' USING ERRCODE='23514';
        END IF;
    END LOOP;
END;
$$;

CREATE POLICY appointments_read ON hospitalflow_appointments.appointments FOR SELECT TO hospitalflow_runtime
    USING (hospitalflow_appointments.can_read_appointment(hospital_id,id));
CREATE POLICY waiting_entries_read ON hospitalflow_appointments.waiting_entries FOR SELECT TO hospitalflow_runtime
    USING (hospitalflow_appointments.can_read_waiting(hospital_id,id));

REVOKE ALL ON SCHEMA hospitalflow_appointments FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hospitalflow_appointments FROM PUBLIC;
REVOKE ALL ON TYPE hospitalflow_appointments.exception_kind,hospitalflow_appointments.appointment_status,
    hospitalflow_appointments.change_reason,hospitalflow_appointments.waiting_status FROM PUBLIC;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM (
        SELECT nspacl AS acl FROM pg_namespace WHERE oid='hospitalflow_appointments'::regnamespace
        UNION ALL SELECT proacl FROM pg_proc WHERE pronamespace='hospitalflow_appointments'::regnamespace
        UNION ALL SELECT typacl FROM pg_type WHERE typnamespace='hospitalflow_appointments'::regnamespace
    ) o CROSS JOIN LATERAL aclexplode(o.acl) a WHERE a.grantee<>CURRENT_USER::regrole::oid) THEN
        RAISE EXCEPTION 'Appointment schema and functions require owner-only default privileges.' USING ERRCODE='23514';
    END IF;
END;
$$;

GRANT USAGE ON SCHEMA hospitalflow_appointments TO hospitalflow_runtime;
GRANT SELECT (id,hospital_id,patient_id,provider_id,department_id,appointment_type_id,rescheduled_from_id,starts_at,ends_at,
    duration_minutes,time_zone,status,hold_until,reason,checked_in_at,started_at,finished_at,version,created_at,updated_at)
    ON hospitalflow_appointments.appointments TO hospitalflow_runtime;
GRANT SELECT (id,hospital_id,department_id,patient_id,appointment_type_id,preferred_provider_id,valid_from,valid_until,
    status,version,created_at,updated_at) ON hospitalflow_appointments.waiting_entries TO hospitalflow_runtime;
GRANT EXECUTE ON FUNCTION
    hospitalflow_appointments.save_specialization(uuid,uuid,text,text,boolean,integer,uuid),
    hospitalflow_appointments.set_staff_specialization(uuid,uuid,uuid,boolean,uuid),
    hospitalflow_appointments.set_provider(uuid,uuid,text,boolean,integer,uuid),
    hospitalflow_appointments.save_type(uuid,uuid,uuid,uuid,text,text,integer,boolean,boolean,integer,uuid),
    hospitalflow_appointments.create_schedule(uuid,uuid,uuid,integer,integer,integer,date,date,uuid),
    hospitalflow_appointments.retire_schedule(uuid,uuid,uuid),
    hospitalflow_appointments.create_exception(uuid,uuid,uuid,hospitalflow_appointments.exception_kind,text,text,uuid),
    hospitalflow_appointments.retire_exception(uuid,uuid,uuid),
    hospitalflow_appointments.directory(uuid,uuid,text),
    hospitalflow_appointments.list_types(uuid,uuid),
    hospitalflow_appointments.list_schedules(uuid,uuid,uuid),
    hospitalflow_appointments.list_exceptions(uuid,uuid,uuid),
    hospitalflow_appointments.availability(uuid,uuid,uuid,text,text),
    hospitalflow_appointments.book(uuid,uuid,uuid,uuid,text,uuid),
    hospitalflow_appointments.transition(uuid,uuid,hospitalflow_appointments.appointment_status,hospitalflow_appointments.change_reason,integer,uuid),
    hospitalflow_appointments.reschedule(uuid,uuid,uuid,text,hospitalflow_appointments.change_reason,integer,uuid),
    hospitalflow_appointments.join_waiting(uuid,uuid,uuid,uuid,date,date,uuid),
    hospitalflow_appointments.withdraw_waiting(uuid,uuid,integer,uuid),
    hospitalflow_appointments.can_read_appointment(uuid,uuid),
    hospitalflow_appointments.can_read_waiting(uuid,uuid),
    hospitalflow_appointments.booking_history(uuid,uuid)
TO hospitalflow_runtime;

WITH grants(role_code,permission_code) AS (VALUES
    ('PATIENT','appointment.directory.read'),
    ('PATIENT','appointment.availability.read'),
    ('PATIENT','appointment.booking.create.self'),
    ('PATIENT','appointment.booking.read.self'),
    ('PATIENT','appointment.booking.cancel.self'),
    ('PATIENT','appointment.booking.reschedule.self'),
    ('PATIENT','appointment.waiting.manage.self'),
    ('RECEPTIONIST','appointment.directory.read'),
    ('RECEPTIONIST','appointment.availability.read'),
    ('RECEPTIONIST','appointment.booking.create.assisted'),
    ('RECEPTIONIST','appointment.booking.read.reception'),
    ('RECEPTIONIST','appointment.booking.confirm'),
    ('RECEPTIONIST','appointment.booking.cancel.manage'),
    ('RECEPTIONIST','appointment.booking.reschedule.manage'),
    ('RECEPTIONIST','appointment.waiting.manage'),
    ('RECEPTIONIST','appointment.check.in'),
    ('RECEPTIONIST','appointment.no.show'),
    ('DOCTOR','appointment.availability.read'),
    ('DOCTOR','appointment.schedule.manage.self'),
    ('DOCTOR','appointment.booking.read.assigned'),
    ('DOCTOR','appointment.execute'),
    ('HOSPITAL_ADMIN','appointment.catalog.manage'),
    ('HOSPITAL_ADMIN','appointment.schedule.manage')
), permissions AS (
    INSERT INTO hospitalflow_iam.permissions(code,description)
    SELECT DISTINCT permission_code,replace(permission_code,'.',' ')||' in the authorized appointment scope' FROM grants
    RETURNING id,code
)
INSERT INTO hospitalflow_iam.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM grants g
JOIN hospitalflow_iam.roles r ON r.code=g.role_code AND r.scope='HOSPITAL'
JOIN permissions p ON p.code=g.permission_code;

COMMIT;

