-- =====================================================================
-- M27 / SMART-02 (vazhdim): mjeku.
--
-- 1. Inbox-i i shqyrtimit (SD-08, WF-03/WF-04): detyrat qe mjeku krijoi
--    ose qe dolen nga urdhrat e tij, pasi infermierja i mbylli. Mjeku i
--    shenon "Shqyrtuar" vete; hapja e listes nuk eshte shqyrtim.
-- 2. Vizitat (SD-06, Round Mode): pacientet e ekipit sipas dhomes/shtratit
--    (rend i planifikuar, jo vleresim klinik), me ndryshimet qe nga vizita
--    e fundit e ketij mjeku. Mjeku shenon vizitën vete.
-- 3. Konsultimi (SD-07, WF-06): mjeku i ekipit kerkon konsultim nga nje
--    mjek tjeter. Kur konsulenti e pranon, hyn ne ekipin e kujdesit si
--    KONSULENT (qasja e njejte me mjekun e ekipit) derisa konsultimi
--    mbyllet ose anulohet. Pergjigjja konfirmohet nga mjeku qe e kerkoi.
--
-- Asnje diagnoze, asnje sugjerim, asnje renditje nga AI. Idempotent.
-- =====================================================================

-- ---------------------------------------------------------------
-- 1. Shqyrtimi i rezultateve
-- ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shqyrtimet_e_rezultateve (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  detyra_id     uuid NOT NULL REFERENCES public.detyrat_e_kujdesit (id),
  mjeku_id      uuid NOT NULL REFERENCES auth.users (id),
  shqyrtuar_me  timestamptz NOT NULL DEFAULT now(),
  shenimi       text,
  CONSTRAINT sr_shenimi_gjatesia CHECK (shenimi IS NULL OR char_length(shenimi) <= 300),
  CONSTRAINT sr_nje_per_mjek UNIQUE (detyra_id, mjeku_id)
);
ALTER TABLE public.shqyrtimet_e_rezultateve ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.shqyrtimet_e_rezultateve FROM PUBLIC, anon, authenticated;

-- Detyrat qe i takojne mjekut per shqyrtim: i krijoi vete, ose jane nga urdhri i tij.
CREATE OR REPLACE FUNCTION public._m27_detyra_e_mjekut(p_detyra uuid, p_mjeku uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.detyrat_e_kujdesit d
    WHERE d.id = p_detyra
      AND (
        d.krijuar_nga = p_mjeku
        OR EXISTS (
          SELECT 1 FROM public.urdhrat_e_terapise u
          WHERE u.mjeku_id = p_mjeku
            AND (u.detyra_id = d.id OR (u.kontrolli_id IS NOT NULL AND u.kontrolli_id = d.kontrolli_id))
        )
      )
  );
$$;
REVOKE ALL ON FUNCTION public._m27_detyra_e_mjekut(uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.rezultatet_per_shqyrtim(p_ditet integer DEFAULT 7)
RETURNS TABLE (
  detyra_id uuid,
  hospitalizimi_id uuid,
  dhoma text,
  shtrati text,
  kodi text,
  pershkrimi text,
  statusi text,
  mbyllur_me timestamptz,
  mbyllur_nga text,
  arsyeja text,
  nga_urdhri boolean,
  shqyrtuar_me timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_une uuid := auth.uid();
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['DOCTOR']);
  IF p_ditet NOT BETWEEN 1 AND 30 THEN
    RAISE EXCEPTION 'Periudha duhet të jetë 1 deri 30 ditë.' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  SELECT d.id, d.hospitalizimi_id, h.dhoma, h.shtrati, p.kodi, d.pershkrimi, d.statusi, d.mbyllur_me,
         public._m10_emri_i_plote(d.mbyllur_nga),
         CASE WHEN d.statusi = 'NUK_U_KRYE' THEN d.shenimi_i_mbylljes END,
         EXISTS (SELECT 1 FROM public.urdhrat_e_terapise u
                 WHERE u.detyra_id = d.id OR (u.kontrolli_id IS NOT NULL AND u.kontrolli_id = d.kontrolli_id)),
         sh.shqyrtuar_me
  FROM public.detyrat_e_kujdesit d
  JOIN public.hospitalizimet h ON h.id = d.hospitalizimi_id
  JOIN public.pacientet p ON p.id = h.pacienti_id
  LEFT JOIN public.shqyrtimet_e_rezultateve sh ON sh.detyra_id = d.id AND sh.mjeku_id = v_une
  WHERE d.statusi IN ('KRYER', 'NUK_U_KRYE')
    AND d.mbyllur_me > now() - make_interval(days => p_ditet)
    AND public._m27_detyra_e_mjekut(d.id, v_une)
    AND public._m11_qasja(d.hospitalizimi_id)
  ORDER BY (sh.shqyrtuar_me IS NULL) DESC, (d.statusi = 'NUK_U_KRYE') DESC, d.mbyllur_me DESC
  LIMIT 200;
END;
$$;

CREATE OR REPLACE FUNCTION public.shqyrto_rezultatin(p_detyra uuid, p_shenimi text DEFAULT NULL)
RETURNS public.shqyrtimet_e_rezultateve
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_d public.detyrat_e_kujdesit;
  v public.shqyrtimet_e_rezultateve;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['DOCTOR']);
  SELECT * INTO v_d FROM public.detyrat_e_kujdesit WHERE id = p_detyra;
  IF NOT FOUND OR NOT public._m27_detyra_e_mjekut(p_detyra, auth.uid()) OR NOT public._m11_qasja(v_d.hospitalizimi_id) THEN
    RAISE EXCEPTION 'Nuk ke qasje në këtë rezultat.' USING ERRCODE = '42501';
  END IF;
  IF v_d.statusi NOT IN ('KRYER', 'NUK_U_KRYE') THEN
    RAISE EXCEPTION 'Shqyrtohen vetëm detyrat e mbyllura.' USING ERRCODE = 'P0001';
  END IF;
  IF char_length(coalesce(p_shenimi, '')) > 300 THEN
    RAISE EXCEPTION 'Shënimi ka deri 300 shkronja.' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.shqyrtimet_e_rezultateve (detyra_id, mjeku_id, shenimi)
  VALUES (p_detyra, auth.uid(), NULLIF(btrim(coalesce(p_shenimi, '')), ''))
  ON CONFLICT (detyra_id, mjeku_id) DO NOTHING;
  SELECT * INTO v FROM public.shqyrtimet_e_rezultateve WHERE detyra_id = p_detyra AND mjeku_id = auth.uid();
  RETURN v;
END;
$$;

-- ---------------------------------------------------------------
-- 2. Vizitat e raundit
-- ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.vizitat_e_raundit (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hospitalizimi_id uuid NOT NULL REFERENCES public.hospitalizimet (id),
  mjeku_id         uuid NOT NULL REFERENCES auth.users (id),
  vizituar_me      timestamptz NOT NULL DEFAULT now(),
  shenimi          text,
  CONSTRAINT vr_shenimi_gjatesia CHECK (shenimi IS NULL OR char_length(shenimi) <= 300)
);
CREATE INDEX IF NOT EXISTS vr_mjeku_idx ON public.vizitat_e_raundit (mjeku_id, hospitalizimi_id, vizituar_me DESC);
ALTER TABLE public.vizitat_e_raundit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.vizitat_e_raundit FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.raundi_im()
RETURNS TABLE (
  hospitalizimi_id uuid,
  dhoma text,
  shtrati text,
  kodi text,
  roli_ne_ekip text,
  vizita_e_fundit timestamptz,
  vizituar_sot boolean,
  raporti_i_fundit timestamptz,
  shenime_te_reja integer,
  matje_te_reja integer,
  detyra_te_hapura integer,
  te_pakryera_te_reja integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_une uuid := auth.uid();
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['DOCTOR']);
  RETURN QUERY
  WITH pacientet AS (
    SELECT h.id, h.dhoma, h.shtrati, p.kodi, e.lloji,
           (SELECT max(v.vizituar_me) FROM public.vizitat_e_raundit v
            WHERE v.hospitalizimi_id = h.id AND v.mjeku_id = v_une) AS vizita
    FROM public.ekipi_i_kujdesit e
    JOIN public.hospitalizimet h ON h.id = e.hospitalizimi_id AND h.statusi = 'AKTIV'
    JOIN public.pacientet p ON p.id = h.pacienti_id
    WHERE e.stafi_id = v_une AND e.perfundoi_me IS NULL
  )
  SELECT x.id, x.dhoma, x.shtrati, x.kodi, x.lloji, x.vizita,
         coalesce(x.vizita >= date_trunc('day', now()), false),
         (SELECT max(r.konfirmuar_me) FROM public.raportet_mjekesore r
          WHERE r.hospitalizimi_id = x.id AND r.statusi = 'KONFIRMUAR'),
         (SELECT count(*) FROM public.shenimet_infermierore s
          WHERE s.hospitalizimi_id = x.id AND s.krijuar_me > coalesce(x.vizita, now() - interval '24 hours'))::integer,
         (SELECT count(*) FROM public.shenjat_vitale m
          WHERE m.hospitalizimi_id = x.id AND m.krijuar_me > coalesce(x.vizita, now() - interval '24 hours'))::integer,
         (SELECT count(*) FROM public.detyrat_e_kujdesit d
          WHERE d.hospitalizimi_id = x.id AND d.statusi IN ('KRIJUAR', 'PRANUAR'))::integer,
         (SELECT count(*) FROM public.detyrat_e_kujdesit d
          WHERE d.hospitalizimi_id = x.id AND d.statusi = 'NUK_U_KRYE'
            AND d.mbyllur_me > coalesce(x.vizita, now() - interval '24 hours'))::integer
  FROM pacientet x
  ORDER BY x.dhoma, x.shtrati NULLS LAST, x.kodi;
END;
$$;

CREATE OR REPLACE FUNCTION public.shenjo_viziten(p_hospitalizimi uuid, p_shenimi text DEFAULT NULL)
RETURNS public.vizitat_e_raundit
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.vizitat_e_raundit;
BEGIN
  PERFORM public._m11_kerko_qasjen(p_hospitalizimi, ARRAY['DOCTOR']);
  IF NOT EXISTS (SELECT 1 FROM public.hospitalizimet WHERE id = p_hospitalizimi AND statusi = 'AKTIV') THEN
    RAISE EXCEPTION 'Pacienti nuk është më i shtruar.' USING ERRCODE = 'P0001';
  END IF;
  IF char_length(coalesce(p_shenimi, '')) > 300 THEN
    RAISE EXCEPTION 'Shënimi ka deri 300 shkronja.' USING ERRCODE = 'P0001';
  END IF;
  -- Prekja e dyfishte brenda 5 minutave nuk krijon vizite te dyte.
  SELECT * INTO v FROM public.vizitat_e_raundit
  WHERE hospitalizimi_id = p_hospitalizimi AND mjeku_id = auth.uid() AND vizituar_me > now() - interval '5 minutes'
  ORDER BY vizituar_me DESC LIMIT 1;
  IF FOUND THEN
    RETURN v;
  END IF;
  INSERT INTO public.vizitat_e_raundit (hospitalizimi_id, mjeku_id, shenimi)
  VALUES (p_hospitalizimi, auth.uid(), NULLIF(btrim(coalesce(p_shenimi, '')), ''))
  RETURNING * INTO v;
  RETURN v;
END;
$$;

-- ---------------------------------------------------------------
-- 3. Konsultimi
-- ---------------------------------------------------------------
ALTER TABLE public.ekipi_i_kujdesit DROP CONSTRAINT IF EXISTS ek_lloji_valid;
ALTER TABLE public.ekipi_i_kujdesit ADD CONSTRAINT ek_lloji_valid CHECK (lloji IN ('MJEK', 'INFERMIERE', 'KONSULENT'));

CREATE TABLE IF NOT EXISTS public.konsultimet (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hospitalizimi_id  uuid NOT NULL REFERENCES public.hospitalizimet (id),
  kerkuar_nga       uuid NOT NULL REFERENCES auth.users (id),
  konsulenti_id     uuid NOT NULL REFERENCES auth.users (id),
  arsyeja           text NOT NULL,
  prioriteti        text NOT NULL DEFAULT 'normal',
  statusi           text NOT NULL DEFAULT 'KERKUAR',
  pergjigjja        text,
  arsyeja_e_refuzimit text,
  kerkuar_me        timestamptz NOT NULL DEFAULT now(),
  pranuar_me        timestamptz,
  pergjigjur_me     timestamptz,
  mbyllur_me        timestamptz,
  CONSTRAINT ko_statusi CHECK (statusi IN ('KERKUAR', 'PRANUAR', 'PERGJIGJUR', 'MBYLLUR', 'REFUZUAR', 'ANULUAR')),
  CONSTRAINT ko_prioriteti CHECK (prioriteti IN ('normal', 'larte')),
  CONSTRAINT ko_arsyeja CHECK (char_length(btrim(arsyeja)) BETWEEN 5 AND 500),
  CONSTRAINT ko_pergjigjja CHECK (pergjigjja IS NULL OR char_length(btrim(pergjigjja)) BETWEEN 5 AND 2000),
  CONSTRAINT ko_vete CHECK (kerkuar_nga <> konsulenti_id),
  CONSTRAINT ko_pergjigjja_kur CHECK ((statusi IN ('PERGJIGJUR', 'MBYLLUR')) = (pergjigjja IS NOT NULL) OR statusi = 'ANULUAR')
);
-- Nje konsultim i hapur per pacient dhe konsulent.
CREATE UNIQUE INDEX IF NOT EXISTS ko_nje_i_hapur
  ON public.konsultimet (hospitalizimi_id, konsulenti_id) WHERE statusi IN ('KERKUAR', 'PRANUAR', 'PERGJIGJUR');
CREATE INDEX IF NOT EXISTS ko_konsulenti_idx ON public.konsultimet (konsulenti_id, statusi);
ALTER TABLE public.konsultimet ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.konsultimet FROM PUBLIC, anon, authenticated;

-- Hyrja/dalja e konsulentit nga ekipi i kujdesit.
CREATE OR REPLACE FUNCTION public._m27_konsulenti_ne_ekip(p_k public.konsultimet, p_po boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_po THEN
    INSERT INTO public.ekipi_i_kujdesit (hospitalizimi_id, stafi_id, lloji)
    SELECT p_k.hospitalizimi_id, p_k.konsulenti_id, 'KONSULENT'
    WHERE NOT EXISTS (
      SELECT 1 FROM public.ekipi_i_kujdesit
      WHERE hospitalizimi_id = p_k.hospitalizimi_id AND stafi_id = p_k.konsulenti_id AND perfundoi_me IS NULL
    );
  ELSE
    -- Del vetem anetaresia KONSULENT; nese ishte ne ekip si MJEK, mbetet.
    UPDATE public.ekipi_i_kujdesit SET perfundoi_me = now()
    WHERE hospitalizimi_id = p_k.hospitalizimi_id AND stafi_id = p_k.konsulenti_id
      AND lloji = 'KONSULENT' AND perfundoi_me IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.konsultimet k
        WHERE k.hospitalizimi_id = p_k.hospitalizimi_id AND k.konsulenti_id = p_k.konsulenti_id
          AND k.id <> p_k.id AND k.statusi IN ('PRANUAR', 'PERGJIGJUR')
      );
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public._m27_konsulenti_ne_ekip(public.konsultimet, boolean) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.kerko_konsultim(
  p_hospitalizimi uuid, p_konsulenti uuid, p_arsyeja text, p_prioriteti text DEFAULT 'normal'
)
RETURNS public.konsultimet
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.konsultimet;
BEGIN
  PERFORM public._m11_kerko_qasjen(p_hospitalizimi, ARRAY['DOCTOR']);
  IF NOT EXISTS (SELECT 1 FROM public.hospitalizimet WHERE id = p_hospitalizimi AND statusi = 'AKTIV') THEN
    RAISE EXCEPTION 'Pacienti nuk është më i shtruar.' USING ERRCODE = 'P0001';
  END IF;
  IF p_konsulenti = auth.uid() THEN
    RAISE EXCEPTION 'Nuk mund të kërkosh konsultim nga vetja.' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = p_konsulenti AND role::text = 'DOCTOR')
     OR NOT public._m22_licenca_vlen(p_konsulenti) THEN
    RAISE EXCEPTION 'Mjeku i zgjedhur nuk është i vlefshëm.' USING ERRCODE = 'P0001';
  END IF;
  IF coalesce(p_prioriteti, '') NOT IN ('normal', 'larte') THEN
    RAISE EXCEPTION 'Prioriteti nuk është i vlefshëm.' USING ERRCODE = 'P0001';
  END IF;
  IF char_length(btrim(coalesce(p_arsyeja, ''))) NOT BETWEEN 5 AND 500 THEN
    RAISE EXCEPTION 'Shkruaj arsyen e konsultimit (5 deri 500 shkronja).' USING ERRCODE = 'P0001';
  END IF;
  BEGIN
    INSERT INTO public.konsultimet (hospitalizimi_id, kerkuar_nga, konsulenti_id, arsyeja, prioriteti)
    VALUES (p_hospitalizimi, auth.uid(), p_konsulenti, btrim(p_arsyeja), p_prioriteti)
    RETURNING * INTO v;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'Ka tashmë një konsultim të hapur me këtë mjek për këtë pacient.' USING ERRCODE = 'P0001';
  END;
  RETURN v;
END;
$$;

CREATE OR REPLACE FUNCTION public.konsultimet_e_mia()
RETURNS TABLE (
  id uuid,
  drejtimi text,
  hospitalizimi_id uuid,
  dhoma text,
  shtrati text,
  kodi text,
  kerkuesi text,
  konsulenti text,
  specialiteti text,
  arsyeja text,
  prioriteti text,
  statusi text,
  pergjigjja text,
  arsyeja_e_refuzimit text,
  kerkuar_me timestamptz,
  pergjigjur_me timestamptz,
  mbyllur_me timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_une uuid := auth.uid();
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['DOCTOR']);
  RETURN QUERY
  SELECT k.id, CASE WHEN k.konsulenti_id = v_une THEN 'HYRESE' ELSE 'DALESE' END,
         k.hospitalizimi_id, h.dhoma, h.shtrati, p.kodi,
         public._m10_emri_i_plote(k.kerkuar_nga), public._m10_emri_i_plote(k.konsulenti_id),
         sp.specialiteti, k.arsyeja, k.prioriteti, k.statusi, k.pergjigjja, k.arsyeja_e_refuzimit,
         k.kerkuar_me, k.pergjigjur_me, k.mbyllur_me
  FROM public.konsultimet k
  JOIN public.hospitalizimet h ON h.id = k.hospitalizimi_id
  JOIN public.pacientet p ON p.id = h.pacienti_id
  LEFT JOIN public.staff_profiles sp ON sp.user_id = k.konsulenti_id
  WHERE (k.konsulenti_id = v_une OR k.kerkuar_nga = v_une)
    AND (k.statusi IN ('KERKUAR', 'PRANUAR', 'PERGJIGJUR') OR k.kerkuar_me > now() - interval '7 days')
  ORDER BY (k.statusi IN ('KERKUAR', 'PERGJIGJUR')) DESC, (k.prioriteti = 'larte') DESC, k.kerkuar_me DESC
  LIMIT 200;
END;
$$;

-- Tranzicionet: KERKUAR -> PRANUAR | REFUZUAR | ANULUAR; PRANUAR -> PERGJIGJUR | ANULUAR; PERGJIGJUR -> MBYLLUR.
CREATE OR REPLACE FUNCTION public.vepro_konsultimin(p_konsultimi uuid, p_veprimi text, p_teksti text DEFAULT NULL)
RETURNS public.konsultimet
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.konsultimet;
  v_tekst text := NULLIF(btrim(coalesce(p_teksti, '')), '');
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['DOCTOR']);
  SELECT * INTO v FROM public.konsultimet WHERE id = p_konsultimi FOR UPDATE;
  IF NOT FOUND OR auth.uid() NOT IN (v.kerkuar_nga, v.konsulenti_id) THEN
    RAISE EXCEPTION 'Nuk ke qasje në këtë konsultim.' USING ERRCODE = '42501';
  END IF;

  IF p_veprimi IN ('PRANO', 'REFUZO', 'PERGJIGJU') AND auth.uid() <> v.konsulenti_id THEN
    RAISE EXCEPTION 'Këtë e bën vetëm mjeku konsulent.' USING ERRCODE = '42501';
  END IF;
  IF p_veprimi IN ('MBYLL', 'ANULO') AND auth.uid() <> v.kerkuar_nga THEN
    RAISE EXCEPTION 'Këtë e bën vetëm mjeku që e kërkoi.' USING ERRCODE = '42501';
  END IF;

  IF p_veprimi = 'PRANO' AND v.statusi = 'KERKUAR' THEN
    UPDATE public.konsultimet SET statusi = 'PRANUAR', pranuar_me = now() WHERE id = v.id RETURNING * INTO v;
    PERFORM public._m27_konsulenti_ne_ekip(v, true);
  ELSIF p_veprimi = 'REFUZO' AND v.statusi = 'KERKUAR' THEN
    IF char_length(coalesce(v_tekst, '')) NOT BETWEEN 3 AND 300 THEN
      RAISE EXCEPTION 'Shkruaj arsyen (3 deri 300 shkronja).' USING ERRCODE = 'P0001';
    END IF;
    UPDATE public.konsultimet SET statusi = 'REFUZUAR', arsyeja_e_refuzimit = v_tekst, mbyllur_me = now()
    WHERE id = v.id RETURNING * INTO v;
  ELSIF p_veprimi = 'PERGJIGJU' AND v.statusi = 'PRANUAR' THEN
    IF char_length(coalesce(v_tekst, '')) NOT BETWEEN 5 AND 2000 THEN
      RAISE EXCEPTION 'Shkruaj përgjigjen (5 deri 2000 shkronja).' USING ERRCODE = 'P0001';
    END IF;
    UPDATE public.konsultimet SET statusi = 'PERGJIGJUR', pergjigjja = v_tekst, pergjigjur_me = now()
    WHERE id = v.id RETURNING * INTO v;
  ELSIF p_veprimi = 'MBYLL' AND v.statusi = 'PERGJIGJUR' THEN
    UPDATE public.konsultimet SET statusi = 'MBYLLUR', mbyllur_me = now() WHERE id = v.id RETURNING * INTO v;
    PERFORM public._m27_konsulenti_ne_ekip(v, false);
  ELSIF p_veprimi = 'ANULO' AND v.statusi IN ('KERKUAR', 'PRANUAR') THEN
    UPDATE public.konsultimet SET statusi = 'ANULUAR', mbyllur_me = now() WHERE id = v.id RETURNING * INTO v;
    PERFORM public._m27_konsulenti_ne_ekip(v, false);
  ELSE
    RAISE EXCEPTION 'Ky veprim nuk lejohet në statusin aktual (%).', v.statusi USING ERRCODE = 'P0001';
  END IF;
  RETURN v;
END;
$$;

-- ---------------------------------------------------------------
-- Qasja
-- ---------------------------------------------------------------
REVOKE ALL ON FUNCTION public.rezultatet_per_shqyrtim(integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.shqyrto_rezultatin(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.raundi_im() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.shenjo_viziten(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.kerko_konsultim(uuid, uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.konsultimet_e_mia() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.vepro_konsultimin(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rezultatet_per_shqyrtim(integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.shqyrto_rezultatin(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.raundi_im() TO authenticated;
GRANT EXECUTE ON FUNCTION public.shenjo_viziten(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.kerko_konsultim(uuid, uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.konsultimet_e_mia() TO authenticated;
GRANT EXECUTE ON FUNCTION public.vepro_konsultimin(uuid, text, text) TO authenticated;
