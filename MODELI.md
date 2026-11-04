# MODELI.md — HospitalFlow One

## 1. Qëllimi

HospitalFlow One është aplikacion mobil për krijimin dhe
shfaqjen e kërkesave për pastrimin e dhomave.

Aplikacioni përdor Supabase për autentikim dhe ruajtjen
e kërkesave.

## 2. Tabela e aplikacionit

Emri: kerkesat_pastrimit

| Kolona | Përshkrimi |
|---|---|
| id | Identifikuesi unik i kërkesës |
| dhoma | Dhoma ku kërkohet pastrim |
| pershkrimi | Përshkrimi i pastrimit |
| prioriteti | Prioriteti i kërkesës |
| statusi | Gjendja e kërkesës |
| created_at | Koha e krijimit |

Tipat SQL dhe kufizimet e kolonave duhet të verifikohen
në Supabase përpara se të dokumentohen si përfundimtare.

## 3. Të dhënat që dërgon aplikacioni

Gjatë krijimit të një kërkese, aplikacioni dërgon:

- dhoma
- pershkrimi
- prioriteti
- statusi = ne_pritje

Aplikacioni nuk i dërgon shprehimisht id dhe created_at
gjatë krijimit. Mënyra e gjenerimit të tyre përcaktohet
nga databaza.

## 4. Leximi i të dhënave

Aplikacioni lexon:

- id
- dhoma
- pershkrimi
- prioriteti
- statusi
- created_at

Kërkesat renditen sipas created_at, nga më e reja.

## 5. Autentikimi

Aplikacioni përdor Supabase Auth.

Përdoruesi identifikohet përpara leximit të kërkesave.

Të dhënat e autentikimit menaxhohen nga Supabase Auth
dhe nuk janë pjesë e tabelës kerkesat_pastrimit.

## 6. Çfarë nuk ruhet në tabelën e kërkesave

Në operacionet aktuale të aplikacionit nuk dërgohen:

- Emri i pacientit
- Diagnoza e pacientit
- Numri personal i pacientit
- Të dhëna mjekësore
- Fotografi të pacientëve
- Vendndodhja GPS

Kjo përshkruan sjelljen e kodit të shqyrtuar, jo një
auditim të plotë të databazës.

## 7. Teknologjitë

- React Native
- Expo
- TypeScript
- Supabase Auth
- Supabase Database

## 8. Kufizimet

- Skema SQL ekzistuese nuk është verifikuar plotësisht.
- Politikat RLS duhet të kontrollohen në Supabase.
- Funksionalitetet e ardhshme nuk konsiderohen të
  implementuara vetëm sepse janë dokumentuar.

## 9. Projekti

HospitalFlow One është projekt mobil universitar,
i ndarë nga HospitalFlow Enterprise.

## 10. Struktura SQL e verifikuar

Struktura e tabelës kerkesat_pastrimit u kontrollua
në Supabase SQL Editor më 04.11.2026.

| Kolona | Tipi SQL | Nullable | Default |
|---|---|---|---|
| id | uuid | NO | gen_random_uuid() |
| dhoma | text | NO | Pa default |
| pershkrimi | text | NO | Pa default |
| prioriteti | text | NO | normal |
| statusi | text | NO | ne_pritje |
| created_at | timestamptz | NO | now() |

Këto janë tipat dhe vlerat automatike të konfirmuara.

Çelësi primar, kufizimet CHECK dhe politikat RLS
mbeten për verifikim.

Skedari supabase/01-tabela.sql dokumenton kolonat
e verifikuara, por nuk është migrim i plotë i databazës.
