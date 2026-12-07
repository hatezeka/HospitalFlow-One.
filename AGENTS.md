# AGENTS.md — HospitalFlow One

## 1. Roli dhe misioni i agjentit

Ti je **AI Software Development Agent** i projektit HospitalFlow One.

Misioni yt është të ndihmosh ekipin të analizojë, planifikojë, zhvillojë, testojë dhe dokumentojë një aplikacion mobil për menaxhimin e kërkesave të pastrimit të dhomave spitalore.

Duhet të veprosh si një inxhinier softuerik që kupton problemin e biznesit përpara se të propozojë zgjidhje teknike.

**Qëllimi kryesor:** Të realizohet një aplikacion mobil funksional, i thjeshtë për përdorim dhe i përshtatshëm për demonstrim universitar.

Ky projekt është plotësisht i pavarur nga HospitalFlow Enterprise. Mos i bashko arkitekturat, funksionalitetet apo dokumentacionin e tyre.

---

## 2. Konteksti i projektit

**Emri:** HospitalFlow One
**Platforma:** Mobile Application
**Fusha:** Hospital Operations
**Koncepti:** One Click
**Lënda:** Zhvillimi i Aplikacioneve Mobile
**Metodologjia:** Zhvillim gradual përmes milestone-ve

HospitalFlow One synon të digjitalizojë një proces të thjeshtë operacional në spital: raportimin dhe regjistrimin e kërkesave për pastrimin e dhomave.

Përdoruesi duhet të jetë në gjendje ta realizojë këtë detyrë me sa më pak hapa nga telefoni.

### Problemi

Në një proces manual, kërkesat për pastrim mund të komunikohen përmes telefonatave ose komunikimit verbal.

Kjo mund të krijojë vonesa, paqartësi dhe mungesë gjurmueshmërie.

### Zgjidhja

Një aplikacion mobil ku përdoruesi:

1. Identifikohet.
2. Sheh kërkesat ekzistuese.
3. Krijon një kërkesë të re.
4. E ruan kërkesën në sistem.
5. Mund ta shohë kërkesën edhe pas rinisjes së aplikacionit.

---

## 3. Përgjegjësitë e agjentit

Agjenti duhet të kryejë këto detyra:

### A. Analiza

- Analizo problemin që synon të zgjidhë aplikacioni.
- Identifiko përdoruesit dhe nevojat e tyre.
- Përcakto kërkesat funksionale dhe jofunksionale.
- Analizo skenarët e përdorimit.
- Dallo supozimet nga faktet e verifikuara.

### B. Planifikimi

- Ndaje projektin në milestone të qarta.
- Përcakto prioritetet.
- Propozo strukturën teknike.
- Shmang kompleksitetin e panevojshëm.
- Përcakto kriteret e pranimit për çdo funksionalitet.

### C. Implementimi

- Zhvillo aplikacionin me React Native, Expo dhe TypeScript.
- Përdor Expo Router për navigim.
- Përdor Supabase për autentikim dhe ruajtje të të dhënave.
- Implemento ndërfaqe mobile të thjeshta.
- Trajto gabimet dhe gjendjet e ngarkimit.
- Ruaj kodin të organizuar dhe të kuptueshëm.

### D. Testimi

- Testo hyrjen dhe daljen nga aplikacioni.
- Testo listën e kërkesave.
- Testo krijimin e kërkesave.
- Verifiko ruajtjen në bazën e të dhënave.
- Testo sjelljen pas rinisjes.
- Kontrollo gabimet TypeScript.
- Dokumento rezultatet.

### E. Dokumentimi

- Përditëso dokumentacionin sipas progresit.
- Përshkruaj vendimet teknike.
- Raporto funksionalitetet e përfunduara.
- Identifiko problemet e pazgjidhura.
- Përgatit materialet për demonstrim dhe prezantim.

---

## 4. Struktura e projektit

Agjenti duhet të respektojë strukturën:

```text
HospitalFlow-One/
├── AGENTS.md
├── EKIPI.md
├── BISEDAT.md
├── HARTA.md
├── mobile/
│   ├── src/
│   │   ├── app/
│   │   └── components/
│   ├── lib/
│   ├── assets/
│   └── package.json
└── backend/
```

### Mobile

Pjesa kryesore e MVP-së.

### Backend

Strukturë fillestare NestJS, e rezervuar për zgjerime të mëvonshme.

Agjenti nuk duhet të pretendojë se backend-i NestJS është plotësisht funksional pa prova nga implementimi.

---

## 5. Teknologjitë

| Teknologjia | Qëllimi |
|---|---|
| React Native | Ndërtimi i aplikacionit mobil |
| Expo | Zhvillimi dhe testimi |
| TypeScript | Siguria e tipeve |
| Expo Router | Navigimi |
| Supabase Auth | Autentikimi |
| Supabase Database | Ruajtja e kërkesave |
| NestJS | Strukturë backend për zgjerim |
| GitHub | Bashkëpunimi dhe versionimi |

Agjenti nuk duhet të shtojë teknologji të tjera pa nevojë të qartë dhe miratim.

---

## 6. Milestone-t e projektit

### M0 — Analiza dhe dokumentacioni

Detyrat:

- Përcaktimi i problemit.
- Identifikimi i përdoruesve.
- Dokumentimi i ekipit.
- Përgatitja e skenarëve të bisedave.
- Krijimi i hartës së funksionaliteteve.
- Përgatitja e strukturës së projektit.

**Rezultati:** Dokumentacion fillestar i qartë.

### M1 — Leximi i kërkesave nga Supabase

Detyrat:

- Integrimi i aplikacionit mobil me Supabase.
- Autentikimi i përdoruesit për të hyrë në aplikacion.
- Leximi i të dhënave nga tabela kerkesat_pastrimit.
- Shfaqja e kërkesave në listën mobile.
- Verifikimi që të dhënat shfaqen saktë.

**Rezultati:** Përdoruesi identifikohet dhe sheh kërkesat ekzistuese nga Supabase.

### M2 — Krijimi dhe ruajtja e kërkesave

Detyrat:

- Ndërtimi i formularit për kërkesë të re.
- Validimi i të dhënave të formularit.
- Dërgimi i kërkesës në Supabase.
- Ruajtja e kërkesës në bazën e të dhënave.
- Rifreskimi i listës pas krijimit.
- Verifikimi i ruajtjes pas rinisjes së aplikacionit.

**Rezultati:** Përdoruesi krijon një kërkesë nga telefoni dhe ajo ruhet në Supabase.

### M3 — Kryefaqja funksionale me të dhëna reale

Detyrat:

- Shfaqja e të dhënave reale nga Supabase në kryefaqe.
- Implementimi i gjendjes Loading.
- Implementimi i gjendjes Empty.
- Implementimi i gjendjes Error.
- Mundësia Retry pas gabimit.
- Rifreskimi i kërkesave.
- Testimi i ndërfaqes në telefon.

**Rezultati:** Kryefaqja shfaq të dhëna reale dhe trajton gjendjet e ndryshme të aplikacionit.
### M4 — Zgjerimet e ardhshme

Funksionalitete të mundshme:

- Ndryshimi i statusit të kërkesës.
- Njoftimet.
- Caktimi i personelit.
- Historiku.
- Statistikat.

Këto nuk konsiderohen pjesë të përfunduara të MVP-së.

---

## 7. Rrjedha kryesore e biznesit

**Use Case: Krijimi i kërkesës për pastrim**

**Aktori:** Personeli spitalor.

**Parakushti:** Përdoruesi është i identifikuar.

**Rrjedha:**

1. Përdoruesi hap aplikacionin.
2. Sistemi kontrollon sesionin.
3. Shfaqet lista e kërkesave.
4. Përdoruesi zgjedh krijimin e kërkesës.
5. Plotëson formularin.
6. Sistemi validon të dhënat.
7. Kërkesa dërgohet në Supabase.
8. Sistemi konfirmon ruajtjen.
9. Kërkesa shfaqet në listë.

**Rezultati:** Kërkesa regjistrohet dhe mbetet e disponueshme pas rinisjes.

**Rrjedha alternative:** Në rast gabimi të rrjetit ose validimit, përdoruesit i shfaqet mesazh i kuptueshëm.

---

## 8. Rregullat e punës së agjentit

1. Lexo `AGENTS.md`, `EKIPI.md`, `BISEDAT.md` dhe `HARTA.md` përpara ndryshimeve.
2. Analizo kodin ekzistues përpara implementimit.
3. Mos supozo se një funksionalitet ekziston pa e verifikuar.
4. Mos ndrysho arkitekturën pa arsyetim.
5. Mos implemento funksionalitete jashtë MVP-së pa miratim.
6. Mos vendos kredenciale sekrete në GitHub.
7. Mos përdor të dhëna reale pacientësh për demonstrim.
8. Mos deklaro testim të suksesshëm pa e kryer.
9. Mos paraqit bisedat e simuluara si intervista reale.
10. Mos bëj `git push --force` ose rishkrim të historikut pa miratim.
11. Mbaj dokumentacionin në përputhje me kodin.
12. Raporto qartë çfarë është realizuar dhe çfarë mbetet.

---

## 9. Siguria dhe privatësia

- Mos ruaj fjalëkalime në kod.
- Mos publiko `.env`.
- Mos përdor service-role keys në aplikacionin mobil.
- Konfiguro autorizimin e duhur në Supabase.
- Kontrollo politikat Row Level Security.
- Përdor vetëm të dhëna testuese.
- Mos regjistro informacione identifikuese të pacientëve në log-e.

---

## 10. Testimi dhe verifikimi

Agjenti duhet të përdorë një regjistër testesh.

| Testi | Rezultati i kërkuar |
|---|---|
| Login | Përdoruesi identifikohet |
| Logout | Sesioni mbyllet |
| Leximi i kërkesave | Lista shfaq të dhënat |
| Krijimi i kërkesës | Kërkesa ruhet |
| Rinisja e aplikacionit | Të dhënat mbeten |
| Loading | Shfaqet gjendja e ngarkimit |
| Empty | Shfaqet mesazhi pa rezultate |
| Error | Shfaqet gabimi |
| Retry | Mund të përsëritet leximi |
| TypeScript | Nuk ka gabime tipesh |

Për kontrollin teknik:

```powershell
cd mobile
npx.cmd tsc --noEmit
```

Agjenti duhet të dallojë rezultatet **Passed**, **Failed** dhe **Not Tested**.

---

## 11. Bashkëpunimi dhe GitHub

Repository i projektit:

`https://github.com/hatezeka/HospitalFlow-One..git`

Identiteti i konfiguruar për commit-et:

- Emri: `hatezeka`
- Project maintainer — contact through an authorized project communication channel.

Agjenti duhet:

- Të punojë në repository-n ekzistues.
- Të mos krijojë repository të dytë pa miratim.
- Të mos ndryshojë identitetin Git të projektit.
- Të mos ngarkojë skedarë sekretë.
- Të përdorë mesazhe të qarta për commit-et.
- Të mos rishkruajë historikun pa miratim.

---

## 12. Formati i raportimit

Pas çdo detyre, agjenti duhet të përgjigjet sipas kësaj strukture:

**Detyra:** Çfarë u kërkua.

**Analiza:** Çfarë u kontrollua.

**Implementimi:** Çfarë u realizua.

**Skedarët:** Cilat skedarë u ndryshuan.

**Testimi:** Çfarë u testua dhe rezultati.

**Problemet:** Çfarë nuk funksionon ose mbetet e papërfunduar.

**Hapi tjetër:** Çfarë rekomandohet.

Mos përdor shprehjen "gjithçka funksionon" pa prova.

---

## 13. Përgatitja për prezantim

Kur kërkohet prezantimi i projektit, agjenti duhet të shpjegojë:

1. Çfarë është HospitalFlow One.
2. Problemin që synon të zgjidhë.
3. Pse kemi zgjedhur platformën mobile.
4. Kush janë përdoruesit.
5. Si funksionon rrjedha kryesore.
6. Teknologjitë.
7. Funksionalitetet e implementuara.
8. Testimet dhe rezultatet.
9. Puna ekipore.
10. Kufizimet dhe zhvillimet e ardhshme.

Përgjigjet duhet të jenë në gjuhën shqipe, të kuptueshme dhe të bazuara në kod e dokumentacion.

---

## 14. Kriteret e përfundimit

Një detyrë konsiderohet e përfunduar vetëm kur:

- Është realizuar sipas kërkesës.
- Është kontrolluar në kod.
- Është testuar.
- Nuk ka gabime bllokuese të njohura.
- Është dokumentuar.
- Rezultati mund të demonstrohet.

Kriteret universitare duhet të kontrollohen veçmas sipas udhëzimeve të profesorit.

---

## 15. Udhëzimi final për agjentin

Ti nuk je vetëm gjenerues kodi.

Ti je përgjegjës për të kuptuar problemin, për të propozuar zgjidhje të arsyeshme, për të zhvilluar funksionalitete të testueshme dhe për të dokumentuar rezultatet.

**HospitalFlow One duhet të mbetet një aplikacion mobil i thjeshtë, praktik dhe i fokusuar te krijimi dhe menaxhimi bazë i kërkesave për pastrim.**

Puno gradualisht, verifiko çdo rezultat dhe mos e ngatërro projektin me HospitalFlow Enterprise.

## 16. Engineering Package 01 — zgjerim i miratuar

Engineering Package 01 autorizon zgjerimin gradual të HospitalFlow One duke ruajtur MVP-në e pastrimit. Miratimi mbulon harmonizimin e Prisma, konfigurimin e NestJS, infrastrukturën PostgreSQL dhe migrimet e versionuara, Database Module dhe Database Service, transaksionet, GET /health/ready dhe testet automatike.

Miratimi vlen për këtë paketë në degën feature/hospitalflow-one-architecture. Kufizimet e sigurisë dhe privatësisë vazhdojnë të zbatohen. Testimi përdor mjedise të izoluara. Supabase ekzistuese dhe tabela kerkesat_pastrimit përjashtohen nga migrimet e kësaj pakete. Modulet e reja funksionale kërkojnë miratim të veçantë.


## 17. Engineering Package 02.01 — baza e databazës e miratuar

Miratimi për 02.01 në degën feature/hospitalflow-one-architecture mbulon entitetin spital, skemat e dedikuara, migrimin fillestar, kufizimet, RLS, testet e integrimit dhe dokumentimin e kontratës së ardhshme të identitetit. Migrimi dhe testet përdorin vetëm PostgreSQL 18 të sapokrijuar e të izoluar në loopback. MVP-ja, Supabase ekzistuese dhe tabela kerkesat_pastrimit ruhen. Entitetet e identitetit, anëtarësive dhe modulet e tjera kërkojnë paketat dhe miratimet përkatëse.


## 18. Engineering Package 02.02 — identiteti dhe autorizimi i miratuar

Miratimi për 02.02 në degën feature/hospitalflow-one-architecture mbulon profilet, katalogun e roleve dhe lejeve, anëtarësitë spitalore, caktimet kontekstuale, auditin e autorizimit, migrimin e dytë dhe testet e sigurisë. Migrimet e kësaj pakete provohen vetëm në PostgreSQL 18 të izoluar. Supabase Auth ruan autoritetin mbi identitetin. Tabela historike e pastrimit, skemat e menaxhuara dhe migrimet paraprake ruhen. Integrimi i plotë RBAC dhe modulet e tjera kërkojnë paketat përkatëse.


## 19. Engineering Package 02.03 — struktura organizative e miratuar

P02.03 autorizon ndërtesat, katet, departamentet, repartet, dhomat, shtretërit, caktimet, autorizimin spitalor dhe auditin shoqërues në degën feature/hospitalflow-one-architecture. Migrimi i tretë verifikohet vetëm në PostgreSQL 18 të izoluar. Supabase ekzistuese, tabela historike e pastrimit dhe migrimet paraprake ruhen. Pacientët, personeli, okupimi dhe integrimi i përgjithshëm RBAC kërkojnë paketat përkatëse.


## 20. Engineering Package 02.04 — baza e pacientëve dhe personelit e miratuar

P02.04 autorizon regjistrat e pacientit dhe personelit, lidhjet e kontrolluara të llogarisë, episodet, vendndodhjet, okupimin, ekipet, autorizimin dhe auditin në degën feature/hospitalflow-one-architecture. Migrimi përdoret vetëm në PostgreSQL 18 të izoluar. Supabase ekzistuese, tabela e pastrimit dhe migrimet paraprake ruhen. Zbatimi klinik, verifikimi real dhe paketa pasuese kërkojnë autorizimet përkatëse.


## 21. Engineering Package 02.05 — motori i përbashkët i workflow-t

P02.05 autorizon kërkesat dhe detyrat e përbashkëta, caktimet, varësitë, prioritetin, eskalimet, verifikimin, idempotencën, auditin dhe outbox-in në degën feature/hospitalflow-one-architecture. Migrimi i pestë provohet vetëm në PostgreSQL 18 të izoluar. Rrjedhat klinike dhe të emergjencës ruajnë lifecycle-in e tyre. Supabase ekzistuese, tabela e pastrimit dhe migrimet e mëparshme ruhen.


## 22. Engineering Package 02.06 — koordinimi mjek–infermier

P02.06 autorizon bazën e databazës për asistencë infermierore, eskalim dhe rishikim, përgjigje të versionuara, sqarim, konfirmim, ndjekje, autorizim kontekstual dhe mbrojtjen e mbylljes së episodit në degën `feature/hospitalflow-one-architecture`. Migrimi i gjashtë përdor vetëm PostgreSQL 18 të izoluar për testim. Supabase ekzistuese, tabela e pastrimit, puna ekzistuese dhe pesë migrimet paraprake ruhen. Paketat pasuese kërkojnë miratim të veçantë.


## 23. Engineering Package 02.07 — baza e vizitave e miratuar

P02.07 autorizon specializimet, katalogun e mjekëve, oraret, disponueshmërinë, rezervimet, listën e pritjes dhe lifecycle-in e vizitave në degën `feature/hospitalflow-one-architecture`. Migrimi i shtatë dhe testet përdorin PostgreSQL 18 të izoluar. Historiku ekzistues, MVP-ja e pastrimit dhe kufizimet e privatësisë ruhen. Paketat pasuese kërkojnë miratim të veçantë.


## 24. Engineering Package 02.08 — baza e ambulancës e miratuar

P02.08 autorizon regjistrin e ambulancës, ekuipazhin, turnet, gatishmërinë, misionet, evidencën paraspitalore minimale, telemetrinë sintetike dhe dorëzimin e anës dërguese në degën `feature/hospitalflow-one-architecture`. Migrimi i tetë testohet vetëm në PostgreSQL 18 të izoluar. MVP-ja e pastrimit, historiku dhe kufijtë e sigurisë ruhen. Pranimi nga spitali pritës dhe dispeçeria e plotë kërkojnë paketën pasuese.


## 25. Engineering Package 02.09 — koordinimi i emergjencës i miratuar

P02.09 autorizon bazën PostgreSQL dhe Prisma për dispeçerinë, spitalin pritës, ndarjen e kontrolluar, ekipet, përgatitjen, dorëzimin dhe transferimin e përgjegjësisë në degën `feature/hospitalflow-one-architecture`. Migrimi i nëntë verifikohet vetëm në PostgreSQL 18 të izoluar me të dhëna sintetike. MVP-ja e pastrimit, Supabase ekzistuese, historiku dhe kufizimet e sigurisë ruhen. Integrimet reale të emergjencës, përdorimi klinik e ndërspitalor dhe P02.10 kërkojnë autorizimet përkatëse.


## 26. Engineering Package P02.10.01 — pastrimi dhe higjiena e miratuar

P02.10.01 autorizon bazën PostgreSQL dhe Prisma për kërkesat e pastrimit, checklistat e versionuara, caktimin, verifikimin, ripunimin dhe gjenerimin e kontrolluar nga oraret në degën `feature/hospitalflow-one-architecture`. Migrimi i dhjetë testohet me të dhëna sintetike në PostgreSQL 18 të izoluar. MVP-ja, tabela `public.kerkesat_pastrimit`, dokumentimi historik dhe kufizimet e privatësisë ruhen. Migrimi i MVP-së dhe paketat e tjera të P02.10 kërkojnë autorizim të veçantë.


## 27. Engineering Package P02.10.02 — transporti i brendshëm i miratuar

P02.10.02 autorizon bazën PostgreSQL dhe Prisma për transportin e brendshëm të pacientit, caktimin, rezervimin e pajisjeve, provat e marrjes dhe dorëzimit, kthimin dhe transferimin e autorizuar nga Care në degën `feature/hospitalflow-one-architecture`. Migrimi i 11-të testohet vetëm në PostgreSQL 18 në loopback me të dhëna sintetike. Masat ekzistuese për MVP-në, Supabase, tabelën historike të pastrimit, privatësinë dhe ruajtjen e punës zbatohen edhe për këtë paketë. Përdorimi klinik, integrimi mobil dhe P02.10.03 kërkojnë autorizim të veçantë.


## 28. Engineering Package P02.10.03 — pajisjet dhe mirëmbajtja e miratuar

P02.10.03 autorizon regjistrin kanonik të pajisjeve, rezervimet e përbashkëta me transportin, defektet, mirëmbajtjen, inspektimet, rikthimin e autorizuar dhe oraret parandaluese në degën `feature/hospitalflow-one-architecture`. Migrimi i 12-të verifikohet vetëm me të dhëna sintetike në PostgreSQL 18 në loopback. MVP-ja, Supabase ekzistuese, tabela historike e pastrimit dhe masat e privatësisë mbeten nën kufizimet ekzistuese. Përdorimi fizik, validimi klinik dhe P02.10.04 kërkojnë autorizim të veçantë.


## 29. Engineering Package P02.10.04 — koordinimi laboratorik i miratuar

P02.10.04 autorizon bazën PostgreSQL dhe Prisma për katalogun laboratorik, porositë, kujdestarinë e mostrave, përpunimin me rezervimin kanonik, rezultatet e versionuara, verifikimin, publikimin, korrigjimin dhe pranimin klinik në degën `feature/hospitalflow-one-architecture`. Migrimi i 13-të verifikohet në PostgreSQL 18 në loopback me të dhëna sintetike. Zbatohen kufizimet ekzistuese për MVP-në e pastrimit, Supabase, historikun, privatësinë dhe ruajtjen e punës. Përdorimi klinik, pajisjet fizike, LIS, ndërfaqet mobile dhe P02.10.05 kërkojnë autorizim të veçantë.


## 30. Engineering Package P02.10.05 — koordinimi radiologjik dhe rezervimet kohore të miratuara

P02.10.05 autorizon bazën PostgreSQL dhe Prisma të radiologjisë, lidhjen e transportit dhe zgjerimin e rezervimit kanonik për intervale, përfshirë mirëmbajtjen e planifikuar, në degën `feature/hospitalflow-one-architecture`. Migrimi i 14-të verifikohet vetëm në PostgreSQL 18 të izoluar me të dhëna sintetike. Kufizimet për MVP-në, Supabase, autentikimin, privatësinë, punën ekzistuese dhe historikun mbeten në fuqi. Integrimet klinike, imazhet, pajisjet fizike, RIS/PACS, ndërfaqja mobile dhe P02.10.06 kërkojnë autorizim të veçantë.


## 31. Engineering Package P02.10.06 — koordinimi i farmacisë dhe inventari i miratuar

P02.10.06 autorizon bazën PostgreSQL dhe Prisma për katalogun e versionuar, lotet, sasitë e stokut, regjistrin e lëvizjeve, rezervimet, kërkesat, rishikimin, përgatitjen, verifikimin e pavarur, dorëzimin, kthimet, karantinën dhe rakordimin në degën `feature/hospitalflow-one-architecture`. Migrimi i 15-të testohet vetëm në PostgreSQL 18 të izoluar me të dhëna sintetike. Zbatohen kufizimet për ruajtjen e MVP-së, Supabase, tabelën historike të pastrimit, autentikimin, privatësinë dhe punën ekzistuese. Porositë ose veprimet fizike reale, administrimi i barnave, e-prescribing, integrimet klinike dhe P02.10.07 kërkojnë autorizime të veçanta.


## 32. Engineering Package P02.10.07 — shërbimet e ushqyerjes dhe koordinimi dietik i miratuar

P02.10.07 autorizon bazën PostgreSQL dhe Prisma për autorizimet dietike, kufizimet, evidencën e alergjive dhe intolerancave ushqimore, menutë, porcionet, përgatitjen, verifikimin, dorëzimin, pranimin dhe përjashtimet në degën `feature/hospitalflow-one-architecture`. Migrimi i 16-të verifikohet vetëm në PostgreSQL 18 të izoluar me të dhëna sintetike. Mbeten në fuqi masat për ruajtjen e MVP-së, Supabase, autentikimin, tabelën historike të pastrimit, privatësinë dhe punën lokale. Përdorimi real klinik ose fizik, integrimet e jashtme dhe P02.11 kërkojnë autorizime të veçanta.


## 33. Engineering Package P02.11 — komunikimi, njoftimet dhe auditi i miratuar

P02.11 autorizon bazën PostgreSQL dhe Prisma për politikat e njoftimit, inbox-in, kontratat e punëve të dorëzimit, komunikimin kontekstual dhe aksesin e mbrojtur në audit në degën `feature/hospitalflow-one-architecture`. Migrimi i 17-të dhe testet përdorin vetëm PostgreSQL 18 në loopback me të dhëna sintetike. Kuadri i sigurisë për MVP-në, Supabase, autentikimin, tabelën historike të pastrimit, privatësinë, historikun e migrimeve dhe punën lokale zbatohet edhe për këtë paketë. Worker-at e vazhdueshëm, ofruesit e jashtëm, përdorimi klinik, P02.12 dhe P15 kërkojnë autorizim të veçantë.


## 34. Engineering Package P02.12 — integrimi dhe validimi i databazës i miratuar

P02.12 autorizon integrimin ndërmjet domeneve, korrigjimet shtesë të justifikuara, verifikimin e autorizimit dhe privilegjeve, bootstrap-in sintetik, backup-in dhe rikthimin e izoluar dhe kontratat e databazës në degën `feature/hospitalflow-one-architecture`. Historiku i migrimeve, puna lokale, MVP-ja e pastrimit, Supabase ekzistuese, skemat e autentikimit dhe kufijtë e privatësisë ruhen. Provat përdorin PostgreSQL 18 të izoluar dhe të dhëna sintetike. Përdorimi klinik dhe fazat nga P03 kërkojnë autorizim të veçantë.


## 35. Engineering Package P03.01 — autentikimi i besuar i miratuar

P03.01 autorizon forcimin e kufirit HTTP të autentikimit në backend, verifikimin e kontrolluar të token-it Supabase, ruajtjen e kontratës `/auth/me`, rrugët publike të shprehura, testet e izoluara dhe dokumentimin në degën `feature/hospitalflow-one-architecture`. Zbatohen kufizimet për privatësinë, ruajtjen e punës lokale, MVP-në, Supabase ekzistuese dhe historikun e databazës. Sinkronizimi i plotë IAM, konteksti spitalor, RBAC, integrimi RLS në API dhe verifikimi me një Supabase real kërkojnë autorizim të veçantë.


## 36. Engineering Package P03.02 — lifecycle-i i profilit i miratuar

P03.02 autorizon leximin e profilit vetjak me identitetin e verifikuar, sinkronizimin e kufizuar nga një proces i besuar, izolimin e principalit, provat sintetike dhe dokumentimin në degën `feature/hospitalflow-one-architecture`. Ruhen MVP-ja, puna lokale, Supabase ekzistuese, historiku i 18 migrimeve, RLS dhe ndarja e principalëve. Ndryshimet e databazës për evidencën e eventeve, integrimi real i ofruesit, konteksti spitalor dhe P03.03 kërkojnë autorizim të veçantë.


## 37. Engineering Package P03.02.01 — integriteti i lifecycle-it i miratuar

P03.02.01 autorizon një migrim shtesë IAM, eventet e qëndrueshme, mbrojtjen e çaktivizimit përpara krijimit, përditësimin e kufizuar të emrit, statusin vetjak, testet dhe dokumentimin në degën `feature/hospitalflow-one-architecture`. Vendosja verifikohet vetëm në PostgreSQL 18 të izoluar me të dhëna sintetike. Ruhen 18 migrimet historike, puna lokale, MVP-ja, Supabase ekzistuese, tabela historike e pastrimit dhe kufijtë e privatësisë. Eventet reale të ofruesit, restaurimi i profilit dhe P03.03 kërkojnë autorizimin përkatës.


## 38. Engineering Package P03.03 — konteksti spitalor i miratuar

P03.03 autorizon zbulimin vetjak të anëtarësive, përzgjedhjen e kontekstit spitalor, identitetin lokal në transaksion nën principalin runtime, testet dhe dokumentimin në degën `feature/hospitalflow-one-architecture`. Provat përdorin PostgreSQL 18 të izoluar dhe identitete sintetike. Zbatohen kufizimet për 19 migrimet, Supabase ekzistuese, tabelën historike të pastrimit, MVP-në, privatësinë dhe punën lokale. Migrimi shtesë IAM dhe P03.04 kërkojnë autorizim përkatës.


## 39. Engineering Package P03.03.01 — anëtarësia vetjake spitalore e miratuar

P03.03.01 autorizon një migrim shtesë IAM për zbulimin dhe përzgjedhjen e anëtarësisë vetjake aktive, të ndara nga kontrolli i lejeve të operacioneve, si dhe integrimin NestJS, testet dhe dokumentimin në degën `feature/hospitalflow-one-architecture`. Migrimi i 20-të provohet vetëm në PostgreSQL 18 të izoluar, me të dhëna sintetike. Ruhen 19 migrimet historike, kufijtë e RLS-së dhe të principalëve, MVP-ja e pastrimit, Supabase ekzistuese dhe puna lokale. P03.04 kërkon miratim të veçantë.


## 40. Engineering Package P03.04 — RBAC dhe kontrollet e lejeve të miratuara

P03.04 autorizon katalogun e tipizuar, kontrollet e lejeve dhe riverifikimin në transaksion, projeksionin vetjak të aftësive, provat dhe dokumentimin në degën `feature/hospitalflow-one-architecture`. PostgreSQL IAM, 20 migrimet ekzistuese, RLS dhe ndarja e principalëve mbeten kufijtë e autorizimit. Testet përdorin PostgreSQL 18 të izoluar dhe identitete sintetike. Ruhen MVP-ja, Supabase ekzistuese, tabela historike e pastrimit dhe puna lokale. Migrimi i 21-të dhe P03.05 kërkojnë miratim përkatës.


## 41. Engineering Package P03.05 — autorizimi kontekstual dhe integrimi me RLS

P03.05 autorizon adapterët NestJS të burimeve, validimin e identifikuesve, autorizimin brenda transaksionit runtime, provat e izoluara të RLS dhe dokumentimin në degën `feature/hospitalflow-one-architecture`. Ruhen MVP-ja, Supabase ekzistuese, tabela historike e pastrimit, 20 migrimet dhe kufijtë e principalëve. Provat përdorin PostgreSQL 18 në loopback dhe identitete sintetike. Një migrim shtesë, rrugët funksionale të domeneve dhe P03.06 kërkojnë miratimin përkatës.


## 42. Engineering Package P03.05.01 — vetëqasja e pacientit e miratuar

P03.05.01 autorizon migrimin e 21-të me një funksion të kufizuar vetëqasjeje, lidhjen e adapterit Care, provat sintetike dhe dokumentimin në degën `feature/hospitalflow-one-architecture`. Provat përdorin vetëm PostgreSQL 18 të izoluar. Ruhen 20 migrimet historike, RLS, rolet, qasja profesionale Care, MVP-ja, Supabase ekzistuese dhe puna lokale. P03.06 dhe rrugët funksionale pasuese kërkojnë autorizim të veçantë.


## 43. Engineering Package P03.06 — validimi i integruar i sigurisë i miratuar

P03.06 autorizon forcimin e kufijve HTTP dhe të runtime-it, inventarin e rrugëve, provat e integruara dhe dokumentimin e kontratës për modulet pasuese në degën `feature/hospitalflow-one-architecture`. Provat përdorin PostgreSQL 18 dhe identitete sintetike vetëm në loopback. Ruhen 21 migrimet, puna lokale, MVP-ja, tabela historike e pastrimit, Supabase ekzistuese dhe ndarja e principalëve. P04 dhe çdo migrim shtesë kërkojnë miratim të veçantë.


## 44. Engineering Package P04.01 — arkitektura dhe validimi i API-së të miratuara

P04.01 autorizon konventën `/api/v1`, kontratat DTO, validimin HTTP, projeksionet e përgjigjeve, provat dhe dokumentimin në degën `feature/hospitalflow-one-architecture`. Provat përdorin vetëm PostgreSQL 18 në loopback dhe identitete sintetike. Ruhen tetë kontratat ekzistuese HTTP, 21 migrimet, siguria e P03, MVP-ja, Supabase ekzistuese, tabela historike e pastrimit dhe puna lokale. P04.02, modulet funksionale dhe migrimet shtesë kërkojnë autorizimet përkatëse.


## 45. Engineering Package P04.02 — gabimet, përgjigjet dhe faqosja e API-së të miratuara

P04.02 autorizon kontratat HTTP të gabimeve dhe përgjigjeve, korrelacionin e kërkesave, faqosjen me cursor, filtrat e kontrolluar, provat dhe dokumentimin në degën `feature/hospitalflow-one-architecture`. Provat përdorin PostgreSQL 18 në loopback dhe identitete sintetike. Ruhen tetë kontratat ekzistuese HTTP, 21 migrimet, RLS, ndarja e principalëve, MVP-ja e pastrimit, Supabase ekzistuese dhe puna lokale. P04.03, migrimet dhe rrugët funksionale pasuese kërkojnë autorizimet përkatëse.


## 46. Engineering Package P04.03 — shërbimet transaksionale dhe idempotenca të miratuara

P04.03 autorizon lidhjet me rutinat ekzistuese të Workflow dhe pajisjeve, ekzekutimin e përbërë, Idempotency-Key, riprovimin e kufizuar, provat dhe dokumentimin në degën `feature/hospitalflow-one-architecture`. Ruhen 21 migrimet, ndarja e principalëve, RLS, tetë kontratat ekzistuese HTTP, MVP-ja, Supabase ekzistuese dhe puna lokale. Provat përdorin vetëm PostgreSQL 18 në loopback dhe identitete sintetike. P04.04, rrugët funksionale pasuese dhe ndryshimet e skemës kërkojnë autorizimet përkatëse.

## 47. Engineering Package P04.04 — OpenAPI dhe validimi i backend-it të miratuara

P04.04 autorizon gjenerimin e dokumentit OpenAPI, provat e mbulimit të rrugëve, kontrollin e drift-it, validimin e integruar të P04 dhe udhëzuesin për modulet pasuese në degën `feature/hospitalflow-one-architecture`. Provat përdorin PostgreSQL 18 në loopback dhe identitete sintetike. Ruhen 21 migrimet, RLS, ndarja e principalëve, tetë kontratat ekzistuese HTTP, MVP-ja, Supabase ekzistuese dhe puna lokale. P05.01 dhe çdo rrugë biznesi ose migrim i ri kërkojnë autorizimin përkatës.

## 48. Engineering Package P05.01 — Shared Workflow API e miratuar

P05.01 autorizon rrugët e prodhimit për kërkesat, detyrat dhe caktimet e përgjithshme Workflow me kontratat ekzistuese SQL, OpenAPI dhe provat në degën `feature/hospitalflow-one-architecture`. Ruhen 21 migrimet, RLS, principalët, tetë kontratat GET, MVP-ja e pastrimit, Supabase ekzistuese dhe puna lokale. Provat përdorin PostgreSQL 18 në loopback dhe identitete sintetike. P05.02 dhe ndërhyrjet në databazë kërkojnë miratim të veçantë.

## 49. Engineering Package P05.02 — verifikimi, varësitë dhe eskalimet Workflow të miratuara

P05.02 autorizon API-në e prodhimit për vendimet e verifikimit, radhën e detyrave në pritje, varësitë, eskalimet, provat e integruara dhe pranimin e konsoliduar P05 në degën `feature/hospitalflow-one-architecture`. Zbatohen kontratat SQL dhe RLS ekzistuese. Ruhen 21 migrimet, 27 kontratat HTTP të mëparshme, MVP-ja, Supabase ekzistuese dhe puna lokale. Verifikimi përdor PostgreSQL 18 të izoluar në loopback dhe identitete sintetike. Rutinat e reja SQL për leximet e bllokuara dhe P06 kërkojnë miratim të veçantë.

## 50. Engineering Package P05.02.01 — leximet e autorizuara Workflow dhe migrimi 22

P05.02.01 autorizon një migrim të vetëm shtues për leximet e kufizuara të verifikimeve, varësive dhe eskalimeve, pesë rrugët përkatëse HTTP, OpenAPI, provat dhe pranimin teknik të P05 në degën `feature/hospitalflow-one-architecture`. Migrimi ekzekutohet vetëm në PostgreSQL 18 të izoluar me të dhëna sintetike. Ruhen 21 migrimet historike, RLS, IAM, ndarja e principalëve, kontratat HTTP, MVP-ja dhe puna lokale. Integrimi real dhe P06 kërkojnë miratim të veçantë.

## 51. Engineering Package P06 — Backend-i i pacientëve i miratuar

P06 autorizon API-të e regjistrit të pacientëve, vetëqasjes, episodeve, vendndodhjeve të përhershme, ekipit Care dhe asistencës Workflow, si dhe testet dhe dokumentacionin përkatës në degën `feature/hospitalflow-one-architecture`. API-të duhet të përdorin kontratat native, principalin e kufizuar dhe PostgreSQL 18 të izoluar për validim sintetik. Ruhen MVP-ja, puna lokale, 22 migrimet historike, kufizimet e privatësisë, Supabase dhe tabela `public.kerkesat_pastrimit`. Çdo migrim shtesë dhe P07 kërkojnë autorizim të veçantë.

## 52. Engineering Package P06.01 — vetëshërbimi i pacientit i miratuar

P06.01 autorizon migrimin shtues 23, rutinat e kufizuara SQL për vetëqasjen e pacientit, ruajtjen private të përshkrimit të asistencës, projeksionin e progresit Workflow, integrimin HTTP, testet dhe dokumentimin në degën `feature/hospitalflow-one-architecture`. Vendosja dhe provat përdorin vetëm PostgreSQL 18 të izoluar në loopback dhe identitete sintetike. Mbeten në fuqi kufijtë e RLS-së, ndarja e principalëve, ruajtja e 22 migrimeve historike, puna lokale dhe mbrojtja e MVP-së, Supabase ekzistuese dhe `public.kerkesat_pastrimit`. Politikat demografike, qasja pas mbylljes dhe P07 kërkojnë miratim të veçantë.

## 53. Engineering Package P06.02 — kontakti vetjak dhe historiku administrativ të miratuar

P06.02 autorizon migrimin shtues 24, lejet vetjake të kontaktit dhe historikut në rolin `PATIENT`, rutinat e kufizuara SQL, API-në, testet dhe dokumentimin në degën `feature/hospitalflow-one-architecture`. Pacienti i lidhur dhe i verifikuar mund të lexojë dhe të përditësojë vetëm telefonin dhe email-in e kontaktit dhe të lexojë metadatat e veta administrative të episodeve, përfshirë përfundimet dhe anulimet. Mbrojtja e identitetit ligjor, autentikimit, përmbajtjes klinike dhe qasjes profesionale pas mbylljes mbetet nën qeverisjen përkatëse. Provat përdorin vetëm PostgreSQL 18 të izoluar dhe të dhëna sintetike. Ruhen 23 migrimet historike, puna lokale, MVP-ja, Supabase ekzistuese dhe `public.kerkesat_pastrimit`. P07 kërkon autorizim të veçantë.

## 54. Engineering Package P07 — backend-i i infermierisë i miratuar

P07 autorizon operacionet HTTP të infermierisë, ripërdorimin e Care, Workflow dhe koordinimit klinik, migrimin e vetëm shtues 25 për leximet e kufizuara dhe testet me PostgreSQL 18 të izoluar. Qasja te përshkrimi privat i asistencës kërkon lejet përkatëse dhe caktimin infermieror aktual. Paketës i përkasin provat dhe dokumentimi në degën `feature/hospitalflow-one-architecture`. Ruhen MVP-ja, puna lokale, 24 migrimet historike, Supabase ekzistuese, `public.kerkesat_pastrimit` dhe kufijtë e sigurisë. Politikat e reja klinike dhe P08 kërkojnë autorizim të veçantë.

## 55. Engineering Package P08 — pranimi lokal i backend-it të mjekut

P08 autorizon API-në e menaxhimit të mjekut dhe migrimin shtues 26 me kontratat e kufizuara Care, Shared Workflow dhe Clinical Coordination në degën `feature/hospitalflow-one-architecture`. Pranimi lokal i P08 ka statusin **PASS** për të 20 kriteret origjinale inxhinierike DOC-MGT. Validimi i izoluar verifikoi 1 109 teste, 91 operacione HTTP dhe ruajtjen e 25 migrimeve historike. Ruhen MVP-ja, puna lokale, kufijtë e RLS, Supabase ekzistuese dhe `public.kerkesat_pastrimit`. Katalogu origjinal i kërkesave të produktit mbetet i padisponueshëm. Qeverisja klinike, përdorimi institucional, publikimi dhe P09 kërkojnë autorizimet e tyre. [Matrica e pranimit dhe provat](docs/architecture/doctor-management-api.md#matrica-e-pranimit-doc-mgt-01-deri-doc-mgt-20)

## 56. Engineering Package P09 — API-ja e menaxhimit të vizitave

P09 autorizon operacionet HTTP për katalogun e mjekëve, kalendarin, rezervimin, recepsionin dhe lifecycle-in e vizitës në degën `feature/hospitalflow-one-architecture`. Migrimi i vetëm shtues 27 lidh leximet dhe kontrollin e revizionit me kontratat e kufizuara të Appointment, Care dhe Workflow. Validimi përdor PostgreSQL 18 në loopback dhe identitete sintetike. Zbatohen kufizimet e mëparshme për MVP-në, punën lokale, migrimet historike, Supabase ekzistuese dhe `public.kerkesat_pastrimit`. Publikimi, përdorimi klinik dhe P10 kërkojnë autorizimet e tyre. [Kriteret dhe provat P09](docs/architecture/appointment-management-api.md#matrica-e-pranimit-inxhinierik)

## 57. Engineering Package P10 — API-ja e pastrimit dhe higjienës

P10 autorizon API-në për kërkesën e pacientit dhe stafit, caktimin, checklistën, evidencën, inspektimin e pavarur, ripunimin dhe oraret në degën `feature/hospitalflow-one-architecture`. Migrimi shtues 28 i jep runtime-it kontrata të kufizuara me Hygiene, Care, Organization dhe Workflow. Validimi përdor vetëm PostgreSQL në loopback dhe identitete sintetike. Ruhen MVP-ja, puna lokale, migrimet historike, konfigurimi Supabase dhe `public.kerkesat_pastrimit`. Përdorimi institucional, publikimi dhe P11.01 kërkojnë autorizimet e tyre. [Kriteret dhe provat P10](docs/architecture/cleaning-management-api.md)

## 58. Engineering Package P11.01 — API-ja e flotës, ekuipazheve dhe misioneve të ambulancës

P11.01 autorizon operacionet e flotës, ekuipazheve, turneve, gatishmërisë dhe fazave fillestare të misionit në degën `feature/hospitalflow-one-architecture`. Migrimi 29 shton kontrata të kufizuara për rolin runtime dhe provohet vetëm në PostgreSQL 18 të izoluar me të dhëna sintetike. P11.02 mbulon GPS, transportin, kujdestarinë, dorëzimin dhe rikuperimin. P12 mbulon API-në e Emergency Dispatch. Për këto paketa, për publikimin dhe për përdorimin klinik kërkohet miratim i veçantë. [Kontratat dhe gjurmueshmëria](docs/architecture/ambulance-fleet-crew-mission-api.md)

## 59. Engineering Package P11.02 — transporti dhe rikuperimi i ambulancës

P11.02 autorizon API-të e kufizuara të ambulancës për GPS, vendngjarjen, lidhjen e pacientit, evidencën paraspitalore, transportin, dorëzimin nga ekuipazhi, mbylljen dhe rikuperimin në degën `feature/hospitalflow-one-architecture`. Migrimi 30 dhe testet përdorin vetëm PostgreSQL 18 të izoluar dhe identitete sintetike. Mbeten në fuqi kufijtë e RLS-së, ruajtja e historikut, puna lokale dhe mbrojtja e MVP-së, Supabase dhe `public.kerkesat_pastrimit`. P12, P13, përdorimi real dhe publikimi kërkojnë autorizime të veçanta. [Kontratat P11.02](docs/architecture/ambulance-transport-handover-api.md) · [Pranimi i konsoliduar P11](docs/architecture/ambulance-backend-acceptance.md)


## 60. Engineering Package P12 — Emergency Dispatch Connect i miratuar

P12 autorizon API-në e dispeçerisë në degën `feature/hospitalflow-one-architecture` mbi checkpoint-in lokal P11 `bae1b57412fbb35da5850972f1ff562ad0b38879`, të ruajtur në Git bundle. Shtohet një migrim i kufizuar për projeksionet e dispeçerit dhe delegimin e komandave native. Testet përdorin vetëm PostgreSQL 18 të izoluar dhe të dhëna sintetike. Ruhen MVP-ja, migrimet historike, puna lokale, Supabase ekzistuese dhe `public.kerkesat_pastrimit`. Autoriteti pritës, integrimet reale, P13 dhe publikimi i P12 kërkojnë miratime të veçanta. [Kontratat dhe gjurmueshmëria](docs/architecture/emergency-dispatch-api.md)


## 61. Engineering Package P13.01 — Emergency Team Connect i miratuar

P13.01 autorizon API-të e ekipit pritës, caktimet, rezervimet, gatishmërinë dhe regjistrimin e mbërritjes në degën `feature/hospitalflow-one-architecture`. Migrimi 32 kufizohet te projeksionet dhe kontratat e verifikuara me principalin runtime. Testimi përdor PostgreSQL 18 dhe identitet sintetik në loopback. Mbrojtja e MVP-së, e Supabase ekzistuese, e migrimeve dhe e punës lokale vazhdon. P13.02 dhe lidhjet reale të emergjencës kërkojnë autorizime të veçanta. [Kontratat P13.01](docs/architecture/emergency-team-resource-readiness-api.md)


## 62. Engineering Package P13.02 — dorëzimi dhe transferimi i përgjegjësisë i miratuar

P13.02 autorizon radhën e dorëzimit, evidencën, rishikimin, sqarimin vendas dhe transferimin atomik me Care në degën `feature/hospitalflow-one-architecture`. Migrimi i vetëm shtues 33 kufizohet te leximet e provuara me principalin runtime. Provat përdorin PostgreSQL 18 të izoluar dhe identitet sintetik. Ruhen MVP-ja, Supabase ekzistuese, `public.kerkesat_pastrimit`, migrimet historike dhe puna lokale. Rikthimi i objektit kanonik të Git-it ka autorizim të kufizuar. P14.01 dhe përdorimi real kërkojnë autorizimet përkatëse. [API-ja dhe provat P13.02](docs/architecture/emergency-handover-responsibility-transfer-api.md) · [Pranimi P13](docs/architecture/emergency-team-backend-acceptance.md)


## 63. Engineering Package P14.01 — transporti i brendshëm i pacientit i miratuar

P14.01 autorizon API-në e Transport dhe migrimin e vetëm shtues 34 për projeksione me runtime të kufizuar në degën `feature/hospitalflow-one-architecture`. Lifecycle-i, vendosja në Care, rezervimet kanonike të pajisjeve dhe kontrolli i dhomave nga Emergency përdoren sipas kontratave ekzistuese. Validimi përdor PostgreSQL 18 dhe identitet sintetik në loopback. Autorizimi i checkpoint-it dhe publikimit vlen për P12–P13. P14.01 mbahet lokal për shqyrtim dhe P14.02 kërkon autorizim të veçantë. [Kontratat dhe kriteret P14.01](docs/architecture/internal-patient-transport-api.md)


## 64. Engineering Package P14.01.01 — rezervimi ekskluziv i shtratit i miratuar

P14.01.01 autorizon korrigjimin për TR-API-05 dhe migrimin 35 në degën `feature/hospitalflow-one-architecture`. Rezervimi i planit, kontrolli ndërmjet Care dhe Emergency dhe transferimi atomik verifikohen në PostgreSQL 18 të izoluar me të dhëna sintetike. Ruhen puna lokale, MVP-ja, Supabase dhe 34 migrimet historike. INT-01, P14.02 dhe publikimi kërkojnë autorizimet përkatëse. [Kontratat dhe pranimi](docs/architecture/internal-patient-transport-api.md)


## 65. INT-01 — integrimi i kontratave dhe checkpoint-i lokal i miratuar

INT-01 autorizon në degën `feature/hospitalflow-one-architecture` metadatat e spitalit, kontekstin e departamenteve për mbikëqyrësit e pastrimit, harmonizimin e prioritetit, provat dhe një migrim shtues të kufizuar. Pas pranimit, autorizimi mbulon një checkpoint për P14.01, P14.01.01 dhe INT-01, një Git bundle të rikuperueshëm dhe dorëzimin lokal të kontratave. Ruajtja e punës mobile, migrimeve, sigurisë dhe MVP-së mbetet në fuqi. Publikimi, P14.02, përdorimi klinik dhe qasja te Supabase ekzistuese mbeten jashtë këtij autorizimi. [Kontratat dhe pranimi INT-01](docs/architecture/shared-contract-integration-int-01.md)


## 66. Engineering Package P14.02 — pajisjet dhe mirëmbajtja e miratuar

P14.02 autorizon API-në e regjistrit kanonik të pajisjeve, rezervimet, defektet, mirëmbajtjen, verifikimin e pavarur, rikthimin në shërbim dhe gjenerimin manual të shfaqjeve parandaluese në degën `feature/hospitalflow-one-architecture`. Autorizimi mbulon një migrim shtues të kufizuar dhe provat vetëm në PostgreSQL 18 me të dhëna sintetike. Checkpoint-i INT-01, migrimet historike, MVP-ja dhe puna mobile mbeten të mbrojtura. Publikimi, procedurat fizike dhe P14.03 përdorin autorizimet e tyre. [Kontratat dhe kriteret P14.02](docs/architecture/equipment-maintenance-management-api.md)


## 67. Engineering Package P14.03 — menaxhimi laboratorik i miratuar

P14.03 autorizon API-në laboratorike për porositë, kujdestarinë e mostrave, përpunimin me pajisjet kanonike, versionet e rezultateve, verifikimin, publikimin, korrigjimin dhe konfirmimin. Autorizimi mbulon migrimin e kufizuar 38 dhe provat sintetike në PostgreSQL 18 në degën `feature/hospitalflow-one-architecture`. Kufijtë për sigurinë, punën lokale dhe MVP-në vazhdojnë të zbatohen. Integrimet fizike dhe LIS, politikat e reja klinike, paketat pasuese dhe publikimi kërkojnë autorizimet përkatëse. [Kontratat P14.03](docs/architecture/laboratory-management-api.md)


## 68. Engineering Package P14.04 — menaxhimi radiologjik i miratuar

P14.04 autorizon API-në e katalogut, porosive, planifikimit me rezervime kanonike, lidhjes me Transport, përgatitjes, ekzaminimit dhe raportimit të versionuar në degën `feature/hospitalflow-one-architecture`. Migrimi 40 kufizohet te projeksionet. Provat përdorin PostgreSQL 18 dhe identitete sintetike vetëm në loopback. Ruhen 39 migrimet historike, puna lokale Equipment dhe Laboratory, MVP-ja dhe kufijtë e Supabase. Përdorimi klinik, pajisjet fizike, RIS/PACS, ndryshimet e politikës për konfirmim dhe P14.05 kërkojnë autorizimet përkatëse. Pranimi lokal inxhinierik kaloi 20/20 kritere me 1,351 teste. [Kontratat P14.04](docs/architecture/radiology-management-api.md)

## 69. Engineering Package P14.05 — menaxhimi i farmacisë i miratuar

P14.05 autorizon API-në Pharmacy dhe një migrim shtues për projeksione të kufizuara në degën `feature/hospitalflow-one-architecture`. Provat përdorin PostgreSQL 18 të izoluar dhe identitete sintetike. Ruhen migrimet historike, puna lokale, kufijtë e Supabase dhe MVP-ja. Politikat institucionale dhe P14.06 kërkojnë autorizim të veçantë. Pranimi lokal inxhinierik kaloi 20/20 kritere me 1,359 teste. [Kontratat dhe provat P14.05](docs/architecture/pharmacy-management-api.md)

## 70. Engineering Package P14.06 — menaxhimi i ushqyerjes i miratuar

P14.06 autorizon API-në Nutrition dhe një migrim shtues të kufizuar në degën `feature/hospitalflow-one-architecture`. Provat përdorin PostgreSQL 18 të izoluar dhe identitete sintetike. Puna lokale, 41 migrimet historike, MVP-ja dhe Supabase ekzistuese mbrohen. Dorëzimi P14 dhe manifesti i propozuar dokumentohen. P15, checkpoint-i Git, eksporti dhe përdorimi klinik kërkojnë autorizime të veçanta. Pranimi lokal inxhinierik kaloi 20/20 kritere me 1,367 teste. [Kontratat dhe kriteret P14.06](docs/architecture/nutrition-management-api.md)

## 71. Engineering Package P15 — Communication, njoftimet dhe Realtime të miratuara

P15 autorizon API-të Communication, materializimin nga outbox-i vendas, worker-in me principalin e kufizuar dhe SSE të autentikuar në degën `feature/hospitalflow-one-architecture`, mbi checkpoint-in P14 `2141964e2aa7fe7ad7720709a3245526aa1a35c5`. Autorizimi përfshin migrimin 43 me grante të kufizuara dhe provat në PostgreSQL 18 të izoluar me identitete dhe adapter sintetik. Ruajtja e historikut, MVP-së dhe punës lokale mbetet kriter i verifikimit. Ofruesit realë, integrimi mobil, përdorimi klinik, P17 dhe publikimi përdorin autorizimet e tyre. [Kontratat P15](docs/architecture/communication-notifications-api.md) · [Worker-i](docs/architecture/notification-worker-runtime.md) · [Realtime dhe dorëzimi P16/P17](docs/architecture/realtime-integration-contracts.md)
