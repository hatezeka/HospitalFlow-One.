# HospitalFlow One — Databaza (Supabase)

Supabase (Postgres + RLS + funksione RPC) është backend-i i vetëm i aplikacionit. Aplikacioni ka vetëm leje `SELECT` nën RLS; çdo ndryshim statusi klinik kalon nëpër RPC.

## Struktura

| Dosja | Përmbajtja |
|---|---|
| `migrations/` | Zinxhiri i plotë i skemës, sipas rendit. Krijon databazën nga zero dhe mund të riekzekutohet. |
| `seed/` | Llogaritë demo dhe profilet sintetike (`@test.hf`). Nuk bëjnë asgjë nëse llogaritë nuk ekzistojnë. |
| `tests/` | Testet e databazës (RLS, RPC, kufizimet, konkurrenca) dhe runner-i. |
| `m5-00-UDHEZIME.md` | Udhëzimet origjinale të M5 për projektin e ekipit. |

## Migrimet

| Skedari | Përmbajtja | Në projektin live (`fwyhswsastpisixfxvbi`) |
|---|---|---|
| `20261104000000_baza_rolet.sql` | `app_role`, `user_roles`, trigger-i `assign_default_role` | Ekzistonte para repo-s. Skedari krijon vetëm atë që mungon, prandaj atje nuk ndryshon asgjë. |
| `20261104000100_kerkesat_pastrimit.sql` | Tabela e pastrimit (M1–M3), ish `01-tabela.sql` | Ekziston. `IF NOT EXISTS`, pa ndryshim. |
| `20261111000000_j6_hyrja_rls.sql` | `pronari_id` dhe RLS e pastrimit (J6) | Aplikuar (J6) |
| `20261125000000_m5_motori_kerkesave.sql` | Motori mjek ↔ infermier (M5) | Aplikuar më 26.11.2026 |
| `20261214000000_m6_orari_terminet.sql` | Profilet, orari dhe terminet (M6) | Aplikuar sipas Issue #3. **Duhet verifikuar.** |
| `20261215000000_m7_siguria_pilotit.sql` | Siguria për pilotin (shih më poshtë) | **Jo.** Kërkon aprovim të veçantë. |
| `20261216000000_m8_anulimi.sql` | Anulimi i kërkesave dhe i termineve (shih më poshtë) | **Jo.** Kërkon aprovim të veçantë; aplikohet pas M7. |
| `20261217000000_m9_realtime.sql` | Rifreskimi live (shih më poshtë) | **Jo.** Kërkon aprovim të veçantë. |

### M7: çfarë mbyll
- **`krijo_kerkese` nuk pranon më `PATIENT`.** Çdo llogari e re merr `PATIENT`, prandaj pa këtë ndryshim kushdo që regjistrohet mund të krijojë kërkesa. Parametri `p_pacienti` injorohet.
- **`service_requests.pacienti_etiketa`:** kërkesat e reja nuk mund të kenë të dhëna pacienti.
- **`kerkesat_pastrimit`:**
  - Statusi pranon vetëm `ne_pritje`, `ne_proces` dhe `perfunduar`; prioriteti vetëm `ulet`, `normal` dhe `larte`.
  - Gjatësitë e fushave janë të kufizuara.
  - Klienti ndryshon vetëm `dhoma`, `pershkrimi`, `prioriteti` dhe `statusi`, jo `created_at` ose `pronari_id`.
- **`kerko_termin`:** kërkesa e lidhur duhet t'i përkasë infermieres.
- **`user_roles`:** shkrimi nga klienti mohohet në mënyrë eksplicite.
- **`staff_profiles`, `doctor_schedules` dhe `appointments`:** u hiqen të drejtat default që Supabase u jep `anon` dhe `authenticated`. Mbetet vetëm `SELECT` për `authenticated`.

Kufizimet e reja janë `NOT VALID`: zbatohen për çdo rresht të ri ose të ndryshuar, pa dështuar për shkak të rreshtave të vjetër. Pasi të jetë aplikuar M7, rreshtat e vjetër kontrollohen me këto pyetje, vetëm për lexim:

```sql
SELECT count(*) FROM public.service_requests WHERE pacienti_etiketa IS NOT NULL;
SELECT statusi, prioriteti, count(*) FROM public.kerkesat_pastrimit GROUP BY 1, 2;
```

Validimi i kufizimeve (`ALTER TABLE ... VALIDATE CONSTRAINT ...`) dhe çdo pastrim i rreshtave të vjetër bëhen vetëm me aprovim.

### M8: anulimi
Statusi `CANCELLED` ekzistonte në skemë, por asnjë funksion nuk e përdorte. M8 nuk fshin asnjë rresht.

- **`anulo_kerkesen(p_kerkesa, p_arsyeja)`:** arsyeja është e detyrueshme (3–300 shkronja) dhe ruhet në historik si „Anuluar: …“.
  - Krijuesi anulon kërkesën vetëm kur është `PENDING`.
  - Infermieri përgjegjës e anulon në `ACCEPTED`, `IN_PROGRESS` ose `FOLLOW_UP`.
  - `HEAD_NURSE` e anulon në çdo status aktiv.
  - Nuk anulohet kërkesa `COMPLETED` ose ajo me eskalim të hapur te mjeku.
  - Thirrja e përsëritur nuk ndryshon asgjë.
- **`anulo_terminin(p_termin)`:**
  - Infermierja e anulon terminin e vet në `REQUESTED` ose `ACCEPTED`.
  - Mjeku anulon vetëm terminin `ACCEPTED`; atë në pritje e refuzon.
  - Termini që ka kaluar nuk anulohet.
  - Ruhet kush e anuloi (`appointments.anuluar_nga`), dhe ora lirohet menjëherë.
- Aplikacioni e shfaq butonin vetëm kur rregullat e lejojnë (`mobile/src/features/kujdesi/anulimi.ts`), por vendimin e merr gjithmonë serveri.

### M9: rifreskimi live
- Shton `service_requests`, `task_escalations` dhe `appointments` në publikimin `supabase_realtime`. Nuk jep asnjë të drejtë të re.
- Realtime i dërgon klientit vetëm rreshtat që RLS e lejon t'i lexojë. `anon` nuk ka `SELECT` në këto tabela (M7).
- Pa publikimin (p.sh. në një Postgres pa Supabase), migrimi nuk bën asgjë.
- Aplikacioni (`mobile/src/features/kujdesi/useNdryshimeLive.ts`) rifreskohet vetë:
  - kur ndryshon një rresht;
  - pas rilidhjes;
  - kur aplikacioni kthehet në plan të parë.
- Të dhënat lexohen gjithmonë nga serveri, jo nga ngjarja. Pa M9 mbetet rifreskimi me dorë.

## Testet lokale të databazës

Testet ekzekutohen vetëm në një Postgres **lokal dhe të përkohshëm**. Runner-i refuzon çdo host tjetër.

```powershell
# 1. Një cluster i përkohshëm Postgres 18 (një herë)
& "C:\Program Files\PostgreSQL\18\bin\initdb.exe" -D $env:TEMP\hf-pg -U postgres -A trust -E UTF8 --locale=C
& "C:\Program Files\PostgreSQL\18\bin\pg_ctl.exe" -D $env:TEMP\hf-pg -o "-p 55491 -c listen_addresses=127.0.0.1" -l $env:TEMP\hf-pg\log.txt start
& "C:\Program Files\PostgreSQL\18\bin\psql.exe" -h 127.0.0.1 -p 55491 -U postgres -c "create database hf_test"

# 2. Migrimet (dy herë), seed-i dhe testet
$env:PSQL = "C:\Program Files\PostgreSQL\18\bin\psql.exe"
$env:HF_TEST_DATABASE_URL = "postgresql://postgres@127.0.0.1:55491/hf_test"
node supabase/tests/run-db-tests.mjs
```

`tests/00_shim_supabase.sql` imiton atë që migrimet presin nga Supabase:
- rolet `anon`, `authenticated` dhe `service_role`;
- `auth.users` dhe `auth.uid()`;
- të drejtat default që Supabase u jep roleve të API-së.

Kështu testet zbulojnë çdo `REVOKE` që mungon. Testi T03 e gjeti këtë problem te tabelat e M6.

| Test | Çfarë verifikon |
|---|---|
| T01 | Zinxhiri aplikohet në databazë të re, dy herë rresht |
| T02 | Llogaria e re merr `PATIENT` dhe nuk krijon kërkesa |
| T03 | `anon` nuk lexon tabelat dhe nuk thërret RPC |
| T04 | Askush nuk ndryshon rolin e vet |
| T05 | Etiketa e pacientit injorohet; idempotenca; pa `UPDATE` direkt |
| T06 | Pranimi atomik (dy infermierë, vetëm njëri e merr) |
| T07 | Rrjedha e plotë infermier → mjek → infermier → `COMPLETED`, me historikun e statusit |
| T08 | Pastrimi: vetëm kërkesat e veta, vlera të vlefshme, kolona të mbrojtura |
| T09 | Terminet: pa rezervim të dyfishtë, pronësia e kërkesës, pa shkrim direkt |
| T10 | Funksionet e brendshme nuk thirren nga klienti |

## Aplikimi në një projekt Supabase

Kërkon aprovim të veçantë për çdo projekt. Asnjëherë nuk eksperimentohet në projektin live.

1. **Staging (projekt i ri):** aplikohen të gjitha migrimet sipas rendit, pastaj krijohen llogaritë `@test.hf` dhe ekzekutohet `seed/`.
2. **Projekti live:**
   - Fillimisht bëhet backup.
   - Pastaj aplikohen vetëm `20261215000000_m7_siguria_pilotit.sql`, `20261216000000_m8_anulimi.sql` dhe `20261217000000_m9_realtime.sql`, sipas këtij rendi.
   - Në fund kontrollohen pyetjet më lart dhe hyrja e tre roleve në aplikacion.
