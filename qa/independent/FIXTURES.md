# Fixture-at sintetike të QA01

| Fixture | Përmbajtja |
|---|---|
| Organizimi | Dy spitale sintetike, nga dy dhoma, një departament dhe një shtrat secili |
| Aktorët | Dy drejtues workflow, pastrues, recepsionist, infermier, infermier zëvendësues, infermier pa marrëdhënie, kryeinfermier, mjek, pacient, identitet i dyfishtë infermier–pacient, anëtar pa role dhe tri identitete të spitalit tjetër |
| Pacientët | Tre rekorde të verifikuara me llogaritë përkatëse, tri episode aktive dhe një episod i përfunduar për historikun e pacientit |
| Marrëdhëniet | Mjeku lidhet me dy episode të spitalit A. Infermierët e përzgjedhur, përfshirë identitetin e dyfishtë, lidhen me pacientin e parë. Identiteti i dyfishtë zotëron vetëm rekordin e dytë |
| Konkurrenca | Një shtrat i përbashkët për dy episode, çelësa idempotence me kërkesa identike ose të ndryshme dhe PATCH konkurrente me të njëjtin version |
| Gjenerimi | UUID-të e fixture-ave dalin nga etiketa të qëndrueshme. Fast-check përdor farat 70106 dhe 70107, me nga 16 hyrje të kufizuara |

Harness-i krijon vetë databazën. Principali i migrimeve aplikon SQL-in e versionuar dhe përgatit topologjinë. Principali i sinkronizimit verifikon pacientët dhe lidh llogaritë përmes rutinave të publikuara. Aplikacioni HTTP merr vetëm kredencialin e `hospitalflow_runtime`, me RLS në fuqi dhe pa privilegje superuser, krijimi rolesh ose krijimi databazash.

Ofruesi i izoluar përdor certifikatë njëditore me SAN për `127.0.0.1`. Backend-i e njeh përmes CA-së së përcaktuar vetëm në procesin e testit. Kredencialet dhe çelësat krijohen për ekzekutimin përkatës. Faza e pastrimit mbyll backend-in, ofruesin HTTPS, klientët PostgreSQL dhe klasterin e përkohshëm.

P07 e publikon anën infermierore të konfirmimit të përgjigjes. Për E-03, harness-i përgatit dy versione përgjigjeje me rutinën SQL tashmë të publikuar, në një transaksion të kufizuar si `hospitalflow_runtime` me identitetin e mjekut sintetik. Pohimet për sqarimin, përgjigjen efektive, konfirmimin dhe zgjidhjen kryhen përmes HTTP.
