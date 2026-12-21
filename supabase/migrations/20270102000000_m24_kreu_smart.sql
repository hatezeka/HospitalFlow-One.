-- =====================================================================
-- M24 / SMART-02: Kreu i mjekut, radha e unifikuar e infermieres,
-- disponueshmeria "Ne vizite" dhe "Ne konsultim".
--
-- Vetem lexime te agreguara nga tabelat ekzistuese + dy statuse te reja.
-- Asnje tabele e re, asnje ndryshim ne `kerkesat_pastrimit`.
-- Renditja dhe kategorite jane rregulla deterministike ne SQL (pa AI).
-- Disponueshmeria mbetet statusi qe personi vendos vete: nuk eshte vendndodhje.
-- Migrimi eshte idempotent.
-- =====================================================================

-- ---------------------------------------------------------------
-- 1. Disponueshmeria: + NE_VIZITE, NE_KONSULTIM
-- ---------------------------------------------------------------

ALTER TABLE public.disponueshmeria DROP CONSTRAINT IF EXISTS di_statusi_valid;
ALTER TABLE public.disponueshmeria ADD CONSTRAINT di_statusi_valid
  CHECK (statusi IN ('I_LIRE', 'I_ZENE', 'NE_VIZITE', 'NE_KONSULTIM', 'NE_PUSHIM', 'JASHTE_SHERBIMIT'));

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
  IF p_statusi IS NULL
     OR p_statusi NOT IN ('I_LIRE', 'I_ZENE', 'NE_VIZITE', 'NE_KONSULTIM', 'NE_PUSHIM', 'JASHTE_SHERBIMIT') THEN
    RAISE EXCEPTION 'Status i panjohur.' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.disponueshmeria (user_id, statusi) VALUES (auth.uid(), p_statusi)
  ON CONFLICT (user_id) DO UPDATE SET statusi = EXCLUDED.statusi, perditesuar_me = now()
  RETURNING * INTO v;
  RETURN v;
END;
$$;

-- ---------------------------------------------------------------
-- 2. Kreu i mjekut: cfare kerkon vemendje, ne nje lexim
--    p_nga / p_deri: kufijte e dites lokale te telefonit (per terminet e sotme).
-- ---------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.mjeku_kreu(p_nga timestamptz DEFAULT NULL, p_deri timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_une uuid := auth.uid();
  v_nga timestamptz := coalesce(p_nga, date_trunc('day', now()));
  v_deri timestamptz := coalesce(p_deri, date_trunc('day', now()) + interval '1 day');
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['DOCTOR']);
  IF v_deri <= v_nga OR v_deri - v_nga > interval '2 days' THEN
    RAISE EXCEPTION 'Periudhë e pavlefshme.' USING ERRCODE = '22023';
  END IF;

  RETURN jsonb_build_object(
    'eskalimet', (
      SELECT jsonb_build_object(
        'te_reja', count(*) FILTER (WHERE e.statusi = 'PENDING_REVIEW'),
        'urgjente', count(*) FILTER (WHERE e.statusi = 'PENDING_REVIEW' AND e.prioriteti = 'larte'),
        'ne_rishikim', count(*) FILTER (WHERE e.statusi = 'ACCEPTED'),
        'me_e_vjetra_me', min(e.krijuar_me) FILTER (WHERE e.statusi = 'PENDING_REVIEW')
      )
      FROM public.task_escalations e
      WHERE e.mjeku_id = v_une AND e.statusi IN ('PENDING_REVIEW', 'ACCEPTED')
    ),
    -- Detyrat qe mjeku ia dha infermieres (vetem hospitalizimet aktive). Si te
    -- detyrat_e_mia_te_derguara(): pa kontrollet e planifikuara, qe numerohen me vete.
    'detyrat', (
      SELECT jsonb_build_object(
        'pa_pranuar', count(*) FILTER (WHERE d.statusi = 'KRIJUAR'),
        'ne_pune', count(*) FILTER (WHERE d.statusi = 'PRANUAR'),
        'me_vonese', count(*) FILTER (WHERE d.statusi IN ('KRIJUAR', 'PRANUAR') AND d.afati < now()),
        'nuk_u_kryen_24h', count(*) FILTER (WHERE d.statusi = 'NUK_U_KRYE' AND d.mbyllur_me > now() - interval '24 hours')
      )
      FROM public.detyrat_e_kujdesit d
      JOIN public.hospitalizimet h ON h.id = d.hospitalizimi_id AND h.statusi = 'AKTIV'
      WHERE d.krijuar_nga = v_une AND d.kontrolli_id IS NULL
    ),
    -- Kontrollet e planifikuara (te perseritura / nga urdhri i terapise) qe kane kaluar afatin.
    'kontrollet_me_vonese', (
      SELECT count(*) FROM public.detyrat_e_kujdesit d
      JOIN public.hospitalizimet h ON h.id = d.hospitalizimi_id AND h.statusi = 'AKTIV'
      WHERE d.krijuar_nga = v_une AND d.kontrolli_id IS NOT NULL
        AND d.statusi IN ('KRIJUAR', 'PRANUAR') AND d.afati < now()
    ),
    'raportet_draft', (
      SELECT count(*) FROM public.raportet_mjekesore r
      JOIN public.hospitalizimet h ON h.id = r.hospitalizimi_id AND h.statusi = 'AKTIV'
      WHERE r.mjeku_id = v_une AND r.statusi = 'DRAFT'
    ),
    'terminet', (
      SELECT jsonb_build_object(
        'sot', count(*) FILTER (WHERE a.statusi = 'ACCEPTED' AND a.fillon_me >= v_nga AND a.fillon_me < v_deri),
        'ne_pritje', count(*) FILTER (WHERE a.statusi = 'REQUESTED' AND a.fillon_me >= now()),
        'tjetri', min(a.fillon_me) FILTER (WHERE a.statusi = 'ACCEPTED' AND a.mbaron_me > now() AND a.fillon_me < v_deri)
      )
      FROM public.appointments a
      WHERE a.mjeku_id = v_une AND a.statusi IN ('ACCEPTED', 'REQUESTED')
    ),
    'pacientet', (
      SELECT count(*) FROM public.ekipi_i_kujdesit k
      JOIN public.hospitalizimet h ON h.id = k.hospitalizimi_id AND h.statusi = 'AKTIV'
      WHERE k.stafi_id = v_une AND k.perfundoi_me IS NULL
    ),
    'profili', (
      SELECT jsonb_build_object(
        'specialiteti', sp.specialiteti,
        'reparti', l.emri,
        'disponueshmeria', d.statusi,
        'disponueshmeria_me', d.perditesuar_me
      )
      FROM (SELECT 1) x
      LEFT JOIN public.staff_profiles sp ON sp.user_id = v_une
      LEFT JOIN public.lokacionet l ON l.id = sp.reparti_id
      LEFT JOIN public.disponueshmeria d ON d.user_id = v_une
    ),
    'perditesuar_me', now()
  );
END;
$$;

-- ---------------------------------------------------------------
-- 3. Radha e unifikuar e infermieres: kerkesat + detyrat
--
-- Kategorite (rregull i fiksuar, i testuar):
--   URGJENTE           ndihme urgjente nga pacienti (V-4), e hapur
--   PRET_KONFIRMIM     mjeku u pergjigj; infermierja duhet ta konfirmoje
--   PRIORITET_I_LARTE  kerkese/detyre e pa marre me prioritet te larte, ose detyre me afat te kaluar
--   NE_PROGRES         e imja: e pranuar / ne proces / ndjekje
--   TE_MJEKU           e imja, e eskaluar, pret mjekun
--   RUTINE             te tjerat e pa marra
--   PERFUNDUAR         e imja, e mbyllur ne 12 oret e fundit
-- Kerkesat/detyrat e marra nga nje kolege tjeter nuk shfaqen ketu.
-- ---------------------------------------------------------------

-- M25 i shton kolona radha_ime(); DROP e mban kete migrim te riekzekutueshem pas M25.
DROP FUNCTION IF EXISTS public.radha_ime();

CREATE OR REPLACE FUNCTION public.radha_ime()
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
  nga_mjeku boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_une uuid := auth.uid();
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE']);
  RETURN QUERY
  WITH kerkesat AS (
    SELECT
      'KERKESE'::text AS lloji, s.id,
      CASE
        WHEN s.statusi = 'COMPLETED' THEN 'PERFUNDUAR'
        WHEN s.lloji_pacientit = 'urgjent' THEN 'URGJENTE'
        WHEN s.statusi = 'DOCTOR_RESPONDED' THEN 'PRET_KONFIRMIM'
        WHEN s.statusi = 'ESCALATED' THEN 'TE_MJEKU'
        WHEN s.statusi IN ('ACCEPTED', 'IN_PROGRESS', 'FOLLOW_UP') THEN 'NE_PROGRES'
        WHEN s.prioriteti = 'larte' THEN 'PRIORITET_I_LARTE'
        ELSE 'RUTINE'
      END AS kategoria,
      false AS me_vonese,
      s.hospitalizimi_id, s.dhoma, s.shtrati,
      coalesce(p.kodi, s.pacienti_etiketa) AS etiketa,
      s.kategoria AS tipi, s.pershkrimi, s.prioriteti, s.statusi,
      NULL::timestamptz AS afati,
      CASE WHEN s.statusi = 'COMPLETED' THEN s.perditesuar_me ELSE s.krijuar_me END AS koha,
      false AS nga_mjeku
    FROM public.service_requests s
    LEFT JOIN public.hospitalizimet h ON h.id = s.hospitalizimi_id
    LEFT JOIN public.pacientet p ON p.id = h.pacienti_id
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
        WHEN d.prioriteti = 'larte' OR d.afati < now() THEN 'PRIORITET_I_LARTE'
        ELSE 'RUTINE'
      END AS kategoria,
      (d.statusi IN ('KRIJUAR', 'PRANUAR') AND d.afati < now()) AS me_vonese,
      d.hospitalizimi_id, h.dhoma, h.shtrati, p.kodi AS etiketa,
      d.lloji AS tipi, d.pershkrimi, d.prioriteti, d.statusi, d.afati,
      CASE WHEN d.statusi IN ('KRYER', 'NUK_U_KRYE') THEN d.mbyllur_me ELSE d.krijuar_me END AS koha,
      EXISTS (
        SELECT 1 FROM public.user_roles r WHERE r.user_id = d.krijuar_nga AND r.role::text = 'DOCTOR'
      ) AS nga_mjeku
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
    t.prioriteti, t.statusi, t.afati, t.koha AS krijuar_me, t.nga_mjeku
  FROM te_gjitha t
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
-- 4. Qasja
-- ---------------------------------------------------------------

REVOKE ALL ON FUNCTION public.mjeku_kreu(timestamptz, timestamptz) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.radha_ime() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.vendos_disponueshmerine(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mjeku_kreu(timestamptz, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.radha_ime() TO authenticated;
GRANT EXECUTE ON FUNCTION public.vendos_disponueshmerine(text) TO authenticated;
