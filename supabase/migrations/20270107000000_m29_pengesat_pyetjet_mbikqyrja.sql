-- =====================================================================
-- M29: hapi 6 i programit SMART (lokal, pa aplikim ne cloud pa miratim).
--
-- 1. Pengesat e dhomes: pastruesi ose stafi raporton nje problem te dhomes
--    (pajisje, uje, energji, dyer/dritare, tjeter). Nje pengese e hapur qe
--    "pengon" nuk lejon qe dhoma te dale "E gatshme": del "Me pengese".
--    Pa te dhena pacientesh; zgjidhet nga kryeinfermierja ose administratori.
-- 2. Pyetja jo urgjente e pacientit: lloji 'pyetje' (shenimi i detyrueshem)
--    shkon ne radhen e infermieres si kerkesat e tjera. Infermierja i pergjigjet
--    pacientit me tekst te dedikuar per pacientin; shenimet e brendshme te stafit
--    dhe komunikimi mjek-infermier nuk i shfaqen pacientit.
-- 3. Pasqyra e turnit per kryeinfermieren: vetem numra nga te dhenat ekzistuese,
--    pa afate te sajuara (vonesa = afati i vendosur nga stafi ka kaluar).
-- Idempotent.
-- =====================================================================

-- 1. Pengesat e dhomes ------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pengesat_e_dhomes (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dhoma_id        uuid NOT NULL REFERENCES public.lokacionet (id),
  lloji           text NOT NULL,
  pershkrimi      text NOT NULL,
  pengon          boolean NOT NULL DEFAULT true,
  raportuar_nga   uuid NOT NULL REFERENCES auth.users (id),
  raportuar_me    timestamptz NOT NULL DEFAULT now(),
  zgjidhur_nga    uuid REFERENCES auth.users (id),
  zgjidhur_me     timestamptz,
  shenimi_i_zgjidhjes text,
  CONSTRAINT pd_lloji CHECK (lloji IN ('PAJISJE', 'UJE', 'ENERGJI', 'DYER_DRITARE', 'TJETER')),
  CONSTRAINT pd_pershkrimi CHECK (char_length(btrim(pershkrimi)) BETWEEN 3 AND 300),
  CONSTRAINT pd_zgjidhja CHECK ((zgjidhur_nga IS NULL) = (zgjidhur_me IS NULL)),
  CONSTRAINT pd_shenimi CHECK (shenimi_i_zgjidhjes IS NULL OR char_length(shenimi_i_zgjidhjes) <= 300)
);
CREATE INDEX IF NOT EXISTS pd_te_hapura_idx ON public.pengesat_e_dhomes (dhoma_id) WHERE zgjidhur_me IS NULL;
ALTER TABLE public.pengesat_e_dhomes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.pengesat_e_dhomes FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.raporto_pengesen(p_dhoma uuid, p_lloji text, p_pershkrimi text, p_pengon boolean DEFAULT true)
RETURNS public.pengesat_e_dhomes
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.pengesat_e_dhomes;
  v_teksti text := btrim(coalesce(p_pershkrimi, ''));
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['CLEANER', 'NURSE', 'HEAD_NURSE', 'ADMIN']);
  IF NOT EXISTS (SELECT 1 FROM public.lokacionet WHERE id = p_dhoma AND lloji = 'DHOMA' AND aktiv) THEN
    RAISE EXCEPTION 'Dhoma nuk ekziston.' USING ERRCODE = 'P0001';
  END IF;
  IF p_lloji IS NULL OR p_lloji NOT IN ('PAJISJE', 'UJE', 'ENERGJI', 'DYER_DRITARE', 'TJETER') THEN
    RAISE EXCEPTION 'Lloj pengese i panjohur.' USING ERRCODE = 'P0001';
  END IF;
  IF char_length(v_teksti) NOT BETWEEN 3 AND 300 THEN
    RAISE EXCEPTION 'Përshkruaj pengesën (3–300 shkronja).' USING ERRCODE = 'P0001';
  END IF;
  -- E njejta pengese e hapur nuk dyfishohet nga shtypja e perseritur.
  SELECT * INTO v FROM public.pengesat_e_dhomes
  WHERE dhoma_id = p_dhoma AND lloji = p_lloji AND pershkrimi = v_teksti AND zgjidhur_me IS NULL
  LIMIT 1;
  IF FOUND THEN
    RETURN v;
  END IF;
  INSERT INTO public.pengesat_e_dhomes (dhoma_id, lloji, pershkrimi, pengon, raportuar_nga)
  VALUES (p_dhoma, p_lloji, v_teksti, coalesce(p_pengon, true), auth.uid())
  RETURNING * INTO v;
  RETURN v;
END;
$$;

CREATE OR REPLACE FUNCTION public.zgjidh_pengesen(p_pengesa uuid, p_shenimi text DEFAULT NULL)
RETURNS public.pengesat_e_dhomes
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.pengesat_e_dhomes;
  v_shenimi text := NULLIF(btrim(coalesce(p_shenimi, '')), '');
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['HEAD_NURSE', 'ADMIN']);
  SELECT * INTO v FROM public.pengesat_e_dhomes WHERE id = p_pengesa FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pengesa nuk ekziston.' USING ERRCODE = 'P0001';
  END IF;
  IF v.zgjidhur_me IS NOT NULL THEN
    RETURN v;
  END IF;
  IF v_shenimi IS NOT NULL AND char_length(v_shenimi) > 300 THEN
    RAISE EXCEPTION 'Shënimi mund të ketë deri në 300 shkronja.' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.pengesat_e_dhomes
  SET zgjidhur_nga = auth.uid(), zgjidhur_me = now(), shenimi_i_zgjidhjes = v_shenimi
  WHERE id = p_pengesa RETURNING * INTO v;
  RETURN v;
END;
$$;

CREATE OR REPLACE FUNCTION public.pengesat_e_hapura(p_dhoma uuid DEFAULT NULL)
RETURNS TABLE (
  id uuid, dhoma_id uuid, dhoma text, lloji text, pershkrimi text, pengon boolean,
  raportuar_nga text, raportuar_me timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['CLEANER', 'NURSE', 'HEAD_NURSE', 'DOCTOR', 'ADMIN']);
  RETURN QUERY
  SELECT p.id, p.dhoma_id, l.kodi, p.lloji, p.pershkrimi, p.pengon,
         public._m10_emri_i_plote(p.raportuar_nga), p.raportuar_me
  FROM public.pengesat_e_dhomes p
  JOIN public.lokacionet l ON l.id = p.dhoma_id
  WHERE p.zgjidhur_me IS NULL AND (p_dhoma IS NULL OR p.dhoma_id = p_dhoma)
  ORDER BY p.pengon DESC, p.raportuar_me;
END;
$$;

-- Statusi i dhomes: "Me pengese" ne vend te "E gatshme" kur ka pengese te hapur.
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
           WHEN EXISTS (
             SELECT 1 FROM public.pengesat_e_dhomes pd
             WHERE pd.dhoma_id = l.id AND pd.pengon AND pd.zgjidhur_me IS NULL
           ) THEN 'ME_PENGESE'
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

-- 2. Pyetja e pacientit dhe pergjigjja per pacientin -----------------------
ALTER TABLE public.service_requests DROP CONSTRAINT IF EXISTS sr_lloji_pacientit_valid;
ALTER TABLE public.service_requests
  ADD CONSTRAINT sr_lloji_pacientit_valid CHECK (
    (burimi = 'PACIENT') = (lloji_pacientit IS NOT NULL)
    AND (lloji_pacientit IS NULL OR lloji_pacientit IN
      ('ndihme', 'uje', 'levizje', 'higjiene', 'pastrim', 'shqetesim', 'urgjent', 'pyetje'))
    AND (burimi = 'STAF' OR hospitalizimi_id IS NOT NULL)
  );

ALTER TABLE public.service_requests ADD COLUMN IF NOT EXISTS pergjigjja_per_pacientin text;
ALTER TABLE public.service_requests ADD COLUMN IF NOT EXISTS pergjigjur_pacientit_nga uuid REFERENCES auth.users (id);
ALTER TABLE public.service_requests ADD COLUMN IF NOT EXISTS pergjigjur_pacientit_me timestamptz;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sr_pergjigjja_per_pacientin') THEN
    ALTER TABLE public.service_requests ADD CONSTRAINT sr_pergjigjja_per_pacientin CHECK (
      (pergjigjja_per_pacientin IS NULL OR (burimi = 'PACIENT' AND char_length(pergjigjja_per_pacientin) BETWEEN 3 AND 300))
      AND ((pergjigjja_per_pacientin IS NULL) = (pergjigjur_pacientit_me IS NULL))
    );
  END IF;
END $$;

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
    ('shqetesim', 'shqetesim', 'Pacienti raporton një shqetësim'),
    ('pyetje', 'asistence', 'Pacienti ka një pyetje jo urgjente')
  ) AS x (lloji, kategoria, titulli)
  WHERE x.lloji = p_lloji;

  IF v_kategoria IS NULL THEN
    RAISE EXCEPTION 'Lloj kërkese i panjohur.' USING ERRCODE = 'P0001';
  END IF;

  IF p_lloji = 'pyetje' AND (v_shenim IS NULL OR char_length(v_shenim) < 3) THEN
    RAISE EXCEPTION 'Shkruaj pyetjen (3–300 shkronja).' USING ERRCODE = 'P0001';
  END IF;

  IF v_shenim IS NOT NULL AND char_length(v_shenim) > 300 THEN
    RAISE EXCEPTION 'Shënimi mund të ketë deri në 300 shkronja.' USING ERRCODE = 'P0001';
  END IF;

  IF p_idempotence IS NOT NULL THEN
    SELECT id INTO v_id FROM public.service_requests
    WHERE celesi_idempotence = p_idempotence AND krijuar_nga = auth.uid();
    IF FOUND THEN
      RETURN jsonb_build_object('id', v_id, 'ekzistonte', true);
    END IF;
  END IF;

  -- E njejta kerkese ende ne pritje nuk dyfishohet; pyetjet jane tekste te ndryshme.
  IF p_lloji <> 'pyetje' THEN
    SELECT id INTO v_id FROM public.service_requests
    WHERE hospitalizimi_id = v_h.id AND burimi = 'PACIENT'
      AND lloji_pacientit = p_lloji AND statusi = 'PENDING'
    LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object('id', v_id, 'ekzistonte', true);
    END IF;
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

CREATE OR REPLACE FUNCTION public.pergjigju_pacientit(p_kerkesa uuid, p_teksti text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.service_requests;
  v_teksti text := btrim(coalesce(p_teksti, ''));
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE']);
  SELECT * INTO v FROM public.service_requests WHERE id = p_kerkesa FOR UPDATE;
  IF NOT FOUND OR v.burimi <> 'PACIENT' THEN
    RAISE EXCEPTION 'Përgjigjja shkon vetëm te kërkesat e pacientit.' USING ERRCODE = 'P0001';
  END IF;
  IF v.statusi = 'CANCELLED' THEN
    RAISE EXCEPTION 'Pacienti e ka anuluar këtë kërkesë.' USING ERRCODE = 'P0001';
  END IF;
  IF char_length(v_teksti) NOT BETWEEN 3 AND 300 THEN
    RAISE EXCEPTION 'Shkruaj përgjigjen (3–300 shkronja).' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.service_requests
  SET pergjigjja_per_pacientin = v_teksti, pergjigjur_pacientit_nga = auth.uid(), pergjigjur_pacientit_me = now(),
      perditesuar_me = now()
  WHERE id = p_kerkesa;
END;
$$;

-- Pacienti sheh vetem pergjigjen e shkruar per te, kurre shenimet e stafit.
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
  pergjigjur_me timestamptz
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
    r.pergjigjur_pacientit_me
  FROM public.service_requests r
  WHERE r.hospitalizimi_id = v_h.id AND r.krijuar_nga = auth.uid() AND r.burimi = 'PACIENT'
  ORDER BY r.krijuar_me DESC
  LIMIT 50;
END;
$$;

-- 3. Pasqyra e turnit per kryeinfermieren ------------------------------------
CREATE OR REPLACE FUNCTION public.pasqyra_e_turnit()
RETURNS TABLE (
  kerkesa_pa_infermiere integer,
  urgjente_te_hapura integer,
  te_eskaluara integer,
  pret_konfirmim integer,
  detyra_me_afat_te_kaluar integer,
  detyra_te_pakryera_sot integer,
  dorezime_te_hapura integer,
  pengesa_te_hapura integer,
  konsultime_te_hapura integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['HEAD_NURSE']);
  RETURN QUERY
  SELECT
    (SELECT count(*) FROM public.service_requests WHERE statusi = 'PENDING' AND infermieri_id IS NULL)::integer,
    (SELECT count(*) FROM public.service_requests
      WHERE statusi NOT IN ('COMPLETED', 'CANCELLED') AND lloji_pacientit = 'urgjent')::integer,
    (SELECT count(*) FROM public.service_requests WHERE statusi = 'ESCALATED')::integer,
    (SELECT count(*) FROM public.service_requests WHERE statusi = 'DOCTOR_RESPONDED')::integer,
    (SELECT count(*) FROM public.detyrat_e_kujdesit
      WHERE statusi IN ('KRIJUAR', 'PRANUAR') AND afati IS NOT NULL AND afati < now())::integer,
    (SELECT count(*) FROM public.detyrat_e_kujdesit
      WHERE statusi = 'NUK_U_KRYE' AND mbyllur_me >= date_trunc('day', now()))::integer,
    (SELECT count(*) FROM public.dorezimet_e_nderrimit WHERE pranuar_me IS NULL)::integer,
    (SELECT count(*) FROM public.pengesat_e_dhomes WHERE zgjidhur_me IS NULL)::integer,
    (SELECT count(*) FROM public.konsultimet WHERE statusi IN ('KERKUAR', 'PRANUAR'))::integer;
END;
$$;

REVOKE ALL ON FUNCTION
  public.raporto_pengesen(uuid, text, text, boolean),
  public.zgjidh_pengesen(uuid, text),
  public.pengesat_e_hapura(uuid),
  public.dhomat_me_status(),
  public.pacienti_kerkon(text, text, uuid),
  public.pergjigju_pacientit(uuid, text),
  public.kerkesat_e_mia_si_pacient(),
  public.pasqyra_e_turnit()
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  public.raporto_pengesen(uuid, text, text, boolean),
  public.zgjidh_pengesen(uuid, text),
  public.pengesat_e_hapura(uuid),
  public.dhomat_me_status(),
  public.pacienti_kerkon(text, text, uuid),
  public.pergjigju_pacientit(uuid, text),
  public.kerkesat_e_mia_si_pacient(),
  public.pasqyra_e_turnit()
TO authenticated;
