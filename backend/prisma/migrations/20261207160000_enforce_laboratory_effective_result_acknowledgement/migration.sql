BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

-- Null is an unspecified policy. Historical releases are preserved without a backfill.
ALTER TABLE hospitalflow_laboratory.result_releases
    ADD COLUMN acknowledgement_required boolean,
    ADD COLUMN acknowledgement_policy_number integer,
    ADD CONSTRAINT laboratory_release_ack_policy_shape CHECK (
        (acknowledgement_required IS NULL)=(acknowledgement_policy_number IS NULL)
        AND (acknowledgement_policy_number IS NULL OR acknowledgement_policy_number BETWEEN 1 AND number)
    ),
    ADD CONSTRAINT laboratory_release_ack_policy_origin_fkey
        FOREIGN KEY (hospital_id,result_id,acknowledgement_policy_number)
        REFERENCES hospitalflow_laboratory.result_releases(hospital_id,result_id,number)
        ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Invoked only by reviewed readers and the close command under its existing order lock.
CREATE FUNCTION hospitalflow_laboratory.pending_result_acknowledgements(h uuid,order_key uuid)
RETURNS integer LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT count(*)::integer
    FROM hospitalflow_laboratory.results r
    JOIN hospitalflow_laboratory.result_releases e
        ON (e.hospital_id,e.result_id,e.number)=(r.hospital_id,r.id,r.effective_number)
    WHERE r.hospital_id=h AND r.order_id=order_key AND e.acknowledgement_required IS TRUE
        AND NOT EXISTS (SELECT 1 FROM hospitalflow_laboratory.acknowledgments a
            WHERE a.hospital_id=h AND a.release_id=e.id);
$$;

CREATE FUNCTION hospitalflow_laboratory.release_result_with_acknowledgement(
    h uuid,version_key uuid,important_value boolean,ack_required boolean,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v hospitalflow_laboratory.result_versions := hospitalflow_laboratory.get_version(h,version_key);
    i hospitalflow_laboratory.order_items := hospitalflow_laboratory.result_item(v);
    o hospitalflow_laboratory.orders := hospitalflow_laboratory.lock_order(h,i.order_id);
    by_staff uuid := hospitalflow_laboratory.specialist(o,i,'laboratory.result.release');
    t hospitalflow_workflow.tasks := hospitalflow_laboratory.task(i);
    r hospitalflow_laboratory.results%ROWTYPE;
    prior hospitalflow_laboratory.result_releases%ROWTYPE;
    policy_number integer;
    required_value boolean;
    result uuid;
BEGIN
    PERFORM hospitalflow_laboratory.authorize(by_staff<>v.recorded_by_staff_id);
    -- Keep the exact historical fingerprint when the optional declaration is omitted.
    result := hospitalflow_workflow.claim(h,'lab_result_release',retry_key,
        CASE WHEN ack_required IS NULL THEN jsonb_build_array(version_key,important_value,expected)
            ELSE jsonb_build_array(version_key,important_value,expected,ack_required) END);
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_laboratory.require_version(o.version,expected);
    r := hospitalflow_laboratory.latest_result(v);
    PERFORM hospitalflow_laboratory.require_state(important_value IS NOT NULL AND EXISTS (
        SELECT 1 FROM hospitalflow_laboratory.result_verifications s WHERE s.hospital_id=h AND s.version_id=v.id AND s.approved
    ),'Release requires positive verification of the exact version and an explicit importance designation.');
    IF v.replaces_number IS NOT NULL THEN
        SELECT * INTO STRICT prior FROM hospitalflow_laboratory.result_releases e
        WHERE e.hospital_id=h AND e.result_id=r.id AND e.number=v.replaces_number AND e.number=r.effective_number;
    END IF;
    IF prior.acknowledgement_required IS NOT NULL THEN
        PERFORM hospitalflow_laboratory.require_state(ack_required IS NULL OR ack_required=prior.acknowledgement_required,
            'A correction must preserve the established acknowledgement policy.');
        required_value := prior.acknowledgement_required;
        policy_number := prior.acknowledgement_policy_number;
    ELSIF ack_required IS NOT NULL THEN
        -- An explicit declaration on a correction is allowed only for an open legacy order.
        PERFORM hospitalflow_laboratory.require_open(o);
        required_value := ack_required;
        policy_number := v.number;
    END IF;
    INSERT INTO hospitalflow_laboratory.result_releases(hospital_id,result_id,version_id,number,important,released_by_staff_id,
        acknowledgement_required,acknowledgement_policy_number)
    VALUES(h,r.id,v.id,v.number,important_value,by_staff,required_value,policy_number) RETURNING id INTO result;
    UPDATE hospitalflow_laboratory.results SET effective_number=v.number WHERE id=r.id;
    IF v.replaces_number IS NULL THEN
        PERFORM hospitalflow_laboratory.require_open(o);
        PERFORM hospitalflow_laboratory.require_state(t.status='VERIFIED','Initial release requires verified workflow work.');
        UPDATE hospitalflow_workflow.task_assignments SET status='FINISHED',ended_at=GREATEST(clock_timestamp(),created_at)
        WHERE hospital_id=h AND task_id=t.id AND status='ACCEPTED' AND ended_at IS NULL;
        PERFORM hospitalflow_laboratory.require_state(FOUND,'Release requires the accepted processing assignment.');
        UPDATE hospitalflow_workflow.tasks SET status='COMPLETED',version=version+1 WHERE id=t.id;
    END IF;
    PERFORM hospitalflow_laboratory.touch(o);
    PERFORM hospitalflow_laboratory.event(h,o.id,result,'result.released',
        jsonb_strip_nulls(jsonb_build_object('versionId',v.id,'number',v.number,'supersedesNumber',v.replaces_number,
            'acknowledgementRequired',required_value,'acknowledgementPolicyNumber',policy_number)));
    IF important_value THEN
        PERFORM hospitalflow_laboratory.event(h,o.id,result,'result.important_notice',jsonb_build_object('versionId',v.id));
    END IF;
    RETURN hospitalflow_workflow.retain_result(h,'lab_result_release',retry_key,result);
END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_laboratory.release_result(
    h uuid,version_key uuid,important_value boolean,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_laboratory.release_result_with_acknowledgement(h,version_key,important_value,NULL,expected,retry_key);
$$;

CREATE OR REPLACE FUNCTION hospitalflow_laboratory.close_order(h uuid,order_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE o hospitalflow_laboratory.orders := hospitalflow_laboratory.lock_order(h,order_key);
    r hospitalflow_workflow.service_requests%ROWTYPE;
    result uuid;
    cancel_all boolean;
BEGIN
    PERFORM hospitalflow_laboratory.lab_actor(o,'laboratory.order.complete');
    result := hospitalflow_workflow.claim(h,'lab_order_close',retry_key,jsonb_build_array(order_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_laboratory.require_version(o.version,expected);
    PERFORM hospitalflow_laboratory.require_state(NOT hospitalflow_laboratory.has_pending_correction(h,o.id),
        'Pending corrections must receive a disposition.');
    PERFORM hospitalflow_laboratory.require_state(hospitalflow_laboratory.pending_result_acknowledgements(h,o.id)=0,
        'Acknowledge each required effective result before closing the laboratory order.');
    PERFORM hospitalflow_laboratory.require_state(NOT EXISTS (
        SELECT 1 FROM hospitalflow_laboratory.order_items i JOIN hospitalflow_workflow.tasks t ON t.id=i.task_id AND t.hospital_id=i.hospital_id
        LEFT JOIN hospitalflow_laboratory.results x ON x.hospital_id=i.hospital_id AND x.item_id=i.id
        WHERE i.hospital_id=h AND i.order_id=o.id AND NOT (
            (t.status='CANCELLED' AND i.cancelled_at IS NOT NULL) OR (t.status='COMPLETED' AND x.effective_number IS NOT NULL)
        )
    ),'Every laboratory item needs a released result or explicit cancellation.');
    SELECT * INTO STRICT r FROM hospitalflow_workflow.service_requests WHERE hospital_id=h AND id=o.id;
    cancel_all := NOT EXISTS (SELECT 1 FROM hospitalflow_workflow.tasks t WHERE t.hospital_id=h AND t.request_id=o.id AND t.status='COMPLETED');
    result := hospitalflow_workflow.finish_request_internal(h,o.id,cancel_all,r.version,gen_random_uuid());
    PERFORM hospitalflow_laboratory.touch(o);
    PERFORM hospitalflow_laboratory.event(h,o.id,o.id,CASE WHEN cancel_all THEN 'order.cancelled' ELSE 'order.completed' END);
    RETURN hospitalflow_workflow.retain_result(h,'lab_order_close',retry_key,result);
END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_laboratory.read_api_orders(
    h uuid,order_key uuid,department_key uuid,encounter_key uuid,after_at timestamptz,after_id uuid,max_rows integer
) RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_laboratory.require_state(max_rows BETWEEN 1 AND 101
        AND (after_at IS NULL)=(after_id IS NULL),'Invalid Laboratory page boundary.');
    IF order_key IS NOT NULL THEN
        PERFORM hospitalflow_laboratory.read_order_context(h,order_key,'laboratory.order.read');
    ELSE
        PERFORM hospitalflow_laboratory.authorize(hospitalflow_care.current_staff(h) IS NOT NULL
            AND hospitalflow_iam.has_hospital_permission(h,'laboratory.order.read'));
    END IF;
    RETURN QUERY SELECT jsonb_build_object('orderId',o.id,'patientId',o.patient_id,'encounterId',o.encounter_id,
        'requesterStaffId',o.ordered_by_staff_id,'departmentId',o.department_id,'sourceDepartmentId',o.source_department_id,
        'version',o.version,'orderedAt',hospitalflow_appointments.utc_text(o.ordered_at),'reviewedAt',hospitalflow_appointments.utc_text(o.reviewed_at),
        'status',r.status,'totalItems',n.total,'resolvedItems',n.resolved,
        'pendingRequiredAcknowledgements',hospitalflow_laboratory.pending_result_acknowledgements(h,o.id)),hospitalflow_appointments.utc_text(o.ordered_at),o.id
    FROM hospitalflow_laboratory.orders o
    JOIN hospitalflow_workflow.service_requests r ON (r.hospital_id,r.id)=(o.hospital_id,o.id)
    CROSS JOIN LATERAL (
        SELECT count(*) AS total,count(*) FILTER (WHERE t.status IN ('COMPLETED','CANCELLED')) AS resolved
        FROM hospitalflow_laboratory.order_items i
        JOIN hospitalflow_workflow.tasks t ON (t.hospital_id,t.id)=(i.hospital_id,i.task_id)
        WHERE i.hospital_id=o.hospital_id AND i.order_id=o.id
    ) n
    WHERE o.hospital_id=h AND (order_key IS NULL OR o.id=order_key)
        AND (department_key IS NULL OR o.department_id=department_key)
        AND (encounter_key IS NULL OR o.encounter_id=encounter_key)
        AND (after_at IS NULL OR (o.ordered_at,o.id)<(after_at,after_id))
        AND (hospitalflow_laboratory.care_can_read(o,'laboratory.order.read') OR
             hospitalflow_laboratory.lab_permission(h,hospitalflow_care.current_staff(h),o.department_id,'laboratory.order.read'))
    ORDER BY o.ordered_at DESC,o.id DESC LIMIT max_rows;
END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_laboratory.read_api_releases(
    h uuid,order_key uuid,include_history boolean,after_at timestamptz,after_id uuid,max_rows integer
) RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE o hospitalflow_laboratory.orders%ROWTYPE;
BEGIN
    PERFORM hospitalflow_laboratory.require_state(max_rows BETWEEN 1 AND 101
        AND (after_at IS NULL)=(after_id IS NULL),'Invalid Laboratory page boundary.');
    SELECT * INTO o FROM hospitalflow_laboratory.orders WHERE hospital_id=h AND id=order_key;
    PERFORM hospitalflow_laboratory.authorize(o.id IS NOT NULL AND hospitalflow_laboratory.care_can_read(o,'laboratory.result.read.released'));
    RETURN QUERY SELECT jsonb_build_object('releaseId',e.id,'itemId',r.item_id,'versionId',e.version_id,'number',e.number,
        'effective',e.number=r.effective_number,'important',e.important,'releasedAt',hospitalflow_appointments.utc_text(e.released_at),
        'componentValues',hospitalflow_laboratory.values_projection(h,e.version_id),'acknowledgedAt',hospitalflow_appointments.utc_text(a.acknowledged_at),
        'acknowledgementRequired',e.acknowledgement_required,'acknowledgementPolicyNumber',e.acknowledgement_policy_number,
        'acknowledgementSatisfied',EXISTS (SELECT 1 FROM hospitalflow_laboratory.acknowledgments x
            WHERE x.hospital_id=h AND x.release_id=e.id)),
        hospitalflow_appointments.utc_text(e.released_at),e.id
    FROM hospitalflow_laboratory.results r
    JOIN hospitalflow_laboratory.result_releases e ON (e.hospital_id,e.result_id)=(r.hospital_id,r.id)
    LEFT JOIN hospitalflow_laboratory.acknowledgments a ON (a.hospital_id,a.release_id)=(e.hospital_id,e.id)
        AND a.acknowledged_by_staff_id=hospitalflow_care.current_staff(h)
    WHERE r.hospital_id=h AND r.order_id=o.id AND (include_history OR e.number=r.effective_number)
        AND (after_at IS NULL OR (e.released_at,e.id)<(after_at,after_id))
    ORDER BY e.released_at DESC,e.id DESC LIMIT max_rows;
END;
$$;

REVOKE ALL ON FUNCTION hospitalflow_laboratory.pending_result_acknowledgements(uuid,uuid)
    FROM PUBLIC,anon,authenticated,hospitalflow_runtime,hospitalflow_identity_sync,hospitalflow_notification_worker;
REVOKE ALL ON FUNCTION hospitalflow_laboratory.release_result_with_acknowledgement(uuid,uuid,boolean,boolean,integer,uuid)
    FROM PUBLIC,anon,authenticated,hospitalflow_identity_sync,hospitalflow_notification_worker;
GRANT EXECUTE ON FUNCTION hospitalflow_laboratory.release_result_with_acknowledgement(uuid,uuid,boolean,boolean,integer,uuid)
    TO hospitalflow_runtime;

COMMIT;
