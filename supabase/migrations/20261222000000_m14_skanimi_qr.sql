-- HospitalFlow One — M14: Skanimi i kodit QR te vendit (Faza N2 e navigimit)
--
-- Ne deren e cdo vendi vihet nje QR me `hospitalflow://vend/<kodi_publik>`
-- (kod i rastesishem, pa asnje te dhene). Kur marresi i nje ftese te hapur e
-- skanon ne vendin e destinacionit (ose brenda tij), arritja shenohet
-- QR_E_VERIFIKUAR.
--
-- Kufizim i ndershem: nje QR statik mund te fotografohet; "i verifikuar" do te
-- thote "u skanua kodi i vendit", jo prove absolute e pranise.
-- Klienti dergon vetem tekstin e kodit; asnje foto nuk ruhet dhe nuk dergohet.

BEGIN;

-- Tentativat me kod te panjohur, per te penguar provimin e kodeve.
CREATE TABLE IF NOT EXISTS public.tentativat_e_skanimit (
  id            bigserial PRIMARY KEY,
  perdoruesi_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  ndodhur_me    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ts_perdoruesi_idx ON public.tentativat_e_skanimit (perdoruesi_id, ndodhur_me DESC);
ALTER TABLE public.tentativat_e_skanimit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.tentativat_e_skanimit FROM PUBLIC, anon, authenticated;

-- A ndodhet vendi i skanuar brenda destinacionit (ose eshte vete destinacioni)?
CREATE OR REPLACE FUNCTION public._m14_eshte_brenda(p_vendi uuid, p_destinacioni uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH RECURSIVE r AS (
    SELECT id, prind_id FROM public.lokacionet WHERE id = p_vendi
    UNION ALL
    SELECT p.id, p.prind_id FROM public.lokacionet p JOIN r ON p.id = r.prind_id
  )
  SELECT EXISTS (SELECT 1 FROM r WHERE id = p_destinacioni);
$$;

-- Pamja e ftesës tani tregon edhe menyren e arritjes (me dore / me QR).
CREATE OR REPLACE FUNCTION public._m13_pamja(p_f public.ftesat_e_lokacionit, p_si_pacient boolean)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'id', p_f.id,
    'derguesi', CASE WHEN p_si_pacient THEN public._m10_emri_i_shkurter(p_f.derguesi_id)
                     ELSE public._m10_emri_i_plote(p_f.derguesi_id) END,
    'qellimi', p_f.qellimi,
    'shenimi', p_f.shenimi,
    'ora_e_takimit', p_f.ora_e_takimit,
    'statusi', p_f.statusi,
    'krijuar_me', p_f.krijuar_me,
    'skadon_me', p_f.skadon_me,
    'arritur_me', p_f.arritur_me,
    'menyra_e_arritjes', p_f.menyra_e_arritjes,
    'destinacioni', l.emri,
    'rruga', public._m13_rruga(l.id),
    'kerkon_shoqerim', p_f.kerkon_shoqerim,
    'shoqerimi_statusi', (SELECT statusi FROM public.service_requests WHERE id = p_f.kerkesa_e_shoqerimit_id)
  )
  FROM public.lokacionet l WHERE l.id = p_f.destinacioni_id;
$$;

-- Skanimi: kthen emrin dhe rrugen e vendit; nese kam ftese te hapur per kete vend
-- (ose per nje vend qe e permban), e shenon te arritur me QR.
-- Per kod te panjohur nuk hidhet gabim, qe tentativa te ruhet.
CREATE OR REPLACE FUNCTION public.skano_vendin(p_kodi text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_roli text;
  v_vendi public.lokacionet;
  v_f public.ftesat_e_lokacionit;
  v_vjeter text;
BEGIN
  v_roli := public._m5_kerko_rolin(ARRAY['PATIENT', 'NURSE', 'HEAD_NURSE', 'DOCTOR']);

  IF (SELECT count(*) FROM public.tentativat_e_skanimit
      WHERE perdoruesi_id = auth.uid() AND ndodhur_me > now() - interval '15 minutes') >= 10 THEN
    RETURN jsonb_build_object('ok', false, 'arsyeja', 'shume_tentativa');
  END IF;

  SELECT * INTO v_vendi FROM public.lokacionet
  WHERE kodi_publik = upper(btrim(coalesce(p_kodi, ''))) AND aktiv;
  IF NOT FOUND THEN
    INSERT INTO public.tentativat_e_skanimit (perdoruesi_id) VALUES (auth.uid());
    RETURN jsonb_build_object('ok', false, 'arsyeja', 'nuk_u_gjet');
  END IF;

  PERFORM public._m13_skado(auth.uid());
  SELECT * INTO v_f FROM public.ftesat_e_lokacionit f
  WHERE f.marresi_id = auth.uid()
    AND f.statusi IN ('DERGUAR', 'PARE', 'KONFIRMUAR') AND f.skadon_me > now()
    AND public._m14_eshte_brenda(v_vendi.id, f.destinacioni_id)
  ORDER BY f.ora_e_takimit NULLS LAST, f.krijuar_me
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    v_vjeter := v_f.statusi;
    UPDATE public.ftesat_e_lokacionit
    SET statusi = 'ARRITUR', arritur_me = now(), menyra_e_arritjes = 'QR_E_VERIFIKUAR', arritja_nga = auth.uid(),
        pare_me = coalesce(pare_me, now())
    WHERE id = v_f.id RETURNING * INTO v_f;
    PERFORM public._m13_historia(v_f.id, v_vjeter, 'ARRITUR', 'Skanuar QR në vend: ' || v_vendi.emri);
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'vendi', v_vendi.emri,
    'rruga', public._m13_rruga(v_vendi.id),
    'verifikuar', v_f.id IS NOT NULL,
    'ftesa', CASE WHEN v_f.id IS NOT NULL THEN public._m13_pamja(v_f, v_roli = 'PATIENT') END
  );
END;
$$;

REVOKE ALL ON FUNCTION
  public._m14_eshte_brenda(uuid, uuid),
  public.skano_vendin(text)
FROM PUBLIC, anon, authenticated;
-- _m13_pamja u rikrijua: mbetet e mbyllur si ne M13.
REVOKE ALL ON FUNCTION public._m13_pamja(public.ftesat_e_lokacionit, boolean) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.skano_vendin(text) TO authenticated;

COMMIT;
