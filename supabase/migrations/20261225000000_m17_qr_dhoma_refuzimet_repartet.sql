-- HospitalFlow One — M17: A4 (QR e dhomes per pune), A5 (rrjedhat jo te zakonshme),
-- A6 (rifreskimi live i pastrimit dhe i dhomave), A8 (stafi ↔ reparti, "Jashte sherbimit").
--
-- A4: `dhoma_nga_qr` — stafi skanon QR-ne ne dere dhe merr statusin e asaj dhome
--     (shtrati → dhoma e tij). QR-ja mbart vetem kodin publik pa kuptim (M13/M14).
-- A5: mjeku refuzon eskalimin me arsye; kryeinfermierja ricakton kerkesen ose detyren;
--     pastruesi leshon pastrimin qe e mori. Cdo veprim ka gjurme dhe njoftim te pergjithshem.
-- A6: `kerkesat_pastrimit` dhe `hospitalizimet` ne publikimin realtime (RLS vlen edhe aty).
-- A8: `staff_profiles.reparti_id`; kryeinfermierja/ADMIN cakton repartin. Disponueshmeria merr
--     "JASHTE_SHERBIMIT". Kufizimi qe infermierja te shohe vetem repartin e vet (D-3) NUK aplikohet:
--     eshte vendim i ekipit; ketu vetem lidhja dhe filtri ne aplikacion.

BEGIN;

-- =====================================================================
-- A4. QR e dhomes
-- =====================================================================

CREATE OR REPLACE FUNCTION public.dhoma_nga_qr(p_kodi text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_vendi public.lokacionet;
  v_dhoma uuid;
  v_rreshti jsonb;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR', 'CLEANER', 'ADMIN']);

  IF (SELECT count(*) FROM public.tentativat_e_skanimit
      WHERE perdoruesi_id = auth.uid() AND ndodhur_me > now() - interval '15 minutes') >= 10 THEN
    RETURN jsonb_build_object('ok', false, 'arsyeja', 'shume_tentativa');
  END IF;

  SELECT * INTO v_vendi FROM public.lokacionet
  WHERE kodi_publik = upper(btrim(coalesce(p_kodi, ''))) AND aktiv;
  IF NOT FOUND THEN
    INSERT INTO public.tentativat_e_skanimit (perdoruesi_id) VALUES (auth.uid());
    RETURN jsonb_build_object('ok', false, 'arsyeja', 'nuk_u_gjet');
  END IF;

  IF v_vendi.lloji = 'DHOMA' THEN
    v_dhoma := v_vendi.id;
  ELSIF v_vendi.lloji = 'SHTRATI' THEN
    SELECT id INTO v_dhoma FROM public.lokacionet WHERE id = v_vendi.prind_id AND lloji = 'DHOMA' AND aktiv;
  END IF;
  IF v_dhoma IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'arsyeja', 'jo_dhome', 'vendi', v_vendi.emri);
  END IF;

  SELECT to_jsonb(d) INTO v_rreshti FROM public.dhomat_me_status() d WHERE d.id = v_dhoma;
  RETURN jsonb_build_object('ok', true, 'dhoma', v_rreshti);
END;
$$;

-- =====================================================================
-- A5. Mjeku refuzon eskalimin
-- =====================================================================

ALTER TABLE public.task_escalations
  ADD COLUMN IF NOT EXISTS refuzuar_me timestamptz,
  ADD COLUMN IF NOT EXISTS arsyeja_e_refuzimit text;
ALTER TABLE public.task_escalations DROP CONSTRAINT IF EXISTS te_statusi_valid;
ALTER TABLE public.task_escalations ADD CONSTRAINT te_statusi_valid CHECK (statusi IN (
  'PENDING_REVIEW', 'ACCEPTED', 'RESPONDED', 'ACKNOWLEDGED', 'REFUZUAR'
));
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'te_refuzimi') THEN
    ALTER TABLE public.task_escalations ADD CONSTRAINT te_refuzimi CHECK (
      (statusi = 'REFUZUAR') = (refuzuar_me IS NOT NULL)
      AND (refuzuar_me IS NULL OR char_length(btrim(arsyeja_e_refuzimit)) BETWEEN 5 AND 300)
    );
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.mjeku_refuzon_eskalimin(p_eskalimi uuid, p_arsyeja text)
RETURNS public.task_escalations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.task_escalations;
  v_arsyeja text := btrim(coalesce(p_arsyeja, ''));
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['DOCTOR']);
  SELECT * INTO v FROM public.task_escalations WHERE id = p_eskalimi FOR UPDATE;
  IF NOT FOUND OR v.mjeku_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Ky eskalim nuk është për ty.' USING ERRCODE = '42501';
  END IF;
  IF v.statusi = 'REFUZUAR' THEN
    RETURN v;
  END IF;
  IF v.statusi NOT IN ('PENDING_REVIEW', 'ACCEPTED') THEN
    RAISE EXCEPTION 'Eskalimi ka marrë përgjigje; nuk mund të refuzohet.' USING ERRCODE = 'P0001';
  END IF;
  IF char_length(v_arsyeja) NOT BETWEEN 5 AND 300 THEN
    RAISE EXCEPTION 'Shkruaj arsyen (5–300 shkronja), p.sh. "Nuk jam në turn, drejtoju kujdestarit".' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.task_escalations
  SET statusi = 'REFUZUAR', refuzuar_me = now(), arsyeja_e_refuzimit = v_arsyeja
  WHERE id = p_eskalimi RETURNING * INTO v;

  -- Kerkesa kthehet te infermierja, qe ta eskaloje te nje mjek tjeter ose ta vazhdoje vete.
  UPDATE public.service_requests SET statusi = 'IN_PROGRESS', perditesuar_me = now()
  WHERE id = v.kerkesa_id AND statusi = 'ESCALATED';
  IF FOUND THEN
    PERFORM public._m5_historia(v.kerkesa_id, 'ESCALATED', 'IN_PROGRESS', 'Mjeku nuk e mori eskalimin: ' || v_arsyeja);
  END IF;

  PERFORM public._m15_njofto(ARRAY[v.infermieri_id], 'Eskalimi nuk u mor', 'Mjeku nuk mund ta marrë eskalimin. Shiko arsyen.',
                             jsonb_build_object('lloji', 'kerkese', 'id', v.kerkesa_id), v.prioriteti = 'larte');
  RETURN v;
END;
$$;

-- =====================================================================
-- A5. Kryeinfermierja ricakton kerkesen ose detyren
-- =====================================================================

CREATE OR REPLACE FUNCTION public._m17_eshte_infermiere(p_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = p_user AND role::text IN ('NURSE', 'HEAD_NURSE'));
$$;

CREATE OR REPLACE FUNCTION public.ricakto_kerkesen(p_kerkesa uuid, p_infermierja uuid)
RETURNS public.service_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.service_requests;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['HEAD_NURSE']);
  IF NOT public._m17_eshte_infermiere(p_infermierja) THEN
    RAISE EXCEPTION 'Zgjidh një infermiere.' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO v FROM public.service_requests WHERE id = p_kerkesa FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Kërkesa nuk u gjet.' USING ERRCODE = 'P0002';
  END IF;
  IF v.statusi NOT IN ('ACCEPTED', 'IN_PROGRESS', 'FOLLOW_UP') THEN
    RAISE EXCEPTION 'Ricaktohen vetëm kërkesat e pranuara që s''janë te mjeku (statusi: %).', v.statusi USING ERRCODE = 'P0001';
  END IF;
  IF v.infermieri_id = p_infermierja THEN
    RETURN v;
  END IF;
  UPDATE public.service_requests SET infermieri_id = p_infermierja, perditesuar_me = now()
  WHERE id = p_kerkesa RETURNING * INTO v;
  PERFORM public._m5_historia(p_kerkesa, v.statusi, v.statusi, 'Ricaktuar nga kryeinfermierja');
  PERFORM public._m15_njofto(ARRAY[p_infermierja], 'Kërkesë e ricaktuar', 'Një kërkesë iu caktua ty.',
                             jsonb_build_object('lloji', 'kerkese', 'id', p_kerkesa), v.prioriteti = 'larte');
  RETURN v;
END;
$$;

CREATE OR REPLACE FUNCTION public.ricakto_detyren(p_detyra uuid, p_infermierja uuid)
RETURNS public.detyrat_e_kujdesit
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.detyrat_e_kujdesit;
  v_vjeter text;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['HEAD_NURSE']);
  IF NOT public._m17_eshte_infermiere(p_infermierja) THEN
    RAISE EXCEPTION 'Zgjidh një infermiere.' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO v FROM public.detyrat_e_kujdesit WHERE id = p_detyra FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Detyra nuk u gjet.' USING ERRCODE = 'P0002';
  END IF;
  IF v.statusi NOT IN ('KRIJUAR', 'PRANUAR') THEN
    RAISE EXCEPTION 'Detyra është mbyllur.' USING ERRCODE = 'P0001';
  END IF;
  IF v.caktuar_te = p_infermierja AND v.statusi = 'KRIJUAR' THEN
    RETURN v;
  END IF;
  v_vjeter := v.statusi;
  -- E re per marresen: duhet ta pranoje vete.
  UPDATE public.detyrat_e_kujdesit
  SET caktuar_te = p_infermierja, statusi = 'KRIJUAR', pranuar_nga = NULL, pranuar_me = NULL
  WHERE id = p_detyra RETURNING * INTO v;
  PERFORM public._m11_historia_e_detyres(p_detyra, v_vjeter, 'KRIJUAR', 'Ricaktuar nga kryeinfermierja');
  PERFORM public._m15_njofto(ARRAY[p_infermierja], 'Detyrë e ricaktuar', 'Një detyrë iu caktua ty.',
                             jsonb_build_object('lloji', 'detyre'), v.prioriteti = 'larte');
  RETURN v;
END;
$$;

-- Lista per zgjedhjen e marreses: vetem emrat, roli dhe disponueshmeria.
CREATE OR REPLACE FUNCTION public.infermieret_per_ricaktim()
RETURNS TABLE (user_id uuid, emri text, roli text, disponueshmeria text, reparti text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['HEAD_NURSE']);
  RETURN QUERY
  SELECT r.user_id, coalesce(p.emri || ' ' || p.mbiemri, 'Infermiere pa profil'), r.role::text, d.statusi, l.emri
  FROM public.user_roles r
  LEFT JOIN public.staff_profiles p ON p.user_id = r.user_id
  LEFT JOIN public.disponueshmeria d ON d.user_id = r.user_id
  LEFT JOIN public.lokacionet l ON l.id = p.reparti_id
  WHERE r.role::text IN ('NURSE', 'HEAD_NURSE')
  ORDER BY (d.statusi = 'JASHTE_SHERBIMIT') NULLS FIRST, p.mbiemri NULLS LAST, p.emri;
END;
$$;

-- =====================================================================
-- A5. Pastruesi leshon pastrimin
-- =====================================================================

CREATE OR REPLACE FUNCTION public.lesho_pastrimin(p_id uuid)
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
    RAISE EXCEPTION 'Mund të lëshosh vetëm pastrimin që e ke marrë ti.' USING ERRCODE = 'P0002';
  END IF;
  IF v.statusi <> 'ne_proces' THEN
    RAISE EXCEPTION 'Pastrimi është kryer.' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.kerkesat_pastrimit
  SET statusi = 'ne_pritje', marre_nga = NULL, marre_me = NULL, filluar_me = NULL
  WHERE id = p_id RETURNING * INTO v;

  IF v.kerkesa_e_kujdesit_id IS NOT NULL THEN
    SELECT statusi INTO v_vjeter FROM public.service_requests WHERE id = v.kerkesa_e_kujdesit_id FOR UPDATE;
    IF v_vjeter IN ('ACCEPTED', 'IN_PROGRESS') THEN
      UPDATE public.service_requests SET statusi = 'PENDING', infermieri_id = NULL, perditesuar_me = now()
      WHERE id = v.kerkesa_e_kujdesit_id;
      PERFORM public._m5_historia(v.kerkesa_e_kujdesit_id, v_vjeter, 'PENDING', 'Pastruesi e lëshoi; pret një koleg');
    END IF;
  END IF;

  PERFORM public._m15_njofto(public._m15_perdoruesit_me_rol(ARRAY['CLEANER']),
    'Pastrim në pritje', 'Një pastrim u lëshua dhe pret dikë ta marrë.', jsonb_build_object('lloji', 'pastrim'));
  RETURN v;
END;
$$;

-- =====================================================================
-- A6. Realtime per radhen e pastrimit dhe dhomat
-- =====================================================================

DO $$
DECLARE
  v_tabela text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    RAISE NOTICE 'Publikimi supabase_realtime mungon; M17 nuk e ndryshon.';
    RETURN;
  END IF;
  FOREACH v_tabela IN ARRAY ARRAY['kerkesat_pastrimit', 'hospitalizimet'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = v_tabela
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_tabela);
    END IF;
  END LOOP;
END;
$$;

-- =====================================================================
-- A8. Stafi ↔ reparti; "Jashte sherbimit"
-- =====================================================================

ALTER TABLE public.staff_profiles ADD COLUMN IF NOT EXISTS reparti_id uuid REFERENCES public.lokacionet (id);

ALTER TABLE public.disponueshmeria DROP CONSTRAINT IF EXISTS di_statusi_valid;
ALTER TABLE public.disponueshmeria ADD CONSTRAINT di_statusi_valid
  CHECK (statusi IN ('I_LIRE', 'I_ZENE', 'NE_PUSHIM', 'JASHTE_SHERBIMIT'));

CREATE OR REPLACE FUNCTION public.vendos_disponueshmerine(p_statusi text)
RETURNS public.disponueshmeria
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.disponueshmeria;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR']);
  IF p_statusi IS NULL OR p_statusi NOT IN ('I_LIRE', 'I_ZENE', 'NE_PUSHIM', 'JASHTE_SHERBIMIT') THEN
    RAISE EXCEPTION 'Status i panjohur.' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.disponueshmeria (user_id, statusi) VALUES (auth.uid(), p_statusi)
  ON CONFLICT (user_id) DO UPDATE SET statusi = EXCLUDED.statusi, perditesuar_me = now()
  RETURNING * INTO v;
  RETURN v;
END;
$$;

CREATE OR REPLACE FUNCTION public.cakto_repartin(p_perdoruesi uuid, p_reparti uuid)
RETURNS public.staff_profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.staff_profiles;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['HEAD_NURSE', 'ADMIN']);
  IF p_reparti IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.lokacionet WHERE id = p_reparti AND lloji = 'REPARTI' AND aktiv
  ) THEN
    RAISE EXCEPTION 'Zgjidh një repart aktiv.' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.staff_profiles SET reparti_id = p_reparti WHERE user_id = p_perdoruesi RETURNING * INTO v;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ky person nuk ka ende profil (emër dhe mbiemër).' USING ERRCODE = 'P0002';
  END IF;
  RETURN v;
END;
$$;

-- Stafi dhe repartet (per kryeinfermieren dhe ADMIN): emrat, roli, reparti, disponueshmeria.
-- M34 i shton kolona stafi_me_repartet(); DROP e mban kete migrim te riekzekutueshem pas M34.
DROP FUNCTION IF EXISTS public.stafi_me_repartet();
CREATE OR REPLACE FUNCTION public.stafi_me_repartet()
RETURNS TABLE (user_id uuid, emri text, mbiemri text, roli text, reparti_id uuid, reparti text, disponueshmeria text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['HEAD_NURSE', 'ADMIN']);
  RETURN QUERY
  SELECT r.user_id, p.emri, p.mbiemri, r.role::text, p.reparti_id, l.emri, d.statusi
  FROM public.user_roles r
  LEFT JOIN public.staff_profiles p ON p.user_id = r.user_id
  LEFT JOIN public.lokacionet l ON l.id = p.reparti_id
  LEFT JOIN public.disponueshmeria d ON d.user_id = r.user_id
  WHERE r.role::text IN ('NURSE', 'HEAD_NURSE', 'DOCTOR', 'CLEANER')
  ORDER BY r.role::text, p.mbiemri NULLS LAST, p.emri;
END;
$$;

-- Reparti im (per filtrin "Reparti im" te dhomat).
CREATE OR REPLACE FUNCTION public.reparti_im()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR', 'CLEANER', 'ADMIN']);
  RETURN (
    SELECT jsonb_build_object('id', l.id, 'emri', l.emri)
    FROM public.staff_profiles p JOIN public.lokacionet l ON l.id = p.reparti_id
    WHERE p.user_id = auth.uid()
  );
END;
$$;

REVOKE ALL ON FUNCTION
  public.dhoma_nga_qr(text),
  public.mjeku_refuzon_eskalimin(uuid, text),
  public._m17_eshte_infermiere(uuid),
  public.ricakto_kerkesen(uuid, uuid),
  public.ricakto_detyren(uuid, uuid),
  public.infermieret_per_ricaktim(),
  public.lesho_pastrimin(uuid),
  public.vendos_disponueshmerine(text),
  public.cakto_repartin(uuid, uuid),
  public.stafi_me_repartet(),
  public.reparti_im()
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.dhoma_nga_qr(text),
  public.mjeku_refuzon_eskalimin(uuid, text),
  public.ricakto_kerkesen(uuid, uuid),
  public.ricakto_detyren(uuid, uuid),
  public.infermieret_per_ricaktim(),
  public.lesho_pastrimin(uuid),
  public.vendos_disponueshmerine(text),
  public.cakto_repartin(uuid, uuid),
  public.stafi_me_repartet(),
  public.reparti_im()
TO authenticated;

COMMIT;
