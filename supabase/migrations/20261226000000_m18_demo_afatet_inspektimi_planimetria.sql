-- =====================================================================
-- M18 — Pjeset DEMO qe presin te dhena reale nga spitali (16.12.2026)
--
-- Kerkese e ekipit: "aty ku nuk ka te dhena reale, gjenero demo, pastaj i
-- zevendesojme me reale, ne menyre qe rrjedha e funksionit te dihet".
--
-- Cdo vlere DEMO mbart `demo = true` dhe aplikacioni e shfaq me etiketen DEMO.
-- Kur kryeinfermierja ose administratori vendos vleren reale nga aplikacioni,
-- `demo` behet false vete. Asnje pajisje ose sensor nuk simulohet.
--
--   1. Afatet e protokollit: rregullat e eskalimit marrin shenjen `demo`
--      (vlerat DEMO vijne nga seed/m18-01-afatet-demo.sql, jo nga nje protokoll).
--   2. Inspektimi pas pastrimit (D-8): cilesim i spitalit, i fikur si parazgjedhje.
--      Kur ndizet, dhoma e pastruar kalon "Per inspektim" dhe infermierja e konfirmon
--      ose e kthen per ripastrim. Statuset vijne vetem nga veprimet e stafit.
--   3. Planimetria (N4): koordinatat e dhomave ne nje skeme te katit. Seed-i DEMO
--      i vendos dhomat ne rresht pergjate korridorit; nuk eshte planimetri reale.
-- =====================================================================

BEGIN;

-- =====================================================================
-- 1. Afatet DEMO te eskalimit
-- =====================================================================

ALTER TABLE public.rregullat_e_eskalimit ADD COLUMN IF NOT EXISTS demo boolean NOT NULL DEFAULT false;

-- Vlera e vendosur nga kryeinfermierja zevendeson vleren DEMO.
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
    INSERT INTO public.rregullat_e_eskalimit (kategoria, minuta, aktiv, perditesuar_nga, demo)
    VALUES (p_kategoria, p_minuta, coalesce(p_aktiv, false), auth.uid(), false)
    ON CONFLICT (kategoria) DO UPDATE
      SET minuta = EXCLUDED.minuta, aktiv = EXCLUDED.aktiv, perditesuar_nga = auth.uid(),
          perditesuar_me = now(), demo = false
    RETURNING * INTO v;
  EXCEPTION WHEN check_violation OR not_null_violation THEN
    RAISE EXCEPTION 'Kategori e panjohur ose afat jashtë 5–720 minutave.' USING ERRCODE = 'P0001';
  END;
  RETURN v;
END;
$$;

-- =====================================================================
-- 2. Cilesimet e spitalit + inspektimi pas pastrimit (D-8)
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.cilesimet_e_spitalit (
  celesi          text PRIMARY KEY,
  aktiv           boolean NOT NULL DEFAULT false,
  demo            boolean NOT NULL DEFAULT false,
  perditesuar_nga uuid REFERENCES auth.users (id),
  perditesuar_me  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cs_celesi_valid CHECK (celesi IN ('inspektimi_pas_pastrimit'))
);
ALTER TABLE public.cilesimet_e_spitalit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.cilesimet_e_spitalit FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._m18_cilesimi_aktiv(p_celesi text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT coalesce((SELECT aktiv FROM public.cilesimet_e_spitalit WHERE celesi = p_celesi), false);
$$;

-- Lista per stafin (pa rresht = i fikur, jo demo).
CREATE OR REPLACE FUNCTION public.cilesimet_e_spitalit_lista()
RETURNS TABLE (celesi text, aktiv boolean, demo boolean, perditesuar_me timestamptz)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR', 'CLEANER', 'ADMIN']);
  RETURN QUERY
  SELECT k.celesi, coalesce(c.aktiv, false), coalesce(c.demo, false), c.perditesuar_me
  FROM (VALUES ('inspektimi_pas_pastrimit')) AS k (celesi)
  LEFT JOIN public.cilesimet_e_spitalit c ON c.celesi = k.celesi;
END;
$$;

CREATE OR REPLACE FUNCTION public.vendos_cilesimin(p_celesi text, p_aktiv boolean)
RETURNS public.cilesimet_e_spitalit
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.cilesimet_e_spitalit;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['HEAD_NURSE', 'ADMIN']);
  BEGIN
    INSERT INTO public.cilesimet_e_spitalit (celesi, aktiv, demo, perditesuar_nga)
    VALUES (p_celesi, coalesce(p_aktiv, false), false, auth.uid())
    ON CONFLICT (celesi) DO UPDATE
      SET aktiv = EXCLUDED.aktiv, demo = false, perditesuar_nga = auth.uid(), perditesuar_me = now()
    RETURNING * INTO v;
  EXCEPTION WHEN check_violation THEN
    RAISE EXCEPTION 'Cilësim i panjohur.' USING ERRCODE = 'P0001';
  END;
  RETURN v;
END;
$$;

ALTER TABLE public.kerkesat_pastrimit
  ADD COLUMN IF NOT EXISTS kerkon_inspektim boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS inspektuar_me timestamptz,
  ADD COLUMN IF NOT EXISTS inspektuar_nga uuid REFERENCES auth.users (id),
  ADD COLUMN IF NOT EXISTS inspektimi_ok boolean,
  ADD COLUMN IF NOT EXISTS inspektimi_shenim text;

ALTER TABLE public.kerkesat_pastrimit DROP CONSTRAINT IF EXISTS kp_inspektimi;
ALTER TABLE public.kerkesat_pastrimit
  ADD CONSTRAINT kp_inspektimi CHECK (
    (inspektuar_me IS NULL AND inspektuar_nga IS NULL AND inspektimi_ok IS NULL)
    OR (kerkon_inspektim AND inspektuar_me IS NOT NULL AND inspektuar_nga IS NOT NULL AND inspektimi_ok IS NOT NULL)
  ) NOT VALID;
ALTER TABLE public.kerkesat_pastrimit DROP CONSTRAINT IF EXISTS kp_inspektimi_shenim;
ALTER TABLE public.kerkesat_pastrimit
  ADD CONSTRAINT kp_inspektimi_shenim CHECK (inspektimi_shenim IS NULL OR char_length(inspektimi_shenim) <= 300) NOT VALID;

-- Fushat e inspektimit ndryshohen vetem nga funksionet e serverit.
REVOKE UPDATE (kerkon_inspektim, inspektuar_me, inspektuar_nga, inspektimi_ok, inspektimi_shenim)
  ON public.kerkesat_pastrimit FROM PUBLIC, anon, authenticated;

-- Pastrimi i nje dhome (jo kerkese personale) qe kryhet kur inspektimi eshte ndezur: pret inspektim.
CREATE OR REPLACE FUNCTION public._m18_shenjo_per_inspektim()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- Asnje kerkese e re nuk lind e inspektuar.
    NEW.kerkon_inspektim := false;
    NEW.inspektuar_me := NULL;
    NEW.inspektuar_nga := NULL;
    NEW.inspektimi_ok := NULL;
    NEW.inspektimi_shenim := NULL;
    RETURN NEW;
  END IF;
  IF NEW.burimi <> 'PASTRUES' AND NEW.dhoma_id IS NOT NULL
     AND public._m18_cilesimi_aktiv('inspektimi_pas_pastrimit') THEN
    NEW.kerkon_inspektim := true;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS m18_shenjo_per_inspektim ON public.kerkesat_pastrimit;
CREATE TRIGGER m18_shenjo_per_inspektim
BEFORE UPDATE OF statusi ON public.kerkesat_pastrimit
FOR EACH ROW
WHEN (OLD.statusi IS DISTINCT FROM 'perfunduar' AND NEW.statusi = 'perfunduar')
EXECUTE FUNCTION public._m18_shenjo_per_inspektim();
DROP TRIGGER IF EXISTS m18_pa_inspektim_ne_krijim ON public.kerkesat_pastrimit;
CREATE TRIGGER m18_pa_inspektim_ne_krijim
BEFORE INSERT ON public.kerkesat_pastrimit
FOR EACH ROW
EXECUTE FUNCTION public._m18_shenjo_per_inspektim();

-- Infermierja e kontrollon dhomen: "Ne rregull" ose "Ripastro" (me arsye; krijon pastrim te ri urgjent).
CREATE OR REPLACE FUNCTION public.inspekto_dhomen(p_pastrimi uuid, p_ok boolean, p_shenim text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.kerkesat_pastrimit;
  v_shenim text := nullif(btrim(coalesce(p_shenim, '')), '');
  v_ri uuid;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'ADMIN']);
  IF p_ok IS NULL THEN
    RAISE EXCEPTION 'Zgjidh rezultatin e inspektimit.' USING ERRCODE = 'P0001';
  END IF;
  IF NOT p_ok AND (v_shenim IS NULL OR char_length(v_shenim) < 3) THEN
    RAISE EXCEPTION 'Shkruaj çfarë duhet ripastruar.' USING ERRCODE = 'P0001';
  END IF;
  IF char_length(coalesce(v_shenim, '')) > 300 THEN
    RAISE EXCEPTION 'Shënimi është shumë i gjatë.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v FROM public.kerkesat_pastrimit WHERE id = p_pastrimi FOR UPDATE;
  IF NOT FOUND OR NOT v.kerkon_inspektim OR v.statusi <> 'perfunduar' THEN
    RAISE EXCEPTION 'Ky pastrim nuk pret inspektim.' USING ERRCODE = 'P0002';
  END IF;
  IF v.inspektuar_me IS NOT NULL THEN
    -- Idempotente: dy infermiere njeherazi, e dyta sheh rezultatin e se pares.
    RETURN jsonb_build_object('ok', v.inspektimi_ok, 'ishte', true);
  END IF;

  UPDATE public.kerkesat_pastrimit
  SET inspektuar_me = now(), inspektuar_nga = auth.uid(), inspektimi_ok = p_ok, inspektimi_shenim = v_shenim
  WHERE id = p_pastrimi;

  IF NOT p_ok THEN
    INSERT INTO public.kerkesat_pastrimit (dhoma, dhoma_id, pershkrimi, prioriteti, pronari_id, burimi)
    VALUES (v.dhoma, v.dhoma_id, left('Ripastrim pas inspektimit: ' || v_shenim, 500), 'larte', auth.uid(), 'STAF')
    RETURNING id INTO v_ri;
    PERFORM public._m15_njofto(public._m15_perdoruesit_me_rol(ARRAY['CLEANER']),
      'Ripastrim', 'Një dhomë duhet ripastruar pas inspektimit.', jsonb_build_object('lloji', 'pastrim'));
  END IF;
  RETURN jsonb_build_object('ok', p_ok, 'ishte', false, 'ripastrimi_id', v_ri);
END;
$$;

-- Statusi i dhomave me "Per inspektim". I njejti lloj kthimi si ne M16 (testet e aplikojne dy here).
CREATE OR REPLACE FUNCTION public.dhomat_me_status()
RETURNS TABLE (
  id uuid, kodi text, emri text, reparti text, pacientet integer, statusi text,
  pastrimi_id uuid, prioriteti text, marre boolean, imja boolean, filluar_me timestamptz, kerkuar_me timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR', 'CLEANER', 'ADMIN']);
  RETURN QUERY
  SELECT l.id, l.kodi, l.emri, r.emri,
         n.pacientet,
         CASE
           WHEN p.filluar_me IS NOT NULL THEN 'NE_PASTRIM'
           WHEN p.id IS NOT NULL THEN 'PER_PASTRIM'
           WHEN i.id IS NOT NULL THEN 'PER_INSPEKTIM'
           WHEN n.pacientet > 0 THEN 'E_ZENE'
           ELSE 'E_GATSHME'
         END,
         coalesce(p.id, i.id), p.prioriteti, p.marre_nga IS NOT NULL, p.marre_nga = auth.uid(), p.filluar_me,
         coalesce(p.created_at, i.perfunduar_me)
  FROM public.lokacionet l
  LEFT JOIN public.lokacionet r ON r.id = l.prind_id AND r.lloji = 'REPARTI'
  CROSS JOIN LATERAL (
    SELECT count(*)::integer AS pacientet FROM public.hospitalizimet h WHERE h.dhoma_id = l.id AND h.statusi = 'AKTIV'
  ) n
  LEFT JOIN LATERAL (
    SELECT k.* FROM public.kerkesat_pastrimit k
    WHERE k.dhoma_id = l.id AND k.burimi <> 'PASTRUES' AND k.statusi IN ('ne_pritje', 'ne_proces')
    ORDER BY (k.prioriteti = 'larte') DESC, k.created_at
    LIMIT 1
  ) p ON true
  LEFT JOIN LATERAL (
    -- Vetem pastrimi i fundit i dhomes: nje inspektim i harruar nuk e mban dhomen pergjithmone.
    SELECT k.id, k.perfunduar_me, k.kerkon_inspektim, k.inspektuar_me FROM public.kerkesat_pastrimit k
    WHERE k.dhoma_id = l.id AND k.burimi <> 'PASTRUES' AND k.statusi = 'perfunduar'
    ORDER BY k.perfunduar_me DESC NULLS LAST
    LIMIT 1
  ) i0 ON true
  LEFT JOIN LATERAL (SELECT i0.id, i0.perfunduar_me WHERE i0.kerkon_inspektim AND i0.inspektuar_me IS NULL) i ON true
  WHERE l.lloji = 'DHOMA' AND l.aktiv
  ORDER BY r.emri NULLS LAST, l.kodi;
END;
$$;

-- =====================================================================
-- 3. Planimetria (N4): skema e katit
-- =====================================================================

-- Koordinatat ne perqindje te katit (0–100), qe skema te pershtatet me cdo ekran.
CREATE TABLE IF NOT EXISTS public.planimetria (
  lokacioni_id    uuid PRIMARY KEY REFERENCES public.lokacionet (id) ON DELETE CASCADE,
  x               numeric(5, 2) NOT NULL,
  y               numeric(5, 2) NOT NULL,
  gjeresia        numeric(5, 2) NOT NULL,
  lartesia        numeric(5, 2) NOT NULL,
  demo            boolean NOT NULL DEFAULT true,
  perditesuar_nga uuid REFERENCES auth.users (id),
  perditesuar_me  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pl_brenda CHECK (
    x >= 0 AND y >= 0 AND gjeresia > 0 AND lartesia > 0 AND x + gjeresia <= 100 AND y + lartesia <= 100
  )
);
ALTER TABLE public.planimetria ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.planimetria FROM PUBLIC, anon, authenticated;

-- Katet qe kane skeme, dhe dhomat e nje kati me pozicionin e tyre (pa te dhena pacientesh).
CREATE OR REPLACE FUNCTION public.katet_me_planimetri()
RETURNS TABLE (id uuid, kodi text, emri text, dhoma integer, demo boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR', 'CLEANER', 'ADMIN']);
  RETURN QUERY
  SELECT k.id, k.kodi, k.emri, count(*)::integer, bool_or(p.demo)
  FROM public.planimetria p
  JOIN public.lokacionet d ON d.id = p.lokacioni_id AND d.aktiv
  JOIN public.lokacionet r ON r.id = d.prind_id
  JOIN public.lokacionet k ON k.id = r.prind_id AND k.lloji = 'KATI'
  GROUP BY k.id, k.kodi, k.emri
  ORDER BY k.kodi;
END;
$$;

CREATE OR REPLACE FUNCTION public.planimetria_e_katit(p_kati uuid)
RETURNS TABLE (
  id uuid, kodi text, emri text, reparti text, x numeric, y numeric, gjeresia numeric, lartesia numeric, demo boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR', 'CLEANER', 'ADMIN']);
  RETURN QUERY
  SELECT d.id, d.kodi, d.emri, r.emri, p.x, p.y, p.gjeresia, p.lartesia, p.demo
  FROM public.planimetria p
  JOIN public.lokacionet d ON d.id = p.lokacioni_id AND d.aktiv
  JOIN public.lokacionet r ON r.id = d.prind_id
  WHERE r.prind_id = p_kati
  ORDER BY d.kodi;
END;
$$;

-- Pozicioni real (nga planimetria e spitalit) zevendeson pozicionin DEMO.
CREATE OR REPLACE FUNCTION public.vendos_pozicionin(
  p_lokacioni uuid, p_x numeric, p_y numeric, p_gjeresia numeric, p_lartesia numeric
)
RETURNS public.planimetria
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.planimetria;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
  IF NOT EXISTS (SELECT 1 FROM public.lokacionet WHERE id = p_lokacioni AND lloji = 'DHOMA') THEN
    RAISE EXCEPTION 'Pozicioni vendoset vetëm për dhoma.' USING ERRCODE = 'P0001';
  END IF;
  BEGIN
    INSERT INTO public.planimetria (lokacioni_id, x, y, gjeresia, lartesia, demo, perditesuar_nga)
    VALUES (p_lokacioni, p_x, p_y, p_gjeresia, p_lartesia, false, auth.uid())
    ON CONFLICT (lokacioni_id) DO UPDATE
      SET x = EXCLUDED.x, y = EXCLUDED.y, gjeresia = EXCLUDED.gjeresia, lartesia = EXCLUDED.lartesia,
          demo = false, perditesuar_nga = auth.uid(), perditesuar_me = now()
    RETURNING * INTO v;
  EXCEPTION WHEN check_violation OR not_null_violation THEN
    RAISE EXCEPTION 'Pozicioni duhet të jetë brenda katit (0–100).' USING ERRCODE = 'P0001';
  END;
  RETURN v;
END;
$$;

REVOKE ALL ON FUNCTION
  public.vendos_rregullin_e_eskalimit(text, integer, boolean),
  public._m18_cilesimi_aktiv(text),
  public.cilesimet_e_spitalit_lista(),
  public.vendos_cilesimin(text, boolean),
  public._m18_shenjo_per_inspektim(),
  public.inspekto_dhomen(uuid, boolean, text),
  public.dhomat_me_status(),
  public.katet_me_planimetri(),
  public.planimetria_e_katit(uuid),
  public.vendos_pozicionin(uuid, numeric, numeric, numeric, numeric)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.vendos_rregullin_e_eskalimit(text, integer, boolean),
  public.cilesimet_e_spitalit_lista(),
  public.vendos_cilesimin(text, boolean),
  public.inspekto_dhomen(uuid, boolean, text),
  public.dhomat_me_status(),
  public.katet_me_planimetri(),
  public.planimetria_e_katit(uuid),
  public.vendos_pozicionin(uuid, numeric, numeric, numeric, numeric)
TO authenticated;

COMMIT;
