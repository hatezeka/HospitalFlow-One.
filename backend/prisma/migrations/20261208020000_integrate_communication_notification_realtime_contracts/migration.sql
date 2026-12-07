BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

-- Owner-only endpoint state. Neither provider references nor proofs leave this projection.
CREATE FUNCTION hospitalflow_communication.read_own_endpoints(
    h uuid, endpoint_key uuid, after_id uuid, max_rows integer
)
RETURNS TABLE(endpoint_id uuid, channel text, created_at text, verified_at text, revoked_at text, status text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_communication.member(h,'notification.channel.manage');
BEGIN
    PERFORM hospitalflow_communication.require_state(
        max_rows BETWEEN 1 AND 100 AND (endpoint_key IS NULL OR after_id IS NULL),
        'Invalid endpoint page.'
    );
    RETURN QUERY SELECT e.id,e.channel::text,hospitalflow_appointments.utc_text(e.created_at),
        hospitalflow_appointments.utc_text(e.verified_at),hospitalflow_appointments.utc_text(e.revoked_at),
        CASE WHEN e.revoked_at IS NOT NULL THEN 'REVOKED'
             WHEN e.verified_at IS NOT NULL THEN 'VERIFIED' ELSE 'PENDING' END
    FROM hospitalflow_communication.channel_endpoints e
    WHERE e.hospital_id=h AND e.membership_id=actor
        AND (endpoint_key IS NULL OR e.id=endpoint_key)
        AND (after_id IS NULL OR e.id>after_id)
    ORDER BY e.id LIMIT max_rows;
END;
$$;

-- Fold only the currently authorized recipient projection with constant aggregation memory.
-- Permission or relationship changes can remove rows even with no new outbox entry.
CREATE FUNCTION hospitalflow_communication.inbox_revision(h uuid)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_communication.member(h,'notification.inbox.read');
BEGIN
    RETURN (
        SELECT encode(sha256(convert_to(
            count(*)::text || ':' || COALESCE(bit_xor(
                ('x' || encode(sha256(convert_to(jsonb_build_array(
                    r.id, extract(epoch FROM r.read_at), extract(epoch FROM r.acknowledged_at),
                    extract(epoch FROM r.archived_at)
                )::text,'UTF8')),'hex'))::bit(256)
            )::text,''),'UTF8')),'hex')
        FROM hospitalflow_communication.recipients r
        WHERE r.hospital_id=h AND r.membership_id=actor AND hospitalflow_communication.recipient_allowed(r)
    );
END;
$$;

-- The provider adapter, not the HTTP client, is responsible for ownership proof.
CREATE FUNCTION hospitalflow_communication.pending_endpoint_verifications(h uuid, after_id uuid, max_rows integer)
RETURNS TABLE(endpoint_id uuid, membership_id uuid, endpoint_reference uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_communication.worker(h);
    PERFORM hospitalflow_communication.require_state(max_rows BETWEEN 1 AND 50,'Invalid verification batch.');
    RETURN QUERY SELECT e.id,e.membership_id,e.endpoint_reference
    FROM hospitalflow_communication.channel_endpoints e
    WHERE e.hospital_id=h AND e.channel='PUSH' AND e.verified_at IS NULL AND e.revoked_at IS NULL
        AND (after_id IS NULL OR e.id>after_id)
        AND hospitalflow_communication.member_grant(h,e.membership_id,'notification.channel.manage')
    ORDER BY e.id LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_communication.due_escalations(h uuid, max_rows integer)
RETURNS TABLE(recipient_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_communication.worker(h);
    PERFORM hospitalflow_communication.require_state(max_rows BETWEEN 1 AND 50,'Invalid escalation batch.');
    RETURN QUERY SELECT r.id
    FROM hospitalflow_communication.recipients r
    JOIN hospitalflow_communication.notifications n ON n.source_hospital_id=h AND n.id=r.notification_id
    JOIN hospitalflow_communication.policy_revisions v ON v.hospital_id=h AND v.id=n.revision_id
    WHERE r.source_hospital_id=h AND r.hospital_id=h AND v.escalate_to_care_lead
        AND r.acknowledged_at IS NULL AND NOT r.is_escalation AND r.acknowledgment_due_at<=clock_timestamp()
        AND NOT EXISTS (SELECT 1 FROM hospitalflow_communication.escalations e WHERE e.recipient_id=r.id)
    ORDER BY r.acknowledgment_due_at,r.id LIMIT max_rows;
END;
$$;

-- Apply a definite invalid-destination response only to the destination bound to this attempt.
-- The native function records the terminal outcome and releases the lease in the same transaction.
CREATE FUNCTION hospitalflow_communication.reject_invalid_endpoint(h uuid, job_key uuid, fence_value uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE job hospitalflow_communication.delivery_jobs%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_communication.worker(h);
    SELECT * INTO job FROM hospitalflow_communication.delivery_jobs j
    WHERE j.hospital_id=h AND j.id=job_key FOR UPDATE;
    PERFORM hospitalflow_communication.authorize(
        job.status='LEASED' AND job.lease_token=fence_value AND job.lease_until>clock_timestamp()
    );
    result := hospitalflow_communication.record_outcome(h,job_key,fence_value,'PERMANENT_FAILURE',NULL);
    UPDATE hospitalflow_communication.channel_endpoints e
    SET revoked_at=GREATEST(clock_timestamp(),e.verified_at,e.created_at)
    WHERE e.hospital_id=h AND e.id=job.endpoint_id AND e.membership_id=job.membership_id AND e.revoked_at IS NULL;
    IF FOUND THEN
        PERFORM hospitalflow_communication.audit(h,NULL,job.endpoint_id,'endpoint.invalidated');
    END IF;
    RETURN result;
END;
$$;

CREATE FUNCTION hospitalflow_communication.worker_queue_metrics(h uuid)
RETURNS TABLE(pending bigint, retrying bigint, failed bigint, uncertain bigint, lag_seconds integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE oldest timestamptz;
BEGIN
    PERFORM hospitalflow_communication.worker(h);
    SELECT x.created_at INTO oldest FROM hospitalflow_communication.pending_event_handoffs(h,1) x;
    RETURN QUERY SELECT
        count(*) FILTER (WHERE j.status IN ('QUEUED','LEASED','RETRY_WAIT')),
        count(*) FILTER (WHERE j.status='RETRY_WAIT'),
        count(*) FILTER (WHERE j.status IN ('FAILED','EXHAUSTED','BLOCKED')),
        count(*) FILTER (WHERE j.status='UNKNOWN'),
        LEAST(2147483647,GREATEST(0,floor(extract(epoch FROM clock_timestamp() - LEAST(
            oldest, min(j.created_at) FILTER (WHERE j.status IN ('QUEUED','LEASED','RETRY_WAIT'))
        )))))::integer
    FROM hospitalflow_communication.delivery_jobs j WHERE j.hospital_id=h;
END;
$$;

REVOKE ALL ON FUNCTION hospitalflow_communication.read_own_endpoints(uuid,uuid,uuid,integer),
    hospitalflow_communication.inbox_revision(uuid),
    hospitalflow_communication.pending_endpoint_verifications(uuid,uuid,integer),
    hospitalflow_communication.due_escalations(uuid,integer),
    hospitalflow_communication.reject_invalid_endpoint(uuid,uuid,uuid),
    hospitalflow_communication.worker_queue_metrics(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION hospitalflow_communication.read_own_endpoints(uuid,uuid,uuid,integer),
    hospitalflow_communication.inbox_revision(uuid) TO hospitalflow_runtime;
GRANT EXECUTE ON FUNCTION hospitalflow_communication.pending_endpoint_verifications(uuid,uuid,integer),
    hospitalflow_communication.due_escalations(uuid,integer),
    hospitalflow_communication.reject_invalid_endpoint(uuid,uuid,uuid),
    hospitalflow_communication.worker_queue_metrics(uuid) TO hospitalflow_notification_worker;

COMMIT;
