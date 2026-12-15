-- HospitalFlow One - J6
-- Supabase Authentication + Row Level Security
-- Tabela: public.kerkesat_pastrimit
-- Kujdes: per instalim te ri, te dhenat ekzistuese
-- duhet te kene pronari_id para SET NOT NULL.

BEGIN;

ALTER TABLE public.kerkesat_pastrimit
ADD COLUMN IF NOT EXISTS pronari_id uuid;

ALTER TABLE public.kerkesat_pastrimit
ALTER COLUMN pronari_id SET DEFAULT auth.uid();

ALTER TABLE public.kerkesat_pastrimit
ALTER COLUMN pronari_id SET NOT NULL;

ALTER TABLE public.kerkesat_pastrimit
ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS j6_leximi
ON public.kerkesat_pastrimit;

DROP POLICY IF EXISTS j6_krijimi
ON public.kerkesat_pastrimit;

DROP POLICY IF EXISTS j6_ndryshimi
ON public.kerkesat_pastrimit;

CREATE POLICY j6_leximi
ON public.kerkesat_pastrimit
FOR SELECT TO authenticated
USING (pronari_id = (SELECT auth.uid()));

CREATE POLICY j6_krijimi
ON public.kerkesat_pastrimit
FOR INSERT TO authenticated
WITH CHECK (pronari_id = (SELECT auth.uid()));

CREATE POLICY j6_ndryshimi
ON public.kerkesat_pastrimit
FOR UPDATE TO authenticated
USING (pronari_id = (SELECT auth.uid()))
WITH CHECK (pronari_id = (SELECT auth.uid()));

REVOKE ALL ON TABLE public.kerkesat_pastrimit
FROM PUBLIC, anon;

REVOKE ALL ON TABLE public.kerkesat_pastrimit
FROM authenticated;

GRANT SELECT, INSERT, UPDATE
ON TABLE public.kerkesat_pastrimit
TO authenticated;

COMMIT;
