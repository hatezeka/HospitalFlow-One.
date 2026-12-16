-- HospitalFlow One — pajisje IoT DEMO (M19)
--
-- KUJDES: keto NUK jane pajisje reale. Spitali nuk ka ende pajisje te lidhura.
-- Seed-i vendos tri pajisje DEMO (sapuni, koshi, peshqiret) ne kater dhomat e para,
-- qe rrjedha "sinjal → stafi konfirmon → pastrim" te mund te demonstrohet.
-- Sinjalet nuk krijohen ketu: i dergon administratori me dore nga aplikacioni.
--
-- Vepron vetem ne nje projekt demo (me llogarite @test.hf), si seed-et e tjera demo.
-- Idempotent: pajisjet ekzistuese nuk preken.

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE email LIKE '%@test.hf') THEN
    RAISE NOTICE 'Pa llogari demo (@test.hf): pajisjet DEMO nuk u vendosen.';
    RETURN;
  END IF;

  INSERT INTO public.pajisjet_iot (lokacioni_id, lloji, demo)
  SELECT d.id, t.lloji, true
  FROM (
    SELECT id FROM public.lokacionet WHERE lloji = 'DHOMA' AND aktiv ORDER BY kodi LIMIT 4
  ) d
  CROSS JOIN (VALUES ('SAPUNI'), ('KOSHI'), ('PESHQIRET')) AS t (lloji)
  ON CONFLICT (lokacioni_id, lloji) DO NOTHING;
END;
$$;

COMMIT;
