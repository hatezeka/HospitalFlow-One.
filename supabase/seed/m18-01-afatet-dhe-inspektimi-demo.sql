-- HospitalFlow One — vlera DEMO per afatet dhe inspektimin (M18)
--
-- KUJDES: keto NUK jane afate te nje protokolli spitalor. Jane vlera te shpikura qe
-- rrjedha (kerkesa e vonuar → kryeinfermierja e sheh) te mund te demonstrohet.
-- Cdo rresht ka `demo = true`; aplikacioni e shfaq me etiketen DEMO. Kur
-- kryeinfermierja ruan vleren reale nga ekrani "Rregullat", `demo` behet false.
-- Vlerat qe jane vendosur tashme nga stafi (demo = false) nuk preken.
--
-- Vepron vetem ne nje projekt demo (me llogarite @test.hf), si seed-et e tjera demo;
-- ne nje databaze tjeter nuk ndez asnje afat. Idempotent.

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE email LIKE '%@test.hf') THEN
    RAISE NOTICE 'Pa llogari demo (@test.hf): afatet DEMO nuk u vendosen.';
    RETURN;
  END IF;

  INSERT INTO public.rregullat_e_eskalimit (kategoria, minuta, aktiv, demo)
  VALUES
    ('asistence', 10, true, true),
    ('shqetesim', 15, true, true),
    ('levizje', 20, true, true),
    ('kujdes_personal', 20, true, true),
    ('pajisje', 30, true, true),
    ('koordinim_mjekesor', 30, true, true),
    ('sherbime', 60, true, true),
    ('tjeter', 60, true, true)
  ON CONFLICT (kategoria) DO UPDATE
    SET minuta = EXCLUDED.minuta, aktiv = EXCLUDED.aktiv, demo = true, perditesuar_me = now()
    WHERE public.rregullat_e_eskalimit.demo;

  -- Inspektimi pas pastrimit (D-8): i ndezur si DEMO, qe hapi "Per inspektim" te shihet.
  -- Spitali vendos nese e do; fikja ose ndezja nga aplikacioni e heq shenjen DEMO.
  INSERT INTO public.cilesimet_e_spitalit (celesi, aktiv, demo)
  VALUES ('inspektimi_pas_pastrimit', true, true)
  ON CONFLICT (celesi) DO NOTHING;
END;
$$;

COMMIT;
