# P16.09-B — Kërkesat, implementimi dhe pranimi

Fusha autoritative vjen nga [dorëzimi P16.09-A](../P16_09_B_HANDOFF.md), [dorëzimi P16.08](../../p16-08/P16_09_HANDOFF.md), kontratat P15 dhe autorizimi për P16.09-B. Paketa mbulon Testing and Accessibility, ciklin e frontend-it dhe kualifikimin sintetik. Lidhja e 542 operacioneve, ekzekutimi real i worker-it, autorizimi klinik dhe produkti First Experience & Discovery kanë dorëzime të veçanta.

| Kërkesa dhe burimi | Vendndodhja | Evidenca | Statusi dhe kufiri |
| --- | --- | --- | --- |
| Identiteti dhe izolimi Git, §1–3 dhe §20 | HEAD, lockfile, mobile/contracts | SHA lokale/remote, gjashtë degë të mbrojtura, shtatë kontrolle kontratash, fsck | PASS |
| 25 operacione dhe navigim i autorizuar, P15 dhe §4–5 | Moduli Communication, klienti i tipizuar | Digest 24 JSON + 1 SSE, W62–W70, skenarët pozitivë dhe negativë Jest | PASS sintetik |
| Rrjedhat ndërmjet domeneve, §5 dhe P15 | communication-domain.test.ts, katalogu P15 | 14 projeksione sintetike, verifikim Laboratory/Radiology para dhe pas konfirmimit | PASS për fixture-t. Integrimi real mbetet P17. |
| Gjendjet loading, empty, error dhe feedback, §6, §9 | CommunicationShared dhe modulet e ekranit | Regresioni Jest i ekranit, Chrome W63–W68, W71 | PASS lokal |
| Pezullimi dhe riverifikimi i sesionit në foreground, §6–7 | realtime-foreground.ts, CommunicationProvider, SessionController | Testet e tranzicionit dhe W71 me socket real | PASS për logjikën dhe Web. Ekzekutimi native fizik mbetet NOT TESTED. |
| Rilidhja, cursor-i, revokimi dhe ndërrimi i kontekstit, P15 § Realtime | realtime-coordinator.ts dhe sesioni | W67, W70, W71, skadimi/403/429/invalid cursor në Jest | PASS sintetik |
| Deduplikimi, kufiri i leximit dhe rezultatet e vjetra, §7 | sse-parser.ts, realtime-foreground.ts | Parser bajt pas bajti, kufiri i batch-it, rikthime të vjetra, regresioni EOF | PASS lokalisht |
| Preferenca, endpoint-i dhe revokimi, §8 dhe P15 | SettingsPanels, communication-api.ts | W64, provat e pronësisë dhe mutacioneve | PASS sintetik |
| Push fizik, permission dhe routing nga tap, §8 dhe worker P15 | Dorëzimi i provider-it | Fixture-t provojnë vetëm kontratën e endpoint-it | BLOCKED. Kërkon ofrues të miratuar, backend dhe pajisje. |
| Gjuhët, temat, 320/390 px, touch targets dhe tastiera Web, §9 dhe §13 | Design System dhe Communication | W68/W72, 103 çelësa identikë për gjuhë, tokenët e kontrastit | PASS në Web dhe teste automatike |
| Njoftimi i statusit me tekst, §9 | CommunicationShared dhe resources SQ/EN | W71 konfirmon statusin dhe aria-live polite | PASS në Web |
| VoiceOver, TalkBack, madhësi teksti OS, fokus e tastierë native, §9 dhe §14 | Procedura e pajisjeve | SafeAreaView dhe kontrollet automatike ekzistuese | NOT TESTED në hardware |
| D-10, izolimi, përgjigjet e gabuara dhe deep link, §11 | Klienti dhe testet e autorizimit | Rrjedhat negative W62–W70, regresioni Jest dhe skanimi i eksporteve | PASS sintetik |
| Varësitë dhe siguria, §10 dhe §16 | SDK 58 dhe lockfile i trashëguar | npm ci, inventari, Expo offline, dy auditime 0 dobësi | PASS gate. 15 rekomandimet online mbeten të dokumentuara. |
| Regresioni, inventari dhe coverage, §12–13, §16 | Gate dhe Chrome | 2 228 teste, 2 224 identitete të ruajtura, 72 kontrolle dhe 67 nënkontrolle | PASS |
| Eksportet dhe integriteti i bajteve, §13 dhe §16 | Expo export Android/iOS/Web | Tre eksporte, lista SHA-256 para/pas Chrome | PASS për eksport. APK/IPA dhe instalimi mbeten NOT TESTED. |
| Recovery, §18 | Arkivi i jashtëm P1609B-FINAL | Ekstraktim i izoluar, SHA-256 për skedar dhe arkiv | Shih manifestin dhe provën e rikuperimit. |
| P16.10 dhe propozimi i produktit, §15, §19–20 | Dokumentet e dorëzimit | Kufijtë e fazave dhe propozimi për miratim | PASS për dokumentimin |

[Rezultatet dhe komandat](ENGINEERING_REPORT.md) · [Pajisjet dhe push](NATIVE_AND_PUSH.md) · [Integrimi](REALTIME_AND_INTEGRATION.md) · [Dorëzimi](P16_10_HANDOFF.md)
