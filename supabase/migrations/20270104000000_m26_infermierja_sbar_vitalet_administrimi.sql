-- =====================================================================
-- M26 / SMART-03/04: infermierja.
--
-- 1. SBAR: eskalimi te mjeku me fusha te strukturuara (Situata, Sfondi,
--    Vleresimi, Kerkesa). Ripedor eskalo_te_mjeku (te njejtat kontrolle,
--    e njejta tranzicion IN_PROGRESS -> ESCALATED); `arsyeja` mbushet nga
--    serveri, qe pamjet e vjetra te vazhdojne te punojne.
-- 2. Shenjat vitale: korrigjimi nuk e ndryshon matjen e pare. Krijohet
--    matje e re qe e korrigjon (me arsye); e para mbetet ne histori.
--    `burimi` = 'MANUAL': vlera e futur nga stafi (asnje pajisje e lidhur).
-- 3. Administrimi i terapise: lista e administrimeve te nje urdhri
--    (koha e planifikuar, koha reale, kush, statusi, arsyeja). Urdhri i
--    mjekut nuk ndryshohet nga infermierja; administrimi mbetet detyre.
--
-- Asnje vendim klinik, asnje prag alarmi. Migrimi eshte idempotent.
-- =====================================================================

-- ---------------------------------------------------------------
-- 1. SBAR
-- ---------------------------------------------------------------
ALTER TABLE public.task_escalations
  ADD COLUMN IF NOT EXISTS sbar_situata   text,
  ADD COLUMN IF NOT EXISTS sbar_sfondi    text,
  ADD COLUMN IF NOT EXISTS sbar_vleresimi text,
  ADD COLUMN IF NOT EXISTS sbar_kerkesa   text;

ALTER TABLE public.task_escalations DROP CONSTRAINT IF EXISTS te_sbar_valid;
ALTER TABLE public.task_escalations
  ADD CONSTRAINT te_sbar_valid CHECK (
    (sbar_situata IS NULL AND sbar_sfondi IS NULL AND sbar_vleresimi IS NULL AND sbar_kerkesa IS NULL)
    OR (
      char_length(btrim(sbar_situata)) BETWEEN 5 AND 250
      AND char_length(btrim(sbar_kerkesa)) BETWEEN 5 AND 200
      AND (sbar_sfondi IS NULL OR char_length(sbar_sfondi) <= 250)
      AND (sbar_vleresimi IS NULL OR char_length(sbar_vleresimi) <= 250)
    )
  );

CREATE OR REPLACE FUNCTION public.eskalo_me_sbar(
  p_kerkesa uuid,
  p_mjeku uuid,
  p_situata text,
  p_sfondi text,
  p_vleresimi text,
  p_kerkesa_tekst text
)
RETURNS public.task_escalations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_s text := btrim(coalesce(p_situata, ''));
  v_b text := NULLIF(btrim(coalesce(p_sfondi, '')), '');
  v_a text := NULLIF(btrim(coalesce(p_vleresimi, '')), '');
  v_r text := btrim(coalesce(p_kerkesa_tekst, ''));
  v_eskalimi public.task_escalations;
BEGIN
  IF char_length(v_s) NOT BETWEEN 5 AND 250 THEN
    RAISE EXCEPTION 'Situata duhet të ketë 5 deri 250 shkronja.' USING ERRCODE = 'P0001';
  END IF;
  IF char_length(v_r) NOT BETWEEN 5 AND 200 THEN
    RAISE EXCEPTION 'Kërkesa ndaj mjekut duhet të ketë 5 deri 200 shkronja.' USING ERRCODE = 'P0001';
  END IF;
  IF char_length(coalesce(v_b, '')) > 250 OR char_length(coalesce(v_a, '')) > 250 THEN
    RAISE EXCEPTION 'Sfondi dhe vlerësimi kanë deri 250 shkronja.' USING ERRCODE = 'P0001';
  END IF;

  -- Te njejtat kontrolle dhe e njejta tranzicion si eskalimi i zakonshem.
  v_eskalimi := public.eskalo_te_mjeku(
    p_kerkesa,
    p_mjeku,
    concat_ws(E'\n', 'S: ' || v_s, 'B: ' || v_b, 'A: ' || v_a, 'R: ' || v_r)
  );

  UPDATE public.task_escalations
  SET sbar_situata = v_s, sbar_sfondi = v_b, sbar_vleresimi = v_a, sbar_kerkesa = v_r
  WHERE id = v_eskalimi.id
  RETURNING * INTO v_eskalimi;
  RETURN v_eskalimi;
END;
$$;

REVOKE ALL ON FUNCTION public.eskalo_me_sbar(uuid, uuid, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.eskalo_me_sbar(uuid, uuid, text, text, text, text) TO authenticated;

-- ---------------------------------------------------------------
-- 2. Korrigjimi i shenjave vitale
-- ---------------------------------------------------------------
ALTER TABLE public.shenjat_vitale
  ADD COLUMN IF NOT EXISTS korrigjon_id uuid REFERENCES public.shenjat_vitale (id),
  ADD COLUMN IF NOT EXISTS arsyeja_e_korrigjimit text,
  ADD COLUMN IF NOT EXISTS burimi text NOT NULL DEFAULT 'MANUAL';

ALTER TABLE public.shenjat_vitale DROP CONSTRAINT IF EXISTS sv_burimi_valid;
ALTER TABLE public.shenjat_vitale ADD CONSTRAINT sv_burimi_valid CHECK (burimi IN ('MANUAL'));
ALTER TABLE public.shenjat_vitale DROP CONSTRAINT IF EXISTS sv_korrigjimi;
ALTER TABLE public.shenjat_vitale ADD CONSTRAINT sv_korrigjimi CHECK (
  (korrigjon_id IS NULL AND arsyeja_e_korrigjimit IS NULL)
  OR (korrigjon_id IS NOT NULL AND char_length(btrim(arsyeja_e_korrigjimit)) BETWEEN 5 AND 300)
);
-- Nje matje korrigjohet vetem nje here; korrigjimi tjeter behet mbi korrigjimin.
CREATE UNIQUE INDEX IF NOT EXISTS sv_nje_korrigjim ON public.shenjat_vitale (korrigjon_id) WHERE korrigjon_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.korrigjo_shenjat(
  p_matja uuid,
  p_arsyeja text,
  p_ta_sistolike integer DEFAULT NULL,
  p_ta_diastolike integer DEFAULT NULL,
  p_pulsi integer DEFAULT NULL,
  p_temperatura numeric DEFAULT NULL,
  p_spo2 integer DEFAULT NULL,
  p_frymemarrja integer DEFAULT NULL,
  p_shenimi text DEFAULT NULL
)
RETURNS public.shenjat_vitale
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_e_para public.shenjat_vitale;
  v public.shenjat_vitale;
BEGIN
  SELECT * INTO v_e_para FROM public.shenjat_vitale WHERE id = p_matja FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Matja nuk u gjet.' USING ERRCODE = 'P0002';
  END IF;
  PERFORM public._m11_kerko_qasjen(v_e_para.hospitalizimi_id, ARRAY['NURSE', 'HEAD_NURSE']);

  IF NOT EXISTS (SELECT 1 FROM public.hospitalizimet WHERE id = v_e_para.hospitalizimi_id AND statusi = 'AKTIV') THEN
    RAISE EXCEPTION 'Pacienti nuk është më i shtruar.' USING ERRCODE = 'P0001';
  END IF;
  IF v_e_para.krijuar_me < now() - interval '24 hours' THEN
    RAISE EXCEPTION 'Matja korrigjohet vetëm brenda 24 orëve.' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.shenjat_vitale WHERE korrigjon_id = p_matja) THEN
    RAISE EXCEPTION 'Kjo matje është korrigjuar tashmë.' USING ERRCODE = 'P0001';
  END IF;
  IF char_length(btrim(coalesce(p_arsyeja, ''))) NOT BETWEEN 5 AND 300 THEN
    RAISE EXCEPTION 'Shkruaj arsyen e korrigjimit (5 deri 300 shkronja).' USING ERRCODE = 'P0001';
  END IF;

  BEGIN
    INSERT INTO public.shenjat_vitale (
      hospitalizimi_id, matur_nga, matur_me, ta_sistolike, ta_diastolike, pulsi,
      temperatura, spo2, frymemarrja, shenimi, korrigjon_id, arsyeja_e_korrigjimit
    )
    VALUES (
      v_e_para.hospitalizimi_id, auth.uid(), v_e_para.matur_me, p_ta_sistolike, p_ta_diastolike, p_pulsi,
      round(p_temperatura, 1), p_spo2, p_frymemarrja, NULLIF(btrim(coalesce(p_shenimi, '')), ''),
      p_matja, btrim(p_arsyeja)
    )
    RETURNING * INTO v;
  EXCEPTION
    WHEN check_violation OR numeric_value_out_of_range THEN
      RAISE EXCEPTION 'Kontrollo vlerat: të paktën një matje dhe brenda kufijve fizikë.' USING ERRCODE = 'P0001';
    WHEN unique_violation THEN
      RAISE EXCEPTION 'Kjo matje është korrigjuar tashmë.' USING ERRCODE = 'P0001';
  END;
  RETURN v;
END;
$$;

REVOKE ALL ON FUNCTION public.korrigjo_shenjat(uuid, text, integer, integer, integer, numeric, integer, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.korrigjo_shenjat(uuid, text, integer, integer, integer, numeric, integer, integer, text) TO authenticated;

-- ---------------------------------------------------------------
-- 3. Administrimet e nje urdhri terapie
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.administrimet_e_urdhrit(p_urdhri uuid)
RETURNS TABLE (
  detyra_id uuid,
  planifikuar_me timestamptz,
  statusi text,
  pranuar_nga text,
  mbyllur_nga text,
  mbyllur_me timestamptz,
  arsyeja text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_u public.urdhrat_e_terapise;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR']);
  SELECT * INTO v_u FROM public.urdhrat_e_terapise WHERE id = p_urdhri;
  IF NOT FOUND OR NOT public._m11_qasja(v_u.hospitalizimi_id) THEN
    RAISE EXCEPTION 'Nuk ke qasje në këtë urdhër.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT d.id, d.afati, d.statusi,
         public._m10_emri_i_plote(d.pranuar_nga),
         public._m10_emri_i_plote(d.mbyllur_nga),
         d.mbyllur_me,
         CASE WHEN d.statusi = 'NUK_U_KRYE' THEN d.shenimi_i_mbylljes END
  FROM public.detyrat_e_kujdesit d
  WHERE (v_u.kontrolli_id IS NOT NULL AND d.kontrolli_id = v_u.kontrolli_id) OR d.id = v_u.detyra_id
  ORDER BY d.afati DESC NULLS LAST, d.krijuar_me DESC
  LIMIT 100;
END;
$$;

REVOKE ALL ON FUNCTION public.administrimet_e_urdhrit(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.administrimet_e_urdhrit(uuid) TO authenticated;
