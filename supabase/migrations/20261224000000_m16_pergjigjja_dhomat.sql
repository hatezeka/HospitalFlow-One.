-- HospitalFlow One — M16: A1 (push kur mjeku pergjigjet) dhe A3 (statusi i dhomes / lirimi i dhomes)
--
-- A1: kur kerkesa kalon ne DOCTOR_RESPONDED, infermierja pergjegjese merr njoftim push
--     (tekst i pergjithshem, pa dhome dhe pa kod pacienti).
-- A3: statusi i dhomes nxirret nga veprimet e konfirmuara te stafit, pa simulim:
--       E_ZENE      — ka pacient te shtruar aktiv dhe asnje pastrim te hapur;
--       PER_PASTRIM — ka kerkese pastrimi te hapur ne radhen e perbashket;
--       NE_PASTRIM  — pastruesi qe e mori shtypi "Fillo pastrimin";
--       E_GATSHME   — pa pacient dhe pa pastrim te hapur.
--     Shkarkimi nga infermierja krijon vete kerkesen "Pastrim pas shkarkimit" (nje per dhome).
--     Pastruesi: Merre → Fillo pastrimin → U krye. Kush e kerkoi merr njoftim kur kryhet.

BEGIN;

-- =====================================================================
-- A1. Pergjigjja e mjekut → infermierja
-- =====================================================================

CREATE OR REPLACE FUNCTION public._m16_push_pergjigjja()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m15_njofto(ARRAY[NEW.infermieri_id], 'Përgjigje nga mjeku', 'Mjeku iu përgjigj kërkesës tënde.',
                             jsonb_build_object('lloji', 'kerkese', 'id', NEW.id), NEW.prioriteti = 'larte');
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS m16_push_pergjigjja ON public.service_requests;
CREATE TRIGGER m16_push_pergjigjja
AFTER UPDATE OF statusi ON public.service_requests
FOR EACH ROW
WHEN (NEW.statusi = 'DOCTOR_RESPONDED' AND OLD.statusi IS DISTINCT FROM 'DOCTOR_RESPONDED' AND NEW.infermieri_id IS NOT NULL)
EXECUTE FUNCTION public._m16_push_pergjigjja();

-- =====================================================================
-- A3. Dhoma e kerkeses se pastrimit dhe fillimi i pastrimit
-- =====================================================================

ALTER TABLE public.kerkesat_pastrimit
  ADD COLUMN IF NOT EXISTS dhoma_id uuid REFERENCES public.lokacionet (id),
  ADD COLUMN IF NOT EXISTS filluar_me timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'kp_fillimi') THEN
    ALTER TABLE public.kerkesat_pastrimit ADD CONSTRAINT kp_fillimi CHECK (filluar_me IS NULL OR marre_nga IS NOT NULL);
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS kp_dhoma_e_hapur_idx ON public.kerkesat_pastrimit (dhoma_id)
  WHERE burimi <> 'PASTRUES' AND statusi IN ('ne_pritje', 'ne_proces');

-- Dhoma lidhet si te hospitalizimet (M13): nga pacienti, ose me kod unik ne strukture.
-- Klienti nuk e vendos dot vete: llogaritet ne cdo INSERT dhe kur ndryshon teksti i dhomes.
CREATE OR REPLACE FUNCTION public._m16_dhoma_e_pastrimit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ids uuid[];
  v_dhoma uuid;
BEGIN
  IF NEW.hospitalizimi_id IS NOT NULL THEN
    SELECT dhoma_id INTO v_dhoma FROM public.hospitalizimet WHERE id = NEW.hospitalizimi_id;
  END IF;
  IF v_dhoma IS NULL THEN
    SELECT array_agg(id) INTO v_ids
    FROM public.lokacionet
    WHERE lloji = 'DHOMA' AND aktiv AND lower(kodi) = lower(btrim(NEW.dhoma));
    v_dhoma := CASE WHEN cardinality(v_ids) = 1 THEN v_ids[1] END;
  END IF;
  NEW.dhoma_id := v_dhoma;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS m16_dhoma_e_pastrimit ON public.kerkesat_pastrimit;
CREATE TRIGGER m16_dhoma_e_pastrimit
BEFORE INSERT OR UPDATE OF dhoma, dhoma_id ON public.kerkesat_pastrimit
FOR EACH ROW EXECUTE FUNCTION public._m16_dhoma_e_pastrimit();

-- Kerkesat ekzistuese marrin dhomen (pa ndryshuar asgje tjeter).
UPDATE public.kerkesat_pastrimit SET dhoma = dhoma WHERE dhoma_id IS NULL;

CREATE OR REPLACE FUNCTION public.fillo_pastrimin(p_id uuid)
RETURNS public.kerkesat_pastrimit
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.kerkesat_pastrimit;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['CLEANER', 'ADMIN']);
  SELECT * INTO v FROM public.kerkesat_pastrimit
  WHERE id = p_id AND burimi <> 'PASTRUES' AND marre_nga = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Merre pastrimin para se ta fillosh.' USING ERRCODE = 'P0002';
  END IF;
  IF v.statusi <> 'ne_proces' OR v.filluar_me IS NOT NULL THEN
    RETURN v;
  END IF;
  UPDATE public.kerkesat_pastrimit SET filluar_me = now() WHERE id = p_id RETURNING * INTO v;
  IF v.kerkesa_e_kujdesit_id IS NOT NULL THEN
    UPDATE public.service_requests SET statusi = 'IN_PROGRESS', perditesuar_me = now()
    WHERE id = v.kerkesa_e_kujdesit_id AND statusi = 'ACCEPTED';
    IF FOUND THEN
      PERFORM public._m5_historia(v.kerkesa_e_kujdesit_id, 'ACCEPTED', 'IN_PROGRESS', 'Pastrimi filloi');
    END IF;
  END IF;
  RETURN v;
END;
$$;

-- Si ne M15, plus: fillimi shenohet nese mungon, dhe kush e kerkoi (stafi) njoftohet.
CREATE OR REPLACE FUNCTION public.perfundo_pastrimin(p_id uuid)
RETURNS public.kerkesat_pastrimit
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.kerkesat_pastrimit;
  v_vjeter text;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['CLEANER', 'ADMIN']);
  SELECT * INTO v FROM public.kerkesat_pastrimit
  WHERE id = p_id AND burimi <> 'PASTRUES' AND marre_nga = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Merre pastrimin para se ta shënosh të kryer.' USING ERRCODE = 'P0002';
  END IF;
  IF v.statusi = 'perfunduar' THEN
    RETURN v;
  END IF;
  UPDATE public.kerkesat_pastrimit
  SET statusi = 'perfunduar', perfunduar_me = now(), filluar_me = coalesce(filluar_me, now())
  WHERE id = p_id RETURNING * INTO v;

  IF v.kerkesa_e_kujdesit_id IS NOT NULL THEN
    SELECT statusi INTO v_vjeter FROM public.service_requests WHERE id = v.kerkesa_e_kujdesit_id FOR UPDATE;
    IF v_vjeter NOT IN ('COMPLETED', 'CANCELLED') THEN
      UPDATE public.service_requests
      SET statusi = 'COMPLETED', infermieri_id = coalesce(infermieri_id, auth.uid()), perditesuar_me = now()
      WHERE id = v.kerkesa_e_kujdesit_id;
      PERFORM public._m5_historia(v.kerkesa_e_kujdesit_id, v_vjeter, 'COMPLETED', 'Pastrimi u krye');
    END IF;
  END IF;

  IF v.burimi = 'STAF' THEN
    PERFORM public._m15_njofto(ARRAY[v.pronari_id], 'Pastrimi u krye', 'Një dhomë që kërkove është pastruar.',
                               jsonb_build_object('lloji', 'dhomat'));
  END IF;
  RETURN v;
END;
$$;

-- Shkarkimi (veprim i konfirmuar nga infermierja) e con dhomen ne radhen e pastrimit.
CREATE OR REPLACE FUNCTION public._m16_pastrimi_pas_shkarkimit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.kerkesat_pastrimit
    WHERE burimi <> 'PASTRUES' AND statusi IN ('ne_pritje', 'ne_proces')
      AND (lower(dhoma) = lower(NEW.dhoma) OR (NEW.dhoma_id IS NOT NULL AND dhoma_id = NEW.dhoma_id))
  ) THEN
    RETURN NEW;
  END IF;
  INSERT INTO public.kerkesat_pastrimit (dhoma, pershkrimi, prioriteti, pronari_id, burimi, hospitalizimi_id)
  VALUES (NEW.dhoma, 'Pastrim pas shkarkimit', 'normal', auth.uid(), 'STAF', NEW.id);
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS m16_pastrimi_pas_shkarkimit ON public.hospitalizimet;
CREATE TRIGGER m16_pastrimi_pas_shkarkimit
AFTER UPDATE OF statusi ON public.hospitalizimet
FOR EACH ROW
WHEN (OLD.statusi = 'AKTIV' AND NEW.statusi = 'MBYLLUR')
EXECUTE FUNCTION public._m16_pastrimi_pas_shkarkimit();

-- Statusi i dhomave: vetem numri i pacienteve, kurre kush jane.
CREATE OR REPLACE FUNCTION public.dhomat_me_status()
RETURNS TABLE (
  id uuid, kodi text, emri text, reparti text, pacientet integer, statusi text,
  pastrimi_id uuid, prioriteti text, marre boolean, imja boolean, filluar_me timestamptz, kerkuar_me timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'DOCTOR', 'CLEANER', 'ADMIN']);
  RETURN QUERY
  SELECT l.id, l.kodi, l.emri, r.emri,
         n.pacientet,
         CASE
           WHEN p.filluar_me IS NOT NULL THEN 'NE_PASTRIM'
           WHEN p.id IS NOT NULL THEN 'PER_PASTRIM'
           WHEN n.pacientet > 0 THEN 'E_ZENE'
           ELSE 'E_GATSHME'
         END,
         p.id, p.prioriteti, p.marre_nga IS NOT NULL, p.marre_nga = auth.uid(), p.filluar_me, p.created_at
  FROM public.lokacionet l
  LEFT JOIN public.lokacionet r ON r.id = l.prind_id AND r.lloji = 'REPARTI'
  CROSS JOIN LATERAL (
    SELECT count(*)::integer AS pacientet FROM public.hospitalizimet h WHERE h.dhoma_id = l.id AND h.statusi = 'AKTIV'
  ) n
  LEFT JOIN LATERAL (
    SELECT k.* FROM public.kerkesat_pastrimit k
    WHERE k.dhoma_id = l.id AND k.burimi <> 'PASTRUES' AND k.statusi IN ('ne_pritje', 'ne_proces')
    ORDER BY (k.prioriteti = 'larte') DESC, k.created_at
    LIMIT 1
  ) p ON true
  WHERE l.lloji = 'DHOMA' AND l.aktiv
  ORDER BY r.emri NULLS LAST, l.kodi;
END;
$$;

REVOKE ALL ON FUNCTION
  public._m16_push_pergjigjja(),
  public._m16_dhoma_e_pastrimit(),
  public.fillo_pastrimin(uuid),
  public.perfundo_pastrimin(uuid),
  public._m16_pastrimi_pas_shkarkimit(),
  public.dhomat_me_status()
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.fillo_pastrimin(uuid),
  public.perfundo_pastrimin(uuid),
  public.dhomat_me_status()
TO authenticated;

COMMIT;
