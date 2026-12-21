-- HospitalFlow One — M30: harta dixhitale e spitalit (Faza S1/S2 e programit "Smart Hospital Digital Twin")
--
-- Pse ekziston:
--   * `lokacionet` (M13) mbetet hierarkia e vetme Spitali → Ndertesa → Kati → Reparti → Dhoma → Shtrati.
--     Ky migrim NUK krijon hierarki paralele: shton vetem grafin e navigimit mbi te.
--   * Harta ka versione: DRAFT → (VALIDIMI_DESHTOI | E_VALIDUAR) → PUBLIKUAR → ARKIVUAR.
--     Versioni i publikuar nuk ndryshon kurre; ndryshimi behet ne draft te ri. Rikthimi
--     ripublikon nje version te arkivuar. Kerkesat, detyrat dhe ftesat i referojne
--     `lokacionet.id`, prandaj historia e tyre nuk prishet kur harta ndryshon.
--   * Rruga llogaritet ne server (Dijkstra) pasi zbatohen rregullat e rolit, zonat e
--     kufizuara dhe mbylljet e perkohshme. Klienti nuk ka logjike rrugesh.
--   * Vendndodhja ka gjithmone burim (MANUALE / E_CAKTUAR / QR), kohe dhe skadim te shkurter.
--     Pa gjurmim te vazhdueshem; pa pikenisje te konfirmuar kthehet "KERKOHET_PIKENISJA".
--   * Distancat qe gjeneron aplikacioni nga skema jane DEMO (`demo = true`); distanca e
--     vendosur nga administratori e heq shenjen.
--   * Nuk eshte sistem evakuimi dhe nuk zevendeson sinjalistiken fizike te spitalit.

-- =====================================================================
-- 1. Tabelat
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.harta_versionet (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  spitali_id     uuid NOT NULL REFERENCES public.lokacionet (id),
  numri          integer NOT NULL,
  statusi        text NOT NULL DEFAULT 'DRAFT',
  shenimi        text,
  gabimet        jsonb NOT NULL DEFAULT '[]'::jsonb,
  paralajmerimet jsonb NOT NULL DEFAULT '[]'::jsonb,
  krijuar_nga    uuid REFERENCES auth.users (id),
  krijuar_me     timestamptz NOT NULL DEFAULT now(),
  validuar_me    timestamptz,
  publikuar_nga  uuid REFERENCES auth.users (id),
  publikuar_me   timestamptz,
  arkivuar_me    timestamptz,
  CONSTRAINT hv_statusi CHECK (statusi IN ('DRAFT', 'VALIDIMI_DESHTOI', 'E_VALIDUAR', 'PUBLIKUAR', 'ARKIVUAR')),
  CONSTRAINT hv_numri UNIQUE (spitali_id, numri),
  CONSTRAINT hv_shenimi CHECK (shenimi IS NULL OR char_length(shenimi) <= 200)
);
-- Nje version i publikuar dhe nje draft i hapur per spital.
CREATE UNIQUE INDEX IF NOT EXISTS hv_nje_i_publikuar ON public.harta_versionet (spitali_id) WHERE statusi = 'PUBLIKUAR';
CREATE UNIQUE INDEX IF NOT EXISTS hv_nje_draft ON public.harta_versionet (spitali_id)
  WHERE statusi IN ('DRAFT', 'VALIDIMI_DESHTOI', 'E_VALIDUAR');

CREATE TABLE IF NOT EXISTS public.harta_nyjet (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  versioni_id  uuid NOT NULL REFERENCES public.harta_versionet (id) ON DELETE CASCADE,
  kati_id      uuid NOT NULL REFERENCES public.lokacionet (id),
  lloji        text NOT NULL,
  lokacioni_id uuid REFERENCES public.lokacionet (id),
  emri         text,
  x            numeric(5, 2) NOT NULL,
  y            numeric(5, 2) NOT NULL,
  aksesueshme  boolean NOT NULL DEFAULT true,
  qasja        text NOT NULL DEFAULT 'TE_GJITHE',
  rolet        text[],
  -- Nyja e versionit te meparshem nga e cila u kopjua (historia e draftit).
  burimi_id    uuid,
  CONSTRAINT hn_lloji CHECK (lloji IN ('DHOME', 'DERE', 'KORRIDOR', 'ASHENSOR', 'SHKALLE', 'HYRJE',
                                       'RECEPSION', 'LABORATOR', 'FARMACI', 'DALJE_EMERGJENCE')),
  CONSTRAINT hn_pozicioni CHECK (x BETWEEN 0 AND 100 AND y BETWEEN 0 AND 100),
  CONSTRAINT hn_qasja CHECK (qasja IN ('TE_GJITHE', 'STAFI', 'KUFIZUAR')),
  CONSTRAINT hn_rolet CHECK (
    (qasja = 'KUFIZUAR') = (rolet IS NOT NULL AND cardinality(rolet) > 0)
    AND (rolet IS NULL OR rolet <@ ARRAY['ADMIN', 'DOCTOR', 'NURSE', 'HEAD_NURSE', 'CLEANER', 'PATIENT'])
  ),
  CONSTRAINT hn_dhoma_ka_vend CHECK (lloji <> 'DHOME' OR lokacioni_id IS NOT NULL),
  CONSTRAINT hn_emri CHECK (emri IS NULL OR char_length(btrim(emri)) BETWEEN 1 AND 80)
);
CREATE UNIQUE INDEX IF NOT EXISTS hn_vendi_unik ON public.harta_nyjet (versioni_id, lokacioni_id) WHERE lokacioni_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS hn_versioni_kati_idx ON public.harta_nyjet (versioni_id, kati_id);

CREATE TABLE IF NOT EXISTS public.harta_lidhjet (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  versioni_id uuid NOT NULL REFERENCES public.harta_versionet (id) ON DELETE CASCADE,
  nga_id      uuid NOT NULL REFERENCES public.harta_nyjet (id) ON DELETE CASCADE,
  deri_id     uuid NOT NULL REFERENCES public.harta_nyjet (id) ON DELETE CASCADE,
  lloji       text NOT NULL DEFAULT 'KORRIDOR',
  distanca_m  numeric(7, 1) NOT NULL,
  aksesueshme boolean NOT NULL DEFAULT true,
  demo        boolean NOT NULL DEFAULT false,
  CONSTRAINT hl_lloji CHECK (lloji IN ('KORRIDOR', 'DERE', 'ASHENSOR', 'SHKALLE', 'KALIM_NDERTESE')),
  CONSTRAINT hl_distanca CHECK (distanca_m > 0 AND distanca_m <= 5000),
  CONSTRAINT hl_jo_vetes CHECK (nga_id <> deri_id),
  CONSTRAINT hl_shkallet CHECK (lloji <> 'SHKALLE' OR NOT aksesueshme)
);
CREATE UNIQUE INDEX IF NOT EXISTS hl_cifti_unik
  ON public.harta_lidhjet (versioni_id, least(nga_id, deri_id), greatest(nga_id, deri_id));
CREATE INDEX IF NOT EXISTS hl_nga_idx ON public.harta_lidhjet (nga_id);
CREATE INDEX IF NOT EXISTS hl_deri_idx ON public.harta_lidhjet (deri_id);

-- Gjeometria e dhomave (`planimetria`) ne castin e publikimit: per historine dhe rikthimin.
CREATE TABLE IF NOT EXISTS public.harta_dhomat_e_versionit (
  versioni_id  uuid NOT NULL REFERENCES public.harta_versionet (id) ON DELETE CASCADE,
  lokacioni_id uuid NOT NULL REFERENCES public.lokacionet (id),
  x            numeric(5, 2) NOT NULL,
  y            numeric(5, 2) NOT NULL,
  gjeresia     numeric(5, 2) NOT NULL,
  lartesia     numeric(5, 2) NOT NULL,
  demo         boolean NOT NULL,
  PRIMARY KEY (versioni_id, lokacioni_id)
);

-- Mbyllje e perkohshme e nje nyjeje ose lidhjeje te versionit te publikuar.
CREATE TABLE IF NOT EXISTS public.harta_mbylljet (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nyja_id     uuid REFERENCES public.harta_nyjet (id) ON DELETE CASCADE,
  lidhja_id   uuid REFERENCES public.harta_lidhjet (id) ON DELETE CASCADE,
  arsyeja     text NOT NULL,
  deri        timestamptz NOT NULL,
  krijuar_nga uuid REFERENCES auth.users (id),
  krijuar_me  timestamptz NOT NULL DEFAULT now(),
  hequr_nga   uuid REFERENCES auth.users (id),
  hequr_me    timestamptz,
  CONSTRAINT hm_objekti CHECK ((nyja_id IS NULL) <> (lidhja_id IS NULL)),
  CONSTRAINT hm_arsyeja CHECK (char_length(btrim(arsyeja)) BETWEEN 3 AND 200),
  CONSTRAINT hm_afati CHECK (deri > krijuar_me AND deri <= krijuar_me + interval '30 days'),
  CONSTRAINT hm_heqja CHECK ((hequr_me IS NULL) = (hequr_nga IS NULL))
);

-- Vendndodhja e konfirmuar e perdoruesit (vetem e tij). Skadon shpejt; mbahet 1 dite.
CREATE TABLE IF NOT EXISTS public.vendndodhjet_e_konfirmuara (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  perdoruesi_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  lokacioni_id  uuid NOT NULL REFERENCES public.lokacionet (id),
  burimi        text NOT NULL,
  krijuar_me    timestamptz NOT NULL DEFAULT now(),
  skadon_me     timestamptz NOT NULL,
  CONSTRAINT vk_burimi CHECK (burimi IN ('MANUALE', 'E_CAKTUAR', 'QR')),
  CONSTRAINT vk_skadimi CHECK (skadon_me > krijuar_me AND skadon_me <= krijuar_me + interval '2 hours')
);
CREATE INDEX IF NOT EXISTS vk_perdoruesi_idx ON public.vendndodhjet_e_konfirmuara (perdoruesi_id, krijuar_me DESC);

-- =====================================================================
-- 2. Qasja: gjeometria lexohet vetem permes RPC-ve; stafi sheh vetem metadatat e
--    versionit te publikuar dhe mbylljet (per Realtime), pa gjeometri.
-- =====================================================================

ALTER TABLE public.harta_versionet ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.harta_nyjet ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.harta_lidhjet ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.harta_dhomat_e_versionit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.harta_mbylljet ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendndodhjet_e_konfirmuara ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.harta_versionet, public.harta_nyjet, public.harta_lidhjet,
  public.harta_dhomat_e_versionit, public.harta_mbylljet, public.vendndodhjet_e_konfirmuara
  FROM PUBLIC, anon, authenticated;

GRANT SELECT (id, spitali_id, numri, statusi, publikuar_me) ON public.harta_versionet TO authenticated;
DROP POLICY IF EXISTS m30_hv_leximi ON public.harta_versionet;
CREATE POLICY m30_hv_leximi ON public.harta_versionet FOR SELECT TO authenticated
USING (
  public.roli_im() = 'ADMIN'
  OR (statusi = 'PUBLIKUAR' AND public.roli_im() IN ('NURSE', 'HEAD_NURSE', 'DOCTOR', 'CLEANER'))
);

GRANT SELECT (id, nyja_id, lidhja_id, deri, hequr_me) ON public.harta_mbylljet TO authenticated;
DROP POLICY IF EXISTS m30_hm_leximi ON public.harta_mbylljet;
CREATE POLICY m30_hm_leximi ON public.harta_mbylljet FOR SELECT TO authenticated
USING (public.roli_im() IN ('NURSE', 'HEAD_NURSE', 'DOCTOR', 'CLEANER', 'ADMIN'));

-- =====================================================================
-- 3. Ndihmesat
-- =====================================================================

-- Paraardhesi i nje lloji te caktuar (ose vete vendi).
CREATE OR REPLACE FUNCTION public._m30_paraardhesi(p_lokacioni uuid, p_lloji text)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH RECURSIVE r AS (
    SELECT id, prind_id, lloji, 0 AS thellesia FROM public.lokacionet WHERE id = p_lokacioni
    UNION ALL
    SELECT l.id, l.prind_id, l.lloji, r.thellesia + 1
    FROM public.lokacionet l JOIN r ON l.id = r.prind_id
    WHERE r.thellesia < 8
  )
  SELECT id FROM r WHERE lloji = p_lloji ORDER BY thellesia LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public._m30_nyja_lejohet(p_qasja text, p_rolet text[], p_roli text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE p_qasja
    WHEN 'TE_GJITHE' THEN true
    WHEN 'STAFI' THEN p_roli IS DISTINCT FROM 'PATIENT'
    ELSE p_roli = ANY (coalesce(p_rolet, ARRAY[]::text[]))
  END;
$$;

-- Mbyllje aktive per nyjen ose lidhjen.
CREATE OR REPLACE FUNCTION public._m30_mbyllur(p_objekti uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.harta_mbylljet
    WHERE (nyja_id = p_objekti OR lidhja_id = p_objekti) AND hequr_me IS NULL AND deri > now()
  );
$$;

-- Versioni i hapur per ndryshim (vetem ADMIN). Cdo ndryshim e kthen ne DRAFT.
CREATE OR REPLACE FUNCTION public._m30_versioni_i_hapur(p_versioni uuid)
RETURNS public.harta_versionet
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.harta_versionet;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
  SELECT * INTO v FROM public.harta_versionet WHERE id = p_versioni FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Versioni i hartës nuk u gjet.' USING ERRCODE = 'P0001';
  END IF;
  IF v.statusi NOT IN ('DRAFT', 'VALIDIMI_DESHTOI', 'E_VALIDUAR') THEN
    RAISE EXCEPTION 'Versioni i publikuar ose i arkivuar nuk ndryshohet; krijo një draft të ri.' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.harta_versionet SET statusi = 'DRAFT', gabimet = '[]', paralajmerimet = '[]', validuar_me = NULL
  WHERE id = v.id;
  RETURN v;
END;
$$;

-- Kontrolli i nje versioni (pa e ndryshuar): gabimet bllokojne publikimin, paralajmerimet jo.
CREATE OR REPLACE FUNCTION public._m30_kontrollo(p_versioni uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.harta_versionet;
  v_gabimet jsonb := '[]'::jsonb;
  v_paral jsonb := '[]'::jsonb;
  v_n integer;
BEGIN
  SELECT * INTO v FROM public.harta_versionet WHERE id = p_versioni;

  SELECT count(*) INTO v_n FROM public.harta_nyjet WHERE versioni_id = p_versioni;
  IF v_n = 0 THEN
    RETURN jsonb_build_object('gabimet', jsonb_build_array(jsonb_build_object('kodi', 'PA_NYJE')), 'paralajmerimet', '[]'::jsonb);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.harta_nyjet WHERE versioni_id = p_versioni AND lloji = 'HYRJE') THEN
    v_gabimet := v_gabimet || jsonb_build_object('kodi', 'PA_HYRJE');
  END IF;

  -- Vende joaktive ose jashte spitalit.
  v_gabimet := v_gabimet || coalesce((
    SELECT jsonb_agg(jsonb_build_object('kodi', 'VEND_I_PAVLEFSHEM', 'nyja_id', n.id, 'emri', coalesce(n.emri, l.emri, n.lloji)))
    FROM public.harta_nyjet n
    JOIN public.lokacionet k ON k.id = n.kati_id
    LEFT JOIN public.lokacionet l ON l.id = n.lokacioni_id
    WHERE n.versioni_id = p_versioni
      AND (NOT k.aktiv OR k.lloji <> 'KATI'
           OR public._m30_paraardhesi(n.kati_id, 'SPITALI') IS DISTINCT FROM v.spitali_id
           OR (n.lokacioni_id IS NOT NULL AND (NOT l.aktiv
               OR public._m30_paraardhesi(n.lokacioni_id, 'KATI') IS DISTINCT FROM n.kati_id)))
  ), '[]'::jsonb);

  -- Lidhje qe nuk perputhen me katet: korridori brenda katit, ashensori/shkallet mes kateve
  -- te se njejtes ndertese, kalimi mes ndertesave te ndryshme.
  v_gabimet := v_gabimet || coalesce((
    SELECT jsonb_agg(jsonb_build_object('kodi', 'LIDHJE_E_PAVLEFSHME', 'lidhja_id', h.id, 'lloji', h.lloji))
    FROM public.harta_lidhjet h
    JOIN public.harta_nyjet a ON a.id = h.nga_id
    JOIN public.harta_nyjet b ON b.id = h.deri_id
    WHERE h.versioni_id = p_versioni AND (
      a.versioni_id <> p_versioni OR b.versioni_id <> p_versioni
      OR (h.lloji IN ('KORRIDOR', 'DERE') AND a.kati_id <> b.kati_id)
      OR (h.lloji IN ('ASHENSOR', 'SHKALLE') AND (a.kati_id = b.kati_id
          OR public._m30_paraardhesi(a.kati_id, 'NDERTESA') IS DISTINCT FROM public._m30_paraardhesi(b.kati_id, 'NDERTESA')))
      OR (h.lloji = 'KALIM_NDERTESE'
          AND public._m30_paraardhesi(a.kati_id, 'NDERTESA') IS NOT DISTINCT FROM public._m30_paraardhesi(b.kati_id, 'NDERTESA'))
    )
  ), '[]'::jsonb);

  -- Nyje qe nuk arrihen nga asnje hyrje (grafi pa drejtim, pa rregullat e roleve).
  WITH RECURSIVE brinjet AS (
    SELECT nga_id AS a, deri_id AS b FROM public.harta_lidhjet WHERE versioni_id = p_versioni
    UNION ALL
    SELECT deri_id, nga_id FROM public.harta_lidhjet WHERE versioni_id = p_versioni
  ), arritur AS (
    SELECT id FROM public.harta_nyjet WHERE versioni_id = p_versioni AND lloji = 'HYRJE'
    UNION
    SELECT br.b FROM brinjet br JOIN arritur ar ON ar.id = br.a
  )
  SELECT v_gabimet || coalesce(jsonb_agg(jsonb_build_object('kodi', 'NYJE_E_PALIDHUR', 'nyja_id', n.id,
           'emri', coalesce(n.emri, l.emri, n.lloji))), '[]'::jsonb)
  INTO v_gabimet
  FROM public.harta_nyjet n
  LEFT JOIN public.lokacionet l ON l.id = n.lokacioni_id
  WHERE n.versioni_id = p_versioni AND n.id NOT IN (SELECT id FROM arritur)
    AND EXISTS (SELECT 1 FROM public.harta_nyjet WHERE versioni_id = p_versioni AND lloji = 'HYRJE');

  -- Paralajmerim: dhoma qe nuk arrihen pa shkalle nga hyrja.
  WITH RECURSIVE brinjet AS (
    SELECT h.nga_id AS a, h.deri_id AS b FROM public.harta_lidhjet h
    JOIN public.harta_nyjet x ON x.id = h.nga_id JOIN public.harta_nyjet y ON y.id = h.deri_id
    WHERE h.versioni_id = p_versioni AND h.aksesueshme AND x.aksesueshme AND y.aksesueshme
    UNION ALL
    SELECT h.deri_id, h.nga_id FROM public.harta_lidhjet h
    JOIN public.harta_nyjet x ON x.id = h.nga_id JOIN public.harta_nyjet y ON y.id = h.deri_id
    WHERE h.versioni_id = p_versioni AND h.aksesueshme AND x.aksesueshme AND y.aksesueshme
  ), arritur AS (
    SELECT id FROM public.harta_nyjet WHERE versioni_id = p_versioni AND lloji = 'HYRJE' AND aksesueshme
    UNION
    SELECT br.b FROM brinjet br JOIN arritur ar ON ar.id = br.a
  )
  SELECT v_paral || coalesce(jsonb_agg(jsonb_build_object('kodi', 'PA_RRUGE_PA_SHKALLE', 'nyja_id', n.id,
           'emri', coalesce(n.emri, l.emri))), '[]'::jsonb)
  INTO v_paral
  FROM public.harta_nyjet n
  LEFT JOIN public.lokacionet l ON l.id = n.lokacioni_id
  WHERE n.versioni_id = p_versioni AND n.lloji = 'DHOME' AND n.id NOT IN (SELECT id FROM arritur);

  -- Paralajmerim: dhoma aktive te spitalit pa nyje ne harte.
  SELECT count(*) INTO v_n
  FROM public.lokacionet d
  WHERE d.lloji = 'DHOMA' AND d.aktiv
    AND public._m30_paraardhesi(d.id, 'SPITALI') = v.spitali_id
    AND NOT EXISTS (SELECT 1 FROM public.harta_nyjet n WHERE n.versioni_id = p_versioni AND n.lokacioni_id = d.id);
  IF v_n > 0 THEN
    v_paral := v_paral || jsonb_build_object('kodi', 'DHOMA_PA_NYJE', 'numri', v_n);
  END IF;

  -- Paralajmerim: distanca DEMO (te gjeneruara nga skema).
  SELECT count(*) INTO v_n FROM public.harta_lidhjet WHERE versioni_id = p_versioni AND demo;
  IF v_n > 0 THEN
    v_paral := v_paral || jsonb_build_object('kodi', 'DISTANCA_DEMO', 'numri', v_n);
  END IF;

  RETURN jsonb_build_object('gabimet', v_gabimet, 'paralajmerimet', v_paral);
END;
$$;

-- =====================================================================
-- 4. Ndertuesi i hartes (vetem ADMIN)
-- =====================================================================

CREATE OR REPLACE FUNCTION public.harta_spitalet()
RETURNS TABLE (id uuid, kodi text, emri text, i_publikuar integer, publikuar_me timestamptz, drafti uuid, drafti_statusi text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
  RETURN QUERY
  SELECT s.id, s.kodi, s.emri, p.numri, p.publikuar_me, d.id, d.statusi
  FROM public.lokacionet s
  LEFT JOIN public.harta_versionet p ON p.spitali_id = s.id AND p.statusi = 'PUBLIKUAR'
  LEFT JOIN public.harta_versionet d ON d.spitali_id = s.id AND d.statusi IN ('DRAFT', 'VALIDIMI_DESHTOI', 'E_VALIDUAR')
  WHERE s.lloji = 'SPITALI' AND s.aktiv
  ORDER BY s.emri;
END;
$$;

CREATE OR REPLACE FUNCTION public.harta_versionet_lista(p_spitali uuid)
RETURNS TABLE (id uuid, numri integer, statusi text, shenimi text, nyjet integer, lidhjet integer, demo integer,
               krijuar_me timestamptz, publikuar_me timestamptz, arkivuar_me timestamptz)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
  RETURN QUERY
  SELECT v.id, v.numri, v.statusi, v.shenimi,
         (SELECT count(*)::integer FROM public.harta_nyjet n WHERE n.versioni_id = v.id),
         (SELECT count(*)::integer FROM public.harta_lidhjet h WHERE h.versioni_id = v.id),
         (SELECT count(*)::integer FROM public.harta_lidhjet h WHERE h.versioni_id = v.id AND h.demo),
         v.krijuar_me, v.publikuar_me, v.arkivuar_me
  FROM public.harta_versionet v
  WHERE v.spitali_id = p_spitali
  ORDER BY v.numri DESC;
END;
$$;

-- Draft i ri nga versioni i publikuar (ose bosh). Idempotent: kthen draftin e hapur nese ka.
CREATE OR REPLACE FUNCTION public.krijo_draftin(p_spitali uuid, p_shenimi text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ri uuid;
  v_pub uuid;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
  IF NOT EXISTS (SELECT 1 FROM public.lokacionet WHERE id = p_spitali AND lloji = 'SPITALI' AND aktiv) THEN
    RAISE EXCEPTION 'Zgjidh një spital aktiv.' USING ERRCODE = 'P0001';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('m30_draft_' || p_spitali::text));
  SELECT id INTO v_ri FROM public.harta_versionet
  WHERE spitali_id = p_spitali AND statusi IN ('DRAFT', 'VALIDIMI_DESHTOI', 'E_VALIDUAR');
  IF v_ri IS NOT NULL THEN
    RETURN v_ri;
  END IF;

  INSERT INTO public.harta_versionet (spitali_id, numri, shenimi, krijuar_nga)
  SELECT p_spitali, coalesce(max(numri), 0) + 1, nullif(btrim(p_shenimi), ''), auth.uid()
  FROM public.harta_versionet WHERE spitali_id = p_spitali
  RETURNING id INTO v_ri;

  SELECT id INTO v_pub FROM public.harta_versionet WHERE spitali_id = p_spitali AND statusi = 'PUBLIKUAR';
  IF v_pub IS NOT NULL THEN
    INSERT INTO public.harta_nyjet (versioni_id, kati_id, lloji, lokacioni_id, emri, x, y, aksesueshme, qasja, rolet, burimi_id)
    SELECT v_ri, kati_id, lloji, lokacioni_id, emri, x, y, aksesueshme, qasja, rolet, id
    FROM public.harta_nyjet WHERE versioni_id = v_pub;
    INSERT INTO public.harta_lidhjet (versioni_id, nga_id, deri_id, lloji, distanca_m, aksesueshme, demo)
    SELECT v_ri, a.id, b.id, h.lloji, h.distanca_m, h.aksesueshme, h.demo
    FROM public.harta_lidhjet h
    JOIN public.harta_nyjet a ON a.versioni_id = v_ri AND a.burimi_id = h.nga_id
    JOIN public.harta_nyjet b ON b.versioni_id = v_ri AND b.burimi_id = h.deri_id
    WHERE h.versioni_id = v_pub;
  END IF;

  PERFORM public._m23_shkruaj('HARTA_DRAFT', v_ri, jsonb_build_object('spitali', p_spitali, 'nga_versioni', v_pub));
  RETURN v_ri;
END;
$$;

-- Gjeneron nje graf DEMO ne draftin e hapur nga skema e kateve (`planimetria`): nje nyje per dhome
-- ne buze te korridorit, korridori ne mes, ashensori dhe shkallet ne fillim te korridorit, hyrja
-- ne katin me te ulet. Distancat jane DEMO (shkalle e supozuar 0.5 m per njesi); administratori
-- i zevendeson me matje reale. Zevendeson nyjet dhe lidhjet e draftit.
CREATE OR REPLACE FUNCTION public._m30_gjenero_demo(p_versioni uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.harta_versionet;
  r record;
  v_ashensori uuid;
  v_shkallet uuid;
  v_hyrje_e_meparshme uuid;
  v_ashensori_meparshem uuid;
  v_shkallet_meparshme uuid;
  v_ndertesa_meparshme uuid;
  v_hyrja uuid;
  v_fillimi uuid;
  v_fundi uuid;
  v_n integer;
BEGIN
  SELECT * INTO v FROM public.harta_versionet WHERE id = p_versioni;
  DELETE FROM public.harta_nyjet WHERE versioni_id = v.id;

  FOR r IN
    SELECT k.id AS kati, k.prind_id AS ndertesa,
           row_number() OVER (PARTITION BY k.prind_id ORDER BY k.kodi) AS rendi
    FROM public.lokacionet k
    WHERE k.lloji = 'KATI' AND k.aktiv AND public._m30_paraardhesi(k.id, 'SPITALI') = v.spitali_id
      AND EXISTS (
        SELECT 1 FROM public.planimetria p JOIN public.lokacionet d ON d.id = p.lokacioni_id AND d.aktiv
        WHERE public._m30_paraardhesi(d.id, 'KATI') = k.id)
    ORDER BY k.prind_id, k.kodi
  LOOP
    -- Dhomat dhe nyjet e korridorit perballe tyre.
    CREATE TEMP TABLE IF NOT EXISTS _m30_gj (dhoma uuid, korridori uuid, x numeric) ON COMMIT DROP;
    TRUNCATE _m30_gj;
    WITH dh AS (
      SELECT d.id, d.emri, d.aksesueshem AND rp.aksesueshem AS aks,
             round(p.x + p.gjeresia / 2, 2) AS x,
             CASE WHEN p.y + p.lartesia / 2 < 50 THEN least(p.y + p.lartesia, 100) ELSE p.y END AS y
      FROM public.planimetria p
      JOIN public.lokacionet d ON d.id = p.lokacioni_id AND d.aktiv AND d.lloji = 'DHOMA'
      JOIN public.lokacionet rp ON rp.id = d.prind_id
      WHERE public._m30_paraardhesi(d.id, 'KATI') = r.kati
    ), nd AS (
      INSERT INTO public.harta_nyjet (versioni_id, kati_id, lloji, lokacioni_id, x, y, aksesueshme)
      SELECT v.id, r.kati, 'DHOME', id, x, y, aks FROM dh
      RETURNING id, lokacioni_id, x, aksesueshme
    )
    INSERT INTO _m30_gj (dhoma, x) SELECT id, x FROM nd;

    -- Nje nyje korridori per cdo x te ndryshme, plus fillimi (x = 2) dhe fundi (x = 98).
    INSERT INTO public.harta_nyjet (versioni_id, kati_id, lloji, x, y)
    SELECT DISTINCT v.id, r.kati, 'KORRIDOR', x, 50 FROM (
      SELECT x FROM _m30_gj UNION SELECT 2 UNION SELECT 98) q;
    UPDATE _m30_gj g SET korridori = n.id
    FROM public.harta_nyjet n
    WHERE n.versioni_id = v.id AND n.kati_id = r.kati AND n.lloji = 'KORRIDOR' AND n.x = g.x;

    -- Dera e dhomes ↔ korridori.
    INSERT INTO public.harta_lidhjet (versioni_id, nga_id, deri_id, lloji, distanca_m, aksesueshme, demo)
    SELECT v.id, g.dhoma, g.korridori, 'DERE', 3, n.aksesueshme, true
    FROM _m30_gj g JOIN public.harta_nyjet n ON n.id = g.dhoma;

    -- Korridori: nyjet e njepasnjeshme sipas x.
    INSERT INTO public.harta_lidhjet (versioni_id, nga_id, deri_id, lloji, distanca_m, aksesueshme, demo)
    SELECT v.id, id, nxt, 'KORRIDOR', greatest(round((nx - x) * 0.5, 1), 0.5), true, true
    FROM (
      SELECT id, x, lead(id) OVER (ORDER BY x) AS nxt, lead(x) OVER (ORDER BY x) AS nx
      FROM public.harta_nyjet WHERE versioni_id = v.id AND kati_id = r.kati AND lloji = 'KORRIDOR'
    ) q WHERE nxt IS NOT NULL;

    SELECT id INTO v_fillimi FROM public.harta_nyjet WHERE versioni_id = v.id AND kati_id = r.kati AND lloji = 'KORRIDOR' AND x = 2;
    SELECT id INTO v_fundi FROM public.harta_nyjet WHERE versioni_id = v.id AND kati_id = r.kati AND lloji = 'KORRIDOR' AND x = 98;

    INSERT INTO public.harta_nyjet (versioni_id, kati_id, lloji, emri, x, y)
    VALUES (v.id, r.kati, 'ASHENSOR', 'Ashensori', 1, 44) RETURNING id INTO v_ashensori;
    INSERT INTO public.harta_nyjet (versioni_id, kati_id, lloji, emri, x, y, aksesueshme)
    VALUES (v.id, r.kati, 'SHKALLE', 'Shkallët', 1, 56, false) RETURNING id INTO v_shkallet;
    INSERT INTO public.harta_lidhjet (versioni_id, nga_id, deri_id, lloji, distanca_m, aksesueshme, demo)
    VALUES (v.id, v_ashensori, v_fillimi, 'KORRIDOR', 2, true, true),
           (v.id, v_shkallet, v_fillimi, 'KORRIDOR', 2, true, true);

    IF r.ndertesa IS DISTINCT FROM v_ndertesa_meparshme THEN
      -- Kati me i ulet i nderteses: hyrja ne fund te korridorit.
      INSERT INTO public.harta_nyjet (versioni_id, kati_id, lloji, emri, x, y)
      VALUES (v.id, r.kati, 'HYRJE', 'Hyrja', 99, 50) RETURNING id INTO v_hyrja;
      INSERT INTO public.harta_lidhjet (versioni_id, nga_id, deri_id, lloji, distanca_m, aksesueshme, demo)
      VALUES (v.id, v_hyrja, v_fundi, 'KORRIDOR', 2, true, true);
      IF v_hyrje_e_meparshme IS NOT NULL THEN
        INSERT INTO public.harta_lidhjet (versioni_id, nga_id, deri_id, lloji, distanca_m, aksesueshme, demo)
        VALUES (v.id, v_hyrje_e_meparshme, v_hyrja, 'KALIM_NDERTESE', 50, true, true);
      END IF;
      v_hyrje_e_meparshme := v_hyrja;
    ELSE
      INSERT INTO public.harta_lidhjet (versioni_id, nga_id, deri_id, lloji, distanca_m, aksesueshme, demo)
      VALUES (v.id, v_ashensori_meparshem, v_ashensori, 'ASHENSOR', 8, true, true),
             (v.id, v_shkallet_meparshme, v_shkallet, 'SHKALLE', 12, false, true);
    END IF;
    v_ndertesa_meparshme := r.ndertesa;
    v_ashensori_meparshem := v_ashensori;
    v_shkallet_meparshme := v_shkallet;
  END LOOP;

  SELECT count(*) INTO v_n FROM public.harta_nyjet WHERE versioni_id = v.id;
  PERFORM public._m23_shkruaj('HARTA_GJENERIM_DEMO', v.id, jsonb_build_object('nyjet', v_n));
  RETURN v_n;
END;
$$;

CREATE OR REPLACE FUNCTION public.gjenero_grafin_demo(p_versioni uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m30_versioni_i_hapur(p_versioni);
  RETURN public._m30_gjenero_demo(p_versioni);
END;
$$;

CREATE OR REPLACE FUNCTION public.harta_e_versionit(p_versioni uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.harta_versionet;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
  SELECT * INTO v FROM public.harta_versionet WHERE id = p_versioni;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Versioni i hartës nuk u gjet.' USING ERRCODE = 'P0001';
  END IF;
  RETURN jsonb_build_object(
    'versioni', jsonb_build_object('id', v.id, 'spitali_id', v.spitali_id, 'numri', v.numri, 'statusi', v.statusi,
                                   'shenimi', v.shenimi, 'gabimet', v.gabimet, 'paralajmerimet', v.paralajmerimet),
    'nyjet', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', n.id, 'kati_id', n.kati_id, 'lloji', n.lloji, 'lokacioni_id', n.lokacioni_id,
               'emri', coalesce(n.emri, l.emri), 'x', n.x, 'y', n.y, 'aksesueshme', n.aksesueshme, 'qasja', n.qasja,
               'rolet', n.rolet) ORDER BY n.kati_id, n.x)
      FROM public.harta_nyjet n LEFT JOIN public.lokacionet l ON l.id = n.lokacioni_id
      WHERE n.versioni_id = v.id), '[]'::jsonb),
    'lidhjet', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', h.id, 'nga_id', h.nga_id, 'deri_id', h.deri_id, 'lloji', h.lloji,
               'distanca_m', h.distanca_m, 'aksesueshme', h.aksesueshme, 'demo', h.demo))
      FROM public.harta_lidhjet h WHERE h.versioni_id = v.id), '[]'::jsonb)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.shto_nyjen(
  p_versioni uuid,
  p_kati uuid,
  p_lloji text,
  p_x numeric,
  p_y numeric,
  p_emri text DEFAULT NULL,
  p_lokacioni uuid DEFAULT NULL,
  p_aksesueshme boolean DEFAULT true,
  p_qasja text DEFAULT 'TE_GJITHE',
  p_rolet text[] DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.harta_versionet;
  v_id uuid;
BEGIN
  v := public._m30_versioni_i_hapur(p_versioni);
  IF NOT EXISTS (SELECT 1 FROM public.lokacionet WHERE id = p_kati AND lloji = 'KATI' AND aktiv)
     OR public._m30_paraardhesi(p_kati, 'SPITALI') IS DISTINCT FROM v.spitali_id THEN
    RAISE EXCEPTION 'Zgjidh një kat aktiv të këtij spitali.' USING ERRCODE = 'P0001';
  END IF;
  IF p_lokacioni IS NOT NULL AND (
       NOT EXISTS (SELECT 1 FROM public.lokacionet WHERE id = p_lokacioni AND aktiv AND lloji IN ('REPARTI', 'DHOMA'))
       OR public._m30_paraardhesi(p_lokacioni, 'KATI') IS DISTINCT FROM p_kati) THEN
    RAISE EXCEPTION 'Vendi duhet të jetë një repart ose dhomë aktive e këtij kati.' USING ERRCODE = 'P0001';
  END IF;
  IF p_lloji = 'DHOME' AND p_lokacioni IS NULL THEN
    RAISE EXCEPTION 'Nyja e dhomës duhet të lidhet me një dhomë.' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.harta_nyjet WHERE versioni_id = v.id AND lokacioni_id = p_lokacioni) THEN
    RAISE EXCEPTION 'Ky vend ka tashmë një nyje në këtë version.' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.harta_nyjet (versioni_id, kati_id, lloji, lokacioni_id, emri, x, y, aksesueshme, qasja, rolet)
  VALUES (v.id, p_kati, p_lloji, p_lokacioni, nullif(btrim(p_emri), ''), p_x, p_y, coalesce(p_aksesueshme, true),
          coalesce(p_qasja, 'TE_GJITHE'), CASE WHEN p_qasja = 'KUFIZUAR' THEN p_rolet END)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.ndrysho_nyjen(
  p_nyja uuid,
  p_x numeric,
  p_y numeric,
  p_emri text DEFAULT NULL,
  p_aksesueshme boolean DEFAULT true,
  p_qasja text DEFAULT 'TE_GJITHE',
  p_rolet text[] DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_versioni uuid;
BEGIN
  SELECT versioni_id INTO v_versioni FROM public.harta_nyjet WHERE id = p_nyja;
  IF v_versioni IS NULL THEN
    PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
    RAISE EXCEPTION 'Nyja nuk u gjet.' USING ERRCODE = 'P0001';
  END IF;
  PERFORM public._m30_versioni_i_hapur(v_versioni);
  UPDATE public.harta_nyjet
  SET x = p_x, y = p_y, emri = nullif(btrim(p_emri), ''), aksesueshme = coalesce(p_aksesueshme, true),
      qasja = coalesce(p_qasja, 'TE_GJITHE'), rolet = CASE WHEN p_qasja = 'KUFIZUAR' THEN p_rolet END
  WHERE id = p_nyja;
END;
$$;

CREATE OR REPLACE FUNCTION public.fshi_nyjen(p_nyja uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_versioni uuid;
BEGIN
  SELECT versioni_id INTO v_versioni FROM public.harta_nyjet WHERE id = p_nyja;
  IF v_versioni IS NULL THEN
    PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
    RAISE EXCEPTION 'Nyja nuk u gjet.' USING ERRCODE = 'P0001';
  END IF;
  PERFORM public._m30_versioni_i_hapur(v_versioni);
  DELETE FROM public.harta_nyjet WHERE id = p_nyja;
END;
$$;

CREATE OR REPLACE FUNCTION public.shto_lidhjen(
  p_nga uuid,
  p_deri uuid,
  p_lloji text,
  p_distanca_m numeric,
  p_aksesueshme boolean DEFAULT true
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  a public.harta_nyjet;
  b public.harta_nyjet;
  v_id uuid;
  v_nd_a uuid;
  v_nd_b uuid;
BEGIN
  SELECT * INTO a FROM public.harta_nyjet WHERE id = p_nga;
  SELECT * INTO b FROM public.harta_nyjet WHERE id = p_deri;
  IF a.id IS NULL OR b.id IS NULL OR a.versioni_id <> b.versioni_id THEN
    PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
    RAISE EXCEPTION 'Zgjidh dy nyje të të njëjtit version.' USING ERRCODE = 'P0001';
  END IF;
  PERFORM public._m30_versioni_i_hapur(a.versioni_id);
  v_nd_a := public._m30_paraardhesi(a.kati_id, 'NDERTESA');
  v_nd_b := public._m30_paraardhesi(b.kati_id, 'NDERTESA');
  IF (p_lloji IN ('KORRIDOR', 'DERE') AND a.kati_id <> b.kati_id)
     OR (p_lloji IN ('ASHENSOR', 'SHKALLE') AND (a.kati_id = b.kati_id OR v_nd_a IS DISTINCT FROM v_nd_b))
     OR (p_lloji = 'KALIM_NDERTESE' AND v_nd_a IS NOT DISTINCT FROM v_nd_b) THEN
    RAISE EXCEPTION 'Lloji i lidhjes nuk përputhet me katet: korridori brenda katit, ashensori/shkallët mes kateve të së njëjtës ndërtesë, kalimi mes ndërtesave.' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.harta_lidhjet
             WHERE versioni_id = a.versioni_id AND least(nga_id, deri_id) = least(a.id, b.id)
               AND greatest(nga_id, deri_id) = greatest(a.id, b.id)) THEN
    RAISE EXCEPTION 'Këto dy nyje janë tashmë të lidhura.' USING ERRCODE = 'P0001';
  END IF;
  IF p_distanca_m IS NULL OR p_distanca_m <= 0 OR p_distanca_m > 5000 THEN
    RAISE EXCEPTION 'Shkruaj distancën e matur në metra (0.1 deri 5000).' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.harta_lidhjet (versioni_id, nga_id, deri_id, lloji, distanca_m, aksesueshme)
  VALUES (a.versioni_id, a.id, b.id, p_lloji, p_distanca_m, CASE WHEN p_lloji = 'SHKALLE' THEN false ELSE coalesce(p_aksesueshme, true) END)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

-- Distanca e matur nga administratori e heq shenjen DEMO.
CREATE OR REPLACE FUNCTION public.ndrysho_lidhjen(p_lidhja uuid, p_distanca_m numeric, p_aksesueshme boolean DEFAULT true)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  h public.harta_lidhjet;
BEGIN
  SELECT * INTO h FROM public.harta_lidhjet WHERE id = p_lidhja;
  IF h.id IS NULL THEN
    PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
    RAISE EXCEPTION 'Lidhja nuk u gjet.' USING ERRCODE = 'P0001';
  END IF;
  PERFORM public._m30_versioni_i_hapur(h.versioni_id);
  IF p_distanca_m IS NULL OR p_distanca_m <= 0 OR p_distanca_m > 5000 THEN
    RAISE EXCEPTION 'Shkruaj distancën e matur në metra (0.1 deri 5000).' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.harta_lidhjet
  SET distanca_m = p_distanca_m, demo = false,
      aksesueshme = CASE WHEN lloji = 'SHKALLE' THEN false ELSE coalesce(p_aksesueshme, true) END
  WHERE id = p_lidhja;
END;
$$;

CREATE OR REPLACE FUNCTION public.fshi_lidhjen(p_lidhja uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_versioni uuid;
BEGIN
  SELECT versioni_id INTO v_versioni FROM public.harta_lidhjet WHERE id = p_lidhja;
  IF v_versioni IS NULL THEN
    PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
    RAISE EXCEPTION 'Lidhja nuk u gjet.' USING ERRCODE = 'P0001';
  END IF;
  PERFORM public._m30_versioni_i_hapur(v_versioni);
  DELETE FROM public.harta_lidhjet WHERE id = p_lidhja;
END;
$$;

CREATE OR REPLACE FUNCTION public.valido_versionin(p_versioni uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_r jsonb;
BEGIN
  PERFORM public._m30_versioni_i_hapur(p_versioni);
  v_r := public._m30_kontrollo(p_versioni);
  UPDATE public.harta_versionet
  SET statusi = CASE WHEN jsonb_array_length(v_r -> 'gabimet') = 0 THEN 'E_VALIDUAR' ELSE 'VALIDIMI_DESHTOI' END,
      gabimet = v_r -> 'gabimet', paralajmerimet = v_r -> 'paralajmerimet', validuar_me = now()
  WHERE id = p_versioni;
  RETURN v_r || jsonb_build_object('statusi', (SELECT statusi FROM public.harta_versionet WHERE id = p_versioni));
END;
$$;

-- Ruan gjeometrine e dhomave te spitalit ne castin e publikimit.
CREATE OR REPLACE FUNCTION public._m30_ruaj_dhomat(p_versioni uuid, p_spitali uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  INSERT INTO public.harta_dhomat_e_versionit (versioni_id, lokacioni_id, x, y, gjeresia, lartesia, demo)
  SELECT p_versioni, p.lokacioni_id, p.x, p.y, p.gjeresia, p.lartesia, p.demo
  FROM public.planimetria p
  WHERE public._m30_paraardhesi(p.lokacioni_id, 'SPITALI') = p_spitali
  ON CONFLICT (versioni_id, lokacioni_id) DO NOTHING;
$$;

CREATE OR REPLACE FUNCTION public.publiko_versionin(p_versioni uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.harta_versionet;
  v_r jsonb;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
  SELECT * INTO v FROM public.harta_versionet WHERE id = p_versioni FOR UPDATE;
  IF NOT FOUND OR v.statusi <> 'E_VALIDUAR' THEN
    RAISE EXCEPTION 'Publikohet vetëm një version i validuar.' USING ERRCODE = 'P0001';
  END IF;
  -- Kontrolli perseritet: vendet mund te jene caktivizuar pas validimit.
  v_r := public._m30_kontrollo(p_versioni);
  IF jsonb_array_length(v_r -> 'gabimet') > 0 THEN
    UPDATE public.harta_versionet SET statusi = 'VALIDIMI_DESHTOI', gabimet = v_r -> 'gabimet' WHERE id = v.id;
    RAISE EXCEPTION 'Harta ka gabime të reja; valido përsëri.' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.harta_versionet SET statusi = 'ARKIVUAR', arkivuar_me = now()
  WHERE spitali_id = v.spitali_id AND statusi = 'PUBLIKUAR';
  UPDATE public.harta_versionet SET statusi = 'PUBLIKUAR', publikuar_nga = auth.uid(), publikuar_me = now()
  WHERE id = v.id;
  PERFORM public._m30_ruaj_dhomat(v.id, v.spitali_id);
  PERFORM public._m23_shkruaj('HARTA_PUBLIKIM', v.id, jsonb_build_object('spitali', v.spitali_id, 'numri', v.numri));
END;
$$;

-- Rikthen nje version te arkivuar si te publikuar dhe gjeometrine e dhomave te tij.
CREATE OR REPLACE FUNCTION public.rikthe_versionin(p_versioni uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.harta_versionet;
  v_r jsonb;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
  SELECT * INTO v FROM public.harta_versionet WHERE id = p_versioni FOR UPDATE;
  IF NOT FOUND OR v.statusi <> 'ARKIVUAR' THEN
    RAISE EXCEPTION 'Rikthehet vetëm një version i arkivuar.' USING ERRCODE = 'P0001';
  END IF;
  v_r := public._m30_kontrollo(p_versioni);
  IF jsonb_array_length(v_r -> 'gabimet') > 0 THEN
    RAISE EXCEPTION 'Ky version nuk vlen më me strukturën e sotme (p.sh. vende të çaktivizuara).' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.harta_versionet SET statusi = 'ARKIVUAR', arkivuar_me = now()
  WHERE spitali_id = v.spitali_id AND statusi = 'PUBLIKUAR';
  UPDATE public.harta_versionet SET statusi = 'PUBLIKUAR', publikuar_nga = auth.uid(), publikuar_me = now(), arkivuar_me = NULL
  WHERE id = v.id;
  INSERT INTO public.planimetria (lokacioni_id, x, y, gjeresia, lartesia, demo, perditesuar_nga, perditesuar_me)
  SELECT lokacioni_id, x, y, gjeresia, lartesia, demo, auth.uid(), now()
  FROM public.harta_dhomat_e_versionit WHERE versioni_id = v.id
  ON CONFLICT (lokacioni_id) DO UPDATE
    SET x = EXCLUDED.x, y = EXCLUDED.y, gjeresia = EXCLUDED.gjeresia, lartesia = EXCLUDED.lartesia,
        demo = EXCLUDED.demo, perditesuar_nga = EXCLUDED.perditesuar_nga, perditesuar_me = EXCLUDED.perditesuar_me;
  PERFORM public._m23_shkruaj('HARTA_RIKTHIM', v.id, jsonb_build_object('spitali', v.spitali_id, 'numri', v.numri));
END;
$$;

-- Mbyllje e perkohshme ne hartën e publikuar (administratori ose kryeinfermierja).
CREATE OR REPLACE FUNCTION public.vendos_mbylljen(p_objekti uuid, p_arsyeja text, p_deri timestamptz)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_nyja boolean;
  v_id uuid;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN', 'HEAD_NURSE']);
  SELECT true INTO v_nyja FROM public.harta_nyjet n JOIN public.harta_versionet v ON v.id = n.versioni_id
  WHERE n.id = p_objekti AND v.statusi = 'PUBLIKUAR';
  IF v_nyja IS NULL AND NOT EXISTS (
    SELECT 1 FROM public.harta_lidhjet h JOIN public.harta_versionet v ON v.id = h.versioni_id
    WHERE h.id = p_objekti AND v.statusi = 'PUBLIKUAR') THEN
    RAISE EXCEPTION 'Mbyllet vetëm një pjesë e hartës së publikuar.' USING ERRCODE = 'P0001';
  END IF;
  IF p_arsyeja IS NULL OR char_length(btrim(p_arsyeja)) NOT BETWEEN 3 AND 200 THEN
    RAISE EXCEPTION 'Shkruaj arsyen e mbylljes (3 deri 200 shkronja).' USING ERRCODE = 'P0001';
  END IF;
  IF p_deri IS NULL OR p_deri <= now() OR p_deri > now() + interval '30 days' THEN
    RAISE EXCEPTION 'Mbyllja zgjat nga tani deri në 30 ditë.' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.harta_mbylljet (nyja_id, lidhja_id, arsyeja, deri, krijuar_nga)
  VALUES (CASE WHEN v_nyja THEN p_objekti END, CASE WHEN v_nyja IS NULL THEN p_objekti END, btrim(p_arsyeja), p_deri, auth.uid())
  RETURNING id INTO v_id;
  PERFORM public._m23_shkruaj('HARTA_MBYLLJE', v_id, jsonb_build_object('objekti', p_objekti, 'deri', p_deri));
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.hiq_mbylljen(p_mbyllja uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN', 'HEAD_NURSE']);
  UPDATE public.harta_mbylljet SET hequr_me = now(), hequr_nga = auth.uid()
  WHERE id = p_mbyllja AND hequr_me IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Mbyllja nuk u gjet ose është hequr.' USING ERRCODE = 'P0001';
  END IF;
  PERFORM public._m23_shkruaj('HARTA_MBYLLJA_HIQET', p_mbyllja, '{}'::jsonb);
END;
$$;

-- =====================================================================
-- 5. Harta per stafin dhe vendndodhja e konfirmuar
-- =====================================================================

-- Nyjet dhe lidhjet e nje kati ne versionin e publikuar, sipas qasjes se rolit. Vetem stafi:
-- pacienti nuk merr gjeometrine e spitalit, vetem rrugen drejt destinacionit te tij.
CREATE OR REPLACE FUNCTION public.harta_e_katit(p_kati uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_roli text;
  v public.harta_versionet;
BEGIN
  v_roli := public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR', 'CLEANER', 'ADMIN']);
  SELECT * INTO v FROM public.harta_versionet
  WHERE spitali_id = public._m30_paraardhesi(p_kati, 'SPITALI') AND statusi = 'PUBLIKUAR';
  IF NOT FOUND THEN
    RETURN jsonb_build_object('versioni', NULL, 'nyjet', '[]'::jsonb, 'lidhjet', '[]'::jsonb);
  END IF;
  RETURN jsonb_build_object(
    'versioni', jsonb_build_object('id', v.id, 'numri', v.numri, 'publikuar_me', v.publikuar_me,
                                   'demo', EXISTS (SELECT 1 FROM public.harta_lidhjet WHERE versioni_id = v.id AND demo)),
    'nyjet', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', n.id, 'lloji', n.lloji, 'lokacioni_id', n.lokacioni_id,
               'emri', coalesce(n.emri, l.emri), 'x', n.x, 'y', n.y, 'aksesueshme', n.aksesueshme,
               'qasja', n.qasja, 'mbyllur', public._m30_mbyllur(n.id)))
      FROM public.harta_nyjet n LEFT JOIN public.lokacionet l ON l.id = n.lokacioni_id
      WHERE n.versioni_id = v.id AND n.kati_id = p_kati AND public._m30_nyja_lejohet(n.qasja, n.rolet, v_roli)), '[]'::jsonb),
    'lidhjet', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', h.id, 'nga_id', h.nga_id, 'deri_id', h.deri_id, 'lloji', h.lloji,
               'aksesueshme', h.aksesueshme, 'mbyllur', public._m30_mbyllur(h.id)))
      FROM public.harta_lidhjet h
      JOIN public.harta_nyjet a ON a.id = h.nga_id JOIN public.harta_nyjet b ON b.id = h.deri_id
      WHERE h.versioni_id = v.id AND a.kati_id = p_kati AND b.kati_id = p_kati
        AND public._m30_nyja_lejohet(a.qasja, a.rolet, v_roli) AND public._m30_nyja_lejohet(b.qasja, b.rolet, v_roli)), '[]'::jsonb)
  );
END;
$$;

-- Dhoma e pacientit (shtrimi aktiv i lidhur me telefonin e tij).
CREATE OR REPLACE FUNCTION public._m30_dhoma_e_pacientit()
RETURNS TABLE (dhoma_id uuid, shoqerim boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT h.dhoma_id, h.nevojitet_shoqerim
  FROM public.lidhjet_e_pacientit lp
  JOIN public.hospitalizimet h ON h.id = lp.hospitalizimi_id AND h.statusi = 'AKTIV'
  WHERE lp.perdoruesi_id = auth.uid() AND lp.perfundoi_me IS NULL
  LIMIT 1;
$$;

-- Konfirmon ku ndodhet perdoruesi tani: me QR (cdo rol), me dore (vetem stafi) ose dhoma e
-- caktuar (pacienti i shtruar). Skadon pas 30 minutash; te dhenat me te vjetra se 1 dite fshihen.
CREATE OR REPLACE FUNCTION public.konfirmo_vendndodhjen(p_burimi text, p_lokacioni uuid DEFAULT NULL, p_kodi text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_roli text;
  v_vendi uuid;
  v_skadon timestamptz := now() + interval '30 minutes';
BEGIN
  v_roli := public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR', 'CLEANER', 'ADMIN', 'PATIENT']);
  IF p_burimi = 'QR' THEN
    SELECT id INTO v_vendi FROM public.lokacionet
    WHERE kodi_publik = upper(btrim(coalesce(p_kodi, ''))) AND aktiv AND lloji <> 'SPITALI';
    IF v_vendi IS NULL THEN
      RAISE EXCEPTION 'Kodi QR nuk njihet.' USING ERRCODE = 'P0001';
    END IF;
  ELSIF p_burimi = 'MANUALE' THEN
    IF v_roli = 'PATIENT' THEN
      RAISE EXCEPTION 'Pacienti e konfirmon vendin me QR.' USING ERRCODE = '42501';
    END IF;
    SELECT id INTO v_vendi FROM public.lokacionet WHERE id = p_lokacioni AND aktiv AND lloji NOT IN ('SPITALI', 'NDERTESA');
    IF v_vendi IS NULL THEN
      RAISE EXCEPTION 'Zgjidh një vend aktiv.' USING ERRCODE = 'P0001';
    END IF;
  ELSIF p_burimi = 'E_CAKTUAR' THEN
    IF v_roli <> 'PATIENT' THEN
      RAISE EXCEPTION 'Stafi nuk ka vend të caktuar; zgjidhe me dorë ose skano QR.' USING ERRCODE = 'P0001';
    END IF;
    SELECT dhoma_id INTO v_vendi FROM public._m30_dhoma_e_pacientit();
    IF v_vendi IS NULL THEN
      RAISE EXCEPTION 'Nuk ke dhomë të caktuar.' USING ERRCODE = 'P0001';
    END IF;
  ELSE
    RAISE EXCEPTION 'Burim i panjohur.' USING ERRCODE = 'P0001';
  END IF;

  DELETE FROM public.vendndodhjet_e_konfirmuara WHERE perdoruesi_id = auth.uid() AND krijuar_me < now() - interval '1 day';
  INSERT INTO public.vendndodhjet_e_konfirmuara (perdoruesi_id, lokacioni_id, burimi, skadon_me)
  VALUES (auth.uid(), v_vendi, p_burimi, v_skadon);
  RETURN jsonb_build_object('lokacioni_id', v_vendi, 'emri', (SELECT emri FROM public.lokacionet WHERE id = v_vendi),
                            'burimi', p_burimi, 'skadon_me', v_skadon);
END;
$$;

-- Nyja qe perfaqeson nje vend: vete vendi, ose dhoma e shtratit.
CREATE OR REPLACE FUNCTION public._m30_nyja_e_vendit(p_versioni uuid, p_lokacioni uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT n.id FROM public.harta_nyjet n
  WHERE n.versioni_id = p_versioni
    AND n.lokacioni_id IN (p_lokacioni, (SELECT prind_id FROM public.lokacionet WHERE id = p_lokacioni AND lloji = 'SHTRATI'))
  ORDER BY (n.lokacioni_id = p_lokacioni) DESC
  LIMIT 1;
$$;

-- =====================================================================
-- 6. Motori i rruges (Dijkstra ne server)
-- =====================================================================
--   p_menyra: MESHE (me e shkurtra) | AKSESUESHME (pa shkalle) | ASHENSOR | SHKALLE (preferenca).
--   Kthen `gjendja`: OK | KERKOHET_PIKENISJA | PA_HARTE | PA_NYJE | PA_RRUGE | SHOQERIM | SPITALE_TE_NDRYSHEM.
CREATE OR REPLACE FUNCTION public.llogarit_rrugen(p_deri uuid, p_menyra text DEFAULT 'MESHE', p_nga uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_roli text;
  v_ftuar boolean := false;
  v_shoqerim boolean;
  v_nga uuid;
  v_burimi text;
  v public.harta_versionet;
  v_n_nga uuid;
  v_n_deri uuid;
  v_u uuid;
  v_du numeric;
  v_rruga uuid[] := ARRAY[]::uuid[];
  v_segmentet jsonb := '[]'::jsonb;
  v_seg jsonb;
  v_distanca numeric := 0;
  v_demo boolean := false;
  i integer;
  a public.harta_nyjet;
  b public.harta_nyjet;
  h public.harta_lidhjet;
  v_lidhja uuid;
BEGIN
  v_roli := public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR', 'CLEANER', 'ADMIN', 'PATIENT']);
  IF p_menyra IS NULL OR p_menyra NOT IN ('MESHE', 'AKSESUESHME', 'ASHENSOR', 'SHKALLE') THEN
    RAISE EXCEPTION 'Mënyrë e panjohur e rrugës.' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.lokacionet WHERE id = p_deri AND aktiv) THEN
    RAISE EXCEPTION 'Destinacioni nuk është aktiv.' USING ERRCODE = 'P0001';
  END IF;

  -- Pacienti: vetem destinacioni i ftesave te tij te hapura ose dhoma e vet; kurre pikenisje e lire.
  IF v_roli = 'PATIENT' THEN
    SELECT count(*) > 0, bool_or(f.kerkon_shoqerim) INTO v_ftuar, v_shoqerim
    FROM public.ftesat_e_lokacionit f
    WHERE f.marresi_id = auth.uid() AND f.destinacioni_id = p_deri
      AND f.statusi IN ('DERGUAR', 'PARE', 'KONFIRMUAR') AND f.skadon_me > now();
    IF NOT v_ftuar AND NOT EXISTS (SELECT 1 FROM public._m30_dhoma_e_pacientit() WHERE dhoma_id = p_deri) THEN
      RAISE EXCEPTION 'Ky destinacion nuk të është dërguar.' USING ERRCODE = '42501';
    END IF;
    IF coalesce(v_shoqerim, false) OR coalesce((SELECT shoqerim FROM public._m30_dhoma_e_pacientit()), false) THEN
      RETURN jsonb_build_object('gjendja', 'SHOQERIM');
    END IF;
    p_nga := NULL;
  END IF;

  -- Pikenisja: e zgjedhur nga stafi, e konfirmuar se fundi, ose dhoma e pacientit.
  IF p_nga IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.lokacionet WHERE id = p_nga AND aktiv) THEN
      RAISE EXCEPTION 'Pikënisja nuk është aktive.' USING ERRCODE = 'P0001';
    END IF;
    v_nga := p_nga;
    v_burimi := 'MANUALE';
  ELSE
    SELECT lokacioni_id, burimi INTO v_nga, v_burimi FROM public.vendndodhjet_e_konfirmuara
    WHERE perdoruesi_id = auth.uid() AND skadon_me > now()
    ORDER BY krijuar_me DESC LIMIT 1;
    IF v_nga IS NULL AND v_roli = 'PATIENT' THEN
      SELECT dhoma_id INTO v_nga FROM public._m30_dhoma_e_pacientit();
      v_burimi := 'E_CAKTUAR';
    END IF;
  END IF;
  IF v_nga IS NULL THEN
    RETURN jsonb_build_object('gjendja', 'KERKOHET_PIKENISJA');
  END IF;

  IF public._m30_paraardhesi(v_nga, 'SPITALI') IS DISTINCT FROM public._m30_paraardhesi(p_deri, 'SPITALI') THEN
    RETURN jsonb_build_object('gjendja', 'SPITALE_TE_NDRYSHEM');
  END IF;
  SELECT * INTO v FROM public.harta_versionet
  WHERE spitali_id = public._m30_paraardhesi(p_deri, 'SPITALI') AND statusi = 'PUBLIKUAR';
  IF NOT FOUND THEN
    RETURN jsonb_build_object('gjendja', 'PA_HARTE');
  END IF;

  v_n_nga := public._m30_nyja_e_vendit(v.id, v_nga);
  v_n_deri := public._m30_nyja_e_vendit(v.id, p_deri);
  IF v_n_nga IS NULL OR v_n_deri IS NULL THEN
    RETURN jsonb_build_object('gjendja', 'PA_NYJE', 'ana', CASE WHEN v_n_nga IS NULL THEN 'NISJA' ELSE 'DESTINACIONI' END);
  END IF;
  -- Stafi nuk merr rruge drejt zones ku roli i tij nuk lejohet.
  IF v_roli <> 'PATIENT' AND NOT EXISTS (
    SELECT 1 FROM public.harta_nyjet WHERE id = v_n_deri AND public._m30_nyja_lejohet(qasja, rolet, v_roli)) THEN
    RAISE EXCEPTION 'Ky vend është zonë e kufizuar për rolin tënd.' USING ERRCODE = '42501';
  END IF;

  -- Brinjet e lejuara (dy drejtimet). Nisja dhe destinacioni i ftuar perjashtohen nga kufizimi i zones.
  CREATE TEMP TABLE IF NOT EXISTS _m30_brinjet (a uuid, b uuid, w numeric, lidhja uuid) ON COMMIT DROP;
  CREATE TEMP TABLE IF NOT EXISTS _m30_dist (id uuid PRIMARY KEY, dist numeric NOT NULL, para uuid, lidhja uuid,
                                             kryer boolean NOT NULL DEFAULT false) ON COMMIT DROP;
  TRUNCATE _m30_brinjet;
  TRUNCATE _m30_dist;
  INSERT INTO _m30_brinjet (a, b, w, lidhja)
  SELECT x.a, x.b,
         h2.distanca_m * CASE
           WHEN p_menyra = 'ASHENSOR' AND h2.lloji = 'SHKALLE' THEN 5
           WHEN p_menyra = 'SHKALLE' AND h2.lloji = 'ASHENSOR' THEN 5
           ELSE 1 END,
         h2.id
  FROM public.harta_lidhjet h2
  JOIN public.harta_nyjet n1 ON n1.id = h2.nga_id
  JOIN public.harta_nyjet n2 ON n2.id = h2.deri_id
  CROSS JOIN LATERAL (VALUES (h2.nga_id, h2.deri_id), (h2.deri_id, h2.nga_id)) AS x (a, b)
  WHERE h2.versioni_id = v.id
    AND NOT public._m30_mbyllur(h2.id) AND NOT public._m30_mbyllur(n1.id) AND NOT public._m30_mbyllur(n2.id)
    AND (n1.id IN (v_n_nga, v_n_deri) OR public._m30_nyja_lejohet(n1.qasja, n1.rolet, v_roli))
    AND (n2.id IN (v_n_nga, v_n_deri) OR public._m30_nyja_lejohet(n2.qasja, n2.rolet, v_roli))
    AND (p_menyra <> 'AKSESUESHME' OR (h2.aksesueshme AND n1.aksesueshme AND n2.aksesueshme));

  INSERT INTO _m30_dist (id, dist) VALUES (v_n_nga, 0);
  LOOP
    v_u := NULL;
    SELECT id, dist INTO v_u, v_du FROM _m30_dist WHERE NOT kryer ORDER BY dist LIMIT 1;
    EXIT WHEN v_u IS NULL OR v_u = v_n_deri;
    UPDATE _m30_dist SET kryer = true WHERE id = v_u;
    INSERT INTO _m30_dist AS d (id, dist, para, lidhja)
    SELECT br.b, v_du + br.w, v_u, br.lidhja FROM _m30_brinjet br WHERE br.a = v_u
    ON CONFLICT (id) DO UPDATE SET dist = EXCLUDED.dist, para = EXCLUDED.para, lidhja = EXCLUDED.lidhja
      WHERE NOT d.kryer AND EXCLUDED.dist < d.dist;
  END LOOP;
  IF v_u IS NULL THEN
    RETURN jsonb_build_object('gjendja', 'PA_RRUGE', 'menyra', p_menyra);
  END IF;

  -- Rruga nga destinacioni mbrapsht.
  v_u := v_n_deri;
  WHILE v_u IS NOT NULL LOOP
    v_rruga := v_u || v_rruga;
    SELECT para INTO v_u FROM _m30_dist WHERE id = v_u;
  END LOOP;

  -- Segmentet: ecje brenda katit, pastaj kalim kati/ndertese.
  SELECT * INTO a FROM public.harta_nyjet WHERE id = v_rruga[1];
  v_seg := jsonb_build_object('lloji', 'ECI', 'kati_id', a.kati_id, 'kati', (SELECT emri FROM public.lokacionet WHERE id = a.kati_id),
                              'distanca_m', 0, 'nyjet', jsonb_build_array(jsonb_build_object('id', a.id, 'x', a.x, 'y', a.y, 'lloji', a.lloji)));
  FOR i IN 2 .. coalesce(array_length(v_rruga, 1), 1) LOOP
    SELECT * INTO b FROM public.harta_nyjet WHERE id = v_rruga[i];
    SELECT d.lidhja INTO v_lidhja FROM _m30_dist d WHERE d.id = b.id;
    SELECT * INTO h FROM public.harta_lidhjet WHERE id = v_lidhja;
    v_distanca := v_distanca + h.distanca_m;
    v_demo := v_demo OR h.demo;
    IF h.lloji IN ('ASHENSOR', 'SHKALLE', 'KALIM_NDERTESE') THEN
      v_segmentet := v_segmentet || v_seg;
      v_segmentet := v_segmentet || jsonb_build_object('lloji', h.lloji, 'distanca_m', h.distanca_m,
        'nga_kati', (SELECT emri FROM public.lokacionet WHERE id = a.kati_id),
        'deri_kati', (SELECT emri FROM public.lokacionet WHERE id = b.kati_id),
        'deri_ndertesa', (SELECT emri FROM public.lokacionet WHERE id = public._m30_paraardhesi(b.kati_id, 'NDERTESA')));
      v_seg := jsonb_build_object('lloji', 'ECI', 'kati_id', b.kati_id, 'kati', (SELECT emri FROM public.lokacionet WHERE id = b.kati_id),
                                  'distanca_m', 0, 'nyjet', '[]'::jsonb);
    ELSE
      v_seg := jsonb_set(v_seg, '{distanca_m}', to_jsonb((v_seg ->> 'distanca_m')::numeric + h.distanca_m));
    END IF;
    v_seg := jsonb_set(v_seg, '{nyjet}', (v_seg -> 'nyjet') || jsonb_build_object('id', b.id, 'x', b.x, 'y', b.y, 'lloji', b.lloji));
    a := b;
  END LOOP;
  v_segmentet := v_segmentet || v_seg;
  -- Pacienti merr vetem hapat me tekst, pa koordinatat e nyjeve (gjeometria mbetet e stafit).
  IF v_roli = 'PATIENT' THEN
    SELECT coalesce(jsonb_agg(e - 'nyjet' - 'kati_id'), '[]'::jsonb) INTO v_segmentet FROM jsonb_array_elements(v_segmentet) e;
  END IF;

  RETURN jsonb_build_object(
    'gjendja', 'OK',
    'menyra', p_menyra,
    'versioni', jsonb_build_object('id', v.id, 'numri', v.numri),
    'demo', v_demo,
    'distanca_m', v_distanca,
    'pikenisja', jsonb_build_object('lokacioni_id', v_nga, 'emri', (SELECT emri FROM public.lokacionet WHERE id = v_nga), 'burimi', v_burimi),
    'destinacioni', jsonb_build_object('lokacioni_id', p_deri, 'emri', (SELECT emri FROM public.lokacionet WHERE id = p_deri),
                                       'udhezimet', (SELECT udhezimet FROM public.lokacionet WHERE id = p_deri)),
    'segmentet', v_segmentet
  );
END;
$$;

-- Rruga e nje ftese per marresin e saj (pacienti nuk ka id-ne e destinacionit ne aplikacion).
CREATE OR REPLACE FUNCTION public.rruga_e_fteses(p_ftesa uuid, p_menyra text DEFAULT 'MESHE')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_deri uuid;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['PATIENT', 'NURSE', 'HEAD_NURSE', 'DOCTOR']);
  SELECT destinacioni_id INTO v_deri FROM public.ftesat_e_lokacionit
  WHERE id = p_ftesa AND marresi_id = auth.uid();
  IF v_deri IS NULL THEN
    RAISE EXCEPTION 'Ftesa nuk u gjet.' USING ERRCODE = 'P0001';
  END IF;
  RETURN public.llogarit_rrugen(v_deri, p_menyra, NULL);
END;
$$;

-- =====================================================================
-- 7. Realtime: publikimi i versionit dhe mbylljet (pa gjeometri)
-- =====================================================================
DO $$
DECLARE
  v_tabela text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    RAISE NOTICE 'Publikimi supabase_realtime mungon; M30 nuk e ndryshon.';
    RETURN;
  END IF;
  FOREACH v_tabela IN ARRAY ARRAY['harta_versionet', 'harta_mbylljet'] LOOP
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
-- 8. Te drejtat
-- =====================================================================
REVOKE ALL ON FUNCTION
  public._m30_paraardhesi(uuid, text),
  public._m30_nyja_lejohet(text, text[], text),
  public._m30_mbyllur(uuid),
  public._m30_versioni_i_hapur(uuid),
  public._m30_kontrollo(uuid),
  public._m30_ruaj_dhomat(uuid, uuid),
  public._m30_dhoma_e_pacientit(),
  public._m30_nyja_e_vendit(uuid, uuid),
  public._m30_gjenero_demo(uuid)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
  public.harta_spitalet(),
  public.harta_versionet_lista(uuid),
  public.krijo_draftin(uuid, text),
  public.gjenero_grafin_demo(uuid),
  public.harta_e_versionit(uuid),
  public.shto_nyjen(uuid, uuid, text, numeric, numeric, text, uuid, boolean, text, text[]),
  public.ndrysho_nyjen(uuid, numeric, numeric, text, boolean, text, text[]),
  public.fshi_nyjen(uuid),
  public.shto_lidhjen(uuid, uuid, text, numeric, boolean),
  public.ndrysho_lidhjen(uuid, numeric, boolean),
  public.fshi_lidhjen(uuid),
  public.valido_versionin(uuid),
  public.publiko_versionin(uuid),
  public.rikthe_versionin(uuid),
  public.vendos_mbylljen(uuid, text, timestamptz),
  public.hiq_mbylljen(uuid),
  public.harta_e_katit(uuid),
  public.konfirmo_vendndodhjen(text, uuid, text),
  public.llogarit_rrugen(uuid, text, uuid),
  public.rruga_e_fteses(uuid, text)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.harta_spitalet(),
  public.harta_versionet_lista(uuid),
  public.krijo_draftin(uuid, text),
  public.gjenero_grafin_demo(uuid),
  public.harta_e_versionit(uuid),
  public.shto_nyjen(uuid, uuid, text, numeric, numeric, text, uuid, boolean, text, text[]),
  public.ndrysho_nyjen(uuid, numeric, numeric, text, boolean, text, text[]),
  public.fshi_nyjen(uuid),
  public.shto_lidhjen(uuid, uuid, text, numeric, boolean),
  public.ndrysho_lidhjen(uuid, numeric, boolean),
  public.fshi_lidhjen(uuid),
  public.valido_versionin(uuid),
  public.publiko_versionin(uuid),
  public.rikthe_versionin(uuid),
  public.vendos_mbylljen(uuid, text, timestamptz),
  public.hiq_mbylljen(uuid),
  public.harta_e_katit(uuid),
  public.konfirmo_vendndodhjen(text, uuid, text),
  public.llogarit_rrugen(uuid, text, uuid),
  public.rruga_e_fteses(uuid, text)
TO authenticated;
