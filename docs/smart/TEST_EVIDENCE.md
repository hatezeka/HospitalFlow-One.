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
