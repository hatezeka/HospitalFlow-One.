# MASTER_AUDIT — SMART-01 (HospitalFlow One)

Data: 17.12.2026. Faza: **SMART-01, auditimi dhe arkitektura**. Asnjë ndryshim kodi nuk është bërë në këtë fazë.

## 1. Gjendja e repository-t

| Elementi | Vlera e verifikuar |
|---|---|
| Repository | `hatezeka/HospitalFlow-One.` |
| Branch aktiv | `feature/hospitalflow-one-pilot-hata` (i sinkronizuar me `origin`) |
| HEAD | `b5486c9` feat(admin): Chamber licences, public landing page and administration center |
| PR i hapur | #4 → `feature/hospitalflow-one-rbac-laptop` (branch-i i Erzës) |
| Branch-i i propozuar `feature/hospitalflow-one-smart-clinical-mobile` | **Nuk ekziston.** Nuk krijohet pa autorizim (rregull i projektit). |
| Projekti Supabase i testeve | `ldfelmxvlsnlhdvcnuwn` (prove, të dhëna sintetike), migrimet deri te M23 |
| Versioni publik | web + Android (EAS Update) në `a576059`; M22–M23 ende pa u publikuar |

## 2. Arkitektura reale (çfarë ekziston, jo çfarë supozon specifikimi)

Specifikimi SMART përmend teknologji që **nuk janë** arkitektura aktive e këtij projekti. Kjo është mospërputhja më e rëndësishme e auditimit:

| Specifikimi supozon | Realiteti në kod | Pasoja |
|---|---|---|
| NestJS si backend kryesor, REST API, OpenAPI, klient i tipizuar | Backend-i kryesor është **Supabase**: Postgres + RLS + funksione `SECURITY DEFINER` (RPC). `backend/` (NestJS) është skelet me `auth`, `common/auth` (permissions guard) dhe `requests/kerkesa-statusi`; aplikacioni mobil **nuk e thërret** atë. | Çdo funksionalitet i ri ndërtohet si migrim Supabase + RPC, jo si endpoint NestJS. Nuk krijohet backend i dytë (rregull i projektit). |
| SSE për rifreskim | **Supabase Realtime** (`useNdryshimeLive`, M9/M17), i filtruar nga RLS | "SSE" në specifikim = Realtime këtu. Nuk shtohet SSE. |
| Outbox + worker për njoftime | Tabela `njoftimet_push` + Edge Function `dergo-njoftimet` + Expo Push (M15–M16) | Kjo është "outbox"-i ekzistues. |
| Shumë institucione, izolim institucionesh, anëtarësi | **Një spital** (`lokacionet` me një `SPITALI`). Nuk ka tabelë institucionesh ose anëtarësie. | Testet 16 dhe 20 (institucion tjetër, revokim anëtarësie) nuk kanë objekt. Ekuivalenti më i afërt: çaktivizimi i llogarisë (M23) dhe licenca (M22). |
| "Clinic Pilot 1.0" që nuk lejon të dhëna pacientësh | Nuk ka profil "Clinic Pilot" në këtë repository. Kufiri ekzistues: **vetëm të dhëna sintetike**, projekti prove, demo pa validim klinik (AGENTS.md). | Kufiri zbatohet si: të dhëna sintetike + etiketa DEMO + pa publikim pa miratim. |
| Workflow ekzistues "Transport" | Nuk ka modul transporti. Ekziston **shoqërimi i pacientit** (M13: `kerko_shoqerim`, `vendos_shoqerimin`, `shenjo_arritjen`). | Transporti i brendshëm = zgjerim i shoqërimit, jo sistem i ri. |
| Turne | Nuk ka model turnesh. Ka `disponueshmeria` (status i vendosur nga vetë personi) dhe dorëzimin e ndërrimit (M11). | "Turni aktual" nuk mund të shfaqet pa model të ri (kërkon miratim). |

## 3. Inventari i ekraneve

### Mjeku (`KujdesiApp`, roli `DOCTOR`)
Skedat: **Kreu · Orari · Pacientët · Pasqyra · Aktiviteti · Profili**.
- Kreu (`MjekuHome`): eskalimet e reja/në shqyrtim, përgjigjja, refuzimi me arsye.
- Orari (`Terminet`): terminet e kërkuara nga pacientët, pranimi/refuzimi, oraret (`doctor_schedules`).
- Pacientët (`PacientetEShtruar` → `KartelaEPacientit`): pacientët e ekipit, kartela me shenjat vitale, shënimet, detyrat, mesazhet, raportet dhe terapitë.
- Dokumentimi (`DokumentimiMjekesor`): raporti (anamneza, ekzaminimi, diagnoza, plani) si draft → konfirmim; korrigjim me raport të ri; ndarja me pacientin; PDF me "DEMO, pa validim klinik". Urdhri i terapisë si tekst i lirë → detyrë e infermieres; ndërprerja me arsye.
- Detyrat e dërguara (`DetyratEDerguara`): progresi i detyrave që mjeku ia dha infermieres.
- Pasqyra / Aktiviteti (`FaqetEPasqyres`): numrat e vet dhe historia e veprimeve.
- Ftesat e lokacionit (`FtesaERe`, `FtesatEStafit`): dërgimi i vendit të takimit te pacienti me rrugën (Spitali → Kati → Reparti → Dhoma).

### Infermierja / Kryeinfermierja (`KujdesiApp`, `NURSE` / `HEAD_NURSE`)
Skedat: **Kreu · Pacientët · Detyrat · Termin · Ndihma · Profili**.
- Kreu (`InfermieriHome`): radha e kërkesave, pranimi atomik, fillimi, përfundimi, eskalimi te mjeku, konfirmimi i përgjigjes, anulimi.
- Detyrat (`RadhaEDetyrave`): pranimi dhe mbyllja ("U krye" / "Nuk u krye" me arsye); kontrollet e përsëritura.
- Kartela: shenjat vitale (`regjistro_shenjat`), shënimet infermierore, mesazhet me mjekun, kërkesa për pastrim, shkarkimi.
- Dorëzimi i ndërrimit (`DorezimiINderrimit`): drafti, konfirmimi, pranimi nga kolegia.
- Disponueshmëria (`Disponueshmeria`): I lirë / I zënë / Në pushim / Jashtë shërbimit.
- Kryeinfermierja: ricaktimi (`Ricaktimi`), kërkesat me vonesë, afatet e eskalimit, repartet e stafit, pasqyra e reparteve, inspektimi pas pastrimit.
- QR: skanimi i dhomës (`dhoma_nga_qr`) dhe i vendit (`skano_vendin`).

### Rolet e tjera
- Pacienti (`PacientiApp`): kërkesat me arsye, ndihma urgjente (me paralajmërimin për zilen dhe 112), terminet, raportet dhe terapitë e ndara, ftesat e vendit, shoqërimi.
- Pastrimi: radha e përbashkët, Merr → Fillo → U krye, lëshimi, fotot e dhomës (deri në 3, pa EXIF).
- Administratori (M22–M23): pasqyra, operacionet, stafi, struktura, raportet, auditimi, licencat.

## 4. Backend: tabelat dhe funksionet

- **42 tabela**, të gjitha me RLS. Tabelat klinike: `hospitalizimet`, `pacientet`, `ekipi_i_kujdesit`, `shenjat_vitale`, `shenimet_infermierore`, `raportet_mjekesore`, `urdhrat_e_terapise`, `detyrat_e_kujdesit`, `mesazhet_e_kujdesit`, `kontrollet_e_perseritura`, `dorezimet_e_nderrimit`.
- **~140 funksione RPC**. Çdo ndryshim statusi kalon përmes RPC me `_m5_kerko_rolin` (roli + licenca + llogaria aktive) dhe `_m11_qasja` (anëtarësia në ekipin e kujdesit).
- Qasja klinike = anëtarësi në `ekipi_i_kujdesit` të hospitalizimit (autorizim në nivel objekti).
- Idempotenca: `celesi_idempotence` te kërkesat; pranimi atomik (T06); mbrojtja nga shtypjet e dyfishta në UI (`usePressGuard`).
- Auditimi: `task_status_history`, `detyrat_historia`, `ftesat_historia`, `auditimi_admin` (M23, vetëm shtim).

## 5. Aftësitë native ekzistuese

| Aftësia | Paketa | Gjendja |
|---|---|---|
| Push | `expo-notifications` + Edge Function | IMPLEMENTED (tekst i përgjithshëm në lock screen; prekja hap ekranin pas kontrollit të serverit) |
| Biometria | `expo-local-authentication` | IMPLEMENTED (opsionale; kyçje pas 30 s në sfond) |
| Haptics | `expo-haptics` | IMPLEMENTED (butonat kryesorë) |
| Kamera / QR | `expo-camera` | IMPLEMENTED për QR; fotot e pastrimit me `expo-image-picker` |
| PDF | `expo-print` | IMPLEMENTED për raportin mjekësor |
| Sesioni i sigurt | `expo-secure-store` | IMPLEMENTED |
| Gjendja e rrjetit | `@react-native-community/netinfo` | IMPLEMENTED (banner; veprimet nuk dërgohen offline) |
| Mikrofoni | — | **I bllokuar qëllimisht** (`RECORD_AUDIO` në `blockedPermissions`, `microphonePermission: false`). Vendimi M20: zëri vetëm me diktimin e tastierës. |
| NFC | — | MISSING |
| Shkurtoret native | — | MISSING |
| Lokacioni GPS | — | Nuk përdoret (vendim: pa gjurmim) |

## 6. Rrjedhat midis roleve (të verifikuara me testet T01–T46)

Pacienti → kërkesë → infermierja pranon (atomik) → fillon → eskalon te mjeku → mjeku pranon / përgjigjet / refuzon → infermierja konfirmon → përfundon → pacienti sheh statusin. Mjeku → urdhër terapie / detyrë → infermierja pranon → "U krye" / "Nuk u krye". Infermierja / pacienti → kërkesë pastrimi → radha → pastruesi Merr → Fillo → U krye → (inspektim, nëse ndizet). Kryeinfermierja → ricakton kërkesën ose detyrën.

## 7. Vendime ekzistuese që specifikimi SMART i prek (kërkojnë vendim të ri të ekipit)

1. **M15:** pa katalog barnash, pa kontroll alergjish ose ndërveprimesh, pa sugjerime. SMART 3.4 kërkon katalogë diagnozash dhe barnash.
2. **M20:** pa radhë offline për veprimet klinike; mikrofoni i bllokuar. SMART 3.3, 4.5 dhe 5.4 kërkojnë zë dhe drafte offline.
3. **Privatësia:** pa gjurmim të vazhdueshëm të stafit. SMART 3.7 lejohet vetëm si lokacion institucional i zgjedhur me dorë (ekziston pjesërisht te ftesat).
4. **Fotot klinike:** sot fotot janë vetëm të dhomës pas pastrimit, pa pacientë. SMART 3.5 kërkon foto klinike të pacientit, që kërkon bazë pëlqimi.

Detajet: `SMART_FEATURE_MATRIX.md`, `INTEGRATION_ISSUE_REGISTER.md`, `IMPLEMENTATION_ROADMAP.md`.
