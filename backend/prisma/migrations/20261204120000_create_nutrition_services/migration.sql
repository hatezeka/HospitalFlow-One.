BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

CREATE SCHEMA hospitalflow_nutrition;

CREATE TYPE hospitalflow_nutrition.declaration_status AS ENUM ('PRESENT','ABSENT','POSSIBLE','CROSS_CONTACT','UNKNOWN');
CREATE TYPE hospitalflow_nutrition.restriction_kind AS ENUM ('ORAL_HOLD','INGREDIENT','ALLERGEN','CATEGORY','TEXTURE');
CREATE TYPE hospitalflow_nutrition.sensitivity_kind AS ENUM ('ALLERGY','INTOLERANCE');
CREATE TYPE hospitalflow_nutrition.sensitivity_status AS ENUM ('REPORTED','VERIFIED','DISPUTED','RESOLVED');
CREATE TYPE hospitalflow_nutrition.actor_source AS ENUM ('PATIENT','CARE');
CREATE TYPE hospitalflow_nutrition.preference_kind AS ENUM ('PREFER','AVOID');
CREATE TYPE hospitalflow_nutrition.eligibility_status AS ENUM ('NO_KNOWN_CONFLICT','CONFLICT','MISSING_INFORMATION','AUTHORIZATION_EXPIRED','REVIEW_REQUIRED','UNAVAILABLE');
CREATE TYPE hospitalflow_nutrition.portion_state AS ENUM ('HELD','RELEASED','ISSUED','RETAINED');
CREATE TYPE hospitalflow_nutrition.exception_reason AS ENUM ('PATIENT_UNAVAILABLE','PATIENT_DECLINED','DESTINATION','INCORRECT_MEAL','CONTEXT_CHANGED','INCOMPLETE_DECLARATION','RECEIPT_DISCREPANCY','DAMAGED','CANCELLATION_REQUESTED');
CREATE TYPE hospitalflow_nutrition.exception_outcome AS ENUM ('CONTINUE','CLOSE_UNFULFILLED');

CREATE TABLE hospitalflow_nutrition.clinical_policies (
    hospital_id uuid PRIMARY KEY REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    specialization_id uuid NOT NULL,
    configured_by_staff_id uuid NOT NULL,
    configured_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (hospital_id,specialization_id) REFERENCES hospitalflow_care.professional_specializations(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,configured_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_nutrition.patient_contexts (
    hospital_id uuid NOT NULL,
    patient_id uuid NOT NULL,
    version integer NOT NULL DEFAULT 0 CHECK (version>=0),
    PRIMARY KEY (hospital_id,patient_id),
    FOREIGN KEY (hospital_id,patient_id) REFERENCES hospitalflow_care.patients(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_nutrition.allergens (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    code varchar(24) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,23}$'),
    label varchar(100) NOT NULL CHECK (btrim(label)=label AND label<>'' AND label !~ '[[:cntrl:]]'),
    source_reference varchar(80) NOT NULL CHECK (source_reference COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$'),
    configured_by_staff_id uuid NOT NULL,
    configured_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,code),
    FOREIGN KEY (hospital_id,configured_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_nutrition.ingredients (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    code varchar(24) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,23}$'),
    version integer NOT NULL DEFAULT 0 CHECK (version>=0),
    configured_by_staff_id uuid NOT NULL,
    configured_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,code),
    FOREIGN KEY (hospital_id,configured_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_nutrition.ingredient_revisions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    ingredient_id uuid NOT NULL,
    revision integer NOT NULL CHECK (revision>0),
    label varchar(100) NOT NULL CHECK (btrim(label)=label AND label<>'' AND label !~ '[[:cntrl:]]'),
    declarations_complete boolean NOT NULL,
    source_reference varchar(80) NOT NULL CHECK (source_reference COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$'),
    published_by_staff_id uuid NOT NULL,
    published_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    recorded_xid varchar(32) NOT NULL DEFAULT (pg_current_xact_id()::text),
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,ingredient_id,revision),
    UNIQUE (hospital_id,ingredient_id,id),
    FOREIGN KEY (hospital_id,ingredient_id) REFERENCES hospitalflow_nutrition.ingredients(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,published_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_nutrition.ingredient_allergens (
    hospital_id uuid NOT NULL,
    ingredient_revision_id uuid NOT NULL,
    allergen_id uuid NOT NULL,
    declaration hospitalflow_nutrition.declaration_status NOT NULL,
    source_reference varchar(80) NOT NULL CHECK (source_reference COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$'),
    PRIMARY KEY (hospital_id,ingredient_revision_id,allergen_id),
    FOREIGN KEY (hospital_id,ingredient_revision_id) REFERENCES hospitalflow_nutrition.ingredient_revisions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,allergen_id) REFERENCES hospitalflow_nutrition.allergens(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_nutrition.diet_definitions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    code varchar(24) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,23}$'),
    label varchar(100) NOT NULL CHECK (btrim(label)=label AND label<>'' AND label !~ '[[:cntrl:]]'),
    source_reference varchar(80) NOT NULL CHECK (source_reference COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$'),
    configured_by_staff_id uuid NOT NULL,
    configured_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,code),
    FOREIGN KEY (hospital_id,configured_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_nutrition.dietary_authorizations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    patient_id uuid NOT NULL,
    encounter_id uuid NOT NULL,
    diet_id uuid NOT NULL,
    revision integer NOT NULL CHECK (revision>0),
    effective_from timestamptz(3) NOT NULL CHECK (isfinite(effective_from)),
    effective_until timestamptz(3) CHECK (isfinite(effective_until)),
    superseded_at timestamptz(3),
    supersedes_id uuid UNIQUE,
    authorized_by_staff_id uuid NOT NULL,
    source_reference varchar(80) NOT NULL CHECK (source_reference COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$'),
    recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,encounter_id,revision),
    CONSTRAINT dietary_authorizations_encounter_id_id_uq UNIQUE (hospital_id,patient_id,encounter_id,id),
    FOREIGN KEY (hospital_id,patient_id,encounter_id) REFERENCES hospitalflow_care.encounters(hospital_id,patient_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,diet_id) REFERENCES hospitalflow_nutrition.diet_definitions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT dietary_authorizations_encounter_id_supersedes_id_fk FOREIGN KEY (hospital_id,patient_id,encounter_id,supersedes_id) REFERENCES hospitalflow_nutrition.dietary_authorizations(hospital_id,patient_id,encounter_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,authorized_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (effective_until IS NULL OR effective_until>effective_from),
    CHECK (superseded_at IS NULL OR (isfinite(superseded_at) AND superseded_at>=effective_from
        AND (effective_until IS NULL OR superseded_at<effective_until))),
    CHECK ((revision=1)=(supersedes_id IS NULL)),
    CONSTRAINT nutrition_diet_no_overlap EXCLUDE USING gist (
        hospital_id hospitalflow_extensions.gist_uuid_ops WITH =,
        encounter_id hospitalflow_extensions.gist_uuid_ops WITH =,
        tstzrange(effective_from,LEAST(effective_until,superseded_at),'[)') WITH &&
    )
);

CREATE TABLE hospitalflow_nutrition.dietary_restrictions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    patient_id uuid NOT NULL,
    encounter_id uuid NOT NULL,
    kind hospitalflow_nutrition.restriction_kind NOT NULL,
    ingredient_id uuid,
    allergen_id uuid,
    policy_code varchar(24) CHECK (policy_code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,23}$'),
    effective_from timestamptz(3) NOT NULL CHECK (isfinite(effective_from)),
    effective_until timestamptz(3) CHECK (isfinite(effective_until)),
    replaces_id uuid UNIQUE,
    revoked_at timestamptz(3),
    revoked_by_staff_id uuid,
    revocation_reference varchar(80) CHECK (revocation_reference COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$'),
    authorized_by_staff_id uuid NOT NULL,
    source_reference varchar(80) NOT NULL CHECK (source_reference COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$'),
    recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,patient_id,encounter_id,id),
    FOREIGN KEY (hospital_id,patient_id,encounter_id) REFERENCES hospitalflow_care.encounters(hospital_id,patient_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,ingredient_id) REFERENCES hospitalflow_nutrition.ingredients(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,allergen_id) REFERENCES hospitalflow_nutrition.allergens(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT dietary_restrictions_encounter_id_replaces_id_fk FOREIGN KEY (hospital_id,patient_id,encounter_id,replaces_id) REFERENCES hospitalflow_nutrition.dietary_restrictions(hospital_id,patient_id,encounter_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,authorized_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,revoked_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((kind='INGREDIENT')=(ingredient_id IS NOT NULL)),
    CHECK ((kind='ALLERGEN')=(allergen_id IS NOT NULL)),
    CHECK ((kind IN ('CATEGORY','TEXTURE'))=(policy_code IS NOT NULL)),
    CHECK (effective_until IS NULL OR effective_from<effective_until),
    CHECK (num_nonnulls(revoked_at,revoked_by_staff_id,revocation_reference) IN (0,3)),
    CHECK (revoked_at IS NULL OR revoked_at>=recorded_at)
);
CREATE INDEX nutrition_restrictions_encounter_idx ON hospitalflow_nutrition.dietary_restrictions(hospital_id,encounter_id);

CREATE TABLE hospitalflow_nutrition.food_sensitivities (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    patient_id uuid NOT NULL,
    allergen_id uuid,
    kind hospitalflow_nutrition.sensitivity_kind NOT NULL,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,patient_id,id),
    FOREIGN KEY (hospital_id,patient_id) REFERENCES hospitalflow_care.patients(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,allergen_id) REFERENCES hospitalflow_nutrition.allergens(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX nutrition_unique_food_sensitivity ON hospitalflow_nutrition.food_sensitivities(hospital_id,patient_id,kind,allergen_id)
    WHERE allergen_id IS NOT NULL;
CREATE UNIQUE INDEX nutrition_unique_unknown_sensitivity ON hospitalflow_nutrition.food_sensitivities(hospital_id,patient_id,kind)
    WHERE allergen_id IS NULL;

CREATE TABLE hospitalflow_nutrition.sensitivity_evidence (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    patient_id uuid NOT NULL,
    encounter_id uuid NOT NULL,
    sensitivity_id uuid NOT NULL,
    revision integer NOT NULL CHECK (revision>0),
    status hospitalflow_nutrition.sensitivity_status NOT NULL,
    prior_id uuid UNIQUE,
    source hospitalflow_nutrition.actor_source NOT NULL,
    recorded_by_membership_id uuid NOT NULL,
    recorded_by_staff_id uuid,
    source_reference varchar(80) CHECK (source_reference COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$'),
    recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,sensitivity_id,revision),
    UNIQUE (hospital_id,sensitivity_id,id),
    FOREIGN KEY (hospital_id,patient_id,encounter_id) REFERENCES hospitalflow_care.encounters(hospital_id,patient_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,patient_id,sensitivity_id) REFERENCES hospitalflow_nutrition.food_sensitivities(hospital_id,patient_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,sensitivity_id,prior_id) REFERENCES hospitalflow_nutrition.sensitivity_evidence(hospital_id,sensitivity_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,recorded_by_membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,recorded_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((source='PATIENT')=(recorded_by_staff_id IS NULL)),
    CHECK (source='CARE' OR source_reference IS NULL),
    CHECK ((revision=1)=(prior_id IS NULL)),
    CHECK (status='REPORTED' OR (source='CARE' AND source_reference IS NOT NULL))
);

CREATE TABLE hospitalflow_nutrition.meals (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL REFERENCES hospitalflow.hospitals(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    code varchar(24) NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,23}$'),
    active boolean NOT NULL,
    version integer NOT NULL DEFAULT 0 CHECK (version>=0),
    configured_by_staff_id uuid NOT NULL,
    configured_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,code),
    FOREIGN KEY (hospital_id,configured_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_nutrition.meal_revisions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    meal_id uuid NOT NULL,
    revision integer NOT NULL CHECK (revision>0),
    display_name varchar(120) NOT NULL CHECK (btrim(display_name)=display_name AND display_name<>'' AND display_name !~ '[[:cntrl:]]'),
    category_code varchar(24) NOT NULL CHECK (category_code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,23}$'),
    texture_code varchar(24) NOT NULL CHECK (texture_code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,23}$'),
    composition_complete boolean NOT NULL,
    declarations_complete boolean NOT NULL,
    source_reference varchar(80) NOT NULL CHECK (source_reference COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$'),
    published_by_staff_id uuid NOT NULL,
    published_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    recorded_xid varchar(32) NOT NULL DEFAULT (pg_current_xact_id()::text),
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,meal_id,revision),
    UNIQUE (hospital_id,meal_id,id),
    FOREIGN KEY (hospital_id,meal_id) REFERENCES hospitalflow_nutrition.meals(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,published_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_nutrition.meal_ingredients (
    hospital_id uuid NOT NULL,
    meal_revision_id uuid NOT NULL,
    ingredient_id uuid NOT NULL,
    ingredient_revision_id uuid NOT NULL,
    PRIMARY KEY (hospital_id,meal_revision_id,ingredient_id),
    FOREIGN KEY (hospital_id,meal_revision_id) REFERENCES hospitalflow_nutrition.meal_revisions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT meal_ingredients_ingredient_id_ingredient_revision_id_fk FOREIGN KEY (hospital_id,ingredient_id,ingredient_revision_id) REFERENCES hospitalflow_nutrition.ingredient_revisions(hospital_id,ingredient_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_nutrition.meal_allergens (
    hospital_id uuid NOT NULL,
    meal_revision_id uuid NOT NULL,
    allergen_id uuid NOT NULL,
    declaration hospitalflow_nutrition.declaration_status NOT NULL,
    source_reference varchar(80) NOT NULL CHECK (source_reference COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$'),
    PRIMARY KEY (hospital_id,meal_revision_id,allergen_id),
    FOREIGN KEY (hospital_id,meal_revision_id) REFERENCES hospitalflow_nutrition.meal_revisions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,allergen_id) REFERENCES hospitalflow_nutrition.allergens(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_nutrition.meal_diets (
    hospital_id uuid NOT NULL,
    meal_revision_id uuid NOT NULL,
    diet_id uuid NOT NULL,
    PRIMARY KEY (hospital_id,meal_revision_id,diet_id),
    FOREIGN KEY (hospital_id,meal_revision_id) REFERENCES hospitalflow_nutrition.meal_revisions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,diet_id) REFERENCES hospitalflow_nutrition.diet_definitions(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_nutrition.service_periods (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    department_id uuid NOT NULL,
    service_date date NOT NULL CHECK (isfinite(service_date)),
    period_code varchar(20) NOT NULL CHECK (period_code COLLATE "C" ~ '^[A-Z][A-Z0-9_]{0,19}$'),
    hospital_timezone varchar(64) NOT NULL,
    starts_at timestamptz(3) NOT NULL CHECK (isfinite(starts_at)),
    ends_at timestamptz(3) NOT NULL CHECK (isfinite(ends_at)),
    active boolean NOT NULL,
    version integer NOT NULL DEFAULT 0 CHECK (version>=0),
    configured_by_staff_id uuid NOT NULL,
    configured_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    CONSTRAINT service_periods_service_date_period_code_uq UNIQUE (hospital_id,department_id,service_date,period_code),
    CONSTRAINT service_periods_period_code_id_uq UNIQUE (hospital_id,department_id,service_date,period_code,id),
    FOREIGN KEY (hospital_id,department_id) REFERENCES hospitalflow_org.departments(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,configured_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (starts_at<ends_at),
    CHECK ((starts_at AT TIME ZONE hospital_timezone)::date=service_date),
    CHECK ((ends_at AT TIME ZONE hospital_timezone)::date=service_date
        OR ends_at AT TIME ZONE hospital_timezone=(service_date+1)::timestamp)
);
CREATE INDEX nutrition_periods_schedule_idx ON hospitalflow_nutrition.service_periods(hospital_id,department_id,starts_at);

CREATE TABLE hospitalflow_nutrition.menu_offers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    service_id uuid NOT NULL,
    meal_id uuid NOT NULL,
    capacity integer NOT NULL CHECK (capacity>=0),
    committed integer NOT NULL DEFAULT 0 CHECK (committed>=0 AND committed<=capacity),
    version integer NOT NULL CHECK (version>0),
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,service_id,meal_id),
    UNIQUE (hospital_id,service_id,meal_id,id),
    FOREIGN KEY (hospital_id,service_id) REFERENCES hospitalflow_nutrition.service_periods(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,meal_id) REFERENCES hospitalflow_nutrition.meals(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_nutrition.menu_revisions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    offer_id uuid NOT NULL,
    service_id uuid NOT NULL,
    meal_id uuid NOT NULL,
    meal_revision_id uuid NOT NULL,
    revision integer NOT NULL CHECK (revision>0),
    declared_capacity integer NOT NULL CHECK (declared_capacity>=0),
    active boolean NOT NULL,
    configured_by_staff_id uuid NOT NULL,
    configured_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,offer_id,revision),
    UNIQUE (hospital_id,service_id,offer_id,id),
    FOREIGN KEY (hospital_id,service_id,meal_id,offer_id) REFERENCES hospitalflow_nutrition.menu_offers(hospital_id,service_id,meal_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,meal_id,meal_revision_id) REFERENCES hospitalflow_nutrition.meal_revisions(hospital_id,meal_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,configured_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_nutrition.preferences (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    patient_id uuid NOT NULL,
    encounter_id uuid NOT NULL,
    meal_id uuid NOT NULL,
    choice hospitalflow_nutrition.preference_kind NOT NULL,
    recorded_by_membership_id uuid NOT NULL,
    recorded_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,patient_id,encounter_id,id),
    FOREIGN KEY (hospital_id,patient_id,encounter_id) REFERENCES hospitalflow_care.encounters(hospital_id,patient_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,meal_id) REFERENCES hospitalflow_nutrition.meals(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,recorded_by_membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_nutrition.requests (
    id uuid PRIMARY KEY,
    hospital_id uuid NOT NULL,
    patient_id uuid NOT NULL,
    encounter_id uuid NOT NULL,
    service_id uuid NOT NULL,
    service_date date NOT NULL,
    period_code varchar(20) NOT NULL,
    source_department_id uuid NOT NULL,
    department_id uuid NOT NULL,
    requester_membership_id uuid NOT NULL,
    requester_staff_id uuid,
    requester_source hospitalflow_nutrition.actor_source NOT NULL,
    version integer NOT NULL DEFAULT 0 CHECK (version>=0),
    slot_released boolean NOT NULL DEFAULT false,
    created_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,id),
    UNIQUE (hospital_id,patient_id,encounter_id,service_id,id),
    UNIQUE (hospital_id,id,encounter_id),
    FOREIGN KEY (hospital_id,patient_id,encounter_id,id) REFERENCES hospitalflow_workflow.service_requests(hospital_id,patient_id,encounter_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT requests_period_code_service_id_fk FOREIGN KEY (hospital_id,department_id,service_date,period_code,service_id) REFERENCES hospitalflow_nutrition.service_periods(hospital_id,department_id,service_date,period_code,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,source_department_id) REFERENCES hospitalflow_org.departments(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,requester_membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,requester_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((requester_source='PATIENT')=(requester_staff_id IS NULL))
);
CREATE UNIQUE INDEX nutrition_one_patient_service ON hospitalflow_nutrition.requests(hospital_id,patient_id,service_date,period_code)
    WHERE NOT slot_released;
CREATE INDEX nutrition_requests_encounter_idx ON hospitalflow_nutrition.requests(hospital_id,encounter_id);

CREATE TABLE hospitalflow_nutrition.selections (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    patient_id uuid NOT NULL,
    encounter_id uuid NOT NULL,
    request_id uuid NOT NULL,
    service_id uuid NOT NULL,
    offer_id uuid NOT NULL,
    menu_revision_id uuid NOT NULL,
    authorization_id uuid NOT NULL,
    preference_id uuid,
    revision integer NOT NULL CHECK (revision>0),
    portions integer NOT NULL CHECK (portions>0),
    selected_by_membership_id uuid NOT NULL,
    selected_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,request_id,revision),
    UNIQUE (hospital_id,request_id,id),
    UNIQUE (hospital_id,request_id,offer_id,id,portions),
    CONSTRAINT selections_service_id_request_id_fk FOREIGN KEY (hospital_id,patient_id,encounter_id,service_id,request_id) REFERENCES hospitalflow_nutrition.requests(hospital_id,patient_id,encounter_id,service_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT selections_offer_id_menu_revision_id_fk FOREIGN KEY (hospital_id,service_id,offer_id,menu_revision_id) REFERENCES hospitalflow_nutrition.menu_revisions(hospital_id,service_id,offer_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT selections_encounter_id_authorization_id_fk FOREIGN KEY (hospital_id,patient_id,encounter_id,authorization_id) REFERENCES hospitalflow_nutrition.dietary_authorizations(hospital_id,patient_id,encounter_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT selections_encounter_id_preference_id_fk FOREIGN KEY (hospital_id,patient_id,encounter_id,preference_id) REFERENCES hospitalflow_nutrition.preferences(hospital_id,patient_id,encounter_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,selected_by_membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_nutrition.request_reviews (
    selection_id uuid PRIMARY KEY,
    hospital_id uuid NOT NULL,
    request_id uuid NOT NULL,
    approved boolean NOT NULL,
    reason_code hospitalflow_nutrition.eligibility_status,
    context_version integer NOT NULL CHECK (context_version>=0),
    reviewed_by_staff_id uuid NOT NULL,
    reviewed_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (hospital_id,request_id,selection_id) REFERENCES hospitalflow_nutrition.selections(hospital_id,request_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,reviewed_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (approved=(reason_code IS NULL)),
    CHECK (reason_code IS DISTINCT FROM 'NO_KNOWN_CONFLICT')
);

CREATE TABLE hospitalflow_nutrition.portion_reservations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    request_id uuid NOT NULL,
    offer_id uuid NOT NULL,
    selection_id uuid NOT NULL,
    portions integer NOT NULL CHECK (portions>0),
    state hospitalflow_nutrition.portion_state NOT NULL DEFAULT 'HELD',
    reserved_by_staff_id uuid NOT NULL,
    reserved_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ended_by_membership_id uuid,
    ended_at timestamptz(3),
    CONSTRAINT portion_reservations_id_portions_uq UNIQUE (hospital_id,request_id,selection_id,id,portions),
    CONSTRAINT portion_reservations_selection_id_portions_fk FOREIGN KEY (hospital_id,request_id,offer_id,selection_id,portions) REFERENCES hospitalflow_nutrition.selections(hospital_id,request_id,offer_id,id,portions) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,reserved_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,ended_by_membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((state='HELD')=(ended_at IS NULL)),
    CHECK ((ended_at IS NULL)=(ended_by_membership_id IS NULL)),
    CHECK (ended_at IS NULL OR ended_at>=reserved_at)
);
CREATE UNIQUE INDEX nutrition_one_active_reservation ON hospitalflow_nutrition.portion_reservations(hospital_id,request_id) WHERE state='HELD';
CREATE INDEX nutrition_portions_offer_idx ON hospitalflow_nutrition.portion_reservations(hospital_id,offer_id);

CREATE TABLE hospitalflow_nutrition.preparations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    request_id uuid NOT NULL,
    selection_id uuid NOT NULL,
    reservation_id uuid NOT NULL,
    task_id uuid NOT NULL,
    workflow_verification_id uuid NOT NULL UNIQUE,
    revision integer NOT NULL CHECK (revision>0),
    portions integer NOT NULL CHECK (portions>0),
    context_version integer NOT NULL CHECK (context_version>=0),
    prepared_by_staff_id uuid NOT NULL,
    prepared_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,request_id,revision),
    UNIQUE (hospital_id,request_id,id),
    CONSTRAINT preparations_id_workflow_verification_id_uq UNIQUE (hospital_id,request_id,id,workflow_verification_id),
    CONSTRAINT preparations_reservation_id_portions_fk FOREIGN KEY (hospital_id,request_id,selection_id,reservation_id,portions) REFERENCES hospitalflow_nutrition.portion_reservations(hospital_id,request_id,selection_id,id,portions) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,request_id,task_id) REFERENCES hospitalflow_workflow.tasks(hospital_id,request_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,task_id,workflow_verification_id) REFERENCES hospitalflow_workflow.task_verifications(hospital_id,task_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,prepared_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_nutrition.preparation_verifications (
    preparation_id uuid PRIMARY KEY,
    hospital_id uuid NOT NULL,
    request_id uuid NOT NULL,
    workflow_verification_id uuid NOT NULL UNIQUE,
    approved boolean NOT NULL,
    rejection_reason hospitalflow_nutrition.exception_reason,
    verified_by_staff_id uuid NOT NULL,
    verified_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT preparation_verifications_preparation_id_approved_uq UNIQUE (hospital_id,request_id,preparation_id,approved),
    CONSTRAINT preparation_verifications_workflow_verification_id_fk FOREIGN KEY (hospital_id,request_id,preparation_id,workflow_verification_id) REFERENCES hospitalflow_nutrition.preparations(hospital_id,request_id,id,workflow_verification_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,verified_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (approved=(rejection_reason IS NULL))
);

CREATE TABLE hospitalflow_nutrition.issues (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    request_id uuid NOT NULL UNIQUE,
    preparation_id uuid NOT NULL UNIQUE,
    approved boolean NOT NULL DEFAULT true CHECK (approved),
    encounter_id uuid NOT NULL,
    care_location_id uuid NOT NULL,
    room_id uuid NOT NULL,
    issued_by_staff_id uuid NOT NULL,
    issued_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,request_id,id),
    FOREIGN KEY (hospital_id,request_id,preparation_id,approved) REFERENCES hospitalflow_nutrition.preparation_verifications(hospital_id,request_id,preparation_id,approved) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,request_id,encounter_id) REFERENCES hospitalflow_nutrition.requests(hospital_id,id,encounter_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,encounter_id,care_location_id) REFERENCES hospitalflow_care.encounter_locations(hospital_id,encounter_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,room_id) REFERENCES hospitalflow_org.rooms(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,issued_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_nutrition.deliveries (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    request_id uuid NOT NULL UNIQUE,
    issue_id uuid NOT NULL UNIQUE,
    reported_by_staff_id uuid NOT NULL,
    reported_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (hospital_id,request_id,id),
    FOREIGN KEY (hospital_id,request_id,issue_id) REFERENCES hospitalflow_nutrition.issues(hospital_id,request_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,reported_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE hospitalflow_nutrition.receipts (
    delivery_id uuid PRIMARY KEY,
    hospital_id uuid NOT NULL,
    request_id uuid NOT NULL,
    accepted boolean NOT NULL,
    reported_portions integer NOT NULL CHECK (reported_portions>=0),
    source hospitalflow_nutrition.actor_source NOT NULL,
    received_by_membership_id uuid NOT NULL,
    received_by_staff_id uuid,
    received_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (hospital_id,request_id,delivery_id) REFERENCES hospitalflow_nutrition.deliveries(hospital_id,request_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,received_by_membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,received_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK ((source='PATIENT')=(received_by_staff_id IS NULL)),
    CHECK (NOT accepted OR reported_portions>0)
);

CREATE TABLE hospitalflow_nutrition.delivery_exceptions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    hospital_id uuid NOT NULL,
    request_id uuid NOT NULL,
    issue_id uuid,
    task_id uuid NOT NULL,
    escalation_id uuid NOT NULL UNIQUE,
    reason hospitalflow_nutrition.exception_reason NOT NULL,
    reported_by_membership_id uuid NOT NULL,
    reported_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    outcome hospitalflow_nutrition.exception_outcome,
    resolution_reference varchar(80) CHECK (resolution_reference COLLATE "C" ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$'),
    resolved_by_staff_id uuid,
    resolved_at timestamptz(3),
    FOREIGN KEY (hospital_id,request_id) REFERENCES hospitalflow_nutrition.requests(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,request_id,issue_id) REFERENCES hospitalflow_nutrition.issues(hospital_id,request_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,request_id,task_id) REFERENCES hospitalflow_workflow.tasks(hospital_id,request_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,task_id,escalation_id) REFERENCES hospitalflow_workflow.task_escalations(hospital_id,task_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,reported_by_membership_id) REFERENCES hospitalflow_iam.hospital_memberships(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    FOREIGN KEY (hospital_id,resolved_by_staff_id) REFERENCES hospitalflow_care.staff(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CHECK (num_nonnulls(outcome,resolution_reference,resolved_by_staff_id,resolved_at) IN (0,4)),
    CHECK (resolved_at IS NULL OR resolved_at>=reported_at)
);
CREATE UNIQUE INDEX nutrition_one_open_exception ON hospitalflow_nutrition.delivery_exceptions(hospital_id,request_id)
    WHERE resolved_at IS NULL;

INSERT INTO hospitalflow_workflow.request_categories(code,name,context_kind,requires_verification)
VALUES ('NUTRITION_REQUEST','Nutrition request','PATIENT',true);

ALTER TABLE hospitalflow_workflow.workflow_events DROP CONSTRAINT workflow_events_domain_source_check;
ALTER TABLE hospitalflow_workflow.workflow_events ADD CONSTRAINT workflow_events_domain_source_check
    CHECK ((request_id IS NULL)=(event_type LIKE 'appointment.%' OR event_type LIKE 'ambulance.%'
        OR event_type LIKE 'emergency.%' OR event_type LIKE 'cleaning.config.%' OR event_type LIKE 'transport.config.%'
        OR event_type LIKE 'equipment.%' OR event_type LIKE 'laboratory.catalog.%' OR event_type LIKE 'radiology.catalog.%'
        OR event_type LIKE 'pharmacy.catalog.%' OR event_type LIKE 'pharmacy.inventory.%'
        OR event_type LIKE 'nutrition.config.%' OR event_type LIKE 'nutrition.clinical.%'));

CREATE FUNCTION hospitalflow_nutrition.managed_request(h uuid,request_key uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (SELECT 1 FROM hospitalflow_workflow.service_requests r
        JOIN hospitalflow_workflow.request_categories c ON c.id=r.category_id
        WHERE r.hospital_id=h AND r.id=request_key AND c.code='NUTRITION_REQUEST');
$$;

CREATE FUNCTION hospitalflow_nutrition.authorize(allowed boolean)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF allowed IS DISTINCT FROM true THEN RAISE EXCEPTION 'Nutrition operation denied.' USING ERRCODE='42501'; END IF;
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.require_state(allowed boolean,message text)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF allowed IS DISTINCT FROM true THEN RAISE EXCEPTION '%',message USING ERRCODE='23514'; END IF;
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.require_version(actual integer,expected integer)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF actual IS NULL OR actual IS DISTINCT FROM expected THEN
        RAISE EXCEPTION 'Nutrition version conflict.' USING ERRCODE='40001';
    END IF;
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.event(h uuid,request_key uuid,resource uuid,kind text,facts jsonb DEFAULT '{}'::jsonb)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE event_key uuid;
BEGIN
    INSERT INTO hospitalflow_workflow.workflow_events(hospital_id,request_id,resource_id,actor_auth_user_id,event_type,details)
    VALUES(h,request_key,resource,hospitalflow_iam.auth_subject(),'nutrition.'||kind,
        facts||jsonb_build_object('transaction',pg_current_xact_id()::text)) RETURNING id INTO event_key;
    INSERT INTO hospitalflow_workflow.outbox(event_id,hospital_id,event_type,payload)
    VALUES(event_key,h,'nutrition.'||kind,jsonb_strip_nulls(jsonb_build_object('requestId',request_key,'resourceId',resource)));
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.self_allowed(h uuid,p uuid,permission_code text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_workflow.linked_patient(h,p)
        AND hospitalflow_workflow.member_has_role(hospitalflow_workflow.member(h),ARRAY['PATIENT'])
        AND hospitalflow_iam.has_hospital_permission(h,permission_code);
$$;

CREATE FUNCTION hospitalflow_nutrition.lock_self(h uuid,p uuid,permission_code text)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE owner_key uuid := hospitalflow_workflow.member(h);
BEGIN
    PERFORM 1 FROM hospitalflow_care.patient_account_links l
    JOIN hospitalflow_care.patients a ON a.hospital_id=l.hospital_id AND a.id=l.patient_id
    JOIN hospitalflow_iam.hospital_memberships m ON m.hospital_id=l.hospital_id AND m.profile_id=l.profile_id
    JOIN hospitalflow_iam.application_profiles f ON f.id=l.profile_id
    JOIN hospitalflow.hospitals s ON s.id=l.hospital_id
    JOIN hospitalflow_iam.membership_roles x ON x.membership_id=m.id
    JOIN hospitalflow_iam.roles r ON r.id=x.role_id AND r.code='PATIENT' AND r.scope='HOSPITAL'
    JOIN hospitalflow_iam.role_permissions rp ON rp.role_id=r.id
    JOIN hospitalflow_iam.permissions n ON n.id=rp.permission_id AND n.code=permission_code
    WHERE l.hospital_id=h AND l.patient_id=p AND l.ended_at IS NULL AND a.identity_status='VERIFIED'
        AND a.status='ACTIVE' AND m.id=owner_key AND m.status='ACTIVE' AND s.status='ACTIVE'
        AND f.status='ACTIVE' AND f.auth_user_id=hospitalflow_iam.auth_subject() AND x.revoked_at IS NULL
    FOR SHARE OF l,a,m,f,s,x;
    PERFORM hospitalflow_nutrition.authorize(FOUND);
    RETURN owner_key;
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.worker_permission(h uuid,staff_key uuid,dept uuid,permission_code text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_coordination.has_staff_permission(h,staff_key,'NUTRITION_STAFF',permission_code)
        AND hospitalflow_appointments.in_department(h,staff_key,dept);
$$;

CREATE FUNCTION hospitalflow_nutrition.care_allowed(h uuid,e uuid,permission_code text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_care.can_care(h,e,'encounter.read.assigned')
        AND EXISTS (SELECT 1 FROM unnest(ARRAY['DOCTOR','NURSE','HEAD_NURSE']) a(role_code)
            WHERE hospitalflow_coordination.has_staff_permission(h,hospitalflow_care.current_staff(h),a.role_code,permission_code));
$$;

CREATE FUNCTION hospitalflow_nutrition.care_actor(h uuid,e uuid,allowed_roles text[],permission_code text,dept uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_care.current_staff(h);
BEGIN
    PERFORM hospitalflow_emergency.lock_role(h,actor,allowed_roles,permission_code);
    IF dept IS NOT NULL THEN PERFORM hospitalflow_cleaning.lock_staff_department(h,actor,dept); END IF;
    PERFORM 1 FROM hospitalflow_care.care_team_assignments a
    WHERE a.hospital_id=h AND a.encounter_id=e AND a.staff_id=actor AND a.ended_at IS NULL
        AND hospitalflow_care.is_eligible_for_team(h,actor,a.kind) FOR SHARE;
    PERFORM hospitalflow_nutrition.authorize(FOUND AND hospitalflow_care.can_care(h,e,'encounter.read.assigned'));
    RETURN actor;
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.clinical_actor(h uuid,p uuid,e uuid,permission_code text)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_nutrition.care_actor(h,e,ARRAY['DOCTOR'],permission_code);
BEGIN
    PERFORM hospitalflow_nutrition.authorize(NOT hospitalflow_workflow.linked_patient(h,p));
    PERFORM 1 FROM hospitalflow_nutrition.clinical_policies c
    JOIN hospitalflow_care.professional_specializations s ON s.hospital_id=c.hospital_id AND s.id=c.specialization_id AND s.active
    JOIN hospitalflow_care.staff_specializations a ON a.hospital_id=s.hospital_id AND a.specialization_id=s.id AND a.staff_id=actor
    WHERE c.hospital_id=h AND a.ended_at IS NULL FOR SHARE OF s,a;
    PERFORM hospitalflow_nutrition.authorize(FOUND);
    RETURN actor;
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.lock_context(h uuid,p uuid,e uuid)
RETURNS integer LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE encounter hospitalflow_care.encounters%ROWTYPE;
    context_version integer;
BEGIN
    PERFORM hospitalflow_nutrition.authorize(hospitalflow_workflow.member(h) IS NOT NULL);
    SELECT * INTO encounter FROM hospitalflow_care.encounters x WHERE x.hospital_id=h AND x.patient_id=p AND x.id=e FOR UPDATE;
    PERFORM hospitalflow_nutrition.authorize(encounter.id IS NOT NULL);
    PERFORM 1 FROM hospitalflow_care.patients x WHERE x.hospital_id=h AND x.id=p AND x.status='ACTIVE' FOR SHARE;
    PERFORM hospitalflow_nutrition.require_state(FOUND AND encounter.status='ACTIVE' AND encounter.encounter_type='INPATIENT',
        'Nutrition requires an active inpatient encounter for the patient.');
    INSERT INTO hospitalflow_nutrition.patient_contexts(hospital_id,patient_id) VALUES(h,p) ON CONFLICT DO NOTHING;
    SELECT x.version INTO STRICT context_version FROM hospitalflow_nutrition.patient_contexts x
    WHERE x.hospital_id=h AND x.patient_id=p FOR UPDATE;
    RETURN context_version;
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.context_version(h uuid,p uuid)
RETURNS integer LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT version FROM hospitalflow_nutrition.patient_contexts WHERE hospital_id=h AND patient_id=p;
$$;

CREATE FUNCTION hospitalflow_nutrition.change_context(h uuid,p uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE request_key uuid;
    generation integer;
BEGIN
    UPDATE hospitalflow_nutrition.patient_contexts SET version=version+1 WHERE hospital_id=h AND patient_id=p
    RETURNING version INTO STRICT generation;
    FOR request_key IN SELECT r.id FROM hospitalflow_nutrition.requests r
        JOIN hospitalflow_workflow.service_requests w ON w.hospital_id=r.hospital_id AND w.id=r.id AND w.status='OPEN'
        WHERE r.hospital_id=h AND r.patient_id=p ORDER BY r.id
    LOOP
        IF (hospitalflow_workflow.lock_request(h,request_key)).status='OPEN' THEN
            PERFORM hospitalflow_nutrition.event(h,request_key,request_key,'request.context_changed',
                jsonb_build_object('contextVersion',generation));
        END IF;
    END LOOP;
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.get_request(h uuid,request_key uuid,permission_code text DEFAULT 'nutrition.request.read')
RETURNS hospitalflow_nutrition.requests LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_nutrition.requests%ROWTYPE;
BEGIN
    SELECT * INTO r FROM hospitalflow_nutrition.requests x WHERE x.hospital_id=h AND x.id=request_key;
    PERFORM hospitalflow_nutrition.authorize(r.id IS NOT NULL AND (
        hospitalflow_nutrition.self_allowed(h,r.patient_id,permission_code)
        OR hospitalflow_nutrition.care_allowed(h,r.encounter_id,permission_code)
        OR hospitalflow_nutrition.worker_permission(h,hospitalflow_care.current_staff(h),r.department_id,permission_code)));
    RETURN r;
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.lock_request(h uuid,request_key uuid)
RETURNS hospitalflow_nutrition.requests LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_nutrition.requests := hospitalflow_nutrition.get_request(h,request_key);
BEGIN
    PERFORM hospitalflow_nutrition.lock_context(h,r.patient_id,r.encounter_id);
    PERFORM hospitalflow_workflow.lock_request(h,r.id);
    SELECT * INTO STRICT r FROM hospitalflow_nutrition.requests x WHERE x.hospital_id=h AND x.id=request_key FOR UPDATE;
    RETURN r;
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.check_request(r hospitalflow_nutrition.requests,expected integer)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_nutrition.require_version(r.version,expected);
    PERFORM hospitalflow_nutrition.require_state(EXISTS (
        SELECT 1 FROM hospitalflow_workflow.service_requests w WHERE w.hospital_id=r.hospital_id AND w.id=r.id AND w.status='OPEN'
    ),'The nutrition request is terminal.');
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.task(r hospitalflow_nutrition.requests)
RETURNS hospitalflow_workflow.tasks LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT t FROM hospitalflow_workflow.tasks t WHERE t.hospital_id=r.hospital_id AND t.request_id=r.id AND t.code='NUTRITION_MEAL';
$$;

CREATE FUNCTION hospitalflow_nutrition.touch(r hospitalflow_nutrition.requests)
RETURNS void LANGUAGE sql SET search_path = pg_catalog, pg_temp AS $$
    UPDATE hospitalflow_nutrition.requests SET version=version+1 WHERE hospital_id=r.hospital_id AND id=r.id;
$$;

CREATE FUNCTION hospitalflow_nutrition.assigned_actor(r hospitalflow_nutrition.requests,permission_code text)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_cleaning.staff_actor(r.hospital_id,r.department_id,ARRAY['NUTRITION_STAFF'],permission_code);
BEGIN
    PERFORM 1 FROM hospitalflow_workflow.task_assignments a
    WHERE a.hospital_id=r.hospital_id AND a.task_id=(hospitalflow_nutrition.task(r)).id AND a.staff_id=actor
        AND a.status='ACCEPTED' AND a.ended_at IS NULL FOR SHARE;
    PERFORM hospitalflow_nutrition.authorize(FOUND);
    RETURN actor;
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.actor_for(r hospitalflow_nutrition.requests,source_value hospitalflow_nutrition.actor_source,
    permission_code text,roles text[],use_source_department boolean DEFAULT false)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_nutrition.authorize(source_value IS NOT NULL);
    IF source_value='PATIENT' THEN
        PERFORM hospitalflow_nutrition.lock_self(r.hospital_id,r.patient_id,permission_code);
        RETURN NULL;
    END IF;
    RETURN hospitalflow_nutrition.care_actor(r.hospital_id,r.encounter_id,roles,permission_code,
        CASE WHEN use_source_department THEN r.source_department_id END);
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.workflow_manager(r hospitalflow_workflow.service_requests,permission_code text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_nutrition.worker_permission(r.hospital_id,hospitalflow_care.current_staff(r.hospital_id),r.destination_department_id,
        CASE permission_code
            WHEN 'workflow.task.assign' THEN 'nutrition.task.assign'
            WHEN 'workflow.task.reassign' THEN 'nutrition.task.assign'
            WHEN 'workflow.task.verify' THEN 'nutrition.preparation.verify'
        END);
$$;

CREATE OR REPLACE FUNCTION hospitalflow_cleaning.require_generic_request(h uuid, request_key uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_cleaning.authorize(NOT hospitalflow_cleaning.managed_request(h,request_key)
        AND NOT hospitalflow_transport.managed_request(h,request_key)
        AND NOT hospitalflow_equipment.managed_request(h,request_key)
        AND NOT hospitalflow_laboratory.managed_request(h,request_key)
        AND NOT hospitalflow_radiology.managed_request(h,request_key)
        AND NOT hospitalflow_pharmacy.managed_request(h,request_key)
        AND NOT hospitalflow_nutrition.managed_request(h,request_key));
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
            OR (c.code = 'NUTRITION_REQUEST' AND c.context_kind = 'PATIENT'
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
          AND NOT hospitalflow_nutrition.managed_request(h,r.id)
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
          AND NOT hospitalflow_nutrition.managed_request(h,r.id)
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
        WHEN hospitalflow_nutrition.managed_request(r.hospital_id,r.id)
        THEN hospitalflow_nutrition.workflow_manager(r,permission)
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
        WHEN hospitalflow_nutrition.managed_request(r.hospital_id,r.id)
        THEN hospitalflow_nutrition.worker_permission(r.hospital_id,staff_key,t.department_id,'nutrition.preparation.record')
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
        WHEN hospitalflow_nutrition.managed_request(r.hospital_id,r.id)
        THEN hospitalflow_nutrition.worker_permission(r.hospital_id,hospitalflow_care.current_staff(r.hospital_id),
            r.destination_department_id,CASE WHEN generic_permission='workflow.task.execute' THEN 'nutrition.preparation.record'
                ELSE 'nutrition.task.accept' END)
        ELSE hospitalflow_iam.has_hospital_permission(r.hospital_id,generic_permission) END;
$$;

CREATE FUNCTION hospitalflow_nutrition.configure_policy(h uuid,specialization_key uuid,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_cleaning.staff_actor(h,NULL,ARRAY['HOSPITAL_ADMIN'],'nutrition.policy.manage');
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'nutrition_policy',retry_key,jsonb_build_array(specialization_key));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM 1 FROM hospitalflow_care.professional_specializations s
    WHERE s.hospital_id=h AND s.id=specialization_key AND s.active FOR SHARE;
    PERFORM hospitalflow_nutrition.authorize(FOUND);
    INSERT INTO hospitalflow_nutrition.clinical_policies(hospital_id,specialization_id,configured_by_staff_id)
    VALUES(h,specialization_key,actor);
    PERFORM hospitalflow_nutrition.event(h,NULL,h,'config.policy');
    RETURN hospitalflow_workflow.retain_result(h,'nutrition_policy',retry_key,h);
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.configure_allergen(h uuid,code_value text,label_value text,source_ref text,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_cleaning.staff_actor(h,NULL,ARRAY['HOSPITAL_ADMIN'],'nutrition.allergen.manage');
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'nutrition_allergen',retry_key,jsonb_build_array(code_value,label_value,source_ref));
    IF result IS NOT NULL THEN RETURN result; END IF;
    INSERT INTO hospitalflow_nutrition.allergens(hospital_id,code,label,source_reference,configured_by_staff_id)
    VALUES(h,code_value,label_value,source_ref,actor) RETURNING id INTO result;
    PERFORM hospitalflow_nutrition.event(h,NULL,result,'config.allergen');
    RETURN hospitalflow_workflow.retain_result(h,'nutrition_allergen',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.configure_ingredient(h uuid,code_value text,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_cleaning.staff_actor(h,NULL,ARRAY['HOSPITAL_ADMIN'],'nutrition.ingredient.manage');
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'nutrition_ingredient',retry_key,jsonb_build_array(code_value));
    IF result IS NOT NULL THEN RETURN result; END IF;
    INSERT INTO hospitalflow_nutrition.ingredients(hospital_id,code,configured_by_staff_id)
    VALUES(h,code_value,actor) RETURNING id INTO result;
    PERFORM hospitalflow_nutrition.event(h,NULL,result,'config.ingredient');
    RETURN hospitalflow_workflow.retain_result(h,'nutrition_ingredient',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.declarations(h uuid,input jsonb)
RETURNS TABLE(allergen_key uuid,declaration hospitalflow_nutrition.declaration_status,source_ref text)
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_nutrition.require_state(jsonb_typeof(input)='array','Provide allergen declaration rows.');
    PERFORM hospitalflow_nutrition.require_state(jsonb_array_length(input)<=100 AND NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(input) x(v) WHERE (
            jsonb_typeof(x.v)='object' AND x.v-ARRAY['allergenId','declaration','sourceReference']='{}'::jsonb
            AND jsonb_typeof(x.v->'allergenId')='string' AND jsonb_typeof(x.v->'declaration')='string'
            AND jsonb_typeof(x.v->'sourceReference')='string') IS DISTINCT FROM true
    ),'Malformed allergen declaration rows.');
    PERFORM hospitalflow_nutrition.authorize(NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(input) x(v) WHERE NOT EXISTS (
            SELECT 1 FROM hospitalflow_nutrition.allergens a WHERE a.hospital_id=h AND a.id=(x.v->>'allergenId')::uuid
        )
    ));
    RETURN QUERY SELECT (x.v->>'allergenId')::uuid,(x.v->>'declaration')::hospitalflow_nutrition.declaration_status,
        x.v->>'sourceReference' FROM jsonb_array_elements(input) x(v);
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.publish_ingredient(h uuid,ingredient_key uuid,label_value text,complete boolean,
    source_ref text,entries jsonb,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_cleaning.staff_actor(h,NULL,ARRAY['HOSPITAL_ADMIN'],'nutrition.ingredient.manage');
    revision_no integer;
    result uuid;
BEGIN
    PERFORM 1 FROM hospitalflow_nutrition.ingredients i WHERE i.hospital_id=h AND i.id=ingredient_key FOR UPDATE;
    PERFORM hospitalflow_nutrition.authorize(FOUND);
    result := hospitalflow_workflow.claim(h,'nutrition_ingredient_publish',retry_key,
        jsonb_build_array(ingredient_key,label_value,complete,source_ref,entries,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    SELECT COALESCE(max(i.revision),0) INTO revision_no FROM hospitalflow_nutrition.ingredient_revisions i
    WHERE i.hospital_id=h AND i.ingredient_id=ingredient_key;
    PERFORM hospitalflow_nutrition.require_version(revision_no,expected);
    INSERT INTO hospitalflow_nutrition.ingredient_revisions(hospital_id,ingredient_id,revision,label,declarations_complete,
        source_reference,published_by_staff_id)
    VALUES(h,ingredient_key,revision_no+1,label_value,complete,source_ref,actor) RETURNING id INTO result;
    INSERT INTO hospitalflow_nutrition.ingredient_allergens(hospital_id,ingredient_revision_id,allergen_id,declaration,source_reference)
    SELECT h,result,d.allergen_key,d.declaration,d.source_ref FROM hospitalflow_nutrition.declarations(h,entries) d;
    UPDATE hospitalflow_nutrition.ingredients SET version=version+1 WHERE id=ingredient_key;
    PERFORM hospitalflow_nutrition.event(h,NULL,result,'config.ingredient_revision',jsonb_build_object('revision',revision_no+1));
    RETURN hospitalflow_workflow.retain_result(h,'nutrition_ingredient_publish',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.configure_diet(h uuid,code_value text,label_value text,source_ref text,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_cleaning.staff_actor(h,NULL,ARRAY['HOSPITAL_ADMIN'],'nutrition.catalog.manage');
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'nutrition_diet_config',retry_key,jsonb_build_array(code_value,label_value,source_ref));
    IF result IS NOT NULL THEN RETURN result; END IF;
    INSERT INTO hospitalflow_nutrition.diet_definitions(hospital_id,code,label,source_reference,configured_by_staff_id)
    VALUES(h,code_value,label_value,source_ref,actor) RETURNING id INTO result;
    PERFORM hospitalflow_nutrition.event(h,NULL,result,'config.diet');
    RETURN hospitalflow_workflow.retain_result(h,'nutrition_diet_config',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.configure_meal(h uuid,code_value text,enabled boolean,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_cleaning.staff_actor(h,NULL,ARRAY['HOSPITAL_ADMIN'],'nutrition.catalog.manage');
    meal hospitalflow_nutrition.meals%ROWTYPE;
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'nutrition_meal',retry_key,jsonb_build_array(code_value,enabled,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    SELECT * INTO meal FROM hospitalflow_nutrition.meals m WHERE m.hospital_id=h AND m.code=code_value FOR UPDATE;
    PERFORM hospitalflow_nutrition.require_version(COALESCE(meal.version,0),expected);
    IF meal.id IS NULL THEN
        INSERT INTO hospitalflow_nutrition.meals(hospital_id,code,active,configured_by_staff_id)
        VALUES(h,code_value,enabled,actor) RETURNING id INTO result;
    ELSE
        UPDATE hospitalflow_nutrition.meals SET active=enabled,version=version+1 WHERE id=meal.id RETURNING id INTO result;
    END IF;
    PERFORM hospitalflow_nutrition.event(h,NULL,result,'config.meal',jsonb_build_object('active',enabled));
    RETURN hospitalflow_workflow.retain_result(h,'nutrition_meal',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.publish_meal(h uuid,meal_key uuid,label_value text,category_value text,texture_value text,
    composition boolean,complete boolean,source_ref text,ingredients_value uuid[],diets_value uuid[],
    entries jsonb,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_cleaning.staff_actor(h,NULL,ARRAY['HOSPITAL_ADMIN'],'nutrition.catalog.manage');
    meal hospitalflow_nutrition.meals%ROWTYPE;
    revision_no integer;
    result uuid;
BEGIN
    SELECT * INTO meal FROM hospitalflow_nutrition.meals m WHERE m.hospital_id=h AND m.id=meal_key FOR UPDATE;
    PERFORM hospitalflow_nutrition.authorize(meal.id IS NOT NULL);
    result := hospitalflow_workflow.claim(h,'nutrition_meal_publish',retry_key,jsonb_build_array(meal_key,label_value,
        category_value,texture_value,composition,complete,source_ref,ingredients_value,diets_value,entries,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_nutrition.require_version(meal.version,expected);
    PERFORM hospitalflow_nutrition.require_state(cardinality(ingredients_value)<=100 AND (NOT composition OR cardinality(ingredients_value)>0)
        AND cardinality(diets_value) BETWEEN 1 AND 32,'Provide the exact ingredient revision and configured diet lists.');
    PERFORM i.id FROM hospitalflow_nutrition.ingredients i WHERE i.hospital_id=h AND EXISTS (
        SELECT 1 FROM hospitalflow_nutrition.ingredient_revisions v WHERE v.hospital_id=h AND v.ingredient_id=i.id
            AND v.id=ANY(ingredients_value)
    ) ORDER BY i.id FOR SHARE;
    PERFORM hospitalflow_nutrition.require_state((SELECT count(*) FROM hospitalflow_nutrition.ingredient_revisions v
        WHERE v.hospital_id=h AND v.id=ANY(ingredients_value) AND NOT EXISTS (
            SELECT 1 FROM hospitalflow_nutrition.ingredient_revisions n WHERE n.hospital_id=h AND n.ingredient_id=v.ingredient_id AND n.revision>v.revision
        ))=cardinality(ingredients_value) AND (SELECT count(*) FROM hospitalflow_nutrition.diet_definitions d
            WHERE d.hospital_id=h AND d.id=ANY(diets_value))=cardinality(diets_value),
        'Choose unique current local ingredient revisions and local diet definitions.');
    SELECT COALESCE(max(v.revision),0)+1 INTO revision_no FROM hospitalflow_nutrition.meal_revisions v WHERE v.hospital_id=h AND v.meal_id=meal.id;
    INSERT INTO hospitalflow_nutrition.meal_revisions(hospital_id,meal_id,revision,display_name,category_code,texture_code,
        composition_complete,declarations_complete,source_reference,published_by_staff_id)
    VALUES(h,meal.id,revision_no,label_value,category_value,texture_value,composition,complete,source_ref,actor)
    RETURNING id INTO result;
    INSERT INTO hospitalflow_nutrition.meal_ingredients(hospital_id,meal_revision_id,ingredient_id,ingredient_revision_id)
    SELECT h,result,v.ingredient_id,v.id FROM hospitalflow_nutrition.ingredient_revisions v WHERE v.hospital_id=h AND v.id=ANY(ingredients_value);
    INSERT INTO hospitalflow_nutrition.meal_allergens(hospital_id,meal_revision_id,allergen_id,declaration,source_reference)
    SELECT h,result,d.allergen_key,d.declaration,d.source_ref FROM hospitalflow_nutrition.declarations(h,entries) d;
    INSERT INTO hospitalflow_nutrition.meal_diets(hospital_id,meal_revision_id,diet_id) SELECT h,result,x FROM unnest(diets_value) u(x);
    UPDATE hospitalflow_nutrition.meals SET version=version+1 WHERE id=meal.id;
    PERFORM hospitalflow_nutrition.event(h,NULL,result,'config.meal_revision',jsonb_build_object('revision',revision_no));
    RETURN hospitalflow_workflow.retain_result(h,'nutrition_meal_publish',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.configure_period(h uuid,dept uuid,local_date date,period_value text,
    starts_value text,ends_value text,enabled boolean,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid := hospitalflow_equipment.actor(h,dept,ARRAY['HOSPITAL_ADMIN','DEPARTMENT_ADMIN'],'nutrition.menu.manage');
    period_row hospitalflow_nutrition.service_periods%ROWTYPE;
    zone text;
    start_at timestamptz;
    end_at timestamptz;
    result uuid;
BEGIN
    PERFORM hospitalflow_equipment.lock_department(h,dept);
    result := hospitalflow_workflow.claim(h,'nutrition_period',retry_key,
        jsonb_build_array(dept,local_date,period_value,starts_value,ends_value,enabled,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    SELECT * INTO period_row FROM hospitalflow_nutrition.service_periods s WHERE s.hospital_id=h AND s.department_id=dept
        AND s.service_date=local_date AND s.period_code=period_value FOR UPDATE;
    PERFORM hospitalflow_nutrition.require_version(COALESCE(period_row.version,0),expected);
    SELECT COALESCE(period_row.hospital_timezone,x.timezone) INTO STRICT zone FROM hospitalflow.hospitals x WHERE x.id=h;
    start_at := hospitalflow_appointments.time_input(starts_value,zone);
    end_at := hospitalflow_appointments.time_input(ends_value,zone);
    PERFORM hospitalflow_nutrition.require_state(start_at<end_at AND (NOT enabled OR end_at>clock_timestamp())
        AND (period_row.id IS NULL OR (period_row.starts_at=start_at AND period_row.ends_at=end_at)),
        'A service period requires an ordered interval and keeps its original instants.');
    IF period_row.id IS NULL THEN
        INSERT INTO hospitalflow_nutrition.service_periods(hospital_id,department_id,service_date,period_code,
            hospital_timezone,starts_at,ends_at,active,configured_by_staff_id)
        VALUES(h,dept,local_date,period_value,zone,start_at,end_at,enabled,actor) RETURNING id INTO result;
    ELSE
        UPDATE hospitalflow_nutrition.service_periods SET active=enabled,version=version+1
        WHERE id=period_row.id RETURNING id INTO result;
    END IF;
    PERFORM hospitalflow_nutrition.event(h,NULL,result,'config.period',jsonb_build_object('active',enabled));
    RETURN hospitalflow_workflow.retain_result(h,'nutrition_period',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.configure_offer(h uuid,service_key uuid,meal_revision_key uuid,capacity_value integer,
    enabled boolean,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE service hospitalflow_nutrition.service_periods%ROWTYPE;
    revision_row hospitalflow_nutrition.meal_revisions%ROWTYPE;
    offer hospitalflow_nutrition.menu_offers%ROWTYPE;
    meal hospitalflow_nutrition.meals%ROWTYPE;
    actor uuid;
    result uuid;
BEGIN
    SELECT * INTO service FROM hospitalflow_nutrition.service_periods s WHERE s.hospital_id=h AND s.id=service_key;
    PERFORM hospitalflow_nutrition.authorize(service.id IS NOT NULL);
    actor := hospitalflow_equipment.actor(h,service.department_id,ARRAY['HOSPITAL_ADMIN','DEPARTMENT_ADMIN'],'nutrition.menu.manage');
    PERFORM hospitalflow_equipment.actor(h,service.department_id,ARRAY['HOSPITAL_ADMIN','DEPARTMENT_ADMIN'],'nutrition.capacity.manage');
    result := hospitalflow_workflow.claim(h,'nutrition_offer',retry_key,
        jsonb_build_array(service_key,meal_revision_key,capacity_value,enabled,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_equipment.lock_department(h,service.department_id);
    SELECT * INTO STRICT service FROM hospitalflow_nutrition.service_periods s WHERE s.hospital_id=h AND s.id=service_key FOR SHARE;
    SELECT * INTO revision_row FROM hospitalflow_nutrition.meal_revisions v WHERE v.hospital_id=h AND v.id=meal_revision_key;
    PERFORM hospitalflow_nutrition.authorize(revision_row.id IS NOT NULL);
    SELECT * INTO STRICT meal FROM hospitalflow_nutrition.meals m WHERE m.hospital_id=h AND m.id=revision_row.meal_id FOR SHARE;
    SELECT * INTO offer FROM hospitalflow_nutrition.menu_offers x
    WHERE x.hospital_id=h AND x.service_id=service.id AND x.meal_id=meal.id FOR UPDATE;
    PERFORM hospitalflow_nutrition.require_version(COALESCE(offer.version,0),expected);
    PERFORM hospitalflow_nutrition.require_state(capacity_value>=COALESCE(offer.committed,0)
        AND (NOT enabled OR (meal.active AND service.active AND service.ends_at>clock_timestamp() AND NOT EXISTS (
            SELECT 1 FROM hospitalflow_nutrition.meal_revisions v WHERE v.hospital_id=h AND v.meal_id=meal.id AND v.revision>revision_row.revision
        ))),'The offer must preserve committed portions and use a current active menu.');
    IF offer.id IS NULL THEN
        INSERT INTO hospitalflow_nutrition.menu_offers(hospital_id,service_id,meal_id,capacity,version)
        VALUES(h,service.id,meal.id,capacity_value,1) RETURNING * INTO offer;
    ELSE
        UPDATE hospitalflow_nutrition.menu_offers SET capacity=capacity_value,version=version+1 WHERE id=offer.id RETURNING * INTO offer;
    END IF;
    INSERT INTO hospitalflow_nutrition.menu_revisions(hospital_id,offer_id,service_id,meal_id,meal_revision_id,revision,
        declared_capacity,active,configured_by_staff_id)
    VALUES(h,offer.id,service.id,meal.id,revision_row.id,offer.version,capacity_value,enabled,actor) RETURNING id INTO result;
    PERFORM hospitalflow_nutrition.event(h,NULL,offer.id,'config.offer_revision',
        jsonb_build_object('revisionId',result,'version',offer.version,'capacity',capacity_value));
    RETURN hospitalflow_workflow.retain_result(h,'nutrition_offer',retry_key,offer.id);
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.authorize_diet(h uuid,patient_key uuid,encounter_key uuid,diet_key uuid,
    until_value text,source_ref text,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid;
    prior hospitalflow_nutrition.dietary_authorizations%ROWTYPE;
    from_at timestamptz(3);
    until_at timestamptz(3);
    zone text;
    result uuid;
BEGIN
    PERFORM hospitalflow_nutrition.authorize(hospitalflow_nutrition.care_allowed(h,encounter_key,'nutrition.diet.authorize'));
    PERFORM hospitalflow_nutrition.lock_context(h,patient_key,encounter_key);
    actor := hospitalflow_nutrition.clinical_actor(h,patient_key,encounter_key,'nutrition.diet.authorize');
    result := hospitalflow_workflow.claim(h,'nutrition_diet_authorize',retry_key,
        jsonb_build_array(patient_key,encounter_key,diet_key,until_value,source_ref,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_nutrition.authorize(EXISTS (
        SELECT 1 FROM hospitalflow_nutrition.diet_definitions d WHERE d.hospital_id=h AND d.id=diet_key
    ));
    SELECT * INTO prior FROM hospitalflow_nutrition.dietary_authorizations d WHERE d.hospital_id=h AND d.encounter_id=encounter_key
        ORDER BY d.revision DESC LIMIT 1;
    PERFORM hospitalflow_nutrition.require_version(COALESCE(prior.revision,0),expected);
    from_at := clock_timestamp();
    IF until_value IS NOT NULL THEN
        SELECT timezone INTO STRICT zone FROM hospitalflow.hospitals WHERE id=h;
        until_at := hospitalflow_appointments.time_input(until_value,zone);
    END IF;
    PERFORM hospitalflow_nutrition.require_state(until_at IS NULL OR until_at>from_at,'The diet authorization must have a future end.');
    IF prior.id IS NOT NULL AND (prior.effective_until IS NULL OR prior.effective_until>from_at) THEN
        UPDATE hospitalflow_nutrition.dietary_authorizations SET superseded_at=from_at WHERE id=prior.id;
    END IF;
    INSERT INTO hospitalflow_nutrition.dietary_authorizations(hospital_id,patient_id,encounter_id,diet_id,revision,
        effective_from,effective_until,supersedes_id,authorized_by_staff_id,source_reference)
    VALUES(h,patient_key,encounter_key,diet_key,COALESCE(prior.revision,0)+1,from_at,until_at,prior.id,actor,source_ref)
    RETURNING id INTO result;
    PERFORM hospitalflow_nutrition.change_context(h,patient_key);
    PERFORM hospitalflow_nutrition.event(h,NULL,result,'clinical.diet_authorized',jsonb_build_object('revision',COALESCE(prior.revision,0)+1));
    RETURN hospitalflow_workflow.retain_result(h,'nutrition_diet_authorize',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.record_restriction(h uuid,patient_key uuid,encounter_key uuid,
    kind_value hospitalflow_nutrition.restriction_kind,ingredient_key uuid,allergen_key uuid,code_value text,
    starts_value text,ends_value text,replaces_key uuid,source_ref text,expected_context integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid;
    generation integer;
    boundary timestamptz(3) := clock_timestamp();
    from_at timestamptz(3);
    until_at timestamptz(3);
    zone text;
    result uuid;
BEGIN
    PERFORM hospitalflow_nutrition.authorize(hospitalflow_nutrition.care_allowed(h,encounter_key,'nutrition.restriction.manage'));
    generation := hospitalflow_nutrition.lock_context(h,patient_key,encounter_key);
    actor := hospitalflow_nutrition.clinical_actor(h,patient_key,encounter_key,'nutrition.restriction.manage');
    result := hospitalflow_workflow.claim(h,'nutrition_restriction',retry_key,jsonb_build_array(patient_key,encounter_key,kind_value,
        ingredient_key,allergen_key,code_value,starts_value,ends_value,replaces_key,source_ref,expected_context));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_nutrition.require_version(generation,expected_context);
    boundary := clock_timestamp();
    SELECT timezone INTO STRICT zone FROM hospitalflow.hospitals WHERE id=h;
    from_at := CASE WHEN starts_value IS NULL THEN boundary ELSE hospitalflow_appointments.time_input(starts_value,zone) END;
    until_at := CASE WHEN ends_value IS NOT NULL THEN hospitalflow_appointments.time_input(ends_value,zone) END;
    PERFORM hospitalflow_nutrition.require_state(from_at>=boundary AND (until_at IS NULL OR until_at>from_at),
        'Use a current or future restriction with an ordered validity window.');
    IF replaces_key IS NOT NULL THEN
        UPDATE hospitalflow_nutrition.dietary_restrictions SET revoked_at=GREATEST(boundary,recorded_at),
            revoked_by_staff_id=actor,revocation_reference=source_ref
        WHERE hospital_id=h AND patient_id=patient_key AND encounter_id=encounter_key AND id=replaces_key AND revoked_at IS NULL
            AND (effective_until IS NULL OR effective_until>boundary);
        PERFORM hospitalflow_nutrition.require_state(FOUND AND from_at=boundary,
            'An amendment requires current local evidence and immediate replacement.');
    END IF;
    INSERT INTO hospitalflow_nutrition.dietary_restrictions(hospital_id,patient_id,encounter_id,kind,ingredient_id,allergen_id,
        policy_code,effective_from,effective_until,replaces_id,authorized_by_staff_id,source_reference)
    VALUES(h,patient_key,encounter_key,kind_value,ingredient_key,allergen_key,code_value,from_at,until_at,replaces_key,actor,source_ref)
    RETURNING id INTO result;
    PERFORM hospitalflow_nutrition.change_context(h,patient_key);
    PERFORM hospitalflow_nutrition.event(h,NULL,result,'clinical.restriction_recorded',
        jsonb_strip_nulls(jsonb_build_object('priorId',replaces_key)));
    RETURN hospitalflow_workflow.retain_result(h,'nutrition_restriction',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.revoke_restriction(h uuid,patient_key uuid,encounter_key uuid,restriction_key uuid,
    source_ref text,expected_context integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid;
    generation integer;
    result uuid;
BEGIN
    PERFORM hospitalflow_nutrition.authorize(hospitalflow_nutrition.care_allowed(h,encounter_key,'nutrition.restriction.manage'));
    generation := hospitalflow_nutrition.lock_context(h,patient_key,encounter_key);
    actor := hospitalflow_nutrition.clinical_actor(h,patient_key,encounter_key,'nutrition.restriction.manage');
    result := hospitalflow_workflow.claim(h,'nutrition_restriction_revoke',retry_key,
        jsonb_build_array(patient_key,encounter_key,restriction_key,source_ref,expected_context));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_nutrition.require_version(generation,expected_context);
    UPDATE hospitalflow_nutrition.dietary_restrictions SET revoked_at=GREATEST(clock_timestamp(),recorded_at),
        revoked_by_staff_id=actor,revocation_reference=source_ref
    WHERE hospital_id=h AND patient_id=patient_key AND encounter_id=encounter_key AND id=restriction_key AND revoked_at IS NULL
        AND (effective_until IS NULL OR effective_until>clock_timestamp());
    PERFORM hospitalflow_nutrition.require_state(FOUND,'Only a current local restriction can be revoked.');
    PERFORM hospitalflow_nutrition.change_context(h,patient_key);
    PERFORM hospitalflow_nutrition.event(h,NULL,restriction_key,'clinical.restriction_revoked');
    RETURN hospitalflow_workflow.retain_result(h,'nutrition_restriction_revoke',retry_key,restriction_key);
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.sensitivity_state(h uuid,sensitivity_key uuid)
RETURNS hospitalflow_nutrition.sensitivity_status LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    WITH latest AS (
        SELECT v.status FROM hospitalflow_nutrition.sensitivity_evidence v WHERE v.hospital_id=h AND v.sensitivity_id=sensitivity_key
        ORDER BY v.revision DESC LIMIT 1
    ), clinical AS (
        SELECT v.status FROM hospitalflow_nutrition.sensitivity_evidence v
        WHERE v.hospital_id=h AND v.sensitivity_id=sensitivity_key AND v.status<>'REPORTED'
        ORDER BY v.revision DESC LIMIT 1
    )
    SELECT CASE WHEN latest.status='REPORTED' AND clinical.status IN ('VERIFIED','DISPUTED') THEN clinical.status
        ELSE latest.status END FROM latest LEFT JOIN clinical ON true;
$$;

CREATE FUNCTION hospitalflow_nutrition.report_sensitivity(h uuid,patient_key uuid,encounter_key uuid,allergen_key uuid,
    kind_value hospitalflow_nutrition.sensitivity_kind,source_value hospitalflow_nutrition.actor_source,
    source_ref text,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid;
    record_key uuid;
    prior hospitalflow_nutrition.sensitivity_evidence%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_nutrition.authorize((source_value='PATIENT' AND hospitalflow_nutrition.self_allowed(h,patient_key,'nutrition.allergy.report'))
        OR (source_value='CARE' AND hospitalflow_nutrition.care_allowed(h,encounter_key,'nutrition.allergy.report')));
    PERFORM hospitalflow_nutrition.lock_context(h,patient_key,encounter_key);
    IF source_value='PATIENT' THEN
        PERFORM hospitalflow_nutrition.lock_self(h,patient_key,'nutrition.allergy.report');
    ELSE
        actor := hospitalflow_nutrition.care_actor(h,encounter_key,ARRAY['DOCTOR','NURSE','HEAD_NURSE'],'nutrition.allergy.report');
    END IF;
    result := hospitalflow_workflow.claim(h,'nutrition_allergy_report',retry_key,jsonb_build_array(patient_key,encounter_key,
        allergen_key,kind_value,source_value,source_ref));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_nutrition.authorize(allergen_key IS NULL OR EXISTS (
        SELECT 1 FROM hospitalflow_nutrition.allergens a WHERE a.hospital_id=h AND a.id=allergen_key
    ));
    SELECT s.id INTO record_key FROM hospitalflow_nutrition.food_sensitivities s WHERE s.hospital_id=h AND s.patient_id=patient_key
        AND s.kind=kind_value AND s.allergen_id IS NOT DISTINCT FROM allergen_key;
    IF record_key IS NULL THEN
        INSERT INTO hospitalflow_nutrition.food_sensitivities(hospital_id,patient_id,allergen_id,kind)
        VALUES(h,patient_key,allergen_key,kind_value) RETURNING id INTO record_key;
    END IF;
    SELECT * INTO prior FROM hospitalflow_nutrition.sensitivity_evidence v WHERE v.hospital_id=h AND v.sensitivity_id=record_key
        ORDER BY v.revision DESC LIMIT 1;
    INSERT INTO hospitalflow_nutrition.sensitivity_evidence(hospital_id,patient_id,encounter_id,sensitivity_id,revision,status,prior_id,
        source,recorded_by_membership_id,recorded_by_staff_id,source_reference)
    VALUES(h,patient_key,encounter_key,record_key,COALESCE(prior.revision,0)+1,'REPORTED',prior.id,
        source_value,hospitalflow_workflow.member(h),actor,source_ref) RETURNING id INTO result;
    PERFORM hospitalflow_nutrition.change_context(h,patient_key);
    PERFORM hospitalflow_nutrition.event(h,NULL,result,'clinical.sensitivity_reported');
    RETURN hospitalflow_workflow.retain_result(h,'nutrition_allergy_report',retry_key,record_key);
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.decide_sensitivity(h uuid,patient_key uuid,encounter_key uuid,sensitivity_key uuid,
    decision hospitalflow_nutrition.sensitivity_status,source_ref text,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE actor uuid;
    sensitivity hospitalflow_nutrition.food_sensitivities%ROWTYPE;
    prior hospitalflow_nutrition.sensitivity_evidence%ROWTYPE;
    result uuid;
BEGIN
    PERFORM hospitalflow_nutrition.authorize(hospitalflow_nutrition.care_allowed(h,encounter_key,'nutrition.allergy.verify'));
    PERFORM hospitalflow_nutrition.lock_context(h,patient_key,encounter_key);
    actor := hospitalflow_nutrition.clinical_actor(h,patient_key,encounter_key,'nutrition.allergy.verify');
    SELECT * INTO sensitivity FROM hospitalflow_nutrition.food_sensitivities s WHERE s.hospital_id=h AND s.patient_id=patient_key AND s.id=sensitivity_key;
    PERFORM hospitalflow_nutrition.authorize(sensitivity.id IS NOT NULL);
    result := hospitalflow_workflow.claim(h,'nutrition_allergy_decision',retry_key,
        jsonb_build_array(patient_key,encounter_key,sensitivity_key,decision,source_ref,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    SELECT * INTO STRICT prior FROM hospitalflow_nutrition.sensitivity_evidence v WHERE v.hospital_id=h AND v.sensitivity_id=sensitivity_key
        ORDER BY v.revision DESC LIMIT 1;
    PERFORM hospitalflow_nutrition.require_version(prior.revision,expected);
    PERFORM hospitalflow_nutrition.require_state(decision IN ('VERIFIED','DISPUTED','RESOLVED') AND source_ref IS NOT NULL
        AND (decision<>'VERIFIED' OR sensitivity.allergen_id IS NOT NULL),
        'Use a documented clinical decision for the exact sensitivity. Unidentified allergens cannot be verified.');
    INSERT INTO hospitalflow_nutrition.sensitivity_evidence(hospital_id,patient_id,encounter_id,sensitivity_id,revision,status,prior_id,
        source,recorded_by_membership_id,recorded_by_staff_id,source_reference)
    VALUES(h,patient_key,encounter_key,sensitivity_key,prior.revision+1,decision,prior.id,
        'CARE',hospitalflow_workflow.member(h),actor,source_ref) RETURNING id INTO result;
    PERFORM hospitalflow_nutrition.change_context(h,patient_key);
    PERFORM hospitalflow_nutrition.event(h,NULL,result,'clinical.sensitivity_decided');
    RETURN hospitalflow_workflow.retain_result(h,'nutrition_allergy_decision',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.record_preference(h uuid,patient_key uuid,encounter_key uuid,meal_key uuid,
    choice_value hospitalflow_nutrition.preference_kind,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE member_key uuid;
    result uuid;
BEGIN
    PERFORM hospitalflow_nutrition.authorize(hospitalflow_nutrition.self_allowed(h,patient_key,'nutrition.preference.manage'));
    PERFORM hospitalflow_nutrition.lock_context(h,patient_key,encounter_key);
    member_key := hospitalflow_nutrition.lock_self(h,patient_key,'nutrition.preference.manage');
    result := hospitalflow_workflow.claim(h,'nutrition_preference',retry_key,jsonb_build_array(patient_key,encounter_key,meal_key,choice_value));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_nutrition.authorize(EXISTS (SELECT 1 FROM hospitalflow_nutrition.meals m WHERE m.hospital_id=h AND m.id=meal_key));
    INSERT INTO hospitalflow_nutrition.preferences(hospital_id,patient_id,encounter_id,meal_id,choice,recorded_by_membership_id)
    VALUES(h,patient_key,encounter_key,meal_key,choice_value,member_key) RETURNING id INTO result;
    PERFORM hospitalflow_nutrition.event(h,NULL,result,'clinical.preference_recorded');
    RETURN hospitalflow_workflow.retain_result(h,'nutrition_preference',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.get_offer(h uuid,offer_key uuid)
RETURNS hospitalflow_nutrition.menu_offers LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE offer hospitalflow_nutrition.menu_offers%ROWTYPE;
BEGIN
    SELECT * INTO offer FROM hospitalflow_nutrition.menu_offers x WHERE x.hospital_id=h AND x.id=offer_key;
    PERFORM hospitalflow_nutrition.authorize(offer.id IS NOT NULL);
    RETURN offer;
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.current_offer(offer hospitalflow_nutrition.menu_offers)
RETURNS hospitalflow_nutrition.menu_revisions LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT v FROM hospitalflow_nutrition.menu_revisions v WHERE v.hospital_id=offer.hospital_id AND v.offer_id=offer.id AND v.revision=offer.version;
$$;
CREATE FUNCTION hospitalflow_nutrition.lock_offers(h uuid,keys uuid[])
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM d.id FROM hospitalflow_org.departments d WHERE d.hospital_id=h AND EXISTS (
        SELECT 1 FROM hospitalflow_nutrition.service_periods s JOIN hospitalflow_nutrition.menu_offers x
            ON x.hospital_id=s.hospital_id AND x.service_id=s.id
        WHERE s.hospital_id=h AND s.department_id=d.id AND x.id=ANY(keys)
    ) ORDER BY d.id FOR SHARE;
    PERFORM s.id FROM hospitalflow_nutrition.service_periods s WHERE s.hospital_id=h AND EXISTS (
        SELECT 1 FROM hospitalflow_nutrition.menu_offers x WHERE x.hospital_id=h AND x.service_id=s.id AND x.id=ANY(keys)
    ) ORDER BY s.id FOR SHARE;
    PERFORM m.id FROM hospitalflow_nutrition.meals m WHERE m.hospital_id=h AND EXISTS (
        SELECT 1 FROM hospitalflow_nutrition.menu_offers x WHERE x.hospital_id=h AND x.meal_id=m.id AND x.id=ANY(keys)
    ) ORDER BY m.id FOR SHARE;
    PERFORM i.id FROM hospitalflow_nutrition.ingredients i WHERE i.hospital_id=h AND EXISTS (
        SELECT 1 FROM hospitalflow_nutrition.menu_offers x JOIN hospitalflow_nutrition.meal_revisions m
            ON m.hospital_id=x.hospital_id AND m.meal_id=x.meal_id
        JOIN hospitalflow_nutrition.meal_ingredients c ON c.hospital_id=m.hospital_id AND c.meal_revision_id=m.id
        WHERE x.hospital_id=h AND x.id=ANY(keys) AND c.ingredient_id=i.id
          AND NOT EXISTS (SELECT 1 FROM hospitalflow_nutrition.meal_revisions y
              WHERE y.hospital_id=h AND y.meal_id=m.meal_id AND y.revision>m.revision)
    ) ORDER BY i.id FOR SHARE;
    PERFORM x.id FROM hospitalflow_nutrition.menu_offers x WHERE x.hospital_id=h AND x.id=ANY(keys) ORDER BY x.id FOR UPDATE;
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.current_diet(h uuid,p uuid,e uuid,reference_at timestamptz)
RETURNS hospitalflow_nutrition.dietary_authorizations LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT d FROM hospitalflow_nutrition.dietary_authorizations d
    WHERE d.hospital_id=h AND d.patient_id=p AND d.encounter_id=e
      AND tstzrange(d.effective_from,LEAST(d.effective_until,d.superseded_at),'[)') @> reference_at;
$$;

CREATE FUNCTION hospitalflow_nutrition.eligibility(h uuid,p uuid,e uuid,offer_key uuid,authorization_key uuid,meal_revision_key uuid)
RETURNS hospitalflow_nutrition.eligibility_status LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE offer hospitalflow_nutrition.menu_offers := hospitalflow_nutrition.get_offer(h,offer_key);
    menu hospitalflow_nutrition.menu_revisions := hospitalflow_nutrition.current_offer(offer);
    service hospitalflow_nutrition.service_periods%ROWTYPE;
    meal hospitalflow_nutrition.meal_revisions%ROWTYPE;
    auth hospitalflow_nutrition.dietary_authorizations%ROWTYPE;
    boundary timestamptz := clock_timestamp();
    target record;
    declaration_missing boolean := false;
    review_required boolean := false;
BEGIN
    SELECT * INTO STRICT service FROM hospitalflow_nutrition.service_periods s WHERE s.hospital_id=h AND s.id=offer.service_id;
    IF NOT service.active OR NOT COALESCE(menu.active,false) OR boundary>=service.ends_at
        OR NOT hospitalflow_appointments.active_department(h,service.department_id)
        OR NOT EXISTS (SELECT 1 FROM hospitalflow_nutrition.meals m WHERE m.hospital_id=h AND m.id=offer.meal_id AND m.active)
        OR NOT EXISTS (SELECT 1 FROM hospitalflow_care.encounters x JOIN hospitalflow_care.patients a ON a.hospital_id=x.hospital_id AND a.id=x.patient_id
            WHERE x.hospital_id=h AND x.patient_id=p AND x.id=e AND x.status='ACTIVE' AND x.encounter_type='INPATIENT' AND a.status='ACTIVE') THEN
        RETURN 'UNAVAILABLE';
    END IF;
    SELECT * INTO STRICT meal FROM hospitalflow_nutrition.meal_revisions m WHERE m.hospital_id=h AND m.id=menu.meal_revision_id;
    IF (meal_revision_key IS NOT NULL AND meal_revision_key<>meal.id)
        OR EXISTS (SELECT 1 FROM hospitalflow_nutrition.meal_revisions v WHERE v.hospital_id=h AND v.meal_id=meal.meal_id AND v.revision>meal.revision)
        OR EXISTS (SELECT 1 FROM hospitalflow_nutrition.meal_ingredients i
            JOIN hospitalflow_nutrition.ingredient_revisions v ON v.hospital_id=i.hospital_id AND v.id=i.ingredient_revision_id
            JOIN hospitalflow_nutrition.ingredient_revisions latest ON latest.hospital_id=i.hospital_id AND latest.ingredient_id=i.ingredient_id
                AND latest.revision>v.revision
            WHERE i.hospital_id=h AND i.meal_revision_id=meal.id) THEN
        RETURN 'REVIEW_REQUIRED';
    END IF;
    auth := hospitalflow_nutrition.current_diet(h,p,e,boundary);
    IF auth.id IS NULL OR NOT tstzrange(auth.effective_from,LEAST(auth.effective_until,auth.superseded_at),'[)')
        @> GREATEST(boundary,service.starts_at) THEN RETURN 'AUTHORIZATION_EXPIRED'; END IF;
    IF NOT EXISTS (SELECT 1 FROM hospitalflow_nutrition.meal_diets d WHERE d.hospital_id=h AND d.meal_revision_id=meal.id AND d.diet_id=auth.diet_id)
        OR EXISTS (SELECT 1 FROM hospitalflow_nutrition.dietary_restrictions r
            WHERE r.hospital_id=h AND r.patient_id=p AND r.encounter_id=e AND r.revoked_at IS NULL
              AND r.effective_from<service.ends_at AND (r.effective_until IS NULL OR r.effective_until>boundary)
              AND (r.kind='ORAL_HOLD' OR (r.kind='CATEGORY' AND r.policy_code=meal.category_code)
                   OR (r.kind='TEXTURE' AND r.policy_code<>meal.texture_code)
                   OR (r.kind='INGREDIENT' AND EXISTS (SELECT 1 FROM hospitalflow_nutrition.meal_ingredients i
                        WHERE i.hospital_id=h AND i.meal_revision_id=meal.id AND i.ingredient_id=r.ingredient_id)))) THEN
        RETURN 'CONFLICT';
    END IF;
    FOR target IN
        SELECT r.allergen_id,false AS unresolved FROM hospitalflow_nutrition.dietary_restrictions r
        WHERE r.hospital_id=h AND r.patient_id=p AND r.encounter_id=e AND r.kind='ALLERGEN' AND r.revoked_at IS NULL
          AND r.effective_from<service.ends_at AND (r.effective_until IS NULL OR r.effective_until>boundary)
        UNION ALL
        SELECT s.allergen_id,hospitalflow_nutrition.sensitivity_state(h,s.id)='DISPUTED'
        FROM hospitalflow_nutrition.food_sensitivities s WHERE s.hospital_id=h AND s.patient_id=p
          AND hospitalflow_nutrition.sensitivity_state(h,s.id)<>'RESOLVED'
    LOOP
        IF target.allergen_id IS NULL THEN
            review_required := true;
        ELSIF EXISTS (
            SELECT 1 FROM hospitalflow_nutrition.meal_allergens a WHERE a.hospital_id=h AND a.meal_revision_id=meal.id
                AND a.allergen_id=target.allergen_id AND a.declaration IN ('PRESENT','POSSIBLE','CROSS_CONTACT')
            UNION ALL
            SELECT 1 FROM hospitalflow_nutrition.meal_ingredients i JOIN hospitalflow_nutrition.ingredient_allergens a
                ON a.hospital_id=i.hospital_id AND a.ingredient_revision_id=i.ingredient_revision_id
            WHERE i.hospital_id=h AND i.meal_revision_id=meal.id AND a.allergen_id=target.allergen_id
                AND a.declaration IN ('PRESENT','POSSIBLE','CROSS_CONTACT')
        ) THEN
            IF NOT target.unresolved THEN RETURN 'CONFLICT'; END IF;
            review_required := true;
        ELSIF NOT EXISTS (
            SELECT 1 FROM hospitalflow_nutrition.meal_allergens a WHERE a.hospital_id=h AND a.meal_revision_id=meal.id
                AND a.allergen_id=target.allergen_id AND a.declaration='ABSENT'
        ) OR EXISTS (
            SELECT 1 FROM hospitalflow_nutrition.meal_ingredients i WHERE i.hospital_id=h AND i.meal_revision_id=meal.id
                AND NOT EXISTS (SELECT 1 FROM hospitalflow_nutrition.ingredient_allergens a WHERE a.hospital_id=h
                    AND a.ingredient_revision_id=i.ingredient_revision_id AND a.allergen_id=target.allergen_id AND a.declaration='ABSENT')
        ) THEN
            declaration_missing := true;
        END IF;
    END LOOP;
    IF review_required OR (authorization_key IS NOT NULL AND authorization_key<>auth.id) THEN RETURN 'REVIEW_REQUIRED'; END IF;
    IF declaration_missing OR NOT meal.composition_complete OR NOT meal.declarations_complete
        OR EXISTS (SELECT 1 FROM hospitalflow_nutrition.meal_allergens a WHERE a.hospital_id=h AND a.meal_revision_id=meal.id AND a.declaration='UNKNOWN')
        OR EXISTS (SELECT 1 FROM hospitalflow_nutrition.meal_ingredients i JOIN hospitalflow_nutrition.ingredient_revisions v
                ON v.hospital_id=i.hospital_id AND v.id=i.ingredient_revision_id
            WHERE i.hospital_id=h AND i.meal_revision_id=meal.id AND (NOT v.declarations_complete OR EXISTS (
                SELECT 1 FROM hospitalflow_nutrition.ingredient_allergens a WHERE a.hospital_id=h
                    AND a.ingredient_revision_id=v.id AND a.declaration='UNKNOWN'
            ))) THEN RETURN 'MISSING_INFORMATION'; END IF;
    RETURN 'NO_KNOWN_CONFLICT';
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.selection(r hospitalflow_nutrition.requests)
RETURNS hospitalflow_nutrition.selections LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT s FROM hospitalflow_nutrition.selections s WHERE s.hospital_id=r.hospital_id AND s.request_id=r.id
    ORDER BY s.revision DESC LIMIT 1;
$$;

CREATE FUNCTION hospitalflow_nutrition.selection_status(r hospitalflow_nutrition.requests,s hospitalflow_nutrition.selections)
RETURNS hospitalflow_nutrition.eligibility_status LANGUAGE sql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_nutrition.eligibility(r.hospital_id,r.patient_id,r.encounter_id,s.offer_id,s.authorization_id,
        (SELECT v.meal_revision_id FROM hospitalflow_nutrition.menu_revisions v
         WHERE v.hospital_id=s.hospital_id AND v.offer_id=s.offer_id AND v.id=s.menu_revision_id));
$$;

CREATE FUNCTION hospitalflow_nutrition.check_eligible(r hospitalflow_nutrition.requests,s hospitalflow_nutrition.selections)
RETURNS void LANGUAGE sql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_nutrition.require_state(hospitalflow_nutrition.selection_status(r,s)='NO_KNOWN_CONFLICT',
        'The selected meal cannot fulfill the current authorized dietary context.');
$$;

CREATE FUNCTION hospitalflow_nutrition.check_preference(h uuid,p uuid,e uuid,offer hospitalflow_nutrition.menu_offers,preference_key uuid)
RETURNS void LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT hospitalflow_nutrition.authorize(preference_key IS NULL OR EXISTS (
        SELECT 1 FROM hospitalflow_nutrition.preferences x WHERE x.hospital_id=h AND x.patient_id=p AND x.encounter_id=e
           AND x.meal_id=offer.meal_id AND x.id=preference_key));
$$;

CREATE FUNCTION hospitalflow_nutrition.create_request(h uuid,patient_key uuid,encounter_key uuid,offer_key uuid,requested_portions integer,
    preference_key uuid,source_value hospitalflow_nutrition.actor_source,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE offer hospitalflow_nutrition.menu_offers%ROWTYPE;
    period_row hospitalflow_nutrition.service_periods%ROWTYPE;
    menu hospitalflow_nutrition.menu_revisions%ROWTYPE;
    actor uuid;
    member_key uuid;
    source_dept uuid;
    auth uuid;
    result uuid;
BEGIN
    PERFORM hospitalflow_nutrition.authorize((source_value='PATIENT' AND hospitalflow_nutrition.self_allowed(h,patient_key,'nutrition.request.create.self'))
        OR (source_value='CARE' AND hospitalflow_nutrition.care_allowed(h,encounter_key,'nutrition.request.create.assisted')));
    PERFORM hospitalflow_nutrition.lock_context(h,patient_key,encounter_key);
    SELECT l.department_id INTO source_dept FROM hospitalflow_care.encounter_locations l
    WHERE l.hospital_id=h AND l.encounter_id=encounter_key AND l.ended_at IS NULL;
    PERFORM hospitalflow_nutrition.require_state(source_dept IS NOT NULL,'The encounter requires an effective care department.');
    IF source_value='PATIENT' THEN
        member_key := hospitalflow_nutrition.lock_self(h,patient_key,'nutrition.request.create.self');
    ELSE
        actor := hospitalflow_nutrition.care_actor(h,encounter_key,ARRAY['DOCTOR','NURSE','HEAD_NURSE'],'nutrition.request.create.assisted',source_dept);
        member_key := hospitalflow_workflow.member(h);
    END IF;
    result := hospitalflow_workflow.claim(h,'nutrition_request_create',retry_key,
        jsonb_build_array(patient_key,encounter_key,offer_key,requested_portions,preference_key,source_value));
    IF result IS NOT NULL THEN RETURN result; END IF;
    offer := hospitalflow_nutrition.get_offer(h,offer_key);
    PERFORM hospitalflow_nutrition.lock_offers(h,ARRAY[offer.id]);
    offer := hospitalflow_nutrition.get_offer(h,offer_key);
    menu := hospitalflow_nutrition.current_offer(offer);
    SELECT * INTO STRICT period_row FROM hospitalflow_nutrition.service_periods s WHERE s.hospital_id=h AND s.id=offer.service_id;
    PERFORM hospitalflow_nutrition.check_preference(h,patient_key,encounter_key,offer,preference_key);
    PERFORM hospitalflow_nutrition.require_state(requested_portions>0
        AND hospitalflow_nutrition.eligibility(h,patient_key,encounter_key,offer.id,NULL,NULL)='NO_KNOWN_CONFLICT',
        'A meal request requires positive whole portions and current compatible recorded context.');
    auth := (hospitalflow_nutrition.current_diet(h,patient_key,encounter_key,clock_timestamp())).id;
    INSERT INTO hospitalflow_workflow.service_requests(hospital_id,category_id,originator_membership_id,patient_id,encounter_id,
        source_department_id,destination_department_id)
    SELECT h,id,member_key,patient_key,encounter_key,source_dept,period_row.department_id
    FROM hospitalflow_workflow.request_categories WHERE code='NUTRITION_REQUEST' RETURNING id INTO result;
    INSERT INTO hospitalflow_nutrition.requests(id,hospital_id,patient_id,encounter_id,service_id,service_date,period_code,
        source_department_id,department_id,requester_membership_id,requester_staff_id,requester_source)
    VALUES(result,h,patient_key,encounter_key,period_row.id,period_row.service_date,period_row.period_code,
        source_dept,period_row.department_id,member_key,actor,source_value);
    INSERT INTO hospitalflow_workflow.tasks(hospital_id,request_id,code,department_id,required,requires_verification)
    VALUES(h,result,'NUTRITION_MEAL',period_row.department_id,true,true);
    INSERT INTO hospitalflow_nutrition.selections(hospital_id,patient_id,encounter_id,request_id,service_id,offer_id,menu_revision_id,
        authorization_id,preference_id,revision,portions,selected_by_membership_id)
    VALUES(h,patient_key,encounter_key,result,period_row.id,offer.id,menu.id,auth,preference_key,1,requested_portions,member_key);
    PERFORM hospitalflow_nutrition.event(h,result,result,'request.created');
    RETURN hospitalflow_workflow.retain_result(h,'nutrition_request_create',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.review_request(h uuid,request_key uuid,approve boolean,
    reason hospitalflow_nutrition.eligibility_status,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_nutrition.requests := hospitalflow_nutrition.lock_request(h,request_key);
    actor uuid := hospitalflow_cleaning.staff_actor(h,r.department_id,ARRAY['NUTRITION_STAFF'],'nutrition.request.review');
    s hospitalflow_nutrition.selections := hospitalflow_nutrition.selection(r);
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'nutrition_review',retry_key,jsonb_build_array(request_key,approve,reason,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_nutrition.check_request(r,expected);
    PERFORM hospitalflow_nutrition.require_state(approve=(reason IS NULL) AND (hospitalflow_nutrition.task(r)).status IN ('PENDING','ASSIGNED','ACCEPTED'),
        'Review requires unprepared work and an explicit decision.');
    IF approve THEN
        PERFORM hospitalflow_nutrition.lock_offers(h,ARRAY[s.offer_id]);
        PERFORM hospitalflow_nutrition.check_eligible(r,s);
    END IF;
    INSERT INTO hospitalflow_nutrition.request_reviews(selection_id,hospital_id,request_id,approved,reason_code,context_version,reviewed_by_staff_id)
    VALUES(s.id,h,r.id,approve,reason,hospitalflow_nutrition.context_version(h,r.patient_id),actor);
    PERFORM hospitalflow_nutrition.touch(r);
    PERFORM hospitalflow_nutrition.event(h,r.id,s.id,'request.reviewed',jsonb_build_object('approved',approve));
    RETURN hospitalflow_workflow.retain_result(h,'nutrition_review',retry_key,s.id);
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.active_reservation(r hospitalflow_nutrition.requests)
RETURNS hospitalflow_nutrition.portion_reservations LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT a FROM hospitalflow_nutrition.portion_reservations a WHERE a.hospital_id=r.hospital_id AND a.request_id=r.id AND a.state='HELD';
$$;

CREATE FUNCTION hospitalflow_nutrition.latest_preparation(r hospitalflow_nutrition.requests)
RETURNS hospitalflow_nutrition.preparations LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT p FROM hospitalflow_nutrition.preparations p WHERE p.hospital_id=r.hospital_id AND p.request_id=r.id
    ORDER BY p.revision DESC LIMIT 1;
$$;

CREATE FUNCTION hospitalflow_nutrition.no_exception(r hospitalflow_nutrition.requests)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT NOT EXISTS (SELECT 1 FROM hospitalflow_nutrition.delivery_exceptions x WHERE x.hospital_id=r.hospital_id
        AND x.request_id=r.id AND x.resolved_at IS NULL);
$$;

CREATE FUNCTION hospitalflow_nutrition.end_reservation(a hospitalflow_nutrition.portion_reservations,state_value hospitalflow_nutrition.portion_state)
RETURNS void LANGUAGE sql SET search_path = pg_catalog, pg_temp AS $$
    UPDATE hospitalflow_nutrition.portion_reservations SET state=state_value,ended_at=GREATEST(clock_timestamp(),reserved_at),
        ended_by_membership_id=hospitalflow_workflow.member(a.hospital_id) WHERE id=a.id;
$$;

CREATE FUNCTION hospitalflow_nutrition.modify_request(h uuid,request_key uuid,new_offer_key uuid,requested_portions integer,
    preference_key uuid,source_value hospitalflow_nutrition.actor_source,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_nutrition.requests := hospitalflow_nutrition.lock_request(h,request_key);
    prior hospitalflow_nutrition.selections := hospitalflow_nutrition.selection(r);
    reserved hospitalflow_nutrition.portion_reservations := hospitalflow_nutrition.active_reservation(r);
    offer hospitalflow_nutrition.menu_offers;
    menu hospitalflow_nutrition.menu_revisions;
    auth uuid;
    result uuid;
BEGIN
    PERFORM hospitalflow_nutrition.actor_for(r,source_value,'nutrition.request.modify',ARRAY['DOCTOR','NURSE','HEAD_NURSE']);
    result := hospitalflow_workflow.claim(h,'nutrition_modify',retry_key,
        jsonb_build_array(request_key,new_offer_key,requested_portions,preference_key,source_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_nutrition.check_request(r,expected);
    PERFORM hospitalflow_nutrition.require_state((hospitalflow_nutrition.latest_preparation(r)).id IS NULL
        AND hospitalflow_nutrition.no_exception(r),'Only unprepared requests without an active exception can change meal selection.');
    offer := hospitalflow_nutrition.get_offer(h,new_offer_key);
    PERFORM hospitalflow_nutrition.require_state(offer.service_id=r.service_id,'A replacement must stay within the original service period.');
    PERFORM hospitalflow_nutrition.lock_offers(h,ARRAY[prior.offer_id,offer.id]);
    offer := hospitalflow_nutrition.get_offer(h,offer.id);
    menu := hospitalflow_nutrition.current_offer(offer);
    PERFORM hospitalflow_nutrition.check_preference(h,r.patient_id,r.encounter_id,offer,preference_key);
    PERFORM hospitalflow_nutrition.require_state(requested_portions>0
        AND requested_portions<=offer.capacity-offer.committed+COALESCE(CASE WHEN reserved.offer_id=offer.id THEN reserved.portions END,0)
        AND hospitalflow_nutrition.eligibility(h,r.patient_id,r.encounter_id,offer.id,NULL,NULL)='NO_KNOWN_CONFLICT',
        'A replacement requires current eligibility and sufficient declared capacity.');
    auth := (hospitalflow_nutrition.current_diet(h,r.patient_id,r.encounter_id,clock_timestamp())).id;
    IF reserved.id IS NOT NULL THEN PERFORM hospitalflow_nutrition.end_reservation(reserved,'RELEASED'); END IF;
    INSERT INTO hospitalflow_nutrition.selections(hospital_id,patient_id,encounter_id,request_id,service_id,offer_id,menu_revision_id,
        authorization_id,preference_id,revision,portions,selected_by_membership_id)
    VALUES(h,r.patient_id,r.encounter_id,r.id,r.service_id,offer.id,menu.id,auth,preference_key,
        prior.revision+1,requested_portions,hospitalflow_workflow.member(h)) RETURNING id INTO result;
    PERFORM hospitalflow_nutrition.touch(r);
    PERFORM hospitalflow_nutrition.event(h,r.id,result,'request.modified',jsonb_build_object('priorId',prior.id));
    RETURN hospitalflow_workflow.retain_result(h,'nutrition_modify',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.assign_task(h uuid,request_key uuid,worker_key uuid,replace_active boolean,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_nutrition.requests := hospitalflow_nutrition.lock_request(h,request_key);
    manager uuid := hospitalflow_cleaning.staff_actor(h,r.department_id,ARRAY['NUTRITION_STAFF'],'nutrition.task.assign');
    s hospitalflow_nutrition.selections := hospitalflow_nutrition.selection(r);
    t hospitalflow_workflow.tasks := hospitalflow_nutrition.task(r);
    result uuid;
BEGIN
    PERFORM hospitalflow_nutrition.authorize(manager<>worker_key);
    PERFORM hospitalflow_emergency.lock_role(h,worker_key,ARRAY['NUTRITION_STAFF'],'nutrition.preparation.record');
    PERFORM hospitalflow_cleaning.lock_staff_department(h,worker_key,r.department_id);
    result := hospitalflow_workflow.claim(h,'nutrition_assign',retry_key,jsonb_build_array(request_key,worker_key,replace_active,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_nutrition.check_request(r,expected);
    PERFORM hospitalflow_nutrition.require_state(t.status IN ('PENDING','ASSIGNED','ACCEPTED') AND hospitalflow_nutrition.no_exception(r)
        AND (hospitalflow_nutrition.active_reservation(r)).id IS NULL AND EXISTS (
            SELECT 1 FROM hospitalflow_nutrition.request_reviews v WHERE v.hospital_id=h AND v.selection_id=s.id AND v.approved
    ),'Assignment requires reviewed work without an active allocation or exception.');
    PERFORM hospitalflow_nutrition.lock_offers(h,ARRAY[s.offer_id]);
    PERFORM hospitalflow_nutrition.check_eligible(r,s);
    result := hospitalflow_workflow.assign_task_internal(h,t.id,worker_key,replace_active,t.version,gen_random_uuid());
    PERFORM hospitalflow_nutrition.touch(r);
    PERFORM hospitalflow_nutrition.event(h,r.id,result,'task.assigned');
    RETURN hospitalflow_workflow.retain_result(h,'nutrition_assign',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.respond_assignment(h uuid,request_key uuid,assignment_key uuid,accepted boolean,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_nutrition.requests := hospitalflow_nutrition.lock_request(h,request_key);
    actor uuid := hospitalflow_cleaning.staff_actor(h,r.department_id,ARRAY['NUTRITION_STAFF'],'nutrition.task.accept');
    s hospitalflow_nutrition.selections := hospitalflow_nutrition.selection(r);
    t hospitalflow_workflow.tasks := hospitalflow_nutrition.task(r);
    result uuid;
BEGIN
    PERFORM hospitalflow_nutrition.authorize(EXISTS (SELECT 1 FROM hospitalflow_workflow.task_assignments a WHERE a.hospital_id=h
        AND a.task_id=t.id AND a.staff_id=actor AND a.id=assignment_key AND a.status<>'REVOKED'));
    result := hospitalflow_workflow.claim(h,'nutrition_assignment_reply',retry_key,jsonb_build_array(request_key,assignment_key,accepted,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_nutrition.check_request(r,expected);
    IF accepted THEN
        PERFORM hospitalflow_nutrition.require_state(hospitalflow_nutrition.no_exception(r),'The task has an active exception.');
        PERFORM hospitalflow_nutrition.lock_offers(h,ARRAY[s.offer_id]);
        PERFORM hospitalflow_nutrition.check_eligible(r,s);
    END IF;
    result := hospitalflow_workflow.respond_assignment_internal(h,assignment_key,accepted,t.version,gen_random_uuid());
    PERFORM hospitalflow_nutrition.touch(r);
    PERFORM hospitalflow_nutrition.event(h,r.id,result,CASE WHEN accepted THEN 'task.accepted' ELSE 'task.declined' END);
    RETURN hospitalflow_workflow.retain_result(h,'nutrition_assignment_reply',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.reserve_portions(h uuid,request_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_nutrition.requests := hospitalflow_nutrition.lock_request(h,request_key);
    actor uuid := hospitalflow_nutrition.assigned_actor(r,'nutrition.allocation.reserve');
    s hospitalflow_nutrition.selections := hospitalflow_nutrition.selection(r);
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'nutrition_portions_reserve',retry_key,jsonb_build_array(request_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_nutrition.check_request(r,expected);
    PERFORM hospitalflow_nutrition.require_state((hospitalflow_nutrition.task(r)).status='ACCEPTED' AND hospitalflow_nutrition.no_exception(r)
        AND EXISTS (SELECT 1 FROM hospitalflow_nutrition.request_reviews v WHERE v.hospital_id=h AND v.selection_id=s.id AND v.approved),
        'The current meal must be reviewed, assigned and accepted.');
    PERFORM hospitalflow_nutrition.lock_offers(h,ARRAY[s.offer_id]);
    PERFORM hospitalflow_nutrition.check_eligible(r,s);
    INSERT INTO hospitalflow_nutrition.portion_reservations(hospital_id,request_id,offer_id,selection_id,portions,reserved_by_staff_id)
    VALUES(h,r.id,s.offer_id,s.id,s.portions,actor) RETURNING id INTO result;
    PERFORM hospitalflow_nutrition.touch(r);
    PERFORM hospitalflow_nutrition.event(h,r.id,result,'portions.reserved');
    RETURN hospitalflow_workflow.retain_result(h,'nutrition_portions_reserve',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.release_portions(h uuid,request_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_nutrition.requests := hospitalflow_nutrition.lock_request(h,request_key);
    actor uuid := hospitalflow_nutrition.assigned_actor(r,'nutrition.allocation.release');
    a hospitalflow_nutrition.portion_reservations := hospitalflow_nutrition.active_reservation(r);
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'nutrition_portions_release',retry_key,jsonb_build_array(request_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_nutrition.check_request(r,expected);
    PERFORM hospitalflow_nutrition.require_state(a.id IS NOT NULL AND (hospitalflow_nutrition.latest_preparation(r)).id IS NULL,
        'Only an unprepared reservation can release capacity.');
    PERFORM hospitalflow_nutrition.lock_offers(h,ARRAY[a.offer_id]);
    PERFORM hospitalflow_nutrition.end_reservation(a,'RELEASED');
    PERFORM hospitalflow_nutrition.touch(r);
    PERFORM hospitalflow_nutrition.event(h,r.id,a.id,'portions.released');
    RETURN hospitalflow_workflow.retain_result(h,'nutrition_portions_release',retry_key,a.id);
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.prepare_meal(h uuid,request_key uuid,meal_revision_key uuid,portions_value integer,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_nutrition.requests := hospitalflow_nutrition.lock_request(h,request_key);
    actor uuid := hospitalflow_nutrition.assigned_actor(r,'nutrition.preparation.record');
    s hospitalflow_nutrition.selections := hospitalflow_nutrition.selection(r);
    a hospitalflow_nutrition.portion_reservations := hospitalflow_nutrition.active_reservation(r);
    t hospitalflow_workflow.tasks := hospitalflow_nutrition.task(r);
    prior hospitalflow_nutrition.preparations := hospitalflow_nutrition.latest_preparation(r);
    native_key uuid;
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'nutrition_prepare',retry_key,
        jsonb_build_array(request_key,meal_revision_key,portions_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_nutrition.check_request(r,expected);
    PERFORM hospitalflow_nutrition.require_state(a.selection_id=s.id AND portions_value=a.portions AND hospitalflow_nutrition.no_exception(r)
        AND EXISTS (SELECT 1 FROM hospitalflow_nutrition.menu_revisions m WHERE m.hospital_id=h
            AND m.offer_id=s.offer_id AND m.id=s.menu_revision_id AND m.meal_revision_id=meal_revision_key)
        AND ((prior.id IS NULL AND t.status='ACCEPTED') OR (t.status='IN_PROGRESS' AND EXISTS (
            SELECT 1 FROM hospitalflow_nutrition.preparation_verifications x WHERE x.hospital_id=h AND x.preparation_id=prior.id AND NOT x.approved
        ))),'Prepare the exact reserved selection or correct a previously rejected preparation.');
    PERFORM hospitalflow_nutrition.lock_offers(h,ARRAY[s.offer_id]);
    PERFORM hospitalflow_nutrition.check_eligible(r,s);
    IF prior.id IS NULL THEN
        PERFORM hospitalflow_workflow.advance_task_internal(h,t.id,'START',t.version,gen_random_uuid());
        t := hospitalflow_nutrition.task(r);
    END IF;
    PERFORM hospitalflow_workflow.advance_task_internal(h,t.id,'SUBMIT',t.version,gen_random_uuid());
    SELECT v.id INTO STRICT native_key FROM hospitalflow_workflow.task_verifications v WHERE v.hospital_id=h AND v.task_id=t.id AND v.status='PENDING';
    INSERT INTO hospitalflow_nutrition.preparations(hospital_id,request_id,selection_id,reservation_id,task_id,workflow_verification_id,
        revision,portions,context_version,prepared_by_staff_id)
    VALUES(h,r.id,s.id,a.id,t.id,native_key,COALESCE(prior.revision,0)+1,a.portions,
        hospitalflow_nutrition.context_version(h,r.patient_id),actor) RETURNING id INTO result;
    PERFORM hospitalflow_nutrition.touch(r);
    PERFORM hospitalflow_nutrition.event(h,r.id,result,'meal.prepared',jsonb_strip_nulls(jsonb_build_object('priorId',prior.id)));
    RETURN hospitalflow_workflow.retain_result(h,'nutrition_prepare',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.verify_preparation(h uuid,request_key uuid,preparation_key uuid,approve boolean,
    reason_value hospitalflow_nutrition.exception_reason,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_nutrition.requests := hospitalflow_nutrition.lock_request(h,request_key);
    actor uuid := hospitalflow_cleaning.staff_actor(h,r.department_id,ARRAY['NUTRITION_STAFF'],'nutrition.preparation.verify');
    s hospitalflow_nutrition.selections := hospitalflow_nutrition.selection(r);
    p hospitalflow_nutrition.preparations := hospitalflow_nutrition.latest_preparation(r);
    t hospitalflow_workflow.tasks := hospitalflow_nutrition.task(r);
    native_key uuid;
    result uuid;
BEGIN
    SELECT * INTO p FROM hospitalflow_nutrition.preparations x WHERE x.hospital_id=h AND x.request_id=r.id AND x.id=preparation_key;
    PERFORM hospitalflow_nutrition.authorize(p.id IS NOT NULL AND actor<>p.prepared_by_staff_id);
    result := hospitalflow_workflow.claim(h,'nutrition_verification',retry_key,jsonb_build_array(request_key,preparation_key,approve,reason_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_nutrition.check_request(r,expected);
    PERFORM hospitalflow_nutrition.require_state(p.id=(hospitalflow_nutrition.latest_preparation(r)).id AND s.id=p.selection_id
        AND t.status='PENDING_VERIFICATION' AND approve=(reason_value IS NULL),'Decide the exact current submission.');
    IF approve THEN
        PERFORM hospitalflow_nutrition.require_state(hospitalflow_nutrition.no_exception(r)
            AND p.context_version=hospitalflow_nutrition.context_version(h,r.patient_id)
            AND (hospitalflow_nutrition.active_reservation(r)).id=p.reservation_id,
            'A stale or unresolved preparation cannot be approved.');
        PERFORM hospitalflow_nutrition.lock_offers(h,ARRAY[s.offer_id]);
        PERFORM hospitalflow_nutrition.check_eligible(r,s);
    END IF;
    native_key := hospitalflow_workflow.verify_task_internal(h,t.id,approve,t.version,gen_random_uuid());
    PERFORM hospitalflow_nutrition.require_state(native_key=p.workflow_verification_id,'The native verification must match the preparation.');
    INSERT INTO hospitalflow_nutrition.preparation_verifications(preparation_id,hospital_id,request_id,workflow_verification_id,approved,
        rejection_reason,verified_by_staff_id)
    VALUES(p.id,h,r.id,native_key,approve,reason_value,actor);
    PERFORM hospitalflow_nutrition.touch(r);
    PERFORM hospitalflow_nutrition.event(h,r.id,p.id,CASE WHEN approve THEN 'meal.verified' ELSE 'meal.rejected' END,
        jsonb_strip_nulls(jsonb_build_object('reason',reason_value)));
    RETURN hospitalflow_workflow.retain_result(h,'nutrition_verification',retry_key,p.id);
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.destination(r hospitalflow_nutrition.requests,room_key uuid)
RETURNS hospitalflow_care.encounter_locations LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE loc hospitalflow_care.encounter_locations%ROWTYPE;
    room_map hospitalflow_org.room_assignments%ROWTYPE;
BEGIN
    SELECT * INTO loc FROM hospitalflow_care.encounter_locations l WHERE l.hospital_id=r.hospital_id
        AND l.encounter_id=r.encounter_id AND l.ended_at IS NULL FOR SHARE;
    PERFORM hospitalflow_nutrition.require_state(loc.room_id IS NOT NULL AND loc.room_id=room_key AND NOT EXISTS (
        SELECT 1 FROM hospitalflow_transport.journeys j WHERE j.hospital_id=r.hospital_id
            AND j.patient_id=r.patient_id AND j.taken_at IS NOT NULL AND j.released_at IS NULL
    ) AND NOT EXISTS (SELECT 1 FROM hospitalflow_care.encounters e JOIN hospitalflow_care.encounter_locations l
        ON l.hospital_id=e.hospital_id AND l.encounter_id=e.id AND l.ended_at IS NULL AND l.room_id IS NOT NULL
        WHERE e.hospital_id=r.hospital_id AND e.patient_id=r.patient_id AND e.status='ACTIVE' AND e.id<>r.encounter_id
    ),'Delivery requires the current room without unresolved patient movement.');
    room_map := hospitalflow_transport.location(r.hospital_id,loc.room_id,loc.bed_id);
    PERFORM hospitalflow_nutrition.require_state(room_map.department_id=loc.department_id
        AND room_map.ward_id IS NOT DISTINCT FROM loc.ward_id,'The effective Care room and organization mapping disagree.');
    RETURN loc;
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.check_dispatch(r hospitalflow_nutrition.requests,s hospitalflow_nutrition.selections,
    p hospitalflow_nutrition.preparations)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE period_row hospitalflow_nutrition.service_periods%ROWTYPE;
BEGIN
    PERFORM hospitalflow_nutrition.require_state(p.id IS NOT NULL AND p.id=(hospitalflow_nutrition.latest_preparation(r)).id
        AND p.selection_id=s.id AND p.context_version=hospitalflow_nutrition.context_version(r.hospital_id,r.patient_id)
        AND (hospitalflow_nutrition.task(r)).status='VERIFIED' AND hospitalflow_nutrition.no_exception(r) AND EXISTS (
            SELECT 1 FROM hospitalflow_nutrition.preparation_verifications v WHERE v.hospital_id=r.hospital_id AND v.preparation_id=p.id AND v.approved
        ),'Delivery requires the exact current, independently approved preparation with no active exception.');
    PERFORM hospitalflow_nutrition.lock_offers(r.hospital_id,ARRAY[s.offer_id]);
    SELECT * INTO STRICT period_row FROM hospitalflow_nutrition.service_periods x WHERE x.hospital_id=r.hospital_id AND x.id=r.service_id;
    PERFORM hospitalflow_nutrition.check_eligible(r,s);
    PERFORM hospitalflow_nutrition.require_state(tstzrange(period_row.starts_at,period_row.ends_at,'[)') @> clock_timestamp(),
        'The service interval must be active for issue or delivery.');
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.issue_meal(h uuid,request_key uuid,preparation_key uuid,portions_value integer,room_key uuid,
    expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_nutrition.requests := hospitalflow_nutrition.lock_request(h,request_key);
    actor uuid := hospitalflow_nutrition.assigned_actor(r,'nutrition.delivery.issue');
    s hospitalflow_nutrition.selections := hospitalflow_nutrition.selection(r);
    p hospitalflow_nutrition.preparations := hospitalflow_nutrition.latest_preparation(r);
    a hospitalflow_nutrition.portion_reservations := hospitalflow_nutrition.active_reservation(r);
    loc hospitalflow_care.encounter_locations%ROWTYPE;
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'nutrition_issue',retry_key,jsonb_build_array(request_key,preparation_key,portions_value,room_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_nutrition.check_request(r,expected);
    PERFORM hospitalflow_nutrition.require_state(p.id=preparation_key AND a.id=p.reservation_id AND a.portions=portions_value,
        'Issue requires the exact preparation and its original held portions.');
    PERFORM hospitalflow_nutrition.check_dispatch(r,s,p);
    loc := hospitalflow_nutrition.destination(r,room_key);
    PERFORM hospitalflow_nutrition.check_eligible(r,s);
    INSERT INTO hospitalflow_nutrition.issues(hospital_id,request_id,preparation_id,encounter_id,care_location_id,room_id,issued_by_staff_id)
    VALUES(h,r.id,p.id,r.encounter_id,loc.id,loc.room_id,actor) RETURNING id INTO result;
    PERFORM hospitalflow_nutrition.end_reservation(a,'ISSUED');
    PERFORM hospitalflow_nutrition.touch(r);
    PERFORM hospitalflow_nutrition.event(h,r.id,result,'meal.issued');
    RETURN hospitalflow_workflow.retain_result(h,'nutrition_issue',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.record_delivery(h uuid,request_key uuid,issue_key uuid,room_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_nutrition.requests := hospitalflow_nutrition.lock_request(h,request_key);
    actor uuid := hospitalflow_nutrition.assigned_actor(r,'nutrition.delivery.record');
    s hospitalflow_nutrition.selections := hospitalflow_nutrition.selection(r);
    p hospitalflow_nutrition.preparations := hospitalflow_nutrition.latest_preparation(r);
    issued hospitalflow_nutrition.issues%ROWTYPE;
    loc hospitalflow_care.encounter_locations%ROWTYPE;
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'nutrition_delivery',retry_key,jsonb_build_array(request_key,issue_key,room_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_nutrition.check_request(r,expected);
    SELECT * INTO issued FROM hospitalflow_nutrition.issues x WHERE x.hospital_id=h AND x.request_id=r.id AND x.id=issue_key;
    PERFORM hospitalflow_nutrition.require_state(issued.preparation_id=p.id AND issued.room_id=room_key AND EXISTS (
        SELECT 1 FROM hospitalflow_nutrition.portion_reservations a WHERE a.hospital_id=h AND a.request_id=r.id
            AND a.id=p.reservation_id AND a.state='ISSUED'
    ),'Delivery requires the exact issued portions and intended room.');
    PERFORM hospitalflow_nutrition.check_dispatch(r,s,p);
    loc := hospitalflow_nutrition.destination(r,room_key);
    PERFORM hospitalflow_nutrition.require_state(loc.id=issued.care_location_id,'The destination changed after issue.');
    PERFORM hospitalflow_nutrition.check_eligible(r,s);
    INSERT INTO hospitalflow_nutrition.deliveries(hospital_id,request_id,issue_id,reported_by_staff_id)
    VALUES(h,r.id,issued.id,actor) RETURNING id INTO result;
    PERFORM hospitalflow_nutrition.touch(r);
    PERFORM hospitalflow_nutrition.event(h,r.id,result,'meal.delivery_reported');
    RETURN hospitalflow_workflow.retain_result(h,'nutrition_delivery',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.open_exception(r hospitalflow_nutrition.requests,reason_value hospitalflow_nutrition.exception_reason)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE t hospitalflow_workflow.tasks := hospitalflow_nutrition.task(r);
    member_key uuid := hospitalflow_workflow.member(r.hospital_id);
    issue_key uuid;
    escalation_key uuid;
    result uuid;
BEGIN
    SELECT x.id INTO issue_key FROM hospitalflow_nutrition.issues x WHERE x.hospital_id=r.hospital_id AND x.request_id=r.id;
    INSERT INTO hospitalflow_workflow.task_escalations(hospital_id,task_id,destination_department_id,opened_by_membership_id,reason)
    VALUES(r.hospital_id,t.id,r.department_id,member_key,'BLOCKED') RETURNING id INTO escalation_key;
    INSERT INTO hospitalflow_nutrition.delivery_exceptions(hospital_id,request_id,issue_id,task_id,escalation_id,reason,reported_by_membership_id)
    VALUES(r.hospital_id,r.id,issue_key,t.id,escalation_key,reason_value,member_key) RETURNING id INTO result;
    PERFORM hospitalflow_nutrition.event(r.hospital_id,r.id,result,'delivery.exception_reported',jsonb_build_object('reason',reason_value));
    RETURN result;
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.confirm_delivery(h uuid,request_key uuid,delivery_key uuid,accepted boolean,
    reported_portions_value integer,source_value hospitalflow_nutrition.actor_source,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_nutrition.requests := hospitalflow_nutrition.lock_request(h,request_key);
    actor uuid := hospitalflow_nutrition.actor_for(r,source_value,'nutrition.delivery.confirm',ARRAY['NURSE','HEAD_NURSE']);
    portion_count integer;
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'nutrition_receipt',retry_key,
        jsonb_build_array(request_key,delivery_key,accepted,reported_portions_value,source_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_nutrition.check_request(r,expected);
    SELECT p.portions INTO portion_count FROM hospitalflow_nutrition.deliveries d
    JOIN hospitalflow_nutrition.issues i ON i.hospital_id=d.hospital_id AND i.request_id=d.request_id AND i.id=d.issue_id
    JOIN hospitalflow_nutrition.preparations p ON p.hospital_id=i.hospital_id AND p.request_id=i.request_id AND p.id=i.preparation_id
    WHERE d.hospital_id=h AND d.request_id=r.id AND d.id=delivery_key;
    PERFORM hospitalflow_nutrition.require_state(portion_count IS NOT NULL AND reported_portions_value>=0
        AND (NOT accepted OR (reported_portions_value=portion_count AND hospitalflow_nutrition.no_exception(r))),
        'Confirm the exact delivered quantity or record a discrepancy with unresolved custody.');
    INSERT INTO hospitalflow_nutrition.receipts(delivery_id,hospital_id,request_id,accepted,reported_portions,source,
        received_by_membership_id,received_by_staff_id)
    VALUES(delivery_key,h,r.id,accepted,reported_portions_value,source_value,hospitalflow_workflow.member(h),actor);
    IF NOT accepted AND hospitalflow_nutrition.no_exception(r) THEN
        PERFORM hospitalflow_nutrition.open_exception(r,'RECEIPT_DISCREPANCY');
    END IF;
    PERFORM hospitalflow_nutrition.touch(r);
    PERFORM hospitalflow_nutrition.event(h,r.id,delivery_key,CASE WHEN accepted THEN 'meal.received' ELSE 'meal.receipt_disputed' END);
    RETURN hospitalflow_workflow.retain_result(h,'nutrition_receipt',retry_key,delivery_key);
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.report_exception(h uuid,request_key uuid,reason_value hospitalflow_nutrition.exception_reason,
    as_patient boolean,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_nutrition.requests := hospitalflow_nutrition.lock_request(h,request_key);
    result uuid;
BEGIN
    PERFORM hospitalflow_nutrition.authorize(as_patient IS NOT NULL);
    IF as_patient THEN
        PERFORM hospitalflow_nutrition.lock_self(h,r.patient_id,'nutrition.exception.report');
        PERFORM hospitalflow_nutrition.require_state(reason_value IN ('PATIENT_UNAVAILABLE','PATIENT_DECLINED','DESTINATION','INCORRECT_MEAL','DAMAGED'),
            'Select an authorized patient-reported condition.');
    ELSIF hospitalflow_nutrition.care_allowed(h,r.encounter_id,'nutrition.exception.report') THEN
        PERFORM hospitalflow_nutrition.care_actor(h,r.encounter_id,ARRAY['DOCTOR','NURSE','HEAD_NURSE'],'nutrition.exception.report');
    ELSE
        PERFORM hospitalflow_nutrition.assigned_actor(r,'nutrition.exception.report');
    END IF;
    result := hospitalflow_workflow.claim(h,'nutrition_exception',retry_key,jsonb_build_array(request_key,reason_value,as_patient,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_nutrition.check_request(r,expected);
    PERFORM hospitalflow_nutrition.require_state(hospitalflow_nutrition.no_exception(r),'Resolve the current delivery exception before adding another.');
    result := hospitalflow_nutrition.open_exception(r,reason_value);
    PERFORM hospitalflow_nutrition.touch(r);
    RETURN hospitalflow_workflow.retain_result(h,'nutrition_exception',retry_key,result);
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.retire_request(r hospitalflow_nutrition.requests,release_slot boolean)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE a hospitalflow_nutrition.portion_reservations := hospitalflow_nutrition.active_reservation(r);
    t hospitalflow_workflow.tasks := hospitalflow_nutrition.task(r);
BEGIN
    IF a.id IS NOT NULL THEN
        PERFORM hospitalflow_nutrition.lock_offers(r.hospital_id,ARRAY[a.offer_id]);
        IF release_slot THEN PERFORM hospitalflow_nutrition.end_reservation(a,'RELEASED');
        ELSE PERFORM hospitalflow_nutrition.end_reservation(a,'RETAINED'); END IF;
    END IF;
    UPDATE hospitalflow_nutrition.requests SET slot_released=release_slot,version=version+1 WHERE id=r.id;
    UPDATE hospitalflow_workflow.task_assignments SET status='REVOKED',ended_at=GREATEST(clock_timestamp(),created_at)
    WHERE hospital_id=r.hospital_id AND task_id=t.id AND ended_at IS NULL;
    UPDATE hospitalflow_workflow.task_verifications SET status='VOIDED',decided_by_membership_id=hospitalflow_workflow.member(r.hospital_id),
        decided_at=GREATEST(clock_timestamp(),created_at) WHERE hospital_id=r.hospital_id AND task_id=t.id AND status='PENDING';
    UPDATE hospitalflow_workflow.tasks SET status='CANCELLED',version=version+1 WHERE id=t.id;
    UPDATE hospitalflow_workflow.service_requests SET status='CANCELLED',version=version+1 WHERE id=r.id;
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.resolve_exception(h uuid,request_key uuid,exception_key uuid,
    outcome_value hospitalflow_nutrition.exception_outcome,reference_value text,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_nutrition.requests := hospitalflow_nutrition.lock_request(h,request_key);
    actor uuid := hospitalflow_cleaning.staff_actor(h,r.department_id,ARRAY['NUTRITION_STAFF'],'nutrition.exception.resolve');
    s hospitalflow_nutrition.selections := hospitalflow_nutrition.selection(r);
    p hospitalflow_nutrition.preparations := hospitalflow_nutrition.latest_preparation(r);
    exception_row hospitalflow_nutrition.delivery_exceptions%ROWTYPE;
    issued hospitalflow_nutrition.issues%ROWTYPE;
    result uuid;
BEGIN
    SELECT * INTO exception_row FROM hospitalflow_nutrition.delivery_exceptions x WHERE x.hospital_id=h
        AND x.request_id=r.id AND x.id=exception_key;
    PERFORM hospitalflow_nutrition.authorize(exception_row.id IS NOT NULL
        AND exception_row.reported_by_membership_id<>hospitalflow_workflow.member(h));
    result := hospitalflow_workflow.claim(h,'nutrition_exception_resolve',retry_key,
        jsonb_build_array(request_key,exception_key,outcome_value,reference_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_nutrition.check_request(r,expected);
    PERFORM hospitalflow_nutrition.require_state(outcome_value IS NOT NULL AND reference_value IS NOT NULL AND exception_row.resolved_at IS NULL,
        'The unresolved exception requires explicit attributable disposition evidence.');
    UPDATE hospitalflow_nutrition.delivery_exceptions SET outcome=outcome_value,resolution_reference=reference_value,
        resolved_by_staff_id=actor,resolved_at=GREATEST(clock_timestamp(),reported_at) WHERE id=exception_row.id;
    UPDATE hospitalflow_workflow.task_escalations SET resolved_at=GREATEST(clock_timestamp(),created_at),
        resolved_by_membership_id=hospitalflow_workflow.member(h)
    WHERE hospital_id=h AND task_id=exception_row.task_id AND id=exception_row.escalation_id AND resolved_at IS NULL;
    PERFORM hospitalflow_nutrition.require_state(FOUND,'The linked escalation requires a disposition.');
    IF outcome_value='CLOSE_UNFULFILLED' THEN
        PERFORM hospitalflow_nutrition.retire_request(r,p.id IS NULL);
    ELSE
        PERFORM hospitalflow_nutrition.require_state(exception_row.reason IN ('PATIENT_UNAVAILABLE','DESTINATION')
            AND NOT EXISTS (SELECT 1 FROM hospitalflow_nutrition.deliveries x WHERE x.hospital_id=h AND x.request_id=r.id),
            'Only a resolved availability or destination concern can resume work before delivery.');
        SELECT * INTO issued FROM hospitalflow_nutrition.issues x WHERE x.hospital_id=h AND x.request_id=r.id;
        IF issued.id IS NOT NULL THEN
            PERFORM hospitalflow_nutrition.check_dispatch(r,s,p);
            PERFORM hospitalflow_nutrition.require_state((hospitalflow_nutrition.destination(r,issued.room_id)).id=issued.care_location_id,
                'Resumption requires the original verified destination.');
        ELSE
            PERFORM hospitalflow_nutrition.lock_offers(h,ARRAY[s.offer_id]);
            PERFORM hospitalflow_nutrition.check_eligible(r,s);
        END IF;
        PERFORM hospitalflow_nutrition.touch(r);
    END IF;
    PERFORM hospitalflow_nutrition.event(h,r.id,exception_row.id,'delivery.exception_resolved',jsonb_build_object('outcome',outcome_value));
    RETURN hospitalflow_workflow.retain_result(h,'nutrition_exception_resolve',retry_key,exception_row.id);
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.cancel_request(h uuid,request_key uuid,source_value hospitalflow_nutrition.actor_source,
    expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_nutrition.requests := hospitalflow_nutrition.lock_request(h,request_key);
    result uuid;
BEGIN
    PERFORM hospitalflow_nutrition.actor_for(r,source_value,'nutrition.request.cancel',ARRAY['DOCTOR','NURSE','HEAD_NURSE']);
    result := hospitalflow_workflow.claim(h,'nutrition_cancel',retry_key,jsonb_build_array(request_key,source_value,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_nutrition.check_request(r,expected);
    IF (hospitalflow_nutrition.latest_preparation(r)).id IS NULL AND hospitalflow_nutrition.no_exception(r) THEN
        PERFORM hospitalflow_nutrition.retire_request(r,true);
        PERFORM hospitalflow_nutrition.event(h,r.id,r.id,'request.cancelled');
    ELSE
        IF hospitalflow_nutrition.no_exception(r) THEN PERFORM hospitalflow_nutrition.open_exception(r,'CANCELLATION_REQUESTED'); END IF;
        PERFORM hospitalflow_nutrition.touch(r);
        PERFORM hospitalflow_nutrition.event(h,r.id,r.id,'request.cancel_pending');
    END IF;
    RETURN hospitalflow_workflow.retain_result(h,'nutrition_cancel',retry_key,r.id);
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.complete_request(h uuid,request_key uuid,expected integer,retry_key uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_nutrition.requests := hospitalflow_nutrition.lock_request(h,request_key);
    actor uuid := hospitalflow_cleaning.staff_actor(h,r.department_id,ARRAY['NUTRITION_STAFF'],'nutrition.request.complete');
    t hospitalflow_workflow.tasks := hospitalflow_nutrition.task(r);
    result uuid;
BEGIN
    result := hospitalflow_workflow.claim(h,'nutrition_complete',retry_key,jsonb_build_array(request_key,expected));
    IF result IS NOT NULL THEN RETURN result; END IF;
    PERFORM hospitalflow_nutrition.check_request(r,expected);
    PERFORM hospitalflow_nutrition.require_state(t.status='VERIFIED' AND hospitalflow_nutrition.no_exception(r)
        AND EXISTS (SELECT 1 FROM hospitalflow_nutrition.receipts c WHERE c.hospital_id=h AND c.request_id=r.id AND c.accepted),
        'Completion requires reported delivery, accepted receipt and resolved exceptions.');
    UPDATE hospitalflow_workflow.task_assignments SET status='FINISHED',ended_at=GREATEST(clock_timestamp(),created_at)
    WHERE hospital_id=h AND task_id=t.id AND status='ACCEPTED' AND ended_at IS NULL;
    PERFORM hospitalflow_nutrition.require_state(FOUND,'Completion requires accountable assignment history.');
    UPDATE hospitalflow_workflow.tasks SET status='COMPLETED',version=version+1 WHERE id=t.id;
    UPDATE hospitalflow_workflow.service_requests SET status='COMPLETED',version=version+1 WHERE id=r.id;
    PERFORM hospitalflow_nutrition.touch(r);
    PERFORM hospitalflow_nutrition.event(h,r.id,r.id,'request.completed');
    RETURN hospitalflow_workflow.retain_result(h,'nutrition_complete',retry_key,r.id);
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.read_catalog(h uuid,dept uuid,date_value date,max_rows integer)
RETURNS TABLE(offer_id uuid,service_id uuid,meal_revision_id uuid,meal_code text,display_name text,period_code text,
    opens_at text,closes_at text,declared_capacity integer,available_portions integer,offer_version integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_nutrition.authorize(hospitalflow_iam.has_hospital_permission(h,'nutrition.catalog.read')
        AND hospitalflow_appointments.active_department(h,dept) AND (
            hospitalflow_nutrition.worker_permission(h,hospitalflow_care.current_staff(h),dept,'nutrition.catalog.read')
            OR hospitalflow_appointments.can_discover(h,dept,'nutrition.catalog.read')
            OR hospitalflow_coordination.has_staff_permission(h,hospitalflow_care.current_staff(h),'HOSPITAL_ADMIN','nutrition.catalog.read')
            OR EXISTS (SELECT 1 FROM unnest(ARRAY['DOCTOR','NURSE','HEAD_NURSE','DEPARTMENT_ADMIN']) a(role_code)
                WHERE hospitalflow_coordination.has_staff_permission(h,hospitalflow_care.current_staff(h),a.role_code,'nutrition.catalog.read'))
        ));
    PERFORM hospitalflow_nutrition.require_state(date_value IS NOT NULL AND isfinite(date_value) AND max_rows BETWEEN 1 AND 100,'Invalid catalog page.');
    RETURN QUERY SELECT x.id,s.id,v.meal_revision_id,m.code::text,r.display_name::text,s.period_code::text,
        hospitalflow_appointments.utc_text(s.starts_at),hospitalflow_appointments.utc_text(s.ends_at),x.capacity,x.capacity-x.committed,x.version
    FROM hospitalflow_nutrition.service_periods s
    JOIN hospitalflow_nutrition.menu_offers x ON x.hospital_id=s.hospital_id AND x.service_id=s.id
    JOIN hospitalflow_nutrition.menu_revisions v ON v.hospital_id=x.hospital_id AND v.offer_id=x.id AND v.revision=x.version AND v.active
    JOIN hospitalflow_nutrition.meals m ON m.hospital_id=x.hospital_id AND m.id=x.meal_id AND m.active
    JOIN hospitalflow_nutrition.meal_revisions r ON r.hospital_id=v.hospital_id AND r.id=v.meal_revision_id
    WHERE s.hospital_id=h AND s.department_id=dept AND s.active AND s.service_date=date_value AND s.ends_at>clock_timestamp()
        AND NOT EXISTS (SELECT 1 FROM hospitalflow_nutrition.meal_revisions n WHERE n.hospital_id=h AND n.meal_id=m.id AND n.revision>r.revision)
    ORDER BY s.starts_at,m.code,x.id LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.evaluate_offer(h uuid,patient_key uuid,encounter_key uuid,offer_key uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_nutrition.authorize(EXISTS (SELECT 1 FROM hospitalflow_care.encounters e WHERE e.hospital_id=h AND e.patient_id=patient_key
        AND e.id=encounter_key) AND (hospitalflow_nutrition.self_allowed(h,patient_key,'nutrition.request.read')
            OR hospitalflow_nutrition.care_allowed(h,encounter_key,'nutrition.request.read')));
    RETURN hospitalflow_nutrition.eligibility(h,patient_key,encounter_key,offer_key,NULL,NULL)::text;
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.read_meal(h uuid,meal_revision_key uuid)
RETURNS TABLE(meal_revision_id uuid,meal_id uuid,revision integer,display_name text,category_code text,texture_code text,
    composition_complete boolean,declarations_complete boolean,ingredients jsonb,allergens jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_nutrition.authorize(hospitalflow_iam.has_hospital_permission(h,'nutrition.catalog.read')
        AND (NOT hospitalflow_workflow.member_has_role(hospitalflow_workflow.member(h),ARRAY['PATIENT'])
            OR EXISTS (SELECT 1 FROM hospitalflow_care.patient_account_links a JOIN hospitalflow_iam.application_profiles f ON f.id=a.profile_id
                WHERE a.hospital_id=h AND f.auth_user_id=hospitalflow_iam.auth_subject()
                    AND hospitalflow_nutrition.self_allowed(h,a.patient_id,'nutrition.catalog.read'))));
    RETURN QUERY SELECT v.id,v.meal_id,v.revision,v.display_name::text,v.category_code::text,v.texture_code::text,
        v.composition_complete,v.declarations_complete,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('id',i.id,'ingredientId',i.ingredient_id,'label',i.label,
            'declarationsComplete',i.declarations_complete,'allergens',COALESCE((SELECT jsonb_agg(jsonb_build_object(
                'allergenId',a.allergen_id,'declaration',a.declaration) ORDER BY a.allergen_id)
                FROM hospitalflow_nutrition.ingredient_allergens a WHERE a.hospital_id=h AND a.ingredient_revision_id=i.id),'[]'::jsonb))
                ORDER BY i.id)
            FROM hospitalflow_nutrition.meal_ingredients m JOIN hospitalflow_nutrition.ingredient_revisions i
                ON i.hospital_id=m.hospital_id AND i.id=m.ingredient_revision_id
            WHERE m.hospital_id=h AND m.meal_revision_id=v.id),'[]'::jsonb),
        COALESCE((SELECT jsonb_agg(jsonb_build_object('allergenId',a.allergen_id,'declaration',a.declaration) ORDER BY a.allergen_id)
            FROM hospitalflow_nutrition.meal_allergens a WHERE a.hospital_id=h AND a.meal_revision_id=v.id),'[]'::jsonb)
    FROM hospitalflow_nutrition.meal_revisions v WHERE v.hospital_id=h AND v.id=meal_revision_key;
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.read_diets(h uuid,patient_key uuid,encounter_key uuid,max_rows integer)
RETURNS TABLE(authorization_id uuid,diet_id uuid,revision integer,valid_from text,valid_until text,superseded_at text,prior_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_nutrition.authorize(EXISTS (SELECT 1 FROM hospitalflow_care.encounters e WHERE e.hospital_id=h AND e.patient_id=patient_key
        AND e.id=encounter_key) AND (hospitalflow_nutrition.self_allowed(h,patient_key,'nutrition.context.read')
            OR hospitalflow_nutrition.care_allowed(h,encounter_key,'nutrition.context.read')));
    PERFORM hospitalflow_nutrition.require_state(max_rows BETWEEN 1 AND 100,'Invalid diet history page.');
    RETURN QUERY SELECT d.id,d.diet_id,d.revision,hospitalflow_appointments.utc_text(d.effective_from),
        hospitalflow_appointments.utc_text(d.effective_until),hospitalflow_appointments.utc_text(d.superseded_at),d.supersedes_id
    FROM hospitalflow_nutrition.dietary_authorizations d WHERE d.hospital_id=h AND d.patient_id=patient_key AND d.encounter_id=encounter_key
    ORDER BY d.revision DESC LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.read_sensitivities(h uuid,patient_key uuid,encounter_key uuid,max_rows integer)
RETURNS TABLE(sensitivity_id uuid,evidence_id uuid,allergen_id uuid,kind text,evidence_status text,current_status text,
    source text,revision integer,prior_id uuid,recorded_at text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_nutrition.authorize(EXISTS (SELECT 1 FROM hospitalflow_care.encounters e WHERE e.hospital_id=h AND e.patient_id=patient_key
        AND e.id=encounter_key) AND (hospitalflow_nutrition.self_allowed(h,patient_key,'nutrition.context.read')
            OR hospitalflow_nutrition.care_allowed(h,encounter_key,'nutrition.context.read')));
    PERFORM hospitalflow_nutrition.require_state(max_rows BETWEEN 1 AND 100,'Invalid sensitivity history page.');
    RETURN QUERY SELECT s.id,v.id,s.allergen_id,s.kind::text,v.status::text,hospitalflow_nutrition.sensitivity_state(h,s.id)::text,
        v.source::text,v.revision,v.prior_id,hospitalflow_appointments.utc_text(v.recorded_at)
    FROM hospitalflow_nutrition.food_sensitivities s JOIN hospitalflow_nutrition.sensitivity_evidence v
        ON v.hospital_id=s.hospital_id AND v.patient_id=s.patient_id AND v.sensitivity_id=s.id
    WHERE s.hospital_id=h AND s.patient_id=patient_key ORDER BY v.recorded_at DESC,v.revision DESC,v.id LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.read_restrictions(h uuid,patient_key uuid,encounter_key uuid,max_rows integer)
RETURNS TABLE(restriction_id uuid,kind text,ingredient_id uuid,allergen_id uuid,policy_code text,valid_from text,valid_until text,
    revoked_at text,prior_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_nutrition.authorize(EXISTS (SELECT 1 FROM hospitalflow_care.encounters e WHERE e.hospital_id=h AND e.patient_id=patient_key
        AND e.id=encounter_key) AND (hospitalflow_nutrition.self_allowed(h,patient_key,'nutrition.context.read')
            OR hospitalflow_nutrition.care_allowed(h,encounter_key,'nutrition.context.read')));
    PERFORM hospitalflow_nutrition.require_state(max_rows BETWEEN 1 AND 100,'Invalid restriction history page.');
    RETURN QUERY SELECT r.id,r.kind::text,r.ingredient_id,r.allergen_id,r.policy_code::text,hospitalflow_appointments.utc_text(r.effective_from),
       hospitalflow_appointments.utc_text(r.effective_until),hospitalflow_appointments.utc_text(r.revoked_at),r.replaces_id
    FROM hospitalflow_nutrition.dietary_restrictions r WHERE r.hospital_id=h AND r.patient_id=patient_key AND r.encounter_id=encounter_key
    ORDER BY r.recorded_at DESC,r.id LIMIT max_rows;
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.read_request(h uuid,request_key uuid)
RETURNS TABLE(request_id uuid,request_status text,task_status text,version integer,selection_id uuid,selection_revision integer,
    meal_revision_id uuid,display_name text,portions integer,eligibility text,review_approved boolean,reservation_id uuid,portion_status text,
    preparation_id uuid,preparation_approved boolean,verification_current boolean,issue_id uuid,delivery_id uuid,receipt_accepted boolean,
    room_id uuid,open_exception_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_nutrition.requests := hospitalflow_nutrition.get_request(h,request_key);
    s hospitalflow_nutrition.selections := hospitalflow_nutrition.selection(r);
    p hospitalflow_nutrition.preparations := hospitalflow_nutrition.latest_preparation(r);
    allowed_room boolean;
    current_status hospitalflow_nutrition.eligibility_status := hospitalflow_nutrition.selection_status(r,s);
BEGIN
    allowed_room := hospitalflow_nutrition.self_allowed(h,r.patient_id,'nutrition.request.read')
        OR hospitalflow_nutrition.care_allowed(h,r.encounter_id,'nutrition.request.read')
        OR EXISTS (SELECT 1 FROM hospitalflow_workflow.task_assignments a WHERE a.hospital_id=h
            AND a.task_id=(hospitalflow_nutrition.task(r)).id AND a.staff_id=hospitalflow_care.current_staff(h)
            AND a.status IN ('ACCEPTED','FINISHED'));
    RETURN QUERY SELECT r.id,w.status::text,(hospitalflow_nutrition.task(r)).status::text,r.version,s.id,s.revision,
        m.id,m.display_name::text,s.portions,current_status::text,v.approved,a.id,a.state::text,p.id,f.approved,
        COALESCE(f.approved AND p.context_version=hospitalflow_nutrition.context_version(h,r.patient_id)
            AND current_status='NO_KNOWN_CONFLICT',false),
        i.id,d.id,c.accepted,CASE WHEN allowed_room THEN i.room_id ELSE NULL END,x.id
    FROM hospitalflow_workflow.service_requests w
    JOIN hospitalflow_nutrition.menu_revisions u ON u.hospital_id=h AND u.offer_id=s.offer_id AND u.id=s.menu_revision_id
    JOIN hospitalflow_nutrition.meal_revisions m ON m.hospital_id=h AND m.id=u.meal_revision_id
    LEFT JOIN hospitalflow_nutrition.request_reviews v ON v.hospital_id=h AND v.selection_id=s.id
    LEFT JOIN LATERAL (SELECT z.id,z.state FROM hospitalflow_nutrition.portion_reservations z WHERE z.hospital_id=h AND z.selection_id=s.id
        ORDER BY (z.state='HELD') DESC,z.reserved_at DESC,z.id LIMIT 1) a ON true
    LEFT JOIN hospitalflow_nutrition.preparation_verifications f ON f.hospital_id=h AND f.preparation_id=p.id
    LEFT JOIN hospitalflow_nutrition.issues i ON i.hospital_id=h AND i.request_id=r.id
    LEFT JOIN hospitalflow_nutrition.deliveries d ON d.hospital_id=h AND d.issue_id=i.id
    LEFT JOIN hospitalflow_nutrition.receipts c ON c.hospital_id=h AND c.delivery_id=d.id
    LEFT JOIN hospitalflow_nutrition.delivery_exceptions x ON x.hospital_id=h AND x.request_id=r.id AND x.resolved_at IS NULL
    WHERE w.hospital_id=h AND w.id=r.id;
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.read_history(h uuid,request_key uuid,max_rows integer,page_offset integer)
RETURNS TABLE(event_type text,resource_id uuid,recorded_at text,facts jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r hospitalflow_nutrition.requests := hospitalflow_nutrition.get_request(h,request_key,'nutrition.history.read');
BEGIN
    PERFORM hospitalflow_nutrition.require_state(max_rows BETWEEN 1 AND 100 AND page_offset>=0,'Invalid request history page.');
    RETURN QUERY SELECT e.event_type::text,e.resource_id,hospitalflow_appointments.utc_text(e.created_at),e.details
    FROM hospitalflow_workflow.workflow_events e WHERE e.hospital_id=h AND e.request_id=r.id AND e.event_type LIKE 'nutrition.%'
    ORDER BY e.created_at DESC,e.id DESC LIMIT max_rows OFFSET page_offset;
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.read_capacity(h uuid,offer_key uuid)
RETURNS TABLE(offer_id uuid,capacity integer,committed integer,historical_commitments bigint,consistent boolean,version integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE offer hospitalflow_nutrition.menu_offers := hospitalflow_nutrition.get_offer(h,offer_key);
    dept uuid;
    calculated bigint;
BEGIN
    SELECT s.department_id INTO STRICT dept FROM hospitalflow_nutrition.service_periods s WHERE s.hospital_id=h AND s.id=offer.service_id;
    PERFORM hospitalflow_nutrition.authorize(
        hospitalflow_nutrition.worker_permission(h,hospitalflow_care.current_staff(h),dept,'nutrition.capacity.read')
        OR hospitalflow_coordination.has_staff_permission(h,hospitalflow_care.current_staff(h),'HOSPITAL_ADMIN','nutrition.capacity.read')
        OR (hospitalflow_coordination.has_staff_permission(h,hospitalflow_care.current_staff(h),'DEPARTMENT_ADMIN','nutrition.capacity.read')
            AND hospitalflow_appointments.in_department(h,hospitalflow_care.current_staff(h),dept)));
    SELECT COALESCE(sum(a.portions),0) INTO calculated FROM hospitalflow_nutrition.portion_reservations a
        WHERE a.hospital_id=h AND a.offer_id=offer.id AND a.state<>'RELEASED';
    RETURN QUERY SELECT offer.id,offer.capacity,offer.committed,calculated,calculated=offer.committed,offer.version;
END;
$$;

CREATE FUNCTION hospitalflow_nutrition.seal_definition()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE recorded_transaction text;
BEGIN
    IF TG_TABLE_NAME='ingredient_allergens' THEN
        SELECT i.recorded_xid INTO recorded_transaction FROM hospitalflow_nutrition.ingredient_revisions i
        WHERE i.hospital_id=NEW.hospital_id AND i.id=NEW.ingredient_revision_id;
    ELSE
        SELECT m.recorded_xid INTO recorded_transaction FROM hospitalflow_nutrition.meal_revisions m
        WHERE m.hospital_id=NEW.hospital_id AND m.id=NEW.meal_revision_id;
    END IF;
    PERFORM hospitalflow_nutrition.require_state(recorded_transaction=pg_current_xact_id()::text,
        'Only the original publication transaction can attach declarations or composition.');
    RETURN NEW;
END;
$$;
CREATE TRIGGER nutrition_seal_ingredient BEFORE INSERT ON hospitalflow_nutrition.ingredient_allergens
FOR EACH ROW EXECUTE FUNCTION hospitalflow_nutrition.seal_definition();
CREATE TRIGGER nutrition_seal_meal_ingredients BEFORE INSERT ON hospitalflow_nutrition.meal_ingredients
FOR EACH ROW EXECUTE FUNCTION hospitalflow_nutrition.seal_definition();
CREATE TRIGGER nutrition_seal_meal_allergens BEFORE INSERT ON hospitalflow_nutrition.meal_allergens
FOR EACH ROW EXECUTE FUNCTION hospitalflow_nutrition.seal_definition();
CREATE TRIGGER nutrition_seal_meal_diets BEFORE INSERT ON hospitalflow_nutrition.meal_diets
FOR EACH ROW EXECUTE FUNCTION hospitalflow_nutrition.seal_definition();

CREATE FUNCTION hospitalflow_nutrition.project_portions()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF TG_OP='INSERT' THEN
        PERFORM hospitalflow_nutrition.require_state(NEW.state='HELD' AND EXISTS (
            SELECT 1 FROM hospitalflow_nutrition.request_reviews v WHERE v.hospital_id=NEW.hospital_id
                AND v.request_id=NEW.request_id AND v.selection_id=NEW.selection_id AND v.approved
        ),'An approved selection is required for a held allocation.');
        UPDATE hospitalflow_nutrition.menu_offers o SET committed=o.committed+NEW.portions
        WHERE o.hospital_id=NEW.hospital_id AND o.id=NEW.offer_id AND NEW.portions<=o.capacity-o.committed;
        PERFORM hospitalflow_nutrition.require_state(FOUND,'Declaring more commitments than capacity is forbidden.');
    ELSIF NEW.state='RELEASED' THEN
        UPDATE hospitalflow_nutrition.menu_offers o SET committed=o.committed-OLD.portions
        WHERE o.hospital_id=OLD.hospital_id AND o.id=OLD.offer_id AND o.committed>=OLD.portions;
        PERFORM hospitalflow_nutrition.require_state(FOUND,'The original commitment could not be released.');
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER nutrition_portions_projection AFTER INSERT OR UPDATE OF state ON hospitalflow_nutrition.portion_reservations
FOR EACH ROW EXECUTE FUNCTION hospitalflow_nutrition.project_portions();

CREATE FUNCTION hospitalflow_nutrition.check_offer_projection()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_nutrition.require_state(EXISTS (
        SELECT 1 FROM hospitalflow_nutrition.menu_offers o
        JOIN hospitalflow_nutrition.menu_revisions v ON v.hospital_id=o.hospital_id AND v.offer_id=o.id
            AND v.revision=o.version AND v.declared_capacity=o.capacity
        WHERE o.hospital_id=NEW.hospital_id AND o.id=NEW.id AND o.committed=(
            SELECT COALESCE(sum(a.portions),0) FROM hospitalflow_nutrition.portion_reservations a
            WHERE a.hospital_id=o.hospital_id AND a.offer_id=o.id AND a.state<>'RELEASED'
        )
    ),'Capacity must match the published schedule and its exact commitments.');
    RETURN NEW;
END;
$$;
CREATE CONSTRAINT TRIGGER nutrition_offer_projection_check AFTER INSERT OR UPDATE ON hospitalflow_nutrition.menu_offers
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION hospitalflow_nutrition.check_offer_projection();

CREATE FUNCTION hospitalflow_nutrition.check_meal_verification()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_nutrition.require_state(EXISTS (
        SELECT 1 FROM hospitalflow_nutrition.preparations p JOIN hospitalflow_workflow.task_verifications v ON v.hospital_id=p.hospital_id
            AND v.task_id=p.task_id AND v.id=p.workflow_verification_id
        WHERE p.hospital_id=NEW.hospital_id AND p.request_id=NEW.request_id AND p.id=NEW.preparation_id
            AND v.submitted_by_staff_id=p.prepared_by_staff_id AND p.prepared_by_staff_id<>NEW.verified_by_staff_id
            AND v.status=CASE WHEN NEW.approved THEN 'APPROVED'::hospitalflow_workflow.verification_status ELSE 'REJECTED' END
    ),'The independent decision must match the exact native verification.');
    RETURN NEW;
END;
$$;
CREATE TRIGGER nutrition_exact_verification BEFORE INSERT ON hospitalflow_nutrition.preparation_verifications
FOR EACH ROW EXECUTE FUNCTION hospitalflow_nutrition.check_meal_verification();

CREATE FUNCTION hospitalflow_nutrition.check_receipt()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM hospitalflow_nutrition.require_state(NOT NEW.accepted OR EXISTS (
        SELECT 1 FROM hospitalflow_nutrition.deliveries d
        JOIN hospitalflow_nutrition.issues i ON i.hospital_id=d.hospital_id AND i.request_id=d.request_id AND i.id=d.issue_id
        JOIN hospitalflow_nutrition.preparations p ON p.hospital_id=i.hospital_id AND p.request_id=i.request_id AND p.id=i.preparation_id
        WHERE d.hospital_id=NEW.hospital_id AND d.request_id=NEW.request_id AND d.id=NEW.delivery_id AND p.portions=NEW.reported_portions
    ),'Accepted receipt must match issued portions.');
    RETURN NEW;
END;
$$;
CREATE TRIGGER nutrition_exact_receipt BEFORE INSERT ON hospitalflow_nutrition.receipts
FOR EACH ROW EXECUTE FUNCTION hospitalflow_nutrition.check_receipt();

CREATE FUNCTION hospitalflow_nutrition.guard_task()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT hospitalflow_nutrition.managed_request(NEW.hospital_id,NEW.request_id) THEN RETURN NEW; END IF;
    PERFORM hospitalflow_nutrition.require_state(NEW.code='NUTRITION_MEAL' AND NEW.required AND NEW.requires_verification
        AND EXISTS (SELECT 1 FROM hospitalflow_nutrition.requests r WHERE r.hospital_id=NEW.hospital_id
            AND r.id=NEW.request_id AND r.department_id=NEW.department_id),'Invalid nutrition workflow task.');
    IF NEW.status='CANCELLED' THEN
        PERFORM hospitalflow_nutrition.require_state(EXISTS (SELECT 1 FROM hospitalflow_nutrition.requests r
            WHERE r.hospital_id=NEW.hospital_id AND r.id=NEW.request_id AND (r.slot_released OR EXISTS (
                SELECT 1 FROM hospitalflow_nutrition.delivery_exceptions x WHERE x.hospital_id=r.hospital_id AND x.request_id=r.id
                    AND x.outcome='CLOSE_UNFULFILLED' AND x.resolved_at IS NOT NULL
            ))),'Cancellation must establish an explicit accountable outcome.');
    ELSIF NEW.status='COMPLETED' THEN
        PERFORM hospitalflow_nutrition.require_state(EXISTS (
            SELECT 1 FROM hospitalflow_nutrition.receipts x WHERE x.hospital_id=NEW.hospital_id AND x.request_id=NEW.request_id AND x.accepted
        ),'The completed task requires accepted delivery evidence.');
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER nutrition_task_guard BEFORE INSERT OR UPDATE ON hospitalflow_workflow.tasks
FOR EACH ROW EXECUTE FUNCTION hospitalflow_nutrition.guard_task();

CREATE FUNCTION hospitalflow_nutrition.protect_rows()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE allowed_columns text[];
BEGIN
    IF TG_OP<>'UPDATE' THEN RAISE EXCEPTION 'Nutrition history is retained.' USING ERRCODE='23514'; END IF;
    CASE TG_TABLE_NAME
        WHEN 'patient_contexts','ingredients' THEN
            allowed_columns := ARRAY['version'];
            PERFORM hospitalflow_nutrition.require_state(NEW.version=OLD.version+1,'The version must advance.');
        WHEN 'meals','service_periods' THEN
            allowed_columns := ARRAY['active','version'];
            PERFORM hospitalflow_nutrition.require_state(NEW.version=OLD.version+1,'The version must advance.');
        WHEN 'dietary_authorizations' THEN
            allowed_columns := ARRAY['superseded_at'];
            PERFORM hospitalflow_nutrition.require_state(OLD.superseded_at IS NULL AND NEW.superseded_at IS NOT NULL,'Supersession is final.');
        WHEN 'dietary_restrictions' THEN
            allowed_columns := ARRAY['revoked_at','revoked_by_staff_id','revocation_reference'];
            PERFORM hospitalflow_nutrition.require_state(OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL,'Revocation is final.');
        WHEN 'menu_offers' THEN
            IF NEW.committed IS DISTINCT FROM OLD.committed THEN
                allowed_columns := ARRAY['committed'];
                PERFORM hospitalflow_nutrition.require_state(pg_trigger_depth()>1,'Only the portion projection updates committed portions.');
            ELSE
                allowed_columns := ARRAY['version','capacity'];
                PERFORM hospitalflow_nutrition.require_state(NEW.version=OLD.version+1,'The menu definition version must advance.');
            END IF;
        WHEN 'requests' THEN
            allowed_columns := ARRAY['version','slot_released'];
            PERFORM hospitalflow_nutrition.require_state(NEW.version=OLD.version+1 AND NOT OLD.slot_released
                AND (NOT NEW.slot_released OR NOT EXISTS (SELECT 1 FROM hospitalflow_nutrition.preparations p
                    WHERE p.hospital_id=OLD.hospital_id AND p.request_id=OLD.id)),
                'Prepared meal commitments retain their slot.');
        WHEN 'portion_reservations' THEN
            allowed_columns := ARRAY['state','ended_at','ended_by_membership_id'];
            PERFORM hospitalflow_nutrition.require_state(OLD.state='HELD' AND (
                (NEW.state='RELEASED' AND NOT EXISTS (SELECT 1 FROM hospitalflow_nutrition.preparations p
                    WHERE p.hospital_id=OLD.hospital_id AND p.reservation_id=OLD.id))
                OR (NEW.state='ISSUED' AND EXISTS (
                    SELECT 1 FROM hospitalflow_nutrition.issues i JOIN hospitalflow_nutrition.preparations p
                        ON p.hospital_id=i.hospital_id AND p.request_id=i.request_id AND p.id=i.preparation_id
                    WHERE i.hospital_id=OLD.hospital_id AND i.request_id=OLD.request_id AND p.reservation_id=OLD.id
                ))
                OR (NEW.state='RETAINED' AND EXISTS (SELECT 1 FROM hospitalflow_nutrition.delivery_exceptions x
                    WHERE x.hospital_id=OLD.hospital_id AND x.request_id=OLD.request_id AND x.outcome='CLOSE_UNFULFILLED'))
            ),'A commitment can only be resolved with its exact lifecycle evidence.');
        WHEN 'delivery_exceptions' THEN
            allowed_columns := ARRAY['outcome','resolution_reference','resolved_by_staff_id','resolved_at'];
            PERFORM hospitalflow_nutrition.require_state(OLD.resolved_at IS NULL AND NEW.resolved_at IS NOT NULL,'Exception resolution is final.');
        ELSE
            RAISE EXCEPTION 'Nutrition evidence is immutable.' USING ERRCODE='23514';
    END CASE;
    PERFORM hospitalflow_nutrition.require_state((to_jsonb(NEW)-allowed_columns)=(to_jsonb(OLD)-allowed_columns),
        'Nutrition ownership and prior evidence are immutable.');
    RETURN NEW;
END;
$$;

DO $$
DECLARE relation regclass;
BEGIN
    FOR relation IN SELECT c.oid::regclass FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='hospitalflow_nutrition' AND c.relkind='r'
    LOOP
        EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',relation);
        EXECUTE format('CREATE POLICY nutrition_runtime_deny ON %s AS RESTRICTIVE TO hospitalflow_runtime USING (false) WITH CHECK (false)',relation);
        EXECUTE format('CREATE TRIGGER nutrition_no_truncate BEFORE TRUNCATE ON %s FOR EACH STATEMENT EXECUTE FUNCTION hospitalflow_nutrition.protect_rows()',relation);
        EXECUTE format('CREATE TRIGGER nutrition_protect BEFORE UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION hospitalflow_nutrition.protect_rows()',relation);
    END LOOP;
END;
$$;

REVOKE ALL ON SCHEMA hospitalflow_nutrition FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;
REVOKE ALL ON ALL TABLES IN SCHEMA hospitalflow_nutrition FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hospitalflow_nutrition FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;
REVOKE ALL ON TYPE
    hospitalflow_nutrition.declaration_status,
    hospitalflow_nutrition.restriction_kind,
    hospitalflow_nutrition.sensitivity_kind,
    hospitalflow_nutrition.sensitivity_status,
    hospitalflow_nutrition.actor_source,
    hospitalflow_nutrition.preference_kind,
    hospitalflow_nutrition.eligibility_status,
    hospitalflow_nutrition.portion_state,
    hospitalflow_nutrition.exception_reason,
    hospitalflow_nutrition.exception_outcome
FROM PUBLIC,hospitalflow_runtime,hospitalflow_identity_sync,anon,authenticated;

GRANT USAGE ON SCHEMA hospitalflow_nutrition TO hospitalflow_runtime;
GRANT USAGE ON TYPE
    hospitalflow_nutrition.restriction_kind,
    hospitalflow_nutrition.sensitivity_kind,
    hospitalflow_nutrition.sensitivity_status,
    hospitalflow_nutrition.actor_source,
    hospitalflow_nutrition.preference_kind,
    hospitalflow_nutrition.eligibility_status,
    hospitalflow_nutrition.exception_reason,
    hospitalflow_nutrition.exception_outcome
TO hospitalflow_runtime;

GRANT EXECUTE ON FUNCTION
    hospitalflow_nutrition.configure_policy(uuid,uuid,uuid),
    hospitalflow_nutrition.configure_allergen(uuid,text,text,text,uuid),
    hospitalflow_nutrition.configure_ingredient(uuid,text,uuid),
    hospitalflow_nutrition.publish_ingredient(uuid,uuid,text,boolean,text,jsonb,integer,uuid),
    hospitalflow_nutrition.configure_diet(uuid,text,text,text,uuid),
    hospitalflow_nutrition.configure_meal(uuid,text,boolean,integer,uuid),
    hospitalflow_nutrition.publish_meal(uuid,uuid,text,text,text,boolean,boolean,text,uuid[],uuid[],jsonb,integer,uuid),
    hospitalflow_nutrition.configure_period(uuid,uuid,date,text,text,text,boolean,integer,uuid),
    hospitalflow_nutrition.configure_offer(uuid,uuid,uuid,integer,boolean,integer,uuid),
    hospitalflow_nutrition.authorize_diet(uuid,uuid,uuid,uuid,text,text,integer,uuid),
    hospitalflow_nutrition.record_restriction(uuid,uuid,uuid,hospitalflow_nutrition.restriction_kind,uuid,uuid,text,text,text,uuid,text,integer,uuid),
    hospitalflow_nutrition.revoke_restriction(uuid,uuid,uuid,uuid,text,integer,uuid),
    hospitalflow_nutrition.report_sensitivity(uuid,uuid,uuid,uuid,hospitalflow_nutrition.sensitivity_kind,hospitalflow_nutrition.actor_source,text,uuid),
    hospitalflow_nutrition.decide_sensitivity(uuid,uuid,uuid,uuid,hospitalflow_nutrition.sensitivity_status,text,integer,uuid),
    hospitalflow_nutrition.record_preference(uuid,uuid,uuid,uuid,hospitalflow_nutrition.preference_kind,uuid),
    hospitalflow_nutrition.create_request(uuid,uuid,uuid,uuid,integer,uuid,hospitalflow_nutrition.actor_source,uuid),
    hospitalflow_nutrition.review_request(uuid,uuid,boolean,hospitalflow_nutrition.eligibility_status,integer,uuid),
    hospitalflow_nutrition.modify_request(uuid,uuid,uuid,integer,uuid,hospitalflow_nutrition.actor_source,integer,uuid),
    hospitalflow_nutrition.assign_task(uuid,uuid,uuid,boolean,integer,uuid),
    hospitalflow_nutrition.respond_assignment(uuid,uuid,uuid,boolean,integer,uuid),
    hospitalflow_nutrition.reserve_portions(uuid,uuid,integer,uuid),
    hospitalflow_nutrition.release_portions(uuid,uuid,integer,uuid),
    hospitalflow_nutrition.prepare_meal(uuid,uuid,uuid,integer,integer,uuid),
    hospitalflow_nutrition.verify_preparation(uuid,uuid,uuid,boolean,hospitalflow_nutrition.exception_reason,integer,uuid),
    hospitalflow_nutrition.issue_meal(uuid,uuid,uuid,integer,uuid,integer,uuid),
    hospitalflow_nutrition.record_delivery(uuid,uuid,uuid,uuid,integer,uuid),
    hospitalflow_nutrition.confirm_delivery(uuid,uuid,uuid,boolean,integer,hospitalflow_nutrition.actor_source,integer,uuid),
    hospitalflow_nutrition.report_exception(uuid,uuid,hospitalflow_nutrition.exception_reason,boolean,integer,uuid),
    hospitalflow_nutrition.resolve_exception(uuid,uuid,uuid,hospitalflow_nutrition.exception_outcome,text,integer,uuid),
    hospitalflow_nutrition.cancel_request(uuid,uuid,hospitalflow_nutrition.actor_source,integer,uuid),
    hospitalflow_nutrition.complete_request(uuid,uuid,integer,uuid),
    hospitalflow_nutrition.read_catalog(uuid,uuid,date,integer),
    hospitalflow_nutrition.evaluate_offer(uuid,uuid,uuid,uuid),
    hospitalflow_nutrition.read_meal(uuid,uuid),
    hospitalflow_nutrition.read_diets(uuid,uuid,uuid,integer),
    hospitalflow_nutrition.read_sensitivities(uuid,uuid,uuid,integer),
    hospitalflow_nutrition.read_restrictions(uuid,uuid,uuid,integer),
    hospitalflow_nutrition.read_request(uuid,uuid),
    hospitalflow_nutrition.read_history(uuid,uuid,integer,integer),
    hospitalflow_nutrition.read_capacity(uuid,uuid)
TO hospitalflow_runtime;

WITH grants(role_code,permission_code) AS (VALUES
    ('HOSPITAL_ADMIN','nutrition.catalog.read'),
    ('HOSPITAL_ADMIN','nutrition.catalog.manage'),
    ('HOSPITAL_ADMIN','nutrition.ingredient.manage'),
    ('HOSPITAL_ADMIN','nutrition.allergen.manage'),
    ('HOSPITAL_ADMIN','nutrition.policy.manage'),
    ('HOSPITAL_ADMIN','nutrition.menu.manage'),
    ('HOSPITAL_ADMIN','nutrition.capacity.manage'),
    ('HOSPITAL_ADMIN','nutrition.capacity.read'),
    ('DEPARTMENT_ADMIN','nutrition.catalog.read'),
    ('DEPARTMENT_ADMIN','nutrition.menu.manage'),
    ('DEPARTMENT_ADMIN','nutrition.capacity.manage'),
    ('DEPARTMENT_ADMIN','nutrition.capacity.read'),
    ('PATIENT','nutrition.catalog.read'),
    ('PATIENT','nutrition.context.read'),
    ('PATIENT','nutrition.allergy.report'),
    ('PATIENT','nutrition.preference.manage'),
    ('PATIENT','nutrition.request.create.self'),
    ('PATIENT','nutrition.request.read'),
    ('PATIENT','nutrition.request.modify'),
    ('PATIENT','nutrition.request.cancel'),
    ('PATIENT','nutrition.delivery.confirm'),
    ('PATIENT','nutrition.exception.report'),
    ('PATIENT','nutrition.history.read'),
    ('DOCTOR','nutrition.catalog.read'),
    ('DOCTOR','nutrition.context.read'),
    ('DOCTOR','nutrition.allergy.report'),
    ('DOCTOR','nutrition.request.create.assisted'),
    ('DOCTOR','nutrition.request.read'),
    ('DOCTOR','nutrition.request.modify'),
    ('DOCTOR','nutrition.request.cancel'),
    ('DOCTOR','nutrition.exception.report'),
    ('DOCTOR','nutrition.history.read'),
    ('DOCTOR','nutrition.diet.authorize'),
    ('DOCTOR','nutrition.restriction.manage'),
    ('DOCTOR','nutrition.allergy.verify'),
    ('NURSE','nutrition.catalog.read'),
    ('NURSE','nutrition.context.read'),
    ('NURSE','nutrition.allergy.report'),
    ('NURSE','nutrition.request.create.assisted'),
    ('NURSE','nutrition.request.read'),
    ('NURSE','nutrition.request.modify'),
    ('NURSE','nutrition.request.cancel'),
    ('NURSE','nutrition.delivery.confirm'),
    ('NURSE','nutrition.exception.report'),
    ('NURSE','nutrition.history.read'),
    ('HEAD_NURSE','nutrition.catalog.read'),
    ('HEAD_NURSE','nutrition.context.read'),
    ('HEAD_NURSE','nutrition.allergy.report'),
    ('HEAD_NURSE','nutrition.request.create.assisted'),
    ('HEAD_NURSE','nutrition.request.read'),
    ('HEAD_NURSE','nutrition.request.modify'),
    ('HEAD_NURSE','nutrition.request.cancel'),
    ('HEAD_NURSE','nutrition.delivery.confirm'),
    ('HEAD_NURSE','nutrition.exception.report'),
    ('HEAD_NURSE','nutrition.history.read'),
    ('NUTRITION_STAFF','nutrition.catalog.read'),
    ('NUTRITION_STAFF','nutrition.capacity.read'),
    ('NUTRITION_STAFF','nutrition.request.read'),
    ('NUTRITION_STAFF','nutrition.request.review'),
    ('NUTRITION_STAFF','nutrition.allocation.reserve'),
    ('NUTRITION_STAFF','nutrition.allocation.release'),
    ('NUTRITION_STAFF','nutrition.task.assign'),
    ('NUTRITION_STAFF','nutrition.task.accept'),
    ('NUTRITION_STAFF','nutrition.preparation.record'),
    ('NUTRITION_STAFF','nutrition.preparation.verify'),
    ('NUTRITION_STAFF','nutrition.delivery.issue'),
    ('NUTRITION_STAFF','nutrition.delivery.record'),
    ('NUTRITION_STAFF','nutrition.exception.report'),
    ('NUTRITION_STAFF','nutrition.exception.resolve'),
    ('NUTRITION_STAFF','nutrition.request.complete'),
    ('NUTRITION_STAFF','nutrition.history.read')
), permissions AS (
    INSERT INTO hospitalflow_iam.permissions(code,description)
    SELECT DISTINCT permission_code,replace(permission_code,'.',' ')||' in the authorized nutrition context' FROM grants
    RETURNING id,code
)
INSERT INTO hospitalflow_iam.role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM grants g
JOIN hospitalflow_iam.roles r ON r.code=g.role_code AND r.scope='HOSPITAL'
JOIN permissions p ON p.code=g.permission_code;

COMMIT;
