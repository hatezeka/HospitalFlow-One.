-- =====================================================================
-- M19 — IoT DEMO: pajisjet e dhomes dhe sinjalet e tyre (16.12.2026)
--
-- Vendim i ekipit (16.12.2026): "beje demo, ideja eshte te funksionaliteti,
-- pastaj e lidhim ate qe eshte reale". Spitali nuk ka ende pajisje te lidhura.
--
-- Rregullat:
--   * Cdo pajisje dhe cdo sinjal mbart `demo = true` dhe aplikacioni e shfaq me
--     etiketen DEMO. Sinjali DEMO krijohet me dore nga administratori (butoni
--     "Dergo sinjal DEMO"); asgje nuk krijohet vete me kohe ose rastesisht.
--   * Sinjali NUK ndryshon statusin e dhomes. Ai vetem njofton stafin. Statusi
--     ndryshon vetem kur dikush nga stafi e konfirmon: "Krijo pastrim" e con
--     dhomen ne radhen e pastrimit (si cdo kerkese tjeter), "Injoro" e mbyll me arsye.
--   * Pajisjet jane vetem per higjienen e dhomes (sapuni/dezinfektuesi, koshi,
--     peshqiret). Pa pajisje mjekesore, pa sensore pranie, pa te dhena pacientesh.
--   * Lidhja reale: me vone nje funksion serveri me celes te pajisjes do te shkruaje
--     sinjale me `demo = false`. Kjo nuk eshte ndertuar dhe nuk pretendohet.
-- =====================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.pajisjet_iot (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lokacioni_id uuid NOT NULL REFERENCES public.lokacionet (id) ON DELETE CASCADE,
  lloji        text NOT NULL,
  demo         boolean NOT NULL DEFAULT true,
  aktive       boolean NOT NULL DEFAULT true,
  krijuar_nga  uuid REFERENCES auth.users (id),
  krijuar_me   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pi_lloji_valid CHECK (lloji IN ('SAPUNI', 'KOSHI', 'PESHQIRET')),
  CONSTRAINT pi_nje_per_lloj UNIQUE (lokacioni_id, lloji)
);
ALTER TABLE public.pajisjet_iot ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.pajisjet_iot FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.sinjalet_iot (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pajisja_id   uuid NOT NULL REFERENCES public.pajisjet_iot (id) ON DELETE CASCADE,
  demo         boolean NOT NULL DEFAULT true,
  statusi      text NOT NULL DEFAULT 'HAPUR',
  krijuar_nga  uuid REFERENCES auth.users (id),
  krijuar_me   timestamptz NOT NULL DEFAULT now(),
  trajtuar_nga uuid REFERENCES auth.users (id),
  trajtuar_me  timestamptz,
  kerkesa_id   uuid REFERENCES public.kerkesat_pastrimit (id) ON DELETE SET NULL,
  shenim       text,
  CONSTRAINT si_statusi_valid CHECK (statusi IN ('HAPUR', 'PASTRIM', 'INJORUAR')),
  CONSTRAINT si_trajtimi CHECK ((statusi = 'HAPUR') = (trajtuar_me IS NULL)),
  CONSTRAINT si_shenim CHECK (shenim IS NULL OR char_length(shenim) <= 300)
);
ALTER TABLE public.sinjalet_iot ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.sinjalet_iot FROM PUBLIC, anon, authenticated;
-- Nje sinjal i hapur per pajisje: shtypja e dyfishte nuk krijon dy njoftime.
CREATE UNIQUE INDEX IF NOT EXISTS si_nje_i_hapur ON public.sinjalet_iot (pajisja_id) WHERE statusi = 'HAPUR';

-- Teksti i kerkeses se pastrimit qe lind nga sinjali (pa te dhena pacientesh).
CREATE OR REPLACE FUNCTION public._m19_pershkrimi(p_lloji text, p_demo boolean)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE WHEN p_demo THEN 'Sinjal DEMO: ' ELSE 'Sinjal nga pajisja: ' END ||
         CASE p_lloji
           WHEN 'SAPUNI' THEN 'sapuni/dezinfektuesi në nivel të ulët'
           WHEN 'KOSHI' THEN 'koshi i mbeturinave është plot'
           WHEN 'PESHQIRET' THEN 'peshqirët prej letre kanë mbaruar'
           ELSE 'pajisje e panjohur'
         END;
$$;

-- Pajisjet (te gjitha per administratorin; vetem aktivet per stafin tjeter).
CREATE OR REPLACE FUNCTION public.pajisjet_iot_lista()
RETURNS TABLE (
  id uuid, dhoma_id uuid, dhoma_kodi text, dhoma_emri text, reparti text,
  lloji text, demo boolean, aktive boolean, sinjali_hapur uuid
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_roli text := public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'CLEANER', 'ADMIN']);
BEGIN
  RETURN QUERY
  SELECT p.id, l.id, l.kodi, l.emri, r.emri, p.lloji, p.demo, p.aktive, s.id
  FROM public.pajisjet_iot p
  JOIN public.lokacionet l ON l.id = p.lokacioni_id
  LEFT JOIN public.lokacionet r ON r.id = l.prind_id AND r.lloji = 'REPARTI'
  LEFT JOIN public.sinjalet_iot s ON s.pajisja_id = p.id AND s.statusi = 'HAPUR'
  WHERE l.aktiv AND (p.aktive OR v_roli = 'ADMIN')
  ORDER BY r.emri NULLS LAST, l.kodi, p.lloji;
END;
$$;

-- Administratori shton nje pajisje DEMO ne nje dhome (ose e riaktivizon).
CREATE OR REPLACE FUNCTION public.regjistro_pajisjen_demo(p_dhoma uuid, p_lloji text)
RETURNS public.pajisjet_iot
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.pajisjet_iot;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
  IF NOT EXISTS (SELECT 1 FROM public.lokacionet WHERE id = p_dhoma AND lloji = 'DHOMA' AND aktiv) THEN
    RAISE EXCEPTION 'Pajisja vendoset vetëm në një dhomë aktive.' USING ERRCODE = 'P0001';
  END IF;
  BEGIN
    INSERT INTO public.pajisjet_iot (lokacioni_id, lloji, krijuar_nga)
    VALUES (p_dhoma, p_lloji, auth.uid())
    ON CONFLICT (lokacioni_id, lloji) DO UPDATE SET aktive = true
    RETURNING * INTO v;
  EXCEPTION WHEN check_violation OR not_null_violation THEN
    RAISE EXCEPTION 'Lloj i panjohur pajisjeje.' USING ERRCODE = 'P0001';
  END;
  RETURN v;
END;
$$;

-- Administratori e heq pajisjen nga perdorimi (sinjali i hapur mbyllet si i injoruar).
CREATE OR REPLACE FUNCTION public.caktivizo_pajisjen(p_pajisja uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
  UPDATE public.pajisjet_iot SET aktive = false WHERE id = p_pajisja;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pajisja nuk u gjet.' USING ERRCODE = 'P0002';
  END IF;
  UPDATE public.sinjalet_iot
  SET statusi = 'INJORUAR', trajtuar_nga = auth.uid(), trajtuar_me = now(), shenim = 'Pajisja u çaktivizua'
  WHERE pajisja_id = p_pajisja AND statusi = 'HAPUR';
END;
$$;

-- "Dergo sinjal DEMO": administratori luan rolin e pajisjes. Idempotente per pajisje.
CREATE OR REPLACE FUNCTION public.dergo_sinjal_demo(p_pajisja uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_p public.pajisjet_iot;
  v_id uuid;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
  SELECT * INTO v_p FROM public.pajisjet_iot WHERE id = p_pajisja FOR UPDATE;
  IF NOT FOUND OR NOT v_p.aktive THEN
    RAISE EXCEPTION 'Pajisja nuk u gjet ose është çaktivizuar.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT v_p.demo THEN
    RAISE EXCEPTION 'Sinjal DEMO dërgohet vetëm për pajisje DEMO.' USING ERRCODE = 'P0001';
  END IF;

  SELECT id INTO v_id FROM public.sinjalet_iot WHERE pajisja_id = p_pajisja AND statusi = 'HAPUR';
  IF FOUND THEN
    RETURN jsonb_build_object('id', v_id, 'ishte', true);
  END IF;

  INSERT INTO public.sinjalet_iot (pajisja_id, demo, krijuar_nga)
  VALUES (p_pajisja, true, auth.uid())
  RETURNING id INTO v_id;
  -- Teksti i pergjithshem: pa dhome, pa pacient (shfaqet ne lock screen).
  PERFORM public._m15_njofto(public._m15_perdoruesit_me_rol(ARRAY['CLEANER']),
    'Sinjal DEMO', 'Një pajisje DEMO kërkon kontroll. Hape aplikacionin.', jsonb_build_object('lloji', 'pastrim'));
  RETURN jsonb_build_object('id', v_id, 'ishte', false);
END;
$$;

-- Sinjalet e hapura, per stafin qe i trajton.
CREATE OR REPLACE FUNCTION public.sinjalet_iot_hapura()
RETURNS TABLE (
  id uuid, pajisja_id uuid, lloji text, dhoma_id uuid, dhoma_kodi text, dhoma_emri text,
  reparti text, demo boolean, krijuar_me timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'CLEANER', 'ADMIN']);
  RETURN QUERY
  SELECT s.id, p.id, p.lloji, l.id, l.kodi, l.emri, r.emri, s.demo, s.krijuar_me
  FROM public.sinjalet_iot s
  JOIN public.pajisjet_iot p ON p.id = s.pajisja_id AND p.aktive
  JOIN public.lokacionet l ON l.id = p.lokacioni_id AND l.aktiv
  LEFT JOIN public.lokacionet r ON r.id = l.prind_id AND r.lloji = 'REPARTI'
  WHERE s.statusi = 'HAPUR'
  ORDER BY s.krijuar_me;
END;
$$;

-- Stafi e konfirmon sinjalin: "Krijo pastrim" (dhoma hyn ne radhe) ose "Injoro" (me arsye).
CREATE OR REPLACE FUNCTION public.trajto_sinjalin(p_sinjali uuid, p_pastrim boolean, p_shenim text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_s public.sinjalet_iot;
  v_p public.pajisjet_iot;
  v_dhoma public.lokacionet;
  v_shenim text := nullif(btrim(coalesce(p_shenim, '')), '');
  v_kerkesa uuid;
  v_ekzistonte boolean := false;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'CLEANER', 'ADMIN']);
  IF p_pastrim IS NULL THEN
    RAISE EXCEPTION 'Zgjidh veprimin.' USING ERRCODE = 'P0001';
  END IF;
  IF NOT p_pastrim AND (v_shenim IS NULL OR char_length(v_shenim) < 3) THEN
    RAISE EXCEPTION 'Shkruaj pse e injoron sinjalin.' USING ERRCODE = 'P0001';
  END IF;
  IF char_length(coalesce(v_shenim, '')) > 300 THEN
    RAISE EXCEPTION 'Shënimi është shumë i gjatë.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_s FROM public.sinjalet_iot WHERE id = p_sinjali FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sinjali nuk u gjet.' USING ERRCODE = 'P0002';
  END IF;
  IF v_s.statusi <> 'HAPUR' THEN
    -- Idempotente: dy persona njeherazi, i dyti sheh vendimin e te parit.
    RETURN jsonb_build_object('statusi', v_s.statusi, 'kerkesa_id', v_s.kerkesa_id, 'ishte', true);
  END IF;

  IF p_pastrim THEN
    SELECT * INTO v_p FROM public.pajisjet_iot WHERE id = v_s.pajisja_id;
    SELECT * INTO v_dhoma FROM public.lokacionet WHERE id = v_p.lokacioni_id;
    -- Nese dhoma eshte tashme ne radhe, sinjali lidhet me ate kerkese (pa dublikate).
    SELECT k.id INTO v_kerkesa FROM public.kerkesat_pastrimit k
    WHERE k.burimi <> 'PASTRUES' AND k.dhoma_id = v_dhoma.id AND k.statusi IN ('ne_pritje', 'ne_proces')
    ORDER BY k.created_at
    LIMIT 1;
    IF v_kerkesa IS NOT NULL THEN
      v_ekzistonte := true;
    ELSE
      INSERT INTO public.kerkesat_pastrimit (dhoma, pershkrimi, prioriteti, pronari_id, burimi)
      VALUES (v_dhoma.kodi, public._m19_pershkrimi(v_p.lloji, v_s.demo), 'normal', auth.uid(), 'STAF')
      RETURNING id INTO v_kerkesa;
    END IF;
  END IF;

  UPDATE public.sinjalet_iot
  SET statusi = CASE WHEN p_pastrim THEN 'PASTRIM' ELSE 'INJORUAR' END,
      trajtuar_nga = auth.uid(), trajtuar_me = now(), kerkesa_id = v_kerkesa, shenim = v_shenim
  WHERE id = p_sinjali;

  RETURN jsonb_build_object(
    'statusi', CASE WHEN p_pastrim THEN 'PASTRIM' ELSE 'INJORUAR' END,
    'kerkesa_id', v_kerkesa, 'ekzistonte', v_ekzistonte, 'ishte', false
  );
END;
$$;

REVOKE ALL ON FUNCTION
  public._m19_pershkrimi(text, boolean),
  public.pajisjet_iot_lista(),
  public.regjistro_pajisjen_demo(uuid, text),
  public.caktivizo_pajisjen(uuid),
  public.dergo_sinjal_demo(uuid),
  public.sinjalet_iot_hapura(),
  public.trajto_sinjalin(uuid, boolean, text)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.pajisjet_iot_lista(),
  public.regjistro_pajisjen_demo(uuid, text),
  public.caktivizo_pajisjen(uuid),
  public.dergo_sinjal_demo(uuid),
  public.sinjalet_iot_hapura(),
  public.trajto_sinjalin(uuid, boolean, text)
TO authenticated;

COMMIT;
