# INVENTARI_DHE_RRJEDHAT — HospitalFlow One

Përgatitur: 17.12.2026, branch `feature/hospitalflow-one-smart-clinical-mobile` (HEAD `e1610af`).
Burimi: leximi i kodit (`supabase/migrations/*.sql`, `supabase/functions/*`, `mobile/src`), testi i databazës `supabase/tests/10_rls_rpc_test.sql` dhe evidenca e regjistruar te `PROGRES.md` dhe `docs/smart/TEST_EVIDENCE.md`. Asgjë nuk u ekzekutua për këtë dokument.

Shënim: gjatë leximit, në working tree ishin ndryshime të pa-commit-uara nga një punë paralele: migrimi i ri `20270103000000_m25_radha_dimensionet.sql`, një rresht i ndryshuar te `m24` dhe grupi **T48** te testi. Ato përmenden, por nuk kanë evidencë runtime.

## Legjenda

**Statuset** (rregull i rreptë):

- **VERIFIED**: ka test DB **dhe** test runtime (shfletues ose telefon) të regjistruar.
- **IMPLEMENTED BUT UNVERIFIED**: kodi dhe RPC ekzistojnë, por mungon njëra anë e evidencës. Për veçoritë native (push, kamera, biometria, dridhja, fotoja, printimi): **(native)**.
- **PARTIAL**: mungon një pjesë e sjelljes së përshkruar (thuhet cila).
- **DEMO ONLY**: vlera ose sjellje e shënuar `demo = true` / DEMO (M18, M19, M22).
- **MISSING**, **BLOCKED**, **OUT OF SCOPE**.

**Shkurtimet e autorizimit:**

- `R(...)` = `_m5_kerko_rolin(rolet)` (m23:60): roli duhet të jetë në listë, llogaria jo e çaktivizuar, licenca e Odës e vlefshme për DOCTOR/NURSE/HEAD_NURSE.
- `Q(...)` = `_m11_kerko_qasjen(hospitalizimi, rolet)` (m11:47): `R(...)` + `_m11_qasja` + hospitalizimi `AKTIV`.
- `qasja` = `_m11_qasja` (m22:142): NURSE/HEAD_NURSE kanë qasje në **çdo** hospitalizim; DOCTOR vetëm kur është anëtar aktiv i `ekipi_i_kujdesit`.
- `tsh` = `task_status_history`.

**Referencat e migrimeve:** `m5:493` = `supabase/migrations/20261125000000_m5_motori_kerkesave.sql`, rreshti 493; po ashtu `m6`, `m7`, `m10`…`m25` sipas numrit të milestone-it në emër të skedarit.

**Evidenca runtime:**

| Kodi | Burimi |
|---|---|
| R1 | `PROGRES.md` §"Testimi i butonave: pacienti dhe infermierja (16.12.2026)" (shfletues 375 px, projekti `prove`) |
| R2 | `PROGRES.md` §"Ridizajnimi sipas feedback-ut (04.12.2026)" (web) |
| R3 | `PROGRES.md` §"Testimi" (M5, 27.11.2026, telefon) |
| R4 | `TEST_EVIDENCE.md` §"Baseline para SMART-02" (shfletues, admini) |
| R5 | `TEST_EVIDENCE.md` §"SMART-02, raundi 2" (shfletues, mjek1) |
| R6 | `TEST_EVIDENCE.md` §"UX04 (pjesa 1)" (shfletues, mjek1) |
| R7 | `TEST_EVIDENCE.md` §"UX04 (pjesa 2)" (shfletues, infermier1) |
| R8 | `PROGRES.md` §"M2 - Krijimi i kërkesës" (telefon, 27.11.2026) |

Shtigjet e ekraneve janë nën `mobile/src/`.

---

## 1. Inventari i funksionaliteteve

### 1.1 Hyrja, llogaria, platforma

| ID | Moduli | Roli | Ekrani | Operacioni backend | Tabelat | Autorizimi | Teste DB | Evidenca runtime | Statusi |
|---|---|---|---|---|---|---|---|---|---|
| F-001 | Faqja hyrëse publike | pa kyçje | `components/auth/FaqjaHyrese.tsx` | — | — | — (pa të dhëna spitali) | — | — | IMPLEMENTED BUT UNVERIFIED (pa evidencë të regjistruar) |
| F-002 | Hyrja me email + zgjedhja e rolit | stafi | `app/hyrja.tsx`, `components/auth/LoginScreen.tsx`, `components/auth/rolet.ts` | Supabase Auth; `roli_im`, `llogaria_ime` | `user_roles` | trigger `assign_default_role` jep PATIENT; `roli_im` = NULL pa licencë ose i çaktivizuar; klienti mbyll sesionin kur roli s'përputhet | T02, T03, T04, T45, T46 | R2 "Zgjedhja e rolit + refuzimi" Passed (web) | VERIFIED |
| F-003 | Pacienti pa email + lidhja me kod | PATIENT | `features/pacienti/PacientiApp.tsx` | `lidhu_me_kodin` | `kodet_e_lidhjes`, `lidhjet_e_pacientit`, `tentativat_e_lidhjes` | `R(PATIENT)`; kod hash, 10 min, një përdorim; 5 tentativa / 15 min | T15 | R1 "Lidhu (bosh, i paplotë, i gabuar, i saktë)" | VERIFIED |
| F-004 | Dalja | të gjithë | `session/dalja.ts`, `providers/sesioni.tsx` | `hiq_pajisjen` | `pajisjet_push` | vetëm token-i i vet | T38 | R3 Passed (27.11, para ridizajnit); R1 "Butoni Dil" Not Tested | IMPLEMENTED BUT UNVERIFIED (evidenca e fundit Not Tested) |
| F-005 | Dalja pas 60 min larg / rifreskimi | të gjithë | `providers/sesioni.tsx` | Supabase Auth | — | klient | — | R2 "Rifreskimi pas hyrjes" Passed; 60 min: pa evidencë | IMPLEMENTED BUT UNVERIFIED |
| F-006 | Licenca e Odës në hyrje | DOCTOR, NURSE, HEAD_NURSE | `app/index.tsx` | `licenca_ime`; `_m22_licenca_vlen` brenda `R(...)` | `licencat_profesionale` | çdo RPC i stafit kontrollon licencën | T45 | R4: "Android fizik për M22–M23 Not Tested" | IMPLEMENTED BUT UNVERIFIED |
| F-007 | Llogaria e çaktivizuar | stafi | `app/index.tsx` | `llogaria_ime`; `R(...)` | `llogarite_e_caktivizuara` | 42501 në RPC | T46 | — | PARTIAL: disa politika RLS nuk e kontrollojnë (Gjetja 1) |
| F-008 | Gjuha (14) dhe tema | të gjithë | `i18n/ZgjedhesiGjuhes.tsx`, `tema/` | — | — | — | — (Jest i18n) | R5 "Gjuha si listë…" Passed; R1 "gjuha sq ↔ en, tema" | PARTIAL: 12 gjuhë me përkthim automatik pa rishikim nga folës amtarë (A7) |
| F-009 | Kyçja me biometri | të gjithë | `providers/kycja.tsx` | — | — | lokale | — | `PROGRES.md` §M21: Not Tested | IMPLEMENTED BUT UNVERIFIED (native) |
| F-010 | Puna pa lidhje (banner, bllokimi i veprimeve) | të gjithë | `providers/lidhja.tsx`, `errors/gabimiIServerit.ts` | — | — | klient | — (Jest `gabimiIServerit`) | `TEST_EVIDENCE.md` UX-S0 R-03: shfletues Not Tested | IMPLEMENTED BUT UNVERIFIED |
| F-011 | Regjistrimi i pajisjes për push | stafi, PATIENT | `features/njoftimet/push.ts` | `regjistro_pajisjen`, `hiq_pajisjen` | `pajisjet_push` | `auth.uid()` jo NULL; maks. 5 token | T38 | `PROGRES.md` §M15: Not Tested | IMPLEMENTED BUT UNVERIFIED (native) |
| F-012 | Dërgimi i push | sistemi | `supabase/functions/dergo-njoftimet/index.ts` | `merr_njoftimet_per_dergim`, `raporto_dergimin_push` | `njoftimet_push`, `pajisjet_push` | vetëm `service_role` (m15:1017–1019) | T38 | `PROGRES.md` §M15: pa deploy, pa webhook | IMPLEMENTED BUT UNVERIFIED (native) |
| F-013 | Hapja e ekranit nga njoftimi / link-u | të gjithë | `features/njoftimet/push.ts`, `app/ftesa/[id].tsx`, `app/vend/[kodi].tsx` | RPC-ja e ekranit | — | njoftimi mbart vetëm `lloji` + uuid; ekrani lexon me RPC | T38 (teksti pa të dhëna) | `PROGRES.md` §M7–M14: link Not Tested | IMPLEMENTED BUT UNVERIFIED (native) |
| F-014 | Dridhja e butonave | të gjithë | `hooks/prekja.ts` | — | — | — | — | — | IMPLEMENTED BUT UNVERIFIED (native) |

### 1.2 Kërkesat e kujdesit (M5, M7, M8, M17, M24)

| ID | Moduli | Roli | Ekrani | Operacioni backend | Tabelat | Autorizimi | Teste DB | Evidenca runtime | Statusi |
|---|---|---|---|---|---|---|---|---|---|
| F-020 | Kërkesë e re nga stafi | NURSE, HEAD_NURSE, DOCTOR, ADMIN | `features/kujdesi/KerkeseERe.tsx` | `krijo_kerkese` | `service_requests`, `tsh` | `R(NURSE,HEAD_NURSE,DOCTOR,ADMIN)`; etiketa e pacientit injorohet; idempotencë | T02, T03, T05 | R1 "+ Kërkesë e re me validim" | VERIFIED |
| F-021 | Pranimi | NURSE, HEAD_NURSE | `features/kujdesi/DetajetEKerkeses.tsx` | `prano_kerkesen` | `service_requests`, `tsh` | `R(NURSE,HEAD_NURSE)`; UPDATE atomik `PENDING` + `infermieri_id IS NULL` | T06 | R1 "Prano" | VERIFIED |
| F-022 | Fillimi | NURSE, HEAD_NURSE | idem | `fillo_kerkesen` | idem | `infermieri_id = uid`; nga ACCEPTED/FOLLOW_UP | T07 | R1 "Fillo" | VERIFIED |
| F-023 | Përfundimi | NURSE, HEAD_NURSE | idem | `perfundo_kerkesen` | idem | `infermieri_id = uid`; IN_PROGRESS; pa eskalim të hapur | T07 | R1 "Përfundo" | VERIFIED |
| F-024 | Eskalimi te mjeku | NURSE, HEAD_NURSE | idem | `eskalo_te_mjeku`, `mjeket_e_disponueshem` | `task_escalations` | `infermieri_id = uid`; IN_PROGRESS; mjeku: vetëm `role = DOCTOR` (m5:493) | T07, T45 | R1 "Eskalo" | VERIFIED (shih Gjetjen 3) |
| F-025 | Konfirmimi i përgjigjes së mjekut | NURSE, HEAD_NURSE | idem | `infermieri_konfirmon` | `response_acknowledgments`, `task_escalations` | `eskalimi.infermieri_id = uid`; RESPONDED | T07, T48* | R7: vetëm banneri "Mjeku u përgjigj"; konfirmimi jo | IMPLEMENTED BUT UNVERIFIED |
| F-026 | Anulimi me arsye | NURSE, HEAD_NURSE, DOCTOR, ADMIN | idem, `features/kujdesi/anulimi.ts` | `anulo_kerkesen` | `service_requests`, `tsh` | krijuesi (PENDING), infermierja e caktuar, ose HEAD_NURSE; jo me eskalim të hapur; arsye 3–300 | T11 | `PROGRES.md` §M7–M14: Not Tested | IMPLEMENTED BUT UNVERIFIED |
| F-027 | Radha e unifikuar e infermieres | NURSE, HEAD_NURSE | `features/smart/RadhaEInfermieres.tsx` | `radha_ime` | `service_requests`, `detyrat_e_kujdesit` | `R(NURSE,HEAD_NURSE)`; PENDING e të gjithëve + të miat | T47, T48* | R7 Passed | VERIFIED (dimensionet M25*: pa evidencë runtime) |
| F-028 | Ricaktimi i kërkesës | HEAD_NURSE | `features/kujdesi/Ricaktimi.tsx`, `DetajetEKerkeses.tsx` | `ricakto_kerkesen`, `infermieret_per_ricaktim` | `service_requests`, `tsh`, `njoftimet_push` | `R(HEAD_NURSE)`; marrësja infermiere me licencë; ACCEPTED/IN_PROGRESS/FOLLOW_UP | T40 | — | IMPLEMENTED BUT UNVERIFIED |
| F-029 | Afatet e eskalimit + kërkesat me vonesë | HEAD_NURSE, ADMIN (lista edhe NURSE) | `features/kartela/Eskalimi.tsx`, `features/admin/KreuIAdminit.tsx` | `rregullat_e_eskalimit_lista`, `vendos_rregullin_e_eskalimit`, `kerkesat_e_vonuara` | `rregullat_e_eskalimit`, `auditimi_admin` | shkrimi `R(HEAD_NURSE,ADMIN)`; 5–720 min | T25, T41 | — | DEMO ONLY (seed `m18-01`, `demo = true`; vetëm shfaq, nuk thërret askënd) |

\* T48 dhe M25 janë të pa-commit-uara në working tree.

### 1.3 Pacientët e shtruar dhe kartela (M10–M12)

| ID | Moduli | Roli | Ekrani | Operacioni backend | Tabelat | Autorizimi | Teste DB | Evidenca runtime | Statusi |
|---|---|---|---|---|---|---|---|---|---|
| F-030 | Pranimi i pacientit në shtrat | NURSE, HEAD_NURSE | `features/pacienti/PacientetEShtruar.tsx` | `prano_pacientin` | `pacientet`, `hospitalizimet`, `ekipi_i_kujdesit` | `R(NURSE,HEAD_NURSE)`; kod pa emër; një hospitalizim aktiv për pacient dhe shtrat | T14 | R1 "pranimi" | VERIFIED |
| F-031 | Caktimi i mjekut | NURSE, HEAD_NURSE | idem | `cakto_mjekun` | `ekipi_i_kujdesit` | `R(NURSE,HEAD_NURSE)`; hospitalizim AKTIV; mjeku: vetëm `role = DOCTOR` (m10:297); pa kontroll ekipi | T14, T18 | R1 "Cakto mjekun" | VERIFIED (shih Gjetjet 3, 5) |
| F-032 | Kodi i lidhjes për telefonin | NURSE, HEAD_NURSE | idem | `krijo_kodin_e_lidhjes` | `kodet_e_lidhjes` | `R(...)`; AKTIV; kodi i mëparshëm skadon | T14, T15 | R1 "kodi për telefonin" | VERIFIED |
| F-033 | Lista e pacientëve | NURSE, HEAD_NURSE, DOCTOR | idem | `pacientet_e_shtruar` | `hospitalizimet`, `ekipi_i_kujdesit` | DOCTOR: vetëm ku është mjek i ekipit; infermieret: të gjithë | T17 | R1 skeda "Pacientët" | VERIFIED |
| F-034 | Shkarkimi | NURSE, HEAD_NURSE | idem | `shkarko_pacientin` + trigger-at `m11/m12/m13/m15/m16_pas_shkarkimit` | `hospitalizimet`, `lidhjet_e_pacientit`, `ekipi_i_kujdesit`, `service_requests`, `detyrat_e_kujdesit`, `ftesat_e_lokacionit`, `urdhrat_e_terapise`, `kerkesat_pastrimit` | `R(NURSE,HEAD_NURSE)`; AKTIV; pa kontroll ekipi | T17, T22, T32, T38, T39 | — | IMPLEMENTED BUT UNVERIFIED (shih Gjetjen 11) |
| F-040 | Kartela e pacientit | NURSE, HEAD_NURSE, DOCTOR | `features/kartela/KartelaEPacientit.tsx` | `kartela_e_pacientit`, `kerkesat_e_hospitalizimit` | shumë tabela (lexim) | `R(...)` + `qasja` | T18, T21, T22 (`kerkesat_e_hospitalizimit`: pa test) | R1 "Kartela"; R6 "Hap pacientin" (mjek1) | VERIFIED |
| F-041 | Historiku i pacientit | NURSE, HEAD_NURSE, DOCTOR | idem | `historiku_i_pacientit` | `tsh`, `detyrat_historia`, `mesazhet_e_kujdesit`, `shenjat_vitale` | `qasja` | T18, T21 | R1 "Historiku" | PARTIAL: shënimet infermierore nuk përfshihen (`PROGRES.md` §Testimi i butonave, Vërejtje) |
| F-042 | Detyrë e re | NURSE, HEAD_NURSE, DOCTOR | idem | `krijo_detyren` | `detyrat_e_kujdesit`, `detyrat_historia` | `Q(...)`; `caktuar_te` vetëm infermiere me licencë; afati jo në të kaluarën | T19, T26 | R1 "Detyrat (afatet)" nuk e thotë qartë krijimin | IMPLEMENTED BUT UNVERIFIED |
| F-043 | Pranimi dhe mbyllja e detyrës (U krye / Nuk u krye) | NURSE, HEAD_NURSE | idem, `features/kartela/RadhaEDetyrave.tsx` | `prano_detyren`, `mbyll_detyren` | idem | `qasja`; i caktuari/pranuesi ose HEAD_NURSE; NUK_U_KRYE kërkon arsye 3–300 | T19, T24, T36 | R1 "Prano → U krye"; R7 "Nuk u krye" u ruajt në server | VERIFIED (shih Gjetjen 4) |
| F-044 | Anulimi i detyrës | NURSE, HEAD_NURSE, DOCTOR | `KartelaEPacientit.tsx` | `anulo_detyren` | idem | krijuesi ose HEAD_NURSE | T19 | — | IMPLEMENTED BUT UNVERIFIED |
| F-045 | Radha e detyrave | NURSE, HEAD_NURSE | `RadhaEDetyrave.tsx` | `radha_e_detyrave`, `gjenero_kontrollet` | idem | `R(NURSE,HEAD_NURSE)`; të gjitha detyrat e hapura të spitalit | T19, T22 | R1 "Detyrat: statusi im, filtrat" | VERIFIED |
| F-046 | Ricaktimi i detyrës | HEAD_NURSE | `RadhaEDetyrave.tsx` | `ricakto_detyren` | idem, `njoftimet_push` | `R(HEAD_NURSE)`; marrësja me licencë | T40 | — | IMPLEMENTED BUT UNVERIFIED |
| F-047 | Kontrollet e përsëritura ("çdo N orë") | NURSE, HEAD_NURSE, DOCTOR | `KartelaEPacientit.tsx` | `krijo_kontrollin_e_perseritur`, `gjenero_kontrollet`, `ndalo_kontrollin` | `kontrollet_e_perseritura`, `detyrat_e_kujdesit` | `Q(...)` / `qasja` | T24 | — | PARTIAL: pa punë në sfond; detyra e radhës krijohet vetëm kur hapet kartela ose "Detyrat" (Gjetja 9) |
| F-048 | Mesazh mjek ↔ infermiere | NURSE, HEAD_NURSE, DOCTOR | `KartelaEPacientit.tsx` | `dergo_mesazh` | `mesazhet_e_kujdesit` | `Q(...)`; kërkesa/detyra e lidhur e të njëjtit pacient | T20, T22 | R1 "Komunikimi" | VERIFIED (pa push te marrësi) |
| F-049 | Konfirmimi i mesazhit | NURSE, HEAD_NURSE, DOCTOR | idem | `konfirmo_mesazhin` | idem | `qasja`; vetëm pala tjetër | T20 | — | IMPLEMENTED BUT UNVERIFIED |
| F-050 | Shenjat vitale | NURSE, HEAD_NURSE | idem | `regjistro_shenjat` | `shenjat_vitale` | `Q(NURSE,HEAD_NURSE)`; ≤ 24 h; kufij fizikë | T21 | R1 "Shenjat vitale" | VERIFIED |
| F-051 | Shënimet infermierore | NURSE, HEAD_NURSE | idem | `shkruaj_shenimin` | `shenimet_infermierore` | `Q(NURSE,HEAD_NURSE)`; pa redaktim | T23 | R1 "Shënimet" | VERIFIED |
| F-052 | "Kërko asistencë" nga kartela | NURSE, HEAD_NURSE, DOCTOR | idem | `kerko_asistence` | `service_requests`, `tsh` | `Q(...)`; idempotencë | T26 | — | IMPLEMENTED BUT UNVERIFIED |
| F-053 | Disponueshmëria ("Në vizitë", "Jashtë shërbimit" …) | NURSE, HEAD_NURSE, DOCTOR | `features/kartela/Disponueshmeria.tsx`, `features/smart/KreuIMjekut.tsx` | `vendos_disponueshmerine`, `disponueshmeria_ime` | `disponueshmeria` | `R(...)`; vetëm statusi i vet | T21, T40, T47 | R1 "statusi im"; R5 zgjedhësi | VERIFIED |
| F-054 | Dorëzimi i ndërrimit: drafti dhe konfirmimi | NURSE, HEAD_NURSE | `features/kartela/DorezimiINderrimit.tsx` | `draft_i_dorezimit`, `konfirmo_dorezimin` | `dorezimet_e_nderrimit` | `R(NURSE,HEAD_NURSE)`; fillimi ≤ 16 h | T22 | R1 "Dorëzimi i ndërrimit" | VERIFIED |
| F-055 | Dorëzimi: pranimi nga infermierja tjetër | NURSE, HEAD_NURSE | idem | `dorezimet_e_hapura`, `prano_dorezimin` | `dorezimet_e_nderrimit`, `ekipi_i_kujdesit`, `detyrat_e_kujdesit`, `detyrat_historia` | `R(...)`; jo dorëzuesi; pa marrës të caktuar | T22 | — | IMPLEMENTED BUT UNVERIFIED (shih Gjetjen 10) |
| F-056 | "Ka nevojë për shoqërim" | NURSE, HEAD_NURSE (lexim edhe DOCTOR) | `KartelaEPacientit.tsx` | `vendos_shoqerimin`, `shoqerimi_i_pacientit` | `hospitalizimet` | `Q(...)` | T31 | `TEST_EVIDENCE.md` UX04 p3: Switch në web Failed (madhësia); native Not Tested | IMPLEMENTED BUT UNVERIFIED |
| F-057 | "Kërko pastrimin" nga kartela | NURSE, HEAD_NURSE, DOCTOR | idem | `kerko_pastrimin` | `kerkesat_pastrimit` | `R(...)` + `Q(...)` kur jepet hospitalizimi; pa dyfishim për dhomën | T37 | — | IMPLEMENTED BUT UNVERIFIED |

### 1.4 Mjeku: kreu, eskalimet, dokumentimi, terminet (M5, M6, M15, M24)

| ID | Moduli | Roli | Ekrani | Operacioni backend | Tabelat | Autorizimi | Teste DB | Evidenca runtime | Statusi |
|---|---|---|---|---|---|---|---|---|---|
| F-060 | Kreu i mjekut | DOCTOR | `features/smart/KreuIMjekut.tsx` | `mjeku_kreu` | `task_escalations`, `detyrat_e_kujdesit`, `raportet_mjekesore`, `appointments`, `ekipi_i_kujdesit` | `R(DOCTOR)`; vetëm të dhënat e veta; periudhë ≤ 2 ditë | T47 | R5, R6 | VERIFIED |
| F-061 | Lista e eskalimeve | DOCTOR | `features/kujdesi/MjekuHome.tsx` | lexim direkt (RLS `m5_te_leximi`, `m5_sr_leximi`) | `task_escalations`, `service_requests` | RLS `mjeku_id = uid` | T07 | R6 "Eskalimet dalin menjëherë…" | VERIFIED |
| F-062 | Pranimi i eskalimit dhe përgjigjja | DOCTOR | `features/kujdesi/DetajetEEskalimit.tsx` | `mjeku_pranon_eskalimin`, `mjeku_pergjigjet` | `task_escalations`, `doctor_responses`, `tsh` | `R(DOCTOR)`; `mjeku_id = uid`; PENDING_REVIEW → ACCEPTED → RESPONDED | T07, T39, T48* | R1: "Rolet mjek … Not Tested"; R5/R6 nuk e regjistrojnë përgjigjen | IMPLEMENTED BUT UNVERIFIED |
| F-063 | Refuzimi i eskalimit | DOCTOR | idem | `mjeku_refuzon_eskalimin` | idem | `mjeku_id = uid`; PENDING_REVIEW/ACCEPTED; arsye 5–300 | T40 | — | IMPLEMENTED BUT UNVERIFIED |
| F-064 | Pasqyra e mjekut (diagrami 7-ditor) | DOCTOR | — (u hoq më 18.12.2026 me kërkesë të ekipit) | — | — | — | — | — | REMOVED: skeda, statistikat, grafikët dhe "Aktiviteti"; eskalimet mbeten te Kreu |
| F-065 | "Detyrat që kam dërguar" | DOCTOR (edhe NURSE) | `features/kartela/DetyratEDerguara.tsx` | `detyrat_e_mia_te_derguara` | `detyrat_e_kujdesit` | `R(...)`; `krijuar_nga = uid`; pa kontrollet | T26 | — (R5 regjistron vetëm një mospërputhje të rregulluar) | IMPLEMENTED BUT UNVERIFIED |
| F-066 | Raporti mjekësor: draft, konfirmim, korrigjim, fshirje drafti | DOCTOR | `features/dokumentimi/DokumentimiMjekesor.tsx`, `features/smart/RaportetEPaKonfirmuara.tsx` | `ruaj_raportin`, `konfirmo_raportin`, `fshi_draftin`, `raportet_e_hospitalizimit` | `raportet_mjekesore` | `Q(DOCTOR)` = mjeku i ekipit; vetëm autori; i konfirmuari nuk ndryshon | T35, T47 | R1 "Raporti & terapia (lexim)" (infermierja); R6 "me draft real Not Tested" | IMPLEMENTED BUT UNVERIFIED (demo, pa validim klinik) |
| F-067 | Ndarja e raportit me pacientin | DOCTOR → PATIENT | idem; `features/pacienti/PacientiApp.tsx` | `ndaj_raportin_me_pacientin`, `raportet_e_mia` | idem | autori; KONFIRMUAR; pacienti sheh vetëm të ndarat e hospitalizimit të vet | T35 | — | IMPLEMENTED BUT UNVERIFIED |
| F-068 | Urdhri i terapisë dhe ndërprerja | DOCTOR | `DokumentimiMjekesor.tsx` | `urdhero_terapine`, `nderpre_terapine`, `terapite_e_hospitalizimit` | `urdhrat_e_terapise`, `kontrollet_e_perseritura`, `detyrat_e_kujdesit`, `njoftimet_push` | `Q(DOCTOR)`; ndërprerja: çdo mjek me `qasja`, jo vetëm autori | T36 | — | IMPLEMENTED BUT UNVERIFIED (demo, pa validim klinik) |
| F-069 | Ndarja e terapisë me pacientin | DOCTOR → PATIENT | idem | `ndaj_terapine_me_pacientin`, `terapite_e_mia` | `urdhrat_e_terapise` | autori | T36 | — | IMPLEMENTED BUT UNVERIFIED |
| F-070 | Printimi / PDF i raportit | DOCTOR, PATIENT | `features/dokumentimi/printimi.ts` | — | — | — | — | `PROGRES.md` §M21: printimi Not Tested | IMPLEMENTED BUT UNVERIFIED (native) |
| F-071 | Termin: kërkesa nga infermierja | NURSE, HEAD_NURSE | `features/kujdesi/Terminet.tsx` | `mjeket_sipas_specialitetit`, `oret_e_lira`, `kerko_termin` | `appointments`, `doctor_schedules` | `R(NURSE,HEAD_NURSE)`; ora e lirë; kërkesa e lidhur e infermieres; pa rezervim të dyfishtë | T09, T12 | R1 "Termine: specialiteti → … → Dërgo" | VERIFIED |
| F-072 | Termin: vendimi i mjekut, orari | DOCTOR | idem | `mjeku_vendos_terminin`; lexim direkt | `appointments`, `doctor_schedules` | `R(DOCTOR)`; `mjeku_id = uid`; REQUESTED | T09 | — | IMPLEMENTED BUT UNVERIFIED |
| F-073 | Anulimi i terminit | NURSE, HEAD_NURSE, DOCTOR | idem | `anulo_terminin` | `appointments` | pala e terminit; jo i kaluar | T12 | — | IMPLEMENTED BUT UNVERIFIED |

### 1.5 Lokacionet, ftesat, QR (M13, M14)

| ID | Moduli | Roli | Ekrani | Operacioni backend | Tabelat | Autorizimi | Teste DB | Evidenca runtime | Statusi |
|---|---|---|---|---|---|---|---|---|---|
| F-080 | Ftesë te pacienti ose kolegu | NURSE, HEAD_NURSE, DOCTOR | `features/lokacionet/FtesaERe.tsx`, `features/smart/ZgjedhPacientin.tsx` | `dergo_ftesen`, `kolleget_per_ftese` | `ftesat_e_lokacionit`, `ftesat_historia`, `service_requests` (shoqërimi) | `R(...)`; pacienti: `Q(...)` + telefon i lidhur; kolegu: vetëm `role` (m13:438); termini i dy palëve | T29, T31, T34 | R6 hapet formulari "Fto pacientin"; dërgimi jo | IMPLEMENTED BUT UNVERIFIED |
| F-081 | Ftesat e stafit: lista, konfirmo, arrita, anulo | NURSE, HEAD_NURSE, DOCTOR | `features/lokacionet/FtesatEStafit.tsx` | `ftesat_e_mia`, `ftesat_e_derguara`, `hap_ftesen`, `konfirmo_ftesen`, `shenjo_arritjen`, `anulo_ftesen` | idem | marrësi; arritja: marrësi ose dërguesi; anulimi: dërguesi ose HEAD_NURSE | T30, T32 | `PROGRES.md` §M7–M14: Not Tested | IMPLEMENTED BUT UNVERIFIED |
| F-082 | "Ku duhet të shkoj?" | PATIENT | `features/pacienti/PacientiApp.tsx` | `ftesat_e_mia`, `hap_ftesen`, `konfirmo_ftesen`, `shenjo_arritjen` | idem | marrësi = uid | T30 | idem: Not Tested | IMPLEMENTED BUT UNVERIFIED |
| F-083 | Kërkesa për shoqërim | PATIENT | idem | `kerko_shoqerim` | `ftesat_e_lokacionit`, `service_requests` | `R(PATIENT)`; ftesa e vet, me hospitalizim, jo ARRITUR | T31 | idem: Not Tested | IMPLEMENTED BUT UNVERIFIED |
| F-084 | Skanimi i QR-së në derë | PATIENT, NURSE, HEAD_NURSE, DOCTOR | `features/lokacionet/SkaneriIVendit.tsx` | `skano_vendin` | `lokacionet`, `ftesat_e_lokacionit`, `tentativat_e_skanimit` | `R(...)`; 10 kode të panjohura / 15 min; arritja vetëm për ftesat e veta | T33 | idem: kamera Not Tested | IMPLEMENTED BUT UNVERIFIED (native) |
| F-085 | Etiketat QR për dyert | ADMIN, HEAD_NURSE | `features/lokacionet/EtiketatQR.tsx` | lexim direkt (RLS `m13_lk_leximi`) | `lokacionet` | RLS sipas rolit | T28 | idem: Not Tested | IMPLEMENTED BUT UNVERIFIED |
| F-086 | Struktura e spitalit | ADMIN | `features/admin/Struktura.tsx` | `admin_struktura`, `shto_lokacionin`, `vendos_lokacionin_aktiv` | `lokacionet`, `auditimi_admin` | `R(ADMIN)`; hierarkia nga trigger-i `m13_kontrollo_prindin` | T28, T46 | — | IMPLEMENTED BUT UNVERIFIED |

### 1.6 Pastrimi dhe dhomat (J6, M15–M18, M20)

| ID | Moduli | Roli | Ekrani | Operacioni backend | Tabelat | Autorizimi | Teste DB | Evidenca runtime | Statusi |
|---|---|---|---|---|---|---|---|---|---|
| F-090 | Kërkesat personale të pastruesit | CLEANER, ADMIN | `app/index.tsx`, `components/NewRequestScreen.tsx` | lexim/shkrim direkt (RLS `j6_*`, m15:510–524) | `kerkesat_pastrimit` | `pronari_id = uid`; INSERT vetëm CLEANER/ADMIN me `burimi = PASTRUES` | T08 | R8 (telefon, para M15 që e kufizoi te CLEANER) | IMPLEMENTED BUT UNVERIFIED (evidenca runtime para ndryshimit të RLS) |
| F-091 | Radha e përbashkët + "Merre" | CLEANER, ADMIN | `app/index.tsx`, `features/dhomat/DhomatMeStatus.tsx` | `merr_pastrimin`; lexim RLS `m15_radha_e_pastrimit` | `kerkesat_pastrimit`, `service_requests`, `tsh` | `R(CLEANER,ADMIN)`; vetëm `ne_pritje` pa marrës | T37 | R1: pastruesi Not Tested | IMPLEMENTED BUT UNVERIFIED |
| F-092 | "Fillo pastrimin" / "U krye" | CLEANER, ADMIN | idem | `fillo_pastrimin`, `perfundo_pastrimin` | idem, `njoftimet_push` | `marre_nga = uid` | T37, T39 | — | IMPLEMENTED BUT UNVERIFIED |
| F-093 | "Lësho" pastrimin | CLEANER, ADMIN | idem | `lesho_pastrimin` | idem | `marre_nga = uid`; `ne_proces` | T40 | — | IMPLEMENTED BUT UNVERIFIED (gjurma fshihet, Gjetja 6) |
| F-094 | Pastrimi i kërkuar nga pacienti | PATIENT | `features/pacienti/PacientiApp.tsx` | `pacienti_kerkon('pastrim')` + trigger `_m15_pastrimi_i_pacientit` | `service_requests`, `kerkesat_pastrimit` | `R(PATIENT)`; i lidhur me shtrat | T37 | R1 "Pastrim" (ana e pacientit) | VERIFIED (ana e pastruesit: F-091) |
| F-095 | Dhomat me status + "Reparti im" | NURSE, HEAD_NURSE, DOCTOR, CLEANER, ADMIN | `features/dhomat/DhomatMeStatus.tsx` | `dhomat_me_status`, `reparti_im` | `lokacionet`, `hospitalizimet`, `kerkesat_pastrimit` | `R(...)`; vetëm numri i pacientëve | T39, T41, T46 | `PROGRES.md` §M16: Not Tested | IMPLEMENTED BUT UNVERIFIED |
| F-096 | QR e dhomës | idem | idem | `dhoma_nga_qr` | idem | `R(...)`; kufiri i tentativave | T40 | `PROGRES.md` §M18: Not Tested | IMPLEMENTED BUT UNVERIFIED (native) |
| F-097 | Inspektimi pas pastrimit | NURSE, HEAD_NURSE, ADMIN | idem | `inspekto_dhomen` | `kerkesat_pastrimit`, `njoftimet_push` | `R(...)`; vetëm `perfunduar` + `kerkon_inspektim`; ripastrimi kërkon shënim | T41 | idem: Not Tested | IMPLEMENTED BUT UNVERIFIED |
| F-098 | Cilësimi "inspektimi pas pastrimit" | HEAD_NURSE, ADMIN | idem | `cilesimet_e_spitalit_lista`, `vendos_cilesimin` | `cilesimet_e_spitalit`, `auditimi_admin` | `R(HEAD_NURSE,ADMIN)` | T41 | — | DEMO ONLY (seed `m18-01` e ndez me `demo = true`) |
| F-099 | Fotot e dhomës pas pastrimit | CLEANER, ADMIN (lexim edhe NURSE, HEAD_NURSE) | `features/dhomat/FotoEPastrimit.tsx` | `regjistro_evidencen`, `evidencat_e_pastrimit_lista`; Storage `evidenca` | `evidencat_e_pastrimit` | `marre_nga = uid`; ≤ 3 foto; ≤ 2 h pas përfundimit | T43 | `PROGRES.md` §M21: Storage Not Tested | IMPLEMENTED BUT UNVERIFIED (native) |
| F-100 | Skema e katit | stafi | `features/dhomat/SkemaEKatit.tsx` | `katet_me_planimetri`, `planimetria_e_katit` | `planimetria` | `R(...)` | T41 | — | DEMO ONLY (seed `m18-02`) |
| F-101 | Pozicioni real i dhomës | ADMIN | idem | `vendos_pozicionin` | `planimetria` | `R(ADMIN)`; heq DEMO | T41 | — | IMPLEMENTED BUT UNVERIFIED |

### 1.7 IoT (M19, M21)

| ID | Moduli | Roli | Ekrani | Operacioni backend | Tabelat | Autorizimi | Teste DB | Evidenca runtime | Statusi |
|---|---|---|---|---|---|---|---|---|---|
| F-105 | Sinjalet: lista dhe trajtimi | NURSE, HEAD_NURSE, CLEANER, ADMIN | `features/iot/SinjaletIoT.tsx` | `sinjalet_iot_hapura`, `trajto_sinjalin` | `sinjalet_iot`, `kerkesat_pastrimit` | `R(...)`; injorimi kërkon arsye; sinjali nuk ndryshon dhomën | T42, T44 | `PROGRES.md` §M19: Not Tested | DEMO ONLY |
| F-106 | Pajisjet DEMO + "Dërgo sinjal DEMO" | ADMIN | idem | `pajisjet_iot_lista`, `regjistro_pajisjen_demo`, `caktivizo_pajisjen`, `dergo_sinjal_demo` | `pajisjet_iot`, `sinjalet_iot` | `R(ADMIN)` | T42 | idem | DEMO ONLY |
| F-107 | Pajisja reale (çelësi, sinjali) | ADMIN; pajisja | idem; `supabase/functions/sinjal-nga-pajisja/index.ts` | `regjistro_pajisjen_reale`, `sinjal_nga_pajisja` | `pajisjet_iot` (`celesi_hash`), `sinjalet_iot` | `R(ADMIN)`; pajisja: hash i çelësit, vetëm `service_role` (m21:197) | T44 | `PROGRES.md` §M21: pa deploy, pa hardware | IMPLEMENTED BUT UNVERIFIED (pa hardware fizik) |

### 1.8 Kryeinfermierja dhe administratori (M17, M21–M23)

| ID | Moduli | Roli | Ekrani | Operacioni backend | Tabelat | Autorizimi | Teste DB | Evidenca runtime | Statusi |
|---|---|---|---|---|---|---|---|---|---|
| F-110 | Stafi dhe repartet | HEAD_NURSE, ADMIN | `features/stafi/StafiDheRepartet.tsx` | `stafi_me_repartet`, `cakto_repartin` | `staff_profiles`, `auditimi_admin` | `R(HEAD_NURSE,ADMIN)`; repart aktiv | T40, T46 | — | IMPLEMENTED BUT UNVERIFIED |
| F-111 | Pasqyra e reparteve | HEAD_NURSE, ADMIN | `features/stafi/PasqyraEReparteve.tsx` (edhe te `features/admin/KreuIAdminit.tsx`) | `pasqyra_e_reparteve` | lexim | `R(HEAD_NURSE,ADMIN)`; vetëm numra | T44 | R4 "admini (Kreu …)" | VERIFIED (për ADMIN; HEAD_NURSE pa evidencë runtime) |
| F-115 | Kreu / pasqyra live | ADMIN | `features/admin/KreuIAdminit.tsx` | `admin_pasqyra` | lexim | `R(ADMIN)`; vetëm numra | T46 | R4 Passed | VERIFIED |
| F-116 | Operacionet + historia e kërkesës | ADMIN | `features/admin/Operacionet.tsx` | `admin_operacionet`, `admin_historia_e_kerkeses` | lexim | `R(ADMIN)` | T46 | R4 "Live, historia" | VERIFIED |
| F-117 | Ngarkesa e stafit | ADMIN | `features/admin/StafiIAdminit.tsx` | `admin_ngarkesa` | lexim | `R(ADMIN)` | T46 | R4 "Stafi" | VERIFIED |
| F-118 | Ndryshimi i rolit | ADMIN | idem | `ndrysho_rolin` | `user_roles`, `auditimi_admin` | `R(ADMIN)`; jo vetja; vetëm DOCTOR/NURSE/HEAD_NURSE/CLEANER/RECEPTIONIST | T46 | — | PARTIAL: punët e hapura nuk lirohen (Gjetja 2) |
| F-119 | Çaktivizimi / aktivizimi i llogarisë | ADMIN | idem | `caktivizo_llogarine`, `aktivizo_llogarine` | `llogarite_e_caktivizuara`, `auditimi_admin` | `R(ADMIN)`; jo vetja; vetëm stafi; arsye 3–200 | T46 | — | PARTIAL: RLS dhe push vazhdojnë (Gjetjet 1, 2) |
| F-120 | Licencat e stafit | ADMIN | `features/licencat/LicencatEStafit.tsx` | `licencat_e_stafit`, `vendos_licencen`, `hiq_licencen` | `licencat_profesionale`, `auditimi_admin` | `R(ADMIN)`; numër unik për Odë; afat në të ardhmen | T45 | — | IMPLEMENTED BUT UNVERIFIED |
| F-121 | Licencat e llogarive test | DOCTOR, NURSE | seed `m22-01-licencat-demo.sql` | — | `licencat_profesionale` (`demo = true`) | — | T45 | — | DEMO ONLY |
| F-122 | Raportet | ADMIN | `features/admin/Raportet.tsx` | `admin_raportet` | lexim | `R(ADMIN)` | T46 | — | IMPLEMENTED BUT UNVERIFIED |
| F-123 | Regjistri i auditimit | ADMIN | `features/admin/Auditimi.tsx` | `admin_auditimi` | `auditimi_admin` (trigger-a kundër UPDATE/DELETE/TRUNCATE, m23:140–147) | `R(ADMIN)` | T46 | — | IMPLEMENTED BUT UNVERIFIED |
| F-124 | Rolet dhe lejet (faqe informuese) | ADMIN | `features/admin/RoletDheLejet.tsx` | — | — | — | — | — | IMPLEMENTED BUT UNVERIFIED |

### 1.9 Pacienti (M10, M12, M15, M21)

| ID | Moduli | Roli | Ekrani | Operacioni backend | Tabelat | Autorizimi | Teste DB | Evidenca runtime | Statusi |
|---|---|---|---|---|---|---|---|---|---|
| F-125 | Shtrati im dhe ekipi | PATIENT | `features/pacienti/PacientiApp.tsx` | `pacienti_im` | `hospitalizimet`, `ekipi_i_kujdesit` | `R(PATIENT)`; lidhja aktive | T15, T17 | R1 "Profili" | VERIFIED |
| F-126 | Kërkesat me një prekje | PATIENT | idem | `pacienti_kerkon` | `service_requests`, `tsh` | `R(PATIENT)`; maks. 5 të hapura; pa dyfishim | T16 | R1 "Ujë" | VERIFIED |
| F-127 | Ndjekja e kërkesave | PATIENT | idem | `kerkesat_e_mia_si_pacient` | `service_requests` | vetëm të vetat; projeksion pa të dhëna të brendshme | T16, T31 | R1 ("Ujë", "Anulo") | VERIFIED |
| F-128 | Anulimi nga pacienti | PATIENT | idem | `pacienti_anulon` | idem | e vetja; vetëm PENDING | T16, T37 | R1 "Anulo" | VERIFIED |
| F-129 | "Kërko ndihmë tani" | PATIENT | idem | `pacienti_kerkon_ndihme_urgjente` | `service_requests`, `njoftimet_push` | `R(PATIENT)`; një urgjente e hapur | T38 | R1 "Kërko ndihmë tani" | VERIFIED (push te infermieret: native, pa evidencë) |
| F-130 | Njoftimet e pacientit | PATIENT | idem | `njoftimet_e_mia_si_pacient` | `tsh` | vetëm veprimet e stafit, pa eskalimin | T27 | R1 "Njoftimet" | VERIFIED |
| F-131 | Raportet dhe terapitë e ndara | PATIENT | idem | `raportet_e_mia`, `terapite_e_mia` | `raportet_mjekesore`, `urdhrat_e_terapise` | vetëm të ndarat nga mjeku | T35, T36 | — (R1 "Profili" pa raport të ndarë) | IMPLEMENTED BUT UNVERIFIED |
| F-132 | Vizitat e mjekut | PATIENT | idem | `terminet_e_pacientit` | `appointments` | lidhja aktive; vetëm terminet e kërkesave të hospitalizimit | T44 | — | IMPLEMENTED BUT UNVERIFIED |
| F-133 | Mënyra e aksesueshme | PATIENT | idem | — | — | — | — | `PROGRES.md` §M7–M14: fontScale 2.0 Not Tested | IMPLEMENTED BUT UNVERIFIED |

### 1.10 Jashtë fushës, të bllokuara, që mungojnë

| ID | Moduli | Roli | Ekrani | Operacioni backend | Tabelat | Autorizimi | Teste DB | Evidenca runtime | Statusi |
|---|---|---|---|---|---|---|---|---|---|
| F-140 | Recepsioni i klinikës (M33, 20.12.2026): regjistrimi, terminet, pritorja, arka | RECEPTIONIST (DOCTOR për vizitat e veta, ADMIN për çmimet) | `features/recepsioni/*`, `features/admin/Klinika.tsx` | `recepsioni_*`, `vizita_veprim`, `mjeku_vizitat_e_klinikes`, `admin_klinika`, `admin_ruaj_sherbimin`, `vendos_institucionin` | `klientet_/sherbimet_/vizitat_/pagesat_e_klinikes` | `R(RECEPTIONIST)`; mjeku vetëm vizitat e veta; pa INSERT/UPDATE nga klienti | T59 | `TEST_EVIDENCE.md` M33 (web, server lokal) | VERIFIED (vetëm lokalisht); shtrimin në spital e bën ende infermierja (F-030) |
| F-148 | Drejtimi i kërkesave të pacientit (M34) | PATIENT → NURSE | `RadhaEInfermieres.tsx`, `PacientetEShtruar.tsx` | trigger te `service_requests`, `radha_ime`, `cakto_fushen_e_pacientit`, `cakto_specialitetin` | `service_requests`, `hospitalizimet` | vendoset në server; urgjentja te të gjitha | T60 | `TEST_EVIDENCE.md` M34 (web, server lokal) | VERIFIED (vetëm lokalisht) |
| F-149 | "Kërko mjekun" (M34) | PATIENT, DOCTOR | `KerkoMjekun.tsx`, `KerkesatEPacienteve.tsx` | `pacienti_mjeket`, `pacienti_kerkon_mjekun`, `mjeku_vepro_kerkesen` | `kerkesat_per_mjekun` | pacienti vetëm të vetat; mjeku të vetat ose të fushës | T61 | idem | VERIFIED (vetëm lokalisht) |
| F-150 | Grafikët dhe historiku i pagesave (M34) | RECEPTIONIST | `recepsioni/Grafiket.tsx`, `dritaret.tsx` | `recepsioni_klienti` | `vizitat_/pagesat_e_klinikes` | `R(RECEPTIONIST)`; pa të dhëna klinike | T62 | idem | VERIFIED (vetëm lokalisht) |
| F-151 | Radha e barnatores (M35, 20.12.2026): urdhrat e terapisë → përgatitja → dërgimi në repart | PHARMACIST | `features/barnatorja/BarnatorjaApp.tsx`, `Radha.tsx` | `barnatorja_radha`, `barnatorja_vepro` | `furnizimet_e_terapise`, `levizjet_e_stokut` | `R(PHARMACIST)` + licencë nga Oda e Farmacistëve; pa raporte, diagnoza ose emra pacientësh; lexim RLS vetëm për barnatoren | T63 | `TEST_EVIDENCE.md` M35 (web, server lokal) | VERIFIED (vetëm lokalisht) |
| F-152 | Lista e stokut DEMO (M35) | PHARMACIST | `features/barnatorja/Stoku.tsx` | `barnatorja_stoku`, `barnatorja_ruaj_barnen`, `barnatorja_ndrysho_sasine`, `barnatorja_levizjet` | `barnat_e_stokut`, `levizjet_e_stokut` | `R(PHARMACIST)`; pa shkrim direkt; jo nën 0; lëvizjet vetëm shtohen | T63 | idem | DEMO ONLY (jo katalog barnash; pa alergji ose ndërveprime) |
| F-153 | Statusi i barnatores te urdhri, "E mora", "Kërko nga barnatorja" (M35) | NURSE, HEAD_NURSE, DOCTOR | `dokumentimi/DokumentimiMjekesor.tsx` | `furnizimet_e_hospitalizimit`, `konfirmo_marrjen_e_barnave`, `kerko_furnizim_perseri` | `furnizimet_e_terapise` | qasje te pacienti (`_m11_qasja`); "E mora" vetëm infermierja | T63 | idem (infermierja); mjeku Not Tested në ekran | VERIFIED (vetëm lokalisht) |
| F-141 | Konsultimi me specialist (mjek → mjek) | DOCTOR | — | — | — | — | — | — | MISSING: vetëm kategoria `referim_specialist` te `doctor_responses` dhe ftesa e lokacionit te kolegu |
| F-142 | Krijimi i llogarive nga aplikacioni | ADMIN | — | — | — | — | — | — | OUT OF SCOPE (M23) |
| F-143 | Turnet | stafi | — | — | — | — | — | — | OUT OF SCOPE (M23); BLOCKED në SMART (G-vendimet) |
| F-144 | Harta e brendshme reale (N4) | të gjithë | — | — | — | — | — | — | BLOCKED: kërkon planimetri reale; ekziston vetëm DEMO (F-100) |
| F-145 | Zëri, katalogët e barnave/diagnozave, fotot klinike, alarmi, draftet offline | DOCTOR, NURSE | — | — | — | — | — | — | BLOCKED (G1–G6, `docs/smart/IMPLEMENTATION_ROADMAP.md`) |
| F-146 | Radhë offline për veprime klinike | stafi | — | — | — | — | — | — | OUT OF SCOPE (vendim i qëllimshëm M20) |
| F-147 | Shumë spitale | — | — | — | — | — | — | — | OUT OF SCOPE (M23) |

### 1.11 Përmbledhja e statuseve

| Statusi | Numri |
|---|---|
| VERIFIED (përfshirë F-140, F-148–F-151 dhe F-153, vetëm lokalisht) | 40 |
| IMPLEMENTED BUT UNVERIFIED | 49 |
| IMPLEMENTED BUT UNVERIFIED (native) | 9 |
| PARTIAL | 6 |
| DEMO ONLY | 7 |
| MISSING | 1 |
| BLOCKED | 2 |
| OUT OF SCOPE | 4 |
| **Gjithsej** | **118** |

Rolet: DOCTOR, NURSE, HEAD_NURSE, PATIENT, CLEANER, ADMIN, RECEPTIONIST (M33) dhe PHARMACIST (M35) janë të mbuluara. Për CLEANER dhe HEAD_NURSE nuk ka asnjë test runtime të regjistruar (R1: "Rolet … pastrues, kryeinfermiere … Not Tested"); për ADMIN ka vetëm R4 (lexim).

---

## 2. Matrica e rrjedhave ndër-role

`push` = rresht te `njoftimet_push` (përmes `_m15_njofto`, m15:808), i dërguar nga `supabase/functions/dergo-njoftimet` (pa deploy). `live` = tabela në publikimin `supabase_realtime` (m9:26, m11:940, m12:455, m13:721, m17:278).

| ID | Prodhuesi → Konsumuesi | Shkaktari (RPC) | Të dhënat | Validimi / Leja | Tranzicioni i statusit | Njoftimi | UI | Auditimi | Testi | Statusi | Boshllëku |
|---|---|---|---|---|---|---|---|---|---|---|---|
| WF-01 | Pacienti → Infermierja → Pacienti | `pacienti_kerkon` → `prano_kerkesen` → `fillo_kerkesen` → `perfundo_kerkesen` | `service_requests` (`burimi = PACIENT`) | `R(PATIENT)` + lidhje aktive, maks. 5; infermierja `R(NURSE,HEAD_NURSE)`, pranim atomik, `infermieri_id = uid` | PENDING → ACCEPTED → IN_PROGRESS → COMPLETED (pacienti: DERGUAR → PRANUAR → NE_PROCES → PERFUNDUAR) | push te infermieret e ekipit (ose të gjitha nëse s'ka ekip, m15:833); push te pacienti në ACCEPTED/COMPLETED (m15:873); `live` `service_requests` | `PacientiApp.tsx`; `RadhaEInfermieres.tsx`, `DetajetEKerkeses.tsx` | `tsh`; `njoftimet_e_mia_si_pacient` lexon `tsh` | T15, T16, T27, T38 | VERIFIED (pa push) | Push pa deploy; pacienti nuk njoftohet në IN_PROGRESS ose CANCELLED nga stafi |
| WF-02 | Infermierja → Mjeku → Infermierja | `eskalo_te_mjeku` → `mjeku_pranon_eskalimin` → `mjeku_pergjigjet` / `mjeku_refuzon_eskalimin` → `infermieri_konfirmon` | `task_escalations`, `doctor_responses`, `response_acknowledgments` | infermierja e caktuar, IN_PROGRESS; mjeku `mjeku_id = uid`; pranim para përgjigjes | SR: IN_PROGRESS → ESCALATED → DOCTOR_RESPONDED → FOLLOW_UP (refuzim: → IN_PROGRESS); TE: PENDING_REVIEW → ACCEPTED → RESPONDED → ACKNOWLEDGED / REFUZUAR | push te mjeku (m15:916), te infermierja në përgjigje (m16:19) dhe refuzim; `live` `task_escalations` | `DetajetEKerkeses.tsx`, `DetajetEEskalimit.tsx`, `MjekuHome.tsx`, `KreuIMjekut.tsx` | `tsh` | T07, T39, T40, T48* | IMPLEMENTED BUT UNVERIFIED (ana e mjekut pa evidencë runtime) | Mjeku-marrës kontrollohet vetëm me `role` (m5:493); pa afat/rikthim automatik kur mjeku është "Jashtë shërbimit" |
| WF-03 | Mjeku → Infermierja → kryerja → Mjeku | `krijo_detyren` → `prano_detyren` → `mbyll_detyren` → `detyrat_e_mia_te_derguara` / `mjeku_kreu` | `detyrat_e_kujdesit` | `Q(DOCTOR)` = mjeku i ekipit; `caktuar_te` infermiere me licencë; NUK_U_KRYE me arsye | KRIJUAR → PRANUAR → KRYER / NUK_U_KRYE (ose ANULUAR) | push vetëm kur `caktuar_te` jepet (m15:962–966); asnjë push te mjeku pas mbylljes; `live` `detyrat_e_kujdesit` | `KartelaEPacientit.tsx`, `RadhaEInfermieres.tsx`, `RadhaEDetyrave.tsx`, `DetyratEDerguara.tsx`, `KreuIMjekut.tsx` | `detyrat_historia` | T19, T26, T47 | PARTIAL | Mjeku nuk merr rezultatin si element shqyrtimi (pa njoftim, pa "pashë"); detyra pa marrës nuk njofton askënd |
| WF-04 | Mjeku → urdhër terapie → Infermierja → administrimi → shqyrtimi nga mjeku | `urdhero_terapine` → `prano_detyren` → `mbyll_detyren` → `terapite_e_hospitalizimit`; `nderpre_terapine` | `urdhrat_e_terapise`, `kontrollet_e_perseritura`, `detyrat_e_kujdesit` | `Q(DOCTOR)`; 1–24 h; fillimi ≤ 7 ditë | urdhri AKTIV → NDERPRERE; doza KRIJUAR → KRYER / NUK_U_KRYE | push te infermieret e ekipit (m15:905); asnjë te mjeku | `DokumentimiMjekesor.tsx`, `KartelaEPacientit.tsx`, radhat e infermieres | `detyrat_historia`; urdhri: vetëm kolonat `nderprere_*` | T36 | PARTIAL (demo, pa validim klinik) | Mjeku sheh vetëm numrat "dhënë / pa dhënë"; pa shqyrtim të NUK_U_KRYE; doza e radhës krijohet vetëm nga `gjenero_kontrollet` (Gjetja 9) |
| WF-05 | Mjeku → konfirmimi i raportit → dokumenti i pacientit | `ruaj_raportin` → `konfirmo_raportin` → `ndaj_raportin_me_pacientin` → `raportet_e_mia` | `raportet_mjekesore` | `Q(DOCTOR)`; vetëm autori; diagnoza ose plani ≥ 3 shkronja | DRAFT → KONFIRMUAR; `ndare_me_pacientin` true/false | asnjë push te pacienti | `DokumentimiMjekesor.tsx`, `RaportetEPaKonfirmuara.tsx`, `PacientiApp.tsx`, `printimi.ts` | pa tabelë historie; `konfirmuar_me`, `korrigjon_id`; ndarja nuk auditohet | T35 | IMPLEMENTED BUT UNVERIFIED | Ndarja/heqja e ndarjes pa gjurmë; PDF native pa test |
| WF-06 | Mjeku → konsultim me specialist → përgjigje | — | — | — | — | — | — | — | — | MISSING | Nuk ka RPC/tabelë konsultimi; vetëm kategoria `referim_specialist` (tekst) te `doctor_responses` |
| WF-07 | Mjeku → ftesë lokacioni → Pacienti → arritja | `dergo_ftesen` → `hap_ftesen` → `konfirmo_ftesen` → `shenjo_arritjen` / `skano_vendin` | `ftesat_e_lokacionit` | `Q(...)` + telefon i lidhur; destinacion aktiv; 15–1440 min | DERGUAR → PARE → KONFIRMUAR → ARRITUR (ose ANULUAR / SKADUAR) | push te marrësi (m15:933); `live` `ftesat_e_lokacionit` | `FtesaERe.tsx`, `ZgjedhPacientin.tsx`, `PacientiApp.tsx`, `SkaneriIVendit.tsx`, `FtesatEStafit.tsx` | `ftesat_historia` | T29, T30, T33 | IMPLEMENTED BUT UNVERIFIED | Pa push te dërguesi kur pacienti arrin; QR statik mund të fotografohet |
| WF-08 | Pacienti → shoqërim → Infermierja → arritja | `kerko_shoqerim` (ose automatik te `dergo_ftesen`) → `prano_kerkesen` … `perfundo_kerkesen`; arritja `shenjo_arritjen` | `ftesat_e_lokacionit.kerkesa_e_shoqerimit_id`, `service_requests` (`levizje`) | `R(PATIENT)`, ftesa e vet; infermierja si te WF-01 | SR: PENDING → … → COMPLETED; ftesa: … → ARRITUR | push te infermieret (si WF-01) | `PacientiApp.tsx`, `RadhaEInfermieres.tsx` | `tsh`, `ftesat_historia` | T31 | PARTIAL | Infermierja shoqëruese (jo dërguesja) nuk mund ta shënojë arritjen (`shenjo_arritjen` lejon vetëm marrësin/dërguesin); përfundimi i shoqërimit nuk lidhet me arritjen |
| WF-09 | Pacienti → pastrim → stafi i pastrimit | `pacienti_kerkon('pastrim')` + trigger m15:591 → `merr_pastrimin` → `fillo_pastrimin` → `perfundo_pastrimin` | `service_requests`, `kerkesat_pastrimit` | `R(PATIENT)`; pastruesi `R(CLEANER,ADMIN)`, `marre_nga = uid` | KP: ne_pritje → ne_proces → perfunduar; SR: PENDING → ACCEPTED → IN_PROGRESS → COMPLETED | push te të gjithë pastruesit (m15:897); push te pacienti; `live` `kerkesat_pastrimit` | `PacientiApp.tsx`; `app/index.tsx`, `DhomatMeStatus.tsx` | `tsh` për SR; KP pa histori | T37, T39 | IMPLEMENTED BUT UNVERIFIED (ana e pastruesit pa runtime) | Tranzicionet e pastrimit pa auditim (Gjetja 6); pastruesi ruhet si `infermieri_id` (Gjetja 7) |
| WF-10 | Infermierja → pastrim → përfundim → inspektim | `kerko_pastrimin` → `merr/fillo/perfundo_pastrimin` → `inspekto_dhomen` | `kerkesat_pastrimit`, `cilesimet_e_spitalit` | `R(...)` + `Q(...)`; pa dyfishim për dhomën; inspektimi vetëm kur cilësimi është aktiv | ne_pritje → ne_proces → perfunduar → (PER_INSPEKTIM) → OK / ripastrim (kërkesë e re `larte`) | push te pastruesit; push "Pastrimi u krye" te kërkuesi (m16:119); ripastrimi: push te pastruesit | `KartelaEPacientit.tsx`, `DhomatMeStatus.tsx`, `FotoEPastrimit.tsx` | kolonat `inspektuar_*`; pa histori | T37, T41, T43 | IMPLEMENTED BUT UNVERIFIED (cilësimi DEMO) | Pa push te infermieret kur dhoma kalon "Për inspektim"; ripastrimi nuk lidhet me pastrimin origjinal |
| WF-11 | Shkarkimi → pastrimi → inspektimi → dhoma e gatshme | `shkarko_pacientin` → trigger `m16_pastrimi_pas_shkarkimit` (m16:161–188) → WF-10 | `hospitalizimet`, `kerkesat_pastrimit` | `R(NURSE,HEAD_NURSE)`; hospitalizim AKTIV | hospitalizimi AKTIV → MBYLLUR; **krijohet** kërkesë pastrimi "Pastrim pas shkarkimit" (`burimi = STAF`), përveç kur dhoma ka tashmë një të hapur; dhoma: PER_PASTRIM → NE_PASTRIM → (PER_INSPEKTIM) → E_GATSHME (e llogaritur në `dhomat_me_status`) | push te pastruesit; `live` `kerkesat_pastrimit`, `hospitalizimet` | `PacientetEShtruar.tsx`, `DhomatMeStatus.tsx` | `tsh` vetëm për kërkesat PENDING që anulohen; trigger-at anulojnë detyrat (`detyrat_historia`) dhe ftesat (`ftesat_historia`) | T17, T39, T41 | IMPLEMENTED BUT UNVERIFIED | "E gatshme" nuk njofton askënd; shkarkimi lë hapur kërkesat jo-PENDING dhe eskalimet (Gjetja 11) |
| WF-12 | Infermierja që del → infermierja që hyn (pranimi i dorëzimit) | `draft_i_dorezimit` → `konfirmo_dorezimin` → `dorezimet_e_hapura` → `prano_dorezimin` | `dorezimet_e_nderrimit`, `ekipi_i_kujdesit`, `detyrat_e_kujdesit` | `R(NURSE,HEAD_NURSE)`; marrësja ≠ dorëzuesja; një pranim | dorëzimi i hapur → pranuar; ekipi dhe detyrat kalojnë te marrësja | asnjë push | `DorezimiINderrimit.tsx` | `detyrat_historia` ("Transferuar me dorëzimin"); `ekipi_i_kujdesit.perfundoi_me`; dorëzimi vetë pa histori | T22 | IMPLEMENTED BUT UNVERIFIED (pranimi pa runtime) | Pa marrëse të caktuar (çdo infermiere e pranon); kërkesat ACCEPTED/IN_PROGRESS të dorëzueses nuk transferohen (Gjetja 10) |
| WF-13 | Kryeinfermierja → caktimi i stafit | `cakto_repartin`; `infermieret_per_ricaktim` | `staff_profiles.reparti_id` | `R(HEAD_NURSE,ADMIN)` | reparti A → B | asnjë | `StafiDheRepartet.tsx` | `auditimi_admin` `REPARTI_NDRYSHUAR` (m23:185) | T40, T46 | PARTIAL | Nuk ka RPC që kryeinfermierja të caktojë infermieren në ekipin e një pacienti (`ekipi_i_kujdesit` ndryshon vetëm nga pranimi, `cakto_mjekun`, dorëzimi); reparti nuk kufizon qasjen |
| WF-14 | Kryeinfermierja → ricaktimi | `ricakto_kerkesen`, `ricakto_detyren` | `service_requests.infermieri_id`, `detyrat_e_kujdesit.caktuar_te` | `R(HEAD_NURSE)`; marrësja infermiere me licencë; kërkesa ACCEPTED/IN_PROGRESS/FOLLOW_UP; detyra KRIJUAR/PRANUAR | kërkesa: statusi mbetet; detyra: → KRIJUAR | push te marrësja e re (m17:135, m17:167) | `Ricaktimi.tsx`, `DetajetEKerkeses.tsx`, `RadhaEDetyrave.tsx` | `tsh`, `detyrat_historia` ("Ricaktuar nga kryeinfermierja") | T40 | IMPLEMENTED BUT UNVERIFIED | Infermierja e mëparshme nuk njoftohet; serveri nuk kontrollon "Jashtë shërbimit" |
| WF-15 | Recepsioni → mjeku → arka (M33) | `recepsioni_cakto` → `vizita_veprim` (MBERRITI, FILLO, PERFUNDO) → `recepsioni_paguaj` | `vizitat_e_klinikes`, `pagesat_e_klinikes` | `R(RECEPTIONIST)`; mjeku vetëm FILLO/PERFUNDO për vizitat e veta; pa mbivendosje termini | I caktuar → Në pritore → Te mjeku → I përfunduar (ose Anuluar / Nuk erdhi) | asnjë push; `live` `vizitat_e_klinikes` | `RecepsioniApp.tsx`, `KartaEMjekut.tsx` | anulimi i pagesës te `auditimi_admin` | T59 | VERIFIED (vetëm lokalisht, pa live) | Pacienti nuk njoftohet për terminin; Realtime pa provë |
| WF-16 | Pacienti → mjeku (M34) | `pacienti_kerkon_mjekun` → `mjeku_vepro_kerkesen` (PRANO, PERFUNDO, REFUZO) | `kerkesat_per_mjekun` | `R(PATIENT)` / `R(DOCTOR)`; mjeku i zgjedhur ose i fushës | E dërguar → E pranuar → E kryer (ose Refuzuar / Anuluar) | push te mjeku dhe te pacienti, pa provë; `live` `kerkesat_per_mjekun` | `KerkoMjekun.tsx`, `KerkesatEPacienteve.tsx` | — | T61 | VERIFIED (vetëm lokalisht, pa live) | Realtime dhe push pa provë |
| WF-16 | Recepsioni → pranimi → ekipi i kujdesit | — (ekuivalenti: `prano_pacientin` + `cakto_mjekun` nga infermierja) | `hospitalizimet`, `ekipi_i_kujdesit` | infermierja `R(NURSE,HEAD_NURSE)` | — | asnjë | `PacientetEShtruar.tsx` | `ekipi_i_kujdesit` (filloi/perfundoi) | T14 | MISSING / OUT OF SCOPE | Pa rol recepsioni; mjeku i caktuar nuk njoftohet |
| WF-17 | Ndryshimi i mbulimit → përditësimi i marrësit | `cakto_mjekun`, `prano_dorezimin`, `vendos_disponueshmerine` | `ekipi_i_kujdesit`, `disponueshmeria` | si në WF-12/WF-16 | mjeku i vjetër `perfundoi_me`; ekipi i ri | asnjë push; `_m15_infermieret` përdor ekipin aktual në çastin e njoftimit | `PacientetEShtruar.tsx`, `DorezimiINderrimit.tsx`, `Disponueshmeria.tsx` | `ekipi_i_kujdesit`, `detyrat_historia` | T14, T22, T40 | PARTIAL | Eskalimet e hapura mbeten te mjeku i vjetër; pa njoftim te mjeku/infermierja e re; "Jashtë shërbimit" nuk ridrejton asgjë |
| WF-18 | Njoftimi → link → autorizimi | trigger `_m15_push_*` → `dergo-njoftimet` → `destinacioniINjoftimit` (`push.ts`) → RPC e ekranit | `njoftimet_push`, `pajisjet_push` | njoftimi mbart `lloji` + uuid (i validuar në klient); qasjen e vendos RPC/RLS | — | push (Expo), tekst i përgjithshëm | `push.ts`, `app/ftesa/[id].tsx`, `app/vend/[kodi].tsx`, `KujdesiApp.tsx` | `njoftimet_push.derguar_me / gabimi` | T38 | IMPLEMENTED BUT UNVERIFIED (native, pa deploy) | Njoftime edhe për llogari të çaktivizuara/pa licencë (Gjetja 2) |
| WF-19 | Pa lidhje / sesion i skaduar → rikuperimi | klient: `useKontrolliILidhjes`, `sesioni.tsx`, `gabimiIServerit.ts` | — | butonat që shkruajnë bllokohen pa lidhje; dalja pas 60 min larg; JWT i skaduar → mesazh | — | banner | `providers/lidhja.tsx`, `providers/sesioni.tsx` | — | — (Jest) | IMPLEMENTED BUT UNVERIFIED | Pa radhë offline (vendim M20); ridrejtimi te hyrja pas JWT të skaduar nuk është verifikuar |
| WF-20 | Ndryshimi i rolit / anëtarësisë → heqja e lejeve | `ndrysho_rolin`, `caktivizo_llogarine`, `hiq_licencen`, `cakto_mjekun`, `prano_dorezimin` | `user_roles`, `llogarite_e_caktivizuara`, `licencat_profesionale`, `ekipi_i_kujdesit` | `R(ADMIN)`; jo vetja; vetëm rolet e stafit | roli A → B; llogaria aktive → e çaktivizuar | asnjë | `StafiIAdminit.tsx`, `LicencatEStafit.tsx` | `auditimi_admin` (ROLI_NDRYSHUAR, LLOGARIA_CAKTIVIZUAR, LICENCA_*) | T45, T46 | PARTIAL | RPC-të refuzohen, por RLS lejon ende lexim (Gjetja 1); punët e hapura dhe token-at push nuk lirohen (Gjetja 2) |
| WF-21 | Mjeku → Barnatorja → Infermierja (M35) | urdhri AKTIV (trigger `_m35_pas_urdhrit`) → `barnatorja_vepro` (PERGATIT, GATI, DERGO ose NUK_KA) → `konfirmo_marrjen_e_barnave` / `kerko_furnizim_perseri` | `urdhrat_e_terapise`, `furnizimet_e_terapise`, `barnat_e_stokut`, `levizjet_e_stokut` | `R(PHARMACIST)` + licencë; infermierja/mjeku me `_m11_qasja` | E kërkuar → Në përgatitje → Gati → Dërguar → Marrë (ose Nuk ka / Anuluar) | push te barnatoret, pastaj te infermieret dhe mjeku, tekst i përgjithshëm, pa provë; `live` `furnizimet_e_terapise` | `Radha.tsx`, `DokumentimiMjekesor.tsx` | `levizjet_e_stokut` | T63 | VERIFIED (vetëm lokalisht, pa live) | Realtime dhe push pa provë; stoku DEMO |

\* T48 është e pa-commit-uar.

---

## 3. Gjetjet

1. **RLS lë lexim pas çaktivizimit ose skadimit të licencës.** `m5_sr_leximi` (m10:152–163) lejon `krijuar_nga = uid AND roli_im() IS DISTINCT FROM 'PATIENT'`: për llogari të çaktivizuar `roli_im()` = NULL, prandaj kushti është i vërtetë. Edhe dega `EXISTS (... e.mjeku_id = uid)` nuk kontrollon rolin. `m5_te_leximi` (m5:195–202) lejon `infermieri_id/mjeku_id = uid`, dhe `m5_dr_leximi` (m5:205) e trashëgon. Pastruesi i çaktivizuar lexon dhe ndryshon ende kërkesat e veta (`j6_leximi` j6:30, `j6_ndryshimi` m15:520). T45/T46 testojnë vetëm `roli_im()` dhe RPC-të. *I verifikuar në kod.*
2. **Ndryshimi i rolit dhe çaktivizimi nuk lirojnë punën e hapur dhe njoftimet.** `ndrysho_rolin` (m23:322–347) dhe `caktivizo_llogarine` (m23:350–374) nuk prekin `service_requests.infermieri_id`, `task_escalations.mjeku_id`, `detyrat_e_kujdesit.caktuar_te/pranuar_nga`, `ekipi_i_kujdesit`, `kerkesat_pastrimit.marre_nga` dhe `pajisjet_push`. `_m15_njofto` (m15:808) dhe `_m15_perdoruesit_me_rol` (m15:822) nuk filtrojnë llogaritë e çaktivizuara ose pa licencë, prandaj ato marrin ende push. *I verifikuar në kod.*
3. **Marrësi mjek kontrollohet vetëm me `role`.** `eskalo_te_mjeku` (m5:493), `cakto_mjekun` (m10:297) dhe `kerko_termin` (m7:154) pranojnë mjek pa licencë ose të çaktivizuar. Filtri ekziston vetëm te lista `mjeket_e_disponueshem` (m22:191), dhe T45 teston vetëm listën. Po kështu, `dergo_ftesen` te kolegu kontrollon vetëm rolin (m13:438). *I verifikuar në kod.*
4. **Mbyllja "Nuk u krye" e detyrës së dikujt tjetër.** Te `mbyll_detyren` (m11:325–366), kontrolli i pronësisë vlen vetëm për PRANUAR (m11:349). Një detyrë KRIJUAR me `caktuar_te` = infermiere tjetër mund të mbyllet NUK_U_KRYE nga çdo infermiere, sepse `qasja` përfshin të gjitha infermieret. *I verifikuar në kod.*
5. **Qasja e infermieres është në gjithë spitalin.** `_m11_qasja` (m22:142–156) u jep NURSE/HEAD_NURSE qasje në kartelën e çdo hospitalizimi aktiv. Po ashtu, `shkarko_pacientin` (m10:350) dhe `cakto_mjekun` (m10:287) nuk kontrollojnë ekipin, dhe `radha_e_detyrave` kthen detyrat e gjithë spitalit. Reparti (A8) nuk kufizon qasjen. *I verifikuar në kod; mund të jetë zgjedhje e projektimit, por nuk është dokumentuar si e tillë.*
6. **Pastrimi nuk ka auditim.** `kerkesat_pastrimit` nuk ka tabelë historie. `lesho_pastrimin` (m17:248) i bën NULL `marre_nga`, `marre_me` dhe `filluar_me`, prandaj humbet kush e mori. `_m15_anulimi_i_pastrimit` (m15:605) e fshin rreshtin fizikisht. *I verifikuar në kod.*
7. **Pastruesi ruhet si "infermiere" e kërkesës.** `merr_pastrimin` (m15:642) vendos `service_requests.infermieri_id = uid` e pastruesit; `kerkesat_e_mia_si_pacient` (m10:610) e kthen si `infermierja`, dhe `ricakto_kerkesen`/`anulo_kerkesen` e trajtojnë si kërkesë infermiereje. *Dyshim (efekt semantik, pa test që e mbulon).*
8. **Njoftime që mungojnë.** Trigger-i i detyrave vepron vetëm në INSERT dhe vetëm kur ka `caktuar_te` (m15:962–966): detyra pa marrëse nuk njofton askënd, dhe mjeku nuk njoftohet kur detyra mbyllet. Nuk ka trigger për `mesazhet_e_kujdesit` ose `appointments` (mjeku nuk merr push për termin të ri). Ftesat njoftojnë vetëm në INSERT (m15:946), jo dërguesin kur pacienti arrin. `cakto_mjekun` nuk njofton mjekun e ri. *I verifikuar në kod.*
9. **Kontrollet dhe dozat e përsëritura varen nga hapja e ekraneve.** Nuk ka punë në sfond (m12:5). `gjenero_kontrollet` thirret vetëm nga `features/kartela/KartelaEPacientit.tsx:152` dhe `features/kartela/RadhaEDetyrave.tsx:55`, jo nga radha e re `features/smart/RadhaEInfermieres.tsx`. Prandaj doza e radhës nuk del te Kreu i infermieres derisa dikush hap kartelën ose skedën "Detyrat". *I verifikuar në kod.*
10. **Dorëzimi i ndërrimit pa marrëse të caktuar.** Te `prano_dorezimin` (m11:832), çdo NURSE/HEAD_NURSE tjetër mund ta pranojë. Transferohen vetëm `ekipi_i_kujdesit` dhe detyrat, jo kërkesat ACCEPTED/IN_PROGRESS të dorëzueses. Nuk ka push. *I verifikuar në kod.*
11. **Shkarkimi lë punë të hapur.** `shkarko_pacientin` anulon vetëm kërkesat e pacientit në PENDING (m10:373). Kërkesat ACCEPTED/IN_PROGRESS/ESCALATED, kërkesat e stafit dhe eskalimet te mjeku mbeten të hapura për një hospitalizim të mbyllur. *I verifikuar në kod.*
12. **Realtime për `hospitalizimet` pa politikë leximi.** Tabela shtohet në `supabase_realtime` (m17:278), por ka RLS (m10:134) pa asnjë politikë SELECT, prandaj klientët ka shumë gjasa të mos marrin ngjarje prej saj. *Dyshim (nuk u provua).*
13. **Dokumentimi klinik pa histori.** Ndarja dhe heqja e ndarjes së raportit (`ndaj_raportin_me_pacientin`, m15:150) dhe e terapisë nuk lënë gjurmë. `raportet_mjekesore` dhe `urdhrat_e_terapise` kanë vetëm kolona kohe, pa tabelë historie. *I verifikuar në kod.*
14. **Punë paralele e pa-commit-uar.** `supabase/migrations/20270103000000_m25_radha_dimensionet.sql`, ndryshimi te `m24` dhe T48 te `supabase/tests/10_rls_rpc_test.sql` janë në working tree pa evidencë ekzekutimi në `TEST_EVIDENCE.md`. *I verifikuar (`git status`).*
