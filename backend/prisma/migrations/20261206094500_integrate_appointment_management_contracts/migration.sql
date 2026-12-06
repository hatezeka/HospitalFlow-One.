BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

CREATE FUNCTION hospitalflow_appointments.read_appointment_departments(h uuid, after_id uuid, max_rows integer)
RETURNS TABLE(department_id uuid, code text, name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF max_rows IS NULL OR max_rows NOT BETWEEN 1 AND 101 THEN
        RAISE EXCEPTION 'Invalid appointment page limit.' USING ERRCODE = '22023';
    END IF;
    PERFORM hospitalflow_appointments.require_scope(hospitalflow_iam.has_hospital_permission(h, 'appointment.directory.read'));
    RETURN QUERY SELECT d.id, d.code::text, d.name::text
    FROM hospitalflow_org.departments d
    WHERE d.hospital_id = h AND (after_id IS NULL OR d.id > after_id)
        AND hospitalflow_appointments.can_discover(h, d.id, 'appointment.directory.read')
    ORDER BY d.id LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_appointments.read_appointment_calendars(
    h uuid, provider_key uuid, department_key uuid, after_id uuid, max_rows integer
)
RETURNS TABLE(provider_id uuid, department_id uuid, department_name text, calendar_revision text, time_zone text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE doctor_key uuid;
BEGIN
    IF max_rows IS NULL OR max_rows NOT BETWEEN 1 AND 101
       OR (provider_key IS NULL) <> (department_key IS NULL) THEN
        RAISE EXCEPTION 'Invalid appointment calendar scope or page limit.' USING ERRCODE = '22023';
    END IF;
    IF provider_key IS NULL THEN
        SELECT profile.staff_id INTO doctor_key FROM hospitalflow_coordination.own_doctor_profile(h) profile;
        PERFORM hospitalflow_appointments.require_scope(
            hospitalflow_coordination.has_staff_permission(h, doctor_key, 'DOCTOR', 'appointment.schedule.manage.self'));
    ELSE
        PERFORM hospitalflow_appointments.require_scope(hospitalflow_appointments.can_schedule(h, provider_key, department_key));
    END IF;
    RETURN QUERY SELECT p.id, d.id, d.name::text, COALESCE(rev.revision, 0)::text, hospital.timezone::text
    FROM hospitalflow_appointments.providers p
    JOIN hospitalflow.hospitals hospital ON hospital.id = p.hospital_id AND hospital.status = 'ACTIVE'
    JOIN hospitalflow_org.departments d ON d.hospital_id = p.hospital_id AND d.status = 'ACTIVE'
    LEFT JOIN hospitalflow_appointments.scheduling_revisions rev ON rev.hospital_id = p.hospital_id
    WHERE p.hospital_id = h AND (after_id IS NULL OR d.id > after_id)
        AND (
            (provider_key IS NULL AND p.staff_id = doctor_key AND hospitalflow_appointments.in_department(h, doctor_key, d.id))
            OR (p.id = provider_key AND d.id = department_key)
        )
    ORDER BY d.id LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_appointments.lookup_appointment_patient(h uuid, department_key uuid, lookup_code text)
RETURNS TABLE(patient_id uuid, record_code text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_appointments.require_scope(
        hospitalflow_appointments.for_reception(h, department_key, 'appointment.booking.create.assisted'));
    RETURN QUERY SELECT p.id, p.record_code::text
    FROM hospitalflow_care.patients p
    WHERE p.hospital_id = h AND p.status = 'ACTIVE' AND p.record_code = lookup_code
    LIMIT 1;
END;
$$;

CREATE FUNCTION hospitalflow_appointments.read_appointment_bookings(
    h uuid, perspective text, scope_key uuid, target_key uuid,
    status_filter hospitalflow_appointments.appointment_status, window_filter text,
    before_at timestamptz, before_id uuid, max_rows integer
)
RETURNS TABLE(
    appointment_id uuid, patient_id uuid, provider_id uuid, department_id uuid, appointment_type_id uuid,
    rescheduled_from_id uuid, starts_at_utc text, ends_at_utc text, duration_minutes integer, time_zone text,
    appointment_status text, hold_until_utc text, reason text, checked_in_at_utc text,
    started_at_utc text, finished_at_utc text, version integer
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE doctor_key uuid;
    checked_at timestamptz := statement_timestamp();
BEGIN
    PERFORM hospitalflow_workflow.check_history_page(before_at, before_id, max_rows);
    IF window_filter IS NOT NULL AND window_filter NOT IN ('upcoming', 'history') THEN
        RAISE EXCEPTION 'Invalid appointment list window.' USING ERRCODE = '22023';
    END IF;
    CASE perspective
        WHEN 'self' THEN
            PERFORM hospitalflow_appointments.require_scope(
                scope_key IS NOT NULL
                AND EXISTS (SELECT 1 FROM hospitalflow_care.own_verified_patient_context(h, scope_key))
                AND hospitalflow_appointments.for_patient(h, scope_key, 'appointment.booking.read.self'));
        WHEN 'doctor' THEN
            SELECT profile.staff_id INTO doctor_key FROM hospitalflow_coordination.own_doctor_profile(h) profile;
            PERFORM hospitalflow_appointments.require_scope(scope_key IS NULL AND
                hospitalflow_coordination.has_staff_permission(h, doctor_key, 'DOCTOR', 'appointment.booking.read.assigned'));
        WHEN 'reception' THEN
            PERFORM hospitalflow_appointments.require_scope(scope_key IS NOT NULL AND
                hospitalflow_appointments.for_reception(h, scope_key, 'appointment.booking.read.reception'));
        ELSE
            RAISE EXCEPTION 'Invalid appointment perspective.' USING ERRCODE = '22023';
    END CASE;

    RETURN QUERY
    SELECT a.id, a.patient_id, a.provider_id, a.department_id, a.appointment_type_id, a.rescheduled_from_id,
        hospitalflow_appointments.utc_text(a.starts_at), hospitalflow_appointments.utc_text(a.ends_at),
        a.duration_minutes, a.time_zone::text, a.status::text, hospitalflow_appointments.utc_text(a.hold_until),
        a.reason::text, hospitalflow_appointments.utc_text(a.checked_in_at), hospitalflow_appointments.utc_text(a.started_at),
        hospitalflow_appointments.utc_text(a.finished_at), a.version
    FROM hospitalflow_appointments.appointments a
    WHERE a.hospital_id = h AND (target_key IS NULL OR a.id = target_key)
        AND (status_filter IS NULL OR a.status = status_filter)
        AND (
            (perspective = 'self' AND a.patient_id = scope_key)
            OR (perspective = 'reception' AND a.department_id = scope_key)
            OR (perspective = 'doctor' AND hospitalflow_appointments.is_provider(
                h, a.provider_id, a.department_id, 'appointment.booking.read.assigned'))
        )
        AND (
            window_filter IS NULL
            OR (window_filter = 'upcoming' AND a.starts_at >= checked_at
                AND hospitalflow_appointments.reserves(a.status, a.hold_until, checked_at))
            OR (window_filter = 'history' AND a.status IN ('COMPLETED', 'CANCELLED', 'REJECTED', 'NO_SHOW', 'RESCHEDULED', 'EXPIRED'))
        )
        AND (before_at IS NULL OR (a.starts_at, a.id) < (before_at, before_id))
    ORDER BY a.starts_at DESC, a.id DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_appointments.read_appointment_events(
    h uuid, perspective text, scope_key uuid, target_key uuid, before_at timestamptz, before_id uuid, max_rows integer
)
RETURNS TABLE(event_id uuid, event_type text, occurred_at_utc text, changes jsonb)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET TimeZone = 'UTC' AS $$
BEGIN
    PERFORM hospitalflow_workflow.check_history_page(before_at, before_id, max_rows);
    PERFORM hospitalflow_appointments.require_scope(target_key IS NOT NULL AND EXISTS (
        SELECT 1 FROM hospitalflow_appointments.read_appointment_bookings(
            h, perspective, scope_key, target_key, NULL, NULL, NULL, NULL, 1)
    ));
    RETURN QUERY SELECT e.id, e.event_type::text, hospitalflow_appointments.utc_text(e.created_at),
        jsonb_strip_nulls(jsonb_build_object(
            'from', e.details->'from', 'to', e.details->'to', 'reason', e.details->'reason',
            'at', hospitalflow_appointments.utc_text((e.details->>'at')::timestamptz),
            'startsAt', hospitalflow_appointments.utc_text((e.details->>'startsAt')::timestamptz),
            'endsAt', hospitalflow_appointments.utc_text((e.details->>'endsAt')::timestamptz),
            'previousId', e.details->'previousId', 'replacementId', e.details->'replacementId'
        ))
    FROM hospitalflow_workflow.workflow_events e
    WHERE e.hospital_id = h AND e.resource_id = target_key AND e.request_id IS NULL
        AND e.event_type LIKE 'appointment.booking.%'
        AND (before_at IS NULL OR (e.created_at, e.id) < (before_at, before_id))
    ORDER BY e.created_at DESC, e.id DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_appointments.check_calendar_revision(
    h uuid, provider_key uuid, department_key uuid, resource_key uuid,
    operation_name text, expected bigint, retry_key uuid
)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE current_revision bigint;
BEGIN
    IF operation_name IS NULL OR operation_name NOT IN (
        'appt_schedule_create', 'appt_schedule_retire', 'appt_exception_create', 'appt_exception_retire')
        OR expected IS NULL OR expected < 0 OR retry_key IS NULL
        OR (resource_key IS NOT NULL) <> (operation_name IN ('appt_schedule_retire', 'appt_exception_retire')) THEN
        RAISE EXCEPTION 'Invalid appointment calendar revision or operation.' USING ERRCODE = '22023';
    END IF;
    PERFORM hospitalflow_appointments.require_scope(provider_key IS NOT NULL AND department_key IS NOT NULL
        AND hospitalflow_appointments.can_schedule(h, provider_key, department_key));

    -- Take locks in the same order as the legacy calendar and booking writers.
    PERFORM 1 FROM hospitalflow.hospitals WHERE id = h AND status = 'ACTIVE' FOR SHARE;
    PERFORM hospitalflow_appointments.require_scope(FOUND);
    INSERT INTO hospitalflow_appointments.scheduling_revisions (hospital_id)
    VALUES (h) ON CONFLICT (hospital_id) DO NOTHING;
    SELECT r.revision INTO STRICT current_revision
    FROM hospitalflow_appointments.scheduling_revisions r WHERE r.hospital_id = h FOR UPDATE;
    PERFORM hospitalflow_appointments.require_scope(hospitalflow_appointments.can_schedule(h, provider_key, department_key)
        AND CASE operation_name
            WHEN 'appt_schedule_retire' THEN EXISTS (
                SELECT 1 FROM hospitalflow_appointments.working_schedules s
                WHERE (s.hospital_id, s.provider_id, s.department_id, s.id) = (h, provider_key, department_key, resource_key))
            WHEN 'appt_exception_retire' THEN EXISTS (
                SELECT 1 FROM hospitalflow_appointments.schedule_exceptions e
                WHERE (e.hospital_id, e.provider_id, e.department_id, e.id) = (h, provider_key, department_key, resource_key))
            ELSE true
        END);

    -- An existing key still goes through the native routine's authorization and payload comparison.
    IF current_revision <> expected AND NOT EXISTS (
        SELECT 1 FROM hospitalflow_workflow.idempotency i
        WHERE i.hospital_id = h AND i.operation = operation_name AND i.key = retry_key
            AND i.actor_auth_user_id = hospitalflow_iam.auth_subject() AND i.result_id IS NOT NULL
    ) THEN
        RAISE EXCEPTION 'Appointment calendar revision conflict.' USING ERRCODE = '40001';
    END IF;
    RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION
    hospitalflow_appointments.read_appointment_departments(uuid, uuid, integer),
    hospitalflow_appointments.read_appointment_calendars(uuid, uuid, uuid, uuid, integer),
    hospitalflow_appointments.lookup_appointment_patient(uuid, uuid, text),
    hospitalflow_appointments.read_appointment_bookings(uuid, text, uuid, uuid, hospitalflow_appointments.appointment_status, text, timestamptz, uuid, integer),
    hospitalflow_appointments.read_appointment_events(uuid, text, uuid, uuid, timestamptz, uuid, integer),
    hospitalflow_appointments.check_calendar_revision(uuid, uuid, uuid, uuid, text, bigint, uuid)
    FROM PUBLIC, hospitalflow_runtime, hospitalflow_identity_sync, hospitalflow_notification_worker, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    hospitalflow_appointments.read_appointment_departments(uuid, uuid, integer),
    hospitalflow_appointments.read_appointment_calendars(uuid, uuid, uuid, uuid, integer),
    hospitalflow_appointments.lookup_appointment_patient(uuid, uuid, text),
    hospitalflow_appointments.read_appointment_bookings(uuid, text, uuid, uuid, hospitalflow_appointments.appointment_status, text, timestamptz, uuid, integer),
    hospitalflow_appointments.read_appointment_events(uuid, text, uuid, uuid, timestamptz, uuid, integer),
    hospitalflow_appointments.check_calendar_revision(uuid, uuid, uuid, uuid, text, bigint, uuid)
    TO hospitalflow_runtime;

COMMIT;
