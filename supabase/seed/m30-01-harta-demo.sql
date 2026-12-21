-- HospitalFlow One — graf navigimi DEMO (M30)
--
-- KUJDES: ky NUK eshte grafi i nje spitali real. Per cdo spital qe ka skeme kati (M18) dhe
-- ende asnje version harte, krijohet versioni 1 nga skema: nje nyje per dhome, korridori ne
-- mes, ashensori dhe shkallet ne fillim, hyrja ne katin me te ulet. Te gjitha distancat jane
-- DEMO (`demo = true`) dhe aplikacioni e shfaq rrugen me etiketen DEMO. Administratori i
-- zevendeson me matje reale ne ndertuesin e hartes dhe publikon version te ri.
-- Publikohet vetem nese kontrolli i grafit nuk ka gabime. Idempotent.

BEGIN;

DO $$
DECLARE
  s record;
  v uuid;
  r jsonb;
BEGIN
  FOR s IN
    SELECT l.id FROM public.lokacionet l
    WHERE l.lloji = 'SPITALI' AND l.aktiv
      AND NOT EXISTS (SELECT 1 FROM public.harta_versionet hv WHERE hv.spitali_id = l.id)
      AND EXISTS (SELECT 1 FROM public.planimetria p WHERE public._m30_paraardhesi(p.lokacioni_id, 'SPITALI') = l.id)
  LOOP
    INSERT INTO public.harta_versionet (spitali_id, numri, shenimi)
    VALUES (s.id, 1, 'DEMO: graf i gjeneruar nga skema, distanca të supozuara')
    RETURNING id INTO v;
    PERFORM public._m30_gjenero_demo(v);
    r := public._m30_kontrollo(v);
    IF jsonb_array_length(r -> 'gabimet') = 0 THEN
      UPDATE public.harta_versionet
      SET statusi = 'PUBLIKUAR', validuar_me = now(), publikuar_me = now(), paralajmerimet = r -> 'paralajmerimet'
      WHERE id = v;
      PERFORM public._m30_ruaj_dhomat(v, s.id);
    ELSE
      UPDATE public.harta_versionet SET statusi = 'VALIDIMI_DESHTOI', gabimet = r -> 'gabimet' WHERE id = v;
    END IF;
  END LOOP;
END;
$$;

COMMIT;
