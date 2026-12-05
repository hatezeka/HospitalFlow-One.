# P02.10.01 — Pajtueshmëria e MVP-së dhe kontratat e ardhshme

## Tabela e MVP-së

Aplikacioni mobil vazhdon të lexojë dhe të krijojë rreshta në `public.kerkesat_pastrimit` në Supabase. P02.10.01 shton skemën e veçantë `hospitalflow_cleaning`. Kodi i aplikacionit dhe tabela legacy mbajnë kontratën e tyre ekzistuese. Dokumentacioni lokal raporton strukturën e kolonave të kontrolluar më 4 nëntor 2026. Tipat, parazgjedhjet, çelësat, kufizimet, politikat e sigurisë dhe të dhënat e mjedisit live duhen verifikuar sërish përpara çdo migrimi të autorizuar. [MODELI.md](../../MODELI.md) · [SQL legacy](../../supabase/01-tabela.sql)

| Fusha lokale | Hartëzimi i propozuar dhe kushtet |
|---|---|
| `id uuid NOT NULL DEFAULT gen_random_uuid()` | Burim për çelës unik importi `(sistemi_burim, id_legacy)`. Ruaj lidhje nga identifikuesi legacy te kërkesa e re. Verifiko dublikatat dhe PK-në në një kopje të autorizuar |
| `dhoma text NOT NULL` | Përdor tabelë të verifikuar të hartëzimit spital–kat–dhomë për të gjetur `hospitalflow_org.rooms` dhe `hospitalflow_cleaning.locations`. Vlerat e paqarta mbeten për shqyrtim |
| `pershkrimi text NOT NULL` | Ruhet vetëm në zonën e aprovuar të verifikimit të importit kur lejohet. Përmbajtja klinike dhe identifikuese përjashtohet nga kontrata operative dhe nga outbox-i |
| `prioriteti text NOT NULL DEFAULT 'normal'` | `ulet → LOW`, `normal → NORMAL`, `larte → HIGH` pasi verifikohet semantika reale. Vlerat e tjera shqyrtohen, sidomos çdo etiketë që mund të nënkuptojë urgjencë klinike |
| `statusi text NOT NULL DEFAULT 'ne_pritje'` | `ne_pritje` mund të krijojë punë `PENDING` për rreshta aktivë të konfirmuar. `ne_proces` referon një punë të hapur legacy që kërkon rikonfirmim të caktimit. `perfunduar` është histori legacy që shfaqet si e tillë. Vendimi për importin e çdo lloji tjetër pret hartëzim të miratuar |
| `created_at timestamptz NOT NULL DEFAULT now()` | Ruaj kohën origjinale si metadata të burimit. Timestamp-et e pranimit, ekzekutimit dhe verifikimit kërkojnë prova përkatëse |

SQL-ja lokale nuk provon pronësinë sipas spitalit, pacientit ose llogarisë për një rresht legacy. Rreshti me pronësi të paqartë mbetet në shqyrtim. Një përshkrim ose numër dhome nuk identifikon pacientin. Lidhja me pacient kërkon identitet të pajtuar, episod dhe vendosje të verifikuar, me autorizim përkatës. Provat e importit shënojnë burimin dhe llojin e të dhënave. Vendimet klinike, personeli dhe verifikimet mund të krijohen vetëm nga rrjedhat e autorizuara.

### Plan i propozuar i kalimit

1. Merr një snapshot të autorizuar. Verifiko shembullin SQL dhe vlerat aktuale, identitetet, izolimin, gjurmët e autorit dhe mjedisin e synuar.
2. Përcakto tenant-in dhe lidhjet e autorizuara të vendndodhjeve. Gjenero dry-run në mjedis të izoluar me numër për çdo status dhe prioritet. Ndaj rreshtat e paqartë për trajtim manual të autorizuar.
3. Importo në staging me çelës të qëndrueshëm për burim dhe ID. Krahaso numrat, hash-et, kërkesat e importuara dhe rezultatet e autorizimit. Riprovimi duhet të japë të njëjtën lidhje me zero dublikata.
4. Verifiko skenarët e hyrjes, leximit, krijimit, rifreskimit dhe rolit në aplikacionin mobil. Versioni i klientit dhe API duhet të pajtohen për enum-et, statusin e përkohshëm legacy, konfliktin e versionit dhe rrjetin offline.
5. Kalo vetëm pas miratimit të dataset-it dhe barazisë së kërkesave kritike. Zgjidh një autoritet të vetëm shkrimi për secilin tenant gjatë kalimit. Përcakto kufirin e importit dhe pajto ndryshimet në atë kufi.
6. Për rollback para kalimit, hidhet vetëm staging i dedikuar sipas politikës së aprovuar. Pas kalimit, izolo shkrimet, ruaj të dy historitë, pajto punët e krijuara në rrjedhën e re dhe kthe leximet e shkrimet vetëm pasi të jetë përcaktuar burimi autoritativ.

Kontrata e mësipërme është e shtyrë për një migrim të autorizuar të MVP-së.

## Kontratat e ardhshme ndërmjet moduleve

Çdo rresht më poshtë është kontratë e propozuar. Eventi i daljes që mund të konsumohet është `service_requests.completed` me `schema_version=1`, `requestId` dhe `resourceId`. Konsumatori verifikon se burimi është një kërkesë `HYGIENE_CLEANING` dhe lexon vetëm kontekstin e lejuar. Tentativa e pranimit me të njëjtën `event_id` dhe burimin pritës duhet të jetë idempotente. Ekzekutimi i një veprimi në një domen tjetër kërkon komandë të autorizuar ose consumer të dedikuar në transaksionin e vet. Dështimi i konsumatorit lë burimin të auditueshëm dhe punën pritëse të pazgjidhur deri në riprovim ose vendim të autorizuar.

| Integrimi | Burimi dhe destinacioni | Autorizimi dhe ekspozimi | Varësia, event-i, transaksioni dhe dështimi |
|---|---|---|---|
| Episod pacienti | `encounter_locations` → `request_details` | Pacient i lidhur ose infermier i ekipit aktiv. Vetëm referencë e mbrojtur e vendosjes në DB dhe kontekst dhome për punëtorin | Krijimi aktual autorizohet në një transaksion. Konsumatori i ardhshëm mund të përdorë event-in për panelin e kujdesit dhe duhet të verifikojë episodin. Nëse vendosja ka ndryshuar, kërko verifikim njerëzor |
| Dhomë dhe shtrat | `rooms/room_assignments`, `beds/encounter_locations` → `locations` dhe te procesi i ardhshëm i pastrimit pas lirimit | Politikë e miratuar Org/Care dhe mbikëqyrës lokal. Puno me ID të dhomës vetëm | Asnjë ndryshim automatik në okupim. Eventi i ardhshëm i lirimit do të kërkojë deduplikim sipas vendosjes së mbyllur. Dështimi i krijimit mban zonën për rishikim |
| Kërkesë infermierore | Episod dhe ekipi Care → `create_request(ASSISTED)` | Infermieri i episodit dhe departamentit. Pamja për pastruesin përmban kategori, zonë dhe status | Urdhri i veçantë klinik mund t'i referohet ID-së së kërkesës pas commit-it. Event-i i mbylljes paraqet progres pa shënim klinik. Konteksti i pavlefshëm refuzohet para krijimit |
| Dhomë emergjence | Punë pastrimi e verifikuar → `hospitalflow_emergency.preparations/preparation_results` | Staf pritës i caktuar dhe leje eksplicite për kontrollin e dhomës. Vetëm ID e dhomës, rezervimit dhe dëshmisë | Event-i përdoret si provë e kontrollueshme me lidhje një herë për rezervimin efektiv. Përgatitja dhe gatishmëria verifikohen në transaksionin Emergency. Rezervimet e liruara ose të zëvendësuara refuzohen |
| Rikuperim ambulance | Dëshmia e aprovuar e shërbimit → inspektimi i P02.08 për automjet dhe turn | Ekuipazh me rol dhe leje ekzistuese të inspektimit. Kontratë e ardhshme për vendin dhe asetet. Vetëm referencë minimale e shërbimit | Anëtari i ekuipazhit mund të shtojë referencë te kontrolli i konfiguruar. Furnizimi, inspektimi dhe gatishmëria verifikohen veçmas. Dëshmia e gabuar nuk heq `RECOVERY_REQUIRED` |
| Transport i brendshëm | Provë pastrimi dhe dhomë e verifikuar → destinacioni i punës së transportit | I caktuari dhe personeli i kujdesit autorizohen veçmas. Ekspozim i zonës dhe provës së detyrës së pastrimit | P02.10.02 verifikon nisjen/destinacionin, pacientin, autoritetin e ekipit dhe kushtet për nisje. Event-i mund të zgjidhë një parakusht duke kyçur punën pritëse. Kur burimi mungon, transporti mbetet për vendim operacional |
| Radiologji | Dëshmia e zonës → përgatitja e dhomës së shërbimit | Staf i radiologjisë me departament dhe autorizim për dhomën. Asnjë informacion diagnostik për pastruesin | Event-i lidhet idempotent me dhomën dhe kohën efektive. Shërbimi verifikon parakushtet e veta dhe mund ta shtyjë përgatitjen |
| Mirëmbajtje | Eskalim operativ i pastrimit → kërkesë e mirëmbajtjes | Mbikëqyrës lokal dhe operator i autorizuar për resursin. Arsye e strukturuar pa kontekst pacienti | Një lidhje nga eskalimi origjinal te kërkesa e shërbimit. Me dështim ruhet eskalimi i hapur. Mbyllja në mirëmbajtje kërkon konfirmim të autorizuar për të zgjidhur eskalimin |

Varësitë e Shared Workflow Engine i përkasin një kërkese. Varësitë ndërmjet moduleve më sipër kërkojnë lidhje të shprehur të burimeve dhe kontrolle të autorizuara. Kjo paketë është bazë për P02.10.02. Transporti i brendshëm duhet të përdorë kontekstin e vet të pacientit dhe lokacionit, si dhe të definojë dëshminë e pranueshme për destinacionin, autorin e verifikimit, afatin dhe trajtimin e rasteve të jashtëzakonshme përpara se të konsumojë provë pastrimi.

## Backlog-u

| Gjendja | Çështjet |
|---|---|
| Implementuar në DB | Kategoritë lokale, burimet e kërkesave, vendndodhja, caktimi dhe ekzekutimi, checklistat dhe revizionet, verifikimi i pavarur, ripunimi, gjenerimi i kontrolluar dhe historiku |
| E pjesshme | Banjat dhe zonat e përbashkëta përmes ankorës Org. Punë me orare ditore/javore të thirrura shprehimisht. Gjendja tregon përfundimin e detyrës dhe evidencën përkatëse |
| E shtyrë | Orari i turneve të punonjësve, punët periodike automatike, gjendja e pastërtisë operative së dhomave, API dhe UI, migrimi i të dhënave legacy pas verifikimit, konsumimi i provës nga module të tjera dhe publikimi i outbox-it |
| Bllokuar për përdorim operacional | Procedura të miratuara të higjienës, kritere reale të verifikimit dhe dezinfektimit, autorizime dhe trajnim për punë fizike |
| Pa testim në terren | Performanca me ngarkesë spitalore, verifikimi fizik, integrimi live dhe procedura e kalimit të MVP-së |

Backlog-u ekzistues mbetet i referencueshëm. Ai përfshin sinkronizimin real me Supabase, verifikimin dhe pajtimin e identitetit, kontaktet emergjente, licencat profesionale, delegimin dhe shënimet klinike, rikuperimin dhe rihapjen, kufizimet e vizitave, misionet me shumë pacientë, GPS-in dhe routing-un real, validimin ndërspitalor, outbox-in dhe ndërfaqet mobile. [Regjistri i P02.09](emergency-coordination-traceability.md#regjistri-i-kërkesave-të-mbetura)
