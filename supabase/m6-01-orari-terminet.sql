-- HospitalFlow One — M6: Profilet, orari i mjekut dhe terminet
--
-- KU EKZEKUTOHET: projekti Supabase i ekipit, pasi te miratohet nga ekipi.
-- Nuk prek kerkesat_pastrimit dhe as tabelat e M5 (vetem shton tabela te reja
-- dhe perditeson funksionin emrat_e_stafit qe te ktheje emrin e plote).
--
-- Parimet (njesoj si M5):
--  * Klienti mobil ka vetem SELECT me RLS. Krijimi dhe vendimi per terminin
--    behen vetem permes RPC.
--  * Nuk ruhen te dhena pacientesh: termini eshte mes infermieres dhe mjekut.
--  * Emrat ne te dhenat e testimit jane sintetike.

BEGIN;

-- ---------------------------------------------------------------
-- 1. Profilet e stafit (emri, mbiemri, specialiteti)
-- ---------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.staff_profiles (
  user_id      uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  emri         text NOT NULL,
  mbiemri      text NOT NULL,
  specialiteti text,
  krijuar_me   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sp_emri_gjatesia CHECK (char_length(btrim(emri)) BETWEEN 1 AND 40),
  CONSTRAINT sp_mbiemri_gjatesia CHECK (char_length(btrim(mbiemri)) BETWEEN 1 AND 40),
  CONSTRAINT sp_specialiteti_valid CHECK (specialiteti IS NULL OR specialiteti IN (
    'kirurgji', 'dermatologji', 'kardiologji', 'neurologji', 'pediatri',
    'ortopedi', 'interne', 'gjinekologji', 'orl'
  ))
);

ALTER TABLE public.staff_profiles ENABLE ROW LEVEL SECURITY;

-- Stafi i sheh profilet e njeri-tjetrit (emrat dhe specialitetin).
DROP POLICY IF EXISTS m6_sp_leximi ON public.staff_profiles;
CREATE POLICY m6_sp_leximi
ON public.staff_profiles
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.user_roles r
    WHERE r.user_id = (SELECT auth.uid())
      AND r.role::text IN ('NURSE', 'HEAD_NURSE', 'DOCTOR', 'ADMIN', 'CLEANER')
  )
);

GRANT SELECT ON TABLE public.staff_profiles TO authenticated;

-- ---------------------------------------------------------------
-- 2. Orari i punes se mjekut (sipas dites se javes)
-- ---------------------------------------------------------------
-- dita_javes: 1 = e hene ... 7 = e diel (ISO).

CREATE TABLE IF NOT EXISTS public.doctor_schedules (
  mjeku_id   uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  dita_javes smallint NOT NULL CHECK (dita_javes BETWEEN 1 AND 7),
  fillon     time NOT NULL,
  mbaron     time NOT NULL,
  PRIMARY KEY (mjeku_id, dita_javes),
  CONSTRAINT ds_rendi CHECK (mbaron > fillon)
);

ALTER TABLE public.doctor_schedules ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS m6_ds_leximi ON public.doctor_schedules;
CREATE POLICY m6_ds_leximi
ON public.doctor_schedules
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.user_roles r
    WHERE r.user_id = (SELECT auth.uid())
      AND r.role::text IN ('NURSE', 'HEAD_NURSE', 'DOCTOR')
  )
);

GRANT SELECT ON TABLE public.doctor_schedules TO authenticated;

-- ---------------------------------------------------------------
-- 3. Terminet mes infermieres dhe mjekut
-- ---------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.appointments (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mjeku_id      uuid NOT NULL REFERENCES auth.users (id),
  infermieri_id uuid NOT NULL REFERENCES auth.users (id),
  fillon_me     timestamptz NOT NULL,
  mbaron_me     timestamptz NOT NULL,
  arsyeja       text NOT NULL,
  kerkesa_id    uuid REFERENCES public.service_requests (id),
  statusi       text NOT NULL DEFAULT 'REQUESTED',
  krijuar_me    timestamptz NOT NULL DEFAULT now(),
  vendosur_me   timestamptz,
  CONSTRAINT ap_statusi_valid CHECK (statusi IN ('REQUESTED', 'ACCEPTED', 'DECLINED', 'CANCELLED')),
  CONSTRAINT ap_rendi CHECK (mbaron_me > fillon_me),
  CONSTRAINT ap_arsyeja_gjatesia CHECK (char_length(btrim(arsyeja)) BETWEEN 3 AND 300)
);

-- E njejta ore e nje mjeku nuk mund te kete dy termine aktive.
CREATE UNIQUE INDEX IF NOT EXISTS ap_nje_termin_per_ore
ON public.appointments (mjeku_id, fillon_me)
WHERE statusi IN ('REQUESTED', 'ACCEPTED');

CREATE INDEX IF NOT EXISTS ap_mjeku_idx ON public.appointments (mjeku_id, fillon_me);
CREATE INDEX IF NOT EXISTS ap_infermieri_idx ON public.appointments (infermieri_id, fillon_me);

ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;

-- Secili sheh vetem terminet ku eshte pjesemarres.
DROP POLICY IF EXISTS m6_ap_leximi ON public.appointments;
CREATE POLICY m6_ap_leximi
ON public.appointments
FOR SELECT TO authenticated
USING (
  mjeku_id = (SELECT auth.uid()) OR infermieri_id = (SELECT auth.uid())
);

GRANT SELECT ON TABLE public.appointments TO authenticated;

-- ---------------------------------------------------------------
-- 4. RPC
-- ---------------------------------------------------------------

-- Profili i perdoruesit aktual (per pershendetjen ne koke).
CREATE OR REPLACE FUNCTION public.profili_im()
RETURNS TABLE (emri text, mbiemri text, specialiteti text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p.emri, p.mbiemri, p.specialiteti
  FROM public.staff_profiles p
  WHERE p.user_id = auth.uid();
$$;

-- Mjeket me specialitetin dhe emrin e plote (per infermieren).
CREATE OR REPLACE FUNCTION public.mjeket_sipas_specialitetit()
RETURNS TABLE (id uuid, emri text, mbiemri text, specialiteti text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR']);

  RETURN QUERY
  SELECT r.user_id, p.emri, p.mbiemri, p.specialiteti
  FROM public.user_roles r
  JOIN public.staff_profiles p ON p.user_id = r.user_id
  WHERE r.role::text = 'DOCTOR' AND p.specialiteti IS NOT NULL
  ORDER BY p.specialiteti, p.mbiemri;
END;
$$;

-- Oret e lira (30 min) te nje mjeku per nje date, sipas orarit te punes,
-- pa oret e zena dhe pa oret qe kane kaluar. Ora lokale: Europe/Belgrade.
CREATE OR REPLACE FUNCTION public.oret_e_lira(p_mjeku uuid, p_data date)
RETURNS TABLE (fillon_me timestamptz)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_orari public.doctor_schedules;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR']);

  SELECT * INTO v_orari
  FROM public.doctor_schedules
  WHERE mjeku_id = p_mjeku AND dita_javes = EXTRACT(ISODOW FROM p_data)::smallint;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT s.ora
  FROM generate_series(
    (p_data + v_orari.fillon) AT TIME ZONE 'Europe/Belgrade',
    (p_data + v_orari.mbaron) AT TIME ZONE 'Europe/Belgrade' - interval '30 minutes',
    interval '30 minutes'
  ) AS s(ora)
  WHERE s.ora > now()
    AND NOT EXISTS (
      SELECT 1 FROM public.appointments a
      WHERE a.mjeku_id = p_mjeku
        AND a.fillon_me = s.ora
        AND a.statusi IN ('REQUESTED', 'ACCEPTED')
    )
  ORDER BY 1;
END;
$$;

-- Infermierja kerkon termin te mjeku ne nje ore te lire.
CREATE OR REPLACE FUNCTION public.kerko_termin(
  p_mjeku uuid, p_fillon timestamptz, p_arsyeja text, p_kerkesa uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id uuid;
  v_data date;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE']);

  IF NOT EXISTS (
    SELECT 1 FROM public.user_roles WHERE user_id = p_mjeku AND role::text = 'DOCTOR'
  ) THEN
    RAISE EXCEPTION 'Mjeku i zgjedhur nuk është i vlefshëm.' USING ERRCODE = 'P0001';
  END IF;

  v_data := (p_fillon AT TIME ZONE 'Europe/Belgrade')::date;

  IF NOT EXISTS (SELECT 1 FROM public.oret_e_lira(p_mjeku, v_data) o WHERE o.fillon_me = p_fillon) THEN
    RAISE EXCEPTION 'Kjo orë nuk është më e lirë. Zgjidh një orë tjetër.' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.appointments (mjeku_id, infermieri_id, fillon_me, mbaron_me, arsyeja, kerkesa_id)
  VALUES (p_mjeku, auth.uid(), p_fillon, p_fillon + interval '30 minutes', btrim(p_arsyeja), p_kerkesa)
  RETURNING id INTO v_id;

  RETURN v_id;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'Kjo orë sapo u zu nga dikush tjetër. Zgjidh një orë tjetër.' USING ERRCODE = 'P0001';
END;
$$;

-- Mjeku e pranon ose e refuzon terminin.
CREATE OR REPLACE FUNCTION public.mjeku_vendos_terminin(p_termin uuid, p_pranon boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['DOCTOR']);

  UPDATE public.appointments
  SET statusi = CASE WHEN p_pranon THEN 'ACCEPTED' ELSE 'DECLINED' END,
      vendosur_me = now()
  WHERE id = p_termin AND mjeku_id = auth.uid() AND statusi = 'REQUESTED';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ky termin nuk është më në pritje.' USING ERRCODE = 'P0001';
  END IF;
END;
$$;

-- Emrat e stafit: tani kthen emrin e plote kur ka profil.
CREATE OR REPLACE FUNCTION public.emrat_e_stafit(p_ids uuid[])
RETURNS TABLE (id uuid, emri text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR', 'ADMIN']);

  RETURN QUERY
  SELECT u.id,
         COALESCE(
           CASE WHEN r.role::text = 'DOCTOR' THEN 'Dr. ' ELSE '' END || p.emri || ' ' || p.mbiemri,
           split_part(u.email, '@', 1)
         )::text
  FROM auth.users u
  JOIN public.user_roles r ON r.user_id = u.id
  LEFT JOIN public.staff_profiles p ON p.user_id = u.id
  WHERE u.id = ANY (p_ids)
    AND r.role::text IN ('NURSE', 'HEAD_NURSE', 'DOCTOR', 'ADMIN');
END;
$$;

REVOKE ALL ON FUNCTION
  public.profili_im(),
  public.mjeket_sipas_specialitetit(),
  public.oret_e_lira(uuid, date),
  public.kerko_termin(uuid, timestamptz, text, uuid),
  public.mjeku_vendos_terminin(uuid, boolean)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.profili_im(),
  public.mjeket_sipas_specialitetit(),
  public.oret_e_lira(uuid, date),
  public.kerko_termin(uuid, timestamptz, text, uuid),
  public.mjeku_vendos_terminin(uuid, boolean)
TO authenticated;

-- ---------------------------------------------------------------
-- 5. Te dhena testuese (emra sintetike) per llogarite ekzistuese
-- ---------------------------------------------------------------

INSERT INTO public.staff_profiles (user_id, emri, mbiemri, specialiteti)
SELECT u.id, v.emri, v.mbiemri, v.specialiteti
FROM auth.users u
JOIN (VALUES
  ('infermier1@test.hf', 'Arta', 'Gashi', NULL),
  ('infermier2@test.hf', 'Blerina', 'Hoxha', NULL),
  ('mjek1@test.hf', 'Besnik', 'Krasniqi', 'kirurgji')
) AS v(email, emri, mbiemri, specialiteti) ON v.email = u.email
ON CONFLICT (user_id) DO NOTHING;

-- Orari i punes per cdo mjek: e hene - e premte, 08:00 - 15:00.
INSERT INTO public.doctor_schedules (mjeku_id, dita_javes, fillon, mbaron)
SELECT r.user_id, d, time '08:00', time '15:00'
FROM public.user_roles r
CROSS JOIN generate_series(1, 5) AS d
WHERE r.role::text = 'DOCTOR'
ON CONFLICT (mjeku_id, dita_javes) DO NOTHING;

COMMIT;
