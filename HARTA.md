# HARTA.md

## Projekti
HospitalFlow One

## Qellimi
Aplikacion mobil per raportimin dhe menaxhimin
e kerkesave te personelit brenda spitaleve.

## Ekrani 1 - Kryefaqja

Shfaq:
- Emrin e aplikacionit
- Numrin e kerkesave aktive
- Numrin e kerkesave te perfunduara
- Kerkesat e fundit
- Butonin per krijimin e kerkeses

## Ekrani 2 - Kerkesat e pastrimit

Shfaq:
- Listen e kerkesave nga Supabase
- Numrin e dhomes
- Pershkrimin e problemit
- Prioritetin
- Statusin e kerkeses

Ky eshte ekrani kryesor per demonstrimin M1.

## Ekrani 3 - Kerkese e re

Permban:
- Fushen e numrit te dhomes
- Fushen e pershkrimit
- Zgjedhjen e prioritetit
- Butonin Ruaj

Te dhenat ruhen ne Supabase.

Ky ekran perdoret per M2.

## Ekrani 4 - Detajet e kerkeses

Shfaq:
- Dhomen
- Pershkrimin
- Prioritetin
- Statusin
- Daten e krijimit

## Ekrani 5 - Profili

Shfaq:
- Emrin e perdoruesit
- Rolin e perdoruesit
- Informacionin e aplikacionit

## Rrjedha e perdoruesit

1. Perdoruesi hap aplikacionin.
2. Sheh kerkesat ekzistuese.
3. Zgjedh Krijo kerkese.
4. Ploteson formularin.
5. Shtyp Ruaj.
6. Kerkesa ruhet ne Supabase.
7. Lista rifreskohet.
8. Kerkesa mbetet e ruajtur pas rihapjes.

## Struktura e te dhenave

Tabela: kerkesat_pastrimit

Kolonat:
- id
- dhoma
- pershkrimi
- prioriteti
- statusi
- created_at

## Misionet

M1:
Leximi i kerkesave nga Supabase.

M2:
Shtimi i nje kerkese nga telefoni dhe ruajtja.

M3:
Kryefaqja me te dhena reale nga Supabase,
me gjendje ngarkimi, bosh dhe gabimi.

## Siguria

- Vetem te dhena testuese te sajuara.
- Nuk perdoren te dhena reale pacientesh.
- Nuk perdoret service_role key ne aplikacion.
- Politikat RLS kontrollojne qasjen ne tabela.

## Gjendja e implementimit

### Funksionalitetet e implementuara
- Hyrja ne aplikacion me Supabase Authentication.
- Dalja nga llogaria.
- Shfaqja e kerkesave te pastrimit nga Supabase.
- Shfaqja e dhomes, pershkrimit, prioritetit dhe statusit.
- Krijimi i kerkeses se re nga telefoni.
- Ruajtja e kerkeses ne Supabase.
- Rifreskimi i listes se kerkesave.

### Funksionalitetet e planifikuara
- Ekran i vecante per detajet e kerkeses.
- Ekran i vecante per profilin e perdoruesit.
- Menaxhimi i avancuar i statusit te kerkesave.

### Testet qe duhen konfirmuar
- Ruajtja e kerkeses pas rihapjes se aplikacionit.
- Gjendja e ngarkimit.
- Gjendja kur lista eshte bosh.
- Shfaqja e gabimeve te lidhjes.
