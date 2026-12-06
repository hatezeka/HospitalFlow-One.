BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

-- Keep case and mission ownership checks in the existing Emergency authorization scope.
CREATE FUNCTION hospitalflow_emergency.dispatch_case_projection(c hospitalflow_emergency.cases)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object(
        'caseId', c.id, 'reference', c.reference, 'status', c.status, 'priority', c.priority,
        'version', c.version, 'classifierStaffId', c.classifier_staff_id, 'classification', (
            SELECT jsonb_build_object('revision', a.revision, 'attestation', a.attestation,
                'recordedAt', hospitalflow_ambulance.utc_text(a.recorded_at))
            FROM hospitalflow_emergency.classifications a
            WHERE a.hospital_id=c.hospital_id AND a.case_id=c.id
            ORDER BY a.revision DESC LIMIT 1
        ), 'outcome', c.outcome, 'createdAt', hospitalflow_ambulance.utc_text(c.created_at),
        'updatedAt', hospitalflow_ambulance.utc_text(c.updated_at), 'closedAt', hospitalflow_ambulance.utc_text(c.closed_at)
    );
$$;

CREATE FUNCTION hospitalflow_emergency.read_dispatch_case(h uuid, case_key uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_emergency.dispatch_actor(h,'emergency.case.read',false);
BEGIN
    RETURN hospitalflow_emergency.dispatch_case_projection(hospitalflow_emergency.case_for_dispatch(h,case_key,actor));
END;
$$;

CREATE FUNCTION hospitalflow_emergency.require_dispatch_page(before_at timestamptz, before_id uuid, take integer)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_emergency.require_state(
        take BETWEEN 1 AND 101 AND (before_at IS NULL)=(before_id IS NULL)
        AND (before_at IS NULL OR isfinite(before_at)), 'Invalid dispatch page.');
END;
$$;

CREATE FUNCTION hospitalflow_emergency.list_dispatch_cases(h uuid, active_only boolean, before_at timestamptz,
    before_id uuid, take integer)
RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_emergency.dispatch_actor(h,'emergency.case.read',false);
BEGIN
    PERFORM hospitalflow_emergency.require_state(active_only IS NOT NULL,'Dispatch case filter is required.');
    PERFORM hospitalflow_emergency.require_dispatch_page(before_at,before_id,take);
    RETURN QUERY SELECT hospitalflow_emergency.dispatch_case_projection(c),
        hospitalflow_ambulance.utc_text(c.created_at),c.id
    FROM hospitalflow_emergency.cases c
    WHERE c.hospital_id=h AND c.opened_by_staff_id=actor AND (NOT active_only OR c.closed_at IS NULL)
        AND (before_at IS NULL OR (c.created_at,c.id)<(before_at,before_id))
    ORDER BY c.created_at DESC,c.id DESC LIMIT take;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.list_dispatch_locations(h uuid, case_key uuid, before_at timestamptz,
    before_id uuid, take integer)
RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_emergency.dispatch_actor(h,'emergency.case.read',false);
    anchor_revision integer;
BEGIN
    PERFORM hospitalflow_emergency.case_for_dispatch(h,case_key,actor);
    PERFORM hospitalflow_emergency.require_dispatch_page(before_at,before_id,take);
    IF before_id IS NOT NULL THEN
        SELECT l.revision INTO anchor_revision FROM hospitalflow_emergency.incident_locations l
        WHERE l.hospital_id=h AND l.case_id=case_key AND l.id=before_id AND l.recorded_at=before_at;
        PERFORM hospitalflow_emergency.authorize(FOUND);
    END IF;
    RETURN QUERY SELECT jsonb_build_object(
        'locationId',l.id,'revision',l.revision,'source',l.source,'latitude',l.latitude,'longitude',l.longitude,
        'accuracyMeters',l.accuracy_meters,'description',l.description,'recordedAt',hospitalflow_ambulance.utc_text(l.recorded_at)
    ),hospitalflow_ambulance.utc_text(l.recorded_at),l.id
    FROM hospitalflow_emergency.incident_locations l
    WHERE l.hospital_id=h AND l.case_id=case_key AND (anchor_revision IS NULL OR l.revision<anchor_revision)
    ORDER BY l.revision DESC LIMIT take;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.list_dispatch_missions(h uuid, case_key uuid, before_at timestamptz,
    before_id uuid, take integer)
RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_emergency.dispatch_actor(h,'emergency.case.read',false);
BEGIN
    PERFORM hospitalflow_emergency.case_for_dispatch(h,case_key,actor);
    PERFORM hospitalflow_emergency.lock_role(h,actor,ARRAY['EMERGENCY_DISPATCHER'],'ambulance.mission.read.assigned');
    PERFORM hospitalflow_emergency.require_dispatch_page(before_at,before_id,take);
    RETURN QUERY SELECT jsonb_build_object(
        'missionId',m.id,'status',m.status,'version',m.version,'locationId',l.location_id,
        'linkedAt',hospitalflow_ambulance.utc_text(l.linked_at),'destinationId',d.id,'grantId',i.id,
        'patientIdentity',COALESCE(p.identity_status::text,'UNKNOWN'),
        'activeAllocation',CASE WHEN a.id IS NOT NULL THEN jsonb_build_object(
            'vehicleId',a.vehicle_id,'shiftId',a.shift_id,'crewId',s.crew_id) END,
        'openSupport',(SELECT count(*) FROM hospitalflow_ambulance.support_requests r
            WHERE r.hospital_id=h AND r.mission_id=m.id AND r.withdrawn_at IS NULL)
    ),hospitalflow_ambulance.utc_text(l.linked_at),m.id
    FROM hospitalflow_emergency.case_missions l
    JOIN hospitalflow_ambulance.missions m ON (m.hospital_id,m.id)=(l.hospital_id,l.mission_id)
    LEFT JOIN LATERAL hospitalflow_ambulance.current_destination(h,m.id) d ON true
    LEFT JOIN hospitalflow_emergency.incoming_cases i ON (i.sender_hospital_id,i.mission_id,i.destination_id)=(h,m.id,d.id)
    LEFT JOIN LATERAL hospitalflow_ambulance.current_assignment(h,m.id) a ON true
    LEFT JOIN hospitalflow_ambulance.shifts s ON (s.hospital_id,s.id)=(h,a.shift_id)
    LEFT JOIN hospitalflow_ambulance.prehospital_encounters e ON (e.hospital_id,e.mission_id)=(h,m.id)
    LEFT JOIN hospitalflow_care.patients p ON (p.hospital_id,p.id)=(h,e.patient_id)
    WHERE l.hospital_id=h AND l.case_id=case_key
        AND (before_at IS NULL OR (l.linked_at,l.mission_id)<(before_at,before_id))
    ORDER BY l.linked_at DESC,l.mission_id DESC LIMIT take;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.list_dispatch_events(h uuid, case_key uuid, before_at timestamptz,
    before_id uuid, take integer)
RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_emergency.dispatch_actor(h,'emergency.audit.read',false);
BEGIN
    PERFORM hospitalflow_emergency.case_for_dispatch(h,case_key,actor);
    PERFORM hospitalflow_emergency.require_dispatch_page(before_at,before_id,take);
    RETURN QUERY SELECT jsonb_build_object('eventId',e.id,'eventType',e.event_type,'resourceId',e.resource_id,
        'occurredAt',hospitalflow_ambulance.utc_text(e.created_at)),hospitalflow_ambulance.utc_text(e.created_at),e.id
    FROM hospitalflow_workflow.workflow_events e
    WHERE e.hospital_id=h AND (before_at IS NULL OR (e.created_at,e.id)<(before_at,before_id)) AND (
        (e.details->>'caseId'=case_key::text AND e.event_type SIMILAR TO
            'emergency.(case|location|classification|mission|sharing|support|communication).%')
        OR (e.event_type IN (
            'ambulance.mission.assigned','ambulance.mission.accepted','ambulance.mission.declined',
            'ambulance.mission.en_route_to_scene','ambulance.mission.at_scene','ambulance.mission.cancelled',
            'ambulance.mission.patient_encounter','ambulance.mission.picked_up','ambulance.mission.transporting',
            'ambulance.mission.at_hospital','ambulance.mission.handover_pending','ambulance.mission.no_transport',
            'ambulance.mission.completed','ambulance.destination.selected','ambulance.transport.eta_updated'
        ) AND EXISTS (
            SELECT 1 FROM hospitalflow_emergency.case_missions l
            WHERE l.hospital_id=h AND l.case_id=case_key AND l.mission_id::text=e.details->>'missionId'
        ))
    ) ORDER BY e.created_at DESC,e.id DESC LIMIT take;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.available_dispatch_resources(h uuid, capability_key uuid, take integer)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('items',COALESCE(jsonb_agg(jsonb_build_object(
        'vehicleId',r.vehicle_id,'vehicleCode',r.vehicle_code,'shiftId',r.shift_id,'crewId',s.crew_id
    ) ORDER BY r.vehicle_code,r.vehicle_id),'[]'::jsonb))
    FROM hospitalflow_emergency.available_ambulances(h,capability_key,take) r
    LEFT JOIN hospitalflow_ambulance.shifts s ON s.hospital_id=h AND s.id=r.shift_id;
$$;

CREATE FUNCTION hospitalflow_emergency.dispatch_read_mission(h uuid, case_key uuid, mission_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_emergency.dispatch_actor(h,'emergency.case.read',false);
BEGIN
    PERFORM hospitalflow_emergency.case_for_dispatch(h,case_key,actor);
    PERFORM hospitalflow_emergency.lock_role(h,actor,ARRAY['EMERGENCY_DISPATCHER'],'ambulance.mission.read.assigned');
    PERFORM hospitalflow_emergency.authorize(EXISTS (
        SELECT 1 FROM hospitalflow_emergency.case_missions l
        WHERE l.hospital_id=h AND l.case_id=case_key AND l.mission_id=mission_key
    ));
    RETURN mission_key;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.read_dispatch_grant(h uuid, case_key uuid, mission_key uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_emergency.dispatch_actor(h,'emergency.sharing.manage',false);
    d hospitalflow_ambulance.destinations;
    i hospitalflow_emergency.incoming_cases%ROWTYPE;
BEGIN
    PERFORM hospitalflow_emergency.lock_role(h,actor,ARRAY['EMERGENCY_DISPATCHER'],'emergency.case.read');
    PERFORM hospitalflow_emergency.case_for_dispatch(h,case_key,actor);
    PERFORM hospitalflow_emergency.authorize(EXISTS (
        SELECT 1 FROM hospitalflow_emergency.case_missions l
        WHERE l.hospital_id=h AND l.case_id=case_key AND l.mission_id=mission_key
    ));
    d := hospitalflow_ambulance.current_destination(h,mission_key);
    SELECT * INTO i FROM hospitalflow_emergency.incoming_cases
    WHERE sender_hospital_id=h AND case_id=case_key AND mission_id=mission_key AND destination_id=d.id;
    RETURN jsonb_build_object('caseId',case_key,'missionId',mission_key,
        'destination',CASE WHEN d.id IS NOT NULL THEN jsonb_build_object(
            'destinationId',d.id,'receivingHospitalId',d.receiving_hospital_id) END,
        'grant',CASE WHEN i.id IS NOT NULL THEN jsonb_build_object('grantId',i.id,'status',i.status,
            'scope',i.sharing_scope,'version',i.version,'createdAt',hospitalflow_ambulance.utc_text(i.created_at),
            'endedAt',hospitalflow_ambulance.utc_text(i.ended_at)) END);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.cancel_dispatch_mission(h uuid, case_key uuid, mission_key uuid,
    cause hospitalflow_ambulance.mission_reason, expected_case integer, expected_mission integer, retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_emergency.dispatch_actor(h,'emergency.mission.assign',true);
    c hospitalflow_emergency.cases := hospitalflow_emergency.case_for_dispatch(h,case_key,actor);
    m hospitalflow_ambulance.missions := hospitalflow_ambulance.lock_mission(h,mission_key);
    result uuid;
BEGIN
    PERFORM hospitalflow_emergency.authorize(hospitalflow_ambulance.dispatch_scope(m,'ambulance.mission.assign') AND EXISTS (
        SELECT 1 FROM hospitalflow_emergency.case_missions l
        WHERE l.hospital_id=h AND l.case_id=c.id AND l.mission_id=m.id
    ));
    PERFORM hospitalflow_emergency.lock_role(h,actor,ARRAY['EMERGENCY_DISPATCHER'],'ambulance.mission.assign');
    result := hospitalflow_workflow.claim(h,'em_cancel_dispatch_mission',retry_key,
        jsonb_build_array(case_key,mission_key,cause,expected_case,expected_mission));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_emergency.open_case(c,expected_case);
    result := hospitalflow_ambulance.advance_mission(h,m.id,'CANCELLED',cause,NULL,expected_mission,gen_random_uuid());
    UPDATE hospitalflow_emergency.cases SET version=version+1,updated_at=clock_timestamp() WHERE id=c.id;
    PERFORM hospitalflow_emergency.event(h,result,'mission.cancelled',c.id,m.id);
    RETURN hospitalflow_workflow.retain_result(h,'em_cancel_dispatch_mission',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.revoke_dispatch_grant(h uuid, case_key uuid, mission_key uuid, incoming_key uuid,
    expected integer, retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_emergency.dispatch_actor(h,'emergency.sharing.manage',true);
BEGIN
    PERFORM hospitalflow_emergency.case_for_dispatch(h,case_key,actor);
    PERFORM hospitalflow_emergency.authorize(EXISTS (
        SELECT 1 FROM hospitalflow_emergency.incoming_cases i WHERE i.sender_hospital_id=h AND i.case_id=case_key
            AND i.mission_id=mission_key AND i.id=incoming_key AND i.sender_staff_id=actor
    ));
    RETURN hospitalflow_emergency.revoke_sharing(h,incoming_key,expected,retry_key);
END;
$$;

CREATE FUNCTION hospitalflow_emergency.acknowledge_dispatch_message(h uuid, case_key uuid, mission_key uuid,
    message_key uuid, retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_emergency.authorize(EXISTS (
        SELECT 1 FROM hospitalflow_emergency.messages m WHERE m.mission_hospital_id=h AND m.case_id=case_key
            AND m.mission_id=mission_key AND m.id=message_key AND m.incoming_id IS NULL
            AND m.sender_context IN ('DISPATCH','CREW') AND m.audience IN ('DISPATCH','CREW')
    ));
    RETURN hospitalflow_emergency.acknowledge_message(h,message_key,retry_key);
END;
$$;

REVOKE ALL ON FUNCTION
    hospitalflow_emergency.dispatch_case_projection(hospitalflow_emergency.cases),
    hospitalflow_emergency.require_dispatch_page(timestamptz,uuid,integer),
    hospitalflow_emergency.read_dispatch_case(uuid,uuid),
    hospitalflow_emergency.list_dispatch_cases(uuid,boolean,timestamptz,uuid,integer),
    hospitalflow_emergency.list_dispatch_locations(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_emergency.list_dispatch_missions(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_emergency.list_dispatch_events(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_emergency.available_dispatch_resources(uuid,uuid,integer),
    hospitalflow_emergency.dispatch_read_mission(uuid,uuid,uuid),
    hospitalflow_emergency.read_dispatch_grant(uuid,uuid,uuid),
    hospitalflow_emergency.cancel_dispatch_mission(uuid,uuid,uuid,hospitalflow_ambulance.mission_reason,integer,integer,uuid),
    hospitalflow_emergency.revoke_dispatch_grant(uuid,uuid,uuid,uuid,integer,uuid),
    hospitalflow_emergency.acknowledge_dispatch_message(uuid,uuid,uuid,uuid,uuid)
FROM PUBLIC, hospitalflow_runtime, hospitalflow_identity_sync, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    hospitalflow_emergency.read_dispatch_case(uuid,uuid),
    hospitalflow_emergency.list_dispatch_cases(uuid,boolean,timestamptz,uuid,integer),
    hospitalflow_emergency.list_dispatch_locations(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_emergency.list_dispatch_missions(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_emergency.list_dispatch_events(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_emergency.available_dispatch_resources(uuid,uuid,integer),
    hospitalflow_emergency.dispatch_read_mission(uuid,uuid,uuid),
    hospitalflow_emergency.read_dispatch_grant(uuid,uuid,uuid),
    hospitalflow_emergency.cancel_dispatch_mission(uuid,uuid,uuid,hospitalflow_ambulance.mission_reason,integer,integer,uuid),
    hospitalflow_emergency.revoke_dispatch_grant(uuid,uuid,uuid,uuid,integer,uuid),
    hospitalflow_emergency.acknowledge_dispatch_message(uuid,uuid,uuid,uuid,uuid)
TO hospitalflow_runtime;

COMMIT;
