BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

CREATE FUNCTION hospitalflow_ambulance.active_transport_location(h uuid, mission_key uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_ambulance.can_read_location(h,mission_key) AND EXISTS (
        SELECT 1 FROM hospitalflow_ambulance.mission_assignments a
        JOIN hospitalflow_ambulance.shifts s ON (s.hospital_id,s.id,s.vehicle_id)=(a.hospital_id,a.shift_id,a.vehicle_id)
        WHERE a.hospital_id=h AND a.mission_id=mission_key AND a.ended_at IS NULL AND s.closed_at IS NULL);
$$;

CREATE FUNCTION hospitalflow_ambulance.can_read_transport_summary(h uuid, mission_key uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_ambulance.can_read_mission(h,mission_key) OR EXISTS (
        SELECT 1 FROM hospitalflow_ambulance.missions m WHERE m.hospital_id=h AND m.id=mission_key AND m.status='COMPLETED'
            AND hospitalflow_ambulance.was_mission_crew(h,m.id,'ambulance.history.read',false,'COMPLETED'));
$$;

CREATE FUNCTION hospitalflow_ambulance.read_transport_position(h uuid, mission_key uuid)
RETURNS TABLE(data jsonb) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE p record;
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(hospitalflow_ambulance.active_transport_location(h,mission_key));
    SELECT * INTO p FROM hospitalflow_ambulance.read_position(h,mission_key);
    RETURN QUERY SELECT jsonb_build_object('missionId',mission_key,'position',CASE WHEN p.sample_id IS NOT NULL THEN
        jsonb_build_object('observationId',p.sample_id,'latitude',p.latitude,'longitude',p.longitude,'accuracyMeters',p.accuracy_m,
            'measuredAt',p.measured_at,'receivedAt',p.received_at,'source',p.source,'stale',p.stale) END);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.read_transport_trajectory(h uuid, mission_key uuid, from_at timestamptz,
    to_at timestamptz, before_at timestamptz, before_id uuid, take integer)
RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE anchor_received timestamptz;
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(hospitalflow_ambulance.active_transport_location(h,mission_key));
    PERFORM hospitalflow_ambulance.require_state(isfinite(from_at) AND isfinite(to_at) AND from_at<to_at
        AND to_at-from_at<=interval '24 hours' AND take BETWEEN 1 AND 101
        AND (before_at IS NULL)=(before_id IS NULL),'Trajectory requires a bounded window and row limit.');
    IF before_id IS NOT NULL THEN
        SELECT g.received_at INTO anchor_received FROM hospitalflow_ambulance.gps_samples g
        WHERE g.hospital_id=h AND g.mission_id=mission_key AND g.id=before_id
            AND g.measured_at=before_at AND g.measured_at>=from_at AND g.measured_at<to_at;
        PERFORM hospitalflow_ambulance.require_scope(FOUND);
    END IF;
    RETURN QUERY SELECT jsonb_build_object('observationId',g.id,'latitude',g.latitude,'longitude',g.longitude,
        'accuracyMeters',g.accuracy_m,'measuredAt',hospitalflow_ambulance.utc_text(g.measured_at),
        'receivedAt',hospitalflow_ambulance.utc_text(g.received_at),'source',g.source),
        hospitalflow_ambulance.utc_text(g.measured_at),g.id
    FROM hospitalflow_ambulance.gps_samples g
    WHERE g.hospital_id=h AND g.mission_id=mission_key AND g.measured_at>=from_at AND g.measured_at<to_at
        AND (before_at IS NULL OR (g.measured_at,g.received_at,g.id)<(before_at,anchor_received,before_id))
    ORDER BY g.measured_at DESC,g.received_at DESC,g.id DESC LIMIT take;
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.read_transport_scene(h uuid, mission_key uuid)
RETURNS TABLE(data jsonb) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE l record;
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(hospitalflow_ambulance.active_transport_location(h,mission_key));
    SELECT * INTO l FROM hospitalflow_ambulance.read_scene(h,mission_key);
    RETURN QUERY SELECT jsonb_build_object('missionId',mission_key,'scene',CASE WHEN l.location_id IS NOT NULL THEN
        jsonb_build_object('locationId',l.location_id,'latitude',l.latitude,'longitude',l.longitude,'accuracyMeters',l.accuracy_m,
            'address',l.address,'source',l.source,'recordedAt',l.recorded_at) END);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.read_transport_summary(h uuid, mission_key uuid)
RETURNS TABLE(data jsonb) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    m hospitalflow_ambulance.missions;
    a hospitalflow_ambulance.mission_assignments;
    destination jsonb;
    transfer_at timestamptz;
    has_encounter boolean;
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(hospitalflow_ambulance.can_read_transport_summary(h,mission_key));
    SELECT * INTO STRICT m FROM hospitalflow_ambulance.missions WHERE hospital_id=h AND id=mission_key;
    SELECT * INTO a FROM hospitalflow_ambulance.mission_assignments
        WHERE hospital_id=h AND mission_id=mission_key AND (ended_at IS NULL OR disposition IN ('COMPLETED','NO_TRANSPORT'))
        ORDER BY assigned_at DESC,id DESC LIMIT 1;
    IF hospitalflow_ambulance.active_transport_location(h,mission_key) THEN
        SELECT jsonb_build_object('destinationSelectionId',d.selection_id,'receivingHospitalId',d.destination_id,
            'arrived',d.arrived,'etaStatus',d.eta_status,'arrivalEstimate',d.arrival_estimate,'estimateSource',d.estimate_source,
            'estimatedAt',d.estimated_at,'uncertaintySeconds',d.uncertainty_seconds) INTO destination
        FROM hospitalflow_ambulance.read_transport(h,mission_key) d WHERE d.selection_id IS NOT NULL;
    END IF;
    SELECT EXISTS (SELECT 1 FROM hospitalflow_ambulance.prehospital_encounters e
        WHERE e.hospital_id=h AND e.mission_id=mission_key) INTO has_encounter;
    SELECT x.transferred_at INTO transfer_at FROM hospitalflow_emergency.responsibility_transfers x
    WHERE x.sender_hospital_id=h AND x.mission_id=mission_key
        AND x.destination_id=(hospitalflow_ambulance.current_destination(h,mission_key)).id;
    RETURN QUERY SELECT jsonb_build_object('missionId',m.id,'status',m.status,'version',m.version,
        'closedAt',hospitalflow_ambulance.utc_text(m.closed_at),'destination',destination,
        'custody',CASE
            WHEN transfer_at IS NOT NULL THEN 'TRANSFERRED'
            WHEN has_encounter AND m.status IN ('PICKED_UP','TRANSPORTING','AT_HOSPITAL','HANDOVER_PENDING') THEN 'IN_AMBULANCE_CUSTODY'
            WHEN has_encounter THEN 'ASSOCIATED' ELSE 'NONE' END,
        'transferredAt',hospitalflow_ambulance.utc_text(transfer_at),
        'openSupportRequests',(SELECT count(*) FROM hospitalflow_ambulance.support_requests r
            WHERE r.hospital_id=h AND r.mission_id=mission_key AND r.withdrawn_at IS NULL),
        'allocation',CASE WHEN a.id IS NOT NULL THEN jsonb_build_object('vehicleId',a.vehicle_id,'shiftId',a.shift_id,
            'assignedAt',hospitalflow_ambulance.utc_text(a.assigned_at),'endedAt',hospitalflow_ambulance.utc_text(a.ended_at)) END);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.read_transport_events(h uuid, mission_key uuid,
    before_at timestamptz, before_id uuid, take integer)
RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(hospitalflow_iam.has_hospital_permission(h,'ambulance.history.read')
        AND hospitalflow_ambulance.can_read_transport_summary(h,mission_key));
    RETURN QUERY SELECT jsonb_build_object('eventId',e.id,'eventType',e.event_type,'occurredAt',hospitalflow_ambulance.utc_text(e.created_at)),
        hospitalflow_ambulance.utc_text(e.created_at),e.id
    FROM hospitalflow_workflow.workflow_events e
    WHERE e.hospital_id=h AND e.request_id IS NULL AND e.details->>'missionId'=mission_key::text
        AND e.event_type IN (
            'ambulance.mission.at_scene','ambulance.mission.patient_encounter','ambulance.mission.picked_up',
            'ambulance.mission.transporting','ambulance.mission.at_hospital','ambulance.mission.handover_pending',
            'ambulance.mission.no_transport','ambulance.mission.completed','ambulance.destination.selected',
            'ambulance.transport.eta_updated','ambulance.transport.pre_arrival','ambulance.transport.nearby',
            'ambulance.support.requested','ambulance.support.withdrawn','ambulance.handover.prepared','ambulance.handover.submitted',
            'emergency.handover.clarified','emergency.responsibility.transferred')
        AND (before_at IS NULL OR (e.created_at,e.id)<(before_at,before_id))
    ORDER BY e.created_at DESC,e.id DESC LIMIT LEAST(GREATEST(take,1),101);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.read_transport_evidence(h uuid, mission_key uuid,
    before_at timestamptz, before_id uuid, take integer)
RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(hospitalflow_ambulance.mission_crew(h,mission_key,'ambulance.clinical.read'));
    RETURN QUERY SELECT jsonb_build_object('evidenceId',c.id,'encounterId',c.encounter_id,'authorStaffId',c.staff_id,'kind',c.kind,
        'occurredAt',hospitalflow_ambulance.utc_text(c.occurred_at),'recordedAt',hospitalflow_ambulance.utc_text(c.recorded_at),
        'supersedesId',c.supersedes_id,'retracted',c.retracted,'effective',NOT c.retracted AND NOT EXISTS (
            SELECT 1 FROM hospitalflow_ambulance.care_records newer WHERE newer.supersedes_id=c.id)),
        hospitalflow_ambulance.utc_text(c.recorded_at),c.id
    FROM hospitalflow_ambulance.care_records c
    WHERE c.hospital_id=h AND c.mission_id=mission_key
        AND (before_at IS NULL OR (c.recorded_at,c.id)<(before_at,before_id))
    ORDER BY c.recorded_at DESC,c.id DESC LIMIT LEAST(GREATEST(take,1),101);
END;
$$;

-- Handover revisions belong to the acknowledged offer for the effective destination.
CREATE FUNCTION hospitalflow_ambulance.transport_receiving_offer(h uuid, mission_key uuid)
RETURNS hospitalflow_emergency.incoming_cases LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT i FROM hospitalflow_ambulance.current_destination(h,mission_key) d
    JOIN hospitalflow_emergency.incoming_cases i ON i.sender_hospital_id=h AND i.mission_id=mission_key
        AND i.destination_id=d.id AND i.hospital_id=d.receiving_hospital_id
    WHERE i.status='ACKNOWLEDGED' AND hospitalflow_ambulance.destination_active(d);
$$;

CREATE FUNCTION hospitalflow_ambulance.read_transport_handover(h uuid, mission_key uuid)
RETURNS TABLE(data jsonb) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    ho hospitalflow_ambulance.handovers;
    i hospitalflow_emergency.incoming_cases;
    v hospitalflow_emergency.handover_versions;
    transfer_at timestamptz;
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(hospitalflow_ambulance.mission_crew(h,mission_key,'ambulance.clinical.read'));
    SELECT * INTO ho FROM hospitalflow_ambulance.handovers WHERE hospital_id=h AND mission_id=mission_key;
    i := hospitalflow_ambulance.transport_receiving_offer(h,mission_key);
    v := hospitalflow_emergency.latest_handover(i.id);
    SELECT x.transferred_at INTO transfer_at FROM hospitalflow_emergency.responsibility_transfers x
        WHERE x.sender_hospital_id=h AND x.mission_id=mission_key AND x.destination_id=ho.destination_id AND x.handover_id=ho.id;
    RETURN QUERY SELECT jsonb_build_object('missionId',mission_key,'handover',CASE WHEN ho.id IS NOT NULL THEN
        jsonb_build_object('handoverId',ho.id,'destinationSelectionId',ho.destination_id,
            'preparedAt',hospitalflow_ambulance.utc_text(ho.prepared_at),'submittedAt',hospitalflow_ambulance.utc_text(ho.submitted_at),
            'transferredAt',hospitalflow_ambulance.utc_text(transfer_at),
            'clarificationRequired',EXISTS (SELECT 1 FROM hospitalflow_emergency.handover_reviews r
                WHERE r.handover_version_id=v.id AND r.action='CLARIFICATION_REQUIRED'),
            'receivingRevision',CASE WHEN v.id IS NOT NULL THEN
                jsonb_build_object('handoverVersion',v.version,'incomingVersion',i.version) END) END);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.read_transport_handover_revisions(h uuid, mission_key uuid,
    before_at timestamptz, before_id uuid, take integer)
RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases;
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(hospitalflow_ambulance.mission_crew(h,mission_key,'ambulance.clinical.read'));
    i := hospitalflow_ambulance.transport_receiving_offer(h,mission_key);
    PERFORM hospitalflow_ambulance.require_scope(i.id IS NOT NULL);
    RETURN QUERY SELECT jsonb_build_object('handoverVersion',v.version,'answer',v.answer,
        'recordedAt',hospitalflow_ambulance.utc_text(v.recorded_at)),hospitalflow_ambulance.utc_text(v.recorded_at),v.id
    FROM hospitalflow_emergency.handover_versions v
    WHERE v.incoming_id=i.id AND v.sender_hospital_id=h AND v.mission_id=mission_key AND v.destination_id=i.destination_id
        AND (before_at IS NULL OR (v.recorded_at,v.id)<(before_at,before_id))
    ORDER BY v.recorded_at DESC,v.id DESC LIMIT LEAST(GREATEST(take,1),101);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.clarify_transport_handover(h uuid, mission_key uuid, handover_version integer,
    answer_value hospitalflow_emergency.clarification_answer, expected integer, retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases;
BEGIN
    PERFORM hospitalflow_ambulance.require_scope(hospitalflow_ambulance.mission_crew(h,mission_key,'ambulance.handover.submit',true));
    i := hospitalflow_ambulance.transport_receiving_offer(h,mission_key);
    PERFORM hospitalflow_ambulance.require_scope(i.id IS NOT NULL);
    -- Emergency resolves the two hospital gates and rechecks the destination and grant before replay or mutation.
    RETURN hospitalflow_emergency.clarify_handover(h,i.id,handover_version,answer_value,expected,retry_key);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.read_transport_recovery(h uuid, shift_key uuid)
RETURNS TABLE(data jsonb) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    s hospitalflow_ambulance.shifts;
    v hospitalflow_ambulance.vehicles;
    a hospitalflow_ambulance.mission_assignments;
    inspection hospitalflow_ambulance.inspections;
BEGIN
    SELECT * INTO s FROM hospitalflow_ambulance.shifts WHERE hospital_id=h AND id=shift_key AND closed_at IS NULL;
    PERFORM hospitalflow_ambulance.require_scope(s.id IS NOT NULL AND
        hospitalflow_ambulance.crew_has_actor(h,s.crew_id,'ambulance.equipment.inspect'));
    SELECT * INTO STRICT v FROM hospitalflow_ambulance.vehicles WHERE hospital_id=h AND id=s.vehicle_id;
    SELECT * INTO a FROM hospitalflow_ambulance.mission_assignments
    WHERE hospital_id=h AND shift_id=s.id AND vehicle_id=v.id AND disposition IN ('COMPLETED','NO_TRANSPORT')
        ORDER BY ended_at DESC,id DESC LIMIT 1;
    IF a.id IS NOT NULL THEN
        SELECT * INTO inspection FROM hospitalflow_ambulance.inspections i
            WHERE i.hospital_id=h AND i.shift_id=s.id AND i.vehicle_id=v.id
                AND i.vehicle_version>v.inspection_after_version AND i.recorded_at>=a.ended_at
            ORDER BY i.vehicle_version DESC LIMIT 1;
    END IF;
    RETURN QUERY SELECT jsonb_build_object('shiftId',s.id,'vehicleId',v.id,'version',v.version,
        'recoveryRequired',v.availability='RECOVERY_REQUIRED',
        'readyForConfirmation',v.availability='RECOVERY_REQUIRED' AND hospitalflow_ambulance.ready(v,s),
        'previousRecovery',CASE WHEN a.id IS NOT NULL THEN jsonb_build_object(
            'missionId',a.mission_id,'disposition',a.disposition,'releasedAt',hospitalflow_ambulance.utc_text(a.ended_at)) END,
        'inspection',CASE WHEN inspection.id IS NOT NULL THEN jsonb_build_object(
            'inspectionId',inspection.id,'cleaned',inspection.cleaned,'restocked',inspection.restocked,
            'recordedAt',hospitalflow_ambulance.utc_text(inspection.recorded_at)) END);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.lock_transport_recovery(h uuid, shift_key uuid, permission_code text, lead_only boolean)
RETURNS hospitalflow_ambulance.vehicles LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    s hospitalflow_ambulance.shifts;
    v hospitalflow_ambulance.vehicles;
    actor uuid;
BEGIN
    PERFORM hospitalflow_ambulance.management_lock_operations(h,permission_code);
    actor := hospitalflow_care.current_staff(h);
    PERFORM hospitalflow_ambulance.require_scope(actor IS NOT NULL);
    PERFORM hospitalflow_care.lock_active_staff(h,actor);
    SELECT * INTO s FROM hospitalflow_ambulance.shifts WHERE hospital_id=h AND id=shift_key AND closed_at IS NULL;
    PERFORM hospitalflow_ambulance.require_scope(s.id IS NOT NULL
        AND hospitalflow_ambulance.crew_has_actor(h,s.crew_id,permission_code,lead_only));
    SELECT * INTO STRICT v FROM hospitalflow_ambulance.vehicles WHERE hospital_id=h AND id=s.vehicle_id FOR UPDATE;
    RETURN v;
END;
$$;

-- Separate recovery operation names in the existing Workflow idempotency registry
-- preserve replay after the vehicle returns to service. The inner calls remain native.
CREATE FUNCTION hospitalflow_ambulance.inspect_transport_recovery(h uuid, shift_key uuid, cleaned boolean,
    restocked boolean, checks jsonb, expected integer, retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v hospitalflow_ambulance.vehicles := hospitalflow_ambulance.lock_transport_recovery(h,shift_key,'ambulance.equipment.inspect',false);
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'amb_recovery_inspection',retry_key,jsonb_build_array(shift_key,cleaned,restocked,checks,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_ambulance.require_state(v.availability='RECOVERY_REQUIRED','Vehicle is outside post-mission recovery.');
    result := hospitalflow_ambulance.record_inspection(h,shift_key,cleaned,restocked,checks,expected,gen_random_uuid());
    RETURN hospitalflow_workflow.retain_result(h,'amb_recovery_inspection',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_ambulance.confirm_transport_recovery(h uuid, shift_key uuid, expected integer, retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v hospitalflow_ambulance.vehicles := hospitalflow_ambulance.lock_transport_recovery(h,shift_key,'ambulance.readiness.confirm',true);
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'amb_recovery_confirm',retry_key,jsonb_build_array(shift_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_ambulance.require_state(v.availability='RECOVERY_REQUIRED','Vehicle is outside post-mission recovery.');
    result := hospitalflow_ambulance.confirm_readiness(h,shift_key,expected,gen_random_uuid());
    RETURN hospitalflow_workflow.retain_result(h,'amb_recovery_confirm',retry_key,result);
END;
$$;

REVOKE ALL ON FUNCTION
    hospitalflow_ambulance.active_transport_location(uuid,uuid),
    hospitalflow_ambulance.can_read_transport_summary(uuid,uuid),
    hospitalflow_ambulance.transport_receiving_offer(uuid,uuid),
    hospitalflow_ambulance.lock_transport_recovery(uuid,uuid,text,boolean),
    hospitalflow_ambulance.read_transport_position(uuid,uuid),
    hospitalflow_ambulance.read_transport_trajectory(uuid,uuid,timestamptz,timestamptz,timestamptz,uuid,integer),
    hospitalflow_ambulance.read_transport_scene(uuid,uuid),
    hospitalflow_ambulance.read_transport_summary(uuid,uuid),
    hospitalflow_ambulance.read_transport_events(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_ambulance.read_transport_evidence(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_ambulance.read_transport_handover(uuid,uuid),
    hospitalflow_ambulance.read_transport_handover_revisions(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_ambulance.clarify_transport_handover(uuid,uuid,integer,hospitalflow_emergency.clarification_answer,integer,uuid),
    hospitalflow_ambulance.read_transport_recovery(uuid,uuid),
    hospitalflow_ambulance.inspect_transport_recovery(uuid,uuid,boolean,boolean,jsonb,integer,uuid),
    hospitalflow_ambulance.confirm_transport_recovery(uuid,uuid,integer,uuid)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
    hospitalflow_ambulance.read_transport_position(uuid,uuid),
    hospitalflow_ambulance.read_transport_trajectory(uuid,uuid,timestamptz,timestamptz,timestamptz,uuid,integer),
    hospitalflow_ambulance.read_transport_scene(uuid,uuid),
    hospitalflow_ambulance.read_transport_summary(uuid,uuid),
    hospitalflow_ambulance.read_transport_events(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_ambulance.read_transport_evidence(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_ambulance.read_transport_handover(uuid,uuid),
    hospitalflow_ambulance.read_transport_handover_revisions(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_ambulance.clarify_transport_handover(uuid,uuid,integer,hospitalflow_emergency.clarification_answer,integer,uuid),
    hospitalflow_ambulance.read_transport_recovery(uuid,uuid),
    hospitalflow_ambulance.inspect_transport_recovery(uuid,uuid,boolean,boolean,jsonb,integer,uuid),
    hospitalflow_ambulance.confirm_transport_recovery(uuid,uuid,integer,uuid)
TO hospitalflow_runtime;

COMMIT;
