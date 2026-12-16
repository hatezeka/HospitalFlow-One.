-- HospitalFlow One — planimetri DEMO e kateve (M18 / N4)
--
-- KUJDES: kjo NUK eshte planimetria e nje spitali real. Dhomat e cdo kati vendosen
-- ne dy rreshta pergjate nje korridori te drejte, sipas repartit dhe kodit, vetem qe
-- skema e katit dhe ngjyrat e statusit te dhomave te mund te demonstrohen.
-- Cdo pozicion ka `demo = true`. Kur administratori vendos pozicionin real
-- (vendos_pozicionin), `demo` behet false dhe ky seed nuk e prek me.
-- Punon per cdo strukture (edhe pa seed-in M13). Idempotent.

BEGIN;

WITH dhomat AS (
  SELECT d.id, k.id AS kati,
         row_number() OVER (PARTITION BY k.id ORDER BY r.kodi, d.kodi) - 1 AS i,
         count(*) OVER (PARTITION BY k.id) AS n
  FROM public.lokacionet d
  JOIN public.lokacionet r ON r.id = d.prind_id AND r.lloji = 'REPARTI'
  JOIN public.lokacionet k ON k.id = r.prind_id AND k.lloji = 'KATI'
  WHERE d.lloji = 'DHOMA' AND d.aktiv
),
rreshtat AS (
  SELECT id, i, ceil(n / 2.0)::int AS kolona, (i >= ceil(n / 2.0)) AS poshte FROM dhomat
),
pozicioni AS (
  SELECT id,
         -- 2% buze, 1% hapesire mes dhomave
         (96.0 - (kolona - 1)) / kolona AS w,
         CASE WHEN poshte THEN i - kolona ELSE i END AS kol,
         poshte
  FROM rreshtat
)
INSERT INTO public.planimetria (lokacioni_id, x, y, gjeresia, lartesia, demo)
SELECT id, round(2 + kol * (w + 1), 2), CASE WHEN poshte THEN 60 ELSE 6 END, round(w, 2), 34, true
FROM pozicioni
ON CONFLICT (lokacioni_id) DO UPDATE
  SET x = EXCLUDED.x, y = EXCLUDED.y, gjeresia = EXCLUDED.gjeresia, lartesia = EXCLUDED.lartesia, perditesuar_me = now()
  WHERE public.planimetria.demo;

COMMIT;
