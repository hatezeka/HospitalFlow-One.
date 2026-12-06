-- Restricted, bounded projections for the existing Transport lifecycle.
-- The authoritative command functions and their grants remain unchanged.

-- A return pickup is authorized by the parent leg's attributed receipt. The
-- receiver may read the pending return plan needed to perform that pickup.
CREATE FUNCTION hospitalflow_transport.transport_can_read(
    d hospitalflow_transport.requests,p hospitalflow_transport.plans,permission_code text
) RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_transport.can_view(d,p,permission_code) OR (
        permission_code='transport.request.read' AND d.phase='REQUESTED' AND d.return_of_id IS NOT NULL
        AND EXISTS (
            SELECT 1 FROM hospitalflow_transport.steps s
            WHERE (s.hospital_id,s.request_id)=(d.hospital_id,d.return_of_id)
              AND s.phase='HANDED_OVER' AND s.staff_id=hospitalflow_care.current_staff(d.hospital_id)
              AND hospitalflow_appointments.in_department(d.hospital_id,s.staff_id,p.pickup_department_id)
              AND EXISTS (SELECT 1 FROM unnest(ARRAY['NURSE','HEAD_NURSE','DOCTOR']) AS roles(code)
                  WHERE hospitalflow_coordination.has_staff_permission(d.hospital_id,s.staff_id,roles.code,permission_code)
                    AND hospitalflow_coordination.has_staff_permission(d.hospital_id,s.staff_id,roles.code,'transport.patient.pickup'))
        )
    );
$$;

CREATE FUNCTION hospitalflow_transport.transport_read_scope(h uuid,request_key uuid,permission_code text)
RETURNS hospitalflow_transport.requests LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_transport.requests%ROWTYPE;
BEGIN
    SELECT r.* INTO d FROM hospitalflow_transport.requests r
    JOIN hospitalflow_transport.plans p
      ON (p.hospital_id,p.request_id,p.revision)=(r.hospital_id,r.request_id,r.plan_revision)
    WHERE r.hospital_id=h AND r.request_id=request_key
      AND hospitalflow_transport.transport_can_read(r,p,permission_code);
    PERFORM hospitalflow_transport.authorize(d.request_id IS NOT NULL);
    RETURN d;
END;
$$;

CREATE FUNCTION hospitalflow_transport.transport_require_page(after_at timestamptz,after_id uuid,take integer)
RETURNS void LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_transport.require_state(take BETWEEN 1 AND 101
        AND (after_at IS NULL)=(after_id IS NULL)
        AND (after_at IS NULL OR isfinite(after_at)), 'Invalid transport page.');
$$;

CREATE FUNCTION hospitalflow_transport.transport_request_projection(
    d hospitalflow_transport.requests,p hospitalflow_transport.plans
) RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object(
        'requestId',d.request_id,'createdAt',hospitalflow_ambulance.utc_text(d.created_at),
        'version',d.version,'planId',p.id,'planRevision',p.revision,'phase',d.phase,
        'kind',d.kind,'purpose',d.purpose,'requestedAt',hospitalflow_ambulance.utc_text(p.requested_at),
        'priority',r.priority,'taskStatus',t.status,'workerStaffId',d.worker_staff_id,
        'assignmentId',a.id,'assignmentStatus',a.status,'modeId',m.id,'mode',m.code,
        'equipmentKind',m.equipment_kind,'pickupRoomId',p.pickup_room_id,
        'destinationRoomId',p.destination_room_id,'destinationBedId',p.destination_bed_id,
        'returnOf',d.return_of_id,'awaitingReturn',
            d.kind='TEMPORARY' AND d.return_of_id IS NULL AND d.phase='COMPLETED' AND j.released_at IS NULL,
        'custodyActive',j.taken_at IS NOT NULL AND j.released_at IS NULL,
        'originalLocationId',j.allocated_location_id,'appliedLocationId',d.applied_location_id,
        'handoverSubmissionId',s.id,'receivingStaffId',s.recipient_staff_id,
        'patientReference',CASE WHEN a.status='ACCEPTED'
            AND a.staff_id=hospitalflow_care.current_staff(d.hospital_id)
            AND hospitalflow_transport.eligible_worker(d.hospital_id,a.staff_id,p.pickup_department_id)
            THEN pat.record_code END,
        'openEscalations',(SELECT count(*) FROM hospitalflow_workflow.task_escalations e
            WHERE e.hospital_id=d.hospital_id AND e.task_id=d.task_id AND e.resolved_at IS NULL))
    FROM hospitalflow_workflow.service_requests r
    JOIN hospitalflow_workflow.tasks t ON (t.hospital_id,t.id)=(r.hospital_id,d.task_id)
    JOIN hospitalflow_transport.modes m ON (m.hospital_id,m.id)=(r.hospital_id,d.mode_id)
    JOIN hospitalflow_transport.journeys j ON (j.hospital_id,j.id)=(r.hospital_id,d.journey_id)
    JOIN hospitalflow_care.patients pat ON (pat.hospital_id,pat.id)=(r.hospital_id,d.patient_id)
    LEFT JOIN hospitalflow_workflow.task_assignments a
      ON (a.hospital_id,a.task_id)=(r.hospital_id,d.task_id) AND a.ended_at IS NULL
    LEFT JOIN hospitalflow_transport.steps s
      ON (s.hospital_id,s.request_id)=(r.hospital_id,d.request_id) AND s.phase='HANDOVER_PENDING'
    WHERE (r.hospital_id,r.id)=(d.hospital_id,d.request_id);
$$;

CREATE FUNCTION hospitalflow_transport.list_transport_requests(
    h uuid,assigned_only boolean,after_at timestamptz,after_id uuid,take integer
) RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_care.current_staff(h);
BEGIN
    PERFORM hospitalflow_transport.authorize(actor IS NOT NULL
        AND hospitalflow_iam.has_hospital_permission(h,'transport.request.read'));
    PERFORM hospitalflow_transport.transport_require_page(after_at,after_id,take);
    PERFORM hospitalflow_transport.require_state(assigned_only IS NOT NULL,'Invalid transport request view.');

    RETURN QUERY SELECT hospitalflow_transport.transport_request_projection(d,p),
        hospitalflow_ambulance.utc_text(d.created_at),d.request_id
    FROM hospitalflow_transport.requests d
    JOIN hospitalflow_transport.plans p
      ON (p.hospital_id,p.request_id,p.revision)=(d.hospital_id,d.request_id,d.plan_revision)
    WHERE d.hospital_id=h
      AND (after_at IS NULL OR (d.created_at,d.request_id)<(after_at,after_id))
      AND hospitalflow_transport.transport_can_read(d,p,'transport.request.read')
      AND (NOT assigned_only OR (d.worker_staff_id=actor
          AND hospitalflow_transport.eligible_worker(h,actor,p.pickup_department_id) AND EXISTS (
          SELECT 1 FROM hospitalflow_workflow.task_assignments a
          WHERE a.hospital_id=h AND a.task_id=d.task_id AND a.staff_id=actor AND a.ended_at IS NULL)))
    ORDER BY d.created_at DESC,d.request_id DESC LIMIT take;
END;
$$;

CREATE FUNCTION hospitalflow_transport.read_transport_request(h uuid,request_key uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_transport.requests := hospitalflow_transport.transport_read_scope(h,request_key,'transport.request.read');
BEGIN
    RETURN hospitalflow_transport.transport_request_projection(d,hospitalflow_transport.plan(d));
END;
$$;

CREATE FUNCTION hospitalflow_transport.read_transport_destination(h uuid,request_key uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_transport.requests := hospitalflow_transport.transport_read_scope(h,request_key,'transport.request.read');
    p hospitalflow_transport.plans := hospitalflow_transport.plan(d);
    placement hospitalflow_org.room_assignments;
    topology_current boolean;
BEGIN
    BEGIN
        placement := hospitalflow_transport.location(h,p.destination_room_id,p.destination_bed_id);
        topology_current := placement.department_id=p.destination_department_id
            AND placement.ward_id IS NOT DISTINCT FROM p.destination_ward_id;
    EXCEPTION WHEN check_violation THEN
        topology_current := false;
    END;

    RETURN jsonb_build_object(
        'planId',p.id,'planRevision',p.revision,'roomId',p.destination_room_id,'bedId',p.destination_bed_id,
        'topologyCurrent',topology_current,
        'bedOccupied',EXISTS (SELECT 1 FROM hospitalflow_care.encounter_locations l
            WHERE l.hospital_id=h AND l.bed_id=p.destination_bed_id AND l.ended_at IS NULL AND l.encounter_id<>d.encounter_id),
        'emergencyReserved',EXISTS (SELECT 1 FROM hospitalflow_emergency.room_reservations x
            WHERE x.hospital_id=h AND x.room_id=p.destination_room_id AND x.released_at IS NULL),
        'hygienePolicyVersion',(SELECT pol.version FROM hospitalflow_transport.destination_policies pol
            WHERE pol.hospital_id=h AND pol.room_id=p.destination_room_id),
        'lastEvaluation',(SELECT jsonb_build_object('checkId',c.id,'policyVersion',c.policy_version,
                'satisfied',c.satisfied,'checkedAt',hospitalflow_ambulance.utc_text(c.checked_at))
            FROM hospitalflow_transport.prerequisite_checks c
            WHERE c.hospital_id=h AND c.request_id=request_key AND c.plan_revision=p.revision
            ORDER BY c.checked_at DESC,c.id DESC LIMIT 1));
END;
$$;

CREATE FUNCTION hospitalflow_transport.list_transport_workers(
    h uuid,request_key uuid,after_at timestamptz,after_id uuid,take integer
) RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_transport.requests := hospitalflow_transport.transport_read_scope(h,request_key,'transport.task.assign');
    p hospitalflow_transport.plans := hospitalflow_transport.plan(d);
BEGIN
    PERFORM hospitalflow_transport.coordinator(p,'transport.task.assign');
    PERFORM hospitalflow_transport.transport_require_page(after_at,after_id,take);
    RETURN QUERY SELECT jsonb_build_object('staffId',s.id,'staffCode',s.staff_code,
        'assigned',EXISTS (SELECT 1 FROM hospitalflow_transport.requests r
            WHERE r.hospital_id=h AND r.worker_staff_id=s.id AND r.phase NOT IN ('COMPLETED','CANCELLED'))),
        hospitalflow_ambulance.utc_text(s.created_at),s.id
    FROM hospitalflow_care.staff s
    WHERE s.hospital_id=h AND (after_at IS NULL OR (s.created_at,s.id)<(after_at,after_id))
      AND hospitalflow_transport.eligible_worker(h,s.id,p.pickup_department_id)
    ORDER BY s.created_at DESC,s.id DESC LIMIT take;
END;
$$;

CREATE FUNCTION hospitalflow_transport.list_transport_equipment(
    h uuid,after_at timestamptz,after_id uuid,take integer
) RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_cleaning.staff_actor(h,NULL,ARRAY['HOSPITAL_ADMIN','TRANSPORT_COORDINATOR'],'transport.equipment.read');
    PERFORM hospitalflow_transport.transport_require_page(after_at,after_id,take);
    RETURN QUERY SELECT jsonb_build_object('equipmentId',e.id,'reference',e.reference,'kind',e.kind,
        'operationallyAvailable',hospitalflow_equipment.eligible(a),
        'reserved',hospitalflow_equipment.outstanding_reservation(h,a.id),'version',e.version),
        hospitalflow_ambulance.utc_text(e.created_at),e.id
    FROM hospitalflow_transport.equipment_refs e
    JOIN hospitalflow_equipment.assets a ON (a.hospital_id,a.id)=(e.hospital_id,e.id)
    WHERE e.hospital_id=h AND (after_at IS NULL OR (e.created_at,e.id)<(after_at,after_id))
    ORDER BY e.created_at DESC,e.id DESC LIMIT take;
END;
$$;

CREATE FUNCTION hospitalflow_transport.list_transport_events(
    h uuid,request_key uuid,after_at timestamptz,after_id uuid,take integer
) RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_transport.transport_read_scope(h,request_key,'transport.history.read');
    PERFORM hospitalflow_transport.transport_require_page(after_at,after_id,take);
    RETURN QUERY SELECT jsonb_build_object('eventId',e.id,'resourceId',e.resource_id,
        'eventType',e.event_type,'occurredAt',hospitalflow_ambulance.utc_text(e.created_at)),
        hospitalflow_ambulance.utc_text(e.created_at),e.id
    FROM hospitalflow_workflow.workflow_events e
    WHERE e.hospital_id=h AND e.request_id=request_key AND e.event_type LIKE 'transport.%'
      AND (after_at IS NULL OR (e.created_at,e.id)<(after_at,after_id))
    ORDER BY e.created_at DESC,e.id DESC LIMIT take;
END;
$$;

CREATE FUNCTION hospitalflow_transport.list_transport_plans(
    h uuid,request_key uuid,after_at timestamptz,after_id uuid,take integer
) RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_transport.requests := hospitalflow_transport.transport_read_scope(h,request_key,'transport.history.read');
BEGIN
    PERFORM hospitalflow_transport.transport_require_page(after_at,after_id,take);
    RETURN QUERY SELECT jsonb_build_object('planId',p.id,'revision',p.revision,'effective',p.revision=d.plan_revision,
        'pickupRoomId',p.pickup_room_id,'destinationRoomId',p.destination_room_id,'destinationBedId',p.destination_bed_id,
        'requestedAt',hospitalflow_ambulance.utc_text(p.requested_at),'createdAt',hospitalflow_ambulance.utc_text(p.created_at)),
        hospitalflow_ambulance.utc_text(p.created_at),p.id
    FROM hospitalflow_transport.plans p
    WHERE p.hospital_id=h AND p.request_id=request_key AND (after_at IS NULL OR (p.created_at,p.id)<(after_at,after_id))
    ORDER BY p.created_at DESC,p.id DESC LIMIT take;
END;
$$;

CREATE FUNCTION hospitalflow_transport.list_transport_assignments(
    h uuid,request_key uuid,after_at timestamptz,after_id uuid,take integer
) RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_transport.requests := hospitalflow_transport.transport_read_scope(h,request_key,'transport.history.read');
BEGIN
    PERFORM hospitalflow_transport.transport_require_page(after_at,after_id,take);
    RETURN QUERY SELECT jsonb_build_object('assignmentId',a.id,'staffId',a.staff_id,'status',a.status,
        'createdAt',hospitalflow_ambulance.utc_text(a.created_at),'endedAt',hospitalflow_ambulance.utc_text(a.ended_at)),
        hospitalflow_ambulance.utc_text(a.created_at),a.id
    FROM hospitalflow_workflow.task_assignments a
    WHERE a.hospital_id=h AND a.task_id=d.task_id AND (after_at IS NULL OR (a.created_at,a.id)<(after_at,after_id))
    ORDER BY a.created_at DESC,a.id DESC LIMIT take;
END;
$$;

REVOKE ALL ON FUNCTION
    hospitalflow_transport.transport_can_read(hospitalflow_transport.requests,hospitalflow_transport.plans,text),
    hospitalflow_transport.transport_read_scope(uuid,uuid,text),
    hospitalflow_transport.transport_require_page(timestamptz,uuid,integer),
    hospitalflow_transport.transport_request_projection(hospitalflow_transport.requests,hospitalflow_transport.plans),
    hospitalflow_transport.list_transport_requests(uuid,boolean,timestamptz,uuid,integer),
    hospitalflow_transport.read_transport_request(uuid,uuid),
    hospitalflow_transport.read_transport_destination(uuid,uuid),
    hospitalflow_transport.list_transport_workers(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_transport.list_transport_equipment(uuid,timestamptz,uuid,integer),
    hospitalflow_transport.list_transport_events(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_transport.list_transport_plans(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_transport.list_transport_assignments(uuid,uuid,timestamptz,uuid,integer)
FROM PUBLIC, hospitalflow_runtime, hospitalflow_identity_sync, hospitalflow_notification_worker, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    hospitalflow_transport.list_transport_requests(uuid,boolean,timestamptz,uuid,integer),
    hospitalflow_transport.read_transport_request(uuid,uuid),
    hospitalflow_transport.read_transport_destination(uuid,uuid),
    hospitalflow_transport.list_transport_workers(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_transport.list_transport_equipment(uuid,timestamptz,uuid,integer),
    hospitalflow_transport.list_transport_events(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_transport.list_transport_plans(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_transport.list_transport_assignments(uuid,uuid,timestamptz,uuid,integer)
TO hospitalflow_runtime;
