# PROGRES.md — HospitalFlow One

Përditësuar: 27.11.2026
Lënda: Zhvillimi i Aplikacioneve Mobile
Ushtrimet: J5 (Misionet me agjentin), J6 (Hyrja dhe RLS), M5 (Mjek & Infermier)

## M0 - Dokumentacioni

- AGENTS.md u krijua dhe u vendos në repository.
- U përdorën EKIPI.md, BISEDAT.md dhe HARTA.md.
- U dokumentuan ideja, përdoruesit dhe funksionalitetet.

Gjendja: Realizuar.

## M1 - Leximi nga Supabase

- Aplikacioni lidhet me Supabase.
- Lexon tabelën kerkesat_pastrimit.
- Shfaq kërkesat në telefon.

Gjendja: Realizuar.

## M2 - Krijimi i kërkesës

- Përdoruesi plotëson dhomën, përshkrimin dhe prioritetin.
- Kërkesa dërgohet në Supabase.
- Statusi fillestar është ne_pritje.
- Të dhënat ruhen pas rinisjes së aplikacionit.

Gjendja: Realizuar dhe testuar në telefon.

## M3 - Kryefaqja funksionale

- Kryefaqja lexon të dhëna reale nga Supabase.
- Gjendjet Loading, Empty, Error dhe Retry janë implementuar.
- Statistikat (urgjente, në pritje, kryer) llogariten nga të dhënat reale.

Gjendja: Realizuar. Gjendjet Empty dhe Loading u panë në telefon; Error dhe Retry mbeten për verifikim në telefon.

## J6 - Hyrja dhe RLS

- Hyrja dhe regjistrimi me Supabase Auth (`hyrja.tsx`, `LoginScreen.tsx`).
- `_layout.tsx` me `SesioniProvider` dhe `Stack.Protected`.
- Butoni "Dil" kthen te ekrani i hyrjes.
- `kerkesat_pastrimit` ka `pronari_id` (default `auth.uid()`) dhe tri policy për përdoruesin e kyçur.
- Policy-të e zhvillimit të javës 5 janë hequr; `anon` nuk ka qasje.
- SQL-i është te `supabase/migrations/20261111000000_j6_hyrja_rls.sql`.
- Sesioni rifreskohet me AppState dhe mbyllet pas më shumë se 60 minutash pa aktivitet.

Gjendja: Realizuar. Check-off-i me dy telefona bëhet në klasë.

## Dizajni (UX)

- Dizajn i ri navy/blu (#113855 / #3276A9), i bazuar në hulumtim të aplikacioneve shëndetësore.
- Paleta e përbashkët në `mobile/src/constants/theme.ts`.
- Ekranet e ridizajnuara: hyrja, kryefaqja, kërkesa e re.

Gjendja: Realizuar dhe parë në telefon.

## M5 - Moduli Mjek & Infermier (Rritja 1)

- Specifikimi: `README.md`. Plani dhe gjurmueshmëria: `PLANI-MJEK-INFERMIER.md`.
- Motori i përbashkët i kërkesave me histori statusesh, eskalim te mjeku, përgjigje dhe konfirmim.
- Ndryshimet e statusit vetëm përmes funksioneve RPC + RLS.
- Panelet e infermierit dhe mjekut në aplikacion, sipas rolit nga `user_roles`.
- Migrimi u ekzekutua më 26.11.2026 në projektin e ekipit; `kerkesat_pastrimit` nuk u prek.
- Katër llogari testuese sintetike (`@test.hf`).

Gjendja: Realizuar dhe testuar automatikisht. Ekranet në telefon mbeten për verifikim.

## Çfarë bëri agjenti AI

- Ndihmoi në analizimin e kërkesave dhe strukturimin e dokumentacionit.
- Propozoi dizajnin dhe e implementoi pas zgjedhjes së ekipit.
- Gjeti shkakun e gabimit të lidhjes me Supabase (`.env` me vlera shembull).
- Implementoi modulin M5 (SQL, RPC, ekranet, testet) pas miratimit të ekipit.
- Ndihmoi në testimin TypeScript, testet automatike dhe përdorimin e Git.

Kodi, vendimet dhe rezultatet u kontrolluan nga ekipi. Detajet: `MODELI.md`, seksioni 14.

## Testimi

| Testi | Rezultati |
|---|---|
| TypeScript (mobile dhe backend) | Passed |
| Bundle-i për Android (`expo export --platform android`) | Passed (27.11.2026) |
| Testet unit të backend-it (Vitest) | Passed, 60/60 |
| Testet E2E të M5 (`mobile/scripts/m5-test-e2e.mjs`) | Passed, 24/24 (26.11.2026) |
| Hyrja dhe kryefaqja në telefon | Passed |
| Login / Logout | Passed |
| Krijimi i kërkesës për pastrim | Passed |
| Ekranet e infermierit dhe mjekut në telefon | Not Tested |
| Error dhe Retry në telefon | Not Tested |
| Versioni web | Failed (expo-sqlite në web) |

## Ridizajnimi sipas feedback-ut (04.12.2026)

- Hyrja fillon me zgjedhjen e rolit (Infermiere, Mjek, Pacient, Personeli i pastrimit). Nëse llogaria nuk ka rolin e zgjedhur, del mesazh dhe sesioni mbyllet.
- Rifreskimi i faqes nuk e nxjerr përdoruesin; dalja automatike pas 60 minutash larg.
- Pacienti hyn në modulin M5: shërbimet e grupuara („Shërbime për dhomën“, „Ndihmë nga infermierja“), ndjekja Dërguar → Pranuar → Përfunduar, pa butonin „U krye“. Shërbimet e dhomës ruhen në `service_requests` me kategorinë `sherbime` (pa migrim).
- Rregullimet (profili, gjuha, tema, dalja) në një dritare.
- Rrjedha Krijuar → Infermierja → Mjeku → Përgjigje → Mbyllur dhe „Hapi tjetër“ në detajet e infermieres dhe të mjekut; njoftim te infermierja kur mjeku përgjigjet; shpjegim në panelin e mjekut.
- Formulari i kërkesës kompakt, me butonin e dërgimit gjithmonë poshtë.
- Ngjyrat e dark mode me kontrast më të lartë.

| Testi | Rezultati |
|---|---|
| Zgjedhja e rolit + refuzimi i rolit të gabuar | Passed (web) |
| Hyrja si infermiere, Rregullimet, dark mode | Passed (web) |
| Rifreskimi pas hyrjes | Passed (web) |
| Formulari në ekran telefoni (375 px) | Passed (web) |
| Paneli i pacientit dhe i mjekut pas ridizajnimit | Not Tested |
| Tastiera në telefon | Not Tested |
| TypeScript | Passed |

## M7–M14 - Siguria e pilotit, anulimi, rifreskimi live, pacienti, kartela, plotësimet K1b dhe navigimi N1–N2 (branch `feature/hospitalflow-one-pilot-hata`)

- **M7:** mbyll krijimin e kërkesave nga roli `PATIENT` në server dhe shton kufizime për të dhënat e pastrimit dhe të termineve. Detajet: `supabase/README.md`.
- **M8:** anulimi i kërkesave (me arsye të detyrueshme, në historik) dhe i termineve (ora lirohet).
  - Butoni shfaqet vetëm kur rregullat e lejojnë; vendimin përfundimtar e merr serveri.
- **M9:** panelet e infermieres dhe të mjekut, detajet dhe terminet rifreskohen vetë kur ndryshon diçka (Supabase Realtime, me RLS).
- **M10:** moduli i pacientit, i përshtatur nga branch-i `feature/hospitalflow-one-frontend-cloud` për Supabase.
  - Infermierja pranon pacientin në shtrat (vetëm me kod, pa emër), cakton mjekun, i jep pacientit një kod për telefonin dhe e shkarkon.
  - Pacienti hyn pa email, lidhet me kodin dhe dërgon kërkesa me një prekje (infermierja, ujë, lëvizje, higjienë, pastrim, shqetësim). Statusi i tyre shihet si Regjistruar → Pranuar → Në proces → Përfunduar, vetëm sipas veprimeve të stafit.
  - Mjeku dhe infermierja kanë skedën "Pacientët".
- **M11 (K1):**
  - **Kartela e pacientit:** ekipi i kujdesit me disponueshmëri dhe pesë seksione (detyrat, komunikimi mjek–infermier me konfirmim pranimi, shenjat vitale, kërkesat, historiku).
  - **Skeda "Detyrat" e infermieres:** radha e detyrave, renditur sipas vonesës, prioritetit dhe afatit.
  - **Dorëzimi i ndërrimit:** përmbledhja nga të dhënat; pranimi transferon pacientët dhe detyrat.
  - Pa diagnoza, terapi apo vlerësim automatik.
- **M12 (K1b):**
  - **Kartela:** seksioni "Shënimet" (shënime infermierore pa redaktim, korrigjim me shënim të ri); kontrollet e përsëritura "çdo N orë"; "Kërko asistencë" nga kartela (edhe për mjekun); "Shkruaj për këtë" lidh mesazhin me detyrën ose kërkesën.
  - **Infermierja:** kërkesat nga pacientët e ekipit të saj dalin të parat, me filtrin "Nga pacientët e mi".
  - **Kryeinfermierja:** karta "Kërkesa me vonesë" dhe ekrani "Rregullat e eskalimit" (të fikura si parazgjedhje; vetëm shfaqin, nuk thërrasin askënd).
  - **Mjeku:** karta "Detyrat që kam dërguar", me statusin dhe arsyen kur nuk u kryen.
  - **Pacienti:** katër skeda (Kryefaqja, Kërkesat, Njoftimet, Profili); njoftimet vijnë vetëm nga veprimet e stafit; "Mënyra e aksesueshme" (tekst +30 %, kontrast, vetëm katër butona), e ruajtur në pajisje.
- **M13 (N1):**
  - **Lokacionet:** hierarkia e spitalit me udhëzime tekstuale dhe "rrugë pa shkallë"; seed-i demo është spital fiktiv.
  - **Ftesat:** "Fto pacientin" nga kartela dhe "Fto një koleg" nga ekrani "Ftesat" (te skeda "Pacientët"); karta e ftesave të hapura në kryefaqe; konfirmo, arrita/erdhi, anulo.
  - **Pacienti:** karta "Ku duhet të shkoj?" me hapat; nëse nevojitet shoqërim, nuk i shfaqen udhëzimet për të shkuar vetëm dhe stafi e merr kërkesën.
  - **Link-u** `hospitalflow://ftesa/<id>` hap ftesën pas hyrjes; serveri vendos kush e sheh.
  - **Plotësimet e N1** (vetëm në aplikacion, pa migrim të ri):
    - **Reparti** i pacientit shfaqet pranë dhomës te "Pacientët" dhe te kartela, kur dhoma përputhet me strukturën.
    - **"Si të shkoj?"** te lista e pastrimit tregon rrugën me tekst për dhomën e kërkesës. J6 nuk ndryshon: secili sheh vetëm kërkesat e veta.
    - **"Fto në zyrë"** shfaqet te orari i mjekut, për një termin të pranuar që fillon brenda 24 orëve. Ftesa mban terminin dhe orën e tij.
  - Pa GPS dhe pa njoftime push (N3 kërkon shërbim cloud dhe aprovim).
- **M14 (N2):**
  - **Skanimi i QR-së në derë:** kamera (`expo-camera`, e aprovuar) ose kodi i shtypur nën QR. Nëse marrësi ka ftesë të hapur për atë vend, ose për një vend që e përmban, arritja shënohet "me QR".
  - Pa ftesë, skanimi tregon vetëm ku je dhe rrugën; kodet e panjohura kufizohen (10 në 15 minuta).
  - **Link-u** `hospitalflow://vend/<kodi>` lejon që QR-ja të hapet edhe me kamerën e telefonit.
  - **Kufizim:** një QR statik mund të fotografohet. "Me QR" do të thotë se kodi u skanua, jo vendndodhja e telefonit.
  - **Etiketat QR për dyert** (`react-native-qrcode-svg` + `react-native-svg`, me aprovim): ADMIN ka skedën "Etiketat QR", dhe kryeinfermierja i hap nga "Ftesat".
    - Zgjidhet një ndërtesë, kat, repart ose dhomë, dhe shfaqen etiketat për të dhe për çdo vend brenda tij: QR-ja, emri, rruga dhe kodi.
    - Printimi bëhet nga versioni web me printimin e shfletuesit; në telefon etiketat vetëm shfaqen.
  - **npm audit:** varësitë e reja shtojnë 4 gjetje "moderate" (26 → 30): ReDoS te `css-what`/`css-select` përmes `react-native-svg`. Aplikacioni nuk i jep CSS të përdoruesit, ndaj gjetjet nuk preken nga përdorimi ynë. Zgjidhja që propozon npm (`react-native-svg@10`) e prish Expo SDK 58, ndaj nuk u aplikua.
- Asnjëra nuk është aplikuar ende në projektin live. Kërkojnë aprovim.

| Testi | Rezultati |
|---|---|
| Testet e databazës T01–T34 (Postgres lokal, migrimet dy herë, seed-i demo) | Passed (15.12.2026) |
| Hook-u i rifreskimit live (Jest, me klient Supabase të simuluar) | Passed |
| Rregullat e anulimit në aplikacion (Jest) | Passed |
| TypeScript, Jest (89/89), ESLint (0 gabime) | Passed |
| Bundle-i web me konfigurim sintetik | Passed |
| Anulimi nga ekrani, kundër një projekti Supabase me M8 | Not Tested |
| Rifreskimi live midis dy telefonave, kundër një projekti Supabase me M9 | Not Tested |
| Hyrja anonime e pacientit dhe lidhja me kod, kundër një projekti Supabase me M10 | Not Tested |
| Ekranet e pacientit dhe "Pacientët" në telefon | Not Tested |
| Kartela, radha e detyrave dhe dorëzimi në telefon, kundër një projekti Supabase me M11 | Not Tested |
| Shënimet, kontrollet e përsëritura, eskalimi, karta e mjekut dhe skedat e pacientit në telefon, kundër një projekti Supabase me M12 | Not Tested |
| Mënyra e aksesueshme me tekst sistemi të zmadhuar (fontScale 2.0) | Not Tested |
| Ftesat, "Ku duhet të shkoj?" dhe shoqërimi në telefon, kundër një projekti Supabase me M13 | Not Tested |
| Hapja e link-ut `hospitalflow://ftesa/<id>` në telefon | Not Tested |
| Skanimi me kamerë, leja e kamerës dhe refuzimi i saj në telefon (kërkon development build) | Not Tested |
| Hapja e QR-së `hospitalflow://vend/<kodi>` me kamerën e telefonit | Not Tested |
| Etiketat QR: shfaqja me të dhëna reale, printimi nga shfletuesi dhe leximi i një etikete të printuar | Not Tested |

## M15 - Dokumentimi nga mjeku, radha e pastrimit, ndihma urgjente dhe push (V-1, V-2, V-4, N3)

Vendimet e ekipit (15.12.2026): V-1 "Dokumentim nga mjeku", V-2 "Radhë e përbashkët", V-4 "Buton me paralajmërim", N3 "Push i vërtetë (Expo)". N4 (harta e brendshme) mbetet e bllokuar: kërkon planimetri reale.

- **V-1:**
  - Te kartela ka seksion të ri, "Raporti & terapia". Mjeku i ekipit shkruan raportin (draft → konfirmo dhe nënshkruaj; korrigjimi me raport të ri) dhe urdhrat e terapisë (tekst i lirë, një herë ose çdo N orë).
  - Urdhri krijon detyrën e infermieres; administrimi numërohet nga "U krye" / "Nuk u krye".
  - Paralajmërimi "Demo, pa validim klinik" shfaqet gjithmonë. Pacienti sheh te "Profili" vetëm atë që mjeku i ndan.
- **V-2:** pastruesi sheh kërkesat nga pacienti dhe nga stafi ("Nga pacienti" / "Nga stafi i kujdesit"), i merr me "Merre" dhe i mbyll me "U krye". Kolegët i shohin si "E mori një koleg". Infermierja dhe mjeku kanë "Kërko pastrimin e dhomës" te kartela.
- **V-4:**
  - Pacienti ka butonin e kuq "Kërko ndihmë tani", me konfirmim dhe paralajmërimin për zilen e shtratit dhe 112.
  - Te infermieret kërkesa del e para, me banner të kuq dhe etiketën URGJENT, edhe me filtrin "Pacientët e mi".
- **N3:**
  - `expo-notifications` (me aprovim) regjistron token-in pasi lexohet roli dhe e heq para daljes. Ka kanale Android "Kërkesat dhe detyrat" dhe "Ndihmë urgjente", me lock screen PRIVATE.
  - Prekja e njoftimit të ftesës hap ftesën.
  - Funksioni `supabase/functions/dergo-njoftimet` është shkruar, por **nuk është deploy-uar**.
- **V-6:** u hoqën dosjet bosh `mobile/src/features/{admin,cleaner,doctor,nurse,patient,shared}` (14 skedarë që s'përdoreshin).
- **npm audit:** `expo-notifications` nuk shton gjetje të reja (mbetet 30).

| Testi | Rezultati |
|---|---|
| Testet e databazës T01–T38 (Postgres lokal, migrimet dy herë) | Passed (15.12.2026) |
| TypeScript, Jest (100/100), ESLint (0 gabime, 28 paralajmërime) | Passed |
| Bundle-i web me konfigurim sintetik | Passed |
| Funksioni `dergo-njoftimet`: kontrolli i tipeve me `tsc` dhe shim për Deno | Passed (pa ekzekutim: Deno nuk është i instaluar) |
| Raporti, terapia, radha e pastrimit dhe butoni urgjent në telefon, kundër një projekti Supabase me M15 | Not Tested |
| Njoftimet push në telefon (kërkon `eas init`, development build, deploy të funksionit dhe webhook: të gjitha me aprovim) | Not Tested |

## M16 - Njoftimet hapin ekranin e duhur, përgjigjja e mjekut, statusi i dhomës (A1–A3)

Miratuar nga përdoruesi më 16.12.2026 ("Po, fillo A1–A3"), si vazhdim i M15.

- **A1:** infermierja merr njoftim push kur mjeku i përgjigjet kërkesës së saj.
- **A2:** prekja e njoftimit hap ekranin përkatës: kërkesën (infermierja), eskalimin (mjeku), radhën e detyrave, kërkesat e pacientit, radhën e pastrimit ose dhomat. Njoftimi mbart vetëm llojin dhe një id; ekrani i lexon të dhënat nga serveri, ku RLS/RPC vendos qasjen.
- **A3:**
  - Ekrani i ri "Dhomat": për pastrim / në pastrim / e zënë / e gatshme, me filtra dhe vetëm numrin e pacientëve.
  - Infermierja e hap nga karta në kryefaqe; pastruesi ka skedën "Dhomat".
  - Pastruesi: Merre → **Fillo pastrimin** → U krye. Shkarkimi e çon vetë dhomën në radhën e pastrimit. Kush e kërkoi njoftohet kur dhoma pastrohet.

| Testi | Rezultati |
|---|---|
| Testet e databazës T01–T39 (Postgres lokal, migrimet dy herë) | Passed (16.12.2026) |
| TypeScript, Jest (105/105), ESLint (0 gabime, 28 paralajmërime) | Passed |
| Bundle-i web me konfigurim sintetik | Passed |
| Ekrani "Dhomat", "Fillo pastrimin" dhe hapja nga njoftimi në telefon, kundër Supabase me M16 | Not Tested |

## M17 - QR e dhomës, refuzimi, ricaktimi, lëshimi, realtime, gjuhët, repartet (A4–A8)

Miratuar nga përdoruesi më 16.12.2026 ("fillo me te gjitha").

- **A4:** "Skano QR-në e dhomës" te ekrani "Dhomat" (infermierja, pastruesi, ADMIN). Link-u i QR-së hap dhomën edhe për pastruesin.
- **A5:**
  - Mjeku: "Nuk mund ta marr" me arsye; eskalimi merr statusin "Nuk u mor" dhe kërkesa i kthehet infermieres.
  - Kryeinfermierja: "Ricakto" te kërkesa dhe te radha e detyrave.
  - Pastruesi: "Lësho" te radha dhe te dhomat.
- **A6:** radha e pastrimit dhe dhomat rifreskohen vetë (Realtime).
- **A7:** tekstet klinike (M5–M16) në 12 gjuhë: de, fr, it, es, pt, tr, sr, hr, mk, el, ru, zh. **Përkthim automatik, pa rishikim nga folës amtarë.** U rregullua edhe një gabim i vjetër: çelësat `m7_`–`m16_` ktheheshin bosh në çdo gjuhë.
- **A8:** "Jashtë shërbimit" te statusi im; ekrani "Stafi dhe repartet" (kryeinfermierja, ADMIN); filtri "Reparti im".

## M18 - Pjesët DEMO: afatet, inspektimi pas pastrimit, planimetria

Kërkesë e përdoruesit më 16.12.2026: DEMO aty ku mungojnë të dhënat reale, që rrjedha të njihet; zëvendësohen më vonë. Çdo vlerë DEMO shfaqet me etiketën **DEMO**.

- **Afatet:** seed-i `m18-01` vendos afate shembulli (10–60 min) vetëm në projektin demo. Ruajtja nga kryeinfermierja e heq DEMO-n.
- **Inspektimi (D-8):** "Për inspektim" → "Në rregull" ose "Ripastro" (me shënim; krijon pastrim urgjent dhe njofton pastruesit). I fikur si parazgjedhje; kryeinfermierja e ndez ose e fik.
- **Planimetria (N4):** "Skema e katit" te dhomat, me ngjyrën e statusit. Seed-i `m18-02` e vendos çdo dhomë në rresht përgjatë korridorit. Nuk është planimetri reale.
- **IoT:** nuk u simulua asgjë (rregull i ekipit).

| Testi | Rezultati |
|---|---|
| Testet e databazës T01–T41 (Postgres lokal, migrimet dy herë, seed-et) | Passed (16.12.2026) |
| TypeScript, Jest (115/115), ESLint (0 gabime, 28 paralajmërime) | Passed |
| Bundle-i web me konfigurim sintetik | Passed |
| Paketa e projektit prove (`prove-supabase/`, 17 migrime + seed) në databazë të re | Passed |
| Përkthimet: të gjithë çelësat dhe `{vendet}` si në anglisht (test automatik) | Passed |
| Cilësia gjuhësore e përkthimeve (folës amtarë) | Not Tested |
| QR, refuzimi, ricaktimi, lëshimi, realtime, skema dhe inspektimi në telefon, kundër Supabase me M17–M18 | Not Tested |

## M19 - IoT DEMO

Vendim i përdoruesit më 16.12.2026: IoT si DEMO, që rrjedha të njihet; pajisjet reale lidhen më vonë.

- **Pajisjet DEMO:** dispenseri i sapunit, koshi i mbeturinave, peshqirët prej letre, sipas dhomës. Administratori i shton ose i çaktivizon te "Dhomat" → "Pajisjet DEMO". Seed-i `m19-01` vendos pajisje DEMO në 4 dhoma, vetëm në projektin demo.
- **Sinjali:** administratori shtyp "Dërgo sinjal DEMO". Pastruesit marrin njoftim të përgjithshëm (pa dhomë). Te "Dhomat" del karta "Sinjale nga pajisjet" me etiketën DEMO.
- **Konfirmimi nga stafi:** "Krijo pastrim" e fut dhomën në radhë (ose e lidh me kërkesën e hapur); "Injoro" kërkon arsye. Sinjali vetë nuk ndryshon asnjë status.
- **Pa pajisje reale:** asgjë nuk krijohet vetë dhe lidhja me hardware nuk është ndërtuar.

| Testi | Rezultati |
|---|---|
| Testet e databazës T01–T42 (Postgres lokal, migrimet dy herë, seed-et) | Passed (16.12.2026) |
| Seed-i `m19-01` me llogari `@test.hf`, i ekzekutuar dy herë | Passed |
| TypeScript, Jest, ESLint (0 gabime, 28 paralajmërime) | Passed |
| Sinjalet DEMO në telefon, kundër Supabase me M19 | Not Tested |
| Lidhja me pajisje fizike | Not Tested (nuk ekziston) |

## M20 - Puna pa lidhje, biometria, PDF, fotot e pastrimit

- **Pa lidhje:** banner në krye; butonat kryesorë njoftojnë "Pa lidhje me internetin" dhe nuk dërgojnë. Dalja punon gjithmonë.
- **Biometria:** "Kyç me biometri" te Rregullimet (vetëm kur telefoni e mbështet dhe ka gjurmë/fytyrë të regjistruar); ndezja kërkon verifikim.
- **Dridhja:** prekja e butonave jep dridhje të lehtë (jo në web).
- **PDF:** "Printo / PDF" te raporti i konfirmuar i mjekut dhe te raportet e ndara me pacientin.
- **Fotot e pastrimit:** te karta e dhomës, për pastruesin që e mori pastrimin (maks. 3, 2 orë pas përfundimit) dhe për infermieren gjatë inspektimit.

## M21 - Pasqyra e reparteve, vizitat, planimetria, pajisjet reale, CI

- **Pasqyra e reparteve:** te "Stafi dhe repartet", tabelë në ekran të gjerë dhe karta në telefon.
- **Vizitat e mjekut:** te pacienti, mbi raportet.
- **Planimetria:** administratori prek dhomën në skemë dhe e lëviz/zmadhon me hapa 1 ose 5.
- **Pajisjet reale:** "Bëje reale" / "Çelës i ri" te Pajisjet; çelësi shfaqet një herë.
- **CI:** `.github/workflows/ci.yml`.

| Testi | Rezultati |
|---|---|
| Testet e databazës T01–T44 (Postgres lokal, migrimet dy herë, seed-et) | Passed (16.12.2026) |
| Paketa `prove-supabase` në databazë të re | Passed |
| TypeScript, Jest 122/122, ESLint (0 gabime, 28 paralajmërime), eksporti web | Passed |
| Workflow-i CI në GitHub | Passed (push dhe PR #4, 16.12.2026, commit `58c7815`) |
| Biometria, kamera, printimi, banneri offline në telefon | Not Tested |
| Ngarkimi i fotos në Supabase Storage | Not Tested (testi lokal s'ka Storage) |
| Funksioni `sinjal-nga-pajisja` dhe pajisje fizike | Not Tested (pa deploy, pa hardware) |

## Testimi i butonave: pacienti dhe infermierja (16.12.2026)

Testuar në shfletues me gjerësinë e telefonit (375 px), kundër projektit `hospitalflow-one-prove`, me të dhëna sintetike (dhoma 102, PAC-002). Commit `58c7815`.

**Gabimet e gjetura dhe të rregulluara:**

- "Lidhu" te pacienti dukej sikur nuk bënte asgjë me kod të paplotë: tani shfaq mesazh dhe mesazhi hiqet kur shkruan.
- Banneri "Pa lidhje me internetin" dilte gabimisht në web dhe mbulonte butonat e kreut: web-i mbështetet vetëm te `isConnected` dhe banneri nuk i bllokon më prekjet.
- Udhëzimet thoshin "Dërgo te mjeku", ndërsa butoni është "Eskalo te mjeku": tekstet u përshtatën në 14 gjuhë.
- Te eskalimi, kur ka vetëm një mjek, ai zgjidhet vetë.
- Listat e mjekëve shfaqnin "mjek1": migrimi `20261230000000_m21_emrat_e_mjekeve` shfaq "Dr. Emri Mbiemri" (aplikuar në prove, me aprovim).
- Fushat e tensionit dilnin jashtë ekranit të ngushtë.
- Te "Radha e detyrave" butonat ishin brenda butonit të kartës (HTML i pavlefshëm në web).
- Karta "Si funksionon" e infermieres u ridizajnua si hapa me përshkrim, me gjuhë formale.

| Testi | Rezultati |
|---|---|
| Pacienti: Lidhu (bosh, i paplotë, i gabuar, i saktë), Ujë, Pastrim, Kërko ndihmë tani, Anulo, Njoftimet, Profili | Passed |
| Infermierja, Kreu: Prano → Fillo → Eskalo → Përfundo, "+ Kërkesë e re" me validim | Passed |
| Infermierja, Pacientët: pranimi, Cakto mjekun, kodi për telefonin | Passed |
| Kartela: Detyrat (afatet), Shenjat vitale, Shënimet, Komunikimi, Raporti & terapia (lexim), Historiku | Passed |
| Detyrat: statusi im, filtrat, Prano → U krye, Dorëzimi i ndërrimit | Passed |
| Termine: specialiteti → mjeku → dita → ora → Dërgo; ora del nga oraret e lira | Passed |
| Profili: gjuha sq ↔ en, tema | Passed |
| Butoni "Dil" | Not Tested |
| TypeScript, Jest 122/122, ESLint (0 gabime, 28 paralajmërime), testet e databazës T01–T44 | Passed |
| Web në hospitalflow-one.expo.app me build-in e ri | Passed (kontrolluar skedari i publikuar) |
| EAS Update në kanalin preview, në telefon Android real | Not Tested |
| Rolet mjek, pastrues, kryeinfermiere, administrator | Not Tested |

**Vërejtje:** shënimet e infermieres nuk dalin te "Historiku" (funksioni `historiku_i_pacientit` nuk i përfshin); kanë skedën e tyre. Ndryshimi kërkon migrim dhe vendim të ekipit.

## Hapi tjetër

- Testimi i roleve mjek, pastrues, kryeinfermiere dhe administrator.
- Provimi i përditësimit në telefon Android real.
- Njoftimet push: deploy i `dergo-njoftimet`, webhook dhe development build (me aprovim).
- Check-off-i i J6 në klasë: dy telefona, dy llogari, secila sheh vetëm të vetat.

## Siguria

- Çelësat sekrete nuk ruhen në GitHub; `.env` dhe `.env.m5test` janë te `.gitignore`.
- Në aplikacion përdoret vetëm çelësi publik `anon`.
- Nuk përdoren të dhëna reale të pacientëve.
- Politikat RLS u verifikuan në Supabase më 26.11.2026 (`MODELI.md`, seksioni 12).
- "Confirm email" është ende aktiv në Supabase. Gjatë zhvillimit rekomandohet të fiket (J6, hapi 0) dhe të ndizet para përdoruesve të vërtetë.
