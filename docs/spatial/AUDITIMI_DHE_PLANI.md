# Smart Hospital Digital Twin: auditimi (Faza 0) dhe plani i fazave

Data: 17.12.2026. Branch: `feature/hospitalflow-one-smart-clinical-mobile` (lokal, pa push).
Ky dokument është përgjigjja e Fazës 0 të "Universal Smart Hospital Digital Twin & Intelligent Indoor Navigation".
Asnjë ndryshim strukturor nuk është bërë për këtë program; gjithçka më poshtë është e verifikuar në kod ose shënuar si supozim.

## 1. Çfarë ekziston (e verifikuar në kod)

| Fusha | Ku | Çfarë bën | Ripërdoret? |
|---|---|---|---|
| Hierarkia hapësinore | `lokacionet` (M13) | Spitali → Ndërtesa → Kati → Reparti → Dhoma → Shtrati; id e qëndrueshme, `kodi` unik brenda prindit, `udhezimet` (≤ 300), `aksesueshem`, `aktiv` (pa fshirje), `kodi_publik` i rastësishëm për QR | **Po, si bazë.** Nuk krijohet hierarki paralele. |
| Kontrolli i niveleve | `_m13_kontrollo_prindin`, `shto_lokacionin`, `vendos_lokacionin_aktiv` | Serveri zbaton rendin e niveleve; çaktivizim, jo fshirje | Po |
| Rruga tekstuale | `_m13_rruga`, `rrugaNgaLista`, `rrugaPaShkalle` | Rruga nivel pas niveli me udhëzimet e stafit | Po, si "udhëzim njerëzor" krahas grafit |
| Skema 2D | `planimetria` (M18/M21), `katet_me_planimetri`, `planimetria_e_katit`, `vendos_pozicionin` | Drejtkëndësha të dhomave në 0–100 të katit; `demo` derisa administratori vendos pozicionin real | Po, si gjeometri e dhomave në versionin 1 |
| Statusi i dhomës | `dhomat_me_status` (M16–M29) | E zënë / Për pastrim / Në pastrim / Për inspektim / Me pengesë / E gatshme, vetëm nga veprime të konfirmuara | Po, si shtresë statusi në hartë |
| Destinacioni për pacientin | `ftesat_e_lokacionit` (M13/M14), `dergo_ftesen`, `skano_vendin` | Stafi i dërgon pacientit vendin; pacienti e sheh vetëm përmes ftesës; arritja konfirmohet me dorë ose me QR të verifikuar | **Po, kjo është rrjedha "Doctor → Patient → Map".** |
| QR i vendit | `kodi_publik`, `EtiketatQR`, `SkaneriIVendit` | QR pa të dhëna, vetëm kod i rastësishëm | Po, si burim "QR location confirmation" |
| Shoqërimi | `vendos_shoqerimin`, `kerko_shoqerim` | Pacienti që s'mund të shkojë vetë nuk merr udhëzime; krijohet kërkesë shoqërimi | Po, rregulli mbetet |
| Realtime | `m9_realtime` + `useNdryshimeLive` | Supabase Realtime me RLS | Po; pa arkitekturë të dytë |
| Ruajtja e skedarëve | bucket privat `evidenca` (M20) | Shembull i bucket-it privat me kufij madhësie dhe tipi | Model për bucket-in e hartave |
| Administrimi | `features/admin/Struktura.tsx` (M23), `SkemaEKatit` me `redaktues` | Admini shton nivele dhe vendos pozicionin e dhomës | Po, zgjerohet në "Map Builder" |
| Harta e stafit | `features/lokacionet/OrientimiDemo.tsx` (skeda "Harta") | Kërkim dhome, skemë DEMO, rruga tekstuale | Po, bëhet "Smart Map 2D" |

## 2. Hendeku ndaj programit (e verifikuar)

| Kërkesa | Gjendja |
|---|---|
| Korridore, dyer, ashensorë, shkallë, hyrje, recepsion, dalje emergjence si objekte | **Mungon.** `lokacionet` ka vetëm 6 nivele; nuk ka nyje qarkullimi. |
| Graf navigimi me pesha (nyje + lidhje), A*/Dijkstra | **Mungon.** Rruga sot është vetëm lista e prindërve. |
| Versionet e hartës (Draft → Validim → Publikuar → Arkivuar, rikthim) | **Mungon.** `planimetria` ndryshon në vend, pa histori versionesh. |
| Zona të kufizuara sipas rolit, mbyllje të përkohshme | **Mungon** (ka vetëm `aktiv` dhe `aksesueshem` për çdo vend). |
| Shumë spitale / izolim tenant-i | **Mungon.** Një projekt Supabase = një spital. `lokacionet` lejon disa rrënjë `SPITALI`, por stafi dhe të dhënat klinike nuk lidhen me spitalin. |
| Roli i recepsionit | **Mungon.** `app_role`: ADMIN, DOCTOR, NURSE, HEAD_NURSE, PATIENT, CLEANER. |
| Importi GLB/glTF/SVG/PNG/JPEG | **Mungon.** Nuk ka bucket hartash dhe as `expo-document-picker`. |
| 3D | **Mungon.** Nuk janë instaluar `three`, `@react-three/fiber`, `expo-gl`. |
| Vendndodhje me burim, kohë, besueshmëri, skadim | **Pjesërisht:** vetëm arritja te ftesa (`MANUALE` / `QR_E_VERIFIKUAR`). |
| Harta offline e ruajtur | **Mungon.** |
| NFC / BLE / UWB / Wi-Fi | **Mungon dhe kërkon hardware.** |

Expo: SDK 58, RN 0.88.1, `react-native-svg` 15.16 (Expo Go), web `output: static` (EAS Hosting). `eas.json` ka vetëm `preview` (APK) dhe `production`, pa profil `development`. Nëse 3D kërkon development build, kjo nuk është verifikuar ende; shih portën G-S2.

## 3. Vendimet arkitekturore të propozuara

1. **Pa hierarki paralele.** `lokacionet` mbetet burimi i vetëm për Spitali → Shtrat. Objektet e reja hapësinore lidhen me `lokacionet.id` kur përfaqësojnë një vend ekzistues.
2. **Shtresë versionesh mbi `lokacionet`** (migrimi M30, emrat përfundimtarë në Fazën S1):
   - `harta_versionet`: spitali (rrënja `SPITALI`), numri, statusi `DRAFT | VALIDIMI_DESHTOI | E_VALIDUAR | PUBLIKUAR | ARKIVUAR`, autori dhe koha. Vetëm një version i publikuar për spital.
   - `harta_objektet`: versioni, kati, lloji (DHOME, KORRIDOR, DERE, ASHENSOR, SHKALLE, HYRJE, RECEPSION, LABORATOR, FARMACI, DALJE_EMERGJENCE, ZONE_E_KUFIZUAR), `lokacioni_id` kur ka, gjeometria (drejtkëndësh/poligon në 0–100), aksesueshmëria, statusi operacional.
   - `harta_nyjet` dhe `harta_lidhjet`: grafi i versionit; lidhja ka distancën (m), aksesueshmërinë, kalimin e katit ose ndërtesës, mbylljen e përkohshme (`mbyllur_deri`) dhe rolet e lejuara.
   - Versioni i publikuar nuk ndryshon kurrë; ndryshimi bëhet në draft të ri. Rikthimi = ripublikim i një versioni të arkivuar. Kërkesat, detyrat dhe ftesat vazhdojnë t'i referojnë `lokacionet.id`, prandaj historia ruhet edhe kur harta ndryshon.
   - `planimetria` ekzistuese kopjohet si versioni 1 (DEMO mbetet DEMO).
3. **Rruga llogaritet në server.** RPC `llogarit_rrugen(nga, deri, opsionet)` (Dijkstra mbi versionin e publikuar) zbaton së pari rregullat e rolit dhe zonat e kufizuara, pastaj kthen hapat sipas katit. Klienti nuk ka logjikë rrugësh të dyfishtë. Pa pikënisje të konfirmuar, RPC kthen "kërkohet pikënisja", jo një vend të sajuar.
4. **Vendndodhja ka burim.** `vendndodhjet_e_konfirmuara`: burimi (`MANUALE | E_CAKTUAR | QR`), koha, skadimi i shkurtër, vetëm për përdoruesin vetë. Pa gjurmim të vazhdueshëm dhe pa "ju jeni këtu" pa konfirmim. NFC, BLE, UWB dhe Wi-Fi mbeten vetëm si ndërfaqe, në pritje të hardware-it.
5. **Statusi në hartë = statusi real.** Ngjyrat e dhomave vijnë nga `dhomat_me_status`, kërkesat dhe detyrat nga funksionet ekzistuese. Disa gjendje njëkohësisht shfaqen me ikona dhe tekst, jo me një ngjyrë që mbulon tjetrën.
6. **Gjeometria është e ndjeshme.** Lexohet vetëm nga stafi dhe vetëm versioni i publikuar. Pacienti merr vetëm rrugën drejt destinacionit të ftesës, pa harta të zonave të stafit.
7. **Jo sistem evakuimi.** Daljet e emergjencës shfaqen si informacion, me shënimin se sinjalistika fizike dhe procedurat e spitalit kanë përparësi.

## 4. Fazat dhe varësitë

| Faza | Përmbajtja | Varet nga | Kërkon miratim të veçantë? |
|---|---|---|---|
| **S1** | Migrimi M30: versionet, objektet, nyjet, lidhjet, rregullat e qasjes, vendndodhjet; RLS dhe GRANT; versioni 1 nga `planimetria`; teste DB | — | Vetëm për aplikim në prove |
| **S2** | Motori i rrugëve në server (Dijkstra; aksesueshme, preferon ashensorin ose shkallët, shumë kate dhe ndërtesa, shmang zonat e kufizuara dhe mbylljet) + validimi i lidhshmërisë; tre spitale fiktive A/B/C në seed-in lokal | S1 | — |
| **S3** | Map Builder në administrim (2D): objektet, nyjet, lidhjet, ashensorët dhe shkallët, zonat, validimi, publikimi, rikthimi | S1, S2 | — |
| **S4** | Smart Map 2D + Navigimi në skedën "Harta": zoom/pan, filtrat e reparteve, vizatimi i rrugës, hapat kat pas kati, distanca, rruga e aksesueshme, pikënisja me dorë ose QR | S2 | — |
| **S5** | Lidhja me rolet ekzistuese: infermierja (kërkesat dhe detyrat sipas dhomës), kryeinfermierja (ngarkesa sipas repartit dhe dhomës), mjeku (dhomat e pacientëve, dërgimi i destinacionit), pacienti (ftesa → harta → rruga), pastruesi (radha në hartë) | S4 | — |
| **S6** | Realtime (publikimi i versionit, statuset), harta e fundit e ruajtur offline me paralajmërim "jo live" | S4 | — |
| **S7** | Importi i imazheve 2D (SVG/PNG/JPEG) si sfond kati, me shkallëzim dhe rrotullim, në bucket privat | S3 | **Po:** bucket i ri në cloud dhe varësia `expo-document-picker` |
| **S8** | 3D (GLB/glTF): rrotullim, zoom, izolim kati, theksimi i dhomës dhe i rrugës, me rënie te 2D | S3, S7 | **Po:** varësitë e reja `three`, `@react-three/fiber`, `expo-gl`; prova në telefon |

Dokumentet e kërkuara (`UNIVERSAL_SPATIAL_ARCHITECTURE.md`, `NAVIGATION_ENGINE.md` etj.) shkruhen në fazën që i realizon, jo paraprakisht.

## 5. Portat (vendime që nuk i marr vetë)

| Porta | Pyetja | Pa vendim |
|---|---|---|
| G-S1 | Shumë spitale me izolim të plotë: kërkon lidhjen e çdo përdoruesi dhe çdo tabele klinike me spitalin, pra ndryshim të RLS kudo | Shtresa hapësinore mbahet sipas `spitali_id`, gati për tenant, por projekti mbetet një spital për projekt Supabase |
| G-S2 | Varësitë 3D dhe nëse lejohet development build | Vetëm 2D (S1–S7) |
| G-S3 | Bucket-i i hartave dhe ngarkimi i skedarëve në cloud | Gjeometria futet me dorë në Map Builder, pa sfond të importuar |
| G-S4 | Roli i ri RECEPTIONIST (enum, RLS, ekran) | Faza 11 bllokohet; mjeku dhe infermierja vazhdojnë të dërgojnë destinacione |
| G-S5 | BIM/IFC | Jashtë fushës: nuk ka pipeline konvertimi të validuar |
| G-S6 | NFC / BLE / UWB / Wi-Fi | Vetëm ndërfaqja e ofruesit; PENDING HARDWARE |

## 6. Kufizimet që mbeten edhe pas planit

- Nuk ka planimetri reale të spitalit: të dhënat e provës janë sintetike dhe shfaqen DEMO.
- Nuk ka matje performance në telefona realë derisa të provohet në pajisje.
- Validimi në spital fizik dhe sinjalistika reale nuk zëvendësohen nga testet automatike.

## 7. Statusi pas "Po, nisi lokalisht" (17.12.2026)

Lokal, dhe që nga 18.12.2026 edhe në prove ("Po, aplikoje"); jo në projektin e ekipit. Asnjë varësi e re, asnjë commit.

| Faza | Gjendja | Shënim |
|---|---|---|
| S1 | E realizuar lokalisht | Migrimi M30 + seed-i i grafit DEMO; T53–T56 Passed. Objektet e përgjithshme (sallat, zonat si poligone) nuk u shtuan: nyjet e tipizuara mbulojnë recepsionin, laboratorin, farmacinë dhe daljet. |
| S2 | E realizuar lokalisht | Dijkstra në server me rolet, zonat, mbylljet dhe katër mënyrat; spitalet fiktive A/B/C janë në testet DB, jo në seed. Kontrata: `NAVIGATION_ENGINE.md`. |
| S3 | E realizuar, pa test në shfletues | Ndërtuesi te administratori. Nuk u provua në shfletues: kërkon kyçjen e administratorit dhe M30 në server. |
| S4 | Pjesërisht | Pikënisja (me dorë / kodi QR), mënyrat, hapat, katet dhe vija mbi skemë: po. Zoom/pan dhe filtri i repartit: jo. Kamera për QR-në te harta: jo (kodi shkruhet). |
| S5 | Pjesërisht | "Hap në hartë" nga detajet e kërkesës (stafi); "Shiko rrugën" te ftesa e pacientit. Jo ende: shenjat e radhës mbi dhomat, ngarkesa e kryeinfermieres në hartë, radha e pastruesit në hartë, ekrani i mbylljeve për kryeinfermieren (RPC ekziston). |
| S6 | Pjesërisht | Realtime i versionit dhe i mbylljeve → rruga "e vjetëruar"; pa lidhje → "jo live" me orën. Rruga e fundit mbahet vetëm në memorie gjatë sesionit, jo në pajisje. |
| S7, S8 | Të pa nisura | Presin portat G-S2 dhe G-S3. |
