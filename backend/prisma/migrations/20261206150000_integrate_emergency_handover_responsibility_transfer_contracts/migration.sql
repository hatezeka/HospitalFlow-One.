BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

CREATE FUNCTION hospitalflow_emergency.receiving_handover_scope(h uuid, incoming_key uuid, include_archive boolean)
RETURNS hospitalflow_emergency.incoming_cases
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    i hospitalflow_emergency.incoming_cases :=
        hospitalflow_emergency.incoming_scope(h,incoming_key,'emergency.handover.review',false);
BEGIN
    IF include_archive AND i.status='TRANSFERRED' THEN
        PERFORM hospitalflow_emergency.authorize(EXISTS (
            SELECT 1 FROM hospitalflow_emergency.responsibility_transfers x
            WHERE x.hospital_id=h AND x.incoming_id=i.id AND x.destination_id=i.destination_id
                AND x.receiving_staff_id=hospitalflow_care.current_staff(h)
        ));
    ELSE
        PERFORM hospitalflow_emergency.require_sharing(i);
        PERFORM hospitalflow_emergency.assigned_actor(i,'emergency.handover.review');
    END IF;
    RETURN i;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.receiving_handover_summary(
    i hospitalflow_emergency.incoming_cases, ho hospitalflow_ambulance.handovers
) RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object(
        'incomingId',i.id,'hospitalId',i.hospital_id,'senderHospitalId',i.sender_hospital_id,
        'caseId',i.case_id,'missionId',i.mission_id,'destinationId',i.destination_id,
        'handoverId',ho.id,'submittedAt',hospitalflow_ambulance.utc_text(ho.submitted_at),
        'version',i.version,'handoverVersion',COALESCE(v.version,1),
        'clarificationRequired',EXISTS (
            SELECT 1 FROM hospitalflow_emergency.handover_reviews r
            WHERE r.hospital_id=i.hospital_id AND r.incoming_id=i.id AND r.handover_version_id=v.id
                AND r.action='CLARIFICATION_REQUIRED'
        )
    )
    FROM hospitalflow_emergency.latest_handover(i.id) v;
$$;

CREATE FUNCTION hospitalflow_emergency.list_receiving_handovers(
    h uuid, before_at timestamptz, before_id uuid, take integer
) RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    department uuid := hospitalflow_emergency.receiving_unit_scope(h,'emergency.handover.review');
    actor uuid := hospitalflow_care.current_staff(h);
BEGIN
    PERFORM hospitalflow_emergency.require_receiving_page(before_at,before_id,take);
    RETURN QUERY SELECT hospitalflow_emergency.receiving_handover_summary(i,ho),
        hospitalflow_ambulance.utc_text(ho.submitted_at),i.id
    FROM hospitalflow_emergency.incoming_cases i
    JOIN hospitalflow.hospitals sender ON sender.id=i.sender_hospital_id AND sender.status='ACTIVE'
    JOIN hospitalflow_ambulance.missions m ON m.hospital_id=i.sender_hospital_id AND m.id=i.mission_id
        AND m.status='HANDOVER_PENDING'
    JOIN hospitalflow_ambulance.handovers ho ON ho.hospital_id=i.sender_hospital_id AND ho.mission_id=i.mission_id
        AND ho.destination_id=i.destination_id AND ho.submitted_at IS NOT NULL
    WHERE i.hospital_id=h AND i.department_id=department AND i.status='ACKNOWLEDGED'
        AND i.destination_id=(hospitalflow_ambulance.current_destination(i.sender_hospital_id,i.mission_id)).id
        AND (before_at IS NULL OR (ho.submitted_at,i.id)<(before_at,before_id))
        AND EXISTS (
            SELECT 1 FROM hospitalflow_emergency.team_assignments a
            JOIN hospitalflow_emergency.assigned_members am ON am.hospital_id=a.hospital_id AND am.assignment_id=a.id
            JOIN hospitalflow_emergency.team_members tm ON tm.hospital_id=am.hospital_id AND tm.team_id=am.team_id
                AND tm.id=am.member_id AND tm.staff_id=actor
            WHERE a.hospital_id=h AND a.incoming_id=i.id AND a.released_at IS NULL
                AND am.staff_id=actor AND am.released_at IS NULL AND am.acknowledged_at IS NOT NULL
                AND hospitalflow_emergency.member_eligible(tm)
                AND EXISTS (
                    SELECT 1 FROM unnest(hospitalflow_emergency.member_roles(tm.duty)) AS professional(code)
                    WHERE hospitalflow_coordination.has_staff_permission(
                        h,actor,professional.code,'emergency.handover.review')
                )
        )
    ORDER BY ho.submitted_at DESC,i.id DESC LIMIT take;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.receiving_handover_review_projection(
    r hospitalflow_emergency.handover_reviews, evidence_version integer
) RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('reviewId',r.id,'handoverVersion',evidence_version,
        'incomingVersion',r.incoming_version,'reviewerStaffId',r.staff_id,
        'action',r.action,'reason',r.reason,'recordedAt',hospitalflow_ambulance.utc_text(r.recorded_at));
$$;

CREATE FUNCTION hospitalflow_emergency.read_receiving_handover(h uuid, incoming_key uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    i hospitalflow_emergency.incoming_cases := hospitalflow_emergency.receiving_handover_scope(h,incoming_key,false);
    ho hospitalflow_ambulance.handovers%ROWTYPE;
    v hospitalflow_emergency.handover_versions := hospitalflow_emergency.latest_handover(i.id);
    latest_arrival jsonb;
    effective_review jsonb;
    evidence jsonb;
BEGIN
    SELECT ho_row.* INTO ho FROM hospitalflow_ambulance.handovers ho_row
    JOIN hospitalflow_ambulance.missions m ON m.hospital_id=ho_row.hospital_id AND m.id=ho_row.mission_id
    WHERE ho_row.hospital_id=i.sender_hospital_id AND ho_row.mission_id=i.mission_id
        AND ho_row.destination_id=i.destination_id AND ho_row.submitted_at IS NOT NULL AND m.status='HANDOVER_PENDING';
    PERFORM hospitalflow_emergency.authorize(ho.id IS NOT NULL);

    SELECT hospitalflow_emergency.receiving_handover_review_projection(r,v.version)
    INTO effective_review FROM hospitalflow_emergency.handover_reviews r
    WHERE r.hospital_id=h AND r.incoming_id=i.id AND r.handover_version_id=v.id
    ORDER BY r.incoming_version DESC LIMIT 1;

    SELECT p.care_evidence INTO STRICT evidence FROM hospitalflow_emergency.prehospital_projection(h,i.id) p;
    SELECT jsonb_build_object('observationId',o.id,'observation',o.observation,
        'observedAt',hospitalflow_ambulance.utc_text(o.observed_at),'staffId',o.staff_id,
        'declaredPhase',o.declared_phase,'readyAtObservation',o.ready_at_observation)
    INTO latest_arrival FROM hospitalflow_emergency.arrival_observations o
    WHERE o.hospital_id=h AND o.incoming_id=i.id ORDER BY o.observed_version DESC LIMIT 1;

    RETURN hospitalflow_emergency.receiving_handover_summary(i,ho)||jsonb_build_object(
        'effectiveReview',effective_review,'careEvidence',evidence,
        'ready',COALESCE(hospitalflow_emergency.is_ready(i,clock_timestamp()),false),'latestArrival',latest_arrival
    );
END;
$$;

CREATE FUNCTION hospitalflow_emergency.list_receiving_handover_revisions(
    h uuid, incoming_key uuid, before_at timestamptz, before_id uuid, take integer
) RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases := hospitalflow_emergency.receiving_handover_scope(h,incoming_key,true);
BEGIN
    PERFORM hospitalflow_emergency.require_receiving_page(before_at,before_id,take);
    RETURN QUERY SELECT jsonb_build_object('revisionId',v.id,'handoverVersion',v.version,
        'senderStaffId',v.staff_id,'answer',v.answer,'recordedAt',hospitalflow_ambulance.utc_text(v.recorded_at)),
        hospitalflow_ambulance.utc_text(v.recorded_at),v.id
    FROM hospitalflow_emergency.handover_versions v
    WHERE v.incoming_id=i.id AND v.sender_hospital_id=i.sender_hospital_id
        AND v.mission_id=i.mission_id AND v.destination_id=i.destination_id
        AND (before_at IS NULL OR (v.recorded_at,v.id)<(before_at,before_id))
    ORDER BY v.recorded_at DESC,v.id DESC LIMIT take;
END;
$$;

CREATE FUNCTION hospitalflow_emergency.list_receiving_handover_reviews(
    h uuid, incoming_key uuid, before_at timestamptz, before_id uuid, take integer
) RETURNS TABLE(data jsonb,sort_at text,sort_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases := hospitalflow_emergency.receiving_handover_scope(h,incoming_key,true);
BEGIN
    PERFORM hospitalflow_emergency.require_receiving_page(before_at,before_id,take);
    RETURN QUERY SELECT hospitalflow_emergency.receiving_handover_review_projection(r,v.version),
        hospitalflow_ambulance.utc_text(r.recorded_at),r.id
    FROM hospitalflow_emergency.handover_reviews r
    JOIN hospitalflow_emergency.handover_versions v ON v.incoming_id=r.incoming_id AND v.id=r.handover_version_id
        AND v.sender_hospital_id=i.sender_hospital_id AND v.mission_id=i.mission_id AND v.destination_id=i.destination_id
    WHERE r.hospital_id=h AND r.incoming_id=i.id
        AND (before_at IS NULL OR (r.recorded_at,r.id)<(before_at,before_id))
    ORDER BY r.recorded_at DESC,r.id DESC LIMIT take;
END;
$$;

REVOKE ALL ON FUNCTION
    hospitalflow_emergency.receiving_handover_scope(uuid,uuid,boolean),
    hospitalflow_emergency.receiving_handover_summary(hospitalflow_emergency.incoming_cases,hospitalflow_ambulance.handovers),
    hospitalflow_emergency.receiving_handover_review_projection(hospitalflow_emergency.handover_reviews,integer),
    hospitalflow_emergency.list_receiving_handovers(uuid,timestamptz,uuid,integer),
    hospitalflow_emergency.read_receiving_handover(uuid,uuid),
    hospitalflow_emergency.list_receiving_handover_revisions(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_emergency.list_receiving_handover_reviews(uuid,uuid,timestamptz,uuid,integer)
FROM PUBLIC, hospitalflow_runtime, hospitalflow_identity_sync, hospitalflow_notification_worker, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    hospitalflow_emergency.list_receiving_handovers(uuid,timestamptz,uuid,integer),
    hospitalflow_emergency.read_receiving_handover(uuid,uuid),
    hospitalflow_emergency.list_receiving_handover_revisions(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_emergency.list_receiving_handover_reviews(uuid,uuid,timestamptz,uuid,integer)
TO hospitalflow_runtime;

COMMIT;
