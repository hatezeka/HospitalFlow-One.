# Autentikimi

Gateway i auth-it ruan storage të sigurt. SessionController restauron dhe riverifikon token-in dhe përdor API-në për profil, anëtarësi, spital dhe leje. Konteksti i vjetër anulohet dhe payload-et e vjetra nuk rikthejnë autorizim. Transportet presin të njëjtin accessor të token-it dhe dështojnë pa token. Mungesa e konfigurimit paraqitet në ekranin ekzistues të konfigurimit. Testet dhe Chrome përdorin identitete sintetike.
