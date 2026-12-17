# SMART_FEATURE_MATRIX — SMART-01

Statuset: **IMPLEMENTED** · **PARTIAL** · **MISSING** · **BLOCKED** (pret vendim, të dhëna ose cloud) · **NOT TESTED** (ekziston në kod, pa provë në pajisje).
Backend = Supabase (migrim + RPC + RLS). "Pa ndryshim" = përdoret ajo që ekziston.

## Moduli i mjekut

| FEATURE | CURRENT STATE | REQUIRED CHANGES | BACKEND | MOBILE | SECURITY | TESTING |
|---|---|---|---|---|---|---|
| 3.1 Doctor Dashboard | **SMART-02: IMPLEMENTED lokalisht (NOT TESTED në prove)**. Para: PARTIAL: Kreu ka eskalimet; Pasqyra ka numrat e vet; terminet te Orari | Kreu i unifikuar sipas rëndësisë: eskalimet → detyrat që presin rishikim → raportet draft → vizitat e sotme; specializimi, reparti, disponueshmëria; veprimet e shpejta | RPC lexuese `mjeku_kreu()` (agregim nga tabelat ekzistuese) | Ridizajn i `MjekuHome` brenda navigimit ekzistues | Vetëm pacientët e ekipit (`_m11_qasja`) | Jest + DB test + shfletues |
| Quick Actions (mjeku) | PARTIAL: raporti, detyra dhe ftesa ekzistojnë, por janë 2–3 ekrane larg | Shirit veprimesh: Raport i ri · Skano · Kontakto infermierin · Regjistro vizitën · Konsultimet · Ndaj vendin | Pa ndryshim (përveç "Regjistro vizitën", shih 3.8) | Komponent i ri | Çdo veprim kalon kontrollin e serverit | Shfletues |
| 3.2 Patient Workspace | PARTIAL: `KartelaEPacientit` ka episodin, dhomën, shenjat, shënimet, detyrat, mesazhet, raportet, terapitë | Shtim: infermierja përgjegjëse, historia e kërkesave në të njëjtën faqe, seksione me prioritet. Laboratori dhe dokumentet: **MISSING** (nuk ka të dhëna) | `kartela_e_pacientit` zgjerohet me infermieren dhe kërkesat | Riorganizim i kartelës (pa ekran të dytë) | Pa ndryshim në qasje | DB test |
| Rezultatet laboratorike / dokumentet | MISSING | Kërkon burim të dhënash (sistem laboratori) | — | — | — | BLOCKED (pa burim) |
| 3.3 Smart Voice Report | PARTIAL: raporti me fusha + draft + konfirmim + versione (korrigjim) + PDF. Diktimi me tastierën e telefonit. | Mikrofoni në aplikacion + speech-to-text: **BLOCKED** (vendimi M20 + nevojitet mekanizëm STT i miratuar; pa dërgim audio jashtë). E mundshme pa zë: fushat shtesë (arsyeja, vlerësimi, udhëzimet, kontrolli i ardhshëm), templates sipas specializimit, drafti automatik | Migrim: kolonat e reja te `raportet_mjekesore`; tabelë `shabllonet_e_raportit` | Formulari i zgjeruar | Miratimi vetëm nga mjeku autor; raporti i konfirmuar nuk ndryshon | DB + Jest |
| 3.4 Diagnoza & barnat | BLOCKED: vendimi M15 (pa katalog, pa alergji, pa sugjerime) | Katalog i miratuar diagnozash (p.sh. ICD-10) dhe barnash nga burim zyrtar i verifikuar; alergjitë vetëm nga të dhëna të besueshme | Tabela katalogësh (read-only) | Kërkim + favoritet + të fundit | Pa sugjerime automatike; mungesa e informacionit ≠ "pa alergji" | — |
| 3.5 Clinical Camera | MISSING për pacientë; IMPLEMENTED për dhomën pas pastrimit (bucket privat, pa EXIF) | Kërkon bazë pëlqimi të dokumentuar; ripërdor modelin e `evidencat_e_pastrimit` | Bucket privat `klinike`, tabelë me autorin, kohën dhe episodin; auditim i qasjes | Kamera brenda aplikacionit, pa galeri | Pa lidhje publike, URL të nënshkruara me afat | BLOCKED deri në vendimin për pëlqimin |
| 3.6 Doctor–Nurse Connect | IMPLEMENTED: `krijo_detyren`, `prano_detyren`, `mbyll_detyren`, `detyrat_e_mia_te_derguara`, `dergo_mesazh` / `konfirmo_mesazhin`, push | Mungon: "Fillo" (statusi në progres) për detyrën; njoftimi te mjeku kur detyra mbyllet; kontakti i drejtpërdrejtë me infermieren përgjegjëse | Migrim i vogël: statusi `NE_PROGRES` + njoftim | Progresi te `DetyratEDerguara` | Validim në server | DB + push (pajisje) |
| 3.7 Doctor Location | PARTIAL: ftesat e lokacionit te pacienti (M13), me rrugën institucionale | Ndarje me infermieren; vlefshmëria; ndalimi i ndarjes; pika e takimit | Zgjerim i `ftesat_e_lokacionit` | `FtesaERe` | Vetëm vend i zgjedhur me dorë, pa GPS, pa gjurmim | DB |
| 3.8 Ward Rounds | PARTIAL: pacientët e ekipit + kontrollet e përsëritura | Lista e vizitës së ditës, rendi, Fillo / Përfundo vizitën, drafti | Tabelë `vizitat_e_repartit` + RPC | Ekran i ri brenda skedës Pacientët | Vetëm pacientët e ekipit | DB + shfletues |
| 3.9 Doctor Availability | **SMART-02: IMPLEMENTED lokalisht**. Para: PARTIAL: 4 statuse (I lirë, I zënë, Në pushim, Jashtë shërbimit) | Shtim: "Në vizitë", "Në konsultim" | Migrim: zgjerim i CHECK te `disponueshmeria` | Zgjedhësi | Statusi ≠ lokacion fizik | DB |

## Moduli i infermieres

| FEATURE | CURRENT STATE | REQUIRED CHANGES | BACKEND | MOBILE | SECURITY | TESTING |
|---|---|---|---|---|---|---|
| 4.1 Nurse Dashboard | PARTIAL: radha e kërkesave + skedat; pa turn | Seksionet: urgjente, në progres, udhëzimet e mjekut, me vonesë; veprimet e shpejta | RPC lexuese `infermierja_kreu()` | Ridizajn i `InfermieriHome` | Si sot | Jest + shfletues |
| Turni aktual | MISSING | Model turnesh | Tabelë turnesh | — | — | BLOCKED (kërkon vendim, shih roadmap) |
| 4.2 Smart Task Queue | **SMART-02: IMPLEMENTED lokalisht (NOT TESTED në prove)**. Para: PARTIAL: kërkesat dhe detyrat në dy lista; prioriteti nga serveri | Një radhë e unifikuar me kategoritë e specifikimit dhe filtrat; ngjyrë + tekst + ikonë | RPC `radha_ime()` që bashkon kërkesat + detyrat | Komponent i ri | Si sot | Jest |
| 4.3 One Click Response | IMPLEMENTED: pranim atomik, mbrojtje nga klikimet e dyfishta, pa përfundim me eskalim të hapur, pacienti sheh vetëm statusin | — | Pa ndryshim | Pa ndryshim | — | Regresion (T06 e të tjerë) |
| 4.4 QR & NFC | QR IMPLEMENTED për dhomën dhe vendin (kod i rastësishëm, verifikim në server). Pacienti / shtrati / pajisja me QR: PARTIAL. NFC: MISSING | QR i shtratit dhe i pacientit (byzylyk) duke ripërdorur `kodi_publik`; NFC si leximi i të njëjtit kod | NFC: pa ndryshim backend | NFC kërkon paketë native (`react-native-nfc-manager`) + development build | Kodi nuk mbart të dhëna; serveri vendos qasjen | NFC: vetëm pajisje fizike |
| 4.5 Nursing Voice Notes | PARTIAL: diktimi i tastierës te shënimet | Si 3.3: mikrofoni BLOCKED | — | — | — | — |
| 4.6 Observations | IMPLEMENTED: TA, pulsi, temperatura, SpO2, frymëmarrja, shënimi, autori, koha, historia | Korrigjimi i auditueshëm (sot pa korrigjim); njoftim te mjeku përgjegjës | Migrim: `korrigjon_id` + RPC | Butoni "Korrigjo" | Pa pragje automatike | DB |
| 4.7 Shift Handover | IMPLEMENTED: draft nga të dhënat, verifikim, pranim, kryeinfermierja e sheh | Përmbledhja të ketë edhe terapitë aktive dhe konsultimet në pritje | `draft_i_dorezimit` zgjerohet | — | — | DB |
| 4.8 Nursing Checklists | MISSING | Lista të versionuara nga institucioni; hapat me status, autor, kohë, evidencë | Tabela `listat_e_kontrollit`, `versionet`, `hapat`, `plotesimet` | Ekran i ri | Përmbajtja klinike miratohet nga institucioni | BLOCKED për listat klinike; operative mund të nisin me DEMO |
| 4.9 Cleaning Request | IMPLEMENTED: `kerko_pastrimin`, radha, live, inspektimi | Njoftim te infermierja kur dhoma bëhet e gatshme | Trigger njoftimi | — | — | Push në pajisje |
| 4.10 Transport | PARTIAL: shoqërimi i pacientit (M13) | Nisja, destinacioni, koha, lloji, përgjegjësi | Zgjerim i shoqërimit, jo sistem i ri | — | Pa të dhëna klinike te transporti | DB |
| 4.11 Staff Availability | IMPLEMENTED: `stafi_me_repartet`, `mjeket_e_disponueshem` | "Kërko ndihmë nga kolegu" | RPC + njoftim | Buton | Pa "afër fizikisht" | DB |
| 4.12 Emergency Coordination | PARTIAL: ndihma urgjente nga pacienti (prioritet i lartë, paralajmërim 112) | Alarmi i stafit me kategori të miratuara, konfirmim marrjeje, historik | Tabelë alarmesh + RPC | Ekran | "I dorëzuar" vetëm pas konfirmimit të serverit; nuk zëvendëson sistemin zyrtar | BLOCKED: kategoritë dhe përshkallëzimi duhen nga protokolli i spitalit |

## Mobile native

| FEATURE | CURRENT STATE | REQUIRED CHANGES | TESTING |
|---|---|---|---|
| 5.1 Push | IMPLEMENTED (dërguar / i hapur). "I lexuar" ≠ "detyra e pranuar" dallohet. | Statusi "i lexuar" mungon | Pajisje fizike |
| 5.2 Biometria | IMPLEMENTED (rihapja) | Riautentikim lokal para konfirmimit të raportit (opsional) | Pajisje fizike |
| 5.3 Haptics | IMPLEMENTED | Skanimi i suksesshëm dhe gabimet | Pajisje fizike |
| 5.4 Offline drafts | MISSING (vendim M20: pa radhë offline) | Drafte të enkriptuara vetëm për tekstin (raporti, shënimi); asnjë veprim nuk "ndodh" offline | Pajisje + Jest |
| 5.5 Lejet | IMPLEMENTED për kamerën dhe njoftimet; mikrofoni i bllokuar; NFC mungon | Kërkesë leje vetëm kur zgjidhet funksioni | Pajisje |
| 5.6 Shortcuts | MISSING | `expo-quick-actions` ose konfigurim native + kontroll sesioni | Pajisje |
| 5.7 Background / Foreground | IMPLEMENTED: Realtime rilidhet, rifreskim në foreground, kyçja biometrike | Riverifikimi i rolit, licencës dhe llogarisë në foreground | Pajisje |

## Integrimi me rolet e tjera

| FEATURE | CURRENT STATE |
|---|---|
| Kryeinfermierja: ngarkesa, caktimet, vonesat, dorëzimet, rishpërndarja, pastrimi | IMPLEMENTED (M11–M21); "ngarkesa" sipas personit ekziston te administratori (M23), jo ende te kryeinfermierja |
| Pacienti: kërkesa, statusi, udhëzimet, vendi i takimit, konfirmimi | IMPLEMENTED |
| Pastrimi: checklist-i para dorëzimit për inspektim | PARTIAL (inspektimi po; checklist-i jo) |
| Administratori: repartet, rolet, kategoritë, turnet, statistikat, auditimi | IMPLEMENTED përveç kategorive operative të konfigurueshme dhe turneve (MISSING) |
