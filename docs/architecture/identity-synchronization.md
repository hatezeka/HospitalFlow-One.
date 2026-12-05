# P03.02 — Sinkronizimi i identitetit dhe lifecycle-i i profilit

Integrimi aktual dhe pranimi i konsoliduar përshkruhen në [P03.02.01](#p030201--integriteti-i-lifecycle-it-dhe-eventet-e-qëndrueshme). Seksionet e P03.02 më poshtë dokumentojnë gjendjen historike me 18 migrime.

P03.02 lidh `VerifiedIdentity.id`, UUID-ja `sub` nga Supabase Auth, me `hospitalflow_iam.application_profiles.auth_user_id`. UUID-ja e brendshme është `application_profiles.id`. Email-i ruan rolin e tij në projeksionin `/auth/me`. Identiteti i profilit përcaktohet nga UUID-ja e verifikuar në projektin e konfiguruar. [Kufiri i autentikimit](authentication.md) · [Kontrata IAM](identity-authorization.md)

MVP-ja miraton identifikimin para hyrjes në aplikacion. Marrëdhënia njësh me profilin, statuset dhe kufiri sync vijnë nga P02.02. Identifikuesit `ID-01`–`ID-12` janë katalogu teknik i propozuar i P03.02. [Modeli i MVP-së](../../MODELI.md)

## Qasja te profili vetjak

`GET /identity/profile` merr identitetin përmes `requireVerifiedIdentity(request)`. Përdor `DatabaseService.transactionAs` me principalin `hospitalflow_runtime`, kontrollon login-in dhe zbatimin e RLS, pastaj filtron sipas subjektit. Përgjigjja 200 kthen `{ profile: { id, displayName, status: "ACTIVE" } }` me `Cache-Control: no-store`. Parametrat e klientit, përfshirë profile ID, subject, role dhe spital, nuk marrin pjesë në përzgjedhje. Leximi kryhet në çdo kërkesë. Anëtarësia mund të mungojë dhe profili aktiv mbetet i lexueshëm. Detyrat, lejet dhe qasja klinike përdorin rregullat e tyre.

| Gjendja | Sjellja |
| --- | --- |
| Token i munguar ose i refuzuar nga Auth | HTTP 401 sipas P03.01. |
| Token i vlefshëm dhe profil aktiv | HTTP 200 me profilin vetjak. |
| Token i vlefshëm dhe profil i munguar ose i çaktivizuar | HTTP 403 `ACTIVE_PROFILE_REQUIRED`. RLS lejon vetëm rreshtin vetjak aktiv. |
| Lidhje e papajtueshme e kthyer nga databaza | HTTP 409 `PROFILE_MAPPING_CONFLICT`. |
| Databazë e padisponueshme ose principal i papërshtatshëm | HTTP 503 `PROFILE_INFRASTRUCTURE_UNAVAILABLE`. |

`/auth/me` kthen projeksionin ekzistues të identitetit Supabase edhe kur një profil i brendshëm mungon ose është çaktivizuar. `/health` dhe `/health/ready` ruajnë kontratat e tyre. Pas commit-it të çaktivizimit, kërkesa pasuese e profilit merr 403 edhe me të njëjtin token.

## Procesi i sinkronizimit

`node dist/identity-sync.main.js` hap një kontekst NestJS pa listener HTTP dhe lexon një komandë JSON nga stdin. Procesi i zakonshëm HTTP nuk ngarkon `IdentitySyncModule`. Kredenciali sync dhe çelësi i nënshkrimit konfigurohen vetëm në procesin e sinkronizimit. Autorizimi i prodhuesit të komandave dhe kontrolli i procesit i takojnë administrimit të izoluar të shërbimit.

| Funksioni ekzistues PostgreSQL | Rezultati dhe përdorimi |
| --- | --- |
| `hospitalflow_iam.provision_verified_profile(subject uuid, name text)` | `uuid` i profilit, i sapokrijuar ose ekzistues. `ON CONFLICT (auth_user_id) DO NOTHING` ruan UUID-në, emrin dhe statusin ekzistues. |
| `hospitalflow_iam.disable_verified_profile(subject uuid)` | `boolean`. Ndryshon vetëm `ACTIVE`→`DISABLED`. `false` mbulon profilin e munguar ose tashmë të çaktivizuar. |
| `hospitalflow_care.verify_patient(h uuid, patient_key uuid)` | `boolean`. Grant ekzistues i principalit sync për kontratën klinike Care, jashtë hyrjeve P03.02. |
| `hospitalflow_care.set_patient_account(h uuid, patient_key uuid, profile_key uuid, link_active boolean)` | `boolean`. Grant ekzistues për lidhjen e llogarisë së pacientit, jashtë hyrjeve P03.02. |

Të katër janë `SECURITY DEFINER`, me `search_path` të përcaktuar dhe pronar migrimi. P03.02 thërret vetëm operacionet e profilit. Si në katalogun e vendosur, runtime dhe worker përjashtohen nga këto grant-e sync. [Katalogu i operacioneve](database-operation-manifest.json)

## Burimi i besuar dhe semantika e komandës

Komandat janë vendime lokale të autorizuara nga burimi i brendshëm `hospitalflow.identity.admin`. HMAC-SHA-256 me çelës të veçantë provon burimin. Formati HTTP, webhook-et e jashtme dhe pretendimet e klientit qëndrojnë jashtë këtij kanali. Ekziston vetëm një burim dhe një lëshues i konfiguruar për instancë.

- Objekti hyrës mban `payload` në base64url kanonik dhe `signature` në base64url. Nënshkrimi bëhet mbi bajtat UTF-8 të prefiksit `hospitalflow.profile-lifecycle.v1\n` me newline real, ndjekur nga vlera e saktë e `payload`. Payload-i JSON mban `version: 1`, `source`, `issuer`, `eventId` UUID, `subject` UUID, `issuedAt` në sekonda UTC dhe `action`.
- `provision` kërkon emër të miratuar `displayName`, me 1–120 karaktere dhe pa karaktere kontrolli. Një `accessToken` kalon veçmas në hyrje dhe verifikohet me kodin P03.01. Subjekti dhe lëshuesi duhet të përputhen me vendimin e nënshkruar. Autentikimi i zakonshëm i përdoruesit nuk krijon profil. Përdorimi i përsëritur e ruan emrin e parë. Sinkronizimi i emrit pas krijimit kërkon kontratë të miratuar.
- `disable` merr subjektin e vendimit lokal të autorizuar për profilin ekzistues. Kjo nuk varet nga një token ende i vlefshëm për përdoruesin që çaktivizohet. Operacioni ruan ID-në, anëtarësitë, historikun klinik dhe auditin. Pranimi i token-it nga ofruesi dhe qasja në profil mbeten dy vendime të veçanta.
- Kategoritë `restore`, `update` dhe ngjarjet e ofruesit pa kontratë refuzohen. JWT, email dhe metadata e ofruesit nuk ndryshojnë emrin apo pronësinë e një profili ekzistues. Asnjë nga dy komandat nuk krijon anëtarësi, role, leje apo lidhje pacienti.

Kufiri i hyrjes është 16 KiB. Vula e komandës kontrollon origjinën dhe freskinë deri në 300 sekonda me tolerancë deri në 30 sekonda në të ardhmen. Koha e lëshimit është provë freskie. Renditja shkakësore kërkon një revizion që burimi i autorizuar e garanton.

## Transaksioni, dublikatat dhe gjurmët

Lidhja verifikon `current_user = session_user = hospitalflow_identity_sync`, login-in e kufizuar, mungesën e anëtarësive në role të tjera dhe mungesën e privilegjit CREATE në databazë. Pool-i i procesit sync ka deri në dy lidhje, afat lidhjeje 2 s dhe afat deklarate 4 s. Thirrjet përdorin parametra SQL. Serveri mbyll lidhjet në shutdown. Konfigurimi `IDENTITY_SYNC_DATABASE_URL` dhe varianti `TEST_IDENTITY_SYNC_DATABASE_URL` kërkojnë kredencial të pavarur të sync. Lidhja jashtë loopback kërkon TLS të verifikuar. `IDENTITY_SYNC_EVENT_KEY` kërkon 32 bajta në base64url. `SUPABASE_URL` dhe `SUPABASE_PUBLISHABLE_KEY` përdorin të njëjtin validim si P03.01.

Lock-u këshillues i transaksionit serializon komandat e kësaj rruge për të njëjtin subjekt. Kufizimi unik mbron krijimin paralel. Commit-i kryhet para kthimit të rezultatit. Dështimi i konfirmimit të commit-it jep `SYNC_COMMIT_UNCONFIRMED` dhe kërkon rakordim. `profile.disabled` ruhet vetëm për ndryshimin real të statusit. Trigger-i ekzistues e ruan subjektin e brendshëm dhe aktorin teknik `NULL`. Prova e rollback-ut verifikon profilin dhe auditin bashkë.

| Rezultati | Kuptimi |
| --- | --- |
| Exit 0, `PROFILE_PRESENT` | SQL konfirmoi ID-në e pandryshueshme. Statusi mund të jetë aktiv ose i çaktivizuar. |
| Exit 0, `PROFILE_DISABLED` | Çaktivizimi u zbatua dhe u komitua. |
| Exit 2, `PROFILE_DISABLE_UNCONFIRMED` | SQL ktheu `false`. Burimi duhet të rakordojë statusin para se ta trajtojë vendimin si të kryer. |
| Exit 1, `SYNC_SOURCE_UNAUTHORIZED`, `SYNC_EVENT_INVALID`, `SYNC_EVENT_STALE`, `SYNC_EVENT_UNSUPPORTED` | Komanda u refuzua gjatë verifikimit të nënshkrimit, kontratës ose freskisë. |
| Exit 1, `SYNC_SUBJECT_UNVERIFIED`, `SYNC_PROVIDER_UNAVAILABLE` | Verifikimi i nevojshëm për krijim dështoi. |
| Exit 1, `SYNC_CONFIGURATION_INVALID`, `SYNC_PRINCIPAL_INVALID`, `SYNC_DATABASE_UNAVAILABLE`, `SYNC_FAILED`, `SYNC_COMMIT_UNCONFIRMED`, `SYNC_SHUTDOWN_FAILED` | Dështim i kontrolluar i konfigurimit, principalit, transaksionit ose mbylljes së procesit. |

`eventId` lidh përgjigjen me komandën e burimit. Rilëshimi i krijimit jep të njëjtin profil dhe rilëshimi i çaktivizimit nuk gjeneron një audit të dytë. Historiku i databazës ruan ndryshimin e lifecycle-it. Ai nuk ruan çelësin e komandës, revizionin, kohën e pranimit ose evidencën e përpunimit për çdo event. Nuk përdoret cache për të simuluar deduplikimin e qëndrueshëm.

## Kufijtë e provuar dhe ndryshimet e propozuara

Prova PostgreSQL tregon se kërkesa nën runtime merr të njëjtin rezultat për profil të munguar dhe të çaktivizuar. Funksioni i çaktivizimit kthen `false` në të dy rastet. Kur çaktivizimi vjen para krijimit, nuk krijohet rresht profili ose shënim pengues për krijimin e ardhshëm. Për profile ekzistuese, një komandë e vonuar krijimi ruan `DISABLED`. Një prioritet i ndërlidhur për evente përpara krijimit nuk mund të garantohet nga kontratat e 18 migrimeve ekzistuese.

Një paketë e miratuar mund të shtojë një funksion vetëm-lexim për statusin minimal të subjektit të verifikuar. Ai do të lexonte nga konteksti i transaksionit, do të kishte grant të posaçëm runtime dhe do të ruante politikën ekzistuese të tabelës. Për renditjen dhe deduplikimin e qëndrueshëm propozohet një regjistër minimal append-only me `(source, eventId)` unik, hash të komandës, subjekt, rezultat dhe revizion të burimit kur vërtetohet. Një funksion sync i kufizuar do të komitonte shkrimin dhe rezultatin e eventit së bashku, përfshirë evidencën e çaktivizimit përpara krijimit. Zbatimi kërkon migrim dhe grant-e të miratuara, vendim për reconciliacionin e profileve ekzistuese dhe prova të reja për replay pas rinisjes. Specifikimi i emrit pas krijimit kërkon autoritet dhe audit të miratuar. P03.02 ruan të 18 migrimet.

## Gjurmueshmëria ID-01–ID-12

| ID | Statusi | Kontrata dhe prova |
| --- | --- | --- |
| ID-01 | PASS | Subjekti nga guard-i përcakton `auth_user_id`. Teste unit, E2E dhe PostgreSQL për zëvendësim identiteti. |
| ID-02 | PASS | Krijim i nënshkruar dhe subjekt i verifikuar te ofruesi sintetik. UUID-ja e brendshme ruhet. |
| ID-03 | PARTIAL | Emri i miratuar ruhet në krijim dhe mbetet i qëndrueshëm. Përditësimi i profilit kërkon operacion dhe audit të miratuar. |
| ID-04 | PASS | Dy komanda paralele japin të njëjtin UUID dhe një rresht. |
| ID-05 | PASS për burimin e brendshëm | Komanda e nënshkruar e provuar. Eventet reale të ofruesit mbeten të shtyra. |
| ID-06 | PASS për profil ekzistues | Çaktivizim atomik dhe 403 me token-in që funksiononte para commit-it. |
| ID-07 | PARTIAL | Idempotencë e efektit. Deduplikimi i qëndrueshëm sipas event ID kërkon ruajtje të autorizuar. |
| ID-08 | PARTIAL | Refuzim i komandës së skaduar dhe mbrojtje nga rikrijimi pas çaktivizimit. Renditja shkakësore dhe çaktivizimi përpara krijimit kërkojnë kontratë të re. |
| ID-09 | PASS | Rikthimi i paautorizuar refuzohet dhe rishfaqja e krijimit ruan `DISABLED`. |
| ID-10 | PARTIAL | Profili vetjak aktiv zgjidhet. RLS jep 403 të përbashkët për të munguar dhe të çaktivizuar. |
| ID-11 | PARTIAL | Auditi ekzistues ruhet dhe kthehet me rollback-un. Historia e përpunimit sipas event ID dhe auditi i veçantë i krijimit kërkojnë evidencë shtesë. |
| ID-12 | PASS | Sync, runtime dhe worker të provuar me login-e të ndara dhe grant-et reale. Identiteti transaksional pastrohet në pool. |

## Integrimi pasues

P03.03 merr subjektin nga guard-i dhe verifikon profilin vetjak aktiv para zgjedhjes së kontekstit spitalor. Spitali i kërkuar, anëtarësia e vlefshme, GUC-i i transaksionit dhe ripërdorimi i lidhjes kërkojnë provat e veta. Lidhja reale e ngjarjeve nga Supabase kërkon transport, verifikim dhe mjedis të autorizuar. Paketa përdor vetëm ofrues sintetik dhe PostgreSQL 18 në loopback.

## Evidenca e ekzekutimit


**Statusi P03.02 — PARTIAL.** Kufiri i profilit vetjak, procesi i nënshkruar i sinkronizimit, ndarja e principalëve dhe transaksionet u implementuan dhe u provuan. Deduplikimi i qëndrueshëm sipas eventit, renditja përpara krijimit, sinkronizimi i emrit pas krijimit dhe dallimi i statusit të një profili të padukshëm kërkojnë kontrata të reja të miratuara.

| Inventari i verifikuar | Para | Pas | Të reja | Dështime në evidencën pas korrigjimit | Anashkalime |
| --- | ---: | ---: | ---: | ---: | ---: |
| Unit | 49 | 77 | 28 | 0 | 0 |
| HTTP E2E | 33 | 40 | 7 | 0 | 0 |
| PostgreSQL | 442 | 453 | 11 | 0 | 0 |
| Gjithsej | 524 | 570 | 46 | 0 | 0 |

Ekzekutimi i plotë PostgreSQL zgjati 425,65 s dhe dha 452 kalime, 1 dështim dhe 0 anashkalime. Të 442 rastet e mëparshme kaluan. Suita e ndryshuar P03.02 u riekzekutua pas korrigjimit të përzgjedhjes së katalogut dhe të 11 rastet kaluan në 56,12 s. Unit dhe HTTP E2E zgjatën 2,08 s dhe 4,26 s. Provat u kryen me Node.js 24.22.1, npm 11.19.1 dhe PostgreSQL 18 të izoluar.

| Komanda ose prova | Exit code | Rezultati |
| --- | ---: | --- |
| `npm.cmd run build`, me `prisma generate` në prebuild | 0 | NestJS dhe Prisma Client 7.10.1. |
| `npm.cmd run lint` | 0 | Lint i backend-it dhe testeve. |
| `node_modules/.bin/tsc.cmd --noEmit` në backend dhe mobile | 0 / 0 | Kontrolli i tipeve. |
| `node_modules/.bin/vitest.cmd run` | 0 | 77 unit. |
| `node_modules/.bin/vitest.cmd run --config ./vitest.config.e2e.ts` | 0 | 40 HTTP E2E. |
| `npm.cmd run test:db -- --reporter=dot --reporter=json --outputFile <temp>` | 1 | 452 kalime, përfshirë të 442 rastet ekzistuese. Një dështim në kontrollin e katalogut të ri. Pretest gjeneroi Prisma Client. |
| `node_modules/.bin/vitest.cmd run --config ./vitest.config.db.ts test/database/identity-sync.db-spec.ts` | 0 | 11 raste P03.02 pas korrigjimit të katalogut. |
| `npm.cmd run prisma:validate`, `prisma migrate deploy` dhe `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | 0 / 0 / 0 | Skema valide, 18 migrime të vendosura në mjedis të izoluar dhe diff bosh. |
| `Get-FileHash -Algorithm SHA256` | 0 | Të 18 migrimet përputhen me P02.12. Skema Prisma, manifesti dhe lockfile përputhen me bazën. |
| `npm.cmd run prepare:runtime -- <temp>` dhe `npm.cmd ci --omit=dev --offline --no-audit --no-fund` | 0 / 0 | Artefakti me varësitë runtime. |
| `node --import <file-URL-loopback> dist/main.js` | 0 për provën | `NODE_ENV=production`, PostgreSQL 18 i izoluar dhe Auth sintetik HTTPS. |
| `node dist/identity-sync.main.js` me komandën në stdin | 1 / 0 / 0 / 0 / 2 | Nënshkrimi i gabuar, krijimi, përsëritja e krijimit, çaktivizimi dhe çaktivizimi i pakonfirmuar dhanë kodet e pritura. |
| `npm.cmd audit --json --registry=https://registry.npmjs.org --fetch-retries=0 --fetch-timeout=18000`, me dhe pa `--omit=dev` | 0 / 0 | 0 gjetje në të dy auditimet. |
| `git diff --check` dhe `git status --short --branch` | 0 / 0 | Dega `feature/hospitalflow-one-architecture` dhe puna lokale u ruajtën. |

Në provën e artefaktit, profili vetjak dha **403 → 200 → 403** përpara krijimit, pas krijimit dhe pas çaktivizimit. `/auth/me` ruajti 200 me token të vlefshëm edhe pas çaktivizimit. Një kërkesë pa token dha 401. Ndërprerja e ofruesit dha 503. Pas ndalimit të PostgreSQL, readiness dha 503 dhe liveness 200. Testi PostgreSQL me kontroll të shtyrë të izoluar verifikoi rollback-un e krijimit, të çaktivizimit dhe të auditit. Kontrolli i provës u hoq pas testimit.

Katalogu konfirmoi 17 skema, 243 tabela, 23 role, 338 leje, 776 hartëzime, 629 FK, 839 indekse dhe 261 politika RLS. RLS ishte aktiv në të 243 tabelat. Numrat e funksioneve mbetën 405 runtime, 9 worker dhe 4 sync. [Regjistri i migrimeve](database-integration.md#regjistri-i-migrimeve)

### Dështimet dhe korrigjimet

- Kontrolli fillestar i suite-s P03.02 përfshiu 212 rutina të zgjerimit teknik në numërimin e katër funksioneve të domenit. U përdor katalogu ekzistues për skemat e domenit dhe u shtua verifikimi i mungesës së `USAGE` mbi skemën e zgjerimeve. Provat e thirrjeve të refuzuara u kryen me principalët e vërtetë të kufizuar. Migrimet dhe grant-et u ruajtën.
- Vendosja e parë e artefaktit në klasterin e provës u ndal sepse mungonte roli historik `anon`. Në klasterin e ri u krijuan role sintetike `anon` dhe `authenticated` pa login. Vendosja e migrimeve ekzistuese dhe prova e artefaktit kaluan.

### Skedarët e paketës

- Të rinj në `backend/src/config/` — `supabase-config.ts`, `identity-sync-config.ts`, `identity-sync-config.spec.ts`.
- Të rinj në `backend/src/modules/identity/` — `application-profile.controller.ts`, `application-profile.module.ts`, `application-profile.service.ts`, `application-profile.service.spec.ts`.
- Të rinj në `backend/src/modules/identity-sync/` — `identity-sync-error.ts`, `identity-sync.database.ts`, `identity-sync.module.ts`, `identity-sync.service.ts`, `identity-sync.service.spec.ts`, `profile-lifecycle-event.ts`.
- Të rinj në pjesët e tjera — `backend/src/identity-sync.main.ts`, `backend/test/identity-profile.e2e-spec.ts`, `backend/test/database/identity-sync.db-spec.ts`, `backend/test/support/synthetic-auth-provider.ts`, `backend/test/support/signed-profile-event.ts` dhe ky dokument.
- Të përditësuar — `AGENTS.md` §36, `docs/architecture/overview.md`, `backend/.env.example`, `backend/src/app.module.ts`, `backend/src/config/app-config.ts`, `backend/src/modules/auth/access-token.ts`, `backend/src/modules/auth/supabase-token-verifier.ts`, `backend/test/auth.e2e-spec.ts` dhe `backend/test/database/postgres-fixture.ts`.


## P03.02.01 — Integriteti i lifecycle-it dhe eventet e qëndrueshme

### Shkaku dhe ndryshimi i autorizuar

Në bazën me 18 migrime, çaktivizimi i një subjekti të panjohur kthente `false` pa një rresht që ruante vendimin. RLS e profilit kthente vetëm profilin vetjak aktiv. Mungonin ruajtja sipas eventit burimor, krahasimi i revizionit dhe operacioni i kufizuar për emrin. Prova inkrementale kontrollon sjelljen e vjetër, krijon profile aktive dhe të çaktivizuara me anëtarësi, rol, lidhje pacienti dhe audit, pastaj krahason historikun pas migrimit.

Migrimi `20261204190000_integrate_identity_lifecycle` shton dy tabela në `hospitalflow_iam` dhe ruan skemat e tjera. SHA-256 është `069f01d97d0fcbd8c1f3987c56331ca7a2f7a5aec258ff80a6460766783cfa83`. [Regjistri i migrimit](database-integration.md#regjistri-i-migrimit-p030201)

| Entiteti | Kontrata |
| --- | --- |
| `identity_subject_lifecycle` | Një rresht sipas `auth_user_id`. Profili lidhet me UUID ekzistuese kur ka profil. Ruan çaktivizimin përpara krijimit me `status=DISABLED`, `disabled_locked=true` dhe `profile_id=NULL`. |
| `identity_sync_events` | Identitet i brendshëm UUID, `(source, source_event_id)` unik, subjekt, operacion, SHA-256 semantik, revizion dhe kohë ngjarjeje opsionale, kohët e databazës, rezultat dhe lidhje opsionale me profilin dhe auditin. Historia është append-only. |

Inicimi kopjon statusin dhe lidhjen e çdo profili ekzistues. Profilet historike të çaktivizuara marrin bllokim të qëndrueshëm. Inicimi ruan mungesën e informacionit historik për eventet dhe revizionet. Të dyja tabelat kanë RLS, grant-et e drejtpërdrejta për rolet e aplikacionit janë të mbyllura dhe rreshtat e profilit mbeten nën politikën ekzistuese.

### Modeli i gjendjes dhe kontrata HTTP

| Gjendja vetjake | Rreshti kanonik | `GET /identity/profile` |
| --- | --- | --- |
| `MISSING` | Mungojnë edhe profili, edhe kontrolli i subjektit. | 403 `APPLICATION_PROFILE_MISSING`. |
| `ACTIVE` | UUID e brendshme dhe gjendje aktive e përputhur. | 200 me `id`, `displayName` dhe `status`. |
| `DISABLED` me profil | UUID e brendshme dhe status i çaktivizuar. | 403 `APPLICATION_PROFILE_DISABLED`, pa identifikues ose emër. |
| `DISABLED` përpara krijimit | Bllokim i qëndrueshëm pa profil. | I njëjti 403 `APPLICATION_PROFILE_DISABLED`. |

`own_profile_status()` është `SECURITY DEFINER`, me `search_path=pg_catalog,pg_temp`, referenca të kualifikuara dhe `EXECUTE` për runtime. Subjekti merret nga konteksti që vendos backend-i i besuar në `DatabaseService.transactionAs`. Funksioni zbulon vetëm profilin aktiv të këtij subjekti dhe statusin minimal për rastet e tjera. Mospërputhjet refuzohen me 409 `PROFILE_MAPPING_CONFLICT`. Infrastruktura e padisponueshme jep 503. Autentikimi i pavlefshëm mbetet 401. `/auth/me` ruan projeksionin e P03.01 dhe përfaqëson autentikimin te ofruesi.

### Autoriteti, deduplikimi dhe renditja

Përdoret i njëjti format HMAC-SHA-256 v1. Burimi `hospitalflow.identity.admin` autorizon `provision`, `update` dhe `disable`. Burimi opsional `hospitalflow.identity.revocation` ka çelës tjetër në `IDENTITY_SYNC_REVOCATION_EVENT_KEY` dhe autorizon vetëm `disable`. Nënshkrimi duhet të përputhet me çelësin e burimit të deklaruar dhe lëshuesin e konfiguruar. Krijimi dhe ndryshimi i emrit kërkojnë gjithashtu token të verifikuar me të njëjtin subjekt. Token-i, nënshkrimi, çelësat dhe payload-i bruto qëndrojnë jashtë regjistrit.

- Fingerprint-i është `SHA-256` mbi paraqitjen UTF-8 të vargut JSONB `[1, subjectUuid, operation, displayName, sourceRevision, occurrenceEpoch]`. Databaza merr fusha të tipuara, UUID kanonike dhe vlerat opsionale `NULL`. `issuedAt`, rendi i fushave JSON, token-i dhe metadata e transportit përjashtohen.
- `issuedAt` mat freskinë e zarfit të nënshkruar. `occurredAt` jep kohën e ngjarjes kur burimi e ka. Një ngjarje e vjetër mund të ridërgohet me zarf të ri. Koha e pranimit dhe përpunimit mbahet nga PostgreSQL.
- Një ID e përsëritur me përmbajtje identike merr rezultatin e komituar edhe nga proces tjetër. Rezultati i eventit përshkruan përpunimin fillestar. Statusi vetjak lexohet nga gjendja aktuale. Një përmbajtje tjetër me të njëjtën ID brenda burimit jep `SYNC_EVENT_CONFLICT` dhe ruan rreshtin fillestar. Burime të ndryshme kanë hapësira të pavarura për ID-të.
- Revizioni i besuar krahasohet për të njëjtin subjekt dhe burim. Revizioni i konsumuar ose më i vjetër jep `EVENT_STALE`. Një vendim i vlefshëm mund të regjistrohet me rezultat të bllokuar dhe të ruajë rendin e atij burimi. Kjo politikë kërkon revizion të ri për një vendim të ri.
- `update` kërkon revizion dhe lejon vetëm `displayName` me validimin ekzistues. Pa revizion jep `ORDERING_REQUIRED`. Pa profil jep `PROFILE_MISSING`. Për profil të çaktivizuar jep `PROFILE_BLOCKED`. Një përditësim i barasvlershëm jep `PROFILE_UNCHANGED` me të njëjtin identitet.
- Krijimi i përsëritur i një profili aktiv ruan emrin e regjistruar. Krijimi pa revizion mund të nisë një identitet të ri kur ky burim nuk ka evidencë të renditur për subjektin. Çaktivizimi i autorizuar pa revizion lejohet si bllokim i njëanshëm. Vendimet e burimeve të pavarura nuk renditen me timestamp ose me revizione të krahasuara globalisht.

### Transaksioni, privilegjet dhe historiku

`apply_profile_sync_event(text,uuid,uuid,text,text,bigint,bigint)` është hyrja e kufizuar për sync. Kontrollon burimin dhe veprimin përpara thirrjes së funksionit privat. Lock-u transaksional merret sipas identitetit të eventit dhe pastaj sipas subjektit. Profili ekzistues kyçet përpara ndryshimit të gjendjes. Kjo mbron edhe rastin pa rresht profili. Transaksionet kërkojnë `READ COMMITTED`. Backend-i riprovon një herë konfliktin e konfirmuar të serializimit ose deadlock-un me të njëjtën komandë. [PostgreSQL 18, explicit locking](https://www.postgresql.org/docs/18/explicit-locking.html)

Krijimi, statusi terminal dhe emri i autorizuar shkruhen në të njëjtin transaksion me rezultatin e eventit dhe auditin përkatës. `profile.created`, `profile.name_updated`, `profile.disabled` dhe `profile.blocked` lidhen me ID-në e brendshme të eventit kur komanda ndryshon gjendje ose emër. Auditi përdor UUID-në e profilit kur ekziston dhe subjektin e verifikuar për bllokimin pa profil. Aktori teknik mbetet `NULL` dhe burimi identifikohet në regjistër. Rezultatet e refuzuara nga rregullat e biznesit komitohen si evidencë. Një gabim transaksioni kthen të gjithë shkrimet dhe lejon riprovim. Konflikti i përmbajtjes mban evidencën ekzistuese.

Hyrjet historike `provision_verified_profile(uuid,text)` dhe `disable_verified_profile(uuid)` përdorin të njëjtin funksion privat me identitet semantik të derivuar në hapësirën e rezervuar `hospitalflow.identity.legacy`. Kjo hapësirë nuk është e disponueshme për komandat e nënshkruara. Krijimi historik kthen UUID-në ekzistuese ose `NULL` kur ende s'ka profil dhe është në fuqi bllokimi. Çaktivizimi historik kthen `true` vetëm për ndryshimin e parë të një profili aktiv. Bllokimi pa profil regjistrohet edhe kur rezultati historik boolean është `false`.

Trigger-i i profilit ruan përputhjen me kontrollin IAM dhe refuzon rivendosjen e një bllokimi terminal edhe gjatë shkrimit të privilegjuar të profilit. Ndryshimet e drejtpërdrejta të pronarit që s'kanë një vendim terminal përdorin kontratën historike të administrimit. Operacionet e aplikacionit dhe sync-it kanë vetëm hyrjet me grant-e të përcaktuara. Dy funksionet Care të principalit sync ruajnë nënshkrimet dhe grant-et e tyre. Worker-i ruan kufirin ekzistues. [Manifesti i privilegjeve](database-operation-manifest.json)

Në CLI, `PROFILE_BLOCKED`, `PROFILE_MISSING`, `EVENT_STALE` dhe `ORDERING_REQUIRED` japin exit 2 si rezultate biznesi të ruajtura. Një ndryshim i suksesshëm ose një përsëritje me rezultat të suksesshëm jep exit 0. Dështimet e verifikimit, konflikti i përmbajtjes dhe dështimet e transaksionit japin exit 1. Kjo ruan dallimin mes një ngjarjeje të marrë dhe një ndryshimi të zbatuar.

### Kriteret lokale ID-01–ID-12

| ID | Statusi lokal | Prova |
| --- | --- | --- |
| ID-01 | PASS | E2E dhe PostgreSQL me SDK, `sub` të verifikuar, lidhje sipas `auth_user_id` dhe refuzim të zëvendësimit të subjektit. |
| ID-02 | PASS | Krijimi i nënshkruar prodhon UUID të brendshme të qëndrueshme. |
| ID-03 | PASS | Përditësimi i renditur ndryshon vetëm emrin me audit. Testet unit refuzojnë fushat jashtë listës së lejuar. |
| ID-04 | PASS | Dy krijime paralele konvergojnë në një rresht dhe një efekt. |
| ID-05 | PASS | Nënshkrimi, autoriteti i burimit dhe përputhja e subjektit kontrollohen në kod dhe me PostgreSQL. |
| ID-06 | PASS | Çaktivizimi i profilit dhe bllokimi përpara krijimit ruhen pas commit-it dhe rikthimit. |
| ID-07 | PASS | Replay pas rinisjes ruan rezultatin, profilin dhe një audit. Payload-i tjetër me të njëjtën ID refuzohet. |
| ID-08 | PASS | Revizioni i vjetër refuzohet, burimet renditen veçmas dhe të dy rendet e garës krijim–çaktivizim u provuan me lock real. |
| ID-09 | PASS | Krijimi i vonuar, rruga historike dhe përditësimi ruajnë bllokimin terminal. |
| ID-10 | PASS | SDK-ja, NestJS dhe PostgreSQL projektuan profilin aktiv dhe kodet e ndara 403 pa të dhëna të profilit joaktiv. |
| ID-11 | PASS | Dështimi në commit ktheu eventin, lifecycle-in, profilin dhe auditin. Riprovimi i të njëjtave komanda kaloi. |
| ID-12 | PASS | Grant-et runtime, sync dhe worker u verifikuan me login-e të kufizuara dhe katalogun e databazës. |

Transporti real Supabase kërkon burim, verifikim, renditje dhe mjedis të autorizuar. Restaurimi i identitetit kërkon politikë të veçantë qeverisjeje. P03.03 ka kontratën e statusit aktiv dhe subjektit të verifikuar si parakushte. Kërkon përcaktimin e spitalit të autorizuar dhe verifikimin e anëtarësisë për kontekstin transaksional.

### Evidenca përfundimtare e P03.02.01


#### Katalogu dhe prova e artefaktit

| Inventari i PostgreSQL | Para | Pas |
| --- | ---: | ---: |
| Migrime | 18 | 19 |
| Skema domeni | 17 | 17 |
| Tabela domeni me RLS | 243 | 245 |
| Role IAM | 23 | 23 |
| Leje IAM | 338 | 338 |
| Hartëzime rol–leje | 776 | 776 |
| FK | 629 | 632 |
| Indekse | 839 | 845 |
| Politika RLS | 261 | 261 |
| Funksione runtime | 405 | 406 |
| Funksione sync | 4 | 5 |
| Funksione worker | 9 | 9 |

Katalogu aktual gjeti 3 146 kufizime jashtë FK-ve dhe asnjë tabelë domeni pa RLS. Politikat e profileve ruhen. Tabelat e reja mbështeten në RLS me akses të mbyllur dhe funksionet e kontrolluara. Katalogu verifikoi `EXECUTE` runtime vetëm për funksionin e ri të statusit vetjak dhe `EXECUTE` sync vetëm për funksionin e ri të eventeve. [Manifesti i rigjeneruar](database-operation-manifest.json)

Prova e artefaktit në `NODE_ENV=production` përdori klaster PostgreSQL 18 dhe ofrues sintetik HTTPS në loopback. `/identity/profile` dha 403 për profil të munguar, 200 pas krijimit, 403 pas çaktivizimit dhe 403 për subjektin e bllokuar përpara krijimit. `/auth/me` dha 401 pa token, 200 me autentikim sintetik edhe pas çaktivizimit, dhe 503 gjatë ndërprerjes së ofruesit. Pas ndalimit të databazës, readiness dha 503 dhe liveness 200. Proceset e pavarura CLI ripërsëritën të njëjtin rezultat të komituar. Përditësimi me revizion të vjetër dhe krijimi pas bllokimit dhanë exit 2. Nënshkrimi i gabuar dha exit 1. Prova përfundoi me exit 0.

Backup-i i provës ishte 3 661 676 byte. `pg_dump` mori 538 ms dhe `pg_restore` 3 750 ms. Në klasterin pritës u ruajtën vendimi pa profil, rezultati i eventit, refuzimi i krijimit nga hyrja historike dhe statusi minimal vetjak.

#### Skedarët e paketës

- I ri — `backend/prisma/migrations/20261204190000_integrate_identity_lifecycle/migration.sql`.
- Të përditësuar në `backend/src/` — `identity-sync.main.ts`, `config/identity-sync-config.ts`, `config/identity-sync-config.spec.ts`, `modules/identity-sync/identity-sync.database.ts`, `modules/identity-sync/identity-sync.service.ts`, `modules/identity-sync/identity-sync.service.spec.ts`, `modules/identity-sync/identity-sync-error.ts`, `modules/identity-sync/profile-lifecycle-event.ts`, `modules/identity/application-profile.service.ts`, `modules/identity/application-profile.service.spec.ts`.
- Të përditësuar në `backend/test/database/` — `workflow.db-spec.ts`, `transport.db-spec.ts`, `radiology.db-spec.ts`, `pharmacy.db-spec.ts`, `nutrition.db-spec.ts`, `laboratory.db-spec.ts`, `hospital.db-spec.ts`, `equipment.db-spec.ts`, `emergency.db-spec.ts`, `database-integration.db-spec.ts`, `coordination.db-spec.ts`, `communication.db-spec.ts`, `cleaning.db-spec.ts`, `care.db-spec.ts`, `appointment.db-spec.ts`, `ambulance.db-spec.ts`, `identity-sync.db-spec.ts`, `postgres-fixture.ts`.
- Të përditësuar për kontratën HTTP, konfigurimin dhe Prisma — `backend/test/identity-profile.e2e-spec.ts`, `backend/.env.example`, `backend/prisma/schema.prisma`, `backend/prisma/migrations/README.md`.
- Të përditësuar në `docs/architecture/` — `identity-synchronization.md`, `identity-authorization.md`, `overview.md`, `backend-database-contracts.md`, `database-integration.md`, `database-operation-manifest.json`.
- Të përditësuar në rrënjë — `AGENTS.md` §37.

Verifikimi krahasoi 40 skedarë të paketës, përfshirë migrimin e ri dhe 39 skedarët e përditësuar.

#### Regresioni i plotë dhe pranimi

**P03.02.01 — PASS. P03.02 i konsoliduar — PASS brenda fushës lokale të autorizuar.** Pesë kriteret e mëparshme të pjesshme dhe shtatë kriteret tashmë të verifikuara kaluan. Baza prej 570 rastesh ishte kumulative. Regresioni i ri PostgreSQL përfundoi në një ekzekutim të plotë pas korrigjimit të fundit.

| Suite | Para | Pas | Të reja | Dështuan | Anashkaluar |
| --- | ---: | ---: | ---: | ---: | ---: |
| Unit | 77 | 87 | 10 | 0 | 0 |
| HTTP E2E | 40 | 40 | 0 | 0 | 0 |
| PostgreSQL | 453 | 464 | 11 | 0 | 0 |
| Gjithsej | 570 | 591 | 21 | 0 | 0 |

Regresioni PostgreSQL zgjati 426,12 s dhe ekzekutoi 19 skedarë. Të 22 rastet e suitës së sync-it kaluan. Provat e synuara paraprake dhanë 23 kalime për databazën e pastër dhe 31 kalime për suitën e lifecycle-it dhe atë të integrimit me backup/rikthim.

| Komanda ose prova | Exit code | Evidenca |
| --- | ---: | --- |
| `npm.cmd run build` me `prisma generate` në prebuild | 0 | NestJS dhe Prisma Client 7.10.1. |
| `npm.cmd run lint` | 0 | Backend dhe teste. |
| `node_modules/.bin/tsc.cmd --noEmit` në backend dhe mobile | 0 / 0 | Kontrolli i tipeve. |
| `node_modules/.bin/vitest.cmd run` | 0 | 87 unit. |
| `node_modules/.bin/vitest.cmd run --config ./vitest.config.e2e.ts` | 0 | 40 HTTP E2E. |
| `npm.cmd run test:db -- --reporter=dot --reporter=json --outputFile <temp>` | 0 | 464 PostgreSQL. `HOSPITALFLOW_WRITE_DB_MANIFEST=1` rigjeneroi manifestin nga katalogu. |
| `npm.cmd run prisma:validate` | 0 | Skema valide. |
| `prisma migrate deploy` dhe `prisma migrate deploy --config <stage-integration>` | 0 / 0 | Vendosje e pastër, kalimi nga baza e mbushur me 18 migrime dhe riekzekutimi. |
| `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | 0 | Diferencë bosh pas instalimit, vendosjes inkrementale dhe rikthimit. |
| `Get-FileHash -Algorithm SHA256` | 0 | 18 checksum-et historike, checksum-i i ri, manifesti i varësive dhe lockfile u verifikuan. |
| `pg_dump --format=custom` dhe `pg_restore --exit-on-error --single-transaction` | 0 / 0 | Backup dhe rikthim në dy klasterë të veçuar. |
| `npm.cmd run prepare:runtime -- <temp>` dhe `npm.cmd ci --omit=dev --offline --no-audit --no-fund` | 0 / 0 | Artefakti i prodhimit dhe varësitë runtime. |
| `node --import <file-URL-loopback> dist/main.js` dhe `node dist/identity-sync.main.js` | 0 për provën | Nisje, health, Auth HTTPS, replay i qëndrueshëm, përditësim, revizion i vjetër dhe bllokim para krijimit. |
| `npm.cmd audit --json --registry=https://registry.npmjs.org --fetch-retries=0 --fetch-timeout=18000`, me dhe pa `--omit=dev` | 0 / 0 | 0 gjetje në të dy auditimet. |
| `git diff --check` dhe `git status --short --branch` | 0 / 0 | Dega dhe puna lokale u ruajtën. |

Build-i fillestar dha `TS2322` për tipin e zgjeruar të burimit në zarfin e verifikuar. Kthimi u tipizua shprehimisht me unionin e burimeve të autorizuara. Build-i, lint-i, TypeScript-i dhe regresioni pas korrigjimit kaluan. Rregulli i autorizimit dhe provat e refuzimit u ruajtën.
