# MODELI.md — HospitalFlow One

## 1. Qëllimi

HospitalFlow One është aplikacion mobil për krijimin dhe
shfaqjen e kërkesave për pastrimin e dhomave.

Aplikacioni përdor Supabase për autentikim dhe ruajtjen
e kërkesave.

## 2. Tabela e aplikacionit

Emri: kerkesat_pastrimit

| Kolona | Përshkrimi |
|---|---|
| id | Identifikuesi unik i kërkesës |
| dhoma | Dhoma ku kërkohet pastrim |
| pershkrimi | Përshkrimi i pastrimit |
| prioriteti | Prioriteti i kërkesës |
| statusi | Gjendja e kërkesës |
| created_at | Koha e krijimit |

Tipat SQL dhe kufizimet e kolonave duhet të verifikohen
në Supabase përpara se të dokumentohen si përfundimtare.

## 3. Të dhënat që dërgon aplikacioni

Gjatë krijimit të një kërkese, aplikacioni dërgon:

- dhoma
- pershkrimi
- prioriteti
- statusi = ne_pritje

Aplikacioni nuk i dërgon shprehimisht id dhe created_at
gjatë krijimit. Mënyra e gjenerimit të tyre përcaktohet
nga databaza.

## 4. Leximi i të dhënave

Aplikacioni lexon:

- id
- dhoma
- pershkrimi
- prioriteti
- statusi
- created_at

Kërkesat renditen sipas created_at, nga më e reja.

## 5. Autentikimi

Aplikacioni përdor Supabase Auth.

Përdoruesi identifikohet përpara leximit të kërkesave.

Të dhënat e autentikimit menaxhohen nga Supabase Auth
dhe nuk janë pjesë e tabelës kerkesat_pastrimit.

## 6. Çfarë nuk ruhet në tabelën e kërkesave

Në operacionet aktuale të aplikacionit nuk dërgohen:

- Emri i pacientit
- Diagnoza e pacientit
- Numri personal i pacientit
- Të dhëna mjekësore
- Fotografi të pacientëve
- Vendndodhja GPS

Kjo përshkruan sjelljen e kodit të shqyrtuar, jo një
auditim të plotë të databazës.

## 7. Teknologjitë

- React Native
- Expo
- TypeScript
- Supabase Auth
- Supabase Database

## 8. Kufizimet

- Skema SQL ekzistuese nuk është verifikuar plotësisht.
- Politikat RLS u verifikuan në Supabase më 26.11.2026 (shih seksionin 12).
- Funksionalitetet e ardhshme nuk konsiderohen të
  implementuara vetëm sepse janë dokumentuar.

## 9. Projekti

HospitalFlow One është projekt mobil universitar,
i ndarë nga HospitalFlow Enterprise.

## 10. Struktura SQL e verifikuar

Struktura e tabelës kerkesat_pastrimit u kontrollua
në Supabase SQL Editor më 04.11.2026.

| Kolona | Tipi SQL | Nullable | Default |
|---|---|---|---|
| id | uuid | NO | gen_random_uuid() |
| dhoma | text | NO | Pa default |
| pershkrimi | text | NO | Pa default |
| prioriteti | text | NO | normal |
| statusi | text | NO | ne_pritje |
| created_at | timestamptz | NO | now() |

Këto janë tipat dhe vlerat automatike të konfirmuara.

Çelësi primar, kufizimet CHECK dhe politikat RLS
mbeten për verifikim.

Skedari supabase/migrations/20261104000100_kerkesat_pastrimit.sql dokumenton kolonat
e verifikuara, por nuk është migrim i plotë i databazës.

## 11. Hyrja dhe RLS (J6)

- Hyrja bëhet me Supabase Auth (email + fjalëkalim): `signUp` dhe `signInWithPassword` te `mobile/src/components/auth/LoginScreen.tsx`.
- `_layout.tsx` i ndan ekranet me `Stack.Protected`: pa sesion shihet vetëm `hyrja`, me sesion shihet lista.
- Tabela `kerkesat_pastrimit` ka kolonën `pronari_id` (default `auth.uid()`), që e vendos serveri. Aplikacioni nuk e dërgon.
- Policy-të e zhvillimit të javës 5 janë hequr. `anon` nuk ka qasje në tabelë.
- SQL-i i plotë është te `supabase/migrations/20261111000000_j6_hyrja_rls.sql`.
- Sesioni rifreskohet vetëm kur aplikacioni është në ekran (AppState) dhe mbyllet pas më shumë se 60 minutash larg aplikacionit (rifreskimi i faqes nuk e nxjerr përdoruesin).

## 12. Kush sheh çka

Të gjitha tabelat kanë RLS aktiv. Përdoruesi pa hyrë (`anon`) nuk sheh asgjë.

| Tabela | Kush lexon | Kush shkruan | Arsyeja |
|---|---|---|---|
| `kerkesat_pastrimit` | Vetëm pronari i rreshtit (`pronari_id = auth.uid()`) | Pronari shton dhe ndryshon vetëm rreshtat e vet | Secili përdorues sheh vetëm kërkesat e veta (policy `j6_leximi`, `j6_krijimi`, `j6_ndryshimi`) |
| `user_roles` | Vetëm rreshtin e vet | Askush nga aplikacioni; vetëm SQL Editor-i | Përdoruesi nuk duhet të mund ta ndryshojë vetë rolin e tij |
| `service_requests` | Krijuesi i kërkesës; infermierët, kryeinfermierja dhe admini; mjeku vetëm kërkesat që i janë eskaluar atij | Vetëm përmes funksioneve RPC (`krijo_kerkese`, `prano_kerkesen` etj.) | Infermierët duhet t'i shohin kërkesat e reja për t'i pranuar; mjeku sheh vetëm atë që i dërgohet |
| `task_status_history` | Kushdo që e sheh kërkesën përkatëse | Vetëm RPC (automatikisht në çdo ndryshim statusi) | Historia nuk duhet të ndryshohet nga klienti |
| `task_escalations` | Infermieri që eskaloi, mjeku i caktuar, infermierët dhe admini | Vetëm RPC `eskalo_te_mjeku` | Pacienti nuk e sheh arsyen klinike të eskalimit |
| `doctor_responses` | Kushdo që e sheh eskalimin përkatës | Vetëm mjeku i caktuar, përmes RPC `mjeku_pergjigjet` | Përgjigjja profesionale nuk mund të shkruhet nga infermieri |
| `response_acknowledgments` | Kushdo që e sheh përgjigjen | Vetëm infermieri i eskalimit, përmes RPC `infermieri_konfirmon` | Konfirmimi lidhet gjithmonë me personin përgjegjës |

Aplikacioni mobil ka vetëm leje `SELECT` në tabelat e M5. Çdo krijim dhe ndryshim statusi kalon nëpër funksione RPC që kontrollojnë rolin dhe statusin në server (`supabase/migrations/20261125000000_m5_motori_kerkesave.sql`).

## 13. Rolet

- Rolet ruhen në tabelën `user_roles` (tipi `app_role`): `ADMIN`, `DOCTOR`, `NURSE`, `HEAD_NURSE`, `PATIENT`, `CLEANER`.
- Çdo llogari e re merr automatikisht rolin `PATIENT` (trigger `assign_default_role`).
- Roli ndryshohet **vetëm nga SQL Editor-i** i Supabase. Nuk ruhet kurrë në `user_metadata`, sepse atë mund ta ndryshojë vetë përdoruesi.
- Në aplikacion: `NURSE`/`HEAD_NURSE` hapin panelin e infermierit, `DOCTOR` panelin e mjekut, `CLEANER`/`ADMIN` ekranin e kërkesave për pastrim. Llogaritë pa rol ose me `PATIENT` shohin ekranin "Pa qasje" dhe nuk krijojnë kërkesa as në server (migrimi m7).
- Llogaritë testuese (`@test.hf`) janë sintetike dhe përdoren vetëm për demonstrim dhe teste.

## 14. Përdorimi i AI

| Çka pyetëm | Çka mbajtëm |
|---|---|
| Ide për dizajnin e aplikacionit, bazuar në aplikacione shëndetësore | Dizajni navy/blu me ngjyrat që i zgjodhëm vetë (#113855, #3276A9) |
| Pse aplikacioni jepte "hostname could not be found" | `.env` kishte adresë dhe çelës shembull; i zëvendësuam me ato të projektit |
| Si të mos kërkohet hyrja sa herë hapet aplikacioni | Rifreskimi me AppState dhe dalja automatike pas 60 minutash pa aktivitet |
| Si të implementohet moduli Mjek & Infermier nga `README.md` | Rritja 1: motori i kërkesave, RPC + RLS, panelet e infermierit dhe mjekut, testet E2E (24/24) |
| Si të krahasohet projekti me kërkesat e J5–J6 | Lista e asaj që mungonte (ky seksion, `PROGRES.md`, fikja e "Confirm email") |

Policy-të RLS i kontrolluam vetë në Supabase. Rregullat "kush sheh çka" duhet t'i shpjegojë çdo anëtar me fjalët e veta, pa AI.
