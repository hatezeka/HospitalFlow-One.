-- M22: mjeket dhe infermieret hyjne vetem me licence te vlefshme nga Oda.
--
-- Pse: aplikacionin klinik e perdorin vetem profesionistet qe figurojne ne
-- regjistrin e Odes (Oda e Mjekeve per mjeket; Oda e Infermierise per
-- infermieret dhe kryeinfermieret). Oda nuk ka regjister publik qe aplikacioni
-- ta lexoje vete, prandaj ADMINISTRATORI e kontrollon personin me Oden dhe e
-- fut licencen ketu (numri, afati). Sistemi nuk e verifikon vete numrin.
--
-- Cfare ndryshon:
--   * tabela licencat_profesionale: nje licence per person, pa qasje direkte
--     nga aplikacioni; lexohet dhe shkruhet vetem permes RPC-ve te meposhtme.
--   * pa licence te vlefshme (mungon, ka skaduar ose eshte e odes tjeter),
--     roli DOCTOR / NURSE / HEAD_NURSE nuk vlen: roli_im() kthen NULL,
--     _m5_kerko_rolin() refuzon me 42501, karteli dhe ricaktimi e perjashtojne.
--   * ADMIN, CLEANER dhe PATIENT nuk kane nevoje per licence.
--
-- Licencat DEMO per llogarite @test.hf vendosen nga seed-i m22-01 (demo = true);
-- ne projekt real asnje licence nuk krijohet vete. Idempotent.

-- ---------------------------------------------------------------
-- 1. Tabela
-- ---------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.licencat_profesionale (
  user_id        uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  oda            text NOT NULL,
  numri          text NOT NULL,
  vlen_deri      date NOT NULL,
  demo           boolean NOT NULL DEFAULT false,
  verifikuar_nga uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  verifikuar_me  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT lp_oda_valid CHECK (oda IN ('ODA_E_MJEKEVE', 'ODA_E_INFERMIERISE')),
  CONSTRAINT lp_numri_gjatesia CHECK (char_length(btrim(numri)) BETWEEN 3 AND 40)
);

-- I njejti numer licence nuk mund t'i takoje dy personave te se njejtes ode.
CREATE UNIQUE INDEX IF NOT EXISTS lp_oda_numri_unik
  ON public.licencat_profesionale (oda, upper(btrim(numri)));

ALTER TABLE public.licencat_profesionale ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.licencat_profesionale FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------
-- 2. Ndihmesit e brendshem
-- ---------------------------------------------------------------

-- Oda qe licencon rolin; NULL = roli nuk ka nevoje per licence.
CREATE OR REPLACE FUNCTION public._m22_oda_e_rolit(p_roli text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN p_roli = 'DOCTOR' THEN 'ODA_E_MJEKEVE'
    WHEN p_roli IN ('NURSE', 'HEAD_NURSE') THEN 'ODA_E_INFERMIERISE'
  END;
$$;

-- Dita e sotme ne Kosove (afati vlen deri ne fund te dites se shenuar).
CREATE OR REPLACE FUNCTION public._m22_sot()
RETURNS date
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT (now() AT TIME ZONE 'Europe/Belgrade')::date;
$$;

-- true kur roli i perdoruesit nuk kerkon licence, ose kur licenca e odes se
-- duhur vlen sot.
CREATE OR REPLACE FUNCTION public._m22_licenca_vlen(p_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN o.oda IS NULL THEN true
    ELSE EXISTS (
      SELECT 1 FROM public.licencat_profesionale l
      WHERE l.user_id = p_user AND l.oda = o.oda AND l.vlen_deri >= public._m22_sot()
    )
  END
  FROM (
    SELECT public._m22_oda_e_rolit((SELECT role::text FROM public.user_roles WHERE user_id = p_user)) AS oda
  ) o;
$$;

REVOKE ALL ON FUNCTION public._m22_oda_e_rolit(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._m22_sot() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._m22_licenca_vlen(uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------
-- 3. Kontrolli i licences ne pikat qendrore te qasjes
-- ---------------------------------------------------------------

-- RLS: roli vlen vetem me licence (perdoret nga politikat dhe RPC-te).
CREATE OR REPLACE FUNCTION public.roli_im()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT role::text FROM public.user_roles
  WHERE user_id = auth.uid() AND public._m22_licenca_vlen(auth.uid());
$$;

-- RPC: i njejti kontroll si ne M5, plus licenca.
CREATE OR REPLACE FUNCTION public._m5_kerko_rolin(p_rolet text[])
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_roli text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Duhet të identifikohesh.' USING ERRCODE = '28000';
  END IF;

  SELECT role::text INTO v_roli FROM public.user_roles WHERE user_id = auth.uid();

  IF v_roli IS NULL OR NOT (v_roli = ANY (p_rolet)) THEN
    RAISE EXCEPTION 'Nuk ke leje për këtë veprim.' USING ERRCODE = '42501';
  END IF;

  IF NOT public._m22_licenca_vlen(auth.uid()) THEN
    RAISE EXCEPTION 'Licenca jote profesionale mungon ose ka skaduar. Kontakto administratorin.'
      USING ERRCODE = '42501';
  END IF;

  RETURN v_roli;
END;
$$;

-- Karteli i hospitalizimit: si ne M11, plus licenca.
CREATE OR REPLACE FUNCTION public._m11_qasja(p_hospitalizimi uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public._m22_licenca_vlen(auth.uid()) AND EXISTS (
    SELECT 1
    FROM public.hospitalizimet h
    JOIN public.user_roles r ON r.user_id = auth.uid()
    WHERE h.id = p_hospitalizimi
      AND (
        r.role::text IN ('NURSE', 'HEAD_NURSE')
        OR (
          r.role::text = 'DOCTOR'
          AND EXISTS (
            SELECT 1 FROM public.ekipi_i_kujdesit e
            WHERE e.hospitalizimi_id = h.id AND e.stafi_id = auth.uid() AND e.perfundoi_me IS NULL
          )
        )
      )
  );
$$;

-- Detyrat dhe kerkesat nuk i caktohen infermieres pa licence.
CREATE OR REPLACE FUNCTION public._m11_eshte_infermiere(p_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = p_user AND role::text IN ('NURSE', 'HEAD_NURSE'))
     AND public._m22_licenca_vlen(p_user);
$$;

CREATE OR REPLACE FUNCTION public._m17_eshte_infermiere(p_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = p_user AND role::text IN ('NURSE', 'HEAD_NURSE'))
     AND public._m22_licenca_vlen(p_user);
$$;

-- Eskalimi shkon vetem te mjeket me licence (si M21, plus licenca).
CREATE OR REPLACE FUNCTION public.mjeket_e_disponueshem()
RETURNS TABLE (id uuid, emri text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['NURSE', 'HEAD_NURSE']);

  RETURN QUERY
  SELECT u.id,
         COALESCE('Dr. ' || p.emri || ' ' || p.mbiemri, split_part(u.email, '@', 1))::text
  FROM public.user_roles r
  JOIN auth.users u ON u.id = r.user_id
  LEFT JOIN public.staff_profiles p ON p.user_id = u.id
  WHERE r.role::text = 'DOCTOR' AND public._m22_licenca_vlen(u.id)
  ORDER BY 2;
END;
$$;

-- Politikat e M6 qe lexonin user_roles drejtperdrejt kalojne te roli_im().
DROP POLICY IF EXISTS m6_sp_leximi ON public.staff_profiles;
CREATE POLICY m6_sp_leximi
ON public.staff_profiles
FOR SELECT TO authenticated
USING ((SELECT public.roli_im()) IN ('NURSE', 'HEAD_NURSE', 'DOCTOR', 'ADMIN', 'CLEANER'));

DROP POLICY IF EXISTS m6_ds_leximi ON public.doctor_schedules;
CREATE POLICY m6_ds_leximi
ON public.doctor_schedules
FOR SELECT TO authenticated
USING ((SELECT public.roli_im()) IN ('NURSE', 'HEAD_NURSE', 'DOCTOR'));

-- ---------------------------------------------------------------
-- 4. RPC-te
-- ---------------------------------------------------------------

-- Statusi i licences se perdoruesit vete (ekrani i hyrjes).
-- statusi: NUK_KERKOHET | MUNGON | SKADUAR | E_VLEFSHME
CREATE OR REPLACE FUNCTION public.licenca_ime()
RETURNS TABLE (roli text, oda text, numri text, vlen_deri date, demo boolean, statusi text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Duhet të identifikohesh.' USING ERRCODE = '28000';
  END IF;

  RETURN QUERY
  SELECT r.role::text,
         o.oda,
         CASE WHEN l.oda = o.oda THEN l.numri END,
         CASE WHEN l.oda = o.oda THEN l.vlen_deri END,
         coalesce(l.oda = o.oda AND l.demo, false),
         CASE
           WHEN o.oda IS NULL THEN 'NUK_KERKOHET'
           WHEN l.user_id IS NULL OR l.oda <> o.oda THEN 'MUNGON'
           WHEN l.vlen_deri < public._m22_sot() THEN 'SKADUAR'
           ELSE 'E_VLEFSHME'
         END
  FROM (SELECT auth.uid() AS id) une
  LEFT JOIN public.user_roles r ON r.user_id = une.id
  CROSS JOIN LATERAL (SELECT public._m22_oda_e_rolit(r.role::text) AS oda) o
  LEFT JOIN public.licencat_profesionale l ON l.user_id = une.id;
END;
$$;

-- Administratori: mjeket dhe infermieret me statusin e licences.
-- statusi: MUNGON | SKADUAR | SKADON (brenda 30 ditesh) | E_VLEFSHME
CREATE OR REPLACE FUNCTION public.licencat_e_stafit()
RETURNS TABLE (
  user_id uuid, emri text, roli text, oda text, numri text, vlen_deri date,
  demo boolean, statusi text, verifikuar_me timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);

  RETURN QUERY
  SELECT r.user_id,
         CASE WHEN p.user_id IS NOT NULL THEN p.emri || ' ' || p.mbiemri END,
         r.role::text,
         o.oda,
         CASE WHEN l.oda = o.oda THEN l.numri END,
         CASE WHEN l.oda = o.oda THEN l.vlen_deri END,
         coalesce(l.oda = o.oda AND l.demo, false),
         CASE
           WHEN l.user_id IS NULL OR l.oda <> o.oda THEN 'MUNGON'
           WHEN l.vlen_deri < public._m22_sot() THEN 'SKADUAR'
           WHEN l.vlen_deri < public._m22_sot() + 30 THEN 'SKADON'
           ELSE 'E_VLEFSHME'
         END,
         CASE WHEN l.oda = o.oda THEN l.verifikuar_me END
  FROM public.user_roles r
  CROSS JOIN LATERAL (SELECT public._m22_oda_e_rolit(r.role::text) AS oda) o
  LEFT JOIN public.staff_profiles p ON p.user_id = r.user_id
  LEFT JOIN public.licencat_profesionale l ON l.user_id = r.user_id
  WHERE o.oda IS NOT NULL
  ORDER BY r.role::text, p.mbiemri NULLS LAST, p.emri;
END;
$$;

-- Administratori ruan licencen pasi e ka kontrolluar me Oden. Oda rrjedh nga roli.
-- Vlera reale heq shenjen DEMO.
CREATE OR REPLACE FUNCTION public.vendos_licencen(p_perdoruesi uuid, p_numri text, p_vlen_deri date)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_oda text;
  v_numri text := upper(btrim(coalesce(p_numri, '')));
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);

  SELECT public._m22_oda_e_rolit(role::text) INTO v_oda FROM public.user_roles WHERE user_id = p_perdoruesi;
  IF v_oda IS NULL THEN
    RAISE EXCEPTION 'Ky person nuk ka nevojë për licencë.' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_numri) NOT BETWEEN 3 AND 40 THEN
    RAISE EXCEPTION 'Numri i licencës duhet të ketë 3 deri në 40 shenja.' USING ERRCODE = '22023';
  END IF;
  IF p_vlen_deri IS NULL OR p_vlen_deri < public._m22_sot() THEN
    RAISE EXCEPTION 'Afati i licencës ka kaluar.' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.licencat_profesionale
    WHERE oda = v_oda AND upper(btrim(numri)) = v_numri AND user_id <> p_perdoruesi
  ) THEN
    RAISE EXCEPTION 'Ky numër licence është i regjistruar te një person tjetër.' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.licencat_profesionale (user_id, oda, numri, vlen_deri, demo, verifikuar_nga, verifikuar_me)
  VALUES (p_perdoruesi, v_oda, v_numri, p_vlen_deri, false, auth.uid(), now())
  ON CONFLICT (user_id) DO UPDATE
    SET oda = EXCLUDED.oda, numri = EXCLUDED.numri, vlen_deri = EXCLUDED.vlen_deri,
        demo = false, verifikuar_nga = EXCLUDED.verifikuar_nga, verifikuar_me = EXCLUDED.verifikuar_me;
END;
$$;

-- Administratori e heq licencen (p.sh. personi nuk figuron me ne Ode).
CREATE OR REPLACE FUNCTION public.hiq_licencen(p_perdoruesi uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
  DELETE FROM public.licencat_profesionale WHERE user_id = p_perdoruesi;
END;
$$;

REVOKE ALL ON FUNCTION public.licenca_ime() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.licencat_e_stafit() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.vendos_licencen(uuid, text, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.hiq_licencen(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.licenca_ime() TO authenticated;
GRANT EXECUTE ON FUNCTION public.licencat_e_stafit() TO authenticated;
GRANT EXECUTE ON FUNCTION public.vendos_licencen(uuid, text, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.hiq_licencen(uuid) TO authenticated;
