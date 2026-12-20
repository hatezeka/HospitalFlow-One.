-- HospitalFlow One — M34: kerkesat shkojne te personi ose te fusha, "Kërko mjekun", historiku me pagesa
--
--   1. Fusha (specialiteti) e pacientit caktohet nga stafi. Nuk nxirret kurre nga teksti i diagnozes:
--      aplikacioni nuk interpreton diagnoza. Pa fushe te caktuar perdoret specialiteti i mjekut pergjegjes.
--   2. Kerkesa e pacientit drejtohet, sipas ketij rendi, te:
--        PERSONI    infermierja e caktuar e pacientit (kur eshte ne sherbim);
--        FUSHA      infermieret me te njejtin specialitet;
--        TE_GJITHE  te gjitha infermieret (si deri tani).
--      Ndihma urgjente (V-4) shkon gjithmone te te gjitha. Drejtimi eshte per radhen dhe njoftimin:
--      kerkesa e pa marre u del te gjithave pas 15 minutash, qe te mos mbetet e padukshme.
--   3. Pacienti kerkon mjekun: mjekun e vet, mjeket e fushes, ose nje mjek tjeter (emri, profesioni,
--      reparti). Kerkesa shkon te mjeku i zgjedhur ose te mjeket e fushes; i pari qe e merr e mban.
--      Kerkesa nuk i jep mjekut qasje ne kartele: per kete mbetet konsultimi (M27).
--   4. "Ku eshte" mjeku = reparti i tij dhe disponueshmeria qe vendos vete. Nuk eshte vendndodhje live.
--   5. Recepsioni: historiku i vizitave mban edhe pagesat e seciles vizite.
--
-- Asnje tabele e meparshme nuk humb te dhena. Migrimi eshte idempotent.

BEGIN;

-- ---------------------------------------------------------------
-- 1. Specialitetet dhe fusha e pacientit
-- ---------------------------------------------------------------

ALTER TABLE public.staff_profiles DROP CONSTRAINT IF EXISTS sp_specialiteti_valid;
ALTER TABLE public.staff_profiles ADD CONSTRAINT sp_specialiteti_valid CHECK (specialiteti IS NULL OR specialiteti IN (
  'kirurgji', 'dermatologji', 'kardiologji', 'neurologji', 'pediatri',
  'ortopedi', 'interne', 'gjinekologji', 'orl', 'gastroenterologji', 'oftalmologji'
));

ALTER TABLE public.hospitalizimet ADD COLUMN IF NOT EXISTS fusha text;
ALTER TABLE public.hospitalizimet DROP CONSTRAINT IF EXISTS ho_fusha_valid;
ALTER TABLE public.hospitalizimet ADD CONSTRAINT ho_fusha_valid CHECK (fusha IS NULL OR fusha IN (
  'kirurgji', 'dermatologji', 'kardiologji', 'neurologji', 'pediatri',
  'ortopedi', 'interne', 'gjinekologji', 'orl', 'gastroenterologji', 'oftalmologji'
));

-- Fusha e vlefshme: ajo qe caktoi stafi, perndryshe specialiteti i mjekut pergjegjes.
CREATE OR REPLACE FUNCTION public._m34_fusha(p_hospitalizimi uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(h.fusha, (
    SELECT sp.specialiteti FROM public.ekipi_i_kujdesit e
    JOIN public.staff_profiles sp ON sp.user_id = e.stafi_id
    WHERE e.hospitalizimi_id = h.id AND e.lloji = 'MJEK' AND e.perfundoi_me IS NULL
    LIMIT 1))
  FROM public.hospitalizimet h WHERE h.id = p_hospitalizimi;
$$;

-- Ne sherbim: llogaria dhe licenca vlejne dhe personi nuk e ka vendosur veten "Jashte sherbimit".
CREATE OR REPLACE FUNCTION public._m34_ne_sherbim(p_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public._m22_licenca_vlen(p_user)
     AND NOT EXISTS (SELECT 1 FROM public.disponueshmeria d WHERE d.user_id = p_user AND d.statusi = 'JASHTE_SHERBIMIT');
$$;

CREATE OR REPLACE FUNCTION public._m34_profesionistet(p_rolet text[], p_fusha text)
RETURNS uuid[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(array_agg(r.user_id), ARRAY[]::uuid[])
  FROM public.user_roles r JOIN public.staff_profiles sp ON sp.user_id = r.user_id
  WHERE r.role::text = ANY (p_rolet) AND sp.specialiteti = p_fusha AND public._m34_ne_sherbim(r.user_id);
$$;

CREATE OR REPLACE FUNCTION public.cakto_fushen_e_pacientit(p_hospitalizimi uuid, p_fusha text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE']);
  PERFORM public._m10_hospitalizimi_aktiv(p_hospitalizimi);
  UPDATE public.hospitalizimet SET fusha = p_fusha WHERE id = p_hospitalizimi;
EXCEPTION WHEN check_violation THEN
  RAISE EXCEPTION 'Fushë e panjohur.' USING ERRCODE = '22023';
END;
$$;

-- Specialiteti i stafit: i mjekut vetem nga administratori, i infermieres edhe nga kryeinfermierja.
CREATE OR REPLACE FUNCTION public.cakto_specialitetin(p_perdoruesi uuid, p_specialiteti text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_une text := public._m5_kerko_rolin(ARRAY['HEAD_NURSE', 'ADMIN']);
  v_roli text;
BEGIN
  SELECT role::text INTO v_roli FROM public.user_roles WHERE user_id = p_perdoruesi;
  IF v_roli IS NULL OR v_roli NOT IN ('DOCTOR', 'NURSE', 'HEAD_NURSE') THEN
    RAISE EXCEPTION 'Specialiteti caktohet vetëm për mjekët dhe infermieret.' USING ERRCODE = 'P0001';
  END IF;
  IF v_roli = 'DOCTOR' AND v_une <> 'ADMIN' THEN
    RAISE EXCEPTION 'Specialitetin e mjekut e cakton vetëm administratori.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.staff_profiles SET specialiteti = p_specialiteti WHERE user_id = p_perdoruesi;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ky person nuk ka ende profil (emër dhe mbiemër).' USING ERRCODE = 'P0002';
  END IF;
EXCEPTION WHEN check_violation THEN
  RAISE EXCEPTION 'Specialitet i panjohur.' USING ERRCODE = '22023';
END;
$$;

CREATE OR REPLACE FUNCTION public._m34_audit_specialiteti()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.specialiteti IS DISTINCT FROM OLD.specialiteti THEN
    PERFORM public._m23_shkruaj('SPECIALITETI_NDRYSHUAR', NEW.user_id,
      jsonb_build_object('nga', OLD.specialiteti, 'ne', NEW.specialiteti));
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS m34_audit_specialiteti ON public.staff_profiles;
CREATE TRIGGER m34_audit_specialiteti
AFTER UPDATE OF specialiteti ON public.staff_profiles
FOR EACH ROW EXECUTE FUNCTION public._m34_audit_specialiteti();

DROP FUNCTION IF EXISTS public.stafi_me_repartet();
CREATE FUNCTION public.stafi_me_repartet()
RETURNS TABLE (user_id uuid, emri text, mbiemri text, roli text, reparti_id uuid, reparti text, disponueshmeria text, specialiteti text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['HEAD_NURSE', 'ADMIN']);
  RETURN QUERY
  SELECT r.user_id, p.emri, p.mbiemri, r.role::text, p.reparti_id, l.emri, d.statusi, p.specialiteti
  FROM public.user_roles r
  LEFT JOIN public.staff_profiles p ON p.user_id = r.user_id
  LEFT JOIN public.lokacionet l ON l.id = p.reparti_id
  LEFT JOIN public.disponueshmeria d ON d.user_id = r.user_id
  WHERE r.role::text IN ('NURSE', 'HEAD_NURSE', 'DOCTOR', 'CLEANER')
  ORDER BY r.role::text, p.mbiemri NULLS LAST, p.emri;
END;
$$;

DROP FUNCTION IF EXISTS public.pacientet_e_shtruar();
CREATE FUNCTION public.pacientet_e_shtruar()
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
  kerkesa_te_hapura integer,
  fusha text,
  fusha_e_caktuar boolean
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
    h.id, p.kodi, h.dhoma, h.shtrati, h.hapur_me, m.stafi_id,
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
     WHERE r.hospitalizimi_id = h.id AND r.statusi NOT IN ('COMPLETED', 'CANCELLED')),
    public._m34_fusha(h.id),
    h.fusha IS NOT NULL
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
-- 2. Drejtimi i kerkeses se pacientit te infermierja
-- ---------------------------------------------------------------

ALTER TABLE public.service_requests
  ADD COLUMN IF NOT EXISTS drejtuar_per text,
  ADD COLUMN IF NOT EXISTS drejtuar_te uuid REFERENCES auth.users (id),
  ADD COLUMN IF NOT EXISTS drejtuar_fusha text;

ALTER TABLE public.service_requests DROP CONSTRAINT IF EXISTS sr_drejtimi;
ALTER TABLE public.service_requests ADD CONSTRAINT sr_drejtimi CHECK (
  CASE drejtuar_per
    WHEN 'PERSONI' THEN drejtuar_te IS NOT NULL AND drejtuar_fusha IS NULL
    WHEN 'FUSHA' THEN drejtuar_te IS NULL AND drejtuar_fusha IS NOT NULL
    WHEN 'TE_GJITHE' THEN drejtuar_te IS NULL AND drejtuar_fusha IS NULL
    ELSE drejtuar_per IS NULL AND drejtuar_te IS NULL AND drejtuar_fusha IS NULL
  END
);

CREATE OR REPLACE FUNCTION public._m34_drejto_kerkesen()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_fusha text;
BEGIN
  NEW.drejtuar_per := 'TE_GJITHE';
  NEW.drejtuar_te := NULL;
  NEW.drejtuar_fusha := NULL;
  IF NEW.lloji_pacientit = 'urgjent' THEN
    RETURN NEW;
  END IF;

  SELECT e.stafi_id INTO NEW.drejtuar_te
  FROM public.ekipi_i_kujdesit e
  JOIN public.user_roles r ON r.user_id = e.stafi_id AND r.role::text IN ('NURSE', 'HEAD_NURSE')
  WHERE e.hospitalizimi_id = NEW.hospitalizimi_id AND e.lloji = 'INFERMIERE' AND e.perfundoi_me IS NULL
    AND public._m34_ne_sherbim(e.stafi_id)
  ORDER BY e.filloi_me DESC LIMIT 1;
  IF NEW.drejtuar_te IS NOT NULL THEN
    NEW.drejtuar_per := 'PERSONI';
    RETURN NEW;
  END IF;

  v_fusha := public._m34_fusha(NEW.hospitalizimi_id);
  IF v_fusha IS NOT NULL AND cardinality(public._m34_profesionistet(ARRAY['NURSE', 'HEAD_NURSE'], v_fusha)) > 0 THEN
    NEW.drejtuar_per := 'FUSHA';
    NEW.drejtuar_fusha := v_fusha;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS m34_drejto_kerkesen ON public.service_requests;
CREATE TRIGGER m34_drejto_kerkesen
BEFORE INSERT ON public.service_requests
FOR EACH ROW WHEN (NEW.burimi = 'PACIENT')
EXECUTE FUNCTION public._m34_drejto_kerkesen();

-- Njoftimi shkon aty ku shkon kerkesa. Teksti mbetet i pergjithshem (lock screen).
CREATE OR REPLACE FUNCTION public._m15_push_kerkesa_e_re()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.lloji_pacientit = 'urgjent' THEN
    PERFORM public._m15_njofto(public._m15_perdoruesit_me_rol(ARRAY['NURSE', 'HEAD_NURSE']),
      'Ndihmë urgjente', 'Një pacient kërkon ndihmë tani. Hap aplikacionin.',
      jsonb_build_object('lloji', 'kerkese', 'id', NEW.id), true);
  ELSIF NEW.burimi = 'PACIENT' THEN
    PERFORM public._m15_njofto(
      CASE NEW.drejtuar_per
        WHEN 'PERSONI' THEN public._m15_infermieret(NEW.hospitalizimi_id)
        WHEN 'FUSHA' THEN public._m34_profesionistet(ARRAY['NURSE', 'HEAD_NURSE'], NEW.drejtuar_fusha)
        ELSE public._m15_perdoruesit_me_rol(ARRAY['NURSE', 'HEAD_NURSE'])
      END,
      'Kërkesë e re', 'Një pacient ka dërguar një kërkesë.',
      jsonb_build_object('lloji', 'kerkese', 'id', NEW.id));
  END IF;
  RETURN NEW;
END;
$$;

-- Pacienti sheh te kush shkoi kerkesa (emri i shkurter i infermieres ose fusha).
DROP FUNCTION IF EXISTS public.kerkesat_e_mia_si_pacient();
CREATE FUNCTION public.kerkesat_e_mia_si_pacient()
RETURNS TABLE (
  id uuid,
  lloji text,
  shenimi text,
  statusi text,
  krijuar_me timestamptz,
  perditesuar_me timestamptz,
  infermierja text,
  pergjigjja text,
  pergjigjur_me timestamptz,
  drejtuar_per text,
  drejtuar_emri text,
  drejtuar_fusha text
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
    CASE WHEN r.infermieri_id IS NULL THEN NULL ELSE public._m10_emri_i_shkurter(r.infermieri_id) END,
    r.pergjigjja_per_pacientin,
    r.pergjigjur_pacientit_me,
    r.drejtuar_per,
    CASE WHEN r.drejtuar_te IS NULL THEN NULL ELSE public._m10_emri_i_shkurter(r.drejtuar_te) END,
    r.drejtuar_fusha
  FROM public.service_requests r
  WHERE r.hospitalizimi_id = v_h.id AND r.krijuar_nga = auth.uid() AND r.burimi = 'PACIENT'
  ORDER BY r.krijuar_me DESC
  LIMIT 50;
END;
$$;

-- M25 + drejtimi: `per_mua` dhe `per_kolege`. Kryeinfermierja i sheh te gjitha ne radhen kryesore.
DROP FUNCTION IF EXISTS public.radha_ime();

CREATE FUNCTION public.radha_ime()
RETURNS TABLE (
  lloji text,
  id uuid,
  kategoria text,
  renditja integer,
  me_vonese boolean,
  hospitalizimi_id uuid,
  dhoma text,
  shtrati text,
  etiketa text,
  tipi text,
  pershkrimi text,
  prioriteti text,
  statusi text,
  afati timestamptz,
  krijuar_me timestamptz,
  nga_mjeku boolean,
  gjendja text,
  urgjent boolean,
  prioritet_i_larte boolean,
  per_mua boolean,
  per_kolege boolean,
  drejtuar_per text,
  drejtuar_emri text,
  drejtuar_fusha text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_une uuid := auth.uid();
  v_roli text;
  v_fusha text;
BEGIN
  v_roli := public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE']);
  SELECT sp.specialiteti INTO v_fusha FROM public.staff_profiles sp WHERE sp.user_id = v_une;
  RETURN QUERY
  WITH kerkesat AS (
    SELECT
      'KERKESE'::text AS lloji, s.id,
      CASE
        WHEN s.statusi = 'COMPLETED' THEN 'PERFUNDUAR'
        WHEN s.statusi = 'DOCTOR_RESPONDED' THEN 'PRET_KONFIRMIM'
        WHEN s.statusi = 'ESCALATED' THEN 'TE_MJEKU'
        WHEN s.statusi IN ('ACCEPTED', 'IN_PROGRESS', 'FOLLOW_UP') THEN 'NE_PROGRES'
        ELSE 'NE_PRITJE'
      END AS gjendja,
      coalesce(s.lloji_pacientit = 'urgjent', false) AS urgjent,
      s.prioriteti = 'larte' AS prioritet_i_larte,
      false AS me_vonese,
      s.hospitalizimi_id, s.dhoma, s.shtrati,
      coalesce(p.kodi, s.pacienti_etiketa) AS etiketa,
      s.kategoria AS tipi, s.pershkrimi, s.prioriteti, s.statusi,
      NULL::timestamptz AS afati,
      CASE WHEN s.statusi = 'COMPLETED' THEN s.perditesuar_me ELSE s.krijuar_me END AS koha,
      false AS nga_mjeku,
      dr.per_mua,
      -- E drejtuar te dikush tjeter: rri te "Per koleget" derisa dikush ta marre, por jo me shume se
      -- 15 minuta dhe jo kur personi eshte jashte sherbimit. Asnje kerkese nuk mbetet e padukshme.
      (s.statusi = 'PENDING' AND v_roli = 'NURSE' AND s.prioriteti <> 'larte'
        AND coalesce(s.drejtuar_per IN ('PERSONI', 'FUSHA'), false) AND NOT dr.per_mua
        AND s.krijuar_me > now() - interval '15 minutes'
        AND (s.drejtuar_te IS NULL OR public._m34_ne_sherbim(s.drejtuar_te))) AS per_kolege,
      s.drejtuar_per,
      CASE WHEN s.drejtuar_per = 'PERSONI' THEN public._m10_emri_i_plote(s.drejtuar_te) END AS drejtuar_emri,
      s.drejtuar_fusha
    FROM public.service_requests s
    LEFT JOIN public.hospitalizimet h ON h.id = s.hospitalizimi_id
    LEFT JOIN public.pacientet p ON p.id = h.pacienti_id
    CROSS JOIN LATERAL (
      SELECT (
        coalesce(s.drejtuar_te = v_une, false)
        OR coalesce(s.drejtuar_per = 'FUSHA' AND s.drejtuar_fusha = v_fusha, false)
        OR (coalesce(s.drejtuar_per = 'PERSONI', false) AND EXISTS (
          SELECT 1 FROM public.ekipi_i_kujdesit e
          WHERE e.hospitalizimi_id = s.hospitalizimi_id AND e.stafi_id = v_une AND e.perfundoi_me IS NULL))
      ) AS per_mua
    ) dr
    WHERE s.statusi = 'PENDING'
       OR (s.infermieri_id = v_une AND s.statusi NOT IN ('COMPLETED', 'CANCELLED'))
       OR (s.infermieri_id = v_une AND s.statusi = 'COMPLETED' AND s.perditesuar_me > now() - interval '12 hours')
  ),
  detyrat AS (
    SELECT
      'DETYRE'::text AS lloji, d.id,
      CASE
        WHEN d.statusi IN ('KRYER', 'NUK_U_KRYE') THEN 'PERFUNDUAR'
        WHEN d.statusi = 'PRANUAR' THEN 'NE_PROGRES'
        ELSE 'NE_PRITJE'
      END AS gjendja,
      false AS urgjent,
      d.prioriteti = 'larte' AS prioritet_i_larte,
      (d.statusi IN ('KRIJUAR', 'PRANUAR') AND d.afati < now()) AS me_vonese,
      d.hospitalizimi_id, h.dhoma, h.shtrati, p.kodi AS etiketa,
      d.lloji AS tipi, d.pershkrimi, d.prioriteti, d.statusi, d.afati,
      CASE WHEN d.statusi IN ('KRYER', 'NUK_U_KRYE') THEN d.mbyllur_me ELSE d.krijuar_me END AS koha,
      EXISTS (
        SELECT 1 FROM public.user_roles r WHERE r.user_id = d.krijuar_nga AND r.role::text = 'DOCTOR'
      ) AS nga_mjeku,
      false AS per_mua, false AS per_kolege, NULL::text AS drejtuar_per, NULL::text AS drejtuar_emri, NULL::text AS drejtuar_fusha
    FROM public.detyrat_e_kujdesit d
    JOIN public.hospitalizimet h ON h.id = d.hospitalizimi_id AND h.statusi = 'AKTIV'
    JOIN public.pacientet p ON p.id = h.pacienti_id
    WHERE (d.statusi = 'KRIJUAR' AND (d.caktuar_te IS NULL OR d.caktuar_te = v_une))
       OR (d.statusi = 'PRANUAR' AND d.pranuar_nga = v_une)
       OR (d.statusi IN ('KRYER', 'NUK_U_KRYE') AND d.mbyllur_nga = v_une AND d.mbyllur_me > now() - interval '12 hours')
  ),
  te_gjitha AS (
    SELECT * FROM kerkesat
    UNION ALL
    SELECT * FROM detyrat
  ),
  me_kategori AS (
    -- Etiketa kryesore, e njejte me M24 (perparesia: urgjente > pret konfirmim > ...).
    SELECT t.*,
      CASE
        WHEN t.gjendja = 'PERFUNDUAR' THEN 'PERFUNDUAR'
        WHEN t.urgjent THEN 'URGJENTE'
        WHEN t.gjendja = 'PRET_KONFIRMIM' THEN 'PRET_KONFIRMIM'
        WHEN t.gjendja = 'TE_MJEKU' THEN 'TE_MJEKU'
        WHEN t.gjendja = 'NE_PROGRES' THEN 'NE_PROGRES'
        WHEN t.prioritet_i_larte OR t.me_vonese THEN 'PRIORITET_I_LARTE'
        ELSE 'RUTINE'
      END AS kategoria
    FROM te_gjitha t
  )
  SELECT
    t.lloji, t.id, t.kategoria,
    CASE t.kategoria
      WHEN 'URGJENTE' THEN 0
      WHEN 'PRET_KONFIRMIM' THEN 1
      WHEN 'PRIORITET_I_LARTE' THEN 2
      WHEN 'NE_PROGRES' THEN 3
      WHEN 'TE_MJEKU' THEN 4
      WHEN 'RUTINE' THEN 5
      ELSE 6
    END AS renditja,
    t.me_vonese, t.hospitalizimi_id, t.dhoma, t.shtrati, t.etiketa, t.tipi, t.pershkrimi,
    t.prioriteti, t.statusi, t.afati, t.koha AS krijuar_me, t.nga_mjeku,
    t.gjendja, t.urgjent, t.prioritet_i_larte,
    t.per_mua, t.per_kolege, t.drejtuar_per, t.drejtuar_emri, t.drejtuar_fusha
  FROM me_kategori t
  ORDER BY
    renditja,
    t.me_vonese DESC,
    CASE WHEN t.kategoria = 'PERFUNDUAR' THEN NULL ELSE t.afati END ASC NULLS LAST,
    CASE WHEN t.kategoria = 'PERFUNDUAR' THEN NULL ELSE t.koha END ASC,
    t.koha DESC
  LIMIT 300;
END;
$$;

-- ---------------------------------------------------------------
-- 3. "Kërko mjekun": kerkesa e pacientit per nje mjek
-- ---------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.kerkesat_per_mjekun (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hospitalizimi_id   uuid NOT NULL REFERENCES public.hospitalizimet (id),
  krijuar_nga        uuid NOT NULL REFERENCES auth.users (id),
  -- Saktesisht njeri: mjeku i zgjedhur ose fusha.
  mjeku_id           uuid REFERENCES auth.users (id),
  fusha              text,
  arsyeja            text NOT NULL,
  statusi            text NOT NULL DEFAULT 'DERGUAR',
  pranuar_nga        uuid REFERENCES auth.users (id),
  pranuar_me         timestamptz,
  mbyllur_me         timestamptz,
  pergjigjja         text,
  celesi_idempotence uuid,
  krijuar_me         timestamptz NOT NULL DEFAULT now(),
  perditesuar_me     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT km_drejtimi CHECK ((mjeku_id IS NULL) <> (fusha IS NULL)),
  CONSTRAINT km_arsyeja CHECK (char_length(btrim(arsyeja)) BETWEEN 3 AND 300),
  CONSTRAINT km_pergjigjja CHECK (pergjigjja IS NULL OR char_length(btrim(pergjigjja)) BETWEEN 3 AND 300),
  CONSTRAINT km_statusi CHECK (statusi IN ('DERGUAR', 'PRANUAR', 'PERFUNDUAR', 'REFUZUAR', 'ANULUAR')),
  CONSTRAINT km_pranimi CHECK ((pranuar_nga IS NULL) = (pranuar_me IS NULL)
    AND (statusi NOT IN ('PRANUAR', 'PERFUNDUAR') OR pranuar_nga IS NOT NULL)),
  CONSTRAINT km_mbyllja CHECK ((statusi IN ('PERFUNDUAR', 'REFUZUAR', 'ANULUAR')) = (mbyllur_me IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS km_hospitalizimi_idx ON public.kerkesat_per_mjekun (hospitalizimi_id, krijuar_me DESC);
CREATE INDEX IF NOT EXISTS km_mjeku_idx ON public.kerkesat_per_mjekun (mjeku_id) WHERE statusi IN ('DERGUAR', 'PRANUAR');
CREATE INDEX IF NOT EXISTS km_fusha_idx ON public.kerkesat_per_mjekun (fusha) WHERE statusi = 'DERGUAR';
CREATE UNIQUE INDEX IF NOT EXISTS km_idempotence ON public.kerkesat_per_mjekun (krijuar_nga, celesi_idempotence);

ALTER TABLE public.kerkesat_per_mjekun ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.kerkesat_per_mjekun FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.kerkesat_per_mjekun TO authenticated;

-- Leximi direkt (per Realtime): vetem mjeku te i cili shkoi, ose mjeket e fushes.
DROP POLICY IF EXISTS m34_km_leximi ON public.kerkesat_per_mjekun;
CREATE POLICY m34_km_leximi ON public.kerkesat_per_mjekun
FOR SELECT TO authenticated
USING (
  (SELECT public.roli_im()) = 'DOCTOR'
  AND (
    mjeku_id = (SELECT auth.uid())
    OR pranuar_nga = (SELECT auth.uid())
    OR fusha = (SELECT sp.specialiteti FROM public.staff_profiles sp WHERE sp.user_id = (SELECT auth.uid()))
  )
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'kerkesat_per_mjekun') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.kerkesat_per_mjekun;
  END IF;
END;
$$;

-- Vendi i punes se mjekut: "Kati 2 · Kardiologji". Nuk eshte vendndodhje live.
CREATE OR REPLACE FUNCTION public._m34_vendi_i_punes(p_user uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT (
    SELECT string_agg(x.v ->> 'emri', ' · ' ORDER BY x.n)
    FROM jsonb_array_elements(public._m13_rruga(sp.reparti_id)) WITH ORDINALITY AS x(v, n)
    WHERE x.v ->> 'lloji' <> 'SPITALI')
  FROM public.staff_profiles sp WHERE sp.user_id = p_user AND sp.reparti_id IS NOT NULL;
$$;

-- Pacienti nuk sheh statusin e brendshem te stafit (pushimi etj.), vetem tre gjendje.
-- "I lire" dhe "I zene" vlejne 12 ore, si te stafi; me i vjeter nuk shfaqet. "Jo ne sherbim" mbetet derisa ta ndryshoje vete.
CREATE OR REPLACE FUNCTION public._m34_disponueshmeria_publike(p_user uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN d.statusi = 'JASHTE_SHERBIMIT' THEN 'JO_NE_SHERBIM'
    WHEN d.perditesuar_me < now() - interval '12 hours' THEN NULL
    WHEN d.statusi = 'I_LIRE' THEN 'I_LIRE'
    ELSE 'I_ZENE' END
  FROM public.disponueshmeria d WHERE d.user_id = p_user;
$$;

-- Lista per pacientin: i pari mjeku i vet, pastaj mjeket e fushes, pastaj te tjeret.
CREATE OR REPLACE FUNCTION public.pacienti_mjeket()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_h public.hospitalizimet;
  v_fusha text;
  v_im uuid;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['PATIENT']);
  v_h := public._m10_hospitalizimi_im();
  IF v_h.id IS NULL THEN
    RAISE EXCEPTION 'Nuk je i lidhur me një shtrat. Kërko kodin nga infermierja.' USING ERRCODE = '42501';
  END IF;
  v_fusha := public._m34_fusha(v_h.id);
  SELECT e.stafi_id INTO v_im FROM public.ekipi_i_kujdesit e
  WHERE e.hospitalizimi_id = v_h.id AND e.lloji = 'MJEK' AND e.perfundoi_me IS NULL LIMIT 1;

  RETURN jsonb_build_object(
    'fusha', v_fusha,
    'mjeket', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', m.id, 'emri', m.emri, 'mbiemri', m.mbiemri, 'specialiteti', m.specialiteti,
        'vendi', public._m34_vendi_i_punes(m.id),
        'disponueshmeria', public._m34_disponueshmeria_publike(m.id),
        'i_imi', m.i_imi, 'i_fushes', m.i_fushes)
        ORDER BY m.i_imi DESC, m.i_fushes DESC, m.mbiemri, m.emri)
      FROM (
        SELECT r.user_id AS id, sp.emri, sp.mbiemri, sp.specialiteti,
               coalesce(r.user_id = v_im, false) AS i_imi,
               coalesce(sp.specialiteti = v_fusha, false) AS i_fushes
        FROM public.user_roles r JOIN public.staff_profiles sp ON sp.user_id = r.user_id
        WHERE r.role::text = 'DOCTOR' AND public._m22_licenca_vlen(r.user_id)
      ) m), '[]'::jsonb));
END;
$$;

CREATE OR REPLACE FUNCTION public.pacienti_kerkon_mjekun(
  p_mjeku uuid, p_fusha text, p_arsyeja text, p_idempotence uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_h public.hospitalizimet;
  v_arsyeja text := btrim(coalesce(p_arsyeja, ''));
  v_id uuid;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['PATIENT']);
  v_h := public._m10_hospitalizimi_im();
  IF v_h.id IS NULL THEN
    RAISE EXCEPTION 'Nuk je i lidhur me një shtrat. Kërko kodin nga infermierja.' USING ERRCODE = '42501';
  END IF;
  IF (p_mjeku IS NULL) = (p_fusha IS NULL) THEN
    RAISE EXCEPTION 'Zgjidh mjekun ose fushën.' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_arsyeja) NOT BETWEEN 3 AND 300 THEN
    RAISE EXCEPTION 'Shkruaj pse e kërkon mjekun (3–300 shkronja).' USING ERRCODE = 'P0001';
  END IF;

  -- Dy prekje ose dy kerkesa njekohesisht te te njejtit pacient trajtohen njera pas tjetres.
  PERFORM pg_advisory_xact_lock(hashtextextended('m34:' || v_h.id::text, 0));

  IF p_idempotence IS NOT NULL THEN
    SELECT id INTO v_id FROM public.kerkesat_per_mjekun
    WHERE krijuar_nga = auth.uid() AND celesi_idempotence = p_idempotence;
    IF FOUND THEN RETURN jsonb_build_object('id', v_id, 'ekzistonte', true); END IF;
  END IF;

  SELECT id INTO v_id FROM public.kerkesat_per_mjekun
  WHERE hospitalizimi_id = v_h.id AND statusi IN ('DERGUAR', 'PRANUAR')
    AND mjeku_id IS NOT DISTINCT FROM p_mjeku AND fusha IS NOT DISTINCT FROM p_fusha
  LIMIT 1;
  IF FOUND THEN RETURN jsonb_build_object('id', v_id, 'ekzistonte', true); END IF;

  IF (SELECT count(*) FROM public.kerkesat_per_mjekun
      WHERE hospitalizimi_id = v_h.id AND statusi IN ('DERGUAR', 'PRANUAR')) >= 3 THEN
    RAISE EXCEPTION 'Ke 3 kërkesa të hapura për mjekë. Prit përgjigjen ose anulo njërën.' USING ERRCODE = 'P0001';
  END IF;

  IF p_mjeku IS NOT NULL THEN
    IF NOT public._m28_mjek_i_vlefshem(p_mjeku) THEN
      RAISE EXCEPTION 'Mjeku i zgjedhur nuk është i vlefshëm.' USING ERRCODE = 'P0001';
    ELSIF NOT public._m34_ne_sherbim(p_mjeku) THEN
      RAISE EXCEPTION 'Ky mjek nuk është në shërbim tani. Zgjidh një mjek tjetër.' USING ERRCODE = 'P0001';
    END IF;
  ELSIF cardinality(public._m34_profesionistet(ARRAY['DOCTOR'], p_fusha)) = 0 THEN
    RAISE EXCEPTION 'Asnjë mjek i kësaj fushe nuk është në shërbim tani.' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.kerkesat_per_mjekun (hospitalizimi_id, krijuar_nga, mjeku_id, fusha, arsyeja, celesi_idempotence)
  VALUES (v_h.id, auth.uid(), p_mjeku, p_fusha, v_arsyeja, p_idempotence)
  RETURNING id INTO v_id;

  PERFORM public._m15_njofto(
    CASE WHEN p_mjeku IS NOT NULL THEN ARRAY[p_mjeku] ELSE public._m34_profesionistet(ARRAY['DOCTOR'], p_fusha) END,
    'Kërkesë nga pacienti', 'Një pacient ka kërkuar mjekun.', jsonb_build_object('lloji', 'kerkese_per_mjekun'));
  RETURN jsonb_build_object('id', v_id, 'ekzistonte', false);
END;
$$;

CREATE OR REPLACE FUNCTION public.pacienti_kerkesat_per_mjekun()
RETURNS TABLE (
  id uuid, statusi text, arsyeja text, fusha text, mjeku text, specialiteti text, vendi text,
  pergjigjja text, krijuar_me timestamptz, perditesuar_me timestamptz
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
  SELECT k.id, k.statusi, k.arsyeja, k.fusha, public._m10_emri_i_plote(x.mjeku), sp.specialiteti,
         public._m34_vendi_i_punes(x.mjeku), k.pergjigjja, k.krijuar_me, k.perditesuar_me
  FROM public.kerkesat_per_mjekun k
  CROSS JOIN LATERAL (SELECT coalesce(k.pranuar_nga, k.mjeku_id) AS mjeku) x
  LEFT JOIN public.staff_profiles sp ON sp.user_id = x.mjeku
  WHERE k.hospitalizimi_id = v_h.id AND k.krijuar_nga = auth.uid()
  ORDER BY (k.statusi IN ('DERGUAR', 'PRANUAR')) DESC, k.krijuar_me DESC
  LIMIT 30;
END;
$$;

CREATE OR REPLACE FUNCTION public.pacienti_anulon_kerkesen_per_mjekun(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.kerkesat_per_mjekun;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['PATIENT']);
  SELECT * INTO v FROM public.kerkesat_per_mjekun WHERE id = p_id AND krijuar_nga = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Kërkesa nuk u gjet.' USING ERRCODE = 'P0002';
  END IF;
  IF v.statusi = 'ANULUAR' THEN
    RETURN;
  END IF;
  IF v.statusi <> 'DERGUAR' THEN
    RAISE EXCEPTION 'Mjeku e ka marrë tashmë këtë kërkesë.' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.kerkesat_per_mjekun SET statusi = 'ANULUAR', mbyllur_me = now(), perditesuar_me = now() WHERE id = p_id;
END;
$$;

-- Mjeku: kerkesat e drejtuara atij, ato te fushes se tij qe s'i ka marre askush, dhe ato qe i ka marre.
CREATE OR REPLACE FUNCTION public.mjeku_kerkesat_e_pacienteve()
RETURNS TABLE (
  id uuid, statusi text, arsyeja text, per_fushen boolean, kodi text, dhoma text, shtrati text,
  krijuar_me timestamptz, hospitalizimi_id uuid
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_une uuid := auth.uid();
  v_fusha text;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['DOCTOR']);
  SELECT sp.specialiteti INTO v_fusha FROM public.staff_profiles sp WHERE sp.user_id = v_une;
  RETURN QUERY
  SELECT k.id, k.statusi, k.arsyeja, k.fusha IS NOT NULL, p.kodi, h.dhoma, h.shtrati, k.krijuar_me,
         -- Kartela hapet vetem kur mjeku eshte ne ekipin e pacientit.
         CASE WHEN EXISTS (SELECT 1 FROM public.ekipi_i_kujdesit e
           WHERE e.hospitalizimi_id = h.id AND e.stafi_id = v_une AND e.perfundoi_me IS NULL) THEN h.id END
  FROM public.kerkesat_per_mjekun k
  JOIN public.hospitalizimet h ON h.id = k.hospitalizimi_id AND h.statusi = 'AKTIV'
  JOIN public.pacientet p ON p.id = h.pacienti_id
  WHERE (k.statusi = 'DERGUAR' AND (k.mjeku_id = v_une OR k.fusha = v_fusha))
     OR (k.statusi = 'PRANUAR' AND k.pranuar_nga = v_une)
  ORDER BY (k.statusi = 'PRANUAR') DESC, k.krijuar_me
  LIMIT 100;
END;
$$;

CREATE OR REPLACE FUNCTION public.mjeku_vepro_kerkesen(p_id uuid, p_veprimi text, p_teksti text DEFAULT NULL)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.kerkesat_per_mjekun;
  v_une uuid := auth.uid();
  v_teksti text := NULLIF(btrim(coalesce(p_teksti, '')), '');
  v_ri text;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['DOCTOR']);
  IF p_veprimi IS NULL OR p_veprimi NOT IN ('PRANO', 'PERFUNDO', 'REFUZO') THEN
    RAISE EXCEPTION 'Veprim i panjohur.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v FROM public.kerkesat_per_mjekun WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR NOT coalesce(
    v.mjeku_id = v_une OR v.pranuar_nga = v_une
    OR v.fusha = (SELECT specialiteti FROM public.staff_profiles WHERE user_id = v_une), false
  ) THEN
    RAISE EXCEPTION 'Kërkesa nuk u gjet.' USING ERRCODE = 'P0002';
  END IF;
  IF v_teksti IS NOT NULL AND char_length(v_teksti) NOT BETWEEN 3 AND 300 THEN
    RAISE EXCEPTION 'Shkruaj 3–300 shkronja.' USING ERRCODE = 'P0001';
  END IF;

  IF v.statusi IN ('PERFUNDUAR', 'REFUZUAR', 'ANULUAR') THEN
    RAISE EXCEPTION 'Kjo kërkesë është mbyllur.' USING ERRCODE = 'P0001';
  ELSIF v.statusi = 'PRANUAR' AND v.pranuar_nga <> v_une THEN
    RAISE EXCEPTION 'Këtë kërkesë e ka marrë një koleg.' USING ERRCODE = 'P0001';
  END IF;

  IF p_veprimi = 'PRANO' THEN
    IF v.statusi = 'PRANUAR' THEN
      RETURN v.statusi;
    END IF;
    v_ri := 'PRANUAR';
    UPDATE public.kerkesat_per_mjekun
    SET statusi = v_ri, pranuar_nga = v_une, pranuar_me = now(), perditesuar_me = now() WHERE id = p_id;
  ELSIF p_veprimi = 'PERFUNDO' THEN
    IF v.statusi <> 'PRANUAR' THEN
      RAISE EXCEPTION 'Merre kërkesën para se ta mbyllësh.' USING ERRCODE = 'P0001';
    END IF;
    v_ri := 'PERFUNDUAR';
    UPDATE public.kerkesat_per_mjekun
    SET statusi = v_ri, pergjigjja = v_teksti, mbyllur_me = now(), perditesuar_me = now() WHERE id = p_id;
  ELSIF v.fusha IS NOT NULL THEN
    -- Kerkesa e fushes nuk refuzohet nga nje mjek i vetem: kthehet te fusha.
    IF v.statusi <> 'PRANUAR' THEN
      RAISE EXCEPTION 'Kërkesën e fushës mund ta marrë një koleg tjetër.' USING ERRCODE = 'P0001';
    END IF;
    v_ri := 'DERGUAR';
    UPDATE public.kerkesat_per_mjekun
    SET statusi = v_ri, pranuar_nga = NULL, pranuar_me = NULL, perditesuar_me = now() WHERE id = p_id;
  ELSE
    IF v_teksti IS NULL THEN
      RAISE EXCEPTION 'Shkruaj arsyen; pacienti do ta shohë.' USING ERRCODE = 'P0001';
    END IF;
    v_ri := 'REFUZUAR';
    UPDATE public.kerkesat_per_mjekun
    SET statusi = v_ri, pergjigjja = v_teksti, mbyllur_me = now(), perditesuar_me = now() WHERE id = p_id;
  END IF;

  IF v_ri <> 'DERGUAR' THEN
    PERFORM public._m15_njofto(ARRAY[v.krijuar_nga],
      CASE v_ri WHEN 'PRANUAR' THEN 'Kërkesa u pranua' WHEN 'PERFUNDUAR' THEN 'Kërkesa u krye' ELSE 'Përgjigje për kërkesën' END,
      'Hap aplikacionin për detajet.', jsonb_build_object('lloji', 'kerkesa_ime'));
  END IF;
  RETURN v_ri;
END;
$$;

CREATE OR REPLACE FUNCTION public._m34_pas_shkarkimit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE public.kerkesat_per_mjekun SET statusi = 'ANULUAR', mbyllur_me = now(), perditesuar_me = now()
  WHERE hospitalizimi_id = NEW.id AND statusi IN ('DERGUAR', 'PRANUAR');
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS m34_pas_shkarkimit ON public.hospitalizimet;
CREATE TRIGGER m34_pas_shkarkimit
AFTER UPDATE OF statusi ON public.hospitalizimet
FOR EACH ROW WHEN (NEW.statusi = 'MBYLLUR' AND OLD.statusi <> 'MBYLLUR')
EXECUTE FUNCTION public._m34_pas_shkarkimit();

-- M10: pacienti e sheh mjekun e vet me emer dhe mbiemer.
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
    (SELECT public._m10_emri_i_plote(e.stafi_id) FROM public.ekipi_i_kujdesit e
     WHERE e.hospitalizimi_id = v_h.id AND e.lloji = 'MJEK' AND e.perfundoi_me IS NULL);
END;
$$;

-- ---------------------------------------------------------------
-- 4. Recepsioni: historiku i vizitave me pagesat e seciles vizite
-- ---------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.recepsioni_klienti(p_klienti uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.klientet_e_klinikes;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['RECEPTIONIST']);
  SELECT * INTO v FROM public.klientet_e_klinikes WHERE id = p_klienti;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pacienti nuk u gjet.' USING ERRCODE = 'P0001';
  END IF;
  RETURN jsonb_build_object(
    'id', v.id, 'emri', v.emri, 'mbiemri', v.mbiemri, 'telefoni', v.telefoni, 'datelindja', v.datelindja,
    'publik', public._m18_cilesimi_aktiv('institucion_publik'),
    'vizitat', coalesce((
      SELECT jsonb_agg(public._m33_vizita_json(x) || jsonb_build_object('pagesat', coalesce((
          SELECT jsonb_agg(jsonb_build_object(
            'id', p.id, 'numri', p.numri, 'shuma', p.shuma, 'menyra', p.menyra,
            'marre_me', p.marre_me, 'anuluar_me', p.anuluar_me) ORDER BY p.marre_me)
          FROM public.pagesat_e_klinikes p WHERE p.vizita_id = x.id), '[]'::jsonb)) ORDER BY x.fillon_me DESC)
      FROM public.vizitat_e_klinikes x
      WHERE x.id IN (SELECT y.id FROM public.vizitat_e_klinikes y WHERE y.klienti_id = v.id ORDER BY y.fillon_me DESC LIMIT 200)
    ), '[]'::jsonb));
END;
$$;

-- ---------------------------------------------------------------
-- 5. Te drejtat
-- ---------------------------------------------------------------

REVOKE ALL ON FUNCTION
  public._m34_fusha(uuid), public._m34_ne_sherbim(uuid), public._m34_profesionistet(text[], text),
  public._m34_audit_specialiteti(), public._m34_drejto_kerkesen(), public._m34_vendi_i_punes(uuid),
  public._m34_disponueshmeria_publike(uuid), public._m34_pas_shkarkimit()
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
  public.cakto_fushen_e_pacientit(uuid, text), public.cakto_specialitetin(uuid, text), public.stafi_me_repartet(),
  public.pacientet_e_shtruar(), public.kerkesat_e_mia_si_pacient(), public.radha_ime(), public.pacienti_mjeket(),
  public.pacienti_kerkon_mjekun(uuid, text, text, uuid), public.pacienti_kerkesat_per_mjekun(),
  public.pacienti_anulon_kerkesen_per_mjekun(uuid), public.mjeku_kerkesat_e_pacienteve(),
  public.mjeku_vepro_kerkesen(uuid, text, text)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.cakto_fushen_e_pacientit(uuid, text), public.cakto_specialitetin(uuid, text), public.stafi_me_repartet(),
  public.pacientet_e_shtruar(), public.kerkesat_e_mia_si_pacient(), public.radha_ime(), public.pacienti_mjeket(),
  public.pacienti_kerkon_mjekun(uuid, text, text, uuid), public.pacienti_kerkesat_per_mjekun(),
  public.pacienti_anulon_kerkesen_per_mjekun(uuid), public.mjeku_kerkesat_e_pacienteve(),
  public.mjeku_vepro_kerkesen(uuid, text, text)
TO authenticated;

COMMIT;
