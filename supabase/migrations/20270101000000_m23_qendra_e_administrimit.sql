-- M23: Qendra e administrimit (paneli i administratorit).
--
-- Kerkese e ekipit me 17.12.2026 ("Smart Administration Center"). Administratori
-- koordinon strukturen e spitalit dhe stafin; NUK merr vendime klinike dhe NUK
-- sheh kartela, raporte mjekesore, pershkrime kerkesash apo te dhena pacientesh.
-- Cdo funksion ketu kthen vetem te dhena operative (statuse, kohe, numra, emra
-- stafi) dhe kerkon rolin ADMIN ne server.
--
-- Cfare shtohet:
--   1. Caktivizimi i llogarive te stafit (pa fshirje): qasja mbyllet ne server.
--   2. Auditimi i veprimeve administrative: vetem shtim, pa ndryshim/fshirje.
--   3. Ndryshimi i rolit midis roleve te stafit, me konfirmim ne aplikacion;
--      askush nuk ndryshon rolin e vet dhe ADMIN nuk jepet nga aplikacioni.
--   4. Pasqyra, ngarkesa e stafit, operacionet live, historia e kerkeses,
--      raportet dhe struktura e spitalit, vetem per ADMIN.
--
-- Nuk shtohet (kerkon vendim/cloud): ftesa ose krijimi i llogarive (duhet
-- service_role ne nje Edge Function), turnet (nuk ekziston modeli), shume spitale
-- (projekti ka nje spital). Idempotent.

-- ---------------------------------------------------------------
-- 1. Caktivizimi i llogarive
-- ---------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.llogarite_e_caktivizuara (
  user_id         uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  arsyeja         text NOT NULL,
  caktivizuar_nga uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  caktivizuar_me  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT lc_arsyeja CHECK (char_length(btrim(arsyeja)) BETWEEN 3 AND 200)
);
ALTER TABLE public.llogarite_e_caktivizuara ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.llogarite_e_caktivizuara FROM PUBLIC, anon, authenticated;

-- M22 + M23: qasja e profesionit vlen kur llogaria nuk eshte caktivizuar dhe,
-- per mjeket e infermieret, licenca e odes se duhur vlen sot. Te gjitha pikat
-- qendrore (roli_im, _m5_kerko_rolin, karteli, caktimi) e perdorin kete.
CREATE OR REPLACE FUNCTION public._m22_licenca_vlen(p_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT NOT EXISTS (SELECT 1 FROM public.llogarite_e_caktivizuara c WHERE c.user_id = p_user)
     AND CASE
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
REVOKE ALL ON FUNCTION public._m22_licenca_vlen(uuid) FROM PUBLIC, anon, authenticated;

-- Mesazh i qarte kur llogaria eshte caktivizuar (pjesa tjeter si ne M22).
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

  IF EXISTS (SELECT 1 FROM public.llogarite_e_caktivizuara WHERE user_id = auth.uid()) THEN
    RAISE EXCEPTION 'Llogaria jote është çaktivizuar. Kontakto administratorin.' USING ERRCODE = '42501';
  END IF;

  IF NOT public._m22_licenca_vlen(auth.uid()) THEN
    RAISE EXCEPTION 'Licenca jote profesionale mungon ose ka skaduar. Kontakto administratorin.'
      USING ERRCODE = '42501';
  END IF;

  RETURN v_roli;
END;
$$;

-- Ekrani i hyrjes: a eshte llogaria aktive (dhe pse jo).
CREATE OR REPLACE FUNCTION public.llogaria_ime()
RETURNS TABLE (roli text, aktive boolean, arsyeja text)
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
  SELECT r.role::text, c.user_id IS NULL, c.arsyeja
  FROM (SELECT auth.uid() AS id) une
  LEFT JOIN public.user_roles r ON r.user_id = une.id
  LEFT JOIN public.llogarite_e_caktivizuara c ON c.user_id = une.id;
END;
$$;

-- ---------------------------------------------------------------
-- 2. Auditimi (vetem shtim)
-- ---------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.auditimi_admin (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ndodhur_me timestamptz NOT NULL DEFAULT now(),
  aktori_id  uuid,
  veprimi    text NOT NULL,
  objekti_id uuid,
  detajet    jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS aa_koha_idx ON public.auditimi_admin (ndodhur_me DESC);
ALTER TABLE public.auditimi_admin ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.auditimi_admin FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._m23_mbro_auditimin()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'Regjistri i auditimit nuk ndryshohet dhe nuk fshihet.' USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS m23_auditimi_pa_ndryshim ON public.auditimi_admin;
CREATE TRIGGER m23_auditimi_pa_ndryshim
BEFORE UPDATE OR DELETE ON public.auditimi_admin
FOR EACH ROW EXECUTE FUNCTION public._m23_mbro_auditimin();

DROP TRIGGER IF EXISTS m23_auditimi_pa_truncate ON public.auditimi_admin;
CREATE TRIGGER m23_auditimi_pa_truncate
BEFORE TRUNCATE ON public.auditimi_admin
FOR EACH STATEMENT EXECUTE FUNCTION public._m23_mbro_auditimin();

CREATE OR REPLACE FUNCTION public._m23_shkruaj(p_veprimi text, p_objekti uuid, p_detajet jsonb)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  INSERT INTO public.auditimi_admin (aktori_id, veprimi, objekti_id, detajet)
  VALUES (auth.uid(), p_veprimi, p_objekti, coalesce(p_detajet, '{}'::jsonb));
$$;
REVOKE ALL ON FUNCTION public._m23_shkruaj(text, uuid, jsonb) FROM PUBLIC, anon, authenticated;

-- Licencat (M22): vendosja, ndryshimi, heqja.
CREATE OR REPLACE FUNCTION public._m23_audit_licencat()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public._m23_shkruaj('LICENCA_HEQUR', OLD.user_id, jsonb_build_object('oda', OLD.oda, 'numri', OLD.numri));
    RETURN OLD;
  END IF;
  PERFORM public._m23_shkruaj(
    CASE WHEN TG_OP = 'INSERT' THEN 'LICENCA_VENDOSUR' ELSE 'LICENCA_NDRYSHUAR' END,
    NEW.user_id,
    jsonb_build_object('oda', NEW.oda, 'numri', NEW.numri, 'vlen_deri', NEW.vlen_deri, 'demo', NEW.demo));
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS m23_audit_licencat ON public.licencat_profesionale;
CREATE TRIGGER m23_audit_licencat
AFTER INSERT OR UPDATE OR DELETE ON public.licencat_profesionale
FOR EACH ROW EXECUTE FUNCTION public._m23_audit_licencat();

-- Reparti i stafit (M17).
CREATE OR REPLACE FUNCTION public._m23_audit_reparti()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.reparti_id IS DISTINCT FROM OLD.reparti_id THEN
    PERFORM public._m23_shkruaj('REPARTI_NDRYSHUAR', NEW.user_id, jsonb_build_object(
      'nga', (SELECT emri FROM public.lokacionet WHERE id = OLD.reparti_id),
      'ne', (SELECT emri FROM public.lokacionet WHERE id = NEW.reparti_id)));
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS m23_audit_reparti ON public.staff_profiles;
CREATE TRIGGER m23_audit_reparti
AFTER UPDATE OF reparti_id ON public.staff_profiles
FOR EACH ROW EXECUTE FUNCTION public._m23_audit_reparti();

-- Roli (nga aplikacioni ose nga SQL Editor).
CREATE OR REPLACE FUNCTION public._m23_audit_roli()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role THEN
    PERFORM public._m23_shkruaj('ROLI_NDRYSHUAR', NEW.user_id,
      jsonb_build_object('nga', OLD.role::text, 'ne', NEW.role::text));
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS m23_audit_roli ON public.user_roles;
CREATE TRIGGER m23_audit_roli
AFTER UPDATE OF role ON public.user_roles
FOR EACH ROW EXECUTE FUNCTION public._m23_audit_roli();

-- Caktivizimi dhe aktivizimi.
CREATE OR REPLACE FUNCTION public._m23_audit_caktivizimi()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public._m23_shkruaj('LLOGARIA_AKTIVIZUAR', OLD.user_id, '{}'::jsonb);
    RETURN OLD;
  END IF;
  PERFORM public._m23_shkruaj('LLOGARIA_CAKTIVIZUAR', NEW.user_id, jsonb_build_object('arsyeja', NEW.arsyeja));
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS m23_audit_caktivizimi ON public.llogarite_e_caktivizuara;
CREATE TRIGGER m23_audit_caktivizimi
AFTER INSERT OR DELETE ON public.llogarite_e_caktivizuara
FOR EACH ROW EXECUTE FUNCTION public._m23_audit_caktivizimi();

-- Struktura (M13): vend i ri ose aktiv/joaktiv.
CREATE OR REPLACE FUNCTION public._m23_audit_lokacionet()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public._m23_shkruaj('LOKACIONI_SHTUAR', NEW.id,
      jsonb_build_object('lloji', NEW.lloji, 'kodi', NEW.kodi, 'emri', NEW.emri));
  ELSIF NEW.aktiv IS DISTINCT FROM OLD.aktiv THEN
    PERFORM public._m23_shkruaj(CASE WHEN NEW.aktiv THEN 'LOKACIONI_AKTIVIZUAR' ELSE 'LOKACIONI_CAKTIVIZUAR' END, NEW.id,
      jsonb_build_object('lloji', NEW.lloji, 'kodi', NEW.kodi, 'emri', NEW.emri));
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS m23_audit_lokacionet ON public.lokacionet;
CREATE TRIGGER m23_audit_lokacionet
AFTER INSERT OR UPDATE OF aktiv ON public.lokacionet
FOR EACH ROW EXECUTE FUNCTION public._m23_audit_lokacionet();

-- Afatet e eskalimit (M12) dhe cilesimet e spitalit (M18).
CREATE OR REPLACE FUNCTION public._m23_audit_rregullat()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.minuta IS DISTINCT FROM OLD.minuta OR NEW.aktiv IS DISTINCT FROM OLD.aktiv THEN
    PERFORM public._m23_shkruaj('AFATI_NDRYSHUAR', NULL,
      jsonb_build_object('kategoria', NEW.kategoria, 'minuta', NEW.minuta, 'aktiv', NEW.aktiv));
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS m23_audit_rregullat ON public.rregullat_e_eskalimit;
CREATE TRIGGER m23_audit_rregullat
AFTER INSERT OR UPDATE ON public.rregullat_e_eskalimit
FOR EACH ROW EXECUTE FUNCTION public._m23_audit_rregullat();

CREATE OR REPLACE FUNCTION public._m23_audit_cilesimet()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.aktiv IS DISTINCT FROM OLD.aktiv THEN
    PERFORM public._m23_shkruaj('CILESIMI_NDRYSHUAR', NULL,
      jsonb_build_object('celesi', NEW.celesi, 'aktiv', NEW.aktiv));
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS m23_audit_cilesimet ON public.cilesimet_e_spitalit;
CREATE TRIGGER m23_audit_cilesimet
AFTER INSERT OR UPDATE ON public.cilesimet_e_spitalit
FOR EACH ROW EXECUTE FUNCTION public._m23_audit_cilesimet();

REVOKE ALL ON FUNCTION public._m23_mbro_auditimin() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._m23_audit_licencat() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._m23_audit_reparti() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._m23_audit_roli() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._m23_audit_caktivizimi() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._m23_audit_lokacionet() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._m23_audit_rregullat() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._m23_audit_cilesimet() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------
-- 3. Veprimet e administratorit mbi llogarite e stafit
-- ---------------------------------------------------------------

-- Ndryshon rolin vetem midis roleve te stafit. Jo vetes, jo ADMIN, jo pacientet.
CREATE OR REPLACE FUNCTION public.ndrysho_rolin(p_perdoruesi uuid, p_roli text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tani text;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
  IF p_perdoruesi = auth.uid() THEN
    RAISE EXCEPTION 'Nuk mund ta ndryshosh rolin tënd.' USING ERRCODE = '42501';
  END IF;
  IF p_roli IS NULL OR p_roli NOT IN ('DOCTOR', 'NURSE', 'HEAD_NURSE', 'CLEANER') THEN
    RAISE EXCEPTION 'Ky rol nuk jepet nga aplikacioni.' USING ERRCODE = '42501';
  END IF;
  SELECT role::text INTO v_tani FROM public.user_roles WHERE user_id = p_perdoruesi FOR UPDATE;
  IF v_tani IS NULL OR v_tani NOT IN ('DOCTOR', 'NURSE', 'HEAD_NURSE', 'CLEANER') THEN
    RAISE EXCEPTION 'Roli i kësaj llogarie nuk ndryshohet nga aplikacioni.' USING ERRCODE = '42501';
  END IF;
  IF v_tani = p_roli THEN
    RETURN;
  END IF;
  -- Literal i formatuar: vlen si per kolonen enum app_role, si per text.
  EXECUTE format('UPDATE public.user_roles SET role = %L WHERE user_id = %L', p_roli, p_perdoruesi);
END;
$$;

CREATE OR REPLACE FUNCTION public.caktivizo_llogarine(p_perdoruesi uuid, p_arsyeja text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_roli text;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
  IF p_perdoruesi = auth.uid() THEN
    RAISE EXCEPTION 'Nuk mund ta çaktivizosh llogarinë tënde.' USING ERRCODE = '42501';
  END IF;
  SELECT role::text INTO v_roli FROM public.user_roles WHERE user_id = p_perdoruesi;
  IF v_roli IS NULL OR v_roli NOT IN ('DOCTOR', 'NURSE', 'HEAD_NURSE', 'CLEANER') THEN
    RAISE EXCEPTION 'Vetëm llogaritë e stafit çaktivizohen nga aplikacioni.' USING ERRCODE = '42501';
  END IF;
  IF char_length(btrim(coalesce(p_arsyeja, ''))) NOT BETWEEN 3 AND 200 THEN
    RAISE EXCEPTION 'Shkruaj arsyen (3 deri në 200 shenja).' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.llogarite_e_caktivizuara (user_id, arsyeja, caktivizuar_nga)
  VALUES (p_perdoruesi, btrim(p_arsyeja), auth.uid())
  ON CONFLICT (user_id) DO NOTHING;
END;
$$;

CREATE OR REPLACE FUNCTION public.aktivizo_llogarine(p_perdoruesi uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
  DELETE FROM public.llogarite_e_caktivizuara WHERE user_id = p_perdoruesi;
END;
$$;

-- ---------------------------------------------------------------
-- 4. Leximet e administratorit (vetem te dhena operative)
-- ---------------------------------------------------------------

-- Reparti i nje kerkese kujdesi: nga dhoma e kerkeses ose nga hospitalizimi.
CREATE OR REPLACE FUNCTION public._m23_reparti_i_kerkeses(p_dhoma uuid, p_hospitalizimi uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(
    (SELECT prind_id FROM public.lokacionet WHERE id = p_dhoma),
    (SELECT l.prind_id FROM public.hospitalizimet h JOIN public.lokacionet l ON l.id = h.dhoma_id WHERE h.id = p_hospitalizimi)
  );
$$;
REVOKE ALL ON FUNCTION public._m23_reparti_i_kerkeses(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- Emri i stafit pa email (profili; ndryshe NULL).
CREATE OR REPLACE FUNCTION public._m23_emri(p_user uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p.emri || ' ' || p.mbiemri FROM public.staff_profiles p WHERE p.user_id = p_user;
$$;
REVOKE ALL ON FUNCTION public._m23_emri(uuid) FROM PUBLIC, anon, authenticated;

-- Statusi i licences per nje llogari (NULL kur roli s'ka nevoje).
CREATE OR REPLACE FUNCTION public._m23_statusi_i_licences(p_user uuid, p_roli text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN public._m22_oda_e_rolit(p_roli) IS NULL THEN NULL
    WHEN l.user_id IS NULL OR l.oda <> public._m22_oda_e_rolit(p_roli) THEN 'MUNGON'
    WHEN l.vlen_deri < public._m22_sot() THEN 'SKADUAR'
    WHEN l.vlen_deri < public._m22_sot() + 30 THEN 'SKADON'
    ELSE 'E_VLEFSHME'
  END
  FROM (SELECT 1) x
  LEFT JOIN public.licencat_profesionale l ON l.user_id = p_user;
$$;
REVOKE ALL ON FUNCTION public._m23_statusi_i_licences(uuid, text) FROM PUBLIC, anon, authenticated;

-- Pasqyra e spitalit. p_reparti = NULL per te gjitha; p_nga = fillimi i periudhes
-- (NULL = pa kufi) per kerkesat e reja dhe te perfunduarat. Gjendja aktuale
-- (te hapurat, dhomat, stafi) nuk varet nga periudha.
CREATE OR REPLACE FUNCTION public.admin_pasqyra(p_reparti uuid DEFAULT NULL, p_nga timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v jsonb;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);

  WITH stafi AS (
    SELECT r.user_id, r.role::text AS roli, d.statusi AS disp,
           public._m22_licenca_vlen(r.user_id) AS lejohet,
           EXISTS (SELECT 1 FROM public.llogarite_e_caktivizuara c WHERE c.user_id = r.user_id) AS caktivizuar,
           public._m23_statusi_i_licences(r.user_id, r.role::text) AS licenca
    FROM public.user_roles r
    LEFT JOIN public.staff_profiles p ON p.user_id = r.user_id
    LEFT JOIN public.disponueshmeria d ON d.user_id = r.user_id
    WHERE r.role::text IN ('DOCTOR', 'NURSE', 'HEAD_NURSE', 'CLEANER')
      AND (p_reparti IS NULL OR p.reparti_id = p_reparti)
  ),
  kr AS (
    SELECT sr.*, public._m23_reparti_i_kerkeses(sr.dhoma_id, sr.hospitalizimi_id) AS reparti_id,
           EXISTS (
             SELECT 1 FROM public.rregullat_e_eskalimit g
             WHERE g.kategoria = sr.kategoria AND g.aktiv
               AND sr.statusi = 'PENDING' AND sr.krijuar_me < now() - make_interval(mins => g.minuta)
           ) AS me_vonese
    FROM public.service_requests sr
  ),
  krf AS (SELECT * FROM kr WHERE p_reparti IS NULL OR kr.reparti_id = p_reparti),
  kp AS (
    SELECT k.*, l.prind_id AS reparti_id
    FROM public.kerkesat_pastrimit k
    LEFT JOIN public.lokacionet l ON l.id = k.dhoma_id
    WHERE k.burimi <> 'PASTRUES' AND (p_reparti IS NULL OR l.prind_id = p_reparti)
  ),
  dh AS (
    SELECT d.statusi FROM public.dhomat_me_status() d
    JOIN public.lokacionet l ON l.id = d.id
    WHERE p_reparti IS NULL OR l.prind_id = p_reparti
  )
  SELECT jsonb_build_object(
    'stafi', jsonb_build_object(
      'mjeket', (SELECT count(*) FROM stafi WHERE roli = 'DOCTOR'),
      'mjeket_aktive', (SELECT count(*) FROM stafi WHERE roli = 'DOCTOR' AND lejohet),
      'infermieret', (SELECT count(*) FROM stafi WHERE roli = 'NURSE'),
      'infermieret_aktive', (SELECT count(*) FROM stafi WHERE roli = 'NURSE' AND lejohet),
      'kryeinfermieret', (SELECT count(*) FROM stafi WHERE roli = 'HEAD_NURSE'),
      'kryeinfermieret_aktive', (SELECT count(*) FROM stafi WHERE roli = 'HEAD_NURSE' AND lejohet),
      'pastruesit', (SELECT count(*) FROM stafi WHERE roli = 'CLEANER'),
      'pastruesit_aktive', (SELECT count(*) FROM stafi WHERE roli = 'CLEANER' AND lejohet),
      'te_lire', (SELECT count(*) FROM stafi WHERE disp = 'I_LIRE' AND lejohet),
      'te_zene', (SELECT count(*) FROM stafi WHERE disp = 'I_ZENE' AND lejohet),
      'ne_pushim', (SELECT count(*) FROM stafi WHERE disp = 'NE_PUSHIM' AND lejohet),
      'jashte_sherbimit', (SELECT count(*) FROM stafi WHERE disp = 'JASHTE_SHERBIMIT'),
      'caktivizuar', (SELECT count(*) FROM stafi WHERE caktivizuar),
      'licenca_pa_vlere', (SELECT count(*) FROM stafi WHERE licenca IN ('MUNGON', 'SKADUAR')),
      'licenca_skadon', (SELECT count(*) FROM stafi WHERE licenca = 'SKADON')
    ),
    'kerkesat', jsonb_build_object(
      'pa_caktuar', (SELECT count(*) FROM krf WHERE statusi = 'PENDING'),
      'pranuar', (SELECT count(*) FROM krf WHERE statusi = 'ACCEPTED'),
      'ne_proces', (SELECT count(*) FROM krf WHERE statusi IN ('IN_PROGRESS', 'FOLLOW_UP')),
      'te_eskaluara', (SELECT count(*) FROM krf WHERE statusi IN ('ESCALATED', 'DOCTOR_RESPONDED')),
      'me_vonese', (SELECT count(*) FROM krf WHERE me_vonese),
      'urgjente', (SELECT count(*) FROM krf WHERE prioriteti = 'larte' AND statusi NOT IN ('COMPLETED', 'CANCELLED')),
      'te_reja', (SELECT count(*) FROM krf WHERE p_nga IS NULL OR krijuar_me >= p_nga),
      'perfunduar', (SELECT count(*) FROM krf WHERE statusi = 'COMPLETED' AND (p_nga IS NULL OR perditesuar_me >= p_nga)),
      'anuluar', (SELECT count(*) FROM krf WHERE statusi = 'CANCELLED' AND (p_nga IS NULL OR perditesuar_me >= p_nga))
    ),
    'pastrimi', jsonb_build_object(
      'ne_pritje', (SELECT count(*) FROM kp WHERE statusi = 'ne_pritje'),
      'marre', (SELECT count(*) FROM kp WHERE statusi = 'ne_proces' AND filluar_me IS NULL),
      'ne_pastrim', (SELECT count(*) FROM kp WHERE statusi = 'ne_proces' AND filluar_me IS NOT NULL),
      'per_inspektim', (SELECT count(*) FROM kp WHERE statusi = 'perfunduar' AND kerkon_inspektim AND inspektuar_me IS NULL),
      'verifikuar', (SELECT count(*) FROM kp WHERE inspektimi_ok IS TRUE AND (p_nga IS NULL OR inspektuar_me >= p_nga)),
      'perfunduar', (SELECT count(*) FROM kp WHERE statusi = 'perfunduar' AND (p_nga IS NULL OR perfunduar_me >= p_nga))
    ),
    'dhomat', jsonb_build_object(
      'gjithsej', (SELECT count(*) FROM dh),
      'e_zene', (SELECT count(*) FROM dh WHERE statusi = 'E_ZENE'),
      'e_gatshme', (SELECT count(*) FROM dh WHERE statusi = 'E_GATSHME'),
      'per_pastrim', (SELECT count(*) FROM dh WHERE statusi = 'PER_PASTRIM'),
      'ne_pastrim', (SELECT count(*) FROM dh WHERE statusi = 'NE_PASTRIM'),
      'per_inspektim', (SELECT count(*) FROM dh WHERE statusi = 'PER_INSPEKTIM')
    ),
    'pacientet_aktive', (
      SELECT count(*) FROM public.hospitalizimet h
      LEFT JOIN public.lokacionet l ON l.id = h.dhoma_id
      WHERE h.statusi = 'AKTIV' AND (p_reparti IS NULL OR l.prind_id = p_reparti)
    ),
    'sinjale_iot', (
      SELECT count(*) FROM public.sinjalet_iot s
      JOIN public.pajisjet_iot p ON p.id = s.pajisja_id AND p.aktive
      JOIN public.lokacionet l ON l.id = p.lokacioni_id
      WHERE s.statusi = 'HAPUR' AND (p_reparti IS NULL OR l.prind_id = p_reparti)
    ),
    'perditesuar_me', now()
  ) INTO v;

  RETURN v;
END;
$$;

-- Ngarkesa e stafit: detyrat aktive dhe te kryerat ne 7 ditet e fundit.
CREATE OR REPLACE FUNCTION public.admin_ngarkesa(p_reparti uuid DEFAULT NULL)
RETURNS TABLE (
  user_id uuid, emri text, roli text, reparti_id uuid, reparti text, disponueshmeria text,
  aktive boolean, arsyeja text, licenca text, ne_pune integer, kryer_7d integer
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
         public._m23_emri(r.user_id),
         r.role::text,
         p.reparti_id,
         l.emri,
         d.statusi,
         c.user_id IS NULL,
         c.arsyeja,
         public._m23_statusi_i_licences(r.user_id, r.role::text),
         (CASE r.role::text
           WHEN 'DOCTOR' THEN (
             SELECT count(*) FROM public.task_escalations e
             WHERE e.mjeku_id = r.user_id AND e.statusi IN ('PENDING_REVIEW', 'ACCEPTED'))
           WHEN 'CLEANER' THEN (
             SELECT count(*) FROM public.kerkesat_pastrimit k
             WHERE k.marre_nga = r.user_id AND k.statusi = 'ne_proces')
           ELSE (
             SELECT count(*) FROM public.service_requests s
             WHERE s.infermieri_id = r.user_id
               AND s.statusi IN ('ACCEPTED', 'IN_PROGRESS', 'FOLLOW_UP', 'ESCALATED', 'DOCTOR_RESPONDED'))
             + (SELECT count(*) FROM public.detyrat_e_kujdesit t
                WHERE coalesce(t.pranuar_nga, t.caktuar_te) = r.user_id AND t.statusi IN ('KRIJUAR', 'PRANUAR'))
         END)::integer,
         (CASE r.role::text
           WHEN 'DOCTOR' THEN (
             SELECT count(*) FROM public.doctor_responses x
             WHERE x.mjeku_id = r.user_id AND x.krijuar_me > now() - interval '7 days')
           WHEN 'CLEANER' THEN (
             SELECT count(*) FROM public.kerkesat_pastrimit k
             WHERE k.marre_nga = r.user_id AND k.perfunduar_me > now() - interval '7 days')
           ELSE (
             SELECT count(*) FROM public.task_status_history h
             WHERE h.aktori_id = r.user_id AND h.statusi_ri = 'COMPLETED' AND h.ndodhur_me > now() - interval '7 days')
             + (SELECT count(*) FROM public.detyrat_e_kujdesit t
                WHERE t.pranuar_nga = r.user_id AND t.statusi = 'KRYER' AND t.mbyllur_me > now() - interval '7 days')
         END)::integer
  FROM public.user_roles r
  LEFT JOIN public.staff_profiles p ON p.user_id = r.user_id
  LEFT JOIN public.lokacionet l ON l.id = p.reparti_id
  LEFT JOIN public.disponueshmeria d ON d.user_id = r.user_id
  LEFT JOIN public.llogarite_e_caktivizuara c ON c.user_id = r.user_id
  WHERE r.role::text IN ('DOCTOR', 'NURSE', 'HEAD_NURSE', 'CLEANER')
    AND (p_reparti IS NULL OR p.reparti_id = p_reparti)
  ORDER BY r.role::text, p.mbiemri NULLS LAST, p.emri;
END;
$$;

-- Operacionet: kerkesat e kujdesit dhe te pastrimit (radha e perbashket), te
-- hapura ose te mbyllura ne 24 oret e fundit. Pa pershkrim dhe pa pacient.
-- statusi i pastrimit perkthehet: PENDING, ACCEPTED (marre), IN_PROGRESS,
-- PER_INSPEKTIM, VERIFIKUAR, COMPLETED.
CREATE OR REPLACE FUNCTION public.admin_operacionet(p_reparti uuid DEFAULT NULL, p_limit integer DEFAULT 80)
RETURNS TABLE (
  id uuid, lloji text, kategoria text, dhoma text, reparti text, statusi text, prioriteti text,
  burimi text, krijuar_me timestamptz, perditesuar_me timestamptz, pergjegjesi text, me_vonese boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
  RETURN QUERY
  SELECT * FROM (
    SELECT sr.id, 'KUJDES'::text, sr.kategoria, sr.dhoma, rl.emri, sr.statusi, sr.prioriteti, sr.burimi,
           sr.krijuar_me, sr.perditesuar_me, public._m23_emri(sr.infermieri_id),
           EXISTS (
             SELECT 1 FROM public.rregullat_e_eskalimit g
             WHERE g.kategoria = sr.kategoria AND g.aktiv
               AND sr.statusi = 'PENDING' AND sr.krijuar_me < now() - make_interval(mins => g.minuta))
    FROM public.service_requests sr
    LEFT JOIN public.lokacionet rl ON rl.id = public._m23_reparti_i_kerkeses(sr.dhoma_id, sr.hospitalizimi_id)
    WHERE (sr.statusi NOT IN ('COMPLETED', 'CANCELLED') OR sr.perditesuar_me > now() - interval '24 hours')
      AND (p_reparti IS NULL OR rl.id = p_reparti)
    UNION ALL
    SELECT k.id, 'PASTRIM'::text, 'pastrim'::text, k.dhoma, rl.emri,
           CASE
             WHEN k.statusi = 'ne_pritje' THEN 'PENDING'
             WHEN k.statusi = 'ne_proces' AND k.filluar_me IS NULL THEN 'ACCEPTED'
             WHEN k.statusi = 'ne_proces' THEN 'IN_PROGRESS'
             WHEN k.kerkon_inspektim AND k.inspektuar_me IS NULL THEN 'PER_INSPEKTIM'
             WHEN k.inspektimi_ok IS TRUE THEN 'VERIFIKUAR'
             ELSE 'COMPLETED'
           END,
           k.prioriteti, k.burimi, k.created_at,
           coalesce(k.inspektuar_me, k.perfunduar_me, k.filluar_me, k.marre_me, k.created_at),
           public._m23_emri(k.marre_nga),
           false
    FROM public.kerkesat_pastrimit k
    LEFT JOIN public.lokacionet dl ON dl.id = k.dhoma_id
    LEFT JOIN public.lokacionet rl ON rl.id = dl.prind_id
    WHERE k.burimi <> 'PASTRUES'
      AND (k.statusi <> 'perfunduar'
           OR (k.kerkon_inspektim AND k.inspektuar_me IS NULL)
           OR coalesce(k.inspektuar_me, k.perfunduar_me) > now() - interval '24 hours')
      AND (p_reparti IS NULL OR rl.id = p_reparti)
  ) o
  ORDER BY (o.statusi IN ('COMPLETED', 'VERIFIKUAR', 'CANCELLED')), o.krijuar_me DESC
  LIMIT greatest(1, least(coalesce(p_limit, 80), 200));
END;
$$;

-- Historia e statuseve te nje kerkese kujdesi: kush, kur, cfare. Pa shenimet.
CREATE OR REPLACE FUNCTION public.admin_historia_e_kerkeses(p_kerkesa uuid)
RETURNS TABLE (statusi_vjeter text, statusi_ri text, aktori text, roli text, ndodhur_me timestamptz)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
  RETURN QUERY
  SELECT h.statusi_vjeter, h.statusi_ri, public._m23_emri(h.aktori_id), r.role::text, h.ndodhur_me
  FROM public.task_status_history h
  LEFT JOIN public.user_roles r ON r.user_id = h.aktori_id
  WHERE h.kerkesa_id = p_kerkesa
  ORDER BY h.ndodhur_me;
END;
$$;

-- Raportet operative per periudhen (p_nga NULL = gjithe historia).
CREATE OR REPLACE FUNCTION public.admin_raportet(p_nga timestamptz DEFAULT NULL, p_reparti uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v jsonb;
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);

  WITH kr AS (
    SELECT sr.id, sr.kategoria, sr.statusi, sr.krijuar_me,
           public._m23_reparti_i_kerkeses(sr.dhoma_id, sr.hospitalizimi_id) AS reparti_id,
           (SELECT min(h.ndodhur_me) FROM public.task_status_history h WHERE h.kerkesa_id = sr.id AND h.statusi_ri = 'ACCEPTED') AS pranuar_me,
           (SELECT min(h.ndodhur_me) FROM public.task_status_history h WHERE h.kerkesa_id = sr.id AND h.statusi_ri = 'COMPLETED') AS perfunduar_me
    FROM public.service_requests sr
    WHERE p_nga IS NULL OR sr.krijuar_me >= p_nga
  ),
  krf AS (SELECT * FROM kr WHERE p_reparti IS NULL OR kr.reparti_id = p_reparti),
  kp AS (
    SELECT k.* FROM public.kerkesat_pastrimit k
    LEFT JOIN public.lokacionet l ON l.id = k.dhoma_id
    WHERE k.burimi <> 'PASTRUES' AND (p_nga IS NULL OR k.created_at >= p_nga)
      AND (p_reparti IS NULL OR l.prind_id = p_reparti)
  )
  SELECT jsonb_build_object(
    'kerkesat', jsonb_build_object(
      'gjithsej', (SELECT count(*) FROM krf),
      'perfunduar', (SELECT count(*) FROM krf WHERE statusi = 'COMPLETED'),
      'anuluar', (SELECT count(*) FROM krf WHERE statusi = 'CANCELLED'),
      'hapur', (SELECT count(*) FROM krf WHERE statusi NOT IN ('COMPLETED', 'CANCELLED')),
      'pranimi_min', (SELECT round(avg(extract(epoch FROM (pranuar_me - krijuar_me)) / 60)::numeric, 1) FROM krf WHERE pranuar_me IS NOT NULL),
      'perfundimi_min', (SELECT round(avg(extract(epoch FROM (perfunduar_me - krijuar_me)) / 60)::numeric, 1) FROM krf WHERE perfunduar_me IS NOT NULL),
      'sipas_kategorise', coalesce((
        SELECT jsonb_agg(jsonb_build_object('kategoria', kategoria, 'gjithsej', n, 'perfunduar', p) ORDER BY n DESC)
        FROM (SELECT kategoria, count(*) AS n, count(*) FILTER (WHERE statusi = 'COMPLETED') AS p FROM krf GROUP BY kategoria) x
      ), '[]'::jsonb),
      'sipas_repartit', coalesce((
        SELECT jsonb_agg(jsonb_build_object('reparti', coalesce(l.emri, '—'), 'gjithsej', n, 'perfunduar', p) ORDER BY n DESC)
        FROM (SELECT reparti_id, count(*) AS n, count(*) FILTER (WHERE statusi = 'COMPLETED') AS p FROM krf GROUP BY reparti_id) x
        LEFT JOIN public.lokacionet l ON l.id = x.reparti_id
      ), '[]'::jsonb)
    ),
    'pastrimi', jsonb_build_object(
      'gjithsej', (SELECT count(*) FROM kp),
      'perfunduar', (SELECT count(*) FROM kp WHERE statusi = 'perfunduar'),
      'koha_min', (SELECT round(avg(extract(epoch FROM (perfunduar_me - created_at)) / 60)::numeric, 1) FROM kp WHERE perfunduar_me IS NOT NULL),
      'inspektuar_ok', (SELECT count(*) FROM kp WHERE inspektimi_ok IS TRUE),
      'kthyer', (SELECT count(*) FROM kp WHERE inspektimi_ok IS FALSE)
    ),
    'iot', jsonb_build_object(
      'sinjale', (SELECT count(*) FROM public.sinjalet_iot s WHERE p_nga IS NULL OR s.krijuar_me >= p_nga),
      'trajtuar', (SELECT count(*) FROM public.sinjalet_iot s WHERE s.statusi <> 'HAPUR' AND (p_nga IS NULL OR s.krijuar_me >= p_nga))
    )
  ) INTO v;
  RETURN v;
END;
$$;

-- Struktura e spitalit me numra (stafi i caktuar, pacientet aktive ne dhome).
CREATE OR REPLACE FUNCTION public.admin_struktura()
RETURNS TABLE (
  id uuid, lloji text, prind_id uuid, kodi text, emri text, aktiv boolean,
  femijet integer, stafi integer, pacientet integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
  RETURN QUERY
  SELECT l.id, l.lloji, l.prind_id, l.kodi, l.emri, l.aktiv,
         (SELECT count(*) FROM public.lokacionet f WHERE f.prind_id = l.id)::integer,
         (SELECT count(*) FROM public.staff_profiles p WHERE p.reparti_id = l.id)::integer,
         (SELECT count(*) FROM public.hospitalizimet h WHERE h.dhoma_id = l.id AND h.statusi = 'AKTIV')::integer
  FROM public.lokacionet l
  ORDER BY l.lloji, l.kodi;
END;
$$;

-- Regjistri i auditimit me emra (vetem lexim).
CREATE OR REPLACE FUNCTION public.admin_auditimi(p_limit integer DEFAULT 100)
RETURNS TABLE (id bigint, ndodhur_me timestamptz, aktori text, veprimi text, objekti text, detajet jsonb)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public._m5_kerko_rolin(ARRAY['ADMIN']);
  RETURN QUERY
  SELECT a.id, a.ndodhur_me,
         CASE WHEN a.aktori_id IS NULL THEN NULL ELSE coalesce(public._m23_emri(a.aktori_id), r.role::text) END,
         a.veprimi,
         coalesce(public._m23_emri(a.objekti_id), (SELECT l.emri FROM public.lokacionet l WHERE l.id = a.objekti_id)),
         a.detajet
  FROM public.auditimi_admin a
  LEFT JOIN public.user_roles r ON r.user_id = a.aktori_id
  ORDER BY a.ndodhur_me DESC, a.id DESC
  LIMIT greatest(1, least(coalesce(p_limit, 100), 300));
END;
$$;

-- ---------------------------------------------------------------
-- 5. Te drejtat
-- ---------------------------------------------------------------

REVOKE ALL ON FUNCTION public.llogaria_ime() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ndrysho_rolin(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.caktivizo_llogarine(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.aktivizo_llogarine(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_pasqyra(uuid, timestamptz) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_ngarkesa(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_operacionet(uuid, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_historia_e_kerkeses(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_raportet(timestamptz, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_struktura() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_auditimi(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.llogaria_ime() TO authenticated;
GRANT EXECUTE ON FUNCTION public.ndrysho_rolin(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.caktivizo_llogarine(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.aktivizo_llogarine(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_pasqyra(uuid, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_ngarkesa(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_operacionet(uuid, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_historia_e_kerkeses(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_raportet(timestamptz, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_struktura() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_auditimi(integer) TO authenticated;
