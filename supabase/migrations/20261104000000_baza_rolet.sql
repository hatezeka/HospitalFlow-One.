-- HospitalFlow One — Baza e roleve
--
-- Pse ekziston: tipi app_role, tabela user_roles dhe trigger-i
-- assign_default_role u krijuan ne projektin Supabase te ekipit para se
-- SQL-i te ruhej ne repo. Pa to, migrimet e tjera (m5, m6, seed) nuk
-- ekzekutohen dot ne nje projekt te ri (staging, testet lokale).
--
-- Ky skedar rikrijon gjendjen e dokumentuar ne MODELI.md §12–13:
--   * app_role: ADMIN, DOCTOR, NURSE, PATIENT, CLEANER (HEAD_NURSE shtohet ne m5)
--   * user_roles(user_id, role app_role, created_at), lexim vetem i rreshtit
--     te vet; askush nga aplikacioni nuk shkruan (vetem SQL Editor-i)
--   * cdo llogari e re merr rolin PATIENT (trigger assign_default_role).
--     PATIENT nuk ka asnje leje ne aplikacion pas migrimit m7.
--
-- Cdo objekt krijohet VETEM nese mungon, keshtu qe ne projektin ekzistues
-- ky skedar nuk ndryshon asgje.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE t.typname = 'app_role' AND n.nspname = 'public'
  ) THEN
    CREATE TYPE public.app_role AS ENUM ('ADMIN', 'DOCTOR', 'NURSE', 'PATIENT', 'CLEANER');
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS public.user_roles (
  user_id    uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  role       public.app_role NOT NULL DEFAULT 'PATIENT',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE p.proname = 'assign_default_role' AND n.nspname = 'public'
  ) THEN
    CREATE FUNCTION public.assign_default_role()
    RETURNS trigger
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public, pg_temp
    AS $f$
    BEGIN
      INSERT INTO public.user_roles (user_id, role)
      VALUES (NEW.id, 'PATIENT')
      ON CONFLICT (user_id) DO NOTHING;
      RETURN NEW;
    END;
    $f$;

    REVOKE ALL ON FUNCTION public.assign_default_role() FROM PUBLIC, anon, authenticated;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger tg
    JOIN pg_proc p ON p.oid = tg.tgfoid
    WHERE tg.tgrelid = 'auth.users'::regclass AND p.proname = 'assign_default_role'
  ) THEN
    CREATE TRIGGER on_auth_user_created_assign_role
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.assign_default_role();
  END IF;
END
$$;
