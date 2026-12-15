-- HospitalFlow One — M12: Plotesimet K1b (Smart Nurse / Smart Patient / Smart Doctor)
--
--   * shenimet infermierore (raportimi i gjendjes; pa redaktim, korrigjimi me shenim te ri);
--   * kontrollet e perseritura (Smart Round): detyra e radhes krijohet kur hapet
--     radha ose kartela, pa cron dhe pa pune ne sfond;
--   * perparesia e ekipit te kujdesit ne kryefaqen e infermieres (Smart Routing);
--   * eskalimi sipas protokollit: rregullat i vendos kryeinfermierja, te fikura si parazgjedhje;
--   * detyrat e derguara nga mjeku dhe kerkesa per asistence nga kartela;
--   * njoftimet e pacientit, vetem nga veprimet reale te stafit.
--
-- Pa diagnoza, pa terapi, pa vendime klinike automatike.

BEGIN;

-- ---------------------------------------------------------------
-- 1. Shenimet infermierore
-- ---------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.shenimet_infermierore (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hospitalizimi_id uuid NOT NULL REFERENCES public.hospitalizimet (id),
  autori_id        uuid NOT NULL REFERENCES auth.users (id),
  lloji            text NOT NULL DEFAULT 'VEZHGIM',
  teksti           text NOT NULL,
  korrigjon_id     uuid REFERENCES public.shenimet_infermierore (id),
  krijuar_me       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT si_lloji_valid CHECK (lloji IN ('VEZHGIM', 'NDRYSHIM', 'TJETER')),
  CONSTRAINT si_teksti_gjatesia CHECK (char_length(btrim(teksti)) BETWEEN 3 AND 2000)
);
CREATE INDEX IF NOT EXISTS si_hospitalizimi_idx ON public.shenimet_infermierore (hospitalizimi_id, krijuar_me DESC);

ALTER TABLE public.shenimet_infermierore ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.shenimet_infermierore FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.shenimet_infermierore TO authenticated;
DROP POLICY IF EXISTS m12_si_leximi ON public.shenimet_infermierore;
CREATE POLICY m12_si_leximi ON public.shenimet_infermierore
FOR SELECT TO authenticated USING (public._m11_qasja(hospitalizimi_id));

CREATE OR REPLACE FUNCTION public.shkruaj_shenimin(
  p_hospitalizimi uuid,
  p_teksti text,
  p_lloji text DEFAULT 'VEZHGIM',
  p_korrigjon uuid DEFAULT NULL
)
RETURNS public.shenimet_infermierore
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.shenimet_infermierore;
BEGIN
  PERFORM public._m11_kerko_qasjen(p_hospitalizimi, ARRAY['NURSE', 'HEAD_NURSE']);
  IF p_korrigjon IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.shenimet_infermierore WHERE id = p_korrigjon AND hospitalizimi_id = p_hospitalizimi
  ) THEN
    RAISE EXCEPTION 'Shënimi që korrigjohet nuk i përket këtij pacienti.' USING ERRCODE = 'P0001';
  END IF;
  BEGIN
    INSERT INTO public.shenimet_infermierore (hospitalizimi_id, autori_id, lloji, teksti, korrigjon_id)
    VALUES (p_hospitalizimi, auth.uid(), coalesce(p_lloji, 'VEZHGIM'), btrim(coalesce(p_teksti, '')), p_korrigjon)
    RETURNING * INTO v;
  EXCEPTION WHEN check_violation THEN
    RAISE EXCEPTION 'Shënimi duhet të ketë 3–2000 shkronja dhe një lloj të vlefshëm.' USING ERRCODE = 'P0001';
  END;
  RETURN v;
END;
$$;

-- ---------------------------------------------------------------
-- 2. Kontrollet e perseritura (Smart Round)
-- ---------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.kontrollet_e_perseritura (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hospitalizimi_id uuid NOT NULL REFERENCES public.hospitalizimet (id),
  pershkrimi       text NOT NULL,
  prioriteti       text NOT NULL DEFAULT 'normal',
  cdo_ore          smallint NOT NULL,
  deri_me          timestamptz,
  aktiv            boolean NOT NULL DEFAULT true,
  krijuar_nga      uuid NOT NULL REFERENCES auth.users (id),
  krijuar_me       timestamptz NOT NULL DEFAULT now(),
  ndalur_nga       uuid REFERENCES auth.users (id),
  ndalur_me        timestamptz,
  CONSTRAINT kp_pershkrimi CHECK (char_length(btrim(pershkrimi)) BETWEEN 3 AND 500),
  CONSTRAINT kp_prioriteti CHECK (prioriteti IN ('ulet', 'normal', 'larte')),
  CONSTRAINT kp_cdo_ore CHECK (cdo_ore BETWEEN 1 AND 24)
);

ALTER TABLE public.detyrat_e_kujdesit
  ADD COLUMN IF NOT EXISTS kontrolli_id uuid REFERENCES public.kontrollet_e_perseritura (id);
-- Nje detyre e hapur per kontroll: pa dyfishim edhe kur dy infermiere hapin radhen njekohesisht.
CREATE UNIQUE INDEX IF NOT EXISTS dk_nje_e_hapur_per_kontroll
  ON public.detyrat_e_kujdesit (kontrolli_id) WHERE kontrolli_id IS NOT NULL AND statusi IN ('KRIJUAR', 'PRANUAR');

ALTER TABLE public.kontrollet_e_perseritura ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.kontrollet_e_perseritura FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.kontrollet_e_perseritura TO authenticated;
DROP POLICY IF EXISTS m12_kp_leximi ON public.kontrollet_e_perseritura;
CREATE POLICY m12_kp_leximi ON public.kontrollet_e_perseritura
FOR SELECT TO authenticated USING (public._m11_qasja(hospitalizimi_id));

CREATE OR REPLACE FUNCTION public.krijo_kontrollin_e_perseritur(
  p_hospitalizimi uuid,
  p_pershkrimi text,
  p_cdo_ore integer,
  p_deri_me timestamptz DEFAULT NULL,
  p_prioriteti text DEFAULT 'normal'
)
RETURNS public.kontrollet_e_perseritura
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.kontrollet_e_perseritura;
  v_detyra uuid;
BEGIN
  PERFORM public._m11_kerko_qasjen(p_hospitalizimi, ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR']);
  IF p_deri_me IS NOT NULL AND p_deri_me <= now() THEN
    RAISE EXCEPTION 'Data e përfundimit duhet të jetë në të ardhmen.' USING ERRCODE = 'P0001';
  END IF;
  BEGIN
    INSERT INTO public.kontrollet_e_perseritura (hospitalizimi_id, pershkrimi, prioriteti, cdo_ore, deri_me, krijuar_nga)
    VALUES (p_hospitalizimi, btrim(coalesce(p_pershkrimi, '')), coalesce(p_prioriteti, 'normal'), p_cdo_ore, p_deri_me, auth.uid())
    RETURNING * INTO v;
  EXCEPTION WHEN check_violation OR not_null_violation THEN
    RAISE EXCEPTION 'Përshkrimi 3–500 shkronja dhe intervali 1–24 orë.' USING ERRCODE = 'P0001';
  END;

  INSERT INTO public.detyrat_e_kujdesit (hospitalizimi_id, lloji, pershkrimi, prioriteti, afati, krijuar_nga, kontrolli_id)
  VALUES (p_hospitalizimi, 'KONTROLL', v.pershkrimi, v.prioriteti, now() + make_interval(hours => v.cdo_ore), auth.uid(), v.id)
  RETURNING id INTO v_detyra;
  PERFORM public._m11_historia_e_detyres(v_detyra, NULL, 'KRIJUAR', 'Kontroll i përsëritur');
  RETURN v;
END;
$$;

-- Krijon detyren e radhes per kontrollet aktive pa detyre te hapur. Kthen sa u krijuan.
CREATE OR REPLACE FUNCTION public.gjenero_kontrollet()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_k record;
  v_afati timestamptz;
  v_detyra uuid;
  v_numri integer := 0;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR']);

  FOR v_k IN
    SELECT k.* FROM public.kontrollet_e_perseritura k
    JOIN public.hospitalizimet h ON h.id = k.hospitalizimi_id AND h.statusi = 'AKTIV'
    WHERE k.aktiv AND public._m11_qasja(k.hospitalizimi_id)
      AND NOT EXISTS (
        SELECT 1 FROM public.detyrat_e_kujdesit d
        WHERE d.kontrolli_id = k.id AND d.statusi IN ('KRIJUAR', 'PRANUAR')
      )
    FOR UPDATE OF k
  LOOP
    IF v_k.deri_me IS NOT NULL AND v_k.deri_me <= now() THEN
      UPDATE public.kontrollet_e_perseritura SET aktiv = false, ndalur_me = now() WHERE id = v_k.id;
      CONTINUE;
    END IF;
    SELECT max(afati) INTO v_afati FROM public.detyrat_e_kujdesit WHERE kontrolli_id = v_k.id;
    v_afati := greatest(coalesce(v_afati, v_k.krijuar_me) + make_interval(hours => v_k.cdo_ore), now());
    IF v_k.deri_me IS NOT NULL AND v_afati > v_k.deri_me THEN
      CONTINUE;
    END IF;
    BEGIN
      INSERT INTO public.detyrat_e_kujdesit (hospitalizimi_id, lloji, pershkrimi, prioriteti, afati, krijuar_nga, kontrolli_id)
      VALUES (v_k.hospitalizimi_id, 'KONTROLL', v_k.pershkrimi, v_k.prioriteti, v_afati, v_k.krijuar_nga, v_k.id)
      RETURNING id INTO v_detyra;
      PERFORM public._m11_historia_e_detyres(v_detyra, NULL, 'KRIJUAR', 'Kontroll i përsëritur');
      v_numri := v_numri + 1;
    EXCEPTION WHEN unique_violation THEN
      NULL; -- nje thirrje paralele e krijoi tashme
    END;
  END LOOP;
  RETURN v_numri;
END;
$$;

CREATE OR REPLACE FUNCTION public.ndalo_kontrollin(p_kontrolli uuid)
RETURNS public.kontrollet_e_perseritura
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.kontrollet_e_perseritura;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR']);
  SELECT * INTO v FROM public.kontrollet_e_perseritura WHERE id = p_kontrolli FOR UPDATE;
  IF NOT FOUND OR NOT public._m11_qasja(v.hospitalizimi_id) THEN
    RAISE EXCEPTION 'Kontrolli nuk u gjet.' USING ERRCODE = '42501';
  END IF;
  IF NOT v.aktiv THEN
    RETURN v;
  END IF;
  UPDATE public.kontrollet_e_perseritura SET aktiv = false, ndalur_nga = auth.uid(), ndalur_me = now()
  WHERE id = p_kontrolli RETURNING * INTO v;
  -- Detyra e hapur qe s'eshte pranuar ende anulohet me histori.
  WITH anuluar AS (
    UPDATE public.detyrat_e_kujdesit SET statusi = 'ANULUAR', mbyllur_nga = auth.uid(), mbyllur_me = now()
    WHERE kontrolli_id = p_kontrolli AND statusi = 'KRIJUAR'
    RETURNING id
  )
  INSERT INTO public.detyrat_historia (detyra_id, statusi_vjeter, statusi_ri, aktori_id, shenim)
  SELECT id, 'KRIJUAR', 'ANULUAR', auth.uid(), 'Kontrolli i përsëritur u ndal' FROM anuluar;
  RETURN v;
END;
$$;

CREATE OR REPLACE FUNCTION public._m12_pas_shkarkimit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE public.kontrollet_e_perseritura SET aktiv = false, ndalur_nga = auth.uid(), ndalur_me = now()
  WHERE hospitalizimi_id = NEW.id AND aktiv;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS m12_pas_shkarkimit ON public.hospitalizimet;
CREATE TRIGGER m12_pas_shkarkimit
AFTER UPDATE OF statusi ON public.hospitalizimet
FOR EACH ROW
WHEN (OLD.statusi = 'AKTIV' AND NEW.statusi = 'MBYLLUR')
EXECUTE FUNCTION public._m12_pas_shkarkimit();

-- ---------------------------------------------------------------
-- 3. Perparesia e ekipit (Smart Routing)
-- ---------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.hospitalizimet_e_ekipit_tim()
RETURNS SETOF uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR']);
  RETURN QUERY
  SELECT e.hospitalizimi_id
  FROM public.ekipi_i_kujdesit e
  JOIN public.hospitalizimet h ON h.id = e.hospitalizimi_id AND h.statusi = 'AKTIV'
  WHERE e.stafi_id = auth.uid() AND e.perfundoi_me IS NULL;
END;
$$;

-- ---------------------------------------------------------------
-- 4. Eskalimi sipas protokollit (i fikur derisa spitali te jape afatet)
-- ---------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.rregullat_e_eskalimit (
  kategoria       text PRIMARY KEY,
  minuta          smallint NOT NULL,
  aktiv           boolean NOT NULL DEFAULT false,
  perditesuar_nga uuid REFERENCES auth.users (id),
  perditesuar_me  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT re_kategoria_valid CHECK (kategoria IN (
    'asistence', 'levizje', 'kujdes_personal', 'shqetesim', 'pajisje', 'sherbime', 'koordinim_mjekesor', 'tjeter'
  )),
  CONSTRAINT re_minuta CHECK (minuta BETWEEN 5 AND 720)
);
ALTER TABLE public.rregullat_e_eskalimit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.rregullat_e_eskalimit FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.rregullat_e_eskalimit_lista()
RETURNS SETOF public.rregullat_e_eskalimit
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'ADMIN']);
  RETURN QUERY SELECT * FROM public.rregullat_e_eskalimit ORDER BY kategoria;
END;
$$;

CREATE OR REPLACE FUNCTION public.vendos_rregullin_e_eskalimit(p_kategoria text, p_minuta integer, p_aktiv boolean)
RETURNS public.rregullat_e_eskalimit
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.rregullat_e_eskalimit;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['HEAD_NURSE', 'ADMIN']);
  BEGIN
    INSERT INTO public.rregullat_e_eskalimit (kategoria, minuta, aktiv, perditesuar_nga)
    VALUES (p_kategoria, p_minuta, coalesce(p_aktiv, false), auth.uid())
    ON CONFLICT (kategoria) DO UPDATE
      SET minuta = EXCLUDED.minuta, aktiv = EXCLUDED.aktiv, perditesuar_nga = auth.uid(), perditesuar_me = now()
    RETURNING * INTO v;
  EXCEPTION WHEN check_violation OR not_null_violation THEN
    RAISE EXCEPTION 'Kategori e panjohur ose afat jashtë 5–720 minutave.' USING ERRCODE = 'P0001';
  END;
  RETURN v;
END;
$$;

-- Kerkesat ne pritje pertej afatit te rregullit aktiv (per kryeinfermieren).
CREATE OR REPLACE FUNCTION public.kerkesat_e_vonuara()
RETURNS TABLE (
  id uuid, kategoria text, dhoma text, shtrati text, burimi text,
  krijuar_me timestamptz, afati_minuta integer, vonesa_minuta integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['HEAD_NURSE', 'ADMIN']);
  RETURN QUERY
  SELECT r.id, r.kategoria, r.dhoma, r.shtrati, r.burimi, r.krijuar_me, g.minuta::int,
         (floor(extract(epoch FROM (now() - r.krijuar_me)) / 60))::int
  FROM public.service_requests r
  JOIN public.rregullat_e_eskalimit g ON g.kategoria = r.kategoria AND g.aktiv
  WHERE r.statusi = 'PENDING' AND r.krijuar_me < now() - make_interval(mins => g.minuta)
  ORDER BY r.krijuar_me
  LIMIT 100;
END;
$$;

-- ---------------------------------------------------------------
-- 5. Mjeku: detyrat e derguara dhe kerkesa per asistence nga kartela
-- ---------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.detyrat_e_mia_te_derguara()
RETURNS TABLE (
  id uuid, hospitalizimi_id uuid, dhoma text, shtrati text, kodi text, lloji text, pershkrimi text,
  prioriteti text, afati timestamptz, statusi text, pranuar_nga_emri text, mbyllur_me timestamptz,
  shenimi_i_mbylljes text, krijuar_me timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR']);
  RETURN QUERY
  SELECT d.id, d.hospitalizimi_id, h.dhoma, h.shtrati, p.kodi, d.lloji, d.pershkrimi, d.prioriteti, d.afati,
         d.statusi, public._m10_emri_i_plote(d.pranuar_nga), d.mbyllur_me, d.shenimi_i_mbylljes, d.krijuar_me
  FROM public.detyrat_e_kujdesit d
  JOIN public.hospitalizimet h ON h.id = d.hospitalizimi_id
  JOIN public.pacientet p ON p.id = h.pacienti_id
  WHERE d.krijuar_nga = auth.uid() AND d.kontrolli_id IS NULL
    AND (d.statusi IN ('KRIJUAR', 'PRANUAR') OR d.mbyllur_me > now() - interval '7 days')
  ORDER BY (d.statusi IN ('KRIJUAR', 'PRANUAR')) DESC, d.krijuar_me DESC
  LIMIT 100;
END;
$$;

-- Kerkese asistence e lidhur me hospitalizimin (dhoma dhe shtrati nga serveri).
CREATE OR REPLACE FUNCTION public.kerko_asistence(
  p_hospitalizimi uuid,
  p_kategoria text,
  p_pershkrimi text,
  p_prioriteti text DEFAULT 'normal',
  p_idempotence uuid DEFAULT NULL
)
RETURNS public.service_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.service_requests;
  v_h public.hospitalizimet;
BEGIN
  PERFORM public._m11_kerko_qasjen(p_hospitalizimi, ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR']);
  IF p_idempotence IS NOT NULL THEN
    SELECT * INTO v FROM public.service_requests WHERE celesi_idempotence = p_idempotence AND krijuar_nga = auth.uid();
    IF FOUND THEN
      RETURN v;
    END IF;
  END IF;
  SELECT * INTO v_h FROM public.hospitalizimet WHERE id = p_hospitalizimi;
  BEGIN
    INSERT INTO public.service_requests (
      kategoria, dhoma, shtrati, pershkrimi, prioriteti, krijuar_nga, celesi_idempotence, hospitalizimi_id, burimi
    )
    VALUES (
      p_kategoria, v_h.dhoma, v_h.shtrati, btrim(coalesce(p_pershkrimi, '')), coalesce(p_prioriteti, 'normal'),
      auth.uid(), p_idempotence, p_hospitalizimi, 'STAF'
    )
    RETURNING * INTO v;
  EXCEPTION WHEN check_violation THEN
    RAISE EXCEPTION 'Kontrollo kategorinë, prioritetin dhe përshkrimin.' USING ERRCODE = 'P0001';
  END;
  PERFORM public._m5_historia(v.id, NULL, 'PENDING', 'Kërkesa u krijua nga kartela');
  RETURN v;
END;
$$;

-- ---------------------------------------------------------------
-- 6. Njoftimet e pacientit (vetem veprime reale te stafit, pa detaje te brendshme)
-- ---------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.njoftimet_e_mia_si_pacient()
RETURNS TABLE (id bigint, kerkesa_id uuid, lloji text, statusi text, ndodhur_me timestamptz, nga text)
LANGUAGE plpgsql
STABLE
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
  SELECT t.id, r.id, r.lloji_pacientit,
         CASE t.statusi_ri
           WHEN 'ACCEPTED' THEN 'PRANUAR'
           WHEN 'IN_PROGRESS' THEN 'NE_PROCES'
           WHEN 'COMPLETED' THEN 'PERFUNDUAR'
           ELSE 'ANULUAR'
         END,
         t.ndodhur_me,
         public._m10_emri_i_shkurter(t.aktori_id)
  FROM public.task_status_history t
  JOIN public.service_requests r ON r.id = t.kerkesa_id
  WHERE r.hospitalizimi_id = v_h.id AND r.krijuar_nga = auth.uid() AND r.burimi = 'PACIENT'
    AND t.statusi_ri IN ('ACCEPTED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')
    AND t.aktori_id <> auth.uid()
  ORDER BY t.ndodhur_me DESC
  LIMIT 50;
END;
$$;

-- ---------------------------------------------------------------
-- 7. Realtime per shenimet
-- ---------------------------------------------------------------

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'shenimet_infermierore'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.shenimet_infermierore;
  END IF;
END;
$$;

-- ---------------------------------------------------------------
-- 8. Te drejtat e funksioneve
-- ---------------------------------------------------------------

REVOKE ALL ON FUNCTION
  public._m12_pas_shkarkimit(),
  public.shkruaj_shenimin(uuid, text, text, uuid),
  public.krijo_kontrollin_e_perseritur(uuid, text, integer, timestamptz, text),
  public.gjenero_kontrollet(),
  public.ndalo_kontrollin(uuid),
  public.hospitalizimet_e_ekipit_tim(),
  public.rregullat_e_eskalimit_lista(),
  public.vendos_rregullin_e_eskalimit(text, integer, boolean),
  public.kerkesat_e_vonuara(),
  public.detyrat_e_mia_te_derguara(),
  public.kerko_asistence(uuid, text, text, text, uuid),
  public.njoftimet_e_mia_si_pacient()
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.shkruaj_shenimin(uuid, text, text, uuid),
  public.krijo_kontrollin_e_perseritur(uuid, text, integer, timestamptz, text),
  public.gjenero_kontrollet(),
  public.ndalo_kontrollin(uuid),
  public.hospitalizimet_e_ekipit_tim(),
  public.rregullat_e_eskalimit_lista(),
  public.vendos_rregullin_e_eskalimit(text, integer, boolean),
  public.kerkesat_e_vonuara(),
  public.detyrat_e_mia_te_derguara(),
  public.kerko_asistence(uuid, text, text, text, uuid),
  public.njoftimet_e_mia_si_pacient()
TO authenticated;

COMMIT;
