# HospitalFlow One — Databaza (Supabase)

Supabase (Postgres + RLS + funksione RPC) është backend-i i vetëm i aplikacionit. Aplikacioni ka vetëm leje `SELECT` nën RLS; çdo ndryshim statusi klinik kalon nëpër RPC.

## Struktura

| Dosja | Përmbajtja |
|---|---|
| `migrations/` | Zinxhiri i plotë i skemës, sipas rendit. Krijon databazën nga zero dhe mund të riekzekutohet. |
| `seed/` | Llogaritë demo dhe profilet sintetike (`@test.hf`). Nuk bëjnë asgjë nëse llogaritë nuk ekzistojnë. `m13-01-lokacionet-demo.sql` krijon një spital **fiktiv** (1 ndërtesë, 3 kate, 5 reparte, 22 dhoma), pa asnjë plan real. |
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
| `20261218000000_m10_pacienti.sql` | Moduli i pacientit (shih më poshtë) | **Jo.** Kërkon aprovim të veçantë dhe aktivizimin e hyrjes anonime. |
| `20261219000000_m11_kartela.sql` | Kartela e pacientit dhe puna e infermieres (shih më poshtë) | **Jo.** Kërkon aprovim të veçantë; aplikohet pas M10. |
| `20261220000000_m12_k1b.sql` | Plotësimet K1b: shënimet infermierore, kontrollet e përsëritura, përparësia e ekipit, eskalimi sipas protokollit, mjeku, njoftimet e pacientit (shih më poshtë) | **Jo.** Kërkon aprovim të veçantë; aplikohet pas M11. |
| `20261221000000_m13_lokacionet_ftesat.sql` | Lokacionet dhe ftesat (N1), shih më poshtë | **Jo.** Kërkon aprovim të veçantë; aplikohet pas M12. |
| `20261222000000_m14_skanimi_qr.sql` | Skanimi i QR-së së vendit (N2), shih më poshtë | **Jo.** Kërkon aprovim të veçantë; aplikohet pas M13. |
| `20261223000000_m15_dokumentimi_pastrimi_urgjenca_push.sql` | Dokumentimi nga mjeku, radha e pastrimit, ndihma urgjente, njoftimet push (V-1, V-2, V-4, N3), shih më poshtë | **Jo.** Kërkon aprovim të veçantë; aplikohet pas M14. |
| `20261224000000_m16_pergjigjja_dhomat.sql` | Njoftimi kur mjeku përgjigjet, statusi i dhomës dhe lirimi i dhomës (A1, A3), shih më poshtë | **Jo.** Kërkon aprovim të veçantë; aplikohet pas M15. |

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

### M10: moduli i pacientit
Dizajni është marrë nga moduli i pacientit në branch-in `feature/hospitalflow-one-frontend-cloud` dhe është përshtatur për Supabase:
- `patients` → `pacientet`;
- `encounters` + `encounter_locations` → `hospitalizimet`;
- `care_team_assignments` → `ekipi_i_kujdesit`;
- `patient_account_links` → `lidhjet_e_pacientit`.

Nuk shtohet backend i dytë.
- **Tabelat e reja:** `pacientet` (vetëm kod regjistri), `hospitalizimet` (dhoma, shtrati, një aktiv për pacient dhe për shtrat), `ekipi_i_kujdesit` (një mjek aktiv), `lidhjet_e_pacientit`, `kodet_e_lidhjes` (vetëm hash SHA-256, 10 min, një përdorim) dhe `tentativat_e_lidhjes`. Klienti nuk ka asnjë të drejtë direkte mbi to; gjithçka kalon përmes RPC.
- **Infermierja (NURSE/HEAD_NURSE):** `prano_pacientin`, `cakto_mjekun`, `krijo_kodin_e_lidhjes`, `shkarko_pacientin`. Shkarkimi mbyll lidhjen, ekipin, kodet dhe kërkesat e pacientit që janë ende në pritje.
- **Stafi:** `pacientet_e_shtruar`. Infermieret shohin të gjithë të shtruarit; mjeku vetëm ata ku është mjeku përgjegjës.
- **Pacienti (PATIENT):**
  - `lidhu_me_kodin` (5 tentativa të gabuara në 15 min);
  - `pacienti_im`;
  - `pacienti_kerkon` (6 lloje jo-klinike, idempotente, pa dyfishim, maksimumi 5 të hapura);
  - `kerkesat_e_mia_si_pacient` (vetëm statusi publik);
  - `pacienti_anulon` (vetëm në pritje).
- Kërkesat e pacientit hyjnë në `service_requests` me `burimi = 'PACIENT'`. Infermierja i trajton njësoj si të tjerat (prano → fillo → përfundo → eskalo).
- **Ndryshime në politika:**
  - `m5_sr_leximi`: PATIENT nuk lexon më `service_requests` direkt.
  - `j6_krijimi`: vetëm CLEANER/ADMIN krijojnë kërkesa pastrimi, sepse llogaritë anonime marrin rolin PATIENT.
### M11: kartela e pacientit (K1)
- **Detyrat** (`detyrat_e_kujdesit` + `detyrat_historia`):
  - mjeku i ekipit ose infermierja krijon një detyrë ose një kontroll të planifikuar;
  - infermierja e pranon, pastaj e shënon "U krye" ose "Nuk u krye" (me arsye të detyrueshme);
  - krijuesi e anulon;
  - çdo ndryshim ruhet në histori.
- **Komunikimi** (`mesazhet_e_kujdesit`):
  - mesazhet janë të lidhura me hospitalizimin (dhe opsionalisht me kërkesën ose detyrën), me prioritet;
  - pranimin e konfirmon vetëm pala tjetër (mjeku ↔ infermierja), jo dërguesi.
- **Shenjat vitale** (`shenjat_vitale`):
  - vetëm infermierja i regjistron, mjeku i lexon;
  - serveri kontrollon vetëm kufijtë fizikë kundër gabimeve të shtypjes;
  - **nuk ka pragje alarmi**, sepse ato janë vendim klinik.
- **Disponueshmëria** (`disponueshmeria`): I lirë / I zënë / Në pushim. E vendos vetë personi; nuk është vendndodhje.
- **Dorëzimi i ndërrimit** (`dorezimet_e_nderrimit`):
  - serveri e ndërton përmbledhjen vetëm nga të dhënat e regjistruara (pa AI); klienti nuk e dërgon atë;
  - infermierja shton shënimin dhe e konfirmon;
  - kur infermierja e ndërrimit tjetër e pranon, pacientët e ekipit dhe detyrat e hapura kalojnë te ajo, me shënim në histori.
- **Qasja:**
  - Infermieret lexojnë të gjitha kartelat (si në M5); mjeku vetëm kur është në ekipin e kujdesit.
  - Pacienti dhe `anon` nuk lexojnë asgjë.
  - Leximi bëhet me RLS (për Realtime); shkrimi vetëm me RPC.
  - Shkarkimi mbyll detyrat e hapura me trigger.
- **Realtime:** `detyrat_e_kujdesit`, `mesazhet_e_kujdesit` dhe `shenjat_vitale` shtohen në publikim. Për këtë arsye u përditësua testi T13.
- **Pa diagnoza, pa terapi, pa raport mjekësor.** `AGENTS.md` i ndalon; janë Faza K2 dhe kërkojnë vendim të ekipit.

### M12: plotësimet K1b
- **Shënimet infermierore** (`shenimet_infermierore`):
  - vetëm infermierja shkruan (Vëzhgim / Ndryshim gjendjeje / Tjetër, 3–2000 shkronja); mjeku i ekipit lexon; pacienti jo;
  - shënimi nuk ndryshohet dhe nuk fshihet; gabimi korrigjohet me shënim të ri që i referohet të vjetrit.
- **Kontrollet e përsëritura** (`kontrollet_e_perseritura`, Smart Round):
  - mjeku ose infermierja cakton "çdo N orë" (1–24); detyra e parë krijohet menjëherë me afat pas N orësh;
  - `gjenero_kontrollet()` krijon detyrën e radhës kur hapet kartela ose radha, vetëm nëse nuk ka një të hapur (indeks unik; pa cron, pa punë në sfond);
  - "Ndalo" anulon detyrën që s'është pranuar ende; shkarkimi i ndal të gjitha.
- **Përparësia e ekipit** (`hospitalizimet_e_ekipit_tim()`): kërkesat e reja nga pacientët e ekipit tim dalin të parat te infermierja, me filtrin "Nga pacientët e mi". RLS nuk ndryshon: të gjitha infermieret i shohin ende.
- **Eskalimi sipas protokollit** (`rregullat_e_eskalimit`):
  - kryeinfermierja vendos afatin (5–720 min) për çdo kategori; **të gjitha të fikura si parazgjedhje**, derisa spitali të japë protokollin;
  - `kerkesat_e_vonuara()` vetëm i tregon kryeinfermieres kërkesat në pritje përtej afatit; asgjë nuk ndryshohet dhe askush nuk thirret automatikisht.
- **Mjeku:** `detyrat_e_mia_te_derguara()` (karta në kryefaqe) dhe `kerko_asistence()` nga kartela; dhoma dhe shtrati merren nga hospitalizimi.
- **Njoftimet e pacientit** (`njoftimet_e_mia_si_pacient()`): nxirren nga historiku i statuseve të kërkesave të veta; vetëm pranimi, fillimi, përfundimi dhe mbyllja nga stafi. Eskalimi te mjeku nuk shfaqet.
- **Realtime:** `shenimet_infermierore` shtohet në publikim (T13 u përditësua).
- **Testet:** T23–T27.

### M13: lokacionet dhe ftesat (N1)
- **Lokacionet** (`lokacionet`): Spitali → Ndërtesa → Kati → Reparti → Dhoma → Shtrati.
  - Trigger-i kontrollon që prindi të jetë niveli paraardhës. Udhëzimet tekstuale dhe flamuri "pa shkallë" ruhen për çdo nivel.
  - Stafi e lexon strukturën; pacienti jo (vetëm destinacionin e ftesave të veta). Vetëm ADMIN shton ose çaktivizon vende (`shto_lokacionin`, `vendos_lokacionin_aktiv`); ende pa ekran.
  - `hospitalizimet.dhoma_id` plotësohet vetë kur teksti i dhomës përputhet me saktësisht një dhomë aktive; teksti i vjetër ruhet. `service_requests.dhoma_id` merret nga hospitalizimi. `kerkesat_pastrimit` nuk preket.
- **Ftesat** (`ftesat_e_lokacionit` + `ftesat_historia`):
  - mjeku i ekipit ose infermierja → pacienti (vetëm kur pacienti ka telefon të lidhur); mjek ↔ infermiere;
  - qëllimi (Konsultë / Ekzaminim / Takim me stafin / Tjetër), shënim ≤ 200, ora opsionale, skadim 15 min – 24 orë;
  - statuset Dërguar → Parë → Konfirmuar → Arriti, ose Anuluar / Skaduar; çdo ndryshim në historik;
  - skadimi llogaritet kur ftesa lexohet ose preket, **pa cron dhe pa punë në sfond**;
  - "Arrita" / "Erdhi" shënohen me dorë (`MANUALE`); `QR_E_VERIFIKUAR` është rezervuar për N2;
  - për çdo ftesë të huaj, të skaduar ose të anuluar serveri kthen të njëjtin gabim "nuk u gjet".
- **Shoqërimi:** infermierja shënon "Ka nevojë për shoqërim"; atëherë çdo ftesë krijon vetë kërkesën "levizje" dhe pacienti nuk merr udhëzime për të shkuar vetëm. Pacienti mund ta kërkojë edhe vetë ("Më duhet shoqërim"). Një kërkesë për ftesë; anulimi i ftesës anulon shoqërimin në pritje; shkarkimi anulon ftesat e hapura.
- **Link-u:** `hospitalflow://ftesa/<uuid>` mbart vetëm id-në opake.
- **Pa GPS, pa koordinata, pa gjurmim.** Testi T32 kontrollon që asnjë kolonë nuk ruan pozicion.
- **Realtime:** `ftesat_e_lokacionit` për stafin (T13 u përditësua); pacienti lexon me polling si në M10.
- **Testet:** T28–T32, T34 (ftesa në zyrë për një termin: vetëm palët e terminit).

### M14: skanimi i QR-së së vendit (N2)
- Çdo vend ka `kodi_publik` të rastësishëm (M13). QR-ja në derë mbart `hospitalflow://vend/<kodi_publik>`, pa emër dhe pa dhomë.
- `skano_vendin(kodi)`:
  - kthen emrin dhe rrugën e vendit;
  - nëse thirrësi është **marrësi** i një ftese të hapur dhe të paskaduar për atë vend, ose për një vend që e përmban (p.sh. dhoma brenda repartit të ftesës), e shënon `ARRITUR` me `QR_E_VERIFIKUAR`, me historik.
- Derguesi, ftesat e skaduara ose të anuluara dhe vendet joaktive nuk verifikohen.
- Kodet e panjohura ruhen në `tentativat_e_skanimit` (pa qasje nga klienti). Pas 10 kodeve të panjohura në 15 minuta, skanimi pret.
- **Kufizim i ndershëm:** QR-ja statike provon që kodi u skanua, jo vendndodhjen.
- **Testet:** T33.

### M15: dokumentimi nga mjeku, radha e pastrimit, ndihma urgjente, push

**V-1 Raporti dhe terapia (demo, pa validim klinik).** Aplikacioni ruan tekstin e mjekut; nuk sugjeron, nuk ka katalog barnash dhe nuk kontrollon alergji ose ndërveprime.
- `raportet_mjekesore`: anamneza, ekzaminimi, diagnoza, plani; `DRAFT` → `KONFIRMUAR` (kush dhe kur).
  - `ruaj_raportin`, `konfirmo_raportin`, `fshi_draftin`: vetëm mjeku i ekipit, vetëm për pacientin aktiv. Konfirmimi kërkon diagnozën ose planin.
  - Raporti i konfirmuar nuk ndryshon dhe nuk fshihet; korrigjimi është raport i ri me `korrigjon_id`.
  - `raportet_e_hospitalizimit`: stafi me qasje sheh të konfirmuarat; draftet i sheh vetëm autori.
  - `ndaj_raportin_me_pacientin` / `raportet_e_mia`: pacienti sheh vetëm raportet që mjeku i ndan.
- `urdhrat_e_terapise`: preparati, doza, rruga (tekst i lirë), `cdo_ore` 1–24 ose një herë, udhëzime.
  - `urdhero_terapine`: me interval krijon kontroll të përsëritur (M12) dhe detyrën e parë; pa interval, një detyrë. Infermierja njoftohet.
  - Administrimi = mbyllja e detyrës (`KRYER` / `NUK_U_KRYE` me shënim). `terapite_e_hospitalizimit` i numëron.
  - `nderpre_terapine` (ose shkarkimi) ndal kontrollin dhe anulon detyrën që s'është pranuar ende.
  - `ndaj_terapine_me_pacientin` / `terapite_e_mia`.

**V-2 Radha e përbashkët e pastrimit.**
- `kerkesat_pastrimit` merr `burimi` (`PASTRUES` / `PACIENT` / `STAF`), `marre_nga`, `marre_me`, `perfunduar_me`, `hospitalizimi_id`, `kerkesa_e_kujdesit_id`.
- Kërkesat `PASTRUES` mbeten si në J6. Klienti nuk mund të krijojë rreshta të radhës ose ta vendosë vetë `marre_nga`.
- Pastruesit (dhe ADMIN) shohin radhën; `merr_pastrimin` (atomik, vetëm njëri) dhe `perfundo_pastrimin` (vetëm ai që e mori).
- Kërkesa "pastrim" e pacientit hyn automatikisht në radhë. Marrja e shënon `ACCEPTED` dhe kryerja `COMPLETED` te kërkesa e pacientit, me historik. Anulimi para marrjes e heq nga radha.
- `kerko_pastrimin`: infermierja ose mjeku, për një dhomë ose nga kartela; e njëjta dhomë nuk dyfishohet.

**V-4 Ndihma urgjente.** `pacienti_kerkon_ndihme_urgjente()`: lloji `urgjent`, prioritet `larte`, një e hapur njëkohësisht. Në aplikacion del e para te të gjitha infermieret. Nuk zëvendëson zilen e shtratit ose 112; pa afate automatike.

**N3 Njoftimet push.**
- `pajisjet_push` (token-i Expo i pajisjes, pa qasje direkte): `regjistro_pajisjen`, `hiq_pajisjen` (para daljes). Pajisja e përbashkët kalon te përdoruesi që hyn.
- `njoftimet_push` (outbox, pa qasje nga klienti), mbushet nga trigger-at:
  - kërkesë e re e pacientit → infermieret e ekipit (ose të gjitha); urgjenca → të gjitha infermieret, me prioritet;
  - pranimi/kryerja → pacienti; eskalimi → mjeku; ftesa → marrësi; detyrë e caktuar → infermierja; urdhër terapie → infermieret e ekipit; radha e pastrimit → pastruesit.
  - Teksti është i përgjithshëm: pa emra, kode pacientësh, dhoma ose të dhëna klinike. `te_dhenat` mbajnë vetëm llojin dhe id-në.
- `merr_njoftimet_per_dergim` dhe `raporto_dergimin_push`: vetëm `service_role`. Përdoren nga funksioni `functions/dergo-njoftimet`, që:
  - i merr me `SKIP LOCKED` (pa dyfishim);
  - nuk dërgon njoftime më të vjetra se 30 minuta;
  - heq token-et `DeviceNotRegistered`.
- **Testet:** T35–T38.

- **Kusht në Supabase:** Authentication → Providers → Anonymous sign-ins duhet aktivizuar. Pa të, butoni "Jam pacient" shfaq një mesazh dhe asgjë tjetër nuk ndryshon. Rekomandohet edhe CAPTCHA ose rate limit për hyrjet anonime.

### M16: njoftimi i përgjigjes së mjekut dhe statusi i dhomës (A1, A3)

**A1.** Kur kërkesa kalon në `DOCTOR_RESPONDED`, infermierja përgjegjëse merr njoftimin push "Përgjigje nga mjeku" (tekst i përgjithshëm, pa dhomë; `te_dhenat` = lloji `kerkese` + id).

**A3. Statusi i dhomës**, i nxjerrë vetëm nga veprimet e konfirmuara të stafit (pa sensorë, pa simulim):
- `E_ZENE`: ka pacient aktiv dhe asnjë pastrim të hapur; `PER_PASTRIM`: ka kërkesë të hapur në radhën e përbashkët; `NE_PASTRIM`: pastruesi që e mori shtypi "Fillo pastrimin"; `E_GATSHME`: pa pacient dhe pa pastrim të hapur.
- `kerkesat_pastrimit` merr `dhoma_id` (nga pacienti ose nga kodi unik i dhomës në strukturë; llogaritet nga serveri) dhe `filluar_me`.
- `fillo_pastrimin`: vetëm ai që e mori; kërkesa e pacientit kalon `IN_PROGRESS` me historik. `perfundo_pastrimin` shënon edhe fillimin nëse mungon dhe njofton atë që e kërkoi (stafi).
- Shkarkimi nga infermierja krijon vetë "Pastrim pas shkarkimit" për dhomën, pa dyfishim.
- `dhomat_me_status()`: stafi i kujdesit, pastruesit dhe ADMIN. Kthen vetëm numrin e pacientëve, kurrë kush janë.
- Pa realtime për radhën e pastrimit: lista rifreskohet me tërheqje poshtë, pas veprimeve dhe nga njoftimi (M17 e shton).
- **Testet:** T39.

### M17: QR e dhomës, refuzimi, ricaktimi, lëshimi, realtime, repartet (A4–A8)

- **A4.** `dhoma_nga_qr(kodi)`: stafi (jo pacienti). QR e dhomës ose e shtratit → statusi i dhomës nga `dhomat_me_status()`. Kufizim: 10 kode të panjohura në 15 minuta, si në M14.
- **A5.**
  - `mjeku_refuzon_eskalimin(eskalimi, arsyeja)`: vetëm mjeku i eskalimit, nga `PENDING_REVIEW` ose `ACCEPTED`. Arsyeja 5–300 shkronja. Eskalimi → `REFUZUAR`, kërkesa `ESCALATED` → `IN_PROGRESS` me historik; infermierja njoftohet.
  - `ricakto_kerkesen` dhe `ricakto_detyren`: vetëm `HEAD_NURSE`, te një infermiere. Shkruhet historiku dhe infermierja e re njoftohet. `infermieret_per_ricaktim()` kthen vetëm emrin, disponueshmërinë dhe repartin.
  - `lesho_pastrimin(id)`: vetëm pastruesi që e mori, ndërsa është `ne_proces`. Kthehet `ne_pritje`; kërkesa e pacientit kthehet `PENDING`; pastruesit njoftohen.
- **A6.** `kerkesat_pastrimit` dhe `hospitalizimet` në publikimin Realtime. RLS zbatohet edhe në Realtime.
- **A8.** `staff_profiles.reparti_id`. Statusi `JASHTE_SHERBIMIT`. `cakto_repartin` (`HEAD_NURSE`/`ADMIN`, vetëm `REPARTI` aktiv ose bosh). `stafi_me_repartet()`, `reparti_im()`.
- **Testet:** T40 (dhe T13: lista e tabelave Realtime).

### M18: pjesët DEMO (afatet, inspektimi D-8, planimetria N4)

Rregulli: çdo vlerë DEMO ka `demo = true`; vlera reale e vendosur nga stafi e bën `false`, dhe seed-et nuk e prekin më. Asnjë pajisje nuk simulohet.

- **Afatet.** `rregullat_e_eskalimit.demo`. `vendos_rregullin_e_eskalimit` e heq shenjën. Seed-i `seed/m18-01-afatet-dhe-inspektimi-demo.sql` vepron **vetëm** kur ka llogari demo `@test.hf`.
- **Inspektimi pas pastrimit (D-8).**
  - `cilesimet_e_spitalit` (`inspektimi_pas_pastrimit`), i fikur si parazgjedhje. `cilesimet_e_spitalit_lista()` për stafin; `vendos_cilesimin` për `HEAD_NURSE`/`ADMIN`.
  - Kur është i ndezur, pastrimi i një dhome (jo kërkesë personale) që kryhet merr `kerkon_inspektim`. `dhomat_me_status()` kthen `PER_INSPEKTIM` (i njëjti lloj kthimi si në M16).
  - `inspekto_dhomen(pastrimi, ok, shenim)`: `NURSE`/`HEAD_NURSE`/`ADMIN`. "Ripastro" kërkon shënim dhe krijon pastrim urgjent `STAF`; pastruesit njoftohen pa numër dhome. E dyta herë nuk e ndryshon të parën.
  - Fushat e inspektimit nuk ndryshohen nga klienti dhe nuk mund të vendosen në krijim.
- **Planimetria (N4).**
  - `planimetria`: pozicioni i dhomës në përqindje të katit (0–100). `katet_me_planimetri()` dhe `planimetria_e_katit(kati)` për stafin, pa të dhëna pacientësh. `vendos_pozicionin`: vetëm `ADMIN`, heq DEMO-n.
  - Seed-i `seed/m18-02-planimetria-demo.sql` i vendos dhomat në dy rreshta përgjatë korridorit. **Nuk është planimetria e një spitali real.**
- **Testet:** T41.

### M19: IoT DEMO (pajisjet e higjienës së dhomës)

Rregulli: pajisjet dhe sinjalet kanë `demo = true`. Sinjali DEMO krijohet vetëm me dorë nga `ADMIN` dhe **nuk ndryshon statusin e dhomës**: këtë e bën vetëm konfirmimi i stafit.

- **Tabelat:** `pajisjet_iot` (dhoma, lloji `SAPUNI`/`KOSHI`/`PESHQIRET`, `demo`, `aktive`; një për lloj në dhomë) dhe `sinjalet_iot` (`HAPUR` → `PASTRIM`/`INJORUAR`, kush dhe kur, kërkesa e lidhur, shënimi). Klienti nuk i lexon drejtpërdrejt; një sinjal i hapur për pajisje.
- **Funksionet:**
  - `pajisjet_iot_lista()` dhe `sinjalet_iot_hapura()`: `NURSE`/`HEAD_NURSE`/`CLEANER`/`ADMIN`, pa të dhëna pacientësh.
  - `regjistro_pajisjen_demo(dhoma, lloji)`, `caktivizo_pajisjen`, `dergo_sinjal_demo(pajisja)`: vetëm `ADMIN`. Sinjali i dytë për të njëjtën pajisje kthen të parin. Pastruesit njoftohen pa numër dhome.
  - `trajto_sinjalin(sinjali, pastrim, shenim)`: "Krijo pastrim" krijon kërkesë `STAF` për dhomën ose e lidh me kërkesën e hapur; "Injoro" kërkon shënim (3–300). E dyta herë nuk e ndryshon të parën.
- **Seed:** `seed/m19-01-pajisjet-iot-demo.sql` vepron **vetëm** kur ka llogari demo `@test.hf`.
- **Lidhja reale:** u ndërtua në M21 (shih më poshtë).
- **Testet:** T42.

### M20: Fotot e dhomës pas pastrimit

- **Tabela:** `evidencat_e_pastrimit` (pastrimi, rruga e skedarit, kush, kur). Klienti nuk e lexon drejtpërdrejt.
- **Storage:** bucket privat `evidenca` (vetëm JPEG, maks. 2 MB). Rruga: `pastrimi/<id>/<emër>.jpg`. Ngarkon vetëm pastruesi që e mori pastrimin, gjatë punës ose deri 2 orë pas përfundimit, maks. 3 foto. E lexon vetëm stafi (`NURSE`/`HEAD_NURSE`/`CLEANER`/`ADMIN`) me URL të nënshkruar 10 minutëshe.
- **Funksionet:** `regjistro_evidencen(pastrimi, rruga)` (idempotent; kontrollon që skedari ekziston në Storage) dhe `evidencat_e_pastrimit_lista(pastrimi)`.
- **Ruajtja:** afati i fshirjes së fotove **nuk është vendosur**; kërkon vendim të spitalit.
- **Testet:** T43.

### M21: Pasqyra e reparteve, vizitat e pacientit, pajisjet reale

- `pasqyra_e_reparteve()`: `HEAD_NURSE`/`ADMIN`. Për çdo repart: dhomat sipas statusit, numri i pacientëve, kërkesat e hapura/urgjente/te mjeku, sinjalet e pajisjeve, stafi. Vetëm numra.
- `terminet_e_pacientit()`: pacienti i lidhur sheh vizitat (`REQUESTED`/`ACCEPTED`) që lidhen me kërkesat e tij: ora, mjeku, statusi. Pa arsyen.
- `regjistro_pajisjen_reale(dhoma, lloji)`: `ADMIN`. Pajisja bëhet `demo = false`, merr çelës të ri (kthehet një herë, ruhet vetëm SHA-256) dhe sinjalet DEMO të hapura të saj mbyllen.
- `sinjal_nga_pajisja(pajisja, celesi)`: **vetëm `service_role`**, thirret nga funksioni `functions/sinjal-nga-pajisja` (header-at `x-pajisja-id`, `x-pajisja-celesi`). Krijon sinjal `demo = false`, një të hapur për pajisje; stafi e trajton si M19.
- Deploy (kërkon miratim): `supabase functions deploy sinjal-nga-pajisja --no-verify-jwt`. **Nuk është testuar me hardware.**
- **Testet:** T44.

### M22: Licenca nga Oda për mjekët dhe infermieret

Kërkesë e ekipit më 17.12.2026: mjeku dhe infermierja e përdorin aplikacionin vetëm kur figurojnë në listën e Odës. Oda nuk ka regjistër publik që aplikacioni ta lexojë, prandaj **administratori** e kontrollon personin me Odën dhe e fut licencën. Sistemi nuk e verifikon vetë numrin.

- `licencat_profesionale`: një licencë për person (oda, numri, `vlen_deri`, `demo`, kush e verifikoi). Pa qasje direkte nga aplikacioni.
- Oda rrjedh nga roli: `DOCTOR` → Oda e Mjekëve; `NURSE`/`HEAD_NURSE` → Oda e Infermierisë. `ADMIN`, `CLEANER`, `PATIENT` nuk kanë nevojë për licencë.
- Pa licencë të vlefshme (mungon, ka skaduar, ose është e odës tjetër): `roli_im()` kthen `NULL`, `_m5_kerko_rolin()` refuzon me 42501, karteli dhe profilet e stafit nuk lexohen, infermierja nuk merr detyra dhe mjeku nuk del te eskalimi. Aplikacioni shfaq "Licenca nuk është verifikuar" / "Licenca ka skaduar".
- `licenca_ime()`: statusi i licencës së vet (`NUK_KERKOHET`, `MUNGON`, `SKADUAR`, `E_VLEFSHME`).
- `licencat_e_stafit()`, `vendos_licencen(perdoruesi, numri, vlen_deri)`, `hiq_licencen(perdoruesi)`: vetëm `ADMIN`. Numri ruhet me shkronja të mëdha; i njëjti numër nuk lejohet te dy persona të së njëjtës odë; afati i kaluar refuzohet. Vlera e futur nga admini heq DEMO-n.
- Seed `m22-01-licencat-demo.sql`: licenca **DEMO** (`DEMO-MJEK1` etj., 180 ditë) vetëm për llogaritë `@test.hf`. Nuk janë licenca reale.
- Pa migrimin në projekt, mjekët dhe infermieret nuk hyjnë dot me versionin e ri të aplikacionit: migrimi dhe seed-i aplikohen **para** publikimit.
- Aplikacioni: administratori ka hyrjen e vet ("Administratori" në ekranin e hyrjes; "Personeli i pastrimit" pranon vetëm `CLEANER`) dhe skedën "Licencat" (në telefon: Stafi → Licencat nga Oda).
- **Testet:** T45.

### M23: Qendra e administrimit

Kërkesë e ekipit më 17.12.2026 ("Smart Administration Center"). Administratori koordinon strukturën, stafin dhe rrjedhën operative të të gjitha moduleve. Nuk sheh kartela, raporte mjekësore, përshkrime kërkesash, biseda ose të dhëna pacientësh, dhe nuk merr vendime klinike. Çdo funksion kërkon `ADMIN` në server dhe kthen vetëm numra, statuse, kohë dhe emra stafi.

- **Pasqyra** `admin_pasqyra(reparti, nga)`: stafi sipas rolit (gjithsej dhe "me qasje"), disponueshmëria, llogaritë e çaktivizuara, licencat pa vlerë; kërkesat e kujdesit sipas statusit, me vonesë dhe urgjente; radha e pastrimit; statusi i dhomave; numri i pacientëve të shtruar; sinjalet e pajisjeve. Asnjë numër nuk është i shkruar në kod. Aplikacioni rifreskohet live (Realtime) dhe me tërheqje poshtë.
- **Operacionet live** `admin_operacionet(reparti)`: kërkesat e kujdesit dhe radha e pastrimit (të hapura ose të mbyllura në 24 orët e fundit): kategoria, dhoma, reparti, statusi, prioriteti, kush e mban, vonesa. `admin_historia_e_kerkeses(id)`: kush e ndryshoi statusin dhe kur, pa shënime.
- **Ngarkesa e stafit** `admin_ngarkesa(reparti)`: për çdo anëtar të stafit, roli, reparti, disponueshmëria, licenca, detyrat që ka tani dhe sa ka kryer në 7 ditë. Janë numra pune, jo vlerësim i performancës, dhe nuk renditen.
- **Roli** `ndrysho_rolin(perdoruesi, roli)`: vetëm midis `DOCTOR`, `NURSE`, `HEAD_NURSE`, `CLEANER`. Askush nuk ndryshon rolin e vet; `ADMIN` dhe `PATIENT` nuk jepen e nuk hiqen nga aplikacioni. Aplikacioni kërkon konfirmim.
- **Çaktivizimi** `caktivizo_llogarine(perdoruesi, arsyeja)` / `aktivizo_llogarine(perdoruesi)`: vetëm për llogaritë e stafit, jo për veten. Pa fshirje: `roli_im()` kthen `NULL` dhe `_m5_kerko_rolin()` refuzon me "Llogaria jote është çaktivizuar". `llogaria_ime()` i tregon aplikacionit pse.
- **Struktura** `admin_struktura()`: pema e `lokacionet` me numrin e stafit dhe të pacientëve aktivë. Shtimi dhe çaktivizimi bëhen me `shto_lokacionin` / `vendos_lokacionin_aktiv` (M13).
- **Raportet** `admin_raportet(nga, reparti)`: kërkesat sipas kategorisë dhe repartit, koha mesatare deri në pranim dhe përfundim (nga `task_status_history`), pastrimi dhe inspektimi, sinjalet e pajisjeve.
- **Auditimi** `auditimi_admin` + `admin_auditimi()`: trigger-at regjistrojnë ndryshimet e rolit, llogarive, licencave, reparteve të stafit, strukturës, afateve të eskalimit dhe cilësimeve, me aktorin dhe kohën. Tabela nuk ndryshohet, nuk fshihet dhe nuk boshatiset (trigger), as nga administratori.
- **Nuk përfshihet** (kërkon vendim ose cloud): krijimi/ftesa e llogarive të reja (kërkon `service_role` në një Edge Function), turnet (nuk ka model turnesh), shumë spitale (projekti ka një spital), eksporti i raporteve.
- **Testet:** T46.

### M24 / SMART-02: Kreu i mjekut dhe radha e infermieres

Kërkesë e ekipit më 17.12.2026 (specifikimi "Smart Mobile Clinical Experience", faza SMART-02). Vetëm lexime të agreguara nga tabelat ekzistuese dhe dy statuse të reja disponueshmërie; asnjë tabelë e re. Renditja dhe kategoritë janë rregulla të fiksuara në SQL, pa AI. Dokumentet e fazës: `docs/smart/`.

- **Kreu i mjekut** `mjeku_kreu(nga, deri)`: vetëm `DOCTOR`, vetëm të dhënat e veta: eskalimet e reja (urgjente) dhe në shqyrtim, detyrat që ka dhënë (pa pranuar, në punë, me vonesë, nuk u kryen në 24 orë), raportet draft, kontrollet e planifikuara me vonesë (numërohen më vete, si te `detyrat_e_mia_te_derguara`), terminet e sotme dhe në pritje, numri i pacientëve në ekip, specialiteti, reparti dhe statusi. `nga`/`deri` janë kufijtë e ditës lokale të telefonit (maks. 2 ditë).
- **Radha e infermieres** `radha_ime()`: vetëm `NURSE` / `HEAD_NURSE`. Bashkon kërkesat (të lira ose të sajat) dhe detyrat (të lira, të caktuara asaj ose të pranuara prej saj) në kategoritë: Urgjente → Pret konfirmimin → Prioritet i lartë → Në progres → Te mjeku → Rutinë → Të përfunduara (12 orët e fundit). Detyra me afat të kaluar del si "Prioritet i lartë" me shenjën "Me vonesë". Puna e marrë nga një kolege nuk shfaqet. Pranimi mbetet atomik (`prano_kerkesen`, `prano_detyren`).
- **Disponueshmëria**: + `NE_VIZITE` ("Në vizitë"), `NE_KONSULTIM` ("Në konsultim"). Statusi e vendos vetë personi dhe nuk është vendndodhje.
- **Aplikacioni**: karta "Kërkon vëmendjen tënde" dhe veprimet e shpejta te kreu i mjekut; karta "Radha ime", ekrani i radhës me filtra dhe veprimet e shpejta te kreu i infermieres. Asgjë ekzistuese nuk u hoq.
- **Kufizim i njohur**: `admin_pasqyra` (M23) numëron si "I zënë" vetëm `I_ZENE`; dy statuset e reja nuk hyjnë te ai numër.
- **Testet:** T47.

### M25–M29: programi SMART, hapat 2–6 (lokal, 17.12.2026)

Autorizim: "Po, nise lokalisht"; aplikimi në prove: "Po, aplikoji" (17.12.2026). Testuar në Postgres lokal (migrimet dy herë + seed-et + T48–T52). **Aplikuar në prove** (`ldfelmxvlsnlhdvcnuwn`) më 17.12.2026, një nga një me `supabase db query --linked -f`, dhe të regjistruara në `supabase_migrations.schema_migrations`. **Jo** në projektin e ekipit. Shënim: M23 (`20270101000000`) është në prove, por nuk figuron në historinë e migrimeve.

- **M25 `radha_dimensionet`:** `radha_ime()` kthen edhe `gjendja` (NE_PRITJE / NE_PROGRES / TE_MJEKU / PRET_KONFIRMIM / PERFUNDUAR), `urgjent` dhe `prioritet_i_larte`. Urgjenca ndahet nga gjendja: kërkesa urgjente që pret konfirmim del te të dy filtrat. `kategoria` dhe `renditja` mbeten si në M24. M24 tani bën `DROP FUNCTION IF EXISTS` para rikrijimit, që migrimi të mbetet i riekzekutueshëm.
- **M26 `infermierja_sbar_vitalet_administrimi`:**
  - `eskalo_me_sbar`: eskalim me S/B/A/R (S 5–250, R 5–200; B dhe A deri në 250). Teksti i plotë ruhet edhe si arsye e zakonshme, prandaj ekranet e vjetra e lexojnë.
  - `korrigjo_shenjat`: korrigjimi i një matjeje brenda 24 orësh, me arsye. Matja origjinale nuk ndryshon; korrigjimi është rresht i ri me `korrigjon_id`. Burimi është gjithmonë `MANUAL` (pa pajisje).
  - `administrimet_e_urdhrit`: historia e administrimeve të një urdhri (U krye / Nuk u krye me arsye) për infermieren dhe mjekun e ekipit.
- **M27 `mjeku_shqyrtimi_raundi_konsultimi`:**
  - `rezultatet_per_shqyrtim` + `shqyrto_rezultatin`: detyrat që mjeku dërgoi dhe që u mbyllën. Hapja nuk është shqyrtim; mjeku shtyp "Shqyrtuar".
  - `raundi_im` + `shenjo_viziten`: pacientët e ekipit sipas dhomës dhe shtratit (jo vlerësim klinik), me ndryshimet që nga vizita e fundit.
  - `konsultimet`: kërkesë → pranim/refuzim → përgjigje → mbyllje/anulim. Konsulenti hyn në ekip si `KONSULENT` vetëm pas pranimit dhe del kur mbyllet.
- **M28 `siguria_revokimi`** (gjetjet e inventarit, të verifikuara në kod):
  - Llogaria pa licencë ose e çaktivizuar nuk lexon më kërkesat e veta, eskalimet ose kërkesat personale të pastrimit.
  - `mbyll_detyren` refuzon detyrën e caktuar një kolegeje (përveç kryeinfermieres).
  - `eskalo_te_mjeku` dhe `cakto_mjekun` kërkojnë mjek me licencë të vlefshme.
  - `cakto_mjekun` e kthen konsulentin në `MJEK`, që të mos dalë nga ekipi kur mbyllet konsultimi.
- **M29 `pengesat_pyetjet_mbikqyrja`:**
  - `pengesat_e_dhomes` (`raporto_pengesen`, `zgjidh_pengesen`, `pengesat_e_hapura`): pengesë pajisjeje, uji, energjie, dyersh/dritaresh ose tjetër. Pengesa që "pengon" e mban dhomën **"Me pengesë"** në vend të "E gatshme". E zgjidh kryeinfermierja ose administratori. Pacienti nuk ka qasje.
  - Lloji i ri i pacientit `pyetje` (teksti i detyrueshëm) shkon në radhën e infermieres. `pergjigju_pacientit` ruan një përgjigje të dedikuar që pacienti e sheh te `kerkesat_e_mia_si_pacient`; shënimet e brendshme dhe komunikimi mjek–infermier nuk i shfaqen. M10 tani bën `DROP FUNCTION IF EXISTS` para rikrijimit të këtij funksioni.
  - `pasqyra_e_turnit()`: vetëm `HEAD_NURSE`, vetëm numra (pa infermiere, urgjente, te mjeku, pret konfirmim, detyra me afat të kaluar, të pakryera sot, dorëzime, pengesa, konsultime). Pa afate të sajuara dhe pa vlerësim stafi.
- **Jashtë këtyre migrimeve (të bllokuara ose të pabëra):**
  - Lista e kontrollit të pastrimit: kërkon protokollin e spitalit; nuk sajohen pika.
  - "Dita ime" e pacientit: ekrani ekzistues tregon tashmë kërkesat, vizitat dhe njoftimet; një kronologji e veçantë do t'i dyfishonte.
  - Bedside Mode: QR → dhoma → konfirmimi i identitetit të pacientit.
  - Gjetjet 5–9 të inventarit: lëshimi i pastrimit, njoftimet që mungojnë, dorëzimi pa marrës, detyrat periodike, realtime e `hospitalizimet`.
- **Testet:** T48–T52.

### M30: harta dixhitale dhe navigimi brenda spitalit (17–18.12.2026)

Autorizim: "Po, nisi lokalisht" (fazat S1–S6 të `docs/spatial/AUDITIMI_DHE_PLANI.md`); aplikimi në prove: "Po, aplikoje". Testuar në Postgres lokal (migrimet dy herë + seed-et + T53–T56). **Aplikuar në prove** (`ldfelmxvlsnlhdvcnuwn`) më 18.12.2026 me `supabase db query --linked -f` (migrimi, pastaj seed-i `m30-01-harta-demo.sql`) dhe i regjistruar në `supabase_migrations.schema_migrations`. **Jo** në projektin e ekipit. Përshkrimi i motorit dhe kontrata e të dhënave: `docs/spatial/NAVIGATION_ENGINE.md`.

- **Pa hierarki paralele:** `lokacionet` (M13) mbetet burimi i vetëm i vendeve. Harta shton vetëm grafin e navigimit mbi to; kërkesat, detyrat dhe ftesat vazhdojnë t'i referojnë `lokacionet.id`, prandaj historia nuk prishet kur harta ndryshon.
- **Versionet** (`harta_versionet`): DRAFT → (VALIDIMI_DESHTOI | E_VALIDUAR) → PUBLIKUAR → ARKIVUAR. Një version i publikuar dhe një draft i hapur për spital (indekse unike). Versioni i publikuar nuk ndryshon; drafti i ri kopjon atë të publikuarin. Publikimi ruan gjeometrinë e dhomave (`harta_dhomat_e_versionit`); rikthimi e ripublikon versionin e arkivuar dhe e rikthen `planimetria`-n.
- **Grafi:** `harta_nyjet` (dhomë, derë, korridor, ashensor, shkallë, hyrje, recepsion, laborator, farmaci, dalje emergjence; qasja TË_GJITHË / STAFI / KUFIZUAR sipas roleve; pa shkallë ose jo) dhe `harta_lidhjet` (korridor, derë, ashensor, shkallë, kalim ndërtese; distanca në metra; shkallët kurrë pa shkallë). Kontrolli i serverit: korridori brenda katit, ashensori/shkallët mes kateve të së njëjtës ndërtesë, kalimi mes ndërtesave.
- **Validimi** (`valido_versionin`): gabimet bllokojnë publikimin (pa nyje, pa hyrje, nyje që nuk arrihet nga hyrja, vend joaktiv ose në kat tjetër, lidhje që nuk përputhet). Paralajmërimet nuk e bllokojnë (dhomë që nuk arrihet pa shkallë, dhoma aktive pa nyje, distanca DEMO).
- **Graf DEMO:** `gjenero_grafin_demo` dhe seed-i `m30-01-harta-demo.sql` krijojnë grafin nga skema e kateve (M18): një nyje për dhomë, korridori në mes, ashensori dhe shkallët në fillim, hyrja në katin më të ulët. **Distancat janë të supozuara** (0,5 m për njësi skeme, 3 m dera, 8 m ashensori, 12 m shkallët, 50 m kalimi mes ndërtesave) dhe mbajnë `demo = true`. Distanca e vendosur nga administratori e heq shenjën.
- **Motori i rrugës** (`llogarit_rrugen`): Dijkstra në server, pasi zbatohen roli, zonat e kufizuara dhe mbylljet aktive. Mënyrat: më e shkurtra, pa shkallë, preferon ashensorin, preferon shkallët (pesha ×5 për tjetrin). Kthen segmentet kat pas kati, distancën, versionin, pikënisjen me burimin e saj dhe shenjën DEMO. Gjendjet pa rrugë: KERKOHET_PIKENISJA, PA_HARTE, PA_NYJE, PA_RRUGE, SHOQERIM, SPITALE_TE_NDRYSHEM. Asnjëherë pozicion i sajuar.
- **Pikënisja** (`konfirmo_vendndodhjen`, `vendndodhjet_e_konfirmuara`): QR (kodi publik i derës, çdo rol), me dorë (vetëm stafi) ose dhoma e caktuar (pacienti i shtruar). Skadon pas 30 minutash; rreshtat më të vjetër se 1 ditë fshihen. Asnjë gjurmim i vazhdueshëm; askush nuk sheh vendndodhjen e tjetrit.
- **Pacienti:** rrugë vetëm drejt destinacionit të një ftese të hapur (`rruga_e_fteses`) ose dhomës së vet, pa koordinata (vetëm hapat me tekst), pa zonat e stafit. Kur duhet shoqërim, nuk jepen udhëzime për të shkuar vetë. `harta_e_katit` (gjeometria) është vetëm për stafin.
- **Mbylljet e përkohshme** (`vendos_mbylljen`, `hiq_mbylljen`): administratori ose kryeinfermierja, me arsye, deri në 30 ditë; rruga i shmang.
- **Qasja:** tabelat lexohen vetëm përmes RPC-ve; stafi sheh vetëm metadatat e versionit të publikuar dhe mbylljet (për Realtime). Ndryshimet e hartës regjistrohen në `auditimi_admin`. Realtime: `harta_versionet` dhe `harta_mbylljet` (pa gjeometri).
- **Aplikacioni:** ndërtuesi i hartës te administratori ("Spitali" → "Harta e spitalit"); rruga në skedën "Harta" të infermieres/kryeinfermieres, me vijën mbi skemën e katit; "Hap në hartë" nga detajet e kërkesës; "Shiko rrugën" te ftesa e pacientit.
- **Mjeku (Faza 8 e promptit të hartës, 18.12.2026):** skeda "Harta" (e njëjta hartë dhe rrugë si te infermierja), "Hap në hartë" te eskalimi, te kartela e pacientit dhe direkt te lista "Pacientët" (edhe për infermieren). "Prapa" kthehet te ekrani nga u hap. Vetëm ndryshime në aplikacion: RPC-të e hartës e lejonin tashmë rolin `DOCTOR`. Pa vendndodhje live të stafit.
- **Nuk është sistem evakuimi** dhe nuk zëvendëson sinjalistikën e spitalit. Brenda ndërtesës: pa GPS, BLE, Wi-Fi ose NFC (GPS-i jashtë, deri te hyrja, vjen me M31).
- **Testet:** T53–T56 (spitalet fiktive A, B, C dhe grafi DEMO).

### M31: GPS vetëm jashtë, deri te hyrja e spitalit (18.12.2026)

Kërkesë e ekipit më 18.12.2026 ("lidhe me GPS"), miratuar si "Po, nise lokalisht": GPS-i vetëm jashtë, `expo-location` si varësi e re, migrimi M31. **Aplikuar në prove** (`ldfelmxvlsnlhdvcnuwn`) më 18.12.2026 ("Po, aplikoje") dhe i regjistruar në `supabase_migrations.schema_migrations`; asnjë hyrje nuk ka ende koordinata. **Jo** në projektin e ekipit.

- **Pse vetëm jashtë:** GPS-i i telefonit brenda ndërtesës nuk e di katin dhe gabon 10–50 m. Brenda, pikënisja mbetet QR-ja te dera ose zgjedhja me dorë (M30).
- **Koordinatat e hyrjeve:** `harta_nyjet` merr `gps_lat`, `gps_lng`, `gps_saktesia_m`, `gps_matur_me`, vetëm për nyjet `HYRJE`, të plota ose aspak (kufizimi `hn_gps`). I mat administratori te hyrja reale me `vendos_gps_te_hyrjes` (vetëm në draft, pasaktësia ≤ 50 m, shkruhet në auditim) dhe i heq me `hiq_gps_te_hyrjes`. Drafti i ri i trashëgon (trigger-i `m31_trashego_gps`). Asnjë koordinatë DEMO ose e sajuar.
- **Leximi:** `hyrjet_e_spitalit()` kthen vetëm hyrjet me koordinata të versioneve të publikuara; pacienti sheh vetëm hyrjet "për të gjithë", jo hyrjet e stafit. `anon` nuk ka qasje. `koordinatat_e_hyrjeve(versioni)` vetëm për administratorin.
- **Vendndodhja e përdoruesit nuk dërgohet në server:** telefoni e krahason vetë me hyrjet. Nuk ka asnjë tabelë për pozicionin e përdoruesve (T57 e kontrollon).
- **Aplikacioni:** karta "Deri te hyrja e spitalit" te Harta (stafi) dhe te rruga e ftesës (pacienti). GPS-i niset vetëm me butonin dhe me lejen e telefonit ("vetëm kur përdoret"; vendndodhja në sfond është e bllokuar në `app.json`), dhe ndalet me butonin ose kur mbyllet ekrani. Tregon hyrjen më të afërt (ose atë që zgjedh përdoruesi; pa shkallë: vetëm hyrjet e aksesueshme), distancën, drejtimin (sipas busullës së telefonit; në web nga veriu), "Je pranë hyrjes" brenda pasaktësisë, dhe "sinjal i dobët" mbi ±40 m. Lidhja "Hap në aplikacionin e hartave" mbart vetëm hyrjen si destinacion.
- **Ndërtuesi:** te nyja "Hyrje", seksioni "GPS i hyrjes" me "Mat këtu (te hyrja)".

### M32: kërkesa urgjente me vend të konfirmuar (18.12.2026)

Faza 8 e promptit të hartës ("emergency notifications with confirmed location"), nisur pas zgjedhjes "Të dyja: commit, pastaj njoftimet". Aplikuar në prove (`ldfelmxvlsnlhdvcnuwn`) më 18.12.2026 me miratim ("Po, aplikoje") dhe regjistruar te `schema_migrations`. **Nuk është aplikuar** në projektin e ekipit.

- `service_requests` merr `vendi_lokacioni_id`, `vendi_burimi` (`DHOMA_E_CAKTUAR` ose `QR`) dhe `vendi_konfirmuar_me` (kufizimi `sr_vendi`: QR kërkon vend dhe kohë).
- `pacienti_kerkon_ndihme_urgjente()` (M15) ruan rrjedhën e njëjtë dhe shton vendin: QR-ja e pacientit nga 15 minutat e fundit (e paskaduar), përndryshe dhoma e shtratit nga pranimi.
- `konfirmo_vendin_e_urgjences(kodi)`: vetëm pacienti, vetëm për kërkesën e vet urgjente të hapur; shënohet në historikun e kërkesës.
- Klienti nuk e ndryshon vendin direkt (pa të drejtë UPDATE). Asgjë nga GPS; njoftimi push mbetet i përgjithshëm, pa vend.
- Aplikacioni: te detajet e kërkesës dhe te eskalimi del "Vendi: …" me burimin ("dhoma e shtratit, jo pozicion live" ose "konfirmuar me QR në HH:MM") dhe "Hap në hartë" kur vendi është dhomë. Te pacienti, pas "Kërko ndihmë tani": "Nuk je në shtrat? Shkruaj kodin nën QR-në…".

### M33: recepsioni i klinikës (20.12.2026)

Kërkesë e ekipit: recepsionisti si ndërlidhje mes pacientit, mjekut dhe arkës, kryesisht për klinikë private. Migrimi: `20270111000000_m33_recepsioni.sql`. **Aplikuar në prove më 20.12.2026 (bashkë me seed-in DEMO); jo në projektin e ekipit.** Llogaria `recepsionist1@test.hf` u krijua dhe mori rolin RECEPTIONIST nga seed-i.

- **Roli `RECEPTIONIST`:** regjistron pacientë (emri, telefoni, datëlindja), cakton, zhvendos dhe anulon terminë, shënon mbërritjen (numri i radhës), e dërgon pacientin te mjeku dhe regjistron pagesën. Nuk ka qasje në kartela, raporte, terapi, kërkesa kujdesi ose mesazhe. Roli jepet nga administratori dhe nuk kërkon licencë nga Oda.
- **Tabelat:** `klientet_e_klinikes`, `sherbimet_e_klinikes`, `vizitat_e_klinikes`, `pagesat_e_klinikes`. Klienti nuk shkruan direkt në to; çdo veprim bëhet me RPC (`recepsioni_*`, `vizita_veprim`) me kontroll roli në server.
- **Kalendari i mjekut është i përbashkët:** terminet e spitalit dhe të klinikës nuk mbivendosen (trigger `m33_pa_perplasje`); `oret_e_lira` i sheh të dyja.
- **Mjeku** sheh vetëm vizitat e veta të ditës (`mjeku_vizitat_e_klinikes`): "Thirr" dhe "Përfundo vizitën".
- **Pagesa vetëm regjistrohet** (kesh, kartelë në POS-in e klinikës, transfer, sigurim). Aplikacioni nuk procedon kartela, nuk ruan numra kartelash dhe **nuk lëshon kupon fiskal**. Pagesa nuk fshihet: anulohet me arsye dhe hyn në auditim.
- **Klinikë private ose institucion publik** (`vendos_institucionin`, vetëm administratori): në institucion publik vizitat e reja janë pa pagesë dhe arka fshihet.
- **Çmimet** vendosen nga administratori ("Klinika dhe çmimet"). Pesë shërbimet në `seed/m33-01-recepsioni-demo.sql` janë **DEMO**; ndryshimi i një shërbimi nga administratori e heq shenjën.
- Seed-i kërkon llogarinë sintetike `recepsionist1@test.hf`, e krijuar më parë te Authentication.

### M34: drejtimi i kërkesave dhe "Kërko mjekun" (20.12.2026)

Migrimi: `20270112000000_m34_drejtimi_dhe_mjeku.sql`. **Aplikuar në prove më 20.12.2026; jo në projektin e ekipit** (kërkon miratim; aplikohet pas M33).

- **Fusha:** `hospitalizimet.fusha` e vendos stafi (`cakto_fushen_e_pacientit`); pa të përdoret specialiteti i mjekut të caktuar. Nuk nxirret nga diagnoza. Specialitete të reja: `gastroenterologji`, `oftalmologji`. `cakto_specialitetin`: specialitetin e mjekut e ndryshon vetëm administratori; hyn në auditim.
- **Drejtimi (`service_requests.drejtuar_per`)**, i vendosur në server: urgjente → të gjitha; infermierja e caktuar dhe në shërbim → `PERSONI`; infermieret e fushës → `FUSHA`; ndryshe → `TE_GJITHE`. Njoftimi push shkon te i njëjti adresim.
- **Askush nuk mbetet pa përgjigje:** kërkesa e papranuar del te të gjitha pas 15 minutash, ose sapo personi del jashtë shërbimit. Kryeinfermierja i sheh të gjitha. Pas 15 minutash **nuk dërgohet push i dytë**.
- **"Kërko mjekun":** `pacienti_mjeket` kthen emrin, specialitetin, repartin dhe disponueshmërinë që mjeku e vendos vetë; **jo vendndodhje live**. Kërkesa (`kerkesat_per_mjekun`) shkon te një mjek ose te mjekët e një fushe. Mjeku: "Merre", "U krye", "Nuk mundem" / "Ktheja fushës". Përgjigjen dhe arsyen i sheh pacienti. Shkarkimi i anulon kërkesat e hapura.
- **Recepsioni:** `recepsioni_klienti` kthen pagesat e secilës vizitë. Grafikët llogariten nga vizitat e ditës, pa librari të re.
- Pacienti që lidhet me telefon të ri nuk i sheh kërkesat e dërguara nga telefoni i vjetër (si te M10).
- M10 dhe M17 morën `DROP FUNCTION IF EXISTS` për dy funksione që M34 i zgjeron, që zinxhiri të aplikohet dy herë.
- Testet: T60 (drejtimi), T61 (kërkesat për mjekun), T62 (historiku me pagesa).

### M35: barnatorja e spitalit (20.12.2026)

Migrimi: `20270113000000_m35_barnatorja.sql`, seed-i: `seed/m35-01-barnatorja-demo.sql`. **Aplikuar në prove më 21.12.2026 (migrimi dhe seed-i DEMO); jo në projektin e ekipit** (kërkon miratim; aplikohet pas M34). Llogaria `farmacist1@test.hf` nuk ekziston ende në prove: pasi të krijohet te Authentication, seed-i ekzekutohet përsëri dhe i jep rolin dhe licencën DEMO.

- **Roli `PHARMACIST`** me licencë nga `ODA_E_FARMACISTEVE` (`_m22_oda_e_rolit`, `lp_oda_valid`). Pa licencë të vlefshme, çdo RPC e barnatores kthen 42501.
- **`furnizimet_e_terapise`:** një rresht për çdo urdhër aktiv (trigger `_m35_pas_urdhrit`). Statuset: E kërkuar → Në përgatitje → Gati → Dërguar → Marrë, ose Nuk ka (me arsye) / Anuluar. Vetëm një furnizim i hapur për urdhër. Ndërprerja e urdhrit dhe shkarkimi (`_m35_pas_shkarkimit`) anulojnë furnizimet e padërguara.
- **Barnatorja:** `barnatorja_radha` (preparati, doza, rruga, dhoma, shtrati, kodi, mjeku; pa raporte dhe pa emra pacientësh), `barnatorja_vepro` (PERGATIT, GATI, DERGO, NUK_KA). Te "Gati" mund të zgjidhet barna nga stoku me sasi; "Dërgo" e ul stokun dhe regjistron lëvizjen.
- **Stoku DEMO:** `barnat_e_stokut` dhe `levizjet_e_stokut` (vetëm shtim). `barnatorja_stoku`, `barnatorja_ruaj_barnen`, `barnatorja_ndrysho_sasine` (me arsye, jo nën 0), `barnatorja_levizjet`. Ndryshimi i një barne nga barnatorja e heq shenjën DEMO. Nuk është katalog barnash: pa sugjerime, pa alergji, pa ndërveprime.
- **Infermierja dhe mjeku:** `furnizimet_e_hospitalizimit` (vetëm me qasje te pacienti, `_m11_qasja`), `konfirmo_marrjen_e_barnave` (infermierja, vetëm nga Dërguar), `kerko_furnizim_perseri` (urdhër aktiv, pacient i shtruar, pa furnizim të hapur).
- **RLS:** klienti nuk shkruan në asnjë tabelë; `furnizimet_e_terapise` lexohet vetëm nga barnatorja e licencuar (për Realtime). Tabela është në `supabase_realtime`.
- **Push:** "Barnatorja: Një urdhër terapie pret përgatitjen." te barnatoret në shërbim; "Barnat për një pacient janë dërguar në repart." dhe "Një urdhër terapie nuk mund të plotësohet tani." te infermieret dhe mjeku. Pa emra, kode, dhoma ose barna.
- **Administratori:** licencat te grupi "Oda e Farmacistëve", numri i barnatoreve dhe gjendja e barnatores te pasqyra, roli `PHARMACIST` te ndryshimi i rolit.
- Seed-i: 6 barna DEMO (vetëm kur tabela është bosh) dhe llogaria sintetike `farmacist1@test.hf` me licencë DEMO, nëse llogaria ekziston te Authentication.
- Testet: T63; T13 përfshin tabelën e re në Realtime.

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
   - Pastaj aplikohen vetëm `20261215000000_m7_siguria_pilotit.sql`, `20261216000000_m8_anulimi.sql`, `20261217000000_m9_realtime.sql`, `20261218000000_m10_pacienti.sql`, `20261219000000_m11_kartela.sql`, `20261220000000_m12_k1b.sql`, `20261221000000_m13_lokacionet_ftesat.sql`, `20261222000000_m14_skanimi_qr.sql`, `20261223000000_m15_dokumentimi_pastrimi_urgjenca_push.sql` dhe `20261224000000_m16_pergjigjja_dhomat.sql`, sipas këtij rendi. Struktura e spitalit nuk krijohet nga migrimi: për demo ekzekutohet `seed/m13-01-lokacionet-demo.sql`; për spital real duhen të dhënat e tij (me aprovim).
   - Në fund kontrollohen pyetjet më lart dhe hyrja e tre roleve në aplikacion.

## Njoftimet push (N3): hapat në cloud

Të gjithë hapat më poshtë janë veprime në cloud dhe **kërkojnë aprovim të veçantë**. Asnjëri nuk është bërë.

1. **Projekti Expo:** `cd mobile` → `npx eas-cli init`. Kjo shton `extra.eas.projectId` në `app.json`; pa të, aplikacioni nuk regjistron asnjë pajisje.
2. **Development build:** push nuk punon në Expo Go për Android. Duhet `eas build --profile development`. Për Android duhen kredencialet FCM; për iOS, llogari Apple Developer me çelës APNs.
3. **Funksioni:**
   - `supabase functions deploy dergo-njoftimet --no-verify-jwt` (thirrësi verifikohet me sekretin, jo me JWT).
   - `supabase secrets set WEBHOOK_SECRET=<vlerë e gjatë e rastësishme>`.
   - Opsionale: `EXPO_ACCESS_TOKEN`, nëse në Expo aktivizohet "Enhanced push security".
4. **Database Webhook** (Supabase → Database → Webhooks):
   - `INSERT` në `public.njoftimet_push` → HTTP POST te funksioni;
   - header-i `x-webhook-secret: <e njëjta vlerë>`.
   - Funksioni nuk i beson përmbajtjes së webhook-ut: merr vetë njoftimet në pritje.
5. **Kontrolli:**
   - `select count(*) filter (where derguar_me is null and gabimi is null) from njoftimet_push;` duhet të mbetet afër 0;
   - `gabimi` tregon arsyen e dështimit (p.sh. `DeviceNotRegistered`, `skaduar`).

Push mund të vonohet ose të mos arrijë (telefoni pa rrjet, leja e refuzuar). Prandaj nuk zëvendëson zilen e shtratit ose sistemin e thirrjeve.
