BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

CREATE FUNCTION hospitalflow_emergency.receiving_unit_scope(h uuid, permission_code text)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE department uuid;
BEGIN
    SELECT u.department_id INTO department FROM hospitalflow_emergency.receiving_units u WHERE u.hospital_id=h;
    PERFORM hospitalflow_emergency.authorize(department IS NOT NULL AND hospitalflow_emergency.receiving_eligible(
        h,hospitalflow_care.current_staff(h),department,permission_code));
    PERFORM hospitalflow_emergency.receiving_gate(h,false);
    PERFORM hospitalflow_emergency.receiving_actor(h,department,permission_code);
    RETURN department;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.receiving_operator_scope(h uuid, incoming_key uuid, permission_code text, write_intent boolean)
RETURNS hospitalflow_emergency.incoming_cases LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases := hospitalflow_emergency.incoming_scope(h,incoming_key,permission_code,write_intent);
BEGIN
    PERFORM hospitalflow_emergency.require_sharing(i);
    PERFORM hospitalflow_emergency.require_incoming_operator(i);
    RETURN i;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.require_receiving_page(before_at timestamptz, before_id uuid, take integer)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_emergency.require_state(take BETWEEN 1 AND 101 AND
        (before_at IS NULL)=(before_id IS NULL) AND (before_at IS NULL OR isfinite(before_at)),
        'Invalid receiving page.');
END;
$$;

CREATE FUNCTION hospitalflow_emergency.receiving_case_projection(i hospitalflow_emergency.incoming_cases)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('incomingId',i.id,'hospitalId',i.hospital_id,'departmentId',i.department_id,
        'status',i.status,'version',i.version,'createdAt',hospitalflow_ambulance.utc_text(i.created_at),
        'acknowledgedAt',hospitalflow_ambulance.utc_text(i.acknowledged_at));
$$;

CREATE FUNCTION hospitalflow_emergency.receiving_room_occupied(h uuid, room_key uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (SELECT 1 FROM hospitalflow_care.encounter_locations l
        WHERE l.hospital_id=h AND l.room_id=room_key AND l.ended_at IS NULL);
$$;

CREATE FUNCTION hospitalflow_emergency.list_receiving_cases(h uuid, before_at timestamptz, before_id uuid, take integer)
RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE department uuid := hospitalflow_emergency.receiving_unit_scope(h,'emergency.incoming.read');
BEGIN
    PERFORM hospitalflow_emergency.require_receiving_page(before_at,before_id,take);
    RETURN QUERY SELECT hospitalflow_emergency.receiving_case_projection(i),
        hospitalflow_ambulance.utc_text(i.created_at),i.id
    FROM hospitalflow_emergency.incoming_cases i
    JOIN hospitalflow.hospitals sender ON sender.id=i.sender_hospital_id AND sender.status='ACTIVE'
    WHERE i.hospital_id=h AND i.department_id=department AND i.status IN ('OFFERED','ACKNOWLEDGED')
        AND i.destination_id=(hospitalflow_ambulance.current_destination(i.sender_hospital_id,i.mission_id)).id
        AND (before_at IS NULL OR (i.created_at,i.id)<(before_at,before_id))
    ORDER BY i.created_at DESC,i.id DESC LIMIT take;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.read_receiving_case(h uuid, incoming_key uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases := hospitalflow_emergency.incoming_scope(h,incoming_key,'emergency.incoming.read',false);
    mission jsonb;
    latest jsonb;
    team_id uuid;
    reservation_id uuid;
    ready boolean := false;
BEGIN
    PERFORM hospitalflow_emergency.authorize(i.status IN ('OFFERED','ACKNOWLEDGED'));
    IF i.status='ACKNOWLEDGED' THEN
        PERFORM hospitalflow_emergency.require_incoming_operator(i);
        SELECT jsonb_build_object('caseId',i.case_id,'missionId',i.mission_id,'destinationId',i.destination_id,
            'senderHospitalId',i.sender_hospital_id,'phase',m.status,'version',m.version,'sharingScope',i.sharing_scope)
        INTO STRICT mission FROM hospitalflow_ambulance.missions m WHERE m.hospital_id=i.sender_hospital_id AND m.id=i.mission_id;
        SELECT jsonb_build_object('observationId',o.id,'observation',o.observation,
            'observedAt',hospitalflow_ambulance.utc_text(o.observed_at),'staffId',o.staff_id,
            'declaredPhase',o.declared_phase,'readyAtObservation',o.ready_at_observation)
        INTO latest FROM hospitalflow_emergency.arrival_observations o
        WHERE o.hospital_id=h AND o.incoming_id=i.id ORDER BY o.observed_version DESC LIMIT 1;
        team_id := (hospitalflow_emergency.active_assignment(h,i.id)).id;
        reservation_id := (hospitalflow_emergency.active_reservation(h,i.id)).id;
        ready := COALESCE(hospitalflow_emergency.is_ready(i,clock_timestamp()),false);
    END IF;
    RETURN hospitalflow_emergency.receiving_case_projection(i)||jsonb_build_object(
        'mission',mission,'teamAssignmentId',team_id,'roomReservationId',reservation_id,
        'ready',ready,'latestArrival',latest);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.list_receiving_personnel(h uuid, before_at timestamptz, before_id uuid, take integer)
RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE department uuid := hospitalflow_emergency.receiving_unit_scope(h,'emergency.team.assign');
    as_of timestamptz := clock_timestamp();
BEGIN
    PERFORM hospitalflow_emergency.require_receiving_page(before_at,before_id,take);
    RETURN QUERY SELECT jsonb_build_object('staffId',s.id,'availableUntil',hospitalflow_ambulance.utc_text(av.available_until),
        'assigned',EXISTS (SELECT 1 FROM hospitalflow_emergency.assigned_members am
            WHERE am.hospital_id=h AND am.staff_id=s.id AND am.released_at IS NULL),
        'emergencyDoctor',hospitalflow_coordination.has_staff_permission(h,s.id,'EMERGENCY_DOCTOR','emergency.team.acknowledge'),
        'emergencyNurse',hospitalflow_coordination.has_staff_permission(h,s.id,'EMERGENCY_NURSE','emergency.team.acknowledge')
    ),hospitalflow_ambulance.utc_text(av.available_until),s.id
    FROM hospitalflow_care.staff s
    JOIN LATERAL hospitalflow_emergency.latest_availability(h,s.id) av ON av.available_until>as_of
    WHERE s.hospital_id=h AND hospitalflow_emergency.receiving_eligible(h,s.id,department,'emergency.team.acknowledge')
        AND (before_at IS NULL OR (av.available_until,s.id)<(before_at,before_id))
    ORDER BY av.available_until DESC,s.id DESC LIMIT take;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.list_receiving_resources(h uuid, incoming_key uuid, resource_kind text,
    before_at timestamptz, before_id uuid, take integer)
RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases := hospitalflow_emergency.receiving_operator_scope(h,incoming_key,'emergency.team.assign',false);
    assignment_key uuid := (hospitalflow_emergency.active_assignment(h,i.id)).id;
    reservation_key uuid := (hospitalflow_emergency.active_reservation(h,i.id)).id;
BEGIN
    PERFORM hospitalflow_emergency.require_receiving_page(before_at,before_id,take);
    PERFORM hospitalflow_emergency.require_state(
        resource_kind IN ('TEAM','ROOM','PREPARATION','SPECIALIZATION','SPECIALIST_REQUEST'),'Invalid receiving resource kind.');
    RETURN QUERY
    SELECT options.payload,hospitalflow_ambulance.utc_text(options.at),options.id FROM (
        SELECT t.id,t.created_at AS at,jsonb_build_object('kind','TEAM','resourceId',t.id,'code',t.code,
            'reserved',EXISTS (SELECT 1 FROM hospitalflow_emergency.team_assignments a
                WHERE a.hospital_id=h AND a.team_id=t.id AND a.released_at IS NULL)) AS payload
        FROM hospitalflow_emergency.teams t
        WHERE resource_kind='TEAM' AND t.hospital_id=h AND t.department_id=i.department_id AND t.retired_at IS NULL
        UNION ALL
        SELECT room.id,room.created_at,jsonb_build_object('kind','ROOM','resourceId',room.id,'code',room.code,
            'occupied',hospitalflow_emergency.receiving_room_occupied(h,room.id),
            'reserved',EXISTS (SELECT 1 FROM hospitalflow_emergency.room_reservations r
                WHERE r.hospital_id=h AND r.room_id=room.id AND r.released_at IS NULL))
        FROM hospitalflow_org.rooms room WHERE resource_kind='ROOM' AND room.hospital_id=h
            AND hospitalflow_emergency.room_eligible(h,i.department_id,room.id)
        UNION ALL
        SELECT d.id,d.created_at,jsonb_build_object('kind','PREPARATION','resourceId',d.id,'code',d.code,
            'preparationKind',d.kind,'mandatory',d.mandatory,'evidence',CASE WHEN p.id IS NOT NULL THEN jsonb_build_object(
              'preparationId',p.id,'assignedStaffId',p.assigned_staff_id,'result',pr.result,
              'recordedAt',hospitalflow_ambulance.utc_text(pr.recorded_at)) END)
        FROM hospitalflow_emergency.preparation_definitions d
        LEFT JOIN LATERAL (
            SELECT x.id,x.assigned_staff_id FROM hospitalflow_emergency.preparations x
            WHERE x.hospital_id=h AND x.incoming_id=i.id AND x.definition_id=d.id AND x.assignment_id=assignment_key
                AND (d.kind='EQUIPMENT' OR x.reservation_id=reservation_key)
            ORDER BY x.version DESC LIMIT 1
        ) p ON true
        LEFT JOIN hospitalflow_emergency.preparation_results pr ON pr.hospital_id=h AND pr.incoming_id=i.id AND pr.preparation_id=p.id
        WHERE resource_kind='PREPARATION' AND d.hospital_id=h AND d.department_id=i.department_id
        UNION ALL
        SELECT ps.id,ps.created_at,jsonb_build_object('kind','SPECIALIZATION','resourceId',ps.id,'code',ps.code)
        FROM hospitalflow_care.professional_specializations ps WHERE resource_kind='SPECIALIZATION' AND ps.hospital_id=h AND ps.active
        UNION ALL
        SELECT sr.id,sr.created_at,jsonb_build_object('kind','SPECIALIST_REQUEST','resourceId',sr.id,
            'specializationId',sr.specialization_id,'assignedStaffId',sr.assigned_staff_id,'status',sr.status,'version',sr.version)
        FROM hospitalflow_emergency.specialist_requests sr WHERE resource_kind='SPECIALIST_REQUEST'
            AND sr.hospital_id=h AND sr.incoming_id=i.id
    ) options WHERE before_at IS NULL OR (options.at,options.id)<(before_at,before_id)
    ORDER BY options.at DESC,options.id DESC LIMIT take;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.list_receiving_assignments(h uuid, incoming_key uuid,
    before_at timestamptz, before_id uuid, take integer)
RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases := hospitalflow_emergency.receiving_operator_scope(h,incoming_key,'emergency.incoming.read',false);
BEGIN
    PERFORM hospitalflow_emergency.require_receiving_page(before_at,before_id,take);
    RETURN QUERY SELECT jsonb_build_object('assignmentId',a.id,'teamId',a.team_id,'assignedByStaffId',a.staff_id,
        'createdAt',hospitalflow_ambulance.utc_text(a.created_at),'releasedAt',hospitalflow_ambulance.utc_text(a.released_at)),
        hospitalflow_ambulance.utc_text(a.created_at),a.id
    FROM hospitalflow_emergency.team_assignments a WHERE a.hospital_id=h AND a.incoming_id=i.id
       AND (before_at IS NULL OR (a.created_at,a.id)<(before_at,before_id))
    ORDER BY a.created_at DESC,a.id DESC LIMIT take;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.list_receiving_members(h uuid, incoming_key uuid, assignment_key uuid,
    before_at timestamptz, before_id uuid, take integer)
RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases := hospitalflow_emergency.receiving_operator_scope(h,incoming_key,'emergency.incoming.read',false);
    a hospitalflow_emergency.team_assignments%ROWTYPE;
BEGIN
    PERFORM hospitalflow_emergency.require_receiving_page(before_at,before_id,take);
    SELECT * INTO a FROM hospitalflow_emergency.team_assignments t WHERE t.hospital_id=h AND t.incoming_id=i.id AND t.id=assignment_key;
    PERFORM hospitalflow_emergency.authorize(a.id IS NOT NULL);
    RETURN QUERY SELECT jsonb_build_object('memberId',am.id,'staffId',am.staff_id,'duty',tm.duty,'required',tm.required,
        'acknowledgedAt',hospitalflow_ambulance.utc_text(am.acknowledged_at),'releasedAt',hospitalflow_ambulance.utc_text(am.released_at)),
        hospitalflow_ambulance.utc_text(a.created_at),am.id
    FROM hospitalflow_emergency.assigned_members am JOIN hospitalflow_emergency.team_members tm
        ON tm.hospital_id=h AND tm.team_id=am.team_id AND tm.id=am.member_id
    WHERE am.hospital_id=h AND am.assignment_id=a.id AND (before_at IS NULL OR (a.created_at,am.id)<(before_at,before_id))
    ORDER BY am.id DESC LIMIT take;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.list_receiving_reservations(h uuid, incoming_key uuid,
    before_at timestamptz, before_id uuid, take integer)
RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases := hospitalflow_emergency.receiving_operator_scope(h,incoming_key,'emergency.incoming.read',false);
BEGIN
    PERFORM hospitalflow_emergency.require_receiving_page(before_at,before_id,take);
    RETURN QUERY SELECT jsonb_build_object('reservationId',r.id,'roomId',r.room_id,'reservedByStaffId',r.staff_id,
        'createdAt',hospitalflow_ambulance.utc_text(r.created_at),'releasedAt',hospitalflow_ambulance.utc_text(r.released_at)),
        hospitalflow_ambulance.utc_text(r.created_at),r.id
    FROM hospitalflow_emergency.room_reservations r WHERE r.hospital_id=h AND r.incoming_id=i.id
       AND (before_at IS NULL OR (r.created_at,r.id)<(before_at,before_id))
    ORDER BY r.created_at DESC,r.id DESC LIMIT take;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.list_receiving_history(h uuid, incoming_key uuid,
    before_at timestamptz, before_id uuid, take integer)
RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases := hospitalflow_emergency.receiving_operator_scope(h,incoming_key,'emergency.incoming.read',false);
BEGIN
    PERFORM hospitalflow_emergency.require_receiving_page(before_at,before_id,take);
    RETURN QUERY WITH evidence(id) AS (
        SELECT i.id
        UNION ALL SELECT a.id FROM hospitalflow_emergency.team_assignments a WHERE a.hospital_id=h AND a.incoming_id=i.id
        UNION ALL SELECT am.id FROM hospitalflow_emergency.assigned_members am
            JOIN hospitalflow_emergency.team_assignments a ON a.hospital_id=am.hospital_id AND a.id=am.assignment_id
            WHERE a.hospital_id=h AND a.incoming_id=i.id
        UNION ALL SELECT r.id FROM hospitalflow_emergency.room_reservations r WHERE r.hospital_id=h AND r.incoming_id=i.id
        UNION ALL SELECT p.id FROM hospitalflow_emergency.preparations p WHERE p.hospital_id=h AND p.incoming_id=i.id
        UNION ALL SELECT p.id FROM hospitalflow_emergency.preparation_results p WHERE p.hospital_id=h AND p.incoming_id=i.id
        UNION ALL SELECT r.id FROM hospitalflow_emergency.readiness_attestations r WHERE r.hospital_id=h AND r.incoming_id=i.id
        UNION ALL SELECT v.id FROM hospitalflow_emergency.arrival_observations v WHERE v.hospital_id=h AND v.incoming_id=i.id
        UNION ALL SELECT sr.id FROM hospitalflow_emergency.specialist_requests sr WHERE sr.hospital_id=h AND sr.incoming_id=i.id
        UNION ALL SELECT ar.id FROM hospitalflow_emergency.alert_receipts ar WHERE ar.hospital_id=h AND ar.incoming_id=i.id
        UNION ALL SELECT msg.id FROM hospitalflow_emergency.messages msg WHERE msg.incoming_id=i.id
            AND msg.destination_id=i.destination_id
    )
    SELECT jsonb_build_object('eventId',e.id,'resourceId',e.resource_id,'eventType',e.event_type,
        'occurredAt',hospitalflow_ambulance.utc_text(e.created_at)),hospitalflow_ambulance.utc_text(e.created_at),e.id
    FROM hospitalflow_workflow.workflow_events e
    WHERE e.hospital_id=h AND e.details->>'caseId'=i.case_id::text AND e.details->>'missionId'=i.mission_id::text
        AND e.event_type SIMILAR TO 'emergency.(incoming|team|room|preparation|readiness|arrival|specialist|pre_arrival|nearby|communication).%'
        AND (before_at IS NULL OR (e.created_at,e.id)<(before_at,before_id))
        AND EXISTS (SELECT 1 FROM evidence v WHERE v.id=e.resource_id)
    ORDER BY e.created_at DESC,e.id DESC LIMIT take;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.reserve_receiving_room(h uuid, incoming_key uuid, room_key uuid,
    replace_room boolean, expected integer, retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases := hospitalflow_emergency.receiving_operator_scope(h,incoming_key,'emergency.room.reserve',true);
    current_room hospitalflow_emergency.room_reservations := hospitalflow_emergency.active_reservation(h,i.id);
    result uuid;
    next_version integer := expected;
BEGIN
    IF replace_room THEN
        PERFORM hospitalflow_emergency.receiving_actor(h,i.department_id,'emergency.team.assign');
    END IF;
    result := hospitalflow_workflow.claim(h,'em_receiving_room',retry_key,jsonb_build_array(incoming_key,room_key,replace_room,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_emergency.require_version(i.version,expected);
    PERFORM hospitalflow_emergency.require_state(replace_room IS NOT NULL AND
        ((NOT replace_room AND current_room.id IS NULL) OR
         (replace_room AND current_room.id IS NOT NULL AND current_room.room_id IS DISTINCT FROM room_key)),
        'Select a different room for replacement or reserve a room for a case without a reservation.');

    -- Care acquires a shared lock on the target room mapping before recording occupancy.
    -- The exclusive mapping lock serializes this check with any concurrent Care move into the room.
    PERFORM 1 FROM hospitalflow_org.room_assignments a
    WHERE a.hospital_id=h AND a.department_id=i.department_id AND a.room_id=room_key FOR UPDATE;
    PERFORM hospitalflow_emergency.require_state(FOUND AND hospitalflow_emergency.room_eligible(h,i.department_id,room_key),
        'Room is outside the configured active emergency topology.');
    PERFORM hospitalflow_emergency.require_state(NOT hospitalflow_emergency.receiving_room_occupied(h,room_key),
        'The room is occupied by an active Care location.');

    IF replace_room THEN
        PERFORM hospitalflow_emergency.release_resources(h,i.id,true,false,expected,gen_random_uuid());
        next_version := expected+1;
    END IF;
    result := hospitalflow_emergency.reserve_room(h,i.id,room_key,next_version,gen_random_uuid());
    RETURN hospitalflow_workflow.retain_result(h,'em_receiving_room',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.release_receiving_resources(h uuid, incoming_key uuid,
    release_room boolean, release_members boolean, expected integer, retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases := hospitalflow_emergency.receiving_operator_scope(h,incoming_key,'emergency.team.assign',true);
BEGIN
    IF release_room THEN
        PERFORM hospitalflow_emergency.receiving_actor(h,i.department_id,'emergency.room.reserve');
    END IF;
    RETURN hospitalflow_emergency.release_resources(h,i.id,release_room,release_members,expected,retry_key);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.acknowledge_receiving_message(h uuid, incoming_key uuid, message_key uuid, retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases := hospitalflow_emergency.incoming_scope(h,incoming_key,'emergency.communication',true);
BEGIN
    PERFORM hospitalflow_emergency.require_sharing(i);
    PERFORM hospitalflow_emergency.authorize(EXISTS (SELECT 1 FROM hospitalflow_emergency.messages m
        WHERE m.id=message_key AND m.incoming_id=i.id AND m.destination_id=i.destination_id AND m.audience='RECEIVING'));
    RETURN hospitalflow_emergency.acknowledge_message(h,message_key,retry_key);
END;
$$;

REVOKE ALL ON FUNCTION
    hospitalflow_emergency.receiving_unit_scope(uuid,text),
    hospitalflow_emergency.receiving_operator_scope(uuid,uuid,text,boolean),
    hospitalflow_emergency.require_receiving_page(timestamptz,uuid,integer),
    hospitalflow_emergency.receiving_case_projection(hospitalflow_emergency.incoming_cases),
    hospitalflow_emergency.receiving_room_occupied(uuid,uuid),
    hospitalflow_emergency.list_receiving_cases(uuid,timestamptz,uuid,integer),
    hospitalflow_emergency.read_receiving_case(uuid,uuid),
    hospitalflow_emergency.list_receiving_personnel(uuid,timestamptz,uuid,integer),
    hospitalflow_emergency.list_receiving_resources(uuid,uuid,text,timestamptz,uuid,integer),
    hospitalflow_emergency.list_receiving_assignments(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_emergency.list_receiving_members(uuid,uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_emergency.list_receiving_reservations(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_emergency.list_receiving_history(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_emergency.reserve_receiving_room(uuid,uuid,uuid,boolean,integer,uuid),
    hospitalflow_emergency.release_receiving_resources(uuid,uuid,boolean,boolean,integer,uuid),
    hospitalflow_emergency.acknowledge_receiving_message(uuid,uuid,uuid,uuid)
FROM PUBLIC, hospitalflow_runtime, hospitalflow_identity_sync, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    hospitalflow_emergency.list_receiving_cases(uuid,timestamptz,uuid,integer),
    hospitalflow_emergency.read_receiving_case(uuid,uuid),
    hospitalflow_emergency.list_receiving_personnel(uuid,timestamptz,uuid,integer),
    hospitalflow_emergency.list_receiving_resources(uuid,uuid,text,timestamptz,uuid,integer),
    hospitalflow_emergency.list_receiving_assignments(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_emergency.list_receiving_members(uuid,uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_emergency.list_receiving_reservations(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_emergency.list_receiving_history(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_emergency.reserve_receiving_room(uuid,uuid,uuid,boolean,integer,uuid),
    hospitalflow_emergency.release_receiving_resources(uuid,uuid,boolean,boolean,integer,uuid),
    hospitalflow_emergency.acknowledge_receiving_message(uuid,uuid,uuid,uuid)
TO hospitalflow_runtime;

COMMIT;
