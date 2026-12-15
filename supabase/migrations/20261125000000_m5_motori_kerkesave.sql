-- HospitalFlow One — M5 Rritja 1
-- Motori i perbashket i kerkesave: Infermier -> Mjek -> Infermier
--
-- KU EKZEKUTOHET: projekti Supabase i ekipit (fwyhswsastpisixfxvbi), miratuar
-- nga ekipi me 25.11.2026. Nuk prek tabelen kerkesat_pastrimit.
--
-- Parimet:
--  * Klienti mobil ka vetem leje SELECT (me RLS). Cdo krijim dhe
--    ndryshim statusi behet vetem permes funksioneve RPC me poshte.
--  * Cdo ndryshim statusi ruhet ne task_status_history.
--  * Vetem te dhena sintetike pacientesh.
--  * Aplikacioni nuk merr vendime klinike: ruan vetem ate qe
--    shkruajne profesionistet.

-- Shton rolin HEAD_NURSE ne tipin ekzistues app_role (nese ekziston).
-- Duhet te jete jashte transaksionit.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'app_role') THEN
    ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'HEAD_NURSE';
  END IF;
END
$$;

BEGIN;

-- ---------------------------------------------------------------
-- 1. Rolet
-- ---------------------------------------------------------------
-- Projekti ekzistues ka tashme public.user_roles (user_id, role app_role,
-- created_at) dhe trigger-in assign_default_role (cdo llogari e re = PATIENT).
-- Kjo pjese nuk e prek strukturen ekzistuese; e krijon tabelen vetem
-- ne nje projekt te ri.

CREATE TABLE IF NOT EXISTS public.user_roles (
  user_id    uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  role       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS m5_roli_im ON public.user_roles;
CREATE POLICY m5_roli_im
ON public.user_roles
FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()));

GRANT SELECT ON TABLE public.user_roles TO authenticated;

-- Roli i perdoruesit aktual (perdoret nga RLS dhe RPC).
CREATE OR REPLACE FUNCTION public.roli_im()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT role::text FROM public.user_roles WHERE user_id = auth.uid();
$$;

-- ---------------------------------------------------------------
-- 2. Tabelat e motorit te kerkesave
-- ---------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.service_requests (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kategoria          text NOT NULL,
  dhoma              text NOT NULL,
  shtrati            text,
  pacienti_etiketa   text,
  pershkrimi         text NOT NULL,
  prioriteti         text NOT NULL DEFAULT 'normal',
  statusi            text NOT NULL DEFAULT 'PENDING',
  krijuar_nga        uuid NOT NULL REFERENCES auth.users (id),
  infermieri_id      uuid REFERENCES auth.users (id),
  celesi_idempotence uuid UNIQUE,
  krijuar_me         timestamptz NOT NULL DEFAULT now(),
  perditesuar_me     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sr_kategoria_valid CHECK (kategoria IN (
    'asistence', 'levizje', 'kujdes_personal', 'shqetesim',
    'pajisje', 'sherbime', 'koordinim_mjekesor', 'tjeter'
  )),
  CONSTRAINT sr_prioriteti_valid CHECK (prioriteti IN ('ulet', 'normal', 'larte')),
  CONSTRAINT sr_statusi_valid CHECK (statusi IN (
    'PENDING', 'ACCEPTED', 'IN_PROGRESS', 'ESCALATED',
    'DOCTOR_RESPONDED', 'FOLLOW_UP', 'COMPLETED', 'CANCELLED'
  )),
  CONSTRAINT sr_dhoma_gjatesia CHECK (char_length(btrim(dhoma)) BETWEEN 1 AND 30),
  CONSTRAINT sr_shtrati_gjatesia CHECK (shtrati IS NULL OR char_length(shtrati) <= 20),
  CONSTRAINT sr_pacienti_gjatesia CHECK (pacienti_etiketa IS NULL OR char_length(pacienti_etiketa) <= 60),
  CONSTRAINT sr_pershkrimi_gjatesia CHECK (char_length(btrim(pershkrimi)) BETWEEN 3 AND 500),
  -- Pas pranimit kerkesa duhet te kete gjithmone infermier pergjegjes.
  CONSTRAINT sr_infermieri_pas_pranimit CHECK (
    statusi IN ('PENDING', 'CANCELLED') OR infermieri_id IS NOT NULL
  )
);

CREATE INDEX IF NOT EXISTS sr_statusi_idx ON public.service_requests (statusi, krijuar_me DESC);
CREATE INDEX IF NOT EXISTS sr_infermieri_idx ON public.service_requests (infermieri_id);
CREATE INDEX IF NOT EXISTS sr_krijuar_nga_idx ON public.service_requests (krijuar_nga);

CREATE TABLE IF NOT EXISTS public.task_status_history (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kerkesa_id     uuid NOT NULL REFERENCES public.service_requests (id) ON DELETE CASCADE,
  statusi_vjeter text,
  statusi_ri     text NOT NULL,
  aktori_id      uuid NOT NULL REFERENCES auth.users (id),
  shenim         text,
  ndodhur_me     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS tsh_kerkesa_idx ON public.task_status_history (kerkesa_id, ndodhur_me);

CREATE TABLE IF NOT EXISTS public.task_escalations (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kerkesa_id    uuid NOT NULL REFERENCES public.service_requests (id) ON DELETE CASCADE,
  infermieri_id uuid NOT NULL REFERENCES auth.users (id),
  mjeku_id      uuid NOT NULL REFERENCES auth.users (id),
  arsyeja       text NOT NULL,
  prioriteti    text NOT NULL,
  statusi       text NOT NULL DEFAULT 'PENDING_REVIEW',
  krijuar_me    timestamptz NOT NULL DEFAULT now(),
  pranuar_me    timestamptz,
  CONSTRAINT te_statusi_valid CHECK (statusi IN (
    'PENDING_REVIEW', 'ACCEPTED', 'RESPONDED', 'ACKNOWLEDGED'
  )),
  CONSTRAINT te_prioriteti_valid CHECK (prioriteti IN ('ulet', 'normal', 'larte')),
  CONSTRAINT te_arsyeja_gjatesia CHECK (char_length(btrim(arsyeja)) BETWEEN 5 AND 1000)
);

-- Nje kerkese mund te kete vetem nje eskalim te hapur njekohesisht.
CREATE UNIQUE INDEX IF NOT EXISTS te_nje_e_hapur_per_kerkese
ON public.task_escalations (kerkesa_id)
WHERE statusi IN ('PENDING_REVIEW', 'ACCEPTED', 'RESPONDED');

CREATE INDEX IF NOT EXISTS te_mjeku_idx ON public.task_escalations (mjeku_id, statusi);

CREATE TABLE IF NOT EXISTS public.doctor_responses (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  eskalimi_id uuid NOT NULL REFERENCES public.task_escalations (id) ON DELETE CASCADE,
  mjeku_id    uuid NOT NULL REFERENCES auth.users (id),
  kategoria   text NOT NULL,
  pergjigjja  text NOT NULL,
  versioni    integer NOT NULL DEFAULT 1,
  krijuar_me  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dr_kategoria_valid CHECK (kategoria IN (
    'rishikimi_perfundoi', 'nevojitet_info', 'vazhdim_infermieror',
    'mjeku_vjen', 'referim_specialist', 'koordinim_sherbimi', 'tjeter'
  )),
  CONSTRAINT dr_pergjigjja_gjatesia CHECK (char_length(btrim(pergjigjja)) BETWEEN 3 AND 2000),
  CONSTRAINT dr_versioni_unik UNIQUE (eskalimi_id, versioni)
);

CREATE TABLE IF NOT EXISTS public.response_acknowledgments (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pergjigjja_id uuid NOT NULL UNIQUE REFERENCES public.doctor_responses (id) ON DELETE CASCADE,
  infermieri_id uuid NOT NULL REFERENCES auth.users (id),
  konfirmuar_me timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------
-- 3. Row Level Security (vetem lexim; shkrimi vetem me RPC)
-- ---------------------------------------------------------------

ALTER TABLE public.service_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_escalations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctor_responses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.response_acknowledgments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS m5_sr_leximi ON public.service_requests;
CREATE POLICY m5_sr_leximi
ON public.service_requests
FOR SELECT TO authenticated
USING (
  krijuar_nga = (SELECT auth.uid())
  OR (SELECT public.roli_im()) IN ('NURSE', 'HEAD_NURSE', 'ADMIN')
  OR EXISTS (
    SELECT 1 FROM public.task_escalations e
    WHERE e.kerkesa_id = service_requests.id
      AND e.mjeku_id = (SELECT auth.uid())
  )
);

DROP POLICY IF EXISTS m5_tsh_leximi ON public.task_status_history;
CREATE POLICY m5_tsh_leximi
ON public.task_status_history
FOR SELECT TO authenticated
USING (
  EXISTS (SELECT 1 FROM public.service_requests r WHERE r.id = task_status_history.kerkesa_id)
);

DROP POLICY IF EXISTS m5_te_leximi ON public.task_escalations;
CREATE POLICY m5_te_leximi
ON public.task_escalations
FOR SELECT TO authenticated
USING (
  infermieri_id = (SELECT auth.uid())
  OR mjeku_id = (SELECT auth.uid())
  OR (SELECT public.roli_im()) IN ('NURSE', 'HEAD_NURSE', 'ADMIN')
);

DROP POLICY IF EXISTS m5_dr_leximi ON public.doctor_responses;
CREATE POLICY m5_dr_leximi
ON public.doctor_responses
FOR SELECT TO authenticated
USING (
  EXISTS (SELECT 1 FROM public.task_escalations e WHERE e.id = doctor_responses.eskalimi_id)
);

DROP POLICY IF EXISTS m5_ra_leximi ON public.response_acknowledgments;
CREATE POLICY m5_ra_leximi
ON public.response_acknowledgments
FOR SELECT TO authenticated
USING (
  EXISTS (SELECT 1 FROM public.doctor_responses d WHERE d.id = response_acknowledgments.pergjigjja_id)
);

REVOKE ALL ON TABLE
  public.service_requests,
  public.task_status_history,
  public.task_escalations,
  public.doctor_responses,
  public.response_acknowledgments
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE
  public.service_requests,
  public.task_status_history,
  public.task_escalations,
  public.doctor_responses,
  public.response_acknowledgments
TO authenticated;

-- ---------------------------------------------------------------
-- 4. Funksionet ndihmese (te brendshme)
-- ---------------------------------------------------------------

CREATE OR REPLACE FUNCTION public._m5_kerko_rolin(p_rolet text[])
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_roli text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Duhet të identifikohesh.' USING ERRCODE = '28000';
  END IF;

  SELECT role::text INTO v_roli FROM public.user_roles WHERE user_id = auth.uid();

  IF v_roli IS NULL OR NOT (v_roli = ANY (p_rolet)) THEN
    RAISE EXCEPTION 'Nuk ke leje për këtë veprim.' USING ERRCODE = '42501';
  END IF;

  RETURN v_roli;
END;
$$;

CREATE OR REPLACE FUNCTION public._m5_historia(
  p_kerkesa uuid, p_vjeter text, p_ri text, p_shenim text DEFAULT NULL
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  INSERT INTO public.task_status_history (kerkesa_id, statusi_vjeter, statusi_ri, aktori_id, shenim)
  VALUES (p_kerkesa, p_vjeter, p_ri, auth.uid(), p_shenim);
$$;

-- ---------------------------------------------------------------
-- 5. RPC — Krijimi i kerkeses (pacienti ose stafi)
-- ---------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.krijo_kerkese(
  p_kategoria   text,
  p_dhoma       text,
  p_pershkrimi  text,
  p_prioriteti  text DEFAULT 'normal',
  p_shtrati     text DEFAULT NULL,
  p_pacienti    text DEFAULT NULL,
  p_idempotence uuid DEFAULT NULL
)
RETURNS public.service_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_kerkesa public.service_requests;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['PATIENT', 'NURSE', 'HEAD_NURSE', 'DOCTOR', 'ADMIN']);

  -- Idempotence: nese i njejti celes dergohet perseri (p.sh. pas
  -- deshtimit te rrjetit), kthehet kerkesa ekzistuese pa dublikim.
  IF p_idempotence IS NOT NULL THEN
    SELECT * INTO v_kerkesa FROM public.service_requests
    WHERE celesi_idempotence = p_idempotence AND krijuar_nga = auth.uid();
    IF FOUND THEN
      RETURN v_kerkesa;
    END IF;
  END IF;

  INSERT INTO public.service_requests (
    kategoria, dhoma, shtrati, pacienti_etiketa, pershkrimi,
    prioriteti, krijuar_nga, celesi_idempotence
  )
  VALUES (
    p_kategoria, btrim(p_dhoma), NULLIF(btrim(p_shtrati), ''),
    NULLIF(btrim(p_pacienti), ''), btrim(p_pershkrimi),
    p_prioriteti, auth.uid(), p_idempotence
  )
  RETURNING * INTO v_kerkesa;

  PERFORM public._m5_historia(v_kerkesa.id, NULL, 'PENDING', 'Kërkesa u krijua');
  RETURN v_kerkesa;
END;
$$;

-- ---------------------------------------------------------------
-- 6. RPC — Infermieri: prano, fillo, perfundo
-- ---------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.prano_kerkesen(p_kerkesa uuid)
RETURNS public.service_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_kerkesa public.service_requests;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE']);

  -- Atomike: vetem nje infermier mund ta kaloje nga PENDING.
  UPDATE public.service_requests
  SET statusi = 'ACCEPTED', infermieri_id = auth.uid(), perditesuar_me = now()
  WHERE id = p_kerkesa AND statusi = 'PENDING' AND infermieri_id IS NULL
  RETURNING * INTO v_kerkesa;

  IF NOT FOUND THEN
    -- Idempotence: nese e ka pranuar tashme i njejti infermier.
    SELECT * INTO v_kerkesa FROM public.service_requests
    WHERE id = p_kerkesa AND infermieri_id = auth.uid() AND statusi = 'ACCEPTED';
    IF FOUND THEN
      RETURN v_kerkesa;
    END IF;
    RAISE EXCEPTION 'Kërkesa është pranuar nga dikush tjetër ose nuk është më në pritje.'
      USING ERRCODE = 'P0001';
  END IF;

  PERFORM public._m5_historia(p_kerkesa, 'PENDING', 'ACCEPTED');
  RETURN v_kerkesa;
END;
$$;

CREATE OR REPLACE FUNCTION public.fillo_kerkesen(p_kerkesa uuid)
RETURNS public.service_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_kerkesa public.service_requests;
  v_vjeter text;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE']);

  SELECT * INTO v_kerkesa FROM public.service_requests WHERE id = p_kerkesa FOR UPDATE;

  IF NOT FOUND OR v_kerkesa.infermieri_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Kjo kërkesë nuk është e caktuar për ty.' USING ERRCODE = '42501';
  END IF;

  IF v_kerkesa.statusi = 'IN_PROGRESS' THEN
    RETURN v_kerkesa;
  END IF;

  IF v_kerkesa.statusi NOT IN ('ACCEPTED', 'FOLLOW_UP') THEN
    RAISE EXCEPTION 'Kërkesa nuk mund të fillohet nga statusi %.', v_kerkesa.statusi
      USING ERRCODE = 'P0001';
  END IF;

  v_vjeter := v_kerkesa.statusi;

  UPDATE public.service_requests
  SET statusi = 'IN_PROGRESS', perditesuar_me = now()
  WHERE id = p_kerkesa
  RETURNING * INTO v_kerkesa;

  PERFORM public._m5_historia(p_kerkesa, v_vjeter, 'IN_PROGRESS');
  RETURN v_kerkesa;
END;
$$;

CREATE OR REPLACE FUNCTION public.perfundo_kerkesen(p_kerkesa uuid)
RETURNS public.service_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_kerkesa public.service_requests;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE']);

  SELECT * INTO v_kerkesa FROM public.service_requests WHERE id = p_kerkesa FOR UPDATE;

  IF NOT FOUND OR v_kerkesa.infermieri_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Kjo kërkesë nuk është e caktuar për ty.' USING ERRCODE = '42501';
  END IF;

  IF v_kerkesa.statusi = 'COMPLETED' THEN
    RETURN v_kerkesa;
  END IF;

  IF v_kerkesa.statusi <> 'IN_PROGRESS' THEN
    RAISE EXCEPTION 'Vetëm kërkesat në proces mund të përfundohen (statusi aktual: %).', v_kerkesa.statusi
      USING ERRCODE = 'P0001';
  END IF;

  -- Varesia: nuk perfundohet nese ka eskalim te hapur.
  IF EXISTS (
    SELECT 1 FROM public.task_escalations
    WHERE kerkesa_id = p_kerkesa AND statusi IN ('PENDING_REVIEW', 'ACCEPTED', 'RESPONDED')
  ) THEN
    RAISE EXCEPTION 'Kërkesa ka një eskalim të hapur te mjeku.' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.service_requests
  SET statusi = 'COMPLETED', perditesuar_me = now()
  WHERE id = p_kerkesa
  RETURNING * INTO v_kerkesa;

  PERFORM public._m5_historia(p_kerkesa, 'IN_PROGRESS', 'COMPLETED');
  RETURN v_kerkesa;
END;
$$;

-- ---------------------------------------------------------------
-- 7. RPC — Eskalimi te mjeku
-- ---------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.mjeket_e_disponueshem()
RETURNS TABLE (id uuid, emri text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE']);

  RETURN QUERY
  SELECT u.id, split_part(u.email, '@', 1)::text
  FROM public.user_roles r
  JOIN auth.users u ON u.id = r.user_id
  WHERE r.role::text = 'DOCTOR'
  ORDER BY 2;
END;
$$;

CREATE OR REPLACE FUNCTION public.eskalo_te_mjeku(
  p_kerkesa uuid, p_mjeku uuid, p_arsyeja text
)
RETURNS public.task_escalations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_kerkesa public.service_requests;
  v_eskalimi public.task_escalations;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE']);

  SELECT * INTO v_kerkesa FROM public.service_requests WHERE id = p_kerkesa FOR UPDATE;

  IF NOT FOUND OR v_kerkesa.infermieri_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Kjo kërkesë nuk është e caktuar për ty.' USING ERRCODE = '42501';
  END IF;

  IF v_kerkesa.statusi <> 'IN_PROGRESS' THEN
    RAISE EXCEPTION 'Vetëm kërkesat në proces mund të eskalohen (statusi aktual: %).', v_kerkesa.statusi
      USING ERRCODE = 'P0001';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = p_mjeku AND role::text = 'DOCTOR') THEN
    RAISE EXCEPTION 'Mjeku i zgjedhur nuk është i vlefshëm.' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.task_escalations (kerkesa_id, infermieri_id, mjeku_id, arsyeja, prioriteti)
  VALUES (p_kerkesa, auth.uid(), p_mjeku, btrim(p_arsyeja), v_kerkesa.prioriteti)
  RETURNING * INTO v_eskalimi;

  UPDATE public.service_requests
  SET statusi = 'ESCALATED', perditesuar_me = now()
  WHERE id = p_kerkesa;

  PERFORM public._m5_historia(p_kerkesa, 'IN_PROGRESS', 'ESCALATED', 'Eskaluar te mjeku');
  RETURN v_eskalimi;
END;
$$;

-- ---------------------------------------------------------------
-- 8. RPC — Mjeku: prano rishikimin, pergjigju
-- ---------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.mjeku_pranon_eskalimin(p_eskalimi uuid)
RETURNS public.task_escalations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_eskalimi public.task_escalations;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['DOCTOR']);

  SELECT * INTO v_eskalimi FROM public.task_escalations WHERE id = p_eskalimi FOR UPDATE;

  IF NOT FOUND OR v_eskalimi.mjeku_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Ky eskalim nuk është për ty.' USING ERRCODE = '42501';
  END IF;

  IF v_eskalimi.statusi = 'ACCEPTED' THEN
    RETURN v_eskalimi;
  END IF;

  IF v_eskalimi.statusi <> 'PENDING_REVIEW' THEN
    RAISE EXCEPTION 'Eskalimi nuk është më në pritje.' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.task_escalations
  SET statusi = 'ACCEPTED', pranuar_me = now()
  WHERE id = p_eskalimi
  RETURNING * INTO v_eskalimi;

  PERFORM public._m5_historia(v_eskalimi.kerkesa_id, 'ESCALATED', 'ESCALATED', 'Mjeku pranoi rishikimin');
  RETURN v_eskalimi;
END;
$$;

CREATE OR REPLACE FUNCTION public.mjeku_pergjigjet(
  p_eskalimi uuid, p_kategoria text, p_pergjigjja text
)
RETURNS public.doctor_responses
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_eskalimi public.task_escalations;
  v_pergjigjja public.doctor_responses;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['DOCTOR']);

  SELECT * INTO v_eskalimi FROM public.task_escalations WHERE id = p_eskalimi FOR UPDATE;

  IF NOT FOUND OR v_eskalimi.mjeku_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Ky eskalim nuk është për ty.' USING ERRCODE = '42501';
  END IF;

  IF v_eskalimi.statusi <> 'ACCEPTED' THEN
    RAISE EXCEPTION 'Prano fillimisht rishikimin para se të përgjigjesh.' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.doctor_responses (eskalimi_id, mjeku_id, kategoria, pergjigjja, versioni)
  VALUES (p_eskalimi, auth.uid(), p_kategoria, btrim(p_pergjigjja), 1)
  RETURNING * INTO v_pergjigjja;

  UPDATE public.task_escalations SET statusi = 'RESPONDED' WHERE id = p_eskalimi;

  UPDATE public.service_requests
  SET statusi = 'DOCTOR_RESPONDED', perditesuar_me = now()
  WHERE id = v_eskalimi.kerkesa_id;

  PERFORM public._m5_historia(v_eskalimi.kerkesa_id, 'ESCALATED', 'DOCTOR_RESPONDED', 'Mjeku u përgjigj');
  RETURN v_pergjigjja;
END;
$$;

-- ---------------------------------------------------------------
-- 9. RPC — Infermieri konfirmon pergjigjen
-- ---------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.infermieri_konfirmon(p_pergjigjja uuid)
RETURNS public.service_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_pergjigjja public.doctor_responses;
  v_eskalimi public.task_escalations;
  v_kerkesa public.service_requests;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE']);

  SELECT * INTO v_pergjigjja FROM public.doctor_responses WHERE id = p_pergjigjja;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Përgjigjja nuk u gjet.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_eskalimi FROM public.task_escalations WHERE id = v_pergjigjja.eskalimi_id FOR UPDATE;

  IF v_eskalimi.infermieri_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Kjo përgjigje nuk është për ty.' USING ERRCODE = '42501';
  END IF;

  IF v_eskalimi.statusi = 'ACKNOWLEDGED' THEN
    SELECT * INTO v_kerkesa FROM public.service_requests WHERE id = v_eskalimi.kerkesa_id;
    RETURN v_kerkesa;
  END IF;

  IF v_eskalimi.statusi <> 'RESPONDED' THEN
    RAISE EXCEPTION 'Përgjigjja nuk mund të konfirmohet tani.' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.response_acknowledgments (pergjigjja_id, infermieri_id)
  VALUES (p_pergjigjja, auth.uid());

  UPDATE public.task_escalations SET statusi = 'ACKNOWLEDGED' WHERE id = v_eskalimi.id;

  -- Konfirmimi NUK e shenon punen si te kryer: kerkesa kalon ne FOLLOW_UP
  -- dhe infermieri duhet ta vazhdoje dhe ta perfundoje vete.
  UPDATE public.service_requests
  SET statusi = 'FOLLOW_UP', perditesuar_me = now()
  WHERE id = v_eskalimi.kerkesa_id
  RETURNING * INTO v_kerkesa;

  PERFORM public._m5_historia(v_eskalimi.kerkesa_id, 'DOCTOR_RESPONDED', 'FOLLOW_UP', 'Infermieri konfirmoi përgjigjen');
  RETURN v_kerkesa;
END;
$$;

-- ---------------------------------------------------------------
-- 10. Emrat e stafit (per t'i shfaqur ne aplikacion)
-- ---------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.emrat_e_stafit(p_ids uuid[])
RETURNS TABLE (id uuid, emri text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR', 'ADMIN']);

  -- Kthen vetem emrat e stafit, kurre te pacienteve.
  RETURN QUERY
  SELECT u.id, split_part(u.email, '@', 1)::text
  FROM auth.users u
  JOIN public.user_roles r ON r.user_id = u.id
  WHERE u.id = ANY (p_ids)
    AND r.role::text IN ('NURSE', 'HEAD_NURSE', 'DOCTOR', 'ADMIN');
END;
$$;

-- ---------------------------------------------------------------
-- 11. Lejet e ekzekutimit
-- ---------------------------------------------------------------

REVOKE ALL ON FUNCTION public._m5_kerko_rolin(text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._m5_historia(uuid, text, text, text) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
  public.roli_im(),
  public.krijo_kerkese(text, text, text, text, text, text, uuid),
  public.prano_kerkesen(uuid),
  public.fillo_kerkesen(uuid),
  public.perfundo_kerkesen(uuid),
  public.mjeket_e_disponueshem(),
  public.eskalo_te_mjeku(uuid, uuid, text),
  public.mjeku_pranon_eskalimin(uuid),
  public.mjeku_pergjigjet(uuid, text, text),
  public.infermieri_konfirmon(uuid),
  public.emrat_e_stafit(uuid[])
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.roli_im(),
  public.krijo_kerkese(text, text, text, text, text, text, uuid),
  public.prano_kerkesen(uuid),
  public.fillo_kerkesen(uuid),
  public.perfundo_kerkesen(uuid),
  public.mjeket_e_disponueshem(),
  public.eskalo_te_mjeku(uuid, uuid, text),
  public.mjeku_pranon_eskalimin(uuid),
  public.mjeku_pergjigjet(uuid, text, text),
  public.infermieri_konfirmon(uuid),
  public.emrat_e_stafit(uuid[])
TO authenticated;

COMMIT;
