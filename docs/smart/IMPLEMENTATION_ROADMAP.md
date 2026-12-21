# IMPLEMENTATION_ROADMAP — SMART

Çdo fazë nis vetëm kur parakushtet janë plotësuar. Çdo migrim testohet në Postgres lokal (T-teste), pastaj aplikohet në prove vetëm me miratim. Pa commit, push ose publikim pa autorizim të veçantë.

## Portat e vendimit (para implementimit)

| Porta | Vendimi që duhet | Fazat që varen |
|---|---|---|
| **G0** | Branch-i: vazhdohet te `feature/hospitalflow-one-pilot-hata` apo krijohet `feature/hospitalflow-one-smart-clinical-mobile` nga `b5486c9`? | Të gjitha |
| **G1** | A lejohet mikrofoni në aplikacion (heq vendimin M20) dhe cili motor STT? Opsionet: (a) STT i pajisjes (`expo-speech-recognition`: iOS on-device kur mbështetet; Android mund të përdorë shërbimin e Google), (b) mbetet diktimi i tastierës. Pa dërgim audio te shërbime të jashtme pa miratim institucional. | SMART-04 (zëri) |
| **G2** | Burimi i katalogut të diagnozave (p.sh. ICD-10) dhe i barnave (lista e barnave të licencuara), me licencë përdorimi. Heq vendimin M15 vetëm për katalogun, jo për sugjerimet. | SMART-04 (katalogët) |
| **G3** | Baza e pëlqimit për fotot klinike të pacientit | SMART-05 (kamera klinike) |
| **G4** | Modeli i turneve (orari, kush cakton) | Turni në dashboard, handover sipas turnit |
| **G5** | Kategoritë e alarmit dhe protokolli i përshkallëzimit nga spitali | SMART-06 (emergjenca) |
| **G6** | Lejimi i drafteve lokale të enkriptuara (ndryshon pjesërisht M20) | SMART-07 (offline) |

Plani i UI/UX (UX01–UX13), me portat U-B dhe U-3 deri U-9, është te `ux/README.md`.

## Fazat

### SMART-01 — Audit & Architecture (kjo fazë)
Dokumentet në `docs/smart/`. **Rezultati:** inventari, matrica, plani dhe portat e vendimit. Pa ndryshim kodi.

### SMART-02 — Smart Dashboards *(G0 u vendos: branch-i i ri; në zhvillim)*
**Gjendja (17.12.2026):** pikat 1–4 të implementuara lokalisht (M24, T47, UI); pika 5 (kartela: infermierja përgjegjëse + historia e kërkesave) mbetet. M24 nuk është aplikuar në prove.

1. `mjeku_kreu()`: eskalimet sipas prioritetit dhe kohës, detyrat e dërguara që presin, raportet draft, terminet e sotme, specializimi, reparti, disponueshmëria.
2. `infermierja_kreu()` + `radha_ime()`: radha e unifikuar (kërkesat + detyrat + udhëzimet e mjekut) me kategoritë Urgjente · Prioritet i lartë · Rutinë · Te mjeku · Pret konfirmim · Në progres · Të përfunduara; filtrat.
3. Veprimet e shpejta për të dy rolet (vetëm veprime që ekzistojnë realisht).
4. Disponueshmëria: "Në vizitë", "Në konsultim" (migrim i vogël).
5. Kartela: infermierja përgjegjëse + historia e kërkesave.

Pa model turnesh (G4), "Turni" nuk shfaqet.

### SMART-03 — Smart Communication *(varet nga SMART-02)*
Statusi `NE_PROGRES` për detyrën; njoftim te mjeku kur detyra mbyllet; "Kontakto infermieren përgjegjëse" (mesazh në kontekstin e pacientit); "Kërko ndihmë nga kolegu"; njoftim te infermierja kur dhoma bëhet e gatshme. Realtime (jo SSE) + push ekzistues.

### SMART-04 — Smart Documentation *(pjesa pa zë varet nga SMART-02; zëri nga G1; katalogët nga G2)*
Fushat e reja të raportit (arsyeja e vizitës, vlerësimi, udhëzimet, kontrolli i ardhshëm), templates sipas specializimit, drafti automatik në server, PDF i përditësuar. Zëri dhe katalogët vetëm pas portave.

### SMART-05 — Native Mobile *(varet nga SMART-02)*
QR për shtratin dhe byzylykun e pacientit (ripërdor `kodi_publik`); shkurtoret native; haptics për skanimin; "i lexuar" për njoftimet. NFC dhe shkurtoret kërkojnë development build të ri (EAS Build: veprim cloud, me miratim). Kamera klinike pas G3.

### SMART-06 — Clinical & Operational Coordination
Ward rounds (`vizitat_e_repartit`); korrigjimi i auditueshëm i shenjave vitale; handover me terapitë aktive; transporti si zgjerim i shoqërimit; checklists operative (DEMO deri në miratimin e listave klinike); ndarja e vendit me infermieren me afat vlefshmërie. Emergjenca pas G5.

### SMART-07 — Security & Resilience
Riverifikimi i rolit, licencës dhe llogarisë në foreground; drafte offline të enkriptuara (G6); versionim për ndryshimet konkurruese (raporti draft, checklist-i); testet e konkurrencës.

### SMART-08 — Final Qualification
Testet e njësisë, DB dhe shfletuesit për çdo fazë; testimi në Android fizik; iOS fizik **BLOCKED** (nuk ka build iOS / llogari Apple Developer); aksesueshmëria (TalkBack/VoiceOver), regresioni T01–T46+, `TEST_EVIDENCE.md`, `ENGINEERING_REPORT.md`.

## Rendi i rekomanduar
SMART-02 → SMART-03 → SMART-06 (pjesët pa porta) → SMART-04 (pa zë) → SMART-05 → SMART-07 → SMART-08. Pjesët e bllokuara nga G1–G6 nisin vetëm pas vendimit.
