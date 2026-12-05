BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

CREATE SCHEMA hospitalflow_pharmacy;

CREATE TYPE hospitalflow_pharmacy.conversion_kind AS ENUM ('PACKAGE','DISPENSING');
CREATE TYPE hospitalflow_pharmacy.location_kind AS ENUM ('ORDINARY','QUARANTINE');
CREATE TYPE hospitalflow_pharmacy.restriction_reason AS ENUM ('QUARANTINE','RECALL','EXPIRATION','IDENTITY','QUALITY');
CREATE TYPE hospitalflow_pharmacy.review_decision AS ENUM ('APPROVED','CLARIFICATION','REJECTED');
CREATE TYPE hospitalflow_pharmacy.item_reason AS ENUM ('ORDERING_REVIEW','CONTEXT_UNRESOLVED','PRODUCT_UNAVAILABLE','DUPLICATE_REQUEST','QUANTITY_CORRECTION');
CREATE TYPE hospitalflow_pharmacy.reservation_end AS ENUM ('RELEASED','ISSUED');
CREATE TYPE hospitalflow_pharmacy.verification_reason AS ENUM ('IDENTITY_REVIEW','ALLOCATION_REVIEW','DOCUMENTATION_REVIEW');
CREATE TYPE hospitalflow_pharmacy.movement_kind AS ENUM ('RECEIPT','TRANSFER','ISSUE','RETURN','ADJUSTMENT','DISPOSAL');
CREATE TYPE hospitalflow_pharmacy.custody_discrepancy AS ENUM ('QUANTITY','IDENTITY','CONDITION','DOCUMENTATION');
CREATE TYPE hospitalflow_pharmacy.return_condition AS ENUM ('SEALED_REPORTED','DAMAGED_REPORTED','UNRESOLVED');
CREATE TYPE hospitalflow_pharmacy.count_reason AS ENUM ('COUNT_VARIANCE','DOCUMENTED_CORRECTION');
CREATE TYPE hospitalflow_pharmacy.count_disposition AS ENUM ('CONFIRMED','ADJUSTED','SUPERSEDED');

CREATE TABLE hospitalflow_pharmacy.inventory_units (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    code varchar(24) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,23}$'),
    label varchar(120) NOT NULL CHECK (btrim(label)=label AND label<>'' AND label !~ '[[:cntrl:]]'),
    decimal_places smallint NOT NULL CHECK (decimal_places BETWEEN 0 AND 6),
    configured_by_staff_id uuid NOT NULL,
    configured_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,code),
    FOREIGN KEY (hospital_id,configured_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_pharmacy.products (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    base_unit_id uuid NOT NULL,
    code varchar(20) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,19}$'),
    active boolean NOT NULL,
    version integer NOT NULL DEFAULT 0 CHECK (version>=0),
    created_by_staff_id uuid NOT NULL,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,code),
    UNIQUE (hospital_id,id,base_unit_id),
    FOREIGN KEY (hospital_id,base_unit_id) REFERENCES hospitalflow_pharmacy.inventory_units(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,created_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_pharmacy.product_revisions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    product_id uuid NOT NULL,
    base_unit_id uuid NOT NULL,
    revision integer NOT NULL CHECK (revision>0),
    display_name varchar(120) NOT NULL CHECK (btrim(display_name)=display_name AND display_name<>'' AND display_name !~ '[[:cntrl:]]'),
    form_code varchar(32) NOT NULL CHECK (form_code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,31}$'),
    strength_label varchar(80) NOT NULL CHECK (btrim(strength_label)=strength_label AND strength_label<>'' AND strength_label !~ '[[:cntrl:]]'),
    ingredient_reference varchar(80) CHECK (ingredient_reference COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$'),
    source_code varchar(32) NOT NULL CHECK (source_code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,31}$'),
    source_reference varchar(80) CHECK (source_reference COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$'),
    specialization_id uuid NOT NULL,
    published_by_staff_id uuid NOT NULL,
    published_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,product_id,revision),
    UNIQUE (hospital_id,product_id,id,base_unit_id),
    UNIQUE (hospital_id,id,base_unit_id),
    FOREIGN KEY (hospital_id,product_id,base_unit_id) REFERENCES hospitalflow_pharmacy.products(hospital_id,id,base_unit_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,specialization_id) REFERENCES hospitalflow_care.professional_specializations(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,published_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_pharmacy.unit_conversions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    product_revision_id uuid NOT NULL,
    base_unit_id uuid NOT NULL,
    input_unit_id uuid NOT NULL,
    kind hospitalflow_pharmacy.conversion_kind NOT NULL,
    factor decimal(24,6) NOT NULL CHECK (factor>0 AND factor<'Infinity'),
    CONSTRAINT pharmacy_conversion_once_per_unit UNIQUE (hospital_id,product_revision_id,input_unit_id),
    CONSTRAINT pharmacy_conversion_context UNIQUE (hospital_id,product_revision_id,input_unit_id,id),
    FOREIGN KEY (hospital_id,product_revision_id,base_unit_id) REFERENCES hospitalflow_pharmacy.product_revisions(hospital_id,id,base_unit_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,input_unit_id) REFERENCES hospitalflow_pharmacy.inventory_units(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (input_unit_id<>base_unit_id)
);

CREATE TABLE hospitalflow_pharmacy.stock_locations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    department_id uuid NOT NULL,
    room_id uuid,
    code varchar(24) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,23}$'),
    label varchar(120) NOT NULL CHECK (btrim(label)=label AND label<>'' AND label !~ '[[:cntrl:]]'),
    kind hospitalflow_pharmacy.location_kind NOT NULL,
    active boolean NOT NULL,
    version integer NOT NULL DEFAULT 0 CHECK (version>=0),
    configured_by_staff_id uuid NOT NULL,
    configured_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,department_id,code),
    UNIQUE (hospital_id,department_id,id),
    FOREIGN KEY (hospital_id,department_id) REFERENCES hospitalflow_org.departments(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,room_id) REFERENCES hospitalflow_org.rooms(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,configured_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_pharmacy.batches (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    product_id uuid NOT NULL,
    product_revision_id uuid NOT NULL,
    base_unit_id uuid NOT NULL,
    steward_department_id uuid NOT NULL,
    lot_code varchar(48) NOT NULL CHECK (lot_code COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_.-]{0,47}$'),
    provenance_reference varchar(80) CHECK (provenance_reference COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$'),
    expires_on date CHECK (isfinite(expires_on)),
    safety_generation integer NOT NULL DEFAULT 0 CHECK (safety_generation>=0),
    registered_by_staff_id uuid NOT NULL,
    registered_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,product_id,lot_code),
    UNIQUE (hospital_id,id,product_id,product_revision_id,base_unit_id),
    FOREIGN KEY (hospital_id,product_id,product_revision_id,base_unit_id) REFERENCES hospitalflow_pharmacy.product_revisions(hospital_id,product_id,id,base_unit_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,steward_department_id) REFERENCES hospitalflow_org.departments(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,registered_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX pharmacy_batches_product_expiry_idx ON hospitalflow_pharmacy.batches(hospital_id,product_id,expires_on);

CREATE TABLE hospitalflow_pharmacy.batch_restrictions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    batch_id uuid NOT NULL,
    reason hospitalflow_pharmacy.restriction_reason NOT NULL,
    evidence_reference varchar(80) NOT NULL CHECK (evidence_reference COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$'),
    recorded_by_staff_id uuid NOT NULL,
    recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    cleared_by_staff_id uuid,
    cleared_at timestamptz(3),
    clearance_reference varchar(80) CHECK (clearance_reference COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$'),
    UNIQUE (hospital_id,id),
    FOREIGN KEY (hospital_id,batch_id) REFERENCES hospitalflow_pharmacy.batches(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,recorded_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,cleared_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (num_nonnulls(cleared_by_staff_id,cleared_at,clearance_reference) IN (0,3)),
    CHECK (cleared_at IS NULL OR (cleared_at>=recorded_at AND cleared_by_staff_id<>recorded_by_staff_id))
);
CREATE UNIQUE INDEX pharmacy_active_batch_restriction ON hospitalflow_pharmacy.batch_restrictions(hospital_id,batch_id,reason) WHERE cleared_at IS NULL;

CREATE TABLE hospitalflow_pharmacy.stock_balances (
    hospital_id uuid NOT NULL,
    batch_id uuid NOT NULL,
    location_id uuid NOT NULL,
    on_hand decimal(24,6) NOT NULL DEFAULT 0 CHECK (on_hand>=0 AND on_hand<'Infinity'),
    reserved decimal(24,6) NOT NULL DEFAULT 0 CHECK (reserved>=0 AND reserved<=on_hand),
    version integer NOT NULL DEFAULT 0 CHECK (version>=0),
    PRIMARY KEY (hospital_id,batch_id,location_id),
    FOREIGN KEY (hospital_id,batch_id) REFERENCES hospitalflow_pharmacy.batches(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,location_id) REFERENCES hospitalflow_pharmacy.stock_locations(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX pharmacy_balances_location_idx ON hospitalflow_pharmacy.stock_balances(hospital_id,location_id,batch_id);

CREATE TABLE hospitalflow_pharmacy.requests (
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
    FOREIGN KEY (hospital_id,patient_id,encounter_id,id) REFERENCES hospitalflow_workflow.service_requests(hospital_id,patient_id,encounter_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,source_department_id) REFERENCES hospitalflow_org.departments(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,department_id) REFERENCES hospitalflow_org.departments(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,ordered_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX pharmacy_requests_encounter_idx ON hospitalflow_pharmacy.requests(hospital_id,encounter_id);

CREATE TABLE hospitalflow_pharmacy.request_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    request_id uuid NOT NULL,
    department_id uuid NOT NULL,
    product_id uuid NOT NULL,
    product_revision_id uuid NOT NULL,
    base_unit_id uuid NOT NULL,
    ordered_unit_id uuid NOT NULL,
    ordered_quantity decimal(24,6) NOT NULL CHECK (ordered_quantity>0 AND ordered_quantity<'Infinity'),
    base_quantity decimal(24,6) NOT NULL CHECK (base_quantity>0 AND base_quantity<'Infinity'),
    conversion_id uuid,
    position integer NOT NULL CHECK (position BETWEEN 1 AND 99),
    replaces_id uuid UNIQUE,
    task_id uuid NOT NULL UNIQUE,
    created_by_staff_id uuid NOT NULL,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    disposed_by_staff_id uuid,
    disposed_at timestamptz(3),
    disposition_reason hospitalflow_pharmacy.item_reason,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,request_id,position),
    UNIQUE (hospital_id,request_id,id,product_id),
    UNIQUE (hospital_id,request_id,id,product_id,product_revision_id,base_unit_id,department_id),
    FOREIGN KEY (hospital_id,request_id,department_id) REFERENCES hospitalflow_pharmacy.requests(hospital_id,id,department_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,product_id,product_revision_id,base_unit_id) REFERENCES hospitalflow_pharmacy.product_revisions(hospital_id,product_id,id,base_unit_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,ordered_unit_id) REFERENCES hospitalflow_pharmacy.inventory_units(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,product_revision_id,ordered_unit_id,conversion_id) REFERENCES hospitalflow_pharmacy.unit_conversions(hospital_id,product_revision_id,input_unit_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,request_id,replaces_id,product_id) REFERENCES hospitalflow_pharmacy.request_items(hospital_id,request_id,id,product_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,request_id,task_id) REFERENCES hospitalflow_workflow.tasks(hospital_id,request_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,created_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,disposed_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((conversion_id IS NULL)=(ordered_unit_id=base_unit_id)),
    CHECK (conversion_id IS NOT NULL OR ordered_quantity=base_quantity),
    CHECK (num_nonnulls(disposed_by_staff_id,disposed_at,disposition_reason) IN (0,3)),
    CHECK (replaces_id IS NULL OR replaces_id<>id)
);
CREATE UNIQUE INDEX pharmacy_current_request_product ON hospitalflow_pharmacy.request_items(hospital_id,request_id,product_id) WHERE disposed_at IS NULL;

CREATE TABLE hospitalflow_pharmacy.item_reviews (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    item_id uuid NOT NULL,
    decision hospitalflow_pharmacy.review_decision NOT NULL,
    reason hospitalflow_pharmacy.item_reason,
    reviewed_by_staff_id uuid NOT NULL,
    reviewed_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,item_id),
    FOREIGN KEY (hospital_id,item_id) REFERENCES hospitalflow_pharmacy.request_items(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,reviewed_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((decision='APPROVED')=(reason IS NULL))
);

CREATE TABLE hospitalflow_pharmacy.stock_reservations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    request_id uuid NOT NULL,
    item_id uuid NOT NULL,
    department_id uuid NOT NULL,
    product_id uuid NOT NULL,
    product_revision_id uuid NOT NULL,
    base_unit_id uuid NOT NULL,
    batch_id uuid NOT NULL,
    location_id uuid NOT NULL,
    quantity decimal(24,6) NOT NULL CHECK (quantity>0 AND quantity<'Infinity'),
    request_version integer NOT NULL CHECK (request_version>=0),
    safety_generation integer NOT NULL CHECK (safety_generation>=0),
    reserved_by_staff_id uuid NOT NULL,
    reserved_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ended_by_staff_id uuid,
    ended_at timestamptz(3),
    end_reason hospitalflow_pharmacy.reservation_end,
    UNIQUE (hospital_id,item_id,id),
    UNIQUE (hospital_id,item_id,batch_id,location_id,request_version),
    FOREIGN KEY (hospital_id,request_id,item_id,product_id,product_revision_id,base_unit_id,department_id) REFERENCES hospitalflow_pharmacy.request_items(hospital_id,request_id,id,product_id,product_revision_id,base_unit_id,department_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,batch_id,product_id,product_revision_id,base_unit_id) REFERENCES hospitalflow_pharmacy.batches(hospital_id,id,product_id,product_revision_id,base_unit_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,department_id,location_id) REFERENCES hospitalflow_pharmacy.stock_locations(hospital_id,department_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,batch_id,location_id) REFERENCES hospitalflow_pharmacy.stock_balances(hospital_id,batch_id,location_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,reserved_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,ended_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (num_nonnulls(ended_at,ended_by_staff_id,end_reason) IN (0,3)),
    CHECK (ended_at IS NULL OR ended_at>=reserved_at)
);
CREATE INDEX pharmacy_reservations_active_idx ON hospitalflow_pharmacy.stock_reservations(hospital_id,batch_id,location_id) WHERE ended_at IS NULL;


CREATE TABLE hospitalflow_pharmacy.preparations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    request_id uuid NOT NULL,
    item_id uuid NOT NULL,
    task_id uuid NOT NULL,
    workflow_verification_id uuid NOT NULL UNIQUE,
    revision integer NOT NULL CHECK (revision>0),
    quantity decimal(24,6) NOT NULL CHECK (quantity>0 AND quantity<'Infinity'),
    prepared_by_staff_id uuid NOT NULL,
    prepared_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,item_id,id),
    UNIQUE (hospital_id,item_id,revision),
    UNIQUE (hospital_id,item_id,id,workflow_verification_id),
    FOREIGN KEY (hospital_id,item_id) REFERENCES hospitalflow_pharmacy.request_items(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,request_id,task_id) REFERENCES hospitalflow_workflow.tasks(hospital_id,request_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,task_id,workflow_verification_id) REFERENCES hospitalflow_workflow.task_verifications(hospital_id,task_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,prepared_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_pharmacy.preparation_allocations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    item_id uuid NOT NULL,
    preparation_id uuid NOT NULL,
    reservation_id uuid NOT NULL,
    UNIQUE (hospital_id,item_id,preparation_id,reservation_id),
    FOREIGN KEY (hospital_id,item_id,preparation_id) REFERENCES hospitalflow_pharmacy.preparations(hospital_id,item_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,item_id,reservation_id) REFERENCES hospitalflow_pharmacy.stock_reservations(hospital_id,item_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_pharmacy.preparation_verifications (
    preparation_id uuid PRIMARY KEY,
    hospital_id uuid NOT NULL,
    item_id uuid NOT NULL,
    workflow_verification_id uuid NOT NULL UNIQUE,
    approved boolean NOT NULL,
    rejection_reason hospitalflow_pharmacy.verification_reason,
    verified_by_staff_id uuid NOT NULL,
    verified_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,item_id,preparation_id,approved),
    FOREIGN KEY (hospital_id,item_id,preparation_id,workflow_verification_id) REFERENCES hospitalflow_pharmacy.preparations(hospital_id,item_id,id,workflow_verification_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,verified_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (approved=(rejection_reason IS NULL))
);

CREATE TABLE hospitalflow_pharmacy.stock_transactions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    request_id uuid,
    kind hospitalflow_pharmacy.movement_kind NOT NULL,
    business_reference varchar(80) CHECK (business_reference COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$'),
    operated_by_staff_id uuid NOT NULL,
    recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    recorded_xid varchar(32) NOT NULL DEFAULT (pg_current_xact_id()::text),
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,kind,business_reference),
    FOREIGN KEY (hospital_id,request_id) REFERENCES hospitalflow_pharmacy.requests(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,operated_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((kind IN ('ISSUE','RETURN'))=(request_id IS NOT NULL)),
    CHECK (kind NOT IN ('RETURN','DISPOSAL') OR business_reference IS NOT NULL)
);

CREATE TABLE hospitalflow_pharmacy.stock_entries (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    transaction_id uuid NOT NULL,
    line_number integer NOT NULL CHECK (line_number>0),
    batch_id uuid NOT NULL,
    location_id uuid NOT NULL,
    product_id uuid NOT NULL,
    product_revision_id uuid NOT NULL,
    base_unit_id uuid NOT NULL,
    input_unit_id uuid NOT NULL,
    conversion_id uuid,
    input_quantity decimal(24,6) NOT NULL CHECK (input_quantity>0 AND input_quantity<'Infinity'),
    signed_quantity decimal(24,6) NOT NULL CHECK (signed_quantity<>0 AND abs(signed_quantity)<'Infinity'),
    UNIQUE (hospital_id,transaction_id,id),
    UNIQUE (hospital_id,transaction_id,line_number),
    FOREIGN KEY (hospital_id,transaction_id) REFERENCES hospitalflow_pharmacy.stock_transactions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,batch_id,product_id,product_revision_id,base_unit_id) REFERENCES hospitalflow_pharmacy.batches(hospital_id,id,product_id,product_revision_id,base_unit_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,location_id) REFERENCES hospitalflow_pharmacy.stock_locations(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,input_unit_id) REFERENCES hospitalflow_pharmacy.inventory_units(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,product_revision_id,input_unit_id,conversion_id) REFERENCES hospitalflow_pharmacy.unit_conversions(hospital_id,product_revision_id,input_unit_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((conversion_id IS NULL)=(input_unit_id=base_unit_id)),
    CHECK (conversion_id IS NOT NULL OR input_quantity=abs(signed_quantity))
);
CREATE INDEX pharmacy_stock_entries_context_idx ON hospitalflow_pharmacy.stock_entries(hospital_id,batch_id,location_id);

CREATE TABLE hospitalflow_pharmacy.handovers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    request_id uuid NOT NULL,
    item_id uuid NOT NULL UNIQUE,
    preparation_id uuid NOT NULL UNIQUE,
    approved boolean NOT NULL DEFAULT true CHECK (approved),
    transaction_id uuid NOT NULL UNIQUE,
    quantity decimal(24,6) NOT NULL CHECK (quantity>0 AND quantity<'Infinity'),
    issued_by_staff_id uuid NOT NULL,
    receiver_staff_id uuid NOT NULL,
    issued_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    custody_version integer NOT NULL DEFAULT 0 CHECK (custody_version>=0),
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,item_id,id,preparation_id,transaction_id),
    FOREIGN KEY (hospital_id,request_id) REFERENCES hospitalflow_pharmacy.requests(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,item_id,preparation_id,approved) REFERENCES hospitalflow_pharmacy.preparation_verifications(hospital_id,item_id,preparation_id,approved) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,transaction_id) REFERENCES hospitalflow_pharmacy.stock_transactions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,issued_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,receiver_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (issued_by_staff_id<>receiver_staff_id)
);

CREATE TABLE hospitalflow_pharmacy.handover_lines (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    handover_id uuid NOT NULL,
    item_id uuid NOT NULL,
    preparation_id uuid NOT NULL,
    reservation_id uuid NOT NULL UNIQUE,
    transaction_id uuid NOT NULL,
    stock_entry_id uuid NOT NULL UNIQUE,
    UNIQUE (hospital_id,id),
    FOREIGN KEY (hospital_id,item_id,handover_id,preparation_id,transaction_id) REFERENCES hospitalflow_pharmacy.handovers(hospital_id,item_id,id,preparation_id,transaction_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,item_id,preparation_id,reservation_id) REFERENCES hospitalflow_pharmacy.preparation_allocations(hospital_id,item_id,preparation_id,reservation_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,transaction_id,stock_entry_id) REFERENCES hospitalflow_pharmacy.stock_entries(hospital_id,transaction_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_pharmacy.handover_receipts (
    handover_id uuid PRIMARY KEY,
    hospital_id uuid NOT NULL,
    accepted boolean NOT NULL,
    discrepancy hospitalflow_pharmacy.custody_discrepancy,
    received_quantity decimal(24,6) NOT NULL CHECK (received_quantity>=0 AND received_quantity<'Infinity'),
    received_by_staff_id uuid NOT NULL,
    received_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (hospital_id,handover_id) REFERENCES hospitalflow_pharmacy.handovers(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,received_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (accepted=(discrepancy IS NULL))
);

CREATE TABLE hospitalflow_pharmacy.return_receipts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    handover_line_id uuid NOT NULL,
    transaction_id uuid NOT NULL UNIQUE,
    stock_entry_id uuid NOT NULL UNIQUE,
    quantity decimal(24,6) NOT NULL CHECK (quantity>0 AND quantity<'Infinity'),
    condition hospitalflow_pharmacy.return_condition NOT NULL,
    received_by_staff_id uuid NOT NULL,
    received_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (hospital_id,handover_line_id) REFERENCES hospitalflow_pharmacy.handover_lines(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,transaction_id,stock_entry_id) REFERENCES hospitalflow_pharmacy.stock_entries(hospital_id,transaction_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,received_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX pharmacy_return_issue_line_idx ON hospitalflow_pharmacy.return_receipts(hospital_id,handover_line_id);

CREATE TABLE hospitalflow_pharmacy.reconciliations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    batch_id uuid NOT NULL,
    location_id uuid NOT NULL,
    recorded_quantity decimal(24,6) NOT NULL CHECK (recorded_quantity>=0 AND recorded_quantity<'Infinity'),
    counted_quantity decimal(24,6) NOT NULL CHECK (counted_quantity>=0 AND counted_quantity<'Infinity'),
    reserved_at_count decimal(24,6) NOT NULL CHECK (reserved_at_count BETWEEN 0 AND recorded_quantity),
    balance_version integer NOT NULL CHECK (balance_version>=0),
    reason hospitalflow_pharmacy.count_reason NOT NULL,
    replaces_id uuid UNIQUE,
    counted_by_staff_id uuid NOT NULL,
    counted_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    disposition hospitalflow_pharmacy.count_disposition,
    resolved_by_staff_id uuid,
    resolved_at timestamptz(3),
    transaction_id uuid UNIQUE,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,batch_id,location_id,id),
    FOREIGN KEY (hospital_id,batch_id,location_id) REFERENCES hospitalflow_pharmacy.stock_balances(hospital_id,batch_id,location_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,batch_id,location_id,replaces_id) REFERENCES hospitalflow_pharmacy.reconciliations(hospital_id,batch_id,location_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,counted_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,resolved_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,transaction_id) REFERENCES hospitalflow_pharmacy.stock_transactions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (num_nonnulls(disposition,resolved_by_staff_id,resolved_at) IN (0,3)),
    CHECK ((transaction_id IS NOT NULL)=(disposition IS NOT DISTINCT FROM 'ADJUSTED')),
    CHECK (resolved_at IS NULL OR (resolved_at>=counted_at AND resolved_by_staff_id<>counted_by_staff_id)),
    CHECK (replaces_id IS NULL OR replaces_id<>id)
);
CREATE UNIQUE INDEX pharmacy_open_reconciliation ON hospitalflow_pharmacy.reconciliations(hospital_id,batch_id,location_id) WHERE resolved_at IS NULL;


INSERT INTO hospitalflow_workflow.request_categories(code,name,context_kind,requires_verification)
VALUES ('PHARMACY_REQUEST','Pharmacy request','PATIENT',true);

ALTER TABLE hospitalflow_workflow.workflow_events DROP CONSTRAINT workflow_events_domain_source_check;
ALTER TABLE hospitalflow_workflow.workflow_events ADD CONSTRAINT workflow_events_domain_source_check
    CHECK ((request_id IS NULL)=(event_type LIKE 'appointment.%' OR event_type LIKE 'ambulance.%'
        OR event_type LIKE 'emergency.%' OR event_type LIKE 'cleaning.config.%' OR event_type LIKE 'transport.config.%'
        OR event_type LIKE 'equipment.%' OR event_type LIKE 'laboratory.catalog.%' OR event_type LIKE 'radiology.catalog.%'
        OR event_type LIKE 'pharmacy.catalog.%' OR event_type LIKE 'pharmacy.inventory.%'));

CREATE FUNCTION hospitalflow_pharmacy.managed_request(h uuid,request_key uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (SELECT 1 FROM hospitalflow_workflow.service_requests r
        JOIN hospitalflow_workflow.request_categories c ON c.id=r.category_id
        WHERE r.hospital_id=h AND r.id=request_key AND c.code='PHARMACY_REQUEST');
$$;

CREATE FUNCTION hospitalflow_pharmacy.pharmacy_permission(h uuid,staff_key uuid,dept uuid,permission_code text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_coordination.has_staff_permission(h,staff_key,'PHARMACIST',permission_code)
        AND hospitalflow_appointments.in_department(h,staff_key,dept);
$$;

CREATE FUNCTION hospitalflow_pharmacy.authorize(allowed boolean)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF allowed IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'Pharmacy operation denied.' USING ERRCODE='42501';
    END IF;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.require_state(allowed boolean,message text)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF allowed IS DISTINCT FROM true THEN
        RAISE EXCEPTION '%',message USING ERRCODE='23514';
    END IF;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.require_version(actual integer,expected integer)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF actual IS NULL OR expected IS DISTINCT FROM actual THEN
        RAISE EXCEPTION 'Pharmacy version conflict.' USING ERRCODE='40001';
    END IF;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.care_actor(h uuid,encounter_key uuid,dept uuid,roles text[],p text)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_cleaning.staff_actor(h,dept,roles,p);
BEGIN
    PERFORM 1 FROM hospitalflow_care.care_team_assignments a
    WHERE a.hospital_id=h AND a.encounter_id=encounter_key AND a.staff_id=actor AND a.ended_at IS NULL FOR SHARE;
    PERFORM hospitalflow_pharmacy.authorize(FOUND AND hospitalflow_care.can_care(h,encounter_key,'encounter.read.assigned'));
    RETURN actor;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.care_can_read(o hospitalflow_pharmacy.requests,permission_code text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_care.can_care(o.hospital_id,o.encounter_id,'encounter.read.assigned') AND EXISTS (
        SELECT 1 FROM unnest(ARRAY['DOCTOR','NURSE','HEAD_NURSE']) a(role_code)
        WHERE hospitalflow_coordination.has_staff_permission(o.hospital_id,hospitalflow_care.current_staff(o.hospital_id),
            a.role_code,permission_code)
    );
$$;

CREATE FUNCTION hospitalflow_pharmacy.lock_encounter(h uuid,patient_key uuid,encounter_key uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_pharmacy.authorize(hospitalflow_care.current_staff(h) IS NOT NULL);
    PERFORM 1 FROM hospitalflow_care.encounters e
    JOIN hospitalflow_care.patients p ON p.hospital_id=e.hospital_id AND p.id=e.patient_id
    WHERE e.hospital_id=h AND e.id=encounter_key AND e.patient_id=patient_key AND e.status='ACTIVE' AND p.status='ACTIVE'
    FOR UPDATE OF e FOR SHARE OF p;
    PERFORM hospitalflow_pharmacy.require_state(FOUND,'Pharmacy work requires the matching active patient and encounter.');
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.lock_request(h uuid,order_key uuid)
RETURNS hospitalflow_pharmacy.requests LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE o hospitalflow_pharmacy.requests%ROWTYPE;
BEGIN
    SELECT * INTO o FROM hospitalflow_pharmacy.requests WHERE hospital_id=h AND id=order_key;
    PERFORM hospitalflow_pharmacy.authorize(o.id IS NOT NULL AND (
        hospitalflow_pharmacy.care_can_read(o,'pharmacy.request.read')
        OR hospitalflow_pharmacy.pharmacy_permission(h,hospitalflow_care.current_staff(h),o.department_id,'pharmacy.request.read')
    ));
    PERFORM hospitalflow_pharmacy.lock_encounter(h,o.patient_id,o.encounter_id);
    PERFORM hospitalflow_workflow.lock_request(h,o.id);
    SELECT * INTO STRICT o FROM hospitalflow_pharmacy.requests WHERE hospital_id=h AND id=order_key FOR UPDATE;
    RETURN o;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.require_open(o hospitalflow_pharmacy.requests)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_pharmacy.require_state(EXISTS (
        SELECT 1 FROM hospitalflow_workflow.service_requests r WHERE r.hospital_id=o.hospital_id AND r.id=o.id AND r.status='OPEN'
    ),'The pharmacy request is terminal.');
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.get_item(h uuid,item_key uuid)
RETURNS hospitalflow_pharmacy.request_items LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_pharmacy.request_items%ROWTYPE;
BEGIN
    SELECT * INTO i FROM hospitalflow_pharmacy.request_items WHERE hospital_id=h AND id=item_key;
    PERFORM hospitalflow_pharmacy.authorize(i.id IS NOT NULL);
    RETURN i;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.task(i hospitalflow_pharmacy.request_items)
RETURNS hospitalflow_workflow.tasks LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT t FROM hospitalflow_workflow.tasks t WHERE t.hospital_id=i.hospital_id AND t.request_id=i.request_id AND t.id=i.task_id;
$$;

CREATE FUNCTION hospitalflow_pharmacy.touch(o hospitalflow_pharmacy.requests)
RETURNS void LANGUAGE sql SET search_path = pg_catalog, pg_temp AS $$
    UPDATE hospitalflow_pharmacy.requests SET version=version+1 WHERE hospital_id=o.hospital_id AND id=o.id;
$$;

CREATE FUNCTION hospitalflow_pharmacy.pharmacy_actor(o hospitalflow_pharmacy.requests,permission_code text)
RETURNS uuid LANGUAGE sql SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_cleaning.staff_actor(o.hospital_id,o.department_id,ARRAY['PHARMACIST'],permission_code);
$$;

CREATE FUNCTION hospitalflow_pharmacy.read_request_context(h uuid,order_key uuid,permission_code text)
RETURNS hospitalflow_pharmacy.requests LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE o hospitalflow_pharmacy.requests%ROWTYPE;
BEGIN
    SELECT * INTO o FROM hospitalflow_pharmacy.requests WHERE hospital_id=h AND id=order_key;
    PERFORM hospitalflow_pharmacy.authorize(o.id IS NOT NULL AND (
        hospitalflow_pharmacy.care_can_read(o,permission_code)
        OR hospitalflow_pharmacy.pharmacy_permission(h,hospitalflow_care.current_staff(h),o.department_id,permission_code)
    ));
    RETURN o;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.event(
    h uuid,request_key uuid,resource uuid,kind text,facts jsonb DEFAULT '{}'::jsonb
) RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE event_key uuid;
BEGIN
    INSERT INTO hospitalflow_workflow.workflow_events(hospital_id,request_id,resource_id,actor_auth_user_id,event_type,details)
    VALUES(h,request_key,resource,hospitalflow_iam.auth_subject(),'pharmacy.'||kind,
        facts||jsonb_build_object('transaction',pg_current_xact_id()::text)) RETURNING id INTO event_key;
    INSERT INTO hospitalflow_workflow.outbox(event_id,hospital_id,event_type,payload)
    VALUES(event_key,h,'pharmacy.'||kind,jsonb_strip_nulls(jsonb_build_object('requestId',request_key,'resourceId',resource)));
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.workflow_manager(r hospitalflow_workflow.service_requests,permission_code text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN permission_code='workflow.task.cancel' THEN
        hospitalflow_pharmacy.pharmacy_permission(r.hospital_id,hospitalflow_care.current_staff(r.hospital_id),
            r.destination_department_id,'pharmacy.request.review')
        OR (hospitalflow_coordination.has_staff_permission(r.hospital_id,hospitalflow_care.current_staff(r.hospital_id),'DOCTOR','pharmacy.request.cancel')
            AND hospitalflow_appointments.in_department(r.hospital_id,hospitalflow_care.current_staff(r.hospital_id),r.source_department_id)
            AND hospitalflow_care.can_care(r.hospital_id,r.encounter_id,'encounter.read.assigned'))
        ELSE hospitalflow_pharmacy.pharmacy_permission(r.hospital_id,hospitalflow_care.current_staff(r.hospital_id),r.destination_department_id,
            CASE permission_code
                WHEN 'workflow.task.assign' THEN 'pharmacy.request.assign'
                WHEN 'workflow.task.reassign' THEN 'pharmacy.request.assign'
                WHEN 'workflow.task.dependency.manage' THEN 'pharmacy.request.review'
                WHEN 'workflow.task.verify' THEN 'pharmacy.preparation.verify'
                WHEN 'workflow.request.complete' THEN 'pharmacy.request.complete'
                WHEN 'workflow.request.cancel' THEN 'pharmacy.request.complete'
            END) END;
$$;

CREATE OR REPLACE FUNCTION hospitalflow_cleaning.require_generic_request(h uuid, request_key uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_cleaning.authorize(NOT hospitalflow_cleaning.managed_request(h,request_key)
        AND NOT hospitalflow_transport.managed_request(h,request_key)
        AND NOT hospitalflow_equipment.managed_request(h,request_key)
        AND NOT hospitalflow_laboratory.managed_request(h,request_key)
        AND NOT hospitalflow_radiology.managed_request(h,request_key)
        AND NOT hospitalflow_pharmacy.managed_request(h,request_key));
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
            OR (c.code = 'PHARMACY_REQUEST' AND c.context_kind = 'PATIENT'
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
          AND NOT hospitalflow_pharmacy.managed_request(h,r.id)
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
          AND NOT hospitalflow_pharmacy.managed_request(h,r.id)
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
        WHEN hospitalflow_pharmacy.managed_request(r.hospital_id,r.id)
        THEN hospitalflow_pharmacy.workflow_manager(r,permission)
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
        WHEN hospitalflow_pharmacy.managed_request(r.hospital_id,r.id)
        THEN hospitalflow_pharmacy.pharmacy_permission(r.hospital_id,staff_key,t.department_id,'pharmacy.preparation.record')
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
        WHEN hospitalflow_pharmacy.managed_request(r.hospital_id,r.id)
        THEN hospitalflow_pharmacy.pharmacy_permission(r.hospital_id,hospitalflow_care.current_staff(r.hospital_id),
            r.destination_department_id,CASE WHEN generic_permission='workflow.task.execute' THEN 'pharmacy.preparation.record'
                ELSE 'pharmacy.request.accept' END)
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
                ) OR EXISTS (
                    SELECT 1 FROM hospitalflow_pharmacy.request_items i WHERE i.hospital_id=r.hospital_id
                        AND i.request_id=r.id AND i.task_id=t.id AND i.disposed_at IS NOT NULL
                ))))
           OR EXISTS (SELECT 1 FROM hospitalflow_workflow.task_escalations x WHERE x.hospital_id = r.hospital_id AND x.task_id = t.id AND x.resolved_at IS NULL)
           OR EXISTS (SELECT 1 FROM hospitalflow_workflow.task_assignments a WHERE a.hospital_id = r.hospital_id AND a.task_id = t.id AND a.ended_at IS NULL)
           OR EXISTS (SELECT 1 FROM hospitalflow_workflow.task_verifications v WHERE v.hospital_id = r.hospital_id AND v.task_id = t.id AND v.status = 'PENDING'))
    );
$$;

CREATE FUNCTION hospitalflow_pharmacy.guard_task()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT hospitalflow_pharmacy.managed_request(NEW.hospital_id,NEW.request_id) THEN RETURN NEW; END IF;
    PERFORM hospitalflow_pharmacy.require_state(left(NEW.code,6)='PHARM_' AND NEW.required AND NEW.requires_verification
        AND EXISTS (SELECT 1 FROM hospitalflow_pharmacy.requests r WHERE r.hospital_id=NEW.hospital_id
            AND r.id=NEW.request_id AND r.department_id=NEW.department_id),'Invalid pharmacy workflow task.');
    IF NEW.status='CANCELLED' THEN
        PERFORM hospitalflow_pharmacy.require_state(EXISTS (SELECT 1 FROM hospitalflow_pharmacy.request_items i
            WHERE i.hospital_id=NEW.hospital_id AND i.request_id=NEW.request_id AND i.task_id=NEW.id AND i.disposed_at IS NOT NULL),
            'An explicit pharmacy item disposition is required.');
    ELSIF NEW.status='COMPLETED' THEN
        PERFORM hospitalflow_pharmacy.require_state(EXISTS (SELECT 1 FROM hospitalflow_pharmacy.request_items i
            JOIN hospitalflow_pharmacy.handovers h ON h.hospital_id=i.hospital_id AND h.item_id=i.id
            JOIN hospitalflow_pharmacy.handover_receipts c ON c.hospital_id=h.hospital_id AND c.handover_id=h.id AND c.accepted
            WHERE i.hospital_id=NEW.hospital_id AND i.request_id=NEW.request_id AND i.task_id=NEW.id),
            'Exact accepted pharmacy custody evidence is required.');
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER pharmacy_task_guard BEFORE INSERT OR UPDATE ON hospitalflow_workflow.tasks
FOR EACH ROW EXECUTE FUNCTION hospitalflow_pharmacy.guard_task();

CREATE FUNCTION hospitalflow_pharmacy.professional(r hospitalflow_pharmacy.requests,i hospitalflow_pharmacy.request_items,permission_code text)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_pharmacy.pharmacy_actor(r,permission_code);
BEGIN
    PERFORM 1 FROM hospitalflow_pharmacy.product_revisions v
    JOIN hospitalflow_care.professional_specializations s ON s.hospital_id=v.hospital_id AND s.id=v.specialization_id AND s.active
    JOIN hospitalflow_care.staff_specializations x ON x.hospital_id=s.hospital_id AND x.specialization_id=s.id AND x.ended_at IS NULL
    WHERE v.hospital_id=r.hospital_id AND v.id=i.product_revision_id AND x.staff_id=actor FOR SHARE OF s,x;
    PERFORM hospitalflow_pharmacy.authorize(FOUND);
    RETURN actor;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.assigned_actor(r hospitalflow_pharmacy.requests,i hospitalflow_pharmacy.request_items,permission_code text)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_pharmacy.professional(r,i,permission_code);
BEGIN
    PERFORM hospitalflow_pharmacy.authorize(EXISTS (
        SELECT 1 FROM hospitalflow_workflow.task_assignments a WHERE a.hospital_id=r.hospital_id
            AND a.task_id=i.task_id AND a.staff_id=actor AND a.status='ACCEPTED' AND a.ended_at IS NULL
    ));
    RETURN actor;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.unit_places(h uuid,unit_key uuid)
RETURNS integer LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT u.decimal_places::integer FROM hospitalflow_pharmacy.inventory_units u WHERE u.hospital_id=h AND u.id=unit_key;
$$;

CREATE FUNCTION hospitalflow_pharmacy.parse_quantity(input_value text,places integer,positive_only boolean)
RETURNS numeric LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE parsed numeric;
BEGIN
    PERFORM hospitalflow_pharmacy.require_state(places BETWEEN 0 AND 6 AND input_value COLLATE "C" ~ '^[0-9]{1,18}(\.[0-9]{1,6})?$'
        AND length(split_part(input_value,'.',2))<=places,'Use an exact nonnegative decimal within the configured unit precision.');
    parsed := input_value::numeric;
    PERFORM hospitalflow_pharmacy.require_state(NOT positive_only OR parsed>0,'A stock movement or order requires a positive quantity.');
    RETURN parsed;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.convert_quantity(h uuid,revision_key uuid,base_key uuid,input_key uuid,input_value text)
RETURNS TABLE(input_quantity numeric,base_quantity numeric,conversion_id uuid)
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE factor_value numeric := 1;
    places integer := hospitalflow_pharmacy.unit_places(h,base_key);
BEGIN
    input_quantity := hospitalflow_pharmacy.parse_quantity(input_value,hospitalflow_pharmacy.unit_places(h,input_key),true);
    IF input_key<>base_key THEN
        SELECT c.id,c.factor INTO conversion_id,factor_value FROM hospitalflow_pharmacy.unit_conversions c
        WHERE c.hospital_id=h AND c.product_revision_id=revision_key AND c.base_unit_id=base_key AND c.input_unit_id=input_key;
    END IF;
    base_quantity := input_quantity*factor_value;
    PERFORM hospitalflow_pharmacy.require_state(base_quantity>0 AND base_quantity<1000000000000000000
        AND base_quantity=trunc(base_quantity,places),'The exact converted quantity must fit the product base unit.');
    RETURN NEXT;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.quantity_consistent(h uuid,base_key uuid,input_key uuid,input_quantity numeric,
    base_quantity numeric,conversion_key uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT input_quantity=trunc(input_quantity,hospitalflow_pharmacy.unit_places(h,input_key))
        AND base_quantity=trunc(base_quantity,hospitalflow_pharmacy.unit_places(h,base_key))
        AND base_quantity=input_quantity*CASE WHEN conversion_key IS NULL THEN 1 ELSE
            (SELECT c.factor FROM hospitalflow_pharmacy.unit_conversions c WHERE c.hospital_id=h AND c.id=conversion_key) END;
$$;


CREATE FUNCTION hospitalflow_pharmacy.configure_unit(h uuid,code_value text,label_value text,places integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_cleaning.staff_actor(h,NULL,ARRAY['HOSPITAL_ADMIN'],'pharmacy.catalog.manage');
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'pharmacy_unit',retry_key,jsonb_build_array(code_value,label_value,places));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_pharmacy.require_state(places BETWEEN 0 AND 6,'Inventory precision must be between zero and six.');
    INSERT INTO hospitalflow_pharmacy.inventory_units(hospital_id,code,label,decimal_places,configured_by_staff_id)
    VALUES(h,code_value,label_value,places,actor) RETURNING id INTO result;
    PERFORM hospitalflow_pharmacy.event(h,NULL,result,'catalog.unit_configured');
    RETURN hospitalflow_workflow.retain_result(h,'pharmacy_unit',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.configure_product(h uuid,code_value text,base_key uuid,enabled boolean,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_cleaning.staff_actor(h,NULL,ARRAY['HOSPITAL_ADMIN'],'pharmacy.catalog.manage');
    p hospitalflow_pharmacy.products%ROWTYPE;
    result uuid;
BEGIN
    SELECT * INTO p FROM hospitalflow_pharmacy.products WHERE hospital_id=h AND code=code_value FOR UPDATE;
    result := hospitalflow_workflow.claim(h,'pharmacy_product',retry_key,jsonb_build_array(code_value,base_key,enabled,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_pharmacy.require_version(COALESCE(p.version,0),expected);
    PERFORM hospitalflow_pharmacy.require_state(hospitalflow_pharmacy.unit_places(h,base_key) IS NOT NULL AND enabled IS NOT NULL
        AND (p.id IS NULL OR p.base_unit_id=base_key),'A product requires its immutable local base unit.');
    IF p.id IS NULL THEN
        INSERT INTO hospitalflow_pharmacy.products(hospital_id,base_unit_id,code,active,created_by_staff_id)
        VALUES(h,base_key,code_value,enabled,actor) RETURNING * INTO p;
    ELSE
        UPDATE hospitalflow_pharmacy.products SET active=enabled,version=version+1 WHERE id=p.id RETURNING * INTO p;
    END IF;
    PERFORM hospitalflow_pharmacy.event(h,NULL,p.id,'catalog.product_configured',jsonb_build_object('active',enabled,'version',p.version));
    RETURN hospitalflow_workflow.retain_result(h,'pharmacy_product',retry_key,p.id);
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.publish_product(h uuid,product_key uuid,label_value text,form_value text,strength_value text,
    ingredient_key text,source_value text,source_key text,specialization_key uuid,conversion_values jsonb,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_cleaning.staff_actor(h,NULL,ARRAY['HOSPITAL_ADMIN'],'pharmacy.catalog.manage');
    p hospitalflow_pharmacy.products%ROWTYPE;
    prior hospitalflow_pharmacy.product_revisions%ROWTYPE;
    definition jsonb;
    input_key uuid;
    multiplier numeric;
    result uuid;
BEGIN
    SELECT * INTO p FROM hospitalflow_pharmacy.products WHERE hospital_id=h AND id=product_key FOR UPDATE;
    PERFORM hospitalflow_pharmacy.authorize(p.id IS NOT NULL);
    result := hospitalflow_workflow.claim(h,'pharmacy_publish',retry_key,jsonb_build_array(product_key,label_value,form_value,strength_value,
        ingredient_key,source_value,source_key,specialization_key,conversion_values,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_pharmacy.require_version(p.version,expected);
    SELECT * INTO prior FROM hospitalflow_pharmacy.product_revisions WHERE hospital_id=h AND product_id=p.id ORDER BY revision DESC LIMIT 1;
    PERFORM hospitalflow_pharmacy.require_state(p.active AND (prior.id IS NULL
        OR (prior.form_code=form_value AND prior.strength_label=strength_value AND prior.ingredient_reference IS NOT DISTINCT FROM ingredient_key)),
        'Publish the same product identity. A different form, strength or ingredient needs a distinct product.');
    PERFORM 1 FROM hospitalflow_care.professional_specializations s WHERE s.hospital_id=h AND s.id=specialization_key AND s.active FOR SHARE;
    PERFORM hospitalflow_pharmacy.require_state(FOUND,'An active local pharmacy specialization is required.');
    PERFORM hospitalflow_pharmacy.require_state(jsonb_typeof(conversion_values)='array','Inventory conversions must be a JSON array.');
    PERFORM hospitalflow_pharmacy.require_state(jsonb_array_length(conversion_values)<=16,'Too many conversions.');
    INSERT INTO hospitalflow_pharmacy.product_revisions(hospital_id,product_id,base_unit_id,revision,display_name,form_code,
        strength_label,ingredient_reference,source_code,source_reference,specialization_id,published_by_staff_id)
    VALUES(h,p.id,p.base_unit_id,COALESCE(prior.revision,0)+1,label_value,form_value,strength_value,ingredient_key,
        source_value,source_key,specialization_key,actor) RETURNING id INTO result;
    FOR definition IN SELECT value FROM jsonb_array_elements(conversion_values) LOOP
        PERFORM hospitalflow_pharmacy.require_state(jsonb_typeof(definition)='object'
            AND definition-ARRAY['unitId','kind','factor']='{}'::jsonb AND jsonb_typeof(definition->'unitId')='string'
            AND definition->>'unitId' COLLATE "C" ~ '^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$'
            AND definition->>'kind' IN ('PACKAGE','DISPENSING') AND jsonb_typeof(definition->'factor')='string','Invalid conversion definition.');
        input_key := (definition->>'unitId')::uuid;
        multiplier := hospitalflow_pharmacy.parse_quantity(definition->>'factor',6,true);
        PERFORM hospitalflow_pharmacy.require_state(input_key<>p.base_unit_id AND hospitalflow_pharmacy.unit_places(h,input_key) IS NOT NULL,
            'Select a distinct local package or dispensing unit.');
        INSERT INTO hospitalflow_pharmacy.unit_conversions(hospital_id,product_revision_id,base_unit_id,input_unit_id,kind,factor)
        VALUES(h,result,p.base_unit_id,input_key,(definition->>'kind')::hospitalflow_pharmacy.conversion_kind,multiplier);
    END LOOP;
    UPDATE hospitalflow_pharmacy.products SET version=version+1 WHERE id=p.id;
    PERFORM hospitalflow_pharmacy.event(h,NULL,result,'catalog.revision_published',jsonb_build_object('productId',p.id,'revision',COALESCE(prior.revision,0)+1));
    RETURN hospitalflow_workflow.retain_result(h,'pharmacy_publish',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.configure_location(h uuid,dept uuid,room_key uuid,code_value text,label_value text,
    kind_value hospitalflow_pharmacy.location_kind,enabled boolean,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_equipment.actor(h,dept,ARRAY['HOSPITAL_ADMIN','DEPARTMENT_ADMIN'],'pharmacy.stock.location.manage');
    l hospitalflow_pharmacy.stock_locations%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_equipment.lock_department(h,dept);
    SELECT * INTO l FROM hospitalflow_pharmacy.stock_locations WHERE hospital_id=h AND department_id=dept AND code=code_value FOR UPDATE;
    result := hospitalflow_workflow.claim(h,'pharmacy_location',retry_key,jsonb_build_array(dept,room_key,code_value,label_value,kind_value,enabled,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_pharmacy.require_version(COALESCE(l.version,0),expected);
    PERFORM hospitalflow_pharmacy.require_state(enabled IS NOT NULL AND kind_value IS NOT NULL
        AND (l.id IS NULL OR (l.room_id IS NOT DISTINCT FROM room_key AND l.kind=kind_value)),
        'A stock location keeps its room and kind.');
    IF room_key IS NOT NULL THEN
        PERFORM hospitalflow_pharmacy.require_state((hospitalflow_transport.location(h,room_key)).department_id=dept,
            'Select an active room in the location department.');
    END IF;
    IF l.id IS NULL THEN
        INSERT INTO hospitalflow_pharmacy.stock_locations(hospital_id,department_id,room_id,code,label,kind,active,configured_by_staff_id)
        VALUES(h,dept,room_key,code_value,label_value,kind_value,enabled,actor) RETURNING * INTO l;
    ELSE
        PERFORM hospitalflow_pharmacy.require_state(enabled OR (NOT EXISTS (
            SELECT 1 FROM hospitalflow_pharmacy.stock_balances b WHERE b.hospital_id=h AND b.location_id=l.id AND b.reserved>0
        ) AND NOT EXISTS (
            SELECT 1 FROM hospitalflow_pharmacy.reconciliations c WHERE c.hospital_id=h AND c.location_id=l.id AND c.resolved_at IS NULL
        )),'Stock locations with active reservations or reconciliation cannot be deactivated.');
        UPDATE hospitalflow_pharmacy.stock_locations SET label=label_value,active=enabled,version=version+1 WHERE id=l.id RETURNING * INTO l;
    END IF;
    PERFORM hospitalflow_pharmacy.event(h,NULL,l.id,'inventory.location_configured',jsonb_build_object('active',enabled,'version',l.version));
    RETURN hospitalflow_workflow.retain_result(h,'pharmacy_location',retry_key,l.id);
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.register_batch(h uuid,dept uuid,revision_key uuid,lot_value text,expiry_date date,
    provenance_value text,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_cleaning.staff_actor(h,dept,ARRAY['PHARMACIST'],'pharmacy.batch.register');
    v hospitalflow_pharmacy.product_revisions%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_equipment.lock_department(h,dept);
    SELECT * INTO v FROM hospitalflow_pharmacy.product_revisions WHERE hospital_id=h AND id=revision_key;
    PERFORM hospitalflow_pharmacy.authorize(v.id IS NOT NULL);
    result := hospitalflow_workflow.claim(h,'pharmacy_batch_register',retry_key,jsonb_build_array(dept,revision_key,lot_value,expiry_date,provenance_value));
    IF result IS NOT NULL THEN RETURN result; END IF;
    INSERT INTO hospitalflow_pharmacy.batches(hospital_id,product_id,product_revision_id,base_unit_id,steward_department_id,lot_code,
        provenance_reference,expires_on,registered_by_staff_id)
    VALUES(h,v.product_id,v.id,v.base_unit_id,dept,lot_value,provenance_value,expiry_date,actor) RETURNING id INTO result;
    PERFORM hospitalflow_pharmacy.event(h,NULL,result,'inventory.batch_registered',jsonb_build_object('productRevisionId',v.id));
    RETURN hospitalflow_workflow.retain_result(h,'pharmacy_batch_register',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.get_location(h uuid,location_key uuid)
RETURNS hospitalflow_pharmacy.stock_locations LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE l hospitalflow_pharmacy.stock_locations%ROWTYPE;
BEGIN
    SELECT * INTO l FROM hospitalflow_pharmacy.stock_locations WHERE hospital_id=h AND id=location_key;
    PERFORM hospitalflow_pharmacy.authorize(l.id IS NOT NULL);
    RETURN l;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.get_batch(h uuid,batch_key uuid)
RETURNS hospitalflow_pharmacy.batches LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE b hospitalflow_pharmacy.batches%ROWTYPE;
BEGIN
    SELECT * INTO b FROM hospitalflow_pharmacy.batches WHERE hospital_id=h AND id=batch_key;
    PERFORM hospitalflow_pharmacy.authorize(b.id IS NOT NULL);
    RETURN b;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.location_actor(l hospitalflow_pharmacy.stock_locations,permission_code text)
RETURNS uuid LANGUAGE sql SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_cleaning.staff_actor(l.hospital_id,l.department_id,ARRAY['PHARMACIST'],permission_code);
$$;

CREATE FUNCTION hospitalflow_pharmacy.lock_locations(h uuid,keys uuid[])
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE l hospitalflow_pharmacy.stock_locations%ROWTYPE;
BEGIN
    -- Serializes the choice of lots at a location and makes stale snapshots retry.
    PERFORM 1 FROM hospitalflow.hospitals WHERE id=h AND status='ACTIVE' FOR SHARE;
    PERFORM hospitalflow_pharmacy.authorize(FOUND);
    FOR l IN SELECT * FROM hospitalflow_pharmacy.stock_locations s WHERE s.hospital_id=h AND s.id=ANY(keys) ORDER BY s.id FOR UPDATE
    LOOP
        PERFORM hospitalflow_pharmacy.require_state(l.active,'An active stock location is required.');
        PERFORM hospitalflow_equipment.lock_department(h,l.department_id);
        IF l.room_id IS NOT NULL THEN
            PERFORM hospitalflow_pharmacy.require_state((hospitalflow_transport.location(h,l.room_id)).department_id=l.department_id,
                'Stock location topology changed.');
        END IF;
        UPDATE hospitalflow_pharmacy.stock_locations SET version=version+1 WHERE id=l.id;
    END LOOP;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.lock_batch(h uuid,batch_key uuid)
RETURNS hospitalflow_pharmacy.batches LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE b hospitalflow_pharmacy.batches%ROWTYPE;
BEGIN
    SELECT * INTO b FROM hospitalflow_pharmacy.batches WHERE hospital_id=h AND id=batch_key FOR UPDATE;
    PERFORM hospitalflow_pharmacy.authorize(b.id IS NOT NULL);
    RETURN b;
END;
$$;
CREATE FUNCTION hospitalflow_pharmacy.lock_balance(h uuid,batch_key uuid,location_key uuid)
RETURNS hospitalflow_pharmacy.stock_balances LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE b hospitalflow_pharmacy.stock_balances%ROWTYPE;
BEGIN
    SELECT * INTO b FROM hospitalflow_pharmacy.stock_balances WHERE hospital_id=h AND batch_id=batch_key AND location_id=location_key FOR UPDATE;
    PERFORM hospitalflow_pharmacy.require_state(b.batch_id IS NOT NULL,'The batch requires a recorded balance at this location.');
    RETURN b;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.stock_status(b hospitalflow_pharmacy.batches,l hospitalflow_pharmacy.stock_locations)
RETURNS text LANGUAGE sql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE
        WHEN EXISTS (SELECT 1 FROM hospitalflow_pharmacy.batch_restrictions r WHERE r.hospital_id=b.hospital_id AND r.batch_id=b.id AND r.reason='RECALL' AND r.cleared_at IS NULL) THEN 'RECALLED'
        WHEN l.kind='QUARANTINE' OR EXISTS (SELECT 1 FROM hospitalflow_pharmacy.batch_restrictions r WHERE r.hospital_id=b.hospital_id AND r.batch_id=b.id AND r.reason='QUARANTINE' AND r.cleared_at IS NULL) THEN 'QUARANTINED'
        WHEN b.expires_on IS NULL THEN 'UNKNOWN_EXPIRY'
        WHEN b.expires_on<=(clock_timestamp() AT TIME ZONE (SELECT h.timezone FROM hospitalflow.hospitals h WHERE h.id=b.hospital_id))::date
            OR EXISTS (SELECT 1 FROM hospitalflow_pharmacy.batch_restrictions r WHERE r.hospital_id=b.hospital_id AND r.batch_id=b.id AND r.reason='EXPIRATION' AND r.cleared_at IS NULL) THEN 'EXPIRED'
        WHEN EXISTS (SELECT 1 FROM hospitalflow_pharmacy.batch_restrictions r WHERE r.hospital_id=b.hospital_id AND r.batch_id=b.id AND r.cleared_at IS NULL) THEN 'RESTRICTED'
        WHEN EXISTS (SELECT 1 FROM hospitalflow_pharmacy.reconciliations x WHERE x.hospital_id=b.hospital_id AND x.batch_id=b.id
            AND x.location_id=l.id AND x.resolved_at IS NULL) THEN 'COUNT_PENDING'
        WHEN NOT l.active OR NOT EXISTS (SELECT 1 FROM hospitalflow_org.departments d WHERE d.hospital_id=l.hospital_id AND d.id=l.department_id AND d.status='ACTIVE')
            OR (l.room_id IS NOT NULL AND NOT EXISTS (
                SELECT 1 FROM hospitalflow_org.room_assignments a
                JOIN hospitalflow_org.rooms r ON r.hospital_id=a.hospital_id AND r.id=a.room_id AND r.status='ACTIVE'
                JOIN hospitalflow_org.floors f ON f.hospital_id=r.hospital_id AND f.id=r.floor_id AND f.status='ACTIVE'
                JOIN hospitalflow_org.buildings g ON g.hospital_id=f.hospital_id AND g.id=f.building_id AND g.status='ACTIVE'
                WHERE a.hospital_id=l.hospital_id AND a.room_id=l.room_id AND a.department_id=l.department_id
                  AND (a.ward_id IS NULL OR EXISTS (SELECT 1 FROM hospitalflow_org.wards w
                    WHERE w.hospital_id=a.hospital_id AND w.id=a.ward_id AND w.department_id=a.department_id AND w.status='ACTIVE'))
            )) THEN 'LOCATION_UNAVAILABLE'
        ELSE 'ELIGIBLE' END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.require_no_open_count(h uuid,batch_key uuid,location_key uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_pharmacy.require_state(NOT EXISTS (
        SELECT 1 FROM hospitalflow_pharmacy.reconciliations c WHERE c.hospital_id=h AND c.batch_id=batch_key
            AND c.location_id=location_key AND c.resolved_at IS NULL),
        'Resolve the pending inventory count before stock movement.');
END;
$$;


CREATE FUNCTION hospitalflow_pharmacy.open_movement(h uuid,request_key uuid,kind_value hospitalflow_pharmacy.movement_kind,
    reference_value text,actor uuid)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE result uuid;
BEGIN
    INSERT INTO hospitalflow_pharmacy.stock_transactions(hospital_id,request_id,kind,business_reference,operated_by_staff_id)
    VALUES(h,request_key,kind_value,reference_value,actor) RETURNING id INTO result;
    RETURN result;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.add_stock_line(b hospitalflow_pharmacy.batches,tx_key uuid,line_no integer,location_key uuid,
    base_delta numeric,input_key uuid,input_qty numeric,conversion_key uuid)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE result uuid;
BEGIN
    INSERT INTO hospitalflow_pharmacy.stock_entries(hospital_id,transaction_id,line_number,batch_id,location_id,
        product_id,product_revision_id,base_unit_id,input_unit_id,conversion_id,input_quantity,signed_quantity)
    VALUES(b.hospital_id,tx_key,line_no,b.id,location_key,b.product_id,b.product_revision_id,b.base_unit_id,
        input_key,conversion_key,input_qty,base_delta) RETURNING id INTO result;
    RETURN result;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.project_stock_entry()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_pharmacy.require_state(EXISTS (SELECT 1 FROM hospitalflow_pharmacy.stock_transactions t
        WHERE t.hospital_id=NEW.hospital_id AND t.id=NEW.transaction_id AND t.recorded_xid=pg_current_xact_id()::text),
        'Stock entries must be committed with the movement that created them.');
    PERFORM hospitalflow_pharmacy.require_state(hospitalflow_pharmacy.quantity_consistent(NEW.hospital_id,NEW.base_unit_id,
        NEW.input_unit_id,NEW.input_quantity,abs(NEW.signed_quantity),NEW.conversion_id),'Stock entry must retain exact unit semantics.');
    INSERT INTO hospitalflow_pharmacy.stock_balances(hospital_id,batch_id,location_id)
    VALUES(NEW.hospital_id,NEW.batch_id,NEW.location_id) ON CONFLICT DO NOTHING;
    UPDATE hospitalflow_pharmacy.stock_balances SET on_hand=on_hand+NEW.signed_quantity,version=version+1
    WHERE hospital_id=NEW.hospital_id AND batch_id=NEW.batch_id AND location_id=NEW.location_id;
    RETURN NEW;
END;
$$;
CREATE TRIGGER pharmacy_stock_entry_projection AFTER INSERT ON hospitalflow_pharmacy.stock_entries
FOR EACH ROW EXECUTE FUNCTION hospitalflow_pharmacy.project_stock_entry();

CREATE FUNCTION hospitalflow_pharmacy.project_reservation()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE approved_quantity numeric;
    batch hospitalflow_pharmacy.batches%ROWTYPE;
    location hospitalflow_pharmacy.stock_locations%ROWTYPE;
    amount numeric;
BEGIN
    IF TG_OP='INSERT' THEN
        SELECT i.base_quantity INTO STRICT approved_quantity FROM hospitalflow_pharmacy.request_items i
        JOIN hospitalflow_pharmacy.item_reviews v ON v.hospital_id=i.hospital_id AND v.item_id=i.id AND v.decision='APPROVED'
        WHERE i.hospital_id=NEW.hospital_id AND i.id=NEW.item_id AND i.disposed_at IS NULL FOR UPDATE OF i;
        SELECT * INTO STRICT batch FROM hospitalflow_pharmacy.batches WHERE hospital_id=NEW.hospital_id AND id=NEW.batch_id;
        SELECT * INTO STRICT location FROM hospitalflow_pharmacy.stock_locations WHERE hospital_id=NEW.hospital_id AND id=NEW.location_id;
        PERFORM hospitalflow_pharmacy.require_state(NEW.ended_at IS NULL AND NEW.safety_generation=batch.safety_generation
            AND hospitalflow_pharmacy.stock_status(batch,location)='ELIGIBLE'
            AND NEW.quantity=trunc(NEW.quantity,hospitalflow_pharmacy.unit_places(NEW.hospital_id,NEW.base_unit_id))
            AND (SELECT sum(x.quantity) FROM hospitalflow_pharmacy.stock_reservations x
                WHERE x.hospital_id=NEW.hospital_id AND x.item_id=NEW.item_id AND x.ended_at IS NULL)<=approved_quantity,
            'The reservation must be eligible and within the authorized item quantity.');
        amount := NEW.quantity;
    ELSE
        amount := -OLD.quantity;
    END IF;
    UPDATE hospitalflow_pharmacy.stock_balances SET reserved=reserved+amount,version=version+1
    WHERE hospital_id=NEW.hospital_id AND batch_id=NEW.batch_id AND location_id=NEW.location_id;
    PERFORM hospitalflow_pharmacy.require_state(FOUND,'A projection is required for the reserved stock.');
    RETURN NEW;
END;
$$;
CREATE TRIGGER pharmacy_reservation_projection AFTER INSERT OR UPDATE OF ended_at ON hospitalflow_pharmacy.stock_reservations
FOR EACH ROW EXECUTE FUNCTION hospitalflow_pharmacy.project_reservation();

CREATE FUNCTION hospitalflow_pharmacy.guard_movement()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE line_count integer;
    positive_lines integer;
    negative_lines integer;
    batch_count integer;
    location_count integer;
    net_amount numeric;
BEGIN
    SELECT count(*),count(*) FILTER (WHERE e.signed_quantity>0),count(*) FILTER (WHERE e.signed_quantity<0),
        count(DISTINCT e.batch_id),count(DISTINCT e.location_id),sum(e.signed_quantity)
    INTO line_count,positive_lines,negative_lines,batch_count,location_count,net_amount
    FROM hospitalflow_pharmacy.stock_entries e WHERE e.hospital_id=NEW.hospital_id AND e.transaction_id=NEW.id;
    CASE NEW.kind
        WHEN 'RECEIPT' THEN
            PERFORM hospitalflow_pharmacy.require_state(line_count=1 AND positive_lines=1,'Receipt requires one positive entry.');
        WHEN 'TRANSFER' THEN
            PERFORM hospitalflow_pharmacy.require_state(line_count=2 AND positive_lines=1 AND negative_lines=1
                AND batch_count=1 AND location_count=2 AND net_amount=0,'A transfer requires two balanced legs for the same batch.');
        WHEN 'DISPOSAL' THEN
            PERFORM hospitalflow_pharmacy.require_state(line_count=1 AND negative_lines=1 AND EXISTS (
                SELECT 1 FROM hospitalflow_pharmacy.stock_entries e
                JOIN hospitalflow_pharmacy.stock_locations l ON l.hospital_id=e.hospital_id AND l.id=e.location_id AND l.kind='QUARANTINE'
                WHERE e.hospital_id=NEW.hospital_id AND e.transaction_id=NEW.id
            ),'A reported disposal requires one quarantine debit.');
        WHEN 'ISSUE' THEN
            PERFORM hospitalflow_pharmacy.require_state(line_count>0 AND line_count=negative_lines AND EXISTS (
                SELECT 1 FROM hospitalflow_pharmacy.handovers h
                JOIN hospitalflow_pharmacy.preparations p ON p.hospital_id=h.hospital_id AND p.item_id=h.item_id AND p.id=h.preparation_id
                WHERE h.hospital_id=NEW.hospital_id AND h.transaction_id=NEW.id AND h.request_id=NEW.request_id
                    AND p.request_id=h.request_id AND h.quantity=p.quantity AND h.quantity=-net_amount
                    AND line_count=(SELECT count(*) FROM hospitalflow_pharmacy.preparation_allocations a
                        WHERE a.hospital_id=p.hospital_id AND a.item_id=p.item_id AND a.preparation_id=p.id)
                    AND line_count=(SELECT count(*) FROM hospitalflow_pharmacy.handover_lines v
                        JOIN hospitalflow_pharmacy.stock_entries e ON e.hospital_id=v.hospital_id AND e.transaction_id=v.transaction_id AND e.id=v.stock_entry_id
                        JOIN hospitalflow_pharmacy.stock_reservations s ON s.hospital_id=v.hospital_id AND s.item_id=v.item_id AND s.id=v.reservation_id
                        WHERE v.hospital_id=h.hospital_id AND v.handover_id=h.id AND s.end_reason='ISSUED'
                            AND s.batch_id=e.batch_id AND s.location_id=e.location_id AND s.quantity=-e.signed_quantity)
            ),'Every issue debit must match the exact prepared allocation and custody record.');
        WHEN 'RETURN' THEN
            PERFORM hospitalflow_pharmacy.require_state(line_count=1 AND positive_lines=1 AND EXISTS (
                SELECT 1 FROM hospitalflow_pharmacy.return_receipts x
                JOIN hospitalflow_pharmacy.stock_entries e ON e.hospital_id=x.hospital_id AND e.transaction_id=x.transaction_id AND e.id=x.stock_entry_id
                JOIN hospitalflow_pharmacy.stock_locations l ON l.hospital_id=e.hospital_id AND l.id=e.location_id AND l.kind='QUARANTINE'
                JOIN hospitalflow_pharmacy.handover_lines y ON y.hospital_id=x.hospital_id AND y.id=x.handover_line_id
                JOIN hospitalflow_pharmacy.stock_entries origin ON origin.hospital_id=y.hospital_id AND origin.transaction_id=y.transaction_id AND origin.id=y.stock_entry_id
                JOIN hospitalflow_pharmacy.handovers h ON h.hospital_id=y.hospital_id AND h.id=y.handover_id AND h.request_id=NEW.request_id
                WHERE x.hospital_id=NEW.hospital_id AND x.transaction_id=NEW.id AND x.quantity=e.signed_quantity AND origin.batch_id=e.batch_id
                    AND (SELECT sum(z.quantity) FROM hospitalflow_pharmacy.return_receipts z WHERE z.hospital_id=y.hospital_id AND z.handover_line_id=y.id)
                        <=-origin.signed_quantity
            ),'The return must credit quarantine and remain within the issued amount.');
        WHEN 'ADJUSTMENT' THEN
            PERFORM hospitalflow_pharmacy.require_state(line_count=1 AND EXISTS (
                SELECT 1 FROM hospitalflow_pharmacy.reconciliations c
                JOIN hospitalflow_pharmacy.stock_entries e ON e.hospital_id=c.hospital_id AND e.transaction_id=c.transaction_id
                    AND e.batch_id=c.batch_id AND e.location_id=c.location_id
                WHERE c.hospital_id=NEW.hospital_id AND c.transaction_id=NEW.id AND c.disposition='ADJUSTED'
                    AND e.signed_quantity=c.counted_quantity-c.recorded_quantity
            ),'Adjustments require matching independently resolved count evidence.');
    END CASE;
    RETURN NEW;
END;
$$;
CREATE CONSTRAINT TRIGGER pharmacy_stock_transaction_shape AFTER INSERT ON hospitalflow_pharmacy.stock_transactions
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION hospitalflow_pharmacy.guard_movement();

CREATE FUNCTION hospitalflow_pharmacy.receive_stock(h uuid,batch_key uuid,location_key uuid,unit_key uuid,value text,
    reference_value text,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE l hospitalflow_pharmacy.stock_locations := hospitalflow_pharmacy.get_location(h,location_key);
    actor uuid := hospitalflow_pharmacy.location_actor(l,'pharmacy.inventory.receive');
    b hospitalflow_pharmacy.batches%ROWTYPE;
    q record;
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'pharmacy_stock_receive',retry_key,jsonb_build_array(batch_key,location_key,unit_key,value,reference_value));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_pharmacy.lock_locations(h,ARRAY[l.id]);
    b := hospitalflow_pharmacy.lock_batch(h,batch_key);
    PERFORM hospitalflow_pharmacy.require_no_open_count(h,b.id,l.id);
    PERFORM hospitalflow_pharmacy.require_state(l.kind='QUARANTINE' OR hospitalflow_pharmacy.stock_status(b,l)='ELIGIBLE',
        'Ineligible receipts require a designated quarantine location.');
    SELECT * INTO STRICT q FROM hospitalflow_pharmacy.convert_quantity(h,b.product_revision_id,b.base_unit_id,unit_key,value);
    result := hospitalflow_pharmacy.open_movement(h,NULL,'RECEIPT',reference_value,actor);
    PERFORM hospitalflow_pharmacy.add_stock_line(b,result,1,l.id,q.base_quantity,unit_key,q.input_quantity,q.conversion_id);
    PERFORM hospitalflow_pharmacy.event(h,NULL,result,'inventory.stock_received',jsonb_build_object('batchId',b.id,'locationId',l.id));
    RETURN hospitalflow_workflow.retain_result(h,'pharmacy_stock_receive',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.transfer_stock(h uuid,batch_key uuid,source_key uuid,destination_key uuid,unit_key uuid,
    value text,reference_value text,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE source hospitalflow_pharmacy.stock_locations := hospitalflow_pharmacy.get_location(h,source_key);
    destination hospitalflow_pharmacy.stock_locations := hospitalflow_pharmacy.get_location(h,destination_key);
    actor uuid := hospitalflow_pharmacy.location_actor(source,'pharmacy.inventory.transfer');
    b hospitalflow_pharmacy.batches%ROWTYPE;
    balance hospitalflow_pharmacy.stock_balances%ROWTYPE;
    q record;
    result uuid;
BEGIN
    PERFORM hospitalflow_pharmacy.location_actor(destination,'pharmacy.inventory.transfer');
    result := hospitalflow_workflow.claim(h,'pharmacy_stock_transfer',retry_key,
        jsonb_build_array(batch_key,source_key,destination_key,unit_key,value,reference_value));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_pharmacy.require_state(source.id<>destination.id AND source.kind='ORDINARY',
        'Select distinct stock locations. Quarantine cannot be transferred back into ordinary inventory.');
    PERFORM hospitalflow_pharmacy.lock_locations(h,ARRAY[source.id,destination.id]);
    b := hospitalflow_pharmacy.lock_batch(h,batch_key);
    PERFORM hospitalflow_pharmacy.require_no_open_count(h,b.id,source.id);
    PERFORM hospitalflow_pharmacy.require_no_open_count(h,b.id,destination.id);
    PERFORM hospitalflow_pharmacy.require_state(destination.kind='QUARANTINE'
        OR (hospitalflow_pharmacy.stock_status(b,source)='ELIGIBLE' AND hospitalflow_pharmacy.stock_status(b,destination)='ELIGIBLE'),
        'Ordinary transfer requires eligible stock. Restricted stock can only move into quarantine.');
    SELECT * INTO STRICT q FROM hospitalflow_pharmacy.convert_quantity(h,b.product_revision_id,b.base_unit_id,unit_key,value);
    balance := hospitalflow_pharmacy.lock_balance(h,b.id,source.id);
    PERFORM hospitalflow_pharmacy.require_state(balance.on_hand-balance.reserved>=q.base_quantity,
        'Transfer cannot use reserved or absent stock.');
    result := hospitalflow_pharmacy.open_movement(h,NULL,'TRANSFER',reference_value,actor);
    PERFORM hospitalflow_pharmacy.add_stock_line(b,result,1,source.id,-q.base_quantity,unit_key,q.input_quantity,q.conversion_id);
    PERFORM hospitalflow_pharmacy.add_stock_line(b,result,2,destination.id,q.base_quantity,unit_key,q.input_quantity,q.conversion_id);
    PERFORM hospitalflow_pharmacy.event(h,NULL,result,'inventory.stock_transferred',
        jsonb_build_object('batchId',b.id,'sourceId',source.id,'destinationId',destination.id,'quarantine',destination.kind='QUARANTINE'));
    RETURN hospitalflow_workflow.retain_result(h,'pharmacy_stock_transfer',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.record_disposal(h uuid,batch_key uuid,location_key uuid,unit_key uuid,value text,
    reference_value text,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE l hospitalflow_pharmacy.stock_locations := hospitalflow_pharmacy.get_location(h,location_key);
    actor uuid := hospitalflow_pharmacy.location_actor(l,'pharmacy.inventory.dispose');
    b hospitalflow_pharmacy.batches%ROWTYPE;
    balance hospitalflow_pharmacy.stock_balances%ROWTYPE;
    q record;
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'pharmacy_stock_disposal',retry_key,jsonb_build_array(batch_key,location_key,unit_key,value,reference_value));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_pharmacy.require_state(l.kind='QUARANTINE' AND reference_value IS NOT NULL,'A quarantine disposition reference is required.');
    PERFORM hospitalflow_pharmacy.lock_locations(h,ARRAY[l.id]);
    b := hospitalflow_pharmacy.lock_batch(h,batch_key);
    PERFORM hospitalflow_pharmacy.require_no_open_count(h,b.id,l.id);
    SELECT * INTO STRICT q FROM hospitalflow_pharmacy.convert_quantity(h,b.product_revision_id,b.base_unit_id,unit_key,value);
    balance := hospitalflow_pharmacy.lock_balance(h,b.id,l.id);
    PERFORM hospitalflow_pharmacy.require_state(balance.on_hand-balance.reserved>=q.base_quantity,'Disposal cannot debit absent or reserved stock.');
    result := hospitalflow_pharmacy.open_movement(h,NULL,'DISPOSAL',reference_value,actor);
    PERFORM hospitalflow_pharmacy.add_stock_line(b,result,1,l.id,-q.base_quantity,unit_key,q.input_quantity,q.conversion_id);
    PERFORM hospitalflow_pharmacy.event(h,NULL,result,'inventory.disposal_reported',jsonb_build_object('batchId',b.id,'locationId',l.id));
    RETURN hospitalflow_workflow.retain_result(h,'pharmacy_stock_disposal',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.restrict_batch(h uuid,batch_key uuid,reason_value hospitalflow_pharmacy.restriction_reason,
    evidence_key text,expected_generation integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE b hospitalflow_pharmacy.batches := hospitalflow_pharmacy.get_batch(h,batch_key);
    actor uuid := hospitalflow_cleaning.staff_actor(h,b.steward_department_id,ARRAY['PHARMACIST'],'pharmacy.batch.restrict');
    result uuid;
    active_holds bigint;
BEGIN
    b := hospitalflow_pharmacy.lock_batch(h,b.id);
    result := hospitalflow_workflow.claim(h,'pharmacy_batch_restrict',retry_key,jsonb_build_array(batch_key,reason_value,evidence_key,expected_generation));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_pharmacy.require_version(b.safety_generation,expected_generation);
    INSERT INTO hospitalflow_pharmacy.batch_restrictions(hospital_id,batch_id,reason,evidence_reference,recorded_by_staff_id)
    VALUES(h,b.id,reason_value,evidence_key,actor) RETURNING id INTO result;
    UPDATE hospitalflow_pharmacy.batches SET safety_generation=safety_generation+1 WHERE id=b.id;
    SELECT count(*) INTO active_holds FROM hospitalflow_pharmacy.stock_reservations r WHERE r.hospital_id=h AND r.batch_id=b.id AND r.ended_at IS NULL;
    PERFORM hospitalflow_pharmacy.event(h,NULL,result,'inventory.batch_restricted',jsonb_build_object('batchId',b.id,'reason',reason_value,'activeHolds',active_holds));
    RETURN hospitalflow_workflow.retain_result(h,'pharmacy_batch_restrict',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.clear_restriction(h uuid,restriction_key uuid,clearance_key text,expected_generation integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE entry hospitalflow_pharmacy.batch_restrictions%ROWTYPE;
    b hospitalflow_pharmacy.batches%ROWTYPE;
    actor uuid;
    result uuid;
BEGIN
    SELECT * INTO entry FROM hospitalflow_pharmacy.batch_restrictions WHERE hospital_id=h AND id=restriction_key;
    PERFORM hospitalflow_pharmacy.authorize(entry.id IS NOT NULL);
    b := hospitalflow_pharmacy.get_batch(h,entry.batch_id);
    actor := hospitalflow_cleaning.staff_actor(h,b.steward_department_id,ARRAY['PHARMACIST'],'pharmacy.batch.restriction.clear');
    PERFORM hospitalflow_pharmacy.authorize(actor<>entry.recorded_by_staff_id);
    b := hospitalflow_pharmacy.lock_batch(h,b.id);
    result := hospitalflow_workflow.claim(h,'pharmacy_restriction_clear',retry_key,jsonb_build_array(restriction_key,clearance_key,expected_generation));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_pharmacy.require_version(b.safety_generation,expected_generation);
    UPDATE hospitalflow_pharmacy.batch_restrictions SET cleared_by_staff_id=actor,cleared_at=GREATEST(clock_timestamp(),recorded_at),
        clearance_reference=clearance_key WHERE id=entry.id AND cleared_at IS NULL AND reason<>'EXPIRATION' AND clearance_key IS NOT NULL;
    PERFORM hospitalflow_pharmacy.require_state(FOUND,'Only an open clearable restriction can be resolved.');
    UPDATE hospitalflow_pharmacy.batches SET safety_generation=safety_generation+1 WHERE id=b.id;
    PERFORM hospitalflow_pharmacy.event(h,NULL,entry.id,'inventory.restriction_cleared',jsonb_build_object('batchId',b.id,'reason',entry.reason));
    RETURN hospitalflow_workflow.retain_result(h,'pharmacy_restriction_clear',retry_key,entry.id);
END;
$$;
CREATE FUNCTION hospitalflow_pharmacy.record_count(h uuid,batch_key uuid,location_key uuid,count_value text,
    reason_value hospitalflow_pharmacy.count_reason,replaces_key uuid,expected_balance integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE l hospitalflow_pharmacy.stock_locations := hospitalflow_pharmacy.get_location(h,location_key);
    actor uuid := hospitalflow_pharmacy.location_actor(l,'pharmacy.inventory.reconcile');
    batch hospitalflow_pharmacy.batches%ROWTYPE;
    balance hospitalflow_pharmacy.stock_balances%ROWTYPE;
    prior hospitalflow_pharmacy.reconciliations%ROWTYPE;
    quantity numeric;
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'pharmacy_count',retry_key,
        jsonb_build_array(batch_key,location_key,count_value,reason_value,replaces_key,expected_balance));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_pharmacy.lock_locations(h,ARRAY[l.id]);
    batch := hospitalflow_pharmacy.lock_batch(h,batch_key);
    balance := hospitalflow_pharmacy.lock_balance(h,batch.id,l.id);
    PERFORM hospitalflow_pharmacy.require_version(balance.version,expected_balance);
    quantity := hospitalflow_pharmacy.parse_quantity(count_value,hospitalflow_pharmacy.unit_places(h,batch.base_unit_id),false);
    SELECT * INTO prior FROM hospitalflow_pharmacy.reconciliations c WHERE c.hospital_id=h AND c.batch_id=batch.id
        AND c.location_id=l.id AND c.resolved_at IS NULL FOR UPDATE;
    PERFORM hospitalflow_pharmacy.require_state(prior.id IS NOT DISTINCT FROM replaces_key,'Name the current count when documenting a recount.');
    IF prior.id IS NOT NULL THEN
        PERFORM hospitalflow_pharmacy.authorize(actor<>prior.counted_by_staff_id);
        UPDATE hospitalflow_pharmacy.reconciliations SET disposition='SUPERSEDED',resolved_by_staff_id=actor,
            resolved_at=GREATEST(clock_timestamp(),counted_at) WHERE id=prior.id;
    END IF;
    INSERT INTO hospitalflow_pharmacy.reconciliations(hospital_id,batch_id,location_id,recorded_quantity,counted_quantity,
        reserved_at_count,balance_version,reason,replaces_id,counted_by_staff_id)
    VALUES(h,batch.id,l.id,balance.on_hand,quantity,balance.reserved,balance.version,reason_value,replaces_key,actor)
    RETURNING id INTO result;
    PERFORM hospitalflow_pharmacy.event(h,NULL,result,'inventory.count_recorded',
        jsonb_build_object('batchId',batch.id,'locationId',l.id,'shortageBelowHeld',quantity<balance.reserved));
    RETURN hospitalflow_workflow.retain_result(h,'pharmacy_count',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.approve_count(h uuid,count_key uuid,expected_balance integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE evidence hospitalflow_pharmacy.reconciliations%ROWTYPE;
    l hospitalflow_pharmacy.stock_locations%ROWTYPE;
    batch hospitalflow_pharmacy.batches%ROWTYPE;
    balance hospitalflow_pharmacy.stock_balances%ROWTYPE;
    actor uuid;
    delta numeric;
    tx_key uuid;
    result uuid;
BEGIN
    SELECT * INTO evidence FROM hospitalflow_pharmacy.reconciliations WHERE hospital_id=h AND id=count_key;
    PERFORM hospitalflow_pharmacy.authorize(evidence.id IS NOT NULL);
    l := hospitalflow_pharmacy.get_location(h,evidence.location_id);
    actor := hospitalflow_pharmacy.location_actor(l,'pharmacy.inventory.adjust');
    PERFORM hospitalflow_pharmacy.authorize(actor<>evidence.counted_by_staff_id);
    result := hospitalflow_workflow.claim(h,'pharmacy_count_approve',retry_key,jsonb_build_array(count_key,expected_balance));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_pharmacy.lock_locations(h,ARRAY[l.id]);
    batch := hospitalflow_pharmacy.lock_batch(h,evidence.batch_id);
    balance := hospitalflow_pharmacy.lock_balance(h,batch.id,l.id);
    PERFORM hospitalflow_pharmacy.require_version(balance.version,expected_balance);
    SELECT * INTO STRICT evidence FROM hospitalflow_pharmacy.reconciliations WHERE hospital_id=h AND id=count_key FOR UPDATE;
    PERFORM hospitalflow_pharmacy.require_state(evidence.resolved_at IS NULL AND balance.on_hand=evidence.recorded_quantity
        AND evidence.counted_quantity>=balance.reserved,
        'An open unchanged count must cover all outstanding reserved stock.');
    delta := evidence.counted_quantity-evidence.recorded_quantity;
    IF delta<>0 THEN
        tx_key := hospitalflow_pharmacy.open_movement(h,NULL,'ADJUSTMENT',NULL,actor);
        PERFORM hospitalflow_pharmacy.add_stock_line(batch,tx_key,1,l.id,delta,batch.base_unit_id,abs(delta),NULL);
    END IF;
    UPDATE hospitalflow_pharmacy.reconciliations SET disposition=CASE WHEN delta=0 THEN 'CONFIRMED'::hospitalflow_pharmacy.count_disposition
        ELSE 'ADJUSTED'::hospitalflow_pharmacy.count_disposition END,resolved_by_staff_id=actor,resolved_at=GREATEST(clock_timestamp(),counted_at),
        transaction_id=tx_key WHERE id=evidence.id;
    PERFORM hospitalflow_pharmacy.event(h,NULL,evidence.id,'inventory.count_resolved',
        jsonb_strip_nulls(jsonb_build_object('batchId',batch.id,'locationId',l.id,'transactionId',tx_key)));
    RETURN hospitalflow_workflow.retain_result(h,'pharmacy_count_approve',retry_key,evidence.id);
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.insert_item(r hospitalflow_pharmacy.requests,product_key uuid,unit_key uuid,
    value text,prior_key uuid,revision_key uuid,actor uuid)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE product hospitalflow_pharmacy.products%ROWTYPE;
    rev hospitalflow_pharmacy.product_revisions%ROWTYPE;
    quantity record;
    position_no integer;
    task_key uuid;
    item_key uuid;
BEGIN
    SELECT * INTO product FROM hospitalflow_pharmacy.products WHERE hospital_id=r.hospital_id AND id=product_key AND active FOR SHARE;
    SELECT * INTO rev FROM hospitalflow_pharmacy.product_revisions WHERE hospital_id=r.hospital_id AND product_id=product.id
        AND (revision_key IS NULL OR id=revision_key) ORDER BY revision DESC LIMIT 1;
    PERFORM hospitalflow_pharmacy.require_state(rev.id IS NOT NULL,'Only an active published local product may be ordered.');
    SELECT * INTO STRICT quantity FROM hospitalflow_pharmacy.convert_quantity(r.hospital_id,rev.id,rev.base_unit_id,unit_key,value);
    SELECT COALESCE(max(i.position),0)+1 INTO position_no FROM hospitalflow_pharmacy.request_items i
    WHERE i.hospital_id=r.hospital_id AND i.request_id=r.id;
    PERFORM hospitalflow_pharmacy.require_state(position_no<=99,'The request has reached its historical item limit.');
    INSERT INTO hospitalflow_workflow.tasks(hospital_id,request_id,code,department_id,required,requires_verification,priority)
    SELECT r.hospital_id,r.id,'PHARM_'||product.code||'_'||position_no,r.department_id,true,true,w.priority
    FROM hospitalflow_workflow.service_requests w WHERE w.hospital_id=r.hospital_id AND w.id=r.id RETURNING id INTO task_key;
    INSERT INTO hospitalflow_pharmacy.request_items(hospital_id,request_id,department_id,product_id,product_revision_id,
        base_unit_id,ordered_unit_id,ordered_quantity,base_quantity,conversion_id,position,replaces_id,task_id,created_by_staff_id)
    VALUES(r.hospital_id,r.id,r.department_id,product.id,rev.id,rev.base_unit_id,unit_key,quantity.input_quantity,
        quantity.base_quantity,quantity.conversion_id,position_no,prior_key,task_key,actor) RETURNING id INTO item_key;
    PERFORM hospitalflow_pharmacy.event(r.hospital_id,r.id,item_key,'request.item_added',
        jsonb_strip_nulls(jsonb_build_object('replacesId',prior_key)));
    RETURN item_key;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.create_request(h uuid,patient_key uuid,encounter_key uuid,source_department uuid,
    pharmacy_department uuid,items_value jsonb,priority_value hospitalflow_workflow.priority,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_pharmacy.requests%ROWTYPE;
    actor uuid;
    item jsonb;
    result uuid;
BEGIN
    PERFORM hospitalflow_pharmacy.authorize(source_department IS NOT NULL
        AND hospitalflow_coordination.has_staff_permission(h,hospitalflow_care.current_staff(h),'DOCTOR','pharmacy.request.create')
        AND hospitalflow_appointments.in_department(h,hospitalflow_care.current_staff(h),source_department)
        AND hospitalflow_care.can_care(h,encounter_key,'encounter.read.assigned'));
    PERFORM hospitalflow_pharmacy.lock_encounter(h,patient_key,encounter_key);
    actor := hospitalflow_pharmacy.care_actor(h,encounter_key,source_department,ARRAY['DOCTOR'],'pharmacy.request.create');
    result := hospitalflow_workflow.claim(h,'pharmacy_request_create',retry_key,
        jsonb_build_array(patient_key,encounter_key,source_department,pharmacy_department,items_value,priority_value));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_equipment.lock_department(h,pharmacy_department);
    PERFORM hospitalflow_pharmacy.require_state(jsonb_typeof(items_value)='array' AND priority_value IS NOT NULL,'Items and operational priority are required.');
    PERFORM hospitalflow_pharmacy.require_state(jsonb_array_length(items_value) BETWEEN 1 AND 32 AND NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(items_value) x(value) WHERE (
            jsonb_typeof(value)='object' AND value-ARRAY['productId','unitId','quantity']='{}'::jsonb
            AND jsonb_typeof(value->'productId')='string' AND jsonb_typeof(value->'unitId')='string'
            AND jsonb_typeof(value->'quantity')='string'
        ) IS DISTINCT FROM true
    ),'Provide between one and 32 exact product, unit and quantity objects.');
    PERFORM hospitalflow_pharmacy.require_state((SELECT count(DISTINCT (value->>'productId')::uuid)
        FROM jsonb_array_elements(items_value))=jsonb_array_length(items_value),'Order each product once per request.');
    PERFORM p.id FROM hospitalflow_pharmacy.products p WHERE p.hospital_id=h AND p.id IN (
        SELECT (value->>'productId')::uuid FROM jsonb_array_elements(items_value)
    ) ORDER BY p.id FOR SHARE;
    INSERT INTO hospitalflow_workflow.service_requests(hospital_id,category_id,originator_membership_id,patient_id,encounter_id,
        source_department_id,destination_department_id)
    SELECT h,id,hospitalflow_workflow.member(h),patient_key,encounter_key,source_department,pharmacy_department
    FROM hospitalflow_workflow.request_categories WHERE code='PHARMACY_REQUEST' RETURNING id INTO result;
    INSERT INTO hospitalflow_pharmacy.requests(id,hospital_id,patient_id,encounter_id,source_department_id,department_id,ordered_by_staff_id)
    VALUES(result,h,patient_key,encounter_key,source_department,pharmacy_department,actor) RETURNING * INTO r;
    IF priority_value<>'NORMAL' THEN
        UPDATE hospitalflow_workflow.service_requests SET priority=priority_value,version=version+1 WHERE id=r.id;
    END IF;
    PERFORM hospitalflow_pharmacy.event(h,r.id,r.id,'request.created',jsonb_build_object('priority',priority_value));
    FOR item IN SELECT value FROM jsonb_array_elements(items_value) LOOP
        PERFORM hospitalflow_pharmacy.insert_item(r,(item->>'productId')::uuid,(item->>'unitId')::uuid,item->>'quantity',NULL,NULL,actor);
    END LOOP;
    RETURN hospitalflow_workflow.retain_result(h,'pharmacy_request_create',retry_key,r.id);
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.disposition(i hospitalflow_pharmacy.request_items,actor uuid,reason_value hospitalflow_pharmacy.item_reason)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE t hospitalflow_workflow.tasks := hospitalflow_pharmacy.task(i);
BEGIN
    PERFORM hospitalflow_pharmacy.require_state(reason_value IS NOT NULL AND t.status IN ('PENDING','ASSIGNED','ACCEPTED')
        AND NOT EXISTS (SELECT 1 FROM hospitalflow_pharmacy.preparations p WHERE p.hospital_id=i.hospital_id AND p.item_id=i.id)
        AND NOT EXISTS (SELECT 1 FROM hospitalflow_pharmacy.stock_reservations a WHERE a.hospital_id=i.hospital_id AND a.item_id=i.id AND a.ended_at IS NULL)
        AND NOT EXISTS (SELECT 1 FROM hospitalflow_workflow.task_dependencies d JOIN hospitalflow_workflow.tasks dependent
            ON dependent.hospital_id=d.hospital_id AND dependent.id=d.task_id
            WHERE d.hospital_id=i.hospital_id AND d.request_id=i.request_id AND d.predecessor_id=t.id
                AND dependent.status NOT IN ('COMPLETED','CANCELLED')),
        'Resolve unprepared allocations and dependencies before cancellation. Active preparation and custody require separate disposition.');
    UPDATE hospitalflow_pharmacy.request_items SET disposed_by_staff_id=actor,disposed_at=GREATEST(clock_timestamp(),created_at),
        disposition_reason=reason_value WHERE id=i.id AND disposed_at IS NULL;
    PERFORM hospitalflow_pharmacy.require_state(FOUND,'Only unresolved work may receive a disposition.');
    PERFORM hospitalflow_workflow.advance_task_internal(i.hospital_id,t.id,'CANCEL',t.version,gen_random_uuid());
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.review_item(h uuid,item_key uuid,decision_value hospitalflow_pharmacy.review_decision,
    reason_value hospitalflow_pharmacy.item_reason,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_pharmacy.request_items := hospitalflow_pharmacy.get_item(h,item_key);
    r hospitalflow_pharmacy.requests := hospitalflow_pharmacy.lock_request(h,i.request_id);
    actor uuid := hospitalflow_pharmacy.professional(r,i,'pharmacy.request.review');
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'pharmacy_item_review',retry_key,jsonb_build_array(item_key,decision_value,reason_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_pharmacy.require_open(r);
    PERFORM hospitalflow_pharmacy.require_version(r.version,expected);
    PERFORM hospitalflow_pharmacy.require_state((hospitalflow_pharmacy.task(i)).status='PENDING'
        AND (decision_value='APPROVED')=(reason_value IS NULL),'Select an explicit review decision with an applicable reason.');
    INSERT INTO hospitalflow_pharmacy.item_reviews(hospital_id,item_id,decision,reason,reviewed_by_staff_id)
    VALUES(h,i.id,decision_value,reason_value,actor) RETURNING id INTO result;
    IF decision_value='REJECTED' THEN PERFORM hospitalflow_pharmacy.disposition(i,actor,reason_value); END IF;
    PERFORM hospitalflow_pharmacy.touch(r);
    PERFORM hospitalflow_pharmacy.event(h,r.id,result,'request.item_reviewed',jsonb_strip_nulls(jsonb_build_object('decision',decision_value,'reason',reason_value)));
    RETURN hospitalflow_workflow.retain_result(h,'pharmacy_item_review',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.correct_item(h uuid,item_key uuid,unit_key uuid,quantity_value text,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_pharmacy.request_items := hospitalflow_pharmacy.get_item(h,item_key);
    r hospitalflow_pharmacy.requests := hospitalflow_pharmacy.lock_request(h,i.request_id);
    actor uuid := hospitalflow_pharmacy.care_actor(h,r.encounter_id,r.source_department_id,ARRAY['DOCTOR'],'pharmacy.request.create');
    result uuid;
BEGIN
    PERFORM hospitalflow_pharmacy.care_actor(h,r.encounter_id,r.source_department_id,ARRAY['DOCTOR'],'pharmacy.request.cancel');
    result := hospitalflow_workflow.claim(h,'pharmacy_item_correct',retry_key,jsonb_build_array(item_key,unit_key,quantity_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_pharmacy.require_open(r);
    PERFORM hospitalflow_pharmacy.require_version(r.version,expected);
    PERFORM hospitalflow_pharmacy.require_state(EXISTS (SELECT 1 FROM hospitalflow_pharmacy.item_reviews v WHERE v.hospital_id=h
        AND v.item_id=i.id AND v.decision='CLARIFICATION'),'Only a clarified item can be corrected.');
    PERFORM hospitalflow_pharmacy.disposition(i,actor,'QUANTITY_CORRECTION');
    result := hospitalflow_pharmacy.insert_item(r,i.product_id,unit_key,quantity_value,i.id,i.product_revision_id,actor);
    PERFORM hospitalflow_pharmacy.touch(r);
    PERFORM hospitalflow_pharmacy.event(h,r.id,result,'request.item_corrected',jsonb_build_object('priorItemId',i.id));
    RETURN hospitalflow_workflow.retain_result(h,'pharmacy_item_correct',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.cancel_item(h uuid,item_key uuid,reason_value hospitalflow_pharmacy.item_reason,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_pharmacy.request_items := hospitalflow_pharmacy.get_item(h,item_key);
    r hospitalflow_pharmacy.requests := hospitalflow_pharmacy.lock_request(h,i.request_id);
    actor uuid := hospitalflow_pharmacy.care_actor(h,r.encounter_id,r.source_department_id,ARRAY['DOCTOR'],'pharmacy.request.cancel');
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'pharmacy_item_cancel',retry_key,jsonb_build_array(item_key,reason_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_pharmacy.require_open(r);
    PERFORM hospitalflow_pharmacy.require_version(r.version,expected);
    PERFORM hospitalflow_pharmacy.disposition(i,actor,reason_value);
    PERFORM hospitalflow_pharmacy.touch(r);
    PERFORM hospitalflow_pharmacy.event(h,r.id,i.id,'request.item_cancelled',jsonb_build_object('reason',reason_value));
    RETURN hospitalflow_workflow.retain_result(h,'pharmacy_item_cancel',retry_key,i.id);
END;
$$;


CREATE FUNCTION hospitalflow_pharmacy.require_specialization(h uuid,item_key uuid,staff_key uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM 1 FROM hospitalflow_pharmacy.request_items i
    JOIN hospitalflow_pharmacy.product_revisions v ON v.hospital_id=i.hospital_id AND v.id=i.product_revision_id
    JOIN hospitalflow_care.professional_specializations s ON s.hospital_id=v.hospital_id AND s.id=v.specialization_id AND s.active
    JOIN hospitalflow_care.staff_specializations x ON x.hospital_id=s.hospital_id AND x.specialization_id=s.id AND x.ended_at IS NULL
    WHERE i.hospital_id=h AND i.id=item_key AND x.staff_id=staff_key FOR SHARE OF s,x;
    PERFORM hospitalflow_pharmacy.authorize(FOUND);
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.add_dependency(h uuid,item_key uuid,predecessor_key uuid,rule hospitalflow_workflow.dependency_kind,
    expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_pharmacy.request_items := hospitalflow_pharmacy.get_item(h,item_key);
    r hospitalflow_pharmacy.requests := hospitalflow_pharmacy.lock_request(h,i.request_id);
    previous hospitalflow_pharmacy.request_items := hospitalflow_pharmacy.get_item(h,predecessor_key);
    t hospitalflow_workflow.tasks := hospitalflow_pharmacy.task(i);
    result uuid;
BEGIN
    PERFORM hospitalflow_pharmacy.professional(r,i,'pharmacy.request.review');
    result := hospitalflow_workflow.claim(h,'pharmacy_dependency',retry_key,jsonb_build_array(item_key,predecessor_key,rule,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_pharmacy.require_open(r);
    PERFORM hospitalflow_pharmacy.require_version(r.version,expected);
    PERFORM hospitalflow_pharmacy.require_state(i.request_id=previous.request_id AND t.status='PENDING'
        AND (hospitalflow_pharmacy.task(previous)).status='PENDING'
        AND NOT EXISTS (SELECT 1 FROM hospitalflow_pharmacy.item_reviews v WHERE v.hospital_id=h AND v.item_id IN (i.id,previous.id)),
        'Dependencies require unreviewed items within the same request.');
    result := hospitalflow_workflow.add_dependency_internal(h,t.id,previous.task_id,rule,t.version,gen_random_uuid());
    PERFORM hospitalflow_pharmacy.touch(r);
    PERFORM hospitalflow_pharmacy.event(h,r.id,result,'request.dependency_added');
    RETURN hospitalflow_workflow.retain_result(h,'pharmacy_dependency',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.assign_item(h uuid,item_key uuid,staff_key uuid,replace_active boolean,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_pharmacy.request_items := hospitalflow_pharmacy.get_item(h,item_key);
    r hospitalflow_pharmacy.requests := hospitalflow_pharmacy.lock_request(h,i.request_id);
    actor uuid := hospitalflow_pharmacy.pharmacy_actor(r,'pharmacy.request.assign');
    t hospitalflow_workflow.tasks := hospitalflow_pharmacy.task(i);
    result uuid;
BEGIN
    PERFORM hospitalflow_pharmacy.authorize(actor<>staff_key);
    PERFORM hospitalflow_emergency.lock_role(h,staff_key,ARRAY['PHARMACIST'],'pharmacy.preparation.record');
    PERFORM hospitalflow_cleaning.lock_staff_department(h,staff_key,r.department_id);
    PERFORM hospitalflow_pharmacy.require_specialization(h,i.id,staff_key);
    result := hospitalflow_workflow.claim(h,'pharmacy_assignment',retry_key,jsonb_build_array(item_key,staff_key,replace_active,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_pharmacy.require_open(r);
    PERFORM hospitalflow_pharmacy.require_version(r.version,expected);
    PERFORM hospitalflow_pharmacy.require_state(t.status IN ('PENDING','ASSIGNED','ACCEPTED') AND EXISTS (
        SELECT 1 FROM hospitalflow_pharmacy.item_reviews v WHERE v.hospital_id=h AND v.item_id=i.id AND v.decision='APPROVED'
    ) AND NOT EXISTS (
        SELECT 1 FROM hospitalflow_pharmacy.stock_reservations a WHERE a.hospital_id=h AND a.item_id=i.id AND a.ended_at IS NULL
    ),'Assignment requires reviewed work without active allocations.');
    result := hospitalflow_workflow.assign_task_internal(h,t.id,staff_key,replace_active,t.version,gen_random_uuid());
    PERFORM hospitalflow_pharmacy.touch(r);
    PERFORM hospitalflow_pharmacy.event(h,r.id,result,'request.assigned');
    RETURN hospitalflow_workflow.retain_result(h,'pharmacy_assignment',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.respond_assignment(h uuid,item_key uuid,assignment_key uuid,accepted boolean,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_pharmacy.request_items := hospitalflow_pharmacy.get_item(h,item_key);
    r hospitalflow_pharmacy.requests := hospitalflow_pharmacy.lock_request(h,i.request_id);
    actor uuid := hospitalflow_pharmacy.professional(r,i,'pharmacy.request.accept');
    t hospitalflow_workflow.tasks := hospitalflow_pharmacy.task(i);
    result uuid;
BEGIN
    PERFORM hospitalflow_pharmacy.authorize(EXISTS (
        SELECT 1 FROM hospitalflow_workflow.task_assignments a WHERE a.hospital_id=h AND a.task_id=t.id
            AND a.id=assignment_key AND a.staff_id=actor AND a.status<>'REVOKED'
    ));
    result := hospitalflow_workflow.claim(h,'pharmacy_assignment_response',retry_key,jsonb_build_array(item_key,assignment_key,accepted,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_pharmacy.require_open(r);
    PERFORM hospitalflow_pharmacy.require_version(r.version,expected);
    result := hospitalflow_workflow.respond_assignment_internal(h,assignment_key,accepted,t.version,gen_random_uuid());
    PERFORM hospitalflow_pharmacy.touch(r);
    PERFORM hospitalflow_pharmacy.event(h,r.id,result,CASE WHEN accepted THEN 'request.assignment_accepted' ELSE 'request.assignment_declined' END);
    RETURN hospitalflow_workflow.retain_result(h,'pharmacy_assignment_response',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.reserve_stock(h uuid,item_key uuid,location_key uuid,allow_partial boolean,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_pharmacy.request_items := hospitalflow_pharmacy.get_item(h,item_key);
    r hospitalflow_pharmacy.requests := hospitalflow_pharmacy.lock_request(h,i.request_id);
    actor uuid := hospitalflow_pharmacy.assigned_actor(r,i,'pharmacy.stock.reserve');
    l hospitalflow_pharmacy.stock_locations := hospitalflow_pharmacy.get_location(h,location_key);
    remaining numeric;
    added numeric := 0;
    portion numeric;
    candidate record;
    result uuid;
BEGIN
    PERFORM hospitalflow_pharmacy.authorize(l.department_id=r.department_id);
    result := hospitalflow_workflow.claim(h,'pharmacy_reserve',retry_key,jsonb_build_array(item_key,location_key,allow_partial,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_pharmacy.require_open(r);
    PERFORM hospitalflow_pharmacy.require_version(r.version,expected);
    PERFORM hospitalflow_pharmacy.require_state(allow_partial IS NOT NULL AND l.kind='ORDINARY'
        AND (hospitalflow_pharmacy.task(i)).status='ACCEPTED','Only reviewed, assigned and unprepared work can reserve ordinary stock.');
    SELECT i.base_quantity-COALESCE(sum(x.quantity),0) INTO remaining FROM hospitalflow_pharmacy.stock_reservations x
    WHERE x.hospital_id=h AND x.item_id=i.id AND x.ended_at IS NULL;
    PERFORM hospitalflow_pharmacy.require_state(remaining>0,'The item already has its full authorized allocation.');
    PERFORM hospitalflow_pharmacy.lock_locations(h,ARRAY[l.id]);
    PERFORM b.id FROM hospitalflow_pharmacy.batches b JOIN hospitalflow_pharmacy.stock_balances s
        ON s.hospital_id=b.hospital_id AND s.batch_id=b.id AND s.location_id=l.id
    WHERE b.hospital_id=h AND b.product_revision_id=i.product_revision_id ORDER BY b.id FOR UPDATE OF b;
    FOR candidate IN SELECT b.id,b.safety_generation,s.on_hand-s.reserved AS available
        FROM hospitalflow_pharmacy.batches b JOIN hospitalflow_pharmacy.stock_balances s
            ON s.hospital_id=b.hospital_id AND s.batch_id=b.id AND s.location_id=l.id
        WHERE b.hospital_id=h AND b.product_revision_id=i.product_revision_id AND s.on_hand>s.reserved
            AND hospitalflow_pharmacy.stock_status(b,l)='ELIGIBLE'
        ORDER BY b.expires_on,b.id FOR UPDATE OF s
    LOOP
        portion := LEAST(remaining,candidate.available);
        INSERT INTO hospitalflow_pharmacy.stock_reservations(hospital_id,request_id,item_id,department_id,product_id,product_revision_id,
            base_unit_id,batch_id,location_id,quantity,request_version,safety_generation,reserved_by_staff_id)
        VALUES(h,r.id,i.id,r.department_id,i.product_id,i.product_revision_id,i.base_unit_id,candidate.id,l.id,portion,
            r.version,candidate.safety_generation,actor);
        added := added+portion;
        remaining := remaining-portion;
        EXIT WHEN remaining=0;
    END LOOP;
    PERFORM hospitalflow_pharmacy.require_state(added>0 AND (allow_partial OR remaining=0),
        'Insufficient eligible stock for the requested allocation policy.');
    PERFORM hospitalflow_pharmacy.touch(r);
    PERFORM hospitalflow_pharmacy.event(h,r.id,i.id,'stock.reserved',jsonb_build_object('partial',remaining<>0));
    RETURN hospitalflow_workflow.retain_result(h,'pharmacy_reserve',retry_key,i.id);
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.lock_allocations(i hospitalflow_pharmacy.request_items)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_pharmacy.lock_locations(i.hospital_id,ARRAY(
        SELECT DISTINCT a.location_id FROM hospitalflow_pharmacy.stock_reservations a
        WHERE a.hospital_id=i.hospital_id AND a.item_id=i.id AND a.ended_at IS NULL
    ));
    PERFORM b.id FROM hospitalflow_pharmacy.batches b WHERE b.hospital_id=i.hospital_id AND EXISTS (
        SELECT 1 FROM hospitalflow_pharmacy.stock_reservations a WHERE a.hospital_id=b.hospital_id
            AND a.batch_id=b.id AND a.item_id=i.id AND a.ended_at IS NULL
    ) ORDER BY b.id FOR UPDATE;
    PERFORM s.batch_id FROM hospitalflow_pharmacy.stock_balances s WHERE s.hospital_id=i.hospital_id AND EXISTS (
        SELECT 1 FROM hospitalflow_pharmacy.stock_reservations a WHERE a.hospital_id=s.hospital_id AND a.batch_id=s.batch_id
            AND a.location_id=s.location_id AND a.item_id=i.id AND a.ended_at IS NULL
    ) ORDER BY s.batch_id,s.location_id FOR UPDATE;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.allocations_current(i hospitalflow_pharmacy.request_items)
RETURNS boolean LANGUAGE sql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
    SELECT COALESCE(sum(a.quantity)=i.base_quantity AND bool_and(a.safety_generation=b.safety_generation
        AND hospitalflow_pharmacy.stock_status(b,l)='ELIGIBLE'),false)
    FROM hospitalflow_pharmacy.stock_reservations a
    JOIN hospitalflow_pharmacy.batches b ON b.hospital_id=a.hospital_id AND b.id=a.batch_id
    JOIN hospitalflow_pharmacy.stock_locations l ON l.hospital_id=a.hospital_id AND l.id=a.location_id
    WHERE a.hospital_id=i.hospital_id AND a.item_id=i.id AND a.ended_at IS NULL;
$$;

CREATE FUNCTION hospitalflow_pharmacy.release_stock(h uuid,item_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_pharmacy.request_items := hospitalflow_pharmacy.get_item(h,item_key);
    r hospitalflow_pharmacy.requests := hospitalflow_pharmacy.lock_request(h,i.request_id);
    actor uuid := hospitalflow_pharmacy.assigned_actor(r,i,'pharmacy.stock.release');
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'pharmacy_stock_release',retry_key,jsonb_build_array(item_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_pharmacy.require_open(r);
    PERFORM hospitalflow_pharmacy.require_version(r.version,expected);
    PERFORM hospitalflow_pharmacy.require_state((hospitalflow_pharmacy.task(i)).status='ACCEPTED'
        AND NOT EXISTS (SELECT 1 FROM hospitalflow_pharmacy.preparations p WHERE p.hospital_id=h AND p.item_id=i.id),
        'Only allocations before preparation may be routinely released.');
    PERFORM hospitalflow_pharmacy.lock_allocations(i);
    UPDATE hospitalflow_pharmacy.stock_reservations SET ended_by_staff_id=actor,ended_at=GREATEST(clock_timestamp(),reserved_at),
        end_reason='RELEASED' WHERE hospital_id=h AND item_id=i.id AND ended_at IS NULL;
    PERFORM hospitalflow_pharmacy.require_state(FOUND,'There are no active reservations to release.');
    PERFORM hospitalflow_pharmacy.touch(r);
    PERFORM hospitalflow_pharmacy.event(h,r.id,i.id,'stock.released');
    RETURN hospitalflow_workflow.retain_result(h,'pharmacy_stock_release',retry_key,i.id);
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.get_preparation(h uuid,preparation_key uuid)
RETURNS hospitalflow_pharmacy.preparations LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE p hospitalflow_pharmacy.preparations%ROWTYPE;
BEGIN
    SELECT * INTO p FROM hospitalflow_pharmacy.preparations WHERE hospital_id=h AND id=preparation_key;
    PERFORM hospitalflow_pharmacy.authorize(p.id IS NOT NULL);
    RETURN p;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.latest_preparation(i hospitalflow_pharmacy.request_items)
RETURNS hospitalflow_pharmacy.preparations LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT p FROM hospitalflow_pharmacy.preparations p WHERE p.hospital_id=i.hospital_id AND p.item_id=i.id ORDER BY p.revision DESC LIMIT 1;
$$;

CREATE FUNCTION hospitalflow_pharmacy.prepare_item(h uuid,item_key uuid,allocation_keys uuid[],quantity_value text,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_pharmacy.request_items := hospitalflow_pharmacy.get_item(h,item_key);
    r hospitalflow_pharmacy.requests := hospitalflow_pharmacy.lock_request(h,i.request_id);
    actor uuid := hospitalflow_pharmacy.assigned_actor(r,i,'pharmacy.preparation.record');
    t hospitalflow_workflow.tasks := hospitalflow_pharmacy.task(i);
    prior hospitalflow_pharmacy.preparations := hospitalflow_pharmacy.latest_preparation(i);
    native_verification uuid;
    prepared_quantity numeric;
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'pharmacy_prepare',retry_key,jsonb_build_array(item_key,allocation_keys,quantity_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_pharmacy.require_open(r);
    PERFORM hospitalflow_pharmacy.require_version(r.version,expected);
    prepared_quantity := hospitalflow_pharmacy.parse_quantity(quantity_value,hospitalflow_pharmacy.unit_places(h,i.base_unit_id),true);
    PERFORM hospitalflow_pharmacy.require_state(prepared_quantity=i.base_quantity AND (
        (prior.id IS NULL AND t.status='ACCEPTED') OR (prior.id IS NOT NULL AND t.status='IN_PROGRESS' AND EXISTS (
            SELECT 1 FROM hospitalflow_pharmacy.preparation_verifications v WHERE v.hospital_id=h AND v.preparation_id=prior.id AND NOT v.approved
        ))
    ),'Record the full quantity for accepted work or an explicitly rejected preparation.');
    PERFORM hospitalflow_pharmacy.lock_allocations(i);
    PERFORM hospitalflow_pharmacy.require_state(hospitalflow_pharmacy.allocations_current(i) AND array_ndims(allocation_keys)=1
        AND ARRAY(SELECT x FROM unnest(allocation_keys) u(x) ORDER BY x)=ARRAY(
            SELECT a.id FROM hospitalflow_pharmacy.stock_reservations a WHERE a.hospital_id=h AND a.item_id=i.id AND a.ended_at IS NULL ORDER BY a.id
        ),'Preparation requires the exact current eligible allocation set.');
    IF prior.id IS NULL THEN
        PERFORM hospitalflow_workflow.advance_task_internal(h,t.id,'START',t.version,gen_random_uuid());
        t := hospitalflow_pharmacy.task(i);
    END IF;
    PERFORM hospitalflow_workflow.advance_task_internal(h,t.id,'SUBMIT',t.version,gen_random_uuid());
    SELECT id INTO STRICT native_verification FROM hospitalflow_workflow.task_verifications WHERE hospital_id=h AND task_id=t.id AND status='PENDING';
    INSERT INTO hospitalflow_pharmacy.preparations(hospital_id,request_id,item_id,task_id,workflow_verification_id,revision,quantity,prepared_by_staff_id)
    VALUES(h,r.id,i.id,t.id,native_verification,COALESCE(prior.revision,0)+1,prepared_quantity,actor) RETURNING id INTO result;
    INSERT INTO hospitalflow_pharmacy.preparation_allocations(hospital_id,item_id,preparation_id,reservation_id)
    SELECT h,i.id,result,x FROM unnest(allocation_keys) u(x);
    PERFORM hospitalflow_pharmacy.touch(r);
    PERFORM hospitalflow_pharmacy.event(h,r.id,result,'preparation.recorded',
        jsonb_strip_nulls(jsonb_build_object('priorPreparationId',prior.id)));
    RETURN hospitalflow_workflow.retain_result(h,'pharmacy_prepare',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.verify_preparation(h uuid,preparation_key uuid,approve boolean,
    reason_value hospitalflow_pharmacy.verification_reason,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE p hospitalflow_pharmacy.preparations := hospitalflow_pharmacy.get_preparation(h,preparation_key);
    i hospitalflow_pharmacy.request_items := hospitalflow_pharmacy.get_item(h,p.item_id);
    r hospitalflow_pharmacy.requests := hospitalflow_pharmacy.lock_request(h,i.request_id);
    actor uuid := hospitalflow_pharmacy.professional(r,i,'pharmacy.preparation.verify');
    t hospitalflow_workflow.tasks := hospitalflow_pharmacy.task(i);
    result uuid;
BEGIN
    PERFORM hospitalflow_pharmacy.authorize(actor<>p.prepared_by_staff_id);
    result := hospitalflow_workflow.claim(h,'pharmacy_preparation_verify',retry_key,jsonb_build_array(preparation_key,approve,reason_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_pharmacy.require_open(r);
    PERFORM hospitalflow_pharmacy.require_version(r.version,expected);
    PERFORM hospitalflow_pharmacy.require_state((hospitalflow_pharmacy.latest_preparation(i)).id=p.id
        AND approve=(reason_value IS NULL) AND t.status='PENDING_VERIFICATION','Decide the exact current preparation.');
    IF approve THEN
        PERFORM hospitalflow_pharmacy.lock_allocations(i);
        PERFORM hospitalflow_pharmacy.require_state(hospitalflow_pharmacy.allocations_current(i),'Restricted, expired or short-count stock cannot receive ordinary approval.');
    END IF;
    result := hospitalflow_workflow.verify_task_internal(h,t.id,approve,t.version,gen_random_uuid());
    PERFORM hospitalflow_pharmacy.require_state(result=p.workflow_verification_id,'Workflow verification did not match the preparation.');
    INSERT INTO hospitalflow_pharmacy.preparation_verifications(hospital_id,item_id,preparation_id,workflow_verification_id,approved,
        rejection_reason,verified_by_staff_id)
    VALUES(h,i.id,p.id,result,approve,reason_value,actor);
    PERFORM hospitalflow_pharmacy.touch(r);
    PERFORM hospitalflow_pharmacy.event(h,r.id,p.id,CASE WHEN approve THEN 'preparation.verified' ELSE 'preparation.rejected' END,
        jsonb_strip_nulls(jsonb_build_object('reason',reason_value)));
    RETURN hospitalflow_workflow.retain_result(h,'pharmacy_preparation_verify',retry_key,p.id);
END;
$$;


CREATE FUNCTION hospitalflow_pharmacy.lock_receiver(r hospitalflow_pharmacy.requests,staff_key uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_emergency.lock_role(r.hospital_id,staff_key,ARRAY['DOCTOR','NURSE','HEAD_NURSE'],'pharmacy.handover.receive');
    PERFORM hospitalflow_cleaning.lock_staff_department(r.hospital_id,staff_key,r.source_department_id);
    PERFORM 1 FROM hospitalflow_care.care_team_assignments a
    WHERE a.hospital_id=r.hospital_id AND a.encounter_id=r.encounter_id AND a.staff_id=staff_key AND a.ended_at IS NULL
        AND hospitalflow_care.is_eligible_for_team(r.hospital_id,a.staff_id,a.kind) FOR SHARE;
    PERFORM hospitalflow_pharmacy.authorize(FOUND);
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.issue_item(h uuid,preparation_key uuid,receiver_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE p hospitalflow_pharmacy.preparations := hospitalflow_pharmacy.get_preparation(h,preparation_key);
    i hospitalflow_pharmacy.request_items := hospitalflow_pharmacy.get_item(h,p.item_id);
    r hospitalflow_pharmacy.requests := hospitalflow_pharmacy.lock_request(h,i.request_id);
    actor uuid := hospitalflow_pharmacy.assigned_actor(r,i,'pharmacy.handover.issue');
    t hospitalflow_workflow.tasks := hospitalflow_pharmacy.task(i);
    a hospitalflow_pharmacy.stock_reservations%ROWTYPE;
    b hospitalflow_pharmacy.batches%ROWTYPE;
    tx_key uuid;
    entry_key uuid;
    line_no integer := 0;
    result uuid;
BEGIN
    PERFORM hospitalflow_pharmacy.authorize(actor<>receiver_key);
    PERFORM hospitalflow_pharmacy.lock_receiver(r,receiver_key);
    result := hospitalflow_workflow.claim(h,'pharmacy_issue',retry_key,jsonb_build_array(preparation_key,receiver_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_pharmacy.require_open(r);
    PERFORM hospitalflow_pharmacy.require_version(r.version,expected);
    PERFORM hospitalflow_pharmacy.require_state(t.status='VERIFIED' AND (hospitalflow_pharmacy.latest_preparation(i)).id=p.id
        AND EXISTS (SELECT 1 FROM hospitalflow_pharmacy.preparation_verifications v WHERE v.hospital_id=h
            AND v.preparation_id=p.id AND v.approved) AND NOT EXISTS (
            SELECT 1 FROM hospitalflow_pharmacy.handovers v WHERE v.hospital_id=h AND v.item_id=i.id),
        'Issue requires the exact independently approved preparation without an existing issue.');
    PERFORM hospitalflow_pharmacy.lock_allocations(i);
    PERFORM hospitalflow_pharmacy.require_state(hospitalflow_pharmacy.allocations_current(i) AND ARRAY(
        SELECT y.reservation_id FROM hospitalflow_pharmacy.preparation_allocations y
        WHERE y.hospital_id=h AND y.item_id=i.id AND y.preparation_id=p.id ORDER BY y.reservation_id
    )=ARRAY(
        SELECT y.id FROM hospitalflow_pharmacy.stock_reservations y WHERE y.hospital_id=h AND y.item_id=i.id AND y.ended_at IS NULL ORDER BY y.id
    ),'Issue requires the prepared allocations to remain current and eligible.');
    tx_key := hospitalflow_pharmacy.open_movement(h,r.id,'ISSUE',NULL,actor);
    INSERT INTO hospitalflow_pharmacy.handovers(hospital_id,request_id,item_id,preparation_id,transaction_id,
        quantity,issued_by_staff_id,receiver_staff_id)
    VALUES(h,r.id,i.id,p.id,tx_key,p.quantity,actor,receiver_key) RETURNING id INTO result;
    FOR a IN SELECT * FROM hospitalflow_pharmacy.stock_reservations
        WHERE hospital_id=h AND item_id=i.id AND ended_at IS NULL ORDER BY batch_id,location_id,id
    LOOP
        b := hospitalflow_pharmacy.get_batch(h,a.batch_id);
        PERFORM hospitalflow_pharmacy.require_state(hospitalflow_pharmacy.stock_status(b,hospitalflow_pharmacy.get_location(h,a.location_id))='ELIGIBLE',
            'Issue requires eligible stock at the custody transition.');
        UPDATE hospitalflow_pharmacy.stock_reservations SET ended_by_staff_id=actor,ended_at=GREATEST(clock_timestamp(),reserved_at),
            end_reason='ISSUED' WHERE id=a.id;
        line_no := line_no+1;
        entry_key := hospitalflow_pharmacy.add_stock_line(b,tx_key,line_no,a.location_id,-a.quantity,i.base_unit_id,a.quantity,NULL);
        INSERT INTO hospitalflow_pharmacy.handover_lines(hospital_id,handover_id,item_id,preparation_id,reservation_id,transaction_id,stock_entry_id)
        VALUES(h,result,i.id,p.id,a.id,tx_key,entry_key);
    END LOOP;
    PERFORM hospitalflow_pharmacy.touch(r);
    PERFORM hospitalflow_pharmacy.event(h,r.id,result,'handover.issued',jsonb_build_object('transactionId',tx_key));
    RETURN hospitalflow_workflow.retain_result(h,'pharmacy_issue',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.get_handover(h uuid,handover_key uuid)
RETURNS hospitalflow_pharmacy.handovers LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE x hospitalflow_pharmacy.handovers%ROWTYPE;
BEGIN
    SELECT * INTO x FROM hospitalflow_pharmacy.handovers WHERE hospital_id=h AND id=handover_key;
    PERFORM hospitalflow_pharmacy.authorize(x.id IS NOT NULL);
    RETURN x;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.confirm_handover(h uuid,handover_key uuid,accept_value boolean,quantity_value text,
    discrepancy_value hospitalflow_pharmacy.custody_discrepancy,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE x hospitalflow_pharmacy.handovers := hospitalflow_pharmacy.get_handover(h,handover_key);
    i hospitalflow_pharmacy.request_items := hospitalflow_pharmacy.get_item(h,x.item_id);
    r hospitalflow_pharmacy.requests := hospitalflow_pharmacy.lock_request(h,i.request_id);
    actor uuid := hospitalflow_pharmacy.care_actor(h,r.encounter_id,r.source_department_id,
        ARRAY['DOCTOR','NURSE','HEAD_NURSE'],'pharmacy.handover.receive');
    t hospitalflow_workflow.tasks := hospitalflow_pharmacy.task(i);
    quantity numeric;
    result uuid;
BEGIN
    PERFORM hospitalflow_pharmacy.authorize(actor=x.receiver_staff_id);
    result := hospitalflow_workflow.claim(h,'pharmacy_handover_confirm',retry_key,jsonb_build_array(handover_key,accept_value,quantity_value,discrepancy_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_pharmacy.require_open(r);
    PERFORM hospitalflow_pharmacy.require_version(r.version,expected);
    SELECT * INTO STRICT x FROM hospitalflow_pharmacy.handovers WHERE hospital_id=h AND id=handover_key FOR UPDATE;
    quantity := hospitalflow_pharmacy.parse_quantity(quantity_value,hospitalflow_pharmacy.unit_places(h,i.base_unit_id),false);
    PERFORM hospitalflow_pharmacy.require_state(accept_value=(discrepancy_value IS NULL) AND t.status='VERIFIED'
        AND (NOT accept_value OR (quantity=x.quantity AND NOT EXISTS (
            SELECT 1 FROM hospitalflow_pharmacy.return_receipts z JOIN hospitalflow_pharmacy.handover_lines y
                ON y.hospital_id=z.hospital_id AND y.id=z.handover_line_id
            WHERE z.hospital_id=h AND y.handover_id=x.id
        ))),'Acceptance requires the exact issued custody and quantity. Record discrepancies explicitly.');
    INSERT INTO hospitalflow_pharmacy.handover_receipts(handover_id,hospital_id,accepted,discrepancy,received_quantity,received_by_staff_id)
    VALUES(x.id,h,accept_value,discrepancy_value,quantity,actor);
    UPDATE hospitalflow_pharmacy.handovers SET custody_version=custody_version+1 WHERE id=x.id;
    IF accept_value THEN
        UPDATE hospitalflow_workflow.task_assignments SET status='FINISHED',ended_at=GREATEST(clock_timestamp(),created_at)
        WHERE hospital_id=h AND task_id=t.id AND status='ACCEPTED' AND ended_at IS NULL;
        PERFORM hospitalflow_pharmacy.require_state(FOUND,'Handover requires the accepted pharmacy assignment.');
        UPDATE hospitalflow_workflow.tasks SET status='COMPLETED',version=version+1 WHERE id=t.id;
    END IF;
    PERFORM hospitalflow_pharmacy.touch(r);
    PERFORM hospitalflow_pharmacy.event(h,r.id,x.id,CASE WHEN accept_value THEN 'handover.received' ELSE 'handover.discrepancy' END,
        jsonb_strip_nulls(jsonb_build_object('discrepancy',discrepancy_value)));
    RETURN hospitalflow_workflow.retain_result(h,'pharmacy_handover_confirm',retry_key,x.id);
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.record_return(h uuid,line_key uuid,product_key uuid,batch_key uuid,quarantine_key uuid,
    unit_key uuid,quantity_value text,condition_value hospitalflow_pharmacy.return_condition,reference_value text,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE l hospitalflow_pharmacy.stock_locations := hospitalflow_pharmacy.get_location(h,quarantine_key);
    actor uuid := hospitalflow_pharmacy.location_actor(l,'pharmacy.return.record');
    line hospitalflow_pharmacy.handover_lines%ROWTYPE;
    handover hospitalflow_pharmacy.handovers%ROWTYPE;
    r hospitalflow_pharmacy.requests%ROWTYPE;
    origin hospitalflow_pharmacy.stock_entries%ROWTYPE;
    batch hospitalflow_pharmacy.batches%ROWTYPE;
    amount record;
    remaining numeric;
    tx_key uuid;
    entry_key uuid;
    result uuid;
BEGIN
    SELECT * INTO line FROM hospitalflow_pharmacy.handover_lines WHERE hospital_id=h AND id=line_key;
    PERFORM hospitalflow_pharmacy.authorize(line.id IS NOT NULL);
    handover := hospitalflow_pharmacy.get_handover(h,line.handover_id);
    SELECT * INTO STRICT r FROM hospitalflow_pharmacy.requests WHERE hospital_id=h AND id=handover.request_id;
    PERFORM hospitalflow_pharmacy.authorize(l.department_id=r.department_id);
    result := hospitalflow_workflow.claim(h,'pharmacy_return',retry_key,jsonb_build_array(line_key,product_key,batch_key,quarantine_key,
        unit_key,quantity_value,condition_value,reference_value));
    IF result IS NOT NULL THEN RETURN result; END IF;
    SELECT * INTO STRICT origin FROM hospitalflow_pharmacy.stock_entries
    WHERE hospital_id=h AND transaction_id=line.transaction_id AND id=line.stock_entry_id;
    PERFORM hospitalflow_pharmacy.require_state(l.kind='QUARANTINE' AND condition_value IS NOT NULL AND reference_value IS NOT NULL
        AND product_key=origin.product_id AND batch_key=origin.batch_id,
        'Return requires the exact issued product, batch, custody reference and quarantine location.');
    -- Match the custody confirmation lock order before the ledger and audit foreign keys.
    -- Returns can occur after encounter closure and do not acquire a clinical lock.
    PERFORM hospitalflow_workflow.lock_request(h,r.id);
    PERFORM 1 FROM hospitalflow_pharmacy.requests q WHERE q.hospital_id=h AND q.id=r.id FOR UPDATE;
    PERFORM hospitalflow_pharmacy.lock_locations(h,ARRAY[l.id]);
    batch := hospitalflow_pharmacy.lock_batch(h,batch_key);
    PERFORM hospitalflow_pharmacy.require_no_open_count(h,batch.id,l.id);
    SELECT * INTO STRICT handover FROM hospitalflow_pharmacy.handovers WHERE hospital_id=h AND id=line.handover_id FOR UPDATE;
    SELECT * INTO STRICT amount FROM hospitalflow_pharmacy.convert_quantity(h,batch.product_revision_id,batch.base_unit_id,unit_key,quantity_value);
    SELECT -origin.signed_quantity-COALESCE(sum(x.quantity),0) INTO remaining FROM hospitalflow_pharmacy.return_receipts x
    WHERE x.hospital_id=h AND x.handover_line_id=line.id;
    PERFORM hospitalflow_pharmacy.require_state(amount.base_quantity<=remaining,'Return cannot exceed the remaining issued quantity.');
    tx_key := hospitalflow_pharmacy.open_movement(h,r.id,'RETURN',reference_value,actor);
    entry_key := hospitalflow_pharmacy.add_stock_line(batch,tx_key,1,l.id,amount.base_quantity,unit_key,amount.input_quantity,amount.conversion_id);
    INSERT INTO hospitalflow_pharmacy.return_receipts(hospital_id,handover_line_id,transaction_id,stock_entry_id,quantity,condition,received_by_staff_id)
    VALUES(h,line.id,tx_key,entry_key,amount.base_quantity,condition_value,actor) RETURNING id INTO result;
    UPDATE hospitalflow_pharmacy.handovers SET custody_version=custody_version+1 WHERE id=handover.id;
    PERFORM hospitalflow_pharmacy.event(h,r.id,result,'return.quarantined',jsonb_build_object('handoverLineId',line.id,'transactionId',tx_key));
    RETURN hospitalflow_workflow.retain_result(h,'pharmacy_return',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.close_request(h uuid,request_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_pharmacy.requests := hospitalflow_pharmacy.lock_request(h,request_key);
    w hospitalflow_workflow.service_requests%ROWTYPE;
    cancel_all boolean;
    result uuid;
BEGIN
    PERFORM hospitalflow_pharmacy.pharmacy_actor(r,'pharmacy.request.complete');
    result := hospitalflow_workflow.claim(h,'pharmacy_request_close',retry_key,jsonb_build_array(request_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_pharmacy.require_version(r.version,expected);
    PERFORM hospitalflow_pharmacy.require_state(NOT EXISTS (
        SELECT 1 FROM hospitalflow_pharmacy.request_items i JOIN hospitalflow_workflow.tasks t ON t.hospital_id=i.hospital_id AND t.id=i.task_id
        LEFT JOIN hospitalflow_pharmacy.handovers x ON x.hospital_id=i.hospital_id AND x.item_id=i.id
        LEFT JOIN hospitalflow_pharmacy.handover_receipts y ON y.hospital_id=x.hospital_id AND y.handover_id=x.id
        WHERE i.hospital_id=h AND i.request_id=r.id AND NOT (
            (t.status='CANCELLED' AND i.disposed_at IS NOT NULL) OR (t.status='COMPLETED' AND y.accepted IS NOT DISTINCT FROM true)
        )
    ) AND NOT EXISTS (
        SELECT 1 FROM hospitalflow_pharmacy.stock_reservations a WHERE a.hospital_id=h AND a.request_id=r.id AND a.ended_at IS NULL
    ),'Resolve every item, reservation and issued custody before completion.');
    SELECT * INTO STRICT w FROM hospitalflow_workflow.service_requests WHERE hospital_id=h AND id=r.id;
    cancel_all := NOT EXISTS (SELECT 1 FROM hospitalflow_workflow.tasks t WHERE t.hospital_id=h AND t.request_id=r.id AND t.status='COMPLETED');
    result := hospitalflow_workflow.finish_request_internal(h,r.id,cancel_all,w.version,gen_random_uuid());
    PERFORM hospitalflow_pharmacy.touch(r);
    PERFORM hospitalflow_pharmacy.event(h,r.id,r.id,CASE WHEN cancel_all THEN 'request.cancelled' ELSE 'request.completed' END);
    RETURN hospitalflow_workflow.retain_result(h,'pharmacy_request_close',retry_key,result);
END;
$$;


CREATE FUNCTION hospitalflow_pharmacy.read_units(h uuid)
RETURNS TABLE(unit_id uuid,code text,label text,decimal_places integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_pharmacy.authorize(hospitalflow_care.current_staff(h) IS NOT NULL
        AND hospitalflow_iam.has_hospital_permission(h,'pharmacy.catalog.read'));
    RETURN QUERY SELECT u.id,u.code::text,u.label::text,u.decimal_places::integer FROM hospitalflow_pharmacy.inventory_units u
    WHERE u.hospital_id=h ORDER BY u.code;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.read_catalog(h uuid,max_rows integer,page_offset integer DEFAULT 0)
RETURNS TABLE(product_id uuid,code text,revision_id uuid,revision integer,display_name text,form_code text,strength_label text,base_unit_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_pharmacy.authorize(hospitalflow_care.current_staff(h) IS NOT NULL
        AND hospitalflow_iam.has_hospital_permission(h,'pharmacy.catalog.read'));
    PERFORM hospitalflow_pharmacy.require_state(max_rows BETWEEN 1 AND 100 AND page_offset>=0,'Invalid catalog page.');
    RETURN QUERY SELECT p.id,p.code::text,v.id,v.revision,v.display_name::text,v.form_code::text,v.strength_label::text,p.base_unit_id
    FROM hospitalflow_pharmacy.products p JOIN LATERAL (SELECT x.* FROM hospitalflow_pharmacy.product_revisions x
        WHERE x.hospital_id=p.hospital_id AND x.product_id=p.id ORDER BY x.revision DESC LIMIT 1) v ON true
    WHERE p.hospital_id=h AND p.active ORDER BY p.code LIMIT max_rows OFFSET page_offset;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.read_conversions(h uuid,revision_key uuid)
RETURNS TABLE(conversion_id uuid,input_unit_id uuid,kind text,factor text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_pharmacy.authorize(hospitalflow_care.current_staff(h) IS NOT NULL
        AND hospitalflow_iam.has_hospital_permission(h,'pharmacy.catalog.read'));
    RETURN QUERY SELECT c.id,c.input_unit_id,c.kind::text,c.factor::text FROM hospitalflow_pharmacy.unit_conversions c
    WHERE c.hospital_id=h AND c.product_revision_id=revision_key ORDER BY c.input_unit_id;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.read_locations(h uuid,dept uuid)
RETURNS TABLE(location_id uuid,code text,label text,kind text,active boolean,version integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_pharmacy.authorize(hospitalflow_pharmacy.pharmacy_permission(h,hospitalflow_care.current_staff(h),dept,'pharmacy.inventory.read')
        OR hospitalflow_coordination.has_staff_permission(h,hospitalflow_care.current_staff(h),'HOSPITAL_ADMIN','pharmacy.stock.location.manage')
        OR (hospitalflow_coordination.has_staff_permission(h,hospitalflow_care.current_staff(h),'DEPARTMENT_ADMIN','pharmacy.stock.location.manage')
            AND hospitalflow_appointments.in_department(h,hospitalflow_care.current_staff(h),dept)));
    RETURN QUERY SELECT l.id,l.code::text,l.label::text,l.kind::text,l.active,l.version
    FROM hospitalflow_pharmacy.stock_locations l WHERE l.hospital_id=h AND l.department_id=dept ORDER BY l.code;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.inventory_context(h uuid,location_key uuid)
RETURNS hospitalflow_pharmacy.stock_locations LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE l hospitalflow_pharmacy.stock_locations := hospitalflow_pharmacy.get_location(h,location_key);
BEGIN
    PERFORM hospitalflow_pharmacy.authorize(hospitalflow_pharmacy.pharmacy_permission(h,hospitalflow_care.current_staff(h),
        l.department_id,'pharmacy.inventory.read'));
    RETURN l;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.read_availability(h uuid,location_key uuid,product_key uuid,max_rows integer,page_offset integer DEFAULT 0)
RETURNS TABLE(batch_id uuid,lot_code text,product_id uuid,revision_id uuid,base_unit_id uuid,expires_on text,classification text,
    physical_quantity text,eligible_quantity text,reserved_quantity text,available_quantity text,balance_version integer,safety_generation integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE l hospitalflow_pharmacy.stock_locations := hospitalflow_pharmacy.inventory_context(h,location_key);
BEGIN
    PERFORM hospitalflow_pharmacy.require_state(max_rows BETWEEN 1 AND 100 AND page_offset>=0,'Invalid availability page.');
    RETURN QUERY SELECT b.id,b.lot_code::text,b.product_id,b.product_revision_id,b.base_unit_id,
        to_char(b.expires_on,'YYYY-MM-DD'),q.status,s.on_hand::text,
        (CASE WHEN q.status='ELIGIBLE' THEN s.on_hand ELSE 0 END)::text,s.reserved::text,
        (CASE WHEN q.status='ELIGIBLE' THEN s.on_hand-s.reserved ELSE 0 END)::text,s.version,b.safety_generation
    FROM hospitalflow_pharmacy.stock_balances s JOIN hospitalflow_pharmacy.batches b ON b.hospital_id=s.hospital_id AND b.id=s.batch_id
    CROSS JOIN LATERAL (SELECT hospitalflow_pharmacy.stock_status(b,l) AS status) q
    WHERE s.hospital_id=h AND s.location_id=l.id AND (product_key IS NULL OR b.product_id=product_key)
    ORDER BY b.expires_on NULLS LAST,b.id LIMIT max_rows OFFSET page_offset;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.read_ledger(h uuid,location_key uuid,batch_key uuid,max_rows integer,page_offset integer DEFAULT 0)
RETURNS TABLE(entry_id uuid,transaction_id uuid,kind text,batch_id uuid,base_unit_id uuid,input_unit_id uuid,conversion_id uuid,
    input_quantity text,signed_quantity text,recorded_at text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE l hospitalflow_pharmacy.stock_locations := hospitalflow_pharmacy.inventory_context(h,location_key);
BEGIN
    PERFORM hospitalflow_pharmacy.require_state(max_rows BETWEEN 1 AND 100 AND page_offset>=0,'Invalid ledger page.');
    RETURN QUERY SELECT e.id,e.transaction_id,t.kind::text,e.batch_id,e.base_unit_id,e.input_unit_id,e.conversion_id,
        e.input_quantity::text,e.signed_quantity::text,hospitalflow_appointments.utc_text(t.recorded_at)
    FROM hospitalflow_pharmacy.stock_entries e JOIN hospitalflow_pharmacy.stock_transactions t
        ON t.hospital_id=e.hospital_id AND t.id=e.transaction_id
    WHERE e.hospital_id=h AND e.location_id=l.id AND (batch_key IS NULL OR e.batch_id=batch_key)
    ORDER BY t.recorded_at DESC,t.id,e.line_number LIMIT max_rows OFFSET page_offset;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.verify_inventory(h uuid,location_key uuid,batch_key uuid,max_rows integer,page_offset integer DEFAULT 0)
RETURNS TABLE(batch_id uuid,recorded_quantity text,ledger_quantity text,recorded_reserved_quantity text,allocation_quantity text,consistent boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE l hospitalflow_pharmacy.stock_locations := hospitalflow_pharmacy.inventory_context(h,location_key);
BEGIN
    PERFORM hospitalflow_pharmacy.require_state(max_rows BETWEEN 1 AND 100 AND page_offset>=0,'Invalid reconciliation page.');
    RETURN QUERY SELECT s.batch_id,s.on_hand::text,q.amount::text,s.reserved::text,a.amount::text,
        s.on_hand=q.amount AND s.reserved=a.amount
    FROM hospitalflow_pharmacy.stock_balances s
    CROSS JOIN LATERAL (SELECT COALESCE(sum(e.signed_quantity),0) AS amount FROM hospitalflow_pharmacy.stock_entries e
        WHERE e.hospital_id=s.hospital_id AND e.location_id=s.location_id AND e.batch_id=s.batch_id) q
    CROSS JOIN LATERAL (SELECT COALESCE(sum(x.quantity),0) AS amount FROM hospitalflow_pharmacy.stock_reservations x
        WHERE x.hospital_id=s.hospital_id AND x.location_id=s.location_id AND x.batch_id=s.batch_id AND x.ended_at IS NULL) a
    WHERE s.hospital_id=h AND s.location_id=l.id AND (batch_key IS NULL OR s.batch_id=batch_key)
    ORDER BY s.batch_id LIMIT max_rows OFFSET page_offset;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.read_counts(h uuid,location_key uuid,batch_key uuid,max_rows integer,page_offset integer DEFAULT 0)
RETURNS TABLE(count_id uuid,batch_id uuid,recorded_quantity text,counted_quantity text,reserved_at_count text,
    disposition text,prior_id uuid,transaction_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE l hospitalflow_pharmacy.stock_locations := hospitalflow_pharmacy.inventory_context(h,location_key);
BEGIN
    PERFORM hospitalflow_pharmacy.require_state(max_rows BETWEEN 1 AND 100 AND page_offset>=0,'Invalid count history page.');
    RETURN QUERY SELECT c.id,c.batch_id,c.recorded_quantity::text,c.counted_quantity::text,c.reserved_at_count::text,
        c.disposition::text,c.replaces_id,c.transaction_id
    FROM hospitalflow_pharmacy.reconciliations c WHERE c.hospital_id=h AND c.location_id=l.id AND (batch_key IS NULL OR c.batch_id=batch_key)
    ORDER BY c.counted_at DESC,c.id LIMIT max_rows OFFSET page_offset;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.read_restrictions(h uuid,batch_key uuid,max_rows integer,page_offset integer DEFAULT 0)
RETURNS TABLE(restriction_id uuid,reason text,recorded_at text,cleared_at text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE b hospitalflow_pharmacy.batches := hospitalflow_pharmacy.get_batch(h,batch_key);
BEGIN
    PERFORM hospitalflow_pharmacy.authorize(hospitalflow_pharmacy.pharmacy_permission(h,hospitalflow_care.current_staff(h),
        b.steward_department_id,'pharmacy.inventory.read'));
    PERFORM hospitalflow_pharmacy.require_state(max_rows BETWEEN 1 AND 100 AND page_offset>=0,'Invalid restriction history page.');
    RETURN QUERY SELECT v.id,v.reason::text,hospitalflow_appointments.utc_text(v.recorded_at),hospitalflow_appointments.utc_text(v.cleared_at)
    FROM hospitalflow_pharmacy.batch_restrictions v WHERE v.hospital_id=h AND v.batch_id=b.id
    ORDER BY v.recorded_at DESC,v.id LIMIT max_rows OFFSET page_offset;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.read_request(h uuid,request_key uuid)
RETURNS TABLE(request_id uuid,status text,priority text,version integer,total_items bigint,resolved_items bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_pharmacy.requests := hospitalflow_pharmacy.read_request_context(h,request_key,'pharmacy.request.read');
BEGIN
    RETURN QUERY SELECT r.id,w.status::text,w.priority::text,r.version,count(t.id),
        count(t.id) FILTER (WHERE t.status IN ('COMPLETED','CANCELLED'))
    FROM hospitalflow_workflow.service_requests w JOIN hospitalflow_workflow.tasks t ON t.hospital_id=w.hospital_id AND t.request_id=w.id
    WHERE w.hospital_id=h AND w.id=r.id GROUP BY w.status,w.priority;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.read_items(h uuid,request_key uuid)
RETURNS TABLE(item_id uuid,item_position integer,product_id uuid,revision_id uuid,display_name text,ordered_unit_id uuid,ordered_quantity text,
    base_unit_id uuid,base_quantity text,reserved_quantity text,review_decision text,task_status text,allocation_status text,
    preparation_id uuid,verified boolean,handover_id uuid,custody_status text,replaces_id uuid,disposition_reason text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_pharmacy.requests := hospitalflow_pharmacy.read_request_context(h,request_key,'pharmacy.request.read');
BEGIN
    RETURN QUERY SELECT i.id,i.position,i.product_id,i.product_revision_id,v.display_name::text,i.ordered_unit_id,i.ordered_quantity::text,
        i.base_unit_id,i.base_quantity::text,a.quantity::text,y.decision::text,t.status::text,
        CASE WHEN x.id IS NOT NULL THEN 'ISSUED' WHEN a.quantity=0 THEN 'UNRESERVED'
            WHEN a.blocked THEN 'ATTENTION_REQUIRED' WHEN a.quantity<i.base_quantity THEN 'PARTIALLY_RESERVED' ELSE 'RESERVED' END,
        p.id,verify.approved,x.id,CASE WHEN x.id IS NULL THEN NULL WHEN c.accepted THEN 'RECEIVED'
            WHEN c.handover_id IS NOT NULL THEN 'DISCREPANCY' ELSE 'PENDING' END,i.replaces_id,i.disposition_reason::text
    FROM hospitalflow_pharmacy.request_items i
    JOIN hospitalflow_pharmacy.product_revisions v ON v.hospital_id=i.hospital_id AND v.id=i.product_revision_id
    JOIN hospitalflow_workflow.tasks t ON t.hospital_id=i.hospital_id AND t.id=i.task_id
    LEFT JOIN hospitalflow_pharmacy.item_reviews y ON y.hospital_id=i.hospital_id AND y.item_id=i.id
    CROSS JOIN LATERAL (SELECT COALESCE(sum(s.quantity),0) AS quantity,COALESCE(bool_or(
        s.safety_generation<>b.safety_generation OR hospitalflow_pharmacy.stock_status(b,l)<>'ELIGIBLE'),false) AS blocked
        FROM hospitalflow_pharmacy.stock_reservations s
        JOIN hospitalflow_pharmacy.batches b ON b.hospital_id=s.hospital_id AND b.id=s.batch_id
        JOIN hospitalflow_pharmacy.stock_locations l ON l.hospital_id=s.hospital_id AND l.id=s.location_id
        WHERE s.hospital_id=i.hospital_id AND s.item_id=i.id AND s.ended_at IS NULL) a
    LEFT JOIN LATERAL (SELECT x0.id FROM hospitalflow_pharmacy.preparations x0 WHERE x0.hospital_id=i.hospital_id AND x0.item_id=i.id
        ORDER BY x0.revision DESC LIMIT 1) p ON true
    LEFT JOIN hospitalflow_pharmacy.preparation_verifications verify ON verify.hospital_id=i.hospital_id AND verify.preparation_id=p.id
    LEFT JOIN hospitalflow_pharmacy.handovers x ON x.hospital_id=i.hospital_id AND x.item_id=i.id
    LEFT JOIN hospitalflow_pharmacy.handover_receipts c ON c.hospital_id=x.hospital_id AND c.handover_id=x.id
    WHERE i.hospital_id=h AND i.request_id=r.id ORDER BY i.position;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.read_allocations(h uuid,item_key uuid,max_rows integer,page_offset integer DEFAULT 0)
RETURNS TABLE(reservation_id uuid,batch_id uuid,location_id uuid,lot_code text,quantity text,base_unit_id uuid,status text,end_reason text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE i hospitalflow_pharmacy.request_items := hospitalflow_pharmacy.get_item(h,item_key);
BEGIN
    PERFORM hospitalflow_pharmacy.read_request_context(h,i.request_id,'pharmacy.request.read');
    PERFORM hospitalflow_pharmacy.require_state(max_rows BETWEEN 1 AND 100 AND page_offset>=0,'Invalid allocation page.');
    RETURN QUERY SELECT a.id,a.batch_id,a.location_id,b.lot_code::text,a.quantity::text,a.base_unit_id,
        CASE WHEN a.ended_at IS NOT NULL THEN a.end_reason::text
            WHEN a.safety_generation<>b.safety_generation OR hospitalflow_pharmacy.stock_status(b,l)<>'ELIGIBLE' THEN 'ATTENTION_REQUIRED'
            ELSE 'RESERVED' END,a.end_reason::text
    FROM hospitalflow_pharmacy.stock_reservations a
    JOIN hospitalflow_pharmacy.batches b ON b.hospital_id=a.hospital_id AND b.id=a.batch_id
    JOIN hospitalflow_pharmacy.stock_locations l ON l.hospital_id=a.hospital_id AND l.id=a.location_id
    WHERE a.hospital_id=h AND a.item_id=i.id ORDER BY b.expires_on,b.id,a.request_version,a.id LIMIT max_rows OFFSET page_offset;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.read_handover(h uuid,handover_key uuid,max_rows integer,page_offset integer DEFAULT 0)
RETURNS TABLE(line_id uuid,batch_id uuid,product_id uuid,base_unit_id uuid,lot_code text,issued_quantity text,returned_quantity text,
    issued_at text,receipt_status text,discrepancy text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE x hospitalflow_pharmacy.handovers := hospitalflow_pharmacy.get_handover(h,handover_key);
BEGIN
    PERFORM hospitalflow_pharmacy.read_request_context(h,x.request_id,'pharmacy.history.read');
    PERFORM hospitalflow_pharmacy.require_state(max_rows BETWEEN 1 AND 100 AND page_offset>=0,'Invalid custody page.');
    RETURN QUERY SELECT y.id,e.batch_id,e.product_id,e.base_unit_id,b.lot_code::text,(-e.signed_quantity)::text,
        a.quantity::text,hospitalflow_appointments.utc_text(x.issued_at),
        CASE WHEN c.accepted THEN 'RECEIVED' WHEN c.handover_id IS NOT NULL THEN 'DISCREPANCY' ELSE 'PENDING' END,c.discrepancy::text
    FROM hospitalflow_pharmacy.handover_lines y
    JOIN hospitalflow_pharmacy.stock_entries e ON e.hospital_id=y.hospital_id AND e.transaction_id=y.transaction_id AND e.id=y.stock_entry_id
    JOIN hospitalflow_pharmacy.batches b ON b.hospital_id=e.hospital_id AND b.id=e.batch_id
    LEFT JOIN hospitalflow_pharmacy.handover_receipts c ON c.hospital_id=y.hospital_id AND c.handover_id=y.handover_id
    CROSS JOIN LATERAL (SELECT COALESCE(sum(z.quantity),0) AS quantity FROM hospitalflow_pharmacy.return_receipts z
        WHERE z.hospital_id=y.hospital_id AND z.handover_line_id=y.id) a
    WHERE y.hospital_id=h AND y.handover_id=x.id ORDER BY e.line_number LIMIT max_rows OFFSET page_offset;
END;
$$;

CREATE FUNCTION hospitalflow_pharmacy.read_history(h uuid,request_key uuid,max_rows integer,page_offset integer DEFAULT 0)
RETURNS TABLE(event_type text,resource_id uuid,recorded_at text,facts jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_pharmacy.requests := hospitalflow_pharmacy.read_request_context(h,request_key,'pharmacy.history.read');
BEGIN
    PERFORM hospitalflow_pharmacy.require_state(max_rows BETWEEN 1 AND 100 AND page_offset>=0,'Invalid pharmacy history page.');
    RETURN QUERY SELECT e.event_type::text,e.resource_id,hospitalflow_appointments.utc_text(e.created_at),e.details
    FROM hospitalflow_workflow.workflow_events e WHERE e.hospital_id=h AND e.request_id=r.id AND e.event_type LIKE 'pharmacy.%'
    ORDER BY e.created_at DESC,e.id DESC LIMIT max_rows OFFSET page_offset;
END;
$$;


CREATE FUNCTION hospitalflow_pharmacy.guard_item_quantity()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_pharmacy.require_state(hospitalflow_pharmacy.quantity_consistent(NEW.hospital_id,NEW.base_unit_id,
        NEW.ordered_unit_id,NEW.ordered_quantity,NEW.base_quantity,NEW.conversion_id),'An item requires exact pinned unit semantics.');
    RETURN NEW;
END;
$$;
CREATE TRIGGER pharmacy_item_quantity BEFORE INSERT ON hospitalflow_pharmacy.request_items
FOR EACH ROW EXECUTE FUNCTION hospitalflow_pharmacy.guard_item_quantity();

CREATE FUNCTION hospitalflow_pharmacy.guard_preparation_snapshot()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_pharmacy.require_state(EXISTS (
        SELECT 1 FROM hospitalflow_pharmacy.request_items i JOIN hospitalflow_workflow.task_verifications v
            ON v.hospital_id=i.hospital_id AND v.task_id=i.task_id AND v.id=NEW.workflow_verification_id
        WHERE i.hospital_id=NEW.hospital_id AND i.id=NEW.item_id AND i.request_id=NEW.request_id
            AND i.task_id=NEW.task_id AND i.base_quantity=NEW.quantity AND v.submitted_by_staff_id=NEW.prepared_by_staff_id
    ) AND (SELECT sum(s.quantity) FROM hospitalflow_pharmacy.preparation_allocations p
        JOIN hospitalflow_pharmacy.stock_reservations s ON s.hospital_id=p.hospital_id AND s.id=p.reservation_id AND s.item_id=p.item_id
        WHERE p.hospital_id=NEW.hospital_id AND p.item_id=NEW.item_id AND p.preparation_id=NEW.id)=NEW.quantity,
        'The preparation snapshot must match the authorized quantity and native verification.');
    RETURN NEW;
END;
$$;
CREATE CONSTRAINT TRIGGER pharmacy_preparation_snapshot AFTER INSERT ON hospitalflow_pharmacy.preparations
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION hospitalflow_pharmacy.guard_preparation_snapshot();

CREATE FUNCTION hospitalflow_pharmacy.guard_receipt()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_pharmacy.require_state(EXISTS (
        SELECT 1 FROM hospitalflow_pharmacy.handovers x WHERE x.hospital_id=NEW.hospital_id AND x.id=NEW.handover_id
            AND x.receiver_staff_id=NEW.received_by_staff_id AND (NOT NEW.accepted OR x.quantity=NEW.received_quantity)
    ),'Receipt must match its named recipient and accepted quantity.');
    RETURN NEW;
END;
$$;
CREATE TRIGGER pharmacy_custody_receipt_guard BEFORE INSERT ON hospitalflow_pharmacy.handover_receipts
FOR EACH ROW EXECUTE FUNCTION hospitalflow_pharmacy.guard_receipt();

CREATE FUNCTION hospitalflow_pharmacy.protect_projection()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_pharmacy.require_state(TG_OP IN ('INSERT','UPDATE') AND pg_trigger_depth()>1,
        'Balances change only through stock movements and reservation evidence.');
    RETURN NEW;
END;
$$;
CREATE TRIGGER pharmacy_balance_guard BEFORE INSERT OR UPDATE OR DELETE ON hospitalflow_pharmacy.stock_balances
FOR EACH ROW EXECUTE FUNCTION hospitalflow_pharmacy.protect_projection();

CREATE FUNCTION hospitalflow_pharmacy.protect_rows()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE allowed text[];
BEGIN
    IF TG_OP<>'UPDATE' THEN
        RAISE EXCEPTION 'Pharmacy history is retained.' USING ERRCODE='23514';
    END IF;
    CASE TG_TABLE_NAME
        WHEN 'products' THEN
            allowed := ARRAY['active','version'];
            PERFORM hospitalflow_pharmacy.require_state(NEW.version=OLD.version+1,'Product version must advance once.');
        WHEN 'stock_locations' THEN
            allowed := ARRAY['label','active','version'];
            PERFORM hospitalflow_pharmacy.require_state(NEW.version=OLD.version+1,'Location version must advance once.');
        WHEN 'batches' THEN
            allowed := ARRAY['safety_generation'];
            PERFORM hospitalflow_pharmacy.require_state(NEW.safety_generation=OLD.safety_generation+1,'Batch generation must advance once.');
        WHEN 'batch_restrictions' THEN
            allowed := ARRAY['cleared_at','cleared_by_staff_id','clearance_reference'];
            PERFORM hospitalflow_pharmacy.require_state(OLD.cleared_at IS NULL AND NEW.cleared_at IS NOT NULL,'Restriction clearance is final.');
        WHEN 'requests' THEN
            allowed := ARRAY['version'];
            PERFORM hospitalflow_pharmacy.require_state(NEW.version=OLD.version+1,'Request version must advance once.');
        WHEN 'request_items' THEN
            allowed := ARRAY['disposed_at','disposed_by_staff_id','disposition_reason'];
            PERFORM hospitalflow_pharmacy.require_state(OLD.disposed_at IS NULL AND NEW.disposed_at IS NOT NULL,'Item disposition is final.');
        WHEN 'stock_reservations' THEN
            allowed := ARRAY['ended_at','ended_by_staff_id','end_reason'];
            PERFORM hospitalflow_pharmacy.require_state(OLD.ended_at IS NULL AND NEW.ended_at IS NOT NULL AND (
                (NEW.end_reason='RELEASED' AND NOT EXISTS (SELECT 1 FROM hospitalflow_pharmacy.preparations p
                    WHERE p.hospital_id=OLD.hospital_id AND p.item_id=OLD.item_id))
                OR (NEW.end_reason='ISSUED' AND EXISTS (
                    SELECT 1 FROM hospitalflow_pharmacy.handovers h JOIN hospitalflow_pharmacy.preparation_allocations a
                        ON a.hospital_id=h.hospital_id AND a.preparation_id=h.preparation_id AND a.item_id=h.item_id
                    WHERE h.hospital_id=OLD.hospital_id AND h.item_id=OLD.item_id AND a.reservation_id=OLD.id
                ))
            ),'Active preparation retains responsibility until exact custody issue.');
        WHEN 'handovers' THEN
            allowed := ARRAY['custody_version'];
            PERFORM hospitalflow_pharmacy.require_state(NEW.custody_version=OLD.custody_version+1,'Custody version must advance once.');
        WHEN 'reconciliations' THEN
            allowed := ARRAY['disposition','resolved_by_staff_id','resolved_at','transaction_id'];
            PERFORM hospitalflow_pharmacy.require_state(OLD.resolved_at IS NULL AND NEW.resolved_at IS NOT NULL,
                'A count can be resolved or superseded once.');
        ELSE
            RAISE EXCEPTION 'Pharmacy evidence is immutable.' USING ERRCODE='23514';
    END CASE;
    PERFORM hospitalflow_pharmacy.require_state((to_jsonb(NEW)-allowed)=(to_jsonb(OLD)-allowed),
        'Pharmacy identity, completed movement and historical evidence are immutable.');
    RETURN NEW;
END;
$$;

DO $$
DECLARE relation regclass;
BEGIN
    FOR relation IN SELECT c.oid::regclass FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='hospitalflow_pharmacy' AND c.relkind='r'
    LOOP
        EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',relation);
        EXECUTE format('CREATE POLICY pharmacy_runtime_deny ON %s AS RESTRICTIVE TO hospitalflow_runtime USING (false) WITH CHECK (false)',relation);
        EXECUTE format('CREATE TRIGGER pharmacy_no_truncate BEFORE TRUNCATE ON %s FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_pharmacy.protect_rows()',relation);
        IF relation<>'hospitalflow_pharmacy.stock_balances'::regclass THEN
            EXECUTE format('CREATE TRIGGER pharmacy_protect BEFORE UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION hospitalflow_pharmacy.protect_rows()',relation);
        END IF;
    END LOOP;
END;
$$;

REVOKE ALL ON SCHEMA hospitalflow_pharmacy FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;
REVOKE ALL ON ALL TABLES IN SCHEMA hospitalflow_pharmacy FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hospitalflow_pharmacy FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;
REVOKE ALL ON TYPE
    hospitalflow_pharmacy.conversion_kind,
    hospitalflow_pharmacy.location_kind,
    hospitalflow_pharmacy.restriction_reason,
    hospitalflow_pharmacy.review_decision,
    hospitalflow_pharmacy.item_reason,
    hospitalflow_pharmacy.reservation_end,
    hospitalflow_pharmacy.verification_reason,
    hospitalflow_pharmacy.movement_kind,
    hospitalflow_pharmacy.custody_discrepancy,
    hospitalflow_pharmacy.return_condition,
    hospitalflow_pharmacy.count_reason,
    hospitalflow_pharmacy.count_disposition
FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;

GRANT USAGE ON SCHEMA hospitalflow_pharmacy TO hospitalflow_runtime;
GRANT USAGE ON TYPE hospitalflow_pharmacy.location_kind,hospitalflow_pharmacy.restriction_reason,hospitalflow_pharmacy.review_decision,
    hospitalflow_pharmacy.item_reason,hospitalflow_pharmacy.verification_reason,hospitalflow_pharmacy.custody_discrepancy,
    hospitalflow_pharmacy.return_condition,hospitalflow_pharmacy.count_reason TO hospitalflow_runtime;

GRANT EXECUTE ON FUNCTION
    hospitalflow_pharmacy.configure_unit(uuid,text,text,integer,uuid),
    hospitalflow_pharmacy.configure_product(uuid,text,uuid,boolean,integer,uuid),
    hospitalflow_pharmacy.publish_product(uuid,uuid,text,text,text,text,text,text,uuid,jsonb,integer,uuid),
    hospitalflow_pharmacy.configure_location(uuid,uuid,uuid,text,text,hospitalflow_pharmacy.location_kind,boolean,integer,uuid),
    hospitalflow_pharmacy.register_batch(uuid,uuid,uuid,text,date,text,uuid),
    hospitalflow_pharmacy.receive_stock(uuid,uuid,uuid,uuid,text,text,uuid),
    hospitalflow_pharmacy.transfer_stock(uuid,uuid,uuid,uuid,uuid,text,text,uuid),
    hospitalflow_pharmacy.record_disposal(uuid,uuid,uuid,uuid,text,text,uuid),
    hospitalflow_pharmacy.restrict_batch(uuid,uuid,hospitalflow_pharmacy.restriction_reason,text,integer,uuid),
    hospitalflow_pharmacy.clear_restriction(uuid,uuid,text,integer,uuid),
    hospitalflow_pharmacy.record_count(uuid,uuid,uuid,text,hospitalflow_pharmacy.count_reason,uuid,integer,uuid),
    hospitalflow_pharmacy.approve_count(uuid,uuid,integer,uuid),
    hospitalflow_pharmacy.create_request(uuid,uuid,uuid,uuid,uuid,jsonb,hospitalflow_workflow.priority,uuid),
    hospitalflow_pharmacy.review_item(uuid,uuid,hospitalflow_pharmacy.review_decision,hospitalflow_pharmacy.item_reason,integer,uuid),
    hospitalflow_pharmacy.correct_item(uuid,uuid,uuid,text,integer,uuid),
    hospitalflow_pharmacy.cancel_item(uuid,uuid,hospitalflow_pharmacy.item_reason,integer,uuid),
    hospitalflow_pharmacy.add_dependency(uuid,uuid,uuid,hospitalflow_workflow.dependency_kind,integer,uuid),
    hospitalflow_pharmacy.assign_item(uuid,uuid,uuid,boolean,integer,uuid),
    hospitalflow_pharmacy.respond_assignment(uuid,uuid,uuid,boolean,integer,uuid),
    hospitalflow_pharmacy.reserve_stock(uuid,uuid,uuid,boolean,integer,uuid),
    hospitalflow_pharmacy.release_stock(uuid,uuid,integer,uuid),
    hospitalflow_pharmacy.prepare_item(uuid,uuid,uuid[],text,integer,uuid),
    hospitalflow_pharmacy.verify_preparation(uuid,uuid,boolean,hospitalflow_pharmacy.verification_reason,integer,uuid),
    hospitalflow_pharmacy.issue_item(uuid,uuid,uuid,integer,uuid),
    hospitalflow_pharmacy.confirm_handover(uuid,uuid,boolean,text,hospitalflow_pharmacy.custody_discrepancy,integer,uuid),
    hospitalflow_pharmacy.record_return(uuid,uuid,uuid,uuid,uuid,uuid,text,hospitalflow_pharmacy.return_condition,text,uuid),
    hospitalflow_pharmacy.close_request(uuid,uuid,integer,uuid),
    hospitalflow_pharmacy.read_units(uuid),
    hospitalflow_pharmacy.read_catalog(uuid,integer,integer),
    hospitalflow_pharmacy.read_conversions(uuid,uuid),
    hospitalflow_pharmacy.read_locations(uuid,uuid),
    hospitalflow_pharmacy.read_availability(uuid,uuid,uuid,integer,integer),
    hospitalflow_pharmacy.read_ledger(uuid,uuid,uuid,integer,integer),
    hospitalflow_pharmacy.verify_inventory(uuid,uuid,uuid,integer,integer),
    hospitalflow_pharmacy.read_counts(uuid,uuid,uuid,integer,integer),
    hospitalflow_pharmacy.read_restrictions(uuid,uuid,integer,integer),
    hospitalflow_pharmacy.read_request(uuid,uuid),
    hospitalflow_pharmacy.read_items(uuid,uuid),
    hospitalflow_pharmacy.read_allocations(uuid,uuid,integer,integer),
    hospitalflow_pharmacy.read_handover(uuid,uuid,integer,integer),
    hospitalflow_pharmacy.read_history(uuid,uuid,integer,integer)
TO hospitalflow_runtime;

WITH grants(role_code,permission_code) AS (VALUES
    ('HOSPITAL_ADMIN','pharmacy.catalog.read'),
    ('HOSPITAL_ADMIN','pharmacy.catalog.manage'),
    ('HOSPITAL_ADMIN','pharmacy.stock.location.manage'),
    ('DEPARTMENT_ADMIN','pharmacy.catalog.read'),
    ('DEPARTMENT_ADMIN','pharmacy.stock.location.manage'),
    ('DOCTOR','pharmacy.catalog.read'),
    ('DOCTOR','pharmacy.request.read'),
    ('DOCTOR','pharmacy.handover.receive'),
    ('DOCTOR','pharmacy.history.read'),
    ('DOCTOR','pharmacy.request.create'),
    ('DOCTOR','pharmacy.request.cancel'),
    ('NURSE','pharmacy.catalog.read'),
    ('NURSE','pharmacy.request.read'),
    ('NURSE','pharmacy.handover.receive'),
    ('NURSE','pharmacy.history.read'),
    ('HEAD_NURSE','pharmacy.catalog.read'),
    ('HEAD_NURSE','pharmacy.request.read'),
    ('HEAD_NURSE','pharmacy.handover.receive'),
    ('HEAD_NURSE','pharmacy.history.read'),
    ('PHARMACIST','pharmacy.catalog.read'),
    ('PHARMACIST','pharmacy.batch.register'),
    ('PHARMACIST','pharmacy.inventory.read'),
    ('PHARMACIST','pharmacy.inventory.receive'),
    ('PHARMACIST','pharmacy.inventory.transfer'),
    ('PHARMACIST','pharmacy.inventory.dispose'),
    ('PHARMACIST','pharmacy.inventory.reconcile'),
    ('PHARMACIST','pharmacy.inventory.adjust'),
    ('PHARMACIST','pharmacy.batch.restrict'),
    ('PHARMACIST','pharmacy.batch.restriction.clear'),
    ('PHARMACIST','pharmacy.request.read'),
    ('PHARMACIST','pharmacy.request.review'),
    ('PHARMACIST','pharmacy.request.assign'),
    ('PHARMACIST','pharmacy.request.accept'),
    ('PHARMACIST','pharmacy.request.complete'),
    ('PHARMACIST','pharmacy.stock.reserve'),
    ('PHARMACIST','pharmacy.stock.release'),
    ('PHARMACIST','pharmacy.preparation.record'),
    ('PHARMACIST','pharmacy.preparation.verify'),
    ('PHARMACIST','pharmacy.handover.issue'),
    ('PHARMACIST','pharmacy.return.record'),
    ('PHARMACIST','pharmacy.history.read')
), permissions AS (
    INSERT INTO hospitalflow_iam.permissions(code,description)
    SELECT DISTINCT permission_code,replace(permission_code,'.',' ')||' in the authorized pharmacy context' FROM grants
    RETURNING id,code
)
INSERT INTO hospitalflow_iam.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM grants g
JOIN hospitalflow_iam.roles r ON r.code=g.role_code AND r.scope='HOSPITAL'
JOIN permissions p ON p.code=g.permission_code;

COMMIT;
