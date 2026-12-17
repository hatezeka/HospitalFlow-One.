-- HospitalFlow One — M1–M3
-- Tabela kerkesat_pastrimit (kerkesat per pastrim te dhomave).
--
-- Kolonat jane ato te verifikuara ne projektin Supabase te ekipit.
-- IF NOT EXISTS: ne projektin ekzistues ky skedar nuk ndryshon asgje; ne nje
-- projekt te ri (staging, testet lokale) krijon tabelen me celes primar.
-- Kufizimet CHECK per statusin dhe prioritetin shtohen ne migrimin m7.

CREATE TABLE IF NOT EXISTS public.kerkesat_pastrimit (
    id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    dhoma text NOT NULL,
    pershkrimi text NOT NULL,
    prioriteti text NOT NULL DEFAULT 'normal',
    statusi text NOT NULL DEFAULT 'ne_pritje',
    created_at timestamptz NOT NULL DEFAULT now()
);
