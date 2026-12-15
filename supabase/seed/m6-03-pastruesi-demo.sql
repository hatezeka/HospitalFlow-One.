-- HospitalFlow One — llogari testuese per personelin e pastrimit
--
-- Perdor llogarine pastrues1@test.hf nese ekziston; perndryshe llogarine e vjeter
-- pacient1@test.hf (aplikacioni nuk ka me rol pacienti, keshtu qe kthehet ne pastrues).
-- Emri eshte sintetik.

BEGIN;

UPDATE public.user_roles r
SET role = 'CLEANER'::app_role
FROM auth.users u
WHERE u.id = r.user_id AND u.email IN ('pastrues1@test.hf', 'pacient1@test.hf');

INSERT INTO public.staff_profiles (user_id, emri, mbiemri, specialiteti)
SELECT u.id, 'Drita', 'Morina', NULL
FROM auth.users u
WHERE u.email IN ('pastrues1@test.hf', 'pacient1@test.hf')
ON CONFLICT (user_id) DO NOTHING;

COMMIT;
