-- HospitalFlow One — M31: GPS vetem jashte, deri te hyrja e spitalit
--
-- Pse ekziston:
--   * GPS-i i telefonit nuk eshte i besueshem brenda ndertesave (muret, betoni, pa kat), prandaj
--     perdoret vetem jashte: distanca dhe drejtimi deri te hyrja. Brenda, pikenisja mbetet QR
--     ose zgjedhja me dore (M30).
--   * Koordinatat ruhen vetem per nyjet `HYRJE` te hartes dhe i mat administratori te hyrja reale
--     (me saktesine e matjes). Asnje koordinate e sajuar ose DEMO.
--   * Vendndodhja e perdoruesit NUK dergohet ne server: telefoni e krahason vete me koordinatat
--     e hyrjeve. Ky migrim nuk ka asnje tabele per vendndodhjen e perdoruesve.
--   * Koordinatat jane pjese e versionit te hartes: ndryshohen vetem ne draft dhe kalojne te
--     drafti i ardhshem bashke me nyjen.

ALTER TABLE public.harta_nyjet
  ADD COLUMN IF NOT EXISTS gps_lat numeric(9, 6),
  ADD COLUMN IF NOT EXISTS gps_lng numeric(9, 6),
  ADD COLUMN IF NOT EXISTS gps_saktesia_m numeric(5, 1),
  ADD COLUMN IF NOT EXISTS gps_matur_me timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hn_gps' AND conrelid = 'public.harta_nyjet'::regclass) THEN
    ALTER TABLE public.harta_nyjet ADD CONSTRAINT hn_gps CHECK (
      (gps_lat IS NULL AND gps_lng IS NULL AND gps_saktesia_m IS NULL AND gps_matur_me IS NULL)
      OR (
        gps_lat IS NOT NULL AND gps_lng IS NOT NULL AND gps_saktesia_m IS NOT NULL AND gps_matur_me IS NOT NULL
        AND lloji = 'HYRJE'
        AND gps_lat BETWEEN -90 AND 90 AND gps_lng BETWEEN -180 AND 180
        AND gps_saktesia_m > 0 AND gps_saktesia_m <= 50
      )
    );
  END IF;
END;
$$;

-- Drafti i ri trashegon koordinatat e nyjes nga e cila u kopjua (krijo_draftin, M30).
CREATE OR REPLACE FUNCTION public._m31_trashego_gps()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.burimi_id IS NOT NULL AND NEW.gps_lat IS NULL AND NEW.lloji = 'HYRJE' THEN
    SELECT gps_lat, gps_lng, gps_saktesia_m, gps_matur_me
    INTO NEW.gps_lat, NEW.gps_lng, NEW.gps_saktesia_m, NEW.gps_matur_me
    FROM public.harta_nyjet WHERE id = NEW.burimi_id AND lloji = 'HYRJE';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS m31_trashego_gps ON public.harta_nyjet;
CREATE TRIGGER m31_trashego_gps BEFORE INSERT ON public.harta_nyjet
FOR EACH ROW EXECUTE FUNCTION public._m31_trashego_gps();

-- Administratori mat koordinatat te hyrja reale (vetem ne version te hapur).
CREATE OR REPLACE FUNCTION public.vendos_gps_te_hyrjes(p_nyja uuid, p_lat numeric, p_lng numeric, p_saktesia_m numeric)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  n public.harta_nyjet;
BEGIN
  SELECT * INTO n FROM public.harta_nyjet WHERE id = p_nyja;
  IF n.id IS NULL THEN
    PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
    RAISE EXCEPTION 'Nyja nuk u gjet.' USING ERRCODE = 'P0001';
  END IF;
  PERFORM public._m30_versioni_i_hapur(n.versioni_id);
  IF n.lloji <> 'HYRJE' THEN
    RAISE EXCEPTION 'Koordinatat GPS vendosen vetëm te hyrjet.' USING ERRCODE = 'P0001';
  END IF;
  IF p_lat IS NULL OR p_lng IS NULL OR p_lat NOT BETWEEN -90 AND 90 OR p_lng NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'Koordinatat nuk janë të vlefshme.' USING ERRCODE = 'P0001';
  END IF;
  IF p_saktesia_m IS NULL OR p_saktesia_m <= 0 OR p_saktesia_m > 50 THEN
    RAISE EXCEPTION 'Matja është shumë e pasaktë (mbi 50 m). Dil jashtë, prit pak dhe mate përsëri.' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.harta_nyjet
  SET gps_lat = round(p_lat, 6), gps_lng = round(p_lng, 6), gps_saktesia_m = round(p_saktesia_m, 1), gps_matur_me = now()
  WHERE id = p_nyja;
  PERFORM public._m23_shkruaj('HARTA_GPS_HYRJE', p_nyja, jsonb_build_object('saktesia_m', round(p_saktesia_m, 1)));
END;
$$;

CREATE OR REPLACE FUNCTION public.hiq_gps_te_hyrjes(p_nyja uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_versioni uuid;
BEGIN
  SELECT versioni_id INTO v_versioni FROM public.harta_nyjet WHERE id = p_nyja;
  IF v_versioni IS NULL THEN
    PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
    RAISE EXCEPTION 'Nyja nuk u gjet.' USING ERRCODE = 'P0001';
  END IF;
  PERFORM public._m30_versioni_i_hapur(v_versioni);
  UPDATE public.harta_nyjet SET gps_lat = NULL, gps_lng = NULL, gps_saktesia_m = NULL, gps_matur_me = NULL WHERE id = p_nyja;
END;
$$;

-- Ndertuesi: koordinatat e hyrjeve te nje versioni.
CREATE OR REPLACE FUNCTION public.koordinatat_e_hyrjeve(p_versioni uuid)
RETURNS TABLE (nyja_id uuid, lat numeric, lng numeric, saktesia_m numeric, matur_me timestamptz)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
  RETURN QUERY
  SELECT n.id, n.gps_lat, n.gps_lng, n.gps_saktesia_m, n.gps_matur_me
  FROM public.harta_nyjet n
  WHERE n.versioni_id = p_versioni AND n.lloji = 'HYRJE' AND n.gps_lat IS NOT NULL;
END;
$$;

-- Hyrjet me koordinata te versioneve te publikuara. Pacienti sheh vetem hyrjet per te gjithe.
-- Telefoni i krahason vete me GPS-in e vet; serveri nuk merr vendndodhjen.
CREATE OR REPLACE FUNCTION public.hyrjet_e_spitalit()
RETURNS TABLE (id uuid, emri text, ndertesa text, spitali text, lat numeric, lng numeric, saktesia_m numeric, aksesueshme boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_roli text;
BEGIN
  v_roli := public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR', 'CLEANER', 'ADMIN', 'PATIENT']);
  RETURN QUERY
  SELECT n.id, coalesce(n.emri, l.emri, 'Hyrja'),
         (SELECT x.emri FROM public.lokacionet x WHERE x.id = public._m30_paraardhesi(n.kati_id, 'NDERTESA')),
         s.emri, n.gps_lat, n.gps_lng, n.gps_saktesia_m, n.aksesueshme
  FROM public.harta_nyjet n
  JOIN public.harta_versionet v ON v.id = n.versioni_id AND v.statusi = 'PUBLIKUAR'
  JOIN public.lokacionet s ON s.id = v.spitali_id
  LEFT JOIN public.lokacionet l ON l.id = n.lokacioni_id
  WHERE n.lloji = 'HYRJE' AND n.gps_lat IS NOT NULL
    AND public._m30_nyja_lejohet(n.qasja, n.rolet, v_roli)
  ORDER BY s.emri, n.emri;
END;
$$;

REVOKE ALL ON FUNCTION public._m31_trashego_gps() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION
  public.vendos_gps_te_hyrjes(uuid, numeric, numeric, numeric),
  public.hiq_gps_te_hyrjes(uuid),
  public.koordinatat_e_hyrjeve(uuid),
  public.hyrjet_e_spitalit()
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  public.vendos_gps_te_hyrjes(uuid, numeric, numeric, numeric),
  public.hiq_gps_te_hyrjes(uuid),
  public.koordinatat_e_hyrjeve(uuid),
  public.hyrjet_e_spitalit()
TO authenticated;
