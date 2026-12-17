-- =====================================================================
-- M20 — Foto e dhomes pas pastrimit (MF-04, 16.12.2026)
--
-- Miratuar nga ekipi: hapi 2 ("libraritë e reja"), me expo-image-picker.
--
-- Rregullat:
--   * Foto eshte opsionale dhe e merr vetem pastruesi qe e mori pastrimin, gjate
--     pastrimit ose deri 2 ore pas "U krye". Maksimumi 3 foto per pastrim.
--   * Ruhet ne bucket-in privat `evidenca` (Supabase Storage), ne rrugen
--     `pastrimi/<id-e pastrimit>/<emer i rastesishem>.jpg`. Pa EXIF/vendndodhje
--     (aplikacioni e heq), pa pacientë ne foto (paralajmerim ne aplikacion).
--   * E shohin vetem stafi (infermierja, kryeinfermierja, pastruesi, administratori),
--     me link te perkohshem. Pacienti dhe mjeku jo.
--   * Afati i ruajtjes nuk eshte vendosur ende nga spitali (shih PRIVATESIA.md).
-- =====================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.evidencat_e_pastrimit (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pastrimi_id uuid NOT NULL REFERENCES public.kerkesat_pastrimit (id) ON DELETE CASCADE,
  rruga       text NOT NULL UNIQUE,
  krijuar_nga uuid NOT NULL REFERENCES auth.users (id),
  krijuar_me  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ep_pastrimi_idx ON public.evidencat_e_pastrimit (pastrimi_id);
ALTER TABLE public.evidencat_e_pastrimit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.evidencat_e_pastrimit FROM PUBLIC, anon, authenticated;

-- Id-ja e pastrimit nga rruga e skedarit; null kur rruga nuk eshte ne formatin e lejuar.
CREATE OR REPLACE FUNCTION public._m20_pastrimi_nga_rruga(p_rruga text)
RETURNS uuid
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN p_rruga ~ '^pastrimi/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[A-Za-z0-9-]{8,64}\.jpg$'
    THEN split_part(p_rruga, '/', 2)::uuid
  END;
$$;

-- A mund ta ngarkoje perdoruesi aktual nje foto per kete pastrim (perdoret edhe nga politika e Storage).
CREATE OR REPLACE FUNCTION public._m20_mund_te_ngarkoje(p_pastrimi uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.kerkesat_pastrimit k
    WHERE k.id = p_pastrimi
      AND k.burimi <> 'PASTRUES'
      AND k.marre_nga = auth.uid()
      AND (k.statusi = 'ne_proces' OR (k.statusi = 'perfunduar' AND k.perfunduar_me > now() - interval '2 hours'))
  )
  AND (SELECT count(*) FROM public.evidencat_e_pastrimit e WHERE e.pastrimi_id = p_pastrimi) < 3;
$$;

CREATE OR REPLACE FUNCTION public._m20_eshte_staf()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(public.roli_im() IN ('NURSE', 'HEAD_NURSE', 'CLEANER', 'ADMIN'), false);
$$;

-- Pas ngarkimit ne Storage, aplikacioni e regjistron foton te pastrimi.
CREATE OR REPLACE FUNCTION public.regjistro_evidencen(p_pastrimi uuid, p_rruga text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id uuid;
  v_ka boolean;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['CLEANER', 'ADMIN']);
  IF public._m20_pastrimi_nga_rruga(p_rruga) IS DISTINCT FROM p_pastrimi THEN
    RAISE EXCEPTION 'Rrugë e pavlefshme për foton.' USING ERRCODE = 'P0001';
  END IF;
  SELECT id INTO v_id FROM public.evidencat_e_pastrimit WHERE rruga = p_rruga;
  IF FOUND THEN
    RETURN v_id; -- idempotente
  END IF;
  IF NOT public._m20_mund_te_ngarkoje(p_pastrimi) THEN
    RAISE EXCEPTION 'Foto shtohet vetëm nga pastruesi i këtij pastrimi, deri në 3 foto dhe deri 2 orë pas përfundimit.'
      USING ERRCODE = '42501';
  END IF;
  -- Ne Supabase: skedari duhet te jete ngarkuar me pare ne bucket-in privat.
  IF to_regclass('storage.objects') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = $1 AND name = $2)'
      INTO v_ka USING 'evidenca', p_rruga;
    IF NOT v_ka THEN
      RAISE EXCEPTION 'Foto nuk u gjet në ruajtje. Ngarkoje përsëri.' USING ERRCODE = 'P0002';
    END IF;
  END IF;
  INSERT INTO public.evidencat_e_pastrimit (pastrimi_id, rruga, krijuar_nga)
  VALUES (p_pastrimi, p_rruga, auth.uid())
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.evidencat_e_pastrimit_lista(p_pastrimi uuid)
RETURNS TABLE (id uuid, rruga text, krijuar_me timestamptz)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE', 'CLEANER', 'ADMIN']);
  RETURN QUERY
  SELECT e.id, e.rruga, e.krijuar_me FROM public.evidencat_e_pastrimit e
  WHERE e.pastrimi_id = p_pastrimi
  ORDER BY e.krijuar_me;
END;
$$;

REVOKE ALL ON FUNCTION
  public._m20_pastrimi_nga_rruga(text),
  public._m20_mund_te_ngarkoje(uuid),
  public._m20_eshte_staf(),
  public.regjistro_evidencen(uuid, text),
  public.evidencat_e_pastrimit_lista(uuid)
FROM PUBLIC, anon, authenticated;
-- Politikat e Storage i therrasin ne emer te perdoruesit.
GRANT EXECUTE ON FUNCTION
  public._m20_pastrimi_nga_rruga(text),
  public._m20_mund_te_ngarkoje(uuid),
  public._m20_eshte_staf(),
  public.regjistro_evidencen(uuid, text),
  public.evidencat_e_pastrimit_lista(uuid)
TO authenticated;

-- Bucket-i privat dhe politikat (vetem ne Supabase; databaza lokale e testeve nuk ka Storage).
DO $storage$
BEGIN
  IF to_regclass('storage.buckets') IS NULL OR to_regclass('storage.objects') IS NULL THEN
    RAISE NOTICE 'Pa Supabase Storage: bucket-i evidenca nuk u krijua.';
    RETURN;
  END IF;
  INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  VALUES ('evidenca', 'evidenca', false, 2097152, ARRAY['image/jpeg'])
  ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 2097152, allowed_mime_types = ARRAY['image/jpeg'];

  DROP POLICY IF EXISTS m20_evidenca_ngarko ON storage.objects;
  CREATE POLICY m20_evidenca_ngarko ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (
      bucket_id = 'evidenca'
      AND public._m20_pastrimi_nga_rruga(name) IS NOT NULL
      AND public._m20_mund_te_ngarkoje(public._m20_pastrimi_nga_rruga(name))
    );
  DROP POLICY IF EXISTS m20_evidenca_lexo ON storage.objects;
  CREATE POLICY m20_evidenca_lexo ON storage.objects
    FOR SELECT TO authenticated
    USING (bucket_id = 'evidenca' AND public._m20_eshte_staf());
END;
$storage$;

COMMIT;
