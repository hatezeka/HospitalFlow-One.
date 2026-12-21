-- HospitalFlow One — M35: Barnatorja e spitalit (i ri: roli PHARMACIST)
--
-- Kerkese e ekipit me 20.12.2026: barnatorja merr urdhrat e terapise qe shkruan mjeku per
-- pacientet e shtruar, i pergatit dhe ia dergon repartit; infermierja konfirmon marrjen.
-- Zgjedhjet e ekipit: barnatorja e spitalit; liste stoku DEMO; licence nga Oda e Farmacisteve.
--
-- Rrjedha: urdheri i mjekut -> KERKUAR -> NE_PERGATITJE -> GATI -> DERGUAR -> MARRE
--          (ose NUK_KA me arsye; ANULUAR kur urdheri nderpritet ose pacienti shkarkohet).
--
-- Parimet (si ne M5–M34):
--  * Klienti nuk shkruan asgje direkt: cdo veprim me RPC, me kontroll roli ne server.
--  * Barnatorja sheh vetem sa i duhet per furnizimin: preparati, doza, rruga, udhezimet,
--    dhoma, shtrati, kodi i pacientit dhe mjeku. Pa raporte, diagnoza, shenime ose kartela.
--  * Lista e stokut eshte DEMO dhe e mban barnatorja me dore. NUK eshte katalog i licencuar
--    barnash (vendimi G2 mbetet i hapur): aplikacioni nuk sugjeron barna, nuk lidh vete
--    urdherin me stokun dhe nuk kontrollon alergji ose nderveprime. Barnatorja zgjedh vete.
--  * Sasia ne stok nuk shkon nen zero; cdo ndryshim ruhet te levizjet (pa fshirje).
--  * Njoftimet push kane tekst te pergjithshem, pa barna, pacient apo dhome.
--  * Vetem te dhena sintetike deri ne miratimin per perdorim real.

-- Vlera e re e enum-it; ne kete skedar perdoret vetem si tekst.
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'PHARMACIST';

BEGIN;

-- ---------------------------------------------------------------
-- 1. Licenca nga Oda e Farmacisteve (si M22)
-- ---------------------------------------------------------------

ALTER TABLE public.licencat_profesionale DROP CONSTRAINT IF EXISTS lp_oda_valid;
ALTER TABLE public.licencat_profesionale ADD CONSTRAINT lp_oda_valid
  CHECK (oda IN ('ODA_E_MJEKEVE', 'ODA_E_INFERMIERISE', 'ODA_E_FARMACISTEVE'));

CREATE OR REPLACE FUNCTION public._m22_oda_e_rolit(p_roli text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN p_roli = 'DOCTOR' THEN 'ODA_E_MJEKEVE'
    WHEN p_roli IN ('NURSE', 'HEAD_NURSE') THEN 'ODA_E_INFERMIERISE'
    WHEN p_roli = 'PHARMACIST' THEN 'ODA_E_FARMACISTEVE'
  END;
$$;
REVOKE ALL ON FUNCTION public._m22_oda_e_rolit(text) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------
-- 2. Tabelat
-- ---------------------------------------------------------------

-- Lista e stokut: e mban barnatorja. Rreshtat e seed-it kane demo = true.
CREATE TABLE IF NOT EXISTS public.barnat_e_stokut (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  emri            text NOT NULL,
  forma           text,
  njesia          text NOT NULL DEFAULT 'copë',
  sasia           integer NOT NULL DEFAULT 0,
  minimumi        integer NOT NULL DEFAULT 0,
  aktive          boolean NOT NULL DEFAULT true,
  demo            boolean NOT NULL DEFAULT false,
  krijuar_me      timestamptz NOT NULL DEFAULT now(),
  perditesuar_me  timestamptz NOT NULL DEFAULT now(),
  perditesuar_nga uuid REFERENCES auth.users (id),
  CONSTRAINT bs_emri CHECK (char_length(btrim(emri)) BETWEEN 2 AND 120),
  CONSTRAINT bs_forma CHECK (forma IS NULL OR char_length(btrim(forma)) BETWEEN 1 AND 40),
  CONSTRAINT bs_njesia CHECK (char_length(btrim(njesia)) BETWEEN 1 AND 20),
  CONSTRAINT bs_sasia CHECK (sasia >= 0 AND sasia <= 1000000),
  CONSTRAINT bs_minimumi CHECK (minimumi >= 0 AND minimumi <= 1000000)
);
CREATE UNIQUE INDEX IF NOT EXISTS bs_emri_unik
  ON public.barnat_e_stokut (lower(btrim(emri)), lower(btrim(coalesce(forma, ''))));

-- Furnizimi i nje urdheri: nje i hapur per urdher; pas MARRE infermierja mund te kerkoje perseri.
CREATE TABLE IF NOT EXISTS public.furnizimet_e_terapise (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  urdhri_id     uuid NOT NULL REFERENCES public.urdhrat_e_terapise (id),
  statusi       text NOT NULL DEFAULT 'KERKUAR',
  kerkuar_nga   uuid NOT NULL REFERENCES auth.users (id),
  barnatori_id  uuid REFERENCES auth.users (id),
  barna_id      uuid REFERENCES public.barnat_e_stokut (id),
  sasia         integer,
  arsyeja       text,
  krijuar_me    timestamptz NOT NULL DEFAULT now(),
  perditesuar_me timestamptz NOT NULL DEFAULT now(),
  derguar_me    timestamptz,
  marre_nga     uuid REFERENCES auth.users (id),
  marre_me      timestamptz,
  mbyllur_me    timestamptz,
  CONSTRAINT ft_statusi CHECK (statusi IN ('KERKUAR', 'NE_PERGATITJE', 'GATI', 'DERGUAR', 'MARRE', 'NUK_KA', 'ANULUAR')),
  CONSTRAINT ft_sasia CHECK (sasia IS NULL OR sasia BETWEEN 1 AND 10000),
  CONSTRAINT ft_barna_sasia CHECK ((barna_id IS NULL) = (sasia IS NULL)),
  CONSTRAINT ft_arsyeja CHECK (arsyeja IS NULL OR char_length(btrim(arsyeja)) BETWEEN 3 AND 300),
  CONSTRAINT ft_nuk_ka CHECK (statusi <> 'NUK_KA' OR arsyeja IS NOT NULL),
  CONSTRAINT ft_dergimi CHECK ((statusi IN ('DERGUAR', 'MARRE')) <= (derguar_me IS NOT NULL)),
  CONSTRAINT ft_marrja CHECK ((statusi = 'MARRE') = (marre_me IS NOT NULL)),
  CONSTRAINT ft_mbyllja CHECK ((statusi IN ('MARRE', 'NUK_KA', 'ANULUAR')) = (mbyllur_me IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS ft_nje_i_hapur
  ON public.furnizimet_e_terapise (urdhri_id) WHERE statusi IN ('KERKUAR', 'NE_PERGATITJE', 'GATI', 'DERGUAR');
CREATE INDEX IF NOT EXISTS ft_statusi_idx ON public.furnizimet_e_terapise (statusi, krijuar_me);
CREATE INDEX IF NOT EXISTS ft_urdhri_idx ON public.furnizimet_e_terapise (urdhri_id, krijuar_me DESC);

-- Cdo ndryshim i sasise: dergimi, furnizimi nga depoja, korrigjimi. Nuk ndryshohet, nuk fshihet.
CREATE TABLE IF NOT EXISTS public.levizjet_e_stokut (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  barna_id     uuid NOT NULL REFERENCES public.barnat_e_stokut (id),
  ndryshimi    integer NOT NULL,
  sasia_pas    integer NOT NULL,
  arsyeja      text NOT NULL,
  furnizimi_id uuid REFERENCES public.furnizimet_e_terapise (id),
  krijuar_nga  uuid NOT NULL REFERENCES auth.users (id),
  krijuar_me   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ls_ndryshimi CHECK (ndryshimi <> 0),
  CONSTRAINT ls_sasia_pas CHECK (sasia_pas >= 0),
  CONSTRAINT ls_arsyeja CHECK (char_length(btrim(arsyeja)) BETWEEN 3 AND 200)
);
CREATE INDEX IF NOT EXISTS ls_barna_idx ON public.levizjet_e_stokut (barna_id, krijuar_me DESC);

ALTER TABLE public.barnat_e_stokut ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.furnizimet_e_terapise ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.levizjet_e_stokut ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.barnat_e_stokut, public.furnizimet_e_terapise, public.levizjet_e_stokut
  FROM PUBLIC, anon, authenticated;

-- A eshte perdoruesi aktual barnatore me licence te vlefshme (vetem per veten; per politiken RLS).
CREATE OR REPLACE FUNCTION public._m35_jam_barnatore()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(public.roli_im() = 'PHARMACIST', false) AND public._m22_licenca_vlen(auth.uid());
$$;
REVOKE ALL ON FUNCTION public._m35_jam_barnatore() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._m35_jam_barnatore() TO authenticated;

-- Leximi direkt vetem per Realtime: barnatorja sheh radhen. Te tjeret lexojne me RPC.
GRANT SELECT ON TABLE public.furnizimet_e_terapise TO authenticated;
DROP POLICY IF EXISTS m35_ft_leximi ON public.furnizimet_e_terapise;
CREATE POLICY m35_ft_leximi ON public.furnizimet_e_terapise
FOR SELECT TO authenticated
USING ((SELECT public._m35_jam_barnatore()));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'furnizimet_e_terapise') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.furnizimet_e_terapise;
  END IF;
END;
$$;

-- ---------------------------------------------------------------
-- 3. Ndihmesit e brendshem
-- ---------------------------------------------------------------

-- Barnatoret me licence te vlefshme dhe ne sherbim.
CREATE OR REPLACE FUNCTION public._m35_barnatoret()
RETURNS uuid[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(array_agg(r.user_id), ARRAY[]::uuid[])
  FROM public.user_roles r
  WHERE r.role::text = 'PHARMACIST' AND public._m34_ne_sherbim(r.user_id)
    AND NOT EXISTS (SELECT 1 FROM public.llogarite_e_caktivizuara c WHERE c.user_id = r.user_id);
$$;

-- Furnizimi i ri per nje urdher (nga trigger-i ose nga "Kerko perseri").
CREATE OR REPLACE FUNCTION public._m35_kerko_furnizim(p_urdhri uuid, p_kerkuesi uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id uuid;
BEGIN
  INSERT INTO public.furnizimet_e_terapise (urdhri_id, kerkuar_nga)
  VALUES (p_urdhri, p_kerkuesi)
  ON CONFLICT (urdhri_id) WHERE statusi IN ('KERKUAR', 'NE_PERGATITJE', 'GATI', 'DERGUAR') DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NOT NULL THEN
    PERFORM public._m15_njofto(public._m35_barnatoret(),
      'Barnatorja', 'Një urdhër terapie pret përgatitjen.',
      jsonb_build_object('lloji', 'furnizim', 'id', v_id));
  END IF;
  RETURN v_id;
END;
$$;

-- Urdher i ri i mjekut -> kerkese automatike te barnatorja.
CREATE OR REPLACE FUNCTION public._m35_pas_urdhrit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.statusi = 'AKTIV' THEN
      PERFORM public._m35_kerko_furnizim(NEW.id, NEW.mjeku_id);
    END IF;
  ELSIF NEW.statusi = 'NDERPRERE' AND OLD.statusi IS DISTINCT FROM 'NDERPRERE' THEN
    UPDATE public.furnizimet_e_terapise
    SET statusi = 'ANULUAR', mbyllur_me = now(), perditesuar_me = now()
    WHERE urdhri_id = NEW.id AND statusi IN ('KERKUAR', 'NE_PERGATITJE', 'GATI');
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS m35_pas_urdhrit ON public.urdhrat_e_terapise;
CREATE TRIGGER m35_pas_urdhrit
AFTER INSERT OR UPDATE OF statusi ON public.urdhrat_e_terapise
FOR EACH ROW EXECUTE FUNCTION public._m35_pas_urdhrit();

-- Shkarkimi: furnizimet qe nuk jane nisur ende anulohen.
CREATE OR REPLACE FUNCTION public._m35_pas_shkarkimit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.statusi = 'AKTIV' AND NEW.statusi <> 'AKTIV' THEN
    UPDATE public.furnizimet_e_terapise f
    SET statusi = 'ANULUAR', mbyllur_me = now(), perditesuar_me = now()
    FROM public.urdhrat_e_terapise u
    WHERE u.id = f.urdhri_id AND u.hospitalizimi_id = NEW.id
      AND f.statusi IN ('KERKUAR', 'NE_PERGATITJE', 'GATI');
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS m35_pas_shkarkimit ON public.hospitalizimet;
CREATE TRIGGER m35_pas_shkarkimit
AFTER UPDATE OF statusi ON public.hospitalizimet
FOR EACH ROW EXECUTE FUNCTION public._m35_pas_shkarkimit();

-- ---------------------------------------------------------------
-- 4. Barnatorja: radha dhe veprimet
-- ---------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.barnatorja_radha()
RETURNS TABLE (
  id uuid, statusi text, urdhri_id uuid, preparati text, doza text, rruga text, cdo_ore smallint,
  udhezimet text, urdhri_aktiv boolean, kodi text, dhoma text, shtrati text, reparti text, mjeku text,
  barna_id uuid, barna text, njesia text, sasia integer, arsyeja text, barnatori text,
  krijuar_me timestamptz, perditesuar_me timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['PHARMACIST']);
  RETURN QUERY
  SELECT f.id, f.statusi, u.id, u.preparati, u.doza, u.rruga, u.cdo_ore, u.udhezimet, u.statusi = 'AKTIV',
         p.kodi, h.dhoma, h.shtrati, rep.emri, public._m10_emri_i_plote(u.mjeku_id),
         f.barna_id,
         CASE WHEN b.id IS NULL THEN NULL ELSE b.emri || coalesce(' · ' || b.forma, '') END,
         b.njesia, f.sasia, f.arsyeja, public._m10_emri_i_plote(f.barnatori_id),
         f.krijuar_me, f.perditesuar_me
  FROM public.furnizimet_e_terapise f
  JOIN public.urdhrat_e_terapise u ON u.id = f.urdhri_id
  JOIN public.hospitalizimet h ON h.id = u.hospitalizimi_id
  JOIN public.pacientet p ON p.id = h.pacienti_id
  LEFT JOIN public.lokacionet dh ON dh.id = h.dhoma_id
  LEFT JOIN public.lokacionet rep ON rep.id = dh.prind_id
  LEFT JOIN public.barnat_e_stokut b ON b.id = f.barna_id
  WHERE f.statusi IN ('KERKUAR', 'NE_PERGATITJE', 'GATI', 'DERGUAR')
     OR f.mbyllur_me > now() - interval '24 hours'
  ORDER BY (f.statusi IN ('KERKUAR', 'NE_PERGATITJE', 'GATI')) DESC, f.krijuar_me;
END;
$$;

CREATE OR REPLACE FUNCTION public.barnatorja_vepro(
  p_id uuid, p_veprimi text, p_barna uuid DEFAULT NULL, p_sasia integer DEFAULT NULL, p_arsyeja text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.furnizimet_e_terapise;
  v_urdhri public.urdhrat_e_terapise;
  v_barna public.barnat_e_stokut;
  v_une uuid := auth.uid();
  v_arsyeja text := NULLIF(btrim(coalesce(p_arsyeja, '')), '');
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['PHARMACIST']);
  IF p_veprimi IS NULL OR p_veprimi NOT IN ('PERGATIT', 'GATI', 'DERGO', 'NUK_KA') THEN
    RAISE EXCEPTION 'Veprim i panjohur.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v FROM public.furnizimet_e_terapise WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Kërkesa nuk u gjet.' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_urdhri FROM public.urdhrat_e_terapise WHERE id = v.urdhri_id;

  IF p_veprimi = 'PERGATIT' THEN
    IF v.statusi <> 'KERKUAR' THEN
      RAISE EXCEPTION 'Kjo kërkesë është marrë tashmë.' USING ERRCODE = 'P0001';
    END IF;
    UPDATE public.furnizimet_e_terapise
    SET statusi = 'NE_PERGATITJE', barnatori_id = v_une, perditesuar_me = now()
    WHERE id = v.id;
    RETURN 'NE_PERGATITJE';
  END IF;

  IF p_veprimi = 'GATI' THEN
    IF v.statusi <> 'NE_PERGATITJE' THEN
      RAISE EXCEPTION 'Fillimisht merre në përgatitje.' USING ERRCODE = 'P0001';
    END IF;
    IF (p_barna IS NULL) <> (p_sasia IS NULL) THEN
      RAISE EXCEPTION 'Zgjidh barnën nga stoku dhe sasinë, ose asnjërën.' USING ERRCODE = '22023';
    END IF;
    IF p_sasia IS NOT NULL AND p_sasia NOT BETWEEN 1 AND 10000 THEN
      RAISE EXCEPTION 'Sasia duhet të jetë nga 1 deri në 10000.' USING ERRCODE = '22023';
    END IF;
    IF p_barna IS NOT NULL THEN
      SELECT * INTO v_barna FROM public.barnat_e_stokut WHERE id = p_barna AND aktive;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Barna nuk është në stok.' USING ERRCODE = 'P0002';
      END IF;
      IF v_barna.sasia < p_sasia THEN
        RAISE EXCEPTION 'Sasia në stok nuk mjafton (%).', v_barna.sasia USING ERRCODE = 'P0001';
      END IF;
    END IF;
    UPDATE public.furnizimet_e_terapise
    SET statusi = 'GATI', barnatori_id = v_une, barna_id = p_barna, sasia = p_sasia, perditesuar_me = now()
    WHERE id = v.id;
    RETURN 'GATI';
  END IF;

  IF p_veprimi = 'DERGO' THEN
    IF v.statusi <> 'GATI' THEN
      RAISE EXCEPTION 'Vetëm një kërkesë e gatshme dërgohet.' USING ERRCODE = 'P0001';
    END IF;
    IF v.barna_id IS NOT NULL THEN
      SELECT * INTO v_barna FROM public.barnat_e_stokut WHERE id = v.barna_id FOR UPDATE;
      IF v_barna.sasia < v.sasia THEN
        RAISE EXCEPTION 'Sasia në stok nuk mjafton (%).', v_barna.sasia USING ERRCODE = 'P0001';
      END IF;
      UPDATE public.barnat_e_stokut
      SET sasia = sasia - v.sasia, perditesuar_me = now(), perditesuar_nga = v_une
      WHERE id = v.barna_id;
      INSERT INTO public.levizjet_e_stokut (barna_id, ndryshimi, sasia_pas, arsyeja, furnizimi_id, krijuar_nga)
      VALUES (v.barna_id, -v.sasia, v_barna.sasia - v.sasia, 'Dërguar në repart', v.id, v_une);
    END IF;
    UPDATE public.furnizimet_e_terapise
    SET statusi = 'DERGUAR', barnatori_id = v_une, derguar_me = now(), perditesuar_me = now()
    WHERE id = v.id;
    PERFORM public._m15_njofto(public._m15_infermieret(v_urdhri.hospitalizimi_id),
      'Barnatorja', 'Barnat për një pacient janë dërguar në repart.',
      jsonb_build_object('lloji', 'furnizim', 'id', v.id));
    RETURN 'DERGUAR';
  END IF;

  -- NUK_KA
  IF v.statusi NOT IN ('KERKUAR', 'NE_PERGATITJE', 'GATI') THEN
    RAISE EXCEPTION 'Kjo kërkesë nuk mund të ndryshohet më.' USING ERRCODE = 'P0001';
  END IF;
  IF v_arsyeja IS NULL OR char_length(v_arsyeja) NOT BETWEEN 3 AND 300 THEN
    RAISE EXCEPTION 'Shkruaj arsyen; mjeku dhe infermierja do ta shohin.' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.furnizimet_e_terapise
  SET statusi = 'NUK_KA', barnatori_id = v_une, arsyeja = v_arsyeja, barna_id = NULL, sasia = NULL,
      mbyllur_me = now(), perditesuar_me = now()
  WHERE id = v.id;
  PERFORM public._m15_njofto(array_append(public._m15_infermieret(v_urdhri.hospitalizimi_id), v_urdhri.mjeku_id),
    'Barnatorja', 'Një urdhër terapie nuk mund të plotësohet tani.',
    jsonb_build_object('lloji', 'furnizim', 'id', v.id));
  RETURN 'NUK_KA';
END;
$$;

-- ---------------------------------------------------------------
-- 5. Stoku (barnatorja e mban me dore)
-- ---------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.barnatorja_stoku()
RETURNS TABLE (
  id uuid, emri text, forma text, njesia text, sasia integer, minimumi integer, aktive boolean, demo boolean,
  e_ulet boolean, perditesuar_me timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['PHARMACIST']);
  RETURN QUERY
  SELECT b.id, b.emri, b.forma, b.njesia, b.sasia, b.minimumi, b.aktive, b.demo,
         b.aktive AND b.sasia <= b.minimumi, b.perditesuar_me
  FROM public.barnat_e_stokut b
  ORDER BY b.aktive DESC, (b.sasia <= b.minimumi) DESC, lower(b.emri), lower(coalesce(b.forma, ''));
END;
$$;

-- Krijon (p_id NULL) ose ndryshon nje barne. Ndryshimi nga barnatorja e heq shenjen DEMO.
CREATE OR REPLACE FUNCTION public.barnatorja_ruaj_barnen(
  p_id uuid, p_emri text, p_forma text, p_njesia text, p_minimumi integer, p_aktive boolean DEFAULT true
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id uuid;
  v_emri text := btrim(coalesce(p_emri, ''));
  v_forma text := NULLIF(btrim(coalesce(p_forma, '')), '');
  v_njesia text := coalesce(NULLIF(btrim(coalesce(p_njesia, '')), ''), 'copë');
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['PHARMACIST']);
  IF char_length(v_emri) NOT BETWEEN 2 AND 120 THEN
    RAISE EXCEPTION 'Shkruaj emrin (2 deri në 120 shenja).' USING ERRCODE = '22023';
  END IF;
  IF v_forma IS NOT NULL AND char_length(v_forma) > 40 THEN
    RAISE EXCEPTION 'Forma është shumë e gjatë.' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_njesia) > 20 THEN
    RAISE EXCEPTION 'Njësia është shumë e gjatë.' USING ERRCODE = '22023';
  END IF;
  IF p_minimumi IS NULL OR p_minimumi NOT BETWEEN 0 AND 1000000 THEN
    RAISE EXCEPTION 'Minimumi duhet të jetë 0 ose më shumë.' USING ERRCODE = '22023';
  END IF;
  BEGIN
    IF p_id IS NULL THEN
      INSERT INTO public.barnat_e_stokut (emri, forma, njesia, minimumi, perditesuar_nga)
      VALUES (v_emri, v_forma, v_njesia, p_minimumi, auth.uid())
      RETURNING id INTO v_id;
    ELSE
      UPDATE public.barnat_e_stokut
      SET emri = v_emri, forma = v_forma, njesia = v_njesia, minimumi = p_minimumi,
          aktive = coalesce(p_aktive, true), demo = false, perditesuar_me = now(), perditesuar_nga = auth.uid()
      WHERE id = p_id
      RETURNING id INTO v_id;
      IF v_id IS NULL THEN
        RAISE EXCEPTION 'Barna nuk u gjet.' USING ERRCODE = 'P0002';
      END IF;
    END IF;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'Kjo barnë me këtë formë është tashmë në listë.' USING ERRCODE = 'P0001';
  END;
  RETURN v_id;
END;
$$;

-- Furnizimi nga depoja (+) ose korrigjimi (-), me arsye. Sasia nuk shkon nen zero.
CREATE OR REPLACE FUNCTION public.barnatorja_ndrysho_sasine(p_id uuid, p_ndryshimi integer, p_arsyeja text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.barnat_e_stokut;
  v_arsyeja text := btrim(coalesce(p_arsyeja, ''));
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['PHARMACIST']);
  IF p_ndryshimi IS NULL OR p_ndryshimi = 0 OR abs(p_ndryshimi) > 1000000 THEN
    RAISE EXCEPTION 'Shkruaj sa shtohet ose sa hiqet.' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_arsyeja) NOT BETWEEN 3 AND 200 THEN
    RAISE EXCEPTION 'Shkruaj arsyen (3 deri në 200 shenja).' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v FROM public.barnat_e_stokut WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Barna nuk u gjet.' USING ERRCODE = 'P0002';
  END IF;
  IF v.sasia + p_ndryshimi < 0 THEN
    RAISE EXCEPTION 'Në stok janë vetëm %; nuk mund të hiqen më shumë.', v.sasia USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.barnat_e_stokut
  SET sasia = sasia + p_ndryshimi, perditesuar_me = now(), perditesuar_nga = auth.uid()
  WHERE id = p_id;
  INSERT INTO public.levizjet_e_stokut (barna_id, ndryshimi, sasia_pas, arsyeja, krijuar_nga)
  VALUES (p_id, p_ndryshimi, v.sasia + p_ndryshimi, v_arsyeja, auth.uid());
  RETURN v.sasia + p_ndryshimi;
END;
$$;

CREATE OR REPLACE FUNCTION public.barnatorja_levizjet(p_barna uuid)
RETURNS TABLE (ndryshimi integer, sasia_pas integer, arsyeja text, kush text, krijuar_me timestamptz)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['PHARMACIST']);
  RETURN QUERY
  SELECT l.ndryshimi, l.sasia_pas, l.arsyeja, public._m10_emri_i_plote(l.krijuar_nga), l.krijuar_me
  FROM public.levizjet_e_stokut l
  WHERE l.barna_id = p_barna
  ORDER BY l.krijuar_me DESC
  LIMIT 50;
END;
$$;

-- ---------------------------------------------------------------
-- 6. Mjeku dhe infermierja: statusi i furnizimit te urdhrave
-- ---------------------------------------------------------------

-- Furnizimi i fundit i cdo urdhri te pacientit (pa stokun dhe pa te dhenat e barnatores).
CREATE OR REPLACE FUNCTION public.furnizimet_e_hospitalizimit(p_hospitalizimi uuid)
RETURNS TABLE (urdhri_id uuid, id uuid, statusi text, arsyeja text, perditesuar_me timestamptz, derguar_me timestamptz, marre_me timestamptz)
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
  SELECT DISTINCT ON (f.urdhri_id) f.urdhri_id, f.id, f.statusi, f.arsyeja, f.perditesuar_me, f.derguar_me, f.marre_me
  FROM public.furnizimet_e_terapise f
  JOIN public.urdhrat_e_terapise u ON u.id = f.urdhri_id
  WHERE u.hospitalizimi_id = p_hospitalizimi
  ORDER BY f.urdhri_id, f.krijuar_me DESC;
END;
$$;

-- Infermierja e konfirmon marrjen e barnave te dergura.
CREATE OR REPLACE FUNCTION public.konfirmo_marrjen_e_barnave(p_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.furnizimet_e_terapise;
  v_h uuid;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE']);
  SELECT f.* INTO v FROM public.furnizimet_e_terapise f WHERE f.id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Kërkesa nuk u gjet.' USING ERRCODE = 'P0002';
  END IF;
  SELECT hospitalizimi_id INTO v_h FROM public.urdhrat_e_terapise WHERE id = v.urdhri_id;
  IF NOT public._m11_qasja(v_h) THEN
    RAISE EXCEPTION 'Nuk ke qasje në këtë pacient.' USING ERRCODE = '42501';
  END IF;
  IF v.statusi = 'MARRE' THEN
    RETURN 'MARRE';
  END IF;
  IF v.statusi <> 'DERGUAR' THEN
    RAISE EXCEPTION 'Barnat nuk janë dërguar ende.' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.furnizimet_e_terapise
  SET statusi = 'MARRE', marre_nga = auth.uid(), marre_me = now(), mbyllur_me = now(), perditesuar_me = now()
  WHERE id = v.id;
  RETURN 'MARRE';
END;
$$;

-- Kerkese e re per te njejtin urdher (p.sh. kur mbarojne barnat ose pas "Nuk ka").
CREATE OR REPLACE FUNCTION public.kerko_furnizim_perseri(p_urdhri uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_urdhri public.urdhrat_e_terapise;
  v_id uuid;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR']);
  SELECT * INTO v_urdhri FROM public.urdhrat_e_terapise WHERE id = p_urdhri;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Urdhri nuk u gjet.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public._m11_qasja(v_urdhri.hospitalizimi_id) THEN
    RAISE EXCEPTION 'Nuk ke qasje në këtë pacient.' USING ERRCODE = '42501';
  END IF;
  IF v_urdhri.statusi <> 'AKTIV' THEN
    RAISE EXCEPTION 'Urdhri është ndërprerë.' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.hospitalizimet WHERE id = v_urdhri.hospitalizimi_id AND statusi = 'AKTIV') THEN
    RAISE EXCEPTION 'Pacienti nuk është më i shtruar.' USING ERRCODE = 'P0001';
  END IF;
  v_id := public._m35_kerko_furnizim(p_urdhri, auth.uid());
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'Një kërkesë për këtë urdhër është ende e hapur.' USING ERRCODE = 'P0001';
  END IF;
  RETURN v_id;
END;
$$;

-- ---------------------------------------------------------------
-- 7. Qendra e administrimit (M23/M33): e njejta logjike, tani edhe me PHARMACIST
-- ---------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.ndrysho_rolin(p_perdoruesi uuid, p_roli text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tani text;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
  IF p_perdoruesi = auth.uid() THEN
    RAISE EXCEPTION 'Nuk mund ta ndryshosh rolin tënd.' USING ERRCODE = '42501';
  END IF;
  IF p_roli IS NULL OR p_roli NOT IN ('DOCTOR', 'NURSE', 'HEAD_NURSE', 'CLEANER', 'RECEPTIONIST', 'PHARMACIST') THEN
    RAISE EXCEPTION 'Ky rol nuk jepet nga aplikacioni.' USING ERRCODE = '42501';
  END IF;
  SELECT role::text INTO v_tani FROM public.user_roles WHERE user_id = p_perdoruesi FOR UPDATE;
  IF v_tani IS NULL OR v_tani NOT IN ('DOCTOR', 'NURSE', 'HEAD_NURSE', 'CLEANER', 'RECEPTIONIST', 'PHARMACIST') THEN
    RAISE EXCEPTION 'Roli i kësaj llogarie nuk ndryshohet nga aplikacioni.' USING ERRCODE = '42501';
  END IF;
  IF v_tani = p_roli THEN
    RETURN;
  END IF;
  -- Literal i formatuar: vlen si per kolonen enum app_role, si per text.
  EXECUTE format('UPDATE public.user_roles SET role = %L WHERE user_id = %L', p_roli, p_perdoruesi);
END;
$$;

CREATE OR REPLACE FUNCTION public.caktivizo_llogarine(p_perdoruesi uuid, p_arsyeja text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_roli text;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
  IF p_perdoruesi = auth.uid() THEN
    RAISE EXCEPTION 'Nuk mund ta çaktivizosh llogarinë tënde.' USING ERRCODE = '42501';
  END IF;
  SELECT role::text INTO v_roli FROM public.user_roles WHERE user_id = p_perdoruesi;
  IF v_roli IS NULL OR v_roli NOT IN ('DOCTOR', 'NURSE', 'HEAD_NURSE', 'CLEANER', 'RECEPTIONIST', 'PHARMACIST') THEN
    RAISE EXCEPTION 'Vetëm llogaritë e stafit çaktivizohen nga aplikacioni.' USING ERRCODE = '42501';
  END IF;
  IF char_length(btrim(coalesce(p_arsyeja, ''))) NOT BETWEEN 3 AND 200 THEN
    RAISE EXCEPTION 'Shkruaj arsyen (3 deri në 200 shenja).' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.llogarite_e_caktivizuara (user_id, arsyeja, caktivizuar_nga)
  VALUES (p_perdoruesi, btrim(p_arsyeja), auth.uid())
  ON CONFLICT (user_id) DO NOTHING;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_ngarkesa(p_reparti uuid DEFAULT NULL)
RETURNS TABLE (
  user_id uuid, emri text, roli text, reparti_id uuid, reparti text, disponueshmeria text,
  aktive boolean, arsyeja text, licenca text, ne_pune integer, kryer_7d integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
  RETURN QUERY
  SELECT r.user_id,
         public._m23_emri(r.user_id),
         r.role::text,
         p.reparti_id,
         l.emri,
         d.statusi,
         c.user_id IS NULL,
         c.arsyeja,
         public._m23_statusi_i_licences(r.user_id, r.role::text),
         (CASE r.role::text
           WHEN 'DOCTOR' THEN (
             SELECT count(*) FROM public.task_escalations e
             WHERE e.mjeku_id = r.user_id AND e.statusi IN ('PENDING_REVIEW', 'ACCEPTED'))
           WHEN 'CLEANER' THEN (
             SELECT count(*) FROM public.kerkesat_pastrimit k
             WHERE k.marre_nga = r.user_id AND k.statusi = 'ne_proces')
           WHEN 'RECEPTIONIST' THEN 0
           WHEN 'PHARMACIST' THEN (
             SELECT count(*) FROM public.furnizimet_e_terapise f
             WHERE f.barnatori_id = r.user_id AND f.statusi IN ('NE_PERGATITJE', 'GATI'))
           ELSE (
             SELECT count(*) FROM public.service_requests s
             WHERE s.infermieri_id = r.user_id
               AND s.statusi IN ('ACCEPTED', 'IN_PROGRESS', 'FOLLOW_UP', 'ESCALATED', 'DOCTOR_RESPONDED'))
             + (SELECT count(*) FROM public.detyrat_e_kujdesit t
                WHERE coalesce(t.pranuar_nga, t.caktuar_te) = r.user_id AND t.statusi IN ('KRIJUAR', 'PRANUAR'))
         END)::integer,
         (CASE r.role::text
           WHEN 'DOCTOR' THEN (
             SELECT count(*) FROM public.doctor_responses x
             WHERE x.mjeku_id = r.user_id AND x.krijuar_me > now() - interval '7 days')
           WHEN 'CLEANER' THEN (
             SELECT count(*) FROM public.kerkesat_pastrimit k
             WHERE k.marre_nga = r.user_id AND k.perfunduar_me > now() - interval '7 days')
           -- Recepsioni: vizitat e regjistruara ne 7 dite.
           WHEN 'RECEPTIONIST' THEN (
             SELECT count(*) FROM public.vizitat_e_klinikes vk
             WHERE vk.krijuar_nga = r.user_id AND vk.krijuar_me > now() - interval '7 days')
           -- Barnatorja: furnizimet e derguara ne 7 dite.
           WHEN 'PHARMACIST' THEN (
             SELECT count(*) FROM public.furnizimet_e_terapise f
             WHERE f.barnatori_id = r.user_id AND f.derguar_me > now() - interval '7 days')
           ELSE (
             SELECT count(*) FROM public.task_status_history h
             WHERE h.aktori_id = r.user_id AND h.statusi_ri = 'COMPLETED' AND h.ndodhur_me > now() - interval '7 days')
             + (SELECT count(*) FROM public.detyrat_e_kujdesit t
                WHERE t.pranuar_nga = r.user_id AND t.statusi = 'KRYER' AND t.mbyllur_me > now() - interval '7 days')
         END)::integer
  FROM public.user_roles r
  LEFT JOIN public.staff_profiles p ON p.user_id = r.user_id
  LEFT JOIN public.lokacionet l ON l.id = p.reparti_id
  LEFT JOIN public.disponueshmeria d ON d.user_id = r.user_id
  LEFT JOIN public.llogarite_e_caktivizuara c ON c.user_id = r.user_id
  WHERE r.role::text IN ('DOCTOR', 'NURSE', 'HEAD_NURSE', 'CLEANER', 'RECEPTIONIST', 'PHARMACIST')
    AND (p_reparti IS NULL OR p.reparti_id = p_reparti)
  ORDER BY r.role::text, p.mbiemri NULLS LAST, p.emri;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_pasqyra(p_reparti uuid DEFAULT NULL, p_nga timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v jsonb;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);

  WITH stafi AS (
    SELECT r.user_id, r.role::text AS roli, d.statusi AS disp,
           public._m22_licenca_vlen(r.user_id) AS lejohet,
           EXISTS (SELECT 1 FROM public.llogarite_e_caktivizuara c WHERE c.user_id = r.user_id) AS caktivizuar,
           public._m23_statusi_i_licences(r.user_id, r.role::text) AS licenca
    FROM public.user_roles r
    LEFT JOIN public.staff_profiles p ON p.user_id = r.user_id
    LEFT JOIN public.disponueshmeria d ON d.user_id = r.user_id
    WHERE r.role::text IN ('DOCTOR', 'NURSE', 'HEAD_NURSE', 'CLEANER', 'RECEPTIONIST', 'PHARMACIST')
      AND (p_reparti IS NULL OR p.reparti_id = p_reparti)
  ),
  kr AS (
    SELECT sr.*, public._m23_reparti_i_kerkeses(sr.dhoma_id, sr.hospitalizimi_id) AS reparti_id,
           EXISTS (
             SELECT 1 FROM public.rregullat_e_eskalimit g
             WHERE g.kategoria = sr.kategoria AND g.aktiv
               AND sr.statusi = 'PENDING' AND sr.krijuar_me < now() - make_interval(mins => g.minuta)
           ) AS me_vonese
    FROM public.service_requests sr
  ),
  krf AS (SELECT * FROM kr WHERE p_reparti IS NULL OR kr.reparti_id = p_reparti),
  kp AS (
    SELECT k.*, l.prind_id AS reparti_id
    FROM public.kerkesat_pastrimit k
    LEFT JOIN public.lokacionet l ON l.id = k.dhoma_id
    WHERE k.burimi <> 'PASTRUES' AND (p_reparti IS NULL OR l.prind_id = p_reparti)
  ),
  dh AS (
    SELECT d.statusi FROM public.dhomat_me_status() d
    JOIN public.lokacionet l ON l.id = d.id
    WHERE p_reparti IS NULL OR l.prind_id = p_reparti
  )
  SELECT jsonb_build_object(
    'stafi', jsonb_build_object(
      'mjeket', (SELECT count(*) FROM stafi WHERE roli = 'DOCTOR'),
      'mjeket_aktive', (SELECT count(*) FROM stafi WHERE roli = 'DOCTOR' AND lejohet),
      'infermieret', (SELECT count(*) FROM stafi WHERE roli = 'NURSE'),
      'infermieret_aktive', (SELECT count(*) FROM stafi WHERE roli = 'NURSE' AND lejohet),
      'kryeinfermieret', (SELECT count(*) FROM stafi WHERE roli = 'HEAD_NURSE'),
      'kryeinfermieret_aktive', (SELECT count(*) FROM stafi WHERE roli = 'HEAD_NURSE' AND lejohet),
      'pastruesit', (SELECT count(*) FROM stafi WHERE roli = 'CLEANER'),
      'pastruesit_aktive', (SELECT count(*) FROM stafi WHERE roli = 'CLEANER' AND lejohet),
      'recepsionistet', (SELECT count(*) FROM stafi WHERE roli = 'RECEPTIONIST'),
      'recepsionistet_aktive', (SELECT count(*) FROM stafi WHERE roli = 'RECEPTIONIST' AND lejohet),
      'barnatoret', (SELECT count(*) FROM stafi WHERE roli = 'PHARMACIST'),
      'barnatoret_aktive', (SELECT count(*) FROM stafi WHERE roli = 'PHARMACIST' AND lejohet),
      'te_lire', (SELECT count(*) FROM stafi WHERE disp = 'I_LIRE' AND lejohet),
      'te_zene', (SELECT count(*) FROM stafi WHERE disp = 'I_ZENE' AND lejohet),
      'ne_pushim', (SELECT count(*) FROM stafi WHERE disp = 'NE_PUSHIM' AND lejohet),
      'jashte_sherbimit', (SELECT count(*) FROM stafi WHERE disp = 'JASHTE_SHERBIMIT'),
      'caktivizuar', (SELECT count(*) FROM stafi WHERE caktivizuar),
      'licenca_pa_vlere', (SELECT count(*) FROM stafi WHERE licenca IN ('MUNGON', 'SKADUAR')),
      'licenca_skadon', (SELECT count(*) FROM stafi WHERE licenca = 'SKADON')
    ),
    'kerkesat', jsonb_build_object(
      'pa_caktuar', (SELECT count(*) FROM krf WHERE statusi = 'PENDING'),
      'pranuar', (SELECT count(*) FROM krf WHERE statusi = 'ACCEPTED'),
      'ne_proces', (SELECT count(*) FROM krf WHERE statusi IN ('IN_PROGRESS', 'FOLLOW_UP')),
      'te_eskaluara', (SELECT count(*) FROM krf WHERE statusi IN ('ESCALATED', 'DOCTOR_RESPONDED')),
      'me_vonese', (SELECT count(*) FROM krf WHERE me_vonese),
      'urgjente', (SELECT count(*) FROM krf WHERE prioriteti = 'larte' AND statusi NOT IN ('COMPLETED', 'CANCELLED')),
      'te_reja', (SELECT count(*) FROM krf WHERE p_nga IS NULL OR krijuar_me >= p_nga),
      'perfunduar', (SELECT count(*) FROM krf WHERE statusi = 'COMPLETED' AND (p_nga IS NULL OR perditesuar_me >= p_nga)),
      'anuluar', (SELECT count(*) FROM krf WHERE statusi = 'CANCELLED' AND (p_nga IS NULL OR perditesuar_me >= p_nga))
    ),
    'pastrimi', jsonb_build_object(
      'ne_pritje', (SELECT count(*) FROM kp WHERE statusi = 'ne_pritje'),
      'marre', (SELECT count(*) FROM kp WHERE statusi = 'ne_proces' AND filluar_me IS NULL),
      'ne_pastrim', (SELECT count(*) FROM kp WHERE statusi = 'ne_proces' AND filluar_me IS NOT NULL),
      'per_inspektim', (SELECT count(*) FROM kp WHERE statusi = 'perfunduar' AND kerkon_inspektim AND inspektuar_me IS NULL),
      'verifikuar', (SELECT count(*) FROM kp WHERE inspektimi_ok IS TRUE AND (p_nga IS NULL OR inspektuar_me >= p_nga)),
      'perfunduar', (SELECT count(*) FROM kp WHERE statusi = 'perfunduar' AND (p_nga IS NULL OR perfunduar_me >= p_nga))
    ),
    'dhomat', jsonb_build_object(
      'gjithsej', (SELECT count(*) FROM dh),
      'e_zene', (SELECT count(*) FROM dh WHERE statusi = 'E_ZENE'),
      'e_gatshme', (SELECT count(*) FROM dh WHERE statusi = 'E_GATSHME'),
      'per_pastrim', (SELECT count(*) FROM dh WHERE statusi = 'PER_PASTRIM'),
      'ne_pastrim', (SELECT count(*) FROM dh WHERE statusi = 'NE_PASTRIM'),
      'per_inspektim', (SELECT count(*) FROM dh WHERE statusi = 'PER_INSPEKTIM')
    ),
    'pacientet_aktive', (
      SELECT count(*) FROM public.hospitalizimet h
      LEFT JOIN public.lokacionet l ON l.id = h.dhoma_id
      WHERE h.statusi = 'AKTIV' AND (p_reparti IS NULL OR l.prind_id = p_reparti)
    ),
    'sinjale_iot', (
      SELECT count(*) FROM public.sinjalet_iot s
      JOIN public.pajisjet_iot p ON p.id = s.pajisja_id AND p.aktive
      JOIN public.lokacionet l ON l.id = p.lokacioni_id
      WHERE s.statusi = 'HAPUR' AND (p_reparti IS NULL OR l.prind_id = p_reparti)
    ),
    'barnatorja', jsonb_build_object(
      'ne_pritje', (SELECT count(*) FROM public.furnizimet_e_terapise WHERE statusi = 'KERKUAR'),
      'ne_pergatitje', (SELECT count(*) FROM public.furnizimet_e_terapise WHERE statusi IN ('NE_PERGATITJE', 'GATI')),
      'derguar', (SELECT count(*) FROM public.furnizimet_e_terapise WHERE statusi = 'DERGUAR'),
      'nuk_ka', (SELECT count(*) FROM public.furnizimet_e_terapise WHERE statusi = 'NUK_KA' AND (p_nga IS NULL OR mbyllur_me >= p_nga))
    ),
    'perditesuar_me', now()
  ) INTO v;

  RETURN v;
END;
$$;

-- ---------------------------------------------------------------
-- 8. Te drejtat
-- ---------------------------------------------------------------

REVOKE ALL ON FUNCTION
  public._m35_barnatoret(), public._m35_kerko_furnizim(uuid, uuid), public._m35_pas_urdhrit(),
  public._m35_pas_shkarkimit()
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
  public.barnatorja_radha(), public.barnatorja_vepro(uuid, text, uuid, integer, text), public.barnatorja_stoku(),
  public.barnatorja_ruaj_barnen(uuid, text, text, text, integer, boolean),
  public.barnatorja_ndrysho_sasine(uuid, integer, text), public.barnatorja_levizjet(uuid),
  public.furnizimet_e_hospitalizimit(uuid), public.konfirmo_marrjen_e_barnave(uuid), public.kerko_furnizim_perseri(uuid)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.barnatorja_radha(), public.barnatorja_vepro(uuid, text, uuid, integer, text), public.barnatorja_stoku(),
  public.barnatorja_ruaj_barnen(uuid, text, text, text, integer, boolean),
  public.barnatorja_ndrysho_sasine(uuid, integer, text), public.barnatorja_levizjet(uuid),
  public.furnizimet_e_hospitalizimit(uuid), public.konfirmo_marrjen_e_barnave(uuid), public.kerko_furnizim_perseri(uuid)
TO authenticated;

COMMIT;
