-- HospitalFlow One — recepsioni DEMO (M33)
--
-- Sherbimet dhe cmimet jane SHEMBUJ (demo = true): nuk jane cmime te nje klinike reale.
-- Administratori i zevendeson te "Spitali -> Klinika dhe çmimet"; ruajtja e heq shenjen DEMO.
-- Llogaria recepsionist1@test.hf (nese ekziston) merr rolin RECEPTIONIST; emri eshte sintetik.

BEGIN;

INSERT INTO public.sherbimet_e_klinikes (emri, cmimi, demo)
SELECT v.emri, v.cmimi, true
FROM (VALUES
  ('Vizitë e parë', 30.00),
  ('Kontroll', 20.00),
  ('Ultrazë', 25.00),
  ('EKG', 15.00),
  ('Konsultë specialistike', 40.00)
) AS v (emri, cmimi)
WHERE NOT EXISTS (SELECT 1 FROM public.sherbimet_e_klinikes);

UPDATE public.user_roles r
SET role = 'RECEPTIONIST'::public.app_role
FROM auth.users u
WHERE u.id = r.user_id AND u.email = 'recepsionist1@test.hf';

INSERT INTO public.staff_profiles (user_id, emri, mbiemri, specialiteti)
SELECT u.id, 'Era', 'Berisha', NULL
FROM auth.users u
WHERE u.email = 'recepsionist1@test.hf'
ON CONFLICT (user_id) DO NOTHING;

COMMIT;
