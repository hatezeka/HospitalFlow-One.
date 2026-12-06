BEGIN;

-- Take a consistent view of placements, Emergency holds and in-flight Transport.
LOCK TABLE hospitalflow_transport.requests, hospitalflow_care.encounter_locations,
    hospitalflow_emergency.room_reservations IN SHARE ROW EXCLUSIVE MODE;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM hospitalflow_transport.requests d
        JOIN hospitalflow_transport.plans p
          ON (p.hospital_id,p.request_id,p.revision)=(d.hospital_id,d.request_id,d.plan_revision)
        WHERE d.kind='PERMANENT' AND d.applied_location_id IS NULL
          AND d.phase IN ('PICKUP_CONFIRMED','IN_TRANSIT','ARRIVED','HANDOVER_PENDING','HANDED_OVER')
          AND p.destination_bed_id IS NOT NULL
          AND (EXISTS (
              SELECT 1 FROM hospitalflow_care.encounter_locations l
              WHERE l.hospital_id=p.hospital_id AND l.bed_id=p.destination_bed_id AND l.ended_at IS NULL
          ) OR EXISTS (
              SELECT 1 FROM hospitalflow_emergency.room_reservations r
              WHERE r.hospital_id=p.hospital_id AND r.room_id=p.destination_room_id AND r.released_at IS NULL
          ))
    ) THEN
        RAISE EXCEPTION 'Reconcile occupied destinations and Emergency holds for in-flight permanent transport before migration.' USING ERRCODE='23514';
    END IF;
    IF EXISTS (
        SELECT 1 FROM hospitalflow_transport.requests d
        JOIN hospitalflow_transport.plans p
          ON (p.hospital_id,p.request_id,p.revision)=(d.hospital_id,d.request_id,d.plan_revision)
        WHERE d.kind='PERMANENT' AND d.applied_location_id IS NULL
          AND d.phase IN ('PICKUP_CONFIRMED','IN_TRANSIT','ARRIVED','HANDOVER_PENDING','HANDED_OVER')
          AND p.destination_bed_id IS NOT NULL
        GROUP BY p.hospital_id,p.destination_bed_id HAVING count(*)>1
    ) THEN
        RAISE EXCEPTION 'Reconcile competing in-flight permanent transport for the same destination bed before migration.' USING ERRCODE='23514';
    END IF;
END;
$$;

ALTER TABLE hospitalflow_transport.plans ADD CONSTRAINT transport_reservation_plan_bed_key
    UNIQUE (hospital_id,request_id,revision,destination_room_id,destination_bed_id);

CREATE TYPE hospitalflow_transport.destination_reservation_end AS ENUM ('REPLACED','CANCELLED','CONSUMED');

CREATE TABLE hospitalflow_transport.destination_reservations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    request_id uuid NOT NULL,
    plan_revision integer NOT NULL,
    room_id uuid NOT NULL,
    bed_id uuid NOT NULL,
    reserved_by_staff_id uuid,
    reserved_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ended_by_staff_id uuid,
    ended_at timestamptz(3),
    end_reason hospitalflow_transport.destination_reservation_end,
    CONSTRAINT transport_reservation_one_per_plan UNIQUE (hospital_id,request_id,plan_revision),
    CONSTRAINT transport_reservation_plan_bed_fk
        FOREIGN KEY (hospital_id,request_id,plan_revision,room_id,bed_id)
        REFERENCES hospitalflow_transport.plans(hospital_id,request_id,revision,destination_room_id,destination_bed_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT transport_reservation_reserved_staff_fk FOREIGN KEY (hospital_id,reserved_by_staff_id)
        REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT transport_reservation_ended_staff_fk FOREIGN KEY (hospital_id,ended_by_staff_id)
        REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((ended_at IS NULL)=(end_reason IS NULL) AND (ended_at IS NULL)=(ended_by_staff_id IS NULL)),
    CHECK (ended_at IS NULL OR ended_at>=reserved_at)
);

CREATE UNIQUE INDEX transport_reservation_one_active_bed
    ON hospitalflow_transport.destination_reservations(hospital_id,bed_id) WHERE ended_at IS NULL;
CREATE UNIQUE INDEX transport_reservation_one_active_request
    ON hospitalflow_transport.destination_reservations(hospital_id,request_id) WHERE ended_at IS NULL;
CREATE INDEX transport_reservation_active_room
    ON hospitalflow_transport.destination_reservations(hospital_id,room_id) WHERE ended_at IS NULL;

-- A write fence is shared by Transport, Care and Emergency. It records no ownership
-- or occupancy. A write also invalidates an older REPEATABLE READ snapshot.
CREATE TABLE hospitalflow_transport.destination_room_fences (
    hospital_id uuid NOT NULL,
    room_id uuid NOT NULL,
    PRIMARY KEY (hospital_id,room_id),
    CONSTRAINT transport_destination_fence_room_fk FOREIGN KEY (hospital_id,room_id)
        REFERENCES hospitalflow_org.rooms(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

ALTER TABLE hospitalflow_transport.destination_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE hospitalflow_transport.destination_room_fences ENABLE ROW LEVEL SECURITY;
CREATE POLICY transport_runtime_deny ON hospitalflow_transport.destination_reservations
    AS RESTRICTIVE TO hospitalflow_runtime USING (false) WITH CHECK (false);
CREATE POLICY transport_runtime_deny ON hospitalflow_transport.destination_room_fences
    AS RESTRICTIVE TO hospitalflow_runtime USING (false) WITH CHECK (false);
REVOKE ALL ON hospitalflow_transport.destination_reservations,hospitalflow_transport.destination_room_fences
    FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,hospitalflow_notification_worker,anon,authenticated;

-- Legacy custody already recorded by P14.01 is retained. A NULL reserving staff id
-- attributes this backfill to migration rather than to the historical pickup actor.
INSERT INTO hospitalflow_transport.destination_reservations(hospital_id,request_id,plan_revision,room_id,bed_id)
SELECT d.hospital_id,d.request_id,p.revision,p.destination_room_id,p.destination_bed_id
FROM hospitalflow_transport.requests d
JOIN hospitalflow_transport.plans p
  ON (p.hospital_id,p.request_id,p.revision)=(d.hospital_id,d.request_id,d.plan_revision)
WHERE d.kind='PERMANENT' AND d.applied_location_id IS NULL
  AND d.phase IN ('PICKUP_CONFIRMED','IN_TRANSIT','ARRIVED','HANDOVER_PENDING','HANDED_OVER')
  AND p.destination_bed_id IS NOT NULL;

CREATE FUNCTION hospitalflow_transport.fence_destination_room(h uuid,room_key uuid)
RETURNS void LANGUAGE sql SET search_path = pg_catalog, pg_temp AS $$
    INSERT INTO hospitalflow_transport.destination_room_fences(hospital_id,room_id)
    VALUES(h,room_key)
    ON CONFLICT (hospital_id,room_id) DO UPDATE SET room_id=EXCLUDED.room_id;
$$;

CREATE FUNCTION hospitalflow_transport.guard_care_destination_reservation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF TG_OP='UPDATE' AND OLD.ended_at IS NULL AND (
        NEW.ended_at IS NOT NULL OR (OLD.hospital_id,OLD.encounter_id,OLD.room_id,OLD.bed_id)
          IS DISTINCT FROM (NEW.hospital_id,NEW.encounter_id,NEW.room_id,NEW.bed_id)
    ) AND EXISTS (
        SELECT 1 FROM hospitalflow_transport.destination_reservations r
        JOIN hospitalflow_transport.requests d ON (d.hospital_id,d.request_id)=(r.hospital_id,r.request_id)
        JOIN hospitalflow_transport.journeys j ON (j.hospital_id,j.id)=(d.hospital_id,d.journey_id)
        WHERE r.hospital_id=OLD.hospital_id AND r.ended_at IS NULL AND j.allocated_location_id=OLD.id
    ) THEN
        RAISE EXCEPTION 'An active transport destination reservation protects the original Care placement.' USING ERRCODE='23514';
    END IF;
    IF NEW.ended_at IS NULL AND NEW.bed_id IS NOT NULL AND NEW.room_id IS NOT NULL AND (
        TG_OP='INSERT' OR OLD.ended_at IS NOT NULL OR (OLD.hospital_id,OLD.encounter_id,OLD.room_id,OLD.bed_id)
          IS DISTINCT FROM (NEW.hospital_id,NEW.encounter_id,NEW.room_id,NEW.bed_id)
    ) THEN
        PERFORM hospitalflow_transport.fence_destination_room(NEW.hospital_id,NEW.room_id);
        PERFORM hospitalflow_transport.require_state(NOT EXISTS (
            SELECT 1 FROM hospitalflow_transport.destination_reservations r
            WHERE r.hospital_id=NEW.hospital_id AND r.bed_id=NEW.bed_id AND r.ended_at IS NULL
        ),'The bed has an active transport destination reservation.');
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER transport_destination_care_guard
    BEFORE INSERT OR UPDATE OF ended_at,hospital_id,encounter_id,room_id,bed_id
    ON hospitalflow_care.encounter_locations FOR EACH ROW
    EXECUTE FUNCTION hospitalflow_transport.guard_care_destination_reservation();

CREATE FUNCTION hospitalflow_transport.guard_emergency_destination_reservation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NEW.released_at IS NULL AND (
        TG_OP='INSERT' OR OLD.released_at IS NOT NULL
          OR (OLD.hospital_id,OLD.room_id) IS DISTINCT FROM (NEW.hospital_id,NEW.room_id)
    ) THEN
        PERFORM hospitalflow_transport.fence_destination_room(NEW.hospital_id,NEW.room_id);
        PERFORM hospitalflow_transport.require_state(NOT EXISTS (
            SELECT 1 FROM hospitalflow_transport.destination_reservations r
            WHERE r.hospital_id=NEW.hospital_id AND r.room_id=NEW.room_id AND r.ended_at IS NULL
        ),'The room has an active transport destination reservation.');
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER transport_destination_emergency_guard
    BEFORE INSERT OR UPDATE OF released_at,hospital_id,room_id
    ON hospitalflow_emergency.room_reservations FOR EACH ROW
    EXECUTE FUNCTION hospitalflow_transport.guard_emergency_destination_reservation();

CREATE FUNCTION hospitalflow_transport.lock_destination_bed(h uuid,room_key uuid,bed_key uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM 1 FROM hospitalflow_org.beds b
    WHERE b.hospital_id=h AND b.room_id=room_key AND b.id=bed_key AND b.status='ACTIVE' FOR SHARE;
    PERFORM hospitalflow_transport.require_state(FOUND,'The transport destination bed must be active.');
END;
$$;

CREATE FUNCTION hospitalflow_transport.hold_destination(
    d hospitalflow_transport.requests,p hospitalflow_transport.plans,actor uuid
) RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE hold hospitalflow_transport.destination_reservations%ROWTYPE;
BEGIN
    PERFORM hospitalflow_transport.require_state(
        d.kind='PERMANENT' AND d.phase='REQUESTED' AND p.destination_bed_id IS NOT NULL,
        'A planned permanent bed transfer is required.');
    PERFORM hospitalflow_transport.lock_destination_bed(d.hospital_id,p.destination_room_id,p.destination_bed_id);
    -- Emergency locks the room mapping before it enters the write fence.
    PERFORM hospitalflow_transport.location(d.hospital_id,p.destination_room_id,p.destination_bed_id);
    PERFORM hospitalflow_transport.fence_destination_room(d.hospital_id,p.destination_room_id);
    PERFORM hospitalflow_transport.require_destination(d,p,actor);
    SELECT * INTO hold FROM hospitalflow_transport.destination_reservations r
    WHERE r.hospital_id=d.hospital_id AND r.request_id=d.request_id AND r.ended_at IS NULL;
    IF hold.id IS NOT NULL THEN
        PERFORM hospitalflow_transport.require_state(hold.plan_revision=p.revision,'The reservation must match the effective plan.');
        RETURN hold.id;
    END IF;
    PERFORM hospitalflow_transport.require_state(NOT EXISTS (
        SELECT 1 FROM hospitalflow_transport.destination_reservations r
        WHERE r.hospital_id=d.hospital_id AND r.bed_id=p.destination_bed_id AND r.ended_at IS NULL
    ),'Another transport holds the destination bed.');
    INSERT INTO hospitalflow_transport.destination_reservations(hospital_id,request_id,plan_revision,room_id,bed_id,reserved_by_staff_id)
    VALUES(d.hospital_id,d.request_id,p.revision,p.destination_room_id,p.destination_bed_id,actor) RETURNING * INTO hold;
    -- The same locked encounter protects the original allocation even for older snapshots.
    UPDATE hospitalflow_care.encounters SET updated_at=GREATEST(updated_at,clock_timestamp())
    WHERE hospital_id=d.hospital_id AND id=d.encounter_id;
    PERFORM hospitalflow_transport.event(d.hospital_id,d.request_id,hold.id,'destination.reservation.acquired',
        jsonb_build_object('planId',p.id));
    RETURN hold.id;
END;
$$;

CREATE FUNCTION hospitalflow_transport.require_destination_hold(
    d hospitalflow_transport.requests,p hospitalflow_transport.plans
) RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF d.kind='PERMANENT' AND p.destination_bed_id IS NOT NULL THEN
        PERFORM hospitalflow_transport.lock_destination_bed(d.hospital_id,p.destination_room_id,p.destination_bed_id);
        PERFORM hospitalflow_transport.require_state(EXISTS (
            SELECT 1 FROM hospitalflow_transport.destination_reservations r
            WHERE r.hospital_id=d.hospital_id AND r.request_id=d.request_id AND r.plan_revision=p.revision
              AND r.ended_at IS NULL
        ),'An active reservation for the effective destination plan is required.');
    END IF;
END;
$$;

CREATE FUNCTION hospitalflow_transport.end_destination_hold(
    d hospitalflow_transport.requests,actor uuid,reason hospitalflow_transport.destination_reservation_end
) RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE result uuid;
BEGIN
    UPDATE hospitalflow_transport.destination_reservations r
    SET ended_at=GREATEST(clock_timestamp(),r.reserved_at),ended_by_staff_id=actor,end_reason=reason
    WHERE r.hospital_id=d.hospital_id AND r.request_id=d.request_id AND r.plan_revision=d.plan_revision AND r.ended_at IS NULL
    RETURNING r.id INTO result;
    IF result IS NOT NULL THEN
        PERFORM hospitalflow_transport.event(d.hospital_id,d.request_id,result,'destination.reservation.'||lower(reason::text));
    END IF;
    RETURN result;
END;
$$;

CREATE FUNCTION hospitalflow_transport.reserve_destination(
    h uuid,request_key uuid,plan_key uuid,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_transport.requests := hospitalflow_transport.lock_request(h,request_key);
    p hospitalflow_transport.plans := hospitalflow_transport.plan(d);
    j hospitalflow_transport.journeys := hospitalflow_transport.journey(d);
    actor uuid := hospitalflow_transport.coordinator(p,'transport.request.reschedule');
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'transport_destination_reserve',retry_key,jsonb_build_array(request_key,plan_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_transport.require_version(d.version,expected);
    PERFORM hospitalflow_transport.require_state(p.id=plan_key,'A reservation requires the effective plan.');
    PERFORM hospitalflow_transport.require_active(h,d.encounter_id,d.patient_id);
    PERFORM hospitalflow_transport.allocation(h,d.encounter_id,j.allocated_location_id);
    result := hospitalflow_transport.hold_destination(d,p,actor);
    UPDATE hospitalflow_transport.requests SET version=version+1 WHERE request_id=d.request_id;
    RETURN hospitalflow_workflow.retain_result(h,'transport_destination_reserve',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_transport.read_destination_reservation(h uuid,request_key uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_transport.requests := hospitalflow_transport.transport_read_scope(h,request_key,'transport.request.read');
    p hospitalflow_transport.plans := hospitalflow_transport.plan(d);
BEGIN
    RETURN jsonb_build_object('reservation',(
        SELECT jsonb_build_object('reservationId',r.id,'planId',p.id,'planRevision',r.plan_revision,
            'roomId',r.room_id,'bedId',r.bed_id,'reservedAt',hospitalflow_ambulance.utc_text(r.reserved_at),
            'endedAt',hospitalflow_ambulance.utc_text(r.ended_at),'endReason',r.end_reason,'legacy',r.reserved_by_staff_id IS NULL)
        FROM hospitalflow_transport.destination_reservations r
        WHERE r.hospital_id=h AND r.request_id=request_key AND r.plan_revision=p.revision
    ));
END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_transport.reschedule(
    h uuid,request_key uuid,destination_room uuid,destination_bed uuid,new_time timestamptz,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_transport.requests := hospitalflow_transport.lock_request(h,request_key);
    p hospitalflow_transport.plans := hospitalflow_transport.plan(d);
    actor uuid := hospitalflow_transport.coordinator(p,'transport.request.reschedule');
    j hospitalflow_transport.journeys := hospitalflow_transport.journey(d);
    l hospitalflow_care.encounter_locations;
    pickup hospitalflow_org.room_assignments;
    destination hospitalflow_org.room_assignments;
    revision_key uuid;
    replacement hospitalflow_transport.plans;
    result uuid;
BEGIN
    PERFORM hospitalflow_transport.require_state(new_time IS NULL OR isfinite(new_time),'Requested time must be finite.');
    result := hospitalflow_workflow.claim(h,'transport_reschedule',retry_key,
        jsonb_build_array(request_key,destination_room,destination_bed,hospitalflow_ambulance.utc_text(new_time),expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_transport.require_version(d.version,expected);
    PERFORM hospitalflow_transport.require_state(d.phase='REQUESTED' AND (new_time IS NULL OR new_time>=statement_timestamp())
        AND (d.return_of_id IS NULL OR destination_room=p.destination_room_id AND destination_bed IS NOT DISTINCT FROM p.destination_bed_id)
        AND (d.kind='PERMANENT' OR destination_bed IS NULL OR d.return_of_id IS NOT NULL),
        'Rescheduling is limited to planned work and the original return destination.');
    PERFORM hospitalflow_transport.require_active(h,d.encounter_id,d.patient_id);
    l := hospitalflow_transport.allocation(h,d.encounter_id,j.allocated_location_id);
    PERFORM hospitalflow_transport.require_state(d.kind<>'PERMANENT' OR l.bed_id IS NULL OR destination_bed IS NOT NULL,
        'A permanent bed transfer needs a destination bed.');
    IF EXISTS (SELECT 1 FROM hospitalflow_transport.destination_reservations r
        WHERE r.hospital_id=h AND r.request_id=d.request_id AND r.ended_at IS NULL) THEN
        PERFORM hospitalflow_transport.lock_destination_bed(h,destination_room,destination_bed);
    END IF;
    pickup := hospitalflow_transport.location(h,p.pickup_room_id);
    destination := hospitalflow_transport.location(h,destination_room,destination_bed);
    PERFORM hospitalflow_transport.require_state(pickup.department_id=p.pickup_department_id AND pickup.ward_id IS NOT DISTINCT FROM p.pickup_ward_id,
        'Pickup topology changed.');
    revision_key := hospitalflow_transport.write_plan(d,pickup,destination,destination_bed,new_time,actor,d.plan_revision+1);
IF hospitalflow_transport.end_destination_hold(d,actor,'REPLACED') IS NOT NULL THEN
        SELECT * INTO STRICT replacement FROM hospitalflow_transport.plans WHERE id=revision_key;
        PERFORM hospitalflow_transport.hold_destination(d,replacement,actor);
    END IF;
    UPDATE hospitalflow_transport.requests SET plan_revision=plan_revision+1,version=version+1 WHERE request_id=d.request_id;
    PERFORM hospitalflow_transport.event(h,d.request_id,revision_key,'request.rescheduled',jsonb_build_object('revision',d.plan_revision+1));
    RETURN hospitalflow_workflow.retain_result(h,'transport_reschedule',retry_key,d.request_id);
END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_transport.confirm_pickup(h uuid,request_key uuid,plan_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_transport.requests := hospitalflow_transport.lock_request(h,request_key);
    p hospitalflow_transport.plans := hospitalflow_transport.plan(d);
    j hospitalflow_transport.journeys := hospitalflow_transport.journey(d);
    actor uuid := hospitalflow_transport.clinician(h,p.pickup_department_id,d.encounter_id,'transport.patient.pickup',
        CASE WHEN d.return_of_id IS NULL THEN 'encounter.read.assigned' END);
    t hospitalflow_workflow.tasks := hospitalflow_transport.task(d);
    l hospitalflow_care.encounter_locations;
    map hospitalflow_org.room_assignments;
    result uuid;
BEGIN
    IF d.return_of_id IS NOT NULL THEN
        PERFORM hospitalflow_transport.authorize(EXISTS (
            SELECT 1 FROM hospitalflow_transport.steps s WHERE s.hospital_id=h AND s.request_id=d.return_of_id
                AND s.phase='HANDED_OVER' AND s.staff_id=actor
        ));
    END IF;
    result := hospitalflow_workflow.claim(h,'transport_pickup',retry_key,jsonb_build_array(request_key,plan_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_transport.require_version(d.version,expected);
    PERFORM hospitalflow_transport.require_state(d.phase='REQUESTED' AND t.status='ACCEPTED' AND p.id=plan_key
        AND (p.requested_at IS NULL OR p.requested_at<=clock_timestamp()),'Pickup requires an accepted, due transport and the effective plan.');
    PERFORM hospitalflow_transport.lock_worker_target(h,d.worker_staff_id,p.pickup_department_id);
    PERFORM hospitalflow_transport.require_active(h,d.encounter_id,d.patient_id);
    l := hospitalflow_transport.allocation(h,d.encounter_id,j.allocated_location_id);
    map := hospitalflow_transport.location(h,p.pickup_room_id,CASE WHEN d.return_of_id IS NULL THEN l.bed_id END);
    PERFORM hospitalflow_transport.require_state(map.department_id=p.pickup_department_id
        AND map.ward_id IS NOT DISTINCT FROM p.pickup_ward_id
        AND (d.return_of_id IS NOT NULL OR (l.room_id=p.pickup_room_id AND l.department_id=p.pickup_department_id AND l.ward_id IS NOT DISTINCT FROM p.pickup_ward_id)),
        'The effective pickup topology is no longer valid.');
    PERFORM hospitalflow_transport.require_equipment(d);
    IF d.kind='PERMANENT' AND p.destination_bed_id IS NOT NULL THEN
        -- The established pickup command can obtain the hold before recording custody.
        PERFORM hospitalflow_transport.hold_destination(d,p,actor);
    ELSE
        PERFORM hospitalflow_transport.require_destination(d,p,actor);
    END IF;
    IF d.return_of_id IS NULL THEN
        UPDATE hospitalflow_transport.journeys SET taken_at=clock_timestamp()
        WHERE id=j.id AND taken_at IS NULL;
        PERFORM hospitalflow_transport.require_state(FOUND,'Pickup must establish a new physical journey.');
    ELSE
        PERFORM hospitalflow_transport.require_state(j.taken_at IS NOT NULL AND j.released_at IS NULL
            AND l.room_id=p.destination_room_id AND l.bed_id IS NOT DISTINCT FROM p.destination_bed_id,
            'Return requires an outstanding journey and unchanged allocated destination.');
    END IF;
    -- A writer with an older snapshot must not miss physical custody when it locks this encounter.
    UPDATE hospitalflow_care.encounters SET updated_at=GREATEST(updated_at,clock_timestamp()) WHERE hospital_id=h AND id=d.encounter_id;
    result := hospitalflow_transport.record_step(d,actor,'PICKUP_CONFIRMED');
    RETURN hospitalflow_workflow.retain_result(h,'transport_pickup',retry_key,result);
END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_transport.start_transport(h uuid,request_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_transport.requests := hospitalflow_transport.lock_request(h,request_key);
    p hospitalflow_transport.plans := hospitalflow_transport.plan(d);
    actor uuid := hospitalflow_transport.worker(d,p,'transport.task.execute');
    t hospitalflow_workflow.tasks := hospitalflow_transport.task(d);
    j hospitalflow_transport.journeys := hospitalflow_transport.journey(d);
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'transport_start',retry_key,jsonb_build_array(request_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_transport.require_version(d.version,expected);
    PERFORM hospitalflow_transport.require_state(d.phase='PICKUP_CONFIRMED' AND j.taken_at IS NOT NULL AND j.released_at IS NULL,
        'Explicit pickup and outstanding physical transport responsibility are required.');
    PERFORM hospitalflow_transport.require_active(h,d.encounter_id,d.patient_id);
    PERFORM hospitalflow_transport.require_equipment(d);
    PERFORM hospitalflow_transport.require_destination_hold(d,p);
    PERFORM hospitalflow_transport.require_destination(d,p,actor);
    result := hospitalflow_transport.record_step(d,actor,'IN_TRANSIT');
    PERFORM hospitalflow_workflow.advance_task_internal(h,d.task_id,'START',t.version,gen_random_uuid());
    RETURN hospitalflow_workflow.retain_result(h,'transport_start',retry_key,result);
END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_transport.apply_transfer(h uuid,request_key uuid,expected_location uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_transport.requests := hospitalflow_transport.lock_request(h,request_key);
    p hospitalflow_transport.plans := hospitalflow_transport.plan(d);
    j hospitalflow_transport.journeys := hospitalflow_transport.journey(d);
    actor uuid := hospitalflow_transport.clinician(h,p.destination_department_id,d.encounter_id,
        'transport.care.transfer','encounter.location.manage');
    old_location hospitalflow_care.encounter_locations;
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'transport_transfer',retry_key,jsonb_build_array(request_key,expected_location,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_transport.require_version(d.version,expected);
    PERFORM hospitalflow_transport.require_state(d.kind='PERMANENT' AND d.phase='HANDED_OVER' AND d.applied_location_id IS NULL
        AND j.taken_at IS NOT NULL AND j.released_at IS NULL AND expected_location=j.allocated_location_id,
        'Permanent allocation requires confirmed handover and the original Care allocation.');
    PERFORM hospitalflow_transport.require_active(h,d.encounter_id,d.patient_id);
    old_location := hospitalflow_transport.allocation(h,d.encounter_id,expected_location);
    IF p.destination_bed_id IS NOT NULL THEN
        -- Match Care's sorted order before taking the room write fence.
        PERFORM b.id FROM hospitalflow_org.beds b
        WHERE b.hospital_id=h AND b.id IN (old_location.bed_id,p.destination_bed_id)
        ORDER BY b.id FOR UPDATE;
        PERFORM hospitalflow_transport.location(h,p.destination_room_id,p.destination_bed_id);
        PERFORM hospitalflow_transport.fence_destination_room(h,p.destination_room_id);
        PERFORM hospitalflow_transport.require_destination_hold(d,p);
    END IF;
    PERFORM hospitalflow_transport.require_destination(d,p,actor);
    IF p.destination_bed_id IS NOT NULL THEN
        PERFORM hospitalflow_transport.end_destination_hold(d,actor,'CONSUMED');
    END IF;
    result := hospitalflow_care.move_encounter_internal(h,d.encounter_id,p.destination_department_id,p.destination_ward_id,
        p.destination_room_id,p.destination_bed_id,expected_location);
    PERFORM hospitalflow_transport.require_state(result IS NOT NULL,'Care allocation must complete atomically.');
    UPDATE hospitalflow_transport.requests SET applied_location_id=result,version=version+1 WHERE request_id=d.request_id;
    PERFORM hospitalflow_transport.event(h,d.request_id,d.request_id,'location.transferred');
    RETURN hospitalflow_workflow.retain_result(h,'transport_transfer',retry_key,result);
END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_transport.finish_transport(h uuid,request_key uuid,cancel_work boolean,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_transport.requests := hospitalflow_transport.lock_request(h,request_key);
    p hospitalflow_transport.plans := hospitalflow_transport.plan(d);
    actor uuid := hospitalflow_transport.coordinator(p,CASE WHEN cancel_work THEN 'transport.request.cancel' ELSE 'transport.task.complete' END);
    t hospitalflow_workflow.tasks := hospitalflow_transport.task(d);
    r hospitalflow_workflow.service_requests%ROWTYPE;
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'transport_finish',retry_key,jsonb_build_array(request_key,cancel_work,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_transport.require_version(d.version,expected);
    PERFORM hospitalflow_transport.require_state(cancel_work IS NOT NULL,'An explicit transport closure action is required.');
    SELECT * INTO STRICT r FROM hospitalflow_workflow.service_requests WHERE hospital_id=h AND id=d.request_id;
    IF cancel_work THEN
        PERFORM hospitalflow_transport.require_state(d.phase='REQUESTED','Ordinary cancellation cannot remove responsibility after pickup.');
        PERFORM hospitalflow_transport.record_step(d,actor,'CANCELLED');
        PERFORM hospitalflow_workflow.advance_task_internal(h,d.task_id,'CANCEL',t.version,gen_random_uuid());
        PERFORM hospitalflow_transport.end_reservation(d,actor,'CANCELLED');
        PERFORM hospitalflow_transport.end_destination_hold(d,actor,'CANCELLED');
    ELSE
        PERFORM hospitalflow_transport.require_state(d.phase='HANDED_OVER'
            AND (d.kind='TEMPORARY' OR d.applied_location_id IS NOT NULL),'Completion requires handover and any permanent Care transfer.');
        PERFORM hospitalflow_transport.record_step(d,actor,'COMPLETED');
        UPDATE hospitalflow_workflow.task_assignments a SET status='FINISHED',ended_at=GREATEST(clock_timestamp(),a.created_at)
        WHERE a.hospital_id=h AND a.task_id=d.task_id AND a.staff_id=d.worker_staff_id AND a.status='ACCEPTED' AND a.ended_at IS NULL;
        PERFORM hospitalflow_transport.require_state(FOUND,'The effective accepted assignment must be closed.');
        UPDATE hospitalflow_workflow.tasks SET status='COMPLETED',version=version+1 WHERE id=d.task_id;
        PERFORM hospitalflow_transport.end_reservation(d,actor,'COMPLETED');
        IF d.kind='PERMANENT' OR d.return_of_id IS NOT NULL THEN
            UPDATE hospitalflow_transport.journeys SET released_at=GREATEST(clock_timestamp(),taken_at)
            WHERE hospital_id=h AND id=d.journey_id AND taken_at IS NOT NULL AND released_at IS NULL;
            PERFORM hospitalflow_transport.require_state(FOUND,'The active physical journey must be resolved.');
            UPDATE hospitalflow_care.encounters SET updated_at=GREATEST(updated_at,clock_timestamp())
            WHERE hospital_id=h AND id=d.encounter_id;
        END IF;
    END IF;
    result := hospitalflow_workflow.finish_request_internal(h,d.request_id,cancel_work,r.version,gen_random_uuid());
    RETURN hospitalflow_workflow.retain_result(h,'transport_finish',retry_key,result);
END;
$$;

REVOKE ALL ON FUNCTION
    hospitalflow_transport.fence_destination_room(uuid,uuid),
    hospitalflow_transport.guard_care_destination_reservation(),
    hospitalflow_transport.guard_emergency_destination_reservation(),
    hospitalflow_transport.lock_destination_bed(uuid,uuid,uuid),
    hospitalflow_transport.hold_destination(hospitalflow_transport.requests,hospitalflow_transport.plans,uuid),
    hospitalflow_transport.require_destination_hold(hospitalflow_transport.requests,hospitalflow_transport.plans),
    hospitalflow_transport.end_destination_hold(hospitalflow_transport.requests,uuid,hospitalflow_transport.destination_reservation_end),
    hospitalflow_transport.reserve_destination(uuid,uuid,uuid,integer,uuid),
    hospitalflow_transport.read_destination_reservation(uuid,uuid)
FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,hospitalflow_notification_worker,anon,authenticated;

GRANT EXECUTE ON FUNCTION hospitalflow_transport.reserve_destination(uuid,uuid,uuid,integer,uuid),
    hospitalflow_transport.read_destination_reservation(uuid,uuid)
TO hospitalflow_runtime;

COMMIT;
