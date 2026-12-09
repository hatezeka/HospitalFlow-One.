# Kualifikimi native dhe push

## Nivelet e provës

TypeScript kualifikon burimin. Eksportet Android/iOS kualifikojnë paketimin e JavaScript dhe aseteve me Hermes. Një APK/IPA, instalimi dhe ekzekutimi në pajisje kërkojnë evidencat e tyre. Chrome ushtron Fetch me SSE real në loopback për Web. Jest ushtron tranzicionet AppState me kohë deterministe. Në këtë stacion Windows nuk u gjet `adb` në PATH ose në vendndodhjen e zakonshme të Android SDK. Nuk kishte pajisje fizike ose mjedis të autorizuar macOS/iOS. Build-i native, instalimi, VoiceOver, TalkBack, tastiera native, shkallëzimi i tekstit nga OS dhe pezullimi real nga OS janë **NOT TESTED**.

## Procedurë e riprodhueshme në pajisje

1. Fikso commit-in bazë dhe manifestin e skedarëve të P16.09-B. Regjistro modelin, versionin e OS-it, versionin e Expo SDK dhe identitetin e build-it. Përdor vetëm identitete sintetike. Konfiguro URL të miratuara TLS për simuluesit e autentikimit dhe API-së që pajisja mund t'i arrijë. Përdor një certifikatë të besuar nga pajisja dhe mos çaktivizo TLS. Mos përdor Supabase-in real.
2. Nga `mobile/` ekzekuto `npm ci`. Në një kopje të izoluar për build, përdor `npx expo run:android --device` me Android SDK/ADB dhe pajisje të autorizuar. Për iOS përdor një Mac me Xcode dhe `npx expo run:ios --device` me profil zhvillimi të miratuar. Regjistro nga build-i dhe nga pajisja identitetin e instalimit. Ruaj çdo gjenerim native në kopjen e izoluar.
3. Hyr me aktorin sintetik të autorizuar. Kontrollo badge-in dhe inbox-in. Hape një njoftim, verifiko gjendjen e palexuar deri te komanda e leximit dhe kontrollo ndarjen nga konfirmimi. Provo deep link të paprovuar dhe verifiko zero kërkesa për burimin e mbrojtur. Provo kalimin në spitalin tjetër dhe verifiko se inbox-i e kursori i mëparshëm zhduken.
4. Me një stream aktiv, dërgo aplikacionin në sfond, fik rrjetin, riktheje dhe pastaj ndiz rrjetin. Kontrollo statuset me tekst dhe që rikthimi hap vetëm një stream pas riverifikimit. Publiko një invalidim sintetik gjatë pezullimit. Kontrollo numëruesin pas rikthimit. Përsërite me sesion të skaduar, anëtarësi të hequr, logout dhe ndërprerje/nisje të procesit. Regjistro vetëm request ID dhe statuset e pastruara.
5. Në shqip dhe anglisht, me dritë dhe errësirë, përdor TalkBack ose VoiceOver dhe madhësinë e paracaktuar plus madhësinë e madhe të tekstit. Verifiko rendin e fokusit, njoftimin e statusit, kontrastin, mbështjelljen e etiketave, safe-area, objektivat e prekjeve dhe tastierën mbi formularët e bisedës. Kontrollo që anulimi dhe konfirmimi janë të dallueshëm dhe prekjet e dyfishta nuk përsërisin shkrimin. Regjistro rezultatin për rrjedhë e platformë.

## Push dhe Expo

Fixture-t P15 provojnë regjistrimin, preferencat, pronësinë, revokimin dhe statusin PENDING/VERIFIED/REVOKED. Regjistrimi i një reference opake nuk provon dorëzim. Aktivizimi vendor i lejeve, token-at e ofruesit, prova e zotërimit, rotacioni, pastrimi gjatë logout sipas politikës, routing nga tap dhe dorëzimi real kërkojnë P17 ose një autorizim të veçantë të ofruesit. P15 worker është kufiri i dërgimit. Backend, APNs/FCM dhe kredencialet e testit mungojnë në këtë paketë. Push real është **BLOCKED**.

Raporti i publikuar P16.09-A regjistron 15 rekomandime online. Matrica e SDK 58 të instaluar përdor React Native 0.88.1. Matrica online rekomandon 0.88.2. Paketa ruan të njëjtat varësi. Kualifikimi vendor në pajisje do të japë evidencën për çdo ndryshim të koordinuar brenda SDK 58. Kufizimi Windows i shtegut të Hermes mbetet i regjistruar.

[Raporti Expo](../EXPO_ONLINE_QUALIFICATION.md) · [Rregullat e worker-it P15](../../../contracts/narrative/P15-9e1367c/docs/architecture/notification-worker-runtime.md)
