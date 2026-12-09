# P16.09-A — Kualifikimi për publikim

Baza `9d8dccee6c69a2798c467fdd641f3a8c77c3ddca`, tree `d232a19e8c3547333b36b92df11d446dae9b3658`, përputhej me degën e autorizuar në GitHub. Arkivi i mëparshëm me 61 skedarë dhe nëntë artefakte evidence u verifikua nga një ekstraktim i ri. Kontrata P15 `9e1367c354eef3c311c0309e201d75d068f2e3c6` dhe skedarët e varësive përputhen me bazën.

## Funksionaliteti dhe korrigjimet

- Inventari i P15 përputhet me kontratën dhe digest-in e pin-uar. Jest dhe Chrome mbulojnë 25 operacionet, përfshirë 24 JSON dhe një SSE. Gjurmimi `traceOwnCommunicationNotification` ishte operacioni i vetëm pa provë Chrome në kualifikimin e mëparshëm. W63 e ushtron tani, dhe W69 kërkon 25 operacione reale në logun e kërkesave sintetike.
- W70 ushtron transportin Web të aplikacionit përmes HTTP real në loopback. Testi ridrejton vetëm URL-në e fixture-it SSE dhe delegon te Fetch real. Serveri verifikon bearer-in sintetik, spitalin, Accept, request ID dhe mungesën e parametrave query. Dërgon UTF-8 në pjesë dhe mban lidhjen hapur gjatë rifreskimit. Testi verifikon përditësimin e inbox-it përpara EOF, Last-Event-ID identik pas rilidhjes, cursor-in bosh në kontekstin tjetër dhe anulimin gjatë ndërrimit të spitalit dhe daljes nga sesioni.
- Koordinatori shfaq ndërprerjen menjëherë në EOF ose kur lidhja anulohet. Një rakordim i fundit mund të ruajë cursor-in e zbatuar, ndërsa statusi mbetet i shkëputur. Testi i ri vonon rakordimin përtej EOF. Provat e tjera mbulojnë dekodimin bajt pas bajti, heartbeat, retry, kufijtë e parser-it, 401/403, 429 dhe Retry-After, CURSOR_INVALID, dublikatat dhe ruajtjen e cursor-it vetëm pas rafreskimit të suksesshëm. Sesioni dhe provat e navigimit mbulojnë izolimin e anëtarësisë dhe anulimin e gjeneratës.
- Regresioni i autorizimit, D-10 dhe skenarët ndërmjet domeneve mbulojnë pronësinë personale, spitalin, bisedat, pjesëmarrësit e hequr, revokimin, endpoint-et, auditin dhe metrikat. Ripërsëritja me idempotencë ruan çelësin dhe payload-in origjinal. Konfirmimi i njoftimit dhe ai i mesazhit nuk përmbushin përgjegjësitë klinike ose operative. W61 ruan provën e D-9 me zero gabime të pakapura të faqes. INT-22, INT-49 dhe D-8 mbeten në regresionin historik.

[Inventari](OPERATION_INVENTORY.json) · [Harta e pronësisë](SCREEN_OPERATION_MAPPING.md) · [Pranimi](ACCEPTANCE_CRITERIA.md)

## Ekzekutimi i gate-it

`CI=1 EXPO_NO_DOTENV=1 GATE=p1609a-qualification-20261209-02 bash tools/validation/gate.sh`. Komandat e tabelës së mëparshme u ekzekutuan sërish. Të 20 daljet janë 0:

```
npm-ci 0
ls-all 0
contracts-check 0
api-check 0
contracts-compat 0
services-digest 0
digest-check 0
communication-digest 0
narrative-check 0
typecheck 0
lint-full 0
expo-lint 0
test-ci 0
expo-check 0
audit 0
audit-prod 0
export-android 0
export-ios 0
export-web 0
diff-check 0
```

- Jest 2 224/2 224 në 98/98 suita. Krahasimi sipas shtegut, titullit, statusit dhe numrit të përsëritjeve ruajti 2 182 rastet e P16.08 dhe konfirmoi 42 raste të shtuara. Mbulimi është 88.44% statements, 83.81% branches, 84.70% functions dhe 91.13% lines. Ekzekutimi paralel dha paralajmërim për mbylljen e një worker-i. Diagnostikimi i fokusuar me `--detectOpenHandles` doli 0, me 95 teste në 7 suita dhe pa burime të hapura të raportuara. Të dy auditimet raportuan 0 dobësi.
- Chrome 70/70 dhe 67/67 nënkontrolle. Të gjitha kontrollet e kaluara historike mbetën të kaluara. Të dyja locale-t kanë të njëjtat 102 çelësa jo bosh. Nuk u gjetën marker-at e fixture-ve Communication në JS/HTML/Hermes të eksporteve. `git fsck --no-dangling` doli 0.
- SHA-256 e inventarit të skedarëve të eksportit para dhe pas Chrome përputhet me `a42d2e63a462842fae889516866450d347d0cc72abecdcb99d0e14ed93f4abba`. Web ka 530 skedarë dhe digest `35641300825a5adc34e0a5a2b50eadef89c089dfada88a2895b1c27ce13bc5dc`. Android ka 31 skedarë dhe digest `a7f39aba7b6607298a1eac89dcd434263b368beeb773fe587bf117972de1563a`. iOS ka 27 skedarë dhe digest `c4fc0309745167e3952c034871114ff8bb448cb38e808397cab029c31ca83ce3`.
- Kontrolli online `EXPO_NO_DOTENV=1 CI=1 npx --no-install expo install --check` doli 1. Matrica online përfshin tashmë edhe `react-native`, gjithsej 15 rekomandime. Të gjitha versionet e instaluara përputhen me linjën e matricës së instaluar SDK 58. Vendimi për pranim vendas mbështetet te lockfile-i i pandryshuar, eksportet dhe provat e runtime-it Web. [Kualifikimi dhe propozimi për Expo](EXPO_ONLINE_QUALIFICATION.md)

## Kufijtë dhe dorëzimi

Pajisjet fizike, VoiceOver, TalkBack, push real dhe shërbimet reale mbeten NOT TESTED. Kufizimi i shtegut lokal Hermes dhe çështjet e hapura MOB-EM-12, MOB-PH-12, INT-59, INT-70 dhe INT-81 ruhen. Arkivi, manifesti, rezultatet dhe prova e Git ruhen në dosjen e jashtme të backup-eve. [P16.09-B](P16_09_B_HANDOFF.md) · [Regjistri i çështjeve](INTEGRATION_ISSUE_REGISTER.md)
