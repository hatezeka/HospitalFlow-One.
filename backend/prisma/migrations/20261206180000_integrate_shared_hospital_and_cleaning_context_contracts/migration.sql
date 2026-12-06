BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

CREATE FUNCTION hospitalflow_iam.own_hospital_metadata(target_hospital uuid)
RETURNS TABLE(hospital_id uuid, name text, time_zone text)
LANGUAGE sql VOLATILE STRICT SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT own.hospital_id, h.name::text, h.timezone::text
    FROM hospitalflow_iam.own_active_hospital_memberships(target_hospital) own
    JOIN hospitalflow.hospitals h ON h.id=own.hospital_id;
$$;

CREATE FUNCTION hospitalflow_cleaning.read_supervisor_departments(h uuid, after_id uuid, max_rows integer)
RETURNS TABLE(data jsonb, sort_at text, sort_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid;
BEGIN
    IF max_rows IS NULL OR max_rows NOT BETWEEN 1 AND 101 THEN
        RAISE EXCEPTION 'Invalid Cleaning page limit.' USING ERRCODE='22023';
    END IF;
    actor := hospitalflow_cleaning.staff_actor(h,NULL,ARRAY['CLEANING_SUPERVISOR'],'cleaning.schedule.manage');

    RETURN QUERY
    SELECT jsonb_build_object('departmentId',d.id,'code',d.code,'name',d.name),
        '1970-01-01T00:00:00.000Z'::text,d.id
    FROM hospitalflow_org.departments d
    WHERE d.hospital_id=h AND (after_id IS NULL OR d.id>after_id)
        AND hospitalflow_appointments.in_department(h,actor,d.id)
    ORDER BY d.id LIMIT max_rows;
END;
$$;

-- The retained result must require the same current Workflow authorization as the nested writes.
CREATE OR REPLACE FUNCTION hospitalflow_cleaning.set_priority(
    h uuid, task_key uuid, desired hospitalflow_workflow.priority,
    expected_request integer, expected_task integer, retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE d hospitalflow_cleaning.request_details := hospitalflow_cleaning.detail_for_task(h,task_key);
    t hospitalflow_workflow.tasks;
    r hospitalflow_workflow.service_requests;
    result uuid;
BEGIN
    PERFORM hospitalflow_cleaning.staff_actor(h,d.department_id,ARRAY['CLEANING_SUPERVISOR'],'cleaning.priority.manage');
    r := hospitalflow_workflow.lock_request(h,d.request_id);
    PERFORM hospitalflow_cleaning.authorize(
        hospitalflow_workflow.can_manage(r,'workflow.request.priority.manage')
        AND hospitalflow_workflow.can_manage(r,'workflow.task.priority.manage'));
    t := hospitalflow_cleaning.lock_task(d);
    result := hospitalflow_workflow.claim(h,'clean_priority',retry_key,jsonb_build_array(task_key,desired,expected_request,expected_task));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_cleaning.verify_version(t.version,expected_task);
    PERFORM hospitalflow_workflow.set_priority_internal(h,d.request_id,NULL,desired,expected_request,gen_random_uuid());
    PERFORM hospitalflow_workflow.set_priority_internal(h,d.request_id,task_key,desired,expected_task,gen_random_uuid());
    RETURN hospitalflow_workflow.retain_result(h,'clean_priority',retry_key,task_key);
END;
$$;

ALTER FUNCTION hospitalflow_iam.own_hospital_metadata(uuid) OWNER TO CURRENT_USER;
ALTER FUNCTION hospitalflow_cleaning.read_supervisor_departments(uuid,uuid,integer) OWNER TO CURRENT_USER;
REVOKE ALL ON FUNCTION
    hospitalflow_iam.own_hospital_metadata(uuid),
    hospitalflow_cleaning.read_supervisor_departments(uuid,uuid,integer)
FROM PUBLIC, hospitalflow_identity_sync, hospitalflow_notification_worker;
GRANT EXECUTE ON FUNCTION
    hospitalflow_iam.own_hospital_metadata(uuid),
    hospitalflow_cleaning.read_supervisor_departments(uuid,uuid,integer)
TO hospitalflow_runtime;

COMMIT;
