-- HospitalFlow One — M13: Lokacionet dhe ftesat (Faza N1 e navigimit)
--
--   * hierarkia Spitali → Ndertesa → Kati → Reparti → Dhoma → Shtrati, me udhezime tekstuale;
--   * ftesa per te shkuar ne nje vend: mjek/infermiere → pacient, mjek ↔ infermiere;
--     me skadim, konfirmim, arritje te shenuar me dore dhe historik;
--   * shoqerimi per pacientin qe nuk duhet te shkoje vete (kerkese "levizje" e lidhur me ftesen).
--
-- Pa GPS, pa koordinata te perdoruesit, pa gjurmim dhe pa pune ne sfond:
-- skadimi llogaritet kur lexohet ose ndryshohet nje ftese.
-- Strukturat sintetike te spitalit jane ne supabase/seed, jo ketu.

BEGIN;

-- ---------------------------------------------------------------
-- 1. Lokacionet
-- ---------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.lokacionet (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lloji       text NOT NULL,
  prind_id    uuid REFERENCES public.lokacionet (id),
  kodi        text NOT NULL,
  emri        text NOT NULL,
  -- Kod i rastesishem pa kuptim, per link/QR ne N2. Nuk mbart te dhena.
  kodi_publik text NOT NULL UNIQUE DEFAULT ('LK-' || upper(substr(md5(gen_random_uuid()::text), 1, 8))),
  udhezimet   text,
  aksesueshem boolean NOT NULL DEFAULT true,
  aktiv       boolean NOT NULL DEFAULT true,
  krijuar_me  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT lk_lloji_valid CHECK (lloji IN ('SPITALI', 'NDERTESA', 'KATI', 'REPARTI', 'DHOMA', 'SHTRATI')),
  CONSTRAINT lk_kodi CHECK (char_length(btrim(kodi)) BETWEEN 1 AND 40),
  CONSTRAINT lk_emri CHECK (char_length(btrim(emri)) BETWEEN 1 AND 80),
  CONSTRAINT lk_udhezimet CHECK (udhezimet IS NULL OR char_length(udhezimet) <= 300),
  CONSTRAINT lk_spitali_pa_prind CHECK ((lloji = 'SPITALI') = (prind_id IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS lk_kodi_unik_ne_prind
  ON public.lokacionet (coalesce(prind_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(kodi));
CREATE INDEX IF NOT EXISTS lk_prind_idx ON public.lokacionet (prind_id);

-- Prindi duhet te jete niveli paraardhes (p.sh. dhoma nen repart).
CREATE OR REPLACE FUNCTION public._m13_kontrollo_prindin()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_nivelet text[] := ARRAY['SPITALI', 'NDERTESA', 'KATI', 'REPARTI', 'DHOMA', 'SHTRATI'];
  v_prindi text;
BEGIN
  IF NEW.prind_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT lloji INTO v_prindi FROM public.lokacionet WHERE id = NEW.prind_id;
  IF v_prindi IS NULL OR array_position(v_nivelet, v_prindi) <> array_position(v_nivelet, NEW.lloji) - 1 THEN
    RAISE EXCEPTION 'Lokacioni % duhet të jetë nën nivelin paraardhës.', NEW.lloji USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS m13_kontrollo_prindin ON public.lokacionet;
CREATE TRIGGER m13_kontrollo_prindin
BEFORE INSERT OR UPDATE OF prind_id, lloji ON public.lokacionet
FOR EACH ROW EXECUTE FUNCTION public._m13_kontrollo_prindin();

ALTER TABLE public.lokacionet ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.lokacionet FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.lokacionet TO authenticated;
-- Stafi sheh strukturen per te zgjedhur destinacionin; pacienti vetem permes ftesave te veta.
DROP POLICY IF EXISTS m13_lk_leximi ON public.lokacionet;
CREATE POLICY m13_lk_leximi ON public.lokacionet
FOR SELECT TO authenticated
USING (public.roli_im() IN ('NURSE', 'HEAD_NURSE', 'DOCTOR', 'CLEANER', 'ADMIN'));

-- Rruga nga spitali deri te vendi: emrat dhe udhezimet, nivel pas niveli.
CREATE OR REPLACE FUNCTION public._m13_rruga(p_lokacioni uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH RECURSIVE r AS (
    SELECT l.id, l.prind_id, l.lloji, l.emri, l.udhezimet, l.aksesueshem, 0 AS thellesia
    FROM public.lokacionet l WHERE l.id = p_lokacioni
    UNION ALL
    SELECT p.id, p.prind_id, p.lloji, p.emri, p.udhezimet, p.aksesueshem, r.thellesia + 1
    FROM public.lokacionet p JOIN r ON p.id = r.prind_id
  )
  SELECT coalesce(
    jsonb_agg(jsonb_build_object('lloji', lloji, 'emri', emri, 'udhezimet', udhezimet, 'aksesueshem', aksesueshem)
              ORDER BY thellesia DESC),
    '[]'::jsonb)
  FROM r;
$$;

CREATE OR REPLACE FUNCTION public.shto_lokacionin(
  p_prind uuid,
  p_lloji text,
  p_kodi text,
  p_emri text,
  p_udhezimet text DEFAULT NULL,
  p_aksesueshem boolean DEFAULT true
)
RETURNS public.lokacionet
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.lokacionet;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
  BEGIN
    INSERT INTO public.lokacionet (prind_id, lloji, kodi, emri, udhezimet, aksesueshem)
    VALUES (p_prind, p_lloji, btrim(coalesce(p_kodi, '')), btrim(coalesce(p_emri, '')), nullif(btrim(p_udhezimet), ''), coalesce(p_aksesueshem, true))
    RETURNING * INTO v;
  EXCEPTION
    WHEN check_violation OR not_null_violation THEN
      RAISE EXCEPTION 'Kontrollo llojin, kodin dhe emrin e vendit.' USING ERRCODE = 'P0001';
    WHEN unique_violation THEN
      RAISE EXCEPTION 'Ky kod ekziston tashmë në këtë nivel.' USING ERRCODE = 'P0001';
  END;
  RETURN v;
END;
$$;

CREATE OR REPLACE FUNCTION public.vendos_lokacionin_aktiv(p_lokacioni uuid, p_aktiv boolean)
RETURNS public.lokacionet
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.lokacionet;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
  UPDATE public.lokacionet SET aktiv = coalesce(p_aktiv, true) WHERE id = p_lokacioni RETURNING * INTO v;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lokacioni nuk u gjet.' USING ERRCODE = 'P0002';
  END IF;
  RETURN v;
END;
$$;

-- ---------------------------------------------------------------
-- 2. Lidhja me tabelat ekzistuese (teksti i vjeter ruhet)
-- ---------------------------------------------------------------

ALTER TABLE public.hospitalizimet
  ADD COLUMN IF NOT EXISTS dhoma_id uuid REFERENCES public.lokacionet (id),
  ADD COLUMN IF NOT EXISTS nevojitet_shoqerim boolean NOT NULL DEFAULT false;
ALTER TABLE public.service_requests
  ADD COLUMN IF NOT EXISTS dhoma_id uuid REFERENCES public.lokacionet (id);

-- Dhoma e shkruar si tekst lidhet me lokacionin vetem kur kodi perputhet me sakte nje dhome aktive.
CREATE OR REPLACE FUNCTION public._m13_gjej_dhomen()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ids uuid[];
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.dhoma IS NOT DISTINCT FROM OLD.dhoma AND NEW.dhoma_id IS NOT NULL THEN
    RETURN NEW;
  END IF;
  SELECT array_agg(id) INTO v_ids
  FROM public.lokacionet
  WHERE lloji = 'DHOMA' AND aktiv AND lower(kodi) = lower(btrim(NEW.dhoma));
  NEW.dhoma_id := CASE WHEN cardinality(v_ids) = 1 THEN v_ids[1] ELSE NULL END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS m13_gjej_dhomen ON public.hospitalizimet;
CREATE TRIGGER m13_gjej_dhomen
BEFORE INSERT OR UPDATE OF dhoma ON public.hospitalizimet
FOR EACH ROW EXECUTE FUNCTION public._m13_gjej_dhomen();

-- Kerkesa e lidhur me nje hospitalizim merr dhomen e tij.
CREATE OR REPLACE FUNCTION public._m13_dhoma_e_kerkeses()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.dhoma_id IS NULL AND NEW.hospitalizimi_id IS NOT NULL THEN
    SELECT dhoma_id INTO NEW.dhoma_id FROM public.hospitalizimet WHERE id = NEW.hospitalizimi_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS m13_dhoma_e_kerkeses ON public.service_requests;
CREATE TRIGGER m13_dhoma_e_kerkeses
BEFORE INSERT ON public.service_requests
FOR EACH ROW EXECUTE FUNCTION public._m13_dhoma_e_kerkeses();

CREATE OR REPLACE FUNCTION public.vendos_shoqerimin(p_hospitalizimi uuid, p_nevojitet boolean)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m11_kerko_qasjen(p_hospitalizimi, ARRAY['NURSE', 'HEAD_NURSE']);
  UPDATE public.hospitalizimet SET nevojitet_shoqerim = coalesce(p_nevojitet, false) WHERE id = p_hospitalizimi;
  RETURN coalesce(p_nevojitet, false);
END;
$$;

CREATE OR REPLACE FUNCTION public.shoqerimi_i_pacientit(p_hospitalizimi uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m11_kerko_qasjen(p_hospitalizimi, ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR']);
  RETURN (SELECT nevojitet_shoqerim FROM public.hospitalizimet WHERE id = p_hospitalizimi);
END;
$$;

-- Kolleget qe mund te ftohen (mjek/infermiere), pa veten.
CREATE OR REPLACE FUNCTION public.kolleget_per_ftese()
RETURNS TABLE (id uuid, emri text, roli text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR']);
  RETURN QUERY
  SELECT r.user_id, public._m10_emri_i_plote(r.user_id), r.role::text
  FROM public.user_roles r
  WHERE r.role IN ('NURSE', 'HEAD_NURSE', 'DOCTOR') AND r.user_id <> auth.uid()
  ORDER BY r.role::text, public._m10_emri_i_plote(r.user_id) NULLS LAST
  LIMIT 200;
END;
$$;

-- ---------------------------------------------------------------
-- 3. Ftesat
-- ---------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.ftesat_e_lokacionit (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  derguesi_id             uuid NOT NULL REFERENCES auth.users (id),
  marresi_id              uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  hospitalizimi_id        uuid REFERENCES public.hospitalizimet (id),
  destinacioni_id         uuid NOT NULL REFERENCES public.lokacionet (id),
  termini_id              uuid REFERENCES public.appointments (id),
  qellimi                 text NOT NULL,
  shenimi                 text,
  ora_e_takimit           timestamptz,
  statusi                 text NOT NULL DEFAULT 'DERGUAR',
  krijuar_me              timestamptz NOT NULL DEFAULT now(),
  skadon_me               timestamptz NOT NULL,
  pare_me                 timestamptz,
  konfirmuar_me           timestamptz,
  arritur_me              timestamptz,
  menyra_e_arritjes       text,
  arritja_nga             uuid REFERENCES auth.users (id),
  anuluar_nga             uuid REFERENCES auth.users (id),
  kerkon_shoqerim         boolean NOT NULL DEFAULT false,
  kerkesa_e_shoqerimit_id uuid UNIQUE REFERENCES public.service_requests (id),
  CONSTRAINT ft_statusi CHECK (statusi IN ('DERGUAR', 'PARE', 'KONFIRMUAR', 'ARRITUR', 'ANULUAR', 'SKADUAR')),
  CONSTRAINT ft_qellimi CHECK (qellimi IN ('KONSULTE', 'EKZAMINIM', 'TAKIM_ME_STAF', 'TJETER')),
  CONSTRAINT ft_shenimi CHECK (shenimi IS NULL OR char_length(shenimi) <= 200),
  CONSTRAINT ft_jo_vetes CHECK (marresi_id <> derguesi_id),
  CONSTRAINT ft_skadimi CHECK (skadon_me > krijuar_me AND skadon_me <= krijuar_me + interval '24 hours'),
  -- QR_E_VERIFIKUAR rezervohet per N2; ne N1 arritja shenohet vetem me dore.
  CONSTRAINT ft_menyra CHECK (menyra_e_arritjes IS NULL OR menyra_e_arritjes IN ('MANUALE', 'QR_E_VERIFIKUAR')),
  CONSTRAINT ft_arritja CHECK ((statusi = 'ARRITUR') = (arritur_me IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS ft_marresi_idx ON public.ftesat_e_lokacionit (marresi_id, krijuar_me DESC);
CREATE INDEX IF NOT EXISTS ft_derguesi_idx ON public.ftesat_e_lokacionit (derguesi_id, krijuar_me DESC);

CREATE TABLE IF NOT EXISTS public.ftesat_historia (
  id             bigserial PRIMARY KEY,
  ftesa_id       uuid NOT NULL REFERENCES public.ftesat_e_lokacionit (id) ON DELETE CASCADE,
  statusi_vjeter text,
  statusi_ri     text NOT NULL,
  aktori_id      uuid REFERENCES auth.users (id),
  shenim         text,
  ndodhur_me     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS fh_ftesa_idx ON public.ftesat_historia (ftesa_id, ndodhur_me);

ALTER TABLE public.ftesat_e_lokacionit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ftesat_historia ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ftesat_e_lokacionit, public.ftesat_historia FROM PUBLIC, anon, authenticated;
-- Leximi (per Realtime te stafit) vetem nga dy palet e ftesës; shkrimi vetem me RPC.
GRANT SELECT ON TABLE public.ftesat_e_lokacionit TO authenticated;
DROP POLICY IF EXISTS m13_ft_leximi ON public.ftesat_e_lokacionit;
CREATE POLICY m13_ft_leximi ON public.ftesat_e_lokacionit
FOR SELECT TO authenticated
USING (derguesi_id = auth.uid() OR marresi_id = auth.uid());

CREATE OR REPLACE FUNCTION public._m13_historia(p_ftesa uuid, p_vjeter text, p_ri text, p_shenim text DEFAULT NULL)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  INSERT INTO public.ftesat_historia (ftesa_id, statusi_vjeter, statusi_ri, aktori_id, shenim)
  VALUES (p_ftesa, p_vjeter, p_ri, auth.uid(), p_shenim);
$$;

-- Skadimi pa pune ne sfond: ftesat e hapura pertej afatit kalojne ne SKADUAR kur preken.
CREATE OR REPLACE FUNCTION public._m13_skado(p_perdoruesi uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH skaduara AS (
    UPDATE public.ftesat_e_lokacionit
    SET statusi = 'SKADUAR'
    WHERE statusi IN ('DERGUAR', 'PARE', 'KONFIRMUAR') AND skadon_me <= now()
      AND (marresi_id = p_perdoruesi OR derguesi_id = p_perdoruesi)
    RETURNING id
  )
  INSERT INTO public.ftesat_historia (ftesa_id, statusi_vjeter, statusi_ri, aktori_id, shenim)
  SELECT id, NULL, 'SKADUAR', NULL, 'Afati kaloi' FROM skaduara;
$$;

-- Ftesa e hapur e marresit. Per ftese te huaj, te skaduar ose te anuluar: i njejti gabim.
CREATE OR REPLACE FUNCTION public._m13_ftesa_ime(p_ftesa uuid)
RETURNS public.ftesat_e_lokacionit
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.ftesat_e_lokacionit;
BEGIN
  PERFORM public._m13_skado(auth.uid());
  -- Kontrolli i afatit ketu mbron edhe kur gabimi me poshte e kthen mbrapsht shenimin SKADUAR.
  SELECT * INTO v FROM public.ftesat_e_lokacionit
  WHERE id = p_ftesa AND marresi_id = auth.uid() AND statusi NOT IN ('ANULUAR', 'SKADUAR')
    AND (statusi = 'ARRITUR' OR skadon_me > now())
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ftesa nuk u gjet.' USING ERRCODE = 'P0002';
  END IF;
  RETURN v;
END;
$$;

-- Kerkesa "levizje" e lidhur me ftesen (nje e vetme per ftese).
CREATE OR REPLACE FUNCTION public._m13_krijo_shoqerimin(p_ftesa uuid, p_nga_pacienti boolean)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_f public.ftesat_e_lokacionit;
  v_h public.hospitalizimet;
  v_emri text;
  v_id uuid;
BEGIN
  SELECT * INTO v_f FROM public.ftesat_e_lokacionit WHERE id = p_ftesa FOR UPDATE;
  IF v_f.kerkesa_e_shoqerimit_id IS NOT NULL THEN
    RETURN v_f.kerkesa_e_shoqerimit_id;
  END IF;
  SELECT * INTO v_h FROM public.hospitalizimet WHERE id = v_f.hospitalizimi_id;
  SELECT emri INTO v_emri FROM public.lokacionet WHERE id = v_f.destinacioni_id;

  INSERT INTO public.service_requests (
    kategoria, dhoma, shtrati, pershkrimi, prioriteti, krijuar_nga, hospitalizimi_id, burimi, lloji_pacientit
  )
  VALUES (
    'levizje', v_h.dhoma, v_h.shtrati,
    'Shoqërim për në ' || v_emri || coalesce(' në ' || to_char(v_f.ora_e_takimit AT TIME ZONE 'Europe/Belgrade', 'HH24:MI'), ''),
    'normal', auth.uid(), v_h.id,
    CASE WHEN p_nga_pacienti THEN 'PACIENT' ELSE 'STAF' END,
    CASE WHEN p_nga_pacienti THEN 'levizje' ELSE NULL END
  )
  RETURNING id INTO v_id;
  PERFORM public._m5_historia(v_id, NULL, 'PENDING', 'Shoqërim për ftesën e lokacionit');

  UPDATE public.ftesat_e_lokacionit SET kerkon_shoqerim = true, kerkesa_e_shoqerimit_id = v_id WHERE id = p_ftesa;
  PERFORM public._m13_historia(p_ftesa, v_f.statusi, v_f.statusi, 'U kërkua shoqërim');
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.dergo_ftesen(
  p_destinacioni uuid,
  p_qellimi text,
  p_hospitalizimi uuid DEFAULT NULL,
  p_marresi uuid DEFAULT NULL,
  p_shenimi text DEFAULT NULL,
  p_ora timestamptz DEFAULT NULL,
  p_skadon_pas_minutash integer DEFAULT 120,
  p_termini uuid DEFAULT NULL
)
RETURNS public.ftesat_e_lokacionit
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_roli text;
  v_marresi uuid;
  v_shoqerim boolean := false;
  v public.ftesat_e_lokacionit;
BEGIN
  v_roli := public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR']);

  IF (p_hospitalizimi IS NULL) = (p_marresi IS NULL) THEN
    RAISE EXCEPTION 'Zgjidh ose pacientin ose një koleg.' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.lokacionet WHERE id = p_destinacioni AND aktiv AND lloji <> 'SPITALI') THEN
    RAISE EXCEPTION 'Zgjidh një vend aktiv.' USING ERRCODE = 'P0001';
  END IF;
  IF p_skadon_pas_minutash IS NULL OR p_skadon_pas_minutash NOT BETWEEN 15 AND 1440 THEN
    RAISE EXCEPTION 'Afati i ftesës duhet të jetë 15 minuta deri në 24 orë.' USING ERRCODE = 'P0001';
  END IF;

  IF p_hospitalizimi IS NOT NULL THEN
    -- Mjeku vetem per pacientet e ekipit; infermieret per cdo pacient te shtruar (si ne M11).
    PERFORM public._m11_kerko_qasjen(p_hospitalizimi, ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR']);
    SELECT perdoruesi_id INTO v_marresi FROM public.lidhjet_e_pacientit
    WHERE hospitalizimi_id = p_hospitalizimi AND perfundoi_me IS NULL;
    IF v_marresi IS NULL THEN
      RAISE EXCEPTION 'Pacienti nuk ka telefon të lidhur.' USING ERRCODE = 'P0001';
    END IF;
    SELECT nevojitet_shoqerim INTO v_shoqerim FROM public.hospitalizimet WHERE id = p_hospitalizimi;
  ELSE
    IF p_marresi = auth.uid() OR NOT EXISTS (
      SELECT 1 FROM public.user_roles WHERE user_id = p_marresi AND role IN ('NURSE', 'HEAD_NURSE', 'DOCTOR')
    ) THEN
      RAISE EXCEPTION 'Marrësi nuk u gjet.' USING ERRCODE = 'P0001';
    END IF;
    v_marresi := p_marresi;
  END IF;

  IF p_termini IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.appointments
    WHERE id = p_termini AND statusi IN ('REQUESTED', 'ACCEPTED')
      AND ARRAY[mjeku_id, infermieri_id] @> ARRAY[auth.uid(), v_marresi]
  ) THEN
    RAISE EXCEPTION 'Termini nuk i përket dy palëve të ftesës.' USING ERRCODE = 'P0001';
  END IF;

  BEGIN
    INSERT INTO public.ftesat_e_lokacionit (
      derguesi_id, marresi_id, hospitalizimi_id, destinacioni_id, termini_id, qellimi, shenimi,
      ora_e_takimit, skadon_me, kerkon_shoqerim
    )
    VALUES (
      auth.uid(), v_marresi, p_hospitalizimi, p_destinacioni, p_termini, p_qellimi, nullif(btrim(p_shenimi), ''),
      p_ora, now() + make_interval(mins => p_skadon_pas_minutash), coalesce(v_shoqerim, false)
    )
    RETURNING * INTO v;
  EXCEPTION WHEN check_violation THEN
    RAISE EXCEPTION 'Kontrollo qëllimin dhe shënimin (deri në 200 shkronja).' USING ERRCODE = 'P0001';
  END;
  PERFORM public._m13_historia(v.id, NULL, 'DERGUAR', NULL);

  -- Pacienti qe nuk duhet te shkoje vete: shoqerimi kerkohet menjehere.
  IF v.kerkon_shoqerim THEN
    PERFORM public._m13_krijo_shoqerimin(v.id, false);
    SELECT * INTO v FROM public.ftesat_e_lokacionit WHERE id = v.id;
  END IF;
  RETURN v;
END;
$$;

-- Pamja e nje ftese per marresin (pa te dhena te tjera te derguesit).
CREATE OR REPLACE FUNCTION public._m13_pamja(p_f public.ftesat_e_lokacionit, p_si_pacient boolean)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'id', p_f.id,
    'derguesi', CASE WHEN p_si_pacient THEN public._m10_emri_i_shkurter(p_f.derguesi_id)
                     ELSE public._m10_emri_i_plote(p_f.derguesi_id) END,
    'qellimi', p_f.qellimi,
    'shenimi', p_f.shenimi,
    'ora_e_takimit', p_f.ora_e_takimit,
    'statusi', p_f.statusi,
    'krijuar_me', p_f.krijuar_me,
    'skadon_me', p_f.skadon_me,
    'arritur_me', p_f.arritur_me,
    'destinacioni', l.emri,
    'rruga', public._m13_rruga(l.id),
    'kerkon_shoqerim', p_f.kerkon_shoqerim,
    'shoqerimi_statusi', (SELECT statusi FROM public.service_requests WHERE id = p_f.kerkesa_e_shoqerimit_id)
  )
  FROM public.lokacionet l WHERE l.id = p_f.destinacioni_id;
$$;

CREATE OR REPLACE FUNCTION public.ftesat_e_mia()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_roli text;
BEGIN
  v_roli := public._m5_kerko_rolin(ARRAY['PATIENT', 'NURSE', 'HEAD_NURSE', 'DOCTOR']);
  PERFORM public._m13_skado(auth.uid());
  RETURN coalesce((
    SELECT jsonb_agg(public._m13_pamja(f, v_roli = 'PATIENT') ORDER BY (f.statusi IN ('DERGUAR', 'PARE', 'KONFIRMUAR')) DESC, f.krijuar_me DESC)
    FROM public.ftesat_e_lokacionit f
    WHERE f.marresi_id = auth.uid()
      AND (f.statusi IN ('DERGUAR', 'PARE', 'KONFIRMUAR') OR f.krijuar_me > now() - interval '24 hours')
  ), '[]'::jsonb);
END;
$$;

CREATE OR REPLACE FUNCTION public.ftesat_e_derguara()
RETURNS TABLE (
  id uuid, marresi text, eshte_pacient boolean, destinacioni text, qellimi text, ora_e_takimit timestamptz,
  statusi text, krijuar_me timestamptz, skadon_me timestamptz, arritur_me timestamptz,
  kerkon_shoqerim boolean, hospitalizimi_id uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR']);
  PERFORM public._m13_skado(auth.uid());
  RETURN QUERY
  SELECT f.id,
         -- Pacienti njihet me kodin dhe dhomen, kurre me emer.
         CASE WHEN f.hospitalizimi_id IS NOT NULL
              THEN p.kodi || ' · ' || h.dhoma
              ELSE public._m10_emri_i_plote(f.marresi_id) END,
         f.hospitalizimi_id IS NOT NULL,
         l.emri, f.qellimi, f.ora_e_takimit, f.statusi, f.krijuar_me, f.skadon_me, f.arritur_me,
         f.kerkon_shoqerim, f.hospitalizimi_id
  FROM public.ftesat_e_lokacionit f
  JOIN public.lokacionet l ON l.id = f.destinacioni_id
  LEFT JOIN public.hospitalizimet h ON h.id = f.hospitalizimi_id
  LEFT JOIN public.pacientet p ON p.id = h.pacienti_id
  WHERE f.derguesi_id = auth.uid()
    AND (f.statusi IN ('DERGUAR', 'PARE', 'KONFIRMUAR') OR f.krijuar_me > now() - interval '24 hours')
  ORDER BY (f.statusi IN ('DERGUAR', 'PARE', 'KONFIRMUAR')) DESC, f.krijuar_me DESC
  LIMIT 50;
END;
$$;

CREATE OR REPLACE FUNCTION public.hap_ftesen(p_ftesa uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_roli text;
  v public.ftesat_e_lokacionit;
BEGIN
  v_roli := public._m5_kerko_rolin(ARRAY['PATIENT', 'NURSE', 'HEAD_NURSE', 'DOCTOR']);
  v := public._m13_ftesa_ime(p_ftesa);
  IF v.statusi = 'DERGUAR' THEN
    UPDATE public.ftesat_e_lokacionit SET statusi = 'PARE', pare_me = now() WHERE id = v.id RETURNING * INTO v;
    PERFORM public._m13_historia(v.id, 'DERGUAR', 'PARE');
  END IF;
  RETURN public._m13_pamja(v, v_roli = 'PATIENT');
END;
$$;

CREATE OR REPLACE FUNCTION public.konfirmo_ftesen(p_ftesa uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_roli text;
  v public.ftesat_e_lokacionit;
  v_vjeter text;
BEGIN
  v_roli := public._m5_kerko_rolin(ARRAY['PATIENT', 'NURSE', 'HEAD_NURSE', 'DOCTOR']);
  v := public._m13_ftesa_ime(p_ftesa);
  v_vjeter := v.statusi;
  IF v_vjeter IN ('DERGUAR', 'PARE') THEN
    UPDATE public.ftesat_e_lokacionit
    SET statusi = 'KONFIRMUAR', konfirmuar_me = now(), pare_me = coalesce(pare_me, now())
    WHERE id = v.id RETURNING * INTO v;
    PERFORM public._m13_historia(v.id, v_vjeter, 'KONFIRMUAR');
  END IF;
  RETURN public._m13_pamja(v, v_roli = 'PATIENT');
END;
$$;

-- "Arrita" nga marresi ose "Erdhi" nga derguesi. Me dore; nuk eshte prove pozicioni.
CREATE OR REPLACE FUNCTION public.shenjo_arritjen(p_ftesa uuid)
RETURNS public.ftesat_e_lokacionit
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.ftesat_e_lokacionit;
  v_vjeter text;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['PATIENT', 'NURSE', 'HEAD_NURSE', 'DOCTOR']);
  PERFORM public._m13_skado(auth.uid());
  SELECT * INTO v FROM public.ftesat_e_lokacionit
  WHERE id = p_ftesa AND (marresi_id = auth.uid() OR derguesi_id = auth.uid())
    AND statusi NOT IN ('ANULUAR', 'SKADUAR')
    AND (statusi = 'ARRITUR' OR skadon_me > now())
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ftesa nuk u gjet.' USING ERRCODE = 'P0002';
  END IF;
  IF v.statusi = 'ARRITUR' THEN
    RETURN v;
  END IF;
  v_vjeter := v.statusi;
  UPDATE public.ftesat_e_lokacionit
  SET statusi = 'ARRITUR', arritur_me = now(), menyra_e_arritjes = 'MANUALE', arritja_nga = auth.uid()
  WHERE id = v.id RETURNING * INTO v;
  PERFORM public._m13_historia(v.id, v_vjeter, 'ARRITUR', 'Shënuar me dorë');
  RETURN v;
END;
$$;

CREATE OR REPLACE FUNCTION public.anulo_ftesen(p_ftesa uuid)
RETURNS public.ftesat_e_lokacionit
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_roli text;
  v public.ftesat_e_lokacionit;
  v_vjeter text;
BEGIN
  v_roli := public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR']);
  PERFORM public._m13_skado(auth.uid());
  SELECT * INTO v FROM public.ftesat_e_lokacionit WHERE id = p_ftesa FOR UPDATE;
  IF NOT FOUND OR NOT (v.derguesi_id = auth.uid() OR v_roli = 'HEAD_NURSE') THEN
    RAISE EXCEPTION 'Ftesa nuk u gjet.' USING ERRCODE = 'P0002';
  END IF;
  IF v.statusi IN ('ANULUAR', 'SKADUAR', 'ARRITUR') THEN
    RETURN v;
  END IF;
  v_vjeter := v.statusi;
  UPDATE public.ftesat_e_lokacionit SET statusi = 'ANULUAR', anuluar_nga = auth.uid() WHERE id = v.id RETURNING * INTO v;
  PERFORM public._m13_historia(v.id, v_vjeter, 'ANULUAR');
  -- Shoqerimi qe s'eshte pranuar ende nuk nevojitet me.
  UPDATE public.service_requests SET statusi = 'CANCELLED', perditesuar_me = now()
  WHERE id = v.kerkesa_e_shoqerimit_id AND statusi = 'PENDING';
  IF FOUND THEN
    PERFORM public._m5_historia(v.kerkesa_e_shoqerimit_id, 'PENDING', 'CANCELLED', 'Anuluar: ftesa u anulua');
  END IF;
  RETURN v;
END;
$$;

-- Pacienti zgjedh "Me duhet shoqerim" ne vend qe te shkoje vete.
CREATE OR REPLACE FUNCTION public.kerko_shoqerim(p_ftesa uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.ftesat_e_lokacionit;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['PATIENT']);
  v := public._m13_ftesa_ime(p_ftesa);
  IF v.hospitalizimi_id IS NULL OR v.statusi = 'ARRITUR' THEN
    RAISE EXCEPTION 'Shoqërimi nuk mund të kërkohet për këtë ftesë.' USING ERRCODE = 'P0001';
  END IF;
  PERFORM public._m13_krijo_shoqerimin(v.id, true);
  SELECT * INTO v FROM public.ftesat_e_lokacionit WHERE id = v.id;
  RETURN public._m13_pamja(v, true);
END;
$$;

-- Shkarkimi anulon ftesat e hapura te pacientit.
CREATE OR REPLACE FUNCTION public._m13_pas_shkarkimit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  WITH anuluara AS (
    UPDATE public.ftesat_e_lokacionit SET statusi = 'ANULUAR', anuluar_nga = auth.uid()
    WHERE hospitalizimi_id = NEW.id AND statusi IN ('DERGUAR', 'PARE', 'KONFIRMUAR')
    RETURNING id
  )
  INSERT INTO public.ftesat_historia (ftesa_id, statusi_vjeter, statusi_ri, aktori_id, shenim)
  SELECT id, NULL, 'ANULUAR', auth.uid(), 'Pacienti u shkarkua' FROM anuluara;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS m13_pas_shkarkimit ON public.hospitalizimet;
CREATE TRIGGER m13_pas_shkarkimit
AFTER UPDATE OF statusi ON public.hospitalizimet
FOR EACH ROW
WHEN (OLD.statusi = 'AKTIV' AND NEW.statusi = 'MBYLLUR')
EXECUTE FUNCTION public._m13_pas_shkarkimit();

-- ---------------------------------------------------------------
-- 4. Realtime (stafi); pacienti perdor polling si ne M10
-- ---------------------------------------------------------------

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'ftesat_e_lokacionit'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.ftesat_e_lokacionit;
  END IF;
END;
$$;

-- ---------------------------------------------------------------
-- 5. Te drejtat e funksioneve
-- ---------------------------------------------------------------

REVOKE ALL ON FUNCTION
  public._m13_kontrollo_prindin(),
  public._m13_rruga(uuid),
  public._m13_gjej_dhomen(),
  public._m13_dhoma_e_kerkeses(),
  public._m13_historia(uuid, text, text, text),
  public._m13_skado(uuid),
  public._m13_ftesa_ime(uuid),
  public._m13_krijo_shoqerimin(uuid, boolean),
  public._m13_pamja(public.ftesat_e_lokacionit, boolean),
  public._m13_pas_shkarkimit(),
  public.shto_lokacionin(uuid, text, text, text, text, boolean),
  public.vendos_lokacionin_aktiv(uuid, boolean),
  public.vendos_shoqerimin(uuid, boolean),
  public.shoqerimi_i_pacientit(uuid),
  public.kolleget_per_ftese(),
  public.dergo_ftesen(uuid, text, uuid, uuid, text, timestamptz, integer, uuid),
  public.ftesat_e_mia(),
  public.ftesat_e_derguara(),
  public.hap_ftesen(uuid),
  public.konfirmo_ftesen(uuid),
  public.shenjo_arritjen(uuid),
  public.anulo_ftesen(uuid),
  public.kerko_shoqerim(uuid)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.shto_lokacionin(uuid, text, text, text, text, boolean),
  public.vendos_lokacionin_aktiv(uuid, boolean),
  public.vendos_shoqerimin(uuid, boolean),
  public.shoqerimi_i_pacientit(uuid),
  public.kolleget_per_ftese(),
  public.dergo_ftesen(uuid, text, uuid, uuid, text, timestamptz, integer, uuid),
  public.ftesat_e_mia(),
  public.ftesat_e_derguara(),
  public.hap_ftesen(uuid),
  public.konfirmo_ftesen(uuid),
  public.shenjo_arritjen(uuid),
  public.anulo_ftesen(uuid),
  public.kerko_shoqerim(uuid)
TO authenticated;

COMMIT;
