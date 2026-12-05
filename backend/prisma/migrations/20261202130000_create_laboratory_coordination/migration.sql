BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;
CREATE SCHEMA hospitalflow_laboratory;

ALTER TYPE hospitalflow_equipment.reservation_purpose ADD VALUE 'LABORATORY';

DO $$
DECLARE prior name;
BEGIN
    SELECT conname INTO STRICT prior FROM pg_constraint
    WHERE conrelid='hospitalflow_equipment.reservations'::regclass AND contype='c'
        AND pg_get_constraintdef(oid) LIKE '%MAINTENANCE%'
        AND pg_get_constraintdef(oid) LIKE '%request_id%';
    EXECUTE format('ALTER TABLE hospitalflow_equipment.reservations DROP CONSTRAINT %I',prior);
END;
$$;

-- The new enum label is only cast/used by runtime commands after this migration commits.
ALTER TABLE hospitalflow_equipment.reservations ADD CONSTRAINT equipment_reservation_request_context
    CHECK ((purpose::text IN ('TRANSPORT','MAINTENANCE','LABORATORY'))=(request_id IS NOT NULL));

CREATE TYPE hospitalflow_laboratory.value_kind AS ENUM ('NUMERIC','CODED','QUALITATIVE','TEXT');
CREATE TYPE hospitalflow_laboratory.specimen_state AS ENUM (
    'REGISTERED','COLLECTED','HANDED_OVER','IN_TRANSIT','RECEIVED','ACCEPTED','REJECTED'
);
CREATE TYPE hospitalflow_laboratory.custody_kind AS ENUM (
    'REGISTERED','COLLECTED','HANDED_OVER','IN_TRANSIT','RECEIVED','ACCEPTED','REJECTED','PROCESSED'
);
CREATE TYPE hospitalflow_laboratory.specimen_rejection AS ENUM (
    'IDENTITY_UNRESOLVED','TYPE_MISMATCH','DOCUMENTATION_MISSING','REVIEW_REQUIRED'
);
CREATE TYPE hospitalflow_laboratory.processing_state AS ENUM ('PREPARED','RUNNING','COMPLETED','INTERRUPTED','CANCELLED');
CREATE TYPE hospitalflow_laboratory.cancellation_reason AS ENUM ('ORDERING_REVIEW','SPECIMEN_UNAVAILABLE','DUPLICATE_REQUEST');
CREATE TYPE hospitalflow_laboratory.correction_reason AS ENUM ('VALUE_CORRECTION','DOCUMENTATION_CORRECTION','VERIFIER_REQUEST');
CREATE TYPE hospitalflow_laboratory.verification_rejection AS ENUM ('VALUE_REVIEW','EVIDENCE_REVIEW','DOCUMENTATION_REVIEW');

CREATE TABLE hospitalflow_laboratory.specimen_types (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    code varchar(24) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,23}$'),
    active boolean NOT NULL,
    version integer NOT NULL DEFAULT 1 CHECK (version>0),
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,code)
);

CREATE TABLE hospitalflow_laboratory.specimen_type_revisions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    type_id uuid NOT NULL,
    revision integer NOT NULL CHECK (revision>0),
    label varchar(120) NOT NULL CHECK (label<>'' AND label !~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]'),
    active boolean NOT NULL,
    published_by_staff_id uuid NOT NULL,
    published_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,type_id,revision),
    FOREIGN KEY (hospital_id,type_id) REFERENCES hospitalflow_laboratory.specimen_types(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,published_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_laboratory.tests (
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

CREATE TABLE hospitalflow_laboratory.test_revisions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    test_id uuid NOT NULL,
    specimen_type_revision_id uuid NOT NULL,
    verifier_specialization_id uuid NOT NULL,
    equipment_category hospitalflow_equipment.category_code,
    equipment_capability hospitalflow_equipment.capability_code,
    revision integer NOT NULL CHECK (revision>0),
    label varchar(120) NOT NULL CHECK (label<>'' AND label !~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]'),
    published_by_staff_id uuid NOT NULL,
    published_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,test_id,revision),
    UNIQUE (hospital_id,test_id,id,specimen_type_revision_id),
    FOREIGN KEY (hospital_id,test_id) REFERENCES hospitalflow_laboratory.tests(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,specimen_type_revision_id) REFERENCES hospitalflow_laboratory.specimen_type_revisions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,verifier_specialization_id) REFERENCES hospitalflow_care.professional_specializations(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,published_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((equipment_category IS NULL)=(equipment_capability IS NULL))
);

CREATE TABLE hospitalflow_laboratory.components (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    test_revision_id uuid NOT NULL,
    code varchar(32) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,31}$'),
    label varchar(120) NOT NULL CHECK (label<>'' AND label !~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]'),
    kind hospitalflow_laboratory.value_kind NOT NULL,
    required boolean NOT NULL,
    unit varchar(32) CHECK (unit<>''),
    choices jsonb,
    UNIQUE (hospital_id,test_revision_id,code),
    UNIQUE (hospital_id,test_revision_id,id,kind),
    FOREIGN KEY (hospital_id,test_revision_id) REFERENCES hospitalflow_laboratory.test_revisions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (kind='NUMERIC' OR unit IS NULL),
    CHECK ((kind IN ('CODED','QUALITATIVE'))=(choices IS NOT NULL)),
    CHECK (choices IS NULL OR jsonb_typeof(choices)='array')
);

CREATE TABLE hospitalflow_laboratory.orders (
    id uuid PRIMARY KEY,
    hospital_id uuid NOT NULL,
    patient_id uuid NOT NULL,
    encounter_id uuid NOT NULL,
    source_department_id uuid NOT NULL,
    department_id uuid NOT NULL,
    ordered_by_staff_id uuid NOT NULL,
    ordered_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    reviewed_by_staff_id uuid,
    reviewed_at timestamptz(3),
    version integer NOT NULL DEFAULT 0 CHECK (version>=0),
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,id,department_id),
    FOREIGN KEY (hospital_id,patient_id,encounter_id,id) REFERENCES hospitalflow_workflow.service_requests(hospital_id,patient_id,encounter_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,source_department_id) REFERENCES hospitalflow_org.departments(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,department_id) REFERENCES hospitalflow_org.departments(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,ordered_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,reviewed_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((reviewed_at IS NULL)=(reviewed_by_staff_id IS NULL)),
    CHECK (reviewed_at IS NULL OR reviewed_at>=ordered_at)
);
CREATE INDEX laboratory_orders_encounter_idx ON hospitalflow_laboratory.orders(hospital_id,encounter_id);
CREATE INDEX laboratory_orders_department_idx ON hospitalflow_laboratory.orders(hospital_id,department_id,ordered_at);

CREATE TABLE hospitalflow_laboratory.order_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    order_id uuid NOT NULL,
    department_id uuid NOT NULL,
    test_id uuid NOT NULL,
    test_revision_id uuid NOT NULL,
    specimen_type_revision_id uuid NOT NULL,
    task_id uuid NOT NULL UNIQUE,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    cancelled_by_staff_id uuid,
    cancelled_at timestamptz(3),
    cancellation_reason hospitalflow_laboratory.cancellation_reason,
    UNIQUE (hospital_id,order_id,test_id),
    UNIQUE (hospital_id,order_id,id,specimen_type_revision_id),
    UNIQUE (hospital_id,order_id,id,test_revision_id),
    FOREIGN KEY (hospital_id,order_id,department_id) REFERENCES hospitalflow_laboratory.orders(hospital_id,id,department_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,department_id,test_id) REFERENCES hospitalflow_laboratory.tests(hospital_id,department_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,test_id,test_revision_id,specimen_type_revision_id) REFERENCES hospitalflow_laboratory.test_revisions(hospital_id,test_id,id,specimen_type_revision_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,order_id,task_id) REFERENCES hospitalflow_workflow.tasks(hospital_id,request_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,cancelled_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((cancelled_at IS NULL)=(cancelled_by_staff_id IS NULL) AND (cancelled_at IS NULL)=(cancellation_reason IS NULL)),
    CHECK (cancelled_at IS NULL OR cancelled_at>=created_at)
);

CREATE TABLE hospitalflow_laboratory.specimens (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    order_id uuid NOT NULL,
    type_revision_id uuid NOT NULL,
    accession varchar(48) NOT NULL CHECK (accession COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_-]{0,47}$'),
    replaces_id uuid,
    state hospitalflow_laboratory.specimen_state NOT NULL DEFAULT 'REGISTERED',
    registered_by_staff_id uuid NOT NULL,
    registered_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,accession),
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,order_id,id,type_revision_id),
    UNIQUE (replaces_id),
    FOREIGN KEY (hospital_id,order_id) REFERENCES hospitalflow_laboratory.orders(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,type_revision_id) REFERENCES hospitalflow_laboratory.specimen_type_revisions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,order_id,replaces_id,type_revision_id) REFERENCES hospitalflow_laboratory.specimens(hospital_id,order_id,id,type_revision_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,registered_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (replaces_id IS NULL OR replaces_id<>id)
);

CREATE TABLE hospitalflow_laboratory.specimen_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    order_id uuid NOT NULL,
    item_id uuid NOT NULL,
    specimen_id uuid NOT NULL,
    type_revision_id uuid NOT NULL,
    linked_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ended_at timestamptz(3),
    UNIQUE (hospital_id,order_id,item_id,specimen_id),
    FOREIGN KEY (hospital_id,order_id,item_id,type_revision_id) REFERENCES hospitalflow_laboratory.order_items(hospital_id,order_id,id,specimen_type_revision_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,order_id,specimen_id,type_revision_id) REFERENCES hospitalflow_laboratory.specimens(hospital_id,order_id,id,type_revision_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (ended_at IS NULL OR ended_at>=linked_at)
);
CREATE UNIQUE INDEX laboratory_one_current_specimen ON hospitalflow_laboratory.specimen_items(hospital_id,item_id) WHERE ended_at IS NULL;

CREATE TABLE hospitalflow_laboratory.processing_runs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    order_id uuid NOT NULL,
    item_id uuid NOT NULL,
    specimen_id uuid NOT NULL,
    technician_staff_id uuid NOT NULL,
    asset_id uuid,
    reservation_id uuid UNIQUE,
    safety_generation integer CHECK (safety_generation>=0),
    equipment_category_version integer CHECK (equipment_category_version>=0),
    state hospitalflow_laboratory.processing_state NOT NULL DEFAULT 'PREPARED',
    prepared_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    started_at timestamptz(3),
    ended_at timestamptz(3),
    UNIQUE (hospital_id,order_id,item_id,id),
    UNIQUE (hospital_id,specimen_id,id),
    FOREIGN KEY (hospital_id,order_id,item_id,specimen_id) REFERENCES hospitalflow_laboratory.specimen_items(hospital_id,order_id,item_id,specimen_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,asset_id,order_id,reservation_id) REFERENCES hospitalflow_equipment.reservations(hospital_id,asset_id,request_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,technician_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (num_nonnulls(asset_id,reservation_id,safety_generation,equipment_category_version) IN (0,4)),
    CHECK ((state IN ('RUNNING','INTERRUPTED','COMPLETED'))=(started_at IS NOT NULL)),
    CHECK ((state IN ('CANCELLED','INTERRUPTED','COMPLETED'))=(ended_at IS NOT NULL)),
    CHECK (started_at IS NULL OR started_at>=prepared_at),
    CHECK (ended_at IS NULL OR ended_at>=GREATEST(prepared_at,started_at))
);
CREATE UNIQUE INDEX laboratory_one_effective_run ON hospitalflow_laboratory.processing_runs(hospital_id,item_id) WHERE state<>'CANCELLED';

CREATE TABLE hospitalflow_laboratory.custody_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    specimen_id uuid NOT NULL,
    processing_id uuid,
    kind hospitalflow_laboratory.custody_kind NOT NULL,
    actor_staff_id uuid NOT NULL,
    source_department_id uuid NOT NULL,
    destination_department_id uuid NOT NULL,
    rejection_reason hospitalflow_laboratory.specimen_rejection,
    occurred_at timestamptz(3) NOT NULL,
    recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (hospital_id,specimen_id) REFERENCES hospitalflow_laboratory.specimens(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,specimen_id,processing_id) REFERENCES hospitalflow_laboratory.processing_runs(hospital_id,specimen_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,actor_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,source_department_id) REFERENCES hospitalflow_org.departments(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,destination_department_id) REFERENCES hospitalflow_org.departments(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((kind='PROCESSED')=(processing_id IS NOT NULL)),
    CHECK ((kind='REJECTED')=(rejection_reason IS NOT NULL)),
    CHECK (isfinite(occurred_at) AND occurred_at<=recorded_at)
);
CREATE UNIQUE INDEX laboratory_custody_stage_once ON hospitalflow_laboratory.custody_events(hospital_id,specimen_id,kind) WHERE processing_id IS NULL;
CREATE UNIQUE INDEX laboratory_custody_process_once ON hospitalflow_laboratory.custody_events(processing_id) WHERE processing_id IS NOT NULL;
CREATE INDEX laboratory_custody_history_idx ON hospitalflow_laboratory.custody_events(hospital_id,specimen_id,occurred_at);


CREATE TABLE hospitalflow_laboratory.results (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    order_id uuid NOT NULL,
    item_id uuid NOT NULL UNIQUE,
    processing_id uuid NOT NULL UNIQUE,
    test_revision_id uuid NOT NULL,
    latest_number integer NOT NULL DEFAULT 0 CHECK (latest_number>=0),
    effective_number integer CHECK (effective_number>0),
    UNIQUE (hospital_id,id,test_revision_id),
    FOREIGN KEY (hospital_id,order_id,item_id,test_revision_id) REFERENCES hospitalflow_laboratory.order_items(hospital_id,order_id,id,test_revision_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,order_id,item_id,processing_id) REFERENCES hospitalflow_laboratory.processing_runs(hospital_id,order_id,item_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (effective_number IS NULL OR effective_number<=latest_number)
);

CREATE TABLE hospitalflow_laboratory.result_versions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    result_id uuid NOT NULL,
    test_revision_id uuid NOT NULL,
    number integer NOT NULL CHECK (number>0),
    replaces_number integer CHECK (replaces_number>0),
    correction_reason hospitalflow_laboratory.correction_reason,
    recorded_by_staff_id uuid NOT NULL,
    recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id,test_revision_id),
    UNIQUE (hospital_id,result_id,number),
    UNIQUE (hospital_id,result_id,number,id),
    UNIQUE (hospital_id,id),
    FOREIGN KEY (hospital_id,result_id,test_revision_id) REFERENCES hospitalflow_laboratory.results(hospital_id,id,test_revision_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,recorded_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((replaces_number IS NULL)=(correction_reason IS NULL)),
    CHECK (replaces_number IS NULL OR replaces_number<number)
);

CREATE TABLE hospitalflow_laboratory.result_values (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    version_id uuid NOT NULL,
    test_revision_id uuid NOT NULL,
    component_id uuid NOT NULL,
    kind hospitalflow_laboratory.value_kind NOT NULL,
    numeric_value decimal(38,18) CHECK (numeric_value NOT IN ('NaN','Infinity','-Infinity')),
    text_value varchar(240) CHECK (text_value<>'' AND text_value !~ '[[:cntrl:]]'),
    unit varchar(32),
    UNIQUE (hospital_id,version_id,component_id),
    FOREIGN KEY (hospital_id,version_id,test_revision_id) REFERENCES hospitalflow_laboratory.result_versions(hospital_id,id,test_revision_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,test_revision_id,component_id,kind) REFERENCES hospitalflow_laboratory.components(hospital_id,test_revision_id,id,kind) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((kind='NUMERIC' AND numeric_value IS NOT NULL AND text_value IS NULL)
        OR (kind<>'NUMERIC' AND numeric_value IS NULL AND text_value IS NOT NULL AND unit IS NULL))
);

CREATE TABLE hospitalflow_laboratory.result_submissions (
    version_id uuid PRIMARY KEY,
    hospital_id uuid NOT NULL,
    task_id uuid,
    workflow_verification_id uuid UNIQUE,
    submitted_by_staff_id uuid NOT NULL,
    submitted_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,version_id),
    FOREIGN KEY (hospital_id,version_id) REFERENCES hospitalflow_laboratory.result_versions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,task_id,workflow_verification_id) REFERENCES hospitalflow_workflow.task_verifications(hospital_id,task_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,submitted_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((task_id IS NULL)=(workflow_verification_id IS NULL))
);

CREATE TABLE hospitalflow_laboratory.result_verifications (
    version_id uuid PRIMARY KEY,
    hospital_id uuid NOT NULL,
    approved boolean NOT NULL,
    rejection_reason hospitalflow_laboratory.verification_rejection,
    verified_by_staff_id uuid NOT NULL,
    verified_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,version_id,approved),
    FOREIGN KEY (hospital_id,version_id) REFERENCES hospitalflow_laboratory.result_submissions(hospital_id,version_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,verified_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (approved=(rejection_reason IS NULL))
);

CREATE TABLE hospitalflow_laboratory.result_releases (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    result_id uuid NOT NULL,
    version_id uuid NOT NULL UNIQUE,
    number integer NOT NULL CHECK (number>0),
    approved boolean NOT NULL DEFAULT true CHECK (approved),
    important boolean NOT NULL,
    released_by_staff_id uuid NOT NULL,
    released_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,result_id,number),
    FOREIGN KEY (hospital_id,result_id,number,version_id) REFERENCES hospitalflow_laboratory.result_versions(hospital_id,result_id,number,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,version_id,approved) REFERENCES hospitalflow_laboratory.result_verifications(hospital_id,version_id,approved) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,released_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

ALTER TABLE hospitalflow_laboratory.result_versions ADD CONSTRAINT laboratory_correction_previous_release_fk
    FOREIGN KEY (hospital_id,result_id,replaces_number) REFERENCES hospitalflow_laboratory.result_releases(hospital_id,result_id,number)
    ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE hospitalflow_laboratory.results ADD CONSTRAINT laboratory_effective_release_fk
    FOREIGN KEY (hospital_id,id,effective_number) REFERENCES hospitalflow_laboratory.result_releases(hospital_id,result_id,number)
    ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE TABLE hospitalflow_laboratory.acknowledgments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    release_id uuid NOT NULL,
    acknowledged_by_staff_id uuid NOT NULL,
    acknowledged_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,release_id,acknowledged_by_staff_id),
    FOREIGN KEY (hospital_id,release_id) REFERENCES hospitalflow_laboratory.result_releases(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,acknowledged_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);


INSERT INTO hospitalflow_workflow.request_categories(code,name,context_kind,requires_verification)
VALUES ('LABORATORY_ORDER','Laboratory order','PATIENT',true);

ALTER TABLE hospitalflow_workflow.workflow_events DROP CONSTRAINT workflow_events_domain_source_check;
ALTER TABLE hospitalflow_workflow.workflow_events ADD CONSTRAINT workflow_events_domain_source_check
    CHECK ((request_id IS NULL)=(event_type LIKE 'appointment.%' OR event_type LIKE 'ambulance.%'
        OR event_type LIKE 'emergency.%' OR event_type LIKE 'cleaning.config.%' OR event_type LIKE 'transport.config.%'
        OR event_type LIKE 'equipment.%' OR event_type LIKE 'laboratory.catalog.%'));

CREATE FUNCTION hospitalflow_laboratory.managed_request(h uuid,request_key uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (SELECT 1 FROM hospitalflow_workflow.service_requests r
        JOIN hospitalflow_workflow.request_categories c ON c.id=r.category_id
        WHERE r.hospital_id=h AND r.id=request_key AND c.code='LABORATORY_ORDER');
$$;

CREATE FUNCTION hospitalflow_laboratory.lab_permission(h uuid,staff_key uuid,dept uuid,permission_code text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_coordination.has_staff_permission(h,staff_key,'LABORATORY_STAFF',permission_code)
        AND hospitalflow_appointments.in_department(h,staff_key,dept);
$$;

CREATE FUNCTION hospitalflow_laboratory.workflow_manager(r hospitalflow_workflow.service_requests,permission_code text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN permission_code='workflow.task.cancel' THEN
        hospitalflow_coordination.has_staff_permission(r.hospital_id,hospitalflow_care.current_staff(r.hospital_id),'DOCTOR','laboratory.order.cancel')
        AND hospitalflow_appointments.in_department(r.hospital_id,hospitalflow_care.current_staff(r.hospital_id),r.source_department_id)
        AND hospitalflow_care.can_care(r.hospital_id,r.encounter_id,'encounter.read.assigned')
        ELSE hospitalflow_laboratory.lab_permission(r.hospital_id,hospitalflow_care.current_staff(r.hospital_id),r.destination_department_id,
            CASE permission_code
                WHEN 'workflow.task.assign' THEN 'laboratory.processing.assign'
                WHEN 'workflow.task.reassign' THEN 'laboratory.processing.assign'
                WHEN 'workflow.task.dependency.manage' THEN 'laboratory.order.review'
                WHEN 'workflow.task.verify' THEN 'laboratory.result.verify'
                WHEN 'workflow.request.complete' THEN 'laboratory.order.complete'
                WHEN 'workflow.request.cancel' THEN 'laboratory.order.complete'
            END) END;
$$;

CREATE FUNCTION hospitalflow_laboratory.authorize(allowed boolean)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF allowed IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'Laboratory operation denied.' USING ERRCODE='42501';
    END IF;
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.require_state(allowed boolean,message text)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF allowed IS DISTINCT FROM true THEN
        RAISE EXCEPTION '%',message USING ERRCODE='23514';
    END IF;
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.require_version(actual integer,expected integer)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF actual IS NULL OR expected IS DISTINCT FROM actual THEN
        RAISE EXCEPTION 'Laboratory version conflict.' USING ERRCODE='40001';
    END IF;
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.event(
    h uuid,order_key uuid,resource uuid,kind text,facts jsonb DEFAULT '{}'::jsonb
) RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE event_key uuid;
BEGIN
    INSERT INTO hospitalflow_workflow.workflow_events(hospital_id,request_id,resource_id,actor_auth_user_id,event_type,details)
    VALUES (h,order_key,resource,hospitalflow_iam.auth_subject(),'laboratory.'||kind,
        facts||jsonb_build_object('transaction',pg_current_xact_id()::text)) RETURNING id INTO event_key;
    INSERT INTO hospitalflow_workflow.outbox(event_id,hospital_id,event_type,payload)
    VALUES (event_key,h,'laboratory.'||kind,jsonb_strip_nulls(jsonb_build_object('requestId',order_key,'resourceId',resource)));
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.lock_encounter(h uuid,patient_key uuid,encounter_key uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_laboratory.authorize(hospitalflow_care.current_staff(h) IS NOT NULL);
    PERFORM 1 FROM hospitalflow_care.encounters e
    JOIN hospitalflow_care.patients p ON p.hospital_id=e.hospital_id AND p.id=e.patient_id
    WHERE e.hospital_id=h AND e.id=encounter_key AND e.patient_id=patient_key AND e.status='ACTIVE' AND p.status='ACTIVE'
    FOR UPDATE OF e FOR SHARE OF p;
    PERFORM hospitalflow_laboratory.require_state(FOUND,'Laboratory work requires the matching active patient and encounter.');
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.lock_order(h uuid,order_key uuid)
RETURNS hospitalflow_laboratory.orders LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE o hospitalflow_laboratory.orders%ROWTYPE;
BEGIN
    SELECT * INTO o FROM hospitalflow_laboratory.orders WHERE hospital_id=h AND id=order_key;
    PERFORM hospitalflow_laboratory.authorize(o.id IS NOT NULL AND (
        hospitalflow_laboratory.care_can_read(o,'laboratory.order.read')
        OR hospitalflow_laboratory.lab_permission(h,hospitalflow_care.current_staff(h),o.department_id,'laboratory.order.read')
    ));
    PERFORM hospitalflow_laboratory.lock_encounter(h,o.patient_id,o.encounter_id);
    PERFORM hospitalflow_workflow.lock_request(h,o.id);
    SELECT * INTO STRICT o FROM hospitalflow_laboratory.orders WHERE hospital_id=h AND id=order_key FOR UPDATE;
    RETURN o;
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.require_open(o hospitalflow_laboratory.orders)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_laboratory.require_state(EXISTS (
        SELECT 1 FROM hospitalflow_workflow.service_requests r WHERE r.hospital_id=o.hospital_id AND r.id=o.id AND r.status='OPEN'
    ),'The laboratory order is terminal.');
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.get_item(h uuid,item_key uuid)
RETURNS hospitalflow_laboratory.order_items LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_laboratory.order_items%ROWTYPE;
BEGIN
    SELECT * INTO i FROM hospitalflow_laboratory.order_items WHERE hospital_id=h AND id=item_key;
    PERFORM hospitalflow_laboratory.authorize(i.id IS NOT NULL);
    RETURN i;
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.get_specimen(h uuid,specimen_key uuid)
RETURNS hospitalflow_laboratory.specimens LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE s hospitalflow_laboratory.specimens%ROWTYPE;
BEGIN
    SELECT * INTO s FROM hospitalflow_laboratory.specimens WHERE hospital_id=h AND id=specimen_key;
    PERFORM hospitalflow_laboratory.authorize(s.id IS NOT NULL);
    RETURN s;
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.task(i hospitalflow_laboratory.order_items)
RETURNS hospitalflow_workflow.tasks LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT t FROM hospitalflow_workflow.tasks t WHERE t.hospital_id=i.hospital_id AND t.request_id=i.order_id AND t.id=i.task_id;
$$;

CREATE FUNCTION hospitalflow_laboratory.touch(o hospitalflow_laboratory.orders)
RETURNS void LANGUAGE sql SET search_path = pg_catalog, pg_temp AS $$
    UPDATE hospitalflow_laboratory.orders SET version=version+1 WHERE hospital_id=o.hospital_id AND id=o.id;
$$;

CREATE FUNCTION hospitalflow_laboratory.care_actor(h uuid,encounter_key uuid,dept uuid,roles text[],p text)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_cleaning.staff_actor(h,dept,roles,p);
BEGIN
    PERFORM 1 FROM hospitalflow_care.care_team_assignments a
    WHERE a.hospital_id=h AND a.encounter_id=encounter_key AND a.staff_id=actor AND a.ended_at IS NULL FOR SHARE;
    PERFORM hospitalflow_laboratory.authorize(FOUND AND hospitalflow_care.can_care(h,encounter_key,'encounter.read.assigned'));
    RETURN actor;
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.lab_actor(o hospitalflow_laboratory.orders,permission_code text)
RETURNS uuid LANGUAGE sql SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_cleaning.staff_actor(o.hospital_id,o.department_id,ARRAY['LABORATORY_STAFF'],permission_code);
$$;

CREATE FUNCTION hospitalflow_laboratory.item_actor(
    o hospitalflow_laboratory.orders,i hospitalflow_laboratory.order_items,permission_code text,allow_finished boolean DEFAULT false
) RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_laboratory.lab_actor(o,permission_code);
BEGIN
    PERFORM hospitalflow_laboratory.authorize(EXISTS (
        SELECT 1 FROM hospitalflow_workflow.task_assignments a WHERE a.hospital_id=o.hospital_id AND a.task_id=i.task_id
            AND a.staff_id=actor AND ((a.status='ACCEPTED' AND a.ended_at IS NULL) OR (allow_finished AND a.status='FINISHED'))
    ));
    RETURN actor;
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.specialist(
    o hospitalflow_laboratory.orders,i hospitalflow_laboratory.order_items,permission_code text
) RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_laboratory.lab_actor(o,permission_code);
BEGIN
    PERFORM 1 FROM hospitalflow_laboratory.test_revisions r
    JOIN hospitalflow_care.professional_specializations s ON s.hospital_id=r.hospital_id AND s.id=r.verifier_specialization_id
    JOIN hospitalflow_care.staff_specializations a ON a.hospital_id=s.hospital_id AND a.specialization_id=s.id
    WHERE r.hospital_id=o.hospital_id AND r.id=i.test_revision_id AND s.active AND a.staff_id=actor AND a.ended_at IS NULL
    FOR SHARE OF s,a;
    PERFORM hospitalflow_laboratory.authorize(FOUND);
    RETURN actor;
END;
$$;


CREATE OR REPLACE FUNCTION hospitalflow_cleaning.require_generic_request(h uuid, request_key uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_cleaning.authorize(NOT hospitalflow_cleaning.managed_request(h,request_key)
        AND NOT hospitalflow_transport.managed_request(h,request_key)
        AND NOT hospitalflow_equipment.managed_request(h,request_key)
        AND NOT hospitalflow_laboratory.managed_request(h,request_key));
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
        ELSE hospitalflow_iam.has_hospital_permission(r.hospital_id,generic_permission) END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_workflow.ready_to_close(r hospitalflow_workflow.service_requests)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT (r.status = 'CANCELLED' OR EXISTS (
        SELECT 1 FROM hospitalflow_workflow.tasks t WHERE t.hospital_id = r.hospital_id AND t.request_id = r.id AND t.required
    )) AND NOT EXISTS (
        SELECT 1 FROM hospitalflow_workflow.tasks t WHERE t.hospital_id = r.hospital_id AND t.request_id = r.id AND
          (t.status NOT IN ('COMPLETED','CANCELLED') OR (r.status = 'COMPLETED' AND t.required AND t.status <> 'COMPLETED'
                AND NOT (t.status='CANCELLED' AND EXISTS (
                    SELECT 1 FROM hospitalflow_laboratory.order_items i WHERE i.hospital_id=r.hospital_id
                        AND i.order_id=r.id AND i.task_id=t.id AND i.cancelled_at IS NOT NULL
                )))
           OR EXISTS (SELECT 1 FROM hospitalflow_workflow.task_escalations x WHERE x.hospital_id = r.hospital_id AND x.task_id = t.id AND x.resolved_at IS NULL)
           OR EXISTS (SELECT 1 FROM hospitalflow_workflow.task_assignments a WHERE a.hospital_id = r.hospital_id AND a.task_id = t.id AND a.ended_at IS NULL)
           OR EXISTS (SELECT 1 FROM hospitalflow_workflow.task_verifications v WHERE v.hospital_id = r.hospital_id AND v.task_id = t.id AND v.status = 'PENDING'))
    );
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
            'attentionRequired',r.purpose::text IN ('TRANSPORT','LABORATORY') AND r.started_at IS NOT NULL)));
    IF r.purpose='TRANSPORT' AND r.started_at IS NOT NULL THEN
        PERFORM hospitalflow_equipment.event(a.hospital_id,NULL,r.id,'transport.attention_required',
            jsonb_build_object('assetId',a.id,'restrictionId',resource));
    ELSIF r.purpose::text='LABORATORY' AND r.started_at IS NOT NULL THEN
        PERFORM hospitalflow_equipment.event(a.hospital_id,NULL,r.id,'laboratory.attention_required',
            jsonb_build_object('assetId',a.id,'restrictionId',resource));
    END IF;
END;
$$;


CREATE FUNCTION hospitalflow_laboratory.configure_specimen_type(
    h uuid,code_value text,label_value text,enabled boolean,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE by_staff uuid := hospitalflow_cleaning.staff_actor(h,NULL,ARRAY['HOSPITAL_ADMIN'],'laboratory.catalog.manage');
    t hospitalflow_laboratory.specimen_types%ROWTYPE;
    revision_key uuid;
    replay uuid;
BEGIN
    SELECT * INTO t FROM hospitalflow_laboratory.specimen_types WHERE hospital_id=h AND code=code_value FOR UPDATE;
    replay := hospitalflow_workflow.claim(h,'lab_specimen_type',retry_key,jsonb_build_array(code_value,label_value,enabled,expected));
    IF replay IS NOT NULL THEN RETURN replay; END IF;
    PERFORM hospitalflow_laboratory.require_version(COALESCE(t.version,0),expected);
    IF t.id IS NULL THEN
        INSERT INTO hospitalflow_laboratory.specimen_types(hospital_id,code,active)
        VALUES(h,code_value,enabled) RETURNING * INTO t;
    ELSE
        UPDATE hospitalflow_laboratory.specimen_types SET active=enabled,version=version+1 WHERE id=t.id RETURNING * INTO t;
    END IF;
    INSERT INTO hospitalflow_laboratory.specimen_type_revisions(hospital_id,type_id,revision,label,active,published_by_staff_id)
    VALUES(h,t.id,t.version,label_value,enabled,by_staff) RETURNING id INTO revision_key;
    PERFORM hospitalflow_laboratory.event(h,NULL,revision_key,'catalog.specimen_type',jsonb_build_object('typeId',t.id,'revision',t.version));
    RETURN hospitalflow_workflow.retain_result(h,'lab_specimen_type',retry_key,revision_key);
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.configure_test(
    h uuid,department_key uuid,code_value text,enabled boolean,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE t hospitalflow_laboratory.tests%ROWTYPE;
    replay uuid;
BEGIN
    PERFORM hospitalflow_equipment.actor(h,department_key,ARRAY['HOSPITAL_ADMIN','DEPARTMENT_ADMIN'],'laboratory.catalog.manage');
    PERFORM hospitalflow_equipment.lock_department(h,department_key);
    SELECT * INTO t FROM hospitalflow_laboratory.tests WHERE hospital_id=h AND department_id=department_key AND code=code_value FOR UPDATE;
    replay := hospitalflow_workflow.claim(h,'lab_test_config',retry_key,jsonb_build_array(department_key,code_value,enabled,expected));
    IF replay IS NOT NULL THEN RETURN replay; END IF;
    PERFORM hospitalflow_laboratory.require_version(COALESCE(t.version,0),expected);
    IF t.id IS NULL THEN
        INSERT INTO hospitalflow_laboratory.tests(hospital_id,department_id,code,active)
        VALUES(h,department_key,code_value,enabled) RETURNING * INTO t;
    ELSE
        UPDATE hospitalflow_laboratory.tests SET active=enabled,version=version+1 WHERE id=t.id RETURNING * INTO t;
    END IF;
    PERFORM hospitalflow_laboratory.event(h,NULL,t.id,'catalog.test_config',jsonb_build_object('active',t.active,'version',t.version));
    RETURN hospitalflow_workflow.retain_result(h,'lab_test_config',retry_key,t.id);
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.publish_test_revision(
    h uuid,test_key uuid,label_value text,type_revision_key uuid,verifier_specialization uuid,
    category_value hospitalflow_equipment.category_code,capability_value hospitalflow_equipment.capability_code,
    definitions jsonb,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE t hospitalflow_laboratory.tests%ROWTYPE;
    by_staff uuid;
    revision_number integer;
    revision_key uuid;
    replay uuid;
    definition jsonb;
    kind_value hospitalflow_laboratory.value_kind;
    options jsonb;
BEGIN
    PERFORM hospitalflow_laboratory.authorize(hospitalflow_care.current_staff(h) IS NOT NULL);
    SELECT * INTO t FROM hospitalflow_laboratory.tests WHERE hospital_id=h AND id=test_key;
    PERFORM hospitalflow_laboratory.authorize(t.id IS NOT NULL);
    by_staff := hospitalflow_equipment.actor(h,t.department_id,ARRAY['HOSPITAL_ADMIN','DEPARTMENT_ADMIN'],'laboratory.catalog.manage');
    PERFORM hospitalflow_equipment.lock_department(h,t.department_id);
    SELECT * INTO STRICT t FROM hospitalflow_laboratory.tests WHERE hospital_id=h AND id=test_key FOR UPDATE;
    replay := hospitalflow_workflow.claim(h,'lab_test_publish',retry_key,jsonb_build_array(test_key,label_value,type_revision_key,
        verifier_specialization,category_value,capability_value,definitions,expected));
    IF replay IS NOT NULL THEN RETURN replay; END IF;
    PERFORM hospitalflow_laboratory.require_version(t.version,expected);
    PERFORM 1 FROM hospitalflow_laboratory.specimen_type_revisions v
    JOIN hospitalflow_laboratory.specimen_types s ON s.hospital_id=v.hospital_id AND s.id=v.type_id
    WHERE v.hospital_id=h AND v.id=type_revision_key AND v.active AND s.active AND s.version=v.revision FOR SHARE OF s;
    PERFORM hospitalflow_laboratory.require_state(FOUND,'The current active specimen type revision is required.');
    PERFORM 1 FROM hospitalflow_care.professional_specializations s WHERE s.hospital_id=h AND s.id=verifier_specialization AND s.active FOR SHARE;
    PERFORM hospitalflow_laboratory.require_state(FOUND,'An active local verification specialization is required.');
    PERFORM hospitalflow_laboratory.require_state((category_value IS NULL AND capability_value IS NULL) OR (
        capability_value=hospitalflow_equipment.default_capability(category_value) AND EXISTS (
            SELECT 1 FROM hospitalflow_equipment.categories c WHERE c.hospital_id=h AND c.code=category_value AND c.active
        )
    ),'Choose manual processing or an applicable local category and capability.');
    PERFORM hospitalflow_laboratory.require_state(jsonb_typeof(definitions)='array','Result definitions must be an array.');
    PERFORM hospitalflow_laboratory.require_state(jsonb_array_length(definitions) BETWEEN 1 AND 32 AND EXISTS (
        SELECT 1 FROM jsonb_array_elements(definitions) d(value) WHERE value->'required'='true'::jsonb
    ),'Specify between one and 32 components including a required component.');
    SELECT COALESCE(max(r.revision),0)+1 INTO revision_number FROM hospitalflow_laboratory.test_revisions r
    WHERE r.hospital_id=h AND r.test_id=test_key;
    INSERT INTO hospitalflow_laboratory.test_revisions(hospital_id,test_id,specimen_type_revision_id,verifier_specialization_id,
        equipment_category,equipment_capability,revision,label,published_by_staff_id)
    VALUES(h,test_key,type_revision_key,verifier_specialization,category_value,capability_value,revision_number,label_value,by_staff)
    RETURNING id INTO revision_key;
    FOR definition IN SELECT value FROM jsonb_array_elements(definitions) LOOP
        PERFORM hospitalflow_laboratory.require_state(jsonb_typeof(definition)='object'
            AND definition-ARRAY['code','label','kind','required','unit','choices']='{}'::jsonb
            AND jsonb_typeof(definition->'code')='string' AND jsonb_typeof(definition->'label')='string'
            AND jsonb_typeof(definition->'required')='boolean' AND definition->>'kind' IN ('NUMERIC','TEXT','CODED','QUALITATIVE'),
            'Invalid component definition.');
        kind_value := (definition->>'kind')::hospitalflow_laboratory.value_kind;
        options := definition->'choices';
        IF kind_value IN ('CODED','QUALITATIVE') THEN
            PERFORM hospitalflow_laboratory.require_state(jsonb_typeof(options)='array','A controlled result needs an explicit list of values.');
            PERFORM hospitalflow_laboratory.require_state(jsonb_array_length(options) BETWEEN 1 AND 32
                AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(options) x(value)
                    WHERE jsonb_typeof(value)<>'string' OR value#>>'{}' !~ '^[A-Z0-9][A-Z0-9_.-]{0,31}$')
                AND (SELECT count(DISTINCT value) FROM jsonb_array_elements(options) x(value))=jsonb_array_length(options),
                'Controlled values must be distinct identifiers.');
        ELSE
            PERFORM hospitalflow_laboratory.require_state(options IS NULL,'This component does not accept a list of choices.');
        END IF;
        PERFORM hospitalflow_laboratory.require_state(NOT (definition ? 'unit') OR (
            kind_value='NUMERIC' AND jsonb_typeof(definition->'unit')='string'
                AND definition->>'unit' ~ '^[!-~]{1,32}$'
        ),'Only a numeric component may specify a unit.');
        INSERT INTO hospitalflow_laboratory.components(hospital_id,test_revision_id,code,label,kind,required,unit,choices)
        VALUES(h,revision_key,definition->>'code',definition->>'label',kind_value,(definition->>'required')::boolean,definition->>'unit',options);
    END LOOP;
    UPDATE hospitalflow_laboratory.tests SET version=version+1 WHERE id=t.id;
    PERFORM hospitalflow_laboratory.event(h,NULL,revision_key,'catalog.test_published',jsonb_build_object('testId',t.id,'revision',revision_number));
    RETURN hospitalflow_workflow.retain_result(h,'lab_test_publish',retry_key,revision_key);
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.insert_item(o hospitalflow_laboratory.orders,test_key uuid)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE t hospitalflow_laboratory.tests%ROWTYPE;
    v hospitalflow_laboratory.test_revisions%ROWTYPE;
    task_key uuid;
    item_key uuid;
BEGIN
    SELECT * INTO t FROM hospitalflow_laboratory.tests WHERE hospital_id=o.hospital_id AND department_id=o.department_id
        AND id=test_key AND active FOR SHARE;
    SELECT r.* INTO v FROM hospitalflow_laboratory.test_revisions r
    WHERE r.hospital_id=o.hospital_id AND r.test_id=t.id ORDER BY r.revision DESC LIMIT 1;
    PERFORM hospitalflow_laboratory.require_state(v.id IS NOT NULL,'Only a published active test in the ordered laboratory is eligible.');
    PERFORM 1 FROM hospitalflow_laboratory.specimen_type_revisions r
    JOIN hospitalflow_laboratory.specimen_types s ON s.hospital_id=r.hospital_id AND s.id=r.type_id
    WHERE r.hospital_id=o.hospital_id AND r.id=v.specimen_type_revision_id AND s.active FOR SHARE OF s;
    PERFORM hospitalflow_laboratory.require_state(FOUND,'The test requires an active specimen type.');
    INSERT INTO hospitalflow_workflow.tasks(hospital_id,request_id,code,department_id,required,requires_verification)
    VALUES(o.hospital_id,o.id,'LAB_'||t.code,o.department_id,true,true) RETURNING id INTO task_key;
    INSERT INTO hospitalflow_laboratory.order_items(hospital_id,order_id,department_id,test_id,test_revision_id,specimen_type_revision_id,task_id)
    VALUES(o.hospital_id,o.id,o.department_id,t.id,v.id,v.specimen_type_revision_id,task_key) RETURNING id INTO item_key;
    PERFORM hospitalflow_laboratory.event(o.hospital_id,o.id,item_key,'order.item_added',jsonb_build_object('testRevisionId',v.id));
    RETURN item_key;
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.create_order(
    h uuid,patient_key uuid,encounter_key uuid,source_department uuid,laboratory_department uuid,test_keys uuid[],retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE o hospitalflow_laboratory.orders%ROWTYPE;
    by_staff uuid;
    order_key uuid;
    test_key uuid;
BEGIN
    PERFORM hospitalflow_laboratory.authorize(source_department IS NOT NULL
        AND hospitalflow_coordination.has_staff_permission(h,hospitalflow_care.current_staff(h),'DOCTOR','laboratory.order.create')
        AND hospitalflow_appointments.in_department(h,hospitalflow_care.current_staff(h),source_department)
        AND hospitalflow_care.can_care(h,encounter_key,'encounter.read.assigned'));
    PERFORM hospitalflow_laboratory.lock_encounter(h,patient_key,encounter_key);
    by_staff := hospitalflow_laboratory.care_actor(h,encounter_key,source_department,ARRAY['DOCTOR'],'laboratory.order.create');
    order_key := hospitalflow_workflow.claim(h,'lab_order_create',retry_key,
        jsonb_build_array(patient_key,encounter_key,source_department,laboratory_department,test_keys));
    IF order_key IS NOT NULL THEN RETURN order_key; END IF;
    PERFORM hospitalflow_equipment.lock_department(h,laboratory_department);
    PERFORM hospitalflow_laboratory.require_state(array_ndims(test_keys)=1 AND cardinality(test_keys) BETWEEN 1 AND 32
        AND (SELECT count(DISTINCT x) FROM unnest(test_keys) u(x))=cardinality(test_keys),'Provide between one and 32 distinct tests.');
    INSERT INTO hospitalflow_workflow.service_requests(hospital_id,category_id,originator_membership_id,patient_id,encounter_id,
        source_department_id,destination_department_id)
    SELECT h,id,hospitalflow_workflow.member(h),patient_key,encounter_key,source_department,laboratory_department
    FROM hospitalflow_workflow.request_categories WHERE code='LABORATORY_ORDER' RETURNING id INTO order_key;
    INSERT INTO hospitalflow_laboratory.orders(id,hospital_id,patient_id,encounter_id,source_department_id,department_id,ordered_by_staff_id)
    VALUES(order_key,h,patient_key,encounter_key,source_department,laboratory_department,by_staff) RETURNING * INTO o;
    PERFORM hospitalflow_laboratory.event(h,o.id,o.id,'order.created');
    FOR test_key IN SELECT x FROM unnest(test_keys) u(x) ORDER BY x LOOP
        PERFORM hospitalflow_laboratory.insert_item(o,test_key);
    END LOOP;
    RETURN hospitalflow_workflow.retain_result(h,'lab_order_create',retry_key,o.id);
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.add_order_item(h uuid,order_key uuid,test_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE o hospitalflow_laboratory.orders := hospitalflow_laboratory.lock_order(h,order_key);
    result uuid;
BEGIN
    PERFORM hospitalflow_laboratory.care_actor(h,o.encounter_id,o.source_department_id,ARRAY['DOCTOR'],'laboratory.order.create');
    result := hospitalflow_workflow.claim(h,'lab_order_item',retry_key,jsonb_build_array(order_key,test_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_laboratory.require_open(o);
    PERFORM hospitalflow_laboratory.require_version(o.version,expected);
    PERFORM hospitalflow_laboratory.require_state(o.reviewed_at IS NULL AND (
        SELECT count(*) FROM hospitalflow_laboratory.order_items i WHERE i.hospital_id=h AND i.order_id=o.id)<32,
        'The order must be awaiting review and have capacity for another item.');
    result := hospitalflow_laboratory.insert_item(o,test_key);
    PERFORM hospitalflow_laboratory.touch(o);
    RETURN hospitalflow_workflow.retain_result(h,'lab_order_item',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.review_order(h uuid,order_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE o hospitalflow_laboratory.orders := hospitalflow_laboratory.lock_order(h,order_key);
    by_staff uuid := hospitalflow_laboratory.lab_actor(o,'laboratory.order.review');
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'lab_order_review',retry_key,jsonb_build_array(order_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_laboratory.require_open(o);
    PERFORM hospitalflow_laboratory.require_version(o.version,expected);
    PERFORM hospitalflow_laboratory.require_state(o.reviewed_at IS NULL AND EXISTS (
        SELECT 1 FROM hospitalflow_laboratory.order_items i WHERE i.hospital_id=h AND i.order_id=o.id AND i.cancelled_at IS NULL
    ),'Only a pending order with an active item can be reviewed.');
    UPDATE hospitalflow_laboratory.orders SET reviewed_at=GREATEST(clock_timestamp(),ordered_at),
        reviewed_by_staff_id=by_staff,version=version+1 WHERE id=o.id;
    PERFORM hospitalflow_laboratory.event(h,o.id,o.id,'order.reviewed');
    RETURN hospitalflow_workflow.retain_result(h,'lab_order_review',retry_key,o.id);
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.add_dependency(
    h uuid,item_key uuid,predecessor_key uuid,rule hospitalflow_workflow.dependency_kind,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_laboratory.order_items := hospitalflow_laboratory.get_item(h,item_key);
    o hospitalflow_laboratory.orders := hospitalflow_laboratory.lock_order(h,i.order_id);
    prev hospitalflow_laboratory.order_items := hospitalflow_laboratory.get_item(h,predecessor_key);
    t hospitalflow_workflow.tasks := hospitalflow_laboratory.task(i);
    result uuid;
BEGIN
    PERFORM hospitalflow_laboratory.lab_actor(o,'laboratory.order.review');
    result := hospitalflow_workflow.claim(h,'lab_dependency',retry_key,jsonb_build_array(item_key,predecessor_key,rule,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_laboratory.require_open(o);
    PERFORM hospitalflow_laboratory.require_version(o.version,expected);
    PERFORM hospitalflow_laboratory.require_state(o.reviewed_at IS NULL AND prev.order_id=o.id
        AND t.status='PENDING' AND (hospitalflow_laboratory.task(prev)).status='PENDING',
        'Dependencies require pending items in the same unreviewed order.');
    result := hospitalflow_workflow.add_dependency_internal(h,t.id,prev.task_id,rule,t.version,gen_random_uuid());
    PERFORM hospitalflow_laboratory.touch(o);
    PERFORM hospitalflow_laboratory.event(h,o.id,result,'order.dependency_added');
    RETURN hospitalflow_workflow.retain_result(h,'lab_dependency',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.assign_processing(
    h uuid,item_key uuid,staff_key uuid,replace_active boolean,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_laboratory.order_items := hospitalflow_laboratory.get_item(h,item_key);
    o hospitalflow_laboratory.orders := hospitalflow_laboratory.lock_order(h,i.order_id);
    by_staff uuid := hospitalflow_laboratory.lab_actor(o,'laboratory.processing.assign');
    t hospitalflow_workflow.tasks := hospitalflow_laboratory.task(i);
    result uuid;
BEGIN
    PERFORM hospitalflow_laboratory.authorize(staff_key IS DISTINCT FROM by_staff);
    PERFORM hospitalflow_laboratory.require_state(
        hospitalflow_laboratory.lab_permission(h,staff_key,o.department_id,'laboratory.processing.execute'),
        'Assignment requires active laboratory staff in the ordered department.');
    PERFORM hospitalflow_emergency.lock_role(h,staff_key,ARRAY['LABORATORY_STAFF'],'laboratory.processing.execute');
    PERFORM hospitalflow_cleaning.lock_staff_department(h,staff_key,o.department_id);
    result := hospitalflow_workflow.claim(h,'lab_assign',retry_key,jsonb_build_array(item_key,staff_key,replace_active,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_laboratory.require_version(o.version,expected);
    PERFORM hospitalflow_laboratory.require_state(o.reviewed_at IS NOT NULL AND t.status IN ('PENDING','ASSIGNED','ACCEPTED')
        AND NOT EXISTS (SELECT 1 FROM hospitalflow_laboratory.processing_runs a WHERE a.hospital_id=h AND a.item_id=i.id AND a.state<>'CANCELLED'),
        'Assignment requires a reviewed item before preparation or processing.');
    result := hospitalflow_workflow.assign_task_internal(h,t.id,staff_key,replace_active,t.version,gen_random_uuid());
    PERFORM hospitalflow_laboratory.touch(o);
    PERFORM hospitalflow_laboratory.event(h,o.id,result,'processing.assigned');
    RETURN hospitalflow_workflow.retain_result(h,'lab_assign',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.respond_assignment(
    h uuid,item_key uuid,assignment_key uuid,accept_offer boolean,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_laboratory.order_items := hospitalflow_laboratory.get_item(h,item_key);
    o hospitalflow_laboratory.orders := hospitalflow_laboratory.lock_order(h,i.order_id);
    by_staff uuid := hospitalflow_laboratory.lab_actor(o,'laboratory.processing.accept');
    t hospitalflow_workflow.tasks := hospitalflow_laboratory.task(i);
    result uuid;
BEGIN
    PERFORM hospitalflow_laboratory.authorize(EXISTS (
        SELECT 1 FROM hospitalflow_workflow.task_assignments a WHERE a.hospital_id=h AND a.task_id=t.id
            AND a.id=assignment_key AND a.staff_id=by_staff AND a.status<>'REVOKED'
    ));
    result := hospitalflow_workflow.claim(h,'lab_assignment_response',retry_key,jsonb_build_array(item_key,assignment_key,accept_offer,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_laboratory.require_version(o.version,expected);
    result := hospitalflow_workflow.respond_assignment_internal(h,assignment_key,accept_offer,t.version,gen_random_uuid());
    PERFORM hospitalflow_laboratory.touch(o);
    PERFORM hospitalflow_laboratory.event(h,o.id,result,CASE WHEN accept_offer THEN 'processing.accepted' ELSE 'processing.declined' END);
    RETURN hospitalflow_workflow.retain_result(h,'lab_assignment_response',retry_key,result);
END;
$$;


CREATE FUNCTION hospitalflow_laboratory.custody(
    o hospitalflow_laboratory.orders,specimen_key uuid,actor uuid,kind_value hospitalflow_laboratory.custody_kind,
    happened timestamptz,reason hospitalflow_laboratory.specimen_rejection,run_key uuid
) RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE held_at timestamptz := clock_timestamp();
    event_key uuid;
BEGIN
    PERFORM hospitalflow_laboratory.require_state(isfinite(happened) AND happened<=held_at AND NOT EXISTS (
        SELECT 1 FROM hospitalflow_laboratory.custody_events c WHERE c.hospital_id=o.hospital_id AND c.specimen_id=specimen_key
            AND c.occurred_at>happened::timestamptz(3)
    ),'Custody time must be finite, chronological and at or before recording.');
    INSERT INTO hospitalflow_laboratory.custody_events(hospital_id,specimen_id,processing_id,kind,actor_staff_id,
        source_department_id,destination_department_id,rejection_reason,occurred_at,recorded_at)
    VALUES(o.hospital_id,specimen_key,run_key,kind_value,actor,o.source_department_id,o.department_id,reason,happened,held_at)
    RETURNING id INTO event_key;
    PERFORM hospitalflow_laboratory.event(o.hospital_id,o.id,specimen_key,'specimen.'||lower(kind_value::text),
        jsonb_strip_nulls(jsonb_build_object('custodyEventId',event_key,'reason',reason,'processingId',run_key)));
    RETURN event_key;
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.insert_specimen(
    o hospitalflow_laboratory.orders,type_revision_key uuid,accession_value text,prior_specimen uuid,items uuid[],actor uuid
) RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE s hospitalflow_laboratory.specimens%ROWTYPE;
BEGIN
    PERFORM hospitalflow_laboratory.require_state(o.reviewed_at IS NOT NULL AND array_ndims(items)=1
        AND cardinality(items) BETWEEN 1 AND 32 AND (
            SELECT count(*) FROM hospitalflow_laboratory.order_items i
            WHERE i.hospital_id=o.hospital_id AND i.order_id=o.id AND i.id=ANY(items)
                AND i.specimen_type_revision_id=type_revision_key AND i.cancelled_at IS NULL
                AND NOT EXISTS (SELECT 1 FROM hospitalflow_laboratory.specimen_items x
                    WHERE x.hospital_id=o.hospital_id AND x.item_id=i.id
                        AND (prior_specimen IS NULL OR x.ended_at IS NULL))
        )=cardinality(items),'Select unresolved items with the same specimen type in the reviewed order.');
    INSERT INTO hospitalflow_laboratory.specimens(hospital_id,order_id,type_revision_id,accession,replaces_id,registered_by_staff_id)
    VALUES(o.hospital_id,o.id,type_revision_key,accession_value,prior_specimen,actor) RETURNING * INTO s;
    INSERT INTO hospitalflow_laboratory.specimen_items(hospital_id,order_id,item_id,specimen_id,type_revision_id)
    SELECT o.hospital_id,o.id,item_key,s.id,type_revision_key FROM unnest(items) u(item_key);
    PERFORM hospitalflow_laboratory.custody(o,s.id,actor,'REGISTERED',clock_timestamp(),NULL,NULL);
    RETURN s.id;
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.register_specimen(
    h uuid,order_key uuid,patient_key uuid,encounter_key uuid,type_revision_key uuid,accession_value text,
    item_keys uuid[],expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE o hospitalflow_laboratory.orders := hospitalflow_laboratory.lock_order(h,order_key);
    by_staff uuid := hospitalflow_laboratory.care_actor(h,o.encounter_id,o.source_department_id,ARRAY['DOCTOR','NURSE','HEAD_NURSE'],
        'laboratory.specimen.register');
    result uuid;
BEGIN
    PERFORM hospitalflow_laboratory.require_state(patient_key=o.patient_id AND encounter_key=o.encounter_id,
        'Specimen identity must match the ordered patient and encounter.');
    result := hospitalflow_workflow.claim(h,'lab_specimen_register',retry_key,
        jsonb_build_array(order_key,patient_key,encounter_key,type_revision_key,accession_value,item_keys,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_laboratory.require_open(o);
    PERFORM hospitalflow_laboratory.require_version(o.version,expected);
    result := hospitalflow_laboratory.insert_specimen(o,type_revision_key,accession_value,NULL,item_keys,by_staff);
    PERFORM hospitalflow_laboratory.touch(o);
    RETURN hospitalflow_workflow.retain_result(h,'lab_specimen_register',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.replace_specimen(
    h uuid,rejected_specimen uuid,accession_value text,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE old_specimen hospitalflow_laboratory.specimens := hospitalflow_laboratory.get_specimen(h,rejected_specimen);
    o hospitalflow_laboratory.orders := hospitalflow_laboratory.lock_order(h,old_specimen.order_id);
    by_staff uuid := hospitalflow_laboratory.care_actor(h,o.encounter_id,o.source_department_id,ARRAY['DOCTOR','NURSE','HEAD_NURSE'],
        'laboratory.specimen.replace');
    result uuid;
    items uuid[];
BEGIN
    result := hospitalflow_workflow.claim(h,'lab_specimen_replace',retry_key,jsonb_build_array(rejected_specimen,accession_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_laboratory.require_open(o);
    PERFORM hospitalflow_laboratory.require_version(o.version,expected);
    old_specimen := hospitalflow_laboratory.get_specimen(h,rejected_specimen);
    PERFORM hospitalflow_laboratory.require_state(old_specimen.state='REJECTED' AND NOT EXISTS (
        SELECT 1 FROM hospitalflow_laboratory.specimens s WHERE s.hospital_id=h AND s.replaces_id=rejected_specimen
    ),'Only an unreplaced rejected specimen may be replaced.');
    SELECT array_agg(x.item_id ORDER BY x.item_id) INTO items FROM hospitalflow_laboratory.specimen_items x
    JOIN hospitalflow_laboratory.order_items i ON i.hospital_id=x.hospital_id AND i.id=x.item_id
    WHERE x.hospital_id=h AND x.specimen_id=rejected_specimen AND i.cancelled_at IS NULL;
    result := hospitalflow_laboratory.insert_specimen(o,old_specimen.type_revision_id,accession_value,old_specimen.id,items,by_staff);
    PERFORM hospitalflow_laboratory.touch(o);
    PERFORM hospitalflow_laboratory.event(h,o.id,result,'specimen.replacement_registered',jsonb_build_object('replacesId',old_specimen.id));
    RETURN hospitalflow_workflow.retain_result(h,'lab_specimen_replace',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.transition_specimen(
    h uuid,specimen_key uuid,stage hospitalflow_laboratory.custody_kind,accession_value text,happened timestamptz,
    reason hospitalflow_laboratory.specimen_rejection,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE s hospitalflow_laboratory.specimens := hospitalflow_laboratory.get_specimen(h,specimen_key);
    o hospitalflow_laboratory.orders := hospitalflow_laboratory.lock_order(h,s.order_id);
    by_staff uuid;
    result uuid;
    prior hospitalflow_laboratory.specimen_state;
BEGIN
    CASE stage
        WHEN 'COLLECTED' THEN
            by_staff := hospitalflow_laboratory.care_actor(h,o.encounter_id,o.source_department_id,ARRAY['DOCTOR','NURSE','HEAD_NURSE'],
                'laboratory.specimen.collect');
            prior := 'REGISTERED';
        WHEN 'HANDED_OVER' THEN
            by_staff := hospitalflow_laboratory.care_actor(h,o.encounter_id,o.source_department_id,ARRAY['DOCTOR','NURSE','HEAD_NURSE'],
                'laboratory.specimen.handover');
            prior := 'COLLECTED';
        WHEN 'IN_TRANSIT' THEN
            by_staff := hospitalflow_laboratory.care_actor(h,o.encounter_id,o.source_department_id,ARRAY['DOCTOR','NURSE','HEAD_NURSE'],
                'laboratory.specimen.handover');
            prior := 'HANDED_OVER';
        WHEN 'RECEIVED' THEN
            by_staff := hospitalflow_laboratory.lab_actor(o,'laboratory.specimen.receive');
            prior := 'IN_TRANSIT';
        WHEN 'ACCEPTED','REJECTED' THEN
            by_staff := hospitalflow_laboratory.lab_actor(o,'laboratory.specimen.evaluate');
            prior := 'RECEIVED';
        ELSE
            PERFORM hospitalflow_laboratory.authorize(false);
    END CASE;
    result := hospitalflow_workflow.claim(h,'lab_specimen_transition',retry_key,
        jsonb_build_array(specimen_key,stage,accession_value,happened,reason,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_laboratory.require_open(o);
    PERFORM hospitalflow_laboratory.require_version(o.version,expected);
    s := hospitalflow_laboratory.get_specimen(h,specimen_key);
    PERFORM hospitalflow_laboratory.require_state(s.state=prior
        AND (stage='REJECTED')=(reason IS NOT NULL)
        AND (stage<>'RECEIVED' OR accession_value=s.accession)
        AND (accession_value IS NULL OR accession_value=s.accession)
        AND EXISTS (SELECT 1 FROM hospitalflow_laboratory.specimen_items x
            WHERE x.hospital_id=h AND x.specimen_id=s.id AND x.ended_at IS NULL),
        'Specimen stage, accession, linked work or rejection reason is invalid.');
    result := hospitalflow_laboratory.custody(o,s.id,by_staff,stage,COALESCE(happened,clock_timestamp()),reason,NULL);
    UPDATE hospitalflow_laboratory.specimens SET state=stage::text::hospitalflow_laboratory.specimen_state WHERE id=s.id;
    IF stage='REJECTED' THEN
        UPDATE hospitalflow_laboratory.specimen_items SET ended_at=GREATEST(clock_timestamp(),linked_at)
        WHERE hospital_id=h AND specimen_id=s.id AND ended_at IS NULL;
    END IF;
    PERFORM hospitalflow_laboratory.touch(o);
    RETURN hospitalflow_workflow.retain_result(h,'lab_specimen_transition',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.cancel_item(
    h uuid,item_key uuid,reason hospitalflow_laboratory.cancellation_reason,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_laboratory.order_items := hospitalflow_laboratory.get_item(h,item_key);
    o hospitalflow_laboratory.orders := hospitalflow_laboratory.lock_order(h,i.order_id);
    by_staff uuid := hospitalflow_laboratory.care_actor(h,o.encounter_id,o.source_department_id,ARRAY['DOCTOR'],'laboratory.order.cancel');
    t hospitalflow_workflow.tasks := hospitalflow_laboratory.task(i);
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'lab_item_cancel',retry_key,jsonb_build_array(item_key,reason,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_laboratory.require_version(o.version,expected);
    PERFORM hospitalflow_laboratory.require_state(reason IS NOT NULL AND t.status IN ('PENDING','ASSIGNED','ACCEPTED')
        AND NOT EXISTS (SELECT 1 FROM hospitalflow_laboratory.processing_runs p WHERE p.hospital_id=h AND p.item_id=i.id AND p.state<>'CANCELLED')
        AND NOT EXISTS (SELECT 1 FROM hospitalflow_workflow.task_dependencies d JOIN hospitalflow_workflow.tasks x ON x.id=d.task_id
            WHERE d.hospital_id=h AND d.request_id=o.id AND d.predecessor_id=t.id AND x.status NOT IN ('CANCELLED','COMPLETED')),
        'Only unstarted work without unresolved dependents can be cancelled.');
    UPDATE hospitalflow_laboratory.order_items SET cancelled_by_staff_id=by_staff,cancellation_reason=reason,
        cancelled_at=GREATEST(clock_timestamp(),created_at) WHERE id=i.id;
    UPDATE hospitalflow_laboratory.specimen_items SET ended_at=GREATEST(clock_timestamp(),linked_at)
    WHERE hospital_id=h AND item_id=i.id AND ended_at IS NULL;
    PERFORM hospitalflow_workflow.advance_task_internal(h,t.id,'CANCEL',t.version,gen_random_uuid());
    PERFORM hospitalflow_laboratory.touch(o);
    PERFORM hospitalflow_laboratory.event(h,o.id,i.id,'order.item_cancelled',jsonb_build_object('reason',reason));
    RETURN hospitalflow_workflow.retain_result(h,'lab_item_cancel',retry_key,i.id);
END;
$$;


CREATE FUNCTION hospitalflow_laboratory.get_run(h uuid,run_key uuid)
RETURNS hospitalflow_laboratory.processing_runs LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE p hospitalflow_laboratory.processing_runs%ROWTYPE;
BEGIN
    SELECT * INTO p FROM hospitalflow_laboratory.processing_runs WHERE hospital_id=h AND id=run_key;
    PERFORM hospitalflow_laboratory.authorize(p.id IS NOT NULL);
    RETURN p;
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.equipment_version(
    o hospitalflow_laboratory.orders,i hospitalflow_laboratory.order_items,a hospitalflow_equipment.assets
) RETURNS integer LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE category_version integer;
BEGIN
    SELECT c.version INTO category_version
    FROM hospitalflow_equipment.categories c
    JOIN hospitalflow_laboratory.test_revisions r ON r.hospital_id=c.hospital_id AND r.id=i.test_revision_id
        AND r.equipment_category=c.code
    JOIN hospitalflow_equipment.asset_capabilities g ON g.hospital_id=c.hospital_id AND g.asset_id=a.id AND g.code=r.equipment_capability
    WHERE c.hospital_id=o.hospital_id AND c.id=a.category_id AND c.active AND a.steward_department_id=o.department_id
    FOR SHARE OF c;
    IF category_version IS NULL OR NOT hospitalflow_equipment.eligible(a) THEN RETURN NULL; END IF;
    RETURN category_version;
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.prepare_processing(
    h uuid,item_key uuid,specimen_key uuid,asset_key uuid,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_laboratory.order_items := hospitalflow_laboratory.get_item(h,item_key);
    o hospitalflow_laboratory.orders := hospitalflow_laboratory.lock_order(h,i.order_id);
    by_staff uuid := hospitalflow_laboratory.item_actor(o,i,'laboratory.processing.execute');
    t hospitalflow_workflow.tasks := hospitalflow_laboratory.task(i);
    a hospitalflow_equipment.assets%ROWTYPE;
    category_version integer;
    reservation_key uuid;
    result uuid;
BEGIN
    IF asset_key IS NOT NULL THEN
        PERFORM hospitalflow_laboratory.lab_actor(o,'laboratory.equipment.reserve');
    END IF;
    result := hospitalflow_workflow.claim(h,'lab_processing_prepare',retry_key,jsonb_build_array(item_key,specimen_key,asset_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_laboratory.require_open(o);
    PERFORM hospitalflow_laboratory.require_version(o.version,expected);
    PERFORM hospitalflow_laboratory.require_state(t.status='ACCEPTED' AND NOT hospitalflow_workflow.blocked(t.id,true)
        AND EXISTS (SELECT 1 FROM hospitalflow_laboratory.specimen_items x
            JOIN hospitalflow_laboratory.specimens s ON s.hospital_id=x.hospital_id AND s.id=x.specimen_id
            WHERE x.hospital_id=h AND x.order_id=o.id AND x.item_id=i.id AND x.specimen_id=specimen_key AND x.ended_at IS NULL
                AND s.state='ACCEPTED')
        AND EXISTS (SELECT 1 FROM hospitalflow_laboratory.test_revisions r WHERE r.hospital_id=h AND r.id=i.test_revision_id
            AND (r.equipment_category IS NULL)=(asset_key IS NULL)),
        'Preparation requires accepted work, an applicable accepted specimen and the configured processing mode.');
    PERFORM hospitalflow_laboratory.require_state(NOT EXISTS (
        SELECT 1 FROM hospitalflow_laboratory.processing_runs p WHERE p.hospital_id=h AND p.item_id=i.id AND p.state<>'CANCELLED'
    ),'The item already has effective processing.');
    IF asset_key IS NOT NULL THEN
        a := hospitalflow_equipment.lock_asset(h,asset_key);
        category_version := hospitalflow_laboratory.equipment_version(o,i,a);
        PERFORM hospitalflow_laboratory.require_state(category_version IS NOT NULL,
            'The laboratory asset must match the department, capability and current technical authorization.');
        reservation_key := hospitalflow_equipment.acquire(a,'LABORATORY',o.id,by_staff,gen_random_uuid(),clock_timestamp(),false);
    END IF;
    INSERT INTO hospitalflow_laboratory.processing_runs(hospital_id,order_id,item_id,specimen_id,technician_staff_id,
        asset_id,reservation_id,safety_generation,equipment_category_version)
    VALUES(h,o.id,i.id,specimen_key,by_staff,asset_key,reservation_key,a.safety_generation,category_version)
    RETURNING id INTO result;
    PERFORM hospitalflow_laboratory.touch(o);
    PERFORM hospitalflow_laboratory.event(h,o.id,result,'processing.prepared');
    IF reservation_key IS NOT NULL THEN
        PERFORM hospitalflow_laboratory.event(h,o.id,reservation_key,'equipment.reserved',jsonb_build_object('processingId',result));
    END IF;
    RETURN hospitalflow_workflow.retain_result(h,'lab_processing_prepare',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.execute_processing(
    h uuid,run_key uuid,operation text,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE p hospitalflow_laboratory.processing_runs := hospitalflow_laboratory.get_run(h,run_key);
    o hospitalflow_laboratory.orders := hospitalflow_laboratory.lock_order(h,p.order_id);
    i hospitalflow_laboratory.order_items := hospitalflow_laboratory.get_item(h,p.item_id);
    by_staff uuid := hospitalflow_laboratory.item_actor(o,i,'laboratory.processing.execute',true);
    t hospitalflow_workflow.tasks := hospitalflow_laboratory.task(i);
    a hospitalflow_equipment.assets%ROWTYPE;
    x hospitalflow_equipment.reservations%ROWTYPE;
    equipment_current boolean := true;
    result uuid;
    boundary timestamptz(3);
BEGIN
    PERFORM hospitalflow_laboratory.authorize(p.technician_staff_id=by_staff);
    result := hospitalflow_workflow.claim(h,'lab_processing_change',retry_key,jsonb_build_array(run_key,operation,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_laboratory.require_open(o);
    PERFORM hospitalflow_laboratory.require_version(o.version,expected);
    p := hospitalflow_laboratory.get_run(h,run_key);
    PERFORM hospitalflow_laboratory.require_state(
        (operation IN ('START','CANCEL') AND p.state='PREPARED' AND t.status='ACCEPTED')
        OR (operation IN ('COMPLETE','INTERRUPT') AND p.state='RUNNING' AND t.status='IN_PROGRESS'),
        'Processing does not allow this action.');
    IF p.asset_id IS NOT NULL THEN
        a := hospitalflow_equipment.lock_asset(h,p.asset_id);
        SELECT * INTO x FROM hospitalflow_equipment.reservations
        WHERE hospital_id=h AND asset_id=p.asset_id AND request_id=o.id AND id=p.reservation_id AND purpose='LABORATORY'
            AND reserved_by_staff_id=by_staff AND released_at IS NULL FOR UPDATE;
        PERFORM hospitalflow_laboratory.require_state(x.id IS NOT NULL AND (x.started_at IS NOT NULL)=(p.state='RUNNING'),
            'The active canonical reservation must match the processing phase.');
        equipment_current := COALESCE(hospitalflow_laboratory.equipment_version(o,i,a)=p.equipment_category_version
            AND a.safety_generation=p.safety_generation,false);
    END IF;
    boundary := GREATEST(clock_timestamp(),p.prepared_at,p.started_at,x.reserved_at,x.started_at);
    CASE operation
        WHEN 'START' THEN
            PERFORM hospitalflow_laboratory.require_state(equipment_current,'Technical authorization changed after preparation.');
            PERFORM hospitalflow_workflow.advance_task_internal(h,t.id,'START',t.version,gen_random_uuid());
            UPDATE hospitalflow_laboratory.processing_runs SET state='RUNNING',started_at=boundary WHERE id=p.id;
            IF x.id IS NOT NULL THEN
                UPDATE hospitalflow_equipment.reservations SET started_at=boundary WHERE id=x.id;
                UPDATE hospitalflow_equipment.assets SET version=version+1 WHERE id=a.id;
            END IF;
            PERFORM hospitalflow_laboratory.event(h,o.id,p.id,'processing.started');
        WHEN 'COMPLETE' THEN
            PERFORM hospitalflow_laboratory.require_state(equipment_current,
                'Interrupted technical authorization requires separate disposition. The reservation remains held.');
            UPDATE hospitalflow_laboratory.processing_runs SET state='COMPLETED',ended_at=boundary WHERE id=p.id;
            IF x.id IS NOT NULL THEN
                PERFORM hospitalflow_equipment.release_slot(a,x.id,by_staff,'COMPLETED',boundary);
                PERFORM hospitalflow_laboratory.event(h,o.id,x.id,'equipment.released',jsonb_build_object('processingId',p.id));
            END IF;
            PERFORM hospitalflow_laboratory.custody(o,p.specimen_id,by_staff,'PROCESSED',clock_timestamp(),NULL,p.id);
            PERFORM hospitalflow_laboratory.event(h,o.id,p.id,'processing.completed');
        WHEN 'CANCEL' THEN
            UPDATE hospitalflow_laboratory.processing_runs SET state='CANCELLED',ended_at=boundary WHERE id=p.id;
            IF x.id IS NOT NULL THEN
                PERFORM hospitalflow_equipment.release_slot(a,x.id,by_staff,'CANCELLED',boundary);
                PERFORM hospitalflow_laboratory.event(h,o.id,x.id,'equipment.released',jsonb_build_object('processingId',p.id));
            END IF;
            PERFORM hospitalflow_laboratory.event(h,o.id,p.id,'processing.preparation_cancelled');
        WHEN 'INTERRUPT' THEN
            PERFORM hospitalflow_laboratory.require_state(NOT equipment_current,'Interruption requires invalidated equipment authorization.');
            UPDATE hospitalflow_laboratory.processing_runs SET state='INTERRUPTED',ended_at=boundary WHERE id=p.id;
            PERFORM hospitalflow_laboratory.event(h,o.id,p.id,'processing.interrupted',
                jsonb_build_object('reservationId',x.id,'reason','TECHNICAL_AUTHORIZATION_CHANGED'));
    END CASE;
    PERFORM hospitalflow_laboratory.touch(o);
    RETURN hospitalflow_workflow.retain_result(h,'lab_processing_change',retry_key,p.id);
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.start_processing(h uuid,run_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_laboratory.execute_processing(h,run_key,'START',expected,retry_key);
$$;

CREATE FUNCTION hospitalflow_laboratory.finish_processing(h uuid,run_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_laboratory.execute_processing(h,run_key,'COMPLETE',expected,retry_key);
$$;

CREATE FUNCTION hospitalflow_laboratory.cancel_preparation(h uuid,run_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_laboratory.execute_processing(h,run_key,'CANCEL',expected,retry_key);
$$;

CREATE FUNCTION hospitalflow_laboratory.record_interruption(h uuid,run_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_laboratory.execute_processing(h,run_key,'INTERRUPT',expected,retry_key);
$$;


CREATE FUNCTION hospitalflow_laboratory.write_values(v hospitalflow_laboratory.result_versions,values_input jsonb)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE entry record;
    c hospitalflow_laboratory.components%ROWTYPE;
    submitted text;
    submitted_unit text;
BEGIN
    PERFORM hospitalflow_laboratory.require_state(jsonb_typeof(values_input)='object','Result values must be a keyed object.');
    PERFORM hospitalflow_laboratory.require_state((SELECT count(*) FROM jsonb_object_keys(values_input))<=32,
        'Too many result components.');
    FOR entry IN SELECT key,payload FROM jsonb_each(values_input) x(key,payload) LOOP
        SELECT * INTO c FROM hospitalflow_laboratory.components
        WHERE hospital_id=v.hospital_id AND test_revision_id=v.test_revision_id AND code=entry.key;
        PERFORM hospitalflow_laboratory.require_state(c.id IS NOT NULL AND jsonb_typeof(entry.payload)='object'
            AND entry.payload-ARRAY['value','unit']='{}'::jsonb AND jsonb_typeof(entry.payload->'value')='string'
            AND (NOT (entry.payload ? 'unit') OR jsonb_typeof(entry.payload->'unit')='string'),
            'Unknown result component or invalid value shape.');
        submitted := entry.payload->>'value';
        submitted_unit := entry.payload->>'unit';
        PERFORM hospitalflow_laboratory.require_state(submitted_unit IS NOT DISTINCT FROM c.unit,
            'The unit must match the applicable component definition.');
        CASE c.kind
            WHEN 'NUMERIC' THEN
                PERFORM hospitalflow_laboratory.require_state(submitted COLLATE "C" ~ '^[+-]?[0-9]{1,20}(\.[0-9]{1,18})?$',
                    'Numeric measurements must be finite exact decimals within the stored precision and scale.');
            WHEN 'CODED','QUALITATIVE' THEN
                PERFORM hospitalflow_laboratory.require_state(c.choices ? submitted,'The value is outside the configured set.');
            WHEN 'TEXT' THEN
                PERFORM hospitalflow_laboratory.require_state(char_length(submitted) BETWEEN 1 AND 240
                    AND btrim(submitted)<>'' AND submitted !~ '[[:cntrl:]]','Text must be bounded and free of control characters.');
        END CASE;
        INSERT INTO hospitalflow_laboratory.result_values(hospital_id,version_id,test_revision_id,component_id,kind,numeric_value,text_value,unit)
        VALUES(v.hospital_id,v.id,v.test_revision_id,c.id,c.kind,CASE WHEN c.kind='NUMERIC' THEN submitted::decimal(38,18) END,
            CASE WHEN c.kind<>'NUMERIC' THEN submitted END,submitted_unit);
    END LOOP;
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.require_values(v hospitalflow_laboratory.result_versions)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_laboratory.require_state(NOT EXISTS (
        SELECT 1 FROM hospitalflow_laboratory.components c
        WHERE c.hospital_id=v.hospital_id AND c.test_revision_id=v.test_revision_id AND c.required
            AND NOT EXISTS (SELECT 1 FROM hospitalflow_laboratory.result_values x
                WHERE x.hospital_id=v.hospital_id AND x.version_id=v.id AND x.component_id=c.id)
    ),'Every required component must have an explicit valid value.');
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.write_result_version(
    h uuid,item_key uuid,prior_release uuid,reason hospitalflow_laboratory.correction_reason,values_input jsonb,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_laboratory.order_items := hospitalflow_laboratory.get_item(h,item_key);
    o hospitalflow_laboratory.orders := hospitalflow_laboratory.lock_order(h,i.order_id);
    by_staff uuid := hospitalflow_laboratory.item_actor(o,i,
        CASE WHEN prior_release IS NULL THEN 'laboratory.result.record' ELSE 'laboratory.result.correct' END,prior_release IS NOT NULL);
    t hospitalflow_workflow.tasks := hospitalflow_laboratory.task(i);
    p hospitalflow_laboratory.processing_runs%ROWTYPE;
    r hospitalflow_laboratory.results%ROWTYPE;
    v hospitalflow_laboratory.result_versions%ROWTYPE;
    e hospitalflow_laboratory.result_releases%ROWTYPE;
    replay uuid;
BEGIN
    replay := hospitalflow_workflow.claim(h,'lab_result_record',retry_key,jsonb_build_array(item_key,prior_release,reason,values_input,expected));
    IF replay IS NOT NULL THEN RETURN replay; END IF;
    PERFORM hospitalflow_laboratory.require_version(o.version,expected);
    SELECT * INTO p FROM hospitalflow_laboratory.processing_runs
    WHERE hospital_id=h AND item_id=i.id AND state='COMPLETED' AND technician_staff_id=by_staff;
    PERFORM hospitalflow_laboratory.require_state(p.id IS NOT NULL,'A result requires completed processing by the authorized recorder.');
    SELECT * INTO r FROM hospitalflow_laboratory.results WHERE hospital_id=h AND item_id=i.id FOR UPDATE;
    IF prior_release IS NULL THEN
        PERFORM hospitalflow_laboratory.require_open(o);
        PERFORM hospitalflow_laboratory.require_state(r.effective_number IS NULL AND t.status='IN_PROGRESS' AND reason IS NULL,
            'Released results require an explicitly linked correction.');
    ELSE
        SELECT * INTO e FROM hospitalflow_laboratory.result_releases
        WHERE hospital_id=h AND result_id=r.id AND number=r.effective_number AND id=prior_release;
        PERFORM hospitalflow_laboratory.require_state(e.id IS NOT NULL AND t.status='COMPLETED' AND reason IS NOT NULL,
            'A correction must reference the effective release and an explicit reason.');
    END IF;
    PERFORM hospitalflow_laboratory.require_state(NOT EXISTS (
        SELECT 1 FROM hospitalflow_laboratory.result_versions x
        JOIN hospitalflow_laboratory.result_submissions s ON s.hospital_id=x.hospital_id AND s.version_id=x.id
        LEFT JOIN hospitalflow_laboratory.result_verifications y ON y.hospital_id=x.hospital_id AND y.version_id=x.id
        WHERE x.hospital_id=h AND x.result_id=r.id AND x.number=r.latest_number
            AND x.number IS DISTINCT FROM r.effective_number AND y.approved IS DISTINCT FROM false
    ),'The current submission must be decided before another version is recorded.');
    IF r.id IS NULL THEN
        INSERT INTO hospitalflow_laboratory.results(hospital_id,order_id,item_id,processing_id,test_revision_id)
        VALUES(h,o.id,i.id,p.id,i.test_revision_id) RETURNING * INTO r;
    END IF;
    INSERT INTO hospitalflow_laboratory.result_versions(hospital_id,result_id,test_revision_id,number,replaces_number,correction_reason,recorded_by_staff_id)
    VALUES(h,r.id,i.test_revision_id,r.latest_number+1,e.number,reason,by_staff) RETURNING * INTO v;
    PERFORM hospitalflow_laboratory.write_values(v,values_input);
    UPDATE hospitalflow_laboratory.results SET latest_number=v.number WHERE id=r.id;
    IF prior_release IS NOT NULL THEN
        -- Publish a new row version of the encounter so a stale concurrent closing snapshot retries.
        UPDATE hospitalflow_care.encounters SET updated_at=GREATEST(updated_at,statement_timestamp())
        WHERE hospital_id=h AND id=o.encounter_id;
    END IF;
    PERFORM hospitalflow_laboratory.touch(o);
    PERFORM hospitalflow_laboratory.event(h,o.id,v.id,CASE WHEN prior_release IS NULL THEN 'result.recorded' ELSE 'result.correction_recorded' END,
        jsonb_strip_nulls(jsonb_build_object('number',v.number,'priorReleaseId',e.id,'reason',reason)));
    RETURN hospitalflow_workflow.retain_result(h,'lab_result_record',retry_key,v.id);
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.record_result(h uuid,item_key uuid,values_input jsonb,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_laboratory.write_result_version(h,item_key,NULL,NULL,values_input,expected,retry_key);
$$;

CREATE FUNCTION hospitalflow_laboratory.correct_result(
    h uuid,item_key uuid,prior_release uuid,reason hospitalflow_laboratory.correction_reason,values_input jsonb,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_laboratory.require_state(prior_release IS NOT NULL AND reason IS NOT NULL,'Provide the prior release and correction reason.');
    RETURN hospitalflow_laboratory.write_result_version(h,item_key,prior_release,reason,values_input,expected,retry_key);
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.get_version(h uuid,version_key uuid)
RETURNS hospitalflow_laboratory.result_versions LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE v hospitalflow_laboratory.result_versions%ROWTYPE;
BEGIN
    SELECT * INTO v FROM hospitalflow_laboratory.result_versions WHERE hospital_id=h AND id=version_key;
    PERFORM hospitalflow_laboratory.authorize(v.id IS NOT NULL);
    RETURN v;
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.result_item(v hospitalflow_laboratory.result_versions)
RETURNS hospitalflow_laboratory.order_items LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT i FROM hospitalflow_laboratory.results r JOIN hospitalflow_laboratory.order_items i
        ON i.hospital_id=r.hospital_id AND i.id=r.item_id
    WHERE r.hospital_id=v.hospital_id AND r.id=v.result_id;
$$;

CREATE FUNCTION hospitalflow_laboratory.latest_result(v hospitalflow_laboratory.result_versions)
RETURNS hospitalflow_laboratory.results LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_laboratory.results%ROWTYPE;
BEGIN
    SELECT * INTO STRICT r FROM hospitalflow_laboratory.results WHERE hospital_id=v.hospital_id AND id=v.result_id FOR UPDATE;
    PERFORM hospitalflow_laboratory.require_state(r.latest_number=v.number AND r.effective_number IS NOT DISTINCT FROM v.replaces_number,
        'Only the latest unreleased version in this correction chain is eligible.');
    RETURN r;
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.submit_result(h uuid,version_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v hospitalflow_laboratory.result_versions := hospitalflow_laboratory.get_version(h,version_key);
    i hospitalflow_laboratory.order_items := hospitalflow_laboratory.result_item(v);
    o hospitalflow_laboratory.orders := hospitalflow_laboratory.lock_order(h,i.order_id);
    by_staff uuid := hospitalflow_laboratory.item_actor(o,i,'laboratory.result.record',v.replaces_number IS NOT NULL);
    t hospitalflow_workflow.tasks := hospitalflow_laboratory.task(i);
    native_verification uuid;
    result uuid;
BEGIN
    PERFORM hospitalflow_laboratory.authorize(by_staff=v.recorded_by_staff_id);
    result := hospitalflow_workflow.claim(h,'lab_result_submit',retry_key,jsonb_build_array(version_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_laboratory.require_version(o.version,expected);
    PERFORM hospitalflow_laboratory.latest_result(v);
    PERFORM hospitalflow_laboratory.require_values(v);
    IF v.replaces_number IS NULL THEN
        PERFORM hospitalflow_workflow.advance_task_internal(h,t.id,'SUBMIT',t.version,gen_random_uuid());
        SELECT id INTO STRICT native_verification FROM hospitalflow_workflow.task_verifications
        WHERE hospital_id=h AND task_id=t.id AND status='PENDING';
    END IF;
    INSERT INTO hospitalflow_laboratory.result_submissions(version_id,hospital_id,task_id,workflow_verification_id,submitted_by_staff_id)
    VALUES(v.id,h,CASE WHEN native_verification IS NOT NULL THEN t.id END,native_verification,by_staff);
    PERFORM hospitalflow_laboratory.touch(o);
    PERFORM hospitalflow_laboratory.event(h,o.id,v.id,'result.submitted');
    RETURN hospitalflow_workflow.retain_result(h,'lab_result_submit',retry_key,v.id);
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.verify_result(
    h uuid,version_key uuid,approve boolean,reason hospitalflow_laboratory.verification_rejection,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v hospitalflow_laboratory.result_versions := hospitalflow_laboratory.get_version(h,version_key);
    i hospitalflow_laboratory.order_items := hospitalflow_laboratory.result_item(v);
    o hospitalflow_laboratory.orders := hospitalflow_laboratory.lock_order(h,i.order_id);
    by_staff uuid := hospitalflow_laboratory.specialist(o,i,'laboratory.result.verify');
    t hospitalflow_workflow.tasks := hospitalflow_laboratory.task(i);
    s hospitalflow_laboratory.result_submissions%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_laboratory.authorize(by_staff<>v.recorded_by_staff_id);
    result := hospitalflow_workflow.claim(h,'lab_result_verify',retry_key,jsonb_build_array(version_key,approve,reason,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_laboratory.require_version(o.version,expected);
    PERFORM hospitalflow_laboratory.latest_result(v);
    SELECT * INTO s FROM hospitalflow_laboratory.result_submissions WHERE hospital_id=h AND version_id=v.id;
    PERFORM hospitalflow_laboratory.require_state(s.version_id IS NOT NULL AND approve=(reason IS NULL)
        AND NOT EXISTS (SELECT 1 FROM hospitalflow_laboratory.result_verifications x WHERE x.hospital_id=h AND x.version_id=v.id),
        'The submission requires one explicit verification decision.');
    PERFORM hospitalflow_laboratory.require_values(v);
    IF s.workflow_verification_id IS NOT NULL THEN
        result := hospitalflow_workflow.verify_task_internal(h,t.id,approve,t.version,gen_random_uuid());
        PERFORM hospitalflow_laboratory.require_state(result=s.workflow_verification_id,'Workflow verification did not match the result version.');
    END IF;
    INSERT INTO hospitalflow_laboratory.result_verifications(version_id,hospital_id,approved,rejection_reason,verified_by_staff_id)
    VALUES(v.id,h,approve,reason,by_staff);
    PERFORM hospitalflow_laboratory.touch(o);
    PERFORM hospitalflow_laboratory.event(h,o.id,v.id,CASE WHEN approve THEN 'result.verified' ELSE 'result.rejected' END,
        jsonb_strip_nulls(jsonb_build_object('reason',reason)));
    RETURN hospitalflow_workflow.retain_result(h,'lab_result_verify',retry_key,v.id);
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.release_result(
    h uuid,version_key uuid,important_value boolean,expected integer,retry_key uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v hospitalflow_laboratory.result_versions := hospitalflow_laboratory.get_version(h,version_key);
    i hospitalflow_laboratory.order_items := hospitalflow_laboratory.result_item(v);
    o hospitalflow_laboratory.orders := hospitalflow_laboratory.lock_order(h,i.order_id);
    by_staff uuid := hospitalflow_laboratory.specialist(o,i,'laboratory.result.release');
    t hospitalflow_workflow.tasks := hospitalflow_laboratory.task(i);
    r hospitalflow_laboratory.results%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_laboratory.authorize(by_staff<>v.recorded_by_staff_id);
    result := hospitalflow_workflow.claim(h,'lab_result_release',retry_key,jsonb_build_array(version_key,important_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_laboratory.require_version(o.version,expected);
    r := hospitalflow_laboratory.latest_result(v);
    PERFORM hospitalflow_laboratory.require_state(important_value IS NOT NULL AND EXISTS (
        SELECT 1 FROM hospitalflow_laboratory.result_verifications s WHERE s.hospital_id=h AND s.version_id=v.id AND s.approved
    ),'Release requires positive verification of the exact version and an explicit importance designation.');
    INSERT INTO hospitalflow_laboratory.result_releases(hospital_id,result_id,version_id,number,important,released_by_staff_id)
    VALUES(h,r.id,v.id,v.number,important_value,by_staff) RETURNING id INTO result;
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
        jsonb_strip_nulls(jsonb_build_object('versionId',v.id,'number',v.number,'supersedesNumber',v.replaces_number)));
    IF important_value THEN
        PERFORM hospitalflow_laboratory.event(h,o.id,result,'result.important_notice',jsonb_build_object('versionId',v.id));
    END IF;
    RETURN hospitalflow_workflow.retain_result(h,'lab_result_release',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.acknowledge_result(h uuid,release_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE e hospitalflow_laboratory.result_releases%ROWTYPE;
    r hospitalflow_laboratory.results%ROWTYPE;
    o hospitalflow_laboratory.orders%ROWTYPE;
    by_staff uuid;
    result uuid;
BEGIN
    SELECT * INTO e FROM hospitalflow_laboratory.result_releases WHERE hospital_id=h AND id=release_key;
    SELECT * INTO r FROM hospitalflow_laboratory.results WHERE hospital_id=h AND id=e.result_id;
    o := hospitalflow_laboratory.lock_order(h,r.order_id);
    by_staff := hospitalflow_laboratory.care_actor(h,o.encounter_id,NULL,ARRAY['DOCTOR','NURSE','HEAD_NURSE'],
        'laboratory.result.acknowledge');
    result := hospitalflow_workflow.claim(h,'lab_result_ack',retry_key,jsonb_build_array(release_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_laboratory.require_version(o.version,expected);
    PERFORM hospitalflow_laboratory.require_state(EXISTS (
        SELECT 1 FROM hospitalflow_laboratory.results x WHERE x.hospital_id=h AND x.id=e.result_id AND x.effective_number=e.number
    ),'Acknowledge the current released version.');
    INSERT INTO hospitalflow_laboratory.acknowledgments(hospital_id,release_id,acknowledged_by_staff_id)
    VALUES(h,e.id,by_staff) RETURNING id INTO result;
    PERFORM hospitalflow_laboratory.touch(o);
    PERFORM hospitalflow_laboratory.event(h,o.id,result,'result.acknowledged',jsonb_build_object('releaseId',e.id));
    RETURN hospitalflow_workflow.retain_result(h,'lab_result_ack',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.has_pending_correction(h uuid,order_key uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (
        SELECT 1 FROM hospitalflow_laboratory.results r
        JOIN hospitalflow_laboratory.result_versions v ON v.hospital_id=r.hospital_id AND v.result_id=r.id AND v.number=r.latest_number
        LEFT JOIN hospitalflow_laboratory.result_verifications x ON x.hospital_id=v.hospital_id AND x.version_id=v.id
        WHERE r.hospital_id=h AND r.order_id=order_key AND r.latest_number>r.effective_number AND x.approved IS DISTINCT FROM false
    );
$$;

CREATE FUNCTION hospitalflow_laboratory.close_order(h uuid,order_key uuid,expected integer,retry_key uuid)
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


CREATE FUNCTION hospitalflow_laboratory.care_can_read(o hospitalflow_laboratory.orders,permission_code text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_care.can_care(o.hospital_id,o.encounter_id,'encounter.read.assigned') AND EXISTS (
        SELECT 1 FROM unnest(ARRAY['DOCTOR','NURSE','HEAD_NURSE']) a(role_code)
        WHERE hospitalflow_coordination.has_staff_permission(o.hospital_id,hospitalflow_care.current_staff(o.hospital_id),
            a.role_code,permission_code)
    );
$$;

CREATE FUNCTION hospitalflow_laboratory.read_order_context(h uuid,order_key uuid,permission_code text)
RETURNS hospitalflow_laboratory.orders LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE o hospitalflow_laboratory.orders%ROWTYPE;
BEGIN
    SELECT * INTO o FROM hospitalflow_laboratory.orders WHERE hospital_id=h AND id=order_key;
    PERFORM hospitalflow_laboratory.authorize(o.id IS NOT NULL AND (
        hospitalflow_laboratory.care_can_read(o,permission_code)
        OR hospitalflow_laboratory.lab_permission(h,hospitalflow_care.current_staff(h),o.department_id,permission_code)
    ));
    RETURN o;
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.read_catalog(h uuid,department_key uuid)
RETURNS TABLE(test_id uuid,code text,label text,test_revision_id uuid,revision integer,specimen_type_revision_id uuid,
    specimen_label text,equipment_category text,equipment_capability text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_laboratory.authorize(hospitalflow_care.current_staff(h) IS NOT NULL
        AND hospitalflow_iam.has_hospital_permission(h,'laboratory.catalog.read'));
    RETURN QUERY SELECT t.id,t.code::text,v.label::text,v.id,v.revision,s.id,s.label::text,
        v.equipment_category::text,v.equipment_capability::text
    FROM hospitalflow_laboratory.tests t
    JOIN hospitalflow_org.departments d ON d.hospital_id=t.hospital_id AND d.id=t.department_id AND d.status='ACTIVE'
    JOIN LATERAL (SELECT x.* FROM hospitalflow_laboratory.test_revisions x
        WHERE x.hospital_id=t.hospital_id AND x.test_id=t.id ORDER BY x.revision DESC LIMIT 1) v ON true
    JOIN hospitalflow_laboratory.specimen_type_revisions s ON s.hospital_id=v.hospital_id AND s.id=v.specimen_type_revision_id
    JOIN hospitalflow_laboratory.specimen_types f ON f.hospital_id=s.hospital_id AND f.id=s.type_id AND f.active
    WHERE t.hospital_id=h AND t.department_id=department_key AND t.active ORDER BY t.code;
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.read_order(h uuid,order_key uuid)
RETURNS TABLE(order_id uuid,department_id uuid,version integer,reviewed_at timestamptz,status text,total_items bigint,resolved_items bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE o hospitalflow_laboratory.orders := hospitalflow_laboratory.read_order_context(h,order_key,'laboratory.order.read');
BEGIN
    RETURN QUERY SELECT o.id,o.department_id,o.version,o.reviewed_at,r.status::text,count(t.id),
        count(t.id) FILTER (WHERE t.status IN ('COMPLETED','CANCELLED'))
    FROM hospitalflow_workflow.service_requests r
    JOIN hospitalflow_laboratory.order_items i ON i.hospital_id=r.hospital_id AND i.order_id=r.id
    JOIN hospitalflow_workflow.tasks t ON t.hospital_id=i.hospital_id AND t.id=i.task_id
    WHERE r.hospital_id=h AND r.id=o.id GROUP BY r.status;
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.read_items(h uuid,order_key uuid)
RETURNS TABLE(item_id uuid,test_code text,test_revision_id uuid,task_status text,assignment_id uuid,specimen_id uuid,
    processing_id uuid,processing_status text,effective_release_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE o hospitalflow_laboratory.orders := hospitalflow_laboratory.read_order_context(h,order_key,'laboratory.order.read');
BEGIN
    RETURN QUERY SELECT i.id,v.code::text,i.test_revision_id,t.status::text,w.id,s.specimen_id,p.id,
        CASE WHEN p.state='RUNNING' AND p.asset_id IS NOT NULL AND (
            a.safety_generation<>p.safety_generation OR c.version<>p.equipment_category_version OR NOT hospitalflow_equipment.eligible(a)
        ) THEN 'INTERRUPTION_REQUIRED' ELSE p.state::text END,e.id
    FROM hospitalflow_laboratory.order_items i
    JOIN hospitalflow_laboratory.tests v ON v.hospital_id=i.hospital_id AND v.id=i.test_id
    JOIN hospitalflow_workflow.tasks t ON t.hospital_id=i.hospital_id AND t.id=i.task_id
    LEFT JOIN hospitalflow_workflow.task_assignments w ON w.hospital_id=t.hospital_id AND w.task_id=t.id AND w.ended_at IS NULL
    LEFT JOIN hospitalflow_laboratory.specimen_items s ON s.hospital_id=i.hospital_id AND s.item_id=i.id AND s.ended_at IS NULL
    LEFT JOIN hospitalflow_laboratory.processing_runs p ON p.hospital_id=i.hospital_id AND p.item_id=i.id AND p.state<>'CANCELLED'
    LEFT JOIN hospitalflow_equipment.assets a ON a.hospital_id=p.hospital_id AND a.id=p.asset_id
    LEFT JOIN hospitalflow_equipment.categories c ON c.hospital_id=a.hospital_id AND c.id=a.category_id
    LEFT JOIN hospitalflow_laboratory.results r ON r.hospital_id=i.hospital_id AND r.item_id=i.id
    LEFT JOIN hospitalflow_laboratory.result_releases e ON e.hospital_id=r.hospital_id AND e.result_id=r.id AND e.number=r.effective_number
    WHERE i.hospital_id=h AND i.order_id=o.id ORDER BY v.code;
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.read_specimens(h uuid,order_key uuid,max_rows integer,page_offset integer DEFAULT 0)
RETURNS TABLE(specimen_id uuid,accession text,stage text,replaces_id uuid,type_revision_id uuid,registered_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE o hospitalflow_laboratory.orders := hospitalflow_laboratory.read_order_context(h,order_key,'laboratory.order.read');
BEGIN
    PERFORM hospitalflow_laboratory.require_state(max_rows BETWEEN 1 AND 100 AND page_offset>=0,'Invalid laboratory page size.');
    RETURN QUERY SELECT s.id,s.accession::text,s.state::text,s.replaces_id,s.type_revision_id,s.registered_at
    FROM hospitalflow_laboratory.specimens s WHERE s.hospital_id=h AND s.order_id=o.id ORDER BY s.registered_at DESC,s.id LIMIT max_rows OFFSET page_offset;
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.read_custody(h uuid,specimen_key uuid,max_rows integer,page_offset integer DEFAULT 0)
RETURNS TABLE(event_id uuid,kind text,actor_staff_id uuid,source_department_id uuid,destination_department_id uuid,
    occurred_at timestamptz,recorded_at timestamptz,rejection_reason text,processing_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE s hospitalflow_laboratory.specimens := hospitalflow_laboratory.get_specimen(h,specimen_key);
BEGIN
    PERFORM hospitalflow_laboratory.read_order_context(h,s.order_id,'laboratory.history.read');
    PERFORM hospitalflow_laboratory.require_state(max_rows BETWEEN 1 AND 100 AND page_offset>=0,'Invalid laboratory page size.');
    RETURN QUERY SELECT x.id,x.kind::text,x.actor_staff_id,x.source_department_id,x.destination_department_id,
        x.occurred_at,x.recorded_at,x.rejection_reason::text,x.processing_id
    FROM hospitalflow_laboratory.custody_events x
    WHERE x.hospital_id=h AND x.specimen_id=s.id ORDER BY x.occurred_at,x.recorded_at,x.kind,x.id LIMIT max_rows OFFSET page_offset;
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.values_projection(h uuid,version_key uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT COALESCE(jsonb_object_agg(c.code,jsonb_strip_nulls(jsonb_build_object(
        'kind',x.kind,'value',COALESCE(x.numeric_value::text,x.text_value),'unit',x.unit
    ))),'{}'::jsonb)
    FROM hospitalflow_laboratory.result_values x JOIN hospitalflow_laboratory.components c
        ON c.hospital_id=x.hospital_id AND c.test_revision_id=x.test_revision_id AND c.id=x.component_id
    WHERE x.hospital_id=h AND x.version_id=version_key;
$$;

CREATE FUNCTION hospitalflow_laboratory.read_released(h uuid,order_key uuid,include_history boolean,max_rows integer,page_offset integer DEFAULT 0)
RETURNS TABLE(release_id uuid,item_id uuid,version_id uuid,number integer,effective boolean,important boolean,
    released_at timestamptz,component_values jsonb,acknowledged_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE o hospitalflow_laboratory.orders%ROWTYPE;
BEGIN
    SELECT * INTO o FROM hospitalflow_laboratory.orders WHERE hospital_id=h AND id=order_key;
    PERFORM hospitalflow_laboratory.authorize(o.id IS NOT NULL AND hospitalflow_laboratory.care_can_read(o,'laboratory.result.read.released'));
    PERFORM hospitalflow_laboratory.require_state(include_history IS NOT NULL AND max_rows BETWEEN 1 AND 100 AND page_offset>=0,'Invalid laboratory filter.');
    RETURN QUERY SELECT e.id,r.item_id,e.version_id,e.number,e.number=r.effective_number,e.important,e.released_at,
        hospitalflow_laboratory.values_projection(h,e.version_id),a.acknowledged_at
    FROM hospitalflow_laboratory.results r JOIN hospitalflow_laboratory.result_releases e ON e.hospital_id=r.hospital_id AND e.result_id=r.id
    LEFT JOIN hospitalflow_laboratory.acknowledgments a ON a.hospital_id=e.hospital_id AND a.release_id=e.id
        AND a.acknowledged_by_staff_id=hospitalflow_care.current_staff(h)
    WHERE r.hospital_id=h AND r.order_id=o.id AND (include_history OR e.number=r.effective_number)
    ORDER BY e.released_at DESC,e.number DESC,e.id LIMIT max_rows OFFSET page_offset;
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.review_versions(h uuid,item_key uuid,max_rows integer,page_offset integer DEFAULT 0)
RETURNS TABLE(version_id uuid,number integer,submitted boolean,approved boolean,rejection_reason text,
    release_id uuid,correction_reason text,component_values jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_laboratory.order_items := hospitalflow_laboratory.get_item(h,item_key);
    actor uuid := hospitalflow_care.current_staff(h);
    is_recorder boolean;
BEGIN
    SELECT EXISTS (SELECT 1 FROM hospitalflow_workflow.task_assignments a WHERE a.hospital_id=h AND a.task_id=i.task_id
        AND a.staff_id=actor AND a.status IN ('ACCEPTED','FINISHED')) INTO is_recorder;
    PERFORM hospitalflow_laboratory.authorize(
        hospitalflow_laboratory.lab_permission(h,actor,i.department_id,'laboratory.result.record') AND (
        is_recorder
        OR EXISTS (SELECT 1 FROM hospitalflow_laboratory.test_revisions d
            JOIN hospitalflow_care.professional_specializations s ON s.hospital_id=d.hospital_id AND s.id=d.verifier_specialization_id AND s.active
            JOIN hospitalflow_care.staff_specializations x ON x.hospital_id=s.hospital_id AND x.specialization_id=s.id
            WHERE d.hospital_id=h AND d.id=i.test_revision_id AND x.staff_id=actor AND x.ended_at IS NULL)
    ));
    PERFORM hospitalflow_laboratory.require_state(max_rows BETWEEN 1 AND 100 AND page_offset>=0,'Invalid laboratory page size.');
    RETURN QUERY SELECT v.id,v.number,s.version_id IS NOT NULL,x.approved,x.rejection_reason::text,e.id,
        v.correction_reason::text,hospitalflow_laboratory.values_projection(h,v.id)
    FROM hospitalflow_laboratory.results r JOIN hospitalflow_laboratory.result_versions v ON v.hospital_id=r.hospital_id AND v.result_id=r.id
    LEFT JOIN hospitalflow_laboratory.result_submissions s ON s.hospital_id=v.hospital_id AND s.version_id=v.id
    LEFT JOIN hospitalflow_laboratory.result_verifications x ON x.hospital_id=v.hospital_id AND x.version_id=v.id
    LEFT JOIN hospitalflow_laboratory.result_releases e ON e.hospital_id=v.hospital_id AND e.version_id=v.id
    WHERE r.hospital_id=h AND r.item_id=i.id AND (is_recorder OR s.version_id IS NOT NULL)
    ORDER BY v.number DESC LIMIT max_rows OFFSET page_offset;
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.read_history(h uuid,order_key uuid,max_rows integer,page_offset integer DEFAULT 0)
RETURNS TABLE(event_type text,resource_id uuid,recorded_at timestamptz,facts jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE o hospitalflow_laboratory.orders := hospitalflow_laboratory.read_order_context(h,order_key,'laboratory.history.read');
BEGIN
    PERFORM hospitalflow_laboratory.require_state(max_rows BETWEEN 1 AND 100 AND page_offset>=0,'Invalid laboratory page size.');
    RETURN QUERY SELECT e.event_type::text,e.resource_id,e.created_at,e.details
    FROM hospitalflow_workflow.workflow_events e WHERE e.hospital_id=h AND e.request_id=o.id AND e.event_type LIKE 'laboratory.%'
    ORDER BY e.created_at DESC,e.id DESC LIMIT max_rows OFFSET page_offset;
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.read_components(h uuid,revision_key uuid)
RETURNS TABLE(component_id uuid,code text,label text,kind text,required boolean,unit text,choices jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_laboratory.authorize(hospitalflow_care.current_staff(h) IS NOT NULL
        AND hospitalflow_iam.has_hospital_permission(h,'laboratory.catalog.read'));
    RETURN QUERY SELECT c.id,c.code::text,c.label::text,c.kind::text,c.required,c.unit::text,c.choices
    FROM hospitalflow_laboratory.components c WHERE c.hospital_id=h AND c.test_revision_id=revision_key ORDER BY c.code;
END;
$$;

CREATE FUNCTION hospitalflow_laboratory.guard_encounter_correction()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NEW.status IN ('COMPLETED','CANCELLED') AND OLD.status IS DISTINCT FROM NEW.status
        AND EXISTS (SELECT 1 FROM hospitalflow_laboratory.orders o
            WHERE o.hospital_id=OLD.hospital_id AND o.encounter_id=OLD.id
                AND hospitalflow_laboratory.has_pending_correction(o.hospital_id,o.id)) THEN
        RAISE EXCEPTION 'Resolve pending laboratory corrections before closing the encounter.' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER laboratory_encounter_correction_guard BEFORE UPDATE OF status ON hospitalflow_care.encounters
FOR EACH ROW EXECUTE FUNCTION hospitalflow_laboratory.guard_encounter_correction();

CREATE FUNCTION hospitalflow_laboratory.guard_task()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT hospitalflow_laboratory.managed_request(NEW.hospital_id,NEW.request_id) THEN RETURN NEW; END IF;
    PERFORM hospitalflow_laboratory.require_state(left(NEW.code,4)='LAB_' AND NEW.required AND NEW.requires_verification
        AND EXISTS (SELECT 1 FROM hospitalflow_laboratory.orders o WHERE o.hospital_id=NEW.hospital_id
            AND o.id=NEW.request_id AND o.department_id=NEW.department_id),'Invalid laboratory workflow task.');
    IF NEW.status='CANCELLED' THEN
        PERFORM hospitalflow_laboratory.require_state(EXISTS (SELECT 1 FROM hospitalflow_laboratory.order_items i
            WHERE i.hospital_id=NEW.hospital_id AND i.order_id=NEW.request_id AND i.task_id=NEW.id
                AND i.cancelled_at IS NOT NULL),'Laboratory cancellation evidence is required.');
    ELSIF NEW.status='COMPLETED' THEN
        PERFORM hospitalflow_laboratory.require_state(EXISTS (SELECT 1 FROM hospitalflow_laboratory.order_items i
            JOIN hospitalflow_laboratory.results r ON r.hospital_id=i.hospital_id AND r.item_id=i.id
            WHERE i.hospital_id=NEW.hospital_id AND i.order_id=NEW.request_id AND i.task_id=NEW.id
                AND r.effective_number IS NOT NULL),'Laboratory release evidence is required.');
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER laboratory_task_guard BEFORE INSERT OR UPDATE ON hospitalflow_workflow.tasks
FOR EACH ROW EXECUTE FUNCTION hospitalflow_laboratory.guard_task();

CREATE FUNCTION hospitalflow_laboratory.protect_rows()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE allowed text[];
BEGIN
    IF TG_OP<>'UPDATE' THEN
        RAISE EXCEPTION 'Laboratory history cannot be removed.' USING ERRCODE='23514';
    END IF;
    CASE TG_TABLE_NAME
        WHEN 'specimen_types','tests' THEN
            allowed := ARRAY['active','version'];
            PERFORM hospitalflow_laboratory.require_state(NEW.version=OLD.version+1,'Invalid catalog revision.');
        WHEN 'orders' THEN
            allowed := ARRAY['reviewed_by_staff_id','reviewed_at','version'];
            PERFORM hospitalflow_laboratory.require_state(NEW.version=OLD.version+1 AND (
                OLD.reviewed_at IS NULL OR (NEW.reviewed_at,NEW.reviewed_by_staff_id)
                    IS NOT DISTINCT FROM (OLD.reviewed_at,OLD.reviewed_by_staff_id)
            ),'Invalid order update.');
        WHEN 'order_items' THEN
            allowed := ARRAY['cancelled_by_staff_id','cancelled_at','cancellation_reason'];
            PERFORM hospitalflow_laboratory.require_state(OLD.cancelled_at IS NULL AND NEW.cancelled_at IS NOT NULL,
                'Item cancellation is permanent.');
        WHEN 'specimens' THEN
            allowed := ARRAY['state'];
            PERFORM hospitalflow_laboratory.require_state((CASE OLD.state
                WHEN 'REGISTERED' THEN NEW.state='COLLECTED'
                WHEN 'COLLECTED' THEN NEW.state='HANDED_OVER'
                WHEN 'HANDED_OVER' THEN NEW.state='IN_TRANSIT'
                WHEN 'IN_TRANSIT' THEN NEW.state='RECEIVED'
                WHEN 'RECEIVED' THEN NEW.state IN ('ACCEPTED','REJECTED')
                ELSE false END) AND EXISTS (
                SELECT 1 FROM hospitalflow_laboratory.custody_events c
                WHERE c.hospital_id=NEW.hospital_id AND c.specimen_id=NEW.id AND c.kind::text=NEW.state::text
            ),'Specimen state requires the next custody event.');
        WHEN 'specimen_items' THEN
            allowed := ARRAY['ended_at'];
            PERFORM hospitalflow_laboratory.require_state(OLD.ended_at IS NULL AND NEW.ended_at IS NOT NULL,
                'Historical specimen links are immutable.');
        WHEN 'processing_runs' THEN
            allowed := ARRAY['state','started_at','ended_at'];
            PERFORM hospitalflow_laboratory.require_state(
                (OLD.state='PREPARED' AND NEW.state IN ('RUNNING','CANCELLED'))
                OR (OLD.state='RUNNING' AND NEW.state IN ('COMPLETED','INTERRUPTED') AND NEW.started_at=OLD.started_at),
                'Invalid processing transition.');
        WHEN 'results' THEN
            allowed := ARRAY['latest_number','effective_number'];
            PERFORM hospitalflow_laboratory.require_state(
                (NEW.latest_number=OLD.latest_number+1 AND NEW.effective_number IS NOT DISTINCT FROM OLD.effective_number
                    AND EXISTS (SELECT 1 FROM hospitalflow_laboratory.result_versions v
                        WHERE v.hospital_id=NEW.hospital_id AND v.result_id=NEW.id AND v.number=NEW.latest_number))
                OR (NEW.latest_number=OLD.latest_number AND NEW.effective_number=NEW.latest_number
                    AND NEW.effective_number>COALESCE(OLD.effective_number,0)),
                'Invalid result version pointer.');
        ELSE
            RAISE EXCEPTION 'Laboratory evidence is immutable.' USING ERRCODE='23514';
    END CASE;
    PERFORM hospitalflow_laboratory.require_state((to_jsonb(NEW)-allowed)=(to_jsonb(OLD)-allowed),
        'Laboratory identity and history are immutable.');
    RETURN NEW;
END;
$$;

DO $$
DECLARE relation regclass;
BEGIN
    FOR relation IN SELECT c.oid::regclass FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='hospitalflow_laboratory' AND c.relkind='r'
    LOOP
        EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',relation);
        EXECUTE format('CREATE POLICY laboratory_runtime_deny ON %s AS RESTRICTIVE TO hospitalflow_runtime USING (false) WITH CHECK (false)',relation);
        EXECUTE format('CREATE TRIGGER laboratory_no_truncate BEFORE TRUNCATE ON %s FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_laboratory.protect_rows()',relation);
        EXECUTE format('CREATE TRIGGER laboratory_protect BEFORE UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION hospitalflow_laboratory.protect_rows()',relation);
    END LOOP;
END;
$$;

REVOKE ALL ON SCHEMA hospitalflow_laboratory FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;
REVOKE ALL ON ALL TABLES IN SCHEMA hospitalflow_laboratory FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hospitalflow_laboratory FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;
REVOKE ALL ON TYPE
    hospitalflow_laboratory.value_kind,
    hospitalflow_laboratory.specimen_state,
    hospitalflow_laboratory.custody_kind,
    hospitalflow_laboratory.specimen_rejection,
    hospitalflow_laboratory.processing_state,
    hospitalflow_laboratory.cancellation_reason,
    hospitalflow_laboratory.correction_reason,
    hospitalflow_laboratory.verification_rejection
FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;

GRANT USAGE ON SCHEMA hospitalflow_laboratory TO hospitalflow_runtime;
GRANT USAGE ON TYPE hospitalflow_equipment.capability_code,hospitalflow_laboratory.custody_kind,
    hospitalflow_laboratory.specimen_rejection,hospitalflow_laboratory.cancellation_reason,
    hospitalflow_laboratory.correction_reason,hospitalflow_laboratory.verification_rejection TO hospitalflow_runtime;

GRANT EXECUTE ON FUNCTION
    hospitalflow_laboratory.configure_specimen_type(uuid,text,text,boolean,integer,uuid),
    hospitalflow_laboratory.configure_test(uuid,uuid,text,boolean,integer,uuid),
    hospitalflow_laboratory.publish_test_revision(uuid,uuid,text,uuid,uuid,hospitalflow_equipment.category_code,hospitalflow_equipment.capability_code,jsonb,integer,uuid),
    hospitalflow_laboratory.create_order(uuid,uuid,uuid,uuid,uuid,uuid[],uuid),
    hospitalflow_laboratory.add_order_item(uuid,uuid,uuid,integer,uuid),
    hospitalflow_laboratory.review_order(uuid,uuid,integer,uuid),
    hospitalflow_laboratory.add_dependency(uuid,uuid,uuid,hospitalflow_workflow.dependency_kind,integer,uuid),
    hospitalflow_laboratory.assign_processing(uuid,uuid,uuid,boolean,integer,uuid),
    hospitalflow_laboratory.respond_assignment(uuid,uuid,uuid,boolean,integer,uuid),
    hospitalflow_laboratory.register_specimen(uuid,uuid,uuid,uuid,uuid,text,uuid[],integer,uuid),
    hospitalflow_laboratory.replace_specimen(uuid,uuid,text,integer,uuid),
    hospitalflow_laboratory.transition_specimen(uuid,uuid,hospitalflow_laboratory.custody_kind,text,timestamptz,hospitalflow_laboratory.specimen_rejection,integer,uuid),
    hospitalflow_laboratory.cancel_item(uuid,uuid,hospitalflow_laboratory.cancellation_reason,integer,uuid),
    hospitalflow_laboratory.prepare_processing(uuid,uuid,uuid,uuid,integer,uuid),
    hospitalflow_laboratory.start_processing(uuid,uuid,integer,uuid),
    hospitalflow_laboratory.finish_processing(uuid,uuid,integer,uuid),
    hospitalflow_laboratory.cancel_preparation(uuid,uuid,integer,uuid),
    hospitalflow_laboratory.record_interruption(uuid,uuid,integer,uuid),
    hospitalflow_laboratory.record_result(uuid,uuid,jsonb,integer,uuid),
    hospitalflow_laboratory.correct_result(uuid,uuid,uuid,hospitalflow_laboratory.correction_reason,jsonb,integer,uuid),
    hospitalflow_laboratory.submit_result(uuid,uuid,integer,uuid),
    hospitalflow_laboratory.verify_result(uuid,uuid,boolean,hospitalflow_laboratory.verification_rejection,integer,uuid),
    hospitalflow_laboratory.release_result(uuid,uuid,boolean,integer,uuid),
    hospitalflow_laboratory.acknowledge_result(uuid,uuid,integer,uuid),
    hospitalflow_laboratory.close_order(uuid,uuid,integer,uuid),
    hospitalflow_laboratory.read_catalog(uuid,uuid),
    hospitalflow_laboratory.read_order(uuid,uuid),
    hospitalflow_laboratory.read_items(uuid,uuid),
    hospitalflow_laboratory.read_specimens(uuid,uuid,integer,integer),
    hospitalflow_laboratory.read_custody(uuid,uuid,integer,integer),
    hospitalflow_laboratory.read_released(uuid,uuid,boolean,integer,integer),
    hospitalflow_laboratory.review_versions(uuid,uuid,integer,integer),
    hospitalflow_laboratory.read_history(uuid,uuid,integer,integer),
    hospitalflow_laboratory.read_components(uuid,uuid)
TO hospitalflow_runtime;

WITH grants(role_code,permission_code) AS (VALUES
    ('HOSPITAL_ADMIN','laboratory.catalog.manage'),
    ('HOSPITAL_ADMIN','laboratory.catalog.read'),
    ('DEPARTMENT_ADMIN','laboratory.catalog.manage'),
    ('DEPARTMENT_ADMIN','laboratory.catalog.read'),
    ('DOCTOR','laboratory.catalog.read'),
    ('DOCTOR','laboratory.order.read'),
    ('DOCTOR','laboratory.specimen.register'),
    ('DOCTOR','laboratory.specimen.replace'),
    ('DOCTOR','laboratory.specimen.collect'),
    ('DOCTOR','laboratory.specimen.handover'),
    ('DOCTOR','laboratory.result.read.released'),
    ('DOCTOR','laboratory.result.acknowledge'),
    ('DOCTOR','laboratory.history.read'),
    ('DOCTOR','laboratory.order.create'),
    ('DOCTOR','laboratory.order.cancel'),
    ('NURSE','laboratory.catalog.read'),
    ('NURSE','laboratory.order.read'),
    ('NURSE','laboratory.specimen.register'),
    ('NURSE','laboratory.specimen.replace'),
    ('NURSE','laboratory.specimen.collect'),
    ('NURSE','laboratory.specimen.handover'),
    ('NURSE','laboratory.result.read.released'),
    ('NURSE','laboratory.result.acknowledge'),
    ('NURSE','laboratory.history.read'),
    ('HEAD_NURSE','laboratory.catalog.read'),
    ('HEAD_NURSE','laboratory.order.read'),
    ('HEAD_NURSE','laboratory.specimen.register'),
    ('HEAD_NURSE','laboratory.specimen.replace'),
    ('HEAD_NURSE','laboratory.specimen.collect'),
    ('HEAD_NURSE','laboratory.specimen.handover'),
    ('HEAD_NURSE','laboratory.result.read.released'),
    ('HEAD_NURSE','laboratory.result.acknowledge'),
    ('HEAD_NURSE','laboratory.history.read'),
    ('LABORATORY_STAFF','laboratory.catalog.read'),
    ('LABORATORY_STAFF','laboratory.order.read'),
    ('LABORATORY_STAFF','laboratory.order.review'),
    ('LABORATORY_STAFF','laboratory.order.complete'),
    ('LABORATORY_STAFF','laboratory.specimen.receive'),
    ('LABORATORY_STAFF','laboratory.specimen.evaluate'),
    ('LABORATORY_STAFF','laboratory.processing.assign'),
    ('LABORATORY_STAFF','laboratory.processing.accept'),
    ('LABORATORY_STAFF','laboratory.processing.execute'),
    ('LABORATORY_STAFF','laboratory.equipment.reserve'),
    ('LABORATORY_STAFF','laboratory.result.record'),
    ('LABORATORY_STAFF','laboratory.result.verify'),
    ('LABORATORY_STAFF','laboratory.result.release'),
    ('LABORATORY_STAFF','laboratory.result.correct'),
    ('LABORATORY_STAFF','laboratory.history.read')
), permissions AS (
    INSERT INTO hospitalflow_iam.permissions(code,description)
    SELECT DISTINCT permission_code,replace(permission_code,'.',' ')||' in the authorized laboratory context' FROM grants
    RETURNING id,code
)
INSERT INTO hospitalflow_iam.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM grants g
JOIN hospitalflow_iam.roles r ON r.code=g.role_code AND r.scope='HOSPITAL'
JOIN permissions p ON p.code=g.permission_code;

COMMIT;
