# UI/UX Risk Register, Roadmap i prioritizuar dhe Plani i regresionit vizual

Data: 17.12.2026. Ky dokument lidhet me `../IMPLEMENTATION_ROADMAP.md` (fazat SMART dhe portat G0–G6) dhe me paketat W00–W07 të auditimit të mëparshëm.

## 1. Regjistri i rreziqeve UI/UX

Rëndësia: **K** = kritike (siguri ose klinike), **L** = e lartë, **M** = e mesme.

| ID | Rreziku | Rëndësia | Evidenca | Masa | Paketa |
|---|---|---|---|---|---|
| R-01 | Gjendje "bosh" e rreme kur leximi dështon ("pa vonesa", "asnjë e dërguar") | K | Eskalimi.tsx:35 ✔, DetyratEDerguara.tsx:37 | Çdo gabim leximi shfaq `Gabim` me retry; kartat e Kreut nuk fshihen në gabim | UX-S0 |
| R-02 | Teksti "Prit infermieren" para pranimit | K | PacientiApp.tsx:577 ✔ | Teksti sipas statusit të konfirmuar | UX-S0 |
| R-03 | Veprime që shkruajnë në server pa kontroll lidhjeje | L | ui.tsx:340 ✔ | `kerkonLidhje` aktiv për çdo veprim që shkruan; vetëm navigimi përjashtohet | UX-S0 |
| R-04 | Draft raporti i dyfishuar | L | DokumentimiMjekesor.tsx:133 ✔ | Ruhet `forma.id` pas ruajtjes; ripërpjekja vetëm konfirmon | UX-S0 |
| R-05 | Pacienti anonim nxirret pas 60 minutash dhe humb shtratin | L | sesioni.tsx:10 ✔ | Vendim (porta U-8) | UX07 |
| R-06 | "Dil" nga kyçja biometrike lë push-in aktiv në telefon | L | kycja.tsx:111 ✔ | Përdoret `dilNgaLlogaria` (heq push-in) | UX-S0 |
| R-07 | Rregullat e statuseve të kopjuara në klient mund të ndryshojnë nga serveri | L | anulimi.ts:12, kujdesi/api.ts:290 | `veprimet` nga serveri (porta U-3) | UX06/UX11 |
| R-08 | Të dhënat e pacientit të mëparshëm mbeten në ekran (latent) | L | KujdesiApp.tsx:188 | `key={hospitalizimi_id}` + hedhja e përgjigjeve të vjetra | UX-S0 |
| R-09 | Numrat e Kreut nga 200 rreshta | M | kujdesi/api.ts:146 ✔ | Numrat nga RPC (`radha_ime`, `mjeku_kreu`) | UX05/UX06 |
| R-10 | 42501 dhe gabime të tjera shfaqen si tekst i papërpunuar; mesazh i gabuar "M6" | M | kujdesi/api.ts:114 | Hartëzim i përbashkët i gabimeve | UX-S0 |
| R-11 | Butoni "Ndaj vendin" në Kreu hap ftesë për koleg | M | KujdesiApp.tsx:356 | Zgjedhja e pacientit | UX-S0 |
| R-12 | Butoni "prapa" i Android-it dhe kthimi pa histori | M | `BackHandler` mungon ✔ | Pirgu i navigimit | UX03 |
| R-13 | Kontrast i dobët në temën e errët | M | tema.tsx:76 | Korrigjim i tokenave + validim | UX04 |
| R-14 | Elemente pa role/label; prekje < 44 px | M | 31/135 pa role | Primitivë të aksesueshëm | UX04 |
| R-15 | Dorëzimi pa kufi reparti dhe pa transferim kërkesash | M | m11:820-887 | Vendim (porta U-6) | UX06 |
| R-16 | Lidhja e thellë humbet kur përdoruesi nuk është i kyçur | M | push.ts:168 | Ruhet dhe hapet pas hyrjes | UX03 |
| R-17 | `pershkrimi` i lirë i pastrimit mund të përmbajë të dhëna klinike | M | index.tsx:258 | Arsye të fiksuara + udhëzim | UX08 |
| R-18 | Shënimi i privatësisë "nuk ruhen të dhëna shëndetësore" është i pasaktë | M | tekstiM5.ts:39 | Tekst i saktë sipas rolit | UX-S0 |
| R-19 | Funksionet native shpallen gati pa test në pajisje | L | — | Development build + pajisje fizike | UX10 |

## 2. Portat e reja të vendimit (UX)

Plotësojnë G0–G6 te `../IMPLEMENTATION_ROADMAP.md`.

| Porta | Vendimi që duhet | Varet |
|---|---|---|
| **U-B** | **Branch-i.** Specifikimi thotë "branch-i ekzistues i Erzës", por rregulli i projektit ndalon prekjen e `feature/hospitalflow-one-rbac-laptop`. Propozim: puna vazhdon te `feature/hospitalflow-one-smart-clinical-mobile`. | Të gjitha |
| U-3 | Migrim: `veprimet` e lejuara nga serveri në leximet e radhës, detyrave dhe kartelës (një funksion SQL i përbashkët me RPC-të) | UX06, UX11 |
| U-4 | Navigimi: pirg mbi `Pamja` (rekomandim) apo migrim në rrugë expo-router | UX03 |
| U-5 | A lejohet kryeinfermierja të caktojë kërkesa PENDING (ndryshim në `ricakto` në server) | UX09 |
| U-6 | Dorëzimi: kufiri sipas repartit dhe transferimi i kërkesave të hapura | UX06 |
| U-7 | Checklist-a e pastrimit: përmbajtja vjen nga protokolli i spitalit (nuk sajohet). Deri atëherë mund të përdoret një listë **DEMO** e etiketuar | UX08 |
| U-8 | Politika e sesionit për pacientin anonim (p.sh. pa skadim pas mosaktivitetit, por me shkëputje kur shkarkohet) | UX07 |
| U-9 | Njoftimet e reja push: "Për inspektim" dhe "Pastrimi u krye" te infermierja. Ndryshim i funksionit `dergo-njoftimet`; deploy në cloud kërkon miratim | UX08 |

## 3. Roadmap-i i prioritizuar (vertical slices)

Rendi: **korrektësia → themeli → rrjedhat sipas rolit → kualifikimi.** Çdo rrjedhë mbyllet me testet e skenarit përkatës (UX03) para se të nisë tjetra.

| Paketa | Përmbajtja | Varësitë | Kriteret e pranimit | Testet | W | SMART |
|---|---|---|---|---|---|---|
| **UX-S0 Korrektësia dhe siguria** (pa migrim) — *implementuar lokalisht 17.12.2026; testimi në shfletues në pritje, shih `../TEST_EVIDENCE.md`* | R-01, R-02, R-03, R-04, R-06, R-08, R-10, R-11, R-18; koka dhe "prapa" gjatë ngarkimit të kartelës | U-B | Asnjë "bosh" në gabim; asnjë shkrim pa lidhje; draft i vetëm; tekste vetëm sipas statusit | Jest për hartëzimin e gabimeve dhe `Butoni`; shfletuesi për çdo rast | W04/W05 | SMART-07 (pjesë) |
| **UX04 Themeli i design system** | Shkalla e tipografisë dhe hapësirës në temë; hartëzimet qendrore të statuseve (rolet, dhomat, licencat); `FushaETekstit`; toast jo-bllokues për suksesin; skeleton; prekje ≥ 44 px; role/label në `Kartela`/`Skedat`/`Zgjedhjet`/`KokaEDetajit`; kontrasti i temës së errët; heqja e kodit të vdekur `HF`/`Spacing` | UX-S0 | Pa ndryshim sjelljeje; ekranet migrojnë gradualisht | Validatori i kontrastit; numërimi i role/label; regresioni vizual | W04 | — |
| **UX03 Navigimi** | Pirgu, `BackHandler`, lidhjet e thella pa ri-montim, lidhja e ruajtur para hyrjes, një skaner i vetëm | U-4 | "Prapa" kthen te burimi; njoftimi nuk humb formularët | Jest për pirgun; shfletuesi; Android: **Not Tested** pa pajisje | W04 | SMART-05 |
| **UX06 Infermierja** (A, B, G) | Radha e unifikuar me veprime në rresht; bashkimi me `InfermieriHome`; "Nuk u krye" te Detyrat; Hapësira e pacientit me `fokus`; eskalimi nga kartela; dorëzimi sipas U-6 | UX04, UX03, U-3, U-6 | Skenarët A, B, G Passed; prekjet sipas UX03 §2 | DB lokale (T-teste të reja), Jest, shfletuesi me 2 llogari | W02/W03/W04 | SMART-02/03 |
| **UX05 Mjeku** (B, C, D, E) | Rreshtat e vëmendjes çojnë te elementi; eskalimi → pacienti; "Vazhdo raportin"; **autosave i draftit në server** (drafti nuk është raport përfundimtar); parapamje para konfirmimit; idempotencë e urdhrit (migrim); ftesë për pacientin nga Kreu; Pasqyra + Aktiviteti bashkë | UX04, UX03 | Skenarët C, D, E Passed; drafti nuk dyfishohet; asnjë tekst i gjeneruar si raport | DB lokale, Jest, shfletuesi | W02/W04 | SMART-02/04 (pa G1/G2) |
| **UX07 Pacienti** (A, E) | Ekipi i kujdesit në Kreu; tekstet sipas statusit; mënyra e thjeshtë e dukshme në Kreu; politika U-8; "Dil" me konfirmim | UX04, U-8 | Pacienti nuk humb shtratin pa shkarkim; 3 prekje për kërkesë | Shfletuesi (anonim), Jest | W04 | SMART-06 (pa G5) |
| **UX08 Pastrimi** (F) | Ndarja nga `index.tsx`; "Të miat tani"; "Raporto problem" me arsye; checklist-a (U-7, DEMO deri te protokolli); njoftimet U-9; kërkesë pastrimi nga dhoma | UX04, U-7, U-9 | Skenari F Passed; asnjë fushë klinike | DB lokale, shfletuesi | W03/W04 | SMART-06 |
| **UX09 Kryeinfermierja dhe admini** | Harmonizim vizual; ngarkesa sipas infermieres; vonesat e plota; monitorimi i dorëzimeve; caktimi i PENDING (U-5) | UX04, U-5 | Admini pa të dhëna klinike (T-teste) | DB lokale, shfletuesi | W04 | — |
| **UX10 Native** | Kamera, QR, biometria, push, lidhjet e thella, prekja (haptics), ndarja e dokumenteve; zëri vetëm me G1 | Development build (EAS, cloud: miratim) | Asnjë "PASS" pa pajisje fizike | Android/iOS fizik | W06 | SMART-05 |
| **UX11 Sinkronizimi** | Realtime për raportet dhe terapitë; "Përditësuar më …"; mesazhe konflikti ("u mor nga dikush"); 42501 → mbyllja e kontekstit | UX06, UX05 | Dy përdorues shohin gjendjen e serverit | Shfletuesi me 2 sesione | W03 | SMART-07 |
| **UX12 Aksesueshmëria dhe kualifikimi** | Checklist-a WCAG 2.2 AA (web); TalkBack/VoiceOver; matjet nga UX03 §2 | Të gjitha | Matje me baseline/pritje/rezultat/evidencë | axe/Lighthouse në web; pajisje | W05 | SMART-08 |
| **UX13 Gatishmëria për publikim** | Web, Android, iOS; asnjë publikim pa miratim | UX12 | Kriteret e `../ACCEPTANCE_CRITERIA.md` | — | W06/W07 | SMART-08 |

**E bllokuar dhe jashtë këtij plani deri në vendim:** zëri (G1), katalogët e diagnozave dhe barnave (G2), fotot klinike (G3), turnet (G4), alarmi (G5), draftet offline në pajisje (G6).

## 4. Plani i regresionit vizual

- **Mjeti:** pamje ekrani me shfletuesin e integruar në localhost me llogaritë test të prove-s (`@test.hf`). Nuk shtohet asnjë librari e re pa miratim.
- **Grupi bazë**, para UX04:
  - Kreu i çdo roli (6 role).
  - Kartela e pacientit: 3 seksione.
  - Detaji i kërkesës dhe i eskalimit.
  - Radha.
  - Dorëzimi.
  - Kreu i pacientit, normal dhe në mënyrën e thjeshtë.
  - Kreu i pastruesit.
  - Kreu i adminit.
  - Secili në temë të çelët dhe të errët, në 375 px dhe 768 px.
- **Pas çdo pakete:** të njëjtat pamje krahasohen me sy dhe dokumentohen te `../TEST_EVIDENCE.md`. Ndryshimet e qëllimshme shënohen; të paqëllimshmet janë **Failed**.
- **Native:** pamjet nga pajisja fizike vetëm te UX10/UX12. Pa to, mbeten **Not Tested**.
