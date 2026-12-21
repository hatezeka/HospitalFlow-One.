# UX01 — Inventari i ekraneve dhe auditimi UI/UX

Data: 17.12.2026. Branch: `feature/hospitalflow-one-smart-clinical-mobile` (HEAD `b5486c9` + ndryshimet lokale të SMART-02, pa commit).
Metoda: lexim i kodit (`mobile/src`, ~17 900 rreshta TSX), i ndarë sipas roleve. Gjetjet me **✔** janë rikontrolluar veçmas në kod. Asnjë ndryshim kodi nuk u bë në këtë fazë.

Ky dokument mbulon: *Complete Screen Inventory*, *Screen State Matrix*, *Design System Audit* dhe *Accessibility Report*. Arkitektura e propozuar është te `UX02_ARKITEKTURA_SMART.md`.

---

## 1. Gjetjet kryesore (përmbledhje)

1. **Navigimi është makinë gjendjesh, jo rrugë.** `KujdesiApp` ka 15 gjendje `Pamja` ([KujdesiApp.tsx:52-67](../../../mobile/src/features/kujdesi/KujdesiApp.tsx)). Nuk ka histori: "prapa" kthen te Kreu, jo te ekrani i mëparshëm. Butoni "prapa" i Android-it nuk trajtohet (`BackHandler` nuk gjendet) ✔.
2. **Konteksti i pacientit nuk është i qëndrueshëm.**
   - `KartelaEPacientit` nuk ka `key={id}` (KujdesiApp.tsx:188), dhe format nuk rinisen kur ndryshon `hospitalizimiId`. Rreziku sot është vetëm latent, sepse çdo rrugë kalon përmes një ekrani tjetër.
   - `DokumentimiMjekesor` çmontohet kur ndërrohet seksioni i kartelës, dhe raporti i pashkruar humbet (KartelaEPacientit.tsx:829-839).
3. **Pa lidhje, shumë veprime nuk bllokohen.** `Butoni` e kontrollon lidhjen vetëm kur `lloji !== 'dytesor'` (ui.tsx:340) ✔. Veprime dytësore që shkruajnë në server e kalojnë kontrollin, p.sh. "Kërko pastrim", "Ricakto", "Lësho", "Refuzo terminin" dhe "Konfirmo ftesën". Edhe `Pressable` dhe `Switch` e drejtpërdrejtë nuk kontrollohen.
4. **Gjendje "bosh" të rreme kur leximi dështon.**
   - `KerkesatEVonuara` shfaq "rregullat janë të fikura" ✔ (Eskalimi.tsx:35).
   - `DetyratEDerguara` shfaq "asnjë e dërguar" (:37-38).
   - `SinjaletIoT` fshihet (:77).
   - `KartaEDhomave`, `KartaEFtesave`, `AgjendaESotme`, `KartaELicencave` kthejnë `null`.
   - Në një spital, "asgjë me vonesë" kur në fakt leximi ka dështuar është gabim sigurie, jo kozmetik.
5. **Gabimi 42501 / "pa leje" nuk trajtohet askund.** Përdoruesi sheh tekstin e papërpunuar të serverit. `kujdesi/api.ts:114-115` e kthen çdo "does not exist" në mesazhin e gabuar "migrimi M6 nuk është aplikuar".
6. **Tekste pa bazë në status të konfirmuar** (ndalohen nga specifikimi):
   - "Kërkesa urgjente është dërguar. Prit infermieren." shfaqet edhe kur kërkesa ka statusin DERGUAR, para se dikush ta ketë pranuar ✔ (PacientiApp.tsx:577).
   - "Dikush nga stafi do të vijë" shfaqet edhe kur shoqërimi është anuluar (PacientiApp.tsx:970-978).
7. **Gabime funksionale të verifikuara:**
   - Ruajtja dhe konfirmimi i raportit nuk janë atomike. Nëse konfirmimi dështon, ripërpjekja krijon **draft të dytë** ✔ (DokumentimiMjekesor.tsx:133-135).
   - Pacienti anonim nxirret pas 60 minutash pa aktivitet dhe humb lidhjen me shtratin ✔ (sesioni.tsx:10, 75-82).
   - "Dil" nga ekrani i kyçjes biometrike nuk e heq push-in ✔ (kycja.tsx:111-114).
   - Statistikat në Kreu të infermieres dhe mjekut llogariten nga 200 rreshtat më të fundit ✔ (kujdesi/api.ts:146).
   - Butoni i shpejtë "Ndaj vendin" te Kreu i mjekut hap ftesë për **koleg**, jo për pacient (KujdesiApp.tsx:356; gabim i SMART-02).
8. **Dyfishime në ekranin e infermieres.**
   - Kërkesat dalin dy herë në Kreu: `radha_ime` (karta e radhës) dhe lista e `InfermieriHome`, me renditje të ndryshme (server kundrejt klientit).
   - Detyrat dalin te radha (pa veprime) dhe te skeda Detyrat (me veprime).
   - Ka dy skanerë QR me rezultate të ndryshme: `SkaneriIVendit` dhe skaneri i dhomave te `DhomatMeStatus`.
9. **Rregullat e statuseve kopjohen në klient:** `mundTeAnulojeKerkesen`, `mundTeRicaktohet` ("si serveri"), `mundPranoj`/`mundKryej`, `eshteVonuar`, dhe kufijtë e turnit 07/15/23. Specifikimi kërkon që backend-i të jetë autoriteti.
10. **Design system i fragmentuar.**
    - Ka 3 fabrika stilesh: `stilet.ts`, `ui.tsx useStilet`, `krijoS`.
    - 236 vlera `fontSize` me 24 madhësi të ndryshme, dhe asnjë shkallë tipografie ose hapësire në temë.
    - `constants/theme.ts` (`HF`, `Spacing`, `Fonts`) nuk përdoret, përveç `Radius`.
    - Shtatë hartëzime statusi → ngjyrë/etiketë janë të dyfishuara (rolet ×5, dhomat ×2, licencat ×2).
11. **Aksesueshmëria:**
    - 135 elemente të prekshme: 31 pa `accessibilityRole`, 113 pa `accessibilityLabel`.
    - Nuk ka konventë për prekje ≥44 px.
    - 16 madhësi teksti nën 12 px.
    - Statuse të komunikuara vetëm me ngjyrë, p.sh. pika e rëndësisë te `KreuIMjekut.tsx:100` dhe `KartaENumrit`.
    - Kontrast i dobët në temën e errët: e bardhë mbi `danger #F87171` ≈ 2.8:1; e bardhë mbi `accent #60A5FA` ≈ 2.5:1.

---

## 2. Inventari i ekraneve sipas rolit

Kolonat: **Qëllimi** · **Burimi i të dhënave** · **Gjendjet** (L = ngarkimi, B = bosh, G = gabim me retry, O = pa lidhje, P = pending, S = sukses pas serverit, U = pa leje) · **Gjetja kryesore**. "—" do të thotë që gjendja mungon.

### 2.1 Mjeku (`KujdesiApp`, DOCTOR). Skedat: Kreu · Orari · Pacientët · Pasqyra · Aktiviteti · Profili

| Ekrani | Qëllimi | Burimi | Gjendjet | Gjetja |
|---|---|---|---|---|
| `MjekuHome` + `KreuIMjekutSmart` | Eskalimet dhe çfarë pret veprimin | `task_escalations` (limit 200), RPC `mjeku_kreu`, Realtime | L G B S; O — ; U — | Lista e eskalimeve është poshtë ~5 kartave, ndaj duhet scroll. Rifreskimi i heshtur fshin gabimin dhe shfaq listë të vjetër (MjekuHome.tsx:65,79). Pull-to-refresh me `refreshing={false}`. |
| `DetajetEEskalimit` | Pranimi, përgjigjja, refuzimi | 5 tabela + 3 RPC | L G P S, konfirmime | **Nuk ka lidhje te kartela e pacientit** edhe pse ka `hospitalizimi_id`. Eskalimi jashtë 200 të fundit del "nuk u gjet". |
| `KartelaEPacientit` (mjeku) | Hapësira e pacientit | 5 RPC + 5 tabela, Realtime ×5 | L (pa kokë dhe pa "prapa"), G B P S | `gjenero_kontrollet` (shkrim) thirret në çdo lexim. Raportet dhe terapia nuk kanë Realtime. |
| `DokumentimiMjekesor` | Raporti dhe urdhri i terapisë | 9 RPC | L G B P S | Draft i dyfishuar ✔. "Ruaj draftin" i formularit bosh nuk bën asgjë dhe nuk thotë asgjë. Anulimi hedh tekstin pa pyetur. Pa autosave dhe pa parapamje. `urdhero_terapine` nuk ka çelës idempotence. |
| `PacientetEShtruar` | Pacientët e ekipit | RPC `pacientet_e_shtruar` | L G B | Pa kërkim. Shenjat për pacientin janë vetëm "kërkesa të hapura", jo draft, mesazh ose vonesë. Zgjedhësi i statusit i dyfishuar me Kreun. |
| `OrariIMjekut` / `AgjendaESotme` | Terminet | `appointments`, `doctor_schedules` | L G; Agjenda: — | Pranimi/refuzimi pa njoftim suksesi. "Refuzo" (dytësor) pa kontroll lidhjeje. Agjenda fshihet në gabim. |
| `PasqyraEMjekut`, `Aktiviteti` | Numra dhe historia | `task_escalations` (200) | L G | Numrat llogariten në klient dhe mund të ndryshojnë nga `mjeku_kreu`. Aktiviteti përsërit listën e Kreut. |
| `FtesaERe`, `FtesatEStafit` | Vendi i takimit | `lokacionet`, 6 RPC | L G P S | Nga Kreu vetëm ftesë për koleg. Pa çelës idempotence. "Konfirmo" pa kontroll lidhjeje. |
| `DetyratEDerguara` | Detyrat që ka dhënë | RPC | B e rreme në gabim | Gabimi → "asnjë e dërguar". |

**Hapat (baseline):** përgjigje eskalimi 5 · raport i konfirmuar 6 · urdhër terapie 6–7 · ftesë për pacient 5–8 · hapja e kartelës 2.

### 2.2 Infermierja / Kryeinfermierja. Skedat: Kreu · Pacientët · Detyrat · Termin · Ndihma · Profili

| Ekrani | Qëllimi | Burimi | Gjendjet | Gjetja |
|---|---|---|---|---|
| `InfermieriHome` | Kërkesat e reja, të miat, të kryera | `service_requests` (limit 200) ✔, Realtime | L G B | Numrat nga 200 rreshta. Renditja në klient dyfishon `radha_ime`. |
| `RadhaEInfermieres` (SMART-02) | Radha e unifikuar | RPC `radha_ime` | L G B; karta: G → `null` | Pa veprime në rresht. Detyra hap **gjithë kartelën**, jo detyrën. `hospitalizimi_id = null` jep prekje të vdekur (:128). |
| `RadhaEDetyrave` | Detyrat | RPC `radha_e_detyrave` + `gjenero_kontrollet` | L G B | **Mungon "Nuk u krye"** (ekziston vetëm te kartela). "U krye" pa njoftim. Shkrim në çdo rifreskim. |
| `DetajetEKerkeses` | Rrjedha Prano → Fillo → Përfundo → Eskalo | 5 tabela | L G P S | Në native, çdo hap shton një Alert, pra 8 prekje për një kërkesë. |
| `KerkeseERe` | Kërkesë e re nga stafi | RPC `krijo_kerkese` | P S, idempotencë ✔ | Dhoma është tekst i lirë. `localStorage` në native gabon në heshtje. |
| `KartelaEPacientit` (infermierja) | Shenjat vitale, shënimet, detyrat, mesazhet, kërkesat | si më sipër | si më sipër | Kartat e kërkesave nuk preken dhe s'kanë veprime. Pa "eskalo te mjeku" nga kartela. Urdhri i terapisë nuk lidhet me detyrën. |
| `DorezimiINderrimit` | Dorëzimi | RPC `draft_i_dorezimit` | L P S | Konfirmimi pa dialog. **Kërkesat e shërbimit nuk transferohen.** Pa kufi reparti: çdo infermiere sheh çdo dorëzim. Pa Realtime. |
| `DhomatMeStatus`, `SkemaEKatit` | Dhomat dhe statusi | 6 RPC | L G B; Skema G pa retry | **Nuk ka "Kërko pastrim" nga dhoma.** Pastrimi pa pacient nuk ka UI për infermieren. |
| `Eskalimi` (`KerkesatEVonuara`) | Vonesat (kryeinfermierja) | 2 RPC, polling 60 s | B e rreme ✔ | Vetëm 3 elemente, pa "shiko të gjitha". |
| `Ricaktimi`, `StafiDheRepartet`, `PasqyraEReparteve` | Ricaktimi dhe ngarkesa | RPC | L G | Kërkesat PENDING nuk mund të caktohen (klient + server). Pull-to-refresh nuk rifreskon pasqyrën. Statusi "jashtë shërbimit" tregohet vetëm me opacitet. |

**Hapat (baseline):** prano dhe kryej kërkesën 5 (8 në native) · eskalim 3–4 + tekst · detyrë "U krye" 3 · "Nuk u krye" 5 + tekst · kërkesë pastrimi 4–5 · dorëzim 2–3.

### 2.3 Pacienti (`PacientiApp`). Skedat: Kreu · Kërkesat · Njoftimet · Profili

| Ekrani | Gjetja |
|---|---|
| Kreu | Ekzistojnë: ndihmë, ujë, lëvizje, higjienë, pastrim, shqetësim, "Kërko ndihmë tani" (me zilen dhe 112), ftesat, karta e shtratit. **Mungojnë:** ekipi i kujdesit në Kreu (mjeku dhe vizitat janë vetëm te Profili) dhe skanimi QR. |
| Rrjedha e kërkesës | Regjistruar → Pranuar → Në proces → Përfunduar / Anuluar, me çelësa përkthimi dhe pa kode teknike. Nuk ka kohë pritjeje të sajuar ✔. "Prit infermieren" del para pranimit ✔ (gabim). |
| Mënyra e aksesueshme | Ekziston, vetëm te Profili: tekst ×1.3, 4 pllaka të mëdha. Fsheh pastrimin dhe higjienën. |
| Gabimet | Teksti i papërpunuar i serverit (`pacienti/api.ts:47-49`). Rifreskimi çdo 15 s i gëlltit gabimet. |
| Sesioni | Nxjerrja pas 60 minutash ✔. "Dil" pa konfirmim. Pas shkarkimit kthehet te kodi pa mesazh. |

**Hapat (baseline):** kërkesë e zakonshme 3 · urgjente 2 · lidhja me shtratin 3 + kodi.

### 2.4 Pastruesi (`app/index.tsx`, CLEANER, rreshtat 537–1189)

| Elementi | Gjetja |
|---|---|
| Struktura | Ekrani i pastruesit është brenda `index.tsx` (1534 rreshta). Ka dy navigime: anësor në desktop (:990) dhe `ShiritiPoshte` (:1181). |
| Kreu | 4 numra, 4 butona krijimi, filtrat me të njëjtët numra, dhe lista. Nuk ka pamje "të miat" / "në proces". |
| Veprimet | Merr → Fillo → U krye → Lësho, QR i dhomës, foto (deri në 3). **Mungojnë:** checklist dhe "Raporto problem". |
| Njoftimi i përfundimit | Push te kërkuesi për kërkesat e stafit. Për kërkesat e pacientit, kërkesa mbyllet. **Infermierja nuk merr njoftim; as për "Për inspektim".** |
| Privatësia | Pyetjet nuk lexojnë fusha klinike ✔. Rrezik: `pershkrimi` i lirë i infermieres mund të përmbajë të dhëna. Shënimi `m6_privacy_note` ("nuk ruhen të dhëna shëndetësore") është i pasaktë për aplikacionin si tërësi. |
| Gjendjet | L G B. Pull-to-refresh pa spinner. Asnjë kontroll lidhjeje (vetëm `Pressable`). Teksti bosh "Prek një buton më sipër për të kërkuar pastrim" nuk vlen për pastruesin. |
| Mospërputhje | "Lësho" pa konfirmim në Kreu, me konfirmim te Dhomat. "Mori" dhe "Filloi" shfaqen të dyja si "Në proces". Teksti i ndihmës (`m6_cl_step1-3`) është i vjetër. |

### 2.5 Administratori (`AdminApp`). Skedat: Kreu · Live · Dhomat · Stafi · Spitali

- **Të dhënat klinike:** asnjë në tipet e klientit; vetëm numra, statuse dhe emra stafi ✔. Raste kufitare: kategoria e kërkesës + dhoma te Operacionet, `arsyeja` te Auditimi, shtrati te `KerkesatEVonuara`.
- **Gjendjet:** ngarkimi dhe gabimi janë tekst i thjeshtë, pa retry (përveç Licencave). `useLeximi` tregon numrat e repartit të mëparshëm pa tregues kur ndryshon filtri (`perbashket.tsx:49`). Stafi nuk ka Realtime. Auditimi kufizohet në 200 rreshta, pa faqe.
- **Mospërputhje vizuale:** karta, çipa dhe modale të ndryshme nga ekranet klinike. Ikona e Stafit dhe e Licencave është `staf` (fshesë), ajo e Profilit `pacient`.

### 2.6 Guaska e aplikacionit (shell)

| Elementi | Gjetja |
|---|---|
| Rruga sipas rolit | Te `app/index.tsx:461-500`. Ka bllokime për llogari të çaktivizuar dhe licencë të pavlefshme ✔. |
| Ngarkimi | Deri në 3 spinner-a radhazi (`_layout.tsx:46`, `index.tsx:362`, `:379`). Dëgjuesi i sesionit është i dyfishuar në `index.tsx:203-247`. |
| Sesioni i skaduar | Nuk ka mesazh. Përdoruesi del te faqja hyrëse pa shpjegim. |
| Lidhjet e thella | Push-i (`njoftimet/push.ts:168-191`) dhe lidhjet `ftesa`/`vend` funksionojnë vetëm të kyçur. Kur përdoruesi nuk është i kyçur, lidhja humbet pas hyrjes. Hapja ri-montohet me `celesiIHapjes` dhe humb formularët e hapur. |
| Kyçja biometrike | Mund të shfaqet menjëherë pas hyrjes me fjalëkalim (`kycja.tsx:43`). |
| Ekrani i gabimit | "Provo përsëri" bllokohet pa lidhje, sepse përdor `Butoni` primar. |
| Tema | `StatusBar style="light"` i fiksuar. Tema e navigimit ndjek sistemin, jo zgjedhjen e përdoruesit. |

---

## 3. Matrica e gjendjeve (Screen State Matrix)

✔ = ekziston · ◐ = pjesërisht · — = mungon. Gjendjet *Syncing*, *Conflict* dhe *Session expired* nuk ekzistojnë askund si gjendje të dukshme.

| Ekrani | Loading | Ready | Empty | Error+Retry | Offline | Pending | Success pas serverit | Unauthorized | Conflict |
|---|---|---|---|---|---|---|---|---|---|
| MjekuHome | ✔ | ✔ | ✔ | ◐ | ◐ | — | ✔ | — | — |
| KreuIMjekutSmart | — (null) | ✔ | ✔ | ✔ | — | ✔ | ✔ | — | — |
| DetajetEEskalimit | ✔ | ✔ | n/a | ✔ | ✔ | ✔ | ✔ | — | ◐ (Realtime) |
| KartelaEPacientit | ◐ (pa "prapa") | ✔ | ✔ | ✔ | ◐ | ✔ | ✔ | — | ◐ |
| DokumentimiMjekesor | ✔ | ✔ | ✔ | ◐ | ◐ | ✔ | ✔ | — | — |
| InfermieriHome | ✔ | ✔ | ✔ | ✔ | ◐ | ◐ | ✔ | — | ◐ |
| RadhaEInfermieres | ✔ | ✔ | ✔ | ✔ / karta — | n/a | n/a | n/a | — | — |
| RadhaEDetyrave | ✔ | ✔ | ✔ | ✔ | ◐ | ✔ | ◐ (pa njoftim) | — | ◐ |
| DetajetEKerkeses | ✔ | ✔ | n/a | ✔ | ◐ | ✔ | ✔ | — | ◐ (atomike në server) |
| DorezimiINderrimit | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | — | ◐ (mbishkrim) |
| KerkesatEVonuara | — | ✔ | **e rreme** | — | n/a | n/a | n/a | — | — |
| DhomatMeStatus | ✔ | ✔ | ✔ | ✔ / rifreskimi — | ◐ | ✔ | ✔ | — | ◐ |
| PacientiApp | ✔ | ✔ | ✔ | ◐ | ◐ | ✔ | ✔ | — | — |
| Pastruesi (index) | ✔ | ✔ | ✔ (tekst i gabuar) | ✔ | — | ◐ | ✔ | — | — |
| Admin (shumica) | ◐ (tekst) | ✔ | ◐ | — (vetëm pull) | ✔ | ✔ | ✔ | — | — |

---

## 4. Auditimi i design system

| Fusha | Gjendja | Referenca |
|---|---|---|
| Ngjyrat | 30 tokena semantikë, temë e çelët dhe e errët, plus ngjyra sipas rolit | `tema/tema.tsx:44,76,189` |
| Tipografia | **Mungon shkalla.** 24 madhësi të ndryshme, 236 vlera `fontSize` | ui.tsx 39, index.tsx 39, PacientiApp 26 |
| Hapësira / rrezja | **Mungojnë.** 269 vlera padding (30 të ndryshme), 144 `borderRadius` (27 të ndryshme) | `constants/theme.ts` `Spacing` nuk përdoret |
| Kod i vdekur | `HF`, `Colors`, `Spacing`, `Fonts` (0 përdorime). Komenti "të gjitha ekranet marrin ngjyrat nga këtu" është i pasaktë | `constants/theme.ts:32` |
| Fabrikat e stileve | 3 paralele që nuk përputhen (p.sh. `input` padding 11 kundrejt 13, sfondi `background` kundrejt `surface`) | `kartela/stilet.ts`, `ui.tsx` |
| `ui.tsx` | 1059 rreshta, 21 eksporte, përzien cilësimet, guaskën, primitivët dhe widget-et e domenit | — |
| Badge i statusit | `Etiketa` (23 skedarë). 6 stile të tjera pill/badge | index.tsx:1443, Terminet.tsx:860 |
| Karta e pacientit | **Mungon** | — |
| Karta e detyrës | `Kartela` (4 skedarë), pa role/label | ui.tsx:303 |
| Fushat e formularëve | **Mungon komponenti.** 42 `TextInput`, 32 pa label | — |
| Dialogët | `useKonfirmim`. 8 modale të ndërtuara me dorë me sfonde të ndryshme | Operacionet:180, Ricaktimi:64 … |
| Bottom sheet, toast, skeleton | **Mungojnë.** `njofto` është `Alert` bllokues | — |
| Empty / Error | `Bosh` (4 skedarë), `Gabim` (20). Admini nuk i përdor | — |
| Seksioni / karta e numrit / çipat | 3 variante secila (`Seksioni`, `Seksion`, `Grupi`; `Statistikat`, `KartaENumrit`; `Skedat`, `Zgjedhjet`, `Cipat` + 18 inline) | — |
| Hartëzimi i statuseve | `kujdesi/etiketat.ts` qendror, por përdoret vetëm në 8 skedarë. Rolet ×5, dhomat ×2, licencat ×2, specialitetet, kategoritë e radhës | `etiketat.ts:15-42` |
| Tema e errët | Strukturalisht e plotë. Kontrast i dobët: e bardhë/`danger` ≈ 2.8:1, e bardhë/`accent` ≈ 2.5:1, `primaryText`/`primary` ≈ 3.7:1. Paleta e specialiteteve është e fiksuar | Terminet.tsx:40-48 |

---

## 5. Raporti i aksesueshmërisë (gjendja aktuale)

Synimi: WCAG 2.2 AA për web, plus kontrolli native në Android (TalkBack) dhe iOS (VoiceOver). **Testimi native: Not Tested** (kërkon pajisje fizike).

| Kriteri | Gjendja | Evidenca |
|---|---|---|
| 4.1.2 Emri, roli, vlera | ❌ | 31/135 pa role. Primitivët `Kartela`, `Skedat` dhe `Zgjedhjet` pa role ose gjendje të zgjedhur. Butoni "prapa" pa label (ui.tsx:452). 32/42 fusha teksti pa label |
| 2.5.8 Madhësia e objektivit (min. 24 px AA; 44 px synimi ynë) | ◐ | Çipat ~32 px, segmentet ~35 px, rreshtat e vëmendjes ~32 px, lidhjet tekst ~31 px. Pa konventë `minHeight` |
| 1.4.1 Përdorimi i ngjyrës | ❌ | Pika e rëndësisë (KreuIMjekut:100), `KartaENumrit`, skema e katit, stafi jashtë shërbimit (vetëm opacitet) |
| 1.4.3 Kontrasti | ◐ | Tema e çelët në rregull sipas tokenave. Problemet e temës së errët te §4 |
| 1.4.4 Ndryshimi i madhësisë së tekstit | ◐ | Shkallëzimi i sistemit lejohet, por lartësitë fikse mund të presin tekstin (FaqetEPasqyres:405-413, Terminet:941). 16 madhësi < 12 px |
| 4.1.3 Mesazhet e statusit | ◐ | `liveRegion` vetëm te pacienti. `njofto` = Alert |
| 2.4.3 Rendi i fokusit / modalet | ◐ | 3 modale admini pa `accessibilityViewIsModal` |
| Butoni "prapa" i Android-it | ❌ | `BackHandler` nuk gjendet |

---

## 6. Çfarë ruhet (i verifikuar dhe i mirë)

- Autorizimi në server: RLS + RPC `SECURITY DEFINER`, `_m5_kerko_rolin` (licenca dhe llogaria aktive).
- Suksesi tregohet vetëm pas përgjigjes së serverit, në të gjitha rrjedhat e kontrolluara.
- Çelësat e idempotencës në `krijo_kerkese`, `kerko_asistence` dhe "Kërko ndihmë".
- Rrjedha e pacientit pa kode teknike dhe pa kohë të sajuar.
- Teksti i urgjencës me zilen dhe 112.
- Pastruesi nuk sheh të dhëna klinike.
- Admini nuk sheh të dhëna klinike në klient.
- Realtime i filtruar nga RLS. Banneri i lidhjes. Biometria opsionale. Etiketat DEMO.
- Komponentët `Butoni` (roja e shtypjes, lidhja, gjendja `duke`), `Etiketa` (gjithmonë me tekst), `Gabim` dhe `Bosh`.
