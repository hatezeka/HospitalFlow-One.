-- HospitalFlow One — M32: kerkesa urgjente me vend te konfirmuar
--
-- Faza 8/9 e promptit te hartes: "Receive emergency notifications with confirmed location
-- information". Kerkesa urgjente e pacientit (M15, V-4) kishte vetem dhomen e shtratit.
--   * Vendi i kerkeses mban burimin e vet, qe stafi ta dalloje:
--       DHOMA_E_CAKTUAR  dhoma e shtratit nga pranimi (jo pozicion live);
--       QR               pacienti skanoi QR-ne e vendit (kohe e shenuar).
--   * Nese pacienti ka konfirmuar vendin me QR ne 15 minutat e fundit, kerkesa e re merr ate vend.
--   * Pas kerkeses, pacienti mund ta konfirmoje vendin me QR ("Nuk jam ne dhome").
--   * Asgje nuk llogaritet nga GPS dhe asgje nuk sajohet; njoftimi push mbetet i pergjithshem
--     (pa dhome dhe pa vend ne lock screen).
--   * Rrjedha klinike nuk ndryshon: kerkesa urgjente shkon te infermieret si ne M15.

ALTER TABLE public.service_requests
  ADD COLUMN IF NOT EXISTS vendi_lokacioni_id uuid REFERENCES public.lokacionet (id),
  ADD COLUMN IF NOT EXISTS vendi_burimi text,
  ADD COLUMN IF NOT EXISTS vendi_konfirmuar_me timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sr_vendi' AND conrelid = 'public.service_requests'::regclass) THEN
    ALTER TABLE public.service_requests ADD CONSTRAINT sr_vendi CHECK (
      (vendi_burimi IS NULL AND vendi_lokacioni_id IS NULL AND vendi_konfirmuar_me IS NULL)
      OR (vendi_burimi = 'DHOMA_E_CAKTUAR' AND vendi_konfirmuar_me IS NULL)
      OR (vendi_burimi = 'QR' AND vendi_lokacioni_id IS NOT NULL AND vendi_konfirmuar_me IS NOT NULL)
    );
  END IF;
END;
$$;

-- Konfirmimi me QR qe vlen per urgjencen: i pacientit, i paskaduar dhe jo me i vjeter se 15 minuta.
CREATE OR REPLACE FUNCTION public._m32_qr_i_fundit()
RETURNS public.vendndodhjet_e_konfirmuara
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT v.* FROM public.vendndodhjet_e_konfirmuara v
  WHERE v.perdoruesi_id = auth.uid() AND v.burimi = 'QR'
    AND v.skadon_me > now() AND v.krijuar_me > now() - interval '15 minutes'
  ORDER BY v.krijuar_me DESC
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.pacienti_kerkon_ndihme_urgjente()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_h public.hospitalizimet;
  v_id uuid;
  v_qr public.vendndodhjet_e_konfirmuara;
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

  v_qr := public._m32_qr_i_fundit();

  INSERT INTO public.service_requests (
    kategoria, dhoma, shtrati, pershkrimi, prioriteti, krijuar_nga, celesi_idempotence, hospitalizimi_id, burimi, lloji_pacientit,
    vendi_lokacioni_id, vendi_burimi, vendi_konfirmuar_me
  )
  VALUES (
    'asistence', v_h.dhoma, v_h.shtrati, 'URGJENT: pacienti kërkon ndihmë tani.', 'larte', auth.uid(),
    gen_random_uuid(), v_h.id, 'PACIENT', 'urgjent',
    coalesce(v_qr.lokacioni_id, v_h.dhoma_id),
    CASE WHEN v_qr.id IS NOT NULL THEN 'QR' ELSE 'DHOMA_E_CAKTUAR' END,
    v_qr.krijuar_me
  )
  RETURNING id INTO v_id;
  PERFORM public._m5_historia(v_id, NULL, 'PENDING', 'Ndihmë urgjente nga pacienti');
  RETURN jsonb_build_object('id', v_id, 'ekzistonte', false, 'vendi_burimi',
    CASE WHEN v_qr.id IS NOT NULL THEN 'QR' ELSE 'DHOMA_E_CAKTUAR' END);
END;
$$;

-- Pacienti konfirmon me QR ku ndodhet, per kerkesen e vet urgjente te hapur.
CREATE OR REPLACE FUNCTION public.konfirmo_vendin_e_urgjences(p_kodi text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_h public.hospitalizimet;
  v_id uuid;
  v_statusi text;
  v_vendi public.lokacionet;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['PATIENT']);
  v_h := public._m10_hospitalizimi_im();
  IF v_h.id IS NULL THEN
    RAISE EXCEPTION 'Telefoni nuk është i lidhur me një shtrat.' USING ERRCODE = 'P0001';
  END IF;
  SELECT id, statusi INTO v_id, v_statusi FROM public.service_requests
  WHERE hospitalizimi_id = v_h.id AND burimi = 'PACIENT' AND lloji_pacientit = 'urgjent'
    AND statusi NOT IN ('COMPLETED', 'CANCELLED')
  ORDER BY krijuar_me DESC
  LIMIT 1;
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'Nuk ke kërkesë urgjente të hapur.' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO v_vendi FROM public.lokacionet
  WHERE kodi_publik = upper(btrim(coalesce(p_kodi, ''))) AND aktiv AND lloji NOT IN ('SPITALI', 'NDERTESA');
  IF v_vendi.id IS NULL THEN
    RAISE EXCEPTION 'Kodi QR nuk njihet.' USING ERRCODE = 'P0001';
  END IF;

  DELETE FROM public.vendndodhjet_e_konfirmuara WHERE perdoruesi_id = auth.uid() AND krijuar_me < now() - interval '1 day';
  INSERT INTO public.vendndodhjet_e_konfirmuara (perdoruesi_id, lokacioni_id, burimi, skadon_me)
  VALUES (auth.uid(), v_vendi.id, 'QR', now() + interval '30 minutes');

  UPDATE public.service_requests
  SET vendi_lokacioni_id = v_vendi.id, vendi_burimi = 'QR', vendi_konfirmuar_me = now()
  WHERE id = v_id;
  PERFORM public._m5_historia(v_id, v_statusi, v_statusi, 'Pacienti e konfirmoi vendin me QR');
  RETURN jsonb_build_object('id', v_id, 'emri', v_vendi.emri, 'konfirmuar_me', now());
END;
$$;

REVOKE ALL ON FUNCTION public._m32_qr_i_fundit() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pacienti_kerkon_ndihme_urgjente() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.konfirmo_vendin_e_urgjences(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pacienti_kerkon_ndihme_urgjente() TO authenticated;
GRANT EXECUTE ON FUNCTION public.konfirmo_vendin_e_urgjences(text) TO authenticated;
