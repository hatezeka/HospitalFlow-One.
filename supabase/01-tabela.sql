-- HospitalFlow One
-- Struktura e tabeles kerkesat_pastrimit
-- Bazuar ne kolonat e verifikuara ne Supabase.
-- Dokumentim: mos ekzekuto mbi tabelen ekzistuese.
-- PRIMARY KEY, CHECK constraints dhe RLS nuk jane verifikuar.

CREATE TABLE public.kerkesat_pastrimit (
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    dhoma text NOT NULL,
    pershkrimi text NOT NULL,
    prioriteti text NOT NULL DEFAULT 'normal',
    statusi text NOT NULL DEFAULT 'ne_pritje',
    created_at timestamptz NOT NULL DEFAULT now()
);
