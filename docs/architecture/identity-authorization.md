# Engineering Package 02.02 — Identiteti dhe autorizimi

## Zbatimi dhe pronësia

Supabase Auth mbetet autoriteti i autentikimit. `SupabaseAuthGuard` e verifikon token-in me `getUser` dhe jep `id` dhe `email` te `GET /auth/me`. UUID-ja e verifikuar është identiteti i jashtëm. Email-i nuk ruhet në profil dhe nuk merr pjesë në çelësa ose autorizim.

Skema `hospitalflow_iam` mban entitetet dhe funksionet IAM. `hospitalflow.hospitals` mbetet rrënja e tenant-it. `hospitalflow_meta._prisma_migrations` mban të dy migrimet. Tabela historike e pastrimit dhe skemat e menaxhuara nga Supabase janë jashtë historikut IAM.

Kërkimi në dokumentet dhe SQL-në lokale nuk gjeti implementim të `public.user_roles`. Gjendja e tabelës në Supabase mbetet e paverifikuar. Nëse ekziston, trajtohet si burim legacy vetëm për konsumatorët ekzistues gjatë planit të kalimit. Para kalimit të një konsumatori, identitetet duhen përputhur me UUID të verifikuar dhe secili grant duhet përputhur me një anëtarësi spitalore ose kontratë të miratuar platforme. Role pa spital të provuar, kode të panjohura dhe role të ngritura kërkojnë rishikim. Miratimi duhet të përcaktojë ngrirjen e shkrimit legacy, kontrollin e autorizimit të importuar dhe kalimin në një moment të dokumentuar. Funksionet IAM lexojnë vetëm katalogun e ri dhe nuk përdorin role legacy si burim alternativ.

[Arkitektura e databazës](database-foundation.md) · [Migrimi IAM](../../backend/prisma/migrations/20261130120000_create_identity_authorization/migration.sql)

## Kontrata e sinkronizimit

`application_profiles.id` është UUID e brendshme, ndërsa `auth_user_id` është UUID e jashtme, e detyrueshme, unike dhe e pandryshueshme. Ndarja mbron referencat e brendshme nga ndryshimi i integrimit me ofruesin dhe kërkon një lookup unik shtesë. Kontrata mbështet një projekt të verifikuar Supabase. Kalimi në disa lëshues kërkon migrim të kontratës së çelësit.

Kur databaza e aplikacionit dhe Supabase Auth janë të ndara, FK-ja e PostgreSQL ndërmjet tyre nuk mund të zbatohet. Në vend të saj, vetëm login-i i dedikuar `hospitalflow_identity_sync` mund të thërrasë `provision_verified_profile` dhe `disable_verified_profile`. Integrimi i besuar duhet të verifikojë lëshuesin dhe subjektin me Supabase përpara thirrjes dhe të përdorë vetëm UUID-në e verifikuar. Krijimi është idempotent dhe nuk krijon anëtarësi, role apo leje. Çaktivizimi heq aksesin në autorizimet pasuese. Sinkronizimi live dhe radhitja e njoftimeve të lifecycle-it mbeten punë integrimi. Për një vendosje në të njëjtën databazë, FK-ja për `auth.users(id)` kërkon migrim të miratuar dhe rregull të qartë të fshirjes. Testet përdorin identitete sintetike dhe login-e të izoluara PostgreSQL.

## Fjalori i të dhënave

Të gjitha kolonat janë të detyrueshme përveç fushave të shënuara me `?`. UUID-të primare gjenerohen nga PostgreSQL. Timestamp-et janë `timestamptz(3)` me `CURRENT_TIMESTAMP` si parazgjedhje, përveç kohës nullable të revokimit.

| Entiteti | Kolonat dhe tipat | Çelësat, kufizimet dhe indekset |
| --- | --- | --- |
| `application_profiles` | `id uuid`, `auth_user_id uuid`, `display_name varchar(120)`, `status profile_status`, `created_at`, `updated_at` | PK `id`, UNIQUE `auth_user_id`, UUID e jashtme jo zero, emër me përmbajtje pa skaje bosh apo shenja kontrolli. Identifikuesit dhe koha e krijimit janë të pandryshueshëm në update. Statusi `ACTIVE` ose `DISABLED`, me parazgjedhje `ACTIVE`. |
| `roles` | `id uuid`, `code varchar(48)`, `description varchar(160)`, `scope role_scope` | PK `id`, UNIQUE `code` dhe `(id, scope)`. Kodi është uppercase ASCII me shifra dhe underscore. Përshkrimi jo bosh. Scope `HOSPITAL` ose `PLATFORM`. Çifti unik lejon që FK-ja e grantit të provojë scope-in. |
| `permissions` | `id uuid`, `code varchar(96)`, `description varchar(160)` | PK `id`, UNIQUE `code`. Kodi përdor segmente lowercase me pikë dhe përshkrimi është jo bosh. |
| `role_permissions` | `role_id uuid`, `permission_id uuid` | PK kompozit `(role_id, permission_id)`. FK për rolin dhe lejen. Indeks i kundërt në `permission_id`. Ndryshimet bëhen me insert ose delete të audituar. |
| `hospital_memberships` | `id uuid`, `hospital_id uuid`, `profile_id uuid`, `status membership_status`, `created_at`, `updated_at` | PK `id`, UNIQUE `(hospital_id, profile_id)`, FK për spitalin dhe profilin. Indeks në `profile_id`. Identifikuesit dhe koha e krijimit janë të pandryshueshëm. |
| `membership_roles` | `membership_id uuid`, `role_id uuid`, `role_scope role_scope`, `created_at`, `revoked_at? timestamptz(3)` | PK `(membership_id, role_id)`, FK për anëtarësinë dhe FK kompozit për `roles(id, scope)`. Indeks në `(role_id, role_scope)`. Scope detyrimisht `HOSPITAL`, koha e revokimit vjen pas ose në kohën e krijimit. `NULL` tregon grant aktiv. |
| `authorization_events` | `id uuid`, `action varchar(48)`, `actor_auth_user_id? uuid`, `hospital_id? uuid`, `subject_id uuid`, `related_id? uuid`, `created_at` | PK `id`, CHECK mbi veprimet e njohura, indeks në `(hospital_id, created_at)` për historikun sipas spitalit. ID-të janë referenca historike pa FK për të ruajtur evidencën. |

FK-të përdorin `ON DELETE RESTRICT` dhe `ON UPDATE RESTRICT`. Indekset e tjera vijnë nga PK dhe UNIQUE. Të dy tabelat me `updated_at` kërkojnë `created_at <= updated_at` dhe kontrollojnë përditësimin nga databaza. Shërbimet e ardhshme caktojnë politikat e mbajtjes së të dhënave.

~~~mermaid
erDiagram
    HOSPITALS ||--o{ HOSPITAL_MEMBERSHIPS : "ka"
    APPLICATION_PROFILES ||--o{ HOSPITAL_MEMBERSHIPS : "ka"
    HOSPITAL_MEMBERSHIPS ||--o{ MEMBERSHIP_ROLES : "cakton"
    ROLES ||--o{ MEMBERSHIP_ROLES : "përdoret"
    ROLES ||--o{ ROLE_PERMISSIONS : "përmban"
    PERMISSIONS ||--o{ ROLE_PERMISSIONS : "përdoret"
    AUTHORIZATION_EVENTS {
      uuid id PK
      uuid subject_id
      uuid hospital_id
      varchar action
    }
~~~

## Katalogu i roleve dhe i lejeve

23 kodet e propozuara ruhen si katalog. Rolet klinike dhe operacionale përshkruajnë funksione të ardhshme dhe marrin vetëm leje të përbashkëta të identitetit dhe organizimit. `DEPARTMENT_ADMIN` mbetet i fushës spitalore. Ai nuk ka privilegje departamenti derisa të ekzistojë modeli përkatës.

| Scope | Kodet |
| --- | --- |
| HOSPITAL | `PATIENT`, `DOCTOR`, `NURSE`, `HEAD_NURSE`, `RECEPTIONIST`, `CLEANER`, `CLEANING_SUPERVISOR`, `AMBULANCE_DRIVER`, `PARAMEDIC`, `EMERGENCY_DISPATCHER`, `EMERGENCY_DOCTOR`, `EMERGENCY_NURSE`, `TRANSPORT_COORDINATOR`, `TRANSPORT_STAFF`, `LABORATORY_STAFF`, `RADIOLOGY_STAFF`, `PHARMACIST`, `NUTRITION_STAFF`, `MAINTENANCE_STAFF`, `DEPARTMENT_ADMIN`, `HOSPITAL_ADMIN` |
| PLATFORM | `SUPER_ADMIN`, `AUDITOR` |

Katalogu përfshin 12 leje me formatin `fusha.resursi.veprimi[.scope]`. Matrica përshkruan hartëzimet fillestare. Hartëzimet menaxhohen në qendër dhe çdo leje është eksplicite. Rolet nuk trashëgojnë njëra-tjetrën.

| Leja | Hartëzimi fillestar | Kufiri në 02.02 |
| --- | --- | --- |
| `identity.profile.read.self` | Të 21 rolet spitalore | Katalog për kontekstin spitalor. Politika e profilit lejon gjithashtu leximin e profilit vetjak aktiv për hyrjen në aplikacion. |
| `identity.membership.read.self` | Të 21 rolet spitalore | Lexim RLS i anëtarësisë vetjake kur autorizimi për spitalin është aktiv. |
| `organization.hospital.read` | Të 21 rolet spitalore | Vendim i evaluatorit. Endpoint-i dhe leximet e hospitalit mbeten për integrimin pasues. |
| `identity.membership.read` | Vetëm `HOSPITAL_ADMIN` | Lexim i anëtarësive brenda spitalit të autorizuar. |
| `identity.role.assign`, `identity.role.revoke` | Vetëm `HOSPITAL_ADMIN` | Funksion i kontrolluar për role të delegueshme te anëtarësi të tjera në të njëjtin spital. |
| `identity.profile.update.self`, `identity.membership.manage`, `identity.role.read`, `identity.permission.read`, `organization.hospital.manage`, `audit.authorization.read` | Asnjë rol | Kode të rezervuara për kontratat pasuese. |

Grantet mbeten të lidhura me një anëtarësi. FK-ja kompozite dhe CHECK ndalojnë role platforme në `membership_roles`. `HOSPITAL_ADMIN` nuk mund të delegojë ose revokojë rolin `HOSPITAL_ADMIN` me funksionin runtime dhe nuk mund të ndryshojë rolet e identitetit të vet. Caktimi i roleve të platformës kërkon mekanizëm të veçantë dhe miratim në një paketë të ardhshme. Paketa seed-on katalogun dhe hartëzimet. Caktimet e anëtarëve në test janë sintetike.

## Lifecycle dhe vlerësimi

Anëtarësia e re nis `PENDING` ose, nga proces i besuar administrativ, `ACTIVE`. Tranzicionet janë `PENDING → ACTIVE | REVOKED`, `ACTIVE → SUSPENDED | REVOKED` dhe `SUSPENDED → ACTIVE | REVOKED`. `REVOKED` është terminal. Çifti unik spital/profil ruan një anëtarësi të vetme gjatë gjithë lifecycle-it. Caktimi i rolit mund të riaktivizohet vetëm për një anëtarësi aktive me autorizim të vlefshëm. Revokimi i grantit ruan rreshtin dhe gjeneron ngjarje. Revokimi i anëtarësisë i bën të gjitha grantet e saj joefektive pa i fshirë.

`has_hospital_permission` kombinon UUID-në e verifikuar, profilin aktiv, spitalin aktiv, anëtarësinë aktive të atij spitali, grantin e parevokuar, scope-in dhe kodin e lejes. Kërkon që resursi të zgjidhet me spitalin e vet nga serveri. Për ndryshimin e roleve, funksioni nxjerr spitalin nga anëtarësia objektiv. Hartëzimet dhe statuset lexohen nga databaza me çdo vlerësim dhe nuk bazohen në role të ruajtura në JWT. Vlerësimi përdor snapshot-in e statement-it. Revokimi bëhet i dukshëm në statement-et pas commit-it sipas izolimit `READ COMMITTED`.

Aplikacioni hap `DatabaseService.transactionAs` vetëm me identitetin e verifikuar nga guard-i. Funksioni përdor `set_config('hospitalflow.auth_user_id', ..., true)` me parametra, në të njëjtin klient Prisma si leximet ose shkrimet. `true` e kufizon vlerën në transaksion. Autoriteti vjen nga verifikimi server-side dhe kontrolli i kredencialit runtime. Një GUC PostgreSQL është i shkrueshëm nga login-i runtime dhe nuk është provë kriptografike. Mos shpërnda kredencialet dhe mos ekspozo SQL arbitrar. Lidhja direkte e Prisma nuk bart automatikisht një JWT të Supabase.

[Konfigurimet lokale të PostgreSQL](https://www.postgresql.org/docs/18/functions-admin.html) · [Funksionet SECURITY DEFINER](https://www.postgresql.org/docs/18/sql-createfunction.html)

## Roli i databazës dhe matrica RLS

| Roli PostgreSQL | Privilegjet |
| --- | --- |
| DBA | Provisioning, pronësia e databazës dhe rikuperimi. Logimi dhe kontrolli i privilegjeve admin bëhen në ambientin e administrimit. |
| Roli i migrimeve | `CONNECT` dhe `CREATE` në databazën e miratuar. Zotëron objektet IAM dhe historikun e migrimeve. Mirëmbajtja përdor këtë kanal të besuar. |
| `hospitalflow_runtime` | `CONNECT`, `USAGE` në IAM, `SELECT` vetëm mbi profile dhe anëtarësi me RLS dhe `EXECUTE` vetëm për kontekstin, evaluatorin dhe caktimin/revokimin e roleve. |
| `hospitalflow_identity_sync` | `CONNECT`, `USAGE` në IAM dhe `EXECUTE` vetëm për provision dhe disable. Izolohet nga procesi HTTP. |
| `anon`, `authenticated`, `PUBLIC` dhe klientë të zakonshëm | Pa grante në IAM. Mos ekspozo skemën në Supabase Data API. |

Para migrimit DBA përgatit dy login-et me privilegje minimale, pa anëtarësi në role të tjera, pronësi databaze, `CREATE`, `SUPERUSER`, `CREATEDB`, `CREATEROLE`, `REPLICATION` ose `BYPASSRLS`. Këto kushtëzime kontrollohen në migrim. Login-et e aplikacionit dhe sinkronizimit mbajnë kredenciale të veçanta. Funksionet definer kanë `search_path=pg_catalog, pg_temp`, referenca të kualifikuara dhe pa SQL dinamik. `EXECUTE` për `PUBLIC` revokohet dhe funksionet ndihmëse mbeten private përveç `auth_subject` që përdoret nga RLS.

| Tabela | Politika RLS për runtime |
| --- | --- |
| `application_profiles` | `SELECT` vetëm profili aktiv i UUID-së në kontekst. |
| `hospital_memberships` | `SELECT` me lejen e leximit spitalor ose me lejen vetjake dhe profilin vetjak aktiv. |
| `roles`, `permissions`, `role_permissions`, `membership_roles`, `authorization_events` | RLS aktiv, pa politika lejuese ose privilegje të drejtpërdrejta. |

Pronari i objekteve është kufiri i besuar i migrimeve dhe funksioneve. Testet RLS përdorin login-e të zakonshme pa këtë pronësi. Katalogu është vetëm-lexim për evaluatorin. Funksioni i shkrimit kontrollon lejet e veçanta të caktimit dhe revokimit, kërkon scope real të spitalit dhe auditon çdo ndryshim efektiv. RLS i `hospitalflow.hospitals` nga P02.01 ruhet.

## Auditi

Trigger-at regjistrojnë krijimin ose aktivizimin, pezullimin dhe revokimin e anëtarësisë. Regjistrojnë caktimin dhe revokimin e rolit, shtimin dhe heqjen e hartëzimeve dhe ndryshimet e statusit të profilit. UUID-ja e aktorit regjistrohet për operacionet e autorizuara nga runtime. Për veprimet e sistemit pa aktor aplikacioni, UUID-ja e aktorit mbetet `NULL`. Auditimi i aksesit te kredencialet e migrimit dhe sinkronizimit bëhet në ambientin administrativ. Ngjarjet përmbajnë veprimin, çastin dhe identifikuesit minimalë. Update, delete dhe truncate të logut bllokohen nga trigger-at e paketës. Një DBA ose pronar i besuar mund të ndryshojë DDL-në, ndaj ruajtja e jashtme dhe politika e mbajtjes duhen për audit të plotë. Regjistrimi i operacioneve të ardhshme administrative dhe leximi i deleguar i auditit mbeten për paketat pasuese.

## Gjurmueshmëria dhe testet

| Kërkesa | Kontrolli | Prova në PostgreSQL |
| --- | --- | --- |
| Identitet unik, profil pa grant automatik | UNIQUE, trigger për UUID të pandryshueshme dhe funksion sinkronizimi | Krijim, riprovim, konflikt, UUID e munguar ose e ndryshuar dhe çaktivizim. |
| Kufijtë e tenant-it dhe scope-it | FK, UNIQUE dhe evaluator që bashkon spitalin, anëtarësinë dhe rolin | Role të dy spitaleve, anëtarësi shumëfishe, role platforme, rol pa leje dhe ndryshim lejeje. |
| Mbrojtja nga vetëngritja | Grant i ngushtë mbi funksionin, kontroll i objektivit dhe scope-it | Tentativa nga përdorues i zakonshëm dhe administratori i spitalit për veten, spitalin tjetër ose rol të ndaluar. |
| Qasja SQL dhe ngjarjet | ACL, RLS dhe trigger-at append-only | Role jo-pronare, lexim i kufizuar, DML i paautorizuar, funksione private dhe manipulim i logut. |
| Përputhshmëria e migrimit | Prisma Migrate me historikun e vetëm | Instalimi i pastër, përditësimi inkremental, checksum-i i parë, ruajtja e spitalit dhe deploy i përsëritur. |
| Konsistenca e transaksioneve | PK/UNIQUE, GUC lokal dhe pool | Shkrime paralele të dublikuara, commit/rollback, ripërdorim i të njëjtit lidhje dhe kontekste paralele në dy spitale. |

Nga `backend/`, përdor `npm run test:db` me PostgreSQL 18 në PATH ose `POSTGRES_BIN`. Suite hap cluster-e në loopback me emra testues dhe verifikon adresën, portën, databazën, versionin dhe rolin përpara migrimeve. Për fazën inkrementale kopjon vetëm migrimin P02.01 në direktori të fixture-it, pastaj aplikon historikun e projektit.

P02.02 mbulon identitetin, autorizimin spitalor dhe kufijtë e databazës për entitetet e implementuara. Integrimi live me Supabase, caktimi i roleve të platformës, RBAC i plotë i endpoint-eve dhe autorizimi sipas departamentit, pacientit ose detyrës mbeten për paketat pasuese.



## Rezultati përfundimtar

Verifikimi përdori PostgreSQL 18.0 në cluster-e të izoluara të sapokrijuara. Historiku i pastër përmbajti të dy migrimet. Përditësimi inkremental ruajti checksum-in dhe hyrjen e parë të historikut, OID-në dhe UUID-në e spitalit të provës. Përsëritja ruajti historikun dhe të dhënat.

| Komanda | Rezultati | Kodi |
| --- | --- | --- |
| `npm.cmd run build`, `npm.cmd run lint` | Passed | 0 |
| `npm.cmd run test`, `npm.cmd run test:e2e` | Passed, 20/20 dhe 5/5 | 0 |
| `npm.cmd run test:db` me `POSTGRES_BIN` të PostgreSQL 18 | Passed, 23/23 bazë dhe 40/40 IAM | 0 |
| `prisma migrate deploy` nga zero, me historik të ndërmjetëm dhe në ripërsëritje | Passed brenda suite | 0 |
| `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | Passed, skema dhe modeli përputhen | 0 |
| `npm.cmd run prisma:validate`, `npm.cmd run prisma:generate` | Passed | 0 |
| `npx.cmd tsc --noEmit --incremental false` në backend | Passed, përfshirë kodin e testeve | 0 |
| `npx.cmd tsc --noEmit` në mobile | Passed | 0 |
| `npm.cmd run prepare:runtime`, `npm.cmd ci --omit=dev` nga artifakti | Passed, importet Node kaluan dhe 96 skedarët e kompilimit përputhen me build-in | 0 |
| `npm.cmd audit`, `npm.cmd audit --omit=dev` | Passed, zero gjetje në të dyja | 0 |
| `git diff --check`, `git status` | Passed | 0 |

Kontrolli shtesë TypeScript ktheu fillimisht kodin 2 për tipin e emrit të databazës te fixture-i. Pas korrigjimit, TypeScript dhe lint kaluan. Në provën paralele, njëra kërkesë e përsëritur e rolit bëri ndryshimin dhe tjetra nuk shtoi grant ose ngjarje të dyfishtë. Dy shkrime paralele për të njëjtën anëtarësi dhanë një sukses dhe një konflikt unik. Një rollback i caktimit të rolit anuloi njëkohësisht grantin dhe ngjarjen e auditit. Në transaksionet paralele me identitete nga spitale të ndryshme, të dy lidhjet panë vetëm kontekstin e vet.


## Përditësimi i privilegjeve në P03.02.01

`hospitalflow_runtime` merr vetëm `EXECUTE` mbi `hospitalflow_iam.own_profile_status()` për subjektin e transaksionit. `hospitalflow_identity_sync` merr `EXECUTE` mbi `hospitalflow_iam.apply_profile_sync_event(text,uuid,uuid,text,text,bigint,bigint)`. Katër funksionet paraprake të sync-it ruhen, përfshirë dy të Care, dhe dy operacionet e profilit delegojnë te i njëjti zbatim i lifecycle-it. Të dyja tabelat e reja kanë RLS dhe privilegje të mbyllura për runtime, sync, worker dhe PUBLIC. [Kontrata dhe manifesti i privilegjeve](identity-synchronization.md#p030201--integriteti-i-lifecycle-it-dhe-eventet-e-qëndrueshme) · [Manifesti](database-operation-manifest.json)
