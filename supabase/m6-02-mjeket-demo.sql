-- HospitalFlow One — M6: mjeke testues per specialitetet e tjera
--
-- PARA KETIJ SKEDARI: krijo llogarite ne Authentication -> Users -> Add user
-- (Auto Confirm User aktiv): mjek2@test.hf ... mjek9@test.hf.
-- Emrat jane sintetike. Llogarite qe nuk ekzistojne thjesht anashkalohen.

BEGIN;

-- Roli DOCTOR (trigger-i i projektit u jep llogarive te reja rolin PATIENT).
UPDATE public.user_roles r
SET role = 'DOCTOR'::app_role
FROM auth.users u
WHERE u.id = r.user_id
  AND u.email IN ('mjek2@test.hf', 'mjek3@test.hf', 'mjek4@test.hf', 'mjek5@test.hf',
                  'mjek6@test.hf', 'mjek7@test.hf', 'mjek8@test.hf', 'mjek9@test.hf');

-- Profili: emri, mbiemri dhe specialiteti.
INSERT INTO public.staff_profiles (user_id, emri, mbiemri, specialiteti)
SELECT u.id, v.emri, v.mbiemri, v.specialiteti
FROM auth.users u
JOIN (VALUES
  ('mjek2@test.hf', 'Lirie', 'Berisha', 'dermatologji'),
  ('mjek3@test.hf', 'Agron', 'Shala', 'kardiologji'),
  ('mjek4@test.hf', 'Ilir', 'Rexhepi', 'neurologji'),
  ('mjek5@test.hf', 'Mimoza', 'Bytyqi', 'pediatri'),
  ('mjek6@test.hf', 'Driton', 'Avdiu', 'ortopedi'),
  ('mjek7@test.hf', 'Shqipe', 'Mustafa', 'interne'),
  ('mjek8@test.hf', 'Vjosa', 'Krasniqi', 'gjinekologji'),
  ('mjek9@test.hf', 'Gent', 'Musliu', 'orl')
) AS v(email, emri, mbiemri, specialiteti) ON v.email = u.email
ON CONFLICT (user_id) DO UPDATE
SET emri = EXCLUDED.emri, mbiemri = EXCLUDED.mbiemri, specialiteti = EXCLUDED.specialiteti;

-- Orari i punes: e hene - e premte, 08:00 - 15:00.
INSERT INTO public.doctor_schedules (mjeku_id, dita_javes, fillon, mbaron)
SELECT r.user_id, d, time '08:00', time '15:00'
FROM public.user_roles r
CROSS JOIN generate_series(1, 5) AS d
WHERE r.role::text = 'DOCTOR'
ON CONFLICT (mjeku_id, dita_javes) DO NOTHING;

COMMIT;
