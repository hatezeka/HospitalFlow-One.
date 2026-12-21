# Skenarët ndër-role (A–G) dhe matja e cilësisë UX

Data: 17.12.2026. Përmban: *Cross-Role User Journey Maps* dhe bazën (baseline) për *UX Quality Measurement*.

Statusi i rezultateve:
- **Passed**: ekzekutuar realisht.
- **Failed**: ekzekutuar dhe dështoi.
- **Not Tested**: ende jo.

Asnjë përqindje subjektive. Çdo matje ka **baseline**, **pritjen**, **rezultatin real** dhe **evidencën**.

## 1. Skenarët

### A — Kërkesa e pacientit → infermierja pranon → kryen → pacienti sheh konfirmimin
- **Rrjedha sot:**
  1. Pacienti: pllaka → arsyeja → Dërgo (3 prekje).
  2. Infermierja: Kreu → karta → Prano → Fillo → Përfundo → konfirmo (5; 8 në native).
  3. Pacienti: rrjedha "Përfunduar" + push.
- **Mungesat:**
  - Teksti "Prit infermieren" para pranimit (UX01 §1.6).
  - Veprimet nuk janë në rreshtin e radhës.
  - Alert-et shtojnë prekje.
- **Testet:**
  - Autorizimi: pastruesi dhe admini nuk e shohin kërkesën; një infermiere tjetër nuk e përfundon kërkesën e marrë nga dikush tjetër.
  - Pranimi atomik nga dy infermiere njëkohësisht, ku njëra merr "u mor nga dikush".
  - Pa lidhje: Prano bllokohet.
  - Push te pacienti pa të dhëna klinike.

### B — Raportimi i infermieres → mjeku shqyrton → përgjigjet → infermierja merr përgjigjen
- **Rrjedha sot:** Detaji → Eskalo → mjeku: karta → Prano për rishikim → lloji → Dërgo → konfirmo (5) → infermierja: Konfirmo përgjigjen.
- **Mungesat:**
  - Mjeku nuk hap pacientin nga eskalimi.
  - Kreu e fsheh listën poshtë kartave.
  - Refuzimi dhe ricaktimi ekzistojnë (M17).
- **Testet:**
  - Mjeku jashtë ekipit merr 42501, dhe UI tregon mesazh të kuptueshëm.
  - Push A1 te infermierja.
  - Realtime në të dyja anët.

### C — Mjeku krijon raportin → shqyrton draftin → konfirmon → raporti i autorizuar bëhet i disponueshëm
- **Rrjedha sot:** Pacientët → kartela → Dokumentimi → Raport i ri → Konfirmo → dialogu (6).
- **Mungesat:**
  - Draft i dyfishuar kur konfirmimi dështon.
  - Pa parapamje.
  - Pa ruajtje automatike të draftit në server.
  - Kreu nuk çon te drafti.
- **Testet:**
  - Raporti i konfirmuar nuk ndryshon (korrigjimi bëhet me raport të ri).
  - Pacienti e sheh vetëm pas "Ndaj".
  - PDF me "DEMO, pa validim klinik".
  - Dështimi i rrjetit midis ruajtjes dhe konfirmimit nuk krijon dy drafte.

### D — Urdhri i terapisë → detyra e infermieres → administruar / nuk u administrua → mjeku sheh rezultatin
- **Rrjedha sot:** urdhri (6–7 prekje) → detyrë → Detyrat: Prano → U krye (3), ose kartela → Nuk u krye + arsye (5) → mjeku: Detyrat që kam dërguar.
- **Mungesat:**
  - "Nuk u krye" mungon te skeda Detyrat.
  - Urdhri nuk lidhet me detyrën në UI.
  - Mungon idempotenca e urdhrit.
- **Testet:**
  - Pa katalog dhe pa sugjerim dozash (kufiri M15).
  - Arsyeja është e detyrueshme për "Nuk u krye".
  - Ndërprerja e urdhrit anulon detyrat e hapura.

### E — Mjeku ndan vendin → pacienti e merr → konfirmon → mjeku sheh konfirmimin
- **Rrjedha sot:** kartela → Fto pacientin → vendi (1–4 çipa) → Dërgo (5–8) → pacienti: Hap → Konfirmo → mjeku: Ftesat.
- **Mungesat:**
  - Butoni i shpejtë në Kreu bën vetëm ftesë për koleg.
  - Nuk ka dialog konfirmimi para dërgimit.
- **Testet:**
  - QR pa të dhëna.
  - Teksti "vend i zgjedhur", jo "pozicion live".
  - Lidhja e thellë kur pacienti nuk është i kyçur.

### F — Infermierja kërkon pastrim → pastruesi pranon → plotëson checklist-ën → personi përgjegjës merr përditësimin
- **Rrjedha sot:** kartela → Kërkesat → Kërko pastrim (4–5) → pastruesi: Merre → Fillo → U krye → push te kërkuesi.
- **Mungesat:**
  - Nuk ka kërkesë pastrimi nga dhoma pa pacient.
  - **Checklist-a mungon** (porta U-7).
  - Nuk ka njoftim për "Për inspektim".
  - Nuk ka "Raporto problem".
- **Testet:**
  - Pastruesi nuk sheh të dhëna klinike.
  - Merre atomik.
  - Lësho me arsye.
  - Inspektimi ON/OFF.

### G — Infermierja që largohet përgatit dorëzimin → shqyrton → kolegia pranon përgjegjësitë
- **Rrjedha sot:** Dorëzimi → drafti nga serveri → shënim → Konfirmo (2–3) → kolegia: Prano → konfirmo.
- **Mungesat:**
  - Kërkesat e shërbimit nuk transferohen.
  - Nuk ka kufi reparti.
  - Konfirmimi bëhet pa dialog.
  - Nuk ka turne (G4).
- **Testet:**
  - Pranimi i parë fiton.
  - Rikonfirmimi mbishkruan draftin, dhe kjo dokumentohet.
  - Infermierja e repartit tjetër (pas U-6) nuk e sheh dorëzimin.

## 2. Baza e matjes (baseline nga kodi)

| Rrjedha | Roli | Prekje sot (web / native) | Pritja pas UX | Rezultati real | Evidenca |
|---|---|---|---|---|---|
| Prano dhe kryej kërkesën | Infermierja | 5 / 8 | ≤ 3 (veprimet në radhë, pa Alert për sukses) | Not Tested | — |
| Përgjigje eskalimi | Mjeku | 5 | ≤ 4 | Not Tested | — |
| Raport i konfirmuar | Mjeku | 6 | ≤ 4 (Vazhdo raportin nga Kreu) | Not Tested | — |
| Detyrë "Nuk u krye" | Infermierja | 5 + tekst | 3 + tekst | Not Tested | — |
| Kërkesë pastrimi | Infermierja | 4–5 | ≤ 3 (nga dhoma ose kartela) | Not Tested | — |
| Ftesë vendi për pacientin | Mjeku | 5–8 | ≤ 4 nga Kreu | Not Tested | — |
| Kërkesë e pacientit | Pacienti | 3 | 3 (mbetet) | Not Tested | — |
| Hapja e kartelës nga Kreu | Mjeku / infermierja | 2 | 1–2 (kërkim / radha) | Not Tested | — |

Metrikat e tjera, të matura te UX12 me të njëjtin format:
- Shkalla e përfundimit të detyrës dhe koha.
- Gabimet e navigimit dhe të futjes së të dhënave.
- Gabimet kritike të përdorshmërisë.
- Aksesueshmëria: checklist-a WCAG nga UX01 §5.
- Konsistenca vizuale: regresioni vizual.
- Performanca: koha deri te Kreu i gatshëm.

Matjet me njerëz (konfuzioni, koha) kërkojnë sesione me përdorues. Nëse nuk mbahen, shënohen **Not Tested** dhe nuk zëvendësohen me vlerësim.
