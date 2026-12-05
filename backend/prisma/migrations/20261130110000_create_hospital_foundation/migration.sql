BEGIN;

SET LOCAL search_path = pg_catalog;

CREATE SCHEMA "hospitalflow";

CREATE TYPE "hospitalflow"."hospital_status" AS ENUM ('ACTIVE', 'INACTIVE');

CREATE TABLE "hospitalflow"."hospitals" (
    "id" uuid NOT NULL DEFAULT pg_catalog.gen_random_uuid(),
    "code" varchar(32) NOT NULL,
    "name" varchar(200) NOT NULL,
    "status" "hospitalflow"."hospital_status" NOT NULL DEFAULT 'ACTIVE',
    "timezone" varchar(64) NOT NULL,
    "created_at" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "hospitals_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "hospitals_code_key" UNIQUE ("code"),
    CONSTRAINT "hospitals_code_check"
        CHECK ("code" COLLATE "C" ~ '^[A-Z0-9][A-Z0-9_-]{1,31}$'),
    CONSTRAINT "hospitals_name_check"
        CHECK ("name" <> '' AND "name" !~ '^[[:space:]]|[[:space:]]$'),
    CONSTRAINT "hospitals_timezone_check"
        CHECK ("timezone" COLLATE "C" ~ '^(UTC|[A-Za-z][A-Za-z0-9_+-]*(/[A-Za-z0-9_+-]+)+)$'
            AND "timezone" COLLATE "C" !~ '^(posix|right)/'),
    CONSTRAINT "hospitals_timestamp_order_check" CHECK ("created_at" <= "updated_at")
);

CREATE FUNCTION "hospitalflow"."set_hospital_metadata"()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
    IF NEW.timezone IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.timezone IS DISTINCT FROM OLD.timezone) THEN
        IF NOT EXISTS (
            SELECT 1
            FROM pg_catalog.pg_timezone_names
            WHERE name COLLATE "C" = NEW.timezone
        ) THEN
            RAISE EXCEPTION USING
                ERRCODE = '23514',
                CONSTRAINT = 'hospitals_timezone_check',
                MESSAGE = 'Hospital timezone must be an IANA name recognized by PostgreSQL.';
        END IF;
    END IF;

    IF TG_OP = 'INSERT' THEN
        NEW.created_at := statement_timestamp();
        NEW.updated_at := NEW.created_at;
    ELSE
        NEW.created_at := OLD.created_at;
        NEW.updated_at := GREATEST(OLD.updated_at, statement_timestamp());
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER "hospitals_set_metadata"
BEFORE INSERT OR UPDATE ON "hospitalflow"."hospitals"
FOR EACH ROW
EXECUTE FUNCTION "hospitalflow"."set_hospital_metadata"();

ALTER TABLE "hospitalflow"."hospitals" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON SCHEMA "hospitalflow" FROM PUBLIC;
REVOKE ALL ON TABLE "hospitalflow"."hospitals" FROM PUBLIC;
REVOKE ALL ON TYPE "hospitalflow"."hospital_status" FROM PUBLIC;
REVOKE ALL ON FUNCTION "hospitalflow"."set_hospital_metadata"() FROM PUBLIC;

-- Reject deployment if the migration role's default ACLs grant any other role access.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM (
            SELECT nspacl AS privileges
            FROM pg_catalog.pg_namespace WHERE oid = 'hospitalflow'::regnamespace
            UNION ALL
            SELECT relacl
            FROM pg_catalog.pg_class WHERE oid = 'hospitalflow.hospitals'::regclass
            UNION ALL
            SELECT typacl
            FROM pg_catalog.pg_type WHERE oid = 'hospitalflow.hospital_status'::regtype
            UNION ALL
            SELECT proacl
            FROM pg_catalog.pg_proc WHERE oid = 'hospitalflow.set_hospital_metadata()'::regprocedure
        ) AS objects
        CROSS JOIN LATERAL pg_catalog.aclexplode(objects.privileges) AS privileges
        WHERE privileges.grantee <> CURRENT_USER::regrole::oid
    ) THEN
        RAISE EXCEPTION 'HospitalFlow schema requires owner-only default privileges.';
    END IF;
END;
$$;

COMMIT;
