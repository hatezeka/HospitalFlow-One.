-- HospitalFlow One — testet e databazes (RLS, RPC, kufizimet, konkurrenca).
--
-- Ekzekutohen pas 00_shim_supabase.sql dhe te gjitha migrimeve, ne nje
-- databaze lokale te perkohshme (shih run-db-tests.mjs). Perdoruesit jane
-- sintetike (@t.hf). Cdo deshtim ndal ekzekutimin me "TEST FAILED".

\set ON_ERROR_STOP 1
\set QUIET 1
\pset tuples_only on
\pset format unaligned
SET client_min_messages = warning;

-- ---------------------------------------------------------------
-- Ndihmesat e testit
-- ---------------------------------------------------------------

DROP SCHEMA IF EXISTS hf_test CASCADE;
CREATE SCHEMA hf_test;
GRANT USAGE ON SCHEMA hf_test TO anon, authenticated;

CREATE FUNCTION hf_test.perdorues(p_email text, p_roli text)
RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE v_id uuid;
BEGIN
  INSERT INTO auth.users (email) VALUES (p_email) RETURNING id INTO v_id;
  IF p_roli IS NOT NULL THEN
    UPDATE public.user_roles SET role = p_roli::public.app_role WHERE user_id = v_id;
  END IF;
  RETURN v_id;
END $$;

-- Kalon ne rolin "authenticated" si perdoruesi i dhene (si JWT i Supabase).
CREATE FUNCTION hf_test.si(p_email text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', (SELECT id::text FROM auth.users WHERE email = p_email), false);
  PERFORM set_config('role', 'authenticated', false);
END $$;

CREATE FUNCTION hf_test.anonim()
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '', false);
  PERFORM set_config('role', 'anon', false);
END $$;

CREATE FUNCTION hf_test.pohim(p_kushti boolean, p_mesazhi text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_kushti IS NOT TRUE THEN
    RAISE EXCEPTION 'TEST FAILED: %', p_mesazhi;
  END IF;
END $$;

CREATE FUNCTION hf_test.pritet_gabim(p_sql text, p_kodi text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  RAISE EXCEPTION 'TEST FAILED: pritej gabimi % por komanda kaloi: %', p_kodi, p_sql;
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM LIKE 'TEST FAILED:%' THEN
    RAISE;
  END IF;
  IF SQLSTATE <> p_kodi THEN
    RAISE EXCEPTION 'TEST FAILED: pritej % por erdhi % (%) per: %', p_kodi, SQLSTATE, SQLERRM, p_sql;
  END IF;
END $$;

GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA hf_test TO anon, authenticated;

-- Perdoruesit sintetike
SELECT hf_test.perdorues('inf1@t.hf', 'NURSE');
SELECT hf_test.perdorues('inf2@t.hf', 'NURSE');
SELECT hf_test.perdorues('mjek1@t.hf', 'DOCTOR');
SELECT hf_test.perdorues('mjek2@t.hf', 'DOCTOR');
SELECT hf_test.perdorues('pastr1@t.hf', 'CLEANER');
SELECT hf_test.perdorues('pastr2@t.hf', 'CLEANER');
SELECT hf_test.perdorues('iri@t.hf', NULL);  -- llogari e re, roli nga trigger-i

\echo 'T01 PASS  zinxhiri i migrimeve u aplikua ne databaze te re'

-- ---------------------------------------------------------------
\echo 'T02 llogaria e re merr PATIENT nga trigger-i dhe nuk krijon kerkesa'
SELECT hf_test.pohim(
  (SELECT role::text FROM public.user_roles r JOIN auth.users u ON u.id = r.user_id WHERE u.email = 'iri@t.hf') = 'PATIENT',
  'roli default duhet te jete PATIENT');
SELECT hf_test.si('iri@t.hf');
SELECT hf_test.pritet_gabim(
  $$SELECT public.krijo_kerkese('asistence', '101', 'Kerkese nga pacienti', 'normal')$$, '42501');
RESET ROLE;
\echo 'T02 PASS'

-- ---------------------------------------------------------------
\echo 'T03 anon nuk lexon dhe nuk therret RPC'
SELECT hf_test.anonim();
SELECT hf_test.pritet_gabim($$SELECT count(*) FROM public.service_requests$$, '42501');
SELECT hf_test.pritet_gabim($$SELECT count(*) FROM public.kerkesat_pastrimit$$, '42501');
SELECT hf_test.pritet_gabim($$SELECT count(*) FROM public.appointments$$, '42501');
SELECT hf_test.pritet_gabim(
  $$SELECT public.krijo_kerkese('asistence', '101', 'Anonim', 'normal')$$, '42501');
RESET ROLE;
\echo 'T03 PASS'

-- ---------------------------------------------------------------
\echo 'T04 asnje perdorues nuk ndryshon rolin e vet'
SELECT hf_test.si('pastr1@t.hf');
SELECT hf_test.pritet_gabim($$UPDATE public.user_roles SET role = 'ADMIN'$$, '42501');
SELECT hf_test.pritet_gabim(
  $$INSERT INTO public.user_roles (user_id, role) VALUES (auth.uid(), 'ADMIN')$$, '42501');
SELECT hf_test.pohim((SELECT count(*) FROM public.user_roles) = 1, 'lexon vetem rreshtin e vet');
RESET ROLE;
\echo 'T04 PASS'

-- ---------------------------------------------------------------
\echo 'T05 infermieri krijon kerkese; etiketa e pacientit injorohet; idempotenca'
SELECT hf_test.si('inf1@t.hf');
SELECT hf_test.pohim(
  (SELECT pacienti_etiketa IS NULL FROM public.krijo_kerkese(
     'asistence', '201', 'T05 ndihme ne leviz', 'larte', 'B', 'Emri Mbiemri',
     '11111111-1111-1111-1111-111111111111')),
  'pacienti_etiketa duhet te jete NULL');
SELECT hf_test.pohim(
  (SELECT count(*) FROM public.service_requests WHERE celesi_idempotence = '11111111-1111-1111-1111-111111111111') = 1,
  'kerkesa krijohet nje here');
SELECT hf_test.pohim(
  (SELECT id FROM public.krijo_kerkese('asistence', '201', 'T05 ndihme ne leviz', 'larte', 'B', NULL,
     '11111111-1111-1111-1111-111111111111'))
  = (SELECT id FROM public.service_requests WHERE celesi_idempotence = '11111111-1111-1111-1111-111111111111'),
  'thirrja e perseritur kthen te njejten kerkese');
SELECT hf_test.pritet_gabim(
  $$UPDATE public.service_requests SET statusi = 'COMPLETED'$$, '42501');
RESET ROLE;
SELECT hf_test.pritet_gabim(
  $$INSERT INTO public.service_requests (kategoria, dhoma, pershkrimi, krijuar_nga, pacienti_etiketa)
    SELECT 'tjeter', '1', 'test direkt', id, 'X' FROM auth.users WHERE email = 'inf1@t.hf'$$, '23514');
\echo 'T05 PASS'

-- ---------------------------------------------------------------
\echo 'T06 pranimi atomik: vetem nje infermier e merr kerkesen'
SELECT id AS req_id FROM public.service_requests WHERE pershkrimi = 'T05 ndihme ne leviz' \gset
SELECT hf_test.si('inf2@t.hf');
SELECT hf_test.pohim((SELECT statusi FROM public.prano_kerkesen(:'req_id')) = 'ACCEPTED', 'inf2 e pranon');
RESET ROLE;
SELECT hf_test.si('inf1@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.prano_kerkesen(%L)', :'req_id'), 'P0001');
SELECT hf_test.pritet_gabim(format('SELECT public.fillo_kerkesen(%L)', :'req_id'), '42501');
RESET ROLE;
\echo 'T06 PASS'

-- ---------------------------------------------------------------
\echo 'T07 rrjedha infermier -> mjek -> infermier deri ne COMPLETED'
SELECT id AS mjek1_id FROM auth.users WHERE email = 'mjek1@t.hf' \gset
SELECT hf_test.si('inf2@t.hf');
SELECT public.fillo_kerkesen(:'req_id');
SELECT id AS esk_id FROM public.eskalo_te_mjeku(:'req_id', :'mjek1_id', 'Pacienti ka nevoje per rishikim') \gset
SELECT hf_test.pritet_gabim(format('SELECT public.perfundo_kerkesen(%L)', :'req_id'), 'P0001');
RESET ROLE;
SELECT hf_test.si('mjek2@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.mjeku_pranon_eskalimin(%L)', :'esk_id'), '42501');
SELECT hf_test.pohim((SELECT count(*) FROM public.service_requests WHERE id = :'req_id') = 0,
  'mjeku tjeter nuk e sheh kerkesen');
RESET ROLE;
SELECT hf_test.si('mjek1@t.hf');
SELECT hf_test.pohim((SELECT count(*) FROM public.service_requests WHERE id = :'req_id') = 1,
  'mjeku i caktuar e sheh kerkesen');
SELECT public.mjeku_pranon_eskalimin(:'esk_id');
SELECT id AS pergj_id FROM public.mjeku_pergjigjet(:'esk_id', 'vazhdim_infermieror', 'Vazhdo kujdesin standard') \gset
RESET ROLE;
SELECT hf_test.si('inf2@t.hf');
SELECT hf_test.pohim((SELECT statusi FROM public.infermieri_konfirmon(:'pergj_id')) = 'FOLLOW_UP', 'konfirmimi -> FOLLOW_UP');
SELECT public.fillo_kerkesen(:'req_id');
SELECT hf_test.pohim((SELECT statusi FROM public.perfundo_kerkesen(:'req_id')) = 'COMPLETED', 'perfundon');
SELECT hf_test.pohim(
  (SELECT count(*) FROM public.task_status_history WHERE kerkesa_id = :'req_id') >= 8,
  'historiku i plote i statusit');
RESET ROLE;
\echo 'T07 PASS'

-- ---------------------------------------------------------------
\echo 'T08 pastrimi: vetem kerkesat e veta, vlera te vlefshme, kolona te mbrojtura'
SELECT hf_test.si('pastr1@t.hf');
INSERT INTO public.kerkesat_pastrimit (dhoma, pershkrimi, prioriteti, statusi)
VALUES ('305', 'Pastrim i dhomes', 'normal', 'ne_pritje');
UPDATE public.kerkesat_pastrimit SET statusi = 'perfunduar' WHERE dhoma = '305';
SELECT hf_test.pritet_gabim(
  $$UPDATE public.kerkesat_pastrimit SET statusi = 'fshire' WHERE dhoma = '305'$$, '23514');
SELECT hf_test.pritet_gabim(
  $$UPDATE public.kerkesat_pastrimit SET prioriteti = 'kritike' WHERE dhoma = '305'$$, '23514');
SELECT hf_test.pritet_gabim(
  $$INSERT INTO public.kerkesat_pastrimit (dhoma, pershkrimi, statusi) VALUES ('306', 'x', 'perfunduar_x')$$, '23514');
SELECT hf_test.pritet_gabim(
  $$UPDATE public.kerkesat_pastrimit SET created_at = now() - interval '1 year'$$, '42501');
SELECT hf_test.pritet_gabim(
  $$UPDATE public.kerkesat_pastrimit SET pronari_id = gen_random_uuid()$$, '42501');
RESET ROLE;
SELECT hf_test.si('pastr2@t.hf');
SELECT hf_test.pohim((SELECT count(*) FROM public.kerkesat_pastrimit) = 0, 'pastruesi tjeter nuk e sheh');
UPDATE public.kerkesat_pastrimit SET statusi = 'ne_pritje';
RESET ROLE;
SELECT hf_test.pohim(
  (SELECT statusi FROM public.kerkesat_pastrimit WHERE dhoma = '305') = 'perfunduar',
  'pastruesi tjeter nuk e ndryshon');
\echo 'T08 PASS'

-- ---------------------------------------------------------------
\echo 'T09 terminet: pa rezervim te dyfishte; kerkesa e lidhur duhet te jete e infermieres'
INSERT INTO public.doctor_schedules (mjeku_id, dita_javes, fillon, mbaron)
SELECT id, d, time '08:00', time '15:00' FROM auth.users CROSS JOIN generate_series(1, 5) d
WHERE email = 'mjek1@t.hf';
SELECT ((date_trunc('week', now() AT TIME ZONE 'Europe/Belgrade') + interval '7 days 9 hours')
        AT TIME ZONE 'Europe/Belgrade') AS slot \gset
SELECT hf_test.si('inf1@t.hf');
SELECT id AS req_inf1 FROM public.krijo_kerkese('koordinim_mjekesor', '410', 'T09 kerkese e inf1', 'normal') \gset
RESET ROLE;
SELECT hf_test.si('inf2@t.hf');
SELECT hf_test.pritet_gabim(
  format('SELECT public.kerko_termin(%L, %L, %L, %L)', :'mjek1_id', :'slot', 'Konsultë', :'req_inf1'), '42501');
SELECT public.kerko_termin(:'mjek1_id', :'slot', 'Konsultë e planifikuar', NULL);
RESET ROLE;
SELECT hf_test.si('inf1@t.hf');
SELECT hf_test.pritet_gabim(
  format('SELECT public.kerko_termin(%L, %L, %L)', :'mjek1_id', :'slot', 'Konsultë tjetër'), 'P0001');
SELECT hf_test.pohim((SELECT count(*) FROM public.appointments) = 0, 'inf1 nuk sheh terminin e inf2');
SELECT hf_test.pritet_gabim(
  format('INSERT INTO public.appointments (mjeku_id, infermieri_id, fillon_me, mbaron_me, arsyeja)
          VALUES (%L, auth.uid(), now(), now() + interval %L, %L)', :'mjek1_id', '30 minutes', 'direkt'), '42501');
SELECT hf_test.pritet_gabim($$DELETE FROM public.doctor_schedules$$, '42501');
SELECT hf_test.pritet_gabim($$UPDATE public.staff_profiles SET emri = 'X'$$, '42501');
RESET ROLE;
SELECT hf_test.si('mjek1@t.hf');
SELECT public.mjeku_vendos_terminin((SELECT id FROM public.appointments LIMIT 1), true);
SELECT hf_test.pohim((SELECT statusi FROM public.appointments LIMIT 1) = 'ACCEPTED', 'mjeku e pranon');
RESET ROLE;
\echo 'T09 PASS'

-- ---------------------------------------------------------------
\echo 'T10 funksionet e brendshme nuk thirren nga klienti'
SELECT hf_test.si('inf1@t.hf');
SELECT hf_test.pritet_gabim($$SELECT public._m5_kerko_rolin(ARRAY['NURSE'])$$, '42501');
SELECT hf_test.pritet_gabim(
  $$SELECT public._m5_historia(gen_random_uuid(), NULL, 'COMPLETED')$$, '42501');
SELECT hf_test.pritet_gabim($$SELECT public.assign_default_role()$$, '42501');
RESET ROLE;
\echo 'T10 PASS'

-- ---------------------------------------------------------------
\echo 'T11 anulimi i kerkeses: kush, kur, arsyeja, historiku, idempotenca'
SELECT hf_test.perdorues('kryeinf@t.hf', 'HEAD_NURSE');
SELECT hf_test.si('inf2@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.anulo_kerkesen(%L, %L)', :'req_inf1', 'Nuk duhet'), '42501');
SELECT hf_test.pritet_gabim(format('SELECT public.anulo_kerkesen(%L, %L)', :'req_id', 'Kerkese e kryer'), 'P0001');
RESET ROLE;
SELECT hf_test.si('mjek2@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.anulo_kerkesen(%L, %L)', :'req_inf1', 'Mjek i huaj'), '42501');
RESET ROLE;
SELECT hf_test.si('inf1@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.anulo_kerkesen(%L, %L)', :'req_inf1', 'x'), 'P0001');
SELECT hf_test.pohim(
  (SELECT statusi FROM public.anulo_kerkesen(:'req_inf1', 'U krijua gabimisht')) = 'CANCELLED',
  'krijuesi anulon kerkesen ne pritje');
SELECT hf_test.pohim(
  (SELECT statusi FROM public.anulo_kerkesen(:'req_inf1', 'U krijua gabimisht')) = 'CANCELLED',
  'anulimi i perseritur nuk ndryshon asgje');
SELECT hf_test.pohim(
  (SELECT count(*) FROM public.task_status_history
   WHERE kerkesa_id = :'req_inf1' AND statusi_ri = 'CANCELLED' AND shenim = 'Anuluar: U krijua gabimisht') = 1,
  'nje rresht historiku me arsyen');
RESET ROLE;
SELECT hf_test.si('inf2@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.prano_kerkesen(%L)', :'req_inf1'), 'P0001');
-- Me eskalim te hapur nuk anulohet.
SELECT id AS req_esk FROM public.krijo_kerkese('koordinim_mjekesor', '502', 'T11 me eskalim', 'normal') \gset
SELECT public.prano_kerkesen(:'req_esk');
SELECT public.fillo_kerkesen(:'req_esk');
SELECT public.eskalo_te_mjeku(:'req_esk', :'mjek1_id', 'Kerkon mendimin e mjekut');
SELECT hf_test.pritet_gabim(format('SELECT public.anulo_kerkesen(%L, %L)', :'req_esk', 'Nuk nevojitet'), 'P0001');
-- Infermieri pergjegjes anulon kerkesen ne proces.
SELECT id AS req_ip FROM public.krijo_kerkese('pajisje', '503', 'T11 ne proces', 'normal') \gset
SELECT public.prano_kerkesen(:'req_ip');
SELECT public.fillo_kerkesen(:'req_ip');
SELECT hf_test.pohim(
  (SELECT statusi FROM public.anulo_kerkesen(:'req_ip', 'Nuk nevojitet më')) = 'CANCELLED',
  'infermieri pergjegjes anulon');
RESET ROLE;
-- Kryeinfermierja anulon kerkesen e pranuar nga dikush tjeter.
SELECT hf_test.si('inf1@t.hf');
SELECT id AS req_kr FROM public.krijo_kerkese('sherbime', '504', 'T11 per kryeinfermieren', 'normal') \gset
SELECT public.prano_kerkesen(:'req_kr');
RESET ROLE;
SELECT hf_test.si('inf2@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.anulo_kerkesen(%L, %L)', :'req_kr', 'Jo e imja'), '42501');
RESET ROLE;
SELECT hf_test.si('kryeinf@t.hf');
SELECT hf_test.pohim(
  (SELECT statusi FROM public.anulo_kerkesen(:'req_kr', 'Dublikatë')) = 'CANCELLED',
  'kryeinfermierja anulon');
RESET ROLE;
\echo 'T11 PASS'

-- ---------------------------------------------------------------
\echo 'T12 anulimi i terminit: palet, statusi, ora lirohet'
SELECT id AS ap_pranuar FROM public.appointments WHERE statusi = 'ACCEPTED' LIMIT 1 \gset
SELECT hf_test.si('inf1@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.anulo_terminin(%L)', :'ap_pranuar'), '42501');
RESET ROLE;
SELECT hf_test.si('mjek1@t.hf');
SELECT public.anulo_terminin(:'ap_pranuar');
SELECT hf_test.pohim(
  (SELECT statusi = 'CANCELLED' AND anuluar_nga = auth.uid() FROM public.appointments WHERE id = :'ap_pranuar'),
  'mjeku anulon terminin e pranuar dhe gjurmohet kush e anuloi');
RESET ROLE;
SELECT hf_test.si('inf1@t.hf');
SELECT hf_test.pohim(
  (SELECT count(*) FROM public.oret_e_lira(:'mjek1_id', (:'slot'::timestamptz AT TIME ZONE 'Europe/Belgrade')::date)
   WHERE fillon_me = :'slot'::timestamptz) = 1,
  'ora e anuluar lirohet');
SELECT public.kerko_termin(:'mjek1_id', :'slot', 'Termin i ri pas anulimit', NULL) AS ap_ri \gset
RESET ROLE;
SELECT hf_test.si('mjek1@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.anulo_terminin(%L)', :'ap_ri'), 'P0001');
RESET ROLE;
SELECT hf_test.si('inf1@t.hf');
SELECT public.anulo_terminin(:'ap_ri');
SELECT public.anulo_terminin(:'ap_ri');
SELECT hf_test.pohim((SELECT statusi FROM public.appointments WHERE id = :'ap_ri') = 'CANCELLED',
  'infermierja anulon kerkesen e saj; perseritja nuk ndryshon asgje');
SELECT hf_test.pritet_gabim(
  $$UPDATE public.appointments SET statusi = 'ACCEPTED'$$, '42501');
RESET ROLE;
\echo 'T12 PASS'

-- ---------------------------------------------------------------
\echo 'T13 realtime: vetem tabelat e rrjedhes jane ne publikim'
SELECT hf_test.pohim(
  (SELECT array_agg(tablename::text ORDER BY tablename) FROM pg_publication_tables
   WHERE pubname = 'supabase_realtime')
  = ARRAY['appointments', 'service_requests', 'task_escalations'],
  'publikimi permban sakte tri tabelat');
-- Realtime respekton RLS: ajo qe klienti merr live nuk mund te jete me shume se SELECT-i i tij.
SELECT hf_test.anonim();
SELECT hf_test.pritet_gabim('SELECT count(*) FROM public.task_escalations', '42501');
RESET ROLE;
\echo 'T13 PASS'

\echo 'TE GJITHA TESTET KALUAN'
