-- HospitalFlow One — M33: Recepsioni i klinikes (i ri: roli RECEPTIONIST)
--
-- Kerkese e ekipit me 20.12.2026: recepsionisti si nderlidhje mes pacientit, mjekut dhe
-- arkes, kryesisht per klinike private; punon edhe ne spital publik (pa pagesa).
--
-- Rrjedha: regjistrimi -> termini -> mberritja (numri i radhes) -> te mjeku -> pagesa.
--
-- Parimet (si ne M5–M32):
--  * Klienti nuk shkruan asgje direkt: cdo veprim me RPC, me kontroll roli ne server.
--  * Emri, telefoni dhe datelindja jane te dhena administrative dhe ndahen nga kartela:
--    recepsionisti NUK ka qasje ne kartela, raporte, terapi, kerkesa kujdesi apo mesazhe.
--    Mjeku sheh emrin vetem per vizitat e veta te dites.
--  * Pagesa vetem REGJISTROHET (kesh, kartele ne POS-in e klinikes, transfer, sigurim).
--    Aplikacioni nuk procedon kartela, nuk ruan numra kartelash dhe nuk leshon kupon fiskal.
--  * Pagesa nuk fshihet: anulohet me arsye dhe hyn ne auditim.
--  * Vetem te dhena sintetike deri ne miratimin per perdorim real.

-- Vlera e re e enum-it; ne kete skedar perdoret vetem si tekst.
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'RECEPTIONIST';

BEGIN;

-- ---------------------------------------------------------------
-- 1. Tabelat
-- ---------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.klientet_e_klinikes (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  emri         text NOT NULL,
  mbiemri      text NOT NULL,
  telefoni     text NOT NULL,
  datelindja   date,
  krijuar_nga  uuid NOT NULL REFERENCES auth.users (id),
  krijuar_me   timestamptz NOT NULL DEFAULT now(),
  ndryshuar_me timestamptz,
  CONSTRAINT kk_emri CHECK (char_length(btrim(emri)) BETWEEN 1 AND 60),
  CONSTRAINT kk_mbiemri CHECK (char_length(btrim(mbiemri)) BETWEEN 1 AND 60),
  CONSTRAINT kk_telefoni CHECK (telefoni ~ '^\+?[0-9]{6,15}$'),
  CONSTRAINT kk_datelindja CHECK (datelindja IS NULL OR datelindja >= date '1900-01-01')
);
CREATE INDEX IF NOT EXISTS kk_emri_idx ON public.klientet_e_klinikes (lower(mbiemri), lower(emri));

CREATE TABLE IF NOT EXISTS public.sherbimet_e_klinikes (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  emri         text NOT NULL,
  cmimi        numeric(10,2) NOT NULL,
  aktiv        boolean NOT NULL DEFAULT true,
  demo         boolean NOT NULL DEFAULT false,
  krijuar_me   timestamptz NOT NULL DEFAULT now(),
  ndryshuar_me timestamptz,
  CONSTRAINT sk_emri CHECK (char_length(btrim(emri)) BETWEEN 2 AND 80),
  CONSTRAINT sk_cmimi CHECK (cmimi BETWEEN 0 AND 100000)
);
CREATE UNIQUE INDEX IF NOT EXISTS sk_emri_unik ON public.sherbimet_e_klinikes (lower(btrim(emri)));

CREATE TABLE IF NOT EXISTS public.vizitat_e_klinikes (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  klienti_id    uuid NOT NULL REFERENCES public.klientet_e_klinikes (id),
  mjeku_id      uuid NOT NULL REFERENCES auth.users (id),
  sherbimi_id   uuid NOT NULL REFERENCES public.sherbimet_e_klinikes (id),
  -- Cmimi ne castin e caktimit: ndryshimi i listes nuk prek vizitat ekzistuese.
  cmimi         numeric(10,2) NOT NULL,
  fillon_me     timestamptz NOT NULL,
  mbaron_me     timestamptz NOT NULL,
  pa_termin     boolean NOT NULL DEFAULT false,
  statusi       text NOT NULL DEFAULT 'E_CAKTUAR',
  radha_data    date,
  radha_nr      integer,
  mberriti_me   timestamptz,
  nisi_me       timestamptz,
  perfundoi_me  timestamptz,
  arsyeja       text,
  krijuar_nga   uuid NOT NULL REFERENCES auth.users (id),
  krijuar_me    timestamptz NOT NULL DEFAULT now(),
  ndryshuar_nga uuid REFERENCES auth.users (id),
  ndryshuar_me  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT vk_statusi CHECK (statusi IN ('E_CAKTUAR', 'NE_PRITJE', 'NE_VIZITE', 'PERFUNDUAR', 'ANULUAR', 'NUK_ERDHI')),
  CONSTRAINT vk_rendi CHECK (mbaron_me > fillon_me),
  CONSTRAINT vk_cmimi CHECK (cmimi >= 0),
  CONSTRAINT vk_radha CHECK ((radha_nr IS NULL) = (mberriti_me IS NULL) AND (radha_nr IS NULL) = (radha_data IS NULL)),
  CONSTRAINT vk_mberritja CHECK (statusi NOT IN ('NE_PRITJE', 'NE_VIZITE', 'PERFUNDUAR') OR mberriti_me IS NOT NULL),
  CONSTRAINT vk_arsyeja CHECK (arsyeja IS NULL OR char_length(btrim(arsyeja)) BETWEEN 3 AND 200)
);
CREATE INDEX IF NOT EXISTS vk_dita_idx ON public.vizitat_e_klinikes (fillon_me);
CREATE INDEX IF NOT EXISTS vk_mjeku_idx ON public.vizitat_e_klinikes (mjeku_id, fillon_me);
CREATE INDEX IF NOT EXISTS vk_klienti_idx ON public.vizitat_e_klinikes (klienti_id, fillon_me DESC);
CREATE UNIQUE INDEX IF NOT EXISTS vk_radha_unike ON public.vizitat_e_klinikes (radha_data, radha_nr);
-- Nje mjek ka nje pacient ne dhome.
CREATE UNIQUE INDEX IF NOT EXISTS vk_nje_ne_vizite ON public.vizitat_e_klinikes (mjeku_id) WHERE statusi = 'NE_VIZITE';

CREATE TABLE IF NOT EXISTS public.pagesat_e_klinikes (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  numri            bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  vizita_id        uuid NOT NULL REFERENCES public.vizitat_e_klinikes (id),
  shuma            numeric(10,2) NOT NULL,
  menyra           text NOT NULL,
  marre_nga        uuid NOT NULL REFERENCES auth.users (id),
  marre_me         timestamptz NOT NULL DEFAULT now(),
  anuluar_me       timestamptz,
  anuluar_nga      uuid REFERENCES auth.users (id),
  arsyeja_anulimit text,
  CONSTRAINT pk_shuma CHECK (shuma > 0),
  CONSTRAINT pk_menyra CHECK (menyra IN ('KESH', 'KARTELE', 'TRANSFER', 'SIGURIM')),
  CONSTRAINT pk_anulimi CHECK (
    (anuluar_me IS NULL AND anuluar_nga IS NULL AND arsyeja_anulimit IS NULL)
    OR (anuluar_me IS NOT NULL AND anuluar_nga IS NOT NULL AND arsyeja_anulimit IS NOT NULL
        AND char_length(btrim(arsyeja_anulimit)) BETWEEN 3 AND 200)
  )
);
CREATE INDEX IF NOT EXISTS pk_vizita_idx ON public.pagesat_e_klinikes (vizita_id);
CREATE INDEX IF NOT EXISTS pk_koha_idx ON public.pagesat_e_klinikes (marre_me);

ALTER TABLE public.klientet_e_klinikes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sherbimet_e_klinikes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vizitat_e_klinikes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pagesat_e_klinikes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE
  public.klientet_e_klinikes, public.sherbimet_e_klinikes, public.vizitat_e_klinikes, public.pagesat_e_klinikes
FROM PUBLIC, anon, authenticated;

-- Vetem per Realtime: rreshti nuk ka emer ose telefon. Emrat vijne nga RPC.
DROP POLICY IF EXISTS m33_vk_leximi ON public.vizitat_e_klinikes;
CREATE POLICY m33_vk_leximi ON public.vizitat_e_klinikes
FOR SELECT TO authenticated
USING (
  (SELECT public.roli_im()) = 'RECEPTIONIST'
  OR ((SELECT public.roli_im()) = 'DOCTOR' AND mjeku_id = (SELECT auth.uid()))
);
GRANT SELECT ON TABLE public.vizitat_e_klinikes TO authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'vizitat_e_klinikes') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.vizitat_e_klinikes;
  END IF;
END;
$$;

-- ---------------------------------------------------------------
-- 2. Cilesimi: institucion publik (pa pagesa). Parazgjedhje: klinike private.
-- ---------------------------------------------------------------

ALTER TABLE public.cilesimet_e_spitalit DROP CONSTRAINT IF EXISTS cs_celesi_valid;
ALTER TABLE public.cilesimet_e_spitalit ADD CONSTRAINT cs_celesi_valid
  CHECK (celesi IN ('inspektimi_pas_pastrimit', 'institucion_publik'));

CREATE OR REPLACE FUNCTION public.vendos_institucionin(p_publik boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
  INSERT INTO public.cilesimet_e_spitalit (celesi, aktiv, demo, perditesuar_nga)
  VALUES ('institucion_publik', coalesce(p_publik, false), false, auth.uid())
  ON CONFLICT (celesi) DO UPDATE
    SET aktiv = EXCLUDED.aktiv, demo = false, perditesuar_nga = auth.uid(), perditesuar_me = now();
END;
$$;

-- vendos_cilesimin (M18) lejon edhe kryeinfermieren; lloji i institucionit i takon vetem administratorit.
CREATE OR REPLACE FUNCTION public._m33_mbro_institucionin()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.celesi = 'institucion_publik' AND auth.uid() IS NOT NULL THEN
    PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS m33_mbro_institucionin ON public.cilesimet_e_spitalit;
CREATE TRIGGER m33_mbro_institucionin
BEFORE INSERT OR UPDATE ON public.cilesimet_e_spitalit
FOR EACH ROW EXECUTE FUNCTION public._m33_mbro_institucionin();

-- ---------------------------------------------------------------
-- 3. Oret: nje mjek, nje kalendar (terminet e infermieres M6 + vizitat e klinikes)
-- ---------------------------------------------------------------

CREATE OR REPLACE FUNCTION public._m33_sot()
RETURNS date
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$ SELECT (now() AT TIME ZONE 'Europe/Belgrade')::date; $$;

CREATE OR REPLACE FUNCTION public._m33_i_zene(p_mjeku uuid, p_nga timestamptz, p_deri timestamptz, p_pervec uuid DEFAULT NULL)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.appointments a
    WHERE a.mjeku_id = p_mjeku AND a.statusi IN ('REQUESTED', 'ACCEPTED')
      AND a.fillon_me < p_deri AND a.mbaron_me > p_nga
  ) OR EXISTS (
    SELECT 1 FROM public.vizitat_e_klinikes v
    WHERE v.mjeku_id = p_mjeku AND NOT v.pa_termin AND v.statusi NOT IN ('ANULUAR', 'NUK_ERDHI')
      AND v.id IS DISTINCT FROM p_pervec
      AND v.fillon_me < p_deri AND v.mbaron_me > p_nga
  );
$$;

-- Kycja per mjekun + kontrolli i perplasjes: dy persona nuk e zene dot te njejten ore,
-- edhe kur njeri shkruan ne appointments dhe tjetri ne vizitat_e_klinikes.
CREATE OR REPLACE FUNCTION public._m33_pa_perplasje()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_TABLE_NAME = 'appointments' THEN
    IF NEW.statusi NOT IN ('REQUESTED', 'ACCEPTED') THEN RETURN NEW; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('m33:' || NEW.mjeku_id::text, 0));
    IF EXISTS (
      SELECT 1 FROM public.vizitat_e_klinikes v
      WHERE v.mjeku_id = NEW.mjeku_id AND NOT v.pa_termin AND v.statusi NOT IN ('ANULUAR', 'NUK_ERDHI')
        AND v.fillon_me < NEW.mbaron_me AND v.mbaron_me > NEW.fillon_me
    ) THEN
      RAISE EXCEPTION 'Kjo orë sapo u zu nga dikush tjetër. Zgjidh një orë tjetër.' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.pa_termin OR NEW.statusi IN ('ANULUAR', 'NUK_ERDHI') THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('m33:' || NEW.mjeku_id::text, 0));
  IF public._m33_i_zene(NEW.mjeku_id, NEW.fillon_me, NEW.mbaron_me, NEW.id) THEN
    RAISE EXCEPTION 'Kjo orë sapo u zu nga dikush tjetër. Zgjidh një orë tjetër.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
-- VOLATILE e kerkuar: pas kycjes lexohen rreshtat qe sapo u ruajten nga tjetri.
DROP TRIGGER IF EXISTS m33_pa_perplasje ON public.appointments;
CREATE TRIGGER m33_pa_perplasje
BEFORE INSERT OR UPDATE OF mjeku_id, fillon_me, mbaron_me ON public.appointments
FOR EACH ROW EXECUTE FUNCTION public._m33_pa_perplasje();
DROP TRIGGER IF EXISTS m33_pa_perplasje ON public.vizitat_e_klinikes;
CREATE TRIGGER m33_pa_perplasje
BEFORE INSERT OR UPDATE OF mjeku_id, fillon_me, mbaron_me ON public.vizitat_e_klinikes
FOR EACH ROW EXECUTE FUNCTION public._m33_pa_perplasje();

-- M6: oret e lira te infermierja nuk perfshijne oret qe recepsioni i ka zene.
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
    AND NOT EXISTS (
      SELECT 1 FROM public.vizitat_e_klinikes v
      WHERE v.mjeku_id = p_mjeku AND NOT v.pa_termin AND v.statusi NOT IN ('ANULUAR', 'NUK_ERDHI')
        AND v.fillon_me < s.ora + interval '30 minutes' AND v.mbaron_me > s.ora
    )
  ORDER BY 1;
END;
$$;

-- Te gjitha oret e mjekut per nje dite, me shenimin a eshte e lire (per rrjeten e recepsionit).
CREATE OR REPLACE FUNCTION public.recepsioni_oret(p_mjeku uuid, p_data date)
RETURNS TABLE (fillon_me timestamptz, e_lire boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['RECEPTIONIST']);
  RETURN QUERY
  SELECT s.ora, s.ora > now() AND NOT public._m33_i_zene(p_mjeku, s.ora, s.ora + interval '30 minutes')
  FROM public.doctor_schedules d
  CROSS JOIN LATERAL generate_series(
    (p_data + d.fillon) AT TIME ZONE 'Europe/Belgrade',
    (p_data + d.mbaron) AT TIME ZONE 'Europe/Belgrade' - interval '30 minutes',
    interval '30 minutes'
  ) AS s(ora)
  WHERE d.mjeku_id = p_mjeku AND d.dita_javes = EXTRACT(ISODOW FROM p_data)::smallint
  ORDER BY 1;
END;
$$;

-- ---------------------------------------------------------------
-- 4. Leximet e recepsionit
-- ---------------------------------------------------------------

CREATE OR REPLACE FUNCTION public._m33_paguar(p_vizita uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(sum(shuma), 0) FROM public.pagesat_e_klinikes WHERE vizita_id = p_vizita AND anuluar_me IS NULL;
$$;

CREATE OR REPLACE FUNCTION public._m33_vizita_json(p_vizita public.vizitat_e_klinikes)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'id', p_vizita.id, 'statusi', p_vizita.statusi, 'pa_termin', p_vizita.pa_termin,
    'fillon_me', p_vizita.fillon_me, 'mbaron_me', p_vizita.mbaron_me,
    'radha_nr', p_vizita.radha_nr, 'mberriti_me', p_vizita.mberriti_me,
    'nisi_me', p_vizita.nisi_me, 'perfundoi_me', p_vizita.perfundoi_me, 'arsyeja', p_vizita.arsyeja,
    'klienti_id', k.id, 'klienti', k.emri || ' ' || k.mbiemri, 'telefoni', k.telefoni,
    'mjeku_id', p_vizita.mjeku_id, 'mjeku', coalesce('Dr. ' || public._m23_emri(p_vizita.mjeku_id), 'Mjek'),
    'sherbimi_id', s.id, 'sherbimi', s.emri,
    'cmimi', p_vizita.cmimi, 'paguar', public._m33_paguar(p_vizita.id)
  )
  FROM public.klientet_e_klinikes k, public.sherbimet_e_klinikes s
  WHERE k.id = p_vizita.klienti_id AND s.id = p_vizita.sherbimi_id;
$$;

CREATE OR REPLACE FUNCTION public.recepsioni_dita(p_data date DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_data date := coalesce(p_data, public._m33_sot());
  v_nga timestamptz := v_data::timestamp AT TIME ZONE 'Europe/Belgrade';
  v_deri timestamptz := (v_data + 1)::timestamp AT TIME ZONE 'Europe/Belgrade';
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['RECEPTIONIST']);
  RETURN jsonb_build_object(
    'data', v_data,
    'sot', public._m33_sot(),
    'publik', public._m18_cilesimi_aktiv('institucion_publik'),
    'vizitat', coalesce((
      SELECT jsonb_agg(public._m33_vizita_json(v) ORDER BY v.fillon_me, v.krijuar_me)
      FROM public.vizitat_e_klinikes v WHERE v.fillon_me >= v_nga AND v.fillon_me < v_deri), '[]'::jsonb),
    'mjeket', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', r.user_id, 'emri', 'Dr. ' || p.emri || ' ' || p.mbiemri, 'specialiteti', p.specialiteti,
        'disponueshmeria', d.statusi, 'fillon', ds.fillon, 'mbaron', ds.mbaron) ORDER BY p.mbiemri, p.emri)
      FROM public.user_roles r
      JOIN public.staff_profiles p ON p.user_id = r.user_id
      LEFT JOIN public.disponueshmeria d ON d.user_id = r.user_id
      LEFT JOIN public.doctor_schedules ds
        ON ds.mjeku_id = r.user_id AND ds.dita_javes = EXTRACT(ISODOW FROM v_data)::smallint
      WHERE r.role::text = 'DOCTOR' AND public._m22_licenca_vlen(r.user_id)), '[]'::jsonb),
    'sherbimet', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', s.id, 'emri', s.emri, 'cmimi', s.cmimi, 'demo', s.demo) ORDER BY s.emri)
      FROM public.sherbimet_e_klinikes s WHERE s.aktiv), '[]'::jsonb)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.recepsioni_kerko_kliente(p_teksti text DEFAULT NULL)
RETURNS TABLE (id uuid, emri text, mbiemri text, telefoni text, datelindja date, vizita_e_fundit timestamptz)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_t text := lower(btrim(coalesce(p_teksti, '')));
  v_tel text := regexp_replace(coalesce(p_teksti, ''), '[^0-9]', '', 'g');
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['RECEPTIONIST']);
  RETURN QUERY
  SELECT k.id, k.emri, k.mbiemri, k.telefoni, k.datelindja,
         (SELECT max(v.fillon_me) FROM public.vizitat_e_klinikes v WHERE v.klienti_id = k.id AND v.statusi = 'PERFUNDUAR')
  FROM public.klientet_e_klinikes k
  -- strpos dhe jo LIKE: shenjat % dhe _ te shkruara nga perdoruesi jane tekst i zakonshem.
  WHERE v_t = ''
     OR strpos(lower(k.emri || ' ' || k.mbiemri), v_t) > 0
     OR strpos(lower(k.mbiemri || ' ' || k.emri), v_t) > 0
     OR (char_length(v_tel) >= 3 AND strpos(k.telefoni, v_tel) > 0)
  ORDER BY coalesce(k.ndryshuar_me, k.krijuar_me) DESC
  LIMIT 30;
END;
$$;

CREATE OR REPLACE FUNCTION public.recepsioni_klienti(p_klienti uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.klientet_e_klinikes;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['RECEPTIONIST']);
  SELECT * INTO v FROM public.klientet_e_klinikes WHERE id = p_klienti;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pacienti nuk u gjet.' USING ERRCODE = 'P0001';
  END IF;
  RETURN jsonb_build_object(
    'id', v.id, 'emri', v.emri, 'mbiemri', v.mbiemri, 'telefoni', v.telefoni, 'datelindja', v.datelindja,
    'publik', public._m18_cilesimi_aktiv('institucion_publik'),
    'vizitat', coalesce((
      SELECT jsonb_agg(public._m33_vizita_json(x) ORDER BY x.fillon_me DESC)
      FROM public.vizitat_e_klinikes x
      WHERE x.id IN (SELECT y.id FROM public.vizitat_e_klinikes y WHERE y.klienti_id = v.id ORDER BY y.fillon_me DESC LIMIT 50)
    ), '[]'::jsonb));
END;
$$;

CREATE OR REPLACE FUNCTION public.recepsioni_arka(p_data date DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_data date := coalesce(p_data, public._m33_sot());
  v_nga timestamptz := v_data::timestamp AT TIME ZONE 'Europe/Belgrade';
  v_deri timestamptz := (v_data + 1)::timestamp AT TIME ZONE 'Europe/Belgrade';
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['RECEPTIONIST']);
  RETURN jsonb_build_object(
    'data', v_data,
    'sot', public._m33_sot(),
    'publik', public._m18_cilesimi_aktiv('institucion_publik'),
    'totali', coalesce((SELECT sum(shuma) FROM public.pagesat_e_klinikes
      WHERE marre_me >= v_nga AND marre_me < v_deri AND anuluar_me IS NULL), 0),
    'sipas_menyres', coalesce((SELECT jsonb_object_agg(m.menyra, m.shuma) FROM (
      SELECT menyra, sum(shuma) AS shuma FROM public.pagesat_e_klinikes
      WHERE marre_me >= v_nga AND marre_me < v_deri AND anuluar_me IS NULL GROUP BY menyra) m), '{}'::jsonb),
    'pagesat', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', p.id, 'numri', p.numri, 'shuma', p.shuma, 'menyra', p.menyra, 'marre_me', p.marre_me,
        'anuluar_me', p.anuluar_me, 'arsyeja_anulimit', p.arsyeja_anulimit, 'marre_nga', public._m23_emri(p.marre_nga),
        'vizita', public._m33_vizita_json(v)) ORDER BY p.marre_me DESC)
      FROM public.pagesat_e_klinikes p JOIN public.vizitat_e_klinikes v ON v.id = p.vizita_id
      WHERE p.marre_me >= v_nga AND p.marre_me < v_deri), '[]'::jsonb),
    -- Vizitat e perfunduara qe ende nuk jane paguar plotesisht (cdo dite).
    'papaguar', coalesce((
      SELECT jsonb_agg(public._m33_vizita_json(x) ORDER BY x.fillon_me DESC)
      FROM public.vizitat_e_klinikes x
      WHERE x.id IN (SELECT v.id FROM public.vizitat_e_klinikes v
            WHERE v.statusi = 'PERFUNDUAR' AND v.cmimi > public._m33_paguar(v.id)
            ORDER BY v.fillon_me DESC LIMIT 100)), '[]'::jsonb));
END;
$$;

-- ---------------------------------------------------------------
-- 5. Veprimet e recepsionit
-- ---------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.recepsioni_ruaj_klientin(
  p_id uuid, p_emri text, p_mbiemri text, p_telefoni text, p_datelindja date DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id uuid;
  v_emri text := regexp_replace(btrim(coalesce(p_emri, '')), '\s+', ' ', 'g');
  v_mbiemri text := regexp_replace(btrim(coalesce(p_mbiemri, '')), '\s+', ' ', 'g');
  v_tel text := regexp_replace(coalesce(p_telefoni, ''), '[\s()./-]', '', 'g');
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['RECEPTIONIST']);
  IF char_length(v_emri) NOT BETWEEN 1 AND 60 OR char_length(v_mbiemri) NOT BETWEEN 1 AND 60 THEN
    RAISE EXCEPTION 'Shkruaj emrin dhe mbiemrin.' USING ERRCODE = '22023';
  END IF;
  IF v_tel !~ '^\+?[0-9]{6,15}$' THEN
    RAISE EXCEPTION 'Numri i telefonit nuk është i saktë.' USING ERRCODE = '22023';
  END IF;
  IF p_datelindja IS NOT NULL AND (p_datelindja > public._m33_sot() OR p_datelindja < date '1900-01-01') THEN
    RAISE EXCEPTION 'Data e lindjes nuk është e saktë.' USING ERRCODE = '22023';
  END IF;
  -- Dy recepsioniste nuk e regjistrojne dot njekohesisht te njejtin person.
  PERFORM pg_advisory_xact_lock(hashtextextended('m33k:' || lower(v_emri || ' ' || v_mbiemri), 0));
  IF EXISTS (
    SELECT 1 FROM public.klientet_e_klinikes k
    WHERE lower(k.emri) = lower(v_emri) AND lower(k.mbiemri) = lower(v_mbiemri)
      AND (k.telefoni = v_tel OR k.datelindja = p_datelindja)
      AND k.id IS DISTINCT FROM p_id
  ) THEN
    RAISE EXCEPTION 'Ky pacient është i regjistruar. Gjeje me kërkim.' USING ERRCODE = 'P0001';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.klientet_e_klinikes (emri, mbiemri, telefoni, datelindja, krijuar_nga)
    VALUES (v_emri, v_mbiemri, v_tel, p_datelindja, auth.uid()) RETURNING id INTO v_id;
  ELSE
    UPDATE public.klientet_e_klinikes
    SET emri = v_emri, mbiemri = v_mbiemri, telefoni = v_tel, datelindja = p_datelindja, ndryshuar_me = now()
    WHERE id = p_id RETURNING id INTO v_id;
    IF v_id IS NULL THEN
      RAISE EXCEPTION 'Pacienti nuk u gjet.' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN v_id;
END;
$$;

-- Numri i radhes per sot; thirret vetem brenda transaksionit qe shkruan viziten.
CREATE OR REPLACE FUNCTION public._m33_numri_i_radhes()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('m33:radha', 0));
  RETURN (SELECT coalesce(max(radha_nr), 0) + 1 FROM public.vizitat_e_klinikes WHERE radha_data = public._m33_sot());
END;
$$;

CREATE OR REPLACE FUNCTION public._m33_kontrollo_mjekun(p_mjeku uuid)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = p_mjeku AND role::text = 'DOCTOR')
     OR NOT public._m22_licenca_vlen(p_mjeku) THEN
    RAISE EXCEPTION 'Mjeku i zgjedhur nuk është i vlefshëm.' USING ERRCODE = 'P0001';
  END IF;
END;
$$;

-- p_fillon = NULL: pacienti eshte ketu pa termin dhe hyn direkt ne pritore.
CREATE OR REPLACE FUNCTION public.recepsioni_cakto(
  p_klienti uuid, p_mjeku uuid, p_sherbimi uuid, p_fillon timestamptz DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id uuid;
  v_cmimi numeric(10,2);
  v_nr integer;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['RECEPTIONIST']);
  PERFORM public._m33_kontrollo_mjekun(p_mjeku);
  -- Kycja e pacientit: dy shtypje njekohesisht nuk krijojne dy vizita.
  PERFORM 1 FROM public.klientet_e_klinikes WHERE id = p_klienti FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pacienti nuk u gjet.' USING ERRCODE = 'P0001';
  END IF;
  SELECT cmimi INTO v_cmimi FROM public.sherbimet_e_klinikes WHERE id = p_sherbimi AND aktiv;
  IF v_cmimi IS NULL THEN
    RAISE EXCEPTION 'Shërbimi i zgjedhur nuk është aktiv.' USING ERRCODE = 'P0001';
  END IF;
  IF public._m18_cilesimi_aktiv('institucion_publik') THEN
    v_cmimi := 0;
  END IF;

  IF p_fillon IS NULL THEN
    IF EXISTS (SELECT 1 FROM public.vizitat_e_klinikes
               WHERE klienti_id = p_klienti AND mjeku_id = p_mjeku AND statusi IN ('NE_PRITJE', 'NE_VIZITE')) THEN
      RAISE EXCEPTION 'Pacienti është tashmë në radhë te ky mjek.' USING ERRCODE = 'P0001';
    END IF;
    v_nr := public._m33_numri_i_radhes();
    INSERT INTO public.vizitat_e_klinikes
      (klienti_id, mjeku_id, sherbimi_id, cmimi, fillon_me, mbaron_me, pa_termin, statusi, radha_nr, radha_data, mberriti_me, krijuar_nga)
    VALUES (p_klienti, p_mjeku, p_sherbimi, v_cmimi, now(), now() + interval '30 minutes', true, 'NE_PRITJE',
            v_nr, public._m33_sot(), now(), auth.uid())
    RETURNING id INTO v_id;
    RETURN v_id;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.recepsioni_oret(p_mjeku, (p_fillon AT TIME ZONE 'Europe/Belgrade')::date) o
    WHERE o.fillon_me = p_fillon AND o.e_lire
  ) THEN
    RAISE EXCEPTION 'Kjo orë nuk është më e lirë. Zgjidh një orë tjetër.' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.vizitat_e_klinikes
             WHERE klienti_id = p_klienti AND statusi IN ('E_CAKTUAR', 'NE_PRITJE', 'NE_VIZITE') AND NOT pa_termin
               AND fillon_me < p_fillon + interval '30 minutes' AND mbaron_me > p_fillon) THEN
    RAISE EXCEPTION 'Pacienti ka një termin tjetër në këtë orë.' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.vizitat_e_klinikes (klienti_id, mjeku_id, sherbimi_id, cmimi, fillon_me, mbaron_me, krijuar_nga)
  VALUES (p_klienti, p_mjeku, p_sherbimi, v_cmimi, p_fillon, p_fillon + interval '30 minutes', auth.uid())
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.recepsioni_zhvendos(p_vizita uuid, p_mjeku uuid, p_fillon timestamptz)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.vizitat_e_klinikes;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['RECEPTIONIST']);
  PERFORM public._m33_kontrollo_mjekun(p_mjeku);
  SELECT * INTO v FROM public.vizitat_e_klinikes WHERE id = p_vizita FOR UPDATE;
  IF NOT FOUND OR v.statusi <> 'E_CAKTUAR' THEN
    RAISE EXCEPTION 'Vetëm një termin i caktuar mund të zhvendoset.' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.recepsioni_oret(p_mjeku, (p_fillon AT TIME ZONE 'Europe/Belgrade')::date) o
    WHERE o.fillon_me = p_fillon AND o.e_lire
  ) THEN
    RAISE EXCEPTION 'Kjo orë nuk është më e lirë. Zgjidh një orë tjetër.' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.vizitat_e_klinikes
             WHERE klienti_id = v.klienti_id AND id <> v.id AND statusi IN ('E_CAKTUAR', 'NE_PRITJE', 'NE_VIZITE')
               AND NOT pa_termin AND fillon_me < p_fillon + interval '30 minutes' AND mbaron_me > p_fillon) THEN
    RAISE EXCEPTION 'Pacienti ka një termin tjetër në këtë orë.' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.vizitat_e_klinikes
  SET mjeku_id = p_mjeku, fillon_me = p_fillon, mbaron_me = p_fillon + interval '30 minutes',
      ndryshuar_nga = auth.uid(), ndryshuar_me = now()
  WHERE id = p_vizita;
END;
$$;

-- Nje makine statusesh per recepsionin dhe mjekun:
--   MBERRITI  E_CAKTUAR -> NE_PRITJE (vetem ne diten e terminit)
--   FILLO     NE_PRITJE -> NE_VIZITE (nje pacient per mjek)
--   PERFUNDO  NE_VIZITE -> PERFUNDUAR
--   NUK_ERDHI E_CAKTUAR -> NUK_ERDHI (pas ores se terminit)
--   ANULO     E_CAKTUAR / NE_PRITJE -> ANULUAR (me arsye; jo kur ka pagese aktive)
CREATE OR REPLACE FUNCTION public.vizita_veprim(p_vizita uuid, p_veprimi text, p_arsyeja text DEFAULT NULL)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.vizitat_e_klinikes;
  v_roli text;
  v_ri text;
  v_nr integer;
BEGIN
  v_roli := public._m5_kerko_rolin(ARRAY['RECEPTIONIST', 'DOCTOR']);
  IF v_roli = 'DOCTOR' AND (p_veprimi IS NULL OR p_veprimi NOT IN ('FILLO', 'PERFUNDO')) THEN
    RAISE EXCEPTION 'Nuk ke leje për këtë veprim.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v FROM public.vizitat_e_klinikes
  WHERE id = p_vizita AND (v_roli = 'RECEPTIONIST' OR mjeku_id = auth.uid()) FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Vizita nuk u gjet.' USING ERRCODE = 'P0001';
  END IF;

  v_ri := CASE
    WHEN p_veprimi = 'MBERRITI' AND v.statusi = 'E_CAKTUAR' THEN 'NE_PRITJE'
    WHEN p_veprimi = 'FILLO' AND v.statusi = 'NE_PRITJE' THEN 'NE_VIZITE'
    WHEN p_veprimi = 'PERFUNDO' AND v.statusi = 'NE_VIZITE' THEN 'PERFUNDUAR'
    WHEN p_veprimi = 'NUK_ERDHI' AND v.statusi = 'E_CAKTUAR' THEN 'NUK_ERDHI'
    WHEN p_veprimi = 'ANULO' AND v.statusi IN ('E_CAKTUAR', 'NE_PRITJE') THEN 'ANULUAR'
  END;
  IF v_ri IS NULL THEN
    RAISE EXCEPTION 'Statusi i vizitës ka ndryshuar. Rifresko listën.' USING ERRCODE = 'P0001';
  END IF;

  IF p_veprimi = 'MBERRITI' AND (v.fillon_me AT TIME ZONE 'Europe/Belgrade')::date <> public._m33_sot() THEN
    RAISE EXCEPTION 'Termini nuk është sot. Zhvendose ose regjistroje pa termin.' USING ERRCODE = 'P0001';
  END IF;
  IF p_veprimi = 'NUK_ERDHI' AND v.fillon_me > now() THEN
    RAISE EXCEPTION 'Ora e terminit nuk ka ardhur ende.' USING ERRCODE = 'P0001';
  END IF;
  IF p_veprimi = 'ANULO' AND char_length(btrim(coalesce(p_arsyeja, ''))) NOT BETWEEN 3 AND 200 THEN
    RAISE EXCEPTION 'Shkruaj arsyen (3 deri në 200 shenja).' USING ERRCODE = '22023';
  END IF;
  IF v_ri IN ('ANULUAR', 'NUK_ERDHI') AND public._m33_paguar(v.id) > 0 THEN
    RAISE EXCEPTION 'Vizita ka pagesë. Anulo pagesën para se ta mbyllësh.' USING ERRCODE = 'P0001';
  END IF;

  IF p_veprimi = 'MBERRITI' THEN
    v_nr := public._m33_numri_i_radhes();
  END IF;

  BEGIN
    UPDATE public.vizitat_e_klinikes
    SET statusi = v_ri,
        radha_nr = coalesce(v_nr, radha_nr),
        radha_data = CASE WHEN p_veprimi = 'MBERRITI' THEN public._m33_sot() ELSE radha_data END,
        mberriti_me = CASE WHEN p_veprimi = 'MBERRITI' THEN now() ELSE mberriti_me END,
        nisi_me = CASE WHEN p_veprimi = 'FILLO' THEN now() ELSE nisi_me END,
        perfundoi_me = CASE WHEN p_veprimi = 'PERFUNDO' THEN now() ELSE perfundoi_me END,
        arsyeja = CASE WHEN p_veprimi = 'ANULO' THEN btrim(p_arsyeja) ELSE arsyeja END,
        ndryshuar_nga = auth.uid(), ndryshuar_me = now()
    WHERE id = p_vizita;
  EXCEPTION WHEN unique_violation THEN
    -- vk_nje_ne_vizite: nje pacient per mjek ne te njejten kohe.
    RAISE EXCEPTION 'Mjeku ka një vizitë të hapur. Përfundoje para se të thërrasësh tjetrin.' USING ERRCODE = 'P0001';
  END;
  RETURN v_ri;
END;
$$;

CREATE OR REPLACE FUNCTION public.recepsioni_paguaj(p_vizita uuid, p_shuma numeric, p_menyra text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.vizitat_e_klinikes;
  v_mbetja numeric;
  p public.pagesat_e_klinikes;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['RECEPTIONIST']);
  -- Kycja e rreshtit: dy pagesa njekohesisht nuk e kalojne shumen.
  SELECT * INTO v FROM public.vizitat_e_klinikes WHERE id = p_vizita FOR UPDATE;
  IF NOT FOUND OR v.statusi IN ('ANULUAR', 'NUK_ERDHI') THEN
    RAISE EXCEPTION 'Për këtë vizitë nuk regjistrohet pagesë.' USING ERRCODE = 'P0001';
  END IF;
  IF p_menyra IS NULL OR p_menyra NOT IN ('KESH', 'KARTELE', 'TRANSFER', 'SIGURIM') THEN
    RAISE EXCEPTION 'Zgjidh mënyrën e pagesës.' USING ERRCODE = '22023';
  END IF;
  IF p_shuma IS NULL OR p_shuma <= 0 OR p_shuma <> round(p_shuma, 2) THEN
    RAISE EXCEPTION 'Shuma nuk është e saktë.' USING ERRCODE = '22023';
  END IF;
  v_mbetja := v.cmimi - public._m33_paguar(v.id);
  IF p_shuma > v_mbetja THEN
    RAISE EXCEPTION 'Shuma është më e madhe se mbetja (% €).', v_mbetja USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.pagesat_e_klinikes (vizita_id, shuma, menyra, marre_nga)
  VALUES (v.id, p_shuma, p_menyra, auth.uid()) RETURNING * INTO p;
  -- Ndryshon edhe viziten, qe ekranet e tjera te rifreskohen live.
  UPDATE public.vizitat_e_klinikes SET ndryshuar_nga = auth.uid(), ndryshuar_me = now() WHERE id = v.id;
  RETURN jsonb_build_object('id', p.id, 'numri', p.numri, 'marre_me', p.marre_me, 'mbetja', v_mbetja - p_shuma);
END;
$$;

CREATE OR REPLACE FUNCTION public.recepsioni_anulo_pagesen(p_pagesa uuid, p_arsyeja text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  p public.pagesat_e_klinikes;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['RECEPTIONIST']);
  IF char_length(btrim(coalesce(p_arsyeja, ''))) NOT BETWEEN 3 AND 200 THEN
    RAISE EXCEPTION 'Shkruaj arsyen (3 deri në 200 shenja).' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO p FROM public.pagesat_e_klinikes WHERE id = p_pagesa FOR UPDATE;
  IF NOT FOUND OR p.anuluar_me IS NOT NULL THEN
    RAISE EXCEPTION 'Kjo pagesë është anuluar ose nuk ekziston.' USING ERRCODE = 'P0001';
  END IF;
  IF (p.marre_me AT TIME ZONE 'Europe/Belgrade')::date <> public._m33_sot() THEN
    RAISE EXCEPTION 'Vetëm pagesat e sotme anulohen nga recepsioni.' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.pagesat_e_klinikes
  SET anuluar_me = now(), anuluar_nga = auth.uid(), arsyeja_anulimit = btrim(p_arsyeja) WHERE id = p.id;
  UPDATE public.vizitat_e_klinikes SET ndryshuar_nga = auth.uid(), ndryshuar_me = now() WHERE id = p.vizita_id;
  -- Pa emer pacienti ne auditim.
  PERFORM public._m23_shkruaj('PAGESA_ANULUAR', p.id, jsonb_build_object('numri', p.numri, 'shuma', p.shuma, 'menyra', p.menyra));
END;
$$;

-- ---------------------------------------------------------------
-- 6. Mjeku: pacientet e vet te sotem nga recepsioni
-- ---------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.mjeku_vizitat_e_klinikes()
RETURNS TABLE (
  id uuid, klienti text, mosha integer, sherbimi text, statusi text, pa_termin boolean,
  fillon_me timestamptz, radha_nr integer, mberriti_me timestamptz, nisi_me timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['DOCTOR']);
  RETURN QUERY
  SELECT v.id, k.emri || ' ' || k.mbiemri, extract(year FROM age(public._m33_sot(), k.datelindja))::integer,
         s.emri, v.statusi, v.pa_termin, v.fillon_me, v.radha_nr, v.mberriti_me, v.nisi_me
  FROM public.vizitat_e_klinikes v
  JOIN public.klientet_e_klinikes k ON k.id = v.klienti_id
  JOIN public.sherbimet_e_klinikes s ON s.id = v.sherbimi_id
  WHERE v.mjeku_id = auth.uid()
    AND (((v.fillon_me AT TIME ZONE 'Europe/Belgrade')::date = public._m33_sot()
          AND v.statusi IN ('E_CAKTUAR', 'NE_PRITJE'))
         -- Nje vizite e mbetur hapur nga dje duhet te mund te mbyllet.
         OR v.statusi = 'NE_VIZITE')
  ORDER BY CASE v.statusi WHEN 'NE_VIZITE' THEN 0 WHEN 'NE_PRITJE' THEN 1 ELSE 2 END,
           v.mberriti_me NULLS LAST, v.fillon_me;
END;
$$;

-- ---------------------------------------------------------------
-- 7. Administratori: sherbimet, cmimet dhe lloji i institucionit
-- ---------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.admin_klinika()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
  RETURN jsonb_build_object(
    'publik', public._m18_cilesimi_aktiv('institucion_publik'),
    'sherbimet', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', id, 'emri', emri, 'cmimi', cmimi, 'aktiv', aktiv, 'demo', demo)
                       ORDER BY aktiv DESC, emri)
      FROM public.sherbimet_e_klinikes), '[]'::jsonb));
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_ruaj_sherbimin(p_id uuid, p_emri text, p_cmimi numeric, p_aktiv boolean DEFAULT true)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id uuid;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
  IF char_length(btrim(coalesce(p_emri, ''))) NOT BETWEEN 2 AND 80 THEN
    RAISE EXCEPTION 'Shkruaj emrin e shërbimit.' USING ERRCODE = '22023';
  END IF;
  IF p_cmimi IS NULL OR p_cmimi < 0 OR p_cmimi > 100000 OR p_cmimi <> round(p_cmimi, 2) THEN
    RAISE EXCEPTION 'Çmimi nuk është i saktë.' USING ERRCODE = '22023';
  END IF;
  IF p_id IS NULL THEN
    INSERT INTO public.sherbimet_e_klinikes (emri, cmimi, aktiv)
    VALUES (btrim(p_emri), p_cmimi, coalesce(p_aktiv, true)) RETURNING id INTO v_id;
  ELSE
    -- Vlera e vendosur nga administratori e heq shenjen DEMO (si ne M18).
    UPDATE public.sherbimet_e_klinikes
    SET emri = btrim(p_emri), cmimi = p_cmimi, aktiv = coalesce(p_aktiv, true), demo = false, ndryshuar_me = now()
    WHERE id = p_id RETURNING id INTO v_id;
    IF v_id IS NULL THEN
      RAISE EXCEPTION 'Shërbimi nuk u gjet.' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  PERFORM public._m23_shkruaj('SHERBIMI_RUAJTUR', v_id,
    jsonb_build_object('emri', btrim(p_emri), 'cmimi', p_cmimi, 'aktiv', coalesce(p_aktiv, true)));
  RETURN v_id;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'Ky shërbim ekziston.' USING ERRCODE = 'P0001';
END;
$$;

-- ---------------------------------------------------------------
-- 8. Qendra e administrimit (M23): e njejta logjike, tani edhe me RECEPTIONIST
-- ---------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.ndrysho_rolin(p_perdoruesi uuid, p_roli text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tani text;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
  IF p_perdoruesi = auth.uid() THEN
    RAISE EXCEPTION 'Nuk mund ta ndryshosh rolin tënd.' USING ERRCODE = '42501';
  END IF;
  IF p_roli IS NULL OR p_roli NOT IN ('DOCTOR', 'NURSE', 'HEAD_NURSE', 'CLEANER', 'RECEPTIONIST') THEN
    RAISE EXCEPTION 'Ky rol nuk jepet nga aplikacioni.' USING ERRCODE = '42501';
  END IF;
  SELECT role::text INTO v_tani FROM public.user_roles WHERE user_id = p_perdoruesi FOR UPDATE;
  IF v_tani IS NULL OR v_tani NOT IN ('DOCTOR', 'NURSE', 'HEAD_NURSE', 'CLEANER', 'RECEPTIONIST') THEN
    RAISE EXCEPTION 'Roli i kësaj llogarie nuk ndryshohet nga aplikacioni.' USING ERRCODE = '42501';
  END IF;
  IF v_tani = p_roli THEN
    RETURN;
  END IF;
  -- Literal i formatuar: vlen si per kolonen enum app_role, si per text.
  EXECUTE format('UPDATE public.user_roles SET role = %L WHERE user_id = %L', p_roli, p_perdoruesi);
END;
$$;

CREATE OR REPLACE FUNCTION public.caktivizo_llogarine(p_perdoruesi uuid, p_arsyeja text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_roli text;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
  IF p_perdoruesi = auth.uid() THEN
    RAISE EXCEPTION 'Nuk mund ta çaktivizosh llogarinë tënde.' USING ERRCODE = '42501';
  END IF;
  SELECT role::text INTO v_roli FROM public.user_roles WHERE user_id = p_perdoruesi;
  IF v_roli IS NULL OR v_roli NOT IN ('DOCTOR', 'NURSE', 'HEAD_NURSE', 'CLEANER', 'RECEPTIONIST') THEN
    RAISE EXCEPTION 'Vetëm llogaritë e stafit çaktivizohen nga aplikacioni.' USING ERRCODE = '42501';
  END IF;
  IF char_length(btrim(coalesce(p_arsyeja, ''))) NOT BETWEEN 3 AND 200 THEN
    RAISE EXCEPTION 'Shkruaj arsyen (3 deri në 200 shenja).' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.llogarite_e_caktivizuara (user_id, arsyeja, caktivizuar_nga)
  VALUES (p_perdoruesi, btrim(p_arsyeja), auth.uid())
  ON CONFLICT (user_id) DO NOTHING;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_ngarkesa(p_reparti uuid DEFAULT NULL)
RETURNS TABLE (
  user_id uuid, emri text, roli text, reparti_id uuid, reparti text, disponueshmeria text,
  aktive boolean, arsyeja text, licenca text, ne_pune integer, kryer_7d integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
  RETURN QUERY
  SELECT r.user_id,
         public._m23_emri(r.user_id),
         r.role::text,
         p.reparti_id,
         l.emri,
         d.statusi,
         c.user_id IS NULL,
         c.arsyeja,
         public._m23_statusi_i_licences(r.user_id, r.role::text),
         (CASE r.role::text
           WHEN 'DOCTOR' THEN (
             SELECT count(*) FROM public.task_escalations e
             WHERE e.mjeku_id = r.user_id AND e.statusi IN ('PENDING_REVIEW', 'ACCEPTED'))
           WHEN 'CLEANER' THEN (
             SELECT count(*) FROM public.kerkesat_pastrimit k
             WHERE k.marre_nga = r.user_id AND k.statusi = 'ne_proces')
           WHEN 'RECEPTIONIST' THEN 0
           ELSE (
             SELECT count(*) FROM public.service_requests s
             WHERE s.infermieri_id = r.user_id
               AND s.statusi IN ('ACCEPTED', 'IN_PROGRESS', 'FOLLOW_UP', 'ESCALATED', 'DOCTOR_RESPONDED'))
             + (SELECT count(*) FROM public.detyrat_e_kujdesit t
                WHERE coalesce(t.pranuar_nga, t.caktuar_te) = r.user_id AND t.statusi IN ('KRIJUAR', 'PRANUAR'))
         END)::integer,
         (CASE r.role::text
           WHEN 'DOCTOR' THEN (
             SELECT count(*) FROM public.doctor_responses x
             WHERE x.mjeku_id = r.user_id AND x.krijuar_me > now() - interval '7 days')
           WHEN 'CLEANER' THEN (
             SELECT count(*) FROM public.kerkesat_pastrimit k
             WHERE k.marre_nga = r.user_id AND k.perfunduar_me > now() - interval '7 days')
           -- Recepsioni: vizitat e regjistruara ne 7 dite.
           WHEN 'RECEPTIONIST' THEN (
             SELECT count(*) FROM public.vizitat_e_klinikes vk
             WHERE vk.krijuar_nga = r.user_id AND vk.krijuar_me > now() - interval '7 days')
           ELSE (
             SELECT count(*) FROM public.task_status_history h
             WHERE h.aktori_id = r.user_id AND h.statusi_ri = 'COMPLETED' AND h.ndodhur_me > now() - interval '7 days')
             + (SELECT count(*) FROM public.detyrat_e_kujdesit t
                WHERE t.pranuar_nga = r.user_id AND t.statusi = 'KRYER' AND t.mbyllur_me > now() - interval '7 days')
         END)::integer
  FROM public.user_roles r
  LEFT JOIN public.staff_profiles p ON p.user_id = r.user_id
  LEFT JOIN public.lokacionet l ON l.id = p.reparti_id
  LEFT JOIN public.disponueshmeria d ON d.user_id = r.user_id
  LEFT JOIN public.llogarite_e_caktivizuara c ON c.user_id = r.user_id
  WHERE r.role::text IN ('DOCTOR', 'NURSE', 'HEAD_NURSE', 'CLEANER', 'RECEPTIONIST')
    AND (p_reparti IS NULL OR p.reparti_id = p_reparti)
  ORDER BY r.role::text, p.mbiemri NULLS LAST, p.emri;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_pasqyra(p_reparti uuid DEFAULT NULL, p_nga timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v jsonb;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);

  WITH stafi AS (
    SELECT r.user_id, r.role::text AS roli, d.statusi AS disp,
           public._m22_licenca_vlen(r.user_id) AS lejohet,
           EXISTS (SELECT 1 FROM public.llogarite_e_caktivizuara c WHERE c.user_id = r.user_id) AS caktivizuar,
           public._m23_statusi_i_licences(r.user_id, r.role::text) AS licenca
    FROM public.user_roles r
    LEFT JOIN public.staff_profiles p ON p.user_id = r.user_id
    LEFT JOIN public.disponueshmeria d ON d.user_id = r.user_id
    WHERE r.role::text IN ('DOCTOR', 'NURSE', 'HEAD_NURSE', 'CLEANER', 'RECEPTIONIST')
      AND (p_reparti IS NULL OR p.reparti_id = p_reparti)
  ),
  kr AS (
    SELECT sr.*, public._m23_reparti_i_kerkeses(sr.dhoma_id, sr.hospitalizimi_id) AS reparti_id,
           EXISTS (
             SELECT 1 FROM public.rregullat_e_eskalimit g
             WHERE g.kategoria = sr.kategoria AND g.aktiv
               AND sr.statusi = 'PENDING' AND sr.krijuar_me < now() - make_interval(mins => g.minuta)
           ) AS me_vonese
    FROM public.service_requests sr
  ),
  krf AS (SELECT * FROM kr WHERE p_reparti IS NULL OR kr.reparti_id = p_reparti),
  kp AS (
    SELECT k.*, l.prind_id AS reparti_id
    FROM public.kerkesat_pastrimit k
    LEFT JOIN public.lokacionet l ON l.id = k.dhoma_id
    WHERE k.burimi <> 'PASTRUES' AND (p_reparti IS NULL OR l.prind_id = p_reparti)
  ),
  dh AS (
    SELECT d.statusi FROM public.dhomat_me_status() d
    JOIN public.lokacionet l ON l.id = d.id
    WHERE p_reparti IS NULL OR l.prind_id = p_reparti
  )
  SELECT jsonb_build_object(
    'stafi', jsonb_build_object(
      'mjeket', (SELECT count(*) FROM stafi WHERE roli = 'DOCTOR'),
      'mjeket_aktive', (SELECT count(*) FROM stafi WHERE roli = 'DOCTOR' AND lejohet),
      'infermieret', (SELECT count(*) FROM stafi WHERE roli = 'NURSE'),
      'infermieret_aktive', (SELECT count(*) FROM stafi WHERE roli = 'NURSE' AND lejohet),
      'kryeinfermieret', (SELECT count(*) FROM stafi WHERE roli = 'HEAD_NURSE'),
      'kryeinfermieret_aktive', (SELECT count(*) FROM stafi WHERE roli = 'HEAD_NURSE' AND lejohet),
      'pastruesit', (SELECT count(*) FROM stafi WHERE roli = 'CLEANER'),
      'pastruesit_aktive', (SELECT count(*) FROM stafi WHERE roli = 'CLEANER' AND lejohet),
      'recepsionistet', (SELECT count(*) FROM stafi WHERE roli = 'RECEPTIONIST'),
      'recepsionistet_aktive', (SELECT count(*) FROM stafi WHERE roli = 'RECEPTIONIST' AND lejohet),
      'te_lire', (SELECT count(*) FROM stafi WHERE disp = 'I_LIRE' AND lejohet),
      'te_zene', (SELECT count(*) FROM stafi WHERE disp = 'I_ZENE' AND lejohet),
      'ne_pushim', (SELECT count(*) FROM stafi WHERE disp = 'NE_PUSHIM' AND lejohet),
      'jashte_sherbimit', (SELECT count(*) FROM stafi WHERE disp = 'JASHTE_SHERBIMIT'),
      'caktivizuar', (SELECT count(*) FROM stafi WHERE caktivizuar),
      'licenca_pa_vlere', (SELECT count(*) FROM stafi WHERE licenca IN ('MUNGON', 'SKADUAR')),
      'licenca_skadon', (SELECT count(*) FROM stafi WHERE licenca = 'SKADON')
    ),
    'kerkesat', jsonb_build_object(
      'pa_caktuar', (SELECT count(*) FROM krf WHERE statusi = 'PENDING'),
      'pranuar', (SELECT count(*) FROM krf WHERE statusi = 'ACCEPTED'),
      'ne_proces', (SELECT count(*) FROM krf WHERE statusi IN ('IN_PROGRESS', 'FOLLOW_UP')),
      'te_eskaluara', (SELECT count(*) FROM krf WHERE statusi IN ('ESCALATED', 'DOCTOR_RESPONDED')),
      'me_vonese', (SELECT count(*) FROM krf WHERE me_vonese),
      'urgjente', (SELECT count(*) FROM krf WHERE prioriteti = 'larte' AND statusi NOT IN ('COMPLETED', 'CANCELLED')),
      'te_reja', (SELECT count(*) FROM krf WHERE p_nga IS NULL OR krijuar_me >= p_nga),
      'perfunduar', (SELECT count(*) FROM krf WHERE statusi = 'COMPLETED' AND (p_nga IS NULL OR perditesuar_me >= p_nga)),
      'anuluar', (SELECT count(*) FROM krf WHERE statusi = 'CANCELLED' AND (p_nga IS NULL OR perditesuar_me >= p_nga))
    ),
    'pastrimi', jsonb_build_object(
      'ne_pritje', (SELECT count(*) FROM kp WHERE statusi = 'ne_pritje'),
      'marre', (SELECT count(*) FROM kp WHERE statusi = 'ne_proces' AND filluar_me IS NULL),
      'ne_pastrim', (SELECT count(*) FROM kp WHERE statusi = 'ne_proces' AND filluar_me IS NOT NULL),
      'per_inspektim', (SELECT count(*) FROM kp WHERE statusi = 'perfunduar' AND kerkon_inspektim AND inspektuar_me IS NULL),
      'verifikuar', (SELECT count(*) FROM kp WHERE inspektimi_ok IS TRUE AND (p_nga IS NULL OR inspektuar_me >= p_nga)),
      'perfunduar', (SELECT count(*) FROM kp WHERE statusi = 'perfunduar' AND (p_nga IS NULL OR perfunduar_me >= p_nga))
    ),
    'dhomat', jsonb_build_object(
      'gjithsej', (SELECT count(*) FROM dh),
      'e_zene', (SELECT count(*) FROM dh WHERE statusi = 'E_ZENE'),
      'e_gatshme', (SELECT count(*) FROM dh WHERE statusi = 'E_GATSHME'),
      'per_pastrim', (SELECT count(*) FROM dh WHERE statusi = 'PER_PASTRIM'),
      'ne_pastrim', (SELECT count(*) FROM dh WHERE statusi = 'NE_PASTRIM'),
      'per_inspektim', (SELECT count(*) FROM dh WHERE statusi = 'PER_INSPEKTIM')
    ),
    'pacientet_aktive', (
      SELECT count(*) FROM public.hospitalizimet h
      LEFT JOIN public.lokacionet l ON l.id = h.dhoma_id
      WHERE h.statusi = 'AKTIV' AND (p_reparti IS NULL OR l.prind_id = p_reparti)
    ),
    'sinjale_iot', (
      SELECT count(*) FROM public.sinjalet_iot s
      JOIN public.pajisjet_iot p ON p.id = s.pajisja_id AND p.aktive
      JOIN public.lokacionet l ON l.id = p.lokacioni_id
      WHERE s.statusi = 'HAPUR' AND (p_reparti IS NULL OR l.prind_id = p_reparti)
    ),
    'perditesuar_me', now()
  ) INTO v;

  RETURN v;
END;
$$;

-- ---------------------------------------------------------------
-- 9. Te drejtat
-- ---------------------------------------------------------------

REVOKE ALL ON FUNCTION
  public._m33_mbro_institucionin(), public._m33_sot(), public._m33_i_zene(uuid, timestamptz, timestamptz, uuid),
  public._m33_pa_perplasje(), public._m33_paguar(uuid), public._m33_vizita_json(public.vizitat_e_klinikes),
  public._m33_numri_i_radhes(), public._m33_kontrollo_mjekun(uuid)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
  public.vendos_institucionin(boolean), public.recepsioni_oret(uuid, date), public.recepsioni_dita(date),
  public.recepsioni_kerko_kliente(text), public.recepsioni_klienti(uuid), public.recepsioni_arka(date),
  public.recepsioni_ruaj_klientin(uuid, text, text, text, date),
  public.recepsioni_cakto(uuid, uuid, uuid, timestamptz), public.recepsioni_zhvendos(uuid, uuid, timestamptz),
  public.vizita_veprim(uuid, text, text), public.recepsioni_paguaj(uuid, numeric, text),
  public.recepsioni_anulo_pagesen(uuid, text), public.mjeku_vizitat_e_klinikes(), public.admin_klinika(),
  public.admin_ruaj_sherbimin(uuid, text, numeric, boolean)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.vendos_institucionin(boolean), public.recepsioni_oret(uuid, date), public.recepsioni_dita(date),
  public.recepsioni_kerko_kliente(text), public.recepsioni_klienti(uuid), public.recepsioni_arka(date),
  public.recepsioni_ruaj_klientin(uuid, text, text, text, date),
  public.recepsioni_cakto(uuid, uuid, uuid, timestamptz), public.recepsioni_zhvendos(uuid, uuid, timestamptz),
  public.vizita_veprim(uuid, text, text), public.recepsioni_paguaj(uuid, numeric, text),
  public.recepsioni_anulo_pagesen(uuid, text), public.mjeku_vizitat_e_klinikes(), public.admin_klinika(),
  public.admin_ruaj_sherbimin(uuid, text, numeric, boolean)
TO authenticated;

COMMIT;
