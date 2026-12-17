# ACCEPTANCE_CRITERIA — SMART (user stories)

Çdo kriter vlen vetëm me provë: test DB (T-), Jest, shfletues ose pajisje fizike. Pjesët native nuk shënohen PASS nga Chrome ose Jest.

## SMART-02
- **US-D1** Si mjek, kur hap aplikacionin, shoh së pari eskalimet që presin shqyrtim (urgjentet sipër), pastaj detyrat që kërkojnë rishikim, raportet draft dhe terminet e sotme. *Pranohet kur:* renditja vjen nga serveri; numrat përputhen me databazën; pacientët jashtë ekipit nuk shfaqen (test negativ).
- **US-D2** Si mjek, ndryshoj disponueshmërinë në "Në vizitë" / "Në konsultim"; infermierja e sheh. *Pranohet kur:* statusi ruhet në server dhe nuk shfaqet si vendndodhje.
- **US-N1** Si infermiere, shoh një radhë të vetme me kategoritë dhe filtrat; çdo kategori ka tekst dhe ikonë, jo vetëm ngjyrë. *Pranohet kur:* radha rifreskohet live; dy infermiere që pranojnë njëkohësisht → vetëm njëra ia del (test).
- **US-N2** Veprimet e shpejta hapin vetëm veprime reale; asnjë buton pa funksion.

## SMART-03
- **US-C1** Mjeku krijon detyrë → infermierja merr njoftim → pranon → fillon → mbyll → mjeku njoftohet dhe e sheh progresin. *Pranohet kur:* çdo tranzicion validohet në server; tranzicionet e gabuara refuzohen (test).

## SMART-04
- **US-R1** Mjeku plotëson raportin sipas template-it të specializimit; ruhet si draft; vetëm pas "Konfirmo" bëhet përfundimtar, me autorin, kohën dhe versionin. *Pranohet kur:* raporti i konfirmuar nuk ndryshon (test); asnjë fushë nuk plotësohet nga sistemi me përmbajtje klinike.

## SMART-06
- **US-W1** Mjeku sheh listën e vizitës së ditës, fillon vizitën, dokumenton, krijon detyrë dhe e përfundon; drafti mbetet nëse vizita ndërpritet.
- **US-O1** Infermierja korrigjon një matje; matja e vjetër mbetet në histori me korrigjimin dhe autorin.

## Rrjedhat reale (seksioni 11 i specifikimit): mbulimi i pritur

| # | Rrjedha | Si testohet |
|---|---|---|
| 1–7 | Pacient → infermiere → mjek → detyrë → përfundim | DB (ekzistojnë T05–T20) + shfletues |
| 8–9 | Draft dhe miratim raporti | DB + shfletues |
| 10 | Skanimi i identifikuesit | Pajisje fizike |
| 11–12 | Pastrimi | DB + shfletues |
| 13–14 | Dorëzimi i ndërrimit | DB + shfletues |
| 15 | Përdorues pa leje | DB (negativ) |
| 16 | Institucion tjetër | **N/A**: një spital; zëvendësohet me "repart / ekip tjetër" |
| 17 | Pranim i njëkohshëm | DB |
| 18 | Interneti ndërpritet | Pajisje fizike |
| 19 | Sesioni skadon | Shfletues + pajisje |
| 20 | Revokimi gjatë përdorimit | DB (çaktivizimi M23, licenca M22) + shfletues |
| 21 | Leja e kamerës refuzohet | Pajisje fizike |
| 22 | Mbyllje / rihapje | Pajisje fizike |
| 23 | Push hap ekranin e autorizuar | Pajisje fizike |
| 24 | Draft offline pa dublikim | Pas G6, pajisje fizike |
| 25 | Modulet e ndaluara mbeten të paarritshme | DB (RLS) + shfletues |
