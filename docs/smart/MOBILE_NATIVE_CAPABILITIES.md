# MOBILE_NATIVE_CAPABILITIES

| Aftësia | Sot | SMART | Kërkon build të ri native? | Testimi |
|---|---|---|---|---|
| Push (`expo-notifications`) | dërguar → prekur → hapet ekrani pas kontrollit të serverit | + "i lexuar"; njoftime për detyrat e mbyllura dhe dhomën gati | Jo | Android fizik |
| Biometria (`expo-local-authentication`) | rihapja pas 30 s | riautentikim para konfirmimit të raportit (opsional) | Jo | Android fizik |
| Haptics (`expo-haptics`) | butonat kryesorë | skanimi i suksesshëm, gabimet | Jo | Android fizik |
| Kamera (`expo-camera`) | QR | QR shtrati/byzylyku; kamera klinike pas G3 | Jo | Android fizik |
| Mikrofoni / STT | i bllokuar | pas G1 | **Po** (leje + paketë native) | Android fizik |
| NFC | — | lexim i kodit publik | **Po** (`react-native-nfc-manager`) | Android fizik me NFC |
| Shkurtoret | — | mjeku: raport, konsultime, vizitat; infermierja: detyrat, skano, ndihmë, pastrim | **Po** | Android fizik |
| Offline | banner, pa radhë | drafte teksti të enkriptuara pas G6 | Jo | Android fizik |
| Lifecycle | Realtime rilidhet, rifreskim në foreground | + riverifikimi i rolit, licencës dhe llogarisë | Jo | Android fizik |

Ndryshimet në JS shkojnë me EAS Update (me miratim). Paketat native kërkojnë EAS Build të ri dhe instalim të ri të APK-së (cloud, me miratim). iOS: pa build dhe pa llogari Apple Developer, ndaj BLOCKED për testim fizik.
