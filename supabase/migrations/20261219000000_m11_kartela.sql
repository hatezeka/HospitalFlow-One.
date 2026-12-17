-- HospitalFlow One — M11: Kartela e pacientit dhe puna e infermieres (K1)
--
-- Mbi M10 (pacientet, hospitalizimet, ekipi i kujdesit) shton:
--   * detyrat e kujdesit (mjeku → infermierja, kontrollet e planifikuara);
--   * komunikimin mjek–infermier per pacientin konkret, me konfirmim pranimi;
--   * shenjat vitale (vetem dokumentim, pa pragje alarmi: ato jane vendim klinik);
--   * dorezimin e nderrimit (permbledhje nga te dhenat, konfirmohet nga infermierja);
--   * disponueshmerine e stafit (statusi qe e vendos vete personi, jo vendndodhje).
--
-- Rregullat: aplikacioni nuk jep diagnoza, nuk pershkruan barna dhe nuk merr
-- vendime klinike. Shkrimi behet vetem permes RPC; leximi me RLS (per Realtime).
-- Qasja: infermieret (si ne M5/M10) dhe mjeku vetem kur eshte ne ekipin e kujdesit.

BEGIN;

-- ---------------------------------------------------------------
-- 1. Qasja ne kartele
-- ---------------------------------------------------------------

-- true kur perdoruesi i identifikuar mund ta lexoje karteln e hospitalizimit.
CREATE OR REPLACE FUNCTION public._m11_qasja(p_hospitalizimi uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.hospitalizimet h
    JOIN public.user_roles r ON r.user_id = auth.uid()
    WHERE h.id = p_hospitalizimi
      AND (
        r.role::text IN ('NURSE', 'HEAD_NURSE')
        OR (
          r.role::text = 'DOCTOR'
          AND EXISTS (
            SELECT 1 FROM public.ekipi_i_kujdesit e
            WHERE e.hospitalizimi_id = h.id AND e.stafi_id = auth.uid() AND e.perfundoi_me IS NULL
          )
        )
      )
  );
$$;

-- Si me lart, por per shkrim: hospitalizimi duhet te jete aktiv. Kthen rolin.
CREATE OR REPLACE FUNCTION public._m11_kerko_qasjen(p_hospitalizimi uuid, p_rolet text[])
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_roli text;
BEGIN
  v_roli := public._m5_kerko_rolin(p_rolet);
  IF NOT public._m11_qasja(p_hospitalizimi) THEN
    RAISE EXCEPTION 'Nuk ke qasje në këtë pacient.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.hospitalizimet WHERE id = p_hospitalizimi AND statusi = 'AKTIV') THEN
    RAISE EXCEPTION 'Pacienti nuk është më i shtruar.' USING ERRCODE = 'P0001';
  END IF;
  RETURN v_roli;
END;
$$;

CREATE OR REPLACE FUNCTION public._m11_eshte_infermiere(p_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = p_user AND role::text IN ('NURSE', 'HEAD_NURSE'));
$$;

-- ---------------------------------------------------------------
-- 2. Tabelat
-- ---------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.detyrat_e_kujdesit (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hospitalizimi_id   uuid NOT NULL REFERENCES public.hospitalizimet (id),
  lloji              text NOT NULL DEFAULT 'DETYRE',
  pershkrimi         text NOT NULL,
  prioriteti         text NOT NULL DEFAULT 'normal',
  afati              timestamptz,
  statusi            text NOT NULL DEFAULT 'KRIJUAR',
  krijuar_nga        uuid NOT NULL REFERENCES auth.users (id),
  caktuar_te         uuid REFERENCES auth.users (id),
  pranuar_nga        uuid REFERENCES auth.users (id),
  pranuar_me         timestamptz,
  mbyllur_nga        uuid REFERENCES auth.users (id),
  mbyllur_me         timestamptz,
  shenimi_i_mbylljes text,
  krijuar_me         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dk_lloji_valid CHECK (lloji IN ('DETYRE', 'KONTROLL')),
  CONSTRAINT dk_prioriteti_valid CHECK (prioriteti IN ('ulet', 'normal', 'larte')),
  CONSTRAINT dk_statusi_valid CHECK (statusi IN ('KRIJUAR', 'PRANUAR', 'KRYER', 'NUK_U_KRYE', 'ANULUAR')),
  CONSTRAINT dk_pershkrimi_gjatesia CHECK (char_length(btrim(pershkrimi)) BETWEEN 3 AND 500),
  CONSTRAINT dk_mbyllja CHECK ((statusi IN ('KRYER', 'NUK_U_KRYE', 'ANULUAR')) = (mbyllur_me IS NOT NULL)),
  CONSTRAINT dk_pranimi CHECK (statusi NOT IN ('PRANUAR', 'KRYER') OR pranuar_me IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS dk_hospitalizimi_idx ON public.detyrat_e_kujdesit (hospitalizimi_id, statusi);
CREATE INDEX IF NOT EXISTS dk_caktuar_idx ON public.detyrat_e_kujdesit (caktuar_te) WHERE statusi IN ('KRIJUAR', 'PRANUAR');

CREATE TABLE IF NOT EXISTS public.detyrat_historia (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  detyra_id      uuid NOT NULL REFERENCES public.detyrat_e_kujdesit (id) ON DELETE CASCADE,
  statusi_vjeter text,
  statusi_ri     text NOT NULL,
  aktori_id      uuid REFERENCES auth.users (id),
  shenim         text,
  ndodhur_me     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS dh_detyra_idx ON public.detyrat_historia (detyra_id, ndodhur_me);

CREATE TABLE IF NOT EXISTS public.mesazhet_e_kujdesit (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hospitalizimi_id uuid NOT NULL REFERENCES public.hospitalizimet (id),
  derguesi_id      uuid NOT NULL REFERENCES auth.users (id),
  nga_mjeku        boolean NOT NULL,
  teksti           text NOT NULL,
  prioriteti       text NOT NULL DEFAULT 'normal',
  kerkesa_id       uuid REFERENCES public.service_requests (id),
  detyra_id        uuid REFERENCES public.detyrat_e_kujdesit (id),
  krijuar_me       timestamptz NOT NULL DEFAULT now(),
  konfirmuar_nga   uuid REFERENCES auth.users (id),
  konfirmuar_me    timestamptz,
  CONSTRAINT mk_teksti_gjatesia CHECK (char_length(btrim(teksti)) BETWEEN 1 AND 1000),
  CONSTRAINT mk_prioriteti_valid CHECK (prioriteti IN ('normal', 'larte')),
  CONSTRAINT mk_konfirmimi CHECK ((konfirmuar_nga IS NULL) = (konfirmuar_me IS NULL))
);
CREATE INDEX IF NOT EXISTS mk_hospitalizimi_idx ON public.mesazhet_e_kujdesit (hospitalizimi_id, krijuar_me);

CREATE TABLE IF NOT EXISTS public.shenjat_vitale (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hospitalizimi_id uuid NOT NULL REFERENCES public.hospitalizimet (id),
  matur_nga        uuid NOT NULL REFERENCES auth.users (id),
  matur_me         timestamptz NOT NULL,
  ta_sistolike     smallint,
  ta_diastolike    smallint,
  pulsi            smallint,
  temperatura      numeric(3, 1),
  spo2             smallint,
  frymemarrja      smallint,
  shenimi          text,
  krijuar_me       timestamptz NOT NULL DEFAULT now(),
  -- Vetem kufij fizike per gabime shtypjeje; jo pragje klinike.
  CONSTRAINT sv_ta_s CHECK (ta_sistolike IS NULL OR ta_sistolike BETWEEN 40 AND 300),
  CONSTRAINT sv_ta_d CHECK (ta_diastolike IS NULL OR ta_diastolike BETWEEN 20 AND 200),
  CONSTRAINT sv_ta_cift CHECK ((ta_sistolike IS NULL) = (ta_diastolike IS NULL)),
  CONSTRAINT sv_ta_rend CHECK (ta_sistolike IS NULL OR ta_sistolike > ta_diastolike),
  CONSTRAINT sv_pulsi CHECK (pulsi IS NULL OR pulsi BETWEEN 20 AND 250),
  CONSTRAINT sv_temp CHECK (temperatura IS NULL OR temperatura BETWEEN 30 AND 45),
  CONSTRAINT sv_spo2 CHECK (spo2 IS NULL OR spo2 BETWEEN 50 AND 100),
  CONSTRAINT sv_fr CHECK (frymemarrja IS NULL OR frymemarrja BETWEEN 4 AND 60),
  CONSTRAINT sv_shenimi CHECK (shenimi IS NULL OR char_length(shenimi) <= 300),
  CONSTRAINT sv_te_pakten_nje CHECK (
    num_nonnulls(ta_sistolike, pulsi, temperatura, spo2, frymemarrja) > 0
  )
);
CREATE INDEX IF NOT EXISTS sv_hospitalizimi_idx ON public.shenjat_vitale (hospitalizimi_id, matur_me DESC);

CREATE TABLE IF NOT EXISTS public.disponueshmeria (
  user_id        uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  statusi        text NOT NULL,
  perditesuar_me timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT di_statusi_valid CHECK (statusi IN ('I_LIRE', 'I_ZENE', 'NE_PUSHIM'))
);

CREATE TABLE IF NOT EXISTS public.dorezimet_e_nderrimit (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dorezuar_nga uuid NOT NULL REFERENCES auth.users (id),
  fillimi      timestamptz NOT NULL,
  mbarimi      timestamptz NOT NULL,
  permbledhja  jsonb NOT NULL,
  shenimi      text,
  krijuar_me   timestamptz NOT NULL DEFAULT now(),
  pranuar_nga  uuid REFERENCES auth.users (id),
  pranuar_me   timestamptz,
  CONSTRAINT dn_shenimi CHECK (shenimi IS NULL OR char_length(shenimi) <= 1000),
  CONSTRAINT dn_pranimi CHECK ((pranuar_nga IS NULL) = (pranuar_me IS NULL)),
  CONSTRAINT dn_jo_vetes CHECK (pranuar_nga IS NULL OR pranuar_nga <> dorezuar_nga)
);
-- Nje dorezim i hapur per infermiere: konfirmimi i ri e perditeson.
CREATE UNIQUE INDEX IF NOT EXISTS dn_nje_i_hapur ON public.dorezimet_e_nderrimit (dorezuar_nga) WHERE pranuar_me IS NULL;

-- ---------------------------------------------------------------
-- 3. Qasja: leximi me RLS, shkrimi vetem me RPC
-- ---------------------------------------------------------------

ALTER TABLE public.detyrat_e_kujdesit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.detyrat_historia ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mesazhet_e_kujdesit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shenjat_vitale ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.disponueshmeria ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dorezimet_e_nderrimit ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
  public.detyrat_e_kujdesit,
  public.detyrat_historia,
  public.mesazhet_e_kujdesit,
  public.shenjat_vitale,
  public.disponueshmeria,
  public.dorezimet_e_nderrimit
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.detyrat_e_kujdesit, public.mesazhet_e_kujdesit, public.shenjat_vitale TO authenticated;

DROP POLICY IF EXISTS m11_dk_leximi ON public.detyrat_e_kujdesit;
CREATE POLICY m11_dk_leximi ON public.detyrat_e_kujdesit
FOR SELECT TO authenticated USING (public._m11_qasja(hospitalizimi_id));

DROP POLICY IF EXISTS m11_mk_leximi ON public.mesazhet_e_kujdesit;
CREATE POLICY m11_mk_leximi ON public.mesazhet_e_kujdesit
FOR SELECT TO authenticated USING (public._m11_qasja(hospitalizimi_id));

DROP POLICY IF EXISTS m11_sv_leximi ON public.shenjat_vitale;
CREATE POLICY m11_sv_leximi ON public.shenjat_vitale
FOR SELECT TO authenticated USING (public._m11_qasja(hospitalizimi_id));

-- ---------------------------------------------------------------
-- 4. Detyrat e kujdesit
-- ---------------------------------------------------------------

CREATE OR REPLACE FUNCTION public._m11_historia_e_detyres(p_detyra uuid, p_vjeter text, p_ri text, p_shenim text DEFAULT NULL)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  INSERT INTO public.detyrat_historia (detyra_id, statusi_vjeter, statusi_ri, aktori_id, shenim)
  VALUES (p_detyra, p_vjeter, p_ri, auth.uid(), p_shenim);
$$;

CREATE OR REPLACE FUNCTION public.krijo_detyren(
  p_hospitalizimi uuid,
  p_pershkrimi text,
  p_prioriteti text DEFAULT 'normal',
  p_afati timestamptz DEFAULT NULL,
  p_lloji text DEFAULT 'DETYRE',
  p_caktuar_te uuid DEFAULT NULL
)
RETURNS public.detyrat_e_kujdesit
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.detyrat_e_kujdesit;
BEGIN
  PERFORM public._m11_kerko_qasjen(p_hospitalizimi, ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR']);

  IF p_caktuar_te IS NOT NULL AND NOT public._m11_eshte_infermiere(p_caktuar_te) THEN
    RAISE EXCEPTION 'Detyra mund t''i caktohet vetëm një infermiereje.' USING ERRCODE = 'P0001';
  END IF;
  IF p_afati IS NOT NULL AND p_afati < now() - interval '5 minutes' THEN
    RAISE EXCEPTION 'Afati nuk mund të jetë në të kaluarën.' USING ERRCODE = 'P0001';
  END IF;

  BEGIN
    INSERT INTO public.detyrat_e_kujdesit (hospitalizimi_id, lloji, pershkrimi, prioriteti, afati, krijuar_nga, caktuar_te)
    VALUES (p_hospitalizimi, coalesce(p_lloji, 'DETYRE'), btrim(coalesce(p_pershkrimi, '')),
            coalesce(p_prioriteti, 'normal'), p_afati, auth.uid(), p_caktuar_te)
    RETURNING * INTO v;
  EXCEPTION WHEN check_violation THEN
    RAISE EXCEPTION 'Përshkrimi 3–500 shkronja; lloji dhe prioriteti duhet të jenë të vlefshëm.' USING ERRCODE = 'P0001';
  END;

  PERFORM public._m11_historia_e_detyres(v.id, NULL, 'KRIJUAR');
  RETURN v;
END;
$$;

CREATE OR REPLACE FUNCTION public._m11_merr_detyren(p_detyra uuid)
RETURNS public.detyrat_e_kujdesit
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.detyrat_e_kujdesit;
BEGIN
  SELECT * INTO v FROM public.detyrat_e_kujdesit WHERE id = p_detyra FOR UPDATE;
  IF NOT FOUND OR NOT public._m11_qasja(v.hospitalizimi_id) THEN
    RAISE EXCEPTION 'Detyra nuk u gjet.' USING ERRCODE = '42501';
  END IF;
  RETURN v;
END;
$$;

CREATE OR REPLACE FUNCTION public.prano_detyren(p_detyra uuid)
RETURNS public.detyrat_e_kujdesit
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_roli text;
  v public.detyrat_e_kujdesit;
BEGIN
  v_roli := public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE']);
  v := public._m11_merr_detyren(p_detyra);

  IF v.statusi = 'PRANUAR' AND v.pranuar_nga = auth.uid() THEN
    RETURN v;
  END IF;
  IF v.statusi <> 'KRIJUAR' THEN
    RAISE EXCEPTION 'Detyra nuk është më në pritje.' USING ERRCODE = 'P0001';
  END IF;
  IF v.caktuar_te IS NOT NULL AND v.caktuar_te <> auth.uid() AND v_roli <> 'HEAD_NURSE' THEN
    RAISE EXCEPTION 'Kjo detyrë i është caktuar një infermiereje tjetër.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.detyrat_e_kujdesit
  SET statusi = 'PRANUAR', pranuar_nga = auth.uid(), pranuar_me = now(), caktuar_te = coalesce(caktuar_te, auth.uid())
  WHERE id = p_detyra RETURNING * INTO v;
  PERFORM public._m11_historia_e_detyres(p_detyra, 'KRIJUAR', 'PRANUAR');
  RETURN v;
END;
$$;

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

CREATE OR REPLACE FUNCTION public.anulo_detyren(p_detyra uuid)
RETURNS public.detyrat_e_kujdesit
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_roli text;
  v public.detyrat_e_kujdesit;
  v_vjeter text;
BEGIN
  v_roli := public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR']);
  v := public._m11_merr_detyren(p_detyra);
  IF v.statusi = 'ANULUAR' THEN
    RETURN v;
  END IF;
  IF v.krijuar_nga <> auth.uid() AND v_roli <> 'HEAD_NURSE' THEN
    RAISE EXCEPTION 'Vetëm kush e krijoi detyrën mund ta anulojë.' USING ERRCODE = '42501';
  END IF;
  IF v.statusi NOT IN ('KRIJUAR', 'PRANUAR') THEN
    RAISE EXCEPTION 'Detyra është mbyllur tashmë.' USING ERRCODE = 'P0001';
  END IF;
  v_vjeter := v.statusi;
  UPDATE public.detyrat_e_kujdesit SET statusi = 'ANULUAR', mbyllur_nga = auth.uid(), mbyllur_me = now()
  WHERE id = p_detyra RETURNING * INTO v;
  PERFORM public._m11_historia_e_detyres(p_detyra, v_vjeter, 'ANULUAR');
  RETURN v;
END;
$$;

-- Radha e detyrave (Smart Task Queue): detyrat e hapura me dhomen. Infermieret
-- shohin te gjitha (si M5); renditja behet ne aplikacion sipas prioritetit dhe afatit.
CREATE OR REPLACE FUNCTION public.radha_e_detyrave()
RETURNS TABLE (
  id uuid, hospitalizimi_id uuid, dhoma text, shtrati text, kodi text, lloji text, pershkrimi text,
  prioriteti text, afati timestamptz, statusi text, krijuar_nga uuid, krijuar_nga_emri text,
  caktuar_te uuid, pranuar_nga uuid, krijuar_me timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE']);
  RETURN QUERY
  SELECT d.id, d.hospitalizimi_id, h.dhoma, h.shtrati, p.kodi, d.lloji, d.pershkrimi, d.prioriteti, d.afati,
         d.statusi, d.krijuar_nga, public._m10_emri_i_plote(d.krijuar_nga), d.caktuar_te, d.pranuar_nga, d.krijuar_me
  FROM public.detyrat_e_kujdesit d
  JOIN public.hospitalizimet h ON h.id = d.hospitalizimi_id AND h.statusi = 'AKTIV'
  JOIN public.pacientet p ON p.id = h.pacienti_id
  WHERE d.statusi IN ('KRIJUAR', 'PRANUAR')
  LIMIT 300;
END;
$$;

-- ---------------------------------------------------------------
-- 5. Komunikimi mjek–infermier per pacientin
-- ---------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.dergo_mesazh(
  p_hospitalizimi uuid,
  p_teksti text,
  p_prioriteti text DEFAULT 'normal',
  p_kerkesa uuid DEFAULT NULL,
  p_detyra uuid DEFAULT NULL
)
RETURNS public.mesazhet_e_kujdesit
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_roli text;
  v public.mesazhet_e_kujdesit;
BEGIN
  v_roli := public._m11_kerko_qasjen(p_hospitalizimi, ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR']);

  IF p_kerkesa IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.service_requests WHERE id = p_kerkesa AND hospitalizimi_id = p_hospitalizimi
  ) THEN
    RAISE EXCEPTION 'Kërkesa nuk i përket këtij pacienti.' USING ERRCODE = 'P0001';
  END IF;
  IF p_detyra IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.detyrat_e_kujdesit WHERE id = p_detyra AND hospitalizimi_id = p_hospitalizimi
  ) THEN
    RAISE EXCEPTION 'Detyra nuk i përket këtij pacienti.' USING ERRCODE = 'P0001';
  END IF;

  BEGIN
    INSERT INTO public.mesazhet_e_kujdesit (hospitalizimi_id, derguesi_id, nga_mjeku, teksti, prioriteti, kerkesa_id, detyra_id)
    VALUES (p_hospitalizimi, auth.uid(), v_roli = 'DOCTOR', btrim(coalesce(p_teksti, '')),
            coalesce(p_prioriteti, 'normal'), p_kerkesa, p_detyra)
    RETURNING * INTO v;
  EXCEPTION WHEN check_violation THEN
    RAISE EXCEPTION 'Mesazhi duhet të ketë 1–1000 shkronja.' USING ERRCODE = 'P0001';
  END;
  RETURN v;
END;
$$;

-- Konfirmimi i pranimit: vetem pala tjeter (mjeku per mesazhet e infermieres
-- dhe anasjelltas), jo derguesi vete. Idempotent.
CREATE OR REPLACE FUNCTION public.konfirmo_mesazhin(p_mesazhi uuid)
RETURNS public.mesazhet_e_kujdesit
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_roli text;
  v public.mesazhet_e_kujdesit;
BEGIN
  v_roli := public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR']);
  SELECT * INTO v FROM public.mesazhet_e_kujdesit WHERE id = p_mesazhi FOR UPDATE;
  IF NOT FOUND OR NOT public._m11_qasja(v.hospitalizimi_id) THEN
    RAISE EXCEPTION 'Mesazhi nuk u gjet.' USING ERRCODE = '42501';
  END IF;
  IF v.konfirmuar_me IS NOT NULL THEN
    RETURN v;
  END IF;
  IF v.derguesi_id = auth.uid() OR v.nga_mjeku = (v_roli = 'DOCTOR') THEN
    RAISE EXCEPTION 'Pranimin e konfirmon pala tjetër.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.mesazhet_e_kujdesit SET konfirmuar_nga = auth.uid(), konfirmuar_me = now()
  WHERE id = p_mesazhi RETURNING * INTO v;
  RETURN v;
END;
$$;

-- ---------------------------------------------------------------
-- 6. Shenjat vitale (dokumentim nga infermierja)
-- ---------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.regjistro_shenjat(
  p_hospitalizimi uuid,
  p_ta_sistolike integer DEFAULT NULL,
  p_ta_diastolike integer DEFAULT NULL,
  p_pulsi integer DEFAULT NULL,
  p_temperatura numeric DEFAULT NULL,
  p_spo2 integer DEFAULT NULL,
  p_frymemarrja integer DEFAULT NULL,
  p_shenimi text DEFAULT NULL,
  p_matur_me timestamptz DEFAULT NULL
)
RETURNS public.shenjat_vitale
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.shenjat_vitale;
  v_koha timestamptz := coalesce(p_matur_me, now());
BEGIN
  PERFORM public._m11_kerko_qasjen(p_hospitalizimi, ARRAY['NURSE', 'HEAD_NURSE']);

  IF v_koha > now() + interval '2 minutes' OR v_koha < now() - interval '24 hours' THEN
    RAISE EXCEPTION 'Koha e matjes duhet të jetë brenda 24 orëve të fundit.' USING ERRCODE = 'P0001';
  END IF;

  BEGIN
    INSERT INTO public.shenjat_vitale (
      hospitalizimi_id, matur_nga, matur_me, ta_sistolike, ta_diastolike, pulsi,
      temperatura, spo2, frymemarrja, shenimi
    )
    VALUES (
      p_hospitalizimi, auth.uid(), v_koha, p_ta_sistolike, p_ta_diastolike, p_pulsi,
      round(p_temperatura, 1), p_spo2, p_frymemarrja, NULLIF(btrim(coalesce(p_shenimi, '')), '')
    )
    RETURNING * INTO v;
  EXCEPTION
    WHEN check_violation OR numeric_value_out_of_range THEN
      RAISE EXCEPTION 'Kontrollo vlerat: të paktën një matje dhe brenda kufijve fizikë.' USING ERRCODE = 'P0001';
  END;
  RETURN v;
END;
$$;

-- ---------------------------------------------------------------
-- 7. Disponueshmeria e stafit (e vendos vete personi)
-- ---------------------------------------------------------------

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
  IF p_statusi NOT IN ('I_LIRE', 'I_ZENE', 'NE_PUSHIM') THEN
    RAISE EXCEPTION 'Status i panjohur.' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.disponueshmeria (user_id, statusi) VALUES (auth.uid(), p_statusi)
  ON CONFLICT (user_id) DO UPDATE SET statusi = EXCLUDED.statusi, perditesuar_me = now()
  RETURNING * INTO v;
  RETURN v;
END;
$$;

CREATE OR REPLACE FUNCTION public.disponueshmeria_ime()
RETURNS public.disponueshmeria
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.disponueshmeria;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR']);
  SELECT * INTO v FROM public.disponueshmeria WHERE user_id = auth.uid();
  RETURN v;
END;
$$;

-- ---------------------------------------------------------------
-- 8. Kartela e pacientit, kerkesat dhe historiku
-- ---------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.kartela_e_pacientit(p_hospitalizimi uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_h public.hospitalizimet;
  v_kodi text;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR']);
  IF NOT public._m11_qasja(p_hospitalizimi) THEN
    RAISE EXCEPTION 'Nuk ke qasje në këtë pacient.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_h FROM public.hospitalizimet WHERE id = p_hospitalizimi;
  SELECT kodi INTO v_kodi FROM public.pacientet WHERE id = v_h.pacienti_id;

  RETURN jsonb_build_object(
    'hospitalizimi_id', v_h.id,
    'kodi', v_kodi,
    'dhoma', v_h.dhoma,
    'shtrati', v_h.shtrati,
    'statusi', v_h.statusi,
    'hapur_me', v_h.hapur_me,
    'ekipi', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'stafi_id', e.stafi_id,
        'emri', public._m10_emri_i_plote(e.stafi_id),
        'lloji', e.lloji,
        'disponueshmeria', d.statusi,
        'perditesuar_me', d.perditesuar_me
      ) ORDER BY e.lloji, e.filloi_me)
      FROM public.ekipi_i_kujdesit e
      LEFT JOIN public.disponueshmeria d ON d.user_id = e.stafi_id
      WHERE e.hospitalizimi_id = v_h.id AND e.perfundoi_me IS NULL
    ), '[]'::jsonb),
    'kerkesa_te_hapura', (SELECT count(*) FROM public.service_requests
                          WHERE hospitalizimi_id = v_h.id AND statusi NOT IN ('COMPLETED', 'CANCELLED')),
    'detyra_te_hapura', (SELECT count(*) FROM public.detyrat_e_kujdesit
                         WHERE hospitalizimi_id = v_h.id AND statusi IN ('KRIJUAR', 'PRANUAR')),
    'mesazhe_pa_konfirmuar', (SELECT count(*) FROM public.mesazhet_e_kujdesit
                              WHERE hospitalizimi_id = v_h.id AND konfirmuar_me IS NULL)
  );
END;
$$;

-- Kerkesat e pacientit per stafin e kartelës (mjeku i ekipit nuk i lexon me RLS te M5).
CREATE OR REPLACE FUNCTION public.kerkesat_e_hospitalizimit(p_hospitalizimi uuid)
RETURNS TABLE (
  id uuid, kategoria text, pershkrimi text, statusi text, prioriteti text,
  burimi text, krijuar_me timestamptz, perditesuar_me timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR']);
  IF NOT public._m11_qasja(p_hospitalizimi) THEN
    RAISE EXCEPTION 'Nuk ke qasje në këtë pacient.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT r.id, r.kategoria, r.pershkrimi, r.statusi, r.prioriteti, r.burimi, r.krijuar_me, r.perditesuar_me
  FROM public.service_requests r
  WHERE r.hospitalizimi_id = p_hospitalizimi
  ORDER BY r.krijuar_me DESC
  LIMIT 100;
END;
$$;

-- Historiku kronologjik (Patient Timeline). Kthen kode; teksti perkthehet ne aplikacion.
CREATE OR REPLACE FUNCTION public.historiku_i_pacientit(p_hospitalizimi uuid)
RETURNS TABLE (koha timestamptz, lloji text, statusi text, teksti text, aktori text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR']);
  IF NOT public._m11_qasja(p_hospitalizimi) THEN
    RAISE EXCEPTION 'Nuk ke qasje në këtë pacient.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT * FROM (
    SELECT h.hapur_me, 'PRANIM'::text, NULL::text,
           h.dhoma || coalesce(' · ' || h.shtrati, ''), public._m10_emri_i_plote(h.hapur_nga)
    FROM public.hospitalizimet h WHERE h.id = p_hospitalizimi
    UNION ALL
    SELECT h.mbyllur_me, 'SHKARKIM', NULL, NULL, NULL
    FROM public.hospitalizimet h WHERE h.id = p_hospitalizimi AND h.mbyllur_me IS NOT NULL
    UNION ALL
    SELECT e.filloi_me, 'EKIPI', e.lloji, NULL, public._m10_emri_i_plote(e.stafi_id)
    FROM public.ekipi_i_kujdesit e WHERE e.hospitalizimi_id = p_hospitalizimi
    UNION ALL
    SELECT t.ndodhur_me, 'KERKESE', t.statusi_ri, r.kategoria, public._m10_emri_i_plote(t.aktori_id)
    FROM public.task_status_history t
    JOIN public.service_requests r ON r.id = t.kerkesa_id
    WHERE r.hospitalizimi_id = p_hospitalizimi
    UNION ALL
    SELECT dh.ndodhur_me, 'DETYRE', dh.statusi_ri, d.pershkrimi, public._m10_emri_i_plote(dh.aktori_id)
    FROM public.detyrat_historia dh
    JOIN public.detyrat_e_kujdesit d ON d.id = dh.detyra_id
    WHERE d.hospitalizimi_id = p_hospitalizimi
    UNION ALL
    SELECT m.krijuar_me, 'MESAZH', CASE WHEN m.nga_mjeku THEN 'MJEKU' ELSE 'INFERMIERJA' END,
           left(m.teksti, 140), public._m10_emri_i_plote(m.derguesi_id)
    FROM public.mesazhet_e_kujdesit m WHERE m.hospitalizimi_id = p_hospitalizimi
    UNION ALL
    SELECT s.matur_me, 'MATJE', NULL, NULL, public._m10_emri_i_plote(s.matur_nga)
    FROM public.shenjat_vitale s WHERE s.hospitalizimi_id = p_hospitalizimi
  ) AS x (koha, lloji, statusi, teksti, aktori)
  ORDER BY x.koha DESC
  LIMIT 200;
END;
$$;

-- ---------------------------------------------------------------
-- 9. Dorezimi i nderrimit
-- ---------------------------------------------------------------

-- Permbledhja ndertohet vetem nga te dhenat e regjistruara (pa AI, pa tekst te sajuar).
CREATE OR REPLACE FUNCTION public._m11_permbledhja(p_infermierja uuid, p_fillimi timestamptz)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH te_miat AS (
    SELECT h.id, h.dhoma, h.shtrati, p.kodi
    FROM public.ekipi_i_kujdesit e
    JOIN public.hospitalizimet h ON h.id = e.hospitalizimi_id AND h.statusi = 'AKTIV'
    JOIN public.pacientet p ON p.id = h.pacienti_id
    WHERE e.stafi_id = p_infermierja AND e.lloji = 'INFERMIERE' AND e.perfundoi_me IS NULL
  )
  SELECT jsonb_build_object(
    'fillimi', p_fillimi,
    'mbarimi', now(),
    'pacientet', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'hospitalizimi_id', id, 'kodi', kodi, 'dhoma', dhoma, 'shtrati', shtrati) ORDER BY dhoma, shtrati)
      FROM te_miat), '[]'::jsonb),
    'detyra_te_kryera', (SELECT count(*) FROM public.detyrat_e_kujdesit
                         WHERE mbyllur_nga = p_infermierja AND statusi = 'KRYER' AND mbyllur_me >= p_fillimi),
    'kerkesa_te_kryera', (SELECT count(*) FROM public.task_status_history
                          WHERE aktori_id = p_infermierja AND statusi_ri = 'COMPLETED' AND ndodhur_me >= p_fillimi),
    'matje', (SELECT count(*) FROM public.shenjat_vitale WHERE matur_nga = p_infermierja AND krijuar_me >= p_fillimi),
    'detyra_te_hapura', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', d.id, 'dhoma', h.dhoma, 'pershkrimi', left(d.pershkrimi, 160), 'statusi', d.statusi,
        'prioriteti', d.prioriteti, 'afati', d.afati, 'lloji', d.lloji) ORDER BY d.afati NULLS LAST, d.krijuar_me)
      FROM public.detyrat_e_kujdesit d
      JOIN public.hospitalizimet h ON h.id = d.hospitalizimi_id AND h.statusi = 'AKTIV'
      WHERE d.statusi IN ('KRIJUAR', 'PRANUAR')
        AND (d.hospitalizimi_id IN (SELECT id FROM te_miat)
             OR d.caktuar_te = p_infermierja OR d.pranuar_nga = p_infermierja)), '[]'::jsonb),
    'kerkesa_te_hapura', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', r.id, 'dhoma', r.dhoma, 'kategoria', r.kategoria, 'statusi', r.statusi,
        'pershkrimi', left(r.pershkrimi, 160)) ORDER BY r.krijuar_me)
      FROM public.service_requests r
      WHERE r.statusi NOT IN ('COMPLETED', 'CANCELLED')
        AND (r.infermieri_id = p_infermierja
             OR (r.statusi = 'PENDING' AND r.hospitalizimi_id IN (SELECT id FROM te_miat)))), '[]'::jsonb),
    'mesazhe_pa_konfirmuar', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', m.id, 'dhoma', h.dhoma, 'teksti', left(m.teksti, 160), 'nga_mjeku', m.nga_mjeku) ORDER BY m.krijuar_me)
      FROM public.mesazhet_e_kujdesit m
      JOIN public.hospitalizimet h ON h.id = m.hospitalizimi_id
      WHERE m.konfirmuar_me IS NULL AND m.hospitalizimi_id IN (SELECT id FROM te_miat)), '[]'::jsonb)
  );
$$;

CREATE OR REPLACE FUNCTION public.draft_i_dorezimit(p_fillimi timestamptz)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE']);
  IF p_fillimi IS NULL OR p_fillimi > now() OR p_fillimi < now() - interval '16 hours' THEN
    RAISE EXCEPTION 'Fillimi i ndërrimit duhet të jetë brenda 16 orëve të fundit.' USING ERRCODE = 'P0001';
  END IF;
  RETURN public._m11_permbledhja(auth.uid(), p_fillimi);
END;
$$;

-- Permbledhja ruhet nga serveri (klienti nuk e dergon), me shenimin e infermieres.
CREATE OR REPLACE FUNCTION public.konfirmo_dorezimin(p_fillimi timestamptz, p_shenimi text DEFAULT NULL)
RETURNS public.dorezimet_e_nderrimit
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.dorezimet_e_nderrimit;
  v_permbledhja jsonb;
  v_shenimi text := NULLIF(btrim(coalesce(p_shenimi, '')), '');
BEGIN
  v_permbledhja := public.draft_i_dorezimit(p_fillimi);
  IF v_shenimi IS NOT NULL AND char_length(v_shenimi) > 1000 THEN
    RAISE EXCEPTION 'Shënimi mund të ketë deri në 1000 shkronja.' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.dorezimet_e_nderrimit
  SET fillimi = p_fillimi, mbarimi = now(), permbledhja = v_permbledhja, shenimi = v_shenimi, krijuar_me = now()
  WHERE dorezuar_nga = auth.uid() AND pranuar_me IS NULL
  RETURNING * INTO v;

  IF NOT FOUND THEN
    INSERT INTO public.dorezimet_e_nderrimit (dorezuar_nga, fillimi, mbarimi, permbledhja, shenimi)
    VALUES (auth.uid(), p_fillimi, now(), v_permbledhja, v_shenimi)
    RETURNING * INTO v;
  END IF;
  RETURN v;
END;
$$;

CREATE OR REPLACE FUNCTION public.dorezimet_e_hapura()
RETURNS TABLE (
  id uuid, dorezuar_nga uuid, emri text, fillimi timestamptz, mbarimi timestamptz,
  permbledhja jsonb, shenimi text, krijuar_me timestamptz, eshte_imi boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE']);
  RETURN QUERY
  SELECT d.id, d.dorezuar_nga, public._m10_emri_i_plote(d.dorezuar_nga), d.fillimi, d.mbarimi,
         d.permbledhja, d.shenimi, d.krijuar_me, d.dorezuar_nga = auth.uid()
  FROM public.dorezimet_e_nderrimit d
  WHERE d.pranuar_me IS NULL AND d.krijuar_me > now() - interval '24 hours'
  ORDER BY d.krijuar_me DESC;
END;
$$;

-- Pranimi i dorezimit transferon pergjegjesite: pacientet e ekipit dhe
-- detyrat e hapura kalojne te infermierja qe e pranon (me histori).
CREATE OR REPLACE FUNCTION public.prano_dorezimin(p_dorezimi uuid)
RETURNS public.dorezimet_e_nderrimit
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.dorezimet_e_nderrimit;
  v_h uuid;
  v_detyra record;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE']);
  SELECT * INTO v FROM public.dorezimet_e_nderrimit WHERE id = p_dorezimi FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dorëzimi nuk u gjet.' USING ERRCODE = 'P0001';
  END IF;
  IF v.pranuar_nga = auth.uid() THEN
    RETURN v;
  END IF;
  IF v.pranuar_me IS NOT NULL THEN
    RAISE EXCEPTION 'Dorëzimin e ka pranuar një infermiere tjetër.' USING ERRCODE = 'P0001';
  END IF;
  IF v.dorezuar_nga = auth.uid() THEN
    RAISE EXCEPTION 'Dorëzimin e pranon infermierja e ndërrimit tjetër.' USING ERRCODE = '42501';
  END IF;

  FOR v_h IN
    SELECT (x ->> 'hospitalizimi_id')::uuid FROM jsonb_array_elements(v.permbledhja -> 'pacientet') AS x
  LOOP
    IF EXISTS (
      SELECT 1 FROM public.ekipi_i_kujdesit e JOIN public.hospitalizimet h ON h.id = e.hospitalizimi_id
      WHERE e.hospitalizimi_id = v_h AND e.stafi_id = v.dorezuar_nga AND e.perfundoi_me IS NULL AND h.statusi = 'AKTIV'
    ) THEN
      UPDATE public.ekipi_i_kujdesit SET perfundoi_me = now()
      WHERE hospitalizimi_id = v_h AND stafi_id = v.dorezuar_nga AND perfundoi_me IS NULL;
      IF NOT EXISTS (
        SELECT 1 FROM public.ekipi_i_kujdesit
        WHERE hospitalizimi_id = v_h AND stafi_id = auth.uid() AND perfundoi_me IS NULL
      ) THEN
        INSERT INTO public.ekipi_i_kujdesit (hospitalizimi_id, stafi_id, lloji) VALUES (v_h, auth.uid(), 'INFERMIERE');
      END IF;
    END IF;
  END LOOP;

  FOR v_detyra IN
    SELECT id, statusi FROM public.detyrat_e_kujdesit
    WHERE statusi IN ('KRIJUAR', 'PRANUAR') AND (caktuar_te = v.dorezuar_nga OR pranuar_nga = v.dorezuar_nga)
    FOR UPDATE
  LOOP
    UPDATE public.detyrat_e_kujdesit
    SET caktuar_te = auth.uid(),
        pranuar_nga = CASE WHEN statusi = 'PRANUAR' THEN auth.uid() ELSE pranuar_nga END
    WHERE id = v_detyra.id;
    PERFORM public._m11_historia_e_detyres(v_detyra.id, v_detyra.statusi, v_detyra.statusi,
                                           'Transferuar me dorëzimin e ndërrimit');
  END LOOP;

  UPDATE public.dorezimet_e_nderrimit SET pranuar_nga = auth.uid(), pranuar_me = now()
  WHERE id = p_dorezimi RETURNING * INTO v;
  RETURN v;
END;
$$;

-- ---------------------------------------------------------------
-- 10. Shkarkimi mbyll detyrat e hapura (me histori)
-- ---------------------------------------------------------------

CREATE OR REPLACE FUNCTION public._m11_pas_shkarkimit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_d record;
BEGIN
  FOR v_d IN
    SELECT id, statusi FROM public.detyrat_e_kujdesit
    WHERE hospitalizimi_id = NEW.id AND statusi IN ('KRIJUAR', 'PRANUAR')
    FOR UPDATE
  LOOP
    UPDATE public.detyrat_e_kujdesit SET statusi = 'ANULUAR', mbyllur_nga = auth.uid(), mbyllur_me = now()
    WHERE id = v_d.id;
    PERFORM public._m11_historia_e_detyres(v_d.id, v_d.statusi, 'ANULUAR', 'Pacienti u shkarkua');
  END LOOP;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS m11_pas_shkarkimit ON public.hospitalizimet;
CREATE TRIGGER m11_pas_shkarkimit
AFTER UPDATE OF statusi ON public.hospitalizimet
FOR EACH ROW
WHEN (OLD.statusi = 'AKTIV' AND NEW.statusi = 'MBYLLUR')
EXECUTE FUNCTION public._m11_pas_shkarkimit();

-- ---------------------------------------------------------------
-- 11. Realtime per kartelen (RLS vlen edhe per ngjarjet)
-- ---------------------------------------------------------------

DO $$
DECLARE
  v_tabela text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    RAISE NOTICE 'Publikimi supabase_realtime mungon; M11 nuk e ndryshon.';
    RETURN;
  END IF;
  FOREACH v_tabela IN ARRAY ARRAY['detyrat_e_kujdesit', 'mesazhet_e_kujdesit', 'shenjat_vitale'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = v_tabela
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_tabela);
    END IF;
  END LOOP;
END;
$$;

-- ---------------------------------------------------------------
-- 12. Te drejtat e funksioneve
-- ---------------------------------------------------------------

REVOKE ALL ON FUNCTION
  public._m11_qasja(uuid),
  public._m11_kerko_qasjen(uuid, text[]),
  public._m11_eshte_infermiere(uuid),
  public._m11_historia_e_detyres(uuid, text, text, text),
  public._m11_merr_detyren(uuid),
  public._m11_permbledhja(uuid, timestamptz),
  public._m11_pas_shkarkimit(),
  public.krijo_detyren(uuid, text, text, timestamptz, text, uuid),
  public.prano_detyren(uuid),
  public.mbyll_detyren(uuid, boolean, text),
  public.anulo_detyren(uuid),
  public.radha_e_detyrave(),
  public.dergo_mesazh(uuid, text, text, uuid, uuid),
  public.konfirmo_mesazhin(uuid),
  public.regjistro_shenjat(uuid, integer, integer, integer, numeric, integer, integer, text, timestamptz),
  public.vendos_disponueshmerine(text),
  public.disponueshmeria_ime(),
  public.kartela_e_pacientit(uuid),
  public.kerkesat_e_hospitalizimit(uuid),
  public.historiku_i_pacientit(uuid),
  public.draft_i_dorezimit(timestamptz),
  public.konfirmo_dorezimin(timestamptz, text),
  public.dorezimet_e_hapura(),
  public.prano_dorezimin(uuid)
FROM PUBLIC, anon, authenticated;

-- `_m11_qasja` perdoret nga politikat RLS te leximit, prandaj duhet e ekzekutueshme;
-- tregon vetem nese perdoruesi vete ka qasje ne nje hospitalizim.
GRANT EXECUTE ON FUNCTION
  public._m11_qasja(uuid),
  public.krijo_detyren(uuid, text, text, timestamptz, text, uuid),
  public.prano_detyren(uuid),
  public.mbyll_detyren(uuid, boolean, text),
  public.anulo_detyren(uuid),
  public.radha_e_detyrave(),
  public.dergo_mesazh(uuid, text, text, uuid, uuid),
  public.konfirmo_mesazhin(uuid),
  public.regjistro_shenjat(uuid, integer, integer, integer, numeric, integer, integer, text, timestamptz),
  public.vendos_disponueshmerine(text),
  public.disponueshmeria_ime(),
  public.kartela_e_pacientit(uuid),
  public.kerkesat_e_hospitalizimit(uuid),
  public.historiku_i_pacientit(uuid),
  public.draft_i_dorezimit(timestamptz),
  public.konfirmo_dorezimin(timestamptz, text),
  public.dorezimet_e_hapura(),
  public.prano_dorezimin(uuid)
TO authenticated;

COMMIT;
