-- HospitalFlow One — struktura SINTETIKE e spitalit per demonstrim (M13 / N1)
--
-- Nje spital fiktiv: 1 ndertese, 3 kate, 5 reparte, 22 dhoma. Emrat, kodet dhe
-- udhezimet jane te shpikura; nuk perfaqesojne asnje spital real dhe asnje plan real.
-- Idempotent: ekzekutimi i dyte nuk shton asgje.

BEGIN;

CREATE OR REPLACE FUNCTION pg_temp.lk(
  p_prind uuid, p_lloji text, p_kodi text, p_emri text, p_udhezimet text DEFAULT NULL, p_aksesueshem boolean DEFAULT true
)
RETURNS uuid
LANGUAGE plpgsql
AS $$
DECLARE
  v uuid;
BEGIN
  SELECT id INTO v FROM public.lokacionet
  WHERE prind_id IS NOT DISTINCT FROM p_prind AND lower(kodi) = lower(p_kodi);
  IF v IS NULL THEN
    INSERT INTO public.lokacionet (prind_id, lloji, kodi, emri, udhezimet, aksesueshem)
    VALUES (p_prind, p_lloji, p_kodi, p_emri, p_udhezimet, p_aksesueshem)
    RETURNING id INTO v;
  END IF;
  RETURN v;
END;
$$;

DO $$
DECLARE
  s uuid; a uuid; k0 uuid; k1 uuid; k2 uuid; r uuid; i int;
BEGIN
  s  := pg_temp.lk(NULL, 'SPITALI', 'DEMO', 'Spitali Demo HospitalFlow');
  a  := pg_temp.lk(s, 'NDERTESA', 'A', 'Ndërtesa A', 'Hyrja kryesore; recepsioni është në të djathtë.');
  k0 := pg_temp.lk(a, 'KATI', '0', 'Përdhesa', 'Pas recepsionit, korridori i gjatë.');
  k1 := pg_temp.lk(a, 'KATI', '1', 'Kati 1', 'Ashensori B ose shkallët pranë recepsionit.');
  k2 := pg_temp.lk(a, 'KATI', '2', 'Kati 2', 'Ashensori B.');

  r := pg_temp.lk(k0, 'REPARTI', 'RAD', 'Radiologjia', 'Në fund të korridorit, dera me shenjë të verdhë.');
  PERFORM pg_temp.lk(r, 'DHOMA', 'R-01', 'Salla e rëntgenit', 'Dera e parë majtas.');
  PERFORM pg_temp.lk(r, 'DHOMA', 'R-02', 'Salla e ekografisë', 'Dera e dytë majtas.');

  r := pg_temp.lk(k1, 'REPARTI', 'INT', 'Interna', 'Nga ashensori majtas.');
  FOR i IN 101..108 LOOP
    PERFORM pg_temp.lk(r, 'DHOMA', i::text, 'Dhoma ' || i,
      CASE WHEN i <= 104 THEN 'Ana e majtë e korridorit.' ELSE 'Ana e djathtë e korridorit.' END);
  END LOOP;

  r := pg_temp.lk(k1, 'REPARTI', 'KAR', 'Kardiologjia', 'Nga ashensori djathtas, pas derës me xham.');
  FOR i IN 109..112 LOOP
    PERFORM pg_temp.lk(r, 'DHOMA', i::text, 'Dhoma ' || i, NULL);
  END LOOP;

  r := pg_temp.lk(k2, 'REPARTI', 'KIR', 'Kirurgjia', 'Nga ashensori drejt.');
  FOR i IN 201..206 LOOP
    PERFORM pg_temp.lk(r, 'DHOMA', i::text, 'Dhoma ' || i, NULL);
  END LOOP;

  r := pg_temp.lk(k2, 'REPARTI', 'ZYR', 'Zyrat e mjekëve', 'Nga ashensori djathtas; në fund të korridorit ka tri shkallë.', false);
  PERFORM pg_temp.lk(r, 'DHOMA', 'Z-201', 'Zyra 201', 'Dera e parë.', false);
  PERFORM pg_temp.lk(r, 'DHOMA', 'Z-202', 'Zyra 202', 'Dera e dytë.', false);
END;
$$;

COMMIT;
