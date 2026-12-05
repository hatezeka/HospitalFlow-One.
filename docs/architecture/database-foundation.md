# Engineering Package 02.01 — Baza e përbashkët e databazës

## Pronësia dhe bashkëjetesa

PostgreSQL 18 është databaza autoritative. Skema `hospitalflow` mban entitetet e administruara nga HospitalFlow One. Skema `hospitalflow_meta` mban vetëm historikun `_prisma_migrations` dhe Prisma CLI e zgjedh përmes konfigurimit të migrimeve. Roli që ekzekuton migrimet zotëron të dyja skemat dhe objektet e tyre. Roli runtime përdor lidhje të veçantë.

`MODELI.md` dhe `supabase/01-tabela.sql` përshkruajnë kolonat historike të `public.kerkesat_pastrimit`. Skedari SQL është dokumentim i MVP-së. Migrimi i kësaj pakete krijon objekte vetëm në skemën e dedikuar `hospitalflow`, ndërsa Prisma regjistron historikun në `hospitalflow_meta`. Aplikacioni mobil vazhdon të përdorë tabelën e pastrimit dhe Supabase Auth në rrjedhën ekzistuese.

[Modeli historik](../../MODELI.md) · [SQL dokumentues i pastrimit](../../supabase/01-tabela.sql) · [Migrimi fillestar](../../backend/prisma/migrations/20261130110000_create_hospital_foundation/migration.sql)

## Konventat

| Fusha | Konventa |
| --- | --- |
| Emërtimi | Tabela në shumës, kolona dhe objekte SQL në `snake_case`. Modelet Prisma janë njëjës me `PascalCase` dhe fushat `camelCase`. Përdor `@@schema`, `@@map` dhe `@map` për lidhjen eksplicite me SQL. |
| Normalizimi | Prefero formën e tretë normale për burimet autoritative. Ruaj një fakt në entitetin që e zotëron. Denormalizo vetëm për një nevojë të matur dhe me rregull të dokumentuar sinkronizimi. |
| Çelësi primar | UUID i pandryshueshëm, i gjeneruar nga PostgreSQL me `gen_random_uuid()`. Kodet e biznesit marrin `UNIQUE` sipas fushës së zbatimit. Adresimi me UUID nuk jep autorizim. |
| Çelësat e huaj | Deklaro FK në databazë me tip të përputhshëm. Zgjidh `ON DELETE RESTRICT` për regjistra referencë ose me historik. Përdor `CASCADE` vetëm për varësi që zotërohen plotësisht nga prindi dhe kanë lifecycle të njëjtë. |
| Pronësia e tenant-it | Spitali është rrënja e tenant-it. Fëmijët e ardhshëm duhet të kenë `hospital_id` jo-null. Për referenca mes entiteteve të një tenant-i, shpreh përkatësinë me FK të përbëra `(hospital_id, entity_id)` kur skema e kërkon. |
| Kohët | `timestamptz(3)` për çaste absolute, me serializim në UTC ISO 8601. Zona IANA ruhet veçmas për shfaqje dhe orare lokale. `created_at` është i pandryshueshëm pas krijimit. `updated_at` shënon përditësimin e rreshtit. |
| Null dhe kufizimet | Fushat e detyrueshme përdorin `NOT NULL`. `NULL` përfaqëson mungesë të vlefshme sipas biznesit. Përdor `UNIQUE`, `CHECK` dhe tipe të kontrolluara për invariantet, me emra që identifikojnë tabelën dhe rregullin. Përdor `numeric(p,s)` kur duhet saktësi dhjetore. |
| Indekset | Përdor indekset që kërkojnë PK dhe `UNIQUE`. Indekset shtesë kërkojnë një pyetje, FK ose ngarkesë të dokumentuar. Rishiko koston në shkrim dhe planin e ekzekutimit. |
| Lifecycle dhe auditimi | Përdor lifecycle sipas entitetit. Arkivimi, ruajtja dhe fshirja caktohen në paketën përkatëse. Për tranzicionet e ndjeshme, auditi i ardhshëm duhet të lidhë aktorin, spitalin, veprimin, objektin dhe kohën, me të dhëna minimale dhe ruajtje të përcaktuar. |
| Transaksionet | PostgreSQL përdor `READ COMMITTED` si parazgjedhje. Ruaj invariantet me kufizime dhe transaksione të shkurtra. Kur një rrjedhë kërkon bllokim ose izolim më të fortë, dokumento renditjen e bllokimeve dhe riprovimin pas konflikteve. |
| Përputhshmëria | Prefero migrime shtuese. Për ndryshime të papërputhshme planifiko shtrirjen, mbushjen e të dhënave, kalimin e konsumatorëve dhe heqjen më vonë. Mbaj skedarët e aplikueshëm të historikut të pandryshueshëm. |
| Siguria | Përdor lidhje të dedikuara për migrime dhe runtime, emra SQL të kualifikuar me skemë, query të parametrizuara, privilegje minimale dhe RLS të testuar me role të zakonshme. |

## Entiteti `hospitalflow.hospitals`

Modeli Prisma `Hospital` përfaqëson një spital. Ky është entiteti i vetëm i paketës.

| Kolona | Tipi PostgreSQL | Null | Vlera dhe rregulli |
| --- | --- | --- | --- |
| `id` | `uuid` | Jo | PK `hospitals_pkey`, `gen_random_uuid()` si parazgjedhje. |
| `code` | `varchar(32)` | Jo | Unik globalisht me `hospitals_code_key`. 2–32 shenja ASCII. Fillon me shkronjë të madhe ose shifër, pastaj lejon edhe `_` dhe `-`. |
| `name` | `varchar(200)` | Jo | Emër i detyrueshëm, jo bosh dhe pa hapësira në skaje. Lejon emra në gjuhë të ndryshme. |
| `status` | `hospitalflow.hospital_status` | Jo | Enum `ACTIVE`, `INACTIVE`. Parazgjedhja `ACTIVE`. Gjendja `INACTIVE` ruan identitetin e spitalit. |
| `timezone` | `varchar(64)` | Jo | `UTC` ose emër rajonal IANA që PostgreSQL njeh në `pg_timezone_names`, me shkrim të saktë. Pranohen edhe aliaset rajonale dhe zona si `Etc/GMT+3`. |
| `created_at` | `timestamptz(3)` | Jo | `CURRENT_TIMESTAMP` në DDL. Trigger-i vendos kohën e statement-it në insert dhe e ruan në update. |
| `updated_at` | `timestamptz(3)` | Jo | `CURRENT_TIMESTAMP` në DDL. Trigger-i e barazon me `created_at` në insert dhe e përditëson pa e kthyer prapa në update. |

Tabela ka dy indekse B-tree, një për PK dhe një për kodin unik. Kufizimet `hospitals_code_check`, `hospitals_name_check`, `hospitals_timezone_check` dhe `hospitals_timestamp_order_check` mbrojnë formatin, përmbajtjen dhe renditjen kohore. Trigger-i `hospitals_set_metadata` kontrollon anëtarësinë e zonës në katalog gjatë insert-it dhe kur zona ndryshon. Tabela aktualisht ka zero FK. Rregullat për fshirje fizike dhe tranzicione të autorizuara varen nga përdorimet e paketave pasuese.

~~~mermaid
erDiagram
    HOSPITALS {
        uuid id PK
        varchar code UK
        varchar name
        hospital_status status
        varchar timezone
        timestamptz created_at
        timestamptz updated_at
    }
~~~

## Rolet dhe RLS

| Rol | Privilegjet dhe kufijtë |
| --- | --- |
| DBA i ambientit | Krijon databazën e dedikuar dhe rolet, kontrollon privilegjet e parazgjedhura dhe administron rikuperimin. Qasja auditohet jashtë aplikacionit. |
| Roli i migrimeve | Login i veçantë me `CONNECT` dhe privilegjin `CREATE` në databazën e miratuar për krijimin e skemave. Zotëron skemat dhe objektet e paketës. Roli funksionon me `NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`. Pronari ka përjashtimin normal të PostgreSQL nga RLS për mirëmbajtje. |
| Roli runtime i NestJS | Login i veçantë me `CONNECT`, pa pronësi, pa anëtarësi në rolin e migrimeve, pa `CREATE` në databazë dhe pa `BYPASSRLS`. Në 02.01 mund të kryejë kontrollin `SELECT 1`. Nuk merr `USAGE` apo grant të tabelës në skemat e reja. |
| Supabase `anon`, `authenticated`, `service_role` dhe `PUBLIC` | Paketa nuk jep grante për skemën ose tabelën. Mos shto `hospitalflow` ose `hospitalflow_meta` te skemat e ekspozuara të Data API. Kredencialet me privilegje të ngritura mbeten jashtë runtime-it dhe klientëve mobilë. |

RLS është aktiv, me zero politika lejuese. Çdo rol i zakonshëm has fillimisht kufijtë e granteve. Edhe një rol i zakonshëm që merr përkohësisht `USAGE` dhe `SELECT/INSERT` në provën e izoluar merr zero rreshta dhe dështim në shkrim. Migrimi heq privilegjet e `PUBLIC` për skemën, tabelën, enum-in dhe funksionin. Nëse konfigurimi i parazgjedhur i rolit të migrimeve ua jep këto objekte roleve të tjera, migrimi dështon në transaksion. DBA duhet të sigurojë privilegje të parazgjedhura vetëm për pronarin, përfshirë historikun e migrimeve.

[Dokumentimi PostgreSQL 18 për RLS](https://www.postgresql.org/docs/18/ddl-rowsecurity.html) · [Skemat e Data API në Supabase](https://supabase.com/docs/guides/api/using-custom-schemas)

## Kontrata e identitetit për P02.02

- Supabase Auth lëshon identitetin. Backend-i verifikon token-in për projektin e pritshëm. Identifikuesi i jashtëm autoritativ është `sub` i verifikuar. Nëse mbështeten më shumë lëshues, çelësi i jashtëm përfshin edhe `iss`. Profili mban vetëm referencën e identitetit dhe metadata minimale të aplikacionit.
- Profili i ardhshëm mund të referojë `auth.users(id)` vetëm kur ndodhet në të njëjtën databazë dhe kontrata miratohet. `auth.users` mbetet objekt i menaxhuar nga Supabase dhe jashtë skemave që zotëron Prisma Migrate. Me databaza të ndara, kontrata mbështetet në identitetin e verifikuar dhe sinkronizimin e autorizuar të lifecycle-it. Fjalëkalimet dhe kredencialet mbeten te ofruesi. Testet e 02.01 përdorin role PostgreSQL fiktive dhe nuk krijojnë skemë `auth`.
- Anëtarësia spitalore e ardhshme lidh profilin me spitalin dhe lifecycle-in e qasjes. Rolet grupojnë leje. Anëtarësia e departamentit kufizon qasjen brenda të njëjtit spital. Autorizimi për pacientë dhe detyra do të kërkojë edhe marrëdhënien përkatëse, veprimin dhe kontekstin. Një rol i gjerë ose një identifikues i dërguar nga klienti nuk mjafton.
- Lidhja direkte e Prisma te PostgreSQL nuk e bart automatikisht identitetin JWT të Supabase. Backend-i i ardhshëm do të përdorë rol runtime dhe transaksion të vetëm, do të vendosë identitetin e verifikuar në kontekst lokal të transaksionit dhe do të ekzekutojë query-t me të njëjtin klient të transaksionit. Konteksti duhet të pastrohet natyrshëm pas commit ose rollback. Politikat e ardhshme duhet të dështojnë kur konteksti mungon dhe të verifikojnë anëtarësinë e vlefshme nga databaza, me kontroll të rreshtave të lexuar dhe të shkruar. Aplikacioni nuk ekspozon ekzekutimin arbitrar të SQL nga klientët.

Këto janë kufij dhe marrëdhënie të planifikuara. 02.01 verifikon mohimin e parazgjedhur. Izolimi sipas anëtarësive, departamenteve dhe resurseve individuale kërkon modelin dhe politikat e paketave pasuese.

## Migrimet dhe riprodhimi

Prisma Migrate mban historikun e vetëm. Modeli Prisma përshkruan strukturat që mbështet ORM-ja. Kufizimet, trigger-i dhe RLS ruhen në SQL të rishikuar në të njëjtin historik. Për ndryshimet e ardhshme përdor një ambient zhvillimi të izoluar dhe provojini edhe mbi historikun paraprak. Mos drejto migrimet e 02.01 në Supabase ekzistuese.

Nga `backend/`, ekzekuto `npm run test:db` si përdorues i zakonshëm i sistemit. Kërkohet PostgreSQL 18 me `initdb` dhe `pg_ctl` në PATH ose `POSTGRES_BIN` që tregon direktoriumin e ekzekutuesve. Për shembull në PowerShell:

~~~powershell
$env:POSTGRES_BIN = 'C:/Program Files/PostgreSQL/18/bin'
npm.cmd run test:db
~~~

Suite krijon një cluster të përkohshëm me SCRAM, në portë të lirë loopback, dhe databazën `hospitalflow_p0201_test`. Përpara çdo komande Prisma që lidhet me databazën, verifikon emrin, adresën, portën, versionin 18 dhe rolin e migrimit nga lidhja reale. Jep kredenciale të rastësishme vetëm për fixture-in dhe e fik cluster-in në fund. Variablat e databazës së jashtme nuk përdoren si objektiv i testeve.

[Udhëzimi i migrimeve](../../backend/prisma/migrations/README.md) · [Suite i integrimit](../../backend/test/database/hospital.db-spec.ts) · [Skemat e shumëfishta të Prisma](https://docs.prisma.io/docs/orm/prisma-schema/data-model/multi-schema)


## Rezultatet e verifikimit

Ekzekutimi përfundimtar më 30 nëntor 2026 përdori PostgreSQL 18.0 në cluster të krijuar për provë.

| Komanda | Rezultati | Kodi |
| --- | --- | --- |
| `npm.cmd run build` | Passed | 0 |
| `npm.cmd run test` | Passed, 20/20 | 0 |
| `npm.cmd run test:e2e` | Passed, 5/5 | 0 |
| `npm.cmd run lint` | Passed | 0 |
| `npx.cmd tsc --noEmit --incremental false` nga backend | Passed, përfshirë kodin e testeve | 0 |
| `npx.cmd tsc --noEmit` nga mobile | Passed | 0 |
| `npm.cmd run prisma:validate` dhe `npm.cmd run prisma:generate` | Passed | 0 |
| `npm.cmd run test:db` | Passed, 23/23, prej tyre 7 kontrolle sigurie | 0 |
| `prisma migrate deploy` brenda suite, dy herë | Passed, një hyrje e përfunduar në historik dhe aplikim i dytë pa ndryshime | 0, 0 |
| `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` brenda suite | Passed, skema dhe modeli të përputhshëm | 0 |
| `npm.cmd audit` dhe `npm.cmd audit --omit=dev` | Passed, zero gjetje në të dyja | 0 |
| `npm.cmd run prepare:runtime` dhe `npm.cmd ci --omit=dev` nga artifakti | Passed, moduli Nest dhe klienti Prisma i gjeneruar u ngarkuan me Node, Prisma CLI mungon | 0 |
| `git diff --check` dhe `git status` | Passed | 0 |

Ekzekutimi fillestar i suite dha 22/23 me kodin 1, sepse pritja e katalogut nuk përfshinte shtatë hyrjet NOT NULL të PostgreSQL 18. Pas korrigjimit të testit, u verifikuan tipi, nullability, kufizimet, trigger-i dhe vetëm dy indekset e çelësave. U provuan commit dhe rollback përmes DatabaseService. Aplikimi i dytë ruajti hyrjen e historikut, identitetin e tabelës dhe të dhënën e provës. Prova e RLS përdori login të veçantë pa pronësi dhe pa BYPASSRLS.

## Kufizimet dhe varësitë pasuese

PostgreSQL i izoluar dhe mohimi i parazgjedhur i qasjes janë verifikuar. Supabase ekzistuese, politikat e tabelës historike të pastrimit dhe integrimi me Data API nuk u testuan në këtë paketë. P02.02 mund të përdorë UUID-në e spitalit për profile dhe anëtarësi. Anëtarësitë e departamentit varen nga paketa e organizimit. Autorizimi për pacientë dhe detyra kërkon modelet dhe politikat përkatëse.
