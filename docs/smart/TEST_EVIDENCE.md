# TEST_EVIDENCE — SMART

## Baseline para SMART-02 (17.12.2026, HEAD `b5486c9`)

| Kontrolli | Rezultati | Si |
|---|---|---|
| Testet e databazës T01–T46 | Passed (46/46) | Postgres 18 lokal, migrimet dy herë + seed-et |
| Jest | Passed (143/143, 24 suite) | `npx jest` |
| TypeScript | Passed (0 gabime) | `npx tsc --noEmit` |
| ESLint | 0 gabime, 6 paralajmërime ekzistuese | `npx eslint` |
| M23 në prove | Passed (admini lexon; infermierja refuzohet) | impersonim SQL |
| Shfletues: admini (Kreu, Live, historia, Stafi) | Passed | panel i Claude, localhost:8082 |
| Android fizik për M22–M23 | Not Tested | pa publikim |
| iOS fizik | Not Tested (BLOCKED) | pa build iOS |

Evidenca e fazave të mëparshme (M5–M21) mbetet te `PROGRES.md` dhe `supabase/README.md`. Fazat SMART shtojnë rreshta këtu.

## SMART-02 (17.12.2026, branch `feature/hospitalflow-one-smart-clinical-mobile`, pa commit)

| Kontrolli | Rezultati | Si |
|---|---|---|
| T47 (M24): kreu i mjekut, radha, disponueshmëria; rastet negative (pacienti, pastruesi, admini, mjeku tjetër, infermierja për kreun e mjekut → 42501; periudhë e pavlefshme → 22023; status i panjohur → P0001) | Passed | Postgres 18 lokal, migrimet dy herë |
| Regresioni T01–T46 | Passed (47/47 gjithsej) | i njëjti ekzekutim |
| Pohimi i rremë dështon (kontroll i testit vetë) | Passed | `hf_test.pohim(false, ...)` → TEST FAILED |
| Jest | Passed (149/149, 25 suite; 6 teste të reja në `smart/api.test.ts`) | `npx jest` |
| TypeScript | Passed (0 gabime) | `npx tsc --noEmit` |
| ESLint | 0 gabime; 2 paralajmërime të reja `set-state-in-effect` (i njëjti model si në 17 skedarë ekzistues) | `npx eslint src` |
| Shfletues: aplikacioni ngarkohet pas ndryshimeve (paneli i administratorit) | Passed | localhost:8082 |
| Shfletues: kreu i mjekut dhe radha e infermieres me të dhëna reale | **Not Tested**: M24 nuk është aplikuar ende në prove (kërkon miratim) dhe duhet kyçje si mjek / infermiere | — |
| Android / iOS fizik | Not Tested | pa publikim |

## SMART-02, raundi 2 (17.12.2026): M24 në prove, gjuha, diagramet

| Kontrolli | Rezultati | Si |
|---|---|---|
| M24 në prove: funksionet, kushti i statusit, pa qasje për anon | Passed | SQL në prove |
| `mjeku_kreu` si mjek1 përputhet me databazën (2 pa pranuar, 1 me vonesë) | Passed | impersonim + numërim direkt |
| `radha_ime` si infermier1: 12 elemente (1 urgjente, 2 me prioritet të lartë, 9 rutinë) | Passed | impersonim |
| Infermierja → `mjeku_kreu`, pastruesi/admini → `radha_ime`: 42501 | Passed | impersonim |
| Shfletues: karta "Kërkon vëmendjen tënde", veprimet e shpejta | Passed | mjek1, localhost:8082 |
| Mospërputhje e gjetur: kontrolli i planifikuar numërohej te "detyrat", por nuk del te "Detyrat që kam dërguar" | U rregullua lokalisht (`kontrollet_me_vonese` më vete; T47 e mbulon) | Postgres lokal |
| T01–T47 pas rregullimit | Passed | Postgres lokal |
| Gjuha si listë vertikale me kërkim; ndryshimi i gjuhës (English → Shqip) | Passed | shfletues |
| Pasqyra e mjekut: diagrami 7-ditor, statuset, koha deri në pranim; prekja e kolonës | Passed | shfletues (1 eskalim, 16.12, përputhet me mesataren 14 orë) |
| Jest | Passed (153/153, 26 suite) | CSS-ja zëvendësohet me modul bosh në Jest |
| TypeScript / ESLint | Passed / 0 gabime, pa paralajmërime të reja | |
| Rregullimi i `mjeku_kreu` në prove (riaplikuar me miratim): mjek1 1 detyrë pa pranuar + 1 kontroll me vonesë, si në databazë | Passed | impersonim + numërim direkt |
| Shfletues: rreshti "Kontrolle të planifikuara me vonesë" hap Pacientët; zgjedhësi i statusit ka "Në vizitë" / "Në konsultim" | Passed | mjek1 |

## UX-S0: korrektësia dhe siguria e ndërfaqes (17.12.2026, vetëm klient, pa migrim)

| Rreziku | Ndryshimi | Testi | Rezultati |
|---|---|---|---|
| R-10 Gabimet e serverit | `errors/gabimiIServerit.ts`: 42501/RLS → "Nuk ke leje…", JWT → "Sesioni ka skaduar…", rrjeti, funksion jo aktiv (pa "migrimi M6"); mesazhet shqip të serverit ruhen. 11 skedarë `api.ts` e përdorin | Jest `gabimiIServerit.test.ts` (6 raste) | Passed |
| R-03 Pa lidhje | `useKontrolliILidhjes()`; `kerkonLidhje` te 17 butona dytësorë që shkruajnë; kontroll te ndihmësit `veprim` të 9 ekraneve, te Switch-et (inspektimi, ndarja me pacientin, shoqërimi), statusi, reparti, veprimet e pastruesit, anulimi dhe "Kërko ndihmë tani" i pacientit (me paralajmërimin për zilen/112). "Provo përsëri" lejohet pa lidhje | tsc, ESLint | Passed (kodi); shfletues: Not Tested |
| R-01 Bosh i rremë | `GabimIKartes` me "Provo përsëri" te: vonesat, detyrat e dërguara, sinjalet IoT, dhomat, ftesat, agjenda, licencat, radha. MjekuHome dhe Orari e heqin gabimin vetëm pas suksesit | tsc | Passed (kodi); shfletues: Not Tested |
| R-04 Draft i dyfishuar | Id-ja e draftit ruhet në formular para konfirmimit | tsc | Passed (kodi); shfletues: Not Tested |
| R-08 Pacienti i mëparshëm | `key={hospitalizimi_id}` te kartela; përgjigjet e vonuara hidhen; koka + "prapa" gjatë ngarkimit | tsc | Passed (kodi); shfletues: Not Tested |
| R-06 Push pas daljes nga kyçja | "Dil" te kyçja biometrike thërret `hiqPushin` + `dilNgaLlogaria` | tsc | Passed (kodi); native: Not Tested |
| R-02 Tekstet e pacientit | Urgjente: "Stafi ende nuk e ka pranuar" (DERGUAR) / "Stafi e pranoi" (pas pranimit); `ekzistonte` → "nuk u krijua e dyta". Shoqërimi: "do të vijë" vetëm pas PRANUAR/NE_PROCES; "u anulua" kur anulohet | Jest i18n (çelësat `m25_*` në 14 gjuhë) | Passed (kodi); shfletues: Not Tested |
| R-18 Shënimi i privatësisë | `m6_privacy_note` i saktë në 14 gjuhë | Jest i18n | Passed |
| R-11 "Ndaj vendin" | Zgjedhja e pacientit të ekipit (`ZgjedhPacientin`) → ftesa për pacientin → kthim te Kreu | tsc | Passed (kodi); shfletues: Not Tested |
| Gjithsej | | Jest 159/159 (27 suite); tsc 0 gabime; ESLint 0 gabime, 30 paralajmërime (1 i ri, i njëjti model `set-state-in-effect`) | Passed |

Gjetje gjatë testimit: çelësat e rinj me prefiks `ux0_` nuk gjendeshin nga `gjejTekstin` (pranon vetëm `m<numër>_`) dhe do të shfaqeshin si emra çelësash. Testi i i18n e kapi; u riemërtuan në `m25_`.

## UX04 (pjesa 1): Kreu i mjekut (17.12.2026, vetëm klient, pa migrim)

| Ndryshimi | Testi | Rezultati |
|---|---|---|
| Pllakat e numrave (Të reja / Në rishikim / Përgjigjur) u hoqën; numri del te skeda, p.sh. "Përgjigjur (1)" | Shfletues, mjek1 | Passed |
| Eskalimet dalin menjëherë poshtë kartës "Kërkon vëmendjen tënde"; veprimet e shpejta, agjenda, ftesat dhe detyrat e dërguara kalojnë poshtë listës | Shfletues, mjek1 | Passed |
| "Hap pacientin" te eskalimi (kur kërkesa lidhet me hospitalizim) hap kartelën; "prapa" kthehet te eskalimi | Shfletues, mjek1 (Dhoma 102) | Passed |
| Pasqyra + Aktiviteti: një skedë e shiritit me ndërrues lart (shiriti: 5 skeda në vend të 6) | Shfletues, mjek1 | Passed |
| "Raporte të pakonfirmuara · Vazhdo": lexon draftet e mjekut për pacientët e ekipit me RPC ekzistuese; hap kartelën te "Raporti & terapia" | tsc. mjek1 nuk ka draft në prove, prandaj karta nuk shfaqet | Kodi: Passed; me draft real: Not Tested |
| UX-S0 R-11 "Ndaj vendin" → "Zgjidh pacientin" (2 pacientë të ekipit) → "Fto pacientin" me pacientin e zgjedhur → "prapa" te Kreu | Shfletues, mjek1 | Passed |
| Gjithsej | Jest 159/159; tsc 0; ESLint 0 gabime, 31 paralajmërime (1 i ri, `set-state-in-effect`, i njëjti model si ekranet e tjera) | Passed |

## UX04 (pjesa 2): Kreu i infermieres (17.12.2026, vetëm klient, pa migrim)

| Ndryshimi | Testi | Rezultati |
|---|---|---|
| Një radhë e vetme në Kreu (kërkesat + detyrat, renditja e serverit `radha_ime`) me filtra: Aktive, kategoritë me numër, Të përfunduara; "Pacientët e mi" ruhet (urgjentja nuk fshihet kurrë). Hiqen 4 pllakat e numrave dhe karta përmbledhëse e radhës | Shfletues, infermier1: Aktive (12), Urgjente (1), Prioritet i lartë (2), Rutinë (9), "Nga pacientët e mi (10)" | Passed |
| "Të përfunduara" ruan të gjithë historinë e kërkesave të mia (si lista e mëparshme) + detyrat e mbyllura (12 orët e fundit nga serveri) | Shfletues, infermier1: 1 kërkesë e përfunduar | Passed |
| Banerat "Ndihmë urgjente" dhe "Përgjigje nga mjeku" mbeten | Shfletues: "Mjeku u përgjigj për 1 kërkesë" | Passed |
| Kartat dytësore (veprimet e shpejta, agjenda, ftesat, dhomat, vonesat, stafi) kalojnë poshtë radhës | Shfletues, infermier1 | Passed |
| Skeda Detyrat: "Nuk u krye" me arsye (serveri kërkon 3–300 shkronja) | Shfletues, infermier1 (me miratim, në prove): "Nuk u krye" del pranë "U krye" pas pranimit; fusha e arsyes hapet; "Me pi hapa mengjes" u ruajt në server si NUK_U_KRYE me arsyen e shkruar (verifikuar me lexim në databazë). "Kontrollo lengët" u mbyll nga përdoruesi si KRYER | Passed |
| Detyra nga radha / skeda Detyrat hap kartelën me detyrën e parë dhe të theksuar ("Detyra që hape") | Shfletues: "Test: kontrollo lengët" → kartela 102, detyra e para me kornizë | Passed |
| Gjithsej | Jest 159/159; tsc 0; ESLint 0 gabime | Passed |

## UX04 (pjesa 3): pamja e përbashkët (17.12.2026, vetëm klient)

| Ndryshimi | Testi | Rezultati |
|---|---|---|
| Kontrasti WCAG AA: `textFaint`, `placeholder`, `accent` (blu, teal i mjekut, qelibar i pastrimit) në temën e çelët; `onAccent` (tekst i errët mbi blu të hapur), `primary` i errët në temën e errët; token-at e rinj `borderInput` (≥ 3:1) dhe `onDanger` (zëvendëson të bardhën e shkruar mbi të kuqe) | Jest `tema/kontrasti.test.ts`: tekst ≥ 4,5:1 mbi 3 sfonde, etiketat/butonat ≥ 4,5:1, kufiri i fushave ≥ 3:1, për 2 tema × 4 role | Passed (25 raste) |
| Shkalla e tekstit `TEKSTI` (12–20, pa presje dhjetore), `HAPESIRA`, `PREKJA_MIN = 44`, `ZONA_E_PREKJES`; madhësitë 10/11/11,5/12,5/13,5/14,5/15,5 → 12/13/14/15/16 në gjithë aplikacionin | Jest (shkalla ≥ 12, numra të plotë); shfletues: madhësia më e vogël 13 px në ekranin e matur | Passed |
| Zonat e prekjes ≥ 44 px: chip-at, skedat, fushat, butoni prapa, butonat e kokës, butoni i temës, filtrat e radhës, 18 lidhje me tekst/ikona (`ZONA_E_PREKJES`, sepse `hitSlop` nuk vlen në web) | Shfletues (matje me `getBoundingClientRect`): Kreu i infermieres 21/21, Pacientët 15/15, Detyrat 15/15, "Fto një koleg" 17/17 | Passed |
| Tema e errët: chip-at e zgjedhur me tekst të errët, kufiri i fushës së shkrimit i dukshëm | Shfletues (emulim `prefers-color-scheme: dark`), infermier1 | Passed |
| Çelësi `Switch` "Ka nevojë për shoqërim" (40×20 në web) | Komponent i React Native; në telefon ka madhësinë e sistemit | Web: Failed (i njohur); native: Not Tested |
| Gjithsej | Jest 184/184; tsc 0; ESLint 0 gabime | Passed |

## Programi SMART, hapat 2–6 (17.12.2026, lokal, pa commit, M25–M29 jo në prove)

| Kontrolli | Rezultati | Si |
|---|---|---|
| T48 (M25): kërkesa urgjente që pret konfirmim mbetet URGJENTE me gjendjen PRET_KONFIRMIM | Passed | Postgres 18 lokal (port 56123), migrimet dy herë |
| T49 (M26): SBAR (fushat e detyrueshme, kufijtë), korrigjimi i matjes (24 orë, një herë, origjinali i paprekur), administrimet e urdhrit; infermierja nuk ndryshon urdhrin (42501) | Passed | i njëjti ekzekutim |
| T50 (M27): rezultatet për shqyrtim, raundi, cikli i konsultimit (qasja para/pas pranimit, dalja pas mbylljes, tranzicionet e ndaluara P0001) | Passed | i njëjti ekzekutim |
| T51 (M28): pa licencë nuk lexohen kërkesat/eskalimet e veta; rinovimi e kthen qasjen; detyra e kolegeve nuk mbyllet (42501); mjeku pa licencë nuk merr eskalim ose caktim (P0001); konsulenti i caktuar mjek mbetet në ekip | Passed | i njëjti ekzekutim |
| T52 (M29): pengesa → "Me pengesë", pengesa jo-pengonjëse nuk e ndal dhomën, zgjidhja vetëm nga kryeinfermierja/admini, pacienti pa qasje; pyetja e pacientit, përgjigjja vetëm nga infermierja dhe vetëm për kërkesat e pacientit; pasqyra e turnit vetëm për kryeinfermieren (infermierja dhe admini 42501) | Passed | i njëjti ekzekutim |
| Regresioni T01–T47 | Passed ("TE GJITHA TESTET KALUAN") | i njëjti ekzekutim |
| Jest | Passed (191/191, 29 suite; të reja: `smart/api.test.ts` M25, `smart/apiMjeku.test.ts`) | `npx jest` |
| TypeScript | Passed (0 gabime) | `npx tsc --noEmit` |
| ESLint (smart, dhomat, pacienti, kujdesi, kartela, dokumentimi) | 0 gabime, 32 paralajmërime (modeli `set-state-in-effect`) | `npx eslint` |
| Dy testet që u përditësuan: `dhomat/api.test.ts` pret statusin e ri `ME_PENGESE: 0`; T52 pohon se pacienti nuk sheh rreshta te `service_requests` (RLS filtron, nuk refuzon) | Ndryshim i qëllimshëm, jo fshehje gabimi | — |
| Shfletues / telefon: SBAR, korrigjimi, administrimet, Raundi, Konsultimet, karta e rezultateve, pengesat, pyetja e pacientit, pasqyra e turnit | **Not Tested**: M25–M29 nuk janë në prove; kërkojnë miratim për aplikim | — |
| Android / iOS fizik | Not Tested | pa publikim |

## M25–M29 në prove (17.12.2026, "Po, aplikoji")

| Kontrolli | Rezultati | Si |
|---|---|---|
| Aplikimi M25 → M29, një nga një, pa gabim; 5 rreshta në historinë e migrimeve | Passed | `supabase db query --linked -f`, projekti i lidhur i verifikuar si prove |
| 20 funksionet ekzistojnë; asnjë për `anon`; `_m28_mjek_i_vlefshem` as për `authenticated`; 4 tabelat e reja me RLS dhe pa `SELECT` direkt | Passed | katalogu i Postgres |
| mjek1: `rezultatet_per_shqyrtim` 1, `raundi_im` 2, `konsultimet_e_mia` 0 | Passed | impersonim, vetëm lexim |
| infermier1: `radha_ime` 12 elemente, të gjitha me `gjendja`, 1 urgjente | Passed | impersonim |
| kryeinfermier1: `pasqyra_e_turnit` kthen numrat | Passed | impersonim |
| infermier1 dhe admin1 → `pasqyra_e_turnit`, pastrues1 → `raundi_im`, infermier1 → tabela `konsultimet`: 42501 | Passed | impersonim |
| Shfletues, mjek1: karta "Rezultate për shqyrtim (1)", veprimet e shpejta Raundi / Konsultimet, ekrani Raundi me të dhëna reale, "Hap pacientin" | Passed | localhost:8082 |
| "Prapa" nga kartela e hapur nga Raundi/Konsultimet kthente te Kreu | Failed → u rregullua (`ngaEkrani`) → Passed | shfletues |
| Formulari "Kërko konsultim": lista bosh e mjekëve (prove ka 1 mjek) tani shpjegohet; dërgimi pa pacient → "Zgjidh pacientin." pa thirrje serveri | Passed | shfletues |
| Veprimet që shkruajnë në prove (Shqyrtuar, Shëno vizitën, SBAR, korrigjimi, pengesat, pyetja/përgjigjja, konsultimi me 2 mjekë) | Not Tested: nuk u shkrua asgjë në prove pa miratim; konsultimi kërkon një mjek të dytë | — |
| Ekranet e infermieres, kryeinfermieres, pastruesit dhe pacientit në shfletues | Not Tested: kërkojnë kyçje nga përdoruesi | — |

## Veprimet e infermieres në prove (17.12.2026, "Po, provoji", infermier1, të dhëna sintetike)

| Kontrolli | Rezultati | Si |
|---|---|---|
| Përgjigjja për pacientin te kërkesa e pacientit (Dhoma 103, higjienë): "Përgjigjja u ruajt.", teksti dhe ora shfaqen pas rileximit nga serveri | Passed | shfletues |
| Kërkesë e re sintetike (Koordinim mjekësor, 102 B) → Prano → Fillo → "Eskalo te mjeku" me SBAR | Passed | shfletues |
| SBAR pa "S" → "Shkruaj situatën (të paktën 5 shkronja)." pa thirrje serveri | Passed | shfletues |
| SBAR i plotë → statusi "Te mjeku"; S/B/A/R shfaqen veç e veç pas rileximit; historiku Krijuar → Pranuar → Në proces → Te mjeku | Passed | shfletues |
| "Shto matjen e fundit" mungon te kërkesa e stafit pa pacient të shtruar | Passed (sjellje e pritur) | shfletues |
| Lidhja "Korrigjo" shfaqej edhe te matja më e vjetër se 24 orë (që serveri e refuzon) | Failed → u rregullua (`mundTeKorrigjohet`, 3 teste Jest) | shfletues + Jest |
| Korrigjimi i një matjeje brenda 24 orëve | Not Tested: testi u ndërpre nga klikimet e njëkohshme në panel | — |
| Verifikimi direkt në databazë i SBAR-it dhe i përgjigjes | Not Tested: token-i i Supabase CLI skadoi gjatë testit (`supabase login` kërkon përdoruesin) | — |

### Vazhdimi (17.12.2026, "Po, vazhdo")

| Kontrolli | Rezultati | Si |
|---|---|---|
| "Korrigjo" nuk shfaqet te matja e 16.12 (> 24 orë) pas rregullimit | Passed | shfletues |
| Matje e re sintetike (TA 118/76, P 72) → "U ruajt."; "Korrigjo" shfaqet vetëm te kjo | Passed | shfletues |
| Formulari i korrigjimit mbush të gjitha vlerat e origjinalit (118, 76, 72, shënimi) | Passed | vlerat e fushave në faqe |
| Ruajtja pa arsye → "Shkruaj arsyen e korrigjimit (5 deri 300 shkronja)." | Passed | shfletues |
| Korrigjimi P 72 → 74 me arsye: origjinali mbetet "U korrigjua", korrigjimi shfaq arsyen; asnjë "Korrigjo" më | Passed | shfletues |
| Databaza: korrigjimi lidhet me origjinalin (72 → 74), ruan `matur_me` të origjinalit, burimi `MANUAL`, arsyeja e ruajtur | Passed | `supabase db query --linked` |
| Databaza: SBAR (S dhe R në kolonat e veta, arsyeja e përbërë "S: …"), statusi `ESCALATED` | Passed | idem |
| Databaza: përgjigjja për pacientin e ruajtur; kërkesa mbetet `PENDING` (përgjigjja nuk e ndryshon statusin) | Passed | idem |

## Skeda "Harta": skema DEMO e spitalit dhe orientimi (17.12.2026)

Skeda "Ndihmë" e infermieres dhe e kryeinfermieres u zëvendësua me "Harta" (`OrientimiDemo`), me kërkesë të ekipit. Ndihma për përdorimin e aplikacionit dhe versioni i ndërmjetëm "Ndihma smart" u hoqën. Skema dhe rruga vijnë nga të dhënat ekzistuese: `katet_me_planimetri`, `planimetria_e_katit`, `dhomat_me_status` dhe hierarkia `lokacionet` me udhëzimet e shkruara nga stafi. Asnjë migrim. Pa gjurmim: aplikacioni nuk tregon "ju jeni këtu".

| Kontrolli | Rezultati | Si |
|---|---|---|
| `vendiNeSkeme`: ana e korridorit dhe radha nga pozicionet; dhoma pa pozicion → asgjë e sajuar; `katiIDhomes` përmes repartit | Passed (3 teste) | Jest |
| Skeda "Harta" shfaq katet, etiketën "Skemë DEMO" dhe legjendën e statuseve me tekst | Passed | shfletues, infermier1, prove |
| Kërkimi "102" kalon vetë te Kati 1, thekson dhomën dhe tregon statusin "Për pastrim" | Passed | shfletues |
| Rruga Ndërtesa → Kati → Reparti → Dhoma me udhëzimet e stafit, vendi në skemë (DEMO), "Rrugë pa shkallë" | Passed | shfletues |
| Prekja e dhomës 106 në skemë ndërron rrugën te Dhoma 106 | Passed | shfletues |
| Kodi "999" → "Nuk u gjet asnjë dhomë me këtë kod.", pa rrugë | Passed | shfletues |
| tsc; Jest 31 suite, 197 teste | Passed | — |
| Paralajmërim zhvillimi në web "Unknown event handler property" nga prekja te `react-native-svg` (ekzistonte edhe më parë te skema) | Not Tested në telefon | — |
| Tekstet në 12 gjuhët e tjera | Not Tested: shfaqen në anglisht | — |

## M30: harta dixhitale dhe navigimi (17.12.2026, vetëm lokal)

Autorizim: "Po, nisi lokalisht". M30 **nuk** është aplikuar në prove; prandaj veçoritë e reja nuk mund të provohen deri në fund në shfletues.

| Kontrolli | Rezultati | Si |
|---|---|---|
| Migrimet M1–M30 dy herë rresht + seed-et (përfshirë grafin DEMO) | Passed | Postgres 18 lokal |
| T53: vetëm admini ndërton; një draft; nyja e palidhur → VALIDIMI_DESHTOI dhe publikimi refuzohet; ndryshimi e kthen në DRAFT; v1 publikohet dhe nuk ndryshon; drafti v2 kopjon 7 nyje/6 lidhje; v2 → v1 arkivohet; rikthimi; auditimi; stafi sheh vetëm versionin e publikuar; A01 → A03 = 36 m; pa pikënisje → KERKOHET_PIKENISJA | Passed | Postgres lokal |
| T54: tre kate; më e shkurtra me shkallë 29 m; pa shkallë me ashensor 33 m; preferencat; shkallët kurrë pa shkallë; mbyllja vetëm nga kryeinfermierja/admini me arsye dhe ≤ 30 ditë; ashensori i mbyllur → pa rrugë pa shkallë, preferenca e ashensorit 41 m; heqja e mbylljes; spitale të ndryshme | Passed | Postgres lokal |
| T55: dy ndërtesa; mjeku përmes laboratorit 63 m; infermierja e shmang 73 m dhe nuk merr rrugë drejt tij (42501) dhe nuk e sheh në hartë; pikënisja me QR; pacienti: pa hartë, pa rrugë pa ftesë, pa pikënisje me dorë; me ftesë 79 m nga dhoma e vet, pa zonat e stafit dhe pa koordinata; `rruga_e_fteses`; pacient tjetër refuzohet; shoqërimi → SHOQERIM | Passed | Postgres lokal |
| T56: grafi DEMO i publikuar nga seed-i; 101 → 201 pa shkallë me ashensor, i shënuar DEMO; zyrat me shkallë: pa rrugë pa shkallë, me rrugë të zakonshme | Passed | Postgres lokal |
| Regresioni T01–T52 (T13 përditësuar: dy tabelat e reja Realtime) | Passed ("TE GJITHA TESTET KALUAN") | Postgres lokal |
| Ndihmësit e hartës (6 teste) | Passed | Jest |
| tsc; Jest 32 suite, 203 teste; ESLint 0 gabime | Passed | — |
| Skeda "Harta": karta "Rruga në hartë", pikënisja me dorë "201" → "zgjedhur me dorë, jo pozicion i verifikuar" | Passed | shfletues, infermier1, prove |
| "Gjej rrugën" në prove pa M30 → "Ky funksion ende nuk është aktivizuar në server.", pa rrugë dhe pa sukses | Passed | shfletues |
| "Jo live" pa lidhje | Not Tested | — |
| Ndërtuesi i administratorit; "Hap në hartë"; "Shiko rrugën" e pacientit | Not Tested në shfletues | — |

### Pas aplikimit në prove (18.12.2026, "Po, aplikoje")

| Kontrolli | Rezultati | Si |
|---|---|---|
| M30 + seed-i në prove: versioni 1 PUBLIKUAR pa gabime; 46 nyje, 47 lidhje (të gjitha DEMO); 22 dhoma në fotografinë e versionit; paralajmërimet Zyra 201/202 pa rrugë pa shkallë dhe 47 distanca DEMO; RLS në të gjitha tabelat; `harta_versionet` dhe `harta_mbylljet` në Realtime; `anon` pa `EXECUTE` | Passed | `supabase db query --linked` |
| 201 → 102, më e shkurtra: Kati 2 11 m → ashensori → Kati 1 17 m, ≈ 36 m, v1, etiketa DEMO; pikënisja "zgjedhur me dorë, jo pozicion i verifikuar" | Passed | shfletues, infermier1 |
| Vija në Katin 2 (dera e 201 → ashensori) dhe në Katin 1 (ashensori → dera e 102, dhoma e theksuar) | Passed | shfletues (pamje ekrani) |
| "Me shkallë": "Merr shkallët: Kati 2 → Kati 1", ≈ 40 m | Passed | shfletues |
| Z-201 "Pa shkallë" → "Nuk u gjet rrugë me këtë mënyrë…", pa rrugë; "Më e shkurtra" → ≈ 30 m | Passed | shfletues |
| Mbyllje testuese e ashensorit (admini, arsyeja "Test sintetik M30", 1 orë): rruga e hapur merr live "Harta ose mbylljet ndryshuan…"; rruga e re 201 → 102 kalon në shkallë (40 m) | Passed | shfletues + `vendos_mbylljen` |
| Heqja e mbylljes (`hiq_mbylljen`, 0 mbyllje aktive): njoftimi live; "Llogarit përsëri" kthen ashensorin dhe e heq njoftimin | Passed | idem |
| Telefon fizik, matje performance, spital real | Not Tested | — |

## M31: GPS vetëm jashtë, deri te hyrja (18.12.2026, vetëm lokal)

| Kontrolli | Rezultati | Si |
|---|---|---|
| Migrimet dy herë + seed-et + T01–T57 (T57: matja vetëm te HYRJE dhe në draft, pasaktësia ≤ 50 m, auditimi, 42501 për jo-adminin, drafti nuk shihet, publikimi e bën të dukshme, pacienti nuk sheh hyrjen e stafit, `anon` 42501, drafti i ri trashëgon, kufizimi i tabelës, asnjë kolonë koordinatash jashtë `harta_nyjet`) | Passed | Postgres lokal |
| `tsc --noEmit` | Passed (0 gabime) | mobile |
| ESLint | Passed (0 gabime; paralajmërime `set-state-in-effect` si në pjesën tjetër të kodit) | mobile |
| Jest: 33 suite / 209 teste (përfshirë `gps.test.ts`: distanca, drejtimi, busulla, drejtimi relativ, hyrja më e afërt, pranë, larg, sinjal i dobët, pa hyrje, lidhja e hartave pa origjinë) | Passed | Jest |
| Karta "Deri te hyrja e spitalit" te Harta (infermier1, prove pa M31): "Nis GPS-in" → "Ky funksion ende nuk është aktivizuar në server", pa sukses të rremë | Passed | shfletues |
| Leja e vendndodhjes e refuzuar nga shfletuesi → teksti "Leja … nuk u dha" dhe "Provo përsëri" | Passed | shfletues |
| Pamja aktive me **të dhëna sintetike të futura në faqe** (përgjigjja e serverit dhe GPS-i i shfletuesit u zëvendësuan me JavaScript vetëm për testim): hyrja më e afërt ≈ 330 m "Drejt lindjes", shigjeta djathtas, saktësia ±8 m; pranë hyrjes A → "Je pranë hyrjes…"; ±65 m → "Sinjali GPS është i dobët"; "Ndalo GPS-in" e kthen butonin "Nis GPS-in" | Passed (me të dhëna sintetike) | shfletues |
| Gjatë 3 lëvizjeve të pozicionit: 0 kërkesa rrjeti (fetch dhe XHR) | Passed | shfletues |
| Ndërtuesi "Mat këtu (te hyrja)", busulla e telefonit, leja në Android/iOS, GPS real jashtë spitalit | Not Tested | kërkon telefon dhe hyrje reale |

### M31 pas aplikimit në prove (18.12.2026, "Po, aplikoje")

| Kontrolli | Rezultati | Si |
|---|---|---|
| Para: migrimi i fundit M30, pa kolona GPS. Pas: 4 kolona `gps_*`, kufizimi `hn_gps`, trigger-i `m31_trashego_gps`; `anon` pa `EXECUTE` te `hyrjet_e_spitalit`; trigger-i i pathirrshëm nga klientët; 0 hyrje me koordinata | Passed | `supabase db query --linked` |
| `hyrjet_e_spitalit()` si infermiere dhe si pacient (në transaksion të kthyer mbrapsht): pa gabim, 0 hyrje | Passed | idem |
| Karta në shfletues kundër prove me M31 (infermier1): "Nis GPS-in" → "Koordinatat e hyrjeve mungojnë: administratori duhet t'i masë te hyrja reale."; GPS-i nuk niset dhe nuk shfaqet asnjë drejtim i sajuar; një prekje = 1 thirrje `hyrjet_e_spitalit` dhe 1 njoftim | Passed | shfletues |

## Faza 8: harta te mjeku (18.12.2026, aplikacioni lokal kundër prove)

| Kontrolli | Rezultati | Si |
|---|---|---|
| `tsc --noEmit`, ESLint (0 gabime), Jest 33/209 | Passed | mobile |
| Mjeku (Dr. Arben Dervishi): skeda "Harta" me skemën, "Gjej dhomën" dhe kartën GPS | Passed | shfletues |
| Rruga si mjek 201 → 102: ashensori, ≈ 36 m, v1, DEMO, "zgjedhur me dorë" | Passed | shfletues |
| Eskalimi "Dhoma 102" → "Hap në hartë" → Dhoma 102 e theksuar me rrugën; "Prapa" kthehet te eskalimi | Passed | shfletues |
| Kartela PAC-002 (Dhoma 103) → "Hap në hartë" → "Rruga deri te Dhoma 103"; "Prapa" kthehet te kartela | Passed | shfletues |
| Lista "Pacientët": "Hap kartelën" dhe "Hap në hartë" krah për krah; Dhoma 102 → "Rruga deri te Dhoma 102"; "Prapa" kthehet te lista (tsc, ESLint 0 gabime, Jest 209/209) | Passed | shfletues |
| Telefon fizik | Not Tested | — |

## Heqja e Pasqyrës së mjekut (18.12.2026, kërkesë e ekipit)

Skeda "Pasqyra" e mjekut u hoq me gjithë përmbajtjen: statistikat e eskalimeve, grafikët (`smart/Diagramet.tsx`, `smart/grafiket.ts` dhe testi i tyre), "Si funksionon" dhe nën-skeda "Aktiviteti". Eskalimet mbeten te Kreu i mjekut ("Të reja / Në rishikim / Përgjigjur"). Rreshtat më lart për Pasqyrën vlejnë vetëm për historikun. Asnjë ndryshim në databazë.

| Kontrolli | Rezultati | Si |
|---|---|---|
| `tsc --noEmit`, ESLint (0 gabime), Jest 32 suite / 205 teste (4 më pak: testi i grafikëve u hoq bashkë me grafikët) | Passed | mobile |

## M32: urgjenca me vend të konfirmuar (18.12.2026, vetëm lokal)

| Kontrolli | Rezultati | Si |
|---|---|---|
| Migrimet dy herë + seed-et + T01–T58 (T58: pa QR → dhoma e caktuar pa kohë; QR i panjohur dhe pa kërkesë të hapur → P0001; konfirmimi me QR → vendi dhe koha, rresht në historik; UPDATE direkt nga pacienti → 42501; infermierja → 42501; QR brenda 15 min hyn në kërkesën e re; QR më i vjetër → dhoma e caktuar; kufizimi `sr_vendi` → 23514) | Passed | Postgres lokal |
| `tsc --noEmit`, ESLint (0 gabime), Jest 32 suite / 205 teste | Passed | mobile |
| Shfletues kundër prove pa M32: eskalimi i mjekut pa "Vendi", "Hap në hartë" si më parë | Passed | shfletues, mjek |
| Rreshti "Vendi" te stafi dhe konfirmimi me QR te pacienti kundër serverit | Not Tested: kërkon M32 në prove | — |

### M32 në prove (18.12.2026, "Po, aplikoje")

| Kontrolli | Rezultati | Si |
|---|---|---|
| Migrimi aplikuar pa gabim dhe regjistruar (`20270110000000`) | Passed | CLI, prove |
| Kolonat `vendi_burimi`, `vendi_konfirmuar_me`, `vendi_lokacioni_id`; kufizimi `sr_vendi` | Passed | katalogu i databazës |
| `anon` pa EXECUTE te `konfirmo_vendin_e_urgjences` dhe `pacienti_kerkon_ndihme_urgjente`; `authenticated` me EXECUTE; `_m32_qr_i_fundit` jo i thirrshëm nga klienti | Passed | `has_function_privilege` |
| Kërkesat urgjente të vjetra mbeten pa vend (`vendi_burimi` null): aplikacioni s'shfaq "Vendi", vetëm "Hap në hartë" si më parë | Passed | databazë + shfletues (mjek) |
| Rrjedha e pacientit në server (pacienti sintetik i Dhomës 102, një bllok që përfundon me gabim, pra kthehet mbrapsht): pa kërkesë → P0001; "Kërko ndihmë tani" → `DHOMA_E_CAKTUAR`; kod i panjohur → P0001; QR i Dhomës 104 → vendi 104 me kohë, 1 rresht në historik; UPDATE direkt → 42501. Pas testit: 0 kërkesa të mbetura | Passed | CLI, prove (rollback) |
| Rreshti "Vendi" në ekran te stafi dhe forma e kodit QR te pacienti | Not Tested: kërkon lidhjen e pacientit me kod nga infermierja | — |

## M33: recepsioni dhe ndërfaqja e re (20.12.2026)

Shfletuesi u lidh me databazën lokale (Postgres `hf_ui`, llogari dhe pacientë sintetikë) përmes një serveri prove që imiton Auth dhe REST; nuk është Supabase i vërtetë. Kontrollet në prove janë veç, në fund të tabelës.

| Kontrolli | Rezultati | Si |
|---|---|---|
| Migrimet dy herë + seed-et + T01–T59 | Passed | Postgres lokal |
| `tsc --noEmit`, ESLint (0 gabime), Jest 33 suite / 213 teste | Passed | mobile |
| Faqja hyrëse me butona rolesh; hyrja me Enter (recepsionist, mjek, administrator, infermiere) | Passed | shfletues 1280×800 |
| Recepsioni: regjistrimi (telefoni bosh refuzohet), pa termin → numri i radhës → te mjeku → përfundimi → pagesa kesh me kusur | Passed | shfletues |
| Termini nga ora e lirë, zhvendosja 19:00 → 21:00 | Passed | shfletues |
| Anulimi i pagesës me arsye: totali zbret, vizita kthehet te "Pa paguar" | Passed | shfletues |
| Mjeku: "Pacientët e klinikës", Thirr, Përfundo vizitën | Passed | shfletues |
| Administratori: ndryshimi i çmimit (heq DEMO), kalimi në institucion publik; pastaj recepsioni pa arkë dhe pa "Për pagesë" | Passed | shfletues |
| Telefon 375×812 dhe tema e errët (recepsioni) | Passed | shfletues |
| Kontrasti i skedës aktive në temën e errët: 1.8–2.6 → 5.0–6.6 (të gjitha rolet) | Passed | llogaritje nga ngjyrat |
| Dëftesa: "Printo" thirret një herë; teksti ka numrin, pacientin, shërbimin, shumën dhe "nuk është kupon fiskal" | Passed | shfletues, databaza lokale; dritarja u zëvendësua nga prova |
| Dëftesa në printer real ose PDF | Not Tested | dritarja e sistemit nuk u hap |
| Rifreskimi live (Realtime) në serverin lokal | Not Tested | serveri lokal nuk ka Realtime; shih prove më poshtë |
| Pacienti: hyrja me kod, kërkesa e pastrimit, "Kërko ndihmë tani" dhe vendi i konfirmuar me QR (M32), Kërkesat, Njoftimet, Profili | Passed | shfletues, databaza lokale |
| Pastruesi: kërkesa e pacientit → Merre → Fillo → U krye; kërkesa e pacientit mbyllet; Dhomat, Pasqyra, Profili | Passed | shfletues, databaza lokale |
| Etiketat e butonave për lexuesit e ekranit (kyçja, pastruesi), "Mbeturina" e plotë, etiketa e statusit në rresht | Passed | shfletues 651×949; tsc, ESLint, Jest 213 |
| Prove (databaza): migrimi, 5 shërbime DEMO, RLS, pa qasje për `anon`, pa qasje direkte te emrat dhe pagesat | Passed | lexim nga databaza |
| Prove (databaza): regjistrimi → radha → mjeku → pagesa → anulimi; mbipagesa, infermierja dhe pacienti refuzohen | Passed | transaksion i kthyer mbrapsht, 0 rreshta të mbetur; numri i parë i pagesës u konsumua |
| Prove nga ekrani si recepsionist: regjistrimi → radha #1 → te mjeku → përfundimi → pagesa kesh 20 € me kusur 30 € → Arka; i njëjti rezultat në databazë | Passed | shfletues 651×949, pacient sintetik |
| Rifreskimi live në prove: veprimi në një skedë e ndryshon tjetrën vetë, pa klikim dhe pa ndërrim dukshmërie | Passed | dy skeda me të njëjtën llogari recepsionisti |
| Prove nga ekrani i mjekut: "Thirr" / "Përfundo vizitën" | Not Tested | kërkon kyçje si mjek |
| Telefon fizik | Not Tested | kërkon pajisje |

## M34: drejtimi, "Kërko mjekun", grafikët dhe historiku (20.12.2026)

Shfletues në 375×812 dhe 651×949, databaza lokale `hf_ui`, serveri prove, të dhëna sintetike.

| Kontrolli | Rezultati | Si |
|---|---|---|
| Migrimet dy herë + seed-et + T01–T62 | Passed | Postgres lokal |
| `tsc --noEmit`, ESLint (0 gabime, 47 paralajmërime), Jest 34 suite / 223 teste | Passed | mobile |
| Infermierja cakton fushën "Gastroenterologji" | Passed | shfletues |
| Pacienti: mjekët e fushës të parët, pastaj të tjerët; emri, reparti, disponueshmëria; kërkimi "kardio" | Passed | shfletues |
| Pacienti: kërkesë te një mjek dhe te fusha; pa arsye refuzohet | Passed | shfletues |
| Kërkesa "Ujë" shkon te infermierja e caktuar; kolegia e sheh vetëm te "Për kolegët" | Passed | shfletues |
| Mjeku i fushës: "Merre" → "U krye"; mjeku i zgjedhur: "Nuk mundem" me arsye | Passed | shfletues + databaza |
| Përgjigjja e mjekut del te pacienti | Passed | ekrani i pacientit; përgjigjja u dërgua me RPC lokal |
| Administratori ndryshon specialitetin e mjekut | Passed | shfletues |
| Recepsioni: grafiku sipas orës me detajin e kolonës, grafiku sipas mjekut | Passed | shfletues |
| Recepsioni: historiku sipas mjekut me datë dhe pagesë | Passed | shfletues |
| Grafikët: tema e errët, dita tjetër (bosh) dhe kthimi te dita e sotme | Passed | shfletues 375×812 |
| Drejtimi te infermieret e fushës, 15 minutat, jashtë shërbimit | Passed (vetëm databaza) | T60 |
| "Ktheja fushës", pamja e kryeinfermieres, pagesa e anuluar në historik | Not Tested në ekran | — |
| Realtime dhe push për M34 | Not Tested | serveri lokal nuk i ka |
| Prove (databaza): migrimi, RLS, pa qasje për `anon`, pa shkrim direkt, Realtime i regjistruar, rreshtat ekzistues të paprekur | Passed | lexim nga databaza |
| Prove (databaza): specialiteti, drejtimi te infermierja, lista e mjekëve, Merre / U krye / Nuk mundem, përgjigjja te pacienti, historiku me pagesa; infermierja dhe pacienti refuzohen | Passed | transaksion i kthyer mbrapsht, 0 rreshta të mbetur |
| Prove nga ekrani, recepsioni: grafikët (1 pacient) dhe historiku me pagesën 20,00 € | Passed | shfletues 651×949, vetëm lexim |
| Prove nga ekrani, infermierja: fusha "Kirurgji" e caktuar me dorë; kodi për telefonin | Passed | infermier1 |
| Prove nga ekrani, pacienti: "Kërko mjekun" → kërkesa te Dr. Arben Dervishi; "Higjienë" → "Shkoi te Arta H.", te infermierja "Për ty" | Passed | pacient anonim, të dhëna sintetike |
| Gabim i gjetur: pacienti shihte "I zënë" nga një status i mjekut 3 ditë i vjetër | U ndreq ("I lirë" / "I zënë" vlejnë 12 orë; T61); aplikuar në prove; pacienti nuk e sheh më "I zënë" | T01–T62 Passed |
| Kufizim: pacienti me telefon të ri merr "kërkesa është dërguar tashmë" për një kërkesë të telefonit të vjetër, por nuk e sheh në listë | E hapur | prove |
| Prove nga ekrani i mjekut: kërkesa "Për ty" → Merre ("E ke marrë") → U krye me përgjigje | Passed | mjek1, shfletues |
| Prove: përgjigjja e mjekut te pacienti (statusi PERFUNDUAR, përgjigjja, mjeku, specialiteti) | Passed (databaza) | lexim si pacienti; ekrani i pacientit u humb kur hyri mjeku në të njëjtin shfletues |
| Telefon fizik, push, rifreskimi live i kërkesave për mjekun | Not Tested | kërkon pajisje |

## M35: barnatorja e spitalit (20.12.2026)

Shfletues në 651×949 dhe 1280×800, databaza lokale `hf_ui` me serverin lokal të autentikimit, të dhëna sintetike. Rreshtat e fundit janë nga prove; asgjë në projektin e ekipit.

| Kontrolli | Rezultati | Si |
|---|---|---|
| Migrimet dy herë + seed-et + T01–T63 | Passed | Postgres lokal |
| `tsc --noEmit`, ESLint (0 gabime), Jest 35 suite / 228 teste | Passed | mobile |
| Seed-i dy herë: `farmacist1` = PHARMACIST, Oda e Farmacistëve, licencë DEMO | Passed | databaza lokale |
| Hyrja: butoni "Barnatore", ekrani i gjelbër "Hyr si barnatore" | Passed | shfletues |
| Radha: 2 urdhra të rinj (preparati, doza, rruga, dhoma, shtrati, kodi, mjeku) | Passed | shfletues |
| Merre → Në përgatitje → Gati me 6 copë Paracetamol nga stoku → Dërgo në repart | Passed | shfletues |
| Stoku ulet 400 → 394 dhe lëvizja "Dërguar në repart · −6" del te barna | Passed | shfletues |
| "Nuk ka": butoni joaktiv pa arsye; me arsye kalon te "Mbyllur sot" | Passed | shfletues |
| Stoku: "Shto sasi" 30 me arsye (8 → 38), etiketa "Nën minimum" largohet | Passed | shfletues |
| Infermierja te kartela: "Barnatorja: Dërguar" → "E mora" → "Marrë" | Passed | shfletues |
| Infermierja: "Nuk ka" me arsyen e barnatores → "Kërko nga barnatorja" → kërkesë e re te barnatorja | Passed | shfletues |
| Administratori: licenca te "Oda e Farmacistëve", numri i barnatoreve dhe gjendja e barnatores te pasqyra | Passed | shfletues |
| Ekrani i gjerë me shiritin anësor dhe tema e errët | Passed | shfletues 1280×800 |
| Licencë e skaduar, pacienti dhe `anon` refuzohen; ndërprerja e urdhrit dhe shkarkimi anulojnë; tekstet push pa të dhëna | Passed (vetëm databaza) | T63 |
| Ndryshimi i një barne nga ekrani (heqja e DEMO), pamja e mjekut te kartela | Not Tested në ekran | T63 e mbulon në databazë |
| Realtime, push, telefon fizik | Not Tested | serveri lokal nuk i ka |
| Prove (21.12.2026): migrimi, seed-i (6 barna DEMO), RLS aktiv, `anon` pa lexim, klienti pa shkrim, Realtime i regjistruar | Passed | lexim nga databaza |
| Prove: barnatorja sheh kodin, dhomën, preparatin dhe mjekun; Merre → Gati (2 copë) → Dërgo, stoku 120 → 118 dhe lëvizja −2; "Nuk ka" pa arsye refuzohet, me arsye kalon; infermierja "E mora" dhe "Kërko përsëri" | Passed | transaksion i kthyer mbrapsht me përdorues të përkohshëm, 0 rreshta të mbetur |
| Prove: kartela, radha e barnatores për mjekun dhe infermieren, stoku për pacientin, licenca e skaduar | Passed (refuzohen me 42501) | idem |
| Prove: pas "Kërko përsëri" brenda të njëjtit transaksion, lista e infermieres tregoi ende "Nuk ka" (dy rreshta me të njëjtën orë); kërkesa e re ekziston | Kufizim i provës, jo i përdorimit | në shfletues lokal u shfaq "E kërkuar" |
| Prove nga ekrani, push, telefon fizik; projekti i ekipit | Not Tested | `farmacist1@test.hf` nuk ekziston ende në prove |
