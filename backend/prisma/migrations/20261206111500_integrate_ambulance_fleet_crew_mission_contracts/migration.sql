BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

-- P11.01 uses the native operating revision lock order. Emergency link_mission
-- also writes this revision before locking its mission. A competing link or
-- allocation therefore cannot change the classification between check and write.
CREATE FUNCTION hospitalflow_ambulance.management_lock_operations(h uuid, permission_code text)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(
        hospitalflow_care.current_staff(h) IS NOT NULL AND hospitalflow_iam.has_hospital_permission(h,permission_code));
    PERFORM 1 FROM hospitalflow.hospitals WHERE id=h AND status='ACTIVE' FOR SHARE;
    PERFORM hospitalflow_ambulance.require_scope(FOUND);
    PERFORM 1 FROM hospitalflow_ambulance.operating_revisions WHERE hospital_id=h FOR UPDATE;
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.management_require_standalone(h uuid, mission_key uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE m hospitalflow_ambulance.missions;
BEGIN
    PERFORM hospitalflow_ambulance.management_lock_operations(h,'ambulance.mission.assign');
    m := hospitalflow_ambulance.lock_mission(h,mission_key);
    PERFORM hospitalflow_ambulance.require_scope(
        hospitalflow_ambulance.dispatch_scope(m,'ambulance.mission.assign') AND NOT EXISTS (
            SELECT 1 FROM hospitalflow_emergency.case_missions c WHERE c.hospital_id=h AND c.mission_id=mission_key));
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.reassign_management_mission(h uuid, mission_key uuid, shift_key uuid, expected integer, retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_ambulance.management_require_standalone(h,mission_key);
    RETURN hospitalflow_ambulance.reassign_mission(h,mission_key,shift_key,expected,retry_key);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.cancel_management_mission(h uuid, mission_key uuid,
    cause hospitalflow_ambulance.mission_reason, expected integer, retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_ambulance.management_require_standalone(h,mission_key);
    RETURN hospitalflow_ambulance.advance_mission(h,mission_key,'CANCELLED',cause,NULL,expected,retry_key);
END;
$$;

-- Initial readiness and shift operations must preserve post-mission recovery.
-- Keep the existing full-lifecycle SQL contracts available to their callers.
CREATE FUNCTION hospitalflow_ambulance.management_require_initial_shift(h uuid, shift_key uuid, permission_code text)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE s hospitalflow_ambulance.shifts;
BEGIN
    PERFORM hospitalflow_ambulance.management_lock_operations(h,permission_code);
    SELECT * INTO s FROM hospitalflow_ambulance.shifts WHERE hospital_id=h AND id=shift_key;
    PERFORM hospitalflow_ambulance.require_scope(s.id IS NOT NULL AND CASE permission_code
        WHEN 'ambulance.equipment.inspect' THEN hospitalflow_ambulance.crew_has_actor(h,s.crew_id,permission_code)
        WHEN 'ambulance.readiness.confirm' THEN hospitalflow_ambulance.crew_has_actor(h,s.crew_id,permission_code,true)
        WHEN 'ambulance.shift.manage' THEN hospitalflow_ambulance.shift_scope(h,s.crew_id)
        ELSE false END);
    PERFORM hospitalflow_ambulance.require_state(NOT EXISTS (
        SELECT 1 FROM hospitalflow_ambulance.vehicles v WHERE v.hospital_id=h AND v.id=s.vehicle_id
            AND s.closed_at IS NULL AND v.availability='RECOVERY_REQUIRED'
    ),'Post-mission recovery requires its own lifecycle operation.');
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.inspect_management_shift(h uuid, shift_key uuid, cleaned boolean,
    restocked boolean, checks jsonb, expected integer, retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_ambulance.management_require_initial_shift(h,shift_key,'ambulance.equipment.inspect');
    RETURN hospitalflow_ambulance.record_inspection(h,shift_key,cleaned,restocked,checks,expected,retry_key);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.confirm_management_readiness(h uuid, shift_key uuid, expected integer, retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_ambulance.management_require_initial_shift(h,shift_key,'ambulance.readiness.confirm');
    RETURN hospitalflow_ambulance.confirm_readiness(h,shift_key,expected,retry_key);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.complete_management_shift(h uuid, shift_key uuid, expected integer, retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_ambulance.management_require_initial_shift(h,shift_key,'ambulance.shift.manage');
    RETURN hospitalflow_ambulance.complete_shift(h,shift_key,expected,retry_key);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.set_management_restriction(h uuid, vehicle_key uuid,
    desired hospitalflow_ambulance.availability, expected integer, retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v hospitalflow_ambulance.vehicles;
BEGIN
    PERFORM hospitalflow_ambulance.require_state(desired IN ('UNAVAILABLE','INSPECTION_REQUIRED'),'Unsupported operational restriction.');
    PERFORM hospitalflow_ambulance.management_lock_operations(h,'ambulance.availability.manage');
    SELECT * INTO v FROM hospitalflow_ambulance.vehicles WHERE hospital_id=h AND id=vehicle_key;
    PERFORM hospitalflow_ambulance.require_scope(v.id IS NOT NULL AND (
        hospitalflow_coordination.has_staff_permission(h,hospitalflow_care.current_staff(h),'HOSPITAL_ADMIN','ambulance.availability.manage')
        OR EXISTS (
            SELECT 1 FROM hospitalflow_ambulance.shifts s WHERE s.hospital_id=h AND s.vehicle_id=vehicle_key AND s.closed_at IS NULL
                AND hospitalflow_ambulance.crew_has_actor(h,s.crew_id,'ambulance.availability.manage',true))));
    PERFORM hospitalflow_ambulance.require_state(v.availability<>'RECOVERY_REQUIRED',
        'Post-mission recovery requires its own lifecycle operation.');
    RETURN hospitalflow_ambulance.set_vehicle_state(h,vehicle_key,desired,expected,retry_key);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.read_management_types(h uuid, state_filter text,
    before_at timestamptz, before_id uuid, take integer)
RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(hospitalflow_care.current_staff(h) IS NOT NULL
        AND hospitalflow_iam.has_hospital_permission(h,'ambulance.fleet.read'));
    RETURN QUERY
    SELECT jsonb_build_object('typeId',t.id,'code',t.code,'label',t.label,
        'createdAt',hospitalflow_ambulance.utc_text(t.created_at),'retiredAt',hospitalflow_ambulance.utc_text(t.retired_at)),
        hospitalflow_ambulance.utc_text(t.created_at),t.id
    FROM hospitalflow_ambulance.fleet_types t WHERE t.hospital_id=h
        AND (state_filter='ALL' OR (state_filter='ACTIVE' AND t.retired_at IS NULL) OR (state_filter='RETIRED' AND t.retired_at IS NOT NULL))
        AND (before_at IS NULL OR (t.created_at,t.id)<(before_at,before_id))
    ORDER BY t.created_at DESC,t.id DESC LIMIT LEAST(GREATEST(take,1),101);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.read_management_vehicles(h uuid, vehicle_key uuid, type_key uuid,
    state_filter text, availability_filter hospitalflow_ambulance.availability,
    before_at timestamptz, before_id uuid, take integer)
RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(hospitalflow_iam.has_hospital_permission(h,'ambulance.fleet.read'));
    RETURN QUERY
    SELECT jsonb_build_object('vehicleId',v.id,'typeId',v.type_id,'code',v.fleet_code,'label',v.label,
        'createdAt',hospitalflow_ambulance.utc_text(v.created_at),'retiredAt',hospitalflow_ambulance.utc_text(v.retired_at),
        'availability',effective.availability,'version',v.version,'currentShiftId',s.id,
        'currentMissionId',CASE WHEN hospitalflow_ambulance.can_read_mission(h,a.mission_id) THEN a.mission_id END),
        hospitalflow_ambulance.utc_text(v.created_at),v.id
    FROM hospitalflow_ambulance.vehicles v
    LEFT JOIN hospitalflow_ambulance.shifts s ON s.hospital_id=h AND s.vehicle_id=v.id AND s.closed_at IS NULL
    LEFT JOIN hospitalflow_ambulance.mission_assignments a ON a.hospital_id=h AND a.vehicle_id=v.id AND a.ended_at IS NULL
    CROSS JOIN LATERAL (SELECT CASE WHEN v.availability='AVAILABLE' AND NOT hospitalflow_ambulance.ready(v,s)
        THEN 'INSPECTION_REQUIRED'::hospitalflow_ambulance.availability ELSE v.availability END) effective(availability)
    WHERE v.hospital_id=h AND hospitalflow_ambulance.can_read_vehicle(h,v.id)
        AND (vehicle_key IS NULL OR v.id=vehicle_key) AND (type_key IS NULL OR v.type_id=type_key)
        AND (state_filter='ALL' OR (state_filter='ACTIVE' AND v.retired_at IS NULL) OR (state_filter='RETIRED' AND v.retired_at IS NOT NULL))
        AND (availability_filter IS NULL OR effective.availability=availability_filter)
        AND (before_at IS NULL OR (v.created_at,v.id)<(before_at,before_id))
    ORDER BY v.created_at DESC,v.id DESC LIMIT LEAST(GREATEST(take,1),101);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.management_personnel_data(h uuid, staff_key uuid, staff_code text)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('staffId',staff_key,'staffCode',staff_code,
        'eligibleDriver',hospitalflow_ambulance.duty_permission(h,staff_key,'DRIVER','ambulance.crew.operate'),
        'eligibleClinician',hospitalflow_ambulance.duty_permission(h,staff_key,'CLINICIAN','ambulance.crew.operate'),
        'operationalRoles',ARRAY(
            SELECT r.code FROM unnest(ARRAY['AMBULANCE_DRIVER','PARAMEDIC','EMERGENCY_DOCTOR','EMERGENCY_NURSE']) AS r(code)
            WHERE hospitalflow_coordination.has_staff_permission(h,staff_key,r.code,'ambulance.crew.operate')
            ORDER BY r.code),
        'currentCrewId',m.crew_id,'currentShiftId',s.id)
    FROM (VALUES (staff_key)) AS caller(id)
    LEFT JOIN hospitalflow_ambulance.crew_members m ON m.hospital_id=h AND m.staff_id=caller.id AND m.ended_at IS NULL
    LEFT JOIN hospitalflow_ambulance.shifts s ON s.hospital_id=h AND s.crew_id=m.crew_id AND s.closed_at IS NULL;
$$;

CREATE FUNCTION hospitalflow_ambulance.read_management_own_personnel(h uuid)
RETURNS TABLE(data jsonb) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_care.current_staff(h);
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(
        hospitalflow_ambulance.duty_permission(h,actor,'DRIVER','ambulance.crew.operate')
        OR hospitalflow_ambulance.duty_permission(h,actor,'CLINICIAN','ambulance.crew.operate'));
    RETURN QUERY SELECT hospitalflow_ambulance.management_personnel_data(h,s.id,s.staff_code)
        FROM hospitalflow_care.staff s WHERE s.hospital_id=h AND s.id=actor;
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.read_management_personnel(h uuid, duty_filter hospitalflow_ambulance.crew_duty,
    before_at timestamptz, before_id uuid, take integer)
RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(hospitalflow_coordination.has_staff_permission(
        h,hospitalflow_care.current_staff(h),'HOSPITAL_ADMIN','ambulance.crew.manage'));
    RETURN QUERY
    SELECT hospitalflow_ambulance.management_personnel_data(h,s.id,s.staff_code),hospitalflow_ambulance.utc_text(s.created_at),s.id
    FROM hospitalflow_care.staff s WHERE s.hospital_id=h AND (
        ((duty_filter IS NULL OR duty_filter='DRIVER') AND hospitalflow_ambulance.duty_permission(h,s.id,'DRIVER','ambulance.crew.operate'))
        OR ((duty_filter IS NULL OR duty_filter='CLINICIAN') AND hospitalflow_ambulance.duty_permission(h,s.id,'CLINICIAN','ambulance.crew.operate')))
        AND (before_at IS NULL OR (s.created_at,s.id)<(before_at,before_id))
    ORDER BY s.created_at DESC,s.id DESC LIMIT LEAST(GREATEST(take,1),101);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.read_management_crews(h uuid, state_filter text,
    before_at timestamptz, before_id uuid, take integer)
RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE admin boolean := hospitalflow_coordination.has_staff_permission(
    h,hospitalflow_care.current_staff(h),'HOSPITAL_ADMIN','ambulance.crew.manage');
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(admin OR hospitalflow_iam.has_hospital_permission(h,'ambulance.crew.operate'));
    RETURN QUERY
    SELECT jsonb_build_object('crewId',c.id,'code',c.code,'label',c.label,'eligible',hospitalflow_ambulance.crew_is_eligible(h,c.id),
        'createdAt',hospitalflow_ambulance.utc_text(c.created_at),'retiredAt',hospitalflow_ambulance.utc_text(c.retired_at)),
        hospitalflow_ambulance.utc_text(c.created_at),c.id
    FROM hospitalflow_ambulance.crews c WHERE c.hospital_id=h
        AND (admin OR hospitalflow_ambulance.crew_has_actor(h,c.id,'ambulance.crew.operate'))
        AND (state_filter='ALL' OR (state_filter='ACTIVE' AND c.retired_at IS NULL) OR (state_filter='RETIRED' AND c.retired_at IS NOT NULL))
        AND (before_at IS NULL OR (c.created_at,c.id)<(before_at,before_id))
    ORDER BY c.created_at DESC,c.id DESC LIMIT LEAST(GREATEST(take,1),101);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.read_management_members(h uuid, crew_key uuid, include_history boolean,
    before_at timestamptz, before_id uuid, take integer)
RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    actor uuid := hospitalflow_care.current_staff(h);
    admin boolean := hospitalflow_coordination.has_staff_permission(h,actor,'HOSPITAL_ADMIN','ambulance.crew.manage');
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(EXISTS (SELECT 1 FROM hospitalflow_ambulance.crews c
        WHERE c.hospital_id=h AND c.id=crew_key AND (admin OR hospitalflow_ambulance.crew_has_actor(h,c.id,'ambulance.crew.operate'))));
    RETURN QUERY
    SELECT jsonb_build_object('membershipId',m.id,'crewId',m.crew_id,'staffId',s.id,'staffCode',s.staff_code,
        'duty',m.duty,'lead',m.is_lead,'eligible',hospitalflow_ambulance.duty_permission(h,s.id,m.duty,'ambulance.crew.operate'),
        'joinedAt',hospitalflow_ambulance.utc_text(m.joined_at),'endedAt',hospitalflow_ambulance.utc_text(m.ended_at)),
        hospitalflow_ambulance.utc_text(m.joined_at),m.id
    FROM hospitalflow_ambulance.crew_members m
    JOIN hospitalflow_care.staff s ON (s.hospital_id,s.id)=(m.hospital_id,m.staff_id)
    WHERE m.hospital_id=h AND m.crew_id=crew_key AND (
        (NOT include_history AND m.ended_at IS NULL) OR (include_history AND m.ended_at IS NOT NULL AND (admin OR m.staff_id=actor)))
        AND (before_at IS NULL OR (m.joined_at,m.id)<(before_at,before_id))
    ORDER BY m.joined_at DESC,m.id DESC LIMIT LEAST(GREATEST(take,1),101);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.read_management_shifts(h uuid, shift_key uuid, vehicle_key uuid, crew_key uuid,
    state_filter text, before_at timestamptz, before_id uuid, take integer)
RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE staff_key uuid := hospitalflow_care.current_staff(h);
    supervisor boolean := hospitalflow_coordination.has_staff_permission(h,staff_key,'HOSPITAL_ADMIN','ambulance.fleet.read')
    OR hospitalflow_coordination.has_staff_permission(h,staff_key,'EMERGENCY_DISPATCHER','ambulance.fleet.read');
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(hospitalflow_iam.has_hospital_permission(h,'ambulance.fleet.read'));
    RETURN QUERY
    SELECT jsonb_build_object('shiftId',s.id,'vehicleId',v.id,'crewId',s.crew_id,'vehicleVersion',v.version,
        'openedAt',hospitalflow_ambulance.utc_text(s.opened_at),'closedAt',hospitalflow_ambulance.utc_text(s.closed_at),
        'timeZone',hospital.timezone),hospitalflow_ambulance.utc_text(s.opened_at),s.id
    FROM hospitalflow_ambulance.shifts s
    JOIN hospitalflow_ambulance.vehicles v ON (v.hospital_id,v.id)=(s.hospital_id,s.vehicle_id)
    JOIN hospitalflow.hospitals hospital ON hospital.id=s.hospital_id
    WHERE s.hospital_id=h AND (shift_key IS NULL OR s.id=shift_key) AND (vehicle_key IS NULL OR v.id=vehicle_key)
        AND (crew_key IS NULL OR s.crew_id=crew_key) AND (
            state_filter='ALL' OR (state_filter='CURRENT' AND s.closed_at IS NULL) OR (state_filter='CLOSED' AND s.closed_at IS NOT NULL))
        AND (supervisor OR EXISTS (
            SELECT 1 FROM hospitalflow_ambulance.crew_members m
            WHERE m.hospital_id=h AND m.crew_id=s.crew_id AND m.staff_id=staff_key AND m.ended_at IS NULL
                AND (s.closed_at IS NULL OR m.joined_at<=s.closed_at)
                AND hospitalflow_ambulance.duty_permission(h,m.staff_id,m.duty,'ambulance.fleet.read')))
        AND (before_at IS NULL OR (s.opened_at,s.id)<(before_at,before_id))
    ORDER BY s.opened_at DESC,s.id DESC LIMIT LEAST(GREATEST(take,1),101);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.read_management_checklist(h uuid, shift_key uuid,
    before_at timestamptz, before_id uuid, take integer)
RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE s hospitalflow_ambulance.shifts;
BEGIN
    SELECT * INTO s FROM hospitalflow_ambulance.shifts WHERE hospital_id=h AND id=shift_key AND closed_at IS NULL;
    PERFORM hospitalflow_ambulance.require_scope(s.id IS NOT NULL
        AND hospitalflow_ambulance.crew_has_actor(h,s.crew_id,'ambulance.equipment.inspect'));
    RETURN QUERY
    SELECT jsonb_build_object('requirementId',r.id,'code',r.code,'label',r.label,'mandatory',r.mandatory),
        hospitalflow_ambulance.utc_text(r.created_at),r.id
    FROM hospitalflow_ambulance.vehicles v
    JOIN hospitalflow_ambulance.equipment_requirements r ON (r.hospital_id,r.type_id)=(v.hospital_id,v.type_id)
    WHERE v.hospital_id=h AND v.id=s.vehicle_id AND (before_at IS NULL OR (r.created_at,r.id)<(before_at,before_id))
    ORDER BY r.created_at DESC,r.id DESC LIMIT LEAST(GREATEST(take,1),101);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.read_management_inspections(h uuid, shift_key uuid,
    before_at timestamptz, before_id uuid, take integer)
RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE joined timestamptz;
BEGIN
    SELECT m.joined_at INTO joined
    FROM hospitalflow_ambulance.shifts s
    JOIN hospitalflow_ambulance.crew_members m ON (m.hospital_id,m.crew_id)=(s.hospital_id,s.crew_id)
    WHERE s.hospital_id=h AND s.id=shift_key AND m.staff_id=hospitalflow_care.current_staff(h) AND m.ended_at IS NULL
        AND hospitalflow_ambulance.duty_permission(h,m.staff_id,m.duty,'ambulance.equipment.inspect');
    PERFORM hospitalflow_ambulance.require_scope(joined IS NOT NULL);
    RETURN QUERY
    SELECT jsonb_build_object('inspectionId',i.id,'shiftId',i.shift_id,'cleaned',i.cleaned,'restocked',i.restocked,
        'vehicleVersion',i.vehicle_version,'recordedAt',hospitalflow_ambulance.utc_text(i.recorded_at)),
        hospitalflow_ambulance.utc_text(i.recorded_at),i.id
    FROM hospitalflow_ambulance.inspections i
    WHERE i.hospital_id=h AND i.shift_id=shift_key AND i.recorded_at>=joined
        AND (before_at IS NULL OR (i.recorded_at,i.id)<(before_at,before_id))
    ORDER BY i.recorded_at DESC,i.id DESC LIMIT LEAST(GREATEST(take,1),101);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.read_management_inspection_items(h uuid, shift_key uuid, inspection_key uuid,
    before_at timestamptz, before_id uuid, take integer)
RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(EXISTS (
        SELECT 1 FROM hospitalflow_ambulance.inspections i
        JOIN hospitalflow_ambulance.shifts s ON (s.hospital_id,s.vehicle_id,s.id)=(i.hospital_id,i.vehicle_id,i.shift_id)
        JOIN hospitalflow_ambulance.crew_members m ON (m.hospital_id,m.crew_id)=(s.hospital_id,s.crew_id)
        WHERE i.hospital_id=h AND i.shift_id=shift_key AND i.id=inspection_key
            AND m.staff_id=hospitalflow_care.current_staff(h) AND m.ended_at IS NULL AND i.recorded_at>=m.joined_at
            AND hospitalflow_ambulance.duty_permission(h,m.staff_id,m.duty,'ambulance.equipment.inspect')));
    RETURN QUERY
    SELECT jsonb_build_object('requirementId',r.id,'code',r.code,'label',r.label,'mandatory',r.mandatory,'result',i.result),
        hospitalflow_ambulance.utc_text(r.created_at),r.id
    FROM hospitalflow_ambulance.inspection_results i
    JOIN hospitalflow_ambulance.equipment_requirements r ON (r.hospital_id,r.type_id,r.id)=(i.hospital_id,i.type_id,i.requirement_id)
    WHERE i.hospital_id=h AND i.inspection_id=inspection_key AND (before_at IS NULL OR (r.created_at,r.id)<(before_at,before_id))
    ORDER BY r.created_at DESC,r.id DESC LIMIT LEAST(GREATEST(take,1),101);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.read_management_missions(h uuid, mission_key uuid, require_current boolean,
    status_filter hospitalflow_ambulance.mission_status, before_at timestamptz, before_id uuid, take integer)
RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(hospitalflow_iam.has_hospital_permission(h,'ambulance.mission.read.assigned')
        OR hospitalflow_iam.has_hospital_permission(h,'ambulance.history.read'));
    RETURN QUERY
    SELECT jsonb_build_object('missionId',m.id,'reference',m.reference,'status',m.status,'reason',m.reason,'version',m.version,
        'createdAt',hospitalflow_ambulance.utc_text(m.created_at),'updatedAt',hospitalflow_ambulance.utc_text(m.updated_at),
        'closedAt',hospitalflow_ambulance.utc_text(m.closed_at),'assignment',CASE WHEN a.id IS NOT NULL THEN
            jsonb_build_object('assignmentId',a.id,'vehicleId',a.vehicle_id,'shiftId',a.shift_id,'crewId',s.crew_id,
                'assignedAt',hospitalflow_ambulance.utc_text(a.assigned_at)) END),
        hospitalflow_ambulance.utc_text(m.created_at),m.id
    FROM hospitalflow_ambulance.missions m
    LEFT JOIN hospitalflow_ambulance.mission_assignments a ON a.hospital_id=h AND a.mission_id=m.id AND a.ended_at IS NULL
    LEFT JOIN hospitalflow_ambulance.shifts s ON s.hospital_id=h AND s.vehicle_id=a.vehicle_id AND s.id=a.shift_id
    WHERE m.hospital_id=h AND (mission_key IS NULL OR m.id=mission_key)
        AND hospitalflow_ambulance.can_read_mission(h,m.id)
        AND (NOT require_current OR a.id IS NOT NULL) AND (status_filter IS NULL OR m.status=status_filter)
        AND (before_at IS NULL OR (m.created_at,m.id)<(before_at,before_id))
    ORDER BY m.created_at DESC,m.id DESC LIMIT LEAST(GREATEST(take,1),101);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.read_management_history(h uuid, subject_kind text, subject_key uuid,
    before_at timestamptz, before_id uuid, take integer)
RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(CASE subject_kind
        WHEN 'VEHICLE' THEN hospitalflow_ambulance.can_read_vehicle(h,subject_key)
        WHEN 'MISSION' THEN hospitalflow_iam.has_hospital_permission(h,'ambulance.history.read')
            AND hospitalflow_ambulance.can_read_mission(h,subject_key)
        ELSE false END);
    RETURN QUERY
    SELECT jsonb_build_object('eventId',e.id,'eventType',e.event_type,'occurredAt',hospitalflow_ambulance.utc_text(e.created_at)),
        hospitalflow_ambulance.utc_text(e.created_at),e.id
    FROM hospitalflow_workflow.workflow_events e
    WHERE e.hospital_id=h AND e.request_id IS NULL AND e.event_type LIKE 'ambulance.%' AND (
        (subject_kind='VEHICLE' AND e.resource_id=subject_key AND e.event_type IN (
            'ambulance.fleet.vehicle_registered','ambulance.fleet.vehicle_retired',
            'ambulance.vehicle.availability','ambulance.vehicle.readiness_confirmed'))
        OR (subject_kind='MISSION' AND e.details->>'missionId'=subject_key::text AND e.event_type IN (
            'ambulance.mission.assigned','ambulance.mission.accepted','ambulance.mission.declined',
            'ambulance.mission.en_route_to_scene','ambulance.mission.cancelled')))
        AND (before_at IS NULL OR (e.created_at,e.id)<(before_at,before_id))
    ORDER BY e.created_at DESC,e.id DESC LIMIT LEAST(GREATEST(take,1),101);
END;
$$;

REVOKE ALL ON FUNCTION
    hospitalflow_ambulance.management_lock_operations(uuid,text),
    hospitalflow_ambulance.management_require_standalone(uuid,uuid),
    hospitalflow_ambulance.management_require_initial_shift(uuid,uuid,text),
    hospitalflow_ambulance.management_personnel_data(uuid,uuid,text),
    hospitalflow_ambulance.reassign_management_mission(uuid,uuid,uuid,integer,uuid),
    hospitalflow_ambulance.cancel_management_mission(uuid,uuid,hospitalflow_ambulance.mission_reason,integer,uuid),
    hospitalflow_ambulance.inspect_management_shift(uuid,uuid,boolean,boolean,jsonb,integer,uuid),
    hospitalflow_ambulance.confirm_management_readiness(uuid,uuid,integer,uuid),
    hospitalflow_ambulance.complete_management_shift(uuid,uuid,integer,uuid),
    hospitalflow_ambulance.set_management_restriction(uuid,uuid,hospitalflow_ambulance.availability,integer,uuid),
    hospitalflow_ambulance.read_management_types(uuid,text,timestamptz,uuid,integer),
    hospitalflow_ambulance.read_management_vehicles(uuid,uuid,uuid,text,hospitalflow_ambulance.availability,timestamptz,uuid,integer),
    hospitalflow_ambulance.read_management_own_personnel(uuid),
    hospitalflow_ambulance.read_management_personnel(uuid,hospitalflow_ambulance.crew_duty,timestamptz,uuid,integer),
    hospitalflow_ambulance.read_management_crews(uuid,text,timestamptz,uuid,integer),
    hospitalflow_ambulance.read_management_members(uuid,uuid,boolean,timestamptz,uuid,integer),
    hospitalflow_ambulance.read_management_shifts(uuid,uuid,uuid,uuid,text,timestamptz,uuid,integer),
    hospitalflow_ambulance.read_management_checklist(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_ambulance.read_management_inspections(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_ambulance.read_management_inspection_items(uuid,uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_ambulance.read_management_missions(uuid,uuid,boolean,hospitalflow_ambulance.mission_status,timestamptz,uuid,integer),
    hospitalflow_ambulance.read_management_history(uuid,text,uuid,timestamptz,uuid,integer)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
    hospitalflow_ambulance.reassign_management_mission(uuid,uuid,uuid,integer,uuid),
    hospitalflow_ambulance.cancel_management_mission(uuid,uuid,hospitalflow_ambulance.mission_reason,integer,uuid),
    hospitalflow_ambulance.inspect_management_shift(uuid,uuid,boolean,boolean,jsonb,integer,uuid),
    hospitalflow_ambulance.confirm_management_readiness(uuid,uuid,integer,uuid),
    hospitalflow_ambulance.complete_management_shift(uuid,uuid,integer,uuid),
    hospitalflow_ambulance.set_management_restriction(uuid,uuid,hospitalflow_ambulance.availability,integer,uuid),
    hospitalflow_ambulance.read_management_types(uuid,text,timestamptz,uuid,integer),
    hospitalflow_ambulance.read_management_vehicles(uuid,uuid,uuid,text,hospitalflow_ambulance.availability,timestamptz,uuid,integer),
    hospitalflow_ambulance.read_management_own_personnel(uuid),
    hospitalflow_ambulance.read_management_personnel(uuid,hospitalflow_ambulance.crew_duty,timestamptz,uuid,integer),
    hospitalflow_ambulance.read_management_crews(uuid,text,timestamptz,uuid,integer),
    hospitalflow_ambulance.read_management_members(uuid,uuid,boolean,timestamptz,uuid,integer),
    hospitalflow_ambulance.read_management_shifts(uuid,uuid,uuid,uuid,text,timestamptz,uuid,integer),
    hospitalflow_ambulance.read_management_checklist(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_ambulance.read_management_inspections(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_ambulance.read_management_inspection_items(uuid,uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_ambulance.read_management_missions(uuid,uuid,boolean,hospitalflow_ambulance.mission_status,timestamptz,uuid,integer),
    hospitalflow_ambulance.read_management_history(uuid,text,uuid,timestamptz,uuid,integer)
TO hospitalflow_runtime;

COMMIT;
