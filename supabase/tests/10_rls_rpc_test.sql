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
  -- M22: stafi klinik i testeve ka licence te vlefshme; T45 teston rastet pa licence.
  IF public._m22_oda_e_rolit(p_roli) IS NOT NULL THEN
    INSERT INTO public.licencat_profesionale (user_id, oda, numri, vlen_deri)
    VALUES (v_id, public._m22_oda_e_rolit(p_roli), 'T-' || upper(p_email), current_date + 365);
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
  = ARRAY['appointments', 'detyrat_e_kujdesit', 'ftesat_e_lokacionit', 'hospitalizimet', 'kerkesat_pastrimit', 'mesazhet_e_kujdesit',
          'service_requests', 'shenimet_infermierore', 'shenjat_vitale', 'task_escalations'],
  'publikimi permban sakte tabelat e rrjedhes (M9), te kartelës (M11), shenimet (M12), ftesat (M13), pastrimi dhe dhomat (M17)');
-- Realtime respekton RLS: ajo qe klienti merr live nuk mund te jete me shume se SELECT-i i tij.
SELECT hf_test.anonim();
SELECT hf_test.pritet_gabim('SELECT count(*) FROM public.task_escalations', '42501');
RESET ROLE;
\echo 'T13 PASS'

-- ---------------------------------------------------------------
\echo 'T14 pacienti: pranimi ne shtrat, mjeku, kodi i lidhjes (vetem infermierja)'
SELECT hf_test.perdorues('pac1@t.hf', 'PATIENT');
SELECT hf_test.perdorues('pac2@t.hf', 'PATIENT');
SELECT hf_test.perdorues('pac3@t.hf', 'PATIENT');
SELECT id AS inf2_id FROM auth.users WHERE email = 'inf2@t.hf' \gset
SELECT hf_test.si('inf1@t.hf');
SELECT id AS h1 FROM public.prano_pacientin('pac-001', '301', 'A') \gset
RESET ROLE;
SELECT hf_test.pohim((SELECT kodi FROM public.pacientet) = 'PAC-001', 'kodi ruhet me shkronja te medha');
SELECT hf_test.si('inf1@t.hf');
SELECT hf_test.pritet_gabim($$SELECT public.prano_pacientin('PAC-001', '302', NULL)$$, 'P0001');
SELECT hf_test.pritet_gabim($$SELECT public.prano_pacientin('PAC-002', '301', 'a')$$, 'P0001');
SELECT hf_test.pritet_gabim($$SELECT public.prano_pacientin('Artan Krasniqi', '305', NULL)$$, 'P0001');
SELECT hf_test.pritet_gabim('SELECT count(*) FROM public.pacientet', '42501');
SELECT hf_test.pritet_gabim('SELECT count(*) FROM public.kodet_e_lidhjes', '42501');
SELECT public.cakto_mjekun(:'h1', :'mjek1_id');
SELECT hf_test.pritet_gabim(format('SELECT public.cakto_mjekun(%L, %L)', :'h1', :'inf2_id'), 'P0001');
SELECT kodi AS kodi1 FROM public.krijo_kodin_e_lidhjes(:'h1') \gset
SELECT hf_test.pohim(:'kodi1' ~ '^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$', 'kodi 8 simbole pa 0/O/1/I');
RESET ROLE;
SELECT hf_test.pohim(
  (SELECT count(*) FROM public.kodet_e_lidhjes WHERE kodi_hash = public._m10_hash(:'kodi1')) = 1,
  'kodi ruhet vetem si hash');
SELECT hf_test.si('mjek1@t.hf');
SELECT hf_test.pritet_gabim($$SELECT public.prano_pacientin('PAC-009', '309', NULL)$$, '42501');
SELECT hf_test.pritet_gabim(format('SELECT public.krijo_kodin_e_lidhjes(%L)', :'h1'), '42501');
RESET ROLE;
SELECT hf_test.si('pac1@t.hf');
SELECT hf_test.pritet_gabim($$SELECT public.prano_pacientin('PAC-010', '310', NULL)$$, '42501');
RESET ROLE;
\echo 'T14 PASS'

-- ---------------------------------------------------------------
\echo 'T15 pacienti: lidhja me kod te njeperdorimshem dhe kufiri i tentativave'
SELECT hf_test.si('pac1@t.hf');
SELECT hf_test.pritet_gabim($$SELECT public.pacienti_kerkon('uje')$$, '42501');
SELECT hf_test.pohim((SELECT count(*) FROM public.pacienti_im()) = 0, 'pa lidhje: asnje shtrat');
SELECT hf_test.pohim(public.lidhu_me_kodin('AAAA-AAAA') ->> 'arsyeja' = 'kodi_i_pavlefshem', 'kod i gabuar');
SELECT public.lidhu_me_kodin('BBBB-BBBB'), public.lidhu_me_kodin('CCCC-CCCC'), public.lidhu_me_kodin('DDDD-DDDD'),
       public.lidhu_me_kodin('EEEE-EEEE');
SELECT hf_test.pohim(public.lidhu_me_kodin(:'kodi1') ->> 'arsyeja' = 'shume_tentativa',
  'pas 5 tentativave edhe kodi i sakte refuzohet');
RESET ROLE;
SELECT hf_test.si('pac2@t.hf');
SELECT hf_test.pohim(public.lidhu_me_kodin(lower(replace(:'kodi1', '-', ' '))) ->> 'ok' = 'true',
  'kodi pranohet pa vize dhe me shkronja te vogla');
SELECT hf_test.pohim((SELECT dhoma = '301' AND shtrati = 'A' FROM public.pacienti_im()), 'pacienti sheh shtratin e vet');
RESET ROLE;
SELECT hf_test.si('pac3@t.hf');
SELECT hf_test.pohim(public.lidhu_me_kodin(:'kodi1') ->> 'ok' = 'false', 'kodi nuk perdoret dy here');
RESET ROLE;
SELECT hf_test.anonim();
SELECT hf_test.pritet_gabim(format('SELECT public.lidhu_me_kodin(%L)', :'kodi1'), '42501');
RESET ROLE;
\echo 'T15 PASS'

-- ---------------------------------------------------------------
\echo 'T16 pacienti: kerkesat, idempotenca, projeksioni pa te dhena te brendshme'
SELECT hf_test.si('pac2@t.hf');
SELECT gen_random_uuid() AS celes_uje \gset
SELECT (public.pacienti_kerkon('uje', NULL, :'celes_uje') ->> 'id') AS req_uje \gset
SELECT hf_test.pohim(public.pacienti_kerkon('uje', NULL, :'celes_uje') ->> 'id' = :'req_uje', 'i njejti celes: e njejta kerkese');
SELECT hf_test.pohim(public.pacienti_kerkon('uje', NULL, gen_random_uuid()) ->> 'ekzistonte' = 'true',
  'shtypja e dyte ndersa e para pret: pa dyfishim');
SELECT (public.pacienti_kerkon('levizje', 'Dua të shkoj te banjo') ->> 'id') AS req_lev \gset
SELECT hf_test.pritet_gabim($$SELECT public.pacienti_kerkon('barna')$$, 'P0001');
SELECT hf_test.pritet_gabim(format('SELECT public.pacienti_kerkon(%L, %L)', 'uje', repeat('x', 301)), 'P0001');
SELECT hf_test.pohim((SELECT count(*) FROM public.service_requests) = 0, 'pacienti nuk lexon tabelen direkt');
SELECT hf_test.pohim((SELECT count(*) FROM public.task_status_history) = 0, 'pacienti nuk lexon historikun');
SELECT hf_test.pritet_gabim($$SELECT public.krijo_kerkese('asistence', '301', 'Provë direkte', 'normal')$$, '42501');
SELECT hf_test.pritet_gabim(format('SELECT public.anulo_kerkesen(%L, %L)', :'req_lev', 'provë'), '42501');
SELECT hf_test.pritet_gabim($$INSERT INTO public.kerkesat_pastrimit (dhoma, pershkrimi) VALUES ('301', 'Provë')$$, '42501');
SELECT hf_test.pohim(
  (SELECT count(*) FROM public.kerkesat_e_mia_si_pacient() WHERE statusi = 'DERGUAR') = 2, 'dy kerkesa te derguara');
SELECT hf_test.pohim(
  (SELECT shenimi FROM public.kerkesat_e_mia_si_pacient() WHERE id = :'req_lev') = 'Dua të shkoj te banjo',
  'shenimi i pacientit kthehet');
RESET ROLE;
SELECT hf_test.si('inf1@t.hf');
SELECT hf_test.pohim(
  (SELECT burimi = 'PACIENT' AND dhoma = '301' AND shtrati = 'A' AND kategoria = 'sherbime'
   FROM public.service_requests WHERE id = :'req_uje'),
  'infermierja e sheh me dhomen nga hospitalizimi');
SELECT public.prano_kerkesen(:'req_uje');
RESET ROLE;
SELECT hf_test.si('pac2@t.hf');
SELECT hf_test.pohim(
  (SELECT statusi FROM public.kerkesat_e_mia_si_pacient() WHERE id = :'req_uje') = 'PRANUAR', 'pacienti sheh pranimin');
RESET ROLE;
SELECT hf_test.si('inf1@t.hf');
SELECT public.fillo_kerkesen(:'req_uje');
SELECT public.eskalo_te_mjeku(:'req_uje', :'mjek1_id', 'Pacienti ka etje te vazhdueshme');
RESET ROLE;
SELECT hf_test.si('pac2@t.hf');
SELECT hf_test.pohim(
  (SELECT statusi FROM public.kerkesat_e_mia_si_pacient() WHERE id = :'req_uje') = 'NE_PROCES',
  'eskalimi te mjeku nuk i shfaqet pacientit');
SELECT hf_test.pritet_gabim(format('SELECT public.pacienti_anulon(%L)', :'req_uje'), 'P0001');
SELECT public.pacienti_anulon(:'req_lev');
SELECT hf_test.pohim(
  (SELECT statusi FROM public.kerkesat_e_mia_si_pacient() WHERE id = :'req_lev') = 'ANULUAR', 'pacienti anulon ne pritje');
SELECT public.pacienti_kerkon('ndihme'), public.pacienti_kerkon('higjiene'),
       public.pacienti_kerkon('pastrim'), public.pacienti_kerkon('shqetesim');
SELECT hf_test.pritet_gabim($$SELECT public.pacienti_kerkon('levizje')$$, 'P0001');
RESET ROLE;
SELECT hf_test.si('pac3@t.hf');
SELECT hf_test.pohim((SELECT count(*) FROM public.kerkesat_e_mia_si_pacient()) = 0, 'pacient tjeter nuk sheh asgje');
RESET ROLE;
\echo 'T16 PASS'

-- ---------------------------------------------------------------
\echo 'T17 pacientet per stafin dhe shkarkimi'
SELECT hf_test.si('mjek1@t.hf');
SELECT hf_test.pohim(
  (SELECT kodi = 'PAC-001' AND pajisja_e_lidhur AND kerkesa_te_hapura = 5 AND ne_ekip
   FROM public.pacientet_e_shtruar()),
  'mjeku sheh pacientin e vet, pajisjen dhe kerkesat e hapura');
RESET ROLE;
SELECT hf_test.si('mjek2@t.hf');
SELECT hf_test.pohim((SELECT count(*) FROM public.pacientet_e_shtruar()) = 0, 'mjek tjeter nuk e sheh');
RESET ROLE;
SELECT hf_test.si('inf2@t.hf');
SELECT hf_test.pohim((SELECT NOT ne_ekip FROM public.pacientet_e_shtruar()), 'infermierja tjeter e sheh, jashte ekipit');
SELECT public.shkarko_pacientin(:'h1');
SELECT hf_test.pritet_gabim(format('SELECT public.krijo_kodin_e_lidhjes(%L)', :'h1'), 'P0001');
SELECT hf_test.pohim(
  (SELECT count(*) FROM public.service_requests
   WHERE hospitalizimi_id = :'h1' AND statusi = 'PENDING') = 0,
  'kerkesat ne pritje te pacientit mbyllen me shkarkimin');
SELECT hf_test.pohim((SELECT count(*) FROM public.pacientet_e_shtruar()) = 0, 'pas shkarkimit nuk shfaqet');
RESET ROLE;
SELECT hf_test.si('pac2@t.hf');
SELECT hf_test.pohim((SELECT count(*) FROM public.pacienti_im()) = 0, 'lidhja mbyllet me shkarkimin');
SELECT hf_test.pritet_gabim($$SELECT public.pacienti_kerkon('uje')$$, '42501');
SELECT hf_test.pritet_gabim('SELECT public.pacientet_e_shtruar()', '42501');
SELECT hf_test.pritet_gabim('SELECT public._m10_hospitalizimi_im()', '42501');
RESET ROLE;
SELECT hf_test.si('inf1@t.hf');
SELECT id AS h2 FROM public.prano_pacientin('PAC-001', '301', 'A') \gset
SELECT hf_test.pohim(:'h2' <> :'h1', 'ripranimi krijon hospitalizim te ri per te njejtin pacient');
RESET ROLE;
\echo 'T17 PASS'

-- ---------------------------------------------------------------
\echo 'T18 kartela: infermieret dhe mjeku i ekipit; jo mjeku tjeter, jo pacienti'
SELECT id AS mjek2_id FROM auth.users WHERE email = 'mjek2@t.hf' \gset
SELECT id AS inf1_id FROM auth.users WHERE email = 'inf1@t.hf' \gset
SELECT hf_test.si('inf1@t.hf');
SELECT public.cakto_mjekun(:'h2', :'mjek1_id');
RESET ROLE;
SELECT hf_test.si('mjek1@t.hf');
SELECT hf_test.pohim(
  (SELECT k ->> 'kodi' = 'PAC-001' AND jsonb_array_length(k -> 'ekipi') = 2 FROM public.kartela_e_pacientit(:'h2') AS k),
  'mjeku i ekipit sheh kartelen me ekipin');
RESET ROLE;
SELECT hf_test.si('mjek2@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.kartela_e_pacientit(%L)', :'h2'), '42501');
SELECT hf_test.pritet_gabim(format('SELECT public.historiku_i_pacientit(%L)', :'h2'), '42501');
RESET ROLE;
SELECT hf_test.si('inf2@t.hf');
SELECT hf_test.pohim((SELECT (public.kartela_e_pacientit(:'h2') ->> 'dhoma') = '301'), 'infermierja jashte ekipit e lexon (si M5)');
RESET ROLE;
SELECT hf_test.si('pac3@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.kartela_e_pacientit(%L)', :'h2'), '42501');
RESET ROLE;
SELECT hf_test.anonim();
SELECT hf_test.pritet_gabim('SELECT count(*) FROM public.detyrat_e_kujdesit', '42501');
SELECT hf_test.pritet_gabim('SELECT count(*) FROM public.disponueshmeria', '42501');
RESET ROLE;
\echo 'T18 PASS'

-- ---------------------------------------------------------------
\echo 'T19 detyrat: mjeku krijon, infermierja e caktuar pranon dhe kryen, historiku'
SELECT hf_test.si('mjek1@t.hf');
SELECT id AS d1 FROM public.krijo_detyren(:'h2', 'Kontrollo plagën pas vizitës', 'larte', now() + interval '1 hour', 'DETYRE', :'inf2_id') \gset
SELECT hf_test.pritet_gabim(format('SELECT public.krijo_detyren(%L, %L)', :'h2', 'x'), 'P0001');
SELECT hf_test.pritet_gabim(
  format('SELECT public.krijo_detyren(%L, %L, %L, NULL, %L, %L)', :'h2', 'Detyrë për mjekun', 'normal', 'DETYRE', :'mjek2_id'), 'P0001');
SELECT hf_test.pritet_gabim(
  format('SELECT public.krijo_detyren(%L, %L, %L, %L)', :'h2', 'Afat i kaluar', 'normal', now() - interval '1 day'), 'P0001');
RESET ROLE;
SELECT hf_test.si('mjek2@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.krijo_detyren(%L, %L)', :'h2', 'Mjek jashte ekipit'), '42501');
SELECT hf_test.pohim((SELECT count(*) FROM public.detyrat_e_kujdesit) = 0, 'mjeku tjeter nuk i sheh detyrat (RLS)');
RESET ROLE;
SELECT hf_test.si('pac3@t.hf');
SELECT hf_test.pohim((SELECT count(*) FROM public.detyrat_e_kujdesit) = 0, 'pacienti nuk i sheh detyrat');
RESET ROLE;
SELECT hf_test.si('inf1@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.prano_detyren(%L)', :'d1'), '42501');
RESET ROLE;
SELECT hf_test.si('inf2@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.mbyll_detyren(%L, true)', :'d1'), 'P0001');
SELECT public.prano_detyren(:'d1');
SELECT hf_test.pohim((SELECT statusi FROM public.prano_detyren(:'d1')) = 'PRANUAR', 'pranimi eshte idempotent');
SELECT hf_test.pritet_gabim(format('SELECT public.mbyll_detyren(%L, false, %L)', :'d1', 'x'), 'P0001');
RESET ROLE;
SELECT hf_test.si('inf1@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.mbyll_detyren(%L, true)', :'d1'), '42501');
SELECT id AS d2 FROM public.krijo_detyren(:'h2', 'Kontroll i rregullt i pacientit', 'normal', NULL, 'KONTROLL') \gset
RESET ROLE;
SELECT hf_test.si('inf2@t.hf');
SELECT hf_test.pohim((SELECT statusi FROM public.mbyll_detyren(:'d1', true, 'U krye')) = 'KRYER', 'infermierja e kryen');
SELECT hf_test.pohim((SELECT count(*) FROM public.radha_e_detyrave() WHERE id = :'d1') = 0 AND (SELECT dhoma FROM public.radha_e_detyrave() WHERE id = :'d2') = '301', 'radha: vetem te hapurat, me dhomen');
RESET ROLE;
SELECT hf_test.si('mjek1@t.hf');
SELECT hf_test.pohim((SELECT statusi FROM public.detyrat_e_kujdesit WHERE id = :'d1') = 'KRYER', 'mjeku sheh statusin');
SELECT hf_test.pritet_gabim(format('SELECT public.anulo_detyren(%L)', :'d1'), 'P0001');
SELECT hf_test.pritet_gabim(format('SELECT public.anulo_detyren(%L)', :'d2'), '42501');
RESET ROLE;
SELECT hf_test.pohim((SELECT count(*) FROM public.detyrat_historia WHERE detyra_id = :'d1') = 3, 'historia: krijuar, pranuar, kryer');
\echo 'T19 PASS'

-- ---------------------------------------------------------------
\echo 'T20 komunikimi: mesazhi i lidhur me pacientin, konfirmimi nga pala tjeter'
SELECT hf_test.si('inf1@t.hf');
SELECT id AS m1 FROM public.dergo_mesazh(:'h2', 'Kam dokumentuar një ndryshim. Ju lutem shqyrtoni.', 'larte') \gset
SELECT hf_test.pritet_gabim(format('SELECT public.konfirmo_mesazhin(%L)', :'m1'), '42501');
SELECT hf_test.pritet_gabim(format('SELECT public.dergo_mesazh(%L, %L)', :'h2', '   '), 'P0001');
SELECT hf_test.pritet_gabim(format('SELECT public.dergo_mesazh(%L, %L, %L, %L)', :'h2', 'Për kërkesën', 'normal', :'req_uje'), 'P0001');
RESET ROLE;
SELECT hf_test.si('inf2@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.konfirmo_mesazhin(%L)', :'m1'), '42501');
RESET ROLE;
SELECT hf_test.si('mjek2@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.konfirmo_mesazhin(%L)', :'m1'), '42501');
RESET ROLE;
SELECT hf_test.si('mjek1@t.hf');
SELECT public.konfirmo_mesazhin(:'m1');
SELECT hf_test.pohim((SELECT konfirmuar_nga FROM public.konfirmo_mesazhin(:'m1')) = :'mjek1_id', 'konfirmimi idempotent, ruan kush');
SELECT id AS m2 FROM public.dergo_mesazh(:'h2', 'Kërkesa u pranua. Do ta shqyrtoj dokumentimin.') \gset
RESET ROLE;
SELECT hf_test.si('pac3@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.dergo_mesazh(%L, %L)', :'h2', 'Provë'), '42501');
SELECT hf_test.pohim((SELECT count(*) FROM public.mesazhet_e_kujdesit) = 0, 'pacienti nuk lexon mesazhet');
RESET ROLE;
\echo 'T20 PASS'

-- ---------------------------------------------------------------
\echo 'T21 shenjat vitale, disponueshmeria dhe historiku'
SELECT hf_test.si('inf1@t.hf');
SELECT public.regjistro_shenjat(:'h2', 120, 80, 72, 36.6, 98, 16);
SELECT hf_test.pritet_gabim(format('SELECT public.regjistro_shenjat(%L)', :'h2'), 'P0001');
SELECT hf_test.pritet_gabim(format('SELECT public.regjistro_shenjat(%L, 80, 120)', :'h2'), 'P0001');
SELECT hf_test.pritet_gabim(format('SELECT public.regjistro_shenjat(%L, NULL, NULL, NULL, 50)', :'h2'), 'P0001');
SELECT hf_test.pritet_gabim(
  format('SELECT public.regjistro_shenjat(%L, NULL, NULL, 70, NULL, NULL, NULL, NULL, %L)', :'h2', now() + interval '1 day'), 'P0001');
SELECT public.vendos_disponueshmerine('I_ZENE');
SELECT hf_test.pritet_gabim($$SELECT public.vendos_disponueshmerine('DIKU')$$, 'P0001');
RESET ROLE;
SELECT hf_test.si('mjek1@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.regjistro_shenjat(%L, NULL, NULL, 70)', :'h2'), '42501');
SELECT hf_test.pohim((SELECT count(*) FROM public.shenjat_vitale WHERE hospitalizimi_id = :'h2') = 1, 'mjeku i lexon matjet');
SELECT hf_test.pohim(
  (SELECT bool_and(x IN (SELECT lloji FROM public.historiku_i_pacientit(:'h2')))
   FROM unnest(ARRAY['PRANIM', 'EKIPI', 'DETYRE', 'MESAZH', 'MATJE']) AS x),
  'historiku bashkon pranimin, ekipin, detyrat, mesazhet dhe matjet');
SELECT hf_test.pohim(
  (SELECT bool_or(e ->> 'disponueshmeria' = 'I_ZENE') FROM jsonb_array_elements(public.kartela_e_pacientit(:'h2') -> 'ekipi') AS e),
  'kartela tregon disponueshmerine e ekipit');
RESET ROLE;
SELECT hf_test.si('pac3@t.hf');
SELECT hf_test.pritet_gabim($$SELECT public.vendos_disponueshmerine('I_LIRE')$$, '42501');
RESET ROLE;
\echo 'T21 PASS'

-- ---------------------------------------------------------------
\echo 'T22 dorezimi i nderrimit: permbledhja nga te dhenat, pranimi transferon pergjegjesite'
SELECT hf_test.si('inf1@t.hf');
SELECT id AS d3 FROM public.krijo_detyren(:'h2', 'Kontroll pas dy orësh', 'normal', NULL, 'KONTROLL', :'inf1_id') \gset
SELECT public.prano_detyren(:'d3');
SELECT hf_test.pohim(
  (SELECT jsonb_array_length(p -> 'pacientet') = 1 AND (p ->> 'matje')::int = 1 AND (p ->> 'detyra_te_kryera')::int = 0
     AND jsonb_array_length(p -> 'detyra_te_hapura') = 2 AND jsonb_array_length(p -> 'mesazhe_pa_konfirmuar') = 1
   FROM public.draft_i_dorezimit(now() - interval '8 hours') AS p),
  'drafti: 1 pacient, 1 matje, 2 detyra te hapura, 1 mesazh pa konfirmuar');
SELECT hf_test.pritet_gabim(format('SELECT public.draft_i_dorezimit(%L)', now() - interval '20 hours'), 'P0001');
SELECT id AS dz1 FROM public.konfirmo_dorezimin(now() - interval '8 hours', 'Pacienti i qetë gjatë ndërrimit.') \gset
SELECT hf_test.pohim((SELECT id FROM public.konfirmo_dorezimin(now() - interval '8 hours')) = :'dz1',
  'konfirmimi i ri perditeson dorezimin e hapur');
SELECT hf_test.pritet_gabim(format('SELECT public.prano_dorezimin(%L)', :'dz1'), '42501');
RESET ROLE;
SELECT hf_test.si('mjek1@t.hf');
SELECT hf_test.pritet_gabim('SELECT public.dorezimet_e_hapura()', '42501');
SELECT hf_test.pritet_gabim('SELECT public.radha_e_detyrave()', '42501');
SELECT hf_test.pritet_gabim(format('SELECT public._m11_permbledhja(%L, now())', :'mjek1_id'), '42501');
RESET ROLE;
SELECT hf_test.si('inf2@t.hf');
SELECT hf_test.pohim((SELECT count(*) FROM public.dorezimet_e_hapura() WHERE NOT eshte_imi) = 1, 'infermierja tjeter e sheh');
SELECT public.prano_dorezimin(:'dz1');
RESET ROLE;
SELECT hf_test.pohim(
  NOT EXISTS (SELECT 1 FROM public.ekipi_i_kujdesit WHERE hospitalizimi_id = :'h2' AND stafi_id = :'inf1_id' AND perfundoi_me IS NULL)
  AND EXISTS (SELECT 1 FROM public.ekipi_i_kujdesit WHERE hospitalizimi_id = :'h2' AND stafi_id = :'inf2_id' AND perfundoi_me IS NULL),
  'pacienti kalon te infermierja qe pranon');
SELECT hf_test.pohim(
  (SELECT pranuar_nga = :'inf2_id' AND caktuar_te = :'inf2_id' FROM public.detyrat_e_kujdesit WHERE id = :'d3'),
  'detyra e pranuar transferohet');
SELECT hf_test.pohim(
  (SELECT count(*) FROM public.detyrat_historia WHERE detyra_id = :'d3' AND shenim = 'Transferuar me dorëzimin e ndërrimit') = 1,
  'transferimi ruhet ne histori');
SELECT hf_test.si('kryeinf@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.prano_dorezimin(%L)', :'dz1'), 'P0001');
RESET ROLE;
SELECT hf_test.si('inf2@t.hf');
SELECT public.shkarko_pacientin(:'h2');
SELECT hf_test.pohim(
  (SELECT count(*) FROM public.detyrat_e_kujdesit WHERE hospitalizimi_id = :'h2' AND statusi IN ('KRIJUAR', 'PRANUAR')) = 0,
  'shkarkimi mbyll detyrat e hapura');
SELECT hf_test.pritet_gabim(format('SELECT public.dergo_mesazh(%L, %L)', :'h2', 'Pas shkarkimit'), 'P0001');
RESET ROLE;
SELECT hf_test.si('mjek1@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.kartela_e_pacientit(%L)', :'h2'), '42501');
RESET ROLE;
\echo 'T22 PASS'

-- ---------------------------------------------------------------
\echo 'T23 shenimet infermierore: vetem infermierja shkruan, pa redaktim'
SELECT hf_test.si('inf1@t.hf');
SELECT id AS h3 FROM public.prano_pacientin('PAC-003', '305', 'B') \gset
SELECT public.cakto_mjekun(:'h3', :'mjek1_id');
SELECT kodi AS kodi3 FROM public.krijo_kodin_e_lidhjes(:'h3') \gset
SELECT id AS n1 FROM public.shkruaj_shenimin(:'h3', 'Pacienti u ankua për dhimbje koke.', 'NDRYSHIM') \gset
SELECT public.shkruaj_shenimin(:'h3', 'Korrigjim: dhimbja ishte e lehtë.', 'TJETER', :'n1');
SELECT hf_test.pritet_gabim(format('SELECT public.shkruaj_shenimin(%L, %L)', :'h3', 'ab'), 'P0001');
SELECT hf_test.pritet_gabim(format('SELECT public.shkruaj_shenimin(%L, %L, %L)', :'h3', 'Lloj i gabuar', 'DIAGNOZE'), 'P0001');
SELECT hf_test.pritet_gabim($$UPDATE public.shenimet_infermierore SET teksti = 'ndryshuar'$$, '42501');
SELECT hf_test.pritet_gabim($$DELETE FROM public.shenimet_infermierore$$, '42501');
RESET ROLE;
SELECT hf_test.si('mjek1@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.shkruaj_shenimin(%L, %L)', :'h3', 'Shënim nga mjeku'), '42501');
SELECT hf_test.pohim((SELECT count(*) FROM public.shenimet_infermierore WHERE hospitalizimi_id = :'h3') = 2, 'mjeku i ekipit i lexon');
RESET ROLE;
SELECT hf_test.si('mjek2@t.hf');
SELECT hf_test.pohim((SELECT count(*) FROM public.shenimet_infermierore) = 0, 'mjeku jashte ekipit jo');
RESET ROLE;
SELECT hf_test.si('pac3@t.hf');
SELECT hf_test.pohim(public.lidhu_me_kodin(:'kodi3') ->> 'ok' = 'true', 'pac3 lidhet me shtratin e ri');
SELECT hf_test.pohim((SELECT count(*) FROM public.shenimet_infermierore) = 0, 'pacienti nuk i lexon shenimet');
RESET ROLE;
\echo 'T23 PASS'

-- ---------------------------------------------------------------
\echo 'T24 kontrollet e perseritura: pa dyfishim, e radhes pas kryerjes, ndalimi'
SELECT hf_test.si('mjek1@t.hf');
SELECT id AS k1 FROM public.krijo_kontrollin_e_perseritur(:'h3', 'Mat tensionin e gjakut', 4) \gset
SELECT hf_test.pritet_gabim(format('SELECT public.krijo_kontrollin_e_perseritur(%L, %L, 30)', :'h3', 'Interval i gabuar'), 'P0001');
SELECT hf_test.pritet_gabim(
  format('SELECT public.krijo_kontrollin_e_perseritur(%L, %L, 2, %L)', :'h3', 'Deri dje', now() - interval '1 day'), 'P0001');
RESET ROLE;
SELECT hf_test.si('inf1@t.hf');
SELECT hf_test.pohim(public.gjenero_kontrollet() = 0, 'ka tashme nje detyre te hapur');
SELECT id AS kd1, afati AS kd1_afati FROM public.detyrat_e_kujdesit WHERE kontrolli_id = :'k1' \gset
SELECT hf_test.pohim(:'kd1_afati'::timestamptz BETWEEN now() + interval '3 hours 59 minutes' AND now() + interval '4 hours 1 minute',
  'detyra e pare pas 4 oresh');
SELECT public.prano_detyren(:'kd1');
SELECT public.mbyll_detyren(:'kd1', true, 'TA 125/80');
SELECT hf_test.pohim(public.gjenero_kontrollet() = 1, 'pas kryerjes krijohet e radhes');
SELECT hf_test.pohim(public.gjenero_kontrollet() = 0, 'thirrja e dyte nuk dyfishon');
SELECT hf_test.pohim(
  (SELECT afati = :'kd1_afati'::timestamptz + interval '4 hours' FROM public.detyrat_e_kujdesit
   WHERE kontrolli_id = :'k1' AND statusi = 'KRIJUAR'),
  'e radhes = afati i meparshem + 4 ore');
SELECT public.ndalo_kontrollin(:'k1');
SELECT hf_test.pohim(
  (SELECT count(*) FROM public.detyrat_e_kujdesit WHERE kontrolli_id = :'k1' AND statusi IN ('KRIJUAR', 'PRANUAR')) = 0,
  'ndalimi anulon detyren ne pritje');
SELECT hf_test.pohim(public.gjenero_kontrollet() = 0, 'kontrolli i ndalur nuk krijon me');
RESET ROLE;
SELECT hf_test.si('pac3@t.hf');
SELECT hf_test.pritet_gabim('SELECT public.gjenero_kontrollet()', '42501');
RESET ROLE;
\echo 'T24 PASS'

-- ---------------------------------------------------------------
\echo 'T25 perparesia e ekipit dhe eskalimi sipas protokollit (i fikur si parazgjedhje)'
SELECT hf_test.si('inf1@t.hf');
SELECT hf_test.pohim(:'h3' IN (SELECT public.hospitalizimet_e_ekipit_tim()), 'h3 eshte ne ekipin e inf1');
SELECT hf_test.pritet_gabim($$SELECT public.vendos_rregullin_e_eskalimit('sherbime', 5, true)$$, '42501');
RESET ROLE;
SELECT hf_test.si('inf2@t.hf');
SELECT hf_test.pohim(NOT (:'h3' IN (SELECT public.hospitalizimet_e_ekipit_tim())), 'h3 nuk eshte ne ekipin e inf2');
RESET ROLE;
SELECT hf_test.si('pac3@t.hf');
SELECT (public.pacienti_kerkon('uje') ->> 'id') AS r1 \gset
RESET ROLE;
UPDATE public.service_requests SET krijuar_me = now() - interval '10 minutes' WHERE id = :'r1';
SELECT hf_test.si('kryeinf@t.hf');
SELECT hf_test.pohim((SELECT count(*) FROM public.kerkesat_e_vonuara()) = 0, 'pa rregulla aktive: asgje');
SELECT hf_test.pritet_gabim($$SELECT public.vendos_rregullin_e_eskalimit('diçka', 10, true)$$, 'P0001');
SELECT hf_test.pritet_gabim($$SELECT public.vendos_rregullin_e_eskalimit('sherbime', 1, true)$$, 'P0001');
SELECT public.vendos_rregullin_e_eskalimit('sherbime', 5, true);
SELECT hf_test.pohim(
  (SELECT vonesa_minuta >= 10 AND afati_minuta = 5 FROM public.kerkesat_e_vonuara() WHERE id = :'r1'),
  'kerkesa pertej afatit shfaqet');
SELECT public.vendos_rregullin_e_eskalimit('sherbime', 5, false);
SELECT hf_test.pohim((SELECT count(*) FROM public.kerkesat_e_vonuara()) = 0, 'rregulli i fikur: asgje');
RESET ROLE;
SELECT hf_test.si('inf1@t.hf');
SELECT hf_test.pritet_gabim('SELECT public.kerkesat_e_vonuara()', '42501');
SELECT hf_test.pohim((SELECT count(*) FROM public.rregullat_e_eskalimit_lista()) = 1, 'infermierja i sheh rregullat');
RESET ROLE;
\echo 'T25 PASS'

-- ---------------------------------------------------------------
\echo 'T26 mjeku: kerkese asistence nga kartela dhe detyrat e derguara'
SELECT hf_test.si('mjek1@t.hf');
SELECT gen_random_uuid() AS celes_a \gset
SELECT id AS a1 FROM public.kerko_asistence(:'h3', 'levizje', 'Ndihmë për ta ulur pacientin në karrige.', 'normal', :'celes_a') \gset
SELECT hf_test.pohim((SELECT id FROM public.kerko_asistence(:'h3', 'levizje', 'Përsëritje', 'normal', :'celes_a')) = :'a1',
  'i njejti celes: e njejta kerkese');
SELECT hf_test.pohim(
  (SELECT dhoma = '305' AND shtrati = 'B' AND hospitalizimi_id = :'h3' AND burimi = 'STAF'
   FROM public.service_requests WHERE id = :'a1'),
  'dhoma nga hospitalizimi, burimi STAF');
SELECT hf_test.pritet_gabim(format('SELECT public.kerko_asistence(%L, %L, %L)', :'h3', 'diagnoze', 'Kategori e gabuar'), 'P0001');
SELECT id AS dd FROM public.krijo_detyren(:'h3', 'Kontrollo plagën pas vizitës') \gset
SELECT hf_test.pohim(
  (SELECT count(*) FROM public.detyrat_e_mia_te_derguara() WHERE id = :'dd') = 1
  AND (SELECT count(*) FROM public.detyrat_e_mia_te_derguara() WHERE lloji = 'KONTROLL') = 0,
  'mjeku sheh detyrat e veta, pa kontrollet e perseritura');
RESET ROLE;
SELECT hf_test.si('mjek2@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.kerko_asistence(%L, %L, %L)', :'h3', 'levizje', 'Jashte ekipit'), '42501');
SELECT hf_test.pohim((SELECT count(*) FROM public.detyrat_e_mia_te_derguara()) = 0, 'mjeku tjeter nuk sheh asgje');
RESET ROLE;
\echo 'T26 PASS'

-- ---------------------------------------------------------------
\echo 'T27 njoftimet e pacientit: vetem veprimet e stafit, pa eskalimin'
SELECT hf_test.si('pac3@t.hf');
SELECT hf_test.pohim((SELECT count(*) FROM public.njoftimet_e_mia_si_pacient()) = 0, 'krijimi nga vete pacienti nuk eshte njoftim');
RESET ROLE;
SELECT hf_test.si('inf1@t.hf');
SELECT public.prano_kerkesen(:'r1');
SELECT public.fillo_kerkesen(:'r1');
SELECT public.eskalo_te_mjeku(:'r1', :'mjek1_id', 'Pacienti ka etje të vazhdueshme');
RESET ROLE;
SELECT hf_test.si('pac3@t.hf');
SELECT hf_test.pohim(
  (SELECT array_agg(statusi ORDER BY ndodhur_me, id) FROM public.njoftimet_e_mia_si_pacient()) = ARRAY['PRANUAR', 'NE_PROCES'],
  'pranimi dhe fillimi; eskalimi nuk shfaqet');
RESET ROLE;
SELECT hf_test.si('inf2@t.hf');
SELECT hf_test.pritet_gabim('SELECT public.njoftimet_e_mia_si_pacient()', '42501');
RESET ROLE;
\echo 'T27 PASS'

-- ---------------------------------------------------------------
\echo 'T28 lokacionet: hierarkia, leximi sipas rolit, menaxhimi vetem nga ADMIN'
SELECT hf_test.perdorues('admin1@t.hf', 'ADMIN');
SELECT hf_test.pohim((SELECT count(*) FROM public.lokacionet WHERE lloji = 'DHOMA') = 22, 'seed-i sintetik: 22 dhoma');
SELECT id AS sp FROM public.lokacionet WHERE lloji = 'SPITALI' AND kodi = 'DEMO' \gset
SELECT id AS rep_int FROM public.lokacionet WHERE lloji = 'REPARTI' AND kodi = 'INT' \gset
SELECT id AS kati1 FROM public.lokacionet WHERE lloji = 'KATI' AND kodi = '1' \gset
SELECT id AS rtg FROM public.lokacionet WHERE kodi = 'R-01' \gset
SELECT id AS zyra FROM public.lokacionet WHERE kodi = 'Z-201' \gset
SELECT id AS d102 FROM public.lokacionet WHERE lloji = 'DHOMA' AND kodi = '102' \gset
SELECT hf_test.pritet_gabim(
  format($$INSERT INTO public.lokacionet (prind_id, lloji, kodi, emri) VALUES (%L, 'DHOMA', 'X1', 'Dhomë pa repart')$$, :'kati1'),
  'P0001');
SELECT hf_test.pohim(
  (SELECT jsonb_array_length(public._m13_rruga(:'d102')) = 5
      AND public._m13_rruga(:'d102') -> 0 ->> 'lloji' = 'SPITALI'
      AND public._m13_rruga(:'d102') -> 4 ->> 'emri' = 'Dhoma 102'),
  'rruga: spitali → ndertesa → kati → reparti → dhoma');
SELECT hf_test.si('inf1@t.hf');
SELECT hf_test.pohim((SELECT count(*) FROM public.lokacionet) > 0, 'infermierja e sheh strukturen');
SELECT hf_test.pritet_gabim(format('SELECT public.shto_lokacionin(%L, %L, %L, %L)', :'rep_int', 'DHOMA', '113', 'Dhoma 113'), '42501');
SELECT hf_test.pritet_gabim($$UPDATE public.lokacionet SET emri = 'x'$$, '42501');
RESET ROLE;
SELECT hf_test.si('pac1@t.hf');
SELECT hf_test.pohim((SELECT count(*) FROM public.lokacionet) = 0, 'pacienti nuk e lexon strukturen direkt');
RESET ROLE;
SELECT hf_test.si('admin1@t.hf');
SELECT id AS d113 FROM public.shto_lokacionin(:'rep_int', 'DHOMA', '113', 'Dhoma 113', 'Fundi i korridorit.') \gset
SELECT hf_test.pritet_gabim(format('SELECT public.shto_lokacionin(%L, %L, %L, %L)', :'rep_int', 'DHOMA', '113', 'Dyfish'), 'P0001');
SELECT hf_test.pritet_gabim(format('SELECT public.shto_lokacionin(%L, %L, %L, %L)', :'rep_int', 'KATI', 'K9', 'Kat nën repart'), 'P0001');
SELECT public.vendos_lokacionin_aktiv(:'d113', false);
RESET ROLE;
\echo 'T28 PASS'

-- ---------------------------------------------------------------
\echo 'T29 dergimi i ftesës: autorizimi, destinacioni, pacienti pa telefon'
SELECT hf_test.si('inf1@t.hf');
SELECT id AS h4 FROM public.prano_pacientin('PAC-004', '102', NULL) \gset
RESET ROLE;
SELECT hf_test.pohim((SELECT dhoma_id FROM public.hospitalizimet WHERE id = :'h4') = :'d102', 'dhoma 102 lidhet me lokacionin');
SELECT hf_test.pohim((SELECT dhoma_id FROM public.hospitalizimet WHERE id = :'h3') IS NULL, 'dhoma pa perputhje mbetet vetem tekst');
SELECT id AS pac3_id FROM auth.users WHERE email = 'pac3@t.hf' \gset
SELECT hf_test.si('mjek2@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.dergo_ftesen(%L, %L, %L)', :'rtg', 'EKZAMINIM', :'h3'), '42501');
RESET ROLE;
SELECT hf_test.si('mjek1@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.dergo_ftesen(%L, %L, %L)', :'rtg', 'EKZAMINIM', :'h4'), '42501');
SELECT hf_test.pritet_gabim(format('SELECT public.dergo_ftesen(%L, %L, %L)', :'sp', 'EKZAMINIM', :'h3'), 'P0001');
SELECT hf_test.pritet_gabim(format('SELECT public.dergo_ftesen(%L, %L, %L)', :'d113', 'EKZAMINIM', :'h3'), 'P0001');
SELECT hf_test.pritet_gabim(format('SELECT public.dergo_ftesen(%L, %L)', :'rtg', 'EKZAMINIM'), 'P0001');
SELECT hf_test.pritet_gabim(
  format('SELECT public.dergo_ftesen(%L, %L, %L, p_skadon_pas_minutash => 5)', :'rtg', 'EKZAMINIM', :'h3'), 'P0001');
SELECT hf_test.pritet_gabim(format('SELECT public.dergo_ftesen(%L, %L, %L)', :'rtg', 'DIAGNOZE', :'h3'), 'P0001');
SELECT hf_test.pritet_gabim(
  format('SELECT public.dergo_ftesen(%L, %L, %L, p_termini => %L)', :'rtg', 'EKZAMINIM', :'h3', gen_random_uuid()), 'P0001');
SELECT id AS f1 FROM public.dergo_ftesen(:'rtg', 'EKZAMINIM', :'h3', NULL, 'Rëntgen i kraharorit', now() + interval '1 hour') \gset
SELECT hf_test.pohim(
  (SELECT marresi_id = :'pac3_id' AND statusi = 'DERGUAR' AND NOT kerkon_shoqerim FROM public.ftesat_e_lokacionit WHERE id = :'f1'),
  'ftesa shkon te telefoni i lidhur i pacientit');
RESET ROLE;
SELECT hf_test.si('inf1@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.dergo_ftesen(%L, %L, %L)', :'rtg', 'EKZAMINIM', :'h4'), 'P0001');
RESET ROLE;
SELECT hf_test.si('pac3@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.dergo_ftesen(%L, %L, %L)', :'rtg', 'EKZAMINIM', :'h3'), '42501');
RESET ROLE;
\echo 'T29 PASS'

-- ---------------------------------------------------------------
\echo 'T30 pacienti: hap, konfirmo, arrita; i huaj/skaduar/anuluar = "nuk u gjet"; historiku'
SELECT hf_test.si('pac3@t.hf');
SELECT hf_test.pohim(
  (SELECT bool_or(e ->> 'id' = :'f1' AND jsonb_array_length(e -> 'rruga') = 5 AND e ->> 'destinacioni' = 'Salla e rëntgenit')
   FROM jsonb_array_elements(public.ftesat_e_mia()) e),
  'pacienti sheh ftesen me rrugen hap pas hapi');
SELECT hf_test.pohim(public.hap_ftesen(:'f1') ->> 'statusi' = 'PARE', 'hapja: PARE');
SELECT hf_test.pohim(public.konfirmo_ftesen(:'f1') ->> 'statusi' = 'KONFIRMUAR', 'konfirmimi');
SELECT hf_test.pohim(public.konfirmo_ftesen(:'f1') ->> 'statusi' = 'KONFIRMUAR', 'konfirmimi i dyte nuk ndryshon asgje');
SELECT hf_test.pohim((public.shenjo_arritjen(:'f1')).statusi = 'ARRITUR', 'arrita');
SELECT hf_test.pohim((public.shenjo_arritjen(:'f1')).menyra_e_arritjes = 'MANUALE', 'arritja e dyte idempotente, me dore');
SELECT hf_test.pritet_gabim(format('SELECT public.hap_ftesen(%L)', gen_random_uuid()), 'P0002');
SELECT hf_test.pohim((SELECT count(*) FROM public.ftesat_e_lokacionit) = 1, 'RLS: vetem ftesat e veta');
SELECT hf_test.pritet_gabim($$UPDATE public.ftesat_e_lokacionit SET statusi = 'ARRITUR'$$, '42501');
SELECT hf_test.pritet_gabim($$SELECT * FROM public.ftesat_historia$$, '42501');
RESET ROLE;
SELECT hf_test.pohim(
  (SELECT array_agg(statusi_ri ORDER BY id) FROM public.ftesat_historia WHERE ftesa_id = :'f1') = ARRAY['DERGUAR', 'PARE', 'KONFIRMUAR', 'ARRITUR'],
  'historiku i plote, pa dyfishime');
SELECT hf_test.si('inf2@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.hap_ftesen(%L)', :'f1'), 'P0002');
SELECT hf_test.pohim((SELECT count(*) FROM public.ftesat_e_lokacionit) = 0, 'kolegia tjeter nuk sheh asgje');
RESET ROLE;
SELECT hf_test.si('mjek1@t.hf');
SELECT id AS f2 FROM public.dergo_ftesen(:'rtg', 'EKZAMINIM', :'h3') \gset
SELECT id AS f3 FROM public.dergo_ftesen(:'rtg', 'EKZAMINIM', :'h3') \gset
SELECT public.anulo_ftesen(:'f3');
RESET ROLE;
UPDATE public.ftesat_e_lokacionit SET krijuar_me = now() - interval '3 hours', skadon_me = now() - interval '1 hour' WHERE id = :'f2';
SELECT hf_test.si('inf2@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.anulo_ftesen(%L)', :'f2'), 'P0002');
RESET ROLE;
SELECT hf_test.si('pac3@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.hap_ftesen(%L)', :'f2'), 'P0002');
SELECT hf_test.pritet_gabim(format('SELECT public.hap_ftesen(%L)', :'f3'), 'P0002');
SELECT hf_test.pritet_gabim(format('SELECT public.shenjo_arritjen(%L)', :'f2'), 'P0002');
-- Leximi i zakonshem e ruan skadimin (pa pune ne sfond).
SELECT hf_test.pohim(
  (SELECT e ->> 'statusi' FROM jsonb_array_elements(public.ftesat_e_mia()) e WHERE e ->> 'id' = :'f2') = 'SKADUAR',
  'pacienti e sheh ftesen si te skaduar');
RESET ROLE;
SELECT hf_test.pohim((SELECT statusi FROM public.ftesat_e_lokacionit WHERE id = :'f2') = 'SKADUAR', 'skadimi pa pune ne sfond');
SELECT hf_test.pohim(
  (SELECT count(*) FROM public.ftesat_historia WHERE ftesa_id = :'f2' AND statusi_ri = 'SKADUAR') = 1, 'skadimi ne historik nje here');
\echo 'T30 PASS'

-- ---------------------------------------------------------------
\echo 'T31 shoqerimi: automatik kur nevojitet, me kerkese te pacientit, pa dyfishim'
SELECT hf_test.si('mjek1@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.vendos_shoqerimin(%L, true)', :'h3'), '42501');
RESET ROLE;
SELECT hf_test.si('inf1@t.hf');
SELECT public.vendos_shoqerimin(:'h3', true);
SELECT hf_test.pohim(public.shoqerimi_i_pacientit(:'h3'), 'shenimi i shoqerimit lexohet nga stafi');
SELECT hf_test.pohim(
  (SELECT count(*) FROM public.kolleget_per_ftese() WHERE id = :'inf1_id') = 0
  AND (SELECT count(*) FROM public.kolleget_per_ftese() WHERE id = :'mjek1_id') = 1
  AND (SELECT count(*) FROM public.kolleget_per_ftese() WHERE roli NOT IN ('NURSE', 'HEAD_NURSE', 'DOCTOR')) = 0,
  'lista e kolegeve: vetem mjek/infermiere, pa veten');
RESET ROLE;
SELECT hf_test.si('pac3@t.hf');
SELECT hf_test.pritet_gabim('SELECT public.kolleget_per_ftese()', '42501');
SELECT hf_test.pritet_gabim(format('SELECT public.shoqerimi_i_pacientit(%L)', :'h3'), '42501');
RESET ROLE;
SELECT hf_test.si('mjek1@t.hf');
SELECT id AS f4, kerkesa_e_shoqerimit_id AS s4
FROM public.dergo_ftesen(:'zyra', 'KONSULTE', :'h3', NULL, NULL, now() + interval '30 minutes') \gset
RESET ROLE;
SELECT hf_test.pohim(
  (SELECT kategoria = 'levizje' AND burimi = 'STAF' AND statusi = 'PENDING' AND dhoma = '305' AND hospitalizimi_id = :'h3'
   FROM public.service_requests WHERE id = :'s4'),
  'kerkesa e shoqerimit krijohet automatikisht');
SELECT hf_test.si('pac3@t.hf');
SELECT hf_test.pohim((SELECT (e ->> 'kerkon_shoqerim')::boolean FROM jsonb_array_elements(public.ftesat_e_mia()) e WHERE e ->> 'id' = :'f4'),
  'pacienti e di qe vjen dikush ta shoqeroje');
SELECT public.kerko_shoqerim(:'f4');
RESET ROLE;
SELECT hf_test.pohim((SELECT kerkesa_e_shoqerimit_id FROM public.ftesat_e_lokacionit WHERE id = :'f4') = :'s4', 'pa kerkese te dyte');
SELECT hf_test.si('inf1@t.hf');
SELECT public.vendos_shoqerimin(:'h3', false);
RESET ROLE;
SELECT hf_test.si('mjek1@t.hf');
SELECT id AS f5 FROM public.dergo_ftesen(:'rtg', 'EKZAMINIM', :'h3') \gset
RESET ROLE;
SELECT hf_test.si('pac3@t.hf');
SELECT public.kerko_shoqerim(:'f5');
SELECT public.kerko_shoqerim(:'f5');
RESET ROLE;
SELECT kerkesa_e_shoqerimit_id AS s5 FROM public.ftesat_e_lokacionit WHERE id = :'f5' \gset
SELECT hf_test.pohim(
  (SELECT burimi = 'PACIENT' AND lloji_pacientit = 'levizje' AND krijuar_nga = :'pac3_id' FROM public.service_requests WHERE id = :'s5')
  AND (SELECT count(*) FROM public.service_requests WHERE pershkrimi LIKE 'Shoqërim%' AND hospitalizimi_id = :'h3') = 2,
  'shoqerimi i kerkuar nga pacienti, nje here');
SELECT hf_test.si('pac3@t.hf');
SELECT hf_test.pohim((SELECT count(*) FROM public.kerkesat_e_mia_si_pacient() WHERE id = :'s5') = 1, 'pacienti e ndjek ne kerkesat e veta');
RESET ROLE;
SELECT hf_test.si('mjek1@t.hf');
SELECT public.anulo_ftesen(:'f5');
RESET ROLE;
SELECT hf_test.pohim((SELECT statusi FROM public.service_requests WHERE id = :'s5') = 'CANCELLED', 'anulimi i ftesës anulon shoqerimin ne pritje');
\echo 'T31 PASS'

-- ---------------------------------------------------------------
\echo 'T32 mjek ↔ infermiere, pamja e derguesit, shkarkimi, pa koordinata'
SELECT hf_test.si('mjek1@t.hf');
SELECT id AS f6 FROM public.dergo_ftesen(:'zyra', 'TAKIM_ME_STAF', NULL, :'inf2_id', 'Për planin e javës') \gset
SELECT hf_test.pritet_gabim(format('SELECT public.dergo_ftesen(%L, %L, NULL, %L)', :'zyra', 'TAKIM_ME_STAF', :'pac3_id'), 'P0001');
SELECT hf_test.pritet_gabim(format('SELECT public.dergo_ftesen(%L, %L, NULL, %L)', :'zyra', 'TAKIM_ME_STAF', :'mjek1_id'), 'P0001');
SELECT hf_test.pohim(
  (SELECT marresi FROM public.ftesat_e_derguara() WHERE id = :'f4') = 'PAC-003 · 305',
  'pacienti shfaqet me kod dhe dhome, pa emer');
SELECT id AS f7 FROM public.dergo_ftesen(:'rtg', 'EKZAMINIM', :'h3') \gset
RESET ROLE;
SELECT hf_test.si('inf2@t.hf');
SELECT hf_test.pohim(
  (SELECT bool_or(e ->> 'id' = :'f6' AND e ->> 'qellimi' = 'TAKIM_ME_STAF') FROM jsonb_array_elements(public.ftesat_e_mia()) e),
  'infermierja e merr ftesen e mjekut');
SELECT hf_test.pohim((public.shenjo_arritjen(:'f6')).statusi = 'ARRITUR', 'infermierja shenon arritjen');
RESET ROLE;
SELECT hf_test.si('inf1@t.hf');
SELECT public.shkarko_pacientin(:'h3');
RESET ROLE;
SELECT hf_test.pohim(
  (SELECT statusi FROM public.ftesat_e_lokacionit WHERE id = :'f7') = 'ANULUAR'
  AND (SELECT statusi FROM public.ftesat_e_lokacionit WHERE id = :'f1') = 'ARRITUR',
  'shkarkimi anulon vetem ftesat e hapura');
SELECT hf_test.pohim(
  (SELECT count(*) FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name IN ('lokacionet', 'ftesat_e_lokacionit', 'ftesat_historia')
     AND (column_name ~* '(lat|lng|lon|gps|koordinat|pozicion)')) = 0,
  'asnje kolone per koordinata ose pozicion');
\echo 'T32 PASS'

-- ---------------------------------------------------------------
\echo 'T33 skanimi QR: arritje e verifikuar vetem per marresin, ne vend ose brenda tij; kode te panjohura te kufizuara'
SELECT kodi_publik AS q_rtg FROM public.lokacionet WHERE id = :'rtg' \gset
SELECT kodi_publik AS q_zyra FROM public.lokacionet WHERE id = :'zyra' \gset
SELECT kodi_publik AS q_d102 FROM public.lokacionet WHERE id = :'d102' \gset
SELECT kodi_publik AS q_d113 FROM public.lokacionet WHERE id = :'d113' \gset
SELECT hf_test.pohim(:'q_rtg' ~ '^LK-[0-9A-F]{8}$', 'kodi publik eshte i rastesishem, pa emer apo dhome');
SELECT hf_test.si('mjek1@t.hf');
SELECT id AS f8 FROM public.dergo_ftesen(:'rtg', 'TAKIM_ME_STAF', NULL, :'inf2_id') \gset
SELECT id AS f9 FROM public.dergo_ftesen(:'rep_int', 'TAKIM_ME_STAF', NULL, :'inf2_id') \gset
SELECT id AS f10 FROM public.dergo_ftesen(:'zyra', 'TAKIM_ME_STAF', NULL, :'inf2_id') \gset
-- Derguesi nuk e shenon dot me QR ftesen qe e dergoi vete.
SELECT hf_test.pohim(NOT (public.skano_vendin(:'q_rtg') ->> 'verifikuar')::boolean, 'derguesi nuk verifikohet');
RESET ROLE;
UPDATE public.ftesat_e_lokacionit SET krijuar_me = now() - interval '3 hours', skadon_me = now() - interval '1 minute' WHERE id = :'f10';
SELECT hf_test.si('inf2@t.hf');
SELECT hf_test.pohim(
  (SELECT r ->> 'ok' = 'true' AND r ->> 'vendi' = 'Zyra 201' AND NOT (r ->> 'verifikuar')::boolean AND jsonb_array_length(r -> 'rruga') = 5
   FROM (SELECT public.skano_vendin(:'q_zyra') AS r) x),
  'ftesa e skaduar nuk verifikohet; vendi tregohet');
SELECT hf_test.pohim(
  (SELECT (r ->> 'verifikuar')::boolean AND r -> 'ftesa' ->> 'id' = :'f8' AND r -> 'ftesa' ->> 'menyra_e_arritjes' = 'QR_E_VERIFIKUAR'
   FROM (SELECT public.skano_vendin(lower(' ' || :'q_rtg' || ' ')) AS r) x),
  'skanimi ne vend: ARRITUR me QR (kodi pa dallim germash/hapesirash)');
SELECT hf_test.pohim(
  (SELECT (r ->> 'verifikuar')::boolean AND r -> 'ftesa' ->> 'id' = :'f9' FROM (SELECT public.skano_vendin(:'q_d102') AS r) x),
  'dhoma brenda repartit te destinacionit verifikon');
SELECT hf_test.pohim(NOT (public.skano_vendin(:'q_rtg') ->> 'verifikuar')::boolean, 'skanimi i dyte nuk ndryshon asgje');
SELECT hf_test.pohim(public.skano_vendin(:'q_d113') ->> 'arsyeja' = 'nuk_u_gjet', 'vendi joaktiv nuk njihet');
SELECT hf_test.pritet_gabim('SELECT * FROM public.tentativat_e_skanimit', '42501');
RESET ROLE;
SELECT hf_test.pohim(
  (SELECT statusi = 'ARRITUR' AND menyra_e_arritjes = 'QR_E_VERIFIKUAR' AND arritja_nga = :'inf2_id' FROM public.ftesat_e_lokacionit WHERE id = :'f8')
  AND (SELECT statusi FROM public.ftesat_e_lokacionit WHERE id = :'f10') = 'SKADUAR',
  'statuset ne databaze');
SELECT hf_test.pohim(
  (SELECT shenim FROM public.ftesat_historia WHERE ftesa_id = :'f8' AND statusi_ri = 'ARRITUR') = 'Skanuar QR në vend: Salla e rëntgenit',
  'historiku tregon skanimin');
SELECT hf_test.si('inf1@t.hf');
SELECT public.skano_vendin('LK-' || n) FROM generate_series(10000000, 10000009) n;
SELECT hf_test.pohim(public.skano_vendin(:'q_rtg') ->> 'arsyeja' = 'shume_tentativa', 'pas 10 kodeve te panjohura edhe kodi i sakte pret');
RESET ROLE;
SELECT hf_test.si('pastr1@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.skano_vendin(%L)', :'q_rtg'), '42501');
RESET ROLE;
\echo 'T33 PASS'

-- ---------------------------------------------------------------
\echo 'T34 ftesa ne zyre per nje termin mjek–infermiere (vetem per palet e terminit)'
INSERT INTO public.appointments (mjeku_id, infermieri_id, fillon_me, mbaron_me, arsyeja, statusi)
VALUES (:'mjek1_id', :'inf2_id', date_trunc('hour', now()) + interval '3 hours', date_trunc('hour', now()) + interval '3 hours 30 minutes', 'Plani i javës', 'ACCEPTED')
RETURNING id AS ap1 \gset
INSERT INTO public.appointments (mjeku_id, infermieri_id, fillon_me, mbaron_me, arsyeja, statusi)
VALUES (:'mjek1_id', :'inf1_id', date_trunc('hour', now()) + interval '4 hours', date_trunc('hour', now()) + interval '4 hours 30 minutes', 'Konsultë', 'ACCEPTED')
RETURNING id AS ap2 \gset
SELECT hf_test.si('mjek1@t.hf');
SELECT id AS f11 FROM public.dergo_ftesen(:'zyra', 'TAKIM_ME_STAF', NULL, :'inf2_id', NULL,
  (SELECT fillon_me FROM public.appointments WHERE id = :'ap1'), 240, :'ap1') \gset
SELECT hf_test.pritet_gabim(
  format('SELECT public.dergo_ftesen(%L, %L, NULL, %L, NULL, NULL, 240, %L)', :'zyra', 'TAKIM_ME_STAF', :'inf2_id', :'ap2'), 'P0001');
RESET ROLE;
SELECT hf_test.pohim(
  (SELECT termini_id = :'ap1' AND marresi_id = :'inf2_id' FROM public.ftesat_e_lokacionit WHERE id = :'f11'),
  'ftesa ruan terminin dhe shkon te infermierja e terminit');
SELECT hf_test.si('inf2@t.hf');
SELECT hf_test.pohim(
  (SELECT bool_or(e ->> 'id' = :'f11' AND e ->> 'destinacioni' = 'Zyra 201') FROM jsonb_array_elements(public.ftesat_e_mia()) e),
  'infermierja e sheh ftesen per zyren');
RESET ROLE;
\echo 'T34 PASS'

-- ---------------------------------------------------------------
\echo 'T35 raporti mjekesor: vetem mjeku i ekipit, draft → konfirmim i pandryshueshem, ndarja me pacientin'
SELECT id AS pastr1_id FROM auth.users WHERE email = 'pastr1@t.hf' \gset
SELECT id AS pastr2_id FROM auth.users WHERE email = 'pastr2@t.hf' \gset
SELECT hf_test.si('inf1@t.hf');
SELECT public.regjistro_pajisjen('ExponentPushToken[inf1-pajisja-0001]', 'android');
SELECT hf_test.pritet_gabim($$SELECT public.regjistro_pajisjen('token-i-cfaredoshem', 'android')$$, 'P0001');
SELECT hf_test.pritet_gabim($$SELECT public.regjistro_pajisjen('ExponentPushToken[inf1-pajisja-0002]', 'web')$$, 'P0001');
SELECT id AS h5 FROM public.prano_pacientin('PAC-005', '107', NULL) \gset
SELECT public.cakto_mjekun(:'h5', :'mjek1_id');
SELECT kodi AS kodi5 FROM public.krijo_kodin_e_lidhjes(:'h5') \gset
SELECT hf_test.pritet_gabim(format('SELECT public.ruaj_raportin(%L, NULL, %L, %L, %L, %L)', :'h5', 'a', 'b', 'c', 'd'), '42501');
RESET ROLE;
SELECT hf_test.si('inf2@t.hf');
SELECT public.regjistro_pajisjen('ExponentPushToken[inf2-pajisja-0001]', 'ios');
RESET ROLE;
SELECT hf_test.si('pastr1@t.hf');
SELECT public.regjistro_pajisjen('ExponentPushToken[pastr1-pajisja-01]', 'android');
RESET ROLE;
SELECT hf_test.si('pac3@t.hf');
SELECT hf_test.pohim(public.lidhu_me_kodin(:'kodi5') ->> 'ok' = 'true', 'pac3 lidhet me shtratin e ri (107)');
SELECT public.regjistro_pajisjen('ExponentPushToken[pac3-pajisja-0001]', 'android');
SELECT hf_test.pritet_gabim(format('SELECT public.ruaj_raportin(%L)', :'h5'), '42501');
RESET ROLE;
SELECT hf_test.si('mjek2@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.ruaj_raportin(%L)', :'h5'), '42501');
RESET ROLE;
SELECT hf_test.si('mjek1@t.hf');
SELECT public.regjistro_pajisjen('ExponentPushToken[mjek1-pajisja-001]', 'ios');
SELECT id AS r1 FROM public.ruaj_raportin(:'h5', NULL, 'Ankohet për dhimbje koke prej dy ditësh.', 'Tensioni 130/85.', '', '') \gset
SELECT hf_test.pritet_gabim(format('SELECT public.konfirmo_raportin(%L)', :'r1'), 'P0001');
SELECT hf_test.pritet_gabim(format('SELECT public.ruaj_raportin(%L, NULL, %L, %L, %L)', :'h5', 'a', 'b', repeat('x', 1001)), 'P0001');
SELECT public.ruaj_raportin(:'h5', :'r1', 'Ankohet për dhimbje koke prej dy ditësh.', 'Tensioni 130/85.', 'Cefale (demo)', 'Kontroll i tensionit çdo 8 orë.');
SELECT hf_test.pritet_gabim(format('SELECT public.ndaj_raportin_me_pacientin(%L, true)', :'r1'), 'P0001');
RESET ROLE;
SELECT hf_test.si('inf1@t.hf');
SELECT hf_test.pohim((SELECT count(*) FROM public.raportet_e_hospitalizimit(:'h5')) = 0, 'infermierja nuk sheh draftin e mjekut');
RESET ROLE;
SELECT hf_test.si('mjek1@t.hf');
SELECT hf_test.pohim((SELECT statusi = 'KONFIRMUAR' AND konfirmuar_me IS NOT NULL FROM public.konfirmo_raportin(:'r1')), 'raporti konfirmohet');
SELECT hf_test.pritet_gabim(format('SELECT public.ruaj_raportin(%L, %L, %L)', :'h5', :'r1', 'ndryshim'), 'P0002');
SELECT hf_test.pritet_gabim(format('SELECT public.fshi_draftin(%L)', :'r1'), 'P0002');
SELECT hf_test.pritet_gabim($$UPDATE public.raportet_mjekesore SET diagnoza = 'x'$$, '42501');
SELECT hf_test.pritet_gabim($$SELECT count(*) FROM public.raportet_mjekesore$$, '42501');
SELECT id AS r2 FROM public.ruaj_raportin(:'h5', NULL, '', '', 'Korrigjim: cefale tensionale (demo)', '', :'r1') \gset
SELECT hf_test.pritet_gabim(format('SELECT public.ruaj_raportin(%L, NULL, %L, %L, %L, %L, %L)', :'h5', '', '', 'x', '', :'r2'), 'P0001');
SELECT public.fshi_draftin(:'r2');
RESET ROLE;
SELECT hf_test.si('inf1@t.hf');
SELECT hf_test.pohim(
  (SELECT count(*) = 1 AND bool_and(statusi = 'KONFIRMUAR' AND NOT eshte_imi) FROM public.raportet_e_hospitalizimit(:'h5')),
  'infermierja lexon raportin e konfirmuar');
SELECT hf_test.pritet_gabim(format('SELECT public.konfirmo_raportin(%L)', :'r1'), '42501');
RESET ROLE;
SELECT hf_test.si('pac3@t.hf');
SELECT hf_test.pohim((SELECT count(*) FROM public.raportet_e_mia()) = 0, 'pacienti nuk e sheh pa ndarje');
SELECT hf_test.pritet_gabim(format('SELECT public.raportet_e_hospitalizimit(%L)', :'h5'), '42501');
RESET ROLE;
SELECT hf_test.si('mjek1@t.hf');
SELECT public.ndaj_raportin_me_pacientin(:'r1', true);
RESET ROLE;
SELECT hf_test.si('pac3@t.hf');
SELECT hf_test.pohim((SELECT diagnoza FROM public.raportet_e_mia()) = 'Cefale (demo)', 'pacienti sheh raportin e ndare');
RESET ROLE;
\echo 'T35 PASS'

-- ---------------------------------------------------------------
\echo 'T36 urdhri i terapise: tekst nga mjeku → detyre e infermieres, administrimi, nderprerja'
SELECT hf_test.si('mjek1@t.hf');
SELECT id AS u1, kontrolli_id AS u1_k FROM public.urdhero_terapine(:'h5', 'Paracetamol (demo)', '500 mg', 'oral', 8, 'Pas ngrënies') \gset
SELECT id AS u2, detyra_id AS u2_d FROM public.urdhero_terapine(:'h5', 'Solucion fiziologjik (demo)', '500 ml', 'IV') \gset
SELECT hf_test.pritet_gabim(format('SELECT public.urdhero_terapine(%L, %L, %L, %L)', :'h5', '', '1', 'oral'), 'P0001');
SELECT hf_test.pritet_gabim(format('SELECT public.urdhero_terapine(%L, %L, %L, %L, 30)', :'h5', 'Preparat', '1', 'oral'), 'P0001');
SELECT hf_test.pritet_gabim(
  format('SELECT public.urdhero_terapine(%L, %L, %L, %L, 8, NULL, NULL, %L)', :'h5', 'Preparat', '1', 'oral', now() - interval '1 day'), 'P0001');
SELECT hf_test.pritet_gabim($$SELECT count(*) FROM public.urdhrat_e_terapise$$, '42501');
RESET ROLE;
SELECT hf_test.pohim(
  (SELECT count(*) FROM public.urdhrat_e_terapise WHERE hospitalizimi_id = :'h5') = 2,
  'te dy urdhrat u ruajten (te pavlefshmit jo)');
SELECT hf_test.pohim(
  (SELECT lloji = 'KONTROLL' AND pershkrimi = 'Terapi: Paracetamol (demo) 500 mg (oral) — Pas ngrënies'
   FROM public.detyrat_e_kujdesit WHERE kontrolli_id = :'u1_k')
  AND (SELECT lloji = 'DETYRE' AND statusi = 'KRIJUAR' FROM public.detyrat_e_kujdesit WHERE id = :'u2_d'),
  'urdhri me interval → kontroll i perseritur; pa interval → nje detyre');
SELECT hf_test.pohim(
  (SELECT count(*) FROM public.njoftimet_push WHERE titulli = 'Urdhër i ri' AND marresi_id = :'inf1_id') = 2,
  'infermierja e ekipit njoftohet per urdhrat');
SELECT hf_test.si('inf1@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.urdhero_terapine(%L, %L, %L, %L)', :'h5', 'Preparat', '1', 'oral'), '42501');
SELECT hf_test.pritet_gabim(format('SELECT public.nderpre_terapine(%L)', :'u1'), '42501');
SELECT id AS u1_d FROM public.detyrat_e_kujdesit WHERE kontrolli_id = :'u1_k' AND statusi = 'KRIJUAR' \gset
SELECT public.prano_detyren(:'u1_d');
SELECT public.mbyll_detyren(:'u1_d', true, 'Dhënë 08:00');
SELECT public.prano_detyren(:'u2_d');
SELECT public.mbyll_detyren(:'u2_d', false, 'Pacienti refuzoi');
SELECT public.gjenero_kontrollet();
SELECT hf_test.pohim(
  (SELECT dhene = 1 AND pa_dhene = 0 AND e_fundit IS NOT NULL AND e_radhes IS NOT NULL FROM public.terapite_e_hospitalizimit(:'h5') WHERE id = :'u1')
  AND (SELECT dhene = 0 AND pa_dhene = 1 FROM public.terapite_e_hospitalizimit(:'h5') WHERE id = :'u2'),
  'administrimet numerohen nga detyrat e mbyllura');
RESET ROLE;
SELECT hf_test.si('pac3@t.hf');
SELECT hf_test.pohim((SELECT count(*) FROM public.terapite_e_mia()) = 0, 'pacienti nuk sheh terapi pa ndarje');
RESET ROLE;
SELECT hf_test.si('mjek1@t.hf');
SELECT public.ndaj_terapine_me_pacientin(:'u1', true);
SELECT hf_test.pohim((SELECT statusi FROM public.nderpre_terapine(:'u1', 'Dhimbja kaloi')) = 'NDERPRERE', 'mjeku e nderpret');
SELECT hf_test.pohim((SELECT statusi FROM public.nderpre_terapine(:'u1')) = 'NDERPRERE', 'nderprerja e dyte nuk ndryshon asgje');
RESET ROLE;
SELECT hf_test.pohim(
  NOT (SELECT aktiv FROM public.kontrollet_e_perseritura WHERE id = :'u1_k')
  AND NOT EXISTS (SELECT 1 FROM public.detyrat_e_kujdesit WHERE kontrolli_id = :'u1_k' AND statusi = 'KRIJUAR')
  AND (SELECT arsyeja_e_nderprerjes FROM public.urdhrat_e_terapise WHERE id = :'u1') = 'Dhimbja kaloi',
  'nderprerja ndal kontrollin dhe anulon detyren e hapur');
SELECT hf_test.si('pac3@t.hf');
SELECT hf_test.pohim((SELECT statusi FROM public.terapite_e_mia()) = 'NDERPRERE', 'pacienti sheh terapine e ndare (te nderprere)');
RESET ROLE;
\echo 'T36 PASS'

-- ---------------------------------------------------------------
\echo 'T37 radha e perbashket e pastrimit: pacienti/stafi → te gjithe pastruesit, nje e merr'
SELECT hf_test.si('pac3@t.hf');
SELECT (public.pacienti_kerkon('pastrim') ->> 'id') AS sr_p \gset
RESET ROLE;
SELECT id AS kp1 FROM public.kerkesat_pastrimit WHERE kerkesa_e_kujdesit_id = :'sr_p' \gset
SELECT hf_test.pohim(
  (SELECT burimi = 'PACIENT' AND dhoma = '107' AND statusi = 'ne_pritje' AND hospitalizimi_id = :'h5' FROM public.kerkesat_pastrimit WHERE id = :'kp1'),
  'kerkesa e pacientit hyn ne radhen e pastrimit');
SELECT hf_test.pohim(
  (SELECT count(*) FROM public.njoftimet_push WHERE titulli = 'Pastrim i ri' AND marresi_id = :'pastr1_id') = 1
  AND NOT EXISTS (SELECT 1 FROM public.njoftimet_push WHERE titulli = 'Pastrim i ri' AND marresi_id = :'pastr2_id'),
  'njoftohen vetem pastruesit me pajisje');
SELECT hf_test.si('pastr1@t.hf');
SELECT hf_test.pohim((SELECT count(*) FROM public.kerkesat_pastrimit WHERE id = :'kp1') = 1, 'pastruesi 1 e sheh');
UPDATE public.kerkesat_pastrimit SET statusi = 'perfunduar' WHERE id = :'kp1';
SELECT hf_test.pritet_gabim(
  $$INSERT INTO public.kerkesat_pastrimit (dhoma, pershkrimi, burimi) VALUES ('108', 'x', 'STAF')$$, '42501');
SELECT hf_test.pritet_gabim(
  format('INSERT INTO public.kerkesat_pastrimit (dhoma, pershkrimi, marre_nga) VALUES (%L, %L, %L)', '108', 'x', :'pastr1_id'), '42501');
SELECT hf_test.pritet_gabim($$SELECT public.kerko_pastrimin('108')$$, '42501');
RESET ROLE;
SELECT hf_test.pohim((SELECT statusi FROM public.kerkesat_pastrimit WHERE id = :'kp1') = 'ne_pritje', 'ndryshimi direkt nuk ka efekt');
SELECT hf_test.si('pastr2@t.hf');
SELECT hf_test.pohim((SELECT marre_nga = :'pastr2_id' AND statusi = 'ne_proces' FROM public.merr_pastrimin(:'kp1')), 'pastruesi 2 e merr');
SELECT hf_test.pohim((SELECT marre_nga = :'pastr2_id' FROM public.merr_pastrimin(:'kp1')), 'marrja e dyte nga i njejti: pa ndryshim');
RESET ROLE;
SELECT hf_test.pohim(
  (SELECT statusi = 'ACCEPTED' FROM public.service_requests WHERE id = :'sr_p')
  AND (SELECT count(*) FROM public.njoftimet_push WHERE titulli = 'Kërkesa u pranua' AND marresi_id = :'pac3_id') = 1,
  'pacienti e sheh te pranuar dhe njoftohet');
SELECT hf_test.si('pastr1@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.merr_pastrimin(%L)', :'kp1'), 'P0001');
SELECT hf_test.pritet_gabim(format('SELECT public.perfundo_pastrimin(%L)', :'kp1'), 'P0002');
RESET ROLE;
SELECT hf_test.si('pastr2@t.hf');
SELECT hf_test.pohim((SELECT statusi = 'perfunduar' AND perfunduar_me IS NOT NULL FROM public.perfundo_pastrimin(:'kp1')), 'pastruesi 2 e kryen');
RESET ROLE;
SELECT hf_test.pohim(
  (SELECT statusi FROM public.service_requests WHERE id = :'sr_p') = 'COMPLETED'
  AND (SELECT count(*) FROM public.task_status_history WHERE kerkesa_id = :'sr_p' AND shenim IN ('Stafi i pastrimit e mori', 'Pastrimi u krye')) = 2,
  'kerkesa e pacientit mbyllet me histori');
SELECT hf_test.si('pac3@t.hf');
SELECT (public.pacienti_kerkon('pastrim') ->> 'id') AS sr_p2 \gset
SELECT public.pacienti_anulon(:'sr_p2');
RESET ROLE;
SELECT hf_test.pohim(NOT EXISTS (SELECT 1 FROM public.kerkesat_pastrimit WHERE kerkesa_e_kujdesit_id = :'sr_p2'),
  'anulimi nga pacienti e heq nga radha (pa u marre)');
SELECT hf_test.si('inf1@t.hf');
SELECT (public.kerko_pastrimin('108', 'Derdhje uji te lavamani', 'larte') ->> 'id') AS kp2 \gset
SELECT hf_test.pohim((public.kerko_pastrimin(' 108 ') ->> 'ekzistonte')::boolean, 'e njejta dhome nuk dyfishohet');
SELECT hf_test.pohim((public.kerko_pastrimin(NULL, NULL, 'normal', :'h5') ->> 'ekzistonte') = 'false', 'nga kartela: dhoma e pacientit');
SELECT hf_test.pohim((SELECT count(*) FROM public.kerkesat_pastrimit WHERE id = :'kp2' AND burimi = 'STAF') = 1, 'infermierja sheh kerkesen e vet');
SELECT hf_test.pritet_gabim($$SELECT public.kerko_pastrimin('')$$, 'P0001');
SELECT hf_test.pritet_gabim(format('SELECT public.merr_pastrimin(%L)', :'kp2'), '42501');
UPDATE public.kerkesat_pastrimit SET statusi = 'perfunduar' WHERE id = :'kp2';
RESET ROLE;
SELECT hf_test.pohim((SELECT statusi FROM public.kerkesat_pastrimit WHERE id = :'kp2') = 'ne_pritje', 'krijuesi nuk e mbyll vete');
SELECT hf_test.si('pastr1@t.hf');
SELECT public.merr_pastrimin(:'kp2');
SELECT public.perfundo_pastrimin(:'kp2');
SELECT hf_test.pohim(
  (SELECT count(*) FROM public.kerkesat_pastrimit WHERE burimi = 'PASTRUES' AND pronari_id <> :'pastr1_id') = 0,
  'kerkesat personale te pastruesve te tjere mbeten te fshehura (J6)');
RESET ROLE;
\echo 'T37 PASS'

-- ---------------------------------------------------------------
\echo 'T38 ndihma urgjente dhe njoftimet push: prioritet i larte, pa dyfishim, tekst pa te dhena te pacientit'
SELECT hf_test.si('pac3@t.hf');
SELECT (public.pacienti_kerkon_ndihme_urgjente() ->> 'id') AS sr_u \gset
SELECT hf_test.pohim((public.pacienti_kerkon_ndihme_urgjente() ->> 'ekzistonte')::boolean, 'shtypja e perseritur nuk dyfishon');
SELECT hf_test.pritet_gabim($$SELECT count(*) FROM public.njoftimet_push$$, '42501');
SELECT hf_test.pritet_gabim($$SELECT count(*) FROM public.pajisjet_push$$, '42501');
RESET ROLE;
SELECT hf_test.pohim(
  (SELECT prioriteti = 'larte' AND lloji_pacientit = 'urgjent' AND statusi = 'PENDING' AND dhoma = '107' FROM public.service_requests WHERE id = :'sr_u'),
  'kerkesa urgjente: prioritet i larte, ne pritje');
SELECT hf_test.pohim(
  (SELECT count(*) = 2 AND bool_and(urgjent) AND bool_and(teksti !~ '107|PAC') FROM public.njoftimet_push WHERE titulli = 'Ndihmë urgjente')
  AND (SELECT array_agg(marresi_id ORDER BY marresi_id) FROM public.njoftimet_push WHERE titulli = 'Ndihmë urgjente')
      = (SELECT array_agg(x ORDER BY x) FROM unnest(ARRAY[:'inf1_id', :'inf2_id']::uuid[]) x),
  'te gjitha infermieret me pajisje njoftohen; teksti pa dhome/kod');
SELECT hf_test.pohim(
  NOT EXISTS (SELECT 1 FROM public.njoftimet_push WHERE teksti ~ 'PAC-|107|Paracetamol|Cefale'),
  'asnje njoftim nuk permban te dhena te pacientit');
SELECT hf_test.si('pastr1@t.hf');
SELECT hf_test.pritet_gabim($$SELECT public.pacienti_kerkon_ndihme_urgjente()$$, '42501');
RESET ROLE;
SELECT hf_test.si('inf1@t.hf');
SELECT public.prano_kerkesen(:'sr_u');
RESET ROLE;
SELECT hf_test.si('inf2@t.hf');
SELECT public.regjistro_pajisjen('ExponentPushToken[inf1-pajisja-0001]', 'android');
RESET ROLE;
SELECT hf_test.pohim((SELECT user_id FROM public.pajisjet_push WHERE token = 'ExponentPushToken[inf1-pajisja-0001]') = :'inf2_id',
  'e njejta pajisje kalon te perdoruesi qe hyn');
SELECT hf_test.si('inf1@t.hf');
SELECT public.hiq_pajisjen('ExponentPushToken[inf1-pajisja-0001]');
RESET ROLE;
SELECT hf_test.pohim(EXISTS (SELECT 1 FROM public.pajisjet_push WHERE token = 'ExponentPushToken[inf1-pajisja-0001]'),
  'tjetri nuk e heq dot pajisjen time');
SELECT hf_test.si('inf2@t.hf');
SELECT public.hiq_pajisjen('ExponentPushToken[inf1-pajisja-0001]');
RESET ROLE;
SELECT hf_test.pohim(NOT EXISTS (SELECT 1 FROM public.pajisjet_push WHERE token = 'ExponentPushToken[inf1-pajisja-0001]'), 'dalja e heq pajisjen');
SELECT hf_test.si('inf1@t.hf');
SELECT public.shkarko_pacientin(:'h5');
RESET ROLE;
SELECT hf_test.pohim(
  (SELECT bool_and(statusi = 'NDERPRERE') FROM public.urdhrat_e_terapise WHERE hospitalizimi_id = :'h5'),
  'shkarkimi nderpret urdhrat aktive');
SELECT hf_test.si('inf2@t.hf');
SELECT hf_test.pritet_gabim('SELECT * FROM public.merr_njoftimet_per_dergim()', '42501');
SELECT hf_test.pritet_gabim('SELECT public.raporto_dergimin_push(1, NULL)', '42501');
RESET ROLE;
INSERT INTO public.njoftimet_push (marresi_id, titulli, teksti, krijuar_me)
VALUES (:'inf2_id', 'Njoftim i vjeter', 'Test', now() - interval '1 hour') RETURNING id AS np_vjeter \gset
SET ROLE service_role;
SELECT count(*) AS np_1, count(DISTINCT id) AS np_1_id, bool_or(token = 'ExponentPushToken[pac3-pajisja-0001]') AS np_pac3
FROM public.merr_njoftimet_per_dergim(500) \gset
SELECT count(*) AS np_2 FROM public.merr_njoftimet_per_dergim(500) \gset
SELECT public.raporto_dergimin_push(:'np_vjeter', 'DeviceNotRegistered', 'ExponentPushToken[pac3-pajisja-0001]');
RESET ROLE;
SELECT hf_test.pohim(:'np_1'::int > 0 AND :'np_1_id'::int > 0 AND :'np_pac3'::boolean AND :'np_2'::int = 0,
  'serveri merr njoftimet me token-et, vetem nje here');
SELECT hf_test.pohim(
  (SELECT gabimi FROM public.njoftimet_push WHERE id = :'np_vjeter') = 'DeviceNotRegistered'
  AND NOT EXISTS (SELECT 1 FROM public.njoftimet_push WHERE derguar_me IS NULL AND gabimi IS NULL)
  AND NOT EXISTS (SELECT 1 FROM public.pajisjet_push WHERE token = 'ExponentPushToken[pac3-pajisja-0001]'),
  'njoftimi i vjeter skadon (nuk dergohet); token-i i pavlefshem hiqet');
\echo 'T38 PASS'

-- ---------------------------------------------------------------
\echo 'T39 M16: njoftimi kur mjeku pergjigjet; statusi i dhomes dhe lirimi i dhomes'
SELECT hf_test.si('inf1@t.hf');
SELECT public.regjistro_pajisjen('ExponentPushToken[inf1-pajisja-0001]', 'android');
SELECT id AS req_m16 FROM public.krijo_kerkese('koordinim_mjekesor', '601', 'T39 per mjekun', 'normal') \gset
SELECT public.prano_kerkesen(:'req_m16');
SELECT public.fillo_kerkesen(:'req_m16');
SELECT id AS esk_m16 FROM public.eskalo_te_mjeku(:'req_m16', :'mjek1_id', 'Kerkoj mendimin tend') \gset
RESET ROLE;
SELECT hf_test.si('mjek1@t.hf');
SELECT public.mjeku_pranon_eskalimin(:'esk_m16');
SELECT public.mjeku_pergjigjet(:'esk_m16', 'vazhdim_infermieror', 'Vazhdo kujdesin standard');
RESET ROLE;
SELECT hf_test.pohim(
  (SELECT count(*) FROM public.njoftimet_push
   WHERE titulli = 'Përgjigje nga mjeku' AND marresi_id = :'inf1_id' AND te_dhenat ->> 'id' = :'req_m16' AND te_dhenat ->> 'lloji' = 'kerkese') = 1
  AND NOT EXISTS (SELECT 1 FROM public.njoftimet_push WHERE titulli = 'Përgjigje nga mjeku' AND marresi_id = :'mjek1_id')
  AND NOT EXISTS (SELECT 1 FROM public.njoftimet_push WHERE titulli = 'Përgjigje nga mjeku' AND teksti ~ '601'),
  'infermierja njoftohet kur mjeku pergjigjet; teksti pa dhome');

SELECT hf_test.si('admin1@t.hf');
SELECT id AS d114 FROM public.shto_lokacionin(:'rep_int', 'DHOMA', '114', 'Dhoma 114') \gset
RESET ROLE;
SELECT hf_test.si('inf1@t.hf');
SELECT hf_test.pohim((SELECT statusi = 'E_GATSHME' AND pacientet = 0 AND pastrimi_id IS NULL AND reparti IS NOT NULL
                      FROM public.dhomat_me_status() WHERE id = :'d114'), 'dhoma e re: e gatshme');
SELECT id AS h6 FROM public.prano_pacientin('PAC-006', '114', NULL) \gset
SELECT kodi AS kodi6 FROM public.krijo_kodin_e_lidhjes(:'h6') \gset
SELECT hf_test.pohim((SELECT statusi = 'E_ZENE' AND pacientet = 1 FROM public.dhomat_me_status() WHERE id = :'d114'), 'pas pranimit: e zene');
SELECT hf_test.pohim((SELECT statusi FROM public.dhomat_me_status() WHERE id = :'d102') = 'E_ZENE', 'dhoma 102 (PAC-004): e zene');
RESET ROLE;
SELECT hf_test.si('pac3@t.hf');
SELECT hf_test.pritet_gabim($$SELECT * FROM public.dhomat_me_status()$$, '42501');
SELECT hf_test.pohim(public.lidhu_me_kodin(:'kodi6') ->> 'ok' = 'true', 'pac3 lidhet me dhomen 114');
SELECT (public.pacienti_kerkon('pastrim') ->> 'id') AS sr_m16 \gset
RESET ROLE;
SELECT id AS kp_m16 FROM public.kerkesat_pastrimit WHERE kerkesa_e_kujdesit_id = :'sr_m16' \gset
SELECT hf_test.pohim((SELECT dhoma_id FROM public.kerkesat_pastrimit WHERE id = :'kp_m16') = :'d114', 'pastrimi merr dhomen nga pacienti');
SELECT hf_test.si('pastr1@t.hf');
SELECT hf_test.pohim((SELECT statusi = 'PER_PASTRIM' AND pacientet = 1 AND NOT marre FROM public.dhomat_me_status() WHERE id = :'d114'),
  'kerkesa e hapur: per pastrim');
SELECT hf_test.pritet_gabim(format('SELECT public.fillo_pastrimin(%L)', :'kp_m16'), 'P0002');
SELECT public.merr_pastrimin(:'kp_m16');
SELECT hf_test.pohim((SELECT statusi = 'PER_PASTRIM' AND marre AND imja FROM public.dhomat_me_status() WHERE id = :'d114'), 'e marre, ende pa filluar');
SELECT hf_test.pohim((SELECT filluar_me IS NOT NULL FROM public.fillo_pastrimin(:'kp_m16')), 'pastruesi e fillon');
SELECT public.fillo_pastrimin(:'kp_m16') AS perseritja \gset
SELECT hf_test.pohim((SELECT statusi = 'NE_PASTRIM' FROM public.dhomat_me_status() WHERE id = :'d114'), 'ne pastrim');
SELECT hf_test.pritet_gabim(format('UPDATE public.kerkesat_pastrimit SET dhoma_id = %L WHERE id = %L', :'d102', :'kp_m16'), '42501');
RESET ROLE;
SELECT hf_test.pohim((SELECT dhoma_id FROM public.kerkesat_pastrimit WHERE id = :'kp_m16') = :'d114', 'klienti nuk e ndryshon dhomen e lidhur');
SELECT hf_test.pohim((SELECT statusi FROM public.service_requests WHERE id = :'sr_m16') = 'IN_PROGRESS', 'pacienti e sheh ne proces');
SELECT hf_test.si('pastr2@t.hf');
SELECT hf_test.pohim((SELECT marre AND NOT imja FROM public.dhomat_me_status() WHERE id = :'d114'), 'pastruesi tjeter e sheh te marre nga koleg');
SELECT hf_test.pritet_gabim(format('SELECT public.fillo_pastrimin(%L)', :'kp_m16'), 'P0002');
RESET ROLE;
SELECT hf_test.si('pastr1@t.hf');
SELECT public.perfundo_pastrimin(:'kp_m16');
SELECT hf_test.pohim((SELECT statusi = 'E_ZENE' FROM public.dhomat_me_status() WHERE id = :'d114'), 'pastruar, pacienti ende aty: e zene');
RESET ROLE;
SELECT hf_test.pohim(
  (SELECT statusi FROM public.service_requests WHERE id = :'sr_m16') = 'COMPLETED'
  AND (SELECT count(*) FROM public.task_status_history WHERE kerkesa_id = :'sr_m16' AND shenim IN ('Pastrimi filloi', 'Pastrimi u krye')) = 2,
  'kerkesa e pacientit: ne proces → e kryer, me histori');

SELECT hf_test.si('inf1@t.hf');
SELECT public.shkarko_pacientin(:'h6');
SELECT hf_test.pohim((SELECT statusi = 'PER_PASTRIM' AND pacientet = 0 FROM public.dhomat_me_status() WHERE id = :'d114'), 'shkarkimi: dhoma per pastrim');
SELECT hf_test.pohim((public.kerko_pastrimin('114') ->> 'ekzistonte')::boolean, 'shkarkimi nuk dyfishon pastrimin');
RESET ROLE;
SELECT id AS kp_shk FROM public.kerkesat_pastrimit WHERE hospitalizimi_id = :'h6' AND pershkrimi = 'Pastrim pas shkarkimit' \gset
SELECT hf_test.pohim(
  (SELECT burimi = 'STAF' AND pronari_id = :'inf1_id' AND dhoma_id = :'d114' FROM public.kerkesat_pastrimit WHERE id = :'kp_shk')
  AND (SELECT count(*) FROM public.kerkesat_pastrimit WHERE hospitalizimi_id = :'h6' AND statusi <> 'perfunduar') = 1,
  'nje kerkese pastrimi pas shkarkimit');
SELECT coalesce(max(id), 0) AS np_para FROM public.njoftimet_push \gset
SELECT hf_test.si('pastr2@t.hf');
SELECT public.merr_pastrimin(:'kp_shk');
SELECT public.perfundo_pastrimin(:'kp_shk');
SELECT hf_test.pohim((SELECT statusi = 'E_GATSHME' AND pastrimi_id IS NULL FROM public.dhomat_me_status() WHERE id = :'d114'),
  'pastruar pas shkarkimit: e gatshme');
RESET ROLE;
SELECT hf_test.pohim(
  (SELECT filluar_me IS NOT NULL FROM public.kerkesat_pastrimit WHERE id = :'kp_shk')
  AND (SELECT count(*) FROM public.njoftimet_push WHERE id > :'np_para' AND titulli = 'Pastrimi u krye' AND marresi_id = :'inf1_id' AND te_dhenat ->> 'lloji' = 'dhomat') = 1
  AND NOT EXISTS (SELECT 1 FROM public.njoftimet_push WHERE titulli = 'Pastrimi u krye' AND teksti ~ '114'),
  'kush e kerkoi njoftohet kur dhoma pastrohet; pa numer dhome');
\echo 'T39 PASS'

-- ---------------------------------------------------------------
\echo 'T40 M17: QR e dhomes, refuzimi i eskalimit, ricaktimi, leshimi i pastrimit, repartet'
SELECT id AS kryeinf_id FROM auth.users WHERE email = 'kryeinf@t.hf' \gset
SELECT kodi_publik AS q_d114 FROM public.lokacionet WHERE id = :'d114' \gset
SELECT hf_test.si('admin1@t.hf');
SELECT id AS shtrati_a FROM public.shto_lokacionin(:'d114', 'SHTRATI', 'A', 'Shtrati A') \gset
RESET ROLE;
SELECT kodi_publik AS q_shtrati FROM public.lokacionet WHERE id = :'shtrati_a' \gset
SELECT kodi_publik AS q_rep FROM public.lokacionet WHERE id = :'rep_int' \gset
SELECT hf_test.si('pastr1@t.hf');
SELECT hf_test.pohim(
  (public.dhoma_nga_qr(lower(:'q_d114')) -> 'dhoma' ->> 'id') = :'d114'
  AND (public.dhoma_nga_qr(:'q_d114') -> 'dhoma' ->> 'statusi') = 'E_GATSHME',
  'pastruesi skanon deren: statusi i dhomes');
SELECT hf_test.pohim((public.dhoma_nga_qr(:'q_shtrati') -> 'dhoma' ->> 'id') = :'d114', 'QR e shtratit hap dhomen e tij');
SELECT hf_test.pohim(public.dhoma_nga_qr(:'q_rep') ->> 'arsyeja' = 'jo_dhome', 'reparti nuk eshte dhome');
SELECT hf_test.pohim(public.dhoma_nga_qr('LK-ZZZZZZZZ') ->> 'arsyeja' = 'nuk_u_gjet', 'kod i panjohur');
SELECT hf_test.pohim(NOT (public.dhoma_nga_qr(:'q_d114') -> 'dhoma') ? 'emri_i_pacientit', 'pa te dhena pacienti');
RESET ROLE;
SELECT hf_test.si('pac1@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.dhoma_nga_qr(%L)', :'q_d114'), '42501');
RESET ROLE;

-- Refuzimi i eskalimit
SELECT hf_test.si('inf1@t.hf');
SELECT id AS req_r FROM public.krijo_kerkese('koordinim_mjekesor', '602', 'T40 refuzimi', 'normal') \gset
SELECT public.prano_kerkesen(:'req_r');
SELECT public.fillo_kerkesen(:'req_r');
SELECT id AS esk_r FROM public.eskalo_te_mjeku(:'req_r', :'mjek1_id', 'Kerkoj mendimin tend') \gset
RESET ROLE;
SELECT hf_test.si('mjek2@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.mjeku_refuzon_eskalimin(%L, %L)', :'esk_r', 'Nuk jam ne turn'), '42501');
RESET ROLE;
SELECT hf_test.si('mjek1@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.mjeku_refuzon_eskalimin(%L, %L)', :'esk_r', 'jo'), 'P0001');
SELECT hf_test.pohim((SELECT statusi = 'REFUZUAR' AND arsyeja_e_refuzimit = 'Nuk jam ne turn sot'
                      FROM public.mjeku_refuzon_eskalimin(:'esk_r', '  Nuk jam ne turn sot ')), 'mjeku refuzon me arsye');
SELECT hf_test.pohim((SELECT statusi = 'REFUZUAR' FROM public.mjeku_refuzon_eskalimin(:'esk_r', 'Perseri')), 'refuzimi i perseritur: pa ndryshim');
RESET ROLE;
SELECT hf_test.pohim(
  (SELECT statusi FROM public.service_requests WHERE id = :'req_r') = 'IN_PROGRESS'
  AND EXISTS (SELECT 1 FROM public.task_status_history WHERE kerkesa_id = :'req_r' AND shenim LIKE 'Mjeku nuk e mori eskalimin:%')
  AND (SELECT count(*) FROM public.njoftimet_push WHERE titulli = 'Eskalimi nuk u mor' AND marresi_id = :'inf1_id' AND te_dhenat ->> 'id' = :'req_r') = 1,
  'kerkesa kthehet te infermierja, me histori dhe njoftim');
SELECT hf_test.si('inf1@t.hf');
SELECT id AS esk_r2 FROM public.eskalo_te_mjeku(:'req_r', :'mjek2_id', 'Provo mjekun tjeter') \gset
RESET ROLE;
SELECT hf_test.si('mjek2@t.hf');
SELECT public.mjeku_pranon_eskalimin(:'esk_r2');
SELECT public.mjeku_pergjigjet(:'esk_r2', 'vazhdim_infermieror', 'Vazhdo kujdesin standard');
SELECT hf_test.pritet_gabim(format('SELECT public.mjeku_refuzon_eskalimin(%L, %L)', :'esk_r2', 'Tani refuzoj'), 'P0001');
RESET ROLE;

-- Ricaktimi nga kryeinfermierja
SELECT hf_test.si('inf1@t.hf');
SELECT id AS req_q FROM public.krijo_kerkese('pajisje', '603', 'T40 ricaktimi', 'normal') \gset
SELECT public.prano_kerkesen(:'req_q');
SELECT id AS d_r FROM public.krijo_detyren(:'h4', 'Kontrollo infuzionin', 'normal', NULL, 'DETYRE', :'inf1_id') \gset
SELECT public.prano_detyren(:'d_r');
RESET ROLE;
SELECT hf_test.si('inf2@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.ricakto_kerkesen(%L, %L)', :'req_q', :'inf2_id'), '42501');
SELECT hf_test.pritet_gabim(format('SELECT public.ricakto_detyren(%L, %L)', :'d_r', :'inf2_id'), '42501');
RESET ROLE;
SELECT hf_test.si('kryeinf@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.ricakto_kerkesen(%L, %L)', :'req_q', :'mjek1_id'), 'P0001');
SELECT hf_test.pritet_gabim(format('SELECT public.ricakto_kerkesen(%L, %L)', :'req_r', :'inf2_id'), 'P0001');
SELECT hf_test.pohim((SELECT infermieri_id = :'inf2_id' FROM public.ricakto_kerkesen(:'req_q', :'inf2_id')), 'kerkesa ricaktohet');
SELECT hf_test.pohim((SELECT caktuar_te = :'inf2_id' AND statusi = 'KRIJUAR' AND pranuar_nga IS NULL
                      FROM public.ricakto_detyren(:'d_r', :'inf2_id')), 'detyra ricaktohet dhe pret pranimin');
SELECT hf_test.pohim((SELECT count(*) FROM public.infermieret_per_ricaktim()) >= 3, 'lista e infermiereve per ricaktim');
RESET ROLE;
SELECT hf_test.pohim(
  EXISTS (SELECT 1 FROM public.task_status_history WHERE kerkesa_id = :'req_q' AND shenim = 'Ricaktuar nga kryeinfermierja')
  AND (SELECT count(*) FROM public.njoftimet_push WHERE titulli IN ('Kërkesë e ricaktuar', 'Detyrë e ricaktuar') AND marresi_id = :'inf2_id') = 2,
  'ricaktimi ka histori dhe njofton marresen');
SELECT hf_test.si('inf2@t.hf');
SELECT hf_test.pohim((SELECT statusi FROM public.fillo_kerkesen(:'req_q')) = 'IN_PROGRESS', 'marresja e vazhdon kerkesen');
RESET ROLE;
SELECT hf_test.si('inf1@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.fillo_kerkesen(%L)', :'req_q'), '42501');
RESET ROLE;

-- Pastruesi leshon pastrimin
SELECT hf_test.si('inf1@t.hf');
SELECT kodi AS kodi4 FROM public.krijo_kodin_e_lidhjes(:'h4') \gset
RESET ROLE;
SELECT hf_test.si('pac3@t.hf');
SELECT hf_test.pohim(public.lidhu_me_kodin(:'kodi4') ->> 'ok' = 'true', 'pac3 lidhet me dhomen 102');
SELECT (public.pacienti_kerkon('pastrim') ->> 'id') AS sr_l \gset
RESET ROLE;
SELECT id AS kp_l FROM public.kerkesat_pastrimit WHERE kerkesa_e_kujdesit_id = :'sr_l' \gset
SELECT hf_test.si('pastr2@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.lesho_pastrimin(%L)', :'kp_l'), 'P0002');
RESET ROLE;
SELECT hf_test.si('pastr1@t.hf');
SELECT public.merr_pastrimin(:'kp_l');
SELECT public.fillo_pastrimin(:'kp_l');
SELECT hf_test.pohim((SELECT statusi = 'ne_pritje' AND marre_nga IS NULL AND filluar_me IS NULL FROM public.lesho_pastrimin(:'kp_l')),
  'pastruesi e leshon');
RESET ROLE;
SELECT hf_test.pohim(
  (SELECT statusi = 'PENDING' AND infermieri_id IS NULL FROM public.service_requests WHERE id = :'sr_l')
  AND EXISTS (SELECT 1 FROM public.task_status_history WHERE kerkesa_id = :'sr_l' AND shenim LIKE 'Pastruesi e lëshoi%'),
  'kerkesa e pacientit kthehet ne pritje, me histori');
SELECT hf_test.si('pastr2@t.hf');
SELECT hf_test.pohim((SELECT marre_nga = :'pastr2_id' FROM public.merr_pastrimin(:'kp_l')), 'nje koleg e merr pas leshimit');
SELECT hf_test.pritet_gabim(format('SELECT public.lesho_pastrimin(%L)', :'kp_l'), 'P0001') FROM (SELECT public.perfundo_pastrimin(:'kp_l')) x;
RESET ROLE;

-- Stafi ↔ reparti dhe "Jashte sherbimit"
INSERT INTO public.staff_profiles (user_id, emri, mbiemri) VALUES (:'inf1_id', 'Arbana', 'Demo'), (:'inf2_id', 'Blerta', 'Demo')
ON CONFLICT (user_id) DO NOTHING;
SELECT hf_test.si('inf1@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.cakto_repartin(%L, %L)', :'inf1_id', :'rep_int'), '42501');
SELECT hf_test.pritet_gabim(format('UPDATE public.staff_profiles SET reparti_id = %L', :'rep_int'), '42501');
SELECT hf_test.pohim(public.reparti_im() IS NULL, 'pa repart ende');
SELECT hf_test.pohim((SELECT statusi FROM public.vendos_disponueshmerine('JASHTE_SHERBIMIT')) = 'JASHTE_SHERBIMIT', 'jashte sherbimit');
SELECT hf_test.pritet_gabim($$SELECT public.vendos_disponueshmerine('NE_PLAZH')$$, 'P0001');
RESET ROLE;
SELECT hf_test.si('kryeinf@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.cakto_repartin(%L, %L)', :'inf1_id', :'d114'), 'P0001');
SELECT hf_test.pritet_gabim(format('SELECT public.cakto_repartin(%L, %L)', :'pastr1_id', :'rep_int'), 'P0002');
SELECT public.cakto_repartin(:'inf1_id', :'rep_int');
SELECT hf_test.pohim(
  (SELECT count(*) FROM public.stafi_me_repartet()
   WHERE user_id = :'inf1_id' AND reparti_id = :'rep_int' AND disponueshmeria = 'JASHTE_SHERBIMIT') = 1,
  'kryeinfermierja sheh stafin me repartet');
SELECT hf_test.pohim((SELECT disponueshmeria FROM public.infermieret_per_ricaktim() WHERE user_id = :'inf1_id') = 'JASHTE_SHERBIMIT',
  'lista e ricaktimit tregon kush eshte jashte sherbimit');
RESET ROLE;
SELECT hf_test.si('inf2@t.hf');
SELECT hf_test.pritet_gabim($$SELECT * FROM public.stafi_me_repartet()$$, '42501');
RESET ROLE;
SELECT hf_test.si('inf1@t.hf');
SELECT hf_test.pohim(public.reparti_im() ->> 'id' = :'rep_int', 'reparti im');
SELECT public.vendos_disponueshmerine('I_LIRE');
RESET ROLE;
\echo 'T40 PASS'

-- ---------------------------------------------------------------
\echo 'T41 M18 DEMO: afatet demo, inspektimi pas pastrimit, planimetria'
-- 1. Afati DEMO zevendesohet nga vlera e kryeinfermieres.
SET ROLE service_role;
INSERT INTO public.rregullat_e_eskalimit (kategoria, minuta, aktiv, demo) VALUES ('tjeter', 60, true, true)
ON CONFLICT (kategoria) DO UPDATE SET minuta = 60, aktiv = true, demo = true;
RESET ROLE;
SELECT hf_test.si('inf1@t.hf');
SELECT hf_test.pohim((SELECT demo FROM public.rregullat_e_eskalimit_lista() WHERE kategoria = 'tjeter'), 'infermierja e sheh vleren si DEMO');
RESET ROLE;
SELECT hf_test.si('kryeinf@t.hf');
SELECT hf_test.pohim((SELECT NOT demo AND minuta = 45 FROM public.vendos_rregullin_e_eskalimit('tjeter', 45, true)),
  'vlera reale e kryeinfermieres heq shenjen DEMO');
RESET ROLE;

-- 2. Inspektimi: i fikur si parazgjedhje → asgje nuk ndryshon.
SELECT hf_test.si('inf1@t.hf');
SELECT hf_test.pohim(NOT (SELECT aktiv FROM public.cilesimet_e_spitalit_lista() WHERE celesi = 'inspektimi_pas_pastrimit'),
  'inspektimi i fikur si parazgjedhje');
SELECT hf_test.pritet_gabim($$SELECT public.vendos_cilesimin('inspektimi_pas_pastrimit', true)$$, '42501');
SELECT (public.kerko_pastrimin('114') ->> 'id') AS kp_i0 \gset
RESET ROLE;
SELECT hf_test.si('pastr1@t.hf');
SELECT public.merr_pastrimin(:'kp_i0');
SELECT public.perfundo_pastrimin(:'kp_i0');
SELECT hf_test.pohim((SELECT statusi = 'E_GATSHME' FROM public.dhomat_me_status() WHERE id = :'d114'), 'pa inspektim: e gatshme menjehere');
-- Asnje kerkese e re nuk lind "e inspektuar".
INSERT INTO public.kerkesat_pastrimit (dhoma, pershkrimi, kerkon_inspektim, inspektimi_ok) VALUES ('PX', 'T41 personale', true, NULL);
RESET ROLE;
SELECT hf_test.pohim((SELECT NOT kerkon_inspektim FROM public.kerkesat_pastrimit WHERE pershkrimi = 'T41 personale'),
  'klienti nuk krijon kerkese qe pret inspektim');

-- Ndizet nga kryeinfermierja.
SELECT hf_test.si('kryeinf@t.hf');
SELECT hf_test.pohim((SELECT aktiv AND NOT demo FROM public.vendos_cilesimin('inspektimi_pas_pastrimit', true)), 'kryeinfermierja e ndez');
SELECT hf_test.pritet_gabim($$SELECT public.vendos_cilesimin('cilesim_i_panjohur', true)$$, 'P0001');
RESET ROLE;
SELECT hf_test.si('inf1@t.hf');
SELECT (public.kerko_pastrimin('114') ->> 'id') AS kp_i1 \gset
RESET ROLE;
SELECT hf_test.si('pastr1@t.hf');
SELECT public.merr_pastrimin(:'kp_i1');
SELECT public.fillo_pastrimin(:'kp_i1');
SELECT public.perfundo_pastrimin(:'kp_i1');
SELECT hf_test.pohim((SELECT statusi = 'PER_INSPEKTIM' AND pastrimi_id = :'kp_i1' AND kerkuar_me IS NOT NULL
                      FROM public.dhomat_me_status() WHERE id = :'d114'), 'pas pastrimit: per inspektim');
SELECT hf_test.pritet_gabim(format('SELECT public.inspekto_dhomen(%L, true)', :'kp_i1'), '42501');
SELECT hf_test.pritet_gabim(format('UPDATE public.kerkesat_pastrimit SET inspektimi_ok = true WHERE id = %L', :'kp_i1'), '42501');
RESET ROLE;
SELECT hf_test.si('pac1@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.inspekto_dhomen(%L, true)', :'kp_i1'), '42501');
RESET ROLE;
SELECT coalesce(max(id), 0) AS np_i FROM public.njoftimet_push \gset
SELECT hf_test.si('inf2@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.inspekto_dhomen(%L, false, %L)', :'kp_i1', ''), 'P0001');
SELECT (public.inspekto_dhomen(:'kp_i1', false, 'Lavamani ende i piset') ->> 'ripastrimi_id') AS kp_ri \gset
SELECT hf_test.pohim((public.inspekto_dhomen(:'kp_i1', true) ->> 'ishte')::boolean, 'inspektimi i dyte nuk e ndryshon te parin');
SELECT hf_test.pohim((SELECT statusi = 'PER_PASTRIM' AND pastrimi_id = :'kp_ri' AND prioriteti = 'larte'
                      FROM public.dhomat_me_status() WHERE id = :'d114'), 'ripastrim urgjent');
RESET ROLE;
SELECT hf_test.pohim(
  (SELECT inspektimi_ok = false AND inspektuar_nga = (SELECT id FROM auth.users WHERE email = 'inf2@t.hf')
          AND inspektimi_shenim = 'Lavamani ende i piset' FROM public.kerkesat_pastrimit WHERE id = :'kp_i1')
  AND (SELECT burimi = 'STAF' AND dhoma_id = :'d114' AND pershkrimi LIKE 'Ripastrim pas inspektimit:%' FROM public.kerkesat_pastrimit WHERE id = :'kp_ri')
  AND (SELECT count(*) FROM public.njoftimet_push WHERE id > :'np_i' AND titulli = 'Ripastrim' AND marresi_id = :'pastr1_id') = 1
  AND NOT EXISTS (SELECT 1 FROM public.njoftimet_push WHERE id > :'np_i' AND teksti ~ '114'),
  'inspektimi ruhet; ripastrimi krijohet; pastruesit njoftohen pa numer dhome');
SELECT hf_test.si('pastr2@t.hf');
SELECT public.merr_pastrimin(:'kp_ri');
SELECT public.perfundo_pastrimin(:'kp_ri');
RESET ROLE;
SELECT hf_test.si('inf1@t.hf');
SELECT hf_test.pohim((SELECT statusi = 'PER_INSPEKTIM' AND pastrimi_id = :'kp_ri' FROM public.dhomat_me_status() WHERE id = :'d114'),
  'ripastrimi pret inspektim perseri');
SELECT hf_test.pohim((public.inspekto_dhomen(:'kp_ri', true) ->> 'ok')::boolean, 'inspektimi ne rregull');
SELECT hf_test.pohim((SELECT statusi = 'E_GATSHME' AND pastrimi_id IS NULL FROM public.dhomat_me_status() WHERE id = :'d114'),
  'pas inspektimit: e gatshme');
SELECT hf_test.pritet_gabim(format('SELECT public.inspekto_dhomen(%L, true)', :'kp_i0'), 'P0002');
RESET ROLE;
SELECT hf_test.si('kryeinf@t.hf');
SELECT public.vendos_cilesimin('inspektimi_pas_pastrimit', false);
RESET ROLE;

-- 3. Planimetria: pozicioni DEMO, leximi pa te dhena pacientesh, pozicioni real nga ADMIN.
SET ROLE service_role;
INSERT INTO public.planimetria (lokacioni_id, x, y, gjeresia, lartesia) VALUES (:'d114', 2, 6, 10, 34);
RESET ROLE;
SELECT id AS kati_114 FROM public.lokacionet WHERE id = (SELECT prind_id FROM public.lokacionet WHERE id = :'rep_int') \gset
SELECT hf_test.si('pastr1@t.hf');
SELECT hf_test.pohim((SELECT demo AND dhoma >= 1 FROM public.katet_me_planimetri() WHERE id = :'kati_114'), 'kati me skeme DEMO');
SELECT hf_test.pohim((SELECT demo AND x = 2 AND kodi = '114' FROM public.planimetria_e_katit(:'kati_114') WHERE id = :'d114'),
  'pastruesi e lexon skemen');
SELECT hf_test.pritet_gabim(format('SELECT public.vendos_pozicionin(%L, 1, 1, 5, 5)', :'d114'), '42501');
SELECT hf_test.pritet_gabim($$SELECT * FROM public.planimetria$$, '42501');
RESET ROLE;
SELECT hf_test.si('pac1@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT * FROM public.planimetria_e_katit(%L)', :'kati_114'), '42501');
RESET ROLE;
SELECT hf_test.si('admin1@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.vendos_pozicionin(%L, 95, 6, 10, 34)', :'d114'), 'P0001');
SELECT hf_test.pritet_gabim(format('SELECT public.vendos_pozicionin(%L, 1, 1, 5, 5)', :'rep_int'), 'P0001');
SELECT hf_test.pohim((SELECT NOT demo AND x = 4 FROM public.vendos_pozicionin(:'d114', 4, 6, 10, 34)), 'pozicioni real heq DEMO');
RESET ROLE;
\echo 'T41 PASS'

\echo 'T42 M19 IoT DEMO: pajisjet, sinjalet, konfirmimi nga stafi'
-- 1. Vetem administratori regjistron pajisje DEMO, vetem ne dhoma.
SELECT hf_test.si('pastr1@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.regjistro_pajisjen_demo(%L, %L)', :'d114', 'SAPUNI'), '42501');
SELECT hf_test.pritet_gabim($$SELECT * FROM public.pajisjet_iot$$, '42501');
SELECT hf_test.pritet_gabim($$SELECT * FROM public.sinjalet_iot$$, '42501');
RESET ROLE;
SELECT hf_test.si('admin1@t.hf');
SELECT id AS pj_sap FROM public.regjistro_pajisjen_demo(:'d114', 'SAPUNI') \gset
SELECT id AS pj_kos FROM public.regjistro_pajisjen_demo(:'d114', 'KOSHI') \gset
SELECT hf_test.pohim((SELECT id = :'pj_sap' AND demo FROM public.regjistro_pajisjen_demo(:'d114', 'SAPUNI')),
  'regjistrimi i dyte nuk krijon pajisje te dyte');
SELECT hf_test.pritet_gabim(format('SELECT public.regjistro_pajisjen_demo(%L, %L)', :'d114', 'TERMOMETER'), 'P0001');
SELECT hf_test.pritet_gabim(format('SELECT public.regjistro_pajisjen_demo(%L, %L)', :'rep_int', 'SAPUNI'), 'P0001');
RESET ROLE;

-- 2. Sinjali DEMO: vetem administratori; nje i hapur per pajisje; njoftim pa dhome.
SELECT hf_test.si('pastr1@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.dergo_sinjal_demo(%L)', :'pj_sap'), '42501');
RESET ROLE;
SELECT coalesce(max(id), 0) AS np_iot FROM public.njoftimet_push \gset
SELECT hf_test.si('admin1@t.hf');
SELECT (public.dergo_sinjal_demo(:'pj_sap') ->> 'id') AS sg1 \gset
SELECT hf_test.pohim((public.dergo_sinjal_demo(:'pj_sap') ->> 'ishte')::boolean AND
                     (public.dergo_sinjal_demo(:'pj_sap') ->> 'id') = :'sg1', 'shtypja e dyte nuk krijon sinjal te dyte');
RESET ROLE;
SELECT hf_test.pohim(
  (SELECT count(*) FROM public.njoftimet_push WHERE id > :'np_iot' AND titulli = 'Sinjal DEMO' AND marresi_id = :'pastr1_id') = 1
  AND NOT EXISTS (SELECT 1 FROM public.njoftimet_push WHERE id > :'np_iot' AND teksti ~ '114'),
  'pastruesi njoftohet nje here, pa numer dhome');

-- 3. Sinjali nuk e ndryshon statusin e dhomes; pacienti nuk i sheh sinjalet.
SELECT hf_test.si('pastr1@t.hf');
SELECT hf_test.pohim((SELECT statusi = 'E_GATSHME' FROM public.dhomat_me_status() WHERE id = :'d114'),
  'sinjali vete nuk e con dhomen ne pastrim');
SELECT hf_test.pohim((SELECT demo AND lloji = 'SAPUNI' AND dhoma_kodi = '114' FROM public.sinjalet_iot_hapura() WHERE id = :'sg1'),
  'pastruesi e sheh sinjalin DEMO');
SELECT hf_test.pohim((SELECT sinjali_hapur = :'sg1' FROM public.pajisjet_iot_lista() WHERE id = :'pj_sap'), 'pajisja tregon sinjalin e hapur');
RESET ROLE;
SELECT hf_test.si('pac1@t.hf');
SELECT hf_test.pritet_gabim($$SELECT * FROM public.sinjalet_iot_hapura()$$, '42501');
SELECT hf_test.pritet_gabim(format('SELECT public.trajto_sinjalin(%L, true)', :'sg1'), '42501');
RESET ROLE;

-- 4. Konfirmimi nga stafi: "Krijo pastrim" e con dhomen ne radhe.
SELECT hf_test.si('pastr1@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.trajto_sinjalin(%L, false, %L)', :'sg1', ''), 'P0001');
SELECT (public.trajto_sinjalin(:'sg1', true) ->> 'kerkesa_id') AS kp_iot \gset
SELECT hf_test.pohim((public.trajto_sinjalin(:'sg1', false, 'vone') ->> 'ishte')::boolean, 'vendimi i dyte nuk e ndryshon te parin');
SELECT hf_test.pohim((SELECT statusi = 'PER_PASTRIM' AND pastrimi_id = :'kp_iot' FROM public.dhomat_me_status() WHERE id = :'d114'),
  'pas konfirmimit: per pastrim');
SELECT hf_test.pohim(NOT EXISTS (SELECT 1 FROM public.sinjalet_iot_hapura() WHERE id = :'sg1'), 'sinjali i trajtuar del nga lista');
RESET ROLE;
SELECT hf_test.pohim(
  (SELECT burimi = 'STAF' AND dhoma_id = :'d114' AND pershkrimi LIKE 'Sinjal DEMO:%' AND pronari_id = :'pastr1_id'
   FROM public.kerkesat_pastrimit WHERE id = :'kp_iot')
  AND (SELECT statusi = 'PASTRIM' AND kerkesa_id = :'kp_iot' AND trajtuar_nga = :'pastr1_id' FROM public.sinjalet_iot WHERE id = :'sg1'),
  'kerkesa e pastrimit dhe sinjali ruhen');

-- 5. Sinjal tjeter per te njejten dhome: lidhet me kerkesen e hapur, pa dublikate.
SELECT hf_test.si('admin1@t.hf');
SELECT (public.dergo_sinjal_demo(:'pj_kos') ->> 'id') AS sg2 \gset
RESET ROLE;
SELECT hf_test.si('inf1@t.hf');
SELECT hf_test.pohim((SELECT (r ->> 'ekzistonte')::boolean AND r ->> 'kerkesa_id' = :'kp_iot' FROM public.trajto_sinjalin(:'sg2', true) r),
  'dhoma tashme ne radhe: sinjali lidhet me kerkesen ekzistuese');
RESET ROLE;
SELECT hf_test.pohim((SELECT count(*) FROM public.kerkesat_pastrimit
                      WHERE dhoma_id = :'d114' AND burimi <> 'PASTRUES' AND statusi IN ('ne_pritje', 'ne_proces')) = 1,
  'nje kerkese e hapur per dhomen');

-- 6. "Injoro" me arsye; caktivizimi i pajisjes.
SELECT hf_test.si('admin1@t.hf');
SELECT (public.dergo_sinjal_demo(:'pj_sap') ->> 'id') AS sg3 \gset
RESET ROLE;
SELECT hf_test.si('inf2@t.hf');
SELECT hf_test.pohim((public.trajto_sinjalin(:'sg3', false, 'Dispenseri u mbush sapo') ->> 'statusi') = 'INJORUAR', 'infermierja e injoron me arsye');
RESET ROLE;
SELECT hf_test.si('admin1@t.hf');
SELECT (public.dergo_sinjal_demo(:'pj_kos') ->> 'id') AS sg4 \gset
SELECT public.caktivizo_pajisjen(:'pj_kos');
SELECT hf_test.pritet_gabim(format('SELECT public.dergo_sinjal_demo(%L)', :'pj_kos'), 'P0002');
SELECT hf_test.pohim((SELECT NOT aktive FROM public.pajisjet_iot_lista() WHERE id = :'pj_kos'), 'administratori e sheh pajisjen e caktivizuar');
RESET ROLE;
SELECT hf_test.si('pastr1@t.hf');
SELECT hf_test.pohim(NOT EXISTS (SELECT 1 FROM public.pajisjet_iot_lista() WHERE id = :'pj_kos')
                     AND NOT EXISTS (SELECT 1 FROM public.sinjalet_iot_hapura() WHERE id = :'sg4'),
  'pajisja e caktivizuar dhe sinjali i saj nuk shfaqen');
SELECT public.merr_pastrimin(:'kp_iot');
SELECT public.perfundo_pastrimin(:'kp_iot');
RESET ROLE;
SELECT hf_test.pohim((SELECT statusi = 'INJORUAR' AND trajtuar_me IS NOT NULL FROM public.sinjalet_iot WHERE id = :'sg4'),
  'caktivizimi e mbyll sinjalin e hapur');
\echo 'T42 PASS'

\echo 'T43 M20 Foto e dhomes pas pastrimit'
SELECT hf_test.si('inf1@t.hf');
SELECT (public.kerko_pastrimin('114') ->> 'id') AS kp_ev \gset
RESET ROLE;
-- Para "Merre": askush nuk ngarkon.
SELECT hf_test.si('pastr1@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.regjistro_evidencen(%L, %L)', :'kp_ev', 'pastrimi/' || :'kp_ev' || '/foto0001.jpg'), '42501');
SELECT public.merr_pastrimin(:'kp_ev');
SELECT public.fillo_pastrimin(:'kp_ev');
SELECT hf_test.pritet_gabim(format('SELECT public.regjistro_evidencen(%L, %L)', :'kp_ev', 'pastrimi/' || :'kp_ev' || '/../x.jpg'), 'P0001');
SELECT hf_test.pritet_gabim(format('SELECT public.regjistro_evidencen(%L, %L)', :'kp_ev', 'pastrimi/' || gen_random_uuid() || '/foto0001.jpg'), 'P0001');
SELECT hf_test.pritet_gabim(format('SELECT public.regjistro_evidencen(%L, %L)', :'kp_ev', 'pastrimi/' || :'kp_ev' || '/foto0001.png'), 'P0001');
SELECT public.regjistro_evidencen(:'kp_ev', 'pastrimi/' || :'kp_ev' || '/foto0001.jpg') AS ev1 \gset
SELECT hf_test.pohim(public.regjistro_evidencen(:'kp_ev', 'pastrimi/' || :'kp_ev' || '/foto0001.jpg') = :'ev1', 'regjistrimi i dyte i se njejtes foto nuk dyfishon');
SELECT public.regjistro_evidencen(:'kp_ev', 'pastrimi/' || :'kp_ev' || '/foto0002.jpg');
SELECT public.perfundo_pastrimin(:'kp_ev');
-- Pas "U krye" (brenda 2 oreve) lejohet ende, deri ne 3.
SELECT public.regjistro_evidencen(:'kp_ev', 'pastrimi/' || :'kp_ev' || '/foto0003.jpg');
SELECT hf_test.pritet_gabim(format('SELECT public.regjistro_evidencen(%L, %L)', :'kp_ev', 'pastrimi/' || :'kp_ev' || '/foto0004.jpg'), '42501');
SELECT hf_test.pritet_gabim($$SELECT * FROM public.evidencat_e_pastrimit$$, '42501');
RESET ROLE;
SELECT hf_test.si('pastr2@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.regjistro_evidencen(%L, %L)', :'kp_ev', 'pastrimi/' || :'kp_ev' || '/foto0005.jpg'), '42501');
RESET ROLE;
SELECT hf_test.si('inf2@t.hf');
SELECT hf_test.pohim((SELECT count(*) FROM public.evidencat_e_pastrimit_lista(:'kp_ev')) = 3, 'infermierja i sheh 3 fotot');
SELECT hf_test.pritet_gabim(format('SELECT public.regjistro_evidencen(%L, %L)', :'kp_ev', 'pastrimi/' || :'kp_ev' || '/foto0006.jpg'), '42501');
RESET ROLE;
SELECT hf_test.si('pac1@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT * FROM public.evidencat_e_pastrimit_lista(%L)', :'kp_ev'), '42501');
RESET ROLE;
-- Pastrimi i vjeter (me shume se 2 ore): nuk pranon foto.
SELECT hf_test.si('inf1@t.hf');
SELECT (public.kerko_pastrimin('114') ->> 'id') AS kp_ev2 \gset
RESET ROLE;
SELECT hf_test.si('pastr1@t.hf');
SELECT public.merr_pastrimin(:'kp_ev2');
SELECT public.perfundo_pastrimin(:'kp_ev2');
RESET ROLE;
UPDATE public.kerkesat_pastrimit SET perfunduar_me = now() - interval '3 hours' WHERE id = :'kp_ev2';
SELECT hf_test.si('pastr1@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.regjistro_evidencen(%L, %L)', :'kp_ev2', 'pastrimi/' || :'kp_ev2' || '/foto0001.jpg'), '42501');
RESET ROLE;
\echo 'T43 PASS'

\echo 'T44 M21: pasqyra e reparteve, terminet e pacientit, pajisjet reale'
-- 1. Pasqyra: vetem kryeinfermierja dhe administratori; vetem numra.
SELECT hf_test.si('inf1@t.hf');
SELECT hf_test.pritet_gabim($$SELECT * FROM public.pasqyra_e_reparteve()$$, '42501');
RESET ROLE;
SELECT hf_test.si('pastr1@t.hf');
SELECT hf_test.pritet_gabim($$SELECT * FROM public.pasqyra_e_reparteve()$$, '42501');
RESET ROLE;
SELECT hf_test.si('kryeinf@t.hf');
SELECT hf_test.pohim(
  (SELECT dhomat >= 1 AND dhomat = per_pastrim + ne_pastrim + per_inspektim + e_zene + e_gatshme
   FROM public.pasqyra_e_reparteve() WHERE reparti_id = :'rep_int'),
  'pasqyra e repartit: dhomat sipas statusit mblidhen sakte');
RESET ROLE;
SELECT hf_test.si('admin1@t.hf');
SELECT hf_test.pohim((SELECT count(*) FROM public.pasqyra_e_reparteve()) >= 1, 'administratori e sheh pasqyren');
RESET ROLE;

-- 2. Terminet e pacientit: vetem vizitat e kerkesave te veta, pa arsyen.
SELECT h.id AS h_pac1 FROM public.lidhjet_e_pacientit l JOIN public.hospitalizimet h ON h.id = l.hospitalizimi_id
WHERE l.perdoruesi_id = (SELECT id FROM auth.users WHERE email = 'pac3@t.hf') AND l.perfundoi_me IS NULL AND h.statusi = 'AKTIV' \gset
SELECT id AS sr_pac1 FROM public.service_requests WHERE hospitalizimi_id = :'h_pac1' ORDER BY krijuar_me LIMIT 1 \gset
SELECT id AS mjek2_id FROM auth.users WHERE email = 'mjek2@t.hf' \gset
SELECT id AS inf1_id_t44 FROM auth.users WHERE email = 'inf1@t.hf' \gset
SET ROLE service_role;
INSERT INTO public.appointments (mjeku_id, infermieri_id, fillon_me, mbaron_me, arsyeja, kerkesa_id, statusi)
VALUES (:'mjek2_id', :'inf1_id_t44',
        date_trunc('hour', now()) + interval '30 days 3 hours', date_trunc('hour', now()) + interval '30 days 3 hours 30 minutes',
        'T44 arsye e brendshme', :'sr_pac1', 'ACCEPTED')
RETURNING id AS ap_pac1 \gset
RESET ROLE;
SELECT hf_test.si('pac3@t.hf');
SELECT hf_test.pohim((SELECT statusi = 'ACCEPTED' AND fillon_me > now() FROM public.terminet_e_pacientit() WHERE id = :'ap_pac1'),
  'pacienti e sheh viziten e mjekut');
RESET ROLE;
SELECT hf_test.si('pac2@t.hf');
SELECT hf_test.pritet_gabim($$SELECT * FROM public.terminet_e_pacientit()$$, '42501');
RESET ROLE;
SELECT hf_test.si('inf1@t.hf');
SELECT hf_test.pritet_gabim($$SELECT * FROM public.terminet_e_pacientit()$$, '42501');
RESET ROLE;

-- 3. Pajisje reale: celesi shfaqet nje here, ruhet vetem hash-i; vetem serveri sinjalizon.
SELECT hf_test.si('pastr1@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.regjistro_pajisjen_reale(%L, %L)', :'d114', 'PESHQIRET'), '42501');
RESET ROLE;
SELECT hf_test.si('admin1@t.hf');
SELECT r ->> 'pajisja_id' AS pj_real, r ->> 'celesi' AS pj_celesi FROM public.regjistro_pajisjen_reale(:'d114', 'PESHQIRET') r \gset
SELECT hf_test.pritet_gabim(format('SELECT public.dergo_sinjal_demo(%L)', :'pj_real'), 'P0001');
SELECT hf_test.pritet_gabim(format('SELECT public.sinjal_nga_pajisja(%L, %L)', :'pj_real', :'pj_celesi'), '42501');
RESET ROLE;
-- Vetem per testin: service_role perdor ndihmesit e testeve.
GRANT USAGE ON SCHEMA hf_test TO service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA hf_test TO service_role;
SELECT hf_test.pohim((SELECT NOT demo AND celesi_hash IS NOT NULL AND celesi_hash <> :'pj_celesi' FROM public.pajisjet_iot WHERE id = :'pj_real'),
  'pajisja reale ruan vetem hash-in e celesit');
SET ROLE service_role;
SELECT hf_test.pritet_gabim(format('SELECT public.sinjal_nga_pajisja(%L, %L)', :'pj_real', 'celes-i-gabuar-celes-i-gabuar-0000'), '42501');
SELECT (public.sinjal_nga_pajisja(:'pj_real', :'pj_celesi') ->> 'id') AS sg_real \gset
SELECT hf_test.pohim((public.sinjal_nga_pajisja(:'pj_real', :'pj_celesi') ->> 'ishte')::boolean, 'sinjali i dyte real nuk dyfishohet');
RESET ROLE;
SELECT hf_test.si('pastr1@t.hf');
SELECT hf_test.pohim((SELECT NOT demo FROM public.sinjalet_iot_hapura() WHERE id = :'sg_real'), 'stafi e sheh sinjalin real (jo DEMO)');
SELECT hf_test.pohim((SELECT statusi <> 'NE_PASTRIM' FROM public.dhomat_me_status() WHERE id = :'d114'), 'sinjali real nuk e ndryshon vete statusin');
SELECT hf_test.pohim((public.trajto_sinjalin(:'sg_real', false, 'U mbushen sapo') ->> 'statusi') = 'INJORUAR', 'stafi e trajton sinjalin real');
RESET ROLE;
\echo 'T44 PASS'

-- ---------------------------------------------------------------
\echo 'T45 licenca (M22): mjeku dhe infermierja pa licence te vlefshme nuk kane qasje'
SELECT hf_test.perdorues('palic@t.hf', 'NURSE');
SELECT id AS palic FROM auth.users WHERE email = 'palic@t.hf' \gset
SELECT id AS pastr1_id FROM auth.users WHERE email = 'pastr1@t.hf' \gset
SELECT id AS mjek2_id FROM auth.users WHERE email = 'mjek2@t.hf' \gset
DELETE FROM public.licencat_profesionale WHERE user_id = :'palic';

-- 1. Pa licence: roli nuk vlen, RPC-te refuzojne, profilet nuk lexohen.
SELECT hf_test.si('palic@t.hf');
SELECT hf_test.pohim(public.roli_im() IS NULL, 'pa licence roli_im() kthen NULL');
SELECT hf_test.pohim((SELECT statusi = 'MUNGON' AND oda = 'ODA_E_INFERMIERISE' FROM public.licenca_ime()), 'licenca_ime() tregon MUNGON');
SELECT hf_test.pritet_gabim($$SELECT * FROM public.mjeket_e_disponueshem()$$, '42501');
SELECT hf_test.pohim((SELECT count(*) FROM public.staff_profiles) = 0, 'pa licence profilet e stafit nuk lexohen');
SELECT hf_test.pritet_gabim($$SELECT count(*) FROM public.licencat_profesionale$$, '42501');
SELECT hf_test.pritet_gabim(format('SELECT public.vendos_licencen(%L, %L, %L)', :'palic', 'OI-VETE-1', current_date + 30), '42501');
RESET ROLE;
SELECT hf_test.pohim(NOT public._m17_eshte_infermiere(:'palic'), 'infermierja pa licence nuk merr detyra');

-- 2. Vetem administratori e sheh listen dhe e vendos licencen.
SELECT hf_test.si('inf1@t.hf');
SELECT hf_test.pohim((SELECT statusi = 'E_VLEFSHME' FROM public.licenca_ime()), 'infermierja me licence: E_VLEFSHME');
SELECT hf_test.pritet_gabim($$SELECT * FROM public.licencat_e_stafit()$$, '42501');
SELECT hf_test.pritet_gabim(format('SELECT public.hiq_licencen(%L)', :'palic'), '42501');
RESET ROLE;
SELECT hf_test.si('pastr1@t.hf');
SELECT hf_test.pohim((SELECT statusi = 'NUK_KERKOHET' FROM public.licenca_ime()), 'pastruesi nuk ka nevoje per licence');
RESET ROLE;
SELECT hf_test.si('admin1@t.hf');
SELECT hf_test.pohim((SELECT statusi = 'MUNGON' FROM public.licencat_e_stafit() WHERE user_id = :'palic'), 'admini sheh MUNGON');
SELECT hf_test.pohim(NOT EXISTS (SELECT 1 FROM public.licencat_e_stafit() WHERE user_id = :'pastr1_id'), 'pastruesi nuk del ne listen e licencave');
SELECT hf_test.pritet_gabim(format('SELECT public.vendos_licencen(%L, %L, %L)', :'palic', 'X1', current_date + 30), '22023');
SELECT hf_test.pritet_gabim(format('SELECT public.vendos_licencen(%L, %L, %L)', :'palic', 'OI-2026-0042', current_date - 1), '22023');
SELECT hf_test.pritet_gabim(format('SELECT public.vendos_licencen(%L, %L, %L)', :'palic', 't-inf1@t.hf', current_date + 30), '23505');
SELECT hf_test.pritet_gabim(format('SELECT public.vendos_licencen(%L, %L, %L)', :'pastr1_id', 'OI-2026-0099', current_date + 30), '22023');
SELECT public.vendos_licencen(:'palic', ' oi-2026-0042 ', current_date + 10);
SELECT hf_test.pohim((SELECT statusi = 'SKADON' AND numri = 'OI-2026-0042' AND NOT demo FROM public.licencat_e_stafit() WHERE user_id = :'palic'),
  'licenca ruhet me numer te pastruar; skadon brenda 30 ditesh');
RESET ROLE;

-- 3. Me licence: roli vlen perseri.
SELECT hf_test.si('palic@t.hf');
SELECT hf_test.pohim(public.roli_im() = 'NURSE', 'me licence roli vlen');
SELECT hf_test.pohim((SELECT count(*) FROM public.mjeket_e_disponueshem()) >= 1, 'me licence infermierja sheh mjeket');
RESET ROLE;

-- 4. Licenca e skaduar mbyll qasjen.
UPDATE public.licencat_profesionale SET vlen_deri = current_date - 1 WHERE user_id = :'palic';
SELECT hf_test.si('palic@t.hf');
SELECT hf_test.pohim(public.roli_im() IS NULL, 'licenca e skaduar: roli nuk vlen');
SELECT hf_test.pohim((SELECT statusi = 'SKADUAR' FROM public.licenca_ime()), 'licenca_ime() tregon SKADUAR');
RESET ROLE;

-- 5. Mjeku pa licence nuk del te eskalimi.
UPDATE public.licencat_profesionale SET vlen_deri = current_date - 1 WHERE user_id = :'mjek2_id';
SELECT hf_test.si('inf1@t.hf');
SELECT hf_test.pohim(NOT EXISTS (SELECT 1 FROM public.mjeket_e_disponueshem() WHERE id = :'mjek2_id'), 'mjeku pa licence nuk del te eskalimi');
RESET ROLE;
UPDATE public.licencat_profesionale SET vlen_deri = current_date + 365 WHERE user_id = :'mjek2_id';

-- 6. Heqja nga administratori.
SELECT hf_test.si('admin1@t.hf');
SELECT public.hiq_licencen(:'palic');
RESET ROLE;
SELECT hf_test.pohim(NOT EXISTS (SELECT 1 FROM public.licencat_profesionale WHERE user_id = :'palic'), 'admini e heq licencen');
\echo 'T45 PASS'

-- ---------------------------------------------------------------
\echo 'T46 qendra e administrimit (M23): vetem ADMIN, pa te dhena klinike, auditim pa ndryshim'
SELECT hf_test.perdorues('roli@t.hf', 'NURSE');
SELECT id AS roli_id FROM auth.users WHERE email = 'roli@t.hf' \gset
SELECT id AS admin_id FROM auth.users WHERE email = 'admin1@t.hf' \gset
SELECT id AS pastr2_id FROM auth.users WHERE email = 'pastr2@t.hf' \gset
SELECT id AS inf2_id FROM auth.users WHERE email = 'inf2@t.hf' \gset
SELECT id AS t46_req FROM public.service_requests ORDER BY krijuar_me LIMIT 1 \gset

-- 1. Asnje rol tjeter nuk i therret funksionet e administratorit.
SELECT hf_test.si('inf1@t.hf');
SELECT hf_test.pritet_gabim($$SELECT public.admin_pasqyra()$$, '42501');
SELECT hf_test.pritet_gabim($$SELECT * FROM public.admin_ngarkesa()$$, '42501');
SELECT hf_test.pritet_gabim($$SELECT * FROM public.admin_operacionet()$$, '42501');
SELECT hf_test.pritet_gabim($$SELECT public.admin_raportet()$$, '42501');
SELECT hf_test.pritet_gabim($$SELECT * FROM public.admin_auditimi()$$, '42501');
SELECT hf_test.pritet_gabim($$SELECT * FROM public.admin_struktura()$$, '42501');
SELECT hf_test.pritet_gabim(format('SELECT * FROM public.admin_historia_e_kerkeses(%L)', :'t46_req'), '42501');
SELECT hf_test.pritet_gabim(format('SELECT public.ndrysho_rolin(%L, %L)', :'roli_id', 'DOCTOR'), '42501');
SELECT hf_test.pritet_gabim(format('SELECT public.caktivizo_llogarine(%L, %L)', :'roli_id', 'Test arsye'), '42501');
SELECT hf_test.pritet_gabim($$SELECT count(*) FROM public.auditimi_admin$$, '42501');
SELECT hf_test.pritet_gabim($$SELECT count(*) FROM public.llogarite_e_caktivizuara$$, '42501');
RESET ROLE;
SELECT hf_test.si('mjek1@t.hf');
SELECT hf_test.pritet_gabim($$SELECT public.admin_pasqyra()$$, '42501');
RESET ROLE;
SELECT hf_test.si('pastr1@t.hf');
SELECT hf_test.pritet_gabim($$SELECT * FROM public.admin_operacionet()$$, '42501');
RESET ROLE;

-- 2. Administratori: numra reale nga databaza, pa pershkrime dhe pa pacient.
SELECT count(*) AS n_inf FROM public.user_roles WHERE role::text = 'NURSE' \gset
SELECT count(*) AS n_pending FROM public.service_requests WHERE statusi = 'PENDING' \gset
SELECT count(*) AS n_reparte FROM public.lokacionet WHERE lloji = 'REPARTI' \gset
SELECT hf_test.si('admin1@t.hf');
SELECT hf_test.pohim(
  (public.admin_pasqyra() #>> '{stafi,infermieret}')::int = :n_inf,
  'numri i infermiereve vjen nga user_roles');
SELECT hf_test.pohim(
  (public.admin_pasqyra() #>> '{kerkesat,pa_caktuar}')::int = :n_pending,
  'kerkesat pa caktuar vijne nga service_requests');
SELECT hf_test.pohim(
  (public.admin_pasqyra() #>> '{dhomat,gjithsej}')::int = (SELECT count(*) FROM public.dhomat_me_status()),
  'dhomat vijne nga dhomat_me_status');
SELECT hf_test.pohim((public.admin_pasqyra(NULL, now() + interval '1 day') #>> '{kerkesat,te_reja}')::int = 0,
  'periudha ne te ardhmen nuk ka kerkesa te reja');
SELECT hf_test.pohim(NOT (public.admin_raportet()::text ~* 'pershkrim|pacienti_etiketa'), 'raporti nuk ka fusha klinike');
SELECT hf_test.pohim((SELECT count(*) FROM public.admin_ngarkesa() WHERE roli = 'ADMIN' OR roli = 'PATIENT') = 0,
  'ngarkesa perfshin vetem stafin');
SELECT hf_test.pohim(EXISTS (SELECT 1 FROM public.admin_ngarkesa() WHERE user_id = :'inf2_id' AND licenca = 'E_VLEFSHME'),
  'ngarkesa tregon licencen');
SELECT hf_test.pohim((SELECT count(*) FROM public.admin_operacionet()) >= 1, 'operacionet lexohen');
SELECT hf_test.pohim((SELECT count(*) FROM public.admin_historia_e_kerkeses(:'t46_req')) >= 1, 'historia e kerkeses lexohet');
SELECT hf_test.pohim((SELECT count(*) FROM public.admin_struktura() WHERE lloji = 'REPARTI') = :n_reparte, 'struktura lexohet');

-- 3. Roli: jo vetes, jo ADMIN/PATIENT, vetem midis roleve te stafit.
SELECT hf_test.pritet_gabim(format('SELECT public.ndrysho_rolin(%L, %L)', :'admin_id', 'DOCTOR'), '42501');
SELECT hf_test.pritet_gabim(format('SELECT public.ndrysho_rolin(%L, %L)', :'roli_id', 'ADMIN'), '42501');
SELECT hf_test.pritet_gabim(format('SELECT public.ndrysho_rolin(%L, %L)', :'roli_id', 'PATIENT'), '42501');
SELECT hf_test.pritet_gabim(format('SELECT public.ndrysho_rolin(id, %L) FROM auth.users WHERE email = %L', 'NURSE', 'iri@t.hf'), '42501');
SELECT public.ndrysho_rolin(:'roli_id', 'HEAD_NURSE');
RESET ROLE;
SELECT hf_test.pohim((SELECT role::text FROM public.user_roles WHERE user_id = :'roli_id') = 'HEAD_NURSE', 'roli u ndryshua');

-- 4. Caktivizimi mbyll qasjen ne server; aktivizimi e kthen.
SELECT hf_test.si('admin1@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.caktivizo_llogarine(%L, %L)', :'admin_id', 'Vetja'), '42501');
SELECT hf_test.pritet_gabim(format('SELECT public.caktivizo_llogarine(%L, %L)', :'roli_id', 'x'), '22023');
SELECT public.caktivizo_llogarine(:'pastr2_id', 'Largohet nga spitali');
SELECT hf_test.pohim(EXISTS (SELECT 1 FROM public.admin_ngarkesa() WHERE user_id = :'pastr2_id' AND NOT aktive),
  'admini e sheh llogarine si te caktivizuar');
RESET ROLE;
SELECT hf_test.si('pastr2@t.hf');
SELECT hf_test.pohim(public.roli_im() IS NULL, 'llogaria e caktivizuar: roli nuk vlen');
SELECT hf_test.pohim((SELECT NOT aktive FROM public.llogaria_ime()), 'llogaria_ime() tregon caktivizimin');
SELECT hf_test.pritet_gabim($$SELECT * FROM public.dhomat_me_status()$$, '42501');
RESET ROLE;
SELECT hf_test.si('admin1@t.hf');
SELECT public.aktivizo_llogarine(:'pastr2_id');
RESET ROLE;
SELECT hf_test.si('pastr2@t.hf');
SELECT hf_test.pohim(public.roli_im() = 'CLEANER', 'pas aktivizimit roli vlen perseri');
RESET ROLE;

-- 5. Auditimi: veprimet regjistrohen; askush nuk i ndryshon ose fshin.
SELECT hf_test.pohim(EXISTS (SELECT 1 FROM public.auditimi_admin WHERE veprimi = 'ROLI_NDRYSHUAR' AND objekti_id = :'roli_id' AND aktori_id = :'admin_id'),
  'ndryshimi i rolit u auditua me aktorin');
SELECT hf_test.pohim(EXISTS (SELECT 1 FROM public.auditimi_admin WHERE veprimi = 'LLOGARIA_CAKTIVIZUAR' AND objekti_id = :'pastr2_id'),
  'caktivizimi u auditua');
SELECT hf_test.pohim(EXISTS (SELECT 1 FROM public.auditimi_admin WHERE veprimi = 'LLOGARIA_AKTIVIZUAR' AND objekti_id = :'pastr2_id'),
  'aktivizimi u auditua');
SELECT hf_test.pohim(EXISTS (SELECT 1 FROM public.auditimi_admin WHERE veprimi = 'LICENCA_HEQUR'), 'heqja e licences (T45) u auditua');
SELECT hf_test.si('admin1@t.hf');
SELECT hf_test.pohim((SELECT count(*) FROM public.admin_auditimi()) >= 4, 'admini e lexon auditimin');
SELECT hf_test.pritet_gabim($$DELETE FROM public.auditimi_admin$$, '42501');
SELECT hf_test.pritet_gabim($$UPDATE public.auditimi_admin SET veprimi = 'X'$$, '42501');
RESET ROLE;
SELECT hf_test.pritet_gabim($$DELETE FROM public.auditimi_admin$$, '42501');
SELECT hf_test.pritet_gabim($$UPDATE public.auditimi_admin SET veprimi = 'X'$$, '42501');
SELECT hf_test.pritet_gabim($$TRUNCATE public.auditimi_admin$$, '42501');
\echo 'T46 PASS'

-- ---------------------------------------------------------------
\echo 'T47 SMART-02 (M24): kreu i mjekut, radha e unifikuar e infermieres, disponueshmeria'
SELECT hf_test.perdorues('mjek24@t.hf', 'DOCTOR');
SELECT hf_test.perdorues('inf24@t.hf', 'NURSE');
SELECT hf_test.perdorues('inf25@t.hf', 'NURSE');
SELECT id AS m24 FROM auth.users WHERE email = 'mjek24@t.hf' \gset
SELECT id AS i24 FROM auth.users WHERE email = 'inf24@t.hf' \gset
SELECT id AS i25 FROM auth.users WHERE email = 'inf25@t.hf' \gset

-- 1. Disponueshmeria: dy statuset e reja; statusi i panjohur refuzohet.
SELECT hf_test.si('mjek24@t.hf');
SELECT hf_test.pohim((public.vendos_disponueshmerine('NE_VIZITE')).statusi = 'NE_VIZITE', 'mjeku vendos "Ne vizite"');
SELECT hf_test.pohim((public.vendos_disponueshmerine('NE_KONSULTIM')).statusi = 'NE_KONSULTIM', 'mjeku vendos "Ne konsultim"');
SELECT hf_test.pritet_gabim($$SELECT public.vendos_disponueshmerine('NE_SALLE')$$, 'P0001');
SELECT hf_test.pohim(
  (public.mjeku_kreu() #>> '{eskalimet,te_reja}')::int = 0
  AND (public.mjeku_kreu() ->> 'pacientet')::int = 0
  AND (public.mjeku_kreu() ->> 'raportet_draft')::int = 0
  AND public.mjeku_kreu() #>> '{profili,disponueshmeria}' = 'NE_KONSULTIM',
  'kreu i mjekut te ri: zero dhe statusi i vet');
SELECT hf_test.pritet_gabim($$SELECT public.mjeku_kreu(now(), now() - interval '1 hour')$$, '22023');
SELECT hf_test.pritet_gabim($$SELECT public.mjeku_kreu(now(), now() + interval '10 days')$$, '22023');
SELECT hf_test.pritet_gabim($$SELECT * FROM public.radha_ime()$$, '42501');
RESET ROLE;
SELECT hf_test.si('pac1@t.hf');
SELECT hf_test.pritet_gabim($$SELECT public.mjeku_kreu()$$, '42501');
SELECT hf_test.pritet_gabim($$SELECT * FROM public.radha_ime()$$, '42501');
RESET ROLE;
SELECT hf_test.si('pastr1@t.hf');
SELECT hf_test.pritet_gabim($$SELECT * FROM public.radha_ime()$$, '42501');
RESET ROLE;
SELECT hf_test.si('admin1@t.hf');
SELECT hf_test.pritet_gabim($$SELECT public.mjeku_kreu()$$, '42501');
SELECT hf_test.pritet_gabim($$SELECT * FROM public.radha_ime()$$, '42501');
RESET ROLE;

-- 2. Infermierja pranon pacientin, cakton mjekun, krijon dhe eskalon nje kerkese.
SELECT hf_test.si('inf24@t.hf');
SELECT hf_test.pritet_gabim($$SELECT public.mjeku_kreu()$$, '42501');
SELECT id AS h24 FROM public.prano_pacientin('PAC-024', '424', 'A') \gset
SELECT public.cakto_mjekun(:'h24', :'m24');
SELECT id AS k_rut FROM public.krijo_kerkese('asistence', '424', 'T47 rutine', 'normal') \gset
SELECT id AS k_lart FROM public.krijo_kerkese('pajisje', '424', 'T47 prioritet i larte', 'larte') \gset
SELECT id AS k_esk FROM public.krijo_kerkese('koordinim_mjekesor', '424', 'T47 per mjekun', 'larte') \gset
SELECT public.prano_kerkesen(:'k_esk');
SELECT public.fillo_kerkesen(:'k_esk');
SELECT id AS e24 FROM public.eskalo_te_mjeku(:'k_esk', :'m24', 'T47 rishikim') \gset
RESET ROLE;

-- 3. Mjeku: eskalimi urgjent, pacienti i ekipit, detyra dhe raporti draft dalin ne kreu.
SELECT hf_test.si('mjek24@t.hf');
SELECT id AS d_lart FROM public.krijo_detyren(:'h24', 'T47 detyre e mjekut', 'larte', now() + interval '1 hour', 'DETYRE', NULL) \gset
SELECT id AS d_tjeter FROM public.krijo_detyren(:'h24', 'T47 detyre per inf25', 'normal', now() + interval '2 hours', 'DETYRE', :'i25') \gset
SELECT id AS d_rut FROM public.krijo_detyren(:'h24', 'T47 detyre rutine', 'normal', now() + interval '3 hours', 'DETYRE', NULL) \gset
SELECT public.ruaj_raportin(:'h24', NULL, 'Anamneza sintetike T47', '', '', '');
SELECT id AS kk24 FROM public.krijo_kontrollin_e_perseritur(:'h24', 'T47 kontroll i planifikuar', 4) \gset
SELECT hf_test.pohim(
  (public.mjeku_kreu() #>> '{eskalimet,te_reja}')::int = 1
  AND (public.mjeku_kreu() #>> '{eskalimet,urgjente}')::int = 1
  AND (public.mjeku_kreu() #>> '{detyrat,pa_pranuar}')::int = 3
  AND (public.mjeku_kreu() ->> 'raportet_draft')::int = 1
  AND (public.mjeku_kreu() ->> 'pacientet')::int = 1,
  'kreu i mjekut: 1 eskalim urgjent, 3 detyra pa pranuar, 1 raport draft, 1 pacient');
RESET ROLE;
-- Kontrolli i planifikuar nuk numerohet te "detyrat"; kur kalon afatin, numerohet me vete.
UPDATE public.detyrat_e_kujdesit SET afati = now() - interval '1 minute' WHERE kontrolli_id = :'kk24';
SELECT hf_test.si('mjek24@t.hf');
SELECT hf_test.pohim(
  (public.mjeku_kreu() #>> '{detyrat,pa_pranuar}')::int = 3 AND (public.mjeku_kreu() ->> 'kontrollet_me_vonese')::int = 1,
  'kontrolli me vonese numerohet vecmas, jo te detyrat');
SELECT public.mjeku_pranon_eskalimin(:'e24');
SELECT hf_test.pohim(
  (public.mjeku_kreu() #>> '{eskalimet,te_reja}')::int = 0 AND (public.mjeku_kreu() #>> '{eskalimet,ne_rishikim}')::int = 1,
  'pas pranimit eskalimi kalon "ne rishikim"');
RESET ROLE;
-- Mjeku tjeter nuk sheh asgje nga ky pacient (pritja llogaritet si superuser, para impersonimit).
SELECT count(*) AS m2_pa FROM public.detyrat_e_kujdesit d
JOIN public.hospitalizimet h ON h.id = d.hospitalizimi_id AND h.statusi = 'AKTIV'
WHERE d.krijuar_nga = :'mjek2_id' AND d.statusi = 'KRIJUAR' \gset
SELECT hf_test.si('mjek2@t.hf');
SELECT hf_test.pohim(
  NOT EXISTS (SELECT 1 FROM public.task_escalations WHERE id = :'e24')
  AND (public.mjeku_kreu() #>> '{detyrat,pa_pranuar}')::int = :m2_pa,
  'mjeku tjeter: eskalimi dhe detyrat e mjek24 nuk numerohen');
RESET ROLE;

-- 4. Radha e infermieres: kategorite deterministike.
SELECT hf_test.si('inf24@t.hf');
SELECT hf_test.pohim((SELECT kategoria FROM public.radha_ime() WHERE id = :'k_rut') = 'RUTINE', 'kerkesa normale -> RUTINE');
SELECT hf_test.pohim((SELECT kategoria FROM public.radha_ime() WHERE id = :'k_lart') = 'PRIORITET_I_LARTE', 'kerkesa e larte -> PRIORITET_I_LARTE');
SELECT hf_test.pohim((SELECT kategoria FROM public.radha_ime() WHERE id = :'k_esk') = 'TE_MJEKU', 'e eskaluara -> TE_MJEKU');
SELECT hf_test.pohim((SELECT kategoria = 'PRIORITET_I_LARTE' AND nga_mjeku AND lloji = 'DETYRE' FROM public.radha_ime() WHERE id = :'d_lart'),
  'detyra e larte nga mjeku -> PRIORITET_I_LARTE, nga_mjeku');
SELECT hf_test.pohim(NOT EXISTS (SELECT 1 FROM public.radha_ime() WHERE id = :'d_tjeter'), 'detyra e caktuar te kolegia nuk del');
SELECT hf_test.pohim((SELECT etiketa = 'PAC-024' AND dhoma = '424' FROM public.radha_ime() WHERE id = :'d_rut'), 'detyra mbart kodin e pacientit dhe dhomen');
SELECT public.prano_detyren(:'d_rut');
SELECT hf_test.pohim((SELECT kategoria FROM public.radha_ime() WHERE id = :'d_rut') = 'NE_PROGRES', 'detyra e pranuar -> NE_PROGRES');
SELECT hf_test.pohim(
  (SELECT bool_and(a.renditja <= b.renditja)
   FROM (SELECT renditja, row_number() OVER () AS n FROM public.radha_ime()) a
   JOIN (SELECT renditja, row_number() OVER () AS n FROM public.radha_ime()) b ON b.n = a.n + 1),
  'radha vjen e renditur sipas kategorise');
RESET ROLE;
-- Afati i kaluar e ngre detyren rutine dhe e shenon me vonese.
UPDATE public.detyrat_e_kujdesit SET afati = now() - interval '5 minutes' WHERE id = :'d_lart';
UPDATE public.detyrat_e_kujdesit SET prioriteti = 'normal' WHERE id = :'d_lart';
SELECT hf_test.si('inf24@t.hf');
SELECT hf_test.pohim((SELECT kategoria = 'PRIORITET_I_LARTE' AND me_vonese FROM public.radha_ime() WHERE id = :'d_lart'),
  'detyra normale me afat te kaluar -> PRIORITET_I_LARTE, me vonese');
RESET ROLE;

-- 5. Mjeku pergjigjet -> PRET_KONFIRMIM; pas konfirmimit -> NE_PROGRES; pas mbylljes -> PERFUNDUAR.
SELECT hf_test.si('mjek24@t.hf');
SELECT hf_test.pohim((public.mjeku_kreu() #>> '{detyrat,me_vonese}')::int = 1, 'kreu i mjekut numeron detyren me vonese');
SELECT id AS p24 FROM public.mjeku_pergjigjet(:'e24', 'vazhdim_infermieror', 'T47 vazhdo') \gset
RESET ROLE;
SELECT hf_test.si('inf24@t.hf');
SELECT hf_test.pohim((SELECT kategoria FROM public.radha_ime() WHERE id = :'k_esk') = 'PRET_KONFIRMIM', 'pergjigjja e mjekut -> PRET_KONFIRMIM');
SELECT public.infermieri_konfirmon(:'p24');
SELECT hf_test.pohim((SELECT kategoria FROM public.radha_ime() WHERE id = :'k_esk') = 'NE_PROGRES', 'pas konfirmimit -> NE_PROGRES');
SELECT public.mbyll_detyren(:'d_rut', true, NULL);
SELECT hf_test.pohim((SELECT kategoria FROM public.radha_ime() WHERE id = :'d_rut') = 'PERFUNDUAR', 'detyra e kryer -> PERFUNDUAR');
RESET ROLE;
-- Kolegia nuk e sheh kerkesen qe e mori inf24, as detyren e kryer prej saj; e sheh kerkesen e lire.
SELECT hf_test.si('inf25@t.hf');
SELECT hf_test.pohim(NOT EXISTS (SELECT 1 FROM public.radha_ime() WHERE id IN (:'k_esk', :'d_rut')), 'kolegia nuk sheh punen e marre nga inf24');
SELECT hf_test.pohim(EXISTS (SELECT 1 FROM public.radha_ime() WHERE id = :'k_rut'), 'kolegia sheh kerkesen e lire');
SELECT hf_test.pohim(EXISTS (SELECT 1 FROM public.radha_ime() WHERE id = :'d_tjeter'), 'kolegia sheh detyren e caktuar asaj');
RESET ROLE;
-- Pranimi i njekohshem mbetet atomik: e dyta deshton.
SELECT hf_test.si('inf25@t.hf');
SELECT public.prano_kerkesen(:'k_rut');
RESET ROLE;
SELECT hf_test.si('inf24@t.hf');
SELECT hf_test.pritet_gabim(format('SELECT public.prano_kerkesen(%L)', :'k_rut'), 'P0001');
SELECT hf_test.pohim(NOT EXISTS (SELECT 1 FROM public.radha_ime() WHERE id = :'k_rut'), 'pas pranimit nga kolegia kerkesa del nga radha ime');
RESET ROLE;
\echo 'T47 PASS'

\echo 'TE GJITHA TESTET KALUAN'
