-- HospitalFlow One — barnatorja DEMO (M35)
--
-- Lista e stokut eshte SHEMBULL (demo = true): nuk eshte stoku i nje barnatoreje reale dhe
-- nuk eshte katalog i licencuar barnash. Aplikacioni nuk sugjeron barna dhe nuk kontrollon
-- alergji ose nderveprime. Barnatorja e ndryshon listen vete; ruajtja e heq shenjen DEMO.
-- Llogaria farmacist1@test.hf (nese ekziston) merr rolin PHARMACIST, emer sintetik dhe
-- licence DEMO nga Oda e Farmacisteve (numer i shpikur, jo licence reale).

BEGIN;

INSERT INTO public.barnat_e_stokut (emri, forma, njesia, sasia, minimumi, demo)
SELECT v.emri, v.forma, v.njesia, v.sasia, v.minimumi, true
FROM (VALUES
  ('Paracetamol 500 mg', 'tabletë', 'copë', 400, 100),
  ('Ibuprofen 400 mg', 'tabletë', 'copë', 250, 80),
  ('Amoksicilinë 500 mg', 'kapsulë', 'copë', 120, 60),
  ('Omeprazol 20 mg', 'kapsulë', 'copë', 40, 50),
  ('Solucion fiziologjik 0,9%', 'infuzion', 'shishe 500 ml', 60, 30),
  ('Glukozë 5%', 'infuzion', 'shishe 500 ml', 8, 20)
) AS v (emri, forma, njesia, sasia, minimumi)
WHERE NOT EXISTS (SELECT 1 FROM public.barnat_e_stokut);

UPDATE public.user_roles r
SET role = 'PHARMACIST'::public.app_role
FROM auth.users u
WHERE u.id = r.user_id AND u.email = 'farmacist1@test.hf';

INSERT INTO public.staff_profiles (user_id, emri, mbiemri, specialiteti)
SELECT u.id, 'Fjolla', 'Krasniqi', NULL
FROM auth.users u
WHERE u.email = 'farmacist1@test.hf'
ON CONFLICT (user_id) DO NOTHING;

INSERT INTO public.licencat_profesionale (user_id, oda, numri, vlen_deri, demo)
SELECT u.id, 'ODA_E_FARMACISTEVE', 'DEMO-FARMACIST1', ((now() AT TIME ZONE 'Europe/Belgrade')::date + 180), true
FROM auth.users u
JOIN public.user_roles r ON r.user_id = u.id AND r.role::text = 'PHARMACIST'
WHERE u.email = 'farmacist1@test.hf'
ON CONFLICT (user_id) DO UPDATE
  SET oda = EXCLUDED.oda, numri = EXCLUDED.numri, vlen_deri = EXCLUDED.vlen_deri
  WHERE public.licencat_profesionale.demo;

COMMIT;
