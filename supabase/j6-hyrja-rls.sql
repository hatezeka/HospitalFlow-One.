-- HospitalFlow One - J6
-- RLS per kerkesat_pastrimit

ALTER TABLE public.kerkesat_pastrimit
ADD COLUMN IF NOT EXISTS pronari_id uuid;

ALTER TABLE public.kerkesat_pastrimit
ALTER COLUMN pronari_id SET DEFAULT auth.uid();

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
