-- =====================================================================
-- M28: rregullime sigurie nga inventari (docs/smart/INVENTARI_DHE_RRJEDHAT.md),
-- te verifikuara ne kod para ndryshimit.
--
-- 1. Revokimi (WF-20): llogaria e caktivizuar ose pa licence te vlefshme
--    (roli_im() = NULL) nuk lexon me as kerkesat qe krijoi, as eskalimet e
--    veta, as kerkesat personale te pastrimit.
-- 2. mbyll_detyren: detyra e caktuar nje infermiereje tjeter nuk mbyllet nga
--    nje kolege (vetem nga ajo ose nga kryeinfermierja).
-- 3. Mjeku i synuar ne eskalim dhe ne caktim duhet te kete llogari aktive dhe
--    licence te vlefshme, jo vetem rolin DOCTOR.
-- 4. cakto_mjekun: konsulenti (M27) qe caktohet mjek i pacientit behet MJEK,
--    qe te mos dale nga ekipi kur mbyllet konsultimi.
-- Idempotent.
-- =====================================================================

-- 1. Politikat e leximit -----------------------------------------------
DROP POLICY IF EXISTS m5_sr_leximi ON public.service_requests;
CREATE POLICY m5_sr_leximi
ON public.service_requests
FOR SELECT TO authenticated
USING (
  (krijuar_nga = (SELECT auth.uid())
    AND (SELECT public.roli_im()) IS NOT NULL
    AND (SELECT public.roli_im()) <> 'PATIENT')
  OR (SELECT public.roli_im()) IN ('NURSE', 'HEAD_NURSE', 'ADMIN')
  OR (
    (SELECT public.roli_im()) = 'DOCTOR'
    AND EXISTS (
      SELECT 1 FROM public.task_escalations e
      WHERE e.kerkesa_id = service_requests.id
        AND e.mjeku_id = (SELECT auth.uid())
    )
  )
);

DROP POLICY IF EXISTS m5_te_leximi ON public.task_escalations;
CREATE POLICY m5_te_leximi
ON public.task_escalations
FOR SELECT TO authenticated
USING (
  ((infermieri_id = (SELECT auth.uid()) OR mjeku_id = (SELECT auth.uid())) AND (SELECT public.roli_im()) IS NOT NULL)
  OR (SELECT public.roli_im()) IN ('NURSE', 'HEAD_NURSE', 'ADMIN')
);

DROP POLICY IF EXISTS j6_leximi ON public.kerkesat_pastrimit;
CREATE POLICY j6_leximi
ON public.kerkesat_pastrimit
FOR SELECT TO authenticated
USING (pronari_id = (SELECT auth.uid()) AND (SELECT public.roli_im()) IS NOT NULL);

DROP POLICY IF EXISTS j6_ndryshimi ON public.kerkesat_pastrimit;
CREATE POLICY j6_ndryshimi
ON public.kerkesat_pastrimit
FOR UPDATE TO authenticated
USING (pronari_id = (SELECT auth.uid()) AND burimi = 'PASTRUES' AND (SELECT public.roli_im()) IS NOT NULL)
WITH CHECK (pronari_id = (SELECT auth.uid()) AND burimi = 'PASTRUES' AND (SELECT public.roli_im()) IS NOT NULL);

-- Mjek i vlefshem: rol DOCTOR + llogari aktive + licence e vlefshme.
CREATE OR REPLACE FUNCTION public._m28_mjek_i_vlefshem(p_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = p_user AND role::text = 'DOCTOR')
     AND public._m22_licenca_vlen(p_user);
$$;
REVOKE ALL ON FUNCTION public._m28_mjek_i_vlefshem(uuid) FROM PUBLIC, anon, authenticated;

-- 2. mbyll_detyren -------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mbyll_detyren(p_detyra uuid, p_kryer boolean, p_shenim text DEFAULT NULL)
RETURNS public.detyrat_e_kujdesit
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_roli text;
  v public.detyrat_e_kujdesit;
  v_ri text := CASE WHEN p_kryer THEN 'KRYER' ELSE 'NUK_U_KRYE' END;
  v_shenim text := NULLIF(btrim(coalesce(p_shenim, '')), '');
BEGIN
  v_roli := public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE']);
  v := public._m11_merr_detyren(p_detyra);

  IF v.statusi = v_ri THEN
    RETURN v;
  END IF;
  IF p_kryer AND v.statusi <> 'PRANUAR' THEN
    RAISE EXCEPTION 'Prano detyrën para se ta shënosh të kryer.' USING ERRCODE = 'P0001';
  END IF;
  IF v.statusi NOT IN ('KRIJUAR', 'PRANUAR') THEN
    RAISE EXCEPTION 'Detyra është mbyllur tashmë.' USING ERRCODE = 'P0001';
  END IF;
  IF v.statusi = 'PRANUAR' AND v.pranuar_nga <> auth.uid() AND v_roli <> 'HEAD_NURSE' THEN
    RAISE EXCEPTION 'Detyrën e ka pranuar një infermiere tjetër.' USING ERRCODE = '42501';
  END IF;
  -- M28: detyra e caktuar nje kolegeje mbyllet vetem nga ajo ose nga kryeinfermierja.
  IF v.statusi = 'KRIJUAR' AND v.caktuar_te IS NOT NULL AND v.caktuar_te <> auth.uid() AND v_roli <> 'HEAD_NURSE' THEN
    RAISE EXCEPTION 'Kjo detyrë është caktuar për një infermiere tjetër.' USING ERRCODE = '42501';
  END IF;
  IF NOT p_kryer AND (v_shenim IS NULL OR char_length(v_shenim) NOT BETWEEN 3 AND 300) THEN
    RAISE EXCEPTION 'Shkruaj arsyen (3–300 shkronja).' USING ERRCODE = 'P0001';
  END IF;
  IF v_shenim IS NOT NULL AND char_length(v_shenim) > 300 THEN
    RAISE EXCEPTION 'Shënimi mund të ketë deri në 300 shkronja.' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.detyrat_e_kujdesit
  SET statusi = v_ri, mbyllur_nga = auth.uid(), mbyllur_me = now(), shenimi_i_mbylljes = v_shenim
  WHERE id = p_detyra RETURNING * INTO v;
  PERFORM public._m11_historia_e_detyres(p_detyra, CASE WHEN v_ri = 'KRYER' THEN 'PRANUAR' ELSE NULL END, v_ri, v_shenim);
  RETURN v;
END;
$$;

-- 3. eskalo_te_mjeku: mjeku i synuar duhet te jete i vlefshem ---------------
CREATE OR REPLACE FUNCTION public.eskalo_te_mjeku(
  p_kerkesa uuid, p_mjeku uuid, p_arsyeja text
)
RETURNS public.task_escalations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_kerkesa public.service_requests;
  v_eskalimi public.task_escalations;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE']);

  SELECT * INTO v_kerkesa FROM public.service_requests WHERE id = p_kerkesa FOR UPDATE;

  IF NOT FOUND OR v_kerkesa.infermieri_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Kjo kërkesë nuk është e caktuar për ty.' USING ERRCODE = '42501';
  END IF;

  IF v_kerkesa.statusi <> 'IN_PROGRESS' THEN
    RAISE EXCEPTION 'Vetëm kërkesat në proces mund të eskalohen (statusi aktual: %).', v_kerkesa.statusi
      USING ERRCODE = 'P0001';
  END IF;

  IF NOT public._m28_mjek_i_vlefshem(p_mjeku) THEN
    RAISE EXCEPTION 'Mjeku i zgjedhur nuk është i vlefshëm.' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.task_escalations (kerkesa_id, infermieri_id, mjeku_id, arsyeja, prioriteti)
  VALUES (p_kerkesa, auth.uid(), p_mjeku, btrim(p_arsyeja), v_kerkesa.prioriteti)
  RETURNING * INTO v_eskalimi;

  UPDATE public.service_requests
  SET statusi = 'ESCALATED', perditesuar_me = now()
  WHERE id = p_kerkesa;

  PERFORM public._m5_historia(p_kerkesa, 'IN_PROGRESS', 'ESCALATED', 'Eskaluar te mjeku');
  RETURN v_eskalimi;
END;
$$;

-- 3+4. cakto_mjekun ------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cakto_mjekun(p_hospitalizimi uuid, p_mjeku uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE']);
  PERFORM public._m10_hospitalizimi_aktiv(p_hospitalizimi);

  IF NOT public._m28_mjek_i_vlefshem(p_mjeku) THEN
    RAISE EXCEPTION 'Përdoruesi i zgjedhur nuk është mjek me llogari dhe licencë të vlefshme.' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.ekipi_i_kujdesit
    WHERE hospitalizimi_id = p_hospitalizimi AND stafi_id = p_mjeku AND lloji = 'MJEK' AND perfundoi_me IS NULL
  ) THEN
    RETURN;
  END IF;

  UPDATE public.ekipi_i_kujdesit SET perfundoi_me = now()
  WHERE hospitalizimi_id = p_hospitalizimi AND perfundoi_me IS NULL
    AND (lloji = 'MJEK' OR (lloji = 'KONSULENT' AND stafi_id = p_mjeku));

  INSERT INTO public.ekipi_i_kujdesit (hospitalizimi_id, stafi_id, lloji)
  VALUES (p_hospitalizimi, p_mjeku, 'MJEK');
END;
$$;
