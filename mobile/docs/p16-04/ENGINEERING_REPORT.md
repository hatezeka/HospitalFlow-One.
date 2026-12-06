# P16.04 — Raport inxhinierik (Ndërfaqja e plotë e pacientit)

Gjendja: **e implementuar dhe e verifikuar me përgjigje sintetike që ndjekin
kontratën, përmes klientit real të tipizuar**. Jo e publikuar (pa commit, pa
push). Nuk ka validim me backend real, Supabase real, pajisje, simulator ose
teknologji ndihmëse. Detajet: [TEST_EVIDENCE.md](TEST_EVIDENCE.md).

## 1. Publikimi i P16.03 dhe SHA në remote
Commit `84535cb6cfc9970bbdf4e16d4a5cadc3b2dda2c3` ("feat(mobile): implement P16.03
secure navigation and application context"), 87 skedarë, të gjithë në `mobile/`.
Push normal në `feature/hospitalflow-one-frontend`; SHA lokale = SHA remote
(rikontrolluar në fund: `84535cb…`).

## 2. Kontrata e përdorur
P07 `974448236df38211f291b32618c1d18f4d2878e2`, `openapi.json` SHA-256
`ad2f634c5d5f983ad70a3d4f4990755c7f8b52d58fda821681a37c9a26b280e4` (76 operacione,
66 shtigje). P11 **nuk është publikuar** në asnjë degë remote, prandaj nuk u bë
sinkronizim. Emri dhe zona kohore e spitalit mungojnë në P07 dhe mbeten "të
padisponueshme".

## 3. Statusi i P16.04
Të 11 operacionet `/patients/me*` janë përdorur. Të gjitha kontrollet kalojnë.
Statuset sipas MOB-PAT janë në pikën 18.

## 4. Ekranet dhe rrugët e mbrojtura
`/patient` (faqja ime), `/patient/profile`, `/patient/assistance`,
`/patient/requests`, `/patient/requests/[requestId]`,
`/patient/encounter/[encounterId]`, `/patient/history`. Një përdorues me vetëm
hapësirën e pacientit e sheh panelin direkt te `/`. `/workspace/patient`
ridrejtohet te `/patient`. Shtigjet që mund të rifillojnë pranojnë vetëm
format fikse dhe një UUID.

## 5. Komponentët e ripërdorur (P16.02)
InfoCard, DetailList, ListRow, CollectionList, FilterChips, RadioGroup,
TextField, MultilineField, NotificationBanner, InlineMessage,
OperationFeedback, StatusBadge, gjendjet Empty/Loading/Error dhe butonat me
mbrojtje nga shtypja e përsëritur. Nuk u shtua asnjë sistem vizual i ri.

## 6. Lidhja me operacionet e API-së së pacientit
Shih [ENDPOINT_INVENTORY.md](ENDPOINT_INVENTORY.md) dhe
[SCREEN_OPERATION_MAPPING.md](SCREEN_OPERATION_MAPPING.md). Çdo trup përgjigjeje
validohet dhe projektohet. Klienti nuk dërgon kurrë ID-në e pacientit dhe nuk
thërret asnjë operacion profesional ose tabelë të vjetër.

## 7. Profili, kontakti, vizita, vendndodhja, ekipi
- **Identitetet:** katër identitete mbahen të ndara: llogaria e hyrjes, profili
  në aplikacion, regjistri i verifikuar dhe kontakti i deklaruar. Identiteti
  ligjor nuk ndryshohet.
- **Kontakti:** përdor `expectedVersion` dhe dërgon vetëm fushat e ndryshuara;
  një fushë e munguar ruhet, `null` e fshin. Ka konflikt versioni (drafti
  ruhet) dhe rezultat të panjohur (ruajtja bllokohet derisa të verifikohet).
  Kontakti shënohet qartë si "i paverifikuar nga spitali".
- **Vizita:** shfaqen vetëm vizitat aktuale. Nëse ka disa, asnjë nuk zgjidhet
  në heshtje.
- **Vendndodhja:** vetëm referenca; mungesa e vendndodhjes është gjendje më
  vete.
- **Ekipi:** vetëm `duty` dhe data e fillimit, pa emra.

## 8. Krijimi i kërkesës për ndihmë dhe ecuria
- **Krijimi:** një Idempotency-Key për çdo kërkesë logjike. I njëjti çelës
  ripërdoret vetëm për të njëjtin payload; nuk ka ripërpjekje automatike.
- **Rezultat i panjohur:** forma bllokohet. Patienti mund vetëm të ridërgojë
  të njëjtën kërkesë ose të kontrollojë kërkesat.
- **Teksti:** thotë "u regjistrua", jo "u pranua". Ekrani sqaron se nuk është
  thirrje urgjence.
- **Ecuria:** shfaq numëratorët ashtu siç i raporton serveri, pa kohë të
  parashikuar. Statusi i panjohur shfaqet si "i panjohur". Kur ecuria jep 404,
  përdoret pamja bazë e kërkesës.

## 9. Historiku dhe faqosja
`useCursorPagination` me kursor opak, "ngarko më shumë" të qartë, filtër
statusi në server, rifreskim dhe ripërpjekje vetëm me veprim. Historiku
shënohet si "jo kartelë mjekësore".

## 10. Dëshmi për autorizimin dhe privatësinë
- **Hyrja e refuzuar:** ekrani i refuzuar nuk bën asnjë kërkesë. U gjet dhe u
  rregullua një defekt (skenari G).
- **Veprimet:** veprimet pa kod nuk shfaqen. Një 403 jep gabim pa të dhëna.
- **Ruajtja:** asnjë e dhënë pacienti në preferenca ose në ruajtjen e
  shfletuesit.
- **Ndërrimi i spitalit:** përgjigjet e vona të spitalit të mëparshëm hidhen
  poshtë (test me përgjigje të mbajtur).
- **Gjetja F-01:** kodet `workflow.request.*.self/create` hapin edhe
  operacionet `/workflow/requests*`, prandaj shfaqet edhe hapësira "Detyrat e
  punës". Nuk u ndryshua; i kalon P16.06.

## 11. Korrigjimi i hosteve të rezervuara dhe testet
`host-policy.ts` i përbashkët për Supabase dhe API:
- normalizim: shkronja të vogla dhe heqje e pikës fundore; etiketat bosh
  refuzohen;
- loopback: 127/8, `[::1]`, IPv6 i mapuar dhe `*.localhost`;
- adresat `0.0.0.0` dhe `[::]`;
- domenet e rezervuara me të gjitha nëndomenet.

Përjashtimet për zhvillim dhe refuzimi i çelësave të privilegjuar ruhen. Ka
42 teste. Ky nuk është mbrojtje SSRF.

## 12. Pamjet e ekranit
14 pamje reale në [screenshots/](screenshots/): sq/en, të çelëta/të errëta,
390 dhe 320 px, nga ekzekutimi sintetik në web (22/22).

## 13. Inventari dhe rezultatet e testeve
560 teste në 39 suita, të gjitha kalojnë. Të 452 testet bazë janë të
pandryshuara (përfshirë 303 nga P16.02). Ka 108 teste të reja: 42 skenarë
A–H, 42 për hostet (skenari I) dhe 24 njësi.

## 14. Mbulimi para dhe pas
| Masa | Para | Pas |
|---|---|---|
| Statements | 94.59 % | 95.24 % |
| Branches | 90.58 % | 90.90 % |
| Functions | 92.48 % | 93.73 % |
| Lines | 97.27 % | 97.34 % |

## 15. Siguria e varësive
Nuk u ndryshua asnjë varësi. `npm audit` dhe `npm audit --omit=dev` japin 0
dobësi. Nuk u përdor `npm audit fix --force`.

## 16. Eksportet
- android: 6.3 MB
- ios: 5.1 MB
- web: 4.6 MB

Të treja dalin me kod 0. Kërkimi në bundle gjen 0 shenja të ndaluara; kontrolli
pozitiv `patients/me` u gjet.

## 17. Komandat dhe kodet e daljes
Të 16 hapat e gatit dalin me 0. Web-i i pacientit: 22/22; ri-ekzekutimi i
P16.03: 24/24; `git diff --check`: 0. Tabela e plotë është në TEST_EVIDENCE.

## 18. Matrica MOB-PAT
| ID | Implementimi | Dëshmia | Statusi | Kufizimi |
|---|---|---|---|---|
| 01 | Mbi 84535cb; bazat ruhen | 452/452, 24/24 | PASS | — |
| 02 | Rrugët `/patient`, porta | Skenarët A, G | PASS | F-01 |
| 03 | `PatientHomeScreen` | A, B, web | PASS | — |
| 04 | Profili (op. 1) | C, web | PASS | — |
| 05 | Kontakti (op. 2, 3) | C, web | PASS | Pa verifikim nga spitali (sipas kontratës) |
| 06 | Vizita aktuale (op. 4) | A, B | PASS | — |
| 07 | Vendndodhja (op. 5) | A, B | PASS | Pa emra (nuk publikohen) |
| 08 | Ekipi (op. 6) | A | PASS | Vetëm `duty` |
| 09 | Krijimi (op. 11) | D, web | PASS | — |
| 10 | Idempotenca | D, njësi, web | PASS | — |
| 11 | Ecuria (op. 9, 10) | E, web | PASS | Pa ETA (nuk ekziston) |
| 12 | Historiku (op. 7, 8) | F, web | PASS | — |
| 13 | Gjendjet | B–F | PASS | — |
| 14 | Privatësia | G, H, web | PASS | Pa pajisje reale |
| 15 | Konteksti dhe lejet | G, H | PASS | Serveri vendos |
| 16 | One Click, komponentët | A, D | PASS | — |
| 17 | sq/en, a11y | Lloji i çelësave, web | PASS (inxhinierik) | Pa rishikim nga folës amtarë ose lexues ekrani; formati i datës sq varet nga `Intl` |
| 18 | Hostet e rezervuara | 42 teste | PASS | Jo SSRF |
| 19 | Regresioni, kontrata, eksportet | Gati 16/16 | PASS | Pa backend real |
| 20 | Izolimi, dokumentet, handoff | `git status` | PASS | Pa commit (kërkohet autorizim) |

## 19. Skedarët e krijuar dhe të ndryshuar (të gjithë në `mobile/`)
- **Të ndryshuar (8):**
  - `src/app/(app)/index.tsx`, `src/app/(app)/workspace/[area].tsx`
  - `src/config/api-config.ts`, `src/config/supabase-config.ts`
  - `src/localization/resources/en.ts`, `src/localization/resources/sq.ts` (122 çelësa `patient.*` për secilën)
  - `src/navigation/route-targets.ts`, `src/navigation/screens/WorkspaceScreens.tsx`
- **Të rinj:**
  - `src/features/patient/*`: 7 module, 7 ekrane, 2 teste
  - `src/app/(app)/patient/*`: 7 rrugë
  - `src/config/host-policy.ts` dhe testi i tij
  - `src/test-utils/patient-backend.ts`
  - `docs/p16-04/*`: 13 dokumente, 14 pamje ekrani

## 20. Kufizimet
- Asnjë backend real, Supabase real, pajisje ose simulator.
- Asnjë lexues ekrani dhe asnjë rishikim nga folës amtarë.
- Emri dhe zona kohore e spitalit nuk publikohen; ora shfaqet si ora e
  pajisjes.
- Emrat e vendeve nuk publikohen.
- Gjetja F-01 mbetet e hapur.
- Terminet dhe pastrimi (P16.06) dhe ushqyerja (P16.08) janë vetëm pika
  zgjerimi.
- P11 nuk është publikuar.

## 21. Statusi i Git
- **Dega:** `feature/hospitalflow-one-frontend`.
- **HEAD:** `84535cb` = remote.
- **Ndryshimet:** 8 skedarë të ndryshuar dhe skedarë të rinj të pa-staged,
  vetëm në `mobile/`; asgjë e staged.
- **Pa ndryshime:** jashtë `mobile/` dhe në VERITRACE (0).
- Pa commit dhe pa push të P16.04.

## 22. Gatishmëria për P16.05
Teknikisht gati: modelet, mock-u i backend-it dhe porta janë të ripërdorshme
(shih [P16_05_HANDOFF.md](P16_05_HANDOFF.md)). **P16.05 nuk ka filluar** dhe
kërkon autorizim të qartë. Publikimi i P16.04 kërkon autorizim të veçantë.
