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
| Expo Notifications + Expo Push Service | Njoftimet push (M15, miratuar më 15.12.2026) |
| Supabase Edge Functions | Njoftimet push (M15) dhe sinjali nga pajisja IoT reale (M21); deploy vetëm me miratim |
| Supabase Storage | Fotot e dhomës pas pastrimit, bucket privat `evidenca` (M20) |
| @react-native-community/netinfo | Gjendja e lidhjes me internetin (M20) |
| expo-local-authentication | Kyçja me biometri në pajisje (M20) |
| expo-haptics | Dridhja e lehtë kur prekën butonat (M20) |
| expo-image-picker | Fotoja e dhomës pas pastrimit (M20) |
| expo-print | Printimi / PDF i raportit mjekësor (M20) |
| expo-location | GPS vetëm jashtë, deri te hyrja e spitalit; vetëm kur aplikacioni është i hapur, pa vendndodhje në sfond (M31, miratuar më 18.12.2026) |
| GitHub Actions | CI: tsc, ESLint, Jest dhe testet e databazës (M21) |
| EAS Build + EAS Submit | Build-i Android (APK falas; AAB për Google Play kur të hapet llogaria) (16.12.2026) |
| EAS Hosting | Versioni web publik në hospitalflow-one.expo.app, plani Free (16.12.2026) |
| expo-updates (EAS Update) | Ndryshimet në JS arrijnë në telefon pa ngarkim të ri në Play Store (16.12.2026) |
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

### M5 — Moduli Mjek & Infermier (Rritja 1)

Miratuar nga ekipi më 25.11.2026. Specifikimi i plotë: `README.md`. Plani: `PLANI-MJEK-INFERMIER.md`.

Detyrat:

- Motori i përbashkët i kërkesave (`service_requests`) me histori statusesh.
- Pranimi, fillimi dhe përfundimi i kërkesës nga infermieri.
- Eskalimi te mjeku, përgjigjja e mjekut dhe konfirmimi nga infermieri.
- Ndryshimet e statusit vetëm përmes funksioneve Supabase RPC + RLS.
- Panelet e infermierit dhe të mjekut me të dhëna reale.

Rregulla:

- Migrimi M5 u ekzekutua më 26.11.2026 në projektin e ekipit (`fwyhswsastpisixfxvbi`), me vendim të ekipit. Migrimet e ardhshme kërkojnë miratim para ekzekutimit dhe nuk duhet të prekin `kerkesat_pastrimit` pa arsye.
- Vetëm të dhëna sintetike pacientësh.
- Aplikacioni nuk sugjeron diagnoza ose barna dhe nuk merr vendime klinike. Që nga M15 (vendim i ekipit, 15.12.2026) **mjeku** mund të dokumentojë vetë raportin (anamneza, ekzaminimi, diagnoza, plani) dhe urdhrin e terapisë si tekst i lirë; aplikacioni vetëm e ruan, e konfirmon me kohë dhe autor, dhe ia kalon infermieres si detyrë. Pa katalog barnash, pa kontroll alergjish ose ndërveprimesh, pa sugjerime: **demo, pa validim klinik**.
- Pjesët e tjera të `README.md` (takimet, turnet, laboratori etj.) kërkojnë miratim të veçantë.

**Rezultati:** Rrjedha Kërkesë → Infermier → Mjek → Infermier → Përfundim funksionon nga fillimi deri në fund.

### M15 — Dokumentimi nga mjeku, radha e pastrimit, ndihma urgjente, njoftimet push

Miratuar nga ekipi më 15.12.2026 (vendimet V-1, V-2, V-4, N3). Specifikimi: `supabase/README.md`, seksioni M15.

- **V-1:** raporti mjekësor dhe urdhri i terapisë, të shkruara vetëm nga mjeku i ekipit. Raporti i konfirmuar nuk ndryshon (korrigjimi bëhet me raport të ri). Urdhri krijon detyrën e infermieres; administrimi shënohet "U krye" / "Nuk u krye" me arsye. Pacienti sheh vetëm atë që mjeku i ndan.
- **V-2:** kërkesat e pastrimit nga pacienti dhe nga stafi i kujdesit shkojnë në një radhë që e shohin të gjithë pastruesit; njëri e merr dhe e kryen. Kërkesat personale të pastruesit mbeten si në J6.
- **V-4:** "Kërko ndihmë tani" krijon kërkesë me prioritet të lartë që del e para te të gjitha infermieret, me paralajmërimin "Në emergjencë përdor zilen e shtratit ose thirr 112". Nuk zëvendëson sistemin fizik të thirrjes; pa afate automatike.
- **N3:** njoftime push përmes Expo. Teksti është i përgjithshëm (pa emra, kode pacientësh, dhoma ose të dhëna klinike), sepse shfaqet në lock screen. Kërkon development build, `eas init`, deploy të funksionit `dergo-njoftimet` dhe Database Webhook: të gjitha veprime cloud që kërkojnë miratim.
- **E bllokuar (N4):** harta e brendshme e spitalit kërkon planimetri reale; nuk sajohen.

### M16 — Njoftimet që hapin ekranin, përgjigjja e mjekut, statusi i dhomës

Miratuar nga ekipi më 16.12.2026 (A1–A3). Specifikimi: `supabase/README.md`, seksioni M16.

- **A1:** njoftim push te infermierja kur mjeku përgjigjet.
- **A2:** prekja e njoftimit hap ekranin përkatës; njoftimi mbart vetëm llojin dhe id-në, qasjen e vendos serveri.
- **A3:** statusi i dhomës (e zënë → për pastrim → në pastrim → e gatshme) vetëm nga veprimet e konfirmuara të stafit: pranimi, shkarkimi, Merre → Fillo pastrimin → U krye. Pa sensorë dhe pa simulim. Inspektimi pas pastrimit (D-8) kërkon vendim të spitalit.

### M17 — QR e dhomës, refuzimi, ricaktimi, lëshimi, realtime, 12 gjuhë, repartet

Miratuar nga ekipi më 16.12.2026 ("fillo me te gjitha"). Specifikimi: `supabase/README.md`, seksioni M17.

- **A4:** skanimi i QR-së në derën e dhomës ose të shtratit hap statusin e asaj dhome (stafi). QR mbetet kod i rastësishëm, pa të dhëna.
- **A5:** mjeku e kthen eskalimin me arsye; kryeinfermierja ricakton kërkesën ose detyrën; pastruesi e lëshon pastrimin që e mori.
- **A6:** radha e pastrimit dhe dhomat rifreskohen live (Supabase Realtime, me RLS).
- **A7:** tekstet klinike në 12 gjuhët e tjera, **përkthim automatik që kërkon rishikim nga folës amtarë** para përdorimit real.
- **A8:** reparti i stafit dhe statusi "Jashtë shërbimit"; filtri "Reparti im" te dhomat.

### M18 — Pjesët DEMO që presin të dhëna reale

Kërkesë e ekipit më 16.12.2026: aty ku mungojnë të dhënat reale, krijohet DEMO që rrjedha të njihet, dhe zëvendësohet më vonë. Specifikimi: `supabase/README.md`, seksioni M18.

- Çdo vlerë DEMO ka `demo = true` dhe aplikacioni e shfaq me etiketën **DEMO**. Vlera reale e vendosur nga stafi e heq vetë shenjën.
- **Afatet e protokollit:** vlera shembulli te rregullat e eskalimit (seed, vetëm në projektin demo). Nuk janë protokoll spitalor.
- **Inspektimi pas pastrimit (D-8):** cilësim i spitalit, i fikur si parazgjedhje; kur ndizet, dhoma kalon "Për inspektim" dhe infermierja e konfirmon ose e kthen për ripastrim.
- **Planimetria (N4):** skemë DEMO e katit (dhomat në rresht përgjatë korridorit) me ngjyrën e statusit. Nuk është planimetri reale; zëvendësohet nga administratori me pozicionet reale.
- **IoT:** nuk simulohet në M18. IoT DEMO u miratua veçmas në M19.

### M19 — IoT DEMO (pajisjet e higjienës së dhomës)

Miratuar nga ekipi më 16.12.2026: "ideja është te funksionaliteti, pastaj e lidhim atë që është reale". Specifikimi: `supabase/README.md`, seksioni M19.

- Pajisje DEMO në dhoma: dispenseri i sapunit, koshi i mbeturinave, peshqirët prej letre. Pa pajisje mjekësore, pa sensorë prezence, pa të dhëna pacientësh.
- Sinjali DEMO **krijohet me dorë nga administratori** ("Dërgo sinjal DEMO"). Asgjë nuk krijohet vetë me kohë ose rastësisht, dhe gjithçka shfaqet me etiketën **DEMO**.
- Sinjali **nuk e ndryshon statusin e dhomës**. Stafi e konfirmon ("Krijo pastrim", dhoma hyn në radhë) ose e injoron me arsye.
- Lidhja me pajisje reale u ndërtua në M21 (pa hardware të testuar).

### M20 — Puna pa lidhje, biometria, PDF, fotot e pastrimit

Miratuar nga ekipi më 16.12.2026 ("realizoje deri në hapin 4"). Specifikimi: `supabase/README.md`, seksioni M20.

- **Pa lidhje:** banner kur mungon interneti; veprimet kryesore nuk dërgohen dhe përdoruesi njoftohet. Pa radhë offline për veprimet klinike (vendim i qëllimshëm: asnjë veprim nuk "ndodh" më vonë pa dijeni).
- **Biometria:** opsionale te "Rregullimet"; kyç aplikacionin pas 30 sekondash në sfond. Gjurma/fytyra nuk largohet nga telefoni.
- **PDF:** raporti mjekësor i konfirmuar printohet ose ruhet si PDF, me shënimin "DEMO, pa validim klinik".
- **Fotoja e pastrimit:** pastruesi që e kreu pastrimin mund të shtojë deri në 3 foto të dhomës (pa EXIF, pa pacientë), deri në 2 orë pas përfundimit. I sheh vetëm stafi.
- **Zëri:** diktimi i tastierës së telefonit; asnjë librari zëri.

### M21 — Pasqyra e reparteve, vizitat e pacientit, planimetria, pajisjet reale, CI

Miratuar nga ekipi më 16.12.2026 (hapat 3–4). Specifikimi: `supabase/README.md`, seksioni M21.

- **A9:** kryeinfermierja dhe administratori shohin ngarkesën sipas repartit (vetëm numra).
- **Vizitat:** pacienti sheh orën dhe statusin e vizitës së mjekut që lidhet me kërkesat e tij, pa arsyen e brendshme.
- **Planimetria:** administratori vendos pozicionin real të çdo dhome në skemë; pozicioni real heq DEMO-n.
- **Pajisjet IoT reale:** administratori e bën pajisjen reale dhe merr një çelës (ruhet vetëm hash-i). Pajisja thërret funksionin `sinjal-nga-pajisja`. Sinjali real nuk e ndryshon statusin e dhomës. **Nuk është testuar me hardware fizik.**
- **CI:** GitHub Actions ekzekuton kontrollet në çdo push/PR, pa sekrete dhe pa cloud Supabase.

### M22 — Licenca nga Oda dhe faqja hyrëse publike

Kërkesë e ekipit më 17.12.2026. Specifikimi: `supabase/README.md`, seksioni M22.

- Mjeku dhe infermierja hyjnë vetëm me licencë të vlefshme nga Oda (Oda e Mjekëve / Oda e Infermierisë). Oda nuk ka regjistër publik: administratori e kontrollon personin me Odën dhe e fut licencën. Kontrolli i qasjes bëhet në server.
- Administratori hyn nga zgjedhja e vet "Administratori" dhe i menaxhon licencat te skeda "Licencat".
- Licencat e llogarive test janë **DEMO** dhe duhen zëvendësuar me licenca reale.
- Faqja hyrëse publike para kyçjes: çfarë është aplikacioni, kush e përdor, si funksionon. Pa asnjë të dhënë nga spitali.

### M23 — Qendra e administrimit

Kërkesë e ekipit më 17.12.2026. Specifikimi: `supabase/README.md`, seksioni M23.

- Pasqyra live, operacionet, ngarkesa e stafit, struktura, raportet dhe auditimi: vetëm numra, statuse dhe emra stafi; pa kartela, pa përshkrime kërkesash, pa të dhëna pacientësh, pa vendime klinike.
- Roli ndryshohet vetëm midis roleve të stafit, me konfirmim; askush nuk e ndryshon rolin e vet dhe `ADMIN` nuk jepet nga aplikacioni.
- Llogaritë e stafit çaktivizohen pa fshirje; qasja mbyllet në server.
- Regjistri i auditimit nuk ndryshohet dhe nuk fshihet.
- Ngarkesa është numër pune, jo vlerësim performance.
- Jashtë fushës (kërkojnë miratim): krijimi i llogarive nga aplikacioni, turnet, shumë spitale.

### M24 — SMART-02: Kreu i mjekut dhe radha e infermieres

Kërkesë e ekipit më 17.12.2026 (specifikimi SMART, faza SMART-02; auditimi dhe plani te `docs/smart/`). Branch: `feature/hospitalflow-one-smart-clinical-mobile`. Specifikimi: `supabase/README.md`, seksioni M24.

- Kreu i mjekut tregon sipas rëndësisë çfarë pret veprimin e tij; numrat vijnë nga serveri.
- Radha e unifikuar e infermieres (kërkesat + detyrat) me kategori dhe filtra; renditja është rregull SQL, pa AI.
- Disponueshmëria: "Në vizitë" dhe "Në konsultim". Statusi nuk është vendndodhje.
- Pjesët e bllokuara të SMART (zëri, katalogët e barnave/diagnozave, fotot klinike, turnet, alarmi, draftet offline) presin vendimet G1–G6 te `docs/smart/IMPLEMENTATION_ROADMAP.md`.

### M33 — Recepsioni i klinikës dhe ndërfaqja pa tekste shpjeguese

Kërkesë e ekipit më 20.12.2026. Specifikimi: `supabase/README.md`, seksioni M33. Gjendja: aplikuar në prove më 20.12.2026; jo në projektin e ekipit.

- Roli `RECEPTIONIST` lidh pacientin, mjekun dhe arkën: regjistrimi → termini → mbërritja → te mjeku → pagesa. Kryesisht për klinikë private; në institucion publik pa pagesa.
- Recepsionisti nuk ka qasje në asnjë të dhënë klinike.
- Pagesa vetëm regjistrohet: pa procesim kartelash dhe pa kupon fiskal.
- Çmimet e seed-it janë **DEMO**.
- Ekranet përdorin butona dhe veprime, jo tekste "si funksionon". Mbeten vetëm tekstet e sigurisë dhe të pasojave (112, zilja, DEMO, privatësia, konfirmimet).

### M34 — Drejtimi i kërkesave, "Kërko mjekun", grafikët e recepsionit

Kërkesë e ekipit më 20.12.2026. Specifikimi: `supabase/README.md`, seksioni M34. Gjendja: aplikuar në prove më 20.12.2026; jo në projektin e ekipit.

- Kërkesa e pacientit shkon te infermierja e caktuar; pa të, te infermieret e fushës; pa to, te të gjitha. Urgjentja shkon gjithmonë te të gjitha. Pas 15 minutash pa pranim e shohin të gjitha.
- Fushën e pacientit e vendos stafi. Aplikacioni nuk e nxjerr nga diagnoza.
- Pacienti e kërkon mjekun sipas emrit ose profesionit dhe sheh emrin, mbiemrin, repartin dhe disponueshmërinë. Reparti nuk është vendndodhje live.
- Recepsioni: pacientët gjatë ditës, pacientët sipas mjekut, historiku i vizitave me datë dhe pagesat e secilës vizitë. Pa të dhëna klinike.

### M35 — Barnatorja e spitalit

Kërkesë e ekipit më 20.12.2026 ("me nderto dhe userin barnatorja"). Specifikimi: `supabase/README.md`, seksioni M35. Gjendja: aplikuar në prove më 21.12.2026 (migrimi dhe seed-i DEMO); jo në projektin e ekipit.

- Roli `PHARMACIST` merr urdhrat e terapisë që shkruan mjeku për pacientët e shtruar, i përgatit dhe i dërgon në repart; infermierja konfirmon marrjen ("E mora").
- Hyn vetëm me licencë të vlefshme nga **Oda e Farmacistëve**, si te M22. Licenca e llogarisë test është **DEMO**.
- Barnatorja nuk ndryshon urdhrin e mjekut dhe nuk sheh raporte, diagnoza, shënime ose emra pacientësh: vetëm preparatin, dozën, dhomën, shtratin, kodin dhe mjekun.
- **Lista e stokut është DEMO**: sasi të thjeshta, jo katalog barnash. Përjashtim i pranuar nga ekipi ndaj M15/G2: aplikacioni nuk sugjeron barna dhe nuk kontrollon alergji ose ndërveprime. Dërgimi e ul sasinë dhe çdo lëvizje regjistrohet.
- "Nuk ka" kërkon arsye, që e shohin mjeku dhe infermierja. Ndërprerja e urdhrit ose shkarkimi anulon furnizimet e padërguara.
- Njoftimet push janë të përgjithshme (pa emra, kode, dhoma ose barna).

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
- Emaili: `hata.zeka@umib.net`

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

**HospitalFlow One duhet të mbetet një aplikacion mobil i thjeshtë dhe praktik. Fokusi është te kërkesat për pastrim (M0–M3), te bashkëpunimi Infermier–Mjek (M5) dhe te zgjerimet e miratuara M6–M21. Vlerat DEMO të M18 dhe pajisjet IoT DEMO të M19 nuk janë të dhëna reale dhe duhet zëvendësuar para përdorimit real. Dokumentimi nga mjeku (M15) është demo pa validim klinik. Çdo zgjerim tjetër nga `README.md` kërkon miratim.**

Puno gradualisht, verifiko çdo rezultat dhe mos e ngatërro projektin me HospitalFlow Enterprise.
