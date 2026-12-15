-- HospitalFlow One — M9: Rifreskimi live (Supabase Realtime)
--
-- Shton ne publikimin `supabase_realtime` tabelat qe ndryshojne ne cdo hap
-- te rrjedhes, qe panelet te rifreskohen vete:
--   * service_requests  — cdo ndryshim statusi (pranim, fillim, pergjigje,
--                          konfirmim, perfundim, anulim);
--   * task_escalations  — mjeku pranon rishikimin / pergjigjet;
--   * appointments      — termin i ri, pranim, refuzim, anulim.
--
-- Siguria: Realtime (postgres_changes) i dergon klientit vetem rreshtat qe
-- politikat RLS i lejojne t'i lexoje (SELECT). Nuk hapet asnje e drejte e re;
-- `anon` nuk ka SELECT ne keto tabela (M7). Tabelat e historikut dhe te
-- pergjigjeve nuk shtohen: ekrani i lexon ato kur ndryshon kerkesa.
--
-- Ne nje Postgres pa Supabase (p.sh. testet lokale pa publikim) nuk ben asgje.

DO $$
DECLARE
  v_tabela text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    RAISE NOTICE 'Publikimi supabase_realtime mungon; M9 nuk ndryshon asgje.';
    RETURN;
  END IF;

  FOREACH v_tabela IN ARRAY ARRAY['service_requests', 'task_escalations', 'appointments'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = v_tabela
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_tabela);
    END IF;
  END LOOP;
END;
$$;
