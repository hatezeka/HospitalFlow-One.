-- HospitalFlow One — M15: vendimet V-1, V-2, V-4 dhe N3 (miratuar nga ekipi me 15.12.2026)
--
-- V-1 Dokumentimi nga mjeku: raporti (anamneza, ekzaminimi, diagnoza, plani) dhe
--     urdhri i terapise shkruhen VETEM nga mjeku me tekst te lire. Aplikacioni nuk
--     sugjeron, nuk ka katalog barnash, nuk kontrollon alergji/nderveprime dhe nuk
--     merr vendime. Urdhri krijon detyren e infermieres; administrimi = mbyllja e
--     detyres (KRYER / NUK_U_KRYE me shenim). Demo, pa validim klinik.
-- V-2 Radha e perbashket e pastrimit: kerkesat nga pacienti dhe nga stafi i kujdesit
--     i shohin te gjithe pastruesit; njeri e merr dhe e kryen. Kerkesat qe pastruesi
--     krijon vete mbeten si ne J6 (vetem te vetat).
-- V-4 Ndihma urgjente: kerkese me prioritet te larte per te gjitha infermieret.
--     Nuk zevendeson zilen e shtratit ose 112; pa afate automatike.
-- N3 Njoftimet push: token-et e pajisjeve dhe nje "outbox" qe e zbraz funksioni
--     `dergo-njoftimet` (Expo Push Service). Teksti eshte i pergjithshem: pa emra,
--     kode pacientesh, dhoma apo te dhena klinike (lock screen).

BEGIN;

-- =====================================================================
-- V-1. Raportet mjekesore
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.raportet_mjekesore (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hospitalizimi_id   uuid NOT NULL REFERENCES public.hospitalizimet (id),
  mjeku_id           uuid NOT NULL REFERENCES auth.users (id),
  anamneza           text NOT NULL DEFAULT '',
  ekzaminimi         text NOT NULL DEFAULT '',
  diagnoza           text NOT NULL DEFAULT '',
  plani              text NOT NULL DEFAULT '',
  statusi            text NOT NULL DEFAULT 'DRAFT',
  korrigjon_id       uuid REFERENCES public.raportet_mjekesore (id),
  ndare_me_pacientin boolean NOT NULL DEFAULT false,
  krijuar_me         timestamptz NOT NULL DEFAULT now(),
  perditesuar_me     timestamptz NOT NULL DEFAULT now(),
  konfirmuar_me      timestamptz,
  CONSTRAINT rm_statusi CHECK (statusi IN ('DRAFT', 'KONFIRMUAR')),
  CONSTRAINT rm_gjatesia CHECK (
    char_length(anamneza) <= 4000 AND char_length(ekzaminimi) <= 4000
    AND char_length(diagnoza) <= 1000 AND char_length(plani) <= 4000
  ),
  CONSTRAINT rm_konfirmimi CHECK ((statusi = 'KONFIRMUAR') = (konfirmuar_me IS NOT NULL)),
  CONSTRAINT rm_ndarja CHECK (NOT ndare_me_pacientin OR statusi = 'KONFIRMUAR')
);
CREATE INDEX IF NOT EXISTS rm_hospitalizimi_idx ON public.raportet_mjekesore (hospitalizimi_id, krijuar_me DESC);
ALTER TABLE public.raportet_mjekesore ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.raportet_mjekesore FROM PUBLIC, anon, authenticated;

-- Krijon ose perditeson draftin e mjekut. Raporti i konfirmuar nuk ndryshon me:
-- korrigjimi behet me raport te ri qe i referohet (`p_korrigjon`).
CREATE OR REPLACE FUNCTION public.ruaj_raportin(
  p_hospitalizimi uuid,
  p_raporti uuid DEFAULT NULL,
  p_anamneza text DEFAULT '',
  p_ekzaminimi text DEFAULT '',
  p_diagnoza text DEFAULT '',
  p_plani text DEFAULT '',
  p_korrigjon uuid DEFAULT NULL
)
RETURNS public.raportet_mjekesore
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.raportet_mjekesore;
BEGIN
  PERFORM public._m11_kerko_qasjen(p_hospitalizimi, ARRAY['DOCTOR']);

  IF p_raporti IS NULL THEN
    IF p_korrigjon IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.raportet_mjekesore
      WHERE id = p_korrigjon AND hospitalizimi_id = p_hospitalizimi AND statusi = 'KONFIRMUAR'
    ) THEN
      RAISE EXCEPTION 'Mund të korrigjohet vetëm një raport i konfirmuar i këtij pacienti.' USING ERRCODE = 'P0001';
    END IF;
    BEGIN
      INSERT INTO public.raportet_mjekesore (hospitalizimi_id, mjeku_id, anamneza, ekzaminimi, diagnoza, plani, korrigjon_id)
      VALUES (p_hospitalizimi, auth.uid(), btrim(coalesce(p_anamneza, '')), btrim(coalesce(p_ekzaminimi, '')),
              btrim(coalesce(p_diagnoza, '')), btrim(coalesce(p_plani, '')), p_korrigjon)
      RETURNING * INTO v;
    EXCEPTION WHEN check_violation THEN
      RAISE EXCEPTION 'Teksti është shumë i gjatë (diagnoza deri në 1000, të tjerat deri në 4000 shkronja).' USING ERRCODE = 'P0001';
    END;
    RETURN v;
  END IF;

  SELECT * INTO v FROM public.raportet_mjekesore
  WHERE id = p_raporti AND hospitalizimi_id = p_hospitalizimi AND mjeku_id = auth.uid() AND statusi = 'DRAFT'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Drafti nuk u gjet.' USING ERRCODE = 'P0002';
  END IF;
  BEGIN
    UPDATE public.raportet_mjekesore
    SET anamneza = btrim(coalesce(p_anamneza, '')), ekzaminimi = btrim(coalesce(p_ekzaminimi, '')),
        diagnoza = btrim(coalesce(p_diagnoza, '')), plani = btrim(coalesce(p_plani, '')), perditesuar_me = now()
    WHERE id = p_raporti RETURNING * INTO v;
  EXCEPTION WHEN check_violation THEN
    RAISE EXCEPTION 'Teksti është shumë i gjatë (diagnoza deri në 1000, të tjerat deri në 4000 shkronja).' USING ERRCODE = 'P0001';
  END;
  RETURN v;
END;
$$;

-- Konfirmimi elektronik: kush (mjeku_id) dhe kur (konfirmuar_me). Pas tij raporti nuk ndryshon.
CREATE OR REPLACE FUNCTION public.konfirmo_raportin(p_raporti uuid)
RETURNS public.raportet_mjekesore
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.raportet_mjekesore;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['DOCTOR']);
  SELECT * INTO v FROM public.raportet_mjekesore WHERE id = p_raporti AND mjeku_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Raporti nuk u gjet.' USING ERRCODE = 'P0002';
  END IF;
  IF v.statusi = 'KONFIRMUAR' THEN
    RETURN v;
  END IF;
  PERFORM public._m11_kerko_qasjen(v.hospitalizimi_id, ARRAY['DOCTOR']);
  IF char_length(v.diagnoza) < 3 AND char_length(v.plani) < 3 THEN
    RAISE EXCEPTION 'Plotëso të paktën diagnozën ose planin para konfirmimit.' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.raportet_mjekesore SET statusi = 'KONFIRMUAR', konfirmuar_me = now(), perditesuar_me = now()
  WHERE id = p_raporti RETURNING * INTO v;
  RETURN v;
END;
$$;

CREATE OR REPLACE FUNCTION public.fshi_draftin(p_raporti uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['DOCTOR']);
  DELETE FROM public.raportet_mjekesore WHERE id = p_raporti AND mjeku_id = auth.uid() AND statusi = 'DRAFT';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Drafti nuk u gjet.' USING ERRCODE = 'P0002';
  END IF;
END;
$$;

-- Pacienti sheh vetem ate qe mjeku e lëshon shprehimisht.
CREATE OR REPLACE FUNCTION public.ndaj_raportin_me_pacientin(p_raporti uuid, p_po boolean)
RETURNS public.raportet_mjekesore
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.raportet_mjekesore;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['DOCTOR']);
  UPDATE public.raportet_mjekesore SET ndare_me_pacientin = coalesce(p_po, false)
  WHERE id = p_raporti AND mjeku_id = auth.uid() AND statusi = 'KONFIRMUAR'
  RETURNING * INTO v;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Mund të ndahet vetëm një raport i konfirmuar që e ke shkruar vetë.' USING ERRCODE = 'P0001';
  END IF;
  RETURN v;
END;
$$;

-- Stafi me qasje: te gjitha raportet e konfirmuara + draftet e mia.
CREATE OR REPLACE FUNCTION public.raportet_e_hospitalizimit(p_hospitalizimi uuid)
RETURNS TABLE (
  id uuid, mjeku text, eshte_imi boolean, statusi text, anamneza text, ekzaminimi text, diagnoza text, plani text,
  korrigjon_id uuid, ndare_me_pacientin boolean, krijuar_me timestamptz, perditesuar_me timestamptz, konfirmuar_me timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR']);
  IF NOT public._m11_qasja(p_hospitalizimi) THEN
    RAISE EXCEPTION 'Nuk ke qasje në këtë pacient.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT r.id, public._m10_emri_i_plote(r.mjeku_id), r.mjeku_id = auth.uid(), r.statusi, r.anamneza, r.ekzaminimi,
         r.diagnoza, r.plani, r.korrigjon_id, r.ndare_me_pacientin, r.krijuar_me, r.perditesuar_me, r.konfirmuar_me
  FROM public.raportet_mjekesore r
  WHERE r.hospitalizimi_id = p_hospitalizimi
    AND (r.statusi = 'KONFIRMUAR' OR r.mjeku_id = auth.uid())
  ORDER BY coalesce(r.konfirmuar_me, r.perditesuar_me) DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.raportet_e_mia()
RETURNS TABLE (id uuid, mjeku text, konfirmuar_me timestamptz, anamneza text, ekzaminimi text, diagnoza text, plani text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_h public.hospitalizimet;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['PATIENT']);
  v_h := public._m10_hospitalizimi_im();
  IF v_h.id IS NULL THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT r.id, public._m10_emri_i_shkurter(r.mjeku_id), r.konfirmuar_me, r.anamneza, r.ekzaminimi, r.diagnoza, r.plani
  FROM public.raportet_mjekesore r
  WHERE r.hospitalizimi_id = v_h.id AND r.statusi = 'KONFIRMUAR' AND r.ndare_me_pacientin
  ORDER BY r.konfirmuar_me DESC;
END;
$$;

-- =====================================================================
-- V-1. Urdhrat e terapise (te shkruar nga mjeku) → detyrat e infermieres
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.urdhrat_e_terapise (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hospitalizimi_id      uuid NOT NULL REFERENCES public.hospitalizimet (id),
  mjeku_id              uuid NOT NULL REFERENCES auth.users (id),
  preparati             text NOT NULL,
  doza                  text NOT NULL,
  rruga                 text NOT NULL,
  cdo_ore               smallint,
  udhezimet             text,
  fillon_me             timestamptz NOT NULL DEFAULT now(),
  deri_me               timestamptz,
  statusi               text NOT NULL DEFAULT 'AKTIV',
  nderprere_nga         uuid REFERENCES auth.users (id),
  nderprere_me          timestamptz,
  arsyeja_e_nderprerjes text,
  kontrolli_id          uuid REFERENCES public.kontrollet_e_perseritura (id),
  detyra_id             uuid REFERENCES public.detyrat_e_kujdesit (id),
  ndare_me_pacientin    boolean NOT NULL DEFAULT false,
  krijuar_me            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ut_preparati CHECK (char_length(btrim(preparati)) BETWEEN 2 AND 120),
  CONSTRAINT ut_doza CHECK (char_length(btrim(doza)) BETWEEN 1 AND 60),
  CONSTRAINT ut_rruga CHECK (char_length(btrim(rruga)) BETWEEN 1 AND 40),
  CONSTRAINT ut_cdo_ore CHECK (cdo_ore IS NULL OR cdo_ore BETWEEN 1 AND 24),
  CONSTRAINT ut_udhezimet CHECK (udhezimet IS NULL OR char_length(udhezimet) <= 300),
  CONSTRAINT ut_statusi CHECK (statusi IN ('AKTIV', 'NDERPRERE')),
  CONSTRAINT ut_nderprerja CHECK ((statusi = 'NDERPRERE') = (nderprere_me IS NOT NULL)),
  CONSTRAINT ut_arsyeja CHECK (arsyeja_e_nderprerjes IS NULL OR char_length(arsyeja_e_nderprerjes) <= 300),
  CONSTRAINT ut_detyra CHECK ((cdo_ore IS NULL) = (kontrolli_id IS NULL))
);
CREATE INDEX IF NOT EXISTS ut_hospitalizimi_idx ON public.urdhrat_e_terapise (hospitalizimi_id, krijuar_me DESC);
ALTER TABLE public.urdhrat_e_terapise ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.urdhrat_e_terapise FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.urdhero_terapine(
  p_hospitalizimi uuid,
  p_preparati text,
  p_doza text,
  p_rruga text,
  p_cdo_ore integer DEFAULT NULL,
  p_udhezimet text DEFAULT NULL,
  p_fillon_me timestamptz DEFAULT NULL,
  p_deri_me timestamptz DEFAULT NULL
)
RETURNS public.urdhrat_e_terapise
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.urdhrat_e_terapise;
  v_fillon timestamptz := coalesce(p_fillon_me, now());
  v_pershkrimi text;
  v_kontrolli uuid;
  v_detyra uuid;
BEGIN
  PERFORM public._m11_kerko_qasjen(p_hospitalizimi, ARRAY['DOCTOR']);
  IF v_fillon < now() - interval '1 hour' OR v_fillon > now() + interval '7 days' THEN
    RAISE EXCEPTION 'Fillimi duhet të jetë brenda 7 ditëve të ardhshme.' USING ERRCODE = 'P0001';
  END IF;
  IF p_deri_me IS NOT NULL AND p_deri_me <= greatest(v_fillon, now()) THEN
    RAISE EXCEPTION 'Data e përfundimit duhet të jetë pas fillimit.' USING ERRCODE = 'P0001';
  END IF;

  v_pershkrimi := left(
    'Terapi: ' || btrim(coalesce(p_preparati, '')) || ' ' || btrim(coalesce(p_doza, '')) || ' (' || btrim(coalesce(p_rruga, '')) || ')'
    || coalesce(' — ' || nullif(btrim(p_udhezimet), ''), ''),
    500);

  IF p_cdo_ore IS NOT NULL THEN
    IF p_cdo_ore NOT BETWEEN 1 AND 24 THEN
      RAISE EXCEPTION 'Intervali duhet të jetë 1–24 orë.' USING ERRCODE = 'P0001';
    END IF;
    INSERT INTO public.kontrollet_e_perseritura (hospitalizimi_id, pershkrimi, prioriteti, cdo_ore, deri_me, krijuar_nga)
    VALUES (p_hospitalizimi, v_pershkrimi, 'normal', p_cdo_ore, p_deri_me, auth.uid())
    RETURNING id INTO v_kontrolli;
    INSERT INTO public.detyrat_e_kujdesit (hospitalizimi_id, lloji, pershkrimi, prioriteti, afati, krijuar_nga, kontrolli_id)
    VALUES (p_hospitalizimi, 'KONTROLL', v_pershkrimi, 'normal', v_fillon, auth.uid(), v_kontrolli)
    RETURNING id INTO v_detyra;
  ELSE
    INSERT INTO public.detyrat_e_kujdesit (hospitalizimi_id, lloji, pershkrimi, prioriteti, afati, krijuar_nga)
    VALUES (p_hospitalizimi, 'DETYRE', v_pershkrimi, 'normal', v_fillon, auth.uid())
    RETURNING id INTO v_detyra;
  END IF;
  PERFORM public._m11_historia_e_detyres(v_detyra, NULL, 'KRIJUAR', 'Urdhër terapie nga mjeku');

  BEGIN
    INSERT INTO public.urdhrat_e_terapise (
      hospitalizimi_id, mjeku_id, preparati, doza, rruga, cdo_ore, udhezimet, fillon_me, deri_me, kontrolli_id, detyra_id
    )
    VALUES (
      p_hospitalizimi, auth.uid(), btrim(p_preparati), btrim(p_doza), btrim(p_rruga), p_cdo_ore,
      nullif(btrim(p_udhezimet), ''), v_fillon, p_deri_me, v_kontrolli, CASE WHEN v_kontrolli IS NULL THEN v_detyra END
    )
    RETURNING * INTO v;
  EXCEPTION WHEN check_violation OR not_null_violation THEN
    RAISE EXCEPTION 'Plotëso preparatin (2–120), dozën (1–60) dhe rrugën (1–40); udhëzimet deri në 300 shkronja.' USING ERRCODE = 'P0001';
  END;

  PERFORM public._m15_njofto(public._m15_infermieret(p_hospitalizimi), 'Urdhër i ri', 'Mjeku ka shtuar një detyrë terapie.',
                             jsonb_build_object('lloji', 'detyre'));
  RETURN v;
END;
$$;

CREATE OR REPLACE FUNCTION public.nderpre_terapine(p_urdhri uuid, p_arsyeja text DEFAULT NULL)
RETURNS public.urdhrat_e_terapise
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.urdhrat_e_terapise;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['DOCTOR']);
  SELECT * INTO v FROM public.urdhrat_e_terapise WHERE id = p_urdhri FOR UPDATE;
  IF NOT FOUND OR NOT public._m11_qasja(v.hospitalizimi_id) THEN
    RAISE EXCEPTION 'Urdhri nuk u gjet.' USING ERRCODE = 'P0002';
  END IF;
  IF v.statusi = 'NDERPRERE' THEN
    RETURN v;
  END IF;
  IF p_arsyeja IS NOT NULL AND char_length(p_arsyeja) > 300 THEN
    RAISE EXCEPTION 'Arsyeja mund të ketë deri në 300 shkronja.' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.urdhrat_e_terapise
  SET statusi = 'NDERPRERE', nderprere_nga = auth.uid(), nderprere_me = now(),
      arsyeja_e_nderprerjes = nullif(btrim(p_arsyeja), '')
  WHERE id = p_urdhri RETURNING * INTO v;
  PERFORM public._m15_ndal_detyrat_e_urdhrit(v, 'Terapia u ndërpre nga mjeku');
  RETURN v;
END;
$$;

-- Ndalon kontrollin e perseritur dhe anulon detyren qe s'eshte pranuar ende.
CREATE OR REPLACE FUNCTION public._m15_ndal_detyrat_e_urdhrit(p_u public.urdhrat_e_terapise, p_shenim text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_u.kontrolli_id IS NOT NULL THEN
    UPDATE public.kontrollet_e_perseritura SET aktiv = false, ndalur_nga = auth.uid(), ndalur_me = now()
    WHERE id = p_u.kontrolli_id AND aktiv;
  END IF;
  WITH anuluar AS (
    UPDATE public.detyrat_e_kujdesit SET statusi = 'ANULUAR', mbyllur_nga = auth.uid(), mbyllur_me = now()
    WHERE statusi = 'KRIJUAR'
      AND ((p_u.kontrolli_id IS NOT NULL AND kontrolli_id = p_u.kontrolli_id) OR id = p_u.detyra_id)
    RETURNING id
  )
  INSERT INTO public.detyrat_historia (detyra_id, statusi_vjeter, statusi_ri, aktori_id, shenim)
  SELECT id, 'KRIJUAR', 'ANULUAR', auth.uid(), p_shenim FROM anuluar;
END;
$$;

CREATE OR REPLACE FUNCTION public.ndaj_terapine_me_pacientin(p_urdhri uuid, p_po boolean)
RETURNS public.urdhrat_e_terapise
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.urdhrat_e_terapise;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['DOCTOR']);
  UPDATE public.urdhrat_e_terapise SET ndare_me_pacientin = coalesce(p_po, false)
  WHERE id = p_urdhri AND mjeku_id = auth.uid()
  RETURNING * INTO v;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Mund të ndahet vetëm një urdhër që e ke shkruar vetë.' USING ERRCODE = 'P0001';
  END IF;
  RETURN v;
END;
$$;

-- Urdhrat me administrimet: KRYER / NUK_U_KRYE te detyrave te lidhura.
CREATE OR REPLACE FUNCTION public.terapite_e_hospitalizimit(p_hospitalizimi uuid)
RETURNS TABLE (
  id uuid, mjeku text, eshte_imi boolean, preparati text, doza text, rruga text, cdo_ore smallint, udhezimet text,
  fillon_me timestamptz, deri_me timestamptz, statusi text, nderprere_me timestamptz, arsyeja_e_nderprerjes text,
  ndare_me_pacientin boolean, krijuar_me timestamptz, dhene integer, pa_dhene integer, e_fundit timestamptz, e_radhes timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR']);
  IF NOT public._m11_qasja(p_hospitalizimi) THEN
    RAISE EXCEPTION 'Nuk ke qasje në këtë pacient.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT u.id, public._m10_emri_i_plote(u.mjeku_id), u.mjeku_id = auth.uid(), u.preparati, u.doza, u.rruga, u.cdo_ore,
         u.udhezimet, u.fillon_me, u.deri_me, u.statusi, u.nderprere_me, u.arsyeja_e_nderprerjes, u.ndare_me_pacientin,
         u.krijuar_me,
         (count(d.id) FILTER (WHERE d.statusi = 'KRYER'))::integer,
         (count(d.id) FILTER (WHERE d.statusi = 'NUK_U_KRYE'))::integer,
         max(d.mbyllur_me) FILTER (WHERE d.statusi = 'KRYER'),
         min(d.afati) FILTER (WHERE d.statusi IN ('KRIJUAR', 'PRANUAR'))
  FROM public.urdhrat_e_terapise u
  LEFT JOIN public.detyrat_e_kujdesit d
    ON (u.kontrolli_id IS NOT NULL AND d.kontrolli_id = u.kontrolli_id) OR d.id = u.detyra_id
  WHERE u.hospitalizimi_id = p_hospitalizimi
  GROUP BY u.id
  ORDER BY (u.statusi = 'AKTIV') DESC, u.krijuar_me DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.terapite_e_mia()
RETURNS TABLE (
  id uuid, preparati text, doza text, rruga text, cdo_ore smallint, udhezimet text,
  fillon_me timestamptz, deri_me timestamptz, statusi text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_h public.hospitalizimet;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['PATIENT']);
  v_h := public._m10_hospitalizimi_im();
  IF v_h.id IS NULL THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT u.id, u.preparati, u.doza, u.rruga, u.cdo_ore, u.udhezimet, u.fillon_me, u.deri_me, u.statusi
  FROM public.urdhrat_e_terapise u
  WHERE u.hospitalizimi_id = v_h.id AND u.ndare_me_pacientin
  ORDER BY (u.statusi = 'AKTIV') DESC, u.krijuar_me DESC;
END;
$$;

-- Shkarkimi nderpret urdhrat aktive.
CREATE OR REPLACE FUNCTION public._m15_pas_shkarkimit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  u public.urdhrat_e_terapise;
BEGIN
  FOR u IN
    UPDATE public.urdhrat_e_terapise
    SET statusi = 'NDERPRERE', nderprere_nga = auth.uid(), nderprere_me = now(), arsyeja_e_nderprerjes = 'Pacienti u shkarkua'
    WHERE hospitalizimi_id = NEW.id AND statusi = 'AKTIV'
    RETURNING *
  LOOP
    PERFORM public._m15_ndal_detyrat_e_urdhrit(u, 'Pacienti u shkarkua');
  END LOOP;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS m15_pas_shkarkimit ON public.hospitalizimet;
CREATE TRIGGER m15_pas_shkarkimit
AFTER UPDATE OF statusi ON public.hospitalizimet
FOR EACH ROW
WHEN (OLD.statusi = 'AKTIV' AND NEW.statusi = 'MBYLLUR')
EXECUTE FUNCTION public._m15_pas_shkarkimit();

-- =====================================================================
-- V-2. Radha e perbashket e pastrimit
-- =====================================================================

ALTER TABLE public.kerkesat_pastrimit
  ADD COLUMN IF NOT EXISTS burimi text NOT NULL DEFAULT 'PASTRUES',
  ADD COLUMN IF NOT EXISTS marre_nga uuid REFERENCES auth.users (id),
  ADD COLUMN IF NOT EXISTS marre_me timestamptz,
  ADD COLUMN IF NOT EXISTS perfunduar_me timestamptz,
  ADD COLUMN IF NOT EXISTS hospitalizimi_id uuid REFERENCES public.hospitalizimet (id),
  ADD COLUMN IF NOT EXISTS kerkesa_e_kujdesit_id uuid REFERENCES public.service_requests (id);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'kp_burimi_valid') THEN
    ALTER TABLE public.kerkesat_pastrimit ADD CONSTRAINT kp_burimi_valid CHECK (burimi IN ('PASTRUES', 'PACIENT', 'STAF'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'kp_marrja') THEN
    ALTER TABLE public.kerkesat_pastrimit ADD CONSTRAINT kp_marrja CHECK (burimi <> 'PASTRUES' OR marre_nga IS NULL);
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS kp_nje_per_kerkese ON public.kerkesat_pastrimit (kerkesa_e_kujdesit_id)
  WHERE kerkesa_e_kujdesit_id IS NOT NULL;

-- J6 per kerkesat e pastruesit: krijim dhe ndryshim vetem te vetat. Fushat e radhes
-- se perbashket nuk vendosen nga klienti; ato rreshta ndryshojne vetem me RPC.
DROP POLICY IF EXISTS j6_krijimi ON public.kerkesat_pastrimit;
CREATE POLICY j6_krijimi
ON public.kerkesat_pastrimit
FOR INSERT TO authenticated
WITH CHECK (
  pronari_id = (SELECT auth.uid())
  AND (SELECT public.roli_im()) IN ('CLEANER', 'ADMIN')
  AND burimi = 'PASTRUES' AND marre_nga IS NULL AND hospitalizimi_id IS NULL AND kerkesa_e_kujdesit_id IS NULL
);

DROP POLICY IF EXISTS j6_ndryshimi ON public.kerkesat_pastrimit;
CREATE POLICY j6_ndryshimi
ON public.kerkesat_pastrimit
FOR UPDATE TO authenticated
USING (pronari_id = (SELECT auth.uid()) AND burimi = 'PASTRUES')
WITH CHECK (pronari_id = (SELECT auth.uid()) AND burimi = 'PASTRUES');

DROP POLICY IF EXISTS m15_radha_e_pastrimit ON public.kerkesat_pastrimit;
CREATE POLICY m15_radha_e_pastrimit
ON public.kerkesat_pastrimit
FOR SELECT TO authenticated
USING (burimi <> 'PASTRUES' AND (SELECT public.roli_im()) IN ('CLEANER', 'ADMIN'));

-- Stafi i kujdesit kerkon pastrim (nga kartela ose per nje dhome). Pa dyfishim per te njejten dhome.
CREATE OR REPLACE FUNCTION public.kerko_pastrimin(
  p_dhoma text DEFAULT NULL,
  p_pershkrimi text DEFAULT NULL,
  p_prioriteti text DEFAULT 'normal',
  p_hospitalizimi uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_dhoma text := btrim(coalesce(p_dhoma, ''));
  v_id uuid;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR']);
  IF p_hospitalizimi IS NOT NULL THEN
    PERFORM public._m11_kerko_qasjen(p_hospitalizimi, ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR']);
    SELECT dhoma INTO v_dhoma FROM public.hospitalizimet WHERE id = p_hospitalizimi;
  END IF;
  IF char_length(v_dhoma) NOT BETWEEN 1 AND 30 THEN
    RAISE EXCEPTION 'Shkruaj dhomën (1–30 shkronja).' USING ERRCODE = 'P0001';
  END IF;

  SELECT id INTO v_id FROM public.kerkesat_pastrimit
  WHERE burimi <> 'PASTRUES' AND lower(dhoma) = lower(v_dhoma) AND statusi IN ('ne_pritje', 'ne_proces')
  LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('id', v_id, 'ekzistonte', true);
  END IF;

  BEGIN
    INSERT INTO public.kerkesat_pastrimit (dhoma, pershkrimi, prioriteti, pronari_id, burimi, hospitalizimi_id)
    VALUES (v_dhoma, coalesce(nullif(btrim(p_pershkrimi), ''), 'Kërkesë nga stafi i kujdesit'),
            coalesce(p_prioriteti, 'normal'), auth.uid(), 'STAF', p_hospitalizimi)
    RETURNING id INTO v_id;
  EXCEPTION WHEN check_violation THEN
    RAISE EXCEPTION 'Kontrollo përshkrimin (deri në 500 shkronja) dhe prioritetin.' USING ERRCODE = 'P0001';
  END;
  RETURN jsonb_build_object('id', v_id, 'ekzistonte', false);
END;
$$;

-- Kerkesa "pastrim" e pacientit (M10) shkon edhe ne radhen e pastrimit.
CREATE OR REPLACE FUNCTION public._m15_pastrimi_i_pacientit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.kerkesat_pastrimit (dhoma, pershkrimi, prioriteti, pronari_id, burimi, hospitalizimi_id, kerkesa_e_kujdesit_id)
  VALUES (NEW.dhoma, 'Pacienti kërkon pastrimin e dhomës', 'normal', NEW.krijuar_nga, 'PACIENT', NEW.hospitalizimi_id, NEW.id)
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS m15_pastrimi_i_pacientit ON public.service_requests;
CREATE TRIGGER m15_pastrimi_i_pacientit
AFTER INSERT ON public.service_requests
FOR EACH ROW
WHEN (NEW.burimi = 'PACIENT' AND NEW.lloji_pacientit = 'pastrim')
EXECUTE FUNCTION public._m15_pastrimi_i_pacientit();

-- Pacienti e anuloi (ose u shkarkua) para se ta merrte dikush: hiqet nga radha.
CREATE OR REPLACE FUNCTION public._m15_anulimi_i_pastrimit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  DELETE FROM public.kerkesat_pastrimit
  WHERE kerkesa_e_kujdesit_id = NEW.id AND marre_nga IS NULL AND statusi = 'ne_pritje';
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS m15_anulimi_i_pastrimit ON public.service_requests;
CREATE TRIGGER m15_anulimi_i_pastrimit
AFTER UPDATE OF statusi ON public.service_requests
FOR EACH ROW
WHEN (NEW.statusi = 'CANCELLED' AND OLD.statusi <> 'CANCELLED')
EXECUTE FUNCTION public._m15_anulimi_i_pastrimit();

CREATE OR REPLACE FUNCTION public.merr_pastrimin(p_id uuid)
RETURNS public.kerkesat_pastrimit
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.kerkesat_pastrimit;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['CLEANER', 'ADMIN']);
  SELECT * INTO v FROM public.kerkesat_pastrimit WHERE id = p_id AND burimi <> 'PASTRUES' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Kërkesa nuk u gjet.' USING ERRCODE = 'P0002';
  END IF;
  IF v.marre_nga = auth.uid() THEN
    RETURN v;
  END IF;
  IF v.marre_nga IS NOT NULL OR v.statusi <> 'ne_pritje' THEN
    RAISE EXCEPTION 'Këtë pastrim e ka marrë dikush tjetër.' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.kerkesat_pastrimit SET marre_nga = auth.uid(), marre_me = now(), statusi = 'ne_proces'
  WHERE id = p_id RETURNING * INTO v;

  -- Pacienti e sheh si "Pranuar" (pastruesi behet pergjegjes i kerkeses).
  IF v.kerkesa_e_kujdesit_id IS NOT NULL THEN
    UPDATE public.service_requests SET statusi = 'ACCEPTED', infermieri_id = auth.uid(), perditesuar_me = now()
    WHERE id = v.kerkesa_e_kujdesit_id AND statusi = 'PENDING';
    IF FOUND THEN
      PERFORM public._m5_historia(v.kerkesa_e_kujdesit_id, 'PENDING', 'ACCEPTED', 'Stafi i pastrimit e mori');
    END IF;
  END IF;
  RETURN v;
END;
$$;

CREATE OR REPLACE FUNCTION public.perfundo_pastrimin(p_id uuid)
RETURNS public.kerkesat_pastrimit
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.kerkesat_pastrimit;
  v_vjeter text;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['CLEANER', 'ADMIN']);
  SELECT * INTO v FROM public.kerkesat_pastrimit
  WHERE id = p_id AND burimi <> 'PASTRUES' AND marre_nga = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Merre pastrimin para se ta shënosh të kryer.' USING ERRCODE = 'P0002';
  END IF;
  IF v.statusi = 'perfunduar' THEN
    RETURN v;
  END IF;
  UPDATE public.kerkesat_pastrimit SET statusi = 'perfunduar', perfunduar_me = now()
  WHERE id = p_id RETURNING * INTO v;

  IF v.kerkesa_e_kujdesit_id IS NOT NULL THEN
    SELECT statusi INTO v_vjeter FROM public.service_requests WHERE id = v.kerkesa_e_kujdesit_id FOR UPDATE;
    IF v_vjeter NOT IN ('COMPLETED', 'CANCELLED') THEN
      UPDATE public.service_requests
      SET statusi = 'COMPLETED', infermieri_id = coalesce(infermieri_id, auth.uid()), perditesuar_me = now()
      WHERE id = v.kerkesa_e_kujdesit_id;
      PERFORM public._m5_historia(v.kerkesa_e_kujdesit_id, v_vjeter, 'COMPLETED', 'Pastrimi u krye');
    END IF;
  END IF;
  RETURN v;
END;
$$;

-- =====================================================================
-- V-4. Ndihma urgjente nga pacienti
-- =====================================================================

ALTER TABLE public.service_requests DROP CONSTRAINT IF EXISTS sr_lloji_pacientit_valid;
ALTER TABLE public.service_requests
  ADD CONSTRAINT sr_lloji_pacientit_valid CHECK (
    (burimi = 'PACIENT') = (lloji_pacientit IS NOT NULL)
    AND (lloji_pacientit IS NULL OR lloji_pacientit IN
      ('ndihme', 'uje', 'levizje', 'higjiene', 'pastrim', 'shqetesim', 'urgjent'))
    AND (burimi = 'STAF' OR hospitalizimi_id IS NOT NULL)
  );

CREATE OR REPLACE FUNCTION public.pacienti_kerkon_ndihme_urgjente()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_h public.hospitalizimet;
  v_id uuid;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['PATIENT']);
  v_h := public._m10_hospitalizimi_im();
  IF v_h.id IS NULL THEN
    RAISE EXCEPTION 'Telefoni nuk është i lidhur me një shtrat.' USING ERRCODE = 'P0001';
  END IF;

  -- Nje kerkese urgjente e hapur njekohesisht: shtypja e perseritur nuk e dyfishon.
  SELECT id INTO v_id FROM public.service_requests
  WHERE hospitalizimi_id = v_h.id AND burimi = 'PACIENT' AND lloji_pacientit = 'urgjent'
    AND statusi NOT IN ('COMPLETED', 'CANCELLED')
  LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('id', v_id, 'ekzistonte', true);
  END IF;

  INSERT INTO public.service_requests (
    kategoria, dhoma, shtrati, pershkrimi, prioriteti, krijuar_nga, celesi_idempotence, hospitalizimi_id, burimi, lloji_pacientit
  )
  VALUES (
    'asistence', v_h.dhoma, v_h.shtrati, 'URGJENT: pacienti kërkon ndihmë tani.', 'larte', auth.uid(),
    gen_random_uuid(), v_h.id, 'PACIENT', 'urgjent'
  )
  RETURNING id INTO v_id;
  PERFORM public._m5_historia(v_id, NULL, 'PENDING', 'Ndihmë urgjente nga pacienti');
  RETURN jsonb_build_object('id', v_id, 'ekzistonte', false);
END;
$$;

-- =====================================================================
-- N3. Njoftimet push
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.pajisjet_push (
  token          text PRIMARY KEY,
  user_id        uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  platforma      text NOT NULL,
  perditesuar_me timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pp_token CHECK (token ~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,200}\]$'),
  CONSTRAINT pp_platforma CHECK (platforma IN ('ios', 'android'))
);
CREATE INDEX IF NOT EXISTS pp_user_idx ON public.pajisjet_push (user_id);
ALTER TABLE public.pajisjet_push ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.pajisjet_push FROM PUBLIC, anon, authenticated;

-- Outbox: funksioni `dergo-njoftimet` (service role) i dergon dhe i shenon.
CREATE TABLE IF NOT EXISTS public.njoftimet_push (
  id          bigserial PRIMARY KEY,
  marresi_id  uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  titulli     text NOT NULL,
  teksti      text NOT NULL,
  te_dhenat   jsonb NOT NULL DEFAULT '{}'::jsonb,
  urgjent     boolean NOT NULL DEFAULT false,
  krijuar_me  timestamptz NOT NULL DEFAULT now(),
  derguar_me  timestamptz,
  gabimi      text,
  CONSTRAINT np_titulli CHECK (char_length(titulli) BETWEEN 1 AND 60),
  CONSTRAINT np_teksti CHECK (char_length(teksti) BETWEEN 1 AND 160)
);
CREATE INDEX IF NOT EXISTS np_pa_derguar_idx ON public.njoftimet_push (id) WHERE derguar_me IS NULL AND gabimi IS NULL;
ALTER TABLE public.njoftimet_push ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.njoftimet_push FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.regjistro_pajisjen(p_token text, p_platforma text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Duhet të hysh në aplikacion.' USING ERRCODE = '28000';
  END IF;
  BEGIN
    -- E njejta pajisje me perdorues tjeter (dalje/hyrje): token-i kalon te perdoruesi i ri.
    INSERT INTO public.pajisjet_push (token, user_id, platforma)
    VALUES (btrim(p_token), auth.uid(), p_platforma)
    ON CONFLICT (token) DO UPDATE SET user_id = EXCLUDED.user_id, platforma = EXCLUDED.platforma, perditesuar_me = now();
  EXCEPTION WHEN check_violation THEN
    RAISE EXCEPTION 'Token i pavlefshëm.' USING ERRCODE = 'P0001';
  END;
  -- Kufi i arsyeshem: 5 pajisje per perdorues, mbahen me te rejat.
  DELETE FROM public.pajisjet_push
  WHERE user_id = auth.uid() AND token NOT IN (
    SELECT token FROM public.pajisjet_push WHERE user_id = auth.uid() ORDER BY perditesuar_me DESC LIMIT 5
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.hiq_pajisjen(p_token text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  DELETE FROM public.pajisjet_push WHERE token = btrim(p_token) AND user_id = auth.uid();
$$;

-- Shton njoftime vetem per marresit qe kane pajisje; kurre per vete aktorin.
CREATE OR REPLACE FUNCTION public._m15_njofto(p_marresit uuid[], p_titulli text, p_teksti text, p_te_dhenat jsonb, p_urgjent boolean DEFAULT false)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  INSERT INTO public.njoftimet_push (marresi_id, titulli, teksti, te_dhenat, urgjent)
  SELECT DISTINCT m, p_titulli, p_teksti, coalesce(p_te_dhenat, '{}'::jsonb), coalesce(p_urgjent, false)
  FROM unnest(coalesce(p_marresit, ARRAY[]::uuid[])) AS m
  WHERE m IS NOT NULL
    AND m IS DISTINCT FROM auth.uid()
    AND EXISTS (SELECT 1 FROM public.pajisjet_push p WHERE p.user_id = m);
$$;

CREATE OR REPLACE FUNCTION public._m15_perdoruesit_me_rol(p_rolet text[])
RETURNS uuid[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(array_agg(user_id), ARRAY[]::uuid[]) FROM public.user_roles WHERE role::text = ANY (p_rolet);
$$;

-- Infermieret e ekipit te pacientit; nese s'ka, te gjitha infermieret.
CREATE OR REPLACE FUNCTION public._m15_infermieret(p_hospitalizimi uuid)
RETURNS uuid[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(
    (SELECT array_agg(stafi_id) FROM public.ekipi_i_kujdesit
     WHERE hospitalizimi_id = p_hospitalizimi AND lloji = 'INFERMIERE' AND perfundoi_me IS NULL),
    public._m15_perdoruesit_me_rol(ARRAY['NURSE', 'HEAD_NURSE'])
  );
$$;

-- Kerkesat e pacientit: infermieret (urgjenca: te gjitha + kryeinfermieret).
CREATE OR REPLACE FUNCTION public._m15_push_kerkesa_e_re()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.lloji_pacientit = 'urgjent' THEN
    PERFORM public._m15_njofto(public._m15_perdoruesit_me_rol(ARRAY['NURSE', 'HEAD_NURSE']),
      'Ndihmë urgjente', 'Një pacient kërkon ndihmë tani. Hap aplikacionin.',
      jsonb_build_object('lloji', 'kerkese', 'id', NEW.id), true);
  ELSIF NEW.burimi = 'PACIENT' THEN
    PERFORM public._m15_njofto(public._m15_infermieret(NEW.hospitalizimi_id),
      'Kërkesë e re', 'Një pacient ka dërguar një kërkesë.',
      jsonb_build_object('lloji', 'kerkese', 'id', NEW.id));
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS m15_push_kerkesa_e_re ON public.service_requests;
CREATE TRIGGER m15_push_kerkesa_e_re
AFTER INSERT ON public.service_requests
FOR EACH ROW EXECUTE FUNCTION public._m15_push_kerkesa_e_re();

-- Pacienti mesohet kur stafi e pranon ose e kryen kerkesen e tij.
CREATE OR REPLACE FUNCTION public._m15_push_statusi_per_pacientin()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.statusi = 'ACCEPTED' THEN
    PERFORM public._m15_njofto(ARRAY[NEW.krijuar_nga], 'Kërkesa u pranua', 'Stafi e ka marrë kërkesën tënde.',
                               jsonb_build_object('lloji', 'kerkesa_ime'));
  ELSIF NEW.statusi = 'COMPLETED' THEN
    PERFORM public._m15_njofto(ARRAY[NEW.krijuar_nga], 'Kërkesa u krye', 'Kërkesa jote u shënua e kryer.',
                               jsonb_build_object('lloji', 'kerkesa_ime'));
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS m15_push_statusi_per_pacientin ON public.service_requests;
CREATE TRIGGER m15_push_statusi_per_pacientin
AFTER UPDATE OF statusi ON public.service_requests
FOR EACH ROW
WHEN (NEW.burimi = 'PACIENT' AND NEW.statusi IS DISTINCT FROM OLD.statusi)
EXECUTE FUNCTION public._m15_push_statusi_per_pacientin();

CREATE OR REPLACE FUNCTION public._m15_push_pastrimi()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m15_njofto(public._m15_perdoruesit_me_rol(ARRAY['CLEANER']),
    'Pastrim i ri', 'Një kërkesë e re është në radhën e pastrimit.', jsonb_build_object('lloji', 'pastrim'));
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS m15_push_pastrimi ON public.kerkesat_pastrimit;
CREATE TRIGGER m15_push_pastrimi
AFTER INSERT ON public.kerkesat_pastrimit
FOR EACH ROW
WHEN (NEW.burimi <> 'PASTRUES')
EXECUTE FUNCTION public._m15_push_pastrimi();

CREATE OR REPLACE FUNCTION public._m15_push_eskalimi()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m15_njofto(ARRAY[NEW.mjeku_id], 'Eskalim i ri', 'Një infermiere kërkon mendimin tënd.',
                             jsonb_build_object('lloji', 'eskalim', 'id', NEW.id), NEW.prioriteti = 'larte');
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS m15_push_eskalimi ON public.task_escalations;
CREATE TRIGGER m15_push_eskalimi
AFTER INSERT ON public.task_escalations
FOR EACH ROW EXECUTE FUNCTION public._m15_push_eskalimi();

CREATE OR REPLACE FUNCTION public._m15_push_ftesa()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m15_njofto(ARRAY[NEW.marresi_id], 'Ftesë e re', 'Ke një ftesë për të shkuar në një vend.',
                             jsonb_build_object('lloji', 'ftesa', 'id', NEW.id));
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS m15_push_ftesa ON public.ftesat_e_lokacionit;
CREATE TRIGGER m15_push_ftesa
AFTER INSERT ON public.ftesat_e_lokacionit
FOR EACH ROW EXECUTE FUNCTION public._m15_push_ftesa();

CREATE OR REPLACE FUNCTION public._m15_push_detyra()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m15_njofto(ARRAY[NEW.caktuar_te], 'Detyrë e re', 'Ke një detyrë të re.', jsonb_build_object('lloji', 'detyre'));
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS m15_push_detyra ON public.detyrat_e_kujdesit;
CREATE TRIGGER m15_push_detyra
AFTER INSERT ON public.detyrat_e_kujdesit
FOR EACH ROW
WHEN (NEW.caktuar_te IS NOT NULL)
EXECUTE FUNCTION public._m15_push_detyra();

-- Vetem per funksionin `dergo-njoftimet` (service_role). Merr atomikisht njoftimet ne pritje
-- (SKIP LOCKED: dy thirrje paralele nuk dergojne te njejtin njoftim dy here) dhe i kthen me
-- token-et e marresit. Njoftimet me te vjetra se 30 minuta nuk dergohen me (do te ishin
-- mashtruese, sidomos per urgjencat): shenohen "skaduar".
CREATE OR REPLACE FUNCTION public.merr_njoftimet_per_dergim(p_sa integer DEFAULT 100)
RETURNS TABLE (id bigint, token text, titulli text, teksti text, te_dhenat jsonb, urgjent boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE public.njoftimet_push n SET gabimi = 'skaduar'
  WHERE n.derguar_me IS NULL AND n.gabimi IS NULL AND n.krijuar_me < now() - interval '30 minutes';

  RETURN QUERY
  WITH marre AS (
    UPDATE public.njoftimet_push n SET derguar_me = now()
    WHERE n.id IN (
      SELECT x.id FROM public.njoftimet_push x
      WHERE x.derguar_me IS NULL AND x.gabimi IS NULL
      ORDER BY x.urgjent DESC, x.id
      LIMIT greatest(1, least(coalesce(p_sa, 100), 500))
      FOR UPDATE SKIP LOCKED
    )
    RETURNING n.*
  )
  SELECT m.id, p.token, m.titulli, m.teksti, m.te_dhenat, m.urgjent
  FROM marre m JOIN public.pajisjet_push p ON p.user_id = m.marresi_id
  ORDER BY m.urgjent DESC, m.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.raporto_dergimin_push(p_id bigint, p_gabimi text, p_token_i_pavlefshem text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_gabimi IS NOT NULL THEN
    UPDATE public.njoftimet_push SET gabimi = left(p_gabimi, 200) WHERE id = p_id;
  END IF;
  -- Expo: DeviceNotRegistered → aplikacioni u c'instalua; token-i hiqet.
  IF p_token_i_pavlefshem IS NOT NULL THEN
    DELETE FROM public.pajisjet_push WHERE token = p_token_i_pavlefshem;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.merr_njoftimet_per_dergim(integer), public.raporto_dergimin_push(bigint, text, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.merr_njoftimet_per_dergim(integer), public.raporto_dergimin_push(bigint, text, text)
TO service_role;

-- =====================================================================
-- Te drejtat
-- =====================================================================

REVOKE ALL ON FUNCTION
  public.ruaj_raportin(uuid, uuid, text, text, text, text, uuid),
  public.konfirmo_raportin(uuid),
  public.fshi_draftin(uuid),
  public.ndaj_raportin_me_pacientin(uuid, boolean),
  public.raportet_e_hospitalizimit(uuid),
  public.raportet_e_mia(),
  public.urdhero_terapine(uuid, text, text, text, integer, text, timestamptz, timestamptz),
  public.nderpre_terapine(uuid, text),
  public._m15_ndal_detyrat_e_urdhrit(public.urdhrat_e_terapise, text),
  public.ndaj_terapine_me_pacientin(uuid, boolean),
  public.terapite_e_hospitalizimit(uuid),
  public.terapite_e_mia(),
  public._m15_pas_shkarkimit(),
  public.kerko_pastrimin(text, text, text, uuid),
  public._m15_pastrimi_i_pacientit(),
  public._m15_anulimi_i_pastrimit(),
  public.merr_pastrimin(uuid),
  public.perfundo_pastrimin(uuid),
  public.pacienti_kerkon_ndihme_urgjente(),
  public.regjistro_pajisjen(text, text),
  public.hiq_pajisjen(text),
  public._m15_njofto(uuid[], text, text, jsonb, boolean),
  public._m15_perdoruesit_me_rol(text[]),
  public._m15_infermieret(uuid),
  public._m15_push_kerkesa_e_re(),
  public._m15_push_statusi_per_pacientin(),
  public._m15_push_pastrimi(),
  public._m15_push_eskalimi(),
  public._m15_push_ftesa(),
  public._m15_push_detyra()
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.ruaj_raportin(uuid, uuid, text, text, text, text, uuid),
  public.konfirmo_raportin(uuid),
  public.fshi_draftin(uuid),
  public.ndaj_raportin_me_pacientin(uuid, boolean),
  public.raportet_e_hospitalizimit(uuid),
  public.raportet_e_mia(),
  public.urdhero_terapine(uuid, text, text, text, integer, text, timestamptz, timestamptz),
  public.nderpre_terapine(uuid, text),
  public.ndaj_terapine_me_pacientin(uuid, boolean),
  public.terapite_e_hospitalizimit(uuid),
  public.terapite_e_mia(),
  public.kerko_pastrimin(text, text, text, uuid),
  public.merr_pastrimin(uuid),
  public.perfundo_pastrimin(uuid),
  public.pacienti_kerkon_ndihme_urgjente(),
  public.regjistro_pajisjen(text, text),
  public.hiq_pajisjen(text)
TO authenticated;

COMMIT;
