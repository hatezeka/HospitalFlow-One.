# Kualifikimi online i Expo-s

Komanda shtesë `EXPO_NO_DOTENV=1 CI=1 npx --no-install expo install --check` krahason varësitë e instaluara me matricën online të versioneve të rekomanduara për SDK 58. Raporti i plotë i komandës ruhet te `expo-check-online.log` dhe kodi i daljes te `expo-check-online.exit`.

| Paketa | E instaluar | Matrica lokale Expo | Rekomandimi online | Fusha për verifikim me përditësimin |
| --- | --- | --- | --- | --- |
| @expo/ui | 58.0.27 | ~58.0.27 | ~58.1.1 | Komponentët native të UI-së |
| expo | 58.0.23 | Baza SDK 58.0.23 | ~58.1.2 | Runtime dhe toolchain Expo, përfshirë expo/fetch |
| expo-constants | 58.0.15 | ~58.0.15 | ~58.0.16 | Metadata dhe konfigurimi i runtime-it |
| expo-font | 58.0.11 | ~58.0.11 | ~58.0.12 | Ngarkimi dhe shfaqja e fonteve |
| expo-glass-effect | 58.0.5 | ~58.0.5 | ~58.0.6 | Paraqitja native iOS |
| expo-image | 58.0.18 | ~58.0.18 | ~58.0.19 | Ngarkimi dhe shfaqja e imazheve |
| expo-linking | 58.0.16 | ~58.0.16 | ~58.0.17 | Deep links dhe hapja e aplikacionit |
| expo-router | 58.0.30 | ~58.0.30 | ~58.0.35 | Navigimi, konteksti dhe SSR/Web |
| expo-secure-store | 58.0.3 | ~58.0.2 | ~58.0.4 | Ruajtja native e sesionit |
| expo-splash-screen | 58.0.13 | ~58.0.13 | ~58.0.15 | Nisja native dhe splash screen |
| expo-sqlite | 58.0.15 | ~58.0.15 | ~58.0.18 | Runtime dhe lidhja SQLite |
| expo-status-bar | 58.0.5 | ~58.0.4 | ~58.0.6 | Status bar dhe temat native |
| expo-web-browser | 58.0.7 | ~58.0.7 | ~58.1.0 | Rrjedhat që përdorin browser-in e sistemit |
| react-native | 0.88.1 | 0.88.1 | 0.88.2 | Runtime native, Hermes, navigim dhe SSE në pajisje |
| react-native-screens | 4.30.1 | ~4.30.1 | ~4.31.0 | Stack-et native dhe cikli i navigimit |

Ekzekutimi fillestar raportoi 14 rekomandime. Ekzekutimi final doli 1 dhe raportoi 15, duke shtuar vetëm react-native. Të 15 versionet janë brenda linjave të përputhshme të SDK-së së instaluar, ndërsa kontrolli online rekomandon versione më të reja. Kontrolli raporton diferencën e matricave dhe nuk jep diagnozë defekti apo një arsye specifike nga changelog-u për secilën paketë. `mobile/package.json` dhe `mobile/package-lock.json` janë identikë me P16.08. Burimet e versioneve janë lockfile-i, `node_modules/expo/bundledNativeModules.json` dhe përgjigjja e kontrollit online.

Klasifikimi është rekomandim i trashëguar për harmonizim me matricën online. Evidenca e pranimit vendas vjen nga `npm ci`, auditimet, eksportet Android/iOS/Web, regresioni i navigimit dhe prova Web e transportit. Verifikimi i runtime-it në pajisje fizike mbetet për P16.09-B. Propozimi është një përditësim i koordinuar brenda SDK 58, me autorizim të veçantë për lockfile-in, krahasim të shënimeve të release-it, testim të sesionit, deep links, SSR dhe `expo/fetch` në pajisje, pastaj ekzekutim të plotë të gate-it dhe Chrome.

[Rezultatet e ekzekutimit](TEST_EVIDENCE.md)
