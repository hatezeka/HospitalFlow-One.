# Raporti inxhinierik P16.08

Mbyllja e verifikimit lokal më 9 dhjetor 2026 në `feature/hospitalflow-one-frontend-cloud`.

## Detyra

Rikuperimi dhe harmonizimi i degës Cloud me punën lokale, përfundimi i Farmacisë dhe Ushqyerjes, konsolidimi i 233 operacioneve dhe dorëzimi i provave e backup-eve të rikthyeshme.

## Analiza

Frontend-i nisi me HEAD `a957fb785a4ec31cadb0fb94ed71afa40665c6a0`, pemë `14d67c9cfe583ae039ed2dfdcbbd6e8a827c0f97` dhe 70 skedarë lokalë në mobile/. Indeksi ishte bosh. Checkpoint-i `f07507ed11817c044cc445b0af915c03fe717f64` është paraardhës. Kontrolli i GitHub-it dha të njëjtin commit për degën e punës dhe `1bfe06f946eea3ab0467c8818a84cd0e783c3e3a` për degën e rikuperimit.

Arkivi LOCAL-FINAL ishte 262631 byte dhe verifikoi 32 skedarë, SHA-256 `9794ba8778423a5349c78015e4481984cec61a68ae19683e69112fe6d4320dc8`. LOCAL-INT verifikoi 30. CLOUD-FINAL verifikoi 20, secili identik me commit-in e rikuperimit, SHA-256 `9d03c7112fb18539213d0dc8cdaf34941ba54dc3dd713ecf82e4c7ca2fed2fd5`. RECON ruajti 49 skedarë nga ndërthurja e 32 skedarëve lokalë dhe 20 Cloud, me tre dokumente të përbashkëta. CODEX-START verifikoi të 70 skedarët fillestarë. Gjatë punës u shfaq një përditësim paralel i projektit. FINAL-RECON verifikoi të 88 skedarët e tij, përfshirë provat UI dhe browser, dhe shërbeu si baza për korrigjimet e fundit.

Pin-i i backend-it është `9e1367c354eef3c311c0309e201d75d068f2e3c6`, pemë `23c005dd8119f2cd703a54462822cafd694f4e56`. Gjashtë kontrollet e kontratës verifikuan 542 operacione, 470 shtigje, 340 leje, 48 kode gabimi dhe 313 operacione të përputhshme nga INT-01. SHA-256 i OpenAPI është `bfab6ca6c54f1a5c60c6171fc7968eda516f77eed522e4043e641fe5ee229fc4`.

## Implementimi

- Farmacia mbulon 45 operacione dhe 13 rrugë të Expo Router. Sasitë mbeten decimal tekst, FEFO dhe alokimet vijnë nga serveri, verifikimi është i pavarur dhe pranimi lidhet me marrësin e emërtuar. Provat kontrollojnë kthimin në karantinë, regjistrin e pandryshueshëm dhe kërkimin me kufi prej 99 rreshtash për faqe.
- Ushqyerja mbulon 45 operacione dhe 10 rrugë. Moduli përdor shqip dhe anglisht me të njëjtat çelësa dhe placeholder-a. Mbulon versionet e dietës dhe përbërësve, alergjitë dhe intolerancat me burimin, datën lokale, kapacitetin, përgatitjen, verifikimin, dorëzimin, pranimin, përjashtimet dhe mbylljen. Pacienti i autorizuar e hap nga shërbimet e profilit.
- D-10 ruan komandën e bllokuar gjatë ndryshimit të formularit dhe rifreskimit të një versioni të pandryshuar të kërkesës. Dy prova me humbje të përgjigjes dëshmuan defektin dhe pastaj provuan të njëjtin trup dhe çelës gjatë ridërgimit të shprehur.
- Mock-u kontrollon autoritetin e të dy departamenteve në transferimin e stokut. Parametri serviceDate lejohet vetëm për katalogun e Ushqyerjes dhe kontrollohet sipas skemës. Testet e sintaksës dhe UUID-ve mbulojnë edhe Farmacinë.
- INT-22, INT-49 dhe D-8 u verifikuan përsëri. Qasja aktive kërkon anëtarin e caktuar e të konfirmuar, konfliktet paraqiten veçmas dhe dokumenti i pranimit mbetet i dukshëm pas transferimit. MOB-LAB-23 dhe MOB-RAD-27 kanë PASS. P16.07 mban 130 operacione, 19 kritere PASS dhe MOB-EM-12 PARTIAL sipas kontratës së pajisjeve për Emergency Team.

## Skedarët

Harta përmban 29 operacione të Transportit, 39 të Pajisjeve, 37 të Laboratorit, 38 të Radiologjisë, 45 të Farmacisë dhe 45 të Ushqyerjes. Çdo rresht identifikon metodën dhe shtegun e saktë, ekranin pronar, kodet ALL ose ANY dhe evidencën. Testet § Z të gjashtë moduleve përdorin klientin e tipizuar dhe kontrollin e skemës, ndërsa § L provon refuzimet e lejeve. [Harta e operacioneve](SCREEN_OPERATION_MAPPING.md), [Matrica e pranimit](ACCEPTANCE_CRITERIA.md).

Inventari i plotë i skedarëve dhe SHA-256 për secilin gjenden në `HospitalFlow-One-P1608-CODEX-FINAL-a957fb7.manifest.json`, në dosjen Frontend të backup-eve. Ai shoqëron propozimin selektiv të publikimit dhe regjistrin e integrimit. [Regjistri i integrimit](INTEGRATION_ISSUE_REGISTER.md).

## Testimi

Node.js 24.22.1 dhe npm 11.19.1 kaluan npm ping në regjistrin zyrtar. GateFinal kaloi 19 kontrolle. Jest raportoi 2182 teste në 94 suita, me 0 dështime dhe 0 të anashkaluara. Auditimi i plotë dhe ai i runtime raportuan 0 dhe 0 dobësi.

Jest ekzekutoi 171 teste të Farmacisë (23 unit, 87 skenar, 36 UI dhe 25 renderim) dhe 175 teste të Ushqyerjes (16 unit, 90 skenar, 36 UI dhe 33 renderim).

| Kontrolli | Exit |
|---|---:|
| npm-ci | 0 |
| ls-all | 0 |
| contracts-check | 0 |
| api-check | 0 |
| contracts-compat | 0 |
| services-digest | 0 |
| digest-check | 0 |
| narrative-check | 0 |
| typecheck | 0 |
| lint-full | 0 |
| expo-lint | 0 |
| test-ci | 0 |
| expo-check | 0 |
| audit | 0 |
| audit-prod | 0 |
| export-android | 0 |
| export-ios | 0 |
| export-web | 0 |
| diff-check | 0 |

| Baza | Suita | Teste | Kaluan | Dështuan | Shtesa në final | Heqje | Regresione |
|---|---:|---:|---:|---:|---:|---:|---:|
| gateD | 84 | 1805 | 1805 | 0 | 377 | 0 | 0 |
| localStart | 86 | 1829 | 1827 | 2 | 353 | 0 | 0 |
| localFinal | 87 | 1849 | 1847 | 2 | 333 | 0 | 0 |
| codexStart | 91 | 2099 | 2097 | 2 | 83 | 0 | 0 |
| final | 94 | 2182 | 2182 | 0 | — | — | — |

Krahasimi përdor skedarin, titullin dhe shumëfishësinë e testit. Suitat pa identitete të parse-uara shënohen veçmas në evidencën JSON. Asnjë identitet i vëzhguar historik nuk u hoq. Provat e vjetra të navigimit u forcuan për 45 operacionet tashmë të disponueshme dhe për kufirin e 25 operacioneve të shtyra.

| Scope | Statements | Branches | Functions | Lines |
|---|---:|---:|---:|---:|
| Global gateD | 88.72% | 84.36% | 84.66% | 91.13% |
| Global localStart | — | — | — | — |
| Global localFinal | 83.46% | 79.82% | 79.11% | 85.63% |
| Global codexStart | 84.42% | 80.25% | 80.84% | 86.76% |
| Global final | 88.85% | 84.35% | 84.89% | 91.44% |
| Final transport | 95.88% | 90.71% | 92.59% | 97.26% |
| Final equipment | 93.89% | 89.54% | 90.00% | 96.79% |
| Final laboratory | 93.95% | 93.05% | 90.80% | 96.68% |
| Final radiology | 94.32% | 92.16% | 90.97% | 97.48% |
| Final pharmacy | 85.89% | 80.66% | 82.93% | 90.08% |
| Final nutrition | 92.86% | 87.16% | 88.77% | 95.86% |
| Final sharedNavigation | 95.52% | 90.77% | 89.36% | 97.69% |

Transporti i përkohshëm ruajti vendosjen Care, ndërsa ai i përhershëm provoi rezervimin ekskluziv. Testet e Pajisjeve, Laboratorit dhe Radiologjisë përdorën regjistrin kanonik dhe provuan kufizimet e pajisjes. Laboratori kërkoi pranimin e versionit efektiv të rezultatit, ndërsa Radiologjia mbajti udhëtimin e kthimit veçmas nga publikimi. Farmacia dhe Ushqyerja provuan kujdestarinë, izolimin spitalor dhe refuzimet e gjendjes. SessionController dhe testet e klientit mbuluan revokimin dhe përgjigjet e vjetruara. [Provat e testimit](TEST_EVIDENCE.md).

Google Chrome 159.0.8154.59 (installed) via playwright-core kaloi 61/61 kontrolle dhe 67/67 nënkontrolle. Evidenca përmban 303 pamje dhe 2160 kërkesa sintetike. Web-i u shërbye nga eksporti zyrtar. Inventari i bajtëve u përputh para dhe pas provave.

| Prova | Statusi | Evidenca |
|---|---|---|
| W50d | PASS | exact=" Version 1 will be accepted. The evidence is read again and verified before sen"; before confirm=0; posts=1; body={"version":12,"handoverVersion":1}; custody=TRANSFERRED; transfer=" Responsibility transfer  Transferred Transferred at 27 Mar 2027, 23:01 (27 Mar 2027, 22:01 UTC) T" |
| W56a | PASS | sent before confirm=0; completion requests=1 status=409; "Not allowed in the current state" shown=true; "Changed by someone else" shown=false |
| W56b | PASS | sent before confirm=0; completion requests=1 status=409; "Nuk lejohet në gjendjen aktuale" shown=true; "U ndryshua nga dikush tjetër" shown=false |
| W57 | PASS | 6 sub-checks: 6 pass, 0 fail, 0 not tested |
| W57a | PASS | request header shown; 4 hospital-services reads, 0 writes |
| W57b | PASS | 5 deep links denied; 0 hospital-services requests |
| W57c | PASS | 8 combinations clean |
| W57d | PASS | creation waits for input; 2 hospital-services reads, 0 writes, 0 page errors |
| W57e | PASS | Independent verifier and named receiver use different sessions. Three commands each sent once with confirmation, version and idempotency. |
| W57f | PASS | Read statuses 500,200; empty screen on retry |
| W58 | PASS | 8 sub-checks: 8 pass, 0 fail, 0 not tested |
| W58a | PASS | request header and eligibility shown; 2 hospital-services reads, 0 writes |
| W58b | PASS | creation waits for input; 0 hospital-services requests, 0 page errors |
| W58c | PASS | 6 deep links denied; 0 hospital-services requests |
| W58d | PASS | 8 combinations clean |
| W58e | PASS | 8 combinations clean |
| W58f | PASS | Separate issue, delivery and receipt with exact authority in two sessions. The room field has an accessible name. |
| W58g | PASS | Prior custody visible; delivery withheld; 0 writes; 0px overflow |
| W58h | PASS | Second context verified=true; 0 service requests after switching |
| W59a | PASS | closure requests=1 status=409; overflow=0px |
| W61 | PASS | 81 contexts; 140 hospital-services requests (9 writes, without Idempotency-Key=0); without Bearer=0; other hospital=0; without X-Request-Id=0; blocked external requests=0; unrouted=0; page errors=0 |

| Platforma | Skedarë | Byte | SHA-256 i inventarit të përmbajtjes |
|---|---:|---:|---|
| android | 31 | 9186119 | 78e4768b31f76f54aafc909bb0ecfcd138c55906f17a9a3b49634c53c08b3bc8 |
| ios | 27 | 7982143 | 3710b3ab5757b56e29f4099d869859d63fee495392a08f5f35ef1371ccea041f |
| web | 521 | 12985803 | 527e7aeaa5da124a44ea5e19c23f027a7bcaf2dbd613ed0bec05c2086a304cb9 |

Skanimi fillestar gjeti emrin e një produkti sintetik në udhëzimin e katalogut në të tre eksportet. Teksti tani referon regjistrimin e miratuar të katalogut. Skanimi i përsëritur për gjurmët e mock-ut, harness-it, bibliotekave të testimit dhe kredencialeve dha zero përputhje. Dy eksportet Hermes përmbajnë shtegun e përkohshëm lokal të përpiluesit, siç u pa edhe në gateRecon2. Eksportet dhe pamjet e plota ruhen me provat jashtë Git.

## Problemet

MOB-EM-12 mbetet PARTIAL. Regjistri shënon kufizimet e kontratës për zbulimin e caktimeve dhe identiteteve të personelit, kërkimet e kufizuara, kuptimet e versioneve dhe rendin e refuzimeve. VoiceOver, TalkBack, pajisjet fizike, PostgreSQL real, autorizimi institucional dhe integrimi i prodhimit mbeten NOT TESTED. [Regjistri i integrimit](INTEGRATION_ISSUE_REGISTER.md).

## Hapi tjetër

P16.09 është gati për autorizim të veçantë të integrimit të 25 operacioneve Communication dhe Realtime bashkë me Testing and Accessibility. P16.10 lidh 542 operacionet me backend-in aktual, P17 përdor NestJS dhe PostgreSQL 18 të izoluar me HTTP/SSE, ndërsa P18 kryen validimin e pavarur të sistemit sipas kritereve të miratuara. [Dorëzimi P16.09](P16_09_HANDOFF.md).
