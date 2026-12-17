-- HospitalFlow One — licenca DEMO per llogarite test (M22)
--
-- KUJDES: keto NUK jane licenca reale te Odes. Jane numra te shpikur (DEMO-...)
-- qe llogarite demo te mjekeve dhe infermiereve te mund te hyjne pas M22.
-- Cdo rresht ka `demo = true`; aplikacioni e shfaq me etiketen DEMO. Kur
-- administratori ruan licencen reale nga ekrani "Licencat", `demo` behet false.
-- Licencat e vendosura nga administratori (demo = false) nuk preken.
--
-- Vepron vetem ne nje projekt demo (me llogarite @test.hf), si seed-et e tjera demo;
-- ne nje databaze tjeter nuk krijon asnje licence. Idempotent.

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE email LIKE '%@test.hf') THEN
    RAISE NOTICE 'Pa llogari demo (@test.hf): licencat DEMO nuk u vendosen.';
    RETURN;
  END IF;

  INSERT INTO public.licencat_profesionale (user_id, oda, numri, vlen_deri, demo)
  SELECT u.id,
         public._m22_oda_e_rolit(r.role::text),
         'DEMO-' || upper(split_part(u.email, '@', 1)),
         ((now() AT TIME ZONE 'Europe/Belgrade')::date + 180),
         true
  FROM auth.users u
  JOIN public.user_roles r ON r.user_id = u.id
  WHERE u.email LIKE '%@test.hf'
    AND public._m22_oda_e_rolit(r.role::text) IS NOT NULL
  ON CONFLICT (user_id) DO UPDATE
    SET oda = EXCLUDED.oda, numri = EXCLUDED.numri, vlen_deri = EXCLUDED.vlen_deri
    WHERE public.licencat_profesionale.demo;
END;
$$;

COMMIT;
