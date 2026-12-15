-- HospitalFlow One — M8: Anulimi i kerkesave (M5) dhe i termineve (M6)
--
-- Statusi CANCELLED ekzistonte ne skemen e M5 dhe M6, por asnje funksion nuk
-- e perdorte. Ky migrim shton dy RPC me rregulla te qarta, me arsye te
-- detyrueshme dhe gjurme ne historik. Nuk fshin asnje rresht.
--
-- Kush anulon nje kerkese (service_requests):
--   * krijuesi, derisa kerkesa eshte PENDING (p.sh. u krijua gabimisht);
--   * infermieri pergjegjes, ne ACCEPTED / IN_PROGRESS / FOLLOW_UP;
--   * kryeinfermierja (HEAD_NURSE), ne cdo status aktiv pa eskalim te hapur.
-- Nuk anulohet: COMPLETED, ose kur eskalimi te mjeku eshte i hapur (rrjedha
-- me mjekun perfundon fillimisht, njesoj si per perfundimin).
--
-- Kush anulon nje termin (appointments):
--   * infermierja qe e kerkoi, ne REQUESTED ose ACCEPTED;
--   * mjeku, ne ACCEPTED (per REQUESTED perdor "Refuzo");
--   vetem para mbarimit te terminit. Ora lirohet menjehere per te tjeret.

BEGIN;

-- Kush e anuloi terminin (gjurmueshmeria).
ALTER TABLE public.appointments
  ADD COLUMN IF NOT EXISTS anuluar_nga uuid REFERENCES auth.users (id);

-- ---------------------------------------------------------------
-- 1. Anulimi i kerkeses
-- ---------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.anulo_kerkesen(p_kerkesa uuid, p_arsyeja text)
RETURNS public.service_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_roli text;
  v_kerkesa public.service_requests;
  v_vjeter text;
  v_lejohet boolean;
BEGIN
  v_roli := public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR', 'ADMIN']);

  IF char_length(btrim(coalesce(p_arsyeja, ''))) NOT BETWEEN 3 AND 300 THEN
    RAISE EXCEPTION 'Shkruaj arsyen e anulimit (3–300 shkronja).' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_kerkesa FROM public.service_requests WHERE id = p_kerkesa FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Kjo kërkesë nuk është e caktuar për ty.' USING ERRCODE = '42501';
  END IF;

  -- Idempotence: thirrja e perseritur nuk ben asgje.
  IF v_kerkesa.statusi = 'CANCELLED' THEN
    RETURN v_kerkesa;
  END IF;

  IF v_kerkesa.statusi = 'COMPLETED' THEN
    RAISE EXCEPTION 'Kërkesa e përfunduar nuk mund të anulohet.' USING ERRCODE = 'P0001';
  END IF;

  IF v_kerkesa.statusi IN ('ESCALATED', 'DOCTOR_RESPONDED') OR EXISTS (
    SELECT 1 FROM public.task_escalations
    WHERE kerkesa_id = p_kerkesa AND statusi IN ('PENDING_REVIEW', 'ACCEPTED', 'RESPONDED')
  ) THEN
    RAISE EXCEPTION 'Kërkesa ka një eskalim të hapur te mjeku.' USING ERRCODE = 'P0001';
  END IF;

  v_lejohet :=
    (v_kerkesa.statusi = 'PENDING' AND v_kerkesa.krijuar_nga = auth.uid())
    OR (v_kerkesa.infermieri_id = auth.uid()
        AND v_kerkesa.statusi IN ('ACCEPTED', 'IN_PROGRESS', 'FOLLOW_UP'))
    OR (v_roli = 'HEAD_NURSE'
        AND v_kerkesa.statusi IN ('PENDING', 'ACCEPTED', 'IN_PROGRESS', 'FOLLOW_UP'));

  IF NOT v_lejohet THEN
    RAISE EXCEPTION 'Nuk ke leje ta anulosh këtë kërkesë.' USING ERRCODE = '42501';
  END IF;

  v_vjeter := v_kerkesa.statusi;

  UPDATE public.service_requests
  SET statusi = 'CANCELLED', perditesuar_me = now()
  WHERE id = p_kerkesa
  RETURNING * INTO v_kerkesa;

  PERFORM public._m5_historia(p_kerkesa, v_vjeter, 'CANCELLED', 'Anuluar: ' || btrim(p_arsyeja));
  RETURN v_kerkesa;
END;
$$;

-- ---------------------------------------------------------------
-- 2. Anulimi i terminit
-- ---------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.anulo_terminin(p_termin uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_termini public.appointments;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR']);

  SELECT * INTO v_termini FROM public.appointments WHERE id = p_termin FOR UPDATE;
  IF NOT FOUND
     OR (v_termini.infermieri_id IS DISTINCT FROM auth.uid()
         AND v_termini.mjeku_id IS DISTINCT FROM auth.uid()) THEN
    RAISE EXCEPTION 'Ky termin nuk është i yti.' USING ERRCODE = '42501';
  END IF;

  IF v_termini.statusi = 'CANCELLED' THEN
    RETURN;
  END IF;

  IF v_termini.statusi = 'DECLINED' THEN
    RAISE EXCEPTION 'Termini është refuzuar tashmë.' USING ERRCODE = 'P0001';
  END IF;

  IF v_termini.mbaron_me <= now() THEN
    RAISE EXCEPTION 'Termini ka kaluar dhe nuk mund të anulohet.' USING ERRCODE = 'P0001';
  END IF;

  -- Mjeku (qe nuk eshte edhe infermierja e terminit) anulon vetem terminet e pranuara.
  IF v_termini.infermieri_id IS DISTINCT FROM auth.uid() AND v_termini.statusi = 'REQUESTED' THEN
    RAISE EXCEPTION 'Për kërkesat në pritje përdor „Refuzo“.' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.appointments
  SET statusi = 'CANCELLED', vendosur_me = now(), anuluar_nga = auth.uid()
  WHERE id = p_termin;
END;
$$;

REVOKE ALL ON FUNCTION
  public.anulo_kerkesen(uuid, text),
  public.anulo_terminin(uuid)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.anulo_kerkesen(uuid, text),
  public.anulo_terminin(uuid)
TO authenticated;

COMMIT;
