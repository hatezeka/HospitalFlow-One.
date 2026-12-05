BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

CREATE SCHEMA hospitalflow_radiology;
ALTER TYPE hospitalflow_equipment.reservation_purpose ADD VALUE 'RADIOLOGY';
ALTER TYPE hospitalflow_equipment.reservation_end ADD VALUE 'MISSED';

ALTER TABLE hospitalflow_equipment.reservations
    ADD COLUMN planned_start timestamptz(3),
    ADD COLUMN planned_end timestamptz(3),
    ADD COLUMN confirmed_at timestamptz(3),
    DROP CONSTRAINT equipment_reservation_request_context;

-- Earlier rows keep their recorded timestamps. A null pair represents an immediate hold.
-- The new enum labels are used as enum values only after this migration commits.
ALTER TABLE hospitalflow_equipment.reservations
    ADD CONSTRAINT equipment_reservation_request_context CHECK (
        (purpose::text IN ('TRANSPORT','MAINTENANCE','LABORATORY','RADIOLOGY'))=(request_id IS NOT NULL)
    ),
    ADD CONSTRAINT equipment_reservation_temporal_shape CHECK (
        (planned_start IS NULL AND planned_end IS NULL AND confirmed_at IS NULL AND purpose::text<>'RADIOLOGY')
        OR (planned_start IS NOT NULL AND planned_end IS NOT NULL
            AND isfinite(planned_start) AND isfinite(planned_end)
            AND reserved_at<=planned_start AND planned_start<planned_end
            AND purpose::text IN ('MAINTENANCE','RADIOLOGY')
            AND (confirmed_at IS NULL OR (isfinite(confirmed_at) AND confirmed_at>=reserved_at AND confirmed_at<planned_end))
            AND (started_at IS NULL OR (confirmed_at IS NOT NULL AND started_at>=GREATEST(confirmed_at,planned_start) AND started_at<planned_end))
        )
    ),
    ADD CONSTRAINT equipment_reservation_missed_shape CHECK (
        end_reason::text IS DISTINCT FROM 'MISSED'
        OR (planned_end IS NOT NULL AND started_at IS NULL AND released_at>=planned_end)
    ),
    ADD CONSTRAINT equipment_reservation_no_overlap EXCLUDE USING gist (
        hospital_id hospitalflow_extensions.gist_uuid_ops WITH =,
        asset_id hospitalflow_extensions.gist_uuid_ops WITH =,
        tstzrange(planned_start,planned_end,'[)') WITH &&
    ) WHERE (released_at IS NULL);

DROP INDEX hospitalflow_equipment.equipment_one_active_reservation;
-- Actual occupancy is independent of the promised interval, including overruns.
CREATE UNIQUE INDEX equipment_one_active_reservation ON hospitalflow_equipment.reservations(hospital_id,asset_id)
    WHERE released_at IS NULL AND (planned_start IS NULL OR started_at IS NOT NULL);
CREATE UNIQUE INDEX equipment_one_planned_maintenance ON hospitalflow_equipment.reservations(hospital_id,request_id)
    WHERE purpose='MAINTENANCE' AND planned_start IS NOT NULL AND released_at IS NULL;

CREATE OR REPLACE FUNCTION hospitalflow_equipment.active_reservation(h uuid,asset_key uuid)
RETURNS hospitalflow_equipment.reservations LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT x FROM hospitalflow_equipment.reservations x
    WHERE x.hospital_id=h AND x.asset_id=asset_key AND x.released_at IS NULL AND (x.planned_start IS NULL OR x.started_at IS NOT NULL);
$$;

CREATE FUNCTION hospitalflow_equipment.outstanding_reservation(h uuid,asset_key uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (SELECT 1 FROM hospitalflow_equipment.reservations r
        WHERE r.hospital_id=h AND r.asset_id=asset_key AND r.released_at IS NULL);
$$;

CREATE OR REPLACE FUNCTION hospitalflow_equipment.require_unheld(a hospitalflow_equipment.assets)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_equipment.require_state(
        NOT hospitalflow_equipment.outstanding_reservation(a.hospital_id,a.id)
        AND NOT EXISTS (SELECT 1 FROM hospitalflow_equipment.maintenance_requests m WHERE m.hospital_id=a.hospital_id
            AND m.asset_id=a.id AND m.closed_at IS NULL),
        'Resolve outstanding equipment reservations and maintenance work first.');
END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_equipment.acquire(
    a hospitalflow_equipment.assets,purpose_value hospitalflow_equipment.reservation_purpose,request_key uuid,
    staff_key uuid,reservation_key uuid,boundary timestamptz,begin_use boolean
) RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_equipment.lock_category(a);
    PERFORM hospitalflow_equipment.require_state(a.lifecycle='ACTIVE' AND (
        purpose_value IN ('INSPECTION','MAINTENANCE') OR hospitalflow_equipment.eligible(a)),
        'Ordinary equipment use requires current technical authorization.');
    IF hospitalflow_equipment.outstanding_reservation(a.hospital_id,a.id) THEN
        RAISE EXCEPTION 'An outstanding canonical reservation conflicts with immediate use.' USING ERRCODE='23505';
    END IF;
    INSERT INTO hospitalflow_equipment.reservations(id,hospital_id,asset_id,request_id,purpose,reserved_by_staff_id,reserved_at,started_at)
    VALUES(reservation_key,a.hospital_id,a.id,request_key,purpose_value,staff_key,boundary,CASE WHEN begin_use THEN boundary END);
    UPDATE hospitalflow_equipment.assets SET version=version+1 WHERE id=a.id;
    PERFORM hospitalflow_equipment.event(a.hospital_id,NULL,reservation_key,'reservation.created',
        jsonb_build_object('assetId',a.id,'purpose',purpose_value));
    RETURN reservation_key;
END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_equipment.protect_rows()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE prior jsonb;
    updated jsonb;
    allowed text[];
BEGIN
    IF TG_OP<>'UPDATE' OR TG_NARGS=0 THEN
        RAISE EXCEPTION 'Equipment history is retained.' USING ERRCODE='23514';
    END IF;
    prior := to_jsonb(OLD);
    updated := to_jsonb(NEW);
    allowed := string_to_array(TG_ARGV[0],',');
    PERFORM hospitalflow_equipment.require_state(prior-allowed=updated-allowed,'Equipment identity and evidence are immutable.');
    IF prior ? 'version' THEN
        PERFORM hospitalflow_equipment.require_state((updated->>'version')::integer=(prior->>'version')::integer+1,
            'Equipment revisions must advance once.');
    END IF;
    CASE TG_TABLE_NAME
        WHEN 'assets' THEN
            PERFORM hospitalflow_equipment.require_state(OLD.lifecycle<>'RETIRED'
                AND NEW.safety_generation BETWEEN OLD.safety_generation AND OLD.safety_generation+1,'Retired equipment and safety history are protected.');
        WHEN 'asset_locations' THEN
            PERFORM hospitalflow_equipment.require_state(OLD.ended_at IS NULL AND NEW.ended_at IS NOT NULL,'An assignment ends once.');
        WHEN 'reservations' THEN
            PERFORM hospitalflow_equipment.require_state(OLD.released_at IS NULL AND (
                (OLD.confirmed_at IS NULL AND NEW.confirmed_at IS NOT NULL AND OLD.started_at IS NULL
                    AND NEW.started_at IS NULL AND NEW.released_at IS NULL)
                OR (NEW.confirmed_at IS NOT DISTINCT FROM OLD.confirmed_at AND (
                    (OLD.started_at IS NULL AND NEW.started_at IS NOT NULL AND NEW.released_at IS NULL)
                    OR (NEW.started_at IS NOT DISTINCT FROM OLD.started_at AND NEW.released_at IS NOT NULL)
                ))
            ),'A reservation starts or releases at most once.');
        WHEN 'defects' THEN
            PERFORM hospitalflow_equipment.require_state(OLD.resolved_at IS NULL AND NEW.resolved_at IS NOT NULL,'A defect is resolved once.');
        WHEN 'maintenance_requests' THEN
            PERFORM hospitalflow_equipment.require_state(OLD.closed_at IS NULL AND NEW.attempt BETWEEN OLD.attempt AND OLD.attempt+1,
                'Completed maintenance and attempt history are protected.');
        WHEN 'maintenance_submissions' THEN
            PERFORM hospitalflow_equipment.require_state(OLD.rejection_reason IS NULL AND NEW.rejection_reason IS NOT NULL,
                'A rejection reason is recorded once.');
        ELSE NULL;
    END CASE;
    RETURN NEW;
END;
$$;

DROP TRIGGER equipment_reservation_protect ON hospitalflow_equipment.reservations;
CREATE TRIGGER equipment_reservation_protect BEFORE UPDATE OR DELETE ON hospitalflow_equipment.reservations
FOR EACH ROW EXECUTE FUNCTION hospitalflow_equipment.protect_rows('confirmed_at,started_at,released_by_staff_id,released_at,end_reason');

CREATE FUNCTION hospitalflow_equipment.guard_scheduled_slot()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE now_at timestamptz(3) := clock_timestamp();
BEGIN
    IF NEW.planned_start IS NULL THEN RETURN NEW; END IF;
    PERFORM hospitalflow_equipment.lock_asset(NEW.hospital_id,NEW.asset_id);
    IF TG_OP='INSERT' THEN
        PERFORM hospitalflow_equipment.require_state(NEW.planned_start>=now_at AND NEW.confirmed_at IS NULL
            AND NEW.started_at IS NULL AND NEW.released_at IS NULL,'Create a future reservation as a plan.');
        IF (hospitalflow_equipment.active_reservation(NEW.hospital_id,NEW.asset_id)).id IS NOT NULL THEN
            RAISE EXCEPTION 'Current equipment responsibility has no guaranteed release time.' USING ERRCODE='23P01';
        END IF;
    ELSIF NEW.started_at IS DISTINCT FROM OLD.started_at AND NEW.started_at IS NOT NULL THEN
        PERFORM hospitalflow_equipment.require_state(OLD.confirmed_at IS NOT NULL AND OLD.released_at IS NULL
            AND now_at>=NEW.planned_start AND now_at<NEW.planned_end
            AND NEW.started_at>=NEW.planned_start AND NEW.started_at<NEW.planned_end,
            'An active schedule must be confirmed and within its interval.');
    ELSIF NEW.confirmed_at IS DISTINCT FROM OLD.confirmed_at THEN
        PERFORM hospitalflow_equipment.require_state(now_at<NEW.planned_end,'The planned interval has ended.');
    ELSIF NEW.released_at IS DISTINCT FROM OLD.released_at THEN
        PERFORM hospitalflow_equipment.require_state(
            (OLD.started_at IS NULL AND NEW.end_reason::text='CANCELLED')
            OR (OLD.started_at IS NULL AND NEW.end_reason::text='MISSED' AND now_at>=OLD.planned_end)
            OR (OLD.started_at IS NOT NULL AND NEW.end_reason::text='COMPLETED'),
            'Scheduled responsibility must be explicitly resolved without expiring active use.');
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER equipment_scheduled_slot_guard BEFORE INSERT OR UPDATE ON hospitalflow_equipment.reservations
FOR EACH ROW EXECUTE FUNCTION hospitalflow_equipment.guard_scheduled_slot();

CREATE FUNCTION hospitalflow_equipment.plan_slot(
    a hospitalflow_equipment.assets,purpose_value hospitalflow_equipment.reservation_purpose,request_key uuid,
    staff_key uuid,start_at timestamptz,end_at timestamptz
) RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE result uuid;
BEGIN
    PERFORM hospitalflow_equipment.lock_category(a);
    PERFORM hospitalflow_equipment.require_state(a.lifecycle='ACTIVE'
        AND (purpose_value='MAINTENANCE' OR (purpose_value='RADIOLOGY' AND hospitalflow_equipment.eligible(a)))
        AND isfinite(start_at) AND isfinite(end_at) AND start_at<end_at,
        'A finite future interval and applicable equipment eligibility are required.');
    INSERT INTO hospitalflow_equipment.reservations(hospital_id,asset_id,request_id,purpose,reserved_by_staff_id,
        reserved_at,planned_start,planned_end)
    VALUES(a.hospital_id,a.id,request_key,purpose_value,staff_key,clock_timestamp(),start_at,end_at)
    RETURNING id INTO result;
    UPDATE hospitalflow_equipment.assets SET version=version+1 WHERE id=a.id;
    PERFORM hospitalflow_equipment.event(a.hospital_id,NULL,result,'reservation.planned',jsonb_build_object('assetId',a.id,'purpose',purpose_value));
    RETURN result;
END;
$$;

CREATE FUNCTION hospitalflow_equipment.confirm_slot(a hospitalflow_equipment.assets,slot_key uuid)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    UPDATE hospitalflow_equipment.reservations SET confirmed_at=GREATEST(clock_timestamp(),reserved_at)
    WHERE hospital_id=a.hospital_id AND asset_id=a.id AND id=slot_key AND planned_start IS NOT NULL
        AND confirmed_at IS NULL AND released_at IS NULL;
    PERFORM hospitalflow_equipment.require_state(FOUND,'An unconfirmed scheduled reservation is required.');
    UPDATE hospitalflow_equipment.assets SET version=version+1 WHERE id=a.id;
    PERFORM hospitalflow_equipment.event(a.hospital_id,NULL,slot_key,'reservation.confirmed',jsonb_build_object('assetId',a.id));
    RETURN slot_key;
END;
$$;

CREATE FUNCTION hospitalflow_equipment.activate_slot(a hospitalflow_equipment.assets,slot_key uuid,request_key uuid,purpose_value hospitalflow_equipment.reservation_purpose)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE held hospitalflow_equipment.reservations := hospitalflow_equipment.active_reservation(a.hospital_id,a.id);
BEGIN
    IF held.id IS NOT NULL THEN
        RAISE EXCEPTION 'Current equipment responsibility must be resolved before activation.' USING ERRCODE='23505';
    END IF;
    PERFORM hospitalflow_equipment.require_state(a.lifecycle='ACTIVE'
        AND (purpose_value='MAINTENANCE' OR (purpose_value='RADIOLOGY' AND hospitalflow_equipment.eligible(a))),
        'The asset is no longer eligible for scheduled use.');
    UPDATE hospitalflow_equipment.reservations SET started_at=clock_timestamp()
    WHERE hospital_id=a.hospital_id AND asset_id=a.id AND id=slot_key AND request_id=request_key AND purpose=purpose_value
        AND confirmed_at IS NOT NULL AND planned_start IS NOT NULL AND started_at IS NULL AND released_at IS NULL;
    PERFORM hospitalflow_equipment.require_state(FOUND,'An exact confirmed reservation is required.');
    UPDATE hospitalflow_equipment.assets SET version=version+1 WHERE id=a.id;
    PERFORM hospitalflow_equipment.event(a.hospital_id,NULL,slot_key,'reservation.activated',jsonb_build_object('assetId',a.id));
    RETURN slot_key;
END;
$$;

CREATE FUNCTION hospitalflow_equipment.reservation_phase(r hospitalflow_equipment.reservations)
RETURNS text LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN r.id IS NULL THEN NULL
        WHEN r.released_at IS NOT NULL THEN r.end_reason::text
        WHEN r.started_at IS NOT NULL AND statement_timestamp()>=r.planned_end THEN 'OVERRUN'
        WHEN r.started_at IS NOT NULL THEN 'ACTIVE'
        WHEN r.planned_start IS NULL THEN 'IMMEDIATE_HELD'
        WHEN statement_timestamp()>=r.planned_end THEN 'MISSED_PENDING'
        WHEN r.confirmed_at IS NOT NULL THEN 'CONFIRMED'
        ELSE 'PLANNED' END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_equipment.record_restriction(
    a hospitalflow_equipment.assets,desired hospitalflow_equipment.technical_condition,resource uuid,reason text
) RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_equipment.reservations := hospitalflow_equipment.active_reservation(a.hospital_id,a.id);
BEGIN
    UPDATE hospitalflow_equipment.assets SET condition=CASE WHEN condition IN ('UNDER_MAINTENANCE','PENDING_VERIFICATION')
        THEN condition ELSE desired END,safety_generation=safety_generation+1,version=version+1 WHERE id=a.id;
    PERFORM hospitalflow_equipment.event(a.hospital_id,NULL,resource,'restriction.recorded',jsonb_strip_nulls(
        jsonb_build_object('assetId',a.id,'reason',reason,'activeReservationId',r.id,
            'reservationState',CASE WHEN r.id IS NULL THEN 'NONE' WHEN r.started_at IS NULL THEN 'HELD' ELSE 'IN_USE' END,
            'attentionRequired',r.purpose::text IN ('TRANSPORT','LABORATORY','RADIOLOGY') AND r.started_at IS NOT NULL)));
    IF r.purpose='TRANSPORT' AND r.started_at IS NOT NULL THEN
        PERFORM hospitalflow_equipment.event(a.hospital_id,NULL,r.id,'transport.attention_required',
            jsonb_build_object('assetId',a.id,'restrictionId',resource));
    ELSIF r.purpose::text='LABORATORY' AND r.started_at IS NOT NULL THEN
        PERFORM hospitalflow_equipment.event(a.hospital_id,NULL,r.id,'laboratory.attention_required',
            jsonb_build_object('assetId',a.id,'restrictionId',resource));
    ELSIF r.purpose::text='RADIOLOGY' AND r.started_at IS NOT NULL THEN
        PERFORM hospitalflow_equipment.event(a.hospital_id,NULL,r.id,'radiology.attention_required',
            jsonb_build_object('assetId',a.id,'restrictionId',resource));
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_equipment.discover(
    h uuid,category_code_value hospitalflow_equipment.category_code,only_available boolean,max_rows integer
) RETURNS TABLE(asset_id uuid,asset_code text,display_name text,category text,lifecycle text,technical_condition text,
    available boolean,reserved boolean,room_id uuid,department_id uuid,revision_id uuid,version integer,capabilities text[])
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_equipment.authorize(hospitalflow_care.current_staff(h) IS NOT NULL
        AND hospitalflow_iam.has_hospital_permission(h,'equipment.asset.read'));
    PERFORM hospitalflow_equipment.require_state(only_available IS NOT NULL AND max_rows BETWEEN 1 AND 100,'Invalid equipment filter.');
    RETURN QUERY SELECT a.id,a.asset_code::text,a.display_name::text,c.code::text,a.lifecycle::text,a.condition::text,
        hospitalflow_equipment.eligible(a) AND NOT x.reserved,x.reserved,l.room_id,a.steward_department_id,
        hospitalflow_equipment.latest_revision(h,c.id),a.version,ARRAY(
            SELECT g.code::text FROM hospitalflow_equipment.asset_capabilities g WHERE g.hospital_id=h AND g.asset_id=a.id ORDER BY g.code)
    FROM hospitalflow_equipment.assets a
    JOIN hospitalflow_equipment.categories c ON c.hospital_id=a.hospital_id AND c.id=a.category_id
    CROSS JOIN LATERAL (SELECT hospitalflow_equipment.outstanding_reservation(a.hospital_id,a.id) AS reserved) x
    LEFT JOIN hospitalflow_equipment.asset_locations l ON l.hospital_id=a.hospital_id AND l.asset_id=a.id AND l.ended_at IS NULL
    WHERE a.hospital_id=h AND (category_code_value IS NULL OR c.code=category_code_value)
        AND hospitalflow_equipment.can_read(h,a.steward_department_id,'equipment.asset.read')
        AND (NOT only_available OR (NOT x.reserved AND hospitalflow_equipment.eligible(a)))
    ORDER BY a.asset_code LIMIT max_rows;
END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_transport.equipment(h uuid,max_rows integer)
RETURNS TABLE(equipment_id uuid,reference text,kind text,operationally_available boolean,reserved boolean,version integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_cleaning.staff_actor(h,NULL,ARRAY['HOSPITAL_ADMIN','TRANSPORT_COORDINATOR'],'transport.equipment.read');
    PERFORM hospitalflow_transport.require_state(max_rows BETWEEN 1 AND 100,'Invalid equipment page size.');
    RETURN QUERY SELECT e.id,e.reference::text,e.kind::text,hospitalflow_equipment.eligible(a),
        hospitalflow_equipment.outstanding_reservation(h,a.id),e.version
    FROM hospitalflow_transport.equipment_refs e
    JOIN hospitalflow_equipment.assets a ON a.hospital_id=e.hospital_id AND a.id=e.id
    WHERE e.hospital_id=h ORDER BY e.reference LIMIT max_rows;
END;
$$;


CREATE FUNCTION hospitalflow_equipment.maintenance_slot(d hospitalflow_equipment.maintenance_requests)
RETURNS hospitalflow_equipment.reservations LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT r FROM hospitalflow_equipment.reservations r WHERE r.hospital_id=d.hospital_id AND r.request_id=d.request_id
        AND r.asset_id=d.asset_id AND r.purpose='MAINTENANCE' AND r.planned_start IS NOT NULL AND r.released_at IS NULL;
$$;

CREATE FUNCTION hospitalflow_equipment.plan_maintenance_slot(
    h uuid,request_key uuid,start_value text,end_value text,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_equipment.maintenance_requests := hospitalflow_equipment.lock_work(h,request_key);
    actor uuid := hospitalflow_equipment.work_manager(d,'equipment.maintenance.schedule');
    a hospitalflow_equipment.assets := hospitalflow_equipment.lock_asset(h,d.asset_id);
    zone text;
    start_at timestamptz;
    end_at timestamptz;
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'equipment_maintenance_plan',retry_key,jsonb_build_array(request_key,start_value,end_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_equipment.require_version(d.version,expected);
    PERFORM hospitalflow_equipment.require_state(d.closed_at IS NULL
        AND (hospitalflow_equipment.work_task(d)).status IN ('PENDING','ASSIGNED','ACCEPTED'),
        'Only maintenance awaiting execution may be planned.');
    SELECT timezone INTO STRICT zone FROM hospitalflow.hospitals WHERE id=h AND status='ACTIVE' FOR SHARE;
    start_at := hospitalflow_appointments.time_input(start_value,zone);
    end_at := hospitalflow_appointments.time_input(end_value,zone);
    result := hospitalflow_equipment.plan_slot(a,'MAINTENANCE',d.request_id,actor,start_at,end_at);
    UPDATE hospitalflow_equipment.maintenance_requests SET version=version+1 WHERE request_id=d.request_id;
    RETURN hospitalflow_workflow.retain_result(h,'equipment_maintenance_plan',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_equipment.change_maintenance_slot(
    h uuid,request_key uuid,slot_key uuid,decision text,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_equipment.maintenance_requests := hospitalflow_equipment.lock_work(h,request_key);
    actor uuid := hospitalflow_equipment.work_manager(d,'equipment.maintenance.schedule');
    a hospitalflow_equipment.assets := hospitalflow_equipment.lock_asset(h,d.asset_id);
    r hospitalflow_equipment.reservations := hospitalflow_equipment.maintenance_slot(d);
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'equipment_maintenance_slot',retry_key,jsonb_build_array(request_key,slot_key,decision,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_equipment.require_version(d.version,expected);
    PERFORM hospitalflow_equipment.require_state(d.closed_at IS NULL AND r.id=slot_key AND r.started_at IS NULL
        AND decision IN ('CONFIRM','CANCEL','MISSED'),'An unstarted maintenance plan and valid decision are required.');
    IF decision='CONFIRM' THEN
        PERFORM hospitalflow_equipment.confirm_slot(a,r.id);
    ELSE
        PERFORM hospitalflow_equipment.release_slot(a,r.id,actor,
            CASE WHEN decision='MISSED' THEN 'MISSED'::hospitalflow_equipment.reservation_end
                ELSE 'CANCELLED'::hospitalflow_equipment.reservation_end END,clock_timestamp());
    END IF;
    UPDATE hospitalflow_equipment.maintenance_requests SET version=version+1 WHERE request_id=d.request_id;
    RETURN hospitalflow_workflow.retain_result(h,'equipment_maintenance_slot',retry_key,r.id);
END;
$$;

CREATE FUNCTION hospitalflow_equipment.read_reservation_schedule(h uuid,asset_key uuid,max_rows integer)
RETURNS TABLE(reservation_id uuid,phase text,purpose text,starts_at text,ends_at text,
    confirmed_at text,started_at text,released_at text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE a hospitalflow_equipment.assets%ROWTYPE;
BEGIN
    SELECT * INTO a FROM hospitalflow_equipment.assets WHERE hospital_id=h AND id=asset_key;
    PERFORM hospitalflow_equipment.authorize(a.id IS NOT NULL
        AND hospitalflow_equipment.can_read(h,a.steward_department_id,'equipment.asset.read'));
    PERFORM hospitalflow_equipment.require_state(max_rows BETWEEN 1 AND 100,'Invalid reservation page size.');
    RETURN QUERY SELECT r.id,hospitalflow_equipment.reservation_phase(r),r.purpose::text,
        hospitalflow_appointments.utc_text(r.planned_start),hospitalflow_appointments.utc_text(r.planned_end),
        hospitalflow_appointments.utc_text(r.confirmed_at),hospitalflow_appointments.utc_text(r.started_at),
        hospitalflow_appointments.utc_text(r.released_at) FROM hospitalflow_equipment.reservations r
    WHERE r.hospital_id=h AND r.asset_id=a.id ORDER BY r.reserved_at DESC,r.id LIMIT max_rows;
END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_equipment.start_maintenance(h uuid,request_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_equipment.maintenance_requests := hospitalflow_equipment.lock_work(h,request_key);
    by_staff uuid := hospitalflow_equipment.assigned_actor(d,'maintenance.task.execute');
    t hospitalflow_workflow.tasks := hospitalflow_equipment.work_task(d);
    a hospitalflow_equipment.assets := hospitalflow_equipment.lock_asset(h,d.asset_id);
    planned hospitalflow_equipment.reservations := hospitalflow_equipment.maintenance_slot(d);
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'maintenance_start',retry_key,jsonb_build_array(request_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_equipment.require_version(d.version,expected);
    PERFORM hospitalflow_equipment.require_state(t.status='ACCEPTED'
        AND a.condition IN ('UNKNOWN','DEFECT_REPORTED','OUT_OF_SERVICE','VERIFIED'),
        'Accepted maintenance requires an existing technical restriction.');
    IF planned.id IS NULL THEN
        result := hospitalflow_equipment.acquire(a,'MAINTENANCE',d.request_id,by_staff,gen_random_uuid(),clock_timestamp(),true);
    ELSE
        result := hospitalflow_equipment.activate_slot(a,planned.id,d.request_id,'MAINTENANCE');
    END IF;
    PERFORM hospitalflow_workflow.advance_task_internal(h,t.id,'START',t.version,gen_random_uuid());
    UPDATE hospitalflow_equipment.assets SET condition='UNDER_MAINTENANCE',safety_generation=safety_generation+1,version=version+1 WHERE id=a.id;
    UPDATE hospitalflow_equipment.maintenance_requests SET version=version+1 WHERE request_id=d.request_id;
    PERFORM hospitalflow_equipment.event(h,d.request_id,result,'work.started');
    RETURN hospitalflow_workflow.retain_result(h,'maintenance_start',retry_key,result);
END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_equipment.finish_maintenance(
    h uuid,request_key uuid,cancel_work boolean,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_equipment.maintenance_requests := hospitalflow_equipment.lock_work(h,request_key);
    by_staff uuid := hospitalflow_equipment.work_manager(d,'maintenance.request.close');
    t hospitalflow_workflow.tasks := hospitalflow_equipment.work_task(d);
    a hospitalflow_equipment.assets := hospitalflow_equipment.lock_asset(h,d.asset_id);
    r hospitalflow_workflow.service_requests%ROWTYPE;
    x hospitalflow_equipment.reservations%ROWTYPE;
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'maintenance_finish',retry_key,jsonb_build_array(request_key,cancel_work,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_equipment.require_version(d.version,expected);
    PERFORM hospitalflow_equipment.require_state(cancel_work IS NOT NULL,'An explicit closure action is required.');
    SELECT * INTO STRICT r FROM hospitalflow_workflow.service_requests WHERE hospital_id=h AND id=d.request_id;
    IF cancel_work THEN
        PERFORM hospitalflow_equipment.require_state(t.status IN ('PENDING','ASSIGNED','ACCEPTED'),
            'Work with active technical responsibility cannot be routinely cancelled.');
        x := hospitalflow_equipment.maintenance_slot(d);
        IF x.id IS NOT NULL THEN
            PERFORM hospitalflow_equipment.require_state(x.started_at IS NULL,'Active maintenance must be resolved.');
            PERFORM hospitalflow_equipment.release_slot(a,x.id,by_staff,'CANCELLED',GREATEST(clock_timestamp(),x.reserved_at));
        END IF;
        PERFORM hospitalflow_workflow.advance_task_internal(h,t.id,'CANCEL',t.version,gen_random_uuid());
        UPDATE hospitalflow_equipment.assets SET version=version+1 WHERE id=a.id;
    ELSE
        PERFORM hospitalflow_equipment.require_state(t.status='VERIFIED','Independent positive verification is required.');
        x := hospitalflow_equipment.require_work_slot(d);
        UPDATE hospitalflow_workflow.task_assignments SET status='FINISHED',ended_at=GREATEST(clock_timestamp(),created_at)
        WHERE hospital_id=h AND task_id=t.id AND status='ACCEPTED' AND ended_at IS NULL;
        PERFORM hospitalflow_equipment.require_state(FOUND,'An accepted maintenance assignment is required.');
        UPDATE hospitalflow_workflow.tasks SET status='COMPLETED',version=version+1 WHERE id=t.id;
        PERFORM hospitalflow_equipment.release_slot(a,x.id,by_staff,'COMPLETED',GREATEST(clock_timestamp(),x.reserved_at,x.started_at));
    END IF;
    result := hospitalflow_workflow.finish_request_internal(h,d.request_id,cancel_work,r.version,gen_random_uuid());
    UPDATE hospitalflow_equipment.maintenance_requests SET closed_at=GREATEST(clock_timestamp(),created_at),version=version+1
    WHERE request_id=d.request_id;
    PERFORM hospitalflow_equipment.event(h,d.request_id,result,CASE WHEN cancel_work THEN 'request.cancelled' ELSE 'request.completed' END);
    RETURN hospitalflow_workflow.retain_result(h,'maintenance_finish',retry_key,result);
END;
$$;

REVOKE ALL ON FUNCTION
    hospitalflow_equipment.outstanding_reservation(uuid,uuid),
    hospitalflow_equipment.guard_scheduled_slot(),
    hospitalflow_equipment.plan_slot(hospitalflow_equipment.assets,hospitalflow_equipment.reservation_purpose,uuid,uuid,timestamptz,timestamptz),
    hospitalflow_equipment.confirm_slot(hospitalflow_equipment.assets,uuid),
    hospitalflow_equipment.activate_slot(hospitalflow_equipment.assets,uuid,uuid,hospitalflow_equipment.reservation_purpose),
    hospitalflow_equipment.reservation_phase(hospitalflow_equipment.reservations),
    hospitalflow_equipment.maintenance_slot(hospitalflow_equipment.maintenance_requests),
    hospitalflow_equipment.plan_maintenance_slot(uuid,uuid,text,text,integer,uuid),
    hospitalflow_equipment.change_maintenance_slot(uuid,uuid,uuid,text,integer,uuid),
    hospitalflow_equipment.read_reservation_schedule(uuid,uuid,integer)
FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;

GRANT EXECUTE ON FUNCTION
    hospitalflow_equipment.plan_maintenance_slot(uuid,uuid,text,text,integer,uuid),
    hospitalflow_equipment.change_maintenance_slot(uuid,uuid,uuid,text,integer,uuid),
    hospitalflow_equipment.read_reservation_schedule(uuid,uuid,integer)
TO hospitalflow_runtime;


CREATE TYPE hospitalflow_radiology.modality AS ENUM ('XRAY','CT','MRI','ULTRASOUND','MAMMOGRAPHY','OTHER');
CREATE TYPE hospitalflow_radiology.item_disposition AS ENUM ('REJECTED','CANCELLED');
CREATE TYPE hospitalflow_radiology.item_reason AS ENUM ('ORDERING_REVIEW','CONTEXT_UNRESOLVED','RESOURCE_UNAVAILABLE','DUPLICATE_REQUEST');
CREATE TYPE hospitalflow_radiology.schedule_end AS ENUM ('RESCHEDULED','CANCELLED','MISSED','COMPLETED');
CREATE TYPE hospitalflow_radiology.transport_leg AS ENUM ('OUTBOUND','RETURN');
CREATE TYPE hospitalflow_radiology.execution_state AS ENUM ('RUNNING','COMPLETED','INTERRUPTED');
CREATE TYPE hospitalflow_radiology.correction_reason AS ENUM ('DOCUMENTATION_CORRECTION','CONTENT_CORRECTION','VERIFIER_REQUEST');
CREATE TYPE hospitalflow_radiology.verification_rejection AS ENUM ('CONTENT_REVIEW','EVIDENCE_REVIEW','DOCUMENTATION_REVIEW');

CREATE TABLE hospitalflow_radiology.examination_types (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    department_id uuid NOT NULL,
    code varchar(24) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,23}$'),
    active boolean NOT NULL,
    version integer NOT NULL DEFAULT 0 CHECK (version>=0),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,department_id,id),
    UNIQUE (hospital_id,department_id,code),
    FOREIGN KEY (hospital_id,department_id) REFERENCES hospitalflow_org.departments(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_radiology.exam_revisions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    type_id uuid NOT NULL,
    revision integer NOT NULL CHECK (revision>0),
    label varchar(120) NOT NULL CHECK (btrim(label)=label AND label<>'' AND label !~ '[[:cntrl:]]'),
    modality hospitalflow_radiology.modality NOT NULL,
    duration_seconds integer NOT NULL CHECK (duration_seconds BETWEEN 1 AND 86400),
    equipment_category hospitalflow_equipment.category_code NOT NULL,
    equipment_capability hospitalflow_equipment.capability_code NOT NULL,
    clinical_specialization_id uuid NOT NULL,
    requires_study boolean NOT NULL,
    published_by_staff_id uuid NOT NULL,
    published_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,type_id,revision),
    UNIQUE (hospital_id,type_id,id),
    FOREIGN KEY (hospital_id,type_id) REFERENCES hospitalflow_radiology.examination_types(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,clinical_specialization_id) REFERENCES hospitalflow_care.professional_specializations(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,published_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_radiology.preparation_requirements (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    exam_revision_id uuid NOT NULL,
    code varchar(24) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,23}$'),
    label varchar(120) NOT NULL CHECK (btrim(label)=label AND label<>'' AND label !~ '[[:cntrl:]]'),
    required boolean NOT NULL,
    validity_minutes integer CHECK (validity_minutes BETWEEN 1 AND 10080),
    UNIQUE (hospital_id,exam_revision_id,id),
    UNIQUE (hospital_id,exam_revision_id,code),
    FOREIGN KEY (hospital_id,exam_revision_id) REFERENCES hospitalflow_radiology.exam_revisions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_radiology.requests (
    id uuid PRIMARY KEY,
    hospital_id uuid NOT NULL,
    patient_id uuid NOT NULL,
    encounter_id uuid NOT NULL,
    source_department_id uuid NOT NULL,
    department_id uuid NOT NULL,
    ordered_by_staff_id uuid NOT NULL,
    ordered_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    version integer NOT NULL DEFAULT 0 CHECK (version>=0),
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,id,department_id),
    UNIQUE (hospital_id,id,patient_id,encounter_id),
    FOREIGN KEY (hospital_id,patient_id,encounter_id,id) REFERENCES hospitalflow_workflow.service_requests(hospital_id,patient_id,encounter_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,source_department_id) REFERENCES hospitalflow_org.departments(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,department_id) REFERENCES hospitalflow_org.departments(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,ordered_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX radiology_requests_encounter_idx ON hospitalflow_radiology.requests(hospital_id,encounter_id);

CREATE TABLE hospitalflow_radiology.request_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    request_id uuid NOT NULL,
    department_id uuid NOT NULL,
    type_id uuid NOT NULL,
    exam_revision_id uuid NOT NULL,
    task_id uuid NOT NULL UNIQUE,
    reviewed_by_staff_id uuid,
    reviewed_at timestamptz(3),
    disposition hospitalflow_radiology.item_disposition,
    disposition_reason hospitalflow_radiology.item_reason,
    disposition_by_staff_id uuid,
    disposed_at timestamptz(3),
    reporter_staff_id uuid,
    reporter_assigned_by_id uuid,
    reporter_assigned_at timestamptz(3),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,request_id,type_id),
    UNIQUE (hospital_id,request_id,id,exam_revision_id),
    FOREIGN KEY (hospital_id,request_id,department_id) REFERENCES hospitalflow_radiology.requests(hospital_id,id,department_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,department_id,type_id) REFERENCES hospitalflow_radiology.examination_types(hospital_id,department_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,type_id,exam_revision_id) REFERENCES hospitalflow_radiology.exam_revisions(hospital_id,type_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,request_id,task_id) REFERENCES hospitalflow_workflow.tasks(hospital_id,request_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,reviewed_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,disposition_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,reporter_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,reporter_assigned_by_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((reviewed_by_staff_id IS NULL)=(reviewed_at IS NULL)),
    CHECK (num_nonnulls(disposition,disposition_reason,disposition_by_staff_id,disposed_at) IN (0,4)),
    CHECK (num_nonnulls(reporter_staff_id,reporter_assigned_by_id,reporter_assigned_at) IN (0,3)),
    CHECK (disposition IS DISTINCT FROM 'REJECTED' OR reviewed_at IS NOT NULL)
);

CREATE TABLE hospitalflow_radiology.schedules (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    request_id uuid NOT NULL,
    item_id uuid NOT NULL,
    exam_revision_id uuid NOT NULL,
    revision integer NOT NULL CHECK (revision>0),
    asset_id uuid NOT NULL,
    reservation_id uuid NOT NULL UNIQUE,
    room_id uuid NOT NULL,
    operator_staff_id uuid NOT NULL,
    generation integer NOT NULL CHECK (generation>=0),
    category_version integer NOT NULL CHECK (category_version>=0),
    starts_at timestamptz(3) NOT NULL,
    ends_at timestamptz(3) NOT NULL,
    time_zone varchar(64) NOT NULL,
    scheduled_by_staff_id uuid NOT NULL,
    scheduled_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ended_by_staff_id uuid,
    ended_at timestamptz(3),
    end_reason hospitalflow_radiology.schedule_end,
    UNIQUE (hospital_id,request_id,id),
    UNIQUE (hospital_id,item_id,revision),
    UNIQUE (hospital_id,id,exam_revision_id),
    UNIQUE (hospital_id,request_id,item_id,id,room_id,operator_staff_id),
    FOREIGN KEY (hospital_id,request_id,item_id,exam_revision_id) REFERENCES hospitalflow_radiology.request_items(hospital_id,request_id,id,exam_revision_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,asset_id,request_id,reservation_id) REFERENCES hospitalflow_equipment.reservations(hospital_id,asset_id,request_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,room_id) REFERENCES hospitalflow_org.rooms(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,operator_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,scheduled_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,ended_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (isfinite(starts_at) AND isfinite(ends_at) AND starts_at<ends_at),
    CHECK (num_nonnulls(ended_by_staff_id,ended_at,end_reason) IN (0,3)),
    CHECK (ended_at IS NULL OR ended_at>=scheduled_at),
    CONSTRAINT radiology_schedule_room_no_overlap EXCLUDE USING gist (
        hospital_id hospitalflow_extensions.gist_uuid_ops WITH =,
        room_id hospitalflow_extensions.gist_uuid_ops WITH =,
        tstzrange(starts_at,ends_at,'[)') WITH &&
    ) WHERE (ended_at IS NULL),
    CONSTRAINT radiology_schedule_staff_no_overlap EXCLUDE USING gist (
        hospital_id hospitalflow_extensions.gist_uuid_ops WITH =,
        operator_staff_id hospitalflow_extensions.gist_uuid_ops WITH =,
        tstzrange(starts_at,ends_at,'[)') WITH &&
    ) WHERE (ended_at IS NULL)
);
CREATE UNIQUE INDEX radiology_current_schedule ON hospitalflow_radiology.schedules(hospital_id,item_id) WHERE ended_at IS NULL;

CREATE TABLE hospitalflow_radiology.preparation_evidence (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    schedule_id uuid NOT NULL,
    exam_revision_id uuid NOT NULL,
    requirement_id uuid NOT NULL,
    request_version integer NOT NULL CHECK (request_version>=0),
    ready boolean NOT NULL,
    recorded_by_staff_id uuid NOT NULL,
    recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,schedule_id,requirement_id,request_version),
    FOREIGN KEY (hospital_id,schedule_id,exam_revision_id) REFERENCES hospitalflow_radiology.schedules(hospital_id,id,exam_revision_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,exam_revision_id,requirement_id) REFERENCES hospitalflow_radiology.preparation_requirements(hospital_id,exam_revision_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,recorded_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_radiology.clearances (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    schedule_id uuid NOT NULL,
    exam_revision_id uuid NOT NULL,
    request_version integer NOT NULL CHECK (request_version>=0),
    approved boolean NOT NULL,
    recorded_by_staff_id uuid NOT NULL,
    recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,schedule_id,request_version),
    FOREIGN KEY (hospital_id,schedule_id,exam_revision_id) REFERENCES hospitalflow_radiology.schedules(hospital_id,id,exam_revision_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,recorded_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_radiology.transport_links (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    request_id uuid NOT NULL,
    schedule_id uuid NOT NULL,
    patient_id uuid NOT NULL,
    encounter_id uuid NOT NULL,
    transport_request_id uuid NOT NULL UNIQUE,
    transport_revision integer NOT NULL CHECK (transport_revision>0),
    leg hospitalflow_radiology.transport_leg NOT NULL,
    linked_by_staff_id uuid NOT NULL,
    linked_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,schedule_id,id),
    UNIQUE (hospital_id,schedule_id,leg),
    FOREIGN KEY (hospital_id,request_id,schedule_id) REFERENCES hospitalflow_radiology.schedules(hospital_id,request_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,request_id,patient_id,encounter_id) REFERENCES hospitalflow_radiology.requests(hospital_id,id,patient_id,encounter_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,patient_id,encounter_id,transport_request_id) REFERENCES hospitalflow_workflow.service_requests(hospital_id,patient_id,encounter_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,transport_request_id,transport_revision) REFERENCES hospitalflow_transport.plans(hospital_id,request_id,revision) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,linked_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_radiology.arrivals (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    schedule_id uuid NOT NULL,
    exam_revision_id uuid NOT NULL,
    transport_link_id uuid,
    received_by_staff_id uuid NOT NULL,
    arrived_at timestamptz(3) NOT NULL,
    UNIQUE (hospital_id,schedule_id),
    FOREIGN KEY (hospital_id,schedule_id,exam_revision_id) REFERENCES hospitalflow_radiology.schedules(hospital_id,id,exam_revision_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,schedule_id,transport_link_id) REFERENCES hospitalflow_radiology.transport_links(hospital_id,schedule_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,received_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (isfinite(arrived_at))
);

CREATE TABLE hospitalflow_radiology.executions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    request_id uuid NOT NULL,
    item_id uuid NOT NULL UNIQUE,
    schedule_id uuid NOT NULL UNIQUE,
    room_id uuid NOT NULL,
    operator_staff_id uuid NOT NULL,
    state hospitalflow_radiology.execution_state NOT NULL DEFAULT 'RUNNING',
    started_at timestamptz(3) NOT NULL,
    ended_at timestamptz(3),
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,item_id,id),
    FOREIGN KEY (hospital_id,request_id,item_id,schedule_id,room_id,operator_staff_id) REFERENCES hospitalflow_radiology.schedules(hospital_id,request_id,item_id,id,room_id,operator_staff_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((state='RUNNING')=(ended_at IS NULL)),
    CHECK (ended_at IS NULL OR ended_at>=started_at)
);
CREATE UNIQUE INDEX radiology_room_active ON hospitalflow_radiology.executions(hospital_id,room_id) WHERE state<>'COMPLETED';
CREATE UNIQUE INDEX radiology_staff_active ON hospitalflow_radiology.executions(hospital_id,operator_staff_id) WHERE state<>'COMPLETED';

CREATE TABLE hospitalflow_radiology.study_references (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    execution_id uuid NOT NULL,
    source_system varchar(32) NOT NULL CHECK (source_system COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,31}$'),
    accession varchar(48) NOT NULL CHECK (accession COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_-]{0,47}$'),
    external_id varchar(80) CHECK (external_id COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$'),
    study_uid varchar(64) CHECK (study_uid COLLATE "C" ~ '^(0|[1-9][0-9]*)(\.(0|[1-9][0-9]*))+$'),
    registered_by_staff_id uuid NOT NULL,
    registered_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,execution_id,id),
    UNIQUE (hospital_id,source_system,accession),
    UNIQUE (hospital_id,source_system,external_id),
    UNIQUE (hospital_id,study_uid),
    FOREIGN KEY (hospital_id,execution_id) REFERENCES hospitalflow_radiology.executions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,registered_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((source_system='LOCAL')=(external_id IS NULL)),
    CHECK (source_system<>'LOCAL' OR study_uid IS NULL)
);

CREATE TABLE hospitalflow_radiology.reports (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    request_id uuid NOT NULL,
    item_id uuid NOT NULL UNIQUE,
    execution_id uuid NOT NULL UNIQUE,
    exam_revision_id uuid NOT NULL,
    latest_number integer NOT NULL DEFAULT 0 CHECK (latest_number>=0),
    effective_number integer CHECK (effective_number BETWEEN 1 AND latest_number),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,id,execution_id),
    FOREIGN KEY (hospital_id,request_id,item_id,exam_revision_id) REFERENCES hospitalflow_radiology.request_items(hospital_id,request_id,id,exam_revision_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,item_id,execution_id) REFERENCES hospitalflow_radiology.executions(hospital_id,item_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_radiology.report_versions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    report_id uuid NOT NULL,
    execution_id uuid NOT NULL,
    study_reference_id uuid,
    number integer NOT NULL CHECK (number>0),
    replaces_number integer,
    correction_reason hospitalflow_radiology.correction_reason,
    narrative varchar(8000) NOT NULL CHECK (narrative ~ '[^[:space:]]' AND translate(narrative,chr(10)||chr(13)||chr(9),'') !~ '[[:cntrl:]]'),
    recorded_by_staff_id uuid NOT NULL,
    recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,report_id,number),
    UNIQUE (hospital_id,report_id,number,id),
    FOREIGN KEY (hospital_id,report_id,execution_id) REFERENCES hospitalflow_radiology.reports(hospital_id,id,execution_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,execution_id,study_reference_id) REFERENCES hospitalflow_radiology.study_references(hospital_id,execution_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,recorded_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((replaces_number IS NULL)=(correction_reason IS NULL)),
    CHECK (replaces_number IS NULL OR replaces_number<number)
);

CREATE TABLE hospitalflow_radiology.report_submissions (
    version_id uuid PRIMARY KEY,
    hospital_id uuid NOT NULL,
    task_id uuid,
    workflow_verification_id uuid UNIQUE,
    submitted_by_staff_id uuid NOT NULL,
    submitted_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,version_id),
    FOREIGN KEY (hospital_id,version_id) REFERENCES hospitalflow_radiology.report_versions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,task_id,workflow_verification_id) REFERENCES hospitalflow_workflow.task_verifications(hospital_id,task_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,submitted_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((task_id IS NULL)=(workflow_verification_id IS NULL))
);

CREATE TABLE hospitalflow_radiology.report_verifications (
    version_id uuid PRIMARY KEY,
    hospital_id uuid NOT NULL,
    approved boolean NOT NULL,
    rejection_reason hospitalflow_radiology.verification_rejection,
    verified_by_staff_id uuid NOT NULL,
    verified_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,version_id,approved),
    FOREIGN KEY (hospital_id,version_id) REFERENCES hospitalflow_radiology.report_submissions(hospital_id,version_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,verified_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (approved=(rejection_reason IS NULL))
);

CREATE TABLE hospitalflow_radiology.report_releases (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    report_id uuid NOT NULL,
    version_id uuid NOT NULL UNIQUE,
    number integer NOT NULL CHECK (number>0),
    approved boolean NOT NULL DEFAULT true CHECK (approved),
    important boolean NOT NULL,
    released_by_staff_id uuid NOT NULL,
    released_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,report_id,number),
    FOREIGN KEY (hospital_id,report_id,number,version_id) REFERENCES hospitalflow_radiology.report_versions(hospital_id,report_id,number,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,version_id,approved) REFERENCES hospitalflow_radiology.report_verifications(hospital_id,version_id,approved) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,released_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_radiology.acknowledgments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    release_id uuid NOT NULL,
    acknowledged_by_staff_id uuid NOT NULL,
    acknowledged_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,release_id,acknowledged_by_staff_id),
    FOREIGN KEY (hospital_id,release_id) REFERENCES hospitalflow_radiology.report_releases(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,acknowledged_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
ALTER TABLE hospitalflow_radiology.report_versions ADD CONSTRAINT radiology_correction_previous_release_fk
    FOREIGN KEY (hospital_id,report_id,replaces_number) REFERENCES hospitalflow_radiology.report_releases(hospital_id,report_id,number)
    ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE hospitalflow_radiology.reports ADD CONSTRAINT radiology_effective_release_fk
    FOREIGN KEY (hospital_id,id,effective_number) REFERENCES hospitalflow_radiology.report_releases(hospital_id,report_id,number)
    ON DELETE RESTRICT ON UPDATE RESTRICT;


INSERT INTO hospitalflow_workflow.request_categories(code,name,context_kind,requires_verification)
VALUES ('RADIOLOGY_REQUEST','Radiology request','PATIENT',true);

ALTER TABLE hospitalflow_workflow.workflow_events DROP CONSTRAINT workflow_events_domain_source_check;
ALTER TABLE hospitalflow_workflow.workflow_events ADD CONSTRAINT workflow_events_domain_source_check
    CHECK ((request_id IS NULL)=(event_type LIKE 'appointment.%' OR event_type LIKE 'ambulance.%'
        OR event_type LIKE 'emergency.%' OR event_type LIKE 'cleaning.config.%' OR event_type LIKE 'transport.config.%'
        OR event_type LIKE 'equipment.%' OR event_type LIKE 'laboratory.catalog.%' OR event_type LIKE 'radiology.catalog.%'));

CREATE FUNCTION hospitalflow_radiology.managed_request(h uuid,request_key uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (SELECT 1 FROM hospitalflow_workflow.service_requests r
        JOIN hospitalflow_workflow.request_categories c ON c.id=r.category_id
        WHERE r.hospital_id=h AND r.id=request_key AND c.code='RADIOLOGY_REQUEST');
$$;

CREATE FUNCTION hospitalflow_radiology.radiology_permission(h uuid,staff_key uuid,dept uuid,permission_code text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_coordination.has_staff_permission(h,staff_key,'RADIOLOGY_STAFF',permission_code)
        AND hospitalflow_appointments.in_department(h,staff_key,dept);
$$;

CREATE FUNCTION hospitalflow_radiology.authorize(allowed boolean)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF allowed IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'Radiology operation denied.' USING ERRCODE='42501';
    END IF;
END;
$$;

CREATE FUNCTION hospitalflow_radiology.require_state(allowed boolean,message text)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF allowed IS DISTINCT FROM true THEN
        RAISE EXCEPTION '%',message USING ERRCODE='23514';
    END IF;
END;
$$;

CREATE FUNCTION hospitalflow_radiology.require_version(actual integer,expected integer)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF actual IS NULL OR expected IS DISTINCT FROM actual THEN
        RAISE EXCEPTION 'Radiology version conflict.' USING ERRCODE='40001';
    END IF;
END;
$$;

CREATE FUNCTION hospitalflow_radiology.event(
    h uuid,order_key uuid,resource uuid,kind text,facts jsonb DEFAULT '{}'::jsonb
) RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE event_key uuid;
BEGIN
    INSERT INTO hospitalflow_workflow.workflow_events(hospital_id,request_id,resource_id,actor_auth_user_id,event_type,details)
    VALUES (h,order_key,resource,hospitalflow_iam.auth_subject(),'radiology.'||kind,
        facts||jsonb_build_object('transaction',pg_current_xact_id()::text)) RETURNING id INTO event_key;
    INSERT INTO hospitalflow_workflow.outbox(event_id,hospital_id,event_type,payload)
    VALUES (event_key,h,'radiology.'||kind,jsonb_strip_nulls(jsonb_build_object('requestId',order_key,'resourceId',resource,
        'versionId',CASE WHEN kind IN ('report.released','report.important_notice') THEN facts->>'versionId' END)));
END;
$$;

CREATE FUNCTION hospitalflow_radiology.care_actor(h uuid,encounter_key uuid,dept uuid,roles text[],p text)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_cleaning.staff_actor(h,dept,roles,p);
BEGIN
    PERFORM 1 FROM hospitalflow_care.care_team_assignments a
    WHERE a.hospital_id=h AND a.encounter_id=encounter_key AND a.staff_id=actor AND a.ended_at IS NULL FOR SHARE;
    PERFORM hospitalflow_radiology.authorize(FOUND AND hospitalflow_care.can_care(h,encounter_key,'encounter.read.assigned'));
    RETURN actor;
END;
$$;

CREATE FUNCTION hospitalflow_radiology.care_can_read(o hospitalflow_radiology.requests,permission_code text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_care.can_care(o.hospital_id,o.encounter_id,'encounter.read.assigned') AND EXISTS (
        SELECT 1 FROM unnest(ARRAY['DOCTOR','NURSE','HEAD_NURSE']) a(role_code)
        WHERE hospitalflow_coordination.has_staff_permission(o.hospital_id,hospitalflow_care.current_staff(o.hospital_id),
            a.role_code,permission_code)
    );
$$;

CREATE FUNCTION hospitalflow_radiology.lock_encounter(h uuid,patient_key uuid,encounter_key uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_radiology.authorize(hospitalflow_care.current_staff(h) IS NOT NULL);
    PERFORM 1 FROM hospitalflow_care.encounters e
    JOIN hospitalflow_care.patients p ON p.hospital_id=e.hospital_id AND p.id=e.patient_id
    WHERE e.hospital_id=h AND e.id=encounter_key AND e.patient_id=patient_key AND e.status='ACTIVE' AND p.status='ACTIVE'
    FOR UPDATE OF e FOR SHARE OF p;
    PERFORM hospitalflow_radiology.require_state(FOUND,'Radiology work requires the matching active patient and encounter.');
END;
$$;

CREATE FUNCTION hospitalflow_radiology.lock_request(h uuid,order_key uuid)
RETURNS hospitalflow_radiology.requests LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE o hospitalflow_radiology.requests%ROWTYPE;
BEGIN
    SELECT * INTO o FROM hospitalflow_radiology.requests WHERE hospital_id=h AND id=order_key;
    PERFORM hospitalflow_radiology.authorize(o.id IS NOT NULL AND (
        hospitalflow_radiology.care_can_read(o,'radiology.request.read')
        OR hospitalflow_radiology.radiology_permission(h,hospitalflow_care.current_staff(h),o.department_id,'radiology.request.read')
    ));
    PERFORM hospitalflow_radiology.lock_encounter(h,o.patient_id,o.encounter_id);
    PERFORM hospitalflow_workflow.lock_request(h,o.id);
    SELECT * INTO STRICT o FROM hospitalflow_radiology.requests WHERE hospital_id=h AND id=order_key FOR UPDATE;
    RETURN o;
END;
$$;

CREATE FUNCTION hospitalflow_radiology.require_open(o hospitalflow_radiology.requests)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_radiology.require_state(EXISTS (
        SELECT 1 FROM hospitalflow_workflow.service_requests r WHERE r.hospital_id=o.hospital_id AND r.id=o.id AND r.status='OPEN'
    ),'The radiology request is terminal.');
END;
$$;

CREATE FUNCTION hospitalflow_radiology.get_item(h uuid,item_key uuid)
RETURNS hospitalflow_radiology.request_items LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_radiology.request_items%ROWTYPE;
BEGIN
    SELECT * INTO i FROM hospitalflow_radiology.request_items WHERE hospital_id=h AND id=item_key;
    PERFORM hospitalflow_radiology.authorize(i.id IS NOT NULL);
    RETURN i;
END;
$$;

CREATE FUNCTION hospitalflow_radiology.task(i hospitalflow_radiology.request_items)
RETURNS hospitalflow_workflow.tasks LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT t FROM hospitalflow_workflow.tasks t WHERE t.hospital_id=i.hospital_id AND t.request_id=i.request_id AND t.id=i.task_id;
$$;

CREATE FUNCTION hospitalflow_radiology.touch(o hospitalflow_radiology.requests)
RETURNS void LANGUAGE sql SET search_path = pg_catalog, pg_temp AS $$
    UPDATE hospitalflow_radiology.requests SET version=version+1 WHERE hospital_id=o.hospital_id AND id=o.id;
$$;

CREATE FUNCTION hospitalflow_radiology.radiology_actor(o hospitalflow_radiology.requests,permission_code text)
RETURNS uuid LANGUAGE sql SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_cleaning.staff_actor(o.hospital_id,o.department_id,ARRAY['RADIOLOGY_STAFF'],permission_code);
$$;

CREATE FUNCTION hospitalflow_radiology.read_request_context(h uuid,order_key uuid,permission_code text)
RETURNS hospitalflow_radiology.requests LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE o hospitalflow_radiology.requests%ROWTYPE;
BEGIN
    SELECT * INTO o FROM hospitalflow_radiology.requests WHERE hospital_id=h AND id=order_key;
    PERFORM hospitalflow_radiology.authorize(o.id IS NOT NULL AND (
        hospitalflow_radiology.care_can_read(o,permission_code)
        OR hospitalflow_radiology.radiology_permission(h,hospitalflow_care.current_staff(h),o.department_id,permission_code)
    ));
    RETURN o;
END;
$$;

CREATE FUNCTION hospitalflow_radiology.workflow_manager(r hospitalflow_workflow.service_requests,permission_code text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN permission_code='workflow.task.cancel' THEN
        hospitalflow_radiology.radiology_permission(r.hospital_id,hospitalflow_care.current_staff(r.hospital_id),
            r.destination_department_id,'radiology.request.review')
        OR (hospitalflow_coordination.has_staff_permission(r.hospital_id,hospitalflow_care.current_staff(r.hospital_id),'DOCTOR','radiology.request.cancel')
            AND hospitalflow_appointments.in_department(r.hospital_id,hospitalflow_care.current_staff(r.hospital_id),r.source_department_id)
            AND hospitalflow_care.can_care(r.hospital_id,r.encounter_id,'encounter.read.assigned'))
        ELSE hospitalflow_radiology.radiology_permission(r.hospital_id,hospitalflow_care.current_staff(r.hospital_id),r.destination_department_id,
            CASE permission_code
                WHEN 'workflow.task.assign' THEN 'radiology.examination.assign'
                WHEN 'workflow.task.reassign' THEN 'radiology.examination.assign'
                WHEN 'workflow.task.verify' THEN 'radiology.report.verify'
                WHEN 'workflow.request.complete' THEN 'radiology.request.complete'
                WHEN 'workflow.request.cancel' THEN 'radiology.request.complete'
            END) END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_cleaning.require_generic_request(h uuid, request_key uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_cleaning.authorize(NOT hospitalflow_cleaning.managed_request(h,request_key)
        AND NOT hospitalflow_transport.managed_request(h,request_key)
        AND NOT hospitalflow_equipment.managed_request(h,request_key)
        AND NOT hospitalflow_laboratory.managed_request(h,request_key)
        AND NOT hospitalflow_radiology.managed_request(h,request_key));
END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_workflow.guard_request_creation()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NEW.status <> 'OPEN' OR NEW.version <> 0 OR NEW.priority <> 'NORMAL' OR NOT EXISTS (
        SELECT 1 FROM hospitalflow_workflow.request_categories c WHERE c.id = NEW.category_id AND c.active
          AND ((c.code = 'CLEANING' AND c.context_kind = 'OPERATIONAL' AND NEW.patient_id IS NULL
                    AND NEW.encounter_id IS NULL AND NEW.room_id IS NOT NULL)
            OR (c.code = 'HYGIENE_CLEANING' AND c.context_kind = 'OPERATIONAL'
                    AND NEW.patient_id IS NULL AND NEW.encounter_id IS NULL AND NEW.room_id IS NOT NULL
                    AND NEW.source_department_id IS NULL AND NEW.destination_department_id IS NOT NULL)
            OR (c.code = 'INTERNAL_TRANSPORT' AND c.context_kind = 'PATIENT'
                    AND NEW.patient_id IS NOT NULL AND NEW.encounter_id IS NOT NULL AND NEW.room_id IS NOT NULL
                    AND NEW.source_department_id IS NOT NULL AND NEW.destination_department_id IS NULL)
            OR (c.code = 'EQUIPMENT_MAINTENANCE' AND c.context_kind = 'OPERATIONAL'
                    AND NEW.patient_id IS NULL AND NEW.encounter_id IS NULL AND NEW.room_id IS NULL
                    AND NEW.source_department_id IS NOT NULL AND NEW.destination_department_id IS NULL)
            OR (c.code = 'LABORATORY_ORDER' AND c.context_kind = 'PATIENT'
                    AND NEW.patient_id IS NOT NULL AND NEW.encounter_id IS NOT NULL AND NEW.room_id IS NULL
                    AND NEW.source_department_id IS NOT NULL AND NEW.destination_department_id IS NOT NULL)
            OR (c.code = 'RADIOLOGY_REQUEST' AND c.context_kind = 'PATIENT'
                    AND NEW.patient_id IS NOT NULL AND NEW.encounter_id IS NOT NULL AND NEW.room_id IS NULL
                    AND NEW.source_department_id IS NOT NULL AND NEW.destination_department_id IS NOT NULL)
            OR (c.code = 'PATIENT_ASSISTANCE' AND c.context_kind = 'PATIENT' AND NEW.patient_id IS NOT NULL
                    AND NEW.encounter_id IS NOT NULL AND NEW.source_department_id IS NULL AND NEW.destination_department_id IS NULL))
    ) THEN RAISE EXCEPTION 'Invalid request category, context or initial state.' USING ERRCODE = '23514'; END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_workflow.read_task(h uuid, task_key uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (SELECT 1 FROM hospitalflow_workflow.tasks t
      JOIN hospitalflow_workflow.service_requests r ON r.id = t.request_id
      WHERE t.hospital_id = h AND t.id = task_key
        AND NOT hospitalflow_cleaning.managed_request(h,r.id)
        AND NOT hospitalflow_transport.managed_request(h,r.id)
        AND NOT hospitalflow_equipment.managed_request(h,r.id)
          AND NOT hospitalflow_laboratory.managed_request(h,r.id)
          AND NOT hospitalflow_radiology.managed_request(h,r.id)
        AND hospitalflow_iam.has_hospital_permission(h, 'workflow.task.read.assigned')
        AND (hospitalflow_workflow.can_manage(r, 'workflow.task.assign') OR hospitalflow_workflow.assigned_actor(r, t)));
$$;

CREATE OR REPLACE FUNCTION hospitalflow_workflow.read_request(h uuid, request_key uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (
        SELECT 1 FROM hospitalflow_workflow.service_requests r
        WHERE r.hospital_id = h AND r.id = request_key
          AND NOT hospitalflow_cleaning.managed_request(h,r.id)
          AND NOT hospitalflow_transport.managed_request(h,r.id)
          AND NOT hospitalflow_equipment.managed_request(h,r.id)
          AND NOT hospitalflow_laboratory.managed_request(h,r.id)
          AND NOT hospitalflow_radiology.managed_request(h,r.id)
          AND (
            (r.originator_membership_id = hospitalflow_workflow.member(h)
              AND hospitalflow_iam.has_hospital_permission(h, 'workflow.request.read.self')
              AND (r.patient_id IS NULL OR hospitalflow_workflow.linked_patient(h, r.patient_id)
                   OR hospitalflow_care.can_care(h, r.encounter_id, 'encounter.read.assigned')))
            OR (hospitalflow_iam.has_hospital_permission(h, 'workflow.request.read.assigned')
                AND (hospitalflow_workflow.can_manage(r, 'workflow.task.assign')
                    OR EXISTS (SELECT 1 FROM hospitalflow_workflow.tasks t WHERE t.hospital_id = h AND t.request_id = r.id
                        AND hospitalflow_workflow.assigned_actor(r, t))))
          )
    );
$$;

CREATE OR REPLACE FUNCTION hospitalflow_workflow.can_manage(r hospitalflow_workflow.service_requests, permission text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN hospitalflow_transport.managed_request(r.hospital_id,r.id)
        THEN hospitalflow_transport.workflow_manager(r,permission)
        WHEN hospitalflow_equipment.managed_request(r.hospital_id,r.id)
        THEN hospitalflow_equipment.workflow_manager(r,permission)
        WHEN hospitalflow_laboratory.managed_request(r.hospital_id,r.id)
        THEN hospitalflow_laboratory.workflow_manager(r,permission)
        WHEN hospitalflow_radiology.managed_request(r.hospital_id,r.id)
        THEN hospitalflow_radiology.workflow_manager(r,permission)
        ELSE hospitalflow_iam.has_hospital_permission(r.hospital_id,permission) AND hospitalflow_workflow.manage_scope(r) END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_workflow.eligible_staff(
    r hospitalflow_workflow.service_requests,t hospitalflow_workflow.tasks,staff_key uuid
) RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN hospitalflow_transport.managed_request(r.hospital_id,r.id)
        THEN hospitalflow_transport.eligible_worker(r.hospital_id,staff_key,t.department_id)
        WHEN hospitalflow_equipment.managed_request(r.hospital_id,r.id)
        THEN hospitalflow_equipment.worker_eligible(r.hospital_id,staff_key,t.department_id,'maintenance.task.execute')
        WHEN hospitalflow_laboratory.managed_request(r.hospital_id,r.id)
        THEN hospitalflow_laboratory.lab_permission(r.hospital_id,staff_key,t.department_id,'laboratory.processing.execute')
        WHEN hospitalflow_radiology.managed_request(r.hospital_id,r.id)
        THEN hospitalflow_radiology.radiology_permission(r.hospital_id,staff_key,t.department_id,'radiology.examination.execute')
        WHEN EXISTS (SELECT 1 FROM hospitalflow_coordination.reviews c WHERE c.doctor_task_id=t.id)
        THEN hospitalflow_coordination.eligible_doctor(r,staff_key)
        ELSE hospitalflow_workflow.ordinary_eligible_staff(r,t,staff_key) AND (
            NOT EXISTS (SELECT 1 FROM hospitalflow_coordination.follow_ups f WHERE f.task_id=t.id)
            OR hospitalflow_coordination.has_staff_permission(r.hospital_id,staff_key,'NURSE','nursing.follow.up.execute')
            OR hospitalflow_coordination.has_staff_permission(r.hospital_id,staff_key,'HEAD_NURSE','nursing.follow.up.execute')
        ) END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_transport.worker_permission(
    r hospitalflow_workflow.service_requests,transport_permission text,generic_permission text
) RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN hospitalflow_transport.managed_request(r.hospital_id,r.id)
        THEN hospitalflow_coordination.has_staff_permission(r.hospital_id,hospitalflow_care.current_staff(r.hospital_id),
            'TRANSPORT_STAFF',transport_permission)
        WHEN hospitalflow_equipment.managed_request(r.hospital_id,r.id)
        THEN hospitalflow_equipment.worker_eligible(r.hospital_id,hospitalflow_care.current_staff(r.hospital_id),
            r.source_department_id,CASE WHEN generic_permission='workflow.task.execute' THEN 'maintenance.task.execute'
                ELSE 'maintenance.task.accept' END)
        WHEN hospitalflow_laboratory.managed_request(r.hospital_id,r.id)
        THEN hospitalflow_laboratory.lab_permission(r.hospital_id,hospitalflow_care.current_staff(r.hospital_id),
            r.destination_department_id,CASE WHEN generic_permission='workflow.task.execute' THEN 'laboratory.processing.execute'
                ELSE 'laboratory.processing.accept' END)
        WHEN hospitalflow_radiology.managed_request(r.hospital_id,r.id)
        THEN hospitalflow_radiology.radiology_permission(r.hospital_id,hospitalflow_care.current_staff(r.hospital_id),
            r.destination_department_id,CASE WHEN generic_permission='workflow.task.execute' THEN 'radiology.examination.execute'
                ELSE 'radiology.examination.accept' END)
        ELSE hospitalflow_iam.has_hospital_permission(r.hospital_id,generic_permission) END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_workflow.ready_to_close(r hospitalflow_workflow.service_requests)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT (r.status = 'CANCELLED' OR EXISTS (
        SELECT 1 FROM hospitalflow_workflow.tasks t WHERE t.hospital_id = r.hospital_id AND t.request_id = r.id AND t.required
    )) AND NOT EXISTS (
        SELECT 1 FROM hospitalflow_workflow.tasks t WHERE t.hospital_id = r.hospital_id AND t.request_id = r.id AND
          (t.status NOT IN ('COMPLETED','CANCELLED') OR (r.status = 'COMPLETED' AND t.required AND t.status <> 'COMPLETED'
                AND NOT (t.status='CANCELLED' AND (EXISTS (
                    SELECT 1 FROM hospitalflow_laboratory.order_items i WHERE i.hospital_id=r.hospital_id
                        AND i.order_id=r.id AND i.task_id=t.id AND i.cancelled_at IS NOT NULL
                ) OR EXISTS (
                    SELECT 1 FROM hospitalflow_radiology.request_items i WHERE i.hospital_id=r.hospital_id
                        AND i.request_id=r.id AND i.task_id=t.id AND i.disposition IS NOT NULL
                ))))
           OR EXISTS (SELECT 1 FROM hospitalflow_workflow.task_escalations x WHERE x.hospital_id = r.hospital_id AND x.task_id = t.id AND x.resolved_at IS NULL)
           OR EXISTS (SELECT 1 FROM hospitalflow_workflow.task_assignments a WHERE a.hospital_id = r.hospital_id AND a.task_id = t.id AND a.ended_at IS NULL)
           OR EXISTS (SELECT 1 FROM hospitalflow_workflow.task_verifications v WHERE v.hospital_id = r.hospital_id AND v.task_id = t.id AND v.status = 'PENDING'))
    );
$$;

CREATE FUNCTION hospitalflow_radiology.guard_task()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT hospitalflow_radiology.managed_request(NEW.hospital_id,NEW.request_id) THEN RETURN NEW; END IF;
    PERFORM hospitalflow_radiology.require_state(left(NEW.code,4)='RAD_' AND NEW.required AND NEW.requires_verification
        AND EXISTS (SELECT 1 FROM hospitalflow_radiology.requests r WHERE r.hospital_id=NEW.hospital_id
            AND r.id=NEW.request_id AND r.department_id=NEW.department_id),'Invalid radiology workflow task.');
    IF NEW.status='CANCELLED' THEN
        PERFORM hospitalflow_radiology.require_state(EXISTS (SELECT 1 FROM hospitalflow_radiology.request_items i
            WHERE i.hospital_id=NEW.hospital_id AND i.request_id=NEW.request_id AND i.task_id=NEW.id
                AND i.disposition IS NOT NULL),'An explicit radiology disposition is required.');
    ELSIF NEW.status='PENDING_VERIFICATION' THEN
        PERFORM hospitalflow_radiology.require_state(EXISTS (SELECT 1 FROM hospitalflow_radiology.report_submissions s
            JOIN hospitalflow_workflow.task_verifications v ON v.id=s.workflow_verification_id
                AND v.hospital_id=s.hospital_id AND v.task_id=s.task_id AND v.status='PENDING'
            WHERE s.hospital_id=NEW.hospital_id AND s.task_id=NEW.id),'Exact report submission evidence is required.');
    ELSIF NEW.status='COMPLETED' THEN
        PERFORM hospitalflow_radiology.require_state(EXISTS (SELECT 1 FROM hospitalflow_radiology.request_items i
            JOIN hospitalflow_radiology.reports r ON r.hospital_id=i.hospital_id AND r.item_id=i.id
            WHERE i.hospital_id=NEW.hospital_id AND i.request_id=NEW.request_id AND i.task_id=NEW.id
                AND r.effective_number IS NOT NULL),'Radiology release evidence is required.');
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER radiology_task_guard BEFORE INSERT OR UPDATE ON hospitalflow_workflow.tasks
FOR EACH ROW EXECUTE FUNCTION hospitalflow_radiology.guard_task();

CREATE FUNCTION hospitalflow_radiology.qualified(h uuid,staff_key uuid,revision_key uuid,dept uuid,permission_code text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_radiology.radiology_permission(h,staff_key,dept,permission_code) AND EXISTS (
        SELECT 1 FROM hospitalflow_radiology.exam_revisions r
        JOIN hospitalflow_care.professional_specializations s ON s.hospital_id=r.hospital_id
            AND s.id=r.clinical_specialization_id AND s.active
        JOIN hospitalflow_care.staff_specializations x ON x.hospital_id=s.hospital_id AND x.specialization_id=s.id
        WHERE r.hospital_id=h AND r.id=revision_key AND x.staff_id=staff_key AND x.ended_at IS NULL
    );
$$;

CREATE FUNCTION hospitalflow_radiology.lock_qualification(h uuid,staff_key uuid,revision_key uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM 1 FROM hospitalflow_radiology.exam_revisions r
    JOIN hospitalflow_care.professional_specializations s ON s.hospital_id=r.hospital_id
        AND s.id=r.clinical_specialization_id AND s.active
    JOIN hospitalflow_care.staff_specializations x ON x.hospital_id=s.hospital_id AND x.specialization_id=s.id
    WHERE r.hospital_id=h AND r.id=revision_key AND x.staff_id=staff_key AND x.ended_at IS NULL FOR SHARE OF s,x;
    PERFORM hospitalflow_radiology.authorize(FOUND);
END;
$$;

CREATE FUNCTION hospitalflow_radiology.professional(r hospitalflow_radiology.requests,i hospitalflow_radiology.request_items,permission_code text)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE staff_key uuid := hospitalflow_radiology.radiology_actor(r,permission_code);
BEGIN
    PERFORM hospitalflow_radiology.lock_qualification(r.hospital_id,staff_key,i.exam_revision_id);
    RETURN staff_key;
END;
$$;


CREATE FUNCTION hospitalflow_radiology.configure_examination(h uuid,dept uuid,code_value text,enabled boolean,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE t hospitalflow_radiology.examination_types%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_equipment.actor(h,dept,ARRAY['HOSPITAL_ADMIN','DEPARTMENT_ADMIN'],'radiology.catalog.manage');
    PERFORM hospitalflow_equipment.lock_department(h,dept);
    SELECT * INTO t FROM hospitalflow_radiology.examination_types WHERE hospital_id=h AND department_id=dept AND code=code_value FOR UPDATE;
    result := hospitalflow_workflow.claim(h,'radiology_type_config',retry_key,jsonb_build_array(dept,code_value,enabled,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_radiology.require_version(COALESCE(t.version,0),expected);
    IF t.id IS NULL THEN
        INSERT INTO hospitalflow_radiology.examination_types(hospital_id,department_id,code,active)
        VALUES(h,dept,code_value,enabled) RETURNING * INTO t;
    ELSE
        UPDATE hospitalflow_radiology.examination_types SET active=enabled,version=version+1 WHERE id=t.id RETURNING * INTO t;
    END IF;
    PERFORM hospitalflow_radiology.event(h,NULL,t.id,'catalog.configured',jsonb_build_object('active',t.active,'version',t.version));
    RETURN hospitalflow_workflow.retain_result(h,'radiology_type_config',retry_key,t.id);
END;
$$;

CREATE FUNCTION hospitalflow_radiology.publish_examination(
    h uuid,type_key uuid,label_value text,modality_value hospitalflow_radiology.modality,duration_seconds integer,
    category_value hospitalflow_equipment.category_code,capability_value hospitalflow_equipment.capability_code,
    specialization_key uuid,study_required boolean,requirements jsonb,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE t hospitalflow_radiology.examination_types%ROWTYPE;
    actor uuid;
    revision_no integer;
    definition jsonb;
    result uuid;
BEGIN
    SELECT * INTO t FROM hospitalflow_radiology.examination_types WHERE hospital_id=h AND id=type_key;
    PERFORM hospitalflow_radiology.authorize(t.id IS NOT NULL);
    actor := hospitalflow_equipment.actor(h,t.department_id,ARRAY['HOSPITAL_ADMIN','DEPARTMENT_ADMIN'],'radiology.catalog.manage');
    PERFORM hospitalflow_equipment.lock_department(h,t.department_id);
    SELECT * INTO STRICT t FROM hospitalflow_radiology.examination_types WHERE hospital_id=h AND id=type_key FOR UPDATE;
    result := hospitalflow_workflow.claim(h,'radiology_type_publish',retry_key,jsonb_build_array(
        type_key,label_value,modality_value,duration_seconds,category_value,capability_value,specialization_key,study_required,requirements,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_radiology.require_version(t.version,expected);
    PERFORM hospitalflow_radiology.require_state(t.active AND duration_seconds BETWEEN 1 AND 86400
        AND capability_value=hospitalflow_equipment.default_capability(category_value)
        AND EXISTS (SELECT 1 FROM hospitalflow_equipment.categories c WHERE c.hospital_id=h AND c.code=category_value AND c.active)
        AND study_required IS NOT NULL,'An active definition, finite duration and applicable equipment capability are required.');
    PERFORM 1 FROM hospitalflow_care.professional_specializations s WHERE s.hospital_id=h AND s.id=specialization_key AND s.active FOR SHARE;
    PERFORM hospitalflow_radiology.require_state(FOUND,'An active local clinical specialization is required.');
    PERFORM hospitalflow_radiology.require_state(jsonb_typeof(requirements)='array','Preparation definitions must be an array.');
    PERFORM hospitalflow_radiology.require_state(jsonb_array_length(requirements)<=32,'Too many preparation requirements.');
    SELECT COALESCE(max(v.revision),0)+1 INTO revision_no FROM hospitalflow_radiology.exam_revisions v
    WHERE v.hospital_id=h AND v.type_id=t.id;
    INSERT INTO hospitalflow_radiology.exam_revisions(hospital_id,type_id,revision,label,modality,duration_seconds,equipment_category,
        equipment_capability,clinical_specialization_id,requires_study,published_by_staff_id)
    VALUES(h,t.id,revision_no,label_value,modality_value,duration_seconds,category_value,capability_value,specialization_key,study_required,actor)
    RETURNING id INTO result;
    FOR definition IN SELECT value FROM jsonb_array_elements(requirements) LOOP
        PERFORM hospitalflow_radiology.require_state(jsonb_typeof(definition)='object'
            AND definition-ARRAY['code','label','required','validityMinutes']='{}'::jsonb
            AND jsonb_typeof(definition->'code')='string' AND jsonb_typeof(definition->'label')='string'
            AND jsonb_typeof(definition->'required')='boolean'
            AND (NOT (definition ? 'validityMinutes') OR (jsonb_typeof(definition->'validityMinutes')='number'
                AND definition->>'validityMinutes' ~ '^[1-9][0-9]{0,4}$')),
            'Invalid preparation definition.');
        INSERT INTO hospitalflow_radiology.preparation_requirements(hospital_id,exam_revision_id,code,label,required,validity_minutes)
        VALUES(h,result,definition->>'code',definition->>'label',(definition->>'required')::boolean,(definition->>'validityMinutes')::integer);
    END LOOP;
    UPDATE hospitalflow_radiology.examination_types SET version=version+1 WHERE id=t.id;
    PERFORM hospitalflow_radiology.event(h,NULL,result,'catalog.published',jsonb_build_object('typeId',t.id,'revision',revision_no));
    RETURN hospitalflow_workflow.retain_result(h,'radiology_type_publish',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_radiology.insert_item(r hospitalflow_radiology.requests,type_key uuid)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE t hospitalflow_radiology.examination_types%ROWTYPE;
    v hospitalflow_radiology.exam_revisions%ROWTYPE;
    task_key uuid;
    item_key uuid;
BEGIN
    SELECT * INTO t FROM hospitalflow_radiology.examination_types WHERE hospital_id=r.hospital_id AND department_id=r.department_id
        AND id=type_key AND active FOR SHARE;
    SELECT * INTO v FROM hospitalflow_radiology.exam_revisions WHERE hospital_id=r.hospital_id AND type_id=t.id ORDER BY revision DESC LIMIT 1;
    PERFORM hospitalflow_radiology.require_state(v.id IS NOT NULL,'Only a published active local examination may be ordered.');
    INSERT INTO hospitalflow_workflow.tasks(hospital_id,request_id,code,department_id,required,requires_verification,priority)
    SELECT r.hospital_id,r.id,'RAD_'||t.code,r.department_id,true,true,w.priority
    FROM hospitalflow_workflow.service_requests w WHERE w.hospital_id=r.hospital_id AND w.id=r.id RETURNING id INTO task_key;
    INSERT INTO hospitalflow_radiology.request_items(hospital_id,request_id,department_id,type_id,exam_revision_id,task_id)
    VALUES(r.hospital_id,r.id,r.department_id,t.id,v.id,task_key) RETURNING id INTO item_key;
    PERFORM hospitalflow_radiology.event(r.hospital_id,r.id,item_key,'request.item_added',jsonb_build_object('examRevisionId',v.id));
    RETURN item_key;
END;
$$;

CREATE FUNCTION hospitalflow_radiology.create_request(
    h uuid,patient_key uuid,encounter_key uuid,source_department uuid,radiology_department uuid,
    type_keys uuid[],priority_value hospitalflow_workflow.priority,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_radiology.requests%ROWTYPE;
    actor uuid;
    result uuid;
    type_key uuid;
BEGIN
    PERFORM hospitalflow_radiology.authorize(source_department IS NOT NULL
        AND hospitalflow_coordination.has_staff_permission(h,hospitalflow_care.current_staff(h),'DOCTOR','radiology.request.create')
        AND hospitalflow_appointments.in_department(h,hospitalflow_care.current_staff(h),source_department)
        AND hospitalflow_care.can_care(h,encounter_key,'encounter.read.assigned'));
    PERFORM hospitalflow_radiology.lock_encounter(h,patient_key,encounter_key);
    actor := hospitalflow_radiology.care_actor(h,encounter_key,source_department,ARRAY['DOCTOR'],'radiology.request.create');
    result := hospitalflow_workflow.claim(h,'radiology_request_create',retry_key,
        jsonb_build_array(patient_key,encounter_key,source_department,radiology_department,type_keys,priority_value));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_equipment.lock_department(h,radiology_department);
    PERFORM hospitalflow_radiology.require_state(priority_value IS NOT NULL AND array_ndims(type_keys)=1 AND cardinality(type_keys) BETWEEN 1 AND 32
        AND (SELECT count(DISTINCT x) FROM unnest(type_keys) u(x))=cardinality(type_keys),'Provide priority and between one and 32 distinct examinations.');
    INSERT INTO hospitalflow_workflow.service_requests(hospital_id,category_id,originator_membership_id,patient_id,encounter_id,
        source_department_id,destination_department_id)
    SELECT h,id,hospitalflow_workflow.member(h),patient_key,encounter_key,source_department,radiology_department
    FROM hospitalflow_workflow.request_categories WHERE code='RADIOLOGY_REQUEST' RETURNING id INTO result;
    INSERT INTO hospitalflow_radiology.requests(id,hospital_id,patient_id,encounter_id,source_department_id,department_id,ordered_by_staff_id)
    VALUES(result,h,patient_key,encounter_key,source_department,radiology_department,actor) RETURNING * INTO r;
    IF priority_value<>'NORMAL' THEN
        UPDATE hospitalflow_workflow.service_requests SET priority=priority_value,version=version+1 WHERE id=r.id;
    END IF;
    PERFORM hospitalflow_radiology.event(h,r.id,r.id,'request.created',jsonb_build_object('priority',priority_value));
    FOR type_key IN SELECT x FROM unnest(type_keys) u(x) ORDER BY x LOOP
        PERFORM hospitalflow_radiology.insert_item(r,type_key);
    END LOOP;
    RETURN hospitalflow_workflow.retain_result(h,'radiology_request_create',retry_key,r.id);
END;
$$;

CREATE FUNCTION hospitalflow_radiology.review_item(h uuid,item_key uuid,accepted boolean,reason hospitalflow_radiology.item_reason,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_radiology.request_items := hospitalflow_radiology.get_item(h,item_key);
    r hospitalflow_radiology.requests := hospitalflow_radiology.lock_request(h,i.request_id);
    actor uuid := hospitalflow_radiology.radiology_actor(r,'radiology.request.review');
    t hospitalflow_workflow.tasks := hospitalflow_radiology.task(i);
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'radiology_item_review',retry_key,jsonb_build_array(item_key,accepted,reason,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_radiology.require_open(r);
    PERFORM hospitalflow_radiology.require_version(r.version,expected);
    PERFORM hospitalflow_radiology.require_state(accepted=(reason IS NULL) AND t.status='PENDING' AND EXISTS (
        SELECT 1 FROM hospitalflow_radiology.request_items x WHERE x.id=i.id AND x.reviewed_at IS NULL AND x.disposition IS NULL
    ),'A pending item requires an explicit review decision and a reason when rejected.');
    IF accepted THEN
        UPDATE hospitalflow_radiology.request_items SET reviewed_at=clock_timestamp(),reviewed_by_staff_id=actor WHERE id=i.id;
    ELSE
        UPDATE hospitalflow_radiology.request_items SET reviewed_at=clock_timestamp(),reviewed_by_staff_id=actor,
            disposition='REJECTED',disposition_reason=reason,disposition_by_staff_id=actor,disposed_at=clock_timestamp() WHERE id=i.id;
        PERFORM hospitalflow_workflow.advance_task_internal(h,t.id,'CANCEL',t.version,gen_random_uuid());
    END IF;
    PERFORM hospitalflow_radiology.touch(r);
    PERFORM hospitalflow_radiology.event(h,r.id,i.id,CASE WHEN accepted THEN 'request.item_accepted' ELSE 'request.item_rejected' END,
        jsonb_strip_nulls(jsonb_build_object('reason',reason)));
    RETURN hospitalflow_workflow.retain_result(h,'radiology_item_review',retry_key,i.id);
END;
$$;

CREATE FUNCTION hospitalflow_radiology.cancel_item(h uuid,item_key uuid,reason hospitalflow_radiology.item_reason,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_radiology.request_items := hospitalflow_radiology.get_item(h,item_key);
    r hospitalflow_radiology.requests := hospitalflow_radiology.lock_request(h,i.request_id);
    actor uuid := hospitalflow_radiology.care_actor(h,r.encounter_id,r.source_department_id,ARRAY['DOCTOR'],'radiology.request.cancel');
    t hospitalflow_workflow.tasks := hospitalflow_radiology.task(i);
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'radiology_item_cancel',retry_key,jsonb_build_array(item_key,reason,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_radiology.require_open(r);
    PERFORM hospitalflow_radiology.require_version(r.version,expected);
    PERFORM hospitalflow_radiology.require_state(reason IS NOT NULL AND t.status IN ('PENDING','ASSIGNED','ACCEPTED')
        AND NOT EXISTS (SELECT 1 FROM hospitalflow_radiology.schedules s WHERE s.hospital_id=h AND s.item_id=i.id AND s.ended_at IS NULL),
        'Only unstarted work without an outstanding schedule may be cancelled.');
    UPDATE hospitalflow_radiology.request_items SET disposition='CANCELLED',disposition_reason=reason,
        disposition_by_staff_id=actor,disposed_at=clock_timestamp() WHERE id=i.id;
    PERFORM hospitalflow_workflow.advance_task_internal(h,t.id,'CANCEL',t.version,gen_random_uuid());
    PERFORM hospitalflow_radiology.touch(r);
    PERFORM hospitalflow_radiology.event(h,r.id,i.id,'request.item_cancelled',jsonb_build_object('reason',reason));
    RETURN hospitalflow_workflow.retain_result(h,'radiology_item_cancel',retry_key,i.id);
END;
$$;

CREATE FUNCTION hospitalflow_radiology.assign_operator(h uuid,item_key uuid,staff_key uuid,replace_active boolean,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_radiology.request_items := hospitalflow_radiology.get_item(h,item_key);
    r hospitalflow_radiology.requests := hospitalflow_radiology.lock_request(h,i.request_id);
    actor uuid := hospitalflow_radiology.radiology_actor(r,'radiology.examination.assign');
    t hospitalflow_workflow.tasks := hospitalflow_radiology.task(i);
    result uuid;
BEGIN
    PERFORM hospitalflow_radiology.authorize(actor<>staff_key);
    PERFORM hospitalflow_emergency.lock_role(h,staff_key,ARRAY['RADIOLOGY_STAFF'],'radiology.examination.execute');
    PERFORM hospitalflow_cleaning.lock_staff_department(h,staff_key,r.department_id);
    result := hospitalflow_workflow.claim(h,'radiology_operator_assign',retry_key,jsonb_build_array(item_key,staff_key,replace_active,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_radiology.require_open(r);
    PERFORM hospitalflow_radiology.require_version(r.version,expected);
    SELECT * INTO STRICT i FROM hospitalflow_radiology.request_items WHERE id=i.id;
    PERFORM hospitalflow_radiology.require_state(i.reviewed_at IS NOT NULL AND i.disposition IS NULL
        AND t.status IN ('PENDING','ASSIGNED','ACCEPTED') AND NOT EXISTS (
            SELECT 1 FROM hospitalflow_radiology.schedules s WHERE s.hospital_id=h AND s.item_id=i.id AND s.ended_at IS NULL
        ),'An accepted review without an outstanding schedule is required.');
    result := hospitalflow_workflow.assign_task_internal(h,t.id,staff_key,replace_active,t.version,gen_random_uuid());
    PERFORM hospitalflow_radiology.touch(r);
    PERFORM hospitalflow_radiology.event(h,r.id,result,'examination.operator_assigned');
    RETURN hospitalflow_workflow.retain_result(h,'radiology_operator_assign',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_radiology.respond_assignment(h uuid,item_key uuid,assignment_key uuid,accepted boolean,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_radiology.request_items := hospitalflow_radiology.get_item(h,item_key);
    r hospitalflow_radiology.requests := hospitalflow_radiology.lock_request(h,i.request_id);
    actor uuid := hospitalflow_radiology.radiology_actor(r,'radiology.examination.accept');
    t hospitalflow_workflow.tasks := hospitalflow_radiology.task(i);
    result uuid;
BEGIN
    PERFORM hospitalflow_radiology.authorize(EXISTS (
        SELECT 1 FROM hospitalflow_workflow.task_assignments a WHERE a.hospital_id=h AND a.task_id=t.id
            AND a.id=assignment_key AND a.staff_id=actor AND a.status<>'REVOKED'
    ));
    result := hospitalflow_workflow.claim(h,'radiology_operator_response',retry_key,jsonb_build_array(item_key,assignment_key,accepted,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_radiology.require_open(r);
    PERFORM hospitalflow_radiology.require_version(r.version,expected);
    result := hospitalflow_workflow.respond_assignment_internal(h,assignment_key,accepted,t.version,gen_random_uuid());
    PERFORM hospitalflow_radiology.touch(r);
    PERFORM hospitalflow_radiology.event(h,r.id,result,CASE WHEN accepted THEN 'examination.operator_accepted' ELSE 'examination.operator_declined' END);
    RETURN hospitalflow_workflow.retain_result(h,'radiology_operator_response',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_radiology.assign_reporter(h uuid,item_key uuid,staff_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_radiology.request_items := hospitalflow_radiology.get_item(h,item_key);
    r hospitalflow_radiology.requests := hospitalflow_radiology.lock_request(h,i.request_id);
    actor uuid := hospitalflow_radiology.radiology_actor(r,'radiology.report.assign');
    result uuid;
BEGIN
    PERFORM hospitalflow_radiology.authorize(actor<>staff_key);
    PERFORM hospitalflow_emergency.lock_role(h,staff_key,ARRAY['RADIOLOGY_STAFF'],'radiology.report.record');
    PERFORM hospitalflow_cleaning.lock_staff_department(h,staff_key,r.department_id);
    PERFORM hospitalflow_radiology.lock_qualification(h,staff_key,i.exam_revision_id);
    result := hospitalflow_workflow.claim(h,'radiology_reporter_assign',retry_key,jsonb_build_array(item_key,staff_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_radiology.require_open(r);
    PERFORM hospitalflow_radiology.require_version(r.version,expected);
    UPDATE hospitalflow_radiology.request_items SET reporter_staff_id=staff_key,reporter_assigned_by_id=actor,reporter_assigned_at=clock_timestamp()
    WHERE id=i.id AND reviewed_at IS NOT NULL AND disposition IS NULL AND reporter_staff_id IS NULL;
    PERFORM hospitalflow_radiology.require_state(FOUND,'Only a reviewed item without an assigned reporter may be assigned.');
    PERFORM hospitalflow_radiology.touch(r);
    PERFORM hospitalflow_radiology.event(h,r.id,i.id,'report.author_assigned');
    RETURN hospitalflow_workflow.retain_result(h,'radiology_reporter_assign',retry_key,i.id);
END;
$$;


CREATE FUNCTION hospitalflow_radiology.get_schedule(h uuid,schedule_key uuid)
RETURNS hospitalflow_radiology.schedules LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE s hospitalflow_radiology.schedules%ROWTYPE;
BEGIN
    SELECT * INTO s FROM hospitalflow_radiology.schedules WHERE hospital_id=h AND id=schedule_key;
    PERFORM hospitalflow_radiology.authorize(s.id IS NOT NULL);
    RETURN s;
END;
$$;

CREATE FUNCTION hospitalflow_radiology.open_schedule(i hospitalflow_radiology.request_items)
RETURNS hospitalflow_radiology.schedules LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT s FROM hospitalflow_radiology.schedules s WHERE s.hospital_id=i.hospital_id AND s.item_id=i.id AND s.ended_at IS NULL;
$$;

CREATE FUNCTION hospitalflow_radiology.schedule_locks(h uuid,original_room uuid,room_key uuid,operator_key uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE resource_key bigint;
BEGIN
    -- Acquire room and operator keys in one order. Exclusions still enforce the interval rules.
    FOR resource_key IN SELECT DISTINCT hashtextextended('hospitalflow_radiology/'||h::text||'/'||k,0)
        FROM unnest(ARRAY['room/'||original_room::text,'room/'||room_key::text,'staff/'||operator_key::text]) u(k)
        WHERE k IS NOT NULL ORDER BY 1
    LOOP
        PERFORM pg_advisory_xact_lock(resource_key);
    END LOOP;
END;
$$;

CREATE FUNCTION hospitalflow_radiology.asset_version(r hospitalflow_radiology.requests,i hospitalflow_radiology.request_items,
    a hospitalflow_equipment.assets,room_key uuid)
RETURNS integer LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE category_version integer;
    room_context hospitalflow_org.room_assignments;
BEGIN
    BEGIN
        room_context := hospitalflow_transport.location(r.hospital_id,room_key);
    EXCEPTION WHEN check_violation THEN RETURN NULL;
    END;
    SELECT c.version INTO category_version
    FROM hospitalflow_equipment.categories c
    JOIN hospitalflow_radiology.exam_revisions v ON v.hospital_id=c.hospital_id AND v.id=i.exam_revision_id
        AND v.equipment_category=c.code
    JOIN hospitalflow_equipment.asset_capabilities g ON g.hospital_id=c.hospital_id AND g.asset_id=a.id AND g.code=v.equipment_capability
    JOIN hospitalflow_equipment.asset_locations l ON l.hospital_id=a.hospital_id AND l.asset_id=a.id
        AND l.room_id=room_key AND l.department_id=r.department_id AND l.ended_at IS NULL
    JOIN hospitalflow_org.rooms x ON x.hospital_id=a.hospital_id AND x.id=l.room_id AND x.room_type='RADIOLOGY'
    WHERE c.hospital_id=r.hospital_id AND c.id=a.category_id AND c.active AND a.steward_department_id=r.department_id
        AND room_context.department_id=r.department_id FOR SHARE OF c,l,x;
    IF category_version IS NULL OR NOT hospitalflow_equipment.eligible(a) THEN RETURN NULL; END IF;
    RETURN category_version;
END;
$$;

CREATE FUNCTION hospitalflow_radiology.unresolved_journey(i hospitalflow_radiology.request_items)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (
        SELECT 1 FROM hospitalflow_radiology.schedules s
        JOIN hospitalflow_radiology.transport_links l ON l.hospital_id=s.hospital_id AND l.schedule_id=s.id
        JOIN hospitalflow_transport.requests d ON d.hospital_id=l.hospital_id AND d.request_id=l.transport_request_id
        JOIN hospitalflow_transport.journeys j ON j.hospital_id=d.hospital_id AND j.id=d.journey_id
        WHERE s.hospital_id=i.hospital_id AND s.item_id=i.id
            AND (d.phase NOT IN ('COMPLETED','CANCELLED') OR (j.taken_at IS NOT NULL AND j.released_at IS NULL))
    );
$$;

CREATE FUNCTION hospitalflow_radiology.end_schedule(r hospitalflow_radiology.requests,s hospitalflow_radiology.schedules,
    a hospitalflow_equipment.assets,actor uuid,decision hospitalflow_radiology.schedule_end)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE slot hospitalflow_equipment.reservations%ROWTYPE;
BEGIN
    SELECT * INTO slot FROM hospitalflow_equipment.reservations WHERE hospital_id=r.hospital_id AND asset_id=a.id
        AND request_id=r.id AND id=s.reservation_id AND purpose='RADIOLOGY' AND released_at IS NULL FOR UPDATE;
    PERFORM hospitalflow_radiology.require_state(slot.id IS NOT NULL AND s.ended_at IS NULL
        AND ((decision='COMPLETED')=(slot.started_at IS NOT NULL)),'The exact outstanding scheduled reservation is required.');
    PERFORM hospitalflow_equipment.release_slot(a,slot.id,actor,
        CASE decision WHEN 'COMPLETED' THEN 'COMPLETED'::hospitalflow_equipment.reservation_end
            WHEN 'MISSED' THEN 'MISSED'::hospitalflow_equipment.reservation_end ELSE 'CANCELLED'::hospitalflow_equipment.reservation_end END,
        GREATEST(clock_timestamp(),slot.reserved_at,slot.started_at));
    UPDATE hospitalflow_radiology.schedules SET ended_by_staff_id=actor,ended_at=GREATEST(clock_timestamp(),scheduled_at),end_reason=decision
    WHERE id=s.id;
    PERFORM hospitalflow_radiology.event(r.hospital_id,r.id,slot.id,'equipment.reservation_resolved',jsonb_build_object('reason',decision));
END;
$$;

CREATE FUNCTION hospitalflow_radiology.write_schedule(h uuid,item_key uuid,previous_schedule uuid,asset_key uuid,room_key uuid,
    start_value text,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_radiology.request_items := hospitalflow_radiology.get_item(h,item_key);
    r hospitalflow_radiology.requests := hospitalflow_radiology.lock_request(h,i.request_id);
    actor uuid := hospitalflow_radiology.radiology_actor(r,CASE WHEN previous_schedule IS NULL THEN 'radiology.schedule.create' ELSE 'radiology.schedule.reschedule' END);
    t hospitalflow_workflow.tasks := hospitalflow_radiology.task(i);
    old_schedule hospitalflow_radiology.schedules := hospitalflow_radiology.open_schedule(i);
    v hospitalflow_radiology.exam_revisions%ROWTYPE;
    a hospitalflow_equipment.assets%ROWTYPE;
    old_asset hospitalflow_equipment.assets%ROWTYPE;
    operator_key uuid;
    zone text;
    start_at timestamptz;
    end_at timestamptz;
    category_version integer;
    revision_no integer;
    slot_key uuid;
    result uuid;
BEGIN
    PERFORM hospitalflow_radiology.radiology_actor(r,'radiology.equipment.reserve');
    result := hospitalflow_workflow.claim(h,'radiology_schedule_write',retry_key,
        jsonb_build_array(item_key,previous_schedule,asset_key,room_key,start_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_radiology.require_open(r);
    PERFORM hospitalflow_radiology.require_version(r.version,expected);
    SELECT * INTO STRICT i FROM hospitalflow_radiology.request_items WHERE id=i.id;
    PERFORM hospitalflow_radiology.require_state(old_schedule.id IS NOT DISTINCT FROM previous_schedule
        AND i.reviewed_at IS NOT NULL AND i.disposition IS NULL AND t.status='ACCEPTED'
        AND NOT hospitalflow_radiology.unresolved_journey(i),
        'Scheduling requires an accepted examination and assignment, the expected revision and resolved existing transport.');
    SELECT x.staff_id INTO operator_key FROM hospitalflow_workflow.task_assignments x WHERE x.hospital_id=h
        AND x.task_id=t.id AND x.ended_at IS NULL AND x.status='ACCEPTED';
    PERFORM hospitalflow_radiology.authorize(hospitalflow_radiology.radiology_permission(h,operator_key,r.department_id,'radiology.examination.execute'));
    PERFORM hospitalflow_emergency.lock_role(h,operator_key,ARRAY['RADIOLOGY_STAFF'],'radiology.examination.execute');
    PERFORM hospitalflow_cleaning.lock_staff_department(h,operator_key,r.department_id);
    SELECT * INTO STRICT v FROM hospitalflow_radiology.exam_revisions WHERE hospital_id=h AND id=i.exam_revision_id;
    SELECT timezone INTO STRICT zone FROM hospitalflow.hospitals WHERE id=h AND status='ACTIVE' FOR SHARE;
    start_at := hospitalflow_appointments.time_input(start_value,zone);
    end_at := start_at + make_interval(secs=>v.duration_seconds);
    PERFORM x.id FROM hospitalflow_equipment.assets x WHERE x.hospital_id=h AND x.id IN (asset_key,old_schedule.asset_id) ORDER BY x.id FOR UPDATE;
    a := hospitalflow_equipment.lock_asset(h,asset_key);
    PERFORM hospitalflow_radiology.schedule_locks(h,old_schedule.room_id,room_key,operator_key);
    category_version := hospitalflow_radiology.asset_version(r,i,a,room_key);
    PERFORM hospitalflow_radiology.require_state(category_version IS NOT NULL,'Select eligible equipment in the requested department and room.');
    IF old_schedule.id IS NOT NULL THEN
        SELECT * INTO STRICT old_asset FROM hospitalflow_equipment.assets WHERE hospital_id=h AND id=old_schedule.asset_id;
        PERFORM hospitalflow_radiology.end_schedule(r,old_schedule,old_asset,actor,'RESCHEDULED');
    END IF;
    slot_key := hospitalflow_equipment.plan_slot(a,'RADIOLOGY',r.id,actor,start_at,end_at);
    PERFORM hospitalflow_equipment.confirm_slot(a,slot_key);
    SELECT COALESCE(max(s.revision),0)+1 INTO revision_no FROM hospitalflow_radiology.schedules s WHERE s.hospital_id=h AND s.item_id=i.id;
    INSERT INTO hospitalflow_radiology.schedules(hospital_id,request_id,item_id,exam_revision_id,revision,asset_id,reservation_id,
        room_id,operator_staff_id,generation,category_version,starts_at,ends_at,time_zone,scheduled_by_staff_id)
    VALUES(h,r.id,i.id,i.exam_revision_id,revision_no,a.id,slot_key,room_key,operator_key,a.safety_generation,category_version,
        start_at,end_at,zone,actor) RETURNING id INTO result;
    PERFORM hospitalflow_radiology.touch(r);
    PERFORM hospitalflow_radiology.event(h,r.id,result,CASE WHEN previous_schedule IS NULL THEN 'schedule.confirmed' ELSE 'schedule.rescheduled' END,
        jsonb_strip_nulls(jsonb_build_object('previousScheduleId',previous_schedule,'reservationId',slot_key,'revision',revision_no)));
    RETURN hospitalflow_workflow.retain_result(h,'radiology_schedule_write',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_radiology.schedule_exam(h uuid,item_key uuid,asset_key uuid,room_key uuid,start_value text,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_radiology.write_schedule(h,item_key,NULL,asset_key,room_key,start_value,expected,retry_key);
$$;

CREATE FUNCTION hospitalflow_radiology.reschedule_exam(h uuid,item_key uuid,previous_schedule uuid,asset_key uuid,room_key uuid,
    start_value text,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_radiology.require_state(previous_schedule IS NOT NULL,'Name the schedule being replaced.');
    RETURN hospitalflow_radiology.write_schedule(h,item_key,previous_schedule,asset_key,room_key,start_value,expected,retry_key);
END;
$$;

CREATE FUNCTION hospitalflow_radiology.cancel_schedule(h uuid,schedule_key uuid,missed boolean,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE s hospitalflow_radiology.schedules := hospitalflow_radiology.get_schedule(h,schedule_key);
    r hospitalflow_radiology.requests := hospitalflow_radiology.lock_request(h,s.request_id);
    actor uuid := hospitalflow_radiology.radiology_actor(r,'radiology.schedule.reschedule');
    a hospitalflow_equipment.assets%ROWTYPE;
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'radiology_schedule_cancel',retry_key,jsonb_build_array(schedule_key,missed,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_radiology.require_open(r);
    PERFORM hospitalflow_radiology.require_version(r.version,expected);
    s := hospitalflow_radiology.get_schedule(h,schedule_key);
    PERFORM hospitalflow_radiology.require_state(missed IS NOT NULL AND s.ended_at IS NULL AND NOT EXISTS (
        SELECT 1 FROM hospitalflow_radiology.executions x WHERE x.hospital_id=h AND x.schedule_id=s.id
    ),'Only an unstarted schedule can be cancelled or marked missed.');
    a := hospitalflow_equipment.lock_asset(h,s.asset_id);
    PERFORM hospitalflow_radiology.schedule_locks(h,NULL,s.room_id,s.operator_staff_id);
    PERFORM hospitalflow_radiology.end_schedule(r,s,a,actor,
        CASE WHEN missed THEN 'MISSED'::hospitalflow_radiology.schedule_end ELSE 'CANCELLED'::hospitalflow_radiology.schedule_end END);
    PERFORM hospitalflow_radiology.touch(r);
    PERFORM hospitalflow_radiology.event(h,r.id,s.id,CASE WHEN missed THEN 'schedule.missed' ELSE 'schedule.cancelled' END);
    RETURN hospitalflow_workflow.retain_result(h,'radiology_schedule_cancel',retry_key,s.id);
END;
$$;


CREATE FUNCTION hospitalflow_radiology.require_prestart(s hospitalflow_radiology.schedules)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_radiology.require_state(EXISTS (SELECT 1 FROM hospitalflow_radiology.schedules x
        WHERE x.hospital_id=s.hospital_id AND x.id=s.id AND x.ended_at IS NULL) AND NOT EXISTS (
        SELECT 1 FROM hospitalflow_radiology.executions x WHERE x.hospital_id=s.hospital_id AND x.schedule_id=s.id),
        'This evidence requires the current unstarted schedule.');
END;
$$;

CREATE FUNCTION hospitalflow_radiology.record_preparation(h uuid,schedule_key uuid,requirement_key uuid,ready_value boolean,
    expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE s hospitalflow_radiology.schedules := hospitalflow_radiology.get_schedule(h,schedule_key);
    r hospitalflow_radiology.requests := hospitalflow_radiology.lock_request(h,s.request_id);
    actor uuid;
    result uuid;
BEGIN
    IF hospitalflow_radiology.radiology_permission(h,hospitalflow_care.current_staff(h),r.department_id,'radiology.preparation.record') THEN
        actor := hospitalflow_radiology.radiology_actor(r,'radiology.preparation.record');
    ELSE
        actor := hospitalflow_radiology.care_actor(h,r.encounter_id,r.source_department_id,ARRAY['DOCTOR','NURSE','HEAD_NURSE'],'radiology.preparation.record');
    END IF;
    result := hospitalflow_workflow.claim(h,'radiology_preparation',retry_key,jsonb_build_array(schedule_key,requirement_key,ready_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_radiology.require_version(r.version,expected);
    PERFORM hospitalflow_radiology.require_prestart(s);
    PERFORM hospitalflow_radiology.require_state(ready_value IS NOT NULL AND EXISTS (
        SELECT 1 FROM hospitalflow_radiology.preparation_requirements p WHERE p.hospital_id=h
            AND p.exam_revision_id=s.exam_revision_id AND p.id=requirement_key),'The exact applicable preparation requirement is required.');
    INSERT INTO hospitalflow_radiology.preparation_evidence(hospital_id,schedule_id,exam_revision_id,requirement_id,
        request_version,ready,recorded_by_staff_id,recorded_at)
    VALUES(h,s.id,s.exam_revision_id,requirement_key,r.version,ready_value,actor,clock_timestamp()) RETURNING id INTO result;
    PERFORM hospitalflow_radiology.touch(r);
    PERFORM hospitalflow_radiology.event(h,r.id,result,'preparation.recorded',jsonb_build_object('requirementId',requirement_key,'ready',ready_value));
    RETURN hospitalflow_workflow.retain_result(h,'radiology_preparation',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_radiology.record_clearance(h uuid,schedule_key uuid,approved_value boolean,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE s hospitalflow_radiology.schedules := hospitalflow_radiology.get_schedule(h,schedule_key);
    r hospitalflow_radiology.requests := hospitalflow_radiology.lock_request(h,s.request_id);
    i hospitalflow_radiology.request_items := hospitalflow_radiology.get_item(h,s.item_id);
    actor uuid := hospitalflow_radiology.professional(r,i,'radiology.examination.authorize');
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'radiology_clearance',retry_key,jsonb_build_array(schedule_key,approved_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_radiology.require_version(r.version,expected);
    PERFORM hospitalflow_radiology.require_prestart(s);
    PERFORM hospitalflow_radiology.require_state(approved_value IS NOT NULL,'An explicit clinical decision is required.');
    INSERT INTO hospitalflow_radiology.clearances(hospital_id,schedule_id,exam_revision_id,request_version,approved,recorded_by_staff_id,recorded_at)
    VALUES(h,s.id,s.exam_revision_id,r.version,approved_value,actor,clock_timestamp()) RETURNING id INTO result;
    PERFORM hospitalflow_radiology.touch(r);
    PERFORM hospitalflow_radiology.event(h,r.id,result,'examination.clearance_recorded',jsonb_build_object('approved',approved_value));
    RETURN hospitalflow_workflow.retain_result(h,'radiology_clearance',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_radiology.link_transport(h uuid,schedule_key uuid,transport_key uuid,leg_value hospitalflow_radiology.transport_leg,
    expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE s hospitalflow_radiology.schedules := hospitalflow_radiology.get_schedule(h,schedule_key);
    r hospitalflow_radiology.requests := hospitalflow_radiology.lock_request(h,s.request_id);
    actor uuid := hospitalflow_radiology.care_actor(h,r.encounter_id,NULL,ARRAY['DOCTOR','NURSE','HEAD_NURSE'],'radiology.transport.coordinate');
    d hospitalflow_transport.requests%ROWTYPE;
    p hospitalflow_transport.plans%ROWTYPE;
    result uuid;
BEGIN
    SELECT * INTO d FROM hospitalflow_transport.requests WHERE hospital_id=h AND patient_id=r.patient_id
        AND encounter_id=r.encounter_id AND request_id=transport_key FOR SHARE;
    p := hospitalflow_transport.plan(d);
    PERFORM hospitalflow_radiology.authorize(d.request_id IS NOT NULL AND
        hospitalflow_transport.can_view(d,p,'transport.request.read'));
    result := hospitalflow_workflow.claim(h,'radiology_transport_link',retry_key,jsonb_build_array(schedule_key,transport_key,leg_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_radiology.require_version(r.version,expected);
    s := hospitalflow_radiology.get_schedule(h,schedule_key);
    PERFORM hospitalflow_radiology.require_state(d.kind='TEMPORARY' AND d.phase<>'CANCELLED' AND (
        (leg_value='OUTBOUND' AND d.purpose='EXAMINATION' AND s.ended_at IS NULL
            AND p.destination_room_id=s.room_id AND p.destination_department_id=r.department_id)
        OR (leg_value='RETURN' AND d.purpose='RETURN' AND p.pickup_room_id=s.room_id AND p.pickup_department_id=r.department_id
            AND EXISTS (SELECT 1 FROM hospitalflow_radiology.transport_links l WHERE l.hospital_id=h AND l.schedule_id=s.id
                AND l.leg='OUTBOUND' AND l.transport_request_id=d.return_of_id))
    ),'Link only the matching temporary outbound or its independently authorized return.');
    INSERT INTO hospitalflow_radiology.transport_links(hospital_id,request_id,schedule_id,patient_id,encounter_id,
        transport_request_id,transport_revision,leg,linked_by_staff_id)
    VALUES(h,r.id,s.id,r.patient_id,r.encounter_id,d.request_id,d.plan_revision,leg_value,actor) RETURNING id INTO result;
    PERFORM hospitalflow_radiology.touch(r);
    PERFORM hospitalflow_radiology.event(h,r.id,result,'transport.linked',jsonb_build_object('leg',leg_value,'transportRequestId',transport_key));
    RETURN hospitalflow_workflow.retain_result(h,'radiology_transport_link',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_radiology.patient_presence(r hospitalflow_radiology.requests,s hospitalflow_radiology.schedules,
    require_handover boolean)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE l hospitalflow_radiology.transport_links%ROWTYPE;
    d hospitalflow_transport.requests%ROWTYPE;
BEGIN
    SELECT * INTO l FROM hospitalflow_radiology.transport_links WHERE hospital_id=r.hospital_id AND schedule_id=s.id AND leg='OUTBOUND';
    IF l.id IS NOT NULL THEN
        SELECT * INTO STRICT d FROM hospitalflow_transport.requests WHERE hospital_id=r.hospital_id AND request_id=l.transport_request_id FOR SHARE;
    END IF;
    IF l.id IS NULL OR d.phase='CANCELLED' THEN
        PERFORM hospitalflow_radiology.require_state(EXISTS (
            SELECT 1 FROM hospitalflow_care.encounter_locations e WHERE e.hospital_id=r.hospital_id AND e.encounter_id=r.encounter_id
                AND e.department_id=r.department_id AND e.room_id=s.room_id AND e.ended_at IS NULL
        ) AND NOT EXISTS (
            SELECT 1 FROM hospitalflow_transport.journeys j WHERE j.hospital_id=r.hospital_id AND j.encounter_id=r.encounter_id
                AND j.taken_at IS NOT NULL AND j.released_at IS NULL
        ),'The patient must be at the scheduled room or have a matching active temporary journey.');
        RETURN NULL;
    END IF;
    PERFORM hospitalflow_radiology.require_state(d.plan_revision=l.transport_revision AND (
        d.phase IN ('HANDED_OVER','COMPLETED') OR (NOT require_handover AND d.phase IN ('ARRIVED','HANDOVER_PENDING'))
    ) AND EXISTS (
        SELECT 1 FROM hospitalflow_transport.journeys j WHERE j.hospital_id=d.hospital_id AND j.id=d.journey_id
            AND j.taken_at IS NOT NULL AND j.released_at IS NULL
    ) AND NOT EXISTS (
        SELECT 1 FROM hospitalflow_transport.requests x WHERE x.hospital_id=d.hospital_id AND x.return_of_id=d.request_id
            AND x.phase NOT IN ('REQUESTED','CANCELLED')
    ),'The linked patient transport must attest to current presence in the examination room.');
    RETURN l.id;
END;
$$;

CREATE FUNCTION hospitalflow_radiology.confirm_arrival(h uuid,schedule_key uuid,patient_key uuid,encounter_key uuid,room_key uuid,
    expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE s hospitalflow_radiology.schedules := hospitalflow_radiology.get_schedule(h,schedule_key);
    r hospitalflow_radiology.requests := hospitalflow_radiology.lock_request(h,s.request_id);
    actor uuid := hospitalflow_radiology.radiology_actor(r,'radiology.arrival.confirm');
    linked uuid;
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'radiology_arrival',retry_key,jsonb_build_array(schedule_key,patient_key,encounter_key,room_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_radiology.require_version(r.version,expected);
    PERFORM hospitalflow_radiology.require_prestart(s);
    PERFORM hospitalflow_radiology.require_state(patient_key=r.patient_id AND encounter_key=r.encounter_id AND room_key=s.room_id,
        'Arrival must name the scheduled patient, encounter and room.');
    PERFORM hospitalflow_radiology.require_state((hospitalflow_transport.location(h,room_key)).department_id=r.department_id,
        'The reported room must remain in the scheduled department.');
    linked := hospitalflow_radiology.patient_presence(r,s,false);
    INSERT INTO hospitalflow_radiology.arrivals(hospital_id,schedule_id,exam_revision_id,transport_link_id,received_by_staff_id,arrived_at)
    VALUES(h,s.id,s.exam_revision_id,linked,actor,clock_timestamp()) RETURNING id INTO result;
    PERFORM hospitalflow_radiology.touch(r);
    PERFORM hospitalflow_radiology.event(h,r.id,result,'examination.arrived',jsonb_build_object('scheduleId',s.id));
    RETURN hospitalflow_workflow.retain_result(h,'radiology_arrival',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_radiology.require_preparation(r hospitalflow_radiology.requests,s hospitalflow_radiology.schedules)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE clearance hospitalflow_radiology.clearances%ROWTYPE;
BEGIN
    PERFORM hospitalflow_radiology.require_state(NOT EXISTS (
        SELECT 1 FROM hospitalflow_radiology.preparation_requirements p
        LEFT JOIN LATERAL (SELECT e.ready,e.recorded_at FROM hospitalflow_radiology.preparation_evidence e
            WHERE e.hospital_id=p.hospital_id AND e.requirement_id=p.id AND e.schedule_id=s.id ORDER BY e.request_version DESC LIMIT 1) e ON true
        WHERE p.hospital_id=r.hospital_id AND p.exam_revision_id=s.exam_revision_id AND p.required
            AND (e.ready IS DISTINCT FROM true OR (p.validity_minutes IS NOT NULL
                AND e.recorded_at+make_interval(mins=>p.validity_minutes)<=clock_timestamp()))
    ),'Mandatory preparation evidence is missing, unresolved or expired.');
    SELECT * INTO clearance FROM hospitalflow_radiology.clearances c WHERE c.hospital_id=r.hospital_id AND c.schedule_id=s.id
        ORDER BY c.request_version DESC LIMIT 1;
    PERFORM hospitalflow_radiology.require_state(clearance.approved AND hospitalflow_radiology.qualified(
        r.hospital_id,clearance.recorded_by_staff_id,s.exam_revision_id,r.department_id,'radiology.examination.authorize'),
        'Current human authorization by an eligible professional is required.');
    PERFORM hospitalflow_emergency.lock_role(r.hospital_id,clearance.recorded_by_staff_id,ARRAY['RADIOLOGY_STAFF'],'radiology.examination.authorize');
    PERFORM hospitalflow_cleaning.lock_staff_department(r.hospital_id,clearance.recorded_by_staff_id,r.department_id);
    PERFORM hospitalflow_radiology.lock_qualification(r.hospital_id,clearance.recorded_by_staff_id,s.exam_revision_id);
END;
$$;

CREATE FUNCTION hospitalflow_radiology.start_exam(h uuid,schedule_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE s hospitalflow_radiology.schedules := hospitalflow_radiology.get_schedule(h,schedule_key);
    r hospitalflow_radiology.requests := hospitalflow_radiology.lock_request(h,s.request_id);
    i hospitalflow_radiology.request_items := hospitalflow_radiology.get_item(h,s.item_id);
    actor uuid := hospitalflow_radiology.radiology_actor(r,'radiology.examination.execute');
    t hospitalflow_workflow.tasks := hospitalflow_radiology.task(i);
    a hospitalflow_equipment.assets%ROWTYPE;
    d hospitalflow_transport.requests%ROWTYPE;
    linked uuid;
    proof uuid;
    boundary timestamptz(3);
    result uuid;
BEGIN
    PERFORM hospitalflow_radiology.authorize(actor=s.operator_staff_id);
    result := hospitalflow_workflow.claim(h,'radiology_examination_start',retry_key,jsonb_build_array(schedule_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_radiology.require_open(r);
    PERFORM hospitalflow_radiology.require_version(r.version,expected);
    PERFORM hospitalflow_radiology.require_prestart(s);
    linked := hospitalflow_radiology.patient_presence(r,s,true);
    PERFORM hospitalflow_radiology.require_state(EXISTS (
        SELECT 1 FROM hospitalflow_radiology.arrivals x WHERE x.hospital_id=h AND x.schedule_id=s.id
            AND x.transport_link_id IS NOT DISTINCT FROM linked
    ),'An explicit arrival with the current patient presence is required.');
    PERFORM hospitalflow_radiology.require_preparation(r,s);
    IF linked IS NOT NULL THEN
        SELECT t0.* INTO STRICT d FROM hospitalflow_radiology.transport_links l
        JOIN hospitalflow_transport.requests t0 ON t0.hospital_id=l.hospital_id AND t0.request_id=l.transport_request_id
        WHERE l.hospital_id=h AND l.id=linked;
        PERFORM hospitalflow_radiology.require_state((hospitalflow_transport.record_prerequisite(d,hospitalflow_transport.plan(d),actor)).satisfied,
            'Current configured destination preparation is required.');
    END IF;
    a := hospitalflow_equipment.lock_asset(h,s.asset_id);
    PERFORM hospitalflow_radiology.schedule_locks(h,NULL,s.room_id,s.operator_staff_id);
    PERFORM hospitalflow_radiology.require_state(hospitalflow_radiology.asset_version(r,i,a,s.room_id)=s.category_version
        AND a.safety_generation=s.generation,'The equipment safety or location changed after scheduling.');
    proof := hospitalflow_equipment.activate_slot(a,s.reservation_id,r.id,'RADIOLOGY');
    SELECT started_at INTO STRICT boundary FROM hospitalflow_equipment.reservations WHERE hospital_id=h AND id=proof;
    PERFORM hospitalflow_workflow.advance_task_internal(h,t.id,'START',t.version,gen_random_uuid());
    INSERT INTO hospitalflow_radiology.executions(hospital_id,request_id,item_id,schedule_id,room_id,operator_staff_id,started_at)
    VALUES(h,r.id,i.id,s.id,s.room_id,actor,boundary) RETURNING id INTO result;
    -- Force stale Care and Transport snapshots to re-evaluate the new physical responsibility.
    UPDATE hospitalflow_care.encounters SET updated_at=GREATEST(updated_at,clock_timestamp())
    WHERE hospital_id=h AND id=r.encounter_id;
    PERFORM hospitalflow_radiology.touch(r);
    PERFORM hospitalflow_radiology.event(h,r.id,result,'examination.started',jsonb_build_object('reservationId',proof));
    RETURN hospitalflow_workflow.retain_result(h,'radiology_examination_start',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_radiology.get_execution(h uuid,execution_key uuid)
RETURNS hospitalflow_radiology.executions LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE x hospitalflow_radiology.executions%ROWTYPE;
BEGIN
    SELECT * INTO x FROM hospitalflow_radiology.executions WHERE hospital_id=h AND id=execution_key;
    PERFORM hospitalflow_radiology.authorize(x.id IS NOT NULL);
    RETURN x;
END;
$$;

CREATE FUNCTION hospitalflow_radiology.end_exam(h uuid,execution_key uuid,interrupted boolean,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE x hospitalflow_radiology.executions := hospitalflow_radiology.get_execution(h,execution_key);
    r hospitalflow_radiology.requests := hospitalflow_radiology.lock_request(h,x.request_id);
    i hospitalflow_radiology.request_items := hospitalflow_radiology.get_item(h,x.item_id);
    s hospitalflow_radiology.schedules := hospitalflow_radiology.get_schedule(h,x.schedule_id);
    actor uuid := hospitalflow_radiology.radiology_actor(r,'radiology.examination.complete');
    a hospitalflow_equipment.assets%ROWTYPE;
    technical_current boolean;
    result uuid;
BEGIN
    PERFORM hospitalflow_radiology.authorize(actor=x.operator_staff_id);
    result := hospitalflow_workflow.claim(h,'radiology_examination_end',retry_key,jsonb_build_array(execution_key,interrupted,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_radiology.require_open(r);
    PERFORM hospitalflow_radiology.require_version(r.version,expected);
    x := hospitalflow_radiology.get_execution(h,execution_key);
    PERFORM hospitalflow_radiology.require_state(x.state='RUNNING' AND interrupted IS NOT NULL,'An active examination and explicit outcome are required.');
    a := hospitalflow_equipment.lock_asset(h,s.asset_id);
    PERFORM hospitalflow_radiology.schedule_locks(h,NULL,s.room_id,s.operator_staff_id);
    technical_current := COALESCE(hospitalflow_radiology.asset_version(r,i,a,s.room_id)=s.category_version AND a.safety_generation=s.generation,false);
    PERFORM hospitalflow_radiology.require_state(interrupted=(NOT technical_current),'Record interruption when technical authorization no longer holds.');
    UPDATE hospitalflow_radiology.executions SET state=CASE WHEN interrupted THEN 'INTERRUPTED'::hospitalflow_radiology.execution_state
        ELSE 'COMPLETED'::hospitalflow_radiology.execution_state END,ended_at=GREATEST(clock_timestamp(),started_at) WHERE id=x.id;
    IF NOT interrupted THEN
        PERFORM hospitalflow_radiology.end_schedule(r,s,a,actor,'COMPLETED');
    END IF;
    PERFORM hospitalflow_radiology.touch(r);
    PERFORM hospitalflow_radiology.event(h,r.id,x.id,CASE WHEN interrupted THEN 'examination.interrupted' ELSE 'examination.completed' END,
        jsonb_strip_nulls(jsonb_build_object('reservationId',s.reservation_id,
            'reason',CASE WHEN interrupted THEN 'TECHNICAL_AUTHORIZATION_CHANGED' END)));
    RETURN hospitalflow_workflow.retain_result(h,'radiology_examination_end',retry_key,x.id);
END;
$$;

CREATE FUNCTION hospitalflow_radiology.register_study(h uuid,execution_key uuid,patient_key uuid,encounter_key uuid,
    source_value text,accession_value text,external_value text,uid_value text,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE x hospitalflow_radiology.executions := hospitalflow_radiology.get_execution(h,execution_key);
    r hospitalflow_radiology.requests := hospitalflow_radiology.lock_request(h,x.request_id);
    i hospitalflow_radiology.request_items := hospitalflow_radiology.get_item(h,x.item_id);
    actor uuid := hospitalflow_radiology.radiology_actor(r,'radiology.study.register');
    result uuid;
BEGIN
    PERFORM hospitalflow_radiology.authorize(actor=x.operator_staff_id OR actor=i.reporter_staff_id);
    IF source_value<>'LOCAL' THEN PERFORM hospitalflow_radiology.lock_qualification(h,actor,i.exam_revision_id); END IF;
    result := hospitalflow_workflow.claim(h,'radiology_study_register',retry_key,
        jsonb_build_array(execution_key,patient_key,encounter_key,source_value,accession_value,external_value,uid_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_radiology.require_open(r);
    PERFORM hospitalflow_radiology.require_version(r.version,expected);
    x := hospitalflow_radiology.get_execution(h,execution_key);
    PERFORM hospitalflow_radiology.require_state(x.state='COMPLETED' AND patient_key=r.patient_id AND encounter_key=r.encounter_id,
        'Study registration requires the exact completed patient examination.');
    INSERT INTO hospitalflow_radiology.study_references(hospital_id,execution_id,source_system,accession,external_id,study_uid,registered_by_staff_id)
    VALUES(h,x.id,source_value,accession_value,external_value,uid_value,actor) RETURNING id INTO result;
    PERFORM hospitalflow_radiology.touch(r);
    PERFORM hospitalflow_radiology.event(h,r.id,result,'study.registered',jsonb_build_object('executionId',x.id));
    RETURN hospitalflow_workflow.retain_result(h,'radiology_study_register',retry_key,result);
END;
$$;


CREATE FUNCTION hospitalflow_radiology.report_author(r hospitalflow_radiology.requests,i hospitalflow_radiology.request_items,permission_code text)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE staff_key uuid := hospitalflow_radiology.professional(r,i,permission_code);
BEGIN
    PERFORM hospitalflow_radiology.authorize(EXISTS (SELECT 1 FROM hospitalflow_radiology.request_items x
        WHERE x.hospital_id=r.hospital_id AND x.id=i.id AND x.reporter_staff_id=staff_key));
    RETURN staff_key;
END;
$$;

CREATE FUNCTION hospitalflow_radiology.write_report_version(
    h uuid,item_key uuid,prior_release uuid,reason hospitalflow_radiology.correction_reason,study_key uuid,content text,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_radiology.request_items := hospitalflow_radiology.get_item(h,item_key);
    o hospitalflow_radiology.requests := hospitalflow_radiology.lock_request(h,i.request_id);
    by_staff uuid := hospitalflow_radiology.report_author(o,i,
        CASE WHEN prior_release IS NULL THEN 'radiology.report.record' ELSE 'radiology.report.correct' END);
    t hospitalflow_workflow.tasks := hospitalflow_radiology.task(i);
    p hospitalflow_radiology.executions%ROWTYPE;
    definition hospitalflow_radiology.exam_revisions%ROWTYPE;
    r hospitalflow_radiology.reports%ROWTYPE;
    v hospitalflow_radiology.report_versions%ROWTYPE;
    e hospitalflow_radiology.report_releases%ROWTYPE;
    replay uuid;
BEGIN
    replay := hospitalflow_workflow.claim(h,'radiology_report_record',retry_key,jsonb_build_array(item_key,prior_release,reason,study_key,content,expected));
    IF replay IS NOT NULL THEN RETURN replay; END IF;
    PERFORM hospitalflow_radiology.require_version(o.version,expected);
    SELECT * INTO p FROM hospitalflow_radiology.executions WHERE hospital_id=h AND item_id=i.id AND state='COMPLETED';
    SELECT * INTO STRICT definition FROM hospitalflow_radiology.exam_revisions WHERE hospital_id=h AND id=i.exam_revision_id;
    PERFORM hospitalflow_radiology.require_state(p.id IS NOT NULL AND (study_key IS NOT NULL OR NOT definition.requires_study)
        AND (study_key IS NULL OR EXISTS (SELECT 1 FROM hospitalflow_radiology.study_references s
            WHERE s.hospital_id=h AND s.execution_id=p.id AND s.id=study_key)),
        'A completed examination and any applicable study reference are required.');
    SELECT * INTO r FROM hospitalflow_radiology.reports WHERE hospital_id=h AND item_id=i.id FOR UPDATE;
    IF prior_release IS NULL THEN
        PERFORM hospitalflow_radiology.require_open(o);
        PERFORM hospitalflow_radiology.require_state(r.effective_number IS NULL AND t.status='IN_PROGRESS' AND reason IS NULL,
            'Released reports require an explicitly linked correction.');
    ELSE
        SELECT * INTO e FROM hospitalflow_radiology.report_releases
        WHERE hospital_id=h AND report_id=r.id AND number=r.effective_number AND id=prior_release;
        PERFORM hospitalflow_radiology.require_state(e.id IS NOT NULL AND t.status='COMPLETED' AND reason IS NOT NULL
            AND EXISTS (SELECT 1 FROM hospitalflow_radiology.report_versions w WHERE w.id=e.version_id AND w.recorded_by_staff_id=by_staff),
            'A correction must reference the effective release and an explicit reason.');
    END IF;
    PERFORM hospitalflow_radiology.require_state(NOT EXISTS (
        SELECT 1 FROM hospitalflow_radiology.report_versions x
        JOIN hospitalflow_radiology.report_submissions s ON s.hospital_id=x.hospital_id AND s.version_id=x.id
        LEFT JOIN hospitalflow_radiology.report_verifications y ON y.hospital_id=x.hospital_id AND y.version_id=x.id
        WHERE x.hospital_id=h AND x.report_id=r.id AND x.number=r.latest_number
            AND x.number IS DISTINCT FROM r.effective_number AND y.approved IS DISTINCT FROM false
    ),'The current submission must be decided before another version is recorded.');
    IF r.id IS NULL THEN
        INSERT INTO hospitalflow_radiology.reports(hospital_id,request_id,item_id,execution_id,exam_revision_id)
        VALUES(h,o.id,i.id,p.id,i.exam_revision_id) RETURNING * INTO r;
    END IF;
    INSERT INTO hospitalflow_radiology.report_versions(hospital_id,report_id,execution_id,study_reference_id,number,
        replaces_number,correction_reason,narrative,recorded_by_staff_id)
    VALUES(h,r.id,p.id,study_key,r.latest_number+1,e.number,reason,content,by_staff) RETURNING * INTO v;
    UPDATE hospitalflow_radiology.reports SET latest_number=v.number WHERE id=r.id;
    IF prior_release IS NOT NULL THEN
        -- Publish a new row version of the encounter so a stale concurrent closing snapshot retries.
        UPDATE hospitalflow_care.encounters SET updated_at=GREATEST(updated_at,statement_timestamp())
        WHERE hospital_id=h AND id=o.encounter_id;
    END IF;
    PERFORM hospitalflow_radiology.touch(o);
    PERFORM hospitalflow_radiology.event(h,o.id,v.id,CASE WHEN prior_release IS NULL THEN 'report.recorded' ELSE 'report.correction_recorded' END,
        jsonb_strip_nulls(jsonb_build_object('number',v.number,'priorReleaseId',e.id,'reason',reason)));
    RETURN hospitalflow_workflow.retain_result(h,'radiology_report_record',retry_key,v.id);
END;
$$;

CREATE FUNCTION hospitalflow_radiology.record_report(h uuid,item_key uuid,study_key uuid,content text,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_radiology.write_report_version(h,item_key,NULL,NULL,study_key,content,expected,retry_key);
$$;

CREATE FUNCTION hospitalflow_radiology.correct_report(
    h uuid,item_key uuid,prior_release uuid,reason hospitalflow_radiology.correction_reason,study_key uuid,content text,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_radiology.require_state(prior_release IS NOT NULL AND reason IS NOT NULL,'Provide the prior release and correction reason.');
    RETURN hospitalflow_radiology.write_report_version(h,item_key,prior_release,reason,study_key,content,expected,retry_key);
END;
$$;

CREATE FUNCTION hospitalflow_radiology.get_version(h uuid,version_key uuid)
RETURNS hospitalflow_radiology.report_versions LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE v hospitalflow_radiology.report_versions%ROWTYPE;
BEGIN
    SELECT * INTO v FROM hospitalflow_radiology.report_versions WHERE hospital_id=h AND id=version_key;
    PERFORM hospitalflow_radiology.authorize(v.id IS NOT NULL);
    RETURN v;
END;
$$;

CREATE FUNCTION hospitalflow_radiology.report_item(v hospitalflow_radiology.report_versions)
RETURNS hospitalflow_radiology.request_items LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT i FROM hospitalflow_radiology.reports r JOIN hospitalflow_radiology.request_items i
        ON i.hospital_id=r.hospital_id AND i.id=r.item_id
    WHERE r.hospital_id=v.hospital_id AND r.id=v.report_id;
$$;

CREATE FUNCTION hospitalflow_radiology.latest_report(v hospitalflow_radiology.report_versions)
RETURNS hospitalflow_radiology.reports LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_radiology.reports%ROWTYPE;
BEGIN
    SELECT * INTO STRICT r FROM hospitalflow_radiology.reports WHERE hospital_id=v.hospital_id AND id=v.report_id FOR UPDATE;
    PERFORM hospitalflow_radiology.require_state(r.latest_number=v.number AND r.effective_number IS NOT DISTINCT FROM v.replaces_number,
        'Only the latest unreleased version in this correction chain is eligible.');
    RETURN r;
END;
$$;

CREATE FUNCTION hospitalflow_radiology.submit_report(h uuid,version_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v hospitalflow_radiology.report_versions := hospitalflow_radiology.get_version(h,version_key);
    i hospitalflow_radiology.request_items := hospitalflow_radiology.report_item(v);
    o hospitalflow_radiology.requests := hospitalflow_radiology.lock_request(h,i.request_id);
    by_staff uuid := hospitalflow_radiology.report_author(o,i,'radiology.report.record');
    t hospitalflow_workflow.tasks := hospitalflow_radiology.task(i);
    native_verification uuid;
    result uuid;
BEGIN
    PERFORM hospitalflow_radiology.authorize(by_staff=v.recorded_by_staff_id);
    result := hospitalflow_workflow.claim(h,'radiology_report_submit',retry_key,jsonb_build_array(version_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_radiology.require_version(o.version,expected);
    PERFORM hospitalflow_radiology.latest_report(v);
    IF v.replaces_number IS NULL THEN
        PERFORM hospitalflow_radiology.require_open(o);
        PERFORM hospitalflow_radiology.require_state(t.status='IN_PROGRESS' AND NOT hospitalflow_workflow.blocked(t.id,false)
            AND EXISTS (SELECT 1 FROM hospitalflow_workflow.task_assignments a WHERE a.hospital_id=h AND a.task_id=t.id
                AND a.status='ACCEPTED' AND a.ended_at IS NULL),
            'Initial submission requires completed examination work and an accepted operator assignment.');
        INSERT INTO hospitalflow_workflow.task_verifications(hospital_id,task_id,submitted_by_staff_id)
        VALUES(h,t.id,by_staff) RETURNING id INTO native_verification;
    END IF;
    INSERT INTO hospitalflow_radiology.report_submissions(version_id,hospital_id,task_id,workflow_verification_id,submitted_by_staff_id)
    VALUES(v.id,h,CASE WHEN native_verification IS NOT NULL THEN t.id END,native_verification,by_staff);
    IF native_verification IS NOT NULL THEN
        UPDATE hospitalflow_workflow.tasks SET status='PENDING_VERIFICATION',version=version+1 WHERE id=t.id;
    END IF;
    PERFORM hospitalflow_radiology.touch(o);
    PERFORM hospitalflow_radiology.event(h,o.id,v.id,'report.submitted');
    RETURN hospitalflow_workflow.retain_result(h,'radiology_report_submit',retry_key,v.id);
END;
$$;

CREATE FUNCTION hospitalflow_radiology.verify_report(
    h uuid,version_key uuid,approve boolean,reason hospitalflow_radiology.verification_rejection,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v hospitalflow_radiology.report_versions := hospitalflow_radiology.get_version(h,version_key);
    i hospitalflow_radiology.request_items := hospitalflow_radiology.report_item(v);
    o hospitalflow_radiology.requests := hospitalflow_radiology.lock_request(h,i.request_id);
    by_staff uuid := hospitalflow_radiology.professional(o,i,'radiology.report.verify');
    t hospitalflow_workflow.tasks := hospitalflow_radiology.task(i);
    s hospitalflow_radiology.report_submissions%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_radiology.authorize(by_staff<>v.recorded_by_staff_id);
    result := hospitalflow_workflow.claim(h,'radiology_report_verify',retry_key,jsonb_build_array(version_key,approve,reason,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_radiology.require_version(o.version,expected);
    PERFORM hospitalflow_radiology.latest_report(v);
    SELECT * INTO s FROM hospitalflow_radiology.report_submissions WHERE hospital_id=h AND version_id=v.id;
    PERFORM hospitalflow_radiology.require_state(s.version_id IS NOT NULL AND approve=(reason IS NULL)
        AND NOT EXISTS (SELECT 1 FROM hospitalflow_radiology.report_verifications x WHERE x.hospital_id=h AND x.version_id=v.id),
        'The submission requires one explicit verification decision.');
    IF s.workflow_verification_id IS NOT NULL THEN
        result := hospitalflow_workflow.verify_task_internal(h,t.id,approve,t.version,gen_random_uuid());
        PERFORM hospitalflow_radiology.require_state(result=s.workflow_verification_id,'Workflow verification did not match the report version.');
    END IF;
    INSERT INTO hospitalflow_radiology.report_verifications(version_id,hospital_id,approved,rejection_reason,verified_by_staff_id)
    VALUES(v.id,h,approve,reason,by_staff);
    PERFORM hospitalflow_radiology.touch(o);
    PERFORM hospitalflow_radiology.event(h,o.id,v.id,CASE WHEN approve THEN 'report.verified' ELSE 'report.rejected' END,
        jsonb_strip_nulls(jsonb_build_object('reason',reason)));
    RETURN hospitalflow_workflow.retain_result(h,'radiology_report_verify',retry_key,v.id);
END;
$$;

CREATE FUNCTION hospitalflow_radiology.release_report(
    h uuid,version_key uuid,important_value boolean,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v hospitalflow_radiology.report_versions := hospitalflow_radiology.get_version(h,version_key);
    i hospitalflow_radiology.request_items := hospitalflow_radiology.report_item(v);
    o hospitalflow_radiology.requests := hospitalflow_radiology.lock_request(h,i.request_id);
    by_staff uuid := hospitalflow_radiology.professional(o,i,'radiology.report.release');
    t hospitalflow_workflow.tasks := hospitalflow_radiology.task(i);
    r hospitalflow_radiology.reports%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_radiology.authorize(by_staff<>v.recorded_by_staff_id);
    result := hospitalflow_workflow.claim(h,'radiology_report_release',retry_key,jsonb_build_array(version_key,important_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_radiology.require_version(o.version,expected);
    r := hospitalflow_radiology.latest_report(v);
    PERFORM hospitalflow_radiology.require_state(important_value IS NOT NULL AND EXISTS (
        SELECT 1 FROM hospitalflow_radiology.report_verifications s WHERE s.hospital_id=h AND s.version_id=v.id AND s.approved
    ),'Release requires positive verification of the exact version and an explicit importance designation.');
    INSERT INTO hospitalflow_radiology.report_releases(hospital_id,report_id,version_id,number,important,released_by_staff_id)
    VALUES(h,r.id,v.id,v.number,important_value,by_staff) RETURNING id INTO result;
    UPDATE hospitalflow_radiology.reports SET effective_number=v.number WHERE id=r.id;
    IF v.replaces_number IS NULL THEN
        PERFORM hospitalflow_radiology.require_open(o);
        PERFORM hospitalflow_radiology.require_state(t.status='VERIFIED','Initial release requires verified workflow work.');
        UPDATE hospitalflow_workflow.task_assignments SET status='FINISHED',ended_at=GREATEST(clock_timestamp(),created_at)
        WHERE hospital_id=h AND task_id=t.id AND status='ACCEPTED' AND ended_at IS NULL;
        PERFORM hospitalflow_radiology.require_state(FOUND,'Release requires the accepted processing assignment.');
        UPDATE hospitalflow_workflow.tasks SET status='COMPLETED',version=version+1 WHERE id=t.id;
    END IF;
    PERFORM hospitalflow_radiology.touch(o);
    PERFORM hospitalflow_radiology.event(h,o.id,result,'report.released',
        jsonb_strip_nulls(jsonb_build_object('versionId',v.id,'number',v.number,'supersedesNumber',v.replaces_number)));
    IF important_value THEN
        PERFORM hospitalflow_radiology.event(h,o.id,result,'report.important_notice',jsonb_build_object('versionId',v.id));
    END IF;
    RETURN hospitalflow_workflow.retain_result(h,'radiology_report_release',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_radiology.acknowledge_report(h uuid,release_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE e hospitalflow_radiology.report_releases%ROWTYPE;
    r hospitalflow_radiology.reports%ROWTYPE;
    o hospitalflow_radiology.requests%ROWTYPE;
    by_staff uuid;
    result uuid;
BEGIN
    SELECT * INTO e FROM hospitalflow_radiology.report_releases WHERE hospital_id=h AND id=release_key;
    SELECT * INTO r FROM hospitalflow_radiology.reports WHERE hospital_id=h AND id=e.report_id;
    o := hospitalflow_radiology.lock_request(h,r.request_id);
    by_staff := hospitalflow_radiology.care_actor(h,o.encounter_id,NULL,ARRAY['DOCTOR','NURSE','HEAD_NURSE'],
        'radiology.report.acknowledge');
    result := hospitalflow_workflow.claim(h,'radiology_report_ack',retry_key,jsonb_build_array(release_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_radiology.require_version(o.version,expected);
    PERFORM hospitalflow_radiology.require_state(EXISTS (
        SELECT 1 FROM hospitalflow_radiology.reports x WHERE x.hospital_id=h AND x.id=e.report_id AND x.effective_number=e.number
    ),'Acknowledge the current released version.');
    INSERT INTO hospitalflow_radiology.acknowledgments(hospital_id,release_id,acknowledged_by_staff_id)
    VALUES(h,e.id,by_staff) RETURNING id INTO result;
    PERFORM hospitalflow_radiology.touch(o);
    PERFORM hospitalflow_radiology.event(h,o.id,result,'report.acknowledged',jsonb_build_object('releaseId',e.id));
    RETURN hospitalflow_workflow.retain_result(h,'radiology_report_ack',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_radiology.has_pending_correction(h uuid,order_key uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (
        SELECT 1 FROM hospitalflow_radiology.reports r
        JOIN hospitalflow_radiology.report_versions v ON v.hospital_id=r.hospital_id AND v.report_id=r.id AND v.number=r.latest_number
        LEFT JOIN hospitalflow_radiology.report_verifications x ON x.hospital_id=v.hospital_id AND x.version_id=v.id
        WHERE r.hospital_id=h AND r.request_id=order_key AND r.latest_number>r.effective_number AND x.approved IS DISTINCT FROM false
    );
$$;

CREATE FUNCTION hospitalflow_radiology.close_request(h uuid,order_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE o hospitalflow_radiology.requests := hospitalflow_radiology.lock_request(h,order_key);
    r hospitalflow_workflow.service_requests%ROWTYPE;
    result uuid;
    cancel_all boolean;
BEGIN
    PERFORM hospitalflow_radiology.radiology_actor(o,'radiology.request.complete');
    result := hospitalflow_workflow.claim(h,'radiology_order_close',retry_key,jsonb_build_array(order_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_radiology.require_version(o.version,expected);
    PERFORM hospitalflow_radiology.require_state(NOT hospitalflow_radiology.has_pending_correction(h,o.id),
        'Pending corrections must receive a disposition.');
    PERFORM hospitalflow_radiology.require_state(NOT EXISTS (
        SELECT 1 FROM hospitalflow_radiology.request_items i JOIN hospitalflow_workflow.tasks t ON t.id=i.task_id AND t.hospital_id=i.hospital_id
        LEFT JOIN hospitalflow_radiology.reports x ON x.hospital_id=i.hospital_id AND x.item_id=i.id
        WHERE i.hospital_id=h AND i.request_id=o.id AND NOT (
            (t.status='CANCELLED' AND i.disposition IS NOT NULL) OR (t.status='COMPLETED' AND x.effective_number IS NOT NULL)
        )
    ),'Every examination requires a released report or explicit disposition.');
    PERFORM hospitalflow_radiology.require_state(NOT EXISTS (
        SELECT 1 FROM hospitalflow_radiology.schedules s WHERE s.hospital_id=h AND s.request_id=o.id AND s.ended_at IS NULL
    ),'Resolve all examination reservations first.');
    SELECT * INTO STRICT r FROM hospitalflow_workflow.service_requests WHERE hospital_id=h AND id=o.id;
    cancel_all := NOT EXISTS (SELECT 1 FROM hospitalflow_workflow.tasks t WHERE t.hospital_id=h AND t.request_id=o.id AND t.status='COMPLETED');
    result := hospitalflow_workflow.finish_request_internal(h,o.id,cancel_all,r.version,gen_random_uuid());
    PERFORM hospitalflow_radiology.touch(o);
    PERFORM hospitalflow_radiology.event(h,o.id,o.id,CASE WHEN cancel_all THEN 'request.cancelled' ELSE 'request.completed' END);
    RETURN hospitalflow_workflow.retain_result(h,'radiology_order_close',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_radiology.guard_encounter_correction()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NEW.status IN ('COMPLETED','CANCELLED') AND OLD.status IS DISTINCT FROM NEW.status
        AND EXISTS (SELECT 1 FROM hospitalflow_radiology.requests o
            WHERE o.hospital_id=OLD.hospital_id AND o.encounter_id=OLD.id
                AND hospitalflow_radiology.has_pending_correction(o.hospital_id,o.id)) THEN
        RAISE EXCEPTION 'Resolve pending radiology corrections before closing the encounter.' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER radiology_encounter_correction_guard BEFORE UPDATE OF status ON hospitalflow_care.encounters
FOR EACH ROW EXECUTE FUNCTION hospitalflow_radiology.guard_encounter_correction();

CREATE FUNCTION hospitalflow_radiology.active_responsibility(h uuid,encounter_key uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (SELECT 1 FROM hospitalflow_radiology.requests r
        JOIN hospitalflow_radiology.executions x ON x.hospital_id=r.hospital_id AND x.request_id=r.id
        WHERE r.hospital_id=h AND r.encounter_id=encounter_key AND x.state IN ('RUNNING','INTERRUPTED'));
$$;

CREATE FUNCTION hospitalflow_radiology.guard_transport_pickup()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NEW.phase='PICKUP_CONFIRMED' AND OLD.phase IS DISTINCT FROM NEW.phase THEN
        PERFORM hospitalflow_radiology.require_state(NOT hospitalflow_radiology.active_responsibility(NEW.hospital_id,NEW.encounter_id),
            'Resolve active examination responsibility before transport pickup.');
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER radiology_transport_pickup_guard BEFORE UPDATE OF phase ON hospitalflow_transport.requests
FOR EACH ROW EXECUTE FUNCTION hospitalflow_radiology.guard_transport_pickup();

CREATE FUNCTION hospitalflow_radiology.guard_encounter_location()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_radiology.require_state(NOT hospitalflow_radiology.active_responsibility(NEW.hospital_id,NEW.encounter_id),
        'Resolve active examination responsibility before changing the Care location.');
    RETURN NEW;
END;
$$;

CREATE TRIGGER radiology_encounter_location_guard BEFORE INSERT OR UPDATE OF ended_at ON hospitalflow_care.encounter_locations
FOR EACH ROW EXECUTE FUNCTION hospitalflow_radiology.guard_encounter_location();


CREATE FUNCTION hospitalflow_radiology.read_catalog(h uuid,dept uuid)
RETURNS TABLE(type_id uuid,code text,revision_id uuid,revision integer,label text,modality text,duration_seconds integer,requires_study boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_radiology.authorize(hospitalflow_care.current_staff(h) IS NOT NULL
        AND hospitalflow_iam.has_hospital_permission(h,'radiology.catalog.read'));
    RETURN QUERY SELECT t.id,t.code::text,v.id,v.revision,v.label::text,v.modality::text,v.duration_seconds,v.requires_study
    FROM hospitalflow_radiology.examination_types t
    JOIN hospitalflow_org.departments d ON d.hospital_id=t.hospital_id AND d.id=t.department_id AND d.status='ACTIVE'
    JOIN LATERAL (SELECT x.* FROM hospitalflow_radiology.exam_revisions x WHERE x.hospital_id=t.hospital_id AND x.type_id=t.id
        ORDER BY x.revision DESC LIMIT 1) v ON true
    WHERE t.hospital_id=h AND t.department_id=dept AND t.active ORDER BY t.code;
END;
$$;

CREATE FUNCTION hospitalflow_radiology.read_requirements(h uuid,revision_key uuid)
RETURNS TABLE(requirement_id uuid,code text,label text,required boolean,validity_minutes integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_radiology.authorize(hospitalflow_care.current_staff(h) IS NOT NULL
        AND hospitalflow_iam.has_hospital_permission(h,'radiology.catalog.read'));
    RETURN QUERY SELECT p.id,p.code::text,p.label::text,p.required,p.validity_minutes FROM hospitalflow_radiology.preparation_requirements p
    WHERE p.hospital_id=h AND p.exam_revision_id=revision_key ORDER BY p.code;
END;
$$;

CREATE FUNCTION hospitalflow_radiology.discover_equipment(h uuid,item_key uuid,room_key uuid,start_value text,max_rows integer)
RETURNS TABLE(asset_id uuid,asset_code text,display_name text,category text,capability text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_radiology.request_items := hospitalflow_radiology.get_item(h,item_key);
    r hospitalflow_radiology.requests := hospitalflow_radiology.read_request_context(h,i.request_id,'radiology.equipment.reserve');
    v hospitalflow_radiology.exam_revisions%ROWTYPE;
    zone text;
    start_at timestamptz;
    end_at timestamptz;
BEGIN
    PERFORM hospitalflow_radiology.require_state(max_rows BETWEEN 1 AND 100,'Invalid equipment page size.');
    SELECT * INTO STRICT v FROM hospitalflow_radiology.exam_revisions WHERE hospital_id=h AND id=i.exam_revision_id;
    SELECT timezone INTO STRICT zone FROM hospitalflow.hospitals WHERE id=h AND status='ACTIVE';
    start_at := hospitalflow_appointments.time_input(start_value,zone);
    end_at := start_at+make_interval(secs=>v.duration_seconds);
    PERFORM hospitalflow_radiology.require_state(start_at>=statement_timestamp(),'Discovery requires a future interval.');
    RETURN QUERY SELECT a.id,a.asset_code::text,a.display_name::text,c.code::text,g.code::text
    FROM hospitalflow_equipment.assets a
    JOIN hospitalflow_equipment.categories c ON c.hospital_id=a.hospital_id AND c.id=a.category_id AND c.code=v.equipment_category
    JOIN hospitalflow_equipment.asset_capabilities g ON g.hospital_id=a.hospital_id AND g.asset_id=a.id AND g.code=v.equipment_capability
    JOIN hospitalflow_equipment.asset_locations l ON l.hospital_id=a.hospital_id AND l.asset_id=a.id AND l.ended_at IS NULL
        AND l.room_id=room_key AND l.department_id=r.department_id
    JOIN hospitalflow_org.rooms x ON x.hospital_id=l.hospital_id AND x.id=l.room_id AND x.status='ACTIVE' AND x.room_type='RADIOLOGY'
    JOIN hospitalflow_org.floors f ON f.hospital_id=x.hospital_id AND f.id=x.floor_id AND f.status='ACTIVE'
    JOIN hospitalflow_org.buildings b ON b.hospital_id=f.hospital_id AND b.id=f.building_id AND b.status='ACTIVE'
    JOIN hospitalflow_org.room_assignments m ON m.hospital_id=x.hospital_id AND m.room_id=x.id AND m.department_id=r.department_id
    WHERE a.hospital_id=h AND a.steward_department_id=r.department_id AND hospitalflow_equipment.eligible(a)
        AND (hospitalflow_equipment.active_reservation(h,a.id)).id IS NULL AND NOT EXISTS (
            SELECT 1 FROM hospitalflow_equipment.reservations q WHERE q.hospital_id=h AND q.asset_id=a.id AND q.released_at IS NULL
                AND tstzrange(q.planned_start,q.planned_end,'[)') && tstzrange(start_at,end_at,'[)')
        )
    ORDER BY a.asset_code LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_radiology.read_request(h uuid,request_key uuid)
RETURNS TABLE(request_id uuid,status text,priority text,version integer,total_items bigint,resolved_items bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_radiology.requests := hospitalflow_radiology.read_request_context(h,request_key,'radiology.request.read');
BEGIN
    RETURN QUERY SELECT r.id,w.status::text,w.priority::text,r.version,count(t.id),
        count(t.id) FILTER (WHERE t.status IN ('COMPLETED','CANCELLED'))
    FROM hospitalflow_workflow.service_requests w JOIN hospitalflow_workflow.tasks t ON t.hospital_id=w.hospital_id AND t.request_id=w.id
    WHERE w.hospital_id=h AND w.id=r.id GROUP BY w.status,w.priority;
END;
$$;

CREATE FUNCTION hospitalflow_radiology.read_items(h uuid,request_key uuid)
RETURNS TABLE(item_id uuid,code text,exam_revision_id uuid,reviewed_at text,disposition text,task_status text,
    execution_id uuid,execution_status text,latest_schedule_id uuid,reservation_phase text,arrival_id uuid,effective_release_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_radiology.requests := hospitalflow_radiology.read_request_context(h,request_key,'radiology.request.read');
BEGIN
    RETURN QUERY SELECT i.id,t.code::text,i.exam_revision_id,hospitalflow_appointments.utc_text(i.reviewed_at),i.disposition::text,w.status::text,
        x.id,CASE WHEN x.state='RUNNING' AND NOT coalesce(d.valid,false) THEN 'INTERRUPTION_REQUIRED' ELSE x.state::text END,
        s.id,CASE WHEN s.ended_at IS NULL AND x.id IS NULL AND d.valid=false THEN 'REVIEW_REQUIRED'
            ELSE hospitalflow_equipment.reservation_phase(q) END,y.id,p.id
    FROM hospitalflow_radiology.request_items i
    JOIN hospitalflow_radiology.examination_types t ON t.hospital_id=i.hospital_id AND t.id=i.type_id
    JOIN hospitalflow_workflow.tasks w ON w.hospital_id=i.hospital_id AND w.id=i.task_id
    LEFT JOIN LATERAL (SELECT z.* FROM hospitalflow_radiology.schedules z WHERE z.hospital_id=i.hospital_id AND z.item_id=i.id
        ORDER BY z.revision DESC LIMIT 1) s ON true
    LEFT JOIN hospitalflow_equipment.reservations q ON q.hospital_id=s.hospital_id AND q.id=s.reservation_id
    LEFT JOIN hospitalflow_equipment.assets a ON a.hospital_id=s.hospital_id AND a.id=s.asset_id
    LEFT JOIN hospitalflow_equipment.categories c ON c.hospital_id=a.hospital_id AND c.id=a.category_id
    LEFT JOIN LATERAL (SELECT a.safety_generation=s.generation AND c.version=s.category_version
        AND hospitalflow_equipment.eligible(a) AS valid WHERE a.id IS NOT NULL) d ON true
    LEFT JOIN hospitalflow_radiology.arrivals y ON y.hospital_id=s.hospital_id AND y.schedule_id=s.id
    LEFT JOIN hospitalflow_radiology.executions x ON x.hospital_id=i.hospital_id AND x.item_id=i.id
    LEFT JOIN hospitalflow_radiology.reports v ON v.hospital_id=i.hospital_id AND v.item_id=i.id
    LEFT JOIN hospitalflow_radiology.report_releases p ON p.hospital_id=v.hospital_id AND p.report_id=v.id AND p.number=v.effective_number
    WHERE i.hospital_id=h AND i.request_id=r.id ORDER BY t.code;
END;
$$;

CREATE FUNCTION hospitalflow_radiology.read_schedules(h uuid,item_key uuid,max_rows integer,page_offset integer DEFAULT 0)
RETURNS TABLE(schedule_id uuid,revision integer,room_id uuid,asset_id uuid,starts_at text,ends_at text,
    time_zone text,reservation_id uuid,reservation_phase text,end_reason text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_radiology.request_items := hospitalflow_radiology.get_item(h,item_key);
BEGIN
    PERFORM hospitalflow_radiology.read_request_context(h,i.request_id,'radiology.history.read');
    PERFORM hospitalflow_radiology.require_state(max_rows BETWEEN 1 AND 100 AND page_offset>=0,'Invalid schedule page.');
    RETURN QUERY SELECT s.id,s.revision,s.room_id,s.asset_id,hospitalflow_appointments.utc_text(s.starts_at),
        hospitalflow_appointments.utc_text(s.ends_at),s.time_zone::text,s.reservation_id,
        hospitalflow_equipment.reservation_phase(a),s.end_reason::text
    FROM hospitalflow_radiology.schedules s JOIN hospitalflow_equipment.reservations a ON a.hospital_id=s.hospital_id AND a.id=s.reservation_id
    WHERE s.hospital_id=h AND s.item_id=i.id ORDER BY s.revision DESC LIMIT max_rows OFFSET page_offset;
END;
$$;

CREATE FUNCTION hospitalflow_radiology.read_transport(h uuid,schedule_key uuid)
RETURNS TABLE(transport_request_id uuid,leg text,linked_revision integer,effective_revision integer,phase text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE s hospitalflow_radiology.schedules := hospitalflow_radiology.get_schedule(h,schedule_key);
BEGIN
    PERFORM hospitalflow_radiology.read_request_context(h,s.request_id,'radiology.history.read');
    RETURN QUERY SELECT l.transport_request_id,l.leg::text,l.transport_revision,d.plan_revision,d.phase::text
    FROM hospitalflow_radiology.transport_links l JOIN hospitalflow_transport.requests d
        ON d.hospital_id=l.hospital_id AND d.request_id=l.transport_request_id
    WHERE l.hospital_id=h AND l.schedule_id=s.id ORDER BY l.leg;
END;
$$;

CREATE FUNCTION hospitalflow_radiology.read_studies(h uuid,execution_key uuid,max_rows integer,page_offset integer DEFAULT 0)
RETURNS TABLE(reference_id uuid,source_system text,accession text,registered_at text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE x hospitalflow_radiology.executions := hospitalflow_radiology.get_execution(h,execution_key);
    r hospitalflow_radiology.requests := hospitalflow_radiology.read_request_context(h,x.request_id,'radiology.study.register');
    i hospitalflow_radiology.request_items := hospitalflow_radiology.get_item(h,x.item_id);
    staff_key uuid := hospitalflow_care.current_staff(h);
BEGIN
    PERFORM hospitalflow_radiology.authorize(staff_key=x.operator_staff_id OR staff_key=i.reporter_staff_id
        OR hospitalflow_radiology.qualified(h,staff_key,i.exam_revision_id,r.department_id,'radiology.report.verify'));
    PERFORM hospitalflow_radiology.require_state(max_rows BETWEEN 1 AND 100 AND page_offset>=0,'Invalid study page.');
    RETURN QUERY SELECT s.id,s.source_system::text,s.accession::text,hospitalflow_appointments.utc_text(s.registered_at)
    FROM hospitalflow_radiology.study_references s WHERE s.hospital_id=h AND s.execution_id=x.id
    ORDER BY s.registered_at DESC,s.id LIMIT max_rows OFFSET page_offset;
END;
$$;

CREATE FUNCTION hospitalflow_radiology.read_released(h uuid,request_key uuid,include_history boolean,max_rows integer,page_offset integer DEFAULT 0)
RETURNS TABLE(release_id uuid,item_id uuid,version_id uuid,number integer,effective boolean,important boolean,
    released_at text,narrative text,study_reference_id uuid,acknowledged_at text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_radiology.requests%ROWTYPE;
BEGIN
    SELECT * INTO r FROM hospitalflow_radiology.requests WHERE hospital_id=h AND id=request_key;
    PERFORM hospitalflow_radiology.authorize(r.id IS NOT NULL AND hospitalflow_radiology.care_can_read(r,'radiology.report.read.released'));
    PERFORM hospitalflow_radiology.require_state(include_history IS NOT NULL AND max_rows BETWEEN 1 AND 100 AND page_offset>=0,'Invalid report page.');
    RETURN QUERY SELECT e.id,w.item_id,e.version_id,e.number,e.number=w.effective_number,e.important,hospitalflow_appointments.utc_text(e.released_at),
        v.narrative::text,v.study_reference_id,hospitalflow_appointments.utc_text(a.acknowledged_at)
    FROM hospitalflow_radiology.reports w JOIN hospitalflow_radiology.report_releases e ON e.hospital_id=w.hospital_id AND e.report_id=w.id
    JOIN hospitalflow_radiology.report_versions v ON v.hospital_id=e.hospital_id AND v.id=e.version_id
    LEFT JOIN hospitalflow_radiology.acknowledgments a ON a.hospital_id=e.hospital_id AND a.release_id=e.id
        AND a.acknowledged_by_staff_id=hospitalflow_care.current_staff(h)
    WHERE w.hospital_id=h AND w.request_id=r.id AND (include_history OR e.number=w.effective_number)
    ORDER BY e.released_at DESC,e.number DESC,e.id LIMIT max_rows OFFSET page_offset;
END;
$$;

CREATE FUNCTION hospitalflow_radiology.review_versions(h uuid,item_key uuid,max_rows integer,page_offset integer DEFAULT 0)
RETURNS TABLE(version_id uuid,number integer,submitted boolean,approved boolean,rejection_reason text,release_id uuid,
    correction_reason text,narrative text,study_reference_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_radiology.request_items := hospitalflow_radiology.get_item(h,item_key);
    staff_key uuid := hospitalflow_care.current_staff(h);
    assigned_author boolean := COALESCE(staff_key=i.reporter_staff_id
        AND hospitalflow_radiology.qualified(h,staff_key,i.exam_revision_id,i.department_id,'radiology.report.record'),false);
BEGIN
    PERFORM hospitalflow_radiology.authorize(assigned_author
        OR hospitalflow_radiology.qualified(h,staff_key,i.exam_revision_id,i.department_id,'radiology.report.verify'));
    PERFORM hospitalflow_radiology.require_state(max_rows BETWEEN 1 AND 100 AND page_offset>=0,'Invalid report page.');
    RETURN QUERY SELECT v.id,v.number,s.version_id IS NOT NULL,x.approved,x.rejection_reason::text,e.id,
        v.correction_reason::text,v.narrative::text,v.study_reference_id
    FROM hospitalflow_radiology.reports w JOIN hospitalflow_radiology.report_versions v ON v.hospital_id=w.hospital_id AND v.report_id=w.id
    LEFT JOIN hospitalflow_radiology.report_submissions s ON s.hospital_id=v.hospital_id AND s.version_id=v.id
    LEFT JOIN hospitalflow_radiology.report_verifications x ON x.hospital_id=v.hospital_id AND x.version_id=v.id
    LEFT JOIN hospitalflow_radiology.report_releases e ON e.hospital_id=v.hospital_id AND e.version_id=v.id
    WHERE w.hospital_id=h AND w.item_id=i.id AND (assigned_author OR s.version_id IS NOT NULL)
    ORDER BY v.number DESC LIMIT max_rows OFFSET page_offset;
END;
$$;

CREATE FUNCTION hospitalflow_radiology.read_history(h uuid,order_key uuid,max_rows integer,page_offset integer DEFAULT 0)
RETURNS TABLE(event_type text,resource_id uuid,recorded_at text,facts jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE o hospitalflow_radiology.requests := hospitalflow_radiology.read_request_context(h,order_key,'radiology.history.read');
BEGIN
    PERFORM hospitalflow_radiology.require_state(max_rows BETWEEN 1 AND 100 AND page_offset>=0,'Invalid laboratory page size.');
    RETURN QUERY SELECT e.event_type::text,e.resource_id,hospitalflow_appointments.utc_text(e.created_at),e.details
    FROM hospitalflow_workflow.workflow_events e WHERE e.hospital_id=h AND e.request_id=o.id AND e.event_type LIKE 'radiology.%'
    ORDER BY e.created_at DESC,e.id DESC LIMIT max_rows OFFSET page_offset;
END;
$$;


CREATE FUNCTION hospitalflow_radiology.guard_schedule()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_radiology.require_state(EXISTS (
        SELECT 1 FROM hospitalflow_equipment.reservations r WHERE r.hospital_id=NEW.hospital_id AND r.asset_id=NEW.asset_id
            AND r.request_id=NEW.request_id AND r.id=NEW.reservation_id AND r.purpose='RADIOLOGY'
            AND r.planned_start=NEW.starts_at AND r.planned_end=NEW.ends_at
            AND r.confirmed_at IS NOT NULL AND r.released_at IS NULL
    ),'Exam scheduling requires the exact confirmed canonical interval.');
    RETURN NEW;
END;
$$;
CREATE TRIGGER radiology_schedule_guard BEFORE INSERT ON hospitalflow_radiology.schedules
FOR EACH ROW EXECUTE FUNCTION hospitalflow_radiology.guard_schedule();

CREATE FUNCTION hospitalflow_radiology.protect_rows()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE allowed text[];
BEGIN
    IF TG_OP<>'UPDATE' THEN
        RAISE EXCEPTION 'Radiology history is retained.' USING ERRCODE='23514';
    END IF;
    CASE TG_TABLE_NAME
        WHEN 'examination_types' THEN
            allowed := ARRAY['active','version'];
            PERFORM hospitalflow_radiology.require_state(NEW.version=OLD.version+1,'Invalid catalog version.');
        WHEN 'requests' THEN
            allowed := ARRAY['version'];
            PERFORM hospitalflow_radiology.require_state(NEW.version=OLD.version+1,'Invalid request version.');
        WHEN 'request_items' THEN
            allowed := ARRAY['reviewed_by_staff_id','reviewed_at','disposition','disposition_reason','disposition_by_staff_id',
                'disposed_at','reporter_staff_id','reporter_assigned_by_id','reporter_assigned_at'];
            PERFORM hospitalflow_radiology.require_state(
                OLD.disposition IS NULL AND (OLD.reviewed_at IS NULL OR
                    (NEW.reviewed_at,NEW.reviewed_by_staff_id) IS NOT DISTINCT FROM (OLD.reviewed_at,OLD.reviewed_by_staff_id))
                AND (OLD.reporter_staff_id IS NULL OR (NEW.reporter_staff_id,NEW.reporter_assigned_by_id,NEW.reporter_assigned_at)
                    IS NOT DISTINCT FROM (OLD.reporter_staff_id,OLD.reporter_assigned_by_id,OLD.reporter_assigned_at)),
                'Review, disposition and reporting responsibility are preserved.');
        WHEN 'schedules' THEN
            allowed := ARRAY['ended_by_staff_id','ended_at','end_reason'];
            PERFORM hospitalflow_radiology.require_state(OLD.ended_at IS NULL AND NEW.ended_at IS NOT NULL AND EXISTS (
                SELECT 1 FROM hospitalflow_equipment.reservations r WHERE r.hospital_id=OLD.hospital_id AND r.id=OLD.reservation_id
                    AND r.released_at IS NOT NULL AND ((r.end_reason::text=NEW.end_reason::text)
                        OR (r.end_reason='CANCELLED' AND NEW.end_reason='RESCHEDULED'))
            ),'End the canonical reservation before closing the schedule.');
        WHEN 'executions' THEN
            allowed := ARRAY['state','ended_at'];
            PERFORM hospitalflow_radiology.require_state(OLD.state='RUNNING' AND NEW.state IN ('COMPLETED','INTERRUPTED'),
                'Only active execution can receive an outcome.');
        WHEN 'reports' THEN
            allowed := ARRAY['latest_number','effective_number'];
            PERFORM hospitalflow_radiology.require_state(
                (NEW.latest_number=OLD.latest_number+1 AND NEW.effective_number IS NOT DISTINCT FROM OLD.effective_number
                    AND EXISTS (SELECT 1 FROM hospitalflow_radiology.report_versions v
                        WHERE v.hospital_id=NEW.hospital_id AND v.report_id=NEW.id AND v.number=NEW.latest_number))
                OR (NEW.latest_number=OLD.latest_number AND NEW.effective_number=NEW.latest_number
                    AND NEW.effective_number>COALESCE(OLD.effective_number,0)),
                'Invalid report version transition.');
        ELSE
            RAISE EXCEPTION 'Radiology evidence is immutable.' USING ERRCODE='23514';
    END CASE;
    PERFORM hospitalflow_radiology.require_state((to_jsonb(NEW)-allowed)=(to_jsonb(OLD)-allowed),
        'Radiology identity and history are immutable.');
    RETURN NEW;
END;
$$;

DO $$
DECLARE relation regclass;
BEGIN
    FOR relation IN SELECT c.oid::regclass FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='hospitalflow_radiology' AND c.relkind='r'
    LOOP
        EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',relation);
        EXECUTE format('CREATE POLICY radiology_runtime_deny ON %s AS RESTRICTIVE TO hospitalflow_runtime USING (false) WITH CHECK (false)',relation);
        EXECUTE format('CREATE TRIGGER radiology_no_truncate BEFORE TRUNCATE ON %s FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_radiology.protect_rows()',relation);
        EXECUTE format('CREATE TRIGGER radiology_protect BEFORE UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION hospitalflow_radiology.protect_rows()',relation);
    END LOOP;
END;
$$;

REVOKE ALL ON SCHEMA hospitalflow_radiology FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;
REVOKE ALL ON ALL TABLES IN SCHEMA hospitalflow_radiology FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hospitalflow_radiology FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;
REVOKE ALL ON TYPE
    hospitalflow_radiology.modality,
    hospitalflow_radiology.item_disposition,
    hospitalflow_radiology.item_reason,
    hospitalflow_radiology.schedule_end,
    hospitalflow_radiology.transport_leg,
    hospitalflow_radiology.execution_state,
    hospitalflow_radiology.correction_reason,
    hospitalflow_radiology.verification_rejection
FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;

GRANT USAGE ON SCHEMA hospitalflow_radiology TO hospitalflow_runtime;
GRANT USAGE ON TYPE hospitalflow_radiology.modality,hospitalflow_radiology.item_reason,hospitalflow_radiology.transport_leg,
    hospitalflow_radiology.correction_reason,hospitalflow_radiology.verification_rejection TO hospitalflow_runtime;

GRANT EXECUTE ON FUNCTION
    hospitalflow_radiology.configure_examination(uuid,uuid,text,boolean,integer,uuid),
    hospitalflow_radiology.publish_examination(uuid,uuid,text,hospitalflow_radiology.modality,integer,hospitalflow_equipment.category_code,hospitalflow_equipment.capability_code,uuid,boolean,jsonb,integer,uuid),
    hospitalflow_radiology.create_request(uuid,uuid,uuid,uuid,uuid,uuid[],hospitalflow_workflow.priority,uuid),
    hospitalflow_radiology.review_item(uuid,uuid,boolean,hospitalflow_radiology.item_reason,integer,uuid),
    hospitalflow_radiology.cancel_item(uuid,uuid,hospitalflow_radiology.item_reason,integer,uuid),
    hospitalflow_radiology.assign_operator(uuid,uuid,uuid,boolean,integer,uuid),
    hospitalflow_radiology.respond_assignment(uuid,uuid,uuid,boolean,integer,uuid),
    hospitalflow_radiology.assign_reporter(uuid,uuid,uuid,integer,uuid),
    hospitalflow_radiology.schedule_exam(uuid,uuid,uuid,uuid,text,integer,uuid),
    hospitalflow_radiology.reschedule_exam(uuid,uuid,uuid,uuid,uuid,text,integer,uuid),
    hospitalflow_radiology.cancel_schedule(uuid,uuid,boolean,integer,uuid),
    hospitalflow_radiology.record_preparation(uuid,uuid,uuid,boolean,integer,uuid),
    hospitalflow_radiology.record_clearance(uuid,uuid,boolean,integer,uuid),
    hospitalflow_radiology.link_transport(uuid,uuid,uuid,hospitalflow_radiology.transport_leg,integer,uuid),
    hospitalflow_radiology.confirm_arrival(uuid,uuid,uuid,uuid,uuid,integer,uuid),
    hospitalflow_radiology.start_exam(uuid,uuid,integer,uuid),
    hospitalflow_radiology.end_exam(uuid,uuid,boolean,integer,uuid),
    hospitalflow_radiology.register_study(uuid,uuid,uuid,uuid,text,text,text,text,integer,uuid),
    hospitalflow_radiology.record_report(uuid,uuid,uuid,text,integer,uuid),
    hospitalflow_radiology.correct_report(uuid,uuid,uuid,hospitalflow_radiology.correction_reason,uuid,text,integer,uuid),
    hospitalflow_radiology.submit_report(uuid,uuid,integer,uuid),
    hospitalflow_radiology.verify_report(uuid,uuid,boolean,hospitalflow_radiology.verification_rejection,integer,uuid),
    hospitalflow_radiology.release_report(uuid,uuid,boolean,integer,uuid),
    hospitalflow_radiology.acknowledge_report(uuid,uuid,integer,uuid),
    hospitalflow_radiology.close_request(uuid,uuid,integer,uuid),
    hospitalflow_radiology.read_catalog(uuid,uuid),
    hospitalflow_radiology.read_requirements(uuid,uuid),
    hospitalflow_radiology.discover_equipment(uuid,uuid,uuid,text,integer),
    hospitalflow_radiology.read_request(uuid,uuid),
    hospitalflow_radiology.read_items(uuid,uuid),
    hospitalflow_radiology.read_schedules(uuid,uuid,integer,integer),
    hospitalflow_radiology.read_transport(uuid,uuid),
    hospitalflow_radiology.read_studies(uuid,uuid,integer,integer),
    hospitalflow_radiology.read_released(uuid,uuid,boolean,integer,integer),
    hospitalflow_radiology.review_versions(uuid,uuid,integer,integer),
    hospitalflow_radiology.read_history(uuid,uuid,integer,integer)
TO hospitalflow_runtime;

WITH grants(role_code,permission_code) AS (VALUES
    ('HOSPITAL_ADMIN','radiology.catalog.read'),
    ('HOSPITAL_ADMIN','radiology.catalog.manage'),
    ('HOSPITAL_ADMIN','equipment.maintenance.schedule'),
    ('DEPARTMENT_ADMIN','radiology.catalog.read'),
    ('DEPARTMENT_ADMIN','radiology.catalog.manage'),
    ('DEPARTMENT_ADMIN','equipment.maintenance.schedule'),
    ('DOCTOR','radiology.catalog.read'),
    ('DOCTOR','radiology.request.read'),
    ('DOCTOR','radiology.preparation.record'),
    ('DOCTOR','radiology.transport.coordinate'),
    ('DOCTOR','radiology.report.read.released'),
    ('DOCTOR','radiology.report.acknowledge'),
    ('DOCTOR','radiology.history.read'),
    ('DOCTOR','radiology.request.create'),
    ('DOCTOR','radiology.request.cancel'),
    ('NURSE','radiology.catalog.read'),
    ('NURSE','radiology.request.read'),
    ('NURSE','radiology.preparation.record'),
    ('NURSE','radiology.transport.coordinate'),
    ('NURSE','radiology.report.read.released'),
    ('NURSE','radiology.report.acknowledge'),
    ('NURSE','radiology.history.read'),
    ('HEAD_NURSE','radiology.catalog.read'),
    ('HEAD_NURSE','radiology.request.read'),
    ('HEAD_NURSE','radiology.preparation.record'),
    ('HEAD_NURSE','radiology.transport.coordinate'),
    ('HEAD_NURSE','radiology.report.read.released'),
    ('HEAD_NURSE','radiology.report.acknowledge'),
    ('HEAD_NURSE','radiology.history.read'),
    ('RADIOLOGY_STAFF','radiology.catalog.read'),
    ('RADIOLOGY_STAFF','radiology.request.read'),
    ('RADIOLOGY_STAFF','radiology.request.review'),
    ('RADIOLOGY_STAFF','radiology.request.complete'),
    ('RADIOLOGY_STAFF','radiology.schedule.create'),
    ('RADIOLOGY_STAFF','radiology.schedule.reschedule'),
    ('RADIOLOGY_STAFF','radiology.equipment.reserve'),
    ('RADIOLOGY_STAFF','radiology.preparation.record'),
    ('RADIOLOGY_STAFF','radiology.arrival.confirm'),
    ('RADIOLOGY_STAFF','radiology.examination.assign'),
    ('RADIOLOGY_STAFF','radiology.examination.accept'),
    ('RADIOLOGY_STAFF','radiology.examination.execute'),
    ('RADIOLOGY_STAFF','radiology.examination.complete'),
    ('RADIOLOGY_STAFF','radiology.examination.authorize'),
    ('RADIOLOGY_STAFF','radiology.study.register'),
    ('RADIOLOGY_STAFF','radiology.report.assign'),
    ('RADIOLOGY_STAFF','radiology.report.record'),
    ('RADIOLOGY_STAFF','radiology.report.verify'),
    ('RADIOLOGY_STAFF','radiology.report.release'),
    ('RADIOLOGY_STAFF','radiology.report.correct'),
    ('RADIOLOGY_STAFF','radiology.history.read')
), permissions AS (
    INSERT INTO hospitalflow_iam.permissions(code,description)
    SELECT DISTINCT permission_code,replace(permission_code,'.',' ')||' in the authorized hospital context' FROM grants
    RETURNING id,code
)
INSERT INTO hospitalflow_iam.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM grants g
JOIN hospitalflow_iam.roles r ON r.code=g.role_code AND r.scope='HOSPITAL'
JOIN permissions p ON p.code=g.permission_code;

COMMIT;
