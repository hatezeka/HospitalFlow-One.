# SECURITY_MODEL — SMART (threat model)

## Kufijtë ekzistues (ruhen)
- Autorizimi bëhet vetëm në server: RLS në çdo tabelë + RPC `SECURITY DEFINER` me `_m5_kerko_rolin` (roli, licenca e Odës, llogaria aktive) dhe `_m11_qasja` (anëtarësia në ekipin e kujdesit të hospitalizimit).
- Aplikacioni mobil përdor vetëm çelësin publik (anon/publishable). Asnjë `service_role` në mobile.
- Vetëm të dhëna sintetike në projektin prove; DEMO e etiketuar.
- Push: tekst i përgjithshëm (pa emra, dhoma, të dhëna klinike); njoftimi mbart vetëm llojin dhe id-në; serveri vendos qasjen kur hapet.
- QR: kod i rastësishëm pa kuptim; skanimi nuk jep qasje, vetëm identifikon objektin për serverin.
- Auditimi: historitë e statuseve, `auditimi_admin` (vetëm shtim).

## Kërcënimet për funksionalitetet e reja

| Kërcënimi | Funksionaliteti | Masa |
|---|---|---|
| Qasje në pacient jashtë ekipit | Workspace, rounds, kamera | Çdo RPC e re thërret `_m11_qasja`; teste negative (përdorues pa ekip → 42501) |
| Ngritje privilegji / ndryshim statusi nga klienti | Radha, detyrat | Pa `UPDATE` direkt; vetëm RPC me kontroll tranzicioni |
| Pranim i dyfishtë / gara | Radha e unifikuar, detyrat | `UPDATE ... WHERE statusi = ...` atomik; test me dy aktorë |
| Klikime të përsëritura | Të gjitha veprimet | `usePressGuard` + çelës idempotence në server |
| Ndryshim i raportit të miratuar | Raporti | Raporti i konfirmuar mbetet i pandryshueshëm (trigger); korrigjimi = raport i ri |
| Tekst i gjeneruar i ruajtur si final | Zëri / templates | Statusi DRAFT derisa mjeku të konfirmojë; konfirmimi kërkon autorin |
| Rrjedhje e audios ose e tekstit klinik | Zëri | Pa shërbim të jashtëm pa G1; audio nuk ruhet |
| Foto klinike publike ose në galeri | Kamera | Bucket privat, URL të nënshkruara me afat, pa ruajtje në galeri, pa EXIF, auditim i qasjes |
| Të dhëna klinike në lock screen | Push | Tekst i përgjithshëm (ekziston) |
| Gjurmim i stafit | Lokacioni | Vetëm vend i zgjedhur me dorë, me afat, i ndalueshëm; pa GPS/BLE |
| Draft offline i lexueshëm nga të tjerë | Offline | Enkriptim (`expo-secure-store` për çelësin), fshirje në dalje, riverifikim para dërgimit |
| Llogari e çaktivizuar ose licencë e skaduar gjatë përdorimit | Të gjitha | Serveri refuzon menjëherë (M22–M23); aplikacioni rilexon rolin në foreground |
| Logje me të dhëna sensitive | Të gjitha | Pa `console.log` të të dhënave klinike; mesazhet e gabimit pa PII |

## Matrica e lejeve për operacionet e reja (propozim)

| Operacioni | DOCTOR | NURSE | HEAD_NURSE | CLEANER | PATIENT | ADMIN |
|---|---|---|---|---|---|---|
| `mjeku_kreu()` | ✓ (vetë) | | | | | |
| `infermierja_kreu()` / `radha_ime()` | | ✓ (vetë) | ✓ (vetë + repart) | | | |
| Fillo detyrën (`NE_PROGRES`) | | ✓ (i caktuari) | ✓ | | | |
| Vizita e repartit | ✓ (ekipi) | lexim (ekipi) | lexim | | | |
| Korrigjimi i shenjave vitale | | ✓ (autori) | ✓ | | | |
| Checklist operative | ✓ | ✓ | ✓ | ✓ (pastrimi) | | konfigurim |
| Ndarja e vendit me infermieren | ✓ | ✓ | ✓ | | | |
