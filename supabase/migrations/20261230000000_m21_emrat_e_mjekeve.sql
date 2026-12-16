-- M21 (rregullim): lista e mjekeve per eskalim shfaq emrin nga profili.
--
-- Ne M5 funksioni ktheu pjesen e email-it para "@" (p.sh. "mjek1"), sepse
-- profilet e stafit erdhen me vone (M6). Tani, si emrat_e_stafit(), kthen
-- "Dr. Emri Mbiemri" kur ka profil dhe email-in vetem si rezerve.
-- Nenshkrimi dhe te drejtat mbeten te njejta (CREATE OR REPLACE i ruan).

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
  WHERE r.role::text = 'DOCTOR'
  ORDER BY 2;
END;
$$;
