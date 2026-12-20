-- HospitalFlow One — M10: Moduli i pacientit (i shtruar ne spital)
--
-- Dizajni eshte marre nga moduli i pacientit ne branch-in e Hates
-- (`feature/hospitalflow-one-frontend-cloud`: patients, patient_account_links,
-- encounters, encounter_locations, care_team_assignments dhe
-- createOwnPatientAssistance me Idempotency-Key) dhe eshte pershtatur per
-- Supabase. Nuk krijohet backend i dyte: gjithcka eshte RLS + RPC, si M5.
--
-- Parimet:
--   * Pa te dhena personale: pacienti ka vetem nje kod regjistri sintetik.
--   * Pacienti nuk e identifikon veten. Serveri e gjen nga lidhja aktive e
--     llogarise me hospitalizimin (`lidhjet_e_pacientit`).
--   * Lidhja behet vetem me kod te njeperdorimshem 10-minutesh, te krijuar nga
--     infermierja. Kodi ruhet vetem si hash. Shkarkimi e mbyll lidhjen.
--   * Pacienti nuk lexon tabelat direkt. Sheh vetem projeksionin e kerkesave
--     te veta (Derguar / Pranuar / Ne proces / Perfunduar / Anuluar), pa
--     eskalime, pergjigje te mjekut apo shenime te brendshme.
--   * Aplikacioni nuk zevendeson butonin fizik te thirrjes se infermieres.

BEGIN;

-- ---------------------------------------------------------------
-- 1. Tabelat
-- ---------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.pacientet (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kodi        text NOT NULL UNIQUE,
  krijuar_nga uuid NOT NULL REFERENCES auth.users (id),
  krijuar_me  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pa_kodi_format CHECK (kodi ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$')
);

CREATE TABLE IF NOT EXISTS public.hospitalizimet (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pacienti_id uuid NOT NULL REFERENCES public.pacientet (id),
  dhoma       text NOT NULL,
  shtrati     text,
  statusi     text NOT NULL DEFAULT 'AKTIV',
  hapur_nga   uuid NOT NULL REFERENCES auth.users (id),
  hapur_me    timestamptz NOT NULL DEFAULT now(),
  mbyllur_me  timestamptz,
  CONSTRAINT ho_statusi_valid CHECK (statusi IN ('AKTIV', 'MBYLLUR')),
  CONSTRAINT ho_mbyllja CHECK ((statusi = 'MBYLLUR') = (mbyllur_me IS NOT NULL)),
  CONSTRAINT ho_dhoma_gjatesia CHECK (char_length(btrim(dhoma)) BETWEEN 1 AND 30),
  CONSTRAINT ho_shtrati_gjatesia CHECK (shtrati IS NULL OR char_length(btrim(shtrati)) BETWEEN 1 AND 20)
);

-- Nje hospitalizim aktiv per pacient dhe nje pacient per shtrat.
CREATE UNIQUE INDEX IF NOT EXISTS ho_nje_aktiv_per_pacient
  ON public.hospitalizimet (pacienti_id) WHERE statusi = 'AKTIV';
CREATE UNIQUE INDEX IF NOT EXISTS ho_nje_aktiv_per_shtrat
  ON public.hospitalizimet (lower(dhoma), lower(shtrati))
  WHERE statusi = 'AKTIV' AND shtrati IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.ekipi_i_kujdesit (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hospitalizimi_id uuid NOT NULL REFERENCES public.hospitalizimet (id),
  stafi_id         uuid NOT NULL REFERENCES auth.users (id),
  lloji            text NOT NULL,
  filloi_me        timestamptz NOT NULL DEFAULT now(),
  perfundoi_me     timestamptz,
  CONSTRAINT ek_lloji_valid CHECK (lloji IN ('MJEK', 'INFERMIERE'))
);

CREATE UNIQUE INDEX IF NOT EXISTS ek_nje_aktiv_per_staf
  ON public.ekipi_i_kujdesit (hospitalizimi_id, stafi_id) WHERE perfundoi_me IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ek_nje_mjek_aktiv
  ON public.ekipi_i_kujdesit (hospitalizimi_id) WHERE perfundoi_me IS NULL AND lloji = 'MJEK';

CREATE TABLE IF NOT EXISTS public.lidhjet_e_pacientit (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hospitalizimi_id uuid NOT NULL REFERENCES public.hospitalizimet (id),
  perdoruesi_id    uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  filloi_me        timestamptz NOT NULL DEFAULT now(),
  perfundoi_me     timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS lp_nje_aktive_per_hospitalizim
  ON public.lidhjet_e_pacientit (hospitalizimi_id) WHERE perfundoi_me IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS lp_nje_aktive_per_perdorues
  ON public.lidhjet_e_pacientit (perdoruesi_id) WHERE perfundoi_me IS NULL;

CREATE TABLE IF NOT EXISTS public.kodet_e_lidhjes (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hospitalizimi_id uuid NOT NULL REFERENCES public.hospitalizimet (id),
  kodi_hash        bytea NOT NULL UNIQUE,
  krijuar_nga      uuid NOT NULL REFERENCES auth.users (id),
  krijuar_me       timestamptz NOT NULL DEFAULT now(),
  skadon_me        timestamptz NOT NULL,
  perdorur_me      timestamptz,
  perdorur_nga     uuid REFERENCES auth.users (id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS public.tentativat_e_lidhjes (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  perdoruesi_id uuid NOT NULL,
  ndodhur_me    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tl_perdoruesi_idx ON public.tentativat_e_lidhjes (perdoruesi_id, ndodhur_me);
CREATE INDEX IF NOT EXISTS tl_koha_idx ON public.tentativat_e_lidhjes (ndodhur_me);

-- Kerkesat e pacientit perdorin te njejtin motor (M5).
ALTER TABLE public.service_requests
  ADD COLUMN IF NOT EXISTS hospitalizimi_id uuid REFERENCES public.hospitalizimet (id),
  ADD COLUMN IF NOT EXISTS burimi text NOT NULL DEFAULT 'STAF',
  ADD COLUMN IF NOT EXISTS lloji_pacientit text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sr_burimi_valid') THEN
    ALTER TABLE public.service_requests
      ADD CONSTRAINT sr_burimi_valid CHECK (burimi IN ('STAF', 'PACIENT'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sr_lloji_pacientit_valid') THEN
    ALTER TABLE public.service_requests
      ADD CONSTRAINT sr_lloji_pacientit_valid CHECK (
        (burimi = 'PACIENT') = (lloji_pacientit IS NOT NULL)
        AND (lloji_pacientit IS NULL OR lloji_pacientit IN
          ('ndihme', 'uje', 'levizje', 'higjiene', 'pastrim', 'shqetesim'))
        AND (burimi = 'STAF' OR hospitalizimi_id IS NOT NULL)
      );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS sr_hospitalizimi_idx ON public.service_requests (hospitalizimi_id)
  WHERE hospitalizimi_id IS NOT NULL;

-- ---------------------------------------------------------------
-- 2. Qasja: asgje direkt nga klienti; vetem RPC
-- ---------------------------------------------------------------

ALTER TABLE public.pacientet ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hospitalizimet ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ekipi_i_kujdesit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lidhjet_e_pacientit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kodet_e_lidhjes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tentativat_e_lidhjes ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
  public.pacientet,
  public.hospitalizimet,
  public.ekipi_i_kujdesit,
  public.lidhjet_e_pacientit,
  public.kodet_e_lidhjes,
  public.tentativat_e_lidhjes
FROM PUBLIC, anon, authenticated;

-- Pacienti nuk lexon `service_requests` direkt (do te shihte statuse te
-- brendshme si ESCALATED dhe, permes historikut, shenime te stafit).
DROP POLICY IF EXISTS m5_sr_leximi ON public.service_requests;
CREATE POLICY m5_sr_leximi
ON public.service_requests
FOR SELECT TO authenticated
USING (
  (krijuar_nga = (SELECT auth.uid()) AND (SELECT public.roli_im()) IS DISTINCT FROM 'PATIENT')
  OR (SELECT public.roli_im()) IN ('NURSE', 'HEAD_NURSE', 'ADMIN')
  OR EXISTS (
    SELECT 1 FROM public.task_escalations e
    WHERE e.kerkesa_id = service_requests.id
      AND e.mjeku_id = (SELECT auth.uid())
  )
);

-- Llogarite e pacienteve (edhe anonime) nuk krijojne kerkesa pastrimi.
DROP POLICY IF EXISTS j6_krijimi ON public.kerkesat_pastrimit;
CREATE POLICY j6_krijimi
ON public.kerkesat_pastrimit
FOR INSERT TO authenticated
WITH CHECK (
  pronari_id = (SELECT auth.uid())
  AND (SELECT public.roli_im()) IN ('CLEANER', 'ADMIN')
);

-- ---------------------------------------------------------------
-- 3. Ndihmesit e brendshem
-- ---------------------------------------------------------------

-- Emri i stafit per pacientin: "Emri M." (pa mbiemer te plote).
CREATE OR REPLACE FUNCTION public._m10_emri_i_shkurter(p_user uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT sp.emri || ' ' || left(sp.mbiemri, 1) || '.'
  FROM public.staff_profiles sp WHERE sp.user_id = p_user;
$$;

CREATE OR REPLACE FUNCTION public._m10_emri_i_plote(p_user uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT sp.emri || ' ' || sp.mbiemri FROM public.staff_profiles sp WHERE sp.user_id = p_user;
$$;

CREATE OR REPLACE FUNCTION public._m10_hash(p_kodi text)
RETURNS bytea
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT sha256(convert_to(upper(regexp_replace(coalesce(p_kodi, ''), '[^A-Za-z0-9]', '', 'g')), 'UTF8'));
$$;

-- Hospitalizimi aktiv i pacientit te identifikuar (ose NULL).
CREATE OR REPLACE FUNCTION public._m10_hospitalizimi_im()
RETURNS public.hospitalizimet
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT h.*
  FROM public.lidhjet_e_pacientit l
  JOIN public.hospitalizimet h ON h.id = l.hospitalizimi_id
  WHERE l.perdoruesi_id = auth.uid() AND l.perfundoi_me IS NULL AND h.statusi = 'AKTIV';
$$;

CREATE OR REPLACE FUNCTION public._m10_hospitalizimi_aktiv(p_hospitalizimi uuid)
RETURNS public.hospitalizimet
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.hospitalizimet;
BEGIN
  SELECT * INTO v FROM public.hospitalizimet WHERE id = p_hospitalizimi FOR UPDATE;
  IF NOT FOUND OR v.statusi <> 'AKTIV' THEN
    RAISE EXCEPTION 'Hospitalizimi nuk është aktiv.' USING ERRCODE = 'P0001';
  END IF;
  RETURN v;
END;
$$;

-- ---------------------------------------------------------------
-- 4. RPC per infermieren: pranimi, mjeku, kodi, shkarkimi
-- ---------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.prano_pacientin(p_kodi text, p_dhoma text, p_shtrati text DEFAULT NULL)
RETURNS public.hospitalizimet
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_kodi text := upper(btrim(coalesce(p_kodi, '')));
  v_pacienti uuid;
  v_h public.hospitalizimet;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE']);

  IF v_kodi !~ '^[A-Z0-9][A-Z0-9_-]{0,31}$' THEN
    RAISE EXCEPTION 'Kodi i pacientit: vetëm shkronja, shifra, - ose _ (deri 32). Mos përdor emra.' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.pacientet (kodi, krijuar_nga) VALUES (v_kodi, auth.uid())
  ON CONFLICT (kodi) DO NOTHING;
  SELECT id INTO v_pacienti FROM public.pacientet WHERE kodi = v_kodi;

  BEGIN
    INSERT INTO public.hospitalizimet (pacienti_id, dhoma, shtrati, hapur_nga)
    VALUES (v_pacienti, btrim(p_dhoma), NULLIF(btrim(p_shtrati), ''), auth.uid())
    RETURNING * INTO v_h;
  EXCEPTION
    WHEN unique_violation THEN
      IF EXISTS (SELECT 1 FROM public.hospitalizimet WHERE pacienti_id = v_pacienti AND statusi = 'AKTIV') THEN
        RAISE EXCEPTION 'Ky pacient është tashmë i shtruar.' USING ERRCODE = 'P0001';
      END IF;
      RAISE EXCEPTION 'Ky shtrat është i zënë.' USING ERRCODE = 'P0001';
    WHEN check_violation THEN
      RAISE EXCEPTION 'Kontrollo dhomën (1–30) dhe shtratin (deri 20 shkronja).' USING ERRCODE = 'P0001';
  END;

  INSERT INTO public.ekipi_i_kujdesit (hospitalizimi_id, stafi_id, lloji)
  VALUES (v_h.id, auth.uid(), 'INFERMIERE');

  RETURN v_h;
END;
$$;

CREATE OR REPLACE FUNCTION public.cakto_mjekun(p_hospitalizimi uuid, p_mjeku uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE']);
  PERFORM public._m10_hospitalizimi_aktiv(p_hospitalizimi);

  IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = p_mjeku AND role::text = 'DOCTOR') THEN
    RAISE EXCEPTION 'Përdoruesi i zgjedhur nuk është mjek.' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.ekipi_i_kujdesit
    WHERE hospitalizimi_id = p_hospitalizimi AND stafi_id = p_mjeku AND perfundoi_me IS NULL
  ) THEN
    RETURN;
  END IF;

  UPDATE public.ekipi_i_kujdesit SET perfundoi_me = now()
  WHERE hospitalizimi_id = p_hospitalizimi AND lloji = 'MJEK' AND perfundoi_me IS NULL;

  INSERT INTO public.ekipi_i_kujdesit (hospitalizimi_id, stafi_id, lloji)
  VALUES (p_hospitalizimi, p_mjeku, 'MJEK');
END;
$$;

CREATE OR REPLACE FUNCTION public.krijo_kodin_e_lidhjes(p_hospitalizimi uuid)
RETURNS TABLE (kodi text, skadon_me timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  -- 32 simbole pa 0/O dhe 1/I; 256 % 32 = 0, pra pa anim.
  c_alfabeti constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea;
  v_kodi text := '';
  v_skadon timestamptz := now() + interval '10 minutes';
  i int;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE']);
  PERFORM public._m10_hospitalizimi_aktiv(p_hospitalizimi);

  -- Kodet e meparshme te papërdorura skadojne menjehere.
  UPDATE public.kodet_e_lidhjes k SET skadon_me = now()
  WHERE k.hospitalizimi_id = p_hospitalizimi AND k.perdorur_me IS NULL AND k.skadon_me > now();

  -- 8 simbole nga bajtet plotesisht te rastesishme te nje UUID v4.
  v_bytes := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
  FOREACH i IN ARRAY ARRAY[0, 1, 2, 3, 4, 5, 9, 10] LOOP
    v_kodi := v_kodi || substr(c_alfabeti, (get_byte(v_bytes, i) % 32) + 1, 1);
  END LOOP;

  INSERT INTO public.kodet_e_lidhjes (hospitalizimi_id, kodi_hash, krijuar_nga, skadon_me)
  VALUES (p_hospitalizimi, public._m10_hash(v_kodi), auth.uid(), v_skadon);

  RETURN QUERY SELECT substr(v_kodi, 1, 4) || '-' || substr(v_kodi, 5, 4), v_skadon;
END;
$$;

CREATE OR REPLACE FUNCTION public.shkarko_pacientin(p_hospitalizimi uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_kerkesa record;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE']);
  PERFORM public._m10_hospitalizimi_aktiv(p_hospitalizimi);

  UPDATE public.hospitalizimet SET statusi = 'MBYLLUR', mbyllur_me = now() WHERE id = p_hospitalizimi;
  UPDATE public.lidhjet_e_pacientit SET perfundoi_me = now()
  WHERE hospitalizimi_id = p_hospitalizimi AND perfundoi_me IS NULL;
  UPDATE public.ekipi_i_kujdesit SET perfundoi_me = now()
  WHERE hospitalizimi_id = p_hospitalizimi AND perfundoi_me IS NULL;
  UPDATE public.kodet_e_lidhjes SET skadon_me = now()
  WHERE hospitalizimi_id = p_hospitalizimi AND perdorur_me IS NULL AND skadon_me > now();

  -- Kerkesat e pacientit qe askush s'i ka pranuar mbyllen me gjurme.
  FOR v_kerkesa IN
    SELECT id FROM public.service_requests
    WHERE hospitalizimi_id = p_hospitalizimi AND burimi = 'PACIENT' AND statusi = 'PENDING'
    FOR UPDATE
  LOOP
    UPDATE public.service_requests SET statusi = 'CANCELLED', perditesuar_me = now() WHERE id = v_kerkesa.id;
    PERFORM public._m5_historia(v_kerkesa.id, 'PENDING', 'CANCELLED', 'Anuluar: pacienti u shkarkua');
  END LOOP;
END;
$$;

-- Pacientet per stafin: infermieret shohin te gjithe te shtruarit (si M5, D-3),
-- mjeku vetem ata ku eshte ne ekipin e kujdesit. Pa te dhena klinike.
-- M34 i shton kolona pacientet_e_shtruar(); DROP e mban kete migrim te riekzekutueshem pas M34.
DROP FUNCTION IF EXISTS public.pacientet_e_shtruar();
CREATE OR REPLACE FUNCTION public.pacientet_e_shtruar()
RETURNS TABLE (
  hospitalizimi_id uuid,
  kodi text,
  dhoma text,
  shtrati text,
  hapur_me timestamptz,
  mjeku_id uuid,
  mjeku text,
  infermierja text,
  ne_ekip boolean,
  pajisja_e_lidhur boolean,
  kerkesa_te_hapura integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_roli text;
BEGIN
  v_roli := public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR']);

  RETURN QUERY
  SELECT
    h.id,
    p.kodi,
    h.dhoma,
    h.shtrati,
    h.hapur_me,
    m.stafi_id,
    public._m10_emri_i_plote(m.stafi_id),
    public._m10_emri_i_plote(n.stafi_id),
    EXISTS (
      SELECT 1 FROM public.ekipi_i_kujdesit e
      WHERE e.hospitalizimi_id = h.id AND e.stafi_id = auth.uid() AND e.perfundoi_me IS NULL
    ),
    EXISTS (
      SELECT 1 FROM public.lidhjet_e_pacientit l
      WHERE l.hospitalizimi_id = h.id AND l.perfundoi_me IS NULL
    ),
    (SELECT count(*)::int FROM public.service_requests r
     WHERE r.hospitalizimi_id = h.id AND r.statusi NOT IN ('COMPLETED', 'CANCELLED'))
  FROM public.hospitalizimet h
  JOIN public.pacientet p ON p.id = h.pacienti_id
  LEFT JOIN public.ekipi_i_kujdesit m
    ON m.hospitalizimi_id = h.id AND m.lloji = 'MJEK' AND m.perfundoi_me IS NULL
  LEFT JOIN LATERAL (
    SELECT e.stafi_id FROM public.ekipi_i_kujdesit e
    WHERE e.hospitalizimi_id = h.id AND e.lloji = 'INFERMIERE' AND e.perfundoi_me IS NULL
    ORDER BY e.filloi_me DESC LIMIT 1
  ) n ON true
  WHERE h.statusi = 'AKTIV'
    AND (v_roli <> 'DOCTOR' OR m.stafi_id = auth.uid())
  ORDER BY h.dhoma, h.shtrati NULLS FIRST;
END;
$$;

-- ---------------------------------------------------------------
-- 5. RPC per pacientin
-- ---------------------------------------------------------------

-- Kthen {ok, arsyeja?, dhoma?, shtrati?}. Nuk hedh gabim per kod te gabuar,
-- qe tentativa te mbetet e regjistruar (kufiri: 5 ne 15 min per perdorues).
CREATE OR REPLACE FUNCTION public.lidhu_me_kodin(p_kodi text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_k public.kodet_e_lidhjes;
  v_h public.hospitalizimet;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['PATIENT']);

  IF (SELECT count(*) FROM public.tentativat_e_lidhjes
      WHERE perdoruesi_id = auth.uid() AND ndodhur_me > now() - interval '15 minutes') >= 5
     OR (SELECT count(*) FROM public.tentativat_e_lidhjes
         WHERE ndodhur_me > now() - interval '1 minute') >= 100 THEN
    RETURN jsonb_build_object('ok', false, 'arsyeja', 'shume_tentativa');
  END IF;

  SELECT k.* INTO v_k FROM public.kodet_e_lidhjes k
  JOIN public.hospitalizimet h ON h.id = k.hospitalizimi_id AND h.statusi = 'AKTIV'
  WHERE k.kodi_hash = public._m10_hash(p_kodi)
    AND k.perdorur_me IS NULL AND k.skadon_me > now()
  FOR UPDATE OF k;

  IF NOT FOUND THEN
    INSERT INTO public.tentativat_e_lidhjes (perdoruesi_id) VALUES (auth.uid());
    RETURN jsonb_build_object('ok', false, 'arsyeja', 'kodi_i_pavlefshem');
  END IF;

  UPDATE public.kodet_e_lidhjes SET perdorur_me = now(), perdorur_nga = auth.uid() WHERE id = v_k.id;

  -- Nje pajisje per shtrat: lidhja e meparshme (e kesaj llogarie ose e ketij
  -- hospitalizimi) mbyllet.
  UPDATE public.lidhjet_e_pacientit SET perfundoi_me = now()
  WHERE perfundoi_me IS NULL AND (perdoruesi_id = auth.uid() OR hospitalizimi_id = v_k.hospitalizimi_id);

  INSERT INTO public.lidhjet_e_pacientit (hospitalizimi_id, perdoruesi_id)
  VALUES (v_k.hospitalizimi_id, auth.uid());

  DELETE FROM public.tentativat_e_lidhjes WHERE perdoruesi_id = auth.uid();

  SELECT * INTO v_h FROM public.hospitalizimet WHERE id = v_k.hospitalizimi_id;
  RETURN jsonb_build_object('ok', true, 'dhoma', v_h.dhoma, 'shtrati', v_h.shtrati);
END;
$$;

CREATE OR REPLACE FUNCTION public.pacienti_im()
RETURNS TABLE (dhoma text, shtrati text, hapur_me timestamptz, infermierja text, mjeku text)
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

  RETURN QUERY SELECT
    v_h.dhoma,
    v_h.shtrati,
    v_h.hapur_me,
    (SELECT public._m10_emri_i_shkurter(e.stafi_id) FROM public.ekipi_i_kujdesit e
     WHERE e.hospitalizimi_id = v_h.id AND e.lloji = 'INFERMIERE' AND e.perfundoi_me IS NULL
     ORDER BY e.filloi_me DESC LIMIT 1),
    (SELECT public._m10_emri_i_shkurter(e.stafi_id) FROM public.ekipi_i_kujdesit e
     WHERE e.hospitalizimi_id = v_h.id AND e.lloji = 'MJEK' AND e.perfundoi_me IS NULL);
END;
$$;

-- Kthen {id, ekzistonte}. `ekzistonte` = true kur e njejta kerkese ishte
-- derguar me pare (i njejti celes, ose e njejta kerkese ende e hapur).
CREATE OR REPLACE FUNCTION public.pacienti_kerkon(
  p_lloji text,
  p_shenim text DEFAULT NULL,
  p_idempotence uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_h public.hospitalizimet;
  v_kategoria text;
  v_titulli text;
  v_shenim text := NULLIF(btrim(coalesce(p_shenim, '')), '');
  v_id uuid;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['PATIENT']);

  v_h := public._m10_hospitalizimi_im();
  IF v_h.id IS NULL THEN
    RAISE EXCEPTION 'Nuk je i lidhur me një shtrat. Kërko kodin nga infermierja.' USING ERRCODE = '42501';
  END IF;

  SELECT x.kategoria, x.titulli INTO v_kategoria, v_titulli
  FROM (VALUES
    ('ndihme', 'asistence', 'Pacienti kërkon infermieren'),
    ('uje', 'sherbime', 'Pacienti kërkon ujë'),
    ('levizje', 'levizje', 'Pacienti kërkon ndihmë për lëvizje'),
    ('higjiene', 'kujdes_personal', 'Pacienti kërkon ndihmë për higjienë'),
    ('pastrim', 'sherbime', 'Pacienti kërkon pastrimin e dhomës'),
    ('shqetesim', 'shqetesim', 'Pacienti raporton një shqetësim')
  ) AS x (lloji, kategoria, titulli)
  WHERE x.lloji = p_lloji;

  IF v_kategoria IS NULL THEN
    RAISE EXCEPTION 'Lloj kërkese i panjohur.' USING ERRCODE = 'P0001';
  END IF;

  IF v_shenim IS NOT NULL AND char_length(v_shenim) > 300 THEN
    RAISE EXCEPTION 'Shënimi mund të ketë deri në 300 shkronja.' USING ERRCODE = 'P0001';
  END IF;

  -- Idempotence: i njejti celes pas nje deshtimi rrjeti.
  IF p_idempotence IS NOT NULL THEN
    SELECT id INTO v_id FROM public.service_requests
    WHERE celesi_idempotence = p_idempotence AND krijuar_nga = auth.uid();
    IF FOUND THEN
      RETURN jsonb_build_object('id', v_id, 'ekzistonte', true);
    END IF;
  END IF;

  -- E njejta kerkese ende ne pritje: nuk dyfishohet (shtypje e perseritur).
  SELECT id INTO v_id FROM public.service_requests
  WHERE hospitalizimi_id = v_h.id AND burimi = 'PACIENT'
    AND lloji_pacientit = p_lloji AND statusi = 'PENDING'
  LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('id', v_id, 'ekzistonte', true);
  END IF;

  IF (SELECT count(*) FROM public.service_requests
      WHERE hospitalizimi_id = v_h.id AND burimi = 'PACIENT'
        AND statusi NOT IN ('COMPLETED', 'CANCELLED')) >= 5 THEN
    RAISE EXCEPTION 'Ke 5 kërkesa të hapura. Prit derisa stafi t''i trajtojë.' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.service_requests (
    kategoria, dhoma, shtrati, pershkrimi, prioriteti, krijuar_nga,
    celesi_idempotence, hospitalizimi_id, burimi, lloji_pacientit
  )
  VALUES (
    v_kategoria, v_h.dhoma, v_h.shtrati,
    v_titulli || coalesce(': ' || v_shenim, '.'),
    'normal', auth.uid(), p_idempotence, v_h.id, 'PACIENT', p_lloji
  )
  RETURNING id INTO v_id;

  PERFORM public._m5_historia(v_id, NULL, 'PENDING', 'Kërkesa u dërgua nga pacienti');
  RETURN jsonb_build_object('id', v_id, 'ekzistonte', false);
END;
$$;

-- Projeksioni i pacientit: pa eskalime, pa pergjigje te mjekut, pa shenime.
-- M29 i shton kolonat e pergjigjes; DROP e mban kete migrim te riekzekutueshem pas M29.
DROP FUNCTION IF EXISTS public.kerkesat_e_mia_si_pacient();
CREATE OR REPLACE FUNCTION public.kerkesat_e_mia_si_pacient()
RETURNS TABLE (
  id uuid,
  lloji text,
  shenimi text,
  statusi text,
  krijuar_me timestamptz,
  perditesuar_me timestamptz,
  infermierja text
)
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
  SELECT
    r.id,
    r.lloji_pacientit,
    CASE WHEN position(': ' IN r.pershkrimi) > 0
      THEN substring(r.pershkrimi FROM position(': ' IN r.pershkrimi) + 2) END,
    CASE r.statusi
      WHEN 'PENDING' THEN 'DERGUAR'
      WHEN 'ACCEPTED' THEN 'PRANUAR'
      WHEN 'COMPLETED' THEN 'PERFUNDUAR'
      WHEN 'CANCELLED' THEN 'ANULUAR'
      ELSE 'NE_PROCES'
    END,
    r.krijuar_me,
    r.perditesuar_me,
    CASE WHEN r.infermieri_id IS NULL THEN NULL ELSE public._m10_emri_i_shkurter(r.infermieri_id) END
  FROM public.service_requests r
  WHERE r.hospitalizimi_id = v_h.id AND r.krijuar_nga = auth.uid() AND r.burimi = 'PACIENT'
  ORDER BY r.krijuar_me DESC
  LIMIT 50;
END;
$$;

CREATE OR REPLACE FUNCTION public.pacienti_anulon(p_kerkesa uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_r public.service_requests;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['PATIENT']);

  SELECT * INTO v_r FROM public.service_requests
  WHERE id = p_kerkesa AND krijuar_nga = auth.uid() AND burimi = 'PACIENT'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Kjo kërkesë nuk është e jotja.' USING ERRCODE = '42501';
  END IF;
  IF v_r.statusi = 'CANCELLED' THEN
    RETURN;
  END IF;
  IF v_r.statusi <> 'PENDING' THEN
    RAISE EXCEPTION 'Stafi e ka pranuar tashmë këtë kërkesë.' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.service_requests SET statusi = 'CANCELLED', perditesuar_me = now() WHERE id = p_kerkesa;
  PERFORM public._m5_historia(p_kerkesa, 'PENDING', 'CANCELLED', 'Anuluar nga pacienti');
END;
$$;

-- ---------------------------------------------------------------
-- 6. Te drejtat e funksioneve
-- ---------------------------------------------------------------

REVOKE ALL ON FUNCTION
  public._m10_emri_i_shkurter(uuid),
  public._m10_emri_i_plote(uuid),
  public._m10_hash(text),
  public._m10_hospitalizimi_im(),
  public._m10_hospitalizimi_aktiv(uuid),
  public.prano_pacientin(text, text, text),
  public.cakto_mjekun(uuid, uuid),
  public.krijo_kodin_e_lidhjes(uuid),
  public.shkarko_pacientin(uuid),
  public.pacientet_e_shtruar(),
  public.lidhu_me_kodin(text),
  public.pacienti_im(),
  public.pacienti_kerkon(text, text, uuid),
  public.kerkesat_e_mia_si_pacient(),
  public.pacienti_anulon(uuid)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.prano_pacientin(text, text, text),
  public.cakto_mjekun(uuid, uuid),
  public.krijo_kodin_e_lidhjes(uuid),
  public.shkarko_pacientin(uuid),
  public.pacientet_e_shtruar(),
  public.lidhu_me_kodin(text),
  public.pacienti_im(),
  public.pacienti_kerkon(text, text, uuid),
  public.kerkesat_e_mia_si_pacient(),
  public.pacienti_anulon(uuid)
TO authenticated;

COMMIT;
