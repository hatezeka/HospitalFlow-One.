# Motori i navigimit dhe kontrata e të dhënave hapësinore (M30)

Data: 17–18.12.2026. Gjendja: Postgres lokal dhe projekti i provës `ldfelmxvlsnlhdvcnuwn` (aplikuar më 18.12.2026, me grafin DEMO të publikuar). Jo në projektin e ekipit.
Migrimi: `supabase/migrations/20270108000000_m30_harta_dixhitale.sql`. Testet: T53–T56 te `supabase/tests/10_rls_rpc_test.sql`.

## 1. Parimet

| Parimi | Si zbatohet |
|---|---|
| Një hierarki e vetme | `lokacionet` (Spitali → Ndërtesa → Kati → Reparti → Dhoma → Shtrati) mbetet e vetmja. Grafi i referon vendet, nuk i kopjon. |
| Historia nuk prishet | Kërkesat, detyrat dhe ftesat ruajnë `lokacionet.id`. Versionet e hartës nuk e prekin këtë lidhje. |
| Serveri vendos | Rruga, qasja sipas rolit dhe mbylljet llogariten në `SECURITY DEFINER` RPC. Klienti vetëm vizaton. |
| Pa pozicion të sajuar | Pikënisja ka gjithmonë burim (`MANUALE`, `QR`, `E_CAKTUAR`) dhe skadim. Pa të, përgjigjja është `KERKOHET_PIKENISJA`. |
| DEMO e dukshme | Distancat e gjeneruara nga skema kanë `demo = true` dhe rruga mban `demo: true`. |
| Jo evakuim | Rruga është ndihmë orientimi; aplikacioni e thotë këtë në ekran. |

## 2. Kontrata e të dhënave

| Tabela | Çfarë mban | Kush lexon |
|---|---|---|
| `harta_versionet` | spitali, numri, statusi, gabimet/paralajmërimet e kontrollit, kohët e publikimit dhe arkivimit | ADMIN të gjitha; stafi vetëm kolonat `id, spitali_id, numri, statusi, publikuar_me` të versionit të publikuar (për Realtime) |
| `harta_nyjet` | kati, lloji, vendi (`lokacionet`), x/y 0–100 (si `planimetria`), pa shkallë, qasja, rolet, burimi (nyja e versionit të mëparshëm) | vetëm përmes RPC |
| `harta_lidhjet` | dy nyje, lloji, distanca në metra, pa shkallë, `demo` | vetëm përmes RPC |
| `harta_dhomat_e_versionit` | gjeometria e dhomave në çastin e publikimit | vetëm përmes RPC (rikthimi) |
| `harta_mbylljet` | nyje ose lidhje e mbyllur, arsyeja, deri kur, kush e hoqi | stafi: `id, nyja_id, lidhja_id, deri, hequr_me` (për Realtime) |
| `vendndodhjet_e_konfirmuara` | përdoruesi, vendi, burimi, skadimi (≤ 2 orë; parazgjedhje 30 min) | askush drejtpërdrejt; vetëm motori, për përdoruesin vetë |

Kufizimet kryesore në databazë: një version `PUBLIKUAR` dhe një draft i hapur për spital; një nyje për vend në version; një lidhje për çift nyjesh; shkallët kurrë pa shkallë; nyja e dhomës ka gjithmonë vend; zona `KUFIZUAR` ka të paktën një rol të vlefshëm.

## 3. RPC

| RPC | Roli | Qëllimi |
|---|---|---|
| `harta_spitalet`, `harta_versionet_lista`, `harta_e_versionit` | ADMIN | leximi i ndërtuesit |
| `krijo_draftin` | ADMIN | draft i ri (kopje e të publikuarit), idempotent |
| `gjenero_grafin_demo` | ADMIN | zëvendëson grafin e draftit me grafin DEMO nga skema |
| `shto_nyjen`, `ndrysho_nyjen`, `fshi_nyjen` | ADMIN | vetëm në version të hapur; çdo ndryshim e kthen në DRAFT |
| `shto_lidhjen`, `ndrysho_lidhjen`, `fshi_lidhjen` | ADMIN | lloji kontrollohet sipas kateve dhe ndërtesave; distanca e matur heq DEMO-n |
| `valido_versionin` | ADMIN | kontrolli i grafit (shih § 4) |
| `publiko_versionin`, `rikthe_versionin` | ADMIN | publikim (me kontroll të përsëritur) dhe rikthim; të dyja në `auditimi_admin` |
| `vendos_mbylljen`, `hiq_mbylljen` | ADMIN, HEAD_NURSE | mbyllje e përkohshme në versionin e publikuar |
| `harta_e_katit` | stafi | nyjet dhe lidhjet e një kati, sipas qasjes së rolit, me mbylljet |
| `konfirmo_vendndodhjen` | stafi, pacienti | QR (çdo rol), MANUALE (stafi), E_CAKTUAR (pacienti i shtruar) |
| `llogarit_rrugen` | stafi, pacienti | rruga (shih § 5) |
| `rruga_e_fteses` | marrësi i ftesës | rruga drejt destinacionit të ftesës së vet |

## 4. Kontrolli i grafit

| Kodi | Lloji | Kuptimi |
|---|---|---|
| `PA_NYJE` | gabim | versioni është bosh |
| `PA_HYRJE` | gabim | mungon nyja `HYRJE` |
| `NYJE_E_PALIDHUR` | gabim | nyja nuk arrihet nga asnjë hyrje |
| `VEND_I_PAVLEFSHEM` | gabim | kati ose vendi joaktiv, ose vendi nuk është në atë kat/spital |
| `LIDHJE_E_PAVLEFSHME` | gabim | korridor mes kateve, ashensor/shkallë në të njëjtin kat ose mes ndërtesave, kalim brenda së njëjtës ndërtesë |
| `PA_RRUGE_PA_SHKALLE` | paralajmërim | dhoma nuk arrihet pa shkallë nga hyrja |
| `DHOMA_PA_NYJE` | paralajmërim | dhoma aktive të spitalit pa nyje |
| `DISTANCA_DEMO` | paralajmërim | lidhje me distancë të supozuar |

## 5. Llogaritja e rrugës

1. **Autorizimi:** pacienti vetëm drejt destinacionit të një ftese të hapur ose dhomës së vet; pikënisja e dhënë prej tij injorohet. Kur ftesa ose shtrimi kërkon shoqërim, kthehet `SHOQERIM`. Stafi nuk merr rrugë drejt zonës ku roli i tij nuk lejohet (42501).
2. **Pikënisja:** `p_nga` (stafi, me dorë) → vendi i konfirmuar i paskaduar → dhoma e pacientit → përndryshe `KERKOHET_PIKENISJA`. Shtrati përfaqësohet nga nyja e dhomës së tij.
3. **Grafi i lejuar:** lidhjet e versionit të publikuar, pa mbylljet aktive, pa nyjet që roli nuk i lejon (pikënisja dhe destinacioni i ftuar përjashtohen nga kufizimi), dhe në mënyrën `AKSESUESHME` pa lidhje ose nyje me shkallë.
4. **Pesha:** distanca në metra; `ASHENSOR` e shumëzon shkallët ×5, `SHKALLE` e shumëzon ashensorin ×5. Distanca që kthehet është gjithmonë ajo reale (pa shumëzim).
5. **Dijkstra** me tabela të përkohshme (`ON COMMIT DROP`); rruga rindërtohet nga destinacioni.
6. **Segmentet:** `ECI` (kati, metrat, nyjet) dhe kalimet `ASHENSOR` / `SHKALLE` / `KALIM_NDERTESE` (nga kati, te kati, ndërtesa). Pacienti nuk merr koordinatat e nyjeve.

## 6. Aplikacioni

- `mobile/src/features/harta/api.ts`: thirrjet RPC dhe ndihmësit e pastër (normalizimi i numrave, vijat sipas katit, katet e rrugës, distanca e shkruar, lloji i sugjeruar i lidhjes). Testet: `api.test.ts`.
- `NdertuesiIHartes.tsx`, `PaneliINyjes.tsx`, `KanavacaEHartes.tsx`: ndërtuesi i administratorit (versionet, gjenerimi DEMO, nyjet me pozicion me hapa 0–100, lidhjet me distancë në metra, kontrolli, publikimi, rikthimi).
- `RrugaNeHarte.tsx`: pikënisja (me dorë ose kodi nën QR), mënyra, hapat, katet e rrugës, vija mbi `SkemaEKatit`. Kur ndryshojnë `harta_versionet` ose `harta_mbylljet`, rruga shënohet e vjetëruar; pa lidhje shfaqet "jo live" me orën e llogaritjes.
- `RrugaEFteses.tsx`: pacienti, vetëm hapat me tekst.

## 7. Çfarë nuk bën

- Brenda ndërtesës nuk di vetë ku ndodhet përdoruesi: pa BLE, Wi-Fi, UWB ose NFC (porta G-S6). GPS-i (M31) përdoret vetëm jashtë, deri te hyrja, dhe vetëm në telefon.

## 8. GPS deri te hyrja (M31; lokal dhe prove që nga 18.12.2026)

- Koordinatat ruhen vetëm te nyjet `HYRJE` të versionit; i mat administratori te hyrja reale (≤ 50 m pasaktësi), vetëm në draft.
- `hyrjet_e_spitalit()` kthen hyrjet e publikuara që i lejohen rolit; pacienti nuk sheh hyrjet e stafit.
- Telefoni llogarit distancën (haversine) dhe drejtimin deri te hyrja më e afërt; "pranë" kur distanca është brenda pasaktësisë së të dy matjeve (të paktën 25 m); "sinjal i dobët" mbi ±40 m. Pozicioni nuk dërgohet në server.
- Brenda, rruga kat pas kati vazhdon me pikënisje nga QR ose me dorë; GPS-i nuk përdoret për katin ose dhomën.
- Nuk ka planimetri reale: grafi DEMO dhe distancat e tij janë të supozuara.
- Nuk është sistem evakuimi dhe nuk llogarit daljet e emergjencës si rrugë evakuimi.
- Nuk ka import imazhesh, 3D ose shumë spitale me izolim (portat G-S1 deri G-S3).
