# P03.01 — Autentikimi dhe identiteti i verifikuar

Kufiri HTTP nis te një kredencial `Authorization: Bearer` dhe përfundon te identiteti i verifikuar i kërkesës. Profili aktiv i aplikacionit, anëtarësia, lejet dhe RLS kanë kontrata të veçanta PostgreSQL. Paketa zbaton kërkesën e identifikimit të përdoruesit nga MVP-ja dhe kontratën IAM me një projekt. `AUTH-01`–`AUTH-12` janë kritere teknike të propozuara. [Modeli i MVP-së](../../MODELI.md) · [Kontrata IAM](identity-authorization.md)

## Rruga e kërkesës

1. `AuthModule` regjistron `SupabaseAuthGuard` globalisht. Më parë, `/auth/me` e thërriste guard-in lokalisht. `GET /`, `GET /health` dhe `GET /health/ready` kanë metadata të shprehur `@Public()`. Rrugët e reja HTTP kërkojnë autentikim si parazgjedhje. Health dhe readiness ruajnë kontratat ekzistuese.
2. Nxjerrja e token-it pranon skemën `Bearer` pa dallim shkronjash, me një ose disa hapësira ndërmjet skemës dhe kredencialit. Refuzohen header-at e dyfishtë ose të bashkuar, kredencialet bosh ose të keqformuara dhe token-at mbi 8 192 karaktere. Body, query, cookies dhe header-at e tjerë qëndrojnë jashtë këtij kufiri.
3. `SupabaseTokenVerifier` kontrollon formën kompakte të JWT-së dhe kushtet e projektit. SDK-ja ekzistuese `AuthClient.getUser(token)` dërgon të njëjtin token me `GET <SUPABASE_URL>/auth/v1/user`. Supabase Auth verifikon token-in dhe kthen përdoruesin. Identiteti krijohet kur përgjigjja është e vlefshme dhe ID-ja e kthyer përputhet me `sub`. Kontrolli lokal i pretendimeve lejon refuzimin e hershëm. Vendimi pozitiv kërkon përgjigjen e ofruesit. [Supabase getUser](https://supabase.com/docs/reference/javascript/auth-getuser)
4. Guard-i ruan identitetin e ngrirë në një `WeakMap` privat, të indeksuar me objektin e kërkesës. `requireVerifiedIdentity(request)` lexon vetëm këtë kontekst. Konteksti i munguar jep HTTP 401. Kërkesa e refuzuar ndalet para controller-it.
5. `GET /auth/me` kthen `{ user: { id, email } }`, me `email: null` kur ofruesi nuk ka adresë. ID-ja është UUID-ja e subjektit Supabase. Adresa është metadata e projeksionit ekzistues. Vendimet për lidhjen e llogarive kërkojnë provë të veçantë. Përgjigjja 200 përdor `Cache-Control: no-store`.

## Verifikimi dhe konfigurimi

| Kushti | Kontrata |
| --- | --- |
| Lëshuesi | `iss` përputhet saktësisht me origjinën `SUPABASE_URL` me prapashtesën `/auth/v1`. |
| Audienca | `aud` është `authenticated` ose një listë audiencash jo bosh që e përmban atë. |
| Subjekti | `sub` është UUID jo zero me paraqitje kanonike në backend. `user.id` nga Auth identifikon të njëjtin UUID. |
| Kohët | `exp` është sekondë e plotë UTC dhe kontrollohet edhe pas përgjigjes. `nbf` i pranishëm zbatohet para thirrjes. `iat` i pranishëm validohet si datë numerike. Toleranca lokale për `exp` dhe `nbf` është 0 sekonda. |
| Algoritmet | `HS256`, `ES256` ose `RS256`. Ofruesi verifikon nënshkrimin dhe mban çelësat. |
| `SUPABASE_URL` | Origjinë pa kredenciale, query, fragment ose shteg shtesë. Prodhimi kërkon HTTPS. HTTP lejohet në loopback në development/test. Testi kërkon loopback. |
| `SUPABASE_PUBLISHABLE_KEY` | Çelës publishable ose çelësi legacy i projektit me rol `anon`. |
| `SUPABASE_AUTH_TIMEOUT_MS` | Numër i plotë nga 100 deri në 10 000 ms. Parazgjedhja është 2 000 ms. Afati mbulon lidhjen dhe leximin e trupit. |

URL-ja ndërtohet vetëm nga konfigurimi. Ridrejtimet refuzohen dhe lidhja HTTPS verifikon TLS. Çdo kërkesë përdor klient Auth pa ruajtje sesioni, inicializim automatik apo rifreskim. Backend-i ia delegon nënshkrimin dhe rotacionin e çelësave Auth-it. [Pretendimet JWT](https://supabase.com/docs/guides/auth/jwt-fields) · [Çelësat e nënshkrimit](https://supabase.com/docs/guides/auth/signing-keys)

## Identiteti, privatësia dhe principalët

`VerifiedIdentity` përmban `id`, `provider`, `issuer`, `audience`, `expiresAt` dhe `email`. `id` është `sub` i verifikuar dhe lidhet me `application_profiles.auth_user_id`. `application_profiles.id` identifikon profilin e brendshëm. `expiresAt` jep sekondën UTC. Email-i shërben për projeksionin ekzistues të `/auth/me`. Identiteti përjashton token-at, payload-in bruto, rolet, lejet dhe spitalin. Asnjë fushë nga `user_metadata` ose `app_metadata` nuk përkthehet në leje.

| Principal | Kufiri |
| --- | --- |
| Subjekti HTTP | Vjen nga `requireVerifiedIdentity`. Kredencialet PostgreSQL caktohen nga konfigurimi server-side. |
| `hospitalflow_runtime` | Login i veçantë për operacionet e aplikacionit. `runtimeTransactionAs` verifikon principalin dhe vendos GUC-in lokal për transaksionet e besuara HTTP. |
| `hospitalflow_identity_sync` | Login i veçantë me ekzekutim të kufizuar të funksioneve IAM. P03.02 përcakton burimin e autorizuar të lifecycle-it dhe provisionimin idempotent. |
| `hospitalflow_notification_worker` | Login teknik me grant spitalor dhe funksione të posaçme për komunikim. |
| Pronari i migrimeve | Kredencial veçmas procesit HTTP, për vendosje të autorizuar të skemës. |

## Gabimet dhe lifecycle-i

| HTTP | Kodi publik | Rasti |
| --- | --- | --- |
| 401 | `AUTH_CREDENTIALS_MISSING`, `AUTH_CREDENTIALS_MALFORMED` | Bearer i munguar, dyfishuar, i keqformuar ose shumë i gjatë. |
| 401 | `AUTH_TOKEN_INVALID`, `AUTH_TOKEN_EXPIRED`, `AUTH_TOKEN_NOT_YET_VALID`, `AUTH_TOKEN_UNTRUSTED` | Refuzim nga ofruesi ose nga kriteret e token-it. |
| 401 | `AUTH_CONTEXT_MISSING` | Qasje te identiteti pa kontekst të verifikuar. |
| 503 | `AUTH_PROVIDER_TIMEOUT` | Afati i tejkaluar ose timeout i raportuar nga ofruesi. |
| 503 | `AUTH_PROVIDER_UNAVAILABLE` | Ndërprerje e rrjetit, ridrejtim, kufizim kërkesash ose dështim i ofruesit. |
| 503 | `AUTH_PROVIDER_INVALID_RESPONSE`, `AUTH_VERIFICATION_FAILED` | Identitet i papajtueshëm, përgjigje e papritur ose dështim tjetër i verifikimit. |

Refuzimet 401 nga guard-i HTTP përmbajnë `WWW-Authenticate: Bearer`. HTTP 403 rezervohet për autorizimin. Mesazhi dhe kodi publik përjashtojnë diagnostikën e ofruesit, token-in, payload-in dhe kredencialet. [Gabimet e Supabase Auth](https://supabase.com/docs/guides/auth/debugging/error-codes)

Refresh token-i dhe rifreskimi i sesionit mbeten përgjegjësi e klientit dhe e Supabase Auth. Çdo kërkesë e mbrojtur revalidohet te ofruesi. Refuzimi i sesionit ose i llogarisë nga ofruesi bllokon kërkesën. Provat sintetike verifikojnë `session_not_found` dhe `user_banned` edhe kur token-i ishte pranuar në kërkesën e mëparshme. Revokimi i një access token-i të lëshuar varet nga konfigurimi dhe sjellja e Auth-it, me `exp` si kufi të zbatuar nga backend-i. Profili dhe anëtarësia lokale kanë revokim të veçantë në IAM. Provat e rotacionit dhe ndërprerjes përdorin një server sintetik në loopback. Validimi me Supabase real kërkon mjedis të dedikuar dhe miratim. [Sesioni Supabase](https://supabase.com/docs/guides/auth/sessions) · [Dalja nga llogaria](https://supabase.com/docs/reference/javascript/auth-signout)

## Gjurmueshmëria AUTH-01–AUTH-12

| ID | Sjellja | Prova automatike |
| --- | --- | --- |
| AUTH-01 | Token i pranuar pas verifikimit te Auth dhe përputhjes së subjektit. | E2E me kërkesë SDK te ofruesi sintetik që verifikon nënshkrimin. |
| AUTH-02 | Kredencial i munguar, bosh, i keqformuar, i dyfishtë ose mbi kufi refuzohet. | Unit për nxjerrjen dhe E2E për dy header-a realë. |
| AUTH-03 | Nënshkrim i pavlefshëm, token i panënshkruar, algoritëm ose subjekt i papranueshëm refuzohet. | Nënshkrim sintetik i verifikuar te ofruesi dhe prova unit. |
| AUTH-04 | `exp` dhe `nbf` kontrollohen. | E2E për `exp` dhe `nbf`. Unit për skadimin gjatë pritjes së ofruesit. |
| AUTH-05 | Projekti përcakton `iss` dhe `aud`. | E2E për lëshues dhe audiencë të gabuar. |
| AUTH-06 | Identitet i ngrirë dhe i izoluar në kërkesë. | Unit për kontekstin dhe E2E me kërkesa paralele e fusha të pretenduara. |
| AUTH-07 | Rrugët e mbrojtura ndalen para controller-it. | E2E me numërues ekzekutimesh në controller-in testues. |
| AUTH-08 | Rrugët publike ruajnë statusin dhe përgjigjen. | E2E për `/`, `/health`, `/health/ready` me databazë të disponueshme ose të padisponueshme. |
| AUTH-09 | Dështimi, kufizimi dhe timeout-i i ofruesit ndalojnë aksesin. | E2E me HTTP 429/502, lidhje të ndërprerë, header-a të vonuar, trup të ngecur dhe ridrejtim. |
| AUTH-10 | Gabimet kanë kode të sigurta. Identiteti mban fushat minimale. | E2E për trupat 401/503, metadata të shpërfillura dhe `Cache-Control`. |
| AUTH-11 | Ruhet kontrata `{ user: { id, email } }` dhe sjellja e health/readiness. | Regresion i endpoint-eve dhe E2E me email ose `null`. |
| AUTH-12 | UUID-ja `sub` kalon si subjekt i besuar. Principalët IAM dhe worker mbeten të veçantë. | Tipi i identitetit, prova e zëvendësimit dhe regresioni PostgreSQL. |

## Varësitë për P03.02 dhe P03.03

P03.02 përdor `id` nga `VerifiedIdentity` si UUID të jashtme të projektit dhe lidh lifecycle-in me `hospitalflow_iam.provision_verified_profile(subject uuid, name text) → uuid` dhe `hospitalflow_iam.disable_verified_profile(subject uuid) → boolean` në principalin sync. Kërkohet kontratë e miratuar për ngjarjet e lifecycle-it, deduplikimin, renditjen, çaktivizimin dhe mjedisin e autorizuar të verifikimit. `/auth/me` dhe sinkronizimi i profilit kanë kontrata të veçanta.

P03.03 merr identitetin e verifikuar nga guard-i, zgjidh kontekstin spitalor dhe riverifikon anëtarësinë në transaksionin e operacionit përmes `DatabaseService.runtimeTransactionAs`. UUID-ja e spitalit nga klienti shërben si kërkesë për kontekst dhe verifikohet nga serveri. [Kontrata dhe provat e kontekstit spitalor](hospital-transaction-context.md)

## Evidenca e ekzekutimit


**P03.01 — PASS në fushën e autorizuar.** Kaluan **524 teste**, me 0 dështime dhe 0 anashkalime në ekzekutimet përfundimtare. Regresioni ruajti të 467 testet ekzistuese. U shtuan 29 teste unit dhe 28 E2E.

| Suite | Para | Pas | Dështuan | Anashkaluar |
| --- | ---: | ---: | ---: | ---: |
| Unit | 20 | 49 | 0 | 0 |
| HTTP E2E | 5 | 33 | 0 | 0 |
| PostgreSQL 18 | 442 | 442 | 0 | 0 |
| Gjithsej | 467 | 524 | 0 | 0 |

Unit mori 3,47 s dhe E2E 4,41 s. Regresioni PostgreSQL zgjati 432,69 s me 18 skedarë testesh. Testi i katalogut konfirmoi 17 skema, 243 tabela, 23 role IAM, 338 leje, 776 hartëzime, 629 FK, 839 indekse dhe 261 politika RLS. RLS ishte aktiv në të 243 tabelat. U konfirmuan 405 funksione runtime, 9 worker dhe 4 sync. Të 18 checksum-et SHA-256 përputhen me historikun. [Regjistri i P02.12](database-integration.md#regjistri-i-migrimeve)

| Komanda ose prova | Exit code | Rezultati |
| --- | ---: | --- |
| `npm.cmd run build` dhe `prisma generate` nga prebuild | 0 | Artefakti NestJS dhe Prisma Client 7.10.1. |
| `npm.cmd run lint` | 0 | Lint i backend-it dhe testeve. |
| `node_modules/.bin/tsc.cmd --noEmit` në backend dhe mobile | 0 / 0 | Kontrolli i tipeve kaloi. |
| `node_modules/.bin/vitest.cmd run` | 0 | 49 unit. |
| `node_modules/.bin/vitest.cmd run --config ./vitest.config.e2e.ts` | 0 | 33 E2E. |
| `npm.cmd run test:db -- --reporter=dot --reporter=json --outputFile <temp>` | 0 | 442 PostgreSQL. Pretest gjeneroi Prisma Client. |
| `npm.cmd run prisma:validate` | 0 | Skema Prisma valide. |
| `Get-FileHash -Algorithm SHA256` | 0 | 18 migrime, skema Prisma, manifesti dhe lockfile përputhen me bazën. |
| `prisma migrate deploy` dhe `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | 0 / 0 | Vendosja, riekzekutimi dhe diff-i bosh në suitën PostgreSQL. |
| `npm.cmd run prepare:runtime -- <temp>` | 0 | Artefakt në direktori të re të izoluar. |
| `npm.cmd ci --omit=dev --no-audit --no-fund --registry=https://registry.npmjs.org --fetch-retries=0` | 0 | Varësitë runtime dhe kontrolli i Prisma/Supabase të instaluara. |
| `node --import <file-URL-loopback> dist/main.js` | 0 për provën | `NODE_ENV=production`. PostgreSQL dhe Auth sintetik në loopback. |
| `npm.cmd audit --json --registry=https://registry.npmjs.org --fetch-retries=0 --fetch-timeout=18000` | 0 | 0 gjetje. |
| E njëjta komandë auditimi me `--omit=dev` | 0 | 0 gjetje në varësitë runtime. |
| `git diff --check` dhe `git status --short --branch` | 0 / 0 | Dega `feature/hospitalflow-one-architecture` dhe puna lokale janë ruajtur. |

Prova e artefaktit përdori një përdorues teknik të kufizuar në PostgreSQL 18 dhe një ofrues Auth HTTPS në loopback me certifikatë sintetike të besuar vetëm nga procesi i provës. `/health` dhe `/health/ready` dhanë 200 me PostgreSQL aktiv. `/auth/me` dha 401 pa token, 200 me identitetin e verifikuar dhe 503 gjatë ndërprerjes së ofruesit. Pas ndalimit të databazës, `/health/ready` dha 503 dhe `/health` qëndroi 200.

### Dështimet e vërejtura

- Sandbox-i bllokoi `initdb` në Windows me kodin 87 për restricted token. Kjo ndali konfigurimin e 18 suitave. Riekzekutimi i autorizuar në loopback dha 442 kalime.
- Kërkesa fillestare e auditimit dështoi në sandbox. Të dy auditimet kaluan pas lejimit të qasjes te regjistri publik. Instalimi offline i artefaktit dështoi me `ENOTCACHED` për `tslib`. U instalua nga regjistri publik në një direktori të re dhe u ruajt lockfile.
- Kontrolli fillestar i artefaktit përdori hyrjen e parazgjedhur `@prisma/client` dhe loader-i i Windows refuzoi një shteg absolut të dhënë te `--import`. Prova u korrigjua të ngarkojë klientin e gjeneruar që përdor aplikacioni dhe të përdorë një URL `file:` për kufizimin e nisjes në loopback. Nisja pas korrigjimit kaloi me HTTPS dhe PostgreSQL.

### Skedarët e paketës

- Të rinj në `backend/src/modules/auth/` — `access-token.ts`, `access-token.spec.ts`, `auth-errors.ts`, `public-route.ts` dhe `supabase-token-verifier.ts`. Gjithashtu `backend/test/auth.e2e-spec.ts` dhe ky dokument.
- Të përditësuar në `backend/src/modules/auth/` — `auth.module.ts`, `auth.controller.ts`, `supabase-auth.guard.ts` dhe `supabase-auth.guard.spec.ts`.
- Të përditësuar në pjesët e tjera — `backend/.env.example`, `backend/src/app.controller.ts`, `backend/src/config/app-config.ts`, `backend/src/config/app-config.spec.ts`, `backend/src/modules/health/health.controller.ts`, `backend/src/modules/database/database.service.ts`, `docs/architecture/overview.md` dhe `AGENTS.md` §35.
