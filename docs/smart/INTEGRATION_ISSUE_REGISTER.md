# INTEGRATION_ISSUE_REGISTER — SMART

| ID | Problemi | Ndikimi | Propozimi |
|---|---|---|---|
| I-01 | Specifikimi supozon NestJS/REST/OpenAPI/SSE; aplikacioni përdor Supabase RPC + Realtime | Rrezik backend-i të dytë | Implementim vetëm në Supabase; NestJS mbetet skelet (AGENTS.md) |
| I-02 | Nuk ka institucione / anëtarësi | Testet 16 dhe 20 pa objekt | Zëvendësim: ekipi i kujdesit, reparti, çaktivizimi, licenca |
| I-03 | "Clinic Pilot 1.0" nuk ekziston në këtë repository | Kufiri i paqartë | Kufiri = të dhëna sintetike + prove + DEMO + pa publikim pa miratim |
| I-04 | Mikrofoni i bllokuar (M20) | Zëri nuk mund të ndërtohet | Porta G1 |
| I-05 | Pa katalog barnash/diagnozash (M15) | 3.4 i bllokuar | Porta G2 |
| I-06 | Pa model turnesh | "Turni aktual", handover sipas turnit | Porta G4 |
| I-07 | Pa modul transporti | 4.10 | Zgjerim i shoqërimit (M13) |
| I-08 | NFC dhe shkurtoret kërkojnë paketa native + development build i ri | SMART-05 | EAS Build (cloud, me miratim) |
| I-09 | Pa build iOS / llogari Apple Developer | Testimi iOS fizik | BLOCKED; shënohet Not Tested |
| I-10 | Pa burim laboratori / dokumentesh | 3.2 pjesërisht | BLOCKED; seksioni nuk shfaqet |
| I-11 | Branch-i i propozuar nuk ekzistonte | Ku punohet | **Zgjidhur 17.12.2026:** u krijua lokalisht nga `b5486c9` me miratimin e përdoruesit; pa push |
| I-12 | PR #4 (branch-i im → branch-i i Erzës) është i hapur | Commit-et e reja hyjnë në PR | Nëse punohet në branch të ri, PR i veçantë |
| I-13 | M22–M23 nuk janë publikuar ende | Versioni publik ndryshon nga kodi | Publikim vetëm me miratim |
| I-14 | `admin_pasqyra` (M23) numëron si "I zënë" vetëm `I_ZENE`, jo `NE_VIZITE` / `NE_KONSULTIM` | Numri te paneli i administratorit është më i ulët | Përditësim i `admin_pasqyra` në një migrim të ardhshëm |
| I-15 | Testi `kufijteEDites` supozon ditë 24-orëshe | Mund të dështojë në ditën e ndryshimit të orës (DST) | Pranohet për tani; rregullohet nëse CI ekzekutohet atë ditë |
