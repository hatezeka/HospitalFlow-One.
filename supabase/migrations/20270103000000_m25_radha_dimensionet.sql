-- =====================================================================
-- M25 / SMART: radha e infermieres me dimensione te ndara.
--
-- Problemi (i verifikuar ne M24): `kategoria` ishte nje fushe e vetme qe
-- perzinte urgjencen, prioritetin dhe gjendjen e rrjedhes. Nje kerkese
-- urgjente qe mjeku e kishte pergjigjur dilte vetem si URGJENTE, prandaj
-- filtri "Pret konfirmimin tend" e fshihte.
--
-- Zgjidhja: radha_ime() kthen edhe
--   gjendja            gjendja e rrjedhes: NE_PRITJE | NE_PROGRES | TE_MJEKU | PRET_KONFIRMIM | PERFUNDUAR
--   urgjent            kerkese urgjente nga pacienti (lloji_pacientit = 'urgjent')
--   prioritet_i_larte  prioriteti = 'larte'
-- `kategoria` dhe `renditja` mbeten si ne M24 (etiketa kryesore dhe renditja),
-- qe klientet e vjeter te vazhdojne te punojne. Filtrat e rinj lexojne
-- dimensionet vec e vec, prandaj nje element mund te jete njekohesisht
-- urgjent dhe ne pritje te konfirmimit.
--
-- Vetem lexim; asnje tabele e re. Migrimi eshte idempotent.
-- =====================================================================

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
  prioritet_i_larte boolean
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
    t.gjendja, t.urgjent, t.prioritet_i_larte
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

REVOKE ALL ON FUNCTION public.radha_ime() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.radha_ime() TO authenticated;
