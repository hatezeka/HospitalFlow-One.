# UX02–UX03 — Arkitektura Smart UI/UX: konteksti, veprimet, navigimi

Data: 17.12.2026. Ky është **propozim për miratim**; asgjë nuk është implementuar. Bazohet te auditimi `UX01_INVENTARI_DHE_AUDITIMI.md` dhe te kufijtë e `../SECURITY_MODEL.md` dhe `../AI_GOVERNANCE.md`.

Përmban: *Smart UI/UX Architecture*, *Context Engine Specification*, *Smart Action Matrix*, *Role-Based Dashboard Specifications*, *Patient Workspace Specification*, *Navigation Flow Diagrams* dhe *Mobile vs Web Matrix*.

## 0. Parimet që nuk ndryshojnë

1. **Serveri vendos.** Lejet, statuset dhe tranzicionet vendosen nga RLS dhe RPC. Klienti vetëm shfaq atë që serveri lejon; nuk mban kopjen e vet të rregullave.
2. **"Inteligjente" do të thotë deterministe.** Renditja, "veprimi i radhës" dhe kategoritë janë rregulla SQL ose tabela të shkruara. Nuk ka AI, nuk ka sugjerime klinike dhe nuk ka diagnoza ose doza.
3. **Asnjë sukses para serverit** dhe asnjë "po vjen" pa status të konfirmuar.
4. **Nuk krijohet backend i dytë.** Çdo e dhënë e re vjen nga Supabase (migrim i miratuar).
5. **Ndryshim gradual.** Nuk ka ridizajnim nga zero; komponentët e verifikuar mbeten.

---

## 1. Motori i kontekstit (Context Engine)

Një shtresë e vetme në klient, `mobile/src/konteksti/`, që **mbledh** kontekstin nga burimet ekzistuese dhe ua jep ekraneve. Nuk llogarit leje.

### 1.1 Konteksti i përdoruesit — `useKontekstiIPerdoruesit()`

| Fusha | Burimi sot | Shënim |
|---|---|---|
| userId, roli | `sesioni` + `merrRolin` (`app/index.tsx`) | Ekziston |
| Llogaria aktive, licenca | `licenca_ime`, bllokimi në `index.tsx:391-458` | Ekziston |
| Spitali | Një spital (`lokacionet` SPITALI) | Nuk ka shumë spitale (jashtë fushës) |
| Reparti | RPC `reparti_im` | Ekziston |
| Disponueshmëria | `disponueshmeria_ime` / `mjeku_kreu.profili` | Ekziston. Dy zgjedhës të ndarë sot, bashkohen në një |
| Turni | **Nuk ka model** | Porta G4. Shfaqet "—", jo turn i sajuar. Kufijtë 07/15/23 në klient (`kartela/api.ts:297`) kalojnë në server me G4 |
| Caktimet aktive | `mjeku_kreu` / `radha_ime` (numra) | Ekziston (SMART-02) |

**Propozim A (pa migrim):** provider-i i bashkon RPC-të ekzistuese në një objekt dhe i rifreskon me Realtime.
**Propozim B (migrim i vogël, kërkon miratim):** një RPC vetëm-lexim `konteksti_im()` që i kthen të gjitha në një thirrje.
Rekomandim: **A tani, B vetëm nëse matja tregon ngadalësi.**

### 1.2 Konteksti i pacientit — `HapesiraEPacientit` (shih §4)

- **Çelësi:** `hospitalizimi_id`. Ekrani ka `key={hospitalizimi_id}`, kështu që ndërrimi i pacientit rinis çdo gjendje dhe çdo formular.
- **Mbrojtja nga përgjigjet e vonuara:** çdo lexim mban një numër kërkese, dhe përgjigjja e vjetër hidhet.
- **Rivalidimi:** kur ndryshon pacienti, reparti ose llogaria, konteksti lexohet përsëri nga serveri (RLS). Te `kartela_e_pacientit`, 42501 shfaq "Nuk ke më qasje te ky pacient" dhe e mbyll hapësirën.

### 1.3 Konteksti i detyrës — veprimet e lejuara nga serveri

Sot rregullat kopjohen në klient (`anulimi.ts:12-24`, `kujdesi/api.ts:290`, `RadhaEDetyrave.tsx:139-140`, `eshteVonuar`).

**Propozim (migrim, kërkon miratim; porta U-3):**
- Elementet që kthejnë `radha_ime`, `radha_e_detyrave`, `kartela_e_pacientit` dhe leximi i kërkesës marrin një fushë `veprimet text[]`, p.sh. `{PRANO, FILLO, PERFUNDO, ESKALO, ANULO, RICAKTO, NUK_U_KRYE}`.
- Fusha llogaritet në SQL me **të njëjtat kontrolle** që bëjnë RPC-të e veprimeve. Një funksion i përbashkët `_veprimet_e_lejuara(lloji, id, perdoruesi)` thirret edhe nga leximi, edhe nga veprimi, kështu që rregulli mbetet një.
- Klienti shfaq vetëm butonat që vijnë në `veprimet`. Funksionet e kopjuara në klient hiqen.
- Pa këtë migrim, klienti vazhdon me rregullat ekzistuese dhe rreziku dokumentohet (R-07).

### 1.4 Konteksti i ndërfaqes — `useKontekstiIUI()`

| Fusha | Burimi |
|---|---|
| Lidhja | `useLidhja` (ekziston) |
| Sinkronizimi i fundit | Koha e leximit të fundit të suksesshëm për çdo ekran ("Përditësuar 14:32"), si `KohaELeximit` e adminit |
| Veprimet në pritje | Numri i thirrjeve RPC në fluturim. Pa radhë offline (vendim M20 / G6) |
| Aftësitë e pajisjes | Kamera, biometria, push, prekja (haptics): `Platform` + kontrollet e Expo |
| Ekrani dhe rrjedha aktive | Pirgu i navigimit (§5) |

---

## 2. Matrica e veprimeve të zgjuara (Smart Next Action)

Mekanizëm determinist. Hyrjet janë statusi i konfirmuar nga serveri, roli dhe `veprimet` e lejuara. Dalja është **një** veprim parësor për elementin dhe **një** për Kreun (më i rëndësishmi sipas renditjes së serverit).

| Konteksti | Kushti (nga serveri) | Veprimi parësor | Roli | Gjendja sot |
|---|---|---|---|---|
| Kërkesë pacienti | PENDING | **Prano kërkesën** | Infermierja | Ekziston brenda detajit; jo në radhë |
| Kërkesë | ACCEPTED / FOLLOW_UP nga unë | **Fillo / Vazhdo** | Infermierja | Ekziston |
| Kërkesë | IN_PROGRESS nga unë | **Përfundo** (dytësor: Eskalo) | Infermierja | Ekziston |
| Kërkesë | DOCTOR_RESPONDED | **Lexo përgjigjen dhe konfirmo** | Infermierja | Ekziston |
| Eskalim | PENDING_REVIEW | **Shqyrto raportimin** | Mjeku | Ekziston, por pa lidhje te pacienti |
| Eskalim | ACCEPTED nga unë | **Përgjigju** | Mjeku | Ekziston |
| Raport | DRAFT nga unë | **Vazhdo raportin** | Mjeku | Mungon: Kreu të çon te Pacientët, jo te drafti |
| Detyrë kujdesi | KRIJUAR, e lirë ose për mua | **Prano detyrën** | Infermierja | Ekziston |
| Detyrë | PRANUAR nga unë | **U krye** / **Nuk u krye** (me arsye) | Infermierja | "Nuk u krye" mungon te skeda Detyrat |
| Detyrë terapie e mbyllur | KRYER / NUK_U_KRYE | **Shiko rezultatin** | Mjeku | Pjesërisht (DetyratEDerguara) |
| Kontroll i planifikuar | afati < tani | **Hap kontrollin** | Infermierja / mjeku | Mjeku: Pacientët (pa fokus) |
| Ftesë vendi | DERGUAR te pacienti | **Hap vendin** → **Konfirmo** | Pacienti | Ekziston |
| Ftesë | KONFIRMUAR | **Shiko konfirmimin** | Mjeku | Ekziston te Ftesat |
| Pastrim | në radhë | **Merre** | Pastruesi | Ekziston |
| Pastrim | MARRE nga unë | **Fillo pastrimin** | Pastruesi | Ekziston |
| Pastrim | NE_PROCES nga unë | **Vazhdo listën e kontrollit** → **U krye** | Pastruesi | Checklist-a mungon (porta U-7) |
| Dhomë | PER_INSPEKTIM | **Inspekto** | Infermierja | Ekziston, pa njoftim |
| Dorëzim | dorëzim i hapur për repartin tim | **Prano dorëzimin** | Infermierja | Ekziston, pa kufi reparti |
| Kërkesë | PENDING > afati | **Cakto** | Kryeinfermierja | Caktimi i PENDING bllokohet (klient + server) |

**Renditja në Kreu** vjen nga serveri: urgjente → pret konfirmim → me vonesë → prioritet i lartë → rutinë (`radha_ime.renditja`, `mjeku_kreu`).

---

## 3. Panelet sipas rolit (specifikimi)

Rregull i përbashkët: **Kreu = "çfarë pret mua tani"**, me një veprim parësor në krye. Numrat vijnë nga serveri, pa kufirin e 200 rreshtave. Pa karta statistikore pa veprim.

### 3.1 Mjeku
- **Kreu:**
  1. Karta e vëmendjes (SMART-02), ku çdo rresht çon te elementi konkret, jo te një skedë e përgjithshme.
  2. **Lista e eskalimeve menjëherë poshtë saj**, jo pas 5 kartave.
  3. Takimi i radhës.
  4. Veprime të shpejta: Hap pacientin (me kërkim), Vazhdo raportin (kur ka draft), Ndaj vendin me pacientin (zgjidhet pacienti), Skano QR.
- **Hiqen dyfishimet:** pllakat e statistikave që përsërisin kartën e vëmendjes; Aktiviteti si skedë më vete (bashkohet me Pasqyrën); zgjedhësi i dytë i statusit.
- **Pacientët:** kërkim dhe shenja për çdo pacient (draft, mesazh pa lexuar, kontroll me vonesë, kërkesë e hapur).
- **E bllokuar** (`../IMPLEMENTATION_ROADMAP.md`): zëri (G1), katalogët e diagnozave dhe barnave (G2).

### 3.2 Infermierja
- **Kreu = radha e unifikuar** (`radha_ime`), me veprimin e lejuar në vetë rreshtin (Prano / Fillo / Përfundo).
- **Lista e vjetër e `InfermieriHome` bashkohet me radhën.** Një burim, një renditje (nga serveri).
- **Detyrat:** "Nuk u krye" me arsye shtohet edhe këtu. Detyra hapet te vetja, me fokus në kartelë.
- **Dorëzimi:** një hyrje e vetme. Kërkesat e hapura shfaqen në draft, por transferimi i tyre kërkon vendim (porta U-6).

### 3.3 Kryeinfermierja
Si infermierja, plus:
- Kërkesat pa caktim (kërkon vendim në server, porta U-5).
- Ngarkesa sipas infermieres (numra pune, jo vlerësim).
- Lista e plotë e vonesave.
- Monitorimi i dorëzimeve (kush konfirmoi, kush pranoi).
- **Turnet: porta G4.**

### 3.4 Pacienti
- **Kreu (më i thjeshti):**
  - "Kërko ndihmë tani", me zilen dhe 112.
  - 6 pllaka.
  - "Kërkesat e mia" me rrjedhën reale.
  - "Vendi që të dërgoi mjeku".
  - **Ekipi i kujdesit** (mjeku, infermierja, vizita e radhës), që sot është vetëm te Profili.
- **Tekstet:**
  - "Prit infermieren" vetëm pas PRANUAR.
  - Para pranimit: "Kërkesa u dërgua. Stafi e ka parë: jo ende".
- **Mënyra e thjeshtë** dalin edhe në Kreu, jo vetëm te Profili.
- **Sesioni:** nuk ka nxjerrje pas 60 minutash për pacientin (porta U-8).

### 3.5 Pastruesi
- **Kreu:** "Të miat tani" (MARRE / NE_PROCES) lart, radha poshtë, të kryerat e sotme. Një grup numrash, jo dy.
- **Veprimet:** Merre → Skano QR / Fillo → Lista e kontrollit (porta U-7) → U krye. "Raporto problem" ka arsye të fiksuara: dhoma e zënë, mungon materiali, dëmtim.
- **Njoftimi:** infermierja ose kërkuesi merr njoftim për "U krye" dhe "Për inspektim".
- **Struktura:** ekrani del nga `app/index.tsx` në `features/pastrimi/` (ndarje kodi, pa ndryshim sjelljeje).

### 3.6 Administratori
- Harmonizim vizual me design system-in: karta, çipa dhe modale të njëjta, `Gabim` me retry, `Bosh`, skeleton.
- Ikona të sakta për Stafin dhe Profilin.
- **Pa qasje klinike** (kufiri M23 mbetet).

---

## 4. Hapësira e pacientit (Patient Workspace)

Një destinacion i vetëm: `{ lloji: 'pacienti', hospitalizimi_id, fokus? }`.

```
┌ Koka: Dhoma · Shtrati · kodi sintetik · mjeku · infermierja · statusi ┐
│ Veprimi i radhës (nga serveri)                                        │
├ Skedat: Detyrat · Terapia · Shenjat · Shënimet · Mesazhet ·           │
│         Kërkesat · Pastrimi · Historia · Dokumentimi(mjeku)           │
└ Veprime kontekstuale: Eskalo te mjeku · Kërko pastrim · Ndaj vendin  ┘
```

- **`fokus`:** `{lloji:'detyre'|'kerkese'|'raport'|'mesazh', id}`. Hapja nga radha ose nga njoftimi e shfaq elementin të theksuar.
- **Komunikimi i lidhur:** "Shkruaj për këtë" ekziston për detyrat dhe kërkesat; shtohet për raportin dhe terapinë. Eskalimi te mjeku hapet nga kartela me pacientin e paracaktuar.
- **Formularët e hapur nuk humbasin** kur ndërrohet skeda. `DokumentimiMjekesor` mbetet i montuar ose ruan draftin lokal, me portën G6 për ruajtjen në pajisje.
- **Rolet:** pastruesi dhe admini nuk kanë qasje. Mjeku nuk sheh shenjat vitale dhe shënimet ku sot janë të fshehura (sjellja e tanishme mbetet).

---

## 5. Navigimi kontekstual

**Vendimi i propozuar (porta U-4):** ruhet `Pamja`, por shtohet **pirg historie**. Nuk migrohet tani në rrugë `expo-router`.

- **Arsyeja:** migrimi i 15 gjendjeve dhe i 4 aplikacioneve të rolit në rrugë prek çdo ekran. Rrezikun e rregullimit e mbart pirgu me më pak ndryshime.
- **Kur rishikohet:** te UX13, nëse versioni web kërkon URL për çdo ekran.

Ndryshimet:
1. `navigo(pamja)` vendos pamjen në pirg; `kthehu()` e heq. Butoni i Android-it thërret `kthehu()`.
2. Njoftimi dhe lidhja e thellë hapin `pamja` **mbi** Kreun, pa ri-montuar gjithë aplikacionin (sot `celesiIHapjes`).
3. Lidhja e thellë që vjen kur përdoruesi nuk është i kyçur ruhet dhe hapet pas hyrjes.
4. Një skaner i vetëm: kodi zgjidhet si dhomë (stafi) ose si vend, dhe çon te destinacioni i duhur.
5. Kur ndryshon `hospitalizimi_id`, pirgu nuk mban pamje të pacientit tjetër me të dhëna të vjetra.

```mermaid
flowchart LR
  subgraph Infermierja
    K[Kreu: radha e unifikuar] -->|Prano / Fillo| D[Detaji i kërkesës]
    K -->|detyrë| P[Hapësira e pacientit · fokus detyra]
    D -->|Eskalo| E[Eskalimi te mjeku]
    D -->|pacienti| P
    P -->|Kërko pastrim| CL[(Radha e pastrimit)]
    K --> DZ[Dorëzimi]
  end
  subgraph Mjeku
    KM[Kreu: vëmendja + eskalimet] --> DE[Detaji i eskalimit]
    DE -->|Hap pacientin| PM[Hapësira e pacientit · fokus kërkesa]
    KM -->|Vazhdo raportin| PM2[Hapësira · Dokumentimi · drafti]
    PM -->|Ndaj vendin| F[Ftesë për pacientin]
  end
  E -.Realtime/push.-> KM
  DE -.përgjigjja.-> K
  F -.njoftim.-> PA[Pacienti: Hap vendin → Konfirmo]
  CL -.-> PS[Pastruesi: Merre → Fillo → Checklist → U krye]
  PS -.njoftim.-> K
```

---

## 6. Mobile kundrejt Web

| Fusha | Mobile (fokusi) | Web (fokusi) | Sot |
|---|---|---|---|
| Kreu sipas rolit | Veprimi i radhës, radha personale | E njëjta + pamje më e gjerë | E njëjta pamje, e shtrirë |
| Hapësira e pacientit | Skeda, veprime me gisht | Dy kolona (lista + detaji) | Një kolonë kudo |
| Dokumentimi (raporti) | Diktimi i tastierës, autosave | Redaktim i gjatë, parapamje, PDF | Pa parapamje dhe pa autosave |
| Administrimi | Vetëm numra dhe veprime të shpejta | Raporte, tabela, auditimi | Ekzistojnë të dyja, pa dallim |
| QR, kamera, biometria, push, prekja | ✔ (verifikim në pajisje: **Not Tested**) | Jo / vetëm printimi i QR | Kodi ekziston (M17–M20) |
| Pa lidhje | Banner + bllokim i çdo shkrimi | Banner | Bllokim i pjesshëm (R-03) |

Backend-i dhe logjika janë të njëjta. Web-i nuk fsheh funksione dhe mobile nuk kopjon paraqitjen e desktop-it.
