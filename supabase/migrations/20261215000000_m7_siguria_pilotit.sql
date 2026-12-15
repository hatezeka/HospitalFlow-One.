-- HospitalFlow One — M7: Siguria per pilotin e klinikes
--
-- Mbyll ne server ato qe PR #2 i hoqi vetem nga aplikacioni dhe forcon
-- kufizimet qe mungonin. Nuk fshin te dhena dhe nuk ndryshon tabela ekzistuese
-- pertej kufizimeve te reja.
--
-- Gjetjet e auditimit W00 qe mbyllen:
--   S-1  krijo_kerkese pranonte rolin PATIENT (cdo llogari e re merr PATIENT)
--   S-3  kerkesat_pastrimit: statusi/prioriteti pa CHECK, ndryshim i lire
--   S-5  kerko_termin nuk kontrollonte pronesine e kerkeses se lidhur
--   S-6  pacienti_etiketa pranonte ende tekst ne server
--   user_roles: shkrimi nga klienti mohohet ne menyre eksplicite
--
-- Kufizimet e reja jane NOT VALID: zbatohen per cdo rresht te ri ose te
-- ndryshuar, pa deshtuar per shkak te rreshtave te vjeter ne projektin live.
-- Pasi te kontrollohen rreshtat e vjeter, mund te validohen me
-- ALTER TABLE ... VALIDATE CONSTRAINT ... (shih supabase/README.md).

BEGIN;

-- ---------------------------------------------------------------
-- 1. user_roles: vetem lexim i rreshtit te vet nga aplikacioni
-- ---------------------------------------------------------------

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.user_roles FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------
-- 1b. Tabelat e M6: vetem SELECT per authenticated, asgje per anon
-- ---------------------------------------------------------------
-- m6 jepte SELECT, por nuk i hiqte te drejtat default qe Supabase u jep
-- roleve anon/authenticated per cdo tabele te re (gjetur nga testi T03).
-- RLS i bllokonte rreshtat, por mbrojtja nuk duhet te varet nga nje shtrese.

REVOKE ALL ON TABLE
  public.staff_profiles,
  public.doctor_schedules,
  public.appointments
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE
  public.staff_profiles,
  public.doctor_schedules,
  public.appointments
TO authenticated;

-- ---------------------------------------------------------------
-- 2. Pa te dhena pacientesh ne server (S-1, S-6)
-- ---------------------------------------------------------------

-- Kerkesat e reja nuk mund te kene me etikete pacienti.
ALTER TABLE public.service_requests
  DROP CONSTRAINT IF EXISTS sr_pa_te_dhena_pacienti;
ALTER TABLE public.service_requests
  ADD CONSTRAINT sr_pa_te_dhena_pacienti CHECK (pacienti_etiketa IS NULL) NOT VALID;

-- E njejta nenshkrim si ne m5 (aplikacioni ekzistues vazhdon te punoje),
-- por vetem stafi krijon kerkesa dhe p_pacienti injorohet.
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
  -- PATIENT u hoq: aplikacioni eshte vetem per personelin (PR #2).
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR', 'ADMIN']);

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
    NULL, btrim(p_pershkrimi),
    p_prioriteti, auth.uid(), p_idempotence
  )
  RETURNING * INTO v_kerkesa;

  PERFORM public._m5_historia(v_kerkesa.id, NULL, 'PENDING', 'Kërkesa u krijua');
  RETURN v_kerkesa;
END;
$$;

REVOKE ALL ON FUNCTION public.krijo_kerkese(text, text, text, text, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.krijo_kerkese(text, text, text, text, text, text, uuid) TO authenticated;

-- ---------------------------------------------------------------
-- 3. kerkesat_pastrimit: vlera te lejuara (S-3)
-- ---------------------------------------------------------------
-- Vlerat jane ato qe perdor aplikacioni (index.tsx, NewRequestScreen.tsx).

ALTER TABLE public.kerkesat_pastrimit DROP CONSTRAINT IF EXISTS kp_statusi_valid;
ALTER TABLE public.kerkesat_pastrimit
  ADD CONSTRAINT kp_statusi_valid
  CHECK (statusi IN ('ne_pritje', 'ne_proces', 'perfunduar')) NOT VALID;

ALTER TABLE public.kerkesat_pastrimit DROP CONSTRAINT IF EXISTS kp_prioriteti_valid;
ALTER TABLE public.kerkesat_pastrimit
  ADD CONSTRAINT kp_prioriteti_valid
  CHECK (prioriteti IN ('ulet', 'normal', 'larte')) NOT VALID;

ALTER TABLE public.kerkesat_pastrimit DROP CONSTRAINT IF EXISTS kp_dhoma_gjatesia;
ALTER TABLE public.kerkesat_pastrimit
  ADD CONSTRAINT kp_dhoma_gjatesia
  CHECK (char_length(btrim(dhoma)) BETWEEN 1 AND 30) NOT VALID;

ALTER TABLE public.kerkesat_pastrimit DROP CONSTRAINT IF EXISTS kp_pershkrimi_gjatesia;
ALTER TABLE public.kerkesat_pastrimit
  ADD CONSTRAINT kp_pershkrimi_gjatesia
  CHECK (char_length(btrim(pershkrimi)) BETWEEN 1 AND 500) NOT VALID;

-- Klienti nuk mund te ndryshoje kohen e krijimit ose pronarin; ndryshon vetem
-- statusin (U krye / Rihap) dhe fushat e kerkeses se vet.
REVOKE UPDATE ON TABLE public.kerkesat_pastrimit FROM authenticated;
GRANT UPDATE (dhoma, pershkrimi, prioriteti, statusi) ON TABLE public.kerkesat_pastrimit TO authenticated;

-- ---------------------------------------------------------------
-- 4. kerko_termin: kerkesa e lidhur duhet te jete e infermieres (S-5)
-- ---------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.kerko_termin(
  p_mjeku uuid, p_fillon timestamptz, p_arsyeja text, p_kerkesa uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id uuid;
  v_data date;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE']);

  IF NOT EXISTS (
    SELECT 1 FROM public.user_roles WHERE user_id = p_mjeku AND role::text = 'DOCTOR'
  ) THEN
    RAISE EXCEPTION 'Mjeku i zgjedhur nuk është i vlefshëm.' USING ERRCODE = 'P0001';
  END IF;

  IF p_kerkesa IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.service_requests r
    WHERE r.id = p_kerkesa
      AND (r.infermieri_id = auth.uid() OR r.krijuar_nga = auth.uid())
  ) THEN
    RAISE EXCEPTION 'Kjo kërkesë nuk është e caktuar për ty.' USING ERRCODE = '42501';
  END IF;

  v_data := (p_fillon AT TIME ZONE 'Europe/Belgrade')::date;

  IF NOT EXISTS (SELECT 1 FROM public.oret_e_lira(p_mjeku, v_data) o WHERE o.fillon_me = p_fillon) THEN
    RAISE EXCEPTION 'Kjo orë nuk është më e lirë. Zgjidh një orë tjetër.' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.appointments (mjeku_id, infermieri_id, fillon_me, mbaron_me, arsyeja, kerkesa_id)
  VALUES (p_mjeku, auth.uid(), p_fillon, p_fillon + interval '30 minutes', btrim(p_arsyeja), p_kerkesa)
  RETURNING id INTO v_id;

  RETURN v_id;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'Kjo orë sapo u zu nga dikush tjetër. Zgjidh një orë tjetër.' USING ERRCODE = 'P0001';
END;
$$;

REVOKE ALL ON FUNCTION public.kerko_termin(uuid, timestamptz, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.kerko_termin(uuid, timestamptz, text, uuid) TO authenticated;

COMMIT;
