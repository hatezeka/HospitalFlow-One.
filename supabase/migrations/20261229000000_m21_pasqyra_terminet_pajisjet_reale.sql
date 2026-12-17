-- =====================================================================
-- M21 — Pasqyra e reparteve, terminet e pacientit, pajisjet reale (16.12.2026)
--
-- Miratuar nga ekipi: hapat 3 dhe 4 ("realizoje deri ne hapin 4").
--
--   1. A9: pasqyra e ngarkeses sipas repartit per kryeinfermieren dhe administratorin
--      (vetem numra; pa emra, pa kode pacientesh).
--   2. Terminet e pacientit: pacienti sheh vizitat e mjekut qe lidhen me kerkesat e tij
--      (ora, mjeku, statusi). Arsyeja e brendshme e terminit nuk i shfaqet.
--   3. Pajisjet IoT reale (hapi 4): administratori regjistron nje pajisje reale dhe merr
--      nje celes te vetem (ruhet vetem hash-i). Pajisja dergon sinjal permes funksionit
--      `sinjal-nga-pajisja` (Edge Function, service role). Sinjali real ka `demo = false`
--      dhe ndjek te njejten rruge: stafi e konfirmon; statusi i dhomes nuk ndryshon vete.
--      Nuk eshte testuar me hardware fizik.
-- =====================================================================

BEGIN;

-- =====================================================================
-- 1. A9 — Pasqyra e reparteve
-- =====================================================================

CREATE OR REPLACE FUNCTION public.pasqyra_e_reparteve()
RETURNS TABLE (
  reparti_id uuid, reparti text, kati text,
  dhomat integer, per_pastrim integer, ne_pastrim integer, per_inspektim integer, e_zene integer, e_gatshme integer,
  pacientet integer, kerkesat_hapura integer, kerkesat_urgjente integer, te_eskaluara integer,
  sinjale_iot integer, stafi integer, stafi_i_lire integer, stafi_jashte integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['HEAD_NURSE', 'ADMIN']);
  RETURN QUERY
  WITH dh AS (
    SELECT d.id, d.statusi, d.pacientet, l.prind_id AS reparti_id
    FROM public.dhomat_me_status() d
    JOIN public.lokacionet l ON l.id = d.id
  ),
  kr AS (
    SELECT coalesce(l.prind_id, lh.prind_id) AS reparti_id, sr.prioriteti, sr.statusi
    FROM public.service_requests sr
    LEFT JOIN public.lokacionet l ON l.id = sr.dhoma_id
    LEFT JOIN public.hospitalizimet h ON h.id = sr.hospitalizimi_id
    LEFT JOIN public.lokacionet lh ON lh.id = h.dhoma_id
    WHERE sr.statusi NOT IN ('COMPLETED', 'CANCELLED')
  ),
  si AS (
    SELECT l.prind_id AS reparti_id, count(*)::integer AS n
    FROM public.sinjalet_iot s
    JOIN public.pajisjet_iot p ON p.id = s.pajisja_id AND p.aktive
    JOIN public.lokacionet l ON l.id = p.lokacioni_id
    WHERE s.statusi = 'HAPUR'
    GROUP BY l.prind_id
  ),
  st AS (
    SELECT sp.reparti_id, d.statusi
    FROM public.staff_profiles sp
    LEFT JOIN public.disponueshmeria d ON d.user_id = sp.user_id
    WHERE sp.reparti_id IS NOT NULL
  )
  SELECT r.id, r.emri, k.emri,
    (SELECT count(*)::integer FROM dh WHERE dh.reparti_id = r.id),
    (SELECT count(*)::integer FROM dh WHERE dh.reparti_id = r.id AND dh.statusi = 'PER_PASTRIM'),
    (SELECT count(*)::integer FROM dh WHERE dh.reparti_id = r.id AND dh.statusi = 'NE_PASTRIM'),
    (SELECT count(*)::integer FROM dh WHERE dh.reparti_id = r.id AND dh.statusi = 'PER_INSPEKTIM'),
    (SELECT count(*)::integer FROM dh WHERE dh.reparti_id = r.id AND dh.statusi = 'E_ZENE'),
    (SELECT count(*)::integer FROM dh WHERE dh.reparti_id = r.id AND dh.statusi = 'E_GATSHME'),
    (SELECT coalesce(sum(dh.pacientet), 0)::integer FROM dh WHERE dh.reparti_id = r.id),
    (SELECT count(*)::integer FROM kr WHERE kr.reparti_id = r.id),
    (SELECT count(*)::integer FROM kr WHERE kr.reparti_id = r.id AND kr.prioriteti = 'larte'),
    (SELECT count(*)::integer FROM kr WHERE kr.reparti_id = r.id AND kr.statusi = 'ESCALATED'),
    coalesce((SELECT si.n FROM si WHERE si.reparti_id = r.id), 0),
    (SELECT count(*)::integer FROM st WHERE st.reparti_id = r.id),
    (SELECT count(*)::integer FROM st WHERE st.reparti_id = r.id AND st.statusi = 'I_LIRE'),
    (SELECT count(*)::integer FROM st WHERE st.reparti_id = r.id AND st.statusi = 'JASHTE_SHERBIMIT')
  FROM public.lokacionet r
  LEFT JOIN public.lokacionet k ON k.id = r.prind_id AND k.lloji = 'KATI'
  WHERE r.lloji = 'REPARTI' AND r.aktiv
  ORDER BY k.kodi NULLS LAST, r.emri;
END;
$$;

-- =====================================================================
-- 2. Terminet e pacientit
-- =====================================================================

CREATE OR REPLACE FUNCTION public.terminet_e_pacientit()
RETURNS TABLE (id uuid, fillon_me timestamptz, mbaron_me timestamptz, statusi text, mjeku text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_h public.hospitalizimet;
BEGIN
  v_h := public._m10_hospitalizimi_im();
  IF v_h.id IS NULL THEN
    RAISE EXCEPTION 'Nuk je i lidhur me një shtrat aktiv.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT a.id, a.fillon_me, a.mbaron_me, a.statusi, public._m10_emri_i_shkurter(a.mjeku_id)
  FROM public.appointments a
  JOIN public.service_requests sr ON sr.id = a.kerkesa_id
  WHERE sr.hospitalizimi_id = v_h.id
    AND a.statusi IN ('REQUESTED', 'ACCEPTED')
    AND a.mbaron_me > now() - interval '12 hours'
  ORDER BY a.fillon_me;
END;
$$;

-- =====================================================================
-- 3. Pajisjet IoT reale (pa simulim)
-- =====================================================================

ALTER TABLE public.pajisjet_iot ADD COLUMN IF NOT EXISTS celesi_hash text;
ALTER TABLE public.pajisjet_iot DROP CONSTRAINT IF EXISTS pi_celesi_real;
ALTER TABLE public.pajisjet_iot
  ADD CONSTRAINT pi_celesi_real CHECK (celesi_hash IS NULL OR NOT demo) NOT VALID;

-- Administratori shton ose kthen ne reale nje pajisje dhe merr celesin (shfaqet vetem nje here).
CREATE OR REPLACE FUNCTION public.regjistro_pajisjen_reale(p_dhoma uuid, p_lloji text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.pajisjet_iot;
  -- 244 bite rastesie nga dy UUID v4 (pa varesi nga pgcrypto).
  v_celesi text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
  IF NOT EXISTS (SELECT 1 FROM public.lokacionet WHERE id = p_dhoma AND lloji = 'DHOMA' AND aktiv) THEN
    RAISE EXCEPTION 'Pajisja vendoset vetëm në një dhomë aktive.' USING ERRCODE = 'P0001';
  END IF;
  BEGIN
    INSERT INTO public.pajisjet_iot (lokacioni_id, lloji, demo, krijuar_nga, celesi_hash)
    VALUES (p_dhoma, p_lloji, false, auth.uid(), encode(sha256(convert_to(v_celesi, 'UTF8')), 'hex'))
    ON CONFLICT (lokacioni_id, lloji) DO UPDATE
      SET demo = false, aktive = true, celesi_hash = EXCLUDED.celesi_hash
    RETURNING * INTO v;
  EXCEPTION WHEN check_violation OR not_null_violation THEN
    RAISE EXCEPTION 'Lloj i panjohur pajisjeje.' USING ERRCODE = 'P0001';
  END;
  -- Sinjalet DEMO te hapura te kesaj pajisjeje mbyllen: tani flet pajisja reale.
  UPDATE public.sinjalet_iot
  SET statusi = 'INJORUAR', trajtuar_nga = auth.uid(), trajtuar_me = now(), shenim = 'Pajisja u bë reale'
  WHERE pajisja_id = v.id AND statusi = 'HAPUR' AND demo;
  RETURN jsonb_build_object('pajisja_id', v.id, 'celesi', v_celesi);
END;
$$;

-- Thirret vetem nga funksioni i serverit (service role), jo nga aplikacioni.
CREATE OR REPLACE FUNCTION public.sinjal_nga_pajisja(p_pajisja uuid, p_celesi text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_p public.pajisjet_iot;
  v_id uuid;
BEGIN
  SELECT * INTO v_p FROM public.pajisjet_iot WHERE id = p_pajisja FOR UPDATE;
  IF NOT FOUND OR v_p.demo OR NOT v_p.aktive OR v_p.celesi_hash IS NULL
     OR v_p.celesi_hash <> encode(sha256(convert_to(coalesce(p_celesi, ''), 'UTF8')), 'hex') THEN
    RAISE EXCEPTION 'Pajisje ose çelës i pavlefshëm.' USING ERRCODE = '42501';
  END IF;
  SELECT id INTO v_id FROM public.sinjalet_iot WHERE pajisja_id = p_pajisja AND statusi = 'HAPUR';
  IF FOUND THEN
    RETURN jsonb_build_object('id', v_id, 'ishte', true);
  END IF;
  INSERT INTO public.sinjalet_iot (pajisja_id, demo) VALUES (p_pajisja, false) RETURNING id INTO v_id;
  PERFORM public._m15_njofto(public._m15_perdoruesit_me_rol(ARRAY['CLEANER']),
    'Sinjal nga pajisja', 'Një pajisje në një dhomë kërkon kontroll. Hape aplikacionin.', jsonb_build_object('lloji', 'pastrim'));
  RETURN jsonb_build_object('id', v_id, 'ishte', false);
END;
$$;

REVOKE ALL ON FUNCTION
  public.pasqyra_e_reparteve(),
  public.terminet_e_pacientit(),
  public.regjistro_pajisjen_reale(uuid, text),
  public.sinjal_nga_pajisja(uuid, text)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.pasqyra_e_reparteve(),
  public.terminet_e_pacientit(),
  public.regjistro_pajisjen_reale(uuid, text)
TO authenticated;
GRANT EXECUTE ON FUNCTION public.sinjal_nga_pajisja(uuid, text) TO service_role;

COMMIT;
