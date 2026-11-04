# AGENTS.md

## Projekti
HospitalFlow One eshte aplikacion mobil per personelin spitalor,
qe mundeson raportimin dhe ndjekjen e kerkesave te punes
nga telefoni, me sa me pak veprime.

## Ekipi
- Erza Zejnullahu
- Hata Zeka

## Perdoruesi
Perdoruesit kryesore jane infermieret, personeli i pastrimit
dhe pergjegjesit e reparteve.

BISEDAT.md permban tre skenare te simuluar, jo intervista reale.

Nevojat kryesore:
- Infermieret duan te raportojne probleme shpejt.
- Personeli i pastrimit do te shohe detyrat dhe prioritetet.
- Pergjegjesit duan te ndjekin statusin e kerkesave.

## Ekranet
Sipas HARTA.md:

1. Kryefaqja - statistikat dhe kerkesat e fundit.
2. Kerkesat e pastrimit - lista nga Supabase.
3. Kerkese e re - formulari per regjistrimin e kerkeses.
4. Detajet e kerkeses - informacioni dhe statusi.
5. Profili - informacioni i perdoruesit.

## Stack
- Expo SDK 58
- React Native
- TypeScript
- Expo Router
- Supabase (supabase-js)
- .env: EXPO_PUBLIC_SUPABASE_URL
- .env: EXPO_PUBLIC_SUPABASE_ANON_KEY

## Siguria
- Perdoret vetem publishable/anon key ne aplikacion.
- KURRE service_role ose secret key ne aplikacion apo GitHub.
- .env duhet te jete ne .gitignore.
- Supabase RLS duhet te jete aktiv.
- Nuk perdoren te dhena reale pacientesh.
- Te dhenat e demonstrimit jane te sajuara.
- Nuk lejohet shkrim publik pa shpjeguar rrezikun.

## Rregullat per agjentin
- Lexo AGENTS.md, HARTA.md dhe BISEDAT.md.
- Puno me hapa te vegjel.
- Bej vetem nje ndryshim ne nje kohe.
- Shpjego cfare ndryshon dhe pse.
- Pyet para instalimit te paketave.
- Mos prek .env ose sekrete pa miratim.
- Lexo git diff para commit-it.
- Bej commit pas cdo hapi qe funksionon.
- Provo ndryshimet ne telefon.
- Teksti i nderfaqes duhet te jete ne shqip.
- Mos ndrysho kod qe nuk lidhet me detyren.
- Mos ngaterro HospitalFlow One me HospitalFlow Enterprise.

## Statusi
- Aplikacioni hapet ne Expo Go.
- Autentikimi me Supabase eshte implementuar.
- Leximi i kerkesave nga Supabase eshte funksional.
- Krijimi dhe ruajtja e kerkesave eshte implementuar.
- Dalja nga llogaria eshte implementuar.
- M0-M3 kerkojne verifikimin perfundimtar sipas kritereve te detyres.

## Misionet
M0 - Dokumentimi dhe konteksti i agjentit.
M1 - Leximi i kerkesave nga Supabase.
M2 - Shtimi i kerkesave dhe ruajtja e tyre.
M3 - Kryefaqja funksionale me te dhena reale.

## Tabela fillestare
kerkesat_pastrimit

Kolonat:
- id
- dhoma
- pershkrimi
- prioriteti
- statusi
- created_at
