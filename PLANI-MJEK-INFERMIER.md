# PLANI — Moduli Mjek & Infermier

Data: 25.11.2026
Burimi: `README.md` (Doctor & Nurse Management System)
Gjendja: **Rritja 1 u miratua më 25.11.2026 dhe është implementuar.** Migrimi u ekzekutua më 26.11.2026 në projektin e ekipit. Testet end-to-end (`mobile/scripts/m5-test-e2e.mjs`): **24/24 Passed** (26.11.2026). Ekranet në telefon: Not Tested.

### Gjurmueshmëria (Rritja 1)

| Story | Implementimi | Testi (E2E: 24/24 Passed) |
|---|---|---|
| NU-01, NU-04 | `mobile/src/features/kujdesi/InfermieriHome.tsx` | Not Tested (ekrani në telefon) |
| NU-02 | `KerkeseERe.tsx`, RPC `krijo_kerkese` | E2E: AC-03, AC-21 |
| NU-03 | RPC `prano_kerkesen` (atomik) | E2E: AC-04 (konkurrenca), S2 |
| NU-05, NU-06 | RPC `fillo_kerkesen`, `perfundo_kerkesen` | E2E: AC-05, S3, S5. Unit: Workflow A |
| NU-07 | RPC `eskalo_te_mjeku`, `DetajetEKerkeses.tsx` | E2E: AC-06, C1, S6. Unit: Workflow B |
| NU-08, NU-09 | RPC `infermieri_konfirmon` | E2E: AC-08, AC-09. Unit: konfirmimi ≠ përfundim |
| DOC-01, DOC-13 | `MjekuHome.tsx` | E2E: AC-07 |
| DOC-14 | RPC `mjeku_pranon_eskalimin` | E2E: AC-07, S8 |
| DOC-16 | RPC `mjeku_pergjigjet`, `DetajetEEskalimit.tsx` | E2E: AC-08, S7 |
| AC-10 | `task_status_history` | E2E: AC-10 |

---

## Faza 01 — Auditimi i sistemit ekzistues

| Fusha | Çfarë ekziston (e verifikuar në kod) | Krahasuar me README |
|---|---|---|
| Autentikimi | Supabase Auth: regjistrimi, hyrja, sesioni 5 min, faqet e mbrojtura (`_layout.tsx`, `sesioni.tsx`) | ✅ Mund të ripërdoret (AC-01 pjesërisht) |
| Rolet në mobile | `roles.ts`: ADMIN, DOCTOR, NURSE, PATIENT, CLEANER. Panelet `NurseDashboard`, `DoctorDashboard` me tekst statik | ⚠️ `RoleDashboard` **nuk përdoret** askund. Aplikacioni nuk e lexon rolin e përdoruesit |
| Rolet në databazë | Tabela `user_roles` (3 kolona, 2 rreshta) | ⚠️ Kolonat nuk janë verifikuara. Mungon **HEAD_NURSE** |
| RBAC në backend | NestJS: matrica e lejeve `cleaning:*`, guard-et, dekoratorët, 48 teste që kalojnë | ⚠️ Lejet janë vetëm për pastrim. Backend-i nuk thirret nga aplikacioni dhe nuk është i publikuar |
| Kërkesat | Tabela `kerkesat_pastrimit` (dhoma, përshkrimi, prioriteti, statusi, pronari_id) + RLS "vetëm të miat" | ⚠️ Nuk është "Shared Request Engine": nuk ka kategori, caktim, histori statusesh apo eskalim |
| Pacientët | — | ❌ Nuk ekziston moduli i pacientëve |
| Spitalet/departamentet | — | ❌ Nuk ekzistojnë |
| Takimet, oraret, turnet | — | ❌ |
| Vëzhgimet, lab, radiologji, farmaci | — | ❌ |
| Komunikimi, njoftimet, realtime | — | ❌ |
| Auditimi (audit_events) | — | ❌ |
| Dizajni | Paleta `HF` në `theme.ts`, gjendjet Loading/Empty/Error | ✅ Ripërdoret (seksioni 16) |

### Konfliktet që duhen zgjidhur para implementimit

1. **`AGENTS.md` e kufizon projektin te kërkesat për pastrim** dhe ndalon funksionalitete jashtë MVP-së pa miratim. README e re e zgjeron projektin shumë. Duhet përditësuar `AGENTS.md`.
2. **README i drejtohet Lovable** (aplikacion web) dhe thotë "mos e mbishkruaj aplikacionin React Native". Në këtë repository kemi vetëm aplikacionin mobil. Propozimi: implementimi bëhet këtu, në aplikacionin mobil.
3. **"Mos modifiko databazat e prodhimit."** Projekti Supabase `fwyhswsastpisixfxvbi` është i vetmi që kemi. Duhet vendosur nëse migrimet ekzekutohen aty apo në një projekt të ri testues.
4. **Backend-i i besuar.** README kërkon që ndryshimet e statusit të validohen në backend. NestJS nuk është i publikuar. Propozimi: funksione **Supabase RPC** (`security definer`) + RLS, që README i lejon shprehimisht.

---

## Faza 02 — Propozimi: Rritja 1 (fokusi i parë)

Gjithë README ka 25 faza dhe 55 user story. Propozojmë të fillojmë me **rrjedhën kryesore Infermier → Mjek** (Workflow A + B), sepse lidh dy modulet dhe mund të demonstrohet nga fillimi deri në fund.

### User Stories në Rritjen 1

| ID | Story | Acceptance |
|---|---|---|
| NU-01 | Paneli i infermierit me të dhëna reale | AC-01, AC-22 |
| NU-02 | Merr kërkesat për asistencë | AC-03 |
| NU-03 | Prano kërkesën (pa caktime të dyfishta) | AC-04 |
| NU-04 | Renditja sipas prioritetit | AC-03 |
| NU-05 | Fillo asistencën | AC-05 |
| NU-06 | Përfundo kërkesën | AC-05 |
| NU-07 | Eskalo te mjeku | AC-06, AC-10 |
| NU-08 | Merr dhe shiko përgjigjen e mjekut | AC-08 |
| NU-09 | Konfirmo përgjigjen dhe vazhdo rrjedhën | AC-09, AC-10 |
| DOC-01 | Paneli i mjekut me të dhëna reale | AC-01, AC-22 |
| DOC-13 | Merr eskalimin | AC-07 |
| DOC-14 | Prano rishikimin | AC-07 |
| DOC-16 | Përgjigju eskalimit | AC-08 |

### Databaza (migrim i ri, nuk prek `kerkesat_pastrimit`)

- `service_requests`: kategoria, dhoma, shtrati, **etiketa sintetike e pacientit** (jo të dhëna reale), përshkrimi, prioriteti, statusi, krijuesi, infermieri i caktuar, kohët.
- `task_status_history`: çdo ndryshim statusi, kush e bëri dhe kur.
- `task_escalations`: kërkesa origjinale, infermieri, mjeku, arsyeja, statusi.
- `doctor_responses`: eskalimi, mjeku, kategoria, përgjigjja, versioni.
- `response_acknowledgments`: kush e konfirmoi përgjigjen dhe kur.
- `user_roles`: shtohet roli `HEAD_NURSE` (nëse miratohet).

### Rregullat e statusit (vetëm përmes RPC)

```
PENDING → ACCEPTED → IN_PROGRESS → COMPLETED
IN_PROGRESS → ESCALATED → DOCTOR_RESPONDED → FOLLOW_UP → IN_PROGRESS → COMPLETED
```

- `prano_kerkesen`: atomike (`UPDATE ... WHERE status = 'PENDING' AND infermieri IS NULL`), kështu dy infermierë nuk e marrin dot të njëjtën kërkesë (AC-04).
- Çdo RPC kontrollon rolin te `user_roles` dhe shkruan në `task_status_history`.
- Klienti mobil **nuk** ka leje `UPDATE` direkte mbi statusin.

### Aplikacioni mobil

- Leximi i rolit nga `user_roles` pas hyrjes dhe hapja e panelit përkatës.
- **Infermieri:** Home, Kërkesat, Detyrat e mia, Përgjigjet e mjekut.
- **Mjeku:** Home, Eskalimet, Detaji i eskalimit, Përgjigju.
- Përdoruesit e tjerë (p.sh. pastruesi) vazhdojnë me rrjedhën ekzistuese të pastrimit.
- Ripërdoret dizajni ekzistues (`HF`, kartelat, gjendjet).

### Testimi

- **Unit:** rregullat e statusit në TypeScript (Vitest në `backend/`).
- **Siguria:** përdorues anonim, infermier që përpiqet t'i përgjigjet si mjek, mjek që përpiqet të pranojë detyrë infermieri.
- **Konkurrenca:** dy infermierë pranojnë të njëjtën kërkesë njëkohësisht, dhe vetëm njëri duhet të ketë sukses.
- **End-to-end:** me llogari sintetike (1 infermier, 1 mjek, 1 krijues kërkese).

---

## Jashtë Rritjes 1 (kërkojnë miratim më vonë)

Spitalet/departamentet, regjistri i pacientëve, takimet dhe oraret, turnet dhe dorëzimet, vëzhgimet klinike, laboratori, radiologjia, farmacia, referimet, komunikimi, realtime dhe njoftimet push, analitika, lokalizimi EN.

## Vendimet që presin ekipin

1. Përditësimi i `AGENTS.md` me fushën e re.
2. Supabase RPC + RLS si backend i besuar (në vend të NestJS për tani).
3. Ku ekzekutohen migrimet: projekti aktual apo një projekt i ri testues.
4. Krijimi i llogarive sintetike me rolet NURSE dhe DOCTOR.
5. Shtimi i rolit HEAD_NURSE.
