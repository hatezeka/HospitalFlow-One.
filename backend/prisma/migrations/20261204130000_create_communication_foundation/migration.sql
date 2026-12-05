BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

CREATE SCHEMA hospitalflow_communication;

CREATE TYPE hospitalflow_communication.recipient_kind AS ENUM
    ('AUDIT_ONLY','WORKFLOW_ASSIGNEE','CARE_TEAM','LINKED_PATIENT','LAB_RELEASE','RADIOLOGY_RELEASE','EMERGENCY_RECEIVER');
CREATE TYPE hospitalflow_communication.notice_category AS ENUM ('WORKFLOW','CLINICAL','EMERGENCY','OPERATIONS');
CREATE TYPE hospitalflow_communication.notice_priority AS ENUM ('LOW','NORMAL','HIGH','CRITICAL');
CREATE TYPE hospitalflow_communication.notice_channel AS ENUM ('IN_APP','PUSH','EMAIL','SMS','REALTIME');
CREATE TYPE hospitalflow_communication.template_copy AS ENUM ('UPDATE_AVAILABLE','REVIEW_REQUESTED','ACTION_REQUIRED');
CREATE TYPE hospitalflow_communication.template_locale AS ENUM ('SQ','EN');
CREATE TYPE hospitalflow_communication.resolution_status AS ENUM
    ('UNSUPPORTED','NO_POLICY','INVALID_CONTEXT','NO_RECIPIENT','SUPPRESSED','MATERIALIZED');
CREATE TYPE hospitalflow_communication.job_status AS ENUM
    ('QUEUED','LEASED','RETRY_WAIT','ACCEPTED','CONFIRMED','FAILED','EXHAUSTED','UNKNOWN','BLOCKED');
CREATE TYPE hospitalflow_communication.evidence_kind AS ENUM
    ('CLAIMED','LEASE_EXPIRED','STARTED','ACCEPTED','CONFIRMED','TEMPORARY_FAILURE','PERMANENT_FAILURE','UNKNOWN','RECOVERED','BLOCKED');
CREATE TYPE hospitalflow_communication.error_class AS ENUM ('TEMPORARY','PERMANENT','UNCERTAIN','AUTHORIZATION');
CREATE TYPE hospitalflow_communication.audit_scope AS ENUM ('OPERATIONAL','SECURITY','CLINICAL');
CREATE TYPE hospitalflow_communication.retention_scope AS ENUM ('INBOX','DELIVERY_EVIDENCE','MESSAGES','AUDIT','CLINICAL_SOURCE','IDEMPOTENCY');

CREATE TABLE hospitalflow_communication.event_contracts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_type varchar(48) NOT NULL CHECK (event_type COLLATE "C" ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$'),
    schema_version integer NOT NULL CHECK (schema_version>0),
    source_domain varchar(24) NOT NULL CHECK (source_domain COLLATE "C" ~ '^[a-z][a-z_]{0,23}$'),
    aggregate_kind varchar(24) NOT NULL CHECK (aggregate_kind COLLATE "C" ~ '^[A-Z][A-Z_]{0,23}$'),
    category hospitalflow_communication.notice_category NOT NULL,
    strategy hospitalflow_communication.recipient_kind NOT NULL,
    sensitive boolean NOT NULL,
    human_important boolean NOT NULL DEFAULT false,
    UNIQUE (event_type,schema_version),
    CHECK (NOT human_important OR strategy IN ('LAB_RELEASE','RADIOLOGY_RELEASE')),
    CHECK (strategy NOT IN ('CARE_TEAM','LINKED_PATIENT','LAB_RELEASE','RADIOLOGY_RELEASE','EMERGENCY_RECEIVER') OR sensitive)
);

CREATE TABLE hospitalflow_communication.message_templates (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    code varchar(24) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,23}$'),
    revision integer NOT NULL CHECK (revision>0),
    copy_key hospitalflow_communication.template_copy NOT NULL,
    locale hospitalflow_communication.template_locale NOT NULL,
    configured_by_membership_id uuid NOT NULL,
    configured_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,code,revision),
    FOREIGN KEY (hospital_id,configured_by_membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_communication.policies (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    contract_id uuid NOT NULL REFERENCES hospitalflow_communication.event_contracts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    version integer NOT NULL DEFAULT 0 CHECK (version>=0),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,contract_id),
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,contract_id,id)
);

CREATE TABLE hospitalflow_communication.policy_revisions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    policy_id uuid NOT NULL,
    contract_id uuid NOT NULL,
    template_id uuid NOT NULL,
    revision integer NOT NULL CHECK (revision>0),
    enabled boolean NOT NULL,
    priority hospitalflow_communication.notice_priority NOT NULL,
    mandatory boolean NOT NULL,
    ack_seconds integer CHECK (ack_seconds>0),
    escalate_to_care_lead boolean NOT NULL DEFAULT false,
    max_attempts integer NOT NULL CHECK (max_attempts BETWEEN 1 AND 20),
    retry_seconds integer NOT NULL CHECK (retry_seconds BETWEEN 1 AND 604800),
    configured_by_membership_id uuid NOT NULL,
    recorded_xid varchar(32) NOT NULL DEFAULT (pg_current_xact_id()::text),
    published_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,policy_id,revision),
    UNIQUE (hospital_id,contract_id,id),
    FOREIGN KEY (hospital_id,contract_id,policy_id) REFERENCES hospitalflow_communication.policies(hospital_id,contract_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,template_id) REFERENCES hospitalflow_communication.message_templates(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,configured_by_membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (NOT escalate_to_care_lead OR (mandatory AND ack_seconds IS NOT NULL)),
    CHECK (ack_seconds IS NULL OR mandatory)
);

CREATE TABLE hospitalflow_communication.policy_channels (
    hospital_id uuid NOT NULL,
    revision_id uuid NOT NULL,
    channel hospitalflow_communication.notice_channel NOT NULL,
    PRIMARY KEY (hospital_id,revision_id,channel),
    FOREIGN KEY (hospital_id,revision_id) REFERENCES hospitalflow_communication.policy_revisions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_communication.event_resolutions (
    event_id uuid PRIMARY KEY REFERENCES hospitalflow_workflow.outbox(event_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    hospital_id uuid NOT NULL,
    contract_id uuid,
    revision_id uuid,
    outcome hospitalflow_communication.resolution_status NOT NULL,
    recipient_count integer NOT NULL CHECK (recipient_count>=0),
    evaluated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,event_id),
    FOREIGN KEY (hospital_id,event_id) REFERENCES hospitalflow_workflow.workflow_events(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (contract_id) REFERENCES hospitalflow_communication.event_contracts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,contract_id,revision_id) REFERENCES hospitalflow_communication.policy_revisions(hospital_id,contract_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((outcome='UNSUPPORTED')=(contract_id IS NULL)),
    CHECK ((revision_id IS NULL)=(outcome IN ('UNSUPPORTED','NO_POLICY'))),
    CHECK ((outcome='MATERIALIZED')=(recipient_count>0))
);

CREATE TABLE hospitalflow_communication.notifications (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    source_hospital_id uuid NOT NULL,
    event_id uuid NOT NULL UNIQUE,
    contract_id uuid NOT NULL,
    revision_id uuid NOT NULL,
    request_id uuid,
    resource_id uuid NOT NULL,
    version_reference uuid,
    category hospitalflow_communication.notice_category NOT NULL,
    priority hospitalflow_communication.notice_priority NOT NULL,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (source_hospital_id,id),
    FOREIGN KEY (source_hospital_id,event_id) REFERENCES hospitalflow_communication.event_resolutions(hospital_id,event_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (source_hospital_id,contract_id,revision_id) REFERENCES hospitalflow_communication.policy_revisions(hospital_id,contract_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (source_hospital_id,request_id) REFERENCES hospitalflow_workflow.service_requests(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_communication.recipients (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    source_hospital_id uuid NOT NULL,
    notification_id uuid NOT NULL,
    hospital_id uuid NOT NULL,
    membership_id uuid NOT NULL,
    context_kind hospitalflow_communication.recipient_kind NOT NULL,
    context_id uuid NOT NULL,
    incoming_id uuid,
    is_escalation boolean NOT NULL DEFAULT false,
    acknowledgment_due_at timestamptz(3),
    read_at timestamptz(3),
    acknowledged_at timestamptz(3),
    archived_at timestamptz(3),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,membership_id,id),
    UNIQUE (notification_id,membership_id),
    FOREIGN KEY (source_hospital_id,notification_id) REFERENCES hospitalflow_communication.notifications(source_hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,incoming_id) REFERENCES hospitalflow_emergency.incoming_cases(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (context_kind<>'AUDIT_ONLY'),
    CHECK ((context_kind='EMERGENCY_RECEIVER')=(incoming_id IS NOT NULL)),
    CHECK (source_hospital_id=hospital_id OR context_kind='EMERGENCY_RECEIVER'),
    CHECK (NOT is_escalation OR acknowledgment_due_at IS NULL),
    CHECK (acknowledgment_due_at IS NULL OR acknowledgment_due_at>created_at),
    CHECK (read_at IS NULL OR read_at>=created_at),
    CHECK (acknowledged_at IS NULL OR (acknowledgment_due_at IS NOT NULL AND acknowledged_at>=created_at)),
    CHECK (archived_at IS NULL OR (read_at IS NOT NULL AND archived_at>=read_at
        AND (acknowledgment_due_at IS NULL OR acknowledged_at IS NOT NULL)))
);
CREATE INDEX communication_inbox_idx ON hospitalflow_communication.recipients(hospital_id,membership_id,created_at,id)
    WHERE archived_at IS NULL;
CREATE INDEX communication_due_ack_idx ON hospitalflow_communication.recipients(hospital_id,acknowledgment_due_at,id)
    WHERE acknowledgment_due_at IS NOT NULL AND acknowledged_at IS NULL;

CREATE TABLE hospitalflow_communication.preferences (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    membership_id uuid NOT NULL,
    category hospitalflow_communication.notice_category NOT NULL,
    channel hospitalflow_communication.notice_channel NOT NULL,
    revision integer NOT NULL CHECK (revision>0),
    enabled boolean NOT NULL,
    recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT preferences_member_channel_rev_uq UNIQUE (hospital_id,membership_id,category,channel,revision),
    FOREIGN KEY (hospital_id,membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_communication.channel_endpoints (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    membership_id uuid NOT NULL,
    channel hospitalflow_communication.notice_channel NOT NULL CHECK (channel<>'IN_APP'),
    endpoint_reference uuid NOT NULL UNIQUE,
    verified_at timestamptz(3),
    verification_reference uuid UNIQUE,
    revoked_at timestamptz(3),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT channel_endpoints_recipient_uq UNIQUE (hospital_id,membership_id,channel,id),
    FOREIGN KEY (hospital_id,membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((verified_at IS NULL)=(verification_reference IS NULL)),
    CHECK (verified_at IS NULL OR verified_at>=created_at),
    CHECK (revoked_at IS NULL OR revoked_at>=COALESCE(verified_at,created_at))
);
CREATE UNIQUE INDEX communication_endpoint_active_idx ON hospitalflow_communication.channel_endpoints(hospital_id,membership_id,channel)
    WHERE revoked_at IS NULL;

CREATE TABLE hospitalflow_communication.worker_hospitals (
    hospital_id uuid PRIMARY KEY REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    enabled boolean NOT NULL,
    version integer NOT NULL DEFAULT 0 CHECK (version>=0)
);

CREATE TABLE hospitalflow_communication.claim_batches (
    id uuid PRIMARY KEY,
    hospital_id uuid NOT NULL REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    max_jobs integer NOT NULL CHECK (max_jobs BETWEEN 1 AND 50),
    lease_seconds integer NOT NULL CHECK (lease_seconds BETWEEN 1 AND 300),
    claimed_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id)
);

CREATE TABLE hospitalflow_communication.delivery_jobs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    membership_id uuid NOT NULL,
    recipient_id uuid NOT NULL,
    endpoint_id uuid NOT NULL,
    channel hospitalflow_communication.notice_channel NOT NULL CHECK (channel<>'IN_APP'),
    status hospitalflow_communication.job_status NOT NULL DEFAULT 'QUEUED',
    available_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count>=0),
    max_attempts integer NOT NULL CHECK (max_attempts BETWEEN 1 AND 20),
    retry_seconds integer NOT NULL CHECK (retry_seconds BETWEEN 1 AND 604800),
    lease_token uuid UNIQUE,
    lease_until timestamptz(3),
    last_error hospitalflow_communication.error_class,
    version integer NOT NULL DEFAULT 0 CHECK (version>=0),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (recipient_id,channel),
    FOREIGN KEY (hospital_id,membership_id,recipient_id) REFERENCES hospitalflow_communication.recipients(hospital_id,membership_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT delivery_jobs_endpoint_fk FOREIGN KEY (hospital_id,membership_id,channel,endpoint_id) REFERENCES hospitalflow_communication.channel_endpoints(hospital_id,membership_id,channel,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (attempt_count<=max_attempts),
    CHECK ((status='LEASED')=(lease_token IS NOT NULL)),
    CHECK ((lease_token IS NULL)=(lease_until IS NULL)),
    CHECK (status<>'LEASED' OR attempt_count>0),
    CHECK ((status IN ('RETRY_WAIT','FAILED','EXHAUSTED','UNKNOWN','BLOCKED'))=(last_error IS NOT NULL))
);
CREATE INDEX communication_job_available_idx ON hospitalflow_communication.delivery_jobs(hospital_id,available_at,id)
    WHERE status IN ('QUEUED','RETRY_WAIT');
CREATE INDEX communication_job_lease_idx ON hospitalflow_communication.delivery_jobs(hospital_id,lease_until,id)
    WHERE status='LEASED';

CREATE TABLE hospitalflow_communication.delivery_evidence (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    job_id uuid NOT NULL,
    attempt integer NOT NULL CHECK (attempt>0),
    kind hospitalflow_communication.evidence_kind NOT NULL,
    fence uuid NOT NULL,
    batch_id uuid,
    evidence_reference uuid,
    error_class hospitalflow_communication.error_class,
    recorded_by_role varchar(63) NOT NULL,
    recorded_by_membership_id uuid,
    recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (job_id,attempt,kind),
    FOREIGN KEY (hospital_id,job_id) REFERENCES hospitalflow_communication.delivery_jobs(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,batch_id) REFERENCES hospitalflow_communication.claim_batches(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT delivery_evidence_member_fk FOREIGN KEY (hospital_id,recorded_by_membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((kind='CLAIMED')=(batch_id IS NOT NULL)),
    CHECK ((kind IN ('ACCEPTED','CONFIRMED','RECOVERED'))=(evidence_reference IS NOT NULL)),
    CHECK ((kind IN ('TEMPORARY_FAILURE','PERMANENT_FAILURE','UNKNOWN','BLOCKED'))=(error_class IS NOT NULL)),
    CHECK ((kind='RECOVERED')=(recorded_by_membership_id IS NOT NULL))
);

CREATE TABLE hospitalflow_communication.escalations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    recipient_id uuid NOT NULL UNIQUE,
    fallback_recipient_id uuid,
    outcome varchar(20) NOT NULL CHECK (outcome IN ('RECORDED','NO_FALLBACK','CONTEXT_REVOKED')),
    recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (hospital_id,recipient_id) REFERENCES hospitalflow_communication.recipients(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT escalations_fallback_recipient_fk FOREIGN KEY (hospital_id,fallback_recipient_id) REFERENCES hospitalflow_communication.recipients(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((outcome='RECORDED')=(fallback_recipient_id IS NOT NULL)),
    CHECK (fallback_recipient_id IS DISTINCT FROM recipient_id)
);

ALTER TABLE hospitalflow_care.care_team_assignments
    ADD CONSTRAINT care_team_assignments_communication_context_uq UNIQUE (hospital_id,encounter_id,id);

CREATE TABLE hospitalflow_communication.threads (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    request_id uuid NOT NULL,
    patient_id uuid NOT NULL,
    encounter_id uuid NOT NULL,
    created_by_membership_id uuid NOT NULL,
    version integer NOT NULL DEFAULT 0 CHECK (version>=0),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,request_id),
    UNIQUE (hospital_id,id,encounter_id),
    FOREIGN KEY (hospital_id,patient_id,encounter_id,request_id) REFERENCES hospitalflow_workflow.service_requests(hospital_id,patient_id,encounter_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,created_by_membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_communication.thread_participants (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    thread_id uuid NOT NULL,
    membership_id uuid NOT NULL,
    encounter_id uuid NOT NULL,
    care_assignment_id uuid NOT NULL,
    added_by_membership_id uuid NOT NULL,
    removed_by_membership_id uuid,
    joined_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    removed_at timestamptz(3),
    CONSTRAINT thread_participants_identity_uq UNIQUE (hospital_id,thread_id,membership_id,id),
    CONSTRAINT thread_participant_context_fk FOREIGN KEY (hospital_id,thread_id,encounter_id) REFERENCES hospitalflow_communication.threads(hospital_id,id,encounter_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT thread_participant_care_fk FOREIGN KEY (hospital_id,encounter_id,care_assignment_id) REFERENCES hospitalflow_care.care_team_assignments(hospital_id,encounter_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT thread_participants_added_by_fk FOREIGN KEY (hospital_id,added_by_membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT thread_participants_removed_by_fk FOREIGN KEY (hospital_id,removed_by_membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((removed_at IS NULL)=(removed_by_membership_id IS NULL)),
    CHECK (removed_at IS NULL OR removed_at>=joined_at)
);
CREATE UNIQUE INDEX communication_current_participant ON hospitalflow_communication.thread_participants(hospital_id,thread_id,membership_id)
    WHERE removed_at IS NULL;

CREATE TABLE hospitalflow_communication.messages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    thread_id uuid NOT NULL,
    sender_membership_id uuid NOT NULL,
    sender_participant_id uuid NOT NULL,
    body varchar(1000) NOT NULL CHECK (body<>'' AND btrim(body)=body AND body !~ '[[:cntrl:]]'),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,thread_id,id),
    CONSTRAINT messages_sender_participant_fk FOREIGN KEY (hospital_id,thread_id,sender_membership_id,sender_participant_id)
        REFERENCES hospitalflow_communication.thread_participants(hospital_id,thread_id,membership_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX communication_thread_messages_idx ON hospitalflow_communication.messages(hospital_id,thread_id,created_at,id);

CREATE TABLE hospitalflow_communication.message_receipts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    thread_id uuid NOT NULL,
    message_id uuid NOT NULL,
    membership_id uuid NOT NULL,
    participant_id uuid NOT NULL,
    received_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,message_id,membership_id),
    FOREIGN KEY (hospital_id,thread_id,message_id) REFERENCES hospitalflow_communication.messages(hospital_id,thread_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT message_receipts_participant_fk FOREIGN KEY (hospital_id,thread_id,membership_id,participant_id)
        REFERENCES hospitalflow_communication.thread_participants(hospital_id,thread_id,membership_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_communication.audit_grants (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    membership_id uuid NOT NULL,
    scope hospitalflow_communication.audit_scope NOT NULL CHECK (scope IN ('OPERATIONAL','SECURITY')),
    granted_by_membership_id uuid NOT NULL,
    revoked_by_membership_id uuid,
    granted_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    revoked_at timestamptz(3),
    FOREIGN KEY (hospital_id,membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,granted_by_membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,revoked_by_membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (membership_id<>granted_by_membership_id),
    CHECK ((revoked_at IS NULL)=(revoked_by_membership_id IS NULL)),
    CHECK (revoked_at IS NULL OR revoked_at>=granted_at)
);
CREATE UNIQUE INDEX communication_current_audit_grant ON hospitalflow_communication.audit_grants(hospital_id,membership_id,scope)
    WHERE revoked_at IS NULL;

CREATE TABLE hospitalflow_communication.retention_policies (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    scope hospitalflow_communication.retention_scope NOT NULL,
    revision integer NOT NULL CHECK (revision>0),
    minimum_days integer NOT NULL CHECK (minimum_days BETWEEN 1 AND 36500),
    enabled boolean NOT NULL,
    configured_by_membership_id uuid NOT NULL,
    recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,scope,revision),
    FOREIGN KEY (hospital_id,configured_by_membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TYPE hospitalflow_communication.recipient_target AS (
    hospital_id uuid,
    membership_id uuid,
    context_id uuid,
    incoming_id uuid
);

ALTER TABLE hospitalflow_workflow.workflow_events DROP CONSTRAINT workflow_events_domain_source_check;
ALTER TABLE hospitalflow_workflow.workflow_events ADD CONSTRAINT workflow_events_domain_source_check
    CHECK ((request_id IS NULL)=(event_type LIKE 'appointment.%' OR event_type LIKE 'ambulance.%'
        OR event_type LIKE 'emergency.%' OR event_type LIKE 'cleaning.config.%' OR event_type LIKE 'transport.config.%'
        OR event_type LIKE 'equipment.%' OR event_type LIKE 'laboratory.catalog.%' OR event_type LIKE 'radiology.catalog.%'
        OR event_type LIKE 'pharmacy.catalog.%' OR event_type LIKE 'pharmacy.inventory.%'
        OR event_type LIKE 'nutrition.config.%' OR event_type LIKE 'nutrition.clinical.%'
        OR event_type LIKE 'communication.audit.%'));

INSERT INTO hospitalflow_communication.event_contracts(event_type,schema_version,source_domain,aggregate_kind,category,strategy,sensitive,human_important) VALUES
    ('task_assignments.created',1,'workflow','ASSIGNMENT','WORKFLOW','WORKFLOW_ASSIGNEE',false,false),
    ('service_requests.created',1,'workflow','REQUEST','WORKFLOW','LINKED_PATIENT',true,false),
    ('laboratory.result.released',1,'laboratory','LAB_RELEASE','CLINICAL','LAB_RELEASE',true,false),
    ('laboratory.result.important_notice',1,'laboratory','LAB_RELEASE','CLINICAL','LAB_RELEASE',true,true),
    ('radiology.report.released',1,'radiology','RADIOLOGY_RELEASE','CLINICAL','RADIOLOGY_RELEASE',true,false),
    ('radiology.report.important_notice',1,'radiology','RADIOLOGY_RELEASE','CLINICAL','RADIOLOGY_RELEASE',true,true),
    ('nutrition.request.context_changed',1,'nutrition','REQUEST','CLINICAL','CARE_TEAM',true,false),
    ('emergency.communication.recorded',1,'emergency','EMERGENCY_MESSAGE','EMERGENCY','EMERGENCY_RECEIVER',true,false),
    ('emergency.communication.available',1,'emergency','EMERGENCY_MESSAGE','EMERGENCY','AUDIT_ONLY',true,false),
    ('emergency.incoming.offered',1,'emergency','INCOMING_CASE','EMERGENCY','AUDIT_ONLY',true,false),
    ('pharmacy.inventory.batch_restricted',1,'pharmacy','BATCH_RESTRICTION','CLINICAL','AUDIT_ONLY',true,false);

CREATE FUNCTION hospitalflow_communication.authorize(allowed boolean)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF allowed IS DISTINCT FROM true THEN RAISE EXCEPTION 'Communication operation denied.' USING ERRCODE='42501'; END IF;
END;
$$;

CREATE FUNCTION hospitalflow_communication.require_state(allowed boolean,message text)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF allowed IS DISTINCT FROM true THEN RAISE EXCEPTION '%',message USING ERRCODE='23514'; END IF;
END;
$$;

CREATE FUNCTION hospitalflow_communication.require_version(actual integer,expected integer)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF actual IS NULL OR actual IS DISTINCT FROM expected THEN
        RAISE EXCEPTION 'Communication version conflict.' USING ERRCODE='40001';
    END IF;
END;
$$;

CREATE FUNCTION hospitalflow_communication.audit(h uuid,request_key uuid,resource uuid,kind text,facts jsonb DEFAULT '{}'::jsonb)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE result uuid;
BEGIN
    INSERT INTO hospitalflow_workflow.workflow_events(hospital_id,request_id,resource_id,actor_auth_user_id,event_type,details)
    VALUES(h,request_key,resource,CASE WHEN session_user='hospitalflow_runtime' THEN hospitalflow_iam.auth_subject() END,
        CASE WHEN request_key IS NULL THEN 'communication.audit.' ELSE 'communication.request.' END||kind,
        facts||jsonb_build_object('transaction',pg_current_xact_id()::text,'databaseRole',session_user))
    RETURNING id INTO result;
    RETURN result;
END;
$$;

CREATE FUNCTION hospitalflow_communication.member_grant(h uuid,member_key uuid,permission_code text,role_codes text[] DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM a.role_id FROM hospitalflow.hospitals x
    JOIN hospitalflow_iam.hospital_memberships m ON m.hospital_id=x.id AND m.status='ACTIVE'
    JOIN hospitalflow_iam.application_profiles p ON p.id=m.profile_id AND p.status='ACTIVE'
    JOIN hospitalflow_iam.membership_roles a ON a.membership_id=m.id AND a.revoked_at IS NULL
    JOIN hospitalflow_iam.roles r ON r.id=a.role_id AND r.scope='HOSPITAL'
    JOIN hospitalflow_iam.role_permissions g ON g.role_id=r.id
    JOIN hospitalflow_iam.permissions n ON n.id=g.permission_id AND n.code=permission_code
    WHERE x.id=h AND x.status='ACTIVE' AND m.id=member_key AND (role_codes IS NULL OR r.code=ANY(role_codes))
    ORDER BY a.role_id FOR SHARE OF x,m,p,a,g;
    RETURN FOUND;
END;
$$;

CREATE FUNCTION hospitalflow_communication.member(h uuid,permission_code text)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE member_key uuid := hospitalflow_workflow.member(h);
BEGIN
    PERFORM hospitalflow_communication.authorize(session_user='hospitalflow_runtime'
        AND hospitalflow_communication.member_grant(h,member_key,permission_code));
    RETURN member_key;
END;
$$;

CREATE FUNCTION hospitalflow_communication.worker(h uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_communication.authorize(session_user='hospitalflow_notification_worker');
    PERFORM 1 FROM hospitalflow_communication.worker_hospitals w
    JOIN hospitalflow.hospitals x ON x.id=w.hospital_id AND x.status='ACTIVE'
    WHERE w.hospital_id=h AND w.enabled FOR SHARE OF w,x;
    PERFORM hospitalflow_communication.authorize(FOUND);
END;
$$;

CREATE FUNCTION hospitalflow_communication.uuid_value(value text)
RETURNS uuid LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN value COLLATE "C" ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN value::uuid END;
$$;

CREATE FUNCTION hospitalflow_communication.lock_key(key_value text)
RETURNS void LANGUAGE sql SET search_path = pg_catalog, pg_temp AS $$
    SELECT pg_advisory_xact_lock(hashtextextended('hospitalflow_communication:'||key_value,0));
$$;

CREATE FUNCTION hospitalflow_communication.care_target(h uuid,p uuid,e uuid,member_key uuid,team_key uuid,permission_code text)
RETURNS boolean LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE a hospitalflow_care.care_team_assignments%ROWTYPE;
    codes text[];
BEGIN
    PERFORM 1 FROM hospitalflow_care.encounters x JOIN hospitalflow_care.patients pt ON pt.hospital_id=x.hospital_id AND pt.id=x.patient_id
    WHERE x.hospital_id=h AND x.id=e AND x.patient_id=p AND x.status IN ('REGISTERED','ACTIVE') AND pt.status='ACTIVE'
    FOR SHARE OF x,pt;
    IF NOT FOUND THEN RETURN false; END IF;
    SELECT t.* INTO a FROM hospitalflow_care.care_team_assignments t
    JOIN hospitalflow_care.staff s ON s.hospital_id=t.hospital_id AND s.id=t.staff_id AND s.status='ACTIVE'
    WHERE t.hospital_id=h AND t.encounter_id=e AND t.id=team_key AND t.ended_at IS NULL AND s.membership_id=member_key
    FOR SHARE OF t,s;
    IF a.id IS NULL THEN RETURN false; END IF;
    codes := CASE WHEN a.kind='PHYSICIAN' THEN ARRAY['DOCTOR'] ELSE ARRAY['NURSE','HEAD_NURSE'] END;
    RETURN hospitalflow_communication.member_grant(h,member_key,'encounter.read.assigned',codes)
        AND hospitalflow_communication.member_grant(h,member_key,permission_code,codes);
END;
$$;

CREATE FUNCTION hospitalflow_communication.care_basis(h uuid,p uuid,e uuid,member_key uuid,permission_code text)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE team_key uuid;
BEGIN
    SELECT t.id INTO team_key FROM hospitalflow_care.care_team_assignments t
    JOIN hospitalflow_care.staff s ON s.hospital_id=t.hospital_id AND s.id=t.staff_id
    WHERE t.hospital_id=h AND t.encounter_id=e AND t.ended_at IS NULL AND s.membership_id=member_key
    ORDER BY t.id LIMIT 1;
    RETURN CASE WHEN hospitalflow_communication.care_target(h,p,e,member_key,team_key,permission_code) THEN team_key END;
END;
$$;

CREATE FUNCTION hospitalflow_communication.care_permission(strategy hospitalflow_communication.recipient_kind)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE strategy WHEN 'CARE_TEAM' THEN 'nutrition.request.read'
        WHEN 'LAB_RELEASE' THEN 'laboratory.result.read.released'
        WHEN 'RADIOLOGY_RELEASE' THEN 'radiology.report.read.released' END;
$$;

CREATE FUNCTION hospitalflow_communication.emergency_allowed(n hospitalflow_communication.notifications,t hospitalflow_communication.recipient_target)
RETURNS boolean LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_emergency.incoming_cases%ROWTYPE;
    duty_value hospitalflow_emergency.team_duty;
    staff_key uuid;
BEGIN
    -- Match the sender then receiver ordering used by Emergency, including destination changes and revocation.
    PERFORM 1 FROM hospitalflow.hospitals WHERE id=n.source_hospital_id AND status='ACTIVE' FOR SHARE;
    IF NOT FOUND THEN RETURN false; END IF;
    PERFORM 1 FROM hospitalflow_ambulance.operating_revisions WHERE hospital_id=n.source_hospital_id FOR SHARE;
    PERFORM 1 FROM hospitalflow.hospitals WHERE id=t.hospital_id AND status='ACTIVE' FOR SHARE;
    IF NOT FOUND THEN RETURN false; END IF;
    PERFORM 1 FROM hospitalflow_emergency.receiving_revisions WHERE hospital_id=t.hospital_id FOR SHARE;
    SELECT x.* INTO i FROM hospitalflow_emergency.incoming_cases x
    JOIN hospitalflow_emergency.messages m ON m.incoming_id=x.id AND m.destination_id=x.destination_id
        AND m.case_id=x.case_id AND m.mission_id=x.mission_id AND m.mission_hospital_id=x.sender_hospital_id
    JOIN hospitalflow_ambulance.missions a ON a.hospital_id=x.sender_hospital_id AND a.id=x.mission_id AND a.closed_at IS NULL
    WHERE x.hospital_id=t.hospital_id AND x.id=t.incoming_id AND x.sender_hospital_id=n.source_hospital_id
        AND x.status='ACKNOWLEDGED' AND x.ended_at IS NULL AND m.id=n.resource_id
        AND m.sender_hospital_id=n.source_hospital_id AND m.audience='RECEIVING'
        AND x.destination_id=(hospitalflow_ambulance.current_destination(x.sender_hospital_id,x.mission_id)).id
    FOR SHARE OF x;
    IF i.id IS NULL THEN RETURN false; END IF;
    SELECT v.duty,s.id INTO duty_value,staff_key FROM hospitalflow_emergency.team_assignments a
    JOIN hospitalflow_emergency.assigned_members m ON m.hospital_id=a.hospital_id AND m.assignment_id=a.id
        AND m.team_id=a.team_id AND m.released_at IS NULL AND m.acknowledged_at IS NOT NULL
    JOIN hospitalflow_emergency.team_members v ON v.hospital_id=m.hospital_id AND v.team_id=m.team_id
        AND v.id=m.member_id AND v.staff_id=m.staff_id AND v.ended_at IS NULL
    JOIN hospitalflow_care.staff s ON s.hospital_id=m.hospital_id AND s.id=m.staff_id AND s.status='ACTIVE'
    WHERE a.hospital_id=i.hospital_id AND a.incoming_id=i.id AND a.released_at IS NULL AND m.id=t.context_id AND s.membership_id=t.membership_id
    FOR SHARE OF a,m,v,s;
    IF NOT FOUND THEN RETURN false; END IF;
    PERFORM 1 FROM hospitalflow_care.staff_department_assignments a JOIN hospitalflow_org.departments d
        ON d.hospital_id=a.hospital_id AND d.id=a.department_id AND d.status='ACTIVE'
    WHERE a.hospital_id=i.hospital_id AND a.staff_id=staff_key AND a.department_id=i.department_id AND a.ended_at IS NULL
    FOR SHARE OF a,d;
    RETURN FOUND AND hospitalflow_appointments.in_department(i.hospital_id,staff_key,i.department_id)
        AND hospitalflow_communication.member_grant(i.hospital_id,t.membership_id,'emergency.communication',
            hospitalflow_emergency.member_roles(duty_value));
END;
$$;

CREATE FUNCTION hospitalflow_communication.target_allowed(n hospitalflow_communication.notifications,
    strategy hospitalflow_communication.recipient_kind,t hospitalflow_communication.recipient_target)
RETURNS boolean LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_workflow.service_requests%ROWTYPE;
    task_row hospitalflow_workflow.tasks%ROWTYPE;
    staff_key uuid;
BEGIN
    IF strategy='EMERGENCY_RECEIVER' THEN
        RETURN n.request_id IS NULL AND hospitalflow_communication.emergency_allowed(n,t)
            AND hospitalflow_communication.member_grant(t.hospital_id,t.membership_id,'notification.inbox.read');
    END IF;
    IF t.hospital_id<>n.source_hospital_id OR n.request_id IS NULL THEN RETURN false; END IF;
    SELECT * INTO r FROM hospitalflow_workflow.service_requests w WHERE w.hospital_id=n.source_hospital_id AND w.id=n.request_id;
    IF r.id IS NULL THEN RETURN false; END IF;
    IF strategy IN ('CARE_TEAM','LAB_RELEASE','RADIOLOGY_RELEASE') THEN
        RETURN hospitalflow_communication.care_target(t.hospital_id,r.patient_id,r.encounter_id,
            t.membership_id,t.context_id,hospitalflow_communication.care_permission(strategy))
            AND hospitalflow_communication.member_grant(t.hospital_id,t.membership_id,'notification.inbox.read');
    ELSIF strategy='LINKED_PATIENT' THEN
        IF r.originator_membership_id<>t.membership_id THEN RETURN false; END IF;
        PERFORM 1 FROM hospitalflow_care.encounters e
        JOIN hospitalflow_care.patients p ON p.hospital_id=e.hospital_id AND p.id=e.patient_id
        JOIN hospitalflow_care.patient_account_links l ON l.hospital_id=p.hospital_id AND l.patient_id=p.id AND l.ended_at IS NULL
        JOIN hospitalflow_iam.hospital_memberships m ON m.hospital_id=l.hospital_id AND m.profile_id=l.profile_id
        WHERE e.hospital_id=t.hospital_id AND e.id=r.encounter_id AND e.patient_id=r.patient_id AND e.status IN ('REGISTERED','ACTIVE')
            AND p.status='ACTIVE' AND p.identity_status='VERIFIED' AND m.id=t.membership_id AND l.id=t.context_id
        FOR SHARE OF e,p,l,m;
        RETURN FOUND AND hospitalflow_communication.member_grant(t.hospital_id,t.membership_id,'notification.inbox.read',ARRAY['PATIENT']);
    ELSIF strategy='WORKFLOW_ASSIGNEE' THEN
        IF r.patient_id IS NOT NULL OR t.context_id<>n.resource_id THEN RETURN false; END IF;
        PERFORM 1 FROM hospitalflow_workflow.service_requests w WHERE w.hospital_id=r.hospital_id AND w.id=r.id AND w.status='OPEN' FOR SHARE;
        IF NOT FOUND THEN RETURN false; END IF;
        SELECT a.staff_id INTO staff_key FROM hospitalflow_workflow.task_assignments a
        JOIN hospitalflow_workflow.tasks x ON x.hospital_id=a.hospital_id AND x.id=a.task_id
        JOIN hospitalflow_care.staff s ON s.hospital_id=a.hospital_id AND s.id=a.staff_id AND s.status='ACTIVE'
        WHERE a.hospital_id=t.hospital_id AND a.id=t.context_id AND a.ended_at IS NULL AND a.status IN ('OFFERED','ACCEPTED')
            AND x.request_id=r.id AND s.membership_id=t.membership_id FOR SHARE OF a,x,s;
        IF staff_key IS NULL THEN RETURN false; END IF;
        PERFORM a.role_id FROM hospitalflow_iam.membership_roles a WHERE a.membership_id=t.membership_id AND a.revoked_at IS NULL
            ORDER BY a.role_id FOR SHARE;
        PERFORM a.id FROM hospitalflow_care.staff_department_assignments a WHERE a.hospital_id=t.hospital_id AND a.staff_id=staff_key
            AND a.ended_at IS NULL ORDER BY a.id FOR SHARE;
        SELECT x.* INTO STRICT task_row FROM hospitalflow_workflow.tasks x JOIN hospitalflow_workflow.task_assignments a
            ON a.hospital_id=x.hospital_id AND a.task_id=x.id WHERE a.id=t.context_id;
        RETURN hospitalflow_workflow.eligible_staff(r,task_row,staff_key)
            AND hospitalflow_communication.member_grant(t.hospital_id,t.membership_id,'notification.inbox.read');
    END IF;
    RETURN false;
END;
$$;

CREATE FUNCTION hospitalflow_communication.recipient_allowed(r hospitalflow_communication.recipients)
RETURNS boolean LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE n hospitalflow_communication.notifications%ROWTYPE;
BEGIN
    SELECT * INTO n FROM hospitalflow_communication.notifications x WHERE x.source_hospital_id=r.source_hospital_id AND x.id=r.notification_id;
    RETURN n.id IS NOT NULL AND hospitalflow_communication.target_allowed(n,r.context_kind,
        ROW(r.hospital_id,r.membership_id,r.context_id,r.incoming_id)::hospitalflow_communication.recipient_target);
END;
$$;

CREATE FUNCTION hospitalflow_communication.register_audit_contract(event_name text,version_value integer,domain_name text,
    aggregate_name text,category_value hospitalflow_communication.notice_category,sensitive_value boolean)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE result uuid;
BEGIN
    INSERT INTO hospitalflow_communication.event_contracts(event_type,schema_version,source_domain,aggregate_kind,category,strategy,sensitive)
    VALUES(event_name,version_value,domain_name,aggregate_name,category_value,'AUDIT_ONLY',sensitive_value) RETURNING id INTO result;
    RETURN result;
END;
$$;

CREATE FUNCTION hospitalflow_communication.read_event_contracts(h uuid,max_rows integer)
RETURNS TABLE(contract_id uuid,event_type text,schema_version integer,source_domain text,aggregate_kind text,category text,
    recipient_strategy text,sensitive boolean,human_important boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_communication.member(h,'notification.policy.read');
    PERFORM hospitalflow_communication.require_state(max_rows BETWEEN 1 AND 100,'Invalid registry page.');
    RETURN QUERY SELECT c.id,c.event_type::text,c.schema_version,c.source_domain::text,c.aggregate_kind::text,
        c.category::text,c.strategy::text,c.sensitive,c.human_important
    FROM hospitalflow_communication.event_contracts c ORDER BY c.event_type,c.schema_version LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_communication.configure_worker(h uuid,enabled_value boolean,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_communication.member(h,'notification.worker.manage');
    existing hospitalflow_communication.worker_hospitals%ROWTYPE;
    saved uuid;
BEGIN
    saved := hospitalflow_workflow.claim(h,'com_worker_config',retry_key,jsonb_build_array(enabled_value,expected));
    IF saved IS NOT NULL THEN RETURN saved; END IF;
    PERFORM hospitalflow_communication.lock_key('worker:'||h::text);
    SELECT * INTO existing FROM hospitalflow_communication.worker_hospitals s WHERE s.hospital_id=h FOR UPDATE;
    PERFORM hospitalflow_communication.require_version(COALESCE(existing.version,0),expected);
    IF existing.hospital_id IS NULL THEN
        INSERT INTO hospitalflow_communication.worker_hospitals(hospital_id,enabled,version) VALUES(h,enabled_value,1);
    ELSE
        UPDATE hospitalflow_communication.worker_hospitals SET enabled=enabled_value,version=version+1 WHERE hospital_id=h;
    END IF;
    PERFORM hospitalflow_communication.audit(h,NULL,h,'worker.configured',jsonb_build_object('enabled',enabled_value,'membership',actor));
    RETURN hospitalflow_workflow.retain_result(h,'com_worker_config',retry_key,h);
END;
$$;

CREATE FUNCTION hospitalflow_communication.configure_template(h uuid,code_value text,copy_value hospitalflow_communication.template_copy,
    locale_value hospitalflow_communication.template_locale,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_communication.member(h,'notification.template.manage');
    previous integer;
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'com_template',retry_key,jsonb_build_array(code_value,copy_value,locale_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_communication.require_state(code_value COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,23}$','Invalid template code.');
    PERFORM hospitalflow_communication.lock_key('template:'||h::text||':'||code_value);
    SELECT COALESCE(max(t.revision),0) INTO previous FROM hospitalflow_communication.message_templates t
    WHERE t.hospital_id=h AND t.code=code_value;
    PERFORM hospitalflow_communication.require_version(previous,expected);
    INSERT INTO hospitalflow_communication.message_templates(hospital_id,code,revision,copy_key,locale,configured_by_membership_id)
    VALUES(h,code_value,previous+1,copy_value,locale_value,actor) RETURNING id INTO result;
    PERFORM hospitalflow_communication.audit(h,NULL,result,'template.published');
    RETURN hospitalflow_workflow.retain_result(h,'com_template',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_communication.configure_policy(h uuid,contract_key uuid,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE authorized uuid := hospitalflow_communication.member(h,'notification.policy.manage');
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'com_policy_config',retry_key,jsonb_build_array(contract_key));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_communication.require_state(EXISTS (
        SELECT 1 FROM hospitalflow_communication.event_contracts c WHERE c.id=contract_key AND c.strategy<>'AUDIT_ONLY'
    ),'Only a reviewed notification contract may configure a policy.');
    INSERT INTO hospitalflow_communication.policies(hospital_id,contract_id) VALUES(h,contract_key) RETURNING id INTO result;
    PERFORM hospitalflow_communication.audit(h,NULL,result,'policy.configured');
    RETURN hospitalflow_workflow.retain_result(h,'com_policy_config',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_communication.publish_policy(h uuid,policy_key uuid,template_key uuid,enabled_value boolean,
    priority_value hospitalflow_communication.notice_priority,mandatory_value boolean,deadline_seconds integer,escalate boolean,
    routes hospitalflow_communication.notice_channel[],max_attempts_value integer,retry_seconds_value integer,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_communication.member(h,'notification.policy.manage');
    p hospitalflow_communication.policies%ROWTYPE;
    c hospitalflow_communication.event_contracts%ROWTYPE;
    result uuid;
BEGIN
    SELECT * INTO p FROM hospitalflow_communication.policies s WHERE s.hospital_id=h AND s.id=policy_key FOR UPDATE;
    PERFORM hospitalflow_communication.authorize(p.id IS NOT NULL);
    result := hospitalflow_workflow.claim(h,'com_policy_publish',retry_key,jsonb_build_array(policy_key,template_key,enabled_value,
        priority_value,mandatory_value,deadline_seconds,escalate,routes,max_attempts_value,retry_seconds_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_communication.require_version(p.version,expected);
    SELECT * INTO STRICT c FROM hospitalflow_communication.event_contracts s WHERE s.id=p.contract_id;
    PERFORM hospitalflow_communication.require_state(cardinality(routes) BETWEEN 1 AND 5 AND 'IN_APP'=ANY(routes)
        AND (SELECT count(DISTINCT route) FROM unnest(routes) u(route))=cardinality(routes)
        AND (c.strategy<>'EMERGENCY_RECEIVER' OR routes=ARRAY['IN_APP']::hospitalflow_communication.notice_channel[])
        AND (priority_value<>'CRITICAL' OR c.human_important)
        AND (NOT escalate OR c.strategy IN ('CARE_TEAM','LAB_RELEASE','RADIOLOGY_RELEASE')),
        'Channels, priority and escalation must follow the reviewed event contract.');
    PERFORM hospitalflow_communication.authorize(EXISTS (
        SELECT 1 FROM hospitalflow_communication.message_templates m WHERE m.hospital_id=h AND m.id=template_key
    ));
    INSERT INTO hospitalflow_communication.policy_revisions(hospital_id,policy_id,contract_id,template_id,revision,
        enabled,priority,mandatory,ack_seconds,escalate_to_care_lead,max_attempts,retry_seconds,configured_by_membership_id)
    VALUES(h,p.id,p.contract_id,template_key,p.version+1,enabled_value,priority_value,mandatory_value,deadline_seconds,escalate,
        max_attempts_value,retry_seconds_value,actor) RETURNING id INTO result;
    INSERT INTO hospitalflow_communication.policy_channels(hospital_id,revision_id,channel)
    SELECT h,result,route FROM unnest(routes) u(route);
    UPDATE hospitalflow_communication.policies SET version=version+1 WHERE id=p.id;
    PERFORM hospitalflow_communication.audit(h,NULL,result,'policy.published',jsonb_build_object('policyId',p.id,'revision',p.version+1));
    RETURN hospitalflow_workflow.retain_result(h,'com_policy_publish',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_communication.read_policy(h uuid,policy_key uuid,max_rows integer)
RETURNS TABLE(revision_id uuid,revision integer,current_version boolean,enabled boolean,priority text,mandatory boolean,
    ack_seconds integer,max_attempts integer,retry_seconds integer,channels text[])
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_communication.member(h,'notification.policy.read');
    PERFORM hospitalflow_communication.require_state(max_rows BETWEEN 1 AND 100,'Invalid policy history page.');
    RETURN QUERY SELECT v.id,v.revision,v.revision=p.version,v.enabled,v.priority::text,v.mandatory,v.ack_seconds,v.max_attempts,
        v.retry_seconds,ARRAY(SELECT c.channel::text FROM hospitalflow_communication.policy_channels c
            WHERE c.hospital_id=h AND c.revision_id=v.id ORDER BY c.channel)
    FROM hospitalflow_communication.policies p JOIN hospitalflow_communication.policy_revisions v ON v.hospital_id=p.hospital_id AND v.policy_id=p.id
    WHERE p.hospital_id=h AND p.id=policy_key ORDER BY v.revision DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_communication.copy_for(t hospitalflow_communication.message_templates)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE t.locale WHEN 'SQ' THEN CASE t.copy_key
        WHEN 'REVIEW_REQUESTED' THEN jsonb_build_object('title','Kërkohet rishikim','body','Hapni aplikacionin për të parë njoftimin.')
        WHEN 'ACTION_REQUIRED' THEN jsonb_build_object('title','Kërkohet veprim','body','Hapni aplikacionin për të parë njoftimin.')
        ELSE jsonb_build_object('title','Njoftim i ri','body','Hapni aplikacionin për përditësimin e autorizuar.') END
    ELSE CASE t.copy_key
        WHEN 'REVIEW_REQUESTED' THEN jsonb_build_object('title','Review requested','body','Open the app to view the notice.')
        WHEN 'ACTION_REQUIRED' THEN jsonb_build_object('title','Action requested','body','Open the app to view the notice.')
        ELSE jsonb_build_object('title','New notification','body','Open the app to view your update.') END END;
$$;

CREATE FUNCTION hospitalflow_communication.preference_on(h uuid,member_key uuid,category_value hospitalflow_communication.notice_category,
    route hospitalflow_communication.notice_channel)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT COALESCE((SELECT p.enabled FROM hospitalflow_communication.preferences p WHERE p.hospital_id=h AND p.membership_id=member_key
        AND p.category=category_value AND p.channel=route ORDER BY p.revision DESC LIMIT 1),route='IN_APP');
$$;

CREATE FUNCTION hospitalflow_communication.configure_preference(h uuid,category_value hospitalflow_communication.notice_category,
    channel_value hospitalflow_communication.notice_channel,enabled_value boolean,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_communication.member(h,'notification.preference.manage');
    previous integer;
    result uuid;
BEGIN
    PERFORM hospitalflow_communication.require_state(category_value IS NOT NULL AND channel_value IS NOT NULL,'Select a preference scope.');
    result := hospitalflow_workflow.claim(h,'com_preference',retry_key,jsonb_build_array(category_value,channel_value,enabled_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_communication.lock_key('pref:'||actor::text||':'||category_value::text||':'||channel_value::text);
    SELECT COALESCE(max(p.revision),0) INTO previous FROM hospitalflow_communication.preferences p
    WHERE p.hospital_id=h AND p.membership_id=actor AND p.category=category_value AND p.channel=channel_value;
    PERFORM hospitalflow_communication.require_version(previous,expected);
    INSERT INTO hospitalflow_communication.preferences(hospital_id,membership_id,category,channel,revision,enabled)
    VALUES(h,actor,category_value,channel_value,previous+1,enabled_value) RETURNING id INTO result;
    PERFORM hospitalflow_communication.audit(h,NULL,result,'preference.recorded');
    RETURN hospitalflow_workflow.retain_result(h,'com_preference',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_communication.read_preferences(h uuid)
RETURNS TABLE(category text,channel text,revision integer,enabled boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_communication.member(h,'notification.preference.manage');
BEGIN
    RETURN QUERY SELECT DISTINCT ON (p.category,p.channel) p.category::text,p.channel::text,p.revision,p.enabled
        FROM hospitalflow_communication.preferences p WHERE p.hospital_id=h AND p.membership_id=actor
        ORDER BY p.category,p.channel,p.revision DESC;
END;
$$;

CREATE FUNCTION hospitalflow_communication.register_endpoint(h uuid,channel_value hospitalflow_communication.notice_channel,
    endpoint_ref uuid,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_communication.member(h,'notification.channel.manage');
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'com_endpoint',retry_key,jsonb_build_array(channel_value,endpoint_ref));
    IF result IS NOT NULL THEN RETURN result; END IF;
    INSERT INTO hospitalflow_communication.channel_endpoints(hospital_id,membership_id,channel,endpoint_reference)
    VALUES(h,actor,channel_value,endpoint_ref) RETURNING id INTO result;
    PERFORM hospitalflow_communication.audit(h,NULL,result,'endpoint.registered');
    RETURN hospitalflow_workflow.retain_result(h,'com_endpoint',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_communication.revoke_endpoint(h uuid,endpoint_key uuid,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_communication.member(h,'notification.channel.manage');
    e hospitalflow_communication.channel_endpoints%ROWTYPE;
    result uuid;
BEGIN
    SELECT * INTO e FROM hospitalflow_communication.channel_endpoints x
    WHERE x.hospital_id=h AND x.id=endpoint_key AND x.membership_id=actor FOR UPDATE;
    PERFORM hospitalflow_communication.authorize(e.id IS NOT NULL);
    result := hospitalflow_workflow.claim(h,'com_endpoint_revoke',retry_key,jsonb_build_array(endpoint_key));
    IF result IS NOT NULL THEN RETURN result; END IF;
    IF e.revoked_at IS NULL THEN
        UPDATE hospitalflow_communication.channel_endpoints SET revoked_at=GREATEST(clock_timestamp(),COALESCE(verified_at,created_at)) WHERE id=e.id;
        PERFORM hospitalflow_communication.audit(h,NULL,e.id,'endpoint.revoked');
    END IF;
    RETURN hospitalflow_workflow.retain_result(h,'com_endpoint_revoke',retry_key,e.id);
END;
$$;

CREATE FUNCTION hospitalflow_communication.verify_endpoint(h uuid,endpoint_key uuid,member_key uuid,proof_ref uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE e hospitalflow_communication.channel_endpoints%ROWTYPE;
BEGIN
    PERFORM hospitalflow_communication.worker(h);
    PERFORM hospitalflow_communication.authorize(hospitalflow_communication.member_grant(h,member_key,'notification.channel.manage'));
    SELECT * INTO e FROM hospitalflow_communication.channel_endpoints x
    WHERE x.hospital_id=h AND x.membership_id=member_key AND x.id=endpoint_key FOR UPDATE;
    PERFORM hospitalflow_communication.authorize(e.id IS NOT NULL AND e.revoked_at IS NULL);
    PERFORM hospitalflow_communication.require_state(proof_ref IS NOT NULL
        AND (e.verified_at IS NULL OR e.verification_reference=proof_ref),'Verification requires an exact external ownership proof reference.');
    IF e.verified_at IS NULL THEN
        UPDATE hospitalflow_communication.channel_endpoints SET verified_at=GREATEST(clock_timestamp(),created_at),verification_reference=proof_ref WHERE id=e.id;
        PERFORM hospitalflow_communication.audit(h,NULL,e.id,'endpoint.verified');
    END IF;
    RETURN e.id;
END;
$$;

CREATE FUNCTION hospitalflow_communication.event_shape(e hospitalflow_workflow.workflow_events,o hospitalflow_workflow.outbox,
    c hospitalflow_communication.event_contracts)
RETURNS boolean LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF e.hospital_id<>o.hospital_id OR e.event_type<>o.event_type
        OR hospitalflow_communication.uuid_value(o.payload->>'resourceId') IS DISTINCT FROM e.resource_id
        OR hospitalflow_communication.uuid_value(o.payload->>'requestId') IS DISTINCT FROM e.request_id THEN RETURN false; END IF;
    CASE c.strategy
        WHEN 'WORKFLOW_ASSIGNEE' THEN
            RETURN EXISTS (SELECT 1 FROM hospitalflow_workflow.task_assignments a
                JOIN hospitalflow_workflow.tasks t ON t.hospital_id=a.hospital_id AND t.id=a.task_id
                JOIN hospitalflow_workflow.service_requests w ON w.hospital_id=t.hospital_id AND w.id=t.request_id
                WHERE a.hospital_id=e.hospital_id AND a.id=e.resource_id AND t.request_id=e.request_id AND w.patient_id IS NULL);
        WHEN 'LINKED_PATIENT' THEN
            RETURN e.resource_id=e.request_id AND EXISTS (SELECT 1 FROM hospitalflow_workflow.service_requests w
                JOIN hospitalflow_workflow.request_categories x ON x.id=w.category_id
                WHERE w.hospital_id=e.hospital_id AND w.id=e.request_id AND x.code='PATIENT_ASSISTANCE' AND w.patient_id IS NOT NULL);
        WHEN 'CARE_TEAM' THEN
            RETURN e.resource_id=e.request_id AND EXISTS (SELECT 1 FROM hospitalflow_nutrition.requests r
                WHERE r.hospital_id=e.hospital_id AND r.id=e.request_id);
        WHEN 'LAB_RELEASE' THEN
            RETURN EXISTS (SELECT 1 FROM hospitalflow_laboratory.result_releases s
                JOIN hospitalflow_laboratory.results r ON r.hospital_id=s.hospital_id AND r.id=s.result_id
                WHERE s.hospital_id=e.hospital_id AND s.id=e.resource_id AND r.order_id=e.request_id
                    AND hospitalflow_communication.uuid_value(e.details->>'versionId')=s.version_id
                    AND (NOT c.human_important OR s.important));
        WHEN 'RADIOLOGY_RELEASE' THEN
            RETURN EXISTS (SELECT 1 FROM hospitalflow_radiology.report_releases s
                JOIN hospitalflow_radiology.reports r ON r.hospital_id=s.hospital_id AND r.id=s.report_id
                WHERE s.hospital_id=e.hospital_id AND s.id=e.resource_id AND r.request_id=e.request_id
                    AND hospitalflow_communication.uuid_value(o.payload->>'versionId')=s.version_id
                    AND (NOT c.human_important OR s.important));
        WHEN 'EMERGENCY_RECEIVER' THEN
            RETURN e.request_id IS NULL AND EXISTS (SELECT 1 FROM hospitalflow_emergency.messages m
                WHERE m.sender_hospital_id=e.hospital_id AND m.id=e.resource_id AND m.incoming_id IS NOT NULL AND m.audience='RECEIVING');
        ELSE
            RETURN false;
    END CASE;
END;
$$;

CREATE FUNCTION hospitalflow_communication.candidate_targets(n hospitalflow_communication.notifications,
    strategy hospitalflow_communication.recipient_kind)
RETURNS SETOF hospitalflow_communication.recipient_target LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    CASE strategy
        WHEN 'WORKFLOW_ASSIGNEE' THEN
            RETURN QUERY SELECT a.hospital_id,s.membership_id,a.id,NULL::uuid FROM hospitalflow_workflow.task_assignments a
                JOIN hospitalflow_care.staff s ON s.hospital_id=a.hospital_id AND s.id=a.staff_id
                WHERE a.hospital_id=n.source_hospital_id AND a.id=n.resource_id;
        WHEN 'LINKED_PATIENT' THEN
            RETURN QUERY SELECT r.hospital_id,r.originator_membership_id,l.id,NULL::uuid FROM hospitalflow_workflow.service_requests r
                JOIN hospitalflow_iam.hospital_memberships m ON m.hospital_id=r.hospital_id AND m.id=r.originator_membership_id
                JOIN hospitalflow_care.patient_account_links l ON l.hospital_id=r.hospital_id AND l.patient_id=r.patient_id
                    AND l.profile_id=m.profile_id AND l.ended_at IS NULL
                WHERE r.hospital_id=n.source_hospital_id AND r.id=n.request_id;
        WHEN 'CARE_TEAM','LAB_RELEASE','RADIOLOGY_RELEASE' THEN
            RETURN QUERY SELECT w.hospital_id,s.membership_id,a.id,NULL::uuid FROM hospitalflow_workflow.service_requests w
                JOIN hospitalflow_care.care_team_assignments a ON a.hospital_id=w.hospital_id AND a.encounter_id=w.encounter_id AND a.ended_at IS NULL
                JOIN hospitalflow_care.staff s ON s.hospital_id=a.hospital_id AND s.id=a.staff_id
                WHERE w.hospital_id=n.source_hospital_id AND w.id=n.request_id;
        WHEN 'EMERGENCY_RECEIVER' THEN
            RETURN QUERY SELECT i.hospital_id,s.membership_id,b.id,i.id FROM hospitalflow_emergency.messages m
                JOIN hospitalflow_emergency.incoming_cases i ON i.id=m.incoming_id AND i.sender_hospital_id=m.mission_hospital_id
                JOIN hospitalflow_emergency.team_assignments a ON a.hospital_id=i.hospital_id AND a.incoming_id=i.id AND a.released_at IS NULL
                JOIN hospitalflow_emergency.assigned_members b ON b.hospital_id=a.hospital_id AND b.assignment_id=a.id AND b.released_at IS NULL
                JOIN hospitalflow_care.staff s ON s.hospital_id=b.hospital_id AND s.id=b.staff_id
                WHERE m.sender_hospital_id=n.source_hospital_id AND m.id=n.resource_id AND m.audience='RECEIVING';
        ELSE
            RETURN;
    END CASE;
END;
$$;

CREATE FUNCTION hospitalflow_communication.materialize_event(h uuid,event_key uuid)
RETURNS TABLE(event_id uuid,outcome text,recipient_count integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE e hospitalflow_workflow.workflow_events%ROWTYPE;
    o hospitalflow_workflow.outbox%ROWTYPE;
    c hospitalflow_communication.event_contracts%ROWTYPE;
    p hospitalflow_communication.policies%ROWTYPE;
    v hospitalflow_communication.policy_revisions%ROWTYPE;
    saved hospitalflow_communication.event_resolutions%ROWTYPE;
    n hospitalflow_communication.notifications%ROWTYPE;
    t hospitalflow_communication.recipient_target;
    eligible hospitalflow_communication.recipient_target[] := ARRAY[]::hospitalflow_communication.recipient_target[];
    seen uuid[] := ARRAY[]::uuid[];
    has_eligible boolean := false;
    r_key uuid;
    resolution hospitalflow_communication.resolution_status;
    boundary timestamptz(3);
BEGIN
    PERFORM hospitalflow_communication.worker(h);
    SELECT * INTO o FROM hospitalflow_workflow.outbox b WHERE b.hospital_id=h AND b.event_id=event_key;
    PERFORM hospitalflow_communication.authorize(o.event_id IS NOT NULL);
    PERFORM hospitalflow_communication.lock_key('event:'||event_key::text);
    SELECT * INTO saved FROM hospitalflow_communication.event_resolutions x WHERE x.hospital_id=h AND x.event_id=event_key;
    IF saved.event_id IS NOT NULL THEN
        RETURN QUERY SELECT saved.event_id,saved.outcome::text,saved.recipient_count;
        RETURN;
    END IF;
    SELECT * INTO STRICT e FROM hospitalflow_workflow.workflow_events x WHERE x.hospital_id=h AND x.id=event_key;
    SELECT * INTO c FROM hospitalflow_communication.event_contracts x
    WHERE x.event_type=o.event_type AND x.schema_version=o.schema_version;
    IF c.id IS NULL THEN
        resolution := 'UNSUPPORTED';
    ELSE
        SELECT * INTO p FROM hospitalflow_communication.policies x WHERE x.hospital_id=h AND x.contract_id=c.id FOR SHARE;
        SELECT * INTO v FROM hospitalflow_communication.policy_revisions x
        WHERE x.hospital_id=h AND x.policy_id=p.id AND x.revision=p.version AND x.enabled;
        IF v.id IS NULL THEN
            resolution := 'NO_POLICY';
        ELSIF hospitalflow_communication.event_shape(e,o,c) IS DISTINCT FROM true THEN
            resolution := 'INVALID_CONTEXT';
        ELSE
            n.source_hospital_id := h;
            n.event_id := e.id;
            n.contract_id := c.id;
            n.revision_id := v.id;
            n.request_id := e.request_id;
            n.resource_id := e.resource_id;
            n.category := c.category;
            n.priority := v.priority;
            IF c.strategy='LAB_RELEASE' THEN
                SELECT x.version_id INTO n.version_reference FROM hospitalflow_laboratory.result_releases x WHERE x.hospital_id=h AND x.id=e.resource_id;
            ELSIF c.strategy='RADIOLOGY_RELEASE' THEN
                SELECT x.version_id INTO n.version_reference FROM hospitalflow_radiology.report_releases x WHERE x.hospital_id=h AND x.id=e.resource_id;
            END IF;
            FOR t IN SELECT * FROM hospitalflow_communication.candidate_targets(n,c.strategy) x ORDER BY x.hospital_id,x.membership_id,x.context_id LOOP
                IF NOT t.membership_id=ANY(seen) AND hospitalflow_communication.target_allowed(n,c.strategy,t) THEN
                    seen := array_append(seen,t.membership_id);
                    has_eligible := true;
                    IF v.mandatory OR hospitalflow_communication.preference_on(t.hospital_id,t.membership_id,c.category,'IN_APP') THEN
                        eligible := array_append(eligible,t);
                    END IF;
                END IF;
            END LOOP;
            resolution := CASE WHEN cardinality(eligible)>0 THEN 'MATERIALIZED'::hospitalflow_communication.resolution_status
                WHEN has_eligible THEN 'SUPPRESSED' ELSE 'NO_RECIPIENT' END;
        END IF;
    END IF;
    INSERT INTO hospitalflow_communication.event_resolutions(event_id,hospital_id,contract_id,revision_id,outcome,recipient_count)
    VALUES(event_key,h,c.id,v.id,resolution,cardinality(eligible)) RETURNING * INTO saved;
    IF resolution='MATERIALIZED' THEN
        boundary := clock_timestamp();
        INSERT INTO hospitalflow_communication.notifications(source_hospital_id,event_id,contract_id,revision_id,request_id,resource_id,
            version_reference,category,priority,created_at)
        VALUES(h,n.event_id,n.contract_id,n.revision_id,n.request_id,n.resource_id,n.version_reference,n.category,n.priority,boundary)
        RETURNING id INTO n.id;
        FOREACH t IN ARRAY eligible LOOP
            INSERT INTO hospitalflow_communication.recipients(source_hospital_id,notification_id,hospital_id,membership_id,context_kind,
                context_id,incoming_id,acknowledgment_due_at,created_at)
            VALUES(h,n.id,t.hospital_id,t.membership_id,c.strategy,t.context_id,t.incoming_id,
                 boundary+make_interval(secs=>v.ack_seconds),boundary) RETURNING id INTO r_key;
            INSERT INTO hospitalflow_communication.delivery_jobs(hospital_id,membership_id,recipient_id,endpoint_id,channel,max_attempts,retry_seconds)
            SELECT t.hospital_id,t.membership_id,r_key,d.id,d.channel,v.max_attempts,v.retry_seconds
            FROM hospitalflow_communication.policy_channels route JOIN hospitalflow_communication.channel_endpoints d ON d.channel=route.channel
                AND d.hospital_id=t.hospital_id AND d.membership_id=t.membership_id AND d.verified_at IS NOT NULL AND d.revoked_at IS NULL
            WHERE route.hospital_id=h AND route.revision_id=v.id AND route.channel<>'IN_APP' AND t.hospital_id=h
                AND hospitalflow_communication.preference_on(t.hospital_id,t.membership_id,c.category,route.channel);
        END LOOP;
    END IF;
    PERFORM hospitalflow_communication.audit(h,e.request_id,event_key,'event.evaluated',
        jsonb_build_object('sourceEventId',event_key,'outcome',resolution,'recipientCount',saved.recipient_count));
    RETURN QUERY SELECT saved.event_id,saved.outcome::text,saved.recipient_count;
END;
$$;

CREATE FUNCTION hospitalflow_communication.delivery_allowed(j hospitalflow_communication.delivery_jobs)
RETURNS boolean LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_communication.recipients%ROWTYPE;
    category_value hospitalflow_communication.notice_category;
BEGIN
    SELECT * INTO r FROM hospitalflow_communication.recipients x WHERE x.hospital_id=j.hospital_id AND x.id=j.recipient_id;
    IF r.id IS NULL OR r.archived_at IS NOT NULL OR NOT hospitalflow_communication.recipient_allowed(r) THEN RETURN false; END IF;
    SELECT n.category INTO category_value FROM hospitalflow_communication.notifications n WHERE n.id=r.notification_id;
    PERFORM pg_advisory_xact_lock_shared(hashtextextended('hospitalflow_communication:pref:'||j.membership_id::text
        ||':'||category_value::text||':'||j.channel::text,0));
    PERFORM 1 FROM hospitalflow_communication.channel_endpoints d WHERE d.hospital_id=j.hospital_id AND d.id=j.endpoint_id
        AND d.membership_id=j.membership_id AND d.channel=j.channel AND d.verified_at IS NOT NULL AND d.revoked_at IS NULL FOR SHARE;
    RETURN FOUND AND hospitalflow_communication.preference_on(j.hospital_id,j.membership_id,category_value,j.channel);
END;
$$;

CREATE FUNCTION hospitalflow_communication.add_evidence(j hospitalflow_communication.delivery_jobs,
    kind_value hospitalflow_communication.evidence_kind,batch_key uuid DEFAULT NULL,proof_ref uuid DEFAULT NULL,
    error_value hospitalflow_communication.error_class DEFAULT NULL,actor uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE result uuid;
    request_key uuid;
BEGIN
    INSERT INTO hospitalflow_communication.delivery_evidence(hospital_id,job_id,attempt,kind,fence,batch_id,evidence_reference,
        error_class,recorded_by_role,recorded_by_membership_id,recorded_at)
    VALUES(j.hospital_id,j.id,j.attempt_count,kind_value,j.lease_token,batch_key,proof_ref,error_value,session_user,actor,clock_timestamp())
    RETURNING id INTO result;
    SELECT n.request_id INTO request_key FROM hospitalflow_communication.recipients r
    JOIN hospitalflow_communication.notifications n ON n.id=r.notification_id
    WHERE r.id=j.recipient_id AND r.source_hospital_id=j.hospital_id;
    PERFORM hospitalflow_communication.audit(j.hospital_id,request_key,j.id,'delivery.evidence',
        jsonb_strip_nulls(jsonb_build_object('evidenceId',result,'kind',kind_value,'attempt',j.attempt_count,'jobId',j.id,'recipientId',j.recipient_id)));
    RETURN result;
END;
$$;

CREATE FUNCTION hospitalflow_communication.claim_jobs(h uuid,batch_key uuid,max_rows integer,seconds_value integer)
RETURNS TABLE(job_id uuid,fence uuid,attempt integer,expires_at text,channel text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE b hospitalflow_communication.claim_batches%ROWTYPE;
    j hospitalflow_communication.delivery_jobs%ROWTYPE;
    boundary timestamptz := clock_timestamp();
    started boolean;
BEGIN
    PERFORM hospitalflow_communication.worker(h);
    PERFORM hospitalflow_communication.require_state(batch_key IS NOT NULL AND max_rows BETWEEN 1 AND 50
        AND seconds_value BETWEEN 1 AND 300,'Invalid bounded claim.');
    PERFORM hospitalflow_communication.lock_key('batch:'||batch_key::text);
    SELECT * INTO b FROM hospitalflow_communication.claim_batches x WHERE x.id=batch_key;
    IF b.id IS NOT NULL THEN
        IF (b.hospital_id,b.max_jobs,b.lease_seconds) IS DISTINCT FROM (h,max_rows,seconds_value) THEN
            RAISE EXCEPTION 'Conflicting delivery claim batch.' USING ERRCODE='23505';
        END IF;
    ELSE
        INSERT INTO hospitalflow_communication.claim_batches(id,hospital_id,max_jobs,lease_seconds) VALUES(batch_key,h,max_rows,seconds_value);
        FOR j IN SELECT x.* FROM hospitalflow_communication.delivery_jobs x
            WHERE x.hospital_id=h AND ((x.status IN ('QUEUED','RETRY_WAIT') AND x.available_at<=boundary)
                OR (x.status='LEASED' AND x.lease_until<=boundary))
            ORDER BY CASE WHEN x.status='LEASED' THEN x.lease_until ELSE x.available_at END,x.id
            LIMIT max_rows FOR UPDATE OF x SKIP LOCKED
        LOOP
            IF j.status='LEASED' THEN
                SELECT EXISTS (SELECT 1 FROM hospitalflow_communication.delivery_evidence e
                    WHERE e.job_id=j.id AND e.attempt=j.attempt_count AND e.kind='STARTED') INTO started;
                IF started THEN
                    PERFORM hospitalflow_communication.add_evidence(j,'UNKNOWN',NULL,NULL,'UNCERTAIN');
                    UPDATE hospitalflow_communication.delivery_jobs SET status='UNKNOWN',last_error='UNCERTAIN',
                        lease_token=NULL,lease_until=NULL,version=version+1 WHERE id=j.id;
                    CONTINUE;
                END IF;
                PERFORM hospitalflow_communication.add_evidence(j,'LEASE_EXPIRED');
                IF j.attempt_count=j.max_attempts THEN
                    UPDATE hospitalflow_communication.delivery_jobs SET status='EXHAUSTED',last_error='TEMPORARY',
                        lease_token=NULL,lease_until=NULL,version=version+1 WHERE id=j.id;
                    CONTINUE;
                END IF;
            END IF;
            IF NOT hospitalflow_communication.delivery_allowed(j) THEN
                IF j.status='LEASED' THEN PERFORM hospitalflow_communication.add_evidence(j,'BLOCKED',NULL,NULL,'AUTHORIZATION'); END IF;
                UPDATE hospitalflow_communication.delivery_jobs SET status='BLOCKED',last_error='AUTHORIZATION',
                    lease_token=NULL,lease_until=NULL,version=version+1 WHERE id=j.id;
                PERFORM hospitalflow_communication.audit(h,NULL,j.id,'delivery.blocked');
                CONTINUE;
            END IF;
            UPDATE hospitalflow_communication.delivery_jobs SET status='LEASED',lease_token=gen_random_uuid(),
                lease_until=clock_timestamp()+make_interval(secs=>seconds_value),attempt_count=attempt_count+1,
                last_error=NULL,version=version+1 WHERE id=j.id RETURNING * INTO j;
            PERFORM hospitalflow_communication.add_evidence(j,'CLAIMED',batch_key);
        END LOOP;
    END IF;
    RETURN QUERY SELECT x.id,x.lease_token,x.attempt_count,hospitalflow_appointments.utc_text(x.lease_until),x.channel::text
        FROM hospitalflow_communication.delivery_evidence e JOIN hospitalflow_communication.delivery_jobs x
            ON x.hospital_id=e.hospital_id AND x.id=e.job_id AND x.lease_token=e.fence
        WHERE e.hospital_id=h AND e.batch_id=batch_key AND x.status='LEASED' AND x.lease_until>clock_timestamp()
        ORDER BY e.recorded_at,x.id;
END;
$$;

CREATE FUNCTION hospitalflow_communication.begin_submission(h uuid,job_key uuid,fence_value uuid)
RETURNS TABLE(job_id uuid,channel text,endpoint_reference uuid,payload jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE j hospitalflow_communication.delivery_jobs%ROWTYPE;
BEGIN
    PERFORM hospitalflow_communication.worker(h);
    SELECT * INTO j FROM hospitalflow_communication.delivery_jobs x WHERE x.hospital_id=h AND x.id=job_key FOR UPDATE;
    PERFORM hospitalflow_communication.authorize(j.status='LEASED' AND j.lease_token=fence_value AND j.lease_until>clock_timestamp());
    PERFORM hospitalflow_communication.authorize(hospitalflow_communication.delivery_allowed(j) AND j.lease_until>clock_timestamp());
    IF NOT EXISTS (SELECT 1 FROM hospitalflow_communication.delivery_evidence e WHERE e.job_id=j.id
            AND e.attempt=j.attempt_count AND e.kind='STARTED') THEN
        PERFORM hospitalflow_communication.add_evidence(j,'STARTED');
    END IF;
    RETURN QUERY SELECT j.id,j.channel::text,d.endpoint_reference,hospitalflow_communication.copy_for(t)||jsonb_build_object('notificationId',r.id)
        FROM hospitalflow_communication.channel_endpoints d JOIN hospitalflow_communication.recipients r
            ON r.hospital_id=d.hospital_id AND r.membership_id=d.membership_id
        JOIN hospitalflow_communication.notifications n ON n.id=r.notification_id
        JOIN hospitalflow_communication.policy_revisions v ON v.hospital_id=n.source_hospital_id AND v.id=n.revision_id
        JOIN hospitalflow_communication.message_templates t ON t.hospital_id=v.hospital_id AND t.id=v.template_id
        WHERE d.hospital_id=h AND d.id=j.endpoint_id AND r.id=j.recipient_id;
END;
$$;

CREATE FUNCTION hospitalflow_communication.renew_lease(h uuid,job_key uuid,fence_value uuid,seconds_value integer)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE j hospitalflow_communication.delivery_jobs%ROWTYPE;
    renewed timestamptz;
BEGIN
    PERFORM hospitalflow_communication.worker(h);
    PERFORM hospitalflow_communication.require_state(seconds_value BETWEEN 1 AND 300,'Invalid lease duration.');
    SELECT * INTO j FROM hospitalflow_communication.delivery_jobs x WHERE x.hospital_id=h AND x.id=job_key FOR UPDATE;
    PERFORM hospitalflow_communication.authorize(j.status='LEASED' AND j.lease_token=fence_value AND j.lease_until>clock_timestamp());
    UPDATE hospitalflow_communication.delivery_jobs SET lease_until=GREATEST(lease_until,clock_timestamp()+make_interval(secs=>seconds_value)),
        version=version+1 WHERE id=j.id RETURNING lease_until INTO renewed;
    RETURN hospitalflow_appointments.utc_text(renewed);
END;
$$;

CREATE FUNCTION hospitalflow_communication.record_outcome(h uuid,job_key uuid,fence_value uuid,
    kind_value hospitalflow_communication.evidence_kind,proof_ref uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE j hospitalflow_communication.delivery_jobs%ROWTYPE;
    e hospitalflow_communication.delivery_evidence%ROWTYPE;
    result uuid;
    next_state hospitalflow_communication.job_status;
    error_value hospitalflow_communication.error_class;
BEGIN
    PERFORM hospitalflow_communication.worker(h);
    PERFORM hospitalflow_communication.require_state(kind_value IN ('ACCEPTED','TEMPORARY_FAILURE','PERMANENT_FAILURE','UNKNOWN')
        AND ((kind_value='ACCEPTED')=(proof_ref IS NOT NULL)),'Invalid delivery outcome or proof.');
    SELECT * INTO j FROM hospitalflow_communication.delivery_jobs x WHERE x.hospital_id=h AND x.id=job_key FOR UPDATE;
    PERFORM hospitalflow_communication.authorize(j.id IS NOT NULL);
    SELECT * INTO e FROM hospitalflow_communication.delivery_evidence x WHERE x.job_id=j.id
        AND x.attempt=j.attempt_count AND x.kind=kind_value AND x.fence=fence_value;
    IF e.id IS NOT NULL THEN
        PERFORM hospitalflow_communication.require_state(e.evidence_reference IS NOT DISTINCT FROM proof_ref,'Conflicting outcome proof.');
        RETURN e.id;
    END IF;
    PERFORM hospitalflow_communication.authorize(j.status='LEASED' AND j.lease_token=fence_value AND j.lease_until>clock_timestamp());
    PERFORM hospitalflow_communication.require_state(EXISTS (SELECT 1 FROM hospitalflow_communication.delivery_evidence x
        WHERE x.job_id=j.id AND x.attempt=j.attempt_count AND x.kind='STARTED' AND x.fence=fence_value),'Submission must be recorded first.');
    IF kind_value='ACCEPTED' THEN
        next_state := 'ACCEPTED';
    ELSIF kind_value='TEMPORARY_FAILURE' THEN
        next_state := CASE WHEN j.attempt_count=j.max_attempts THEN 'EXHAUSTED' ELSE 'RETRY_WAIT' END;
        error_value := 'TEMPORARY';
    ELSIF kind_value='PERMANENT_FAILURE' THEN
        next_state := 'FAILED';
        error_value := 'PERMANENT';
    ELSE
        next_state := 'UNKNOWN';
        error_value := 'UNCERTAIN';
    END IF;
    result := hospitalflow_communication.add_evidence(j,kind_value,NULL,proof_ref,error_value);
    UPDATE hospitalflow_communication.delivery_jobs SET status=next_state,last_error=error_value,
        available_at=CASE WHEN next_state='RETRY_WAIT' THEN clock_timestamp()+make_interval(secs=>j.retry_seconds) ELSE available_at END,
        lease_token=NULL,lease_until=NULL,version=version+1 WHERE id=j.id;
    RETURN result;
END;
$$;

CREATE FUNCTION hospitalflow_communication.confirm_provider_receipt(h uuid,job_key uuid,accepted_ref uuid,proof_ref uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE j hospitalflow_communication.delivery_jobs%ROWTYPE;
    e hospitalflow_communication.delivery_evidence%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_communication.worker(h);
    PERFORM hospitalflow_communication.require_state(proof_ref IS NOT NULL AND proof_ref IS DISTINCT FROM accepted_ref,'Separate confirmation proof is required.');
    SELECT * INTO j FROM hospitalflow_communication.delivery_jobs x WHERE x.hospital_id=h AND x.id=job_key FOR UPDATE;
    PERFORM hospitalflow_communication.authorize(j.id IS NOT NULL);
    SELECT * INTO e FROM hospitalflow_communication.delivery_evidence x WHERE x.job_id=j.id AND x.attempt=j.attempt_count
        AND x.kind='ACCEPTED' AND x.evidence_reference=accepted_ref;
    PERFORM hospitalflow_communication.require_state(e.id IS NOT NULL AND j.status IN ('ACCEPTED','CONFIRMED'),'Provider acceptance is required first.');
    IF j.status='CONFIRMED' THEN
        SELECT x.id INTO result FROM hospitalflow_communication.delivery_evidence x WHERE x.job_id=j.id AND x.attempt=j.attempt_count
            AND x.kind='CONFIRMED' AND x.evidence_reference=proof_ref;
        PERFORM hospitalflow_communication.require_state(result IS NOT NULL,'Conflicting confirmation proof.');
        RETURN result;
    END IF;
    j.lease_token := e.fence;
    result := hospitalflow_communication.add_evidence(j,'CONFIRMED',NULL,proof_ref);
    UPDATE hospitalflow_communication.delivery_jobs SET status='CONFIRMED',version=version+1 WHERE id=j.id;
    RETURN result;
END;
$$;

CREATE FUNCTION hospitalflow_communication.recover_unknown(h uuid,job_key uuid,proof_ref uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_communication.member(h,'notification.delivery.retry');
    j hospitalflow_communication.delivery_jobs%ROWTYPE;
    result uuid;
BEGIN
    SELECT * INTO j FROM hospitalflow_communication.delivery_jobs x WHERE x.hospital_id=h AND x.id=job_key FOR UPDATE;
    PERFORM hospitalflow_communication.authorize(j.id IS NOT NULL);
    result := hospitalflow_workflow.claim(h,'com_recover',retry_key,jsonb_build_array(job_key,proof_ref,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_communication.require_version(j.version,expected);
    PERFORM hospitalflow_communication.require_state(proof_ref IS NOT NULL AND j.status='UNKNOWN'
        AND j.attempt_count<j.max_attempts,'Recovery requires confirmed non-submission and remaining attempts.');
    SELECT x.fence INTO j.lease_token FROM hospitalflow_communication.delivery_evidence x
        WHERE x.job_id=j.id AND x.attempt=j.attempt_count AND x.kind='UNKNOWN';
    result := hospitalflow_communication.add_evidence(j,'RECOVERED',NULL,proof_ref,NULL,actor);
    UPDATE hospitalflow_communication.delivery_jobs SET status='RETRY_WAIT',last_error='UNCERTAIN',
        available_at=clock_timestamp()+make_interval(secs=>j.retry_seconds),version=version+1 WHERE id=j.id;
    RETURN hospitalflow_workflow.retain_result(h,'com_recover',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_communication.inbox_item(r hospitalflow_communication.recipients)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_communication.copy_for(t)||jsonb_strip_nulls(jsonb_build_object(
        'recipientId',r.id,'category',n.category,'priority',n.priority,'resourceId',n.resource_id,
        'requestId',CASE WHEN r.hospital_id=n.source_hospital_id THEN n.request_id END,
        'versionReference',CASE WHEN r.hospital_id=n.source_hospital_id THEN n.version_reference END,
        'createdAt',hospitalflow_appointments.utc_text(r.created_at),'readAt',hospitalflow_appointments.utc_text(r.read_at),
        'acknowledgmentDueAt',hospitalflow_appointments.utc_text(r.acknowledgment_due_at),
        'acknowledgedAt',hospitalflow_appointments.utc_text(r.acknowledged_at),'archivedAt',hospitalflow_appointments.utc_text(r.archived_at),
        'escalation',r.is_escalation))
    FROM hospitalflow_communication.notifications n
    JOIN hospitalflow_communication.policy_revisions v ON v.hospital_id=n.source_hospital_id AND v.id=n.revision_id
    JOIN hospitalflow_communication.message_templates t ON t.hospital_id=v.hospital_id AND t.id=v.template_id
    WHERE n.source_hospital_id=r.source_hospital_id AND n.id=r.notification_id;
$$;

CREATE FUNCTION hospitalflow_communication.list_inbox(h uuid,category_value hospitalflow_communication.notice_category,
    priority_value hospitalflow_communication.notice_priority,include_archived boolean,before_time timestamptz,before_id uuid,max_rows integer)
RETURNS SETOF jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_communication.member(h,'notification.inbox.read');
BEGIN
    PERFORM hospitalflow_communication.require_state(max_rows BETWEEN 1 AND 100 AND include_archived IS NOT NULL
        AND ((before_time IS NULL)=(before_id IS NULL)),'Invalid inbox page.');
    RETURN QUERY SELECT hospitalflow_communication.inbox_item(r)
    FROM hospitalflow_communication.recipients r JOIN hospitalflow_communication.notifications n ON n.id=r.notification_id
    WHERE r.hospital_id=h AND r.membership_id=actor AND (include_archived OR r.archived_at IS NULL)
        AND (category_value IS NULL OR n.category=category_value) AND (priority_value IS NULL OR n.priority=priority_value)
        AND (before_time IS NULL OR (r.created_at,r.id)<(before_time,before_id))
        AND hospitalflow_communication.recipient_allowed(r)
    ORDER BY r.created_at DESC,r.id DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_communication.unread_count(h uuid)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_communication.member(h,'notification.inbox.read');
BEGIN
    RETURN (SELECT count(*) FROM hospitalflow_communication.recipients r WHERE r.hospital_id=h AND r.membership_id=actor
        AND r.read_at IS NULL AND r.archived_at IS NULL AND hospitalflow_communication.recipient_allowed(r));
END;
$$;

CREATE FUNCTION hospitalflow_communication.own_recipient(h uuid,recipient_key uuid,permission_code text,lock_row boolean)
RETURNS hospitalflow_communication.recipients LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_communication.member(h,permission_code);
    r hospitalflow_communication.recipients%ROWTYPE;
BEGIN
    SELECT * INTO r FROM hospitalflow_communication.recipients x WHERE x.hospital_id=h AND x.id=recipient_key AND x.membership_id=actor;
    PERFORM hospitalflow_communication.authorize(r.id IS NOT NULL AND hospitalflow_communication.recipient_allowed(r));
    IF lock_row THEN
        SELECT * INTO r FROM hospitalflow_communication.recipients x WHERE x.hospital_id=h AND x.id=recipient_key AND x.membership_id=actor FOR NO KEY UPDATE;
    END IF;
    RETURN r;
END;
$$;

CREATE FUNCTION hospitalflow_communication.read_notification(h uuid,recipient_key uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN hospitalflow_communication.inbox_item(hospitalflow_communication.own_recipient(h,recipient_key,'notification.inbox.read',false));
END;
$$;

CREATE FUNCTION hospitalflow_communication.unresolved_delivery(recipient_key uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (SELECT 1 FROM hospitalflow_communication.delivery_jobs j WHERE j.recipient_id=recipient_key
        AND j.status IN ('QUEUED','LEASED','RETRY_WAIT','ACCEPTED','UNKNOWN'));
$$;

CREATE FUNCTION hospitalflow_communication.change_receipt(h uuid,recipient_key uuid,action_value text)
RETURNS jsonb LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_communication.recipients%ROWTYPE;
    n hospitalflow_communication.notifications%ROWTYPE;
BEGIN
    r := hospitalflow_communication.own_recipient(h,recipient_key,
        CASE WHEN action_value='acknowledged' THEN 'notification.acknowledge' ELSE 'notification.inbox.update' END,true);
    IF action_value='read' THEN
        IF r.read_at IS NOT NULL THEN RETURN hospitalflow_communication.inbox_item(r); END IF;
        UPDATE hospitalflow_communication.recipients SET read_at=GREATEST(clock_timestamp(),created_at) WHERE id=r.id RETURNING * INTO r;
    ELSIF action_value='acknowledged' THEN
        IF r.acknowledged_at IS NOT NULL THEN RETURN hospitalflow_communication.inbox_item(r); END IF;
        PERFORM hospitalflow_communication.require_state(r.acknowledgment_due_at IS NOT NULL,'This notice has no acknowledgment obligation.');
        UPDATE hospitalflow_communication.recipients SET acknowledged_at=GREATEST(clock_timestamp(),created_at) WHERE id=r.id RETURNING * INTO r;
    ELSE
        IF r.archived_at IS NOT NULL THEN RETURN hospitalflow_communication.inbox_item(r); END IF;
        PERFORM hospitalflow_communication.require_state(r.read_at IS NOT NULL AND (r.acknowledgment_due_at IS NULL OR r.acknowledged_at IS NOT NULL)
            AND NOT hospitalflow_communication.unresolved_delivery(r.id),'This notice has unresolved responsibility.');
        UPDATE hospitalflow_communication.recipients SET archived_at=GREATEST(clock_timestamp(),read_at,acknowledged_at) WHERE id=r.id RETURNING * INTO r;
    END IF;
    SELECT * INTO n FROM hospitalflow_communication.notifications x WHERE x.id=r.notification_id;
    PERFORM hospitalflow_communication.audit(h,CASE WHEN n.source_hospital_id=h THEN n.request_id END,r.id,'inbox.'||action_value);
    RETURN hospitalflow_communication.inbox_item(r);
END;
$$;

CREATE FUNCTION hospitalflow_communication.mark_read(h uuid,recipient_key uuid)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_communication.change_receipt(h,recipient_key,'read');
$$;

CREATE FUNCTION hospitalflow_communication.acknowledge(h uuid,recipient_key uuid)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_communication.change_receipt(h,recipient_key,'acknowledged');
$$;

CREATE FUNCTION hospitalflow_communication.archive_notice(h uuid,recipient_key uuid)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_communication.change_receipt(h,recipient_key,'archived');
$$;

CREATE FUNCTION hospitalflow_communication.escalate_due(h uuid,recipient_key uuid)
RETURNS TABLE(escalation_id uuid,outcome text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_communication.recipients%ROWTYPE;
    n hospitalflow_communication.notifications%ROWTYPE;
    c hospitalflow_communication.event_contracts%ROWTYPE;
    saved hospitalflow_communication.escalations%ROWTYPE;
    t hospitalflow_communication.recipient_target;
    fallback_key uuid;
    reason text := 'NO_FALLBACK';
    still_allowed boolean;
BEGIN
    PERFORM hospitalflow_communication.worker(h);
    SELECT * INTO r FROM hospitalflow_communication.recipients x WHERE x.hospital_id=h AND x.id=recipient_key;
    PERFORM hospitalflow_communication.authorize(r.id IS NOT NULL AND r.source_hospital_id=h);
    SELECT * INTO n FROM hospitalflow_communication.notifications x WHERE x.id=r.notification_id;
    SELECT * INTO c FROM hospitalflow_communication.event_contracts x WHERE x.id=n.contract_id;
    still_allowed := hospitalflow_communication.recipient_allowed(r);
    SELECT * INTO r FROM hospitalflow_communication.recipients x WHERE x.id=recipient_key FOR NO KEY UPDATE;
    SELECT * INTO saved FROM hospitalflow_communication.escalations x WHERE x.recipient_id=r.id;
    IF saved.id IS NULL THEN
        PERFORM hospitalflow_communication.require_state(r.acknowledged_at IS NULL AND NOT r.is_escalation
            AND r.acknowledgment_due_at<=clock_timestamp() AND EXISTS(SELECT 1 FROM hospitalflow_communication.policy_revisions v
                WHERE v.hospital_id=h AND v.id=n.revision_id AND v.escalate_to_care_lead),'This recipient has no due escalation.');
        IF NOT still_allowed THEN
            reason := 'CONTEXT_REVOKED';
        ELSE
            FOR t IN SELECT x.* FROM hospitalflow_communication.candidate_targets(n,c.strategy) x
                WHERE x.membership_id<>r.membership_id ORDER BY x.membership_id,x.context_id
            LOOP
                IF NOT EXISTS (SELECT 1 FROM hospitalflow_care.care_team_assignments a WHERE a.id=t.context_id AND a.kind='PHYSICIAN')
                    OR NOT hospitalflow_communication.target_allowed(n,c.strategy,t) THEN CONTINUE; END IF;
                INSERT INTO hospitalflow_communication.recipients(source_hospital_id,notification_id,hospital_id,membership_id,context_kind,
                    context_id,is_escalation,created_at) VALUES(h,n.id,h,t.membership_id,c.strategy,t.context_id,true,clock_timestamp())
                ON CONFLICT (notification_id,membership_id) DO NOTHING RETURNING id INTO fallback_key;
                IF fallback_key IS NULL THEN
                    SELECT x.id INTO fallback_key FROM hospitalflow_communication.recipients x WHERE x.notification_id=n.id
                        AND x.membership_id=t.membership_id AND x.context_id=t.context_id AND x.archived_at IS NULL;
                END IF;
                IF fallback_key IS NOT NULL THEN reason := 'RECORDED'; EXIT; END IF;
            END LOOP;
        END IF;
        INSERT INTO hospitalflow_communication.escalations(hospital_id,recipient_id,fallback_recipient_id,outcome)
        VALUES(h,r.id,fallback_key,reason) RETURNING * INTO saved;
        PERFORM hospitalflow_communication.audit(h,n.request_id,saved.id,'inbox.escalation',jsonb_build_object('recipientId',r.id,'outcome',reason));
    END IF;
    RETURN QUERY SELECT saved.id,saved.outcome::text;
END;
$$;

CREATE FUNCTION hospitalflow_communication.thread_participant(h uuid,thread_key uuid,permission_code text,writing boolean)
RETURNS hospitalflow_communication.thread_participants LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_communication.member(h,permission_code);
    t hospitalflow_communication.threads%ROWTYPE;
    p hospitalflow_communication.thread_participants%ROWTYPE;
    basis uuid;
BEGIN
    SELECT * INTO t FROM hospitalflow_communication.threads x WHERE x.hospital_id=h AND x.id=thread_key;
    PERFORM hospitalflow_communication.authorize(t.id IS NOT NULL);
    basis := hospitalflow_communication.care_basis(h,t.patient_id,t.encounter_id,actor,permission_code);
    PERFORM hospitalflow_communication.authorize(basis IS NOT NULL);
    IF writing THEN
        PERFORM 1 FROM hospitalflow_workflow.service_requests x WHERE x.hospital_id=h AND x.id=t.request_id AND x.status='OPEN' FOR SHARE;
        PERFORM hospitalflow_communication.authorize(FOUND);
        PERFORM 1 FROM hospitalflow_communication.threads x WHERE x.hospital_id=h AND x.id=t.id FOR NO KEY UPDATE;
    ELSE
        PERFORM 1 FROM hospitalflow_communication.threads x WHERE x.hospital_id=h AND x.id=t.id FOR SHARE;
    END IF;
    SELECT * INTO p FROM hospitalflow_communication.thread_participants x WHERE x.hospital_id=h AND x.thread_id=t.id
        AND x.membership_id=actor AND x.removed_at IS NULL AND x.care_assignment_id=basis FOR SHARE;
    PERFORM hospitalflow_communication.authorize(p.id IS NOT NULL);
    RETURN p;
END;
$$;

CREATE FUNCTION hospitalflow_communication.create_thread(h uuid,request_key uuid,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_communication.member(h,'communication.thread.create');
    r hospitalflow_workflow.service_requests%ROWTYPE;
    basis uuid;
    result uuid;
BEGIN
    SELECT * INTO r FROM hospitalflow_workflow.service_requests x WHERE x.hospital_id=h AND x.id=request_key;
    PERFORM hospitalflow_communication.authorize(r.id IS NOT NULL AND r.encounter_id IS NOT NULL);
    basis := hospitalflow_communication.care_basis(h,r.patient_id,r.encounter_id,actor,'communication.thread.create');
    PERFORM hospitalflow_communication.authorize(basis IS NOT NULL);
    PERFORM 1 FROM hospitalflow_workflow.service_requests x WHERE x.hospital_id=h AND x.id=r.id AND x.status='OPEN' FOR SHARE;
    PERFORM hospitalflow_communication.authorize(FOUND);
    result := hospitalflow_workflow.claim(h,'com_thread',retry_key,jsonb_build_array(request_key));
    IF result IS NOT NULL THEN
        PERFORM hospitalflow_communication.thread_participant(h,result,'communication.thread.read',false);
        RETURN result;
    END IF;
    INSERT INTO hospitalflow_communication.threads(hospital_id,request_id,patient_id,encounter_id,created_by_membership_id)
    VALUES(h,r.id,r.patient_id,r.encounter_id,actor) RETURNING id INTO result;
    INSERT INTO hospitalflow_communication.thread_participants(hospital_id,thread_id,membership_id,encounter_id,care_assignment_id,added_by_membership_id,joined_at)
    VALUES(h,result,actor,r.encounter_id,basis,actor,clock_timestamp());
    PERFORM hospitalflow_communication.audit(h,r.id,result,'thread.created');
    RETURN hospitalflow_workflow.retain_result(h,'com_thread',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_communication.read_thread(h uuid,thread_key uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE p hospitalflow_communication.thread_participants%ROWTYPE;
BEGIN
    p := hospitalflow_communication.thread_participant(h,thread_key,'communication.thread.read',false);
    RETURN (SELECT jsonb_build_object('threadId',t.id,'requestId',t.request_id,'version',t.version,'participantId',p.id,
        'joinedAt',hospitalflow_appointments.utc_text(p.joined_at),'createdAt',hospitalflow_appointments.utc_text(t.created_at))
        FROM hospitalflow_communication.threads t WHERE t.hospital_id=h AND t.id=p.thread_id);
END;
$$;

CREATE FUNCTION hospitalflow_communication.add_participant(h uuid,thread_key uuid,member_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor hospitalflow_communication.thread_participants%ROWTYPE;
    t hospitalflow_communication.threads%ROWTYPE;
    basis uuid;
    result uuid;
BEGIN
    actor := hospitalflow_communication.thread_participant(h,thread_key,'communication.participant.manage',true);
    SELECT * INTO t FROM hospitalflow_communication.threads x WHERE x.id=actor.thread_id;
    basis := hospitalflow_communication.care_basis(h,t.patient_id,t.encounter_id,member_key,'communication.thread.read');
    PERFORM hospitalflow_communication.authorize(basis IS NOT NULL);
    result := hospitalflow_workflow.claim(h,'com_participant_add',retry_key,jsonb_build_array(thread_key,member_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_communication.require_version(t.version,expected);
    INSERT INTO hospitalflow_communication.thread_participants(hospital_id,thread_id,membership_id,encounter_id,care_assignment_id,added_by_membership_id,joined_at)
    VALUES(h,t.id,member_key,t.encounter_id,basis,actor.membership_id,GREATEST(clock_timestamp(),(SELECT max(m.created_at)+interval '1 millisecond'
        FROM hospitalflow_communication.messages m WHERE m.hospital_id=h AND m.thread_id=t.id))) RETURNING id INTO result;
    UPDATE hospitalflow_communication.threads SET version=version+1 WHERE id=t.id;
    PERFORM hospitalflow_communication.audit(h,t.request_id,result,'participant.added',jsonb_build_object('threadId',t.id));
    RETURN hospitalflow_workflow.retain_result(h,'com_participant_add',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_communication.remove_participant(h uuid,thread_key uuid,participant_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor hospitalflow_communication.thread_participants%ROWTYPE;
    t hospitalflow_communication.threads%ROWTYPE;
    target hospitalflow_communication.thread_participants%ROWTYPE;
    result uuid;
BEGIN
    actor := hospitalflow_communication.thread_participant(h,thread_key,'communication.participant.manage',true);
    SELECT * INTO t FROM hospitalflow_communication.threads x WHERE x.id=actor.thread_id;
    SELECT * INTO target FROM hospitalflow_communication.thread_participants x WHERE x.hospital_id=h AND x.thread_id=t.id AND x.id=participant_key;
    PERFORM hospitalflow_communication.authorize(target.id IS NOT NULL AND target.id<>actor.id);
    result := hospitalflow_workflow.claim(h,'com_participant_remove',retry_key,jsonb_build_array(thread_key,participant_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_communication.require_version(t.version,expected);
    PERFORM hospitalflow_communication.require_state(target.removed_at IS NULL,'This participant already left the thread.');
    UPDATE hospitalflow_communication.thread_participants SET removed_at=GREATEST(clock_timestamp(),joined_at),
        removed_by_membership_id=actor.membership_id WHERE id=target.id;
    UPDATE hospitalflow_communication.threads SET version=version+1 WHERE id=t.id;
    PERFORM hospitalflow_communication.audit(h,t.request_id,target.id,'participant.removed',jsonb_build_object('threadId',t.id));
    RETURN hospitalflow_workflow.retain_result(h,'com_participant_remove',retry_key,target.id);
END;
$$;

CREATE FUNCTION hospitalflow_communication.send_message(h uuid,thread_key uuid,body_value text,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor hospitalflow_communication.thread_participants%ROWTYPE;
    t hospitalflow_communication.threads%ROWTYPE;
    result uuid;
BEGIN
    actor := hospitalflow_communication.thread_participant(h,thread_key,'communication.message.send',true);
    SELECT * INTO t FROM hospitalflow_communication.threads x WHERE x.id=actor.thread_id;
    PERFORM hospitalflow_communication.require_state(char_length(body_value) BETWEEN 1 AND 1000 AND btrim(body_value)=body_value
        AND body_value !~ '[[:cntrl:]]','Invalid plain-text message.');
    result := hospitalflow_workflow.claim(h,'com_message',retry_key,jsonb_build_array(thread_key,body_value));
    IF result IS NOT NULL THEN RETURN result; END IF;
    INSERT INTO hospitalflow_communication.messages(hospital_id,thread_id,sender_membership_id,sender_participant_id,body,created_at)
    VALUES(h,t.id,actor.membership_id,actor.id,body_value,GREATEST(clock_timestamp(),
        (SELECT max(p.joined_at) FROM hospitalflow_communication.thread_participants p WHERE p.hospital_id=h AND p.thread_id=t.id AND p.removed_at IS NULL)))
    RETURNING id INTO result;
    PERFORM hospitalflow_communication.audit(h,t.request_id,result,'message.sent',jsonb_build_object('threadId',t.id));
    RETURN hospitalflow_workflow.retain_result(h,'com_message',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_communication.list_messages(h uuid,thread_key uuid,before_time timestamptz,before_id uuid,max_rows integer)
RETURNS TABLE(message_id uuid,sender_membership_id uuid,body text,created_at text,received_at text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor hospitalflow_communication.thread_participants%ROWTYPE;
BEGIN
    actor := hospitalflow_communication.thread_participant(h,thread_key,'communication.message.read',false);
    PERFORM hospitalflow_communication.require_state(max_rows BETWEEN 1 AND 100 AND ((before_time IS NULL)=(before_id IS NULL)),'Invalid message page.');
    RETURN QUERY SELECT m.id,m.sender_membership_id,m.body::text,hospitalflow_appointments.utc_text(m.created_at),hospitalflow_appointments.utc_text(r.received_at)
        FROM hospitalflow_communication.messages m LEFT JOIN hospitalflow_communication.message_receipts r
        ON r.hospital_id=m.hospital_id AND r.thread_id=m.thread_id AND r.message_id=m.id AND r.participant_id=actor.id
        WHERE m.hospital_id=h AND m.thread_id=actor.thread_id AND m.created_at>=actor.joined_at
            AND (before_time IS NULL OR (m.created_at,m.id)<(before_time,before_id))
        ORDER BY m.created_at DESC,m.id DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_communication.confirm_message_receipt(h uuid,thread_key uuid,message_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor hospitalflow_communication.thread_participants%ROWTYPE;
    m hospitalflow_communication.messages%ROWTYPE;
    request_key uuid;
    result uuid;
BEGIN
    actor := hospitalflow_communication.thread_participant(h,thread_key,'communication.message.acknowledge',false);
    SELECT * INTO m FROM hospitalflow_communication.messages x WHERE x.hospital_id=h AND x.thread_id=actor.thread_id
        AND x.id=message_key AND x.created_at>=actor.joined_at AND x.sender_membership_id<>actor.membership_id;
    PERFORM hospitalflow_communication.authorize(m.id IS NOT NULL);
    INSERT INTO hospitalflow_communication.message_receipts(hospital_id,thread_id,message_id,membership_id,participant_id,received_at)
    VALUES(h,m.thread_id,m.id,actor.membership_id,actor.id,GREATEST(clock_timestamp(),m.created_at))
    ON CONFLICT (hospital_id,message_id,membership_id) DO NOTHING RETURNING id INTO result;
    IF result IS NULL THEN
        SELECT x.id INTO result FROM hospitalflow_communication.message_receipts x WHERE x.hospital_id=h AND x.message_id=m.id
            AND x.membership_id=actor.membership_id AND x.participant_id=actor.id;
        PERFORM hospitalflow_communication.authorize(result IS NOT NULL);
    ELSE
        SELECT t.request_id INTO request_key FROM hospitalflow_communication.threads t WHERE t.id=m.thread_id;
        PERFORM hospitalflow_communication.audit(h,request_key,result,'message.received',jsonb_build_object('messageId',m.id,'threadId',m.thread_id));
    END IF;
    RETURN result;
END;
$$;

CREATE FUNCTION hospitalflow_communication.audit_permission(scope_value hospitalflow_communication.audit_scope)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE scope_value WHEN 'OPERATIONAL' THEN 'audit.history.read' WHEN 'SECURITY' THEN 'audit.security.read'
        WHEN 'CLINICAL' THEN 'audit.clinical.read' END;
$$;

CREATE FUNCTION hospitalflow_communication.delegated_audit(h uuid,member_key uuid,scope_value hospitalflow_communication.audit_scope)
RETURNS boolean LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF scope_value NOT IN ('OPERATIONAL','SECURITY') OR NOT hospitalflow_communication.member_grant(h,member_key,
        hospitalflow_communication.audit_permission(scope_value)) THEN RETURN false; END IF;
    PERFORM 1 FROM hospitalflow_communication.audit_grants a
    WHERE a.hospital_id=h AND a.membership_id=member_key AND a.scope=scope_value AND a.revoked_at IS NULL FOR SHARE;
    RETURN FOUND;
END;
$$;

CREATE FUNCTION hospitalflow_communication.configure_audit_grant(h uuid,member_key uuid,scope_value hospitalflow_communication.audit_scope,
    enabled_value boolean,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_communication.member(h,'audit.grant.manage');
    a hospitalflow_communication.audit_grants%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_communication.authorize(member_key<>actor AND scope_value IN ('OPERATIONAL','SECURITY') AND enabled_value IS NOT NULL);
    result := hospitalflow_workflow.claim(h,'com_audit_grant',retry_key,jsonb_build_array(member_key,scope_value,enabled_value));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_communication.lock_key('audit:'||h::text||':'||member_key::text||':'||scope_value::text);
    SELECT * INTO a FROM hospitalflow_communication.audit_grants x WHERE x.hospital_id=h AND x.membership_id=member_key
        AND x.scope=scope_value AND x.revoked_at IS NULL FOR UPDATE;
    IF enabled_value THEN
        PERFORM hospitalflow_communication.authorize(a.id IS NULL AND hospitalflow_communication.member_grant(h,member_key,
            hospitalflow_communication.audit_permission(scope_value)));
        INSERT INTO hospitalflow_communication.audit_grants(hospital_id,membership_id,scope,granted_by_membership_id)
        VALUES(h,member_key,scope_value,actor) RETURNING id INTO result;
    ELSE
        PERFORM hospitalflow_communication.authorize(a.id IS NOT NULL);
        UPDATE hospitalflow_communication.audit_grants SET revoked_at=GREATEST(clock_timestamp(),granted_at),
            revoked_by_membership_id=actor WHERE id=a.id RETURNING id INTO result;
    END IF;
    PERFORM hospitalflow_communication.audit(h,NULL,result,'grant.configured',jsonb_build_object('scope',scope_value,'enabled',enabled_value));
    RETURN hospitalflow_workflow.retain_result(h,'com_audit_grant',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_communication.operational_event(event_name text,request_key uuid)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN request_key IS NULL THEN event_name LIKE 'cleaning.config.%' OR event_name LIKE 'transport.config.%'
        OR event_name LIKE 'equipment.%' OR event_name LIKE 'laboratory.catalog.%' OR event_name LIKE 'radiology.catalog.%'
        OR event_name LIKE 'pharmacy.catalog.%' OR event_name LIKE 'nutrition.config.%'
        OR event_name IN ('communication.audit.policy.published','communication.audit.template.published','communication.audit.retention.configured')
    ELSE event_name LIKE 'cleaning.%' OR event_name LIKE 'service_requests.%' OR event_name LIKE 'tasks.%'
        OR event_name LIKE 'task_%' OR event_name LIKE 'communication.request.%' END;
$$;

CREATE FUNCTION hospitalflow_communication.clinical_event(h uuid,actor uuid,event_name text)
RETURNS boolean LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF event_name LIKE 'laboratory.%' THEN RETURN hospitalflow_communication.member_grant(h,actor,'laboratory.result.read.released'); END IF;
    IF event_name LIKE 'radiology.%' THEN RETURN hospitalflow_communication.member_grant(h,actor,'radiology.report.read.released'); END IF;
    IF event_name LIKE 'nutrition.%' THEN RETURN hospitalflow_communication.member_grant(h,actor,'nutrition.request.read'); END IF;
    RETURN event_name LIKE 'service_requests.%' OR event_name LIKE 'tasks.%' OR event_name LIKE 'task_%'
        OR event_name LIKE 'communication.request.%';
END;
$$;

CREATE FUNCTION hospitalflow_communication.read_audit(h uuid,scope_value hospitalflow_communication.audit_scope,
    request_key uuid,before_time timestamptz,before_id uuid,max_rows integer)
RETURNS TABLE(event_id uuid,source text,event_type text,resource_id uuid,actor_auth_user_id uuid,created_at text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_communication.member(h,hospitalflow_communication.audit_permission(scope_value));
    context_row hospitalflow_workflow.service_requests%ROWTYPE;
BEGIN
    PERFORM hospitalflow_communication.require_state(max_rows BETWEEN 1 AND 100 AND ((before_time IS NULL)=(before_id IS NULL)),'Invalid audit page.');
    IF request_key IS NOT NULL THEN
        SELECT * INTO context_row FROM hospitalflow_workflow.service_requests x WHERE x.hospital_id=h AND x.id=request_key;
        PERFORM hospitalflow_communication.authorize(context_row.id IS NOT NULL);
    END IF;
    IF scope_value='CLINICAL' THEN
        PERFORM hospitalflow_communication.authorize(request_key IS NOT NULL AND hospitalflow_communication.care_basis(h,context_row.patient_id,
            context_row.encounter_id,actor,'audit.clinical.read') IS NOT NULL);
    ELSE
        PERFORM hospitalflow_communication.authorize(hospitalflow_communication.delegated_audit(h,actor,scope_value)
            AND (request_key IS NULL OR (scope_value='OPERATIONAL' AND context_row.patient_id IS NULL)));
    END IF;
    RETURN QUERY
    SELECT v.id,v.origin,v.kind,v.resource,v.by_actor,hospitalflow_appointments.utc_text(v.occurred)
    FROM (
        SELECT a.id,'IAM'::text AS origin,a.action::text AS kind,a.subject_id AS resource,a.actor_auth_user_id AS by_actor,a.created_at AS occurred
        FROM hospitalflow_iam.authorization_events a WHERE a.hospital_id=h AND scope_value='SECURITY'
        UNION ALL
        SELECT a.id,'ORGANIZATION'::text,a.entity||'.'||lower(a.action),a.entity_id,a.actor_auth_user_id,a.created_at
        FROM hospitalflow_org.organization_events a WHERE a.hospital_id=h AND scope_value='OPERATIONAL' AND request_key IS NULL
        UNION ALL
        SELECT a.id,'CARE'::text,a.entity||'.'||lower(a.action),a.entity_id,a.actor_auth_user_id,a.created_at
        FROM hospitalflow_care.care_events a WHERE a.hospital_id=h AND scope_value='CLINICAL' AND
            ((a.entity='encounters' AND a.entity_id=context_row.encounter_id)
            OR (a.entity='care_team_assignments' AND EXISTS (SELECT 1 FROM hospitalflow_care.care_team_assignments z
                WHERE z.hospital_id=h AND z.id=a.entity_id AND z.encounter_id=context_row.encounter_id)))
        UNION ALL
        SELECT a.id,'WORKFLOW'::text,a.event_type::text,a.resource_id,a.actor_auth_user_id,a.created_at
        FROM hospitalflow_workflow.workflow_events a
        WHERE a.hospital_id=h AND a.request_id IS NOT DISTINCT FROM request_key AND (
            (scope_value='CLINICAL' AND hospitalflow_communication.clinical_event(h,actor,a.event_type)) OR
            (scope_value='OPERATIONAL' AND hospitalflow_communication.operational_event(a.event_type,a.request_id)) OR
            (scope_value='SECURITY' AND a.event_type IN ('communication.audit.grant.configured','communication.audit.worker.configured',
                'communication.audit.audit.accessed','communication.audit.trace.accessed','communication.audit.endpoint.verified')))
    ) v WHERE before_time IS NULL OR (v.occurred,v.id)<(before_time,before_id)
    ORDER BY v.occurred DESC,v.id DESC LIMIT max_rows;
    PERFORM hospitalflow_communication.audit(h,request_key,COALESCE(request_key,h),'audit.accessed',jsonb_build_object('scope',scope_value));
END;
$$;

CREATE FUNCTION hospitalflow_communication.read_trace(h uuid,event_key uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_communication.member(h,'audit.trace.read');
    e hospitalflow_workflow.workflow_events%ROWTYPE;
    o hospitalflow_workflow.outbox%ROWTYPE;
    n hospitalflow_communication.notifications%ROWTYPE;
    r hospitalflow_communication.recipients%ROWTYPE;
    context_row hospitalflow_workflow.service_requests%ROWTYPE;
    worker_job_refs jsonb;
    retry_refs jsonb;
    task_key uuid;
    resolution text;
BEGIN
    SELECT * INTO e FROM hospitalflow_workflow.workflow_events x WHERE x.id=event_key;
    PERFORM hospitalflow_communication.authorize(e.id IS NOT NULL);
    SELECT * INTO n FROM hospitalflow_communication.notifications x WHERE x.source_hospital_id=e.hospital_id AND x.event_id=e.id;
    SELECT * INTO r FROM hospitalflow_communication.recipients x WHERE x.hospital_id=h AND x.notification_id=n.id AND x.membership_id=actor;
    IF r.id IS NOT NULL AND NOT hospitalflow_communication.recipient_allowed(r) THEN r := NULL; END IF;
    IF e.hospital_id<>h THEN
        PERFORM hospitalflow_communication.authorize(r.id IS NOT NULL AND r.context_kind='EMERGENCY_RECEIVER');
        PERFORM hospitalflow_communication.audit(h,NULL,r.id,'trace.accessed');
        RETURN jsonb_build_object('kind',e.event_type,'recipientId',r.id,'resourceId',e.resource_id,'projection','RECEIVING');
    END IF;
    SELECT * INTO context_row FROM hospitalflow_workflow.service_requests x WHERE x.hospital_id=h AND x.id=e.request_id;
    IF r.id IS NULL THEN
        PERFORM hospitalflow_communication.authorize(
            (context_row.id IS NOT NULL AND context_row.patient_id IS NOT NULL AND hospitalflow_communication.care_basis(h,context_row.patient_id,
                context_row.encounter_id,actor,'audit.clinical.read') IS NOT NULL AND hospitalflow_communication.clinical_event(h,actor,e.event_type))
            OR ((e.request_id IS NULL OR (context_row.id IS NOT NULL AND context_row.patient_id IS NULL))
                AND hospitalflow_communication.operational_event(e.event_type,e.request_id)
                AND hospitalflow_communication.delegated_audit(h,actor,'OPERATIONAL')));
    END IF;
    SELECT * INTO o FROM hospitalflow_workflow.outbox x WHERE x.hospital_id=h AND x.event_id=e.id;
    SELECT x.outcome INTO resolution FROM hospitalflow_communication.event_resolutions x WHERE x.hospital_id=h AND x.event_id=e.id;
    SELECT t.id INTO task_key FROM hospitalflow_workflow.tasks t WHERE t.hospital_id=h AND t.request_id=e.request_id AND
        (t.id=e.resource_id OR t.id=hospitalflow_communication.uuid_value(o.payload->>'taskId')
            OR EXISTS (SELECT 1 FROM hospitalflow_workflow.task_assignments a WHERE a.hospital_id=h AND a.task_id=t.id AND a.id=e.resource_id))
        ORDER BY t.id LIMIT 1;
    SELECT jsonb_agg(jsonb_build_object('jobId',j.id,'channel',j.channel,'status',j.status) ORDER BY j.channel) INTO worker_job_refs
    FROM hospitalflow_communication.delivery_jobs j WHERE j.hospital_id=h AND j.recipient_id=r.id AND j.membership_id=actor;
    SELECT jsonb_agg(jsonb_build_object('operation',x.operation,'key',x.key) ORDER BY x.created_at,x.operation,x.key) INTO retry_refs
        FROM (SELECT i.operation,i.key,i.created_at FROM hospitalflow_workflow.idempotency i WHERE i.hospital_id=h
            AND i.actor_auth_user_id=hospitalflow_iam.auth_subject() AND i.result_id=e.resource_id
            ORDER BY i.created_at DESC,i.operation,i.key LIMIT 20) x;
    PERFORM hospitalflow_communication.audit(h,e.request_id,e.id,'trace.accessed');
    RETURN jsonb_strip_nulls(jsonb_build_object('eventId',e.id,'outboxEventId',o.event_id,'kind',e.event_type,'version',o.schema_version,
        'notificationId',n.id,'recipientId',r.id,'requestId',e.request_id,'resourceId',e.resource_id,'taskId',task_key,'resolution',resolution,
        'jobs',worker_job_refs,'matchingOwnOperations',retry_refs,
        'databaseTransaction',CASE WHEN (e.details->>'transaction') COLLATE "C" ~ '^[0-9]{1,24}$' THEN e.details->>'transaction' END,
        'correlationId',hospitalflow_communication.uuid_value(o.payload->>'correlationId'),
        'causationId',hospitalflow_communication.uuid_value(o.payload->>'causationId'),
        'createdAt',hospitalflow_appointments.utc_text(e.created_at)));
END;
$$;

CREATE FUNCTION hospitalflow_communication.trace_inbox(h uuid,recipient_key uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_communication.recipients%ROWTYPE;
    event_key uuid;
BEGIN
    r := hospitalflow_communication.own_recipient(h,recipient_key,'notification.inbox.read',false);
    SELECT n.event_id INTO event_key FROM hospitalflow_communication.notifications n WHERE n.id=r.notification_id;
    RETURN hospitalflow_communication.read_trace(h,event_key);
END;
$$;

CREATE FUNCTION hospitalflow_communication.configure_retention(h uuid,scope_value hospitalflow_communication.retention_scope,
    days_value integer,enabled_value boolean,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_communication.member(h,'notification.retention.manage');
    previous integer;
    result uuid;
BEGIN
    PERFORM hospitalflow_communication.require_state(scope_value IS NOT NULL AND days_value BETWEEN 1 AND 36500 AND enabled_value IS NOT NULL,
        'Invalid retention policy.');
    result := hospitalflow_workflow.claim(h,'com_retention',retry_key,jsonb_build_array(scope_value,days_value,enabled_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_communication.lock_key('retention:'||h::text||':'||scope_value::text);
    SELECT COALESCE(max(p.revision),0) INTO previous FROM hospitalflow_communication.retention_policies p WHERE p.hospital_id=h AND p.scope=scope_value;
    PERFORM hospitalflow_communication.require_version(previous,expected);
    INSERT INTO hospitalflow_communication.retention_policies(hospital_id,scope,revision,minimum_days,enabled,configured_by_membership_id)
    VALUES(h,scope_value,previous+1,days_value,enabled_value,actor) RETURNING id INTO result;
    PERFORM hospitalflow_communication.audit(h,NULL,result,'retention.configured',jsonb_build_object('scope',scope_value));
    RETURN hospitalflow_workflow.retain_result(h,'com_retention',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_communication.apply_inbox_retention(h uuid,max_rows integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_communication.member(h,'notification.retention.manage');
    policy hospitalflow_communication.retention_policies%ROWTYPE;
    boundary timestamptz := clock_timestamp();
    affected integer;
    result uuid;
BEGIN
    PERFORM hospitalflow_communication.require_state(max_rows BETWEEN 1 AND 100,'Invalid retention batch.');
    result := hospitalflow_workflow.claim(h,'com_retention_apply',retry_key,jsonb_build_array(max_rows));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM pg_advisory_xact_lock_shared(hashtextextended('hospitalflow_communication:retention:'||h::text||':INBOX',0));
    SELECT * INTO policy FROM hospitalflow_communication.retention_policies x WHERE x.hospital_id=h AND x.scope='INBOX'
    ORDER BY x.revision DESC LIMIT 1;
    PERFORM hospitalflow_communication.require_state(policy.enabled,'No active inbox retention policy.');
    WITH eligible AS (
        SELECT r.id FROM hospitalflow_communication.recipients r WHERE r.hospital_id=h AND r.archived_at IS NULL
            AND r.read_at IS NOT NULL AND GREATEST(r.read_at,r.acknowledged_at)<=boundary-make_interval(secs=>policy.minimum_days::double precision*86400)
            AND (r.acknowledgment_due_at IS NULL OR r.acknowledged_at IS NOT NULL)
            AND NOT hospitalflow_communication.unresolved_delivery(r.id)
        ORDER BY r.created_at,r.id LIMIT max_rows FOR NO KEY UPDATE SKIP LOCKED
    )
    UPDATE hospitalflow_communication.recipients r SET archived_at=boundary FROM eligible e WHERE r.id=e.id;
    GET DIAGNOSTICS affected=ROW_COUNT;
    result := hospitalflow_communication.audit(h,NULL,policy.id,'retention.applied',
        jsonb_build_object('policyId',policy.id,'archivedCount',affected));
    RETURN hospitalflow_workflow.retain_result(h,'com_retention_apply',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_communication.protect_rows()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE mutable_columns text[];
    legal boolean;
BEGIN
    IF TG_OP='UPDATE' THEN
        CASE TG_TABLE_NAME
            WHEN 'policies' THEN
                mutable_columns := ARRAY['version'];
                legal := NEW.version=OLD.version+1;
            WHEN 'worker_hospitals' THEN
                mutable_columns := ARRAY['version','enabled'];
                legal := NEW.version=OLD.version+1;
            WHEN 'threads' THEN
                mutable_columns := ARRAY['version'];
                legal := NEW.version=OLD.version+1;
            WHEN 'channel_endpoints' THEN
                mutable_columns := ARRAY['verified_at','verification_reference','revoked_at'];
                legal := OLD.revoked_at IS NULL AND ((OLD.verified_at IS NULL AND NEW.verified_at IS NOT NULL AND NEW.revoked_at IS NULL)
                    OR (NEW.verified_at IS NOT DISTINCT FROM OLD.verified_at AND NEW.verification_reference IS NOT DISTINCT FROM OLD.verification_reference
                        AND NEW.revoked_at IS NOT NULL));
            WHEN 'recipients' THEN
                mutable_columns := ARRAY['read_at','acknowledged_at','archived_at'];
                legal := (OLD.read_at IS NULL OR NEW.read_at IS NOT DISTINCT FROM OLD.read_at)
                    AND (OLD.acknowledged_at IS NULL OR NEW.acknowledged_at IS NOT DISTINCT FROM OLD.acknowledged_at)
                    AND (OLD.archived_at IS NULL OR NEW.archived_at IS NOT DISTINCT FROM OLD.archived_at);
            WHEN 'thread_participants' THEN
                mutable_columns := ARRAY['removed_at','removed_by_membership_id'];
                legal := OLD.removed_at IS NULL AND NEW.removed_at IS NOT NULL;
            WHEN 'audit_grants' THEN
                mutable_columns := ARRAY['revoked_at','revoked_by_membership_id'];
                legal := OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL;
            WHEN 'delivery_jobs' THEN
                mutable_columns := ARRAY['status','available_at','attempt_count','lease_token','lease_until','last_error','version'];
                IF NEW.status='LEASED' AND NEW.lease_token IS DISTINCT FROM OLD.lease_token THEN
                    legal := OLD.status IN ('QUEUED','RETRY_WAIT','LEASED') AND NEW.attempt_count=OLD.attempt_count+1;
                ELSE
                    legal := NEW.attempt_count=OLD.attempt_count AND CASE OLD.status
                        WHEN 'QUEUED' THEN NEW.status='BLOCKED'
                        WHEN 'RETRY_WAIT' THEN NEW.status='BLOCKED'
                        WHEN 'LEASED' THEN NEW.status IN ('LEASED','RETRY_WAIT','ACCEPTED','FAILED','EXHAUSTED','UNKNOWN','BLOCKED')
                        WHEN 'ACCEPTED' THEN NEW.status='CONFIRMED'
                        WHEN 'UNKNOWN' THEN NEW.status='RETRY_WAIT'
                        ELSE false END;
                END IF;
                legal := legal AND NEW.version=OLD.version+1;
            ELSE legal := false;
        END CASE;
        IF legal AND (to_jsonb(OLD)-mutable_columns)=(to_jsonb(NEW)-mutable_columns) THEN RETURN NEW; END IF;
    END IF;
    RAISE EXCEPTION 'Communication history or state transition is protected.' USING ERRCODE='23514';
END;
$$;

CREATE FUNCTION hospitalflow_communication.protect_policy_channel()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_communication.require_state(EXISTS (SELECT 1 FROM hospitalflow_communication.policy_revisions v
        WHERE v.hospital_id=NEW.hospital_id AND v.id=NEW.revision_id AND v.recorded_xid=pg_current_xact_id()::text),
        'Channels can only be set in the publishing transaction.');
    RETURN NEW;
END;
$$;

CREATE TRIGGER policy_channel_publish_only BEFORE INSERT ON hospitalflow_communication.policy_channels
FOR EACH ROW EXECUTE FUNCTION hospitalflow_communication.protect_policy_channel();

DO $$
DECLARE relation_name text;
BEGIN
    FOR relation_name IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='hospitalflow_communication' AND c.relkind='r' ORDER BY c.relname
    LOOP
        EXECUTE format('ALTER TABLE hospitalflow_communication.%I ENABLE ROW LEVEL SECURITY',relation_name);
        EXECUTE format('CREATE POLICY no_direct_access ON hospitalflow_communication.%I AS RESTRICTIVE TO PUBLIC USING (false) WITH CHECK (false)',relation_name);
        EXECUTE format('CREATE TRIGGER protect_rows BEFORE UPDATE OR DELETE ON hospitalflow_communication.%I
            FOR EACH ROW EXECUTE FUNCTION hospitalflow_communication.protect_rows()',relation_name);
        EXECUTE format('CREATE TRIGGER protect_truncate BEFORE TRUNCATE ON hospitalflow_communication.%I
            FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_communication.protect_rows()',relation_name);
    END LOOP;
END;
$$;

REVOKE ALL ON SCHEMA hospitalflow_communication FROM PUBLIC, hospitalflow_runtime, hospitalflow_identity_sync, hospitalflow_notification_worker, anon, authenticated;
REVOKE ALL ON ALL TABLES IN SCHEMA hospitalflow_communication FROM PUBLIC, hospitalflow_runtime, hospitalflow_identity_sync, hospitalflow_notification_worker, anon, authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hospitalflow_communication FROM PUBLIC, hospitalflow_runtime, hospitalflow_identity_sync, hospitalflow_notification_worker, anon, authenticated;
GRANT USAGE ON SCHEMA hospitalflow_communication TO hospitalflow_runtime, hospitalflow_notification_worker;

REVOKE ALL ON TYPE hospitalflow_communication.recipient_kind,
    hospitalflow_communication.notice_category,
    hospitalflow_communication.notice_priority,
    hospitalflow_communication.notice_channel,
    hospitalflow_communication.template_copy,
    hospitalflow_communication.template_locale,
    hospitalflow_communication.resolution_status,
    hospitalflow_communication.job_status,
    hospitalflow_communication.evidence_kind,
    hospitalflow_communication.error_class,
    hospitalflow_communication.audit_scope,
    hospitalflow_communication.retention_scope,
    hospitalflow_communication.recipient_target FROM PUBLIC, hospitalflow_runtime, hospitalflow_identity_sync, hospitalflow_notification_worker, anon, authenticated;

GRANT USAGE ON TYPE hospitalflow_communication.notice_category,
    hospitalflow_communication.notice_priority,
    hospitalflow_communication.notice_channel,
    hospitalflow_communication.template_copy,
    hospitalflow_communication.template_locale,
    hospitalflow_communication.audit_scope,
    hospitalflow_communication.retention_scope TO hospitalflow_runtime;
GRANT EXECUTE ON FUNCTION hospitalflow_communication.read_event_contracts(uuid,integer),
    hospitalflow_communication.configure_worker(uuid,boolean,integer,uuid),
    hospitalflow_communication.configure_template(uuid,text,hospitalflow_communication.template_copy,hospitalflow_communication.template_locale,integer,uuid),
    hospitalflow_communication.configure_policy(uuid,uuid,uuid),
    hospitalflow_communication.publish_policy(uuid,uuid,uuid,boolean,hospitalflow_communication.notice_priority,boolean,integer,boolean,hospitalflow_communication.notice_channel[],integer,integer,integer,uuid),
    hospitalflow_communication.read_policy(uuid,uuid,integer),
    hospitalflow_communication.configure_preference(uuid,hospitalflow_communication.notice_category,hospitalflow_communication.notice_channel,boolean,integer,uuid),
    hospitalflow_communication.read_preferences(uuid),
    hospitalflow_communication.register_endpoint(uuid,hospitalflow_communication.notice_channel,uuid,uuid),
    hospitalflow_communication.revoke_endpoint(uuid,uuid,uuid),
    hospitalflow_communication.recover_unknown(uuid,uuid,uuid,integer,uuid),
    hospitalflow_communication.list_inbox(uuid,hospitalflow_communication.notice_category,hospitalflow_communication.notice_priority,boolean,timestamptz,uuid,integer),
    hospitalflow_communication.unread_count(uuid),
    hospitalflow_communication.read_notification(uuid,uuid),
    hospitalflow_communication.mark_read(uuid,uuid),
    hospitalflow_communication.acknowledge(uuid,uuid),
    hospitalflow_communication.archive_notice(uuid,uuid),
    hospitalflow_communication.create_thread(uuid,uuid,uuid),
    hospitalflow_communication.read_thread(uuid,uuid),
    hospitalflow_communication.add_participant(uuid,uuid,uuid,integer,uuid),
    hospitalflow_communication.remove_participant(uuid,uuid,uuid,integer,uuid),
    hospitalflow_communication.send_message(uuid,uuid,text,uuid),
    hospitalflow_communication.list_messages(uuid,uuid,timestamptz,uuid,integer),
    hospitalflow_communication.confirm_message_receipt(uuid,uuid,uuid),
    hospitalflow_communication.configure_audit_grant(uuid,uuid,hospitalflow_communication.audit_scope,boolean,uuid),
    hospitalflow_communication.read_audit(uuid,hospitalflow_communication.audit_scope,uuid,timestamptz,uuid,integer),
    hospitalflow_communication.read_trace(uuid,uuid),
    hospitalflow_communication.trace_inbox(uuid,uuid),
    hospitalflow_communication.configure_retention(uuid,hospitalflow_communication.retention_scope,integer,boolean,integer,uuid),
    hospitalflow_communication.apply_inbox_retention(uuid,integer,uuid) TO hospitalflow_runtime;

GRANT USAGE ON TYPE hospitalflow_communication.evidence_kind TO hospitalflow_notification_worker;
GRANT EXECUTE ON FUNCTION hospitalflow_communication.verify_endpoint(uuid,uuid,uuid,uuid),
    hospitalflow_communication.materialize_event(uuid,uuid),
    hospitalflow_communication.claim_jobs(uuid,uuid,integer,integer),
    hospitalflow_communication.begin_submission(uuid,uuid,uuid),
    hospitalflow_communication.renew_lease(uuid,uuid,uuid,integer),
    hospitalflow_communication.record_outcome(uuid,uuid,uuid,hospitalflow_communication.evidence_kind,uuid),
    hospitalflow_communication.confirm_provider_receipt(uuid,uuid,uuid,uuid),
    hospitalflow_communication.escalate_due(uuid,uuid) TO hospitalflow_notification_worker;

INSERT INTO hospitalflow_iam.permissions(code,description)
SELECT code,'P02.11 '||code FROM unnest(ARRAY['audit.clinical.read', 'audit.grant.manage', 'audit.history.read', 'audit.security.read', 'audit.trace.read', 'communication.message.acknowledge', 'communication.message.read', 'communication.message.send', 'communication.participant.manage', 'communication.thread.create', 'communication.thread.read', 'notification.acknowledge', 'notification.channel.manage', 'notification.delivery.retry', 'notification.inbox.read', 'notification.inbox.update', 'notification.policy.manage', 'notification.policy.read', 'notification.preference.manage', 'notification.retention.manage', 'notification.template.manage', 'notification.worker.manage']) x(code);

INSERT INTO hospitalflow_iam.role_permissions(role_id,permission_id)
SELECT DISTINCT r.id,p.id FROM hospitalflow_iam.roles r CROSS JOIN hospitalflow_iam.permissions p
WHERE r.scope='HOSPITAL' AND (
    (r.code IN ('HOSPITAL_ADMIN') AND p.code IN ('notification.policy.read', 'notification.policy.manage', 'notification.template.manage', 'notification.worker.manage', 'notification.delivery.retry', 'notification.retention.manage', 'audit.grant.manage', 'audit.history.read', 'audit.security.read', 'audit.trace.read')) OR
    (r.code IN ('PATIENT', 'DOCTOR', 'NURSE', 'HEAD_NURSE', 'CLEANER', 'CLEANING_SUPERVISOR', 'MAINTENANCE_STAFF', 'EMERGENCY_DOCTOR', 'EMERGENCY_NURSE') AND p.code IN ('notification.inbox.read', 'notification.inbox.update', 'notification.acknowledge', 'notification.preference.manage', 'notification.channel.manage', 'audit.trace.read')) OR
    (r.code IN ('DOCTOR', 'NURSE', 'HEAD_NURSE') AND p.code IN ('communication.thread.create', 'communication.thread.read', 'communication.message.send', 'communication.message.read', 'communication.message.acknowledge', 'audit.clinical.read')) OR
    (r.code IN ('DOCTOR') AND p.code IN ('communication.participant.manage'))
);

COMMIT;
